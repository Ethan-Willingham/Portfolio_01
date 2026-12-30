  // Fresh water. An intact bank holds back pressure; after the player cuts
  // through, the direction of the cut determines where the first jet goes.
  // Water leaving a seam is ordinary persistent, scoopable liquid.
  var watershedPockets = [], watershedSpring = null, watershedTime = 0;
  var watershedAbsorbed = 0;
  var watershedShapes = [
    // Offset from the crest to the first air and to the rock bed.
    { roof:[1,0,0,0,1,1], bed:[2,2,3,3,3,2] },
    { roof:[1,1,0,0,0,1,2,2], bed:[2,3,4,4,3,3,4,3] },
    { roof:[2,2,1,0,0,0,0,1,1], bed:[3,4,4,4,4,3,4,4,2] }
  ];

  function watershedFits(c, r, w, h) {
    if (c < 1 || c+w >= COLS || r < SKY_ROWS || r+h >= TOTAL_ROWS) return false;
    for (var i = 0; i < hollowsSites.length; i++) {
      var s = hollowsSites[i];
      if (c <= s.c+s.w+2 && c+w > s.c-s.w-2 && r <= s.base+4 && r+h > s.crown-2) return false;
    }
    for (i = 0; i < mineralDeposits.length; i++) {
      var p = mineralDeposits[i];
      if (c <= p.c+4 && c+w > p.c-1 && r <= p.r+2 && r+h > p.r-1) return false;
    }
    for (var y = r; y < r+h; y++) for (var x = c; x < c+w; x++) {
      var t = world[y][x];
      if (t && (t.type === 'foundation' || t.type === 'bedrock' || t.type === 'barrier' ||
        t.type === 'voidrock' || t.type === 'jello' || t.type === 'greatseam' || t.pondBasin)) return false;
    }
    return true;
  }

  function watershedPocket(c, r, kind, carve) {
    var shape = watershedShapes[kind], roof = shape.roof, bed = shape.bed;
    var h = Math.max.apply(null,bed), w = bed.length;
    if (carve && !watershedFits(c-1,r-1,w+2,h+2)) return null;
    var s = { c:c, r:r, kind:kind, w:w, h:h, open:false, nozzle:null, seal:[], faces:[],
      reserve:1750+kind*670, credit:0 };
    s.head = s.reserve;
    var faces = new Map();
    function lip(x,y,dx,dy) {
      var col = c+x+dx, row = r+y+dy;
      var face = { c:col,r:row,dx:dx,dy:dy };
      // Reentrant corners can vent in either direction. Keep both flow
      // paths and draw just one fissure, preferring a horizontal ledge.
      s.seal.push(face);
      var index = row*COLS+col;
      if (dy || !faces.has(index)) faces.set(index,face);
      if (carve) world[row][col] = STONE_PROTO;
    }
    for (var i = 0; i < w; i++) {
      lip(i,roof[i],0,-1);
      lip(i,bed[i]-1,0,1);
      for (var j = roof[i]; j < bed[i]; j++) {
        if (carve) world[r+j][c+i] = null;
        if (i === 0 || roof[i-1] > j || bed[i-1] <= j) lip(i,j,-1,0);
        if (i === w-1 || roof[i+1] > j || bed[i+1] <= j) lip(i,j,1,0);
      }
    }
    s.faces = Array.from(faces.values());
    watershedPockets.push(s);
    return s;
  }

  function watershedReset() {
    watershedPockets = [];
    watershedSpring = null;
    watershedTime = 0;
    watershedAbsorbed = rain.absorbed || 0;
  }

  function watershedFeed(head) {
    for (var i = 0; i < surfacePonds.length; i++) {
      var p = surfacePonds[i];
      // The spring follows the mill pond. Saved valleys keep their old bank.
      if (p.beds && (p.cL === DECK_CENTER_COL - 37 || p.cL === DECK_CENTER_COL - 27))
        watershedSpring = { lake:p, head:head, credit:0 };
    }
  }

  function watershedGenerate() {
    watershedReset();
    if (!worldRainEnabled) return;
    watershedFeed(2700);
    var strata = [
      // The first copper branch points west at a damp bank. Keep the
      // opening shaft dry unless the player actually cuts through it.
      [-15,6,0], [-25,11,1], [26,9,2], [3,18,0], [-44,22,2], [34,40,0],
      [-12,55,1], [9,66,2], [-24,92,1], [28,112,2], [-16,158,0], [17,210,1]
    ];
    for (var i = 0; i < strata.length; i++) {
      var a = strata[i];
      watershedPocket(DECK_CENTER_COL+a[0], SKY_ROWS+a[1], a[2], true);
    }
  }

  function watershedSave() {
    return {
      spring:watershedSpring ? watershedSpring.head : 0,
      banks:surfacePonds.map(function (p) { return p.beds || null; }),
      pockets:watershedPockets.map(function (s) {
        return [s.c,s.r,s.kind,s.open ? 1 : 0,s.head,s.nozzle];
      })
    };
  }

  function watershedRestore(state) {
    watershedReset();
    if (!state || !Array.isArray(state.pockets)) return;
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i], beds = state.banks && state.banks[i];
      if (Array.isArray(beds) && beds.length === lake.cR-lake.cL+1) lake.beds = beds;
    }
    watershedFeed(state.spring);
    for (i = 0; i < state.pockets.length; i++) {
      var a = state.pockets[i];
      if (!watershedShapes[a[2]]) continue;
      // Already released particles belong to mineralLiquidRestore. Never
      // seal a mined wall, refill a drained cell, or repeat the initial surge.
      var s = watershedPocket(a[0],a[1],a[2],false);
      s.open = !!a[3]; s.head = a[4]; s.nozzle = a[5];
    }
  }

  function watershedOpen(s) {
    // A concave corner may touch two faces. Prefer an unobstructed exit.
    for (var i = 0; i < s.seal.length; i++) {
      var b = s.seal[i];
      if (tileAt(b.r,b.c)) continue;
      s.nozzle = b;
      if (!tileAt(b.r+b.dy,b.c+b.dx)) break;
    }
    if (!s.nozzle) return;
    s.open = true;
    // Flood the ledges on breach. Leave air at the crest and clip each
    // column to its own roof where the rock steps down.
    var shape = watershedShapes[s.kind], step = LIQUID_CELL * LIQUID_PDELTA;
    var line = (s.r+s.h-2)*TILE + 4;
    for (var j = 0; j < s.w; j++) {
      var floor = (s.r + shape.bed[j])*TILE, left = (s.c+j)*TILE;
      var top = Math.max(line, (s.r + shape.roof[j])*TILE + 1.6);
      for (var y = floor - 1.6; y > top; y -= step)
        for (var x = left+1.6; x < left+TILE-1; x += step) {
          if (!liquidPointInMiner(x,y)) mineralLiquidPark(0,x,y);
        }
    }
    mineralLiquidClock = 0;
  }

  function watershedJet(s, dt, rate, x, y, vx, vy, acrossX, acrossY) {
    if (s.head < 1 || liquidCount > LIQUID_MAX_PARTICLES-4096) return;
    s.credit += dt * rate;
    var n = Math.min(Math.floor(s.credit), Math.floor(s.head), 88);
    s.credit -= Math.floor(s.credit);
    // Pack a short, moving ribbon behind the mouth. The real solver does
    // all subsequent acceleration, collision, diversion and mixing.
    for (var i = 0; i < n; i++) {
      var lateral = ((i%6)-2.5)*1.26 + (Math.random()-0.5)*0.5;
      var back = Math.floor(i/6)*1.24;
      var px = x + lateral*acrossX - back*acrossY;
      var py = y + lateral*acrossY + back*acrossX;
      if (liquidWorldSolidAt(px,py) || liquidPointInMiner(px,py)) continue;
      var jitter = (Math.random()-0.5)*13;
      if (addLiquidParticle(0,px,py,vx+acrossX*jitter,vy+acrossY*jitter,0) < 0) break;
      s.head--;
    }
  }

  function watershedTick(dt) {
    if (!player || !lightArr || !dt || bathMode || gameOver || gameWon ||
        shopOpen || gamePaused || ledgerOpen || cargoManifestOpen) return;
    dt = Math.min(dt,0.05);
    watershedTime += dt;
    var f = watershedSpring, sky = SKY_ROWS*TILE;
    if (f) {
      // Recover part of the water actually absorbed by the topsoil.
      // No timer refills a dry stream and an excavated supply cliff stays dry.
      var absorbed = rain.absorbed || 0;
      f.head = Math.min(3400, f.head+Math.max(0,absorbed-watershedAbsorbed)*0.18);
      watershedAbsorbed = absorbed;
      var lake = f.lake, lip = lake.cL*TILE;
      if (f.head >= 1 && !lake.devEmpty && cam.y < sky+80 && lip > cam.x-24 &&
          lip < cam.x+screenW+24 && tileAt(SKY_ROWS,lake.cL-1)) {
        rainLakeRows(lake);
        var space = lake.capacity - (lake.rainCount || 0) - (lake.otherCount || 0);
        if (space > 120) {
          var force = Math.sqrt(f.head/3400);
          watershedJet(f,dt,74+force*190,lip+1,sky-25,49+force*38,-4,0,1);
        }
      }
    }
    for (var i = 0; i < watershedPockets.length; i++) {
      var s = watershedPockets[i];
      if (s.head <= 0 || (s.c-1)*TILE > cam.x+screenW || (s.c+s.w+1)*TILE < cam.x ||
          (s.r-1)*TILE > cam.y+screenH || (s.r+s.h+1)*TILE < cam.y) continue;
      if (!s.open && lightArr[(s.r+1)*lightCols+s.c+2]) watershedOpen(s);
      var b = s.nozzle;
      if (!b) continue;
      var speed = 42+Math.sqrt(s.head/s.reserve)*166;
      var x = (b.c+0.5)*TILE, y = (b.r+0.5)*TILE;
      watershedJet(s,dt,speed*5.6,x,y,b.dx*speed,b.dy*speed-8,-b.dy,b.dx);
    }
  }

  function watershedVisible(c, r, w, h) {
    return (c+w)*TILE >= cam.x-48 && c*TILE <= cam.x+screenW+48 &&
      (r+h)*TILE >= cam.y-48 && r*TILE <= cam.y+screenH+48;
  }

  function watershedBackdrop() {
    for (var p = 0; p < surfacePonds.length; p++) {
      var lake = surfacePonds[p];
      if (lake.rainFed && watershedVisible(lake.cL,SKY_ROWS-1,lake.cR-lake.cL+1,3))
        riverFarBank(lake,computeSunY(timeOfDay) > -0.1);
    }
    for (var i = 0; i < watershedPockets.length; i++) {
      var s = watershedPockets[i];
      if (!s.open || !watershedVisible(s.c,s.r,s.w,s.h)) continue;
      if (!s.wall) s.wall = watershedWall(s);
      ctx.drawImage(s.wall,(s.c-1)*TILE,(s.r-1)*TILE,s.wall.width/2,s.wall.height/2);
    }
  }

  // Keep the original cavern behind the live terrain. The extra tile of
  // feathering on every side shows through new shafts and broken banks.
  function watershedWall(s) {
    var shape = watershedShapes[s.kind], w = s.w*TILE, h = s.h*TILE;
    var sheet = document.createElement('canvas'), pad = TILE;
    sheet.width = (w+2*pad)*2; sheet.height = (h+2*pad)*2;
    var g = sheet.getContext('2d'), rand = hollowSeed(s.c*7219+s.r*197);
    g.setTransform(2,0,0,2,pad*2,pad*2);
    // One outline, no internal column boundaries. Build the opacity
    // first so every depth plane dissolves into the biome wall together.
    g.beginPath();
    for (var i = 0; i < s.w; i++) {
      g.lineTo(i*TILE,shape.roof[i]*TILE);
      g.lineTo((i+1)*TILE,shape.roof[i]*TILE);
    }
    for (i = s.w-1; i >= 0; i--) {
      g.lineTo((i+1)*TILE,shape.bed[i]*TILE);
      g.lineTo(i*TILE,shape.bed[i]*TILE);
    }
    g.closePath();
    g.lineJoin = 'round';
    for (i = pad-1; i >= 1; i--) {
      g.globalAlpha = Math.min(1,2/i-2/pad);
      g.lineWidth = i*2; g.stroke();
    }
    g.globalAlpha = 1; g.fill();
    g.globalCompositeOperation = 'source-atop';
    var cx = w*(0.4+rand()*0.18), cy = h*0.57;
    var depth = g.createRadialGradient(cx,cy,1,cx,cy,w*0.54);
    depth.addColorStop(0,BG.springHaze);
    depth.addColorStop(0.62,BG.springSlate);
    depth.addColorStop(1,BG.springDeep);
    g.fillStyle = depth;
    g.fillRect(-pad,-pad,w+2*pad,h+2*pad);

    // Broken shelves in silhouette. A narrow face turns toward the
    // opening, with taller, darker shoulders at the sides of the cave.
    for (var tier = 0; tier < 3; tier++) {
      var x = -pad;
      while (x < w+pad) {
        var span = (10+tier*6)*(0.7+rand()*1.4), tip = x+span*(0.18+rand()*0.54);
        var side = Math.abs(tip-cx)/w;
        var y = h*(0.58+tier*0.2-side*side*2.5-rand()*0.27);
        var lip = y+span*(0.08+rand()*0.27), bottom = h+pad;
        var foot = x+span*1.4;
        g.globalAlpha = 0.29+tier*0.29;
        hollowPoly(g,[x-6,bottom,x-span*0.4,lip+18,x+2,lip,tip,y,tip+span*0.35,y+2,
          x+span,lip+4,foot,lip+span,foot+8,bottom],BG.springDeep);
        g.globalAlpha = 0.13-tier*0.037;
        hollowPoly(g,[x+2,lip,tip,y,tip+span*0.35,y+2,tip+1,y+4,
          x+span*0.26,lip+8,x-2,lip+10],BG.springLight);
        x += span*0.78;
      }
    }
    // Overlapping limestone fins hang into the recess. The stone shell
    // above them can be drilled away independently of this distant wall.
    for (tier = 0; tier < 2; tier++) {
      for (x = -pad; x < w+pad; x += span*0.64) {
        span = (tier ? 7 : 15)*(0.48+rand()*1.7);
        var col = Math.max(0,Math.min(s.w-1,Math.floor(x/TILE)));
        var roof = shape.roof[col]*TILE;
        var drop = (tier ? 4 : 9)+rand()*rand()*(tier ? 16 : 28);
        tip = x+span*(0.36+rand()*0.46); y = roof+drop;
        g.globalAlpha = tier ? 0.88 : 0.4;
        hollowPoly(g,[x,-pad,x,roof,tip-2,y-drop*0.35,tip,y,tip+span*0.25,
          y-drop*0.2,x+span,roof-4,x+span,-pad],BG.springDeep);
        g.globalAlpha = 0.09;
        hollowPoly(g,[tip,y,tip+span*0.25,y-drop*0.2,x+span,roof-4,
          tip+span*0.13,roof+2],BG.springLight);
      }
    }
    g.globalAlpha = 1;
    for (i = 0; i < w*h/12; i++) {
      g.fillStyle = i%3 ? BG.springDeep+'24' : BG.springLight+'1c';
      g.fillRect(rand()*(w+pad*2)-pad,rand()*(h+pad*2)-pad,0.5+rand(),0.5);
    }
    return sheet;
  }

  function watershedStone(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(points[0],points[1]);
    for (var i = 2; i < points.length; i+=2) ctx.lineTo(points[i],points[i+1]);
    ctx.closePath(); ctx.fill();
  }

  function watershedReeds(x,y,scale,sway,seed,day) {
    ctx.save();
    ctx.translate(x,y); ctx.scale(scale,scale);
    ctx.lineCap = 'round';
    for (var i = 0; i < 11; i++) {
      var offset = (tileHash01(i,seed,220)-0.5)*23;
      var tip = offset*1.62 + sway*(1+0.25*Math.sin(i*0.75+watershedTime*3));
      var h = (i%4 === 0 ? 31 : 16) + tileHash01(i,seed,21)*11;
      ctx.strokeStyle = day ? (i%3 ? '#507048' : '#94a256') : (i%3 ? '#223f3f' : '#486553');
      ctx.lineWidth = i%4 ? 1.7 : 1.1;
      ctx.beginPath(); ctx.moveTo(offset,1); ctx.quadraticCurveTo(offset,-h*0.68,tip,-h); ctx.stroke();
      if (i%4) continue;
      ctx.strokeStyle = day ? '#9c5b31' : '#6d4131'; ctx.lineWidth = 3.3;
      ctx.beginPath(); ctx.moveTo(tip,-h); ctx.lineTo(tip+(tip-offset)*0.29,-h-7); ctx.stroke();
      ctx.strokeStyle = day ? '#e4b66e' : '#916325'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(tip-0.7+(tip-offset)*0.1,-h-3);
      ctx.lineTo(tip-0.7+(tip-offset)*0.29,-h-7); ctx.stroke();
    }
    ctx.restore();
  }

  function watershedCliff(x,y,sway,day) {
    ctx.save(); ctx.translate(x,y);
    var back = !!tileAt(SKY_ROWS,Math.floor(x/TILE)-2);
    if (back) {
      watershedStone([-74,0,-65,-8,-60,-17,-42,-24,-40,-34,-31,-48,-14,-50,-6,-38,-5,0],
        day ? '#343f41' : '#172632');
      watershedStone([-72,0,-60,-16,-31,-23,-38,-5],day ? '#61716a' : '#364b51');
      watershedStone([-40,-34,-31,-48,-16,-51,-10,-44],day ? '#899886' : '#455859');
      watershedReeds(-49,-20,0.54,sway,9,day);
    }
    watershedStone([-32,3,-31,-27,-23,-36,-8,-39,0,-33,3,-30,-3,-24,1,-16,-2,3],
      day ? '#293137' : '#161f2a');
    watershedStone([-31,-23,-23,-36,-9,-39,-14,-32,-8,-29,-16,-20],day ? '#646e69' : '#394851');
    watershedStone([-32,-20,-10,-24,-9,-21,-1,-19,1,-14,-31,-8],day ? '#536866' : '#2c4349');
    watershedStone([-32,-20,-10,-24,-3,-22,-28,-17],day ? '#aac3a0' : '#516d68');
    watershedStone([-32,-4,-20,-10,-4,-11,0,4,-31,6],day ? '#607065' : '#425652');
    watershedStone([-29,-34,-23,-39,-11,-42,-1,-38,-4,-34,-13,-35,-17,-32],
      day ? '#758947' : '#3d5a45');
    watershedStone([-26,-37,-10,-42,-5,-40,-21,-37],day ? '#c5ce72' : '#6b8755');
    if (watershedSpring.head >= 1 && !watershedSpring.lake.devEmpty) {
      watershedStone([-9,-25,-2,-28,1,-27,2,-23,-4,-24],day ? '#459996' : '#266679');
      ctx.fillStyle = '#aff8e4'; ctx.fillRect(-3,-26,4,1);
    }
    var snow = p4SnowCover();
    if (snow > 0.04) {
      ctx.globalAlpha = Math.min(1, snow*2.2);
      if (back) watershedStone([-43,-33,-32,-49,-20,-53,-12,-52,-5,-39,-16,-48,-31,-46],
        day ? '#dfe8e7' : '#798d9d');
      watershedStone([-29,-35,-25,-40,-11,-44,-3,-42,0,-37,-15,-40],
        day ? '#fffefa' : '#99aaae');
      ctx.globalAlpha = 1;
    }
    watershedReeds(-18,-38,0.55,sway*0.92,327,day);
    ctx.restore();
  }

  function watershedShore(lake,sway,day) {
    var y = SKY_ROWS*TILE;
    var west = watershedSpring && watershedSpring.lake === lake;
    var scale = lake.cL > DECK_CENTER_COL ? 0.37 : 0.83;
    // Cattails form little colonies with bare stretches of turf between.
    var end = (lake.cR+1)*TILE - 10;
    for (var x = lake.cL*TILE+16; x < end; x += 38+tileHash01(x,44,18)*58) {
      var size = 0.25+tileHash01(x,55,22)*0.27;
      watershedReeds(x,riverBankY(x)+2,size,sway,x,day);
      if (x+15 < end && tileHash01(x,17,15) > 0.39)
        watershedReeds(x+13,riverBankY(x+13)+2,size*0.65,sway,x+13,day);
    }
    if (tileAt(SKY_ROWS,lake.cL-1)) {
      if (west) watershedCliff(lake.cL*TILE,y,sway,day);
      else watershedReeds(lake.cL*TILE-13,y,scale,sway,lake.cL,day);
    }
    if (tileAt(SKY_ROWS,lake.cR+1))
      watershedReeds((lake.cR+1)*TILE+12,y,scale,sway,lake.cR,day);
  }

  function watershedVein(b,flow,open) {
    // A shallow split along the grain. Water beads below it under gravity
    // even on a sideways seal, moving to the lip once the roof is exposed.
    var seed = tileHash01(b.c,b.r,65), size = tileHash01(b.c,b.r,72);
    var length = 7+size*6, rise = 1+tileHash01(b.c,b.r,38)*4;
    var phase = (watershedTime*(0.28+size*0.13)+seed)%1;
    var gleam = Math.sin(phase*Math.PI);
    ctx.save();
    var roof = open && b.dy < 0;
    ctx.translate((b.c+0.5)*TILE+b.dx*2+(size-0.5)*4,
      roof ? (b.r+1)*TILE-1 : (b.r+0.43)*TILE+b.dy*3+(tileHash01(b.c,b.r,546)-0.5)*9);
    if (tileHash01(b.c,b.r,58) < 0.5) ctx.scale(-1,1);
    ctx.globalAlpha = Math.min(1,flow*3);
    hollowPoly(ctx,[-length,2,-6,-1,2,-3,7,-rise-1,length,-rise,
      6,1,3,1,1,8,-2,5,-3,2,-8,3],'#263b477c');
    hollowPoly(ctx,[-length,2,-3,-1,1,-0.6,length,-rise,4,0,1,1,-3,0.6],'#1c2a34');
    hollowPoly(ctx,[-7,1.4,-3,0,1,0.4,6,-1,1,1.7,-2,1.1],'#78b5cc');
    var drop = (roof ? 4 : 2)+phase*phase*5;
    hollowPoly(ctx,[-0.7,1,0.7,1,1.8,drop,1,drop+1.4,-0.6,drop+1.6,-1.5,drop],'#3b7798');
    ctx.fillStyle = '#9bd9ef';
    ctx.fillRect(-1.2,drop,1.4,1);
    ctx.fillRect(-4,0,2,0.7);
    ctx.fillStyle = 'rgba(221,250,255,'+gleam+')';
    ctx.fillRect(-0.8,drop-0.9,0.9,1.2);
    ctx.restore();
  }

  function watershedDraw() {
    if (!lightArr) return;
    ctx.save();
    var wind = p4WindSpeed();
    var sway = Math.max(-14,Math.min(14,wind*0.105)) + 1.2*Math.sin(watershedTime*2.3);
    var day = computeSunY(timeOfDay) > -0.1;
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i];
      if (lake.rainFed && watershedVisible(lake.cL-2,SKY_ROWS-2,lake.cR-lake.cL+5,lake.d+3)) {
        watershedShore(lake,sway,day);
      }
    }
    for (i = 0; i < watershedPockets.length; i++) {
      var s = watershedPockets[i];
      if (s.head < 1 || !watershedVisible(s.c,s.r,s.w,s.h)) continue;
      for (var j = 0; j < s.faces.length; j++) {
        var b = s.faces[j];
        if (!tileAt(b.r,b.c)) continue;
        if (s.open && b.dy > 0) continue;
        // Every exposed seal warns the miner. After the breach, leave
        // occasional beads rather than repeating one across a whole ledge.
        if (s.open) {
          var wet = tileHash01(b.c,b.r,919);
          if (wet < 0.72 || wet < tileHash01(b.c-1,b.r,919) || wet < tileHash01(b.c+1,b.r,919)) continue;
        }
        if (litRingHit(b.r,b.c,1)) watershedVein(b,s.head/s.reserve,s.open);
      }
    }
    ctx.restore();
  }
