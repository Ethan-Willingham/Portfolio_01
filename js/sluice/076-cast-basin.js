  /* Iron is part of the liquid boundary. Share a sparse one-pixel contact
     mask between the CPU and the existing GPU partial-tile path. Each bit
     of the latter means OPEN, so union the iron before inverting the rows.
     Leave the underlying cut intact. Taking iron out exposes the same rock. */
  var castTiles = new Map(), castTileRevision = -1;
  function castTileKey(r,c) { return r * 65536 + c; }
  function castRebuildTiles() {
    var m = castMelt;
    if (castTileRevision === m.revision) return;
    castTileRevision = m.revision;
    castTiles.clear();
    var seams=carryWelds();
    for (var i = 0; i < m.particles.length+seams; i++) {
      var p = i<m.particles.length?m.particles[i]:carrySeams[i-m.particles.length];
      if (!p.solid || (p.body && p.body.stowed)) continue;
      for (var j = Math.floor(p.y - 1.65); j <= p.y + 1.65; j++) {
        var dy = j + .5 - p.y;
        for (var k = Math.floor(p.x - 1.65); k <= p.x + 1.65; k++) {
          var dx = k + .5 - p.x;
          if (dx * dx + dy * dy > 2.7225) continue;
          var key = castTileKey(j >> 5, k >> 5), a = castTiles.get(key);
          if (!a) { a = {iron:new Uint32Array(32)}; castTiles.set(key, a); }
          a.iron[j & 31] |= 1 << (k & 31);
        }
      }
    }
  }
  function castAt(x,y) {
    var t = castTiles.get(castTileKey(y >> 5, x >> 5));
    return !!(t && (t.iron[y & 31] & (1 << (x & 31))));
  }
  function castLiquidRows(r,c) {
    var t = castTiles.get(castTileKey(r,c));
    if (!t) return drillBoreRows(r,c);
    var rock = tileAt(r,c), bore = rock && rock.bore ? drillBoreRows(r,c) : null;
    if (t.rows && t.bore === bore && t.rock === rock) return t.rows;
    t.bore = bore; t.rock = rock;
    var rows = t.rows || (t.rows = new Uint32Array(32));
    for (var i = 0; i < 32; i++) {
      var open = bore ? bore[i] : rock ? 0 : -1;
      if (!bore && surfaceBasinAtPoint(c*TILE+16,r*TILE+i+.5)) {
        open = 0;
        for (var x = 0; x < 32; x++) {
          if (!liquidTerrainTileSolid(rock, c*TILE+x+.5, r*TILE+i+.5)) open |= 1 << x;
        }
      }
      rows[i] = open & ~t.iron[i];
    }
    return rows;
  }

  // Natural pockets and old-world deposits stay intact. Only minerals the
  // rig has actually released are vulnerable to seepage. This sidecar follows
  // the solver's swap-removals without using an origin reserved for rain,
  // lakes or sand. There is no second inventory for a filled basin.
  var castReleased = new Uint8Array(LIQUID_MAX_PARTICLES);
  var castActive = 0, castParked = {}, castSeepClock = 0, castLost = 0;
  function castTag(i) {
    castReleased[i] = 1; castActive++;
  }
  function castStore(x,y,t,store) {
    var key = mineralLiquidBin(x,y);
    (store[key] || (store[key] = [])).push(t, Math.round(x*4)/4, Math.round(y*4)/4);
  }
  function castStream(x0,y0,x1,y1,budget) {
    for (var bx = Math.floor(x0/256); bx <= Math.floor(x1/256) && budget; bx++) {
      for (var by = Math.floor(y0/256); by <= Math.floor(y1/256) && budget; by++) {
        var key = bx+':'+by, a = castParked[key];
        if (!a) continue;
        for (var j = a.length-3; j >= 0 && budget; j -= 3) {
          var x=a[j+1], y=a[j+2];
          if (x<x0 || x>x1 || y<y0 || y>y1) continue;
          var i=addLiquidParticle(a[j],x,y,0,0,0);
          if (i<0) return 0;
          castTag(i);
          var end=a.length-3;
          a[j]=a[end]; a[j+1]=a[end+1]; a[j+2]=a[end+2]; a.length=end;
          budget--;
        }
        if (!a.length) delete castParked[key];
      }
    }
    return budget;
  }
  function castSave() {
    liquidToolSync();
    var bins = {};
    Object.keys(castParked).forEach(function (k) { bins[k]=castParked[k].slice(); });
    if (castActive) for (var i=0; i<liquidCount; i++) {
      if (castReleased[i]) castStore(liquidX[i],liquidY[i],liquidType[i],bins);
    }
    return {charge:castRig.charge, heat:castRig.heat, burn:castRig.burn,
      yardZoom:CARRY_YARD?zoomMode:undefined,
      scrap:castRig.scrap, iron:castMeltSave(), bodies:carrySave(), bins:bins, lost:castLost};
  }
  function castRestore(data) {
    castRigReset(); castMeltRestore(data && data.iron); castArtReset();
    carryRestore(data && data.bodies);
    castTileRevision=-1; castRebuildTiles();
    castReleased.fill(0); castActive=0; castParked={}; castSeepClock=0; castLost=0;
    if (!data) return;
    function number(v, cap) {return isFinite(v) ? Math.max(0,Math.min(cap,+v)) : 0;}
    castRig.charge=Math.floor(number(data.charge,CAST_BATCH));
    castRig.scrap=Math.floor(number(data.scrap,CAST_MELT_MAX));
    castRig.heat=number(data.heat,1); castRig.burn=number(data.burn,CAST_BURN);
    castLost=Math.floor(number(data.lost,1e9));
    Object.keys(data.bins||{}).forEach(function (k) {
      var a=data.bins[k];
      if (!Array.isArray(a)) return;
      for (var j=0;j+2<a.length;j+=3) {
        var x=a[j+1], y=a[j+2];
        if (castNeedsBasin(a[j]) && isFinite(x+y) && x>=0 && x<COLS*TILE &&
            y>=-20000 && y<TOTAL_ROWS*TILE) castStore(x,y,a[j],castParked);
      }
    });
  }

  // Leaching is local to a wet, exposed face. A hole above the waterline
  // costs nothing. The underlying liquid solver supplies the head and refills
  // the contact layer. Parked particles freeze with the rest of the mine.
  function castRawContact(x,y,d) {
    return (liquidWorldSolidAt(x,y+d,true) || liquidWorldSolidAt(x-d,y,true) ||
      liquidWorldSolidAt(x+d,y,true) || liquidWorldSolidAt(x,y-d,true)) &&
      !castMeltLined(x,y,9.5);
  }
  function castSeep(dt) {
    if (!castActive || (castSeepClock-=dt)>0) return;
    castSeepClock += .2;
    var hits=0, count=[0,0], leakX=0, leakY=0;
    for (var i=liquidCount-1; i>=0; i--) {
      if (!castReleased[i]) continue;
      var x=liquidX[i], y=liquidY[i], t=liquidType[i];
      if (!castRawContact(x,y,2.8)) continue;
      // Partial permeability per contact sweep, never erase an entire spill.
      if (Math.random()>.14) continue;
      count[t-3]++; castLost++; hits++;
      if (hits<=3) {p3Burst(x,y,liquidCatalog[t].color); leakX=x; leakY=y;}
      removeLiquidParticle(i);
    }
    if (hits) {
      liquidToolWake(leakX,leakY,TILE*2);
      castRig.leak=2; castRig.leakType=count[1]>count[0] ? 4 : 3;
    }
  }
  function castRowHasIron(y,x0,x1) {
    for (var c=x0>>5; c<=x1>>5; c++) if (castTiles.has(castTileKey(y>>5,c))) return true;
    return false;
  }

  // Tracks can land on a cooled pour. Sweep the actual contact mask from
  // the previous sole to the proposed one so a fast descent cannot skip
  // a thin shelf. Ignore isolated beads unless they span two tread samples.
  function castTreadY(x,oldFeet,newFeet) {
    if (newFeet<oldFeet || !castTiles.size) return null;
    var last=Math.floor(newFeet);
    for (var j=Math.floor(oldFeet)-2;j<=last;j++) {
      var touches=0;
      for (var k=3;k<PLAYER_W-2;k+=3) {
        if (castAt(x+k,j) && !castAt(x+k,j-1) && ++touches===2) {
          if (!solidAt(x,j-PLAYER_H,PLAYER_W,PLAYER_H)) return j-PLAYER_H;
          break;
        }
      }
    }
    return null;
  }
