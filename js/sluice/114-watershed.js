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
    // Pool an ankle-deep layer across the ledge and a deeper swimmable
    // pocket beneath it. Only instantiate the mass when the seal breaks.
    var shape = watershedShapes[s.kind], step = LIQUID_CELL * LIQUID_PDELTA;
    var line = (s.r+s.h-1)*TILE - 8;
    for (var j = 0; j < s.w; j++) {
      var floor = (s.r + shape.bed[j])*TILE, left = (s.c+j)*TILE;
      for (var y = floor - 1.6; y > line; y -= step)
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
      var shape = watershedShapes[s.kind], x = s.c*TILE, y = s.r*TILE;
      var width = s.w*TILE, height = s.h*TILE;
      ctx.save();
      ctx.translate(x,y);
      // A dark mineral stain behind the pool follows its footprint even
      // after the player drains it or mines out the sides.
      ctx.beginPath();
      for (var j = 0; j < s.w; j++)
        ctx.rect(j*TILE,shape.roof[j]*TILE,TILE,(shape.bed[j]-shape.roof[j])*TILE);
      ctx.clip();
      var wash = ctx.createLinearGradient(0,0,0,height);
      wash.addColorStop(0,'#101c29'); wash.addColorStop(0.65,'#153639'); wash.addColorStop(1,'#15252b');
      ctx.fillStyle = wash;
      ctx.fillRect(0,0,width,height);
      for (j = 0; j < 36; j++) {
        var px = tileHash01(s.c,j,33)*width, py = tileHash01(s.r,j,19)*height;
        ctx.strokeStyle = j%3 ? '#40726a45' : '#08172599';
        ctx.lineWidth = 0.7 + tileHash01(s.c,j,444)*2;
        ctx.beginPath(); ctx.moveTo(px-20,py+6); ctx.lineTo(px,py+1);
        ctx.lineTo(px+11,py+2); ctx.lineTo(px+36,py-6); ctx.stroke();
      }
      ctx.restore();
    }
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

  function watershedVein(b,flow) {
    ctx.save();
    ctx.translate((b.c+0.5)*TILE,(b.r+0.5)*TILE);
    ctx.rotate(Math.atan2(b.dx,-b.dy));
    // A wet fissure glints while it still holds water under pressure.
    var seed = tileHash01(b.c,b.r,65), lean = (seed-0.5)*8;
    var phase = (watershedTime*0.9+seed)%1;
    var glint = flow*(0.5-0.5*Math.cos(phase*Math.PI*2));
    if (seed < 0.46) ctx.scale(-1,1);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-11+lean,14); ctx.lineTo(1+lean,6); ctx.lineTo(-3,1+lean);
    ctx.lineTo(6+lean,-5); ctx.lineTo(8-lean,-13);
    ctx.lineWidth = 3.6; ctx.strokeStyle = '#253234ae'; ctx.stroke();
    ctx.lineWidth = 1.1; ctx.strokeStyle = flow ? '#6abeb3' : '#5b6962'; ctx.stroke();
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-3,1+lean); ctx.lineTo(-9,-1+lean); ctx.lineTo(-12,-7+lean);
    ctx.stroke();
    ctx.fillStyle = 'rgba(193,255,252,'+glint+')';
    ctx.fillRect(5+lean,-7,2,3); ctx.fillRect(-5,3,2,2);
    if (flow) {
      ctx.fillStyle = '#5ba4a49e';
      ctx.beginPath(); ctx.ellipse(7,-9,2,1+glint*3,0.36,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#c2fffc'; ctx.fillRect(6,-11,1.1,1.1);
    }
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
      if (!watershedVisible(s.c,s.r,s.w,s.h)) continue;
      for (var j = 0; j < s.faces.length; j++) {
        var b = s.faces[j];
        if (!tileAt(b.r,b.c)) continue;
        if (s.open && b.dy > 0) continue;
        if ((!s.open || tileHash01(b.c,b.r,919) > 0.72) && litRingHit(b.r,b.c,1))
          watershedVein(b,s.head/s.reserve);
      }
    }
    ctx.restore();
  }
