  /* ---- River gravel and exposed banks ---- */
  // Each lake owns one small painting. The stone shell extends one row
  // under the foot of each step. A cut can expose that stone as a new
  // ledge, or remove the lip and leave the surrounding dirt bare.
  var RIVER_BED_SCALE = 3, RIVER_BED_PAD = 4;
  var RIVER_STONE = 1, RIVER_TOP = 2, RIVER_LEFT = 4, RIVER_RIGHT = 8;
  function riverBedLayout(site) {
    var lake = site.rainFed, left = lake ? site.cL - 1 : site.c;
    var top = lake ? SKY_ROWS : site.r, width = lake ? site.cR - left + 2 : site.w;
    var height = (lake ? site.d : site.h) + 1, cells = [];
    function floorAt(i) {
      if (i < 0 || i >= width) return -1;
      return lake ? rainLakeDepth(site,left+i) : watershedShapes[site.kind].bed[i];
    }
    // No gravel on the back of a wall facing an unrelated cave. Include
    // the corner stones that can become part of this bed after a cut.
    function base(i) {
      if (!lake || i < 0 || i >= width) return floorAt(i);
      return Math.max(floorAt(i),floorAt(i-1),floorAt(i+1));
    }
    for (var i = 0; i < width; i++) {
      var end = base(i);
      for (var j = floorAt(i); j <= end; j++) {
        cells.push({ r:top+j, c:left+i, index:j*width+i,
          west:j <= base(i-1), east:j <= base(i+1) });
      }
    }
    var sheet = document.createElement('canvas');
    sheet.width = (width*TILE+RIVER_BED_PAD*2)*RIVER_BED_SCALE;
    sheet.height = (height*TILE+RIVER_BED_PAD*2)*RIVER_BED_SCALE;
    return { sheet:sheet, left:left, top:top, w:width, h:height, cells:cells,
      air:new Uint8Array((width+2)*(height+2)),
      x:left*TILE-RIVER_BED_PAD, y:top*TILE-RIVER_BED_PAD, faces:new Uint8Array(width*height) };
  }

  // Draw on the terrain before the liquid, the rig and all effects.
  function drawRiverBeds() {
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i];
      if (lake.rainFed && watershedVisible(lake.cL-1,SKY_ROWS,lake.cR-lake.cL+3,lake.d+1))
        drawRiverBed(lake);
    }
    for (i = 0; i < watershedPockets.length; i++) {
      var s = watershedPockets[i];
      if (s.open && watershedVisible(s.c,s.r,s.w,s.h+1)) drawRiverBed(s);
    }
  }

  function drawRiverBed(site) {
    var bed = site._riverBed || (site._riverBed = riverBedLayout(site));
    // A dig under a ledge or diagonally beside it can change the contour
    // without exposing a new gravel face. Watch one tile around the bed.
    var changed = false, stride = bed.w+2, n = 0;
    for (var y = bed.top-1; y <= bed.top+bed.h; y++) {
      for (var x = bed.left-1; x <= bed.left+bed.w; x++, n++) {
        var open = tileAt(y,x) === null ? 1 : 0;
        if (bed.air[n] !== open) {
          bed.air[n] = open;
          changed = true;
        }
      }
    }
    for (var i = 0; i < bed.cells.length; i++) {
      var cell = bed.cells[i], r = cell.r, c = cell.c, face = 0;
      if (terrainKindAt(r,c) === 'stone') {
        face = RIVER_STONE;
        var at = (r-bed.top+1)*stride+c-bed.left+1;
        if (bed.air[at-stride]) face |= RIVER_TOP;
        if (cell.west && bed.air[at-1]) face |= RIVER_LEFT;
        if (cell.east && bed.air[at+1]) face |= RIVER_RIGHT;
      }
      if (bed.faces[cell.index] !== face) {
        bed.faces[cell.index] = face;
        changed = true;
      }
    }
    if (changed) paintRiverBed(bed);
    ctx.drawImage(bed.sheet,bed.x,bed.y,bed.sheet.width/RIVER_BED_SCALE,bed.sheet.height/RIVER_BED_SCALE);
  }

  // A low, waterworn crown, a chipped shoulder and a darker undercut.
  // The light stays above left, including on stones set into vertical banks.
  var riverStoneTones = [
    ['#2a393b','#465959','#6b7d73','#9da68a'],
    ['#25323a','#405158','#586e73','#859994'],
    ['#373934','#69695a','#969378','#c4bb8e'],
    ['#303739','#525d5c','#777f74','#a9ae99'],
    ['#433932','#75604a','#a0835d','#c7af80']
  ];
  function riverStone(g,x,y,w,h,seed,tone) {
    var p = riverStoneTones[tone], lean = tileHash01(seed,33,71)-0.5;
    var apex = 0.43+lean*0.4, cut = 0.52+tileHash01(seed,9,79)*0.31;
    var crown = 0.14+tileHash01(seed,7,84)*0.21;
    g.save();
    g.translate(x,y);
    g.rotate(lean*0.32);
    g.scale(w,h);
    g.translate(-0.5,-0.5);
    g.fillStyle = p[0];
    g.beginPath();
    g.moveTo(0,0.66); g.lineTo(0.06,0.34); g.lineTo(apex-0.12,0.06);
    g.lineTo(apex+0.16,0); g.lineTo(0.86,0.19);
    g.quadraticCurveTo(1.05,0.52,0.98,0.78);
    g.lineTo(0.78,0.95); g.lineTo(0.28,1);
    g.quadraticCurveTo(0.04,0.96,0,0.66); g.fill();
    g.fillStyle = p[1];
    g.beginPath(); g.moveTo(0,0.66); g.lineTo(0.06,0.34); g.lineTo(apex-0.12,0.06);
    g.lineTo(apex+0.16,0); g.lineTo(0.86,0.19); g.lineTo(0.97,0.52);
    g.lineTo(0.85,0.69); g.lineTo(0.34,0.84); g.lineTo(0.11,0.76); g.fill();
    g.fillStyle = p[2];
    g.beginPath(); g.moveTo(0.04,0.46); g.lineTo(0.06,0.34); g.lineTo(apex-0.12,0.06);
    g.lineTo(apex+0.16,0); g.lineTo(cut,crown); g.lineTo(apex,0.31);
    g.lineTo(0.19,0.58); g.fill();
    if (w > 5 && lean > -0.21) {
      g.fillStyle = p[3];
      g.beginPath(); g.moveTo(apex-0.18,0.18); g.lineTo(apex-0.12,0.06);
      g.lineTo(apex+0.16,0); g.lineTo(apex+0.03,0.12); g.fill();
    }
    g.restore();
  }

  function paintRiverBed(bed) {
    var g = bed.sheet.getContext('2d'), left = bed.left, top = bed.top;
    var right = left+bed.w-1, bottom = top+bed.h-1;
    var scale = RIVER_BED_SCALE;
    g.setTransform(scale,0,0,scale,-bed.x*scale,-bed.y*scale);
    g.clearRect(bed.x,bed.y,bed.sheet.width/RIVER_BED_SCALE,bed.sheet.height/RIVER_BED_SCALE);
    function faceAt(r,c) {
      if (c < left || c > right || r < top || r > bottom) return 0;
      return bed.faces[(r-top)*bed.w+c-left];
    }
    var rock = buildUnifiedStonePatchPath(top,bottom,left,right,faceAt);
    if (!rock) return;

    // A single stroke for the entire wetted edge. It turns both ways
    // around a corner without layering two strips of shale on one tile.
    var edge = new Path2D(), floors = [], walls = [];
    for (var i = 0; i < bed.cells.length; i++) {
      var cell = bed.cells[i], c = cell.c, r = cell.r, mask = faceAt(r,c);
      if (!mask) continue;
      addOpenStoneFaces(rock,r,c);
      if ((mask & RIVER_TOP) && !(faceAt(r,c-1) & RIVER_TOP)) {
        var stop = c+1;
        while (faceAt(r,stop) & RIVER_TOP) stop++;
        edge.moveTo(c*TILE,r*TILE); edge.lineTo(stop*TILE,r*TILE);
        floors.push([c*TILE,r*TILE,stop*TILE]);
      }
      for (var side = RIVER_LEFT; side <= RIVER_RIGHT; side *= 2) {
        if (!(mask & side) || (faceAt(r-1,c) & side)) continue;
        var foot = r+1, wx = (side === RIVER_LEFT ? c : c+1)*TILE;
        while (faceAt(foot,c) & side) foot++;
        edge.moveTo(wx,r*TILE); edge.lineTo(wx,foot*TILE);
        walls.push([wx,r*TILE,foot*TILE,side === RIVER_LEFT ? 1 : -1]);
      }
    }
    g.save();
    g.clip(rock);
    g.fillStyle = '#36414746';
    g.fill(rock);
    g.lineCap = 'round';
    function band(size,color) {
      g.lineWidth = size; g.strokeStyle = color; g.stroke(edge);
    }
    for (var span = 57; span >= 8; span -= 3) band(span,'#21393e11');
    // Long, broken sediment lenses follow the grain of the rock through
    // the steps. Only the exposed band grows darker and more saturated.
    for (var y = top*TILE; y < (bottom+1)*TILE+5; y += 5) {
      for (var x = left*TILE-40; x < (right+1)*TILE; x += 32) {
        var a = x + tileHash01(x,y,31)*21, b = y+tileHash01(x,y,37)*5;
        var length = 10+tileHash01(x,y,38)*38, dz = 1+tileHash01(x,y,39)*6;
        var thick = 0.4+tileHash01(x,y,40)*3.1;
        g.fillStyle = tileHash01(x,y,42) < 0.54 ? '#23272948' : '#b8ae8b29';
        g.beginPath(); g.moveTo(a,b); g.lineTo(a+length*0.29,b-dz*0.7);
        g.lineTo(a+length*0.73,b-dz); g.lineTo(a+length,b-dz-2);
        g.lineTo(a+length*0.61,b-dz+thick); g.lineTo(a+length*0.23,b+thick*0.43); g.fill();
      }
    }
    // Sediment fades into the parent stone. The lower gravel is sunk
    // into the face, with only an occasional bright quartz chip.
    band(15,'#14262955');
    band(7,'#141f2399');
    g.globalAlpha = 0.63;
    for (i = 0; i < floors.length; i++) {
      var ledge = floors[i], level = ledge[1];
      for (x = Math.ceil(ledge[0]/6)*6; x < ledge[2]; x += 6) {
        var depth = 4+10*surfaceBankNoise(x,24,level);
        var size = 2+tileHash01(x,level,48)*9;
        riverStone(g,x,level+depth,size,size*0.49,x-level,Math.floor(tileHash01(x,level,54)*4.99));
        for (var j = 0; j < 3; j++) {
          g.fillStyle = j ? '#24282da3' : '#c599639e';
          g.fillRect(x+tileHash01(x,level,j)*7,level+depth+tileHash01(x,level,j+97)*5,1.1,0.64);
        }
      }
    }
    // Trim the sediment to the same cut as the terrain. Only the loose
    // cobbles below should stand proud of the waterline.
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.fill(buildVoidContourPath(Math.max(SKY_ROWS,top-1),bottom+1,left-1,right+1));
    if (top === SKY_ROWS) g.fill(buildSurfaceVoidMouthPath(left-1,right+1));
    g.restore();

    for (i = 0; i < walls.length; i++) {
      var wall = walls[i];
      riverWall(g,wall[0],wall[1],wall[2],wall[3]);
    }
    for (i = 0; i < floors.length; i++) {
      var f = floors[i];
      riverGravel(g,f[0],f[1],f[2]);
      // Gravel collects at the foot of a drop. A small sloping pile
      // softens the bend without moving the playable edge.
      var above = f[1]/TILE-1;
      if (faceAt(above,f[0]/TILE-1) & RIVER_RIGHT) riverToe(g,f[0],f[1],1);
      if (faceAt(above,f[2]/TILE) & RIVER_LEFT) riverToe(g,f[2],f[1],-1);
    }
  }

  // Scatter on world coordinates. Extending a cut to the left cannot
  // shuffle the stones to the right of it. Small chips sit between larger
  // stones, with deeper pockets of gravel in the slack water at a bend.
  function riverGravel(g,x0,y,x1) {
    for (var k = Math.floor((x0-8)/13); k*13 < x1; k++) {
      var a = k*13+tileHash01(k,y,21)*8;
      var b = (k+1)*13+tileHash01(k+1,y,21)*8;
      var x = Math.max(x0,a), w = Math.min(x1,b)-x;
      if (w < 2) continue;
      var rise = tileHash01(k,y,72), seed = k+y*17;
      var h = w*(0.36+rise*0.24), top = y+0.38-rise*2.9;
      var light = tileHash01(k,y,64);
      var tone = light > 0.91 ? 4 : Math.floor(light*4);
      riverStone(g,x+w*0.47,top+h*0.5,w+1,h,seed,tone);
      for (var j = 0; j < 5; j++) {
        var ox = tileHash01(k,y,j+91)*w;
        var chip = 1.3+tileHash01(k,y,j+171)*(j ? 3.1 : 6.4);
        var cy = top+h*(0.68+tileHash01(k,y,j+121)*0.44);
        if (j === 1) cy = y-0.4;
        riverStone(g,x+ox,cy,chip,chip*0.61,seed+j*31,Math.floor(tileHash01(k,y,j+45)*4.99));
      }
    }
  }

  function riverToe(g,x,y,dir) {
    var s = tileHash01(x,y,111);
    riverStone(g,x+dir*1.5,y-1.2,8+s*6,5+s*3,x+y,Math.floor(s*3.99));
    for (var i = 0; i < 6; i++) {
      var dx = tileHash01(x,y,i+10)*11, size = 1.6+tileHash01(y,x,i)*4;
      riverStone(g,x+dir*dx,y+dx*0.37-2.5,size,size*0.77,x+y+i,Math.floor(tileHash01(x,y,i)*4.99));
    }
  }

  function riverWall(g,x,top,end,dir) {
    for (var k = Math.floor((top-4)/8); k*8 < end; k++) {
      var a = k*8+tileHash01(x,k,80)*4;
      var b = (k+1)*8+tileHash01(x,k+1,80)*4;
      var y = Math.max(top,a), h = Math.min(end,b)-y;
      if (h < 1) continue;
      var w = 7+tileHash01(x,k,82)*14;
      var offset = tileHash01(x,k,47)*2.1;
      g.globalAlpha = 0.69+0.31*tileHash01(x,k,88);
      riverStone(g,x+dir*(w*0.5-offset),y+h*0.5,w,h+1.3,x+k,Math.floor(tileHash01(x,k,83)*3.99));
      g.globalAlpha = 1;
      riverStone(g,x+dir*1.3,y+h-0.3,3+offset,2.5+offset,x-k,k%2);
    }
  }

  // Recessed soil and fine roots sit behind the water and all diggable
  // terrain. Use the same verge for the turf and the feet of the reeds.
  function riverBankY(x) {
    return SKY_ROWS*TILE - 4 + surfaceBankNoise(x,44,51)*6 + surfaceBankNoise(x,9,67)*2;
  }

  function riverFarBank(lake,day) {
    var x0 = lake.cL*TILE, x1 = (lake.cR+1)*TILE, y = SKY_ROWS*TILE;
    var sheet = lake._riverBank;
    if (!sheet || sheet.day !== day) {
      if (!sheet) sheet = lake._riverBank = document.createElement('canvas');
      var scale = RIVER_BED_SCALE;
      sheet.width = (x1-x0)*scale; sheet.height = 42*scale;
      sheet.day = day;
      var g = sheet.getContext('2d');
      g.setTransform(scale,0,0,scale,-x0*scale,(6-y)*scale);
      var shade = g.createLinearGradient(0,y+4,0,y+34);
      shade.addColorStop(0,day ? '#221e15d9' : '#101b21da');
      shade.addColorStop(1,'#221c1400');
      g.fillStyle = shade;
      g.fillRect(x0,y+4,x1-x0,30);
      // Small fans of hanging roots in the undercut.
      for (var x = x0+4; x < x1; x += 8+tileHash01(x,y,53)*27) {
        for (var n = 0; n < 4; n++) {
          var run = (tileHash01(x,n,54)-0.5)*16;
          var drop = 10+tileHash01(x,n,55)*16;
          g.fillStyle = n ? '#211d187d' : '#95704373';
          g.beginPath(); g.moveTo(x+n,y+4);
          g.lineTo(x+n+0.8+run*0.6,y+drop*0.55);
          g.lineTo(x+n+run,y+drop);
          g.lineTo(x+n-0.4+run*0.6,y+drop*0.55); g.fill();
        }
      }
      function turf(color,base,variation,salt) {
        g.fillStyle = color;
        g.beginPath();
        for (var u = x0; u <= x1; u += 4) g.lineTo(u,riverBankY(u));
        for (u = x1; u >= x0; u -= 4)
          g.lineTo(u,riverBankY(u)+base+variation*surfaceBankNoise(u,7,salt));
        g.closePath(); g.fill();
      }
      turf(day ? '#392f22' : '#1c292b',9,5,8);
      turf(day ? '#46482a' : '#233637',4,6,7);
      turf(day ? '#636d39' : '#314644',1,5,13);
      // Broken patches of lichen and low blades catch the light.
      for (x = x0; x < x1; x += 1+tileHash01(x,17,90)*5) {
        var base = riverBankY(x)+1;
        var reach = tileHash01(x,y,74)*5;
        g.fillStyle = day ? (reach > 2 ? '#88924b' : '#a0a85b') : '#526359';
        g.beginPath(); g.moveTo(x-2,base); g.lineTo(x+1,base-reach*0.46);
        g.lineTo(x+reach+1,base); g.lineTo(x+0.5,base+0.9); g.fill();
      }
    }
    ctx.drawImage(sheet,x0,y-6,x1-x0,42);
  }
