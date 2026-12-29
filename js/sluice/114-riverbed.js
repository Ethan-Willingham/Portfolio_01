  /* ---- River gravel and exposed banks ---- */
  // Each lake owns one small painting. The stone shell extends one row
  // under the foot of each step. A cut can expose that stone as a new
  // ledge, or remove the lip and leave the surrounding dirt bare.
  var RIVER_BED_SCALE = 3, RIVER_BED_PAD = 4;
  var RIVER_STONE = 1, RIVER_TOP = 2, RIVER_LEFT = 4, RIVER_RIGHT = 8;
  function riverBedLayout(site) {
    var lake = site.rainFed, left = lake ? site.cL - 1 : site.c - 1;
    var top = lake ? SKY_ROWS : site.r - 1, width = lake ? site.cR - left + 2 : site.w + 2;
    var height = lake ? site.d + 1 : site.h + 2, cells = [];
    function floorAt(i) {
      if (!lake) return i > 0 && i < width-1 ? 1+watershedShapes[site.kind].bed[i-1] : -1;
      return i >= 0 && i < width ? rainLakeDepth(site,left+i) : -1;
    }
    // No gravel on the back of a wall facing an unrelated cave. Include
    // the corner stones that can become part of this bed after a cut.
    function base(i) {
      if (!lake || i < 0 || i >= width) return floorAt(i);
      return Math.max(floorAt(i),floorAt(i-1),floorAt(i+1));
    }
    for (var i = lake ? 0 : 1; i < (lake ? width : width-1); i++) {
      var end = base(i);
      for (var j = floorAt(i); j <= end; j++) {
        cells.push({ r:top+j, c:left+i, index:j*width+i,
          west:j <= base(i-1), east:j <= base(i+1) });
      }
    }
    // The other stones of an aquifer carry a wet rim, never a strip of
    // gravel on the roof. A corner can have two inward-facing surfaces.
    var rim = null;
    if (!lake) {
      for (i = 0; i < site.faces.length; i++) {
        var b = site.faces[i];
        if (b.dy <= 0) cells.push({ r:b.r, c:b.c, index:(b.r-top)*width+b.c-left, rim:true });
      }
      rim = site.seal.filter(function (b) {
        return b.dy <= 0 && b.r-top !== floorAt(b.c-left);
      });
    }
    var sheet = document.createElement('canvas');
    sheet.width = (width*TILE+RIVER_BED_PAD*2)*RIVER_BED_SCALE;
    sheet.height = (height*TILE+RIVER_BED_PAD*2)*RIVER_BED_SCALE;
    return { sheet:sheet, left:left, top:top, w:width, h:height, cells:cells, rim:rim,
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
        if (!cell.rim && bed.air[at-stride]) face |= RIVER_TOP;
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
    // Let the shading round the bend onto adjoining stone. The faces
    // themselves still belong exclusively to the surviving seal.
    var rock = buildUnifiedStonePatchPath(top,bottom,left,right,bed.rim ? function (r,c) {
      return terrainKindAt(r,c) === 'stone';
    } : faceAt);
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
    g.lineCap = 'round';
    function band(size,color) {
      g.lineWidth = size; g.strokeStyle = color; g.stroke(edge);
    }
    if (bed.rim) {
      // Build the opacity from distance to the lip, not the rectangular
      // outline of the supporting tiles. Shale disappears into dry stone.
      for (i = 0; i < bed.rim.length; i++) {
        var b = bed.rim[i];
        if (!faceAt(b.r,b.c)) continue;
        var mx = (b.c+0.5-b.dx*0.5)*TILE, my = (b.r+0.5-b.dy*0.5)*TILE;
        edge.moveTo(mx+b.dy*TILE/2,my-b.dx*TILE/2);
        edge.lineTo(mx-b.dy*TILE/2,my+b.dx*TILE/2);
      }
      for (var span = 56; span >= 4; span -= 2) band(span,'#23373f12');
      g.globalCompositeOperation = 'source-atop';
    } else {
      g.fillStyle = '#36414746';
      g.fill(rock);
      for (span = 57; span >= 8; span -= 3) band(span,'#21393e11');
    }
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
    // Trim the sediment to the same cut as the terrain. Only the chipped
    // rim and loose cobbles below should stand proud of the waterline.
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.fill(buildVoidContourPath(Math.max(SKY_ROWS,top-1),bottom+1,left-1,right+1));
    if (top === SKY_ROWS) g.fill(buildSurfaceVoidMouthPath(left-1,right+1));
    g.restore();

    if (bed.rim) {
      riverStoneContact(g,bed.cells,faceAt);
      riverRockRim(g,bed.rim,faceAt);
    }
    for (i = 0; i < walls.length; i++) {
      var wall = walls[i];
      if (bed.rim) riverDrop(g,wall[0],wall[1],wall[2],wall[3]);
      else riverWall(g,wall[0],wall[1],wall[2],wall[3]);
    }
    for (i = 0; i < floors.length; i++) {
      var f = floors[i];
      riverGravel(g,f[0],f[1],f[2]);
      // Gravel collects at the foot of a drop. A small sloping pile
      // softens the bend without moving the playable edge.
      var above = f[1]/TILE-1;
      if (faceAt(above,f[0]/TILE-1) & RIVER_RIGHT) riverToe(g,f[0],f[1],1,bed.rim);
      if (faceAt(above,f[2]/TILE) & RIVER_LEFT) riverToe(g,f[2],f[1],-1,bed.rim);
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

  function riverToe(g,x,y,dir,rim) {
    var s = tileHash01(x,y,111);
    if (rim) {
      // A fan of rubble sits in front of the sharp inside corner. Keep
      // the tallest pieces up against the bank, well below the next ledge.
      riverStone(g,x+dir*2,y-5,13+s*6,11+s*5,x-y,1);
      riverStone(g,x+dir*9,y-2,11+s*7,7+s*4,x+y+7,s < 0.45 ? 3 : 0);
      for (var n = 0; n < 10; n++) {
        var run = tileHash01(x,y,n+181);
        var w = 2+tileHash01(x,y,n+62)*5;
        riverStone(g,x+dir*run*21,y-7+run*8,w,w*0.6,x-y+n,Math.floor(tileHash01(x,y,n+67)*4.99));
      }
    }
    riverStone(g,x+dir*1.5,y-1.2,8+s*6,5+s*3,x+y,Math.floor(s*3.99));
    for (var i = 0; i < 6; i++) {
      var dx = tileHash01(x,y,i+10)*11, size = 1.6+tileHash01(y,x,i)*4;
      riverStone(g,x+dir*dx,y+dx*0.37-2.5,size,size*0.77,x+y+i,Math.floor(tileHash01(x,y,i)*4.99));
    }
  }

  // Partly buried chips break up the long steps between earth and rock.
  // Stay on the joint between two solids, clear of ore and drilled air.
  function riverStoneContact(g,cells,faceAt) {
    for (var i = 0; i < cells.length; i++) {
      var r = cells[i].r, c = cells[i].c;
      if (!faceAt(r,c)) continue;
      for (var side = 0; side < 4; side++) {
        var dx = side === 0 ? 1 : side === 2 ? -1 : 0;
        var dy = side === 1 ? 1 : side === 3 ? -1 : 0;
        if (terrainKindAt(r+dy,c+dx) !== 'dirt') continue;
        var rand = hollowSeed(tileHash01(r,c,394+side)*4294967295);
        g.save();
        g.translate((c+0.5+dx*0.5)*TILE,(r+0.5+dy*0.5)*TILE);
        g.rotate(Math.atan2(-dx,dy));
        for (var a = 5-TILE/2+rand()*10; a < TILE/2-3; a += 4+rand()*13) {
          var w = Math.min(5+rand()*9,TILE/2-a+3), h = 3+rand()*6;
          var base = 0.5+rand()*2;
          hollowPoly(g,[a-3,-2,a+1,-h,a+w,-h*0.4,a+w-2,base,a+2,base+0.4],'#372e283e');
          g.globalAlpha = 0.28+rand()*0.25;
          riverStone(g,a,-h*0.2,w*0.64,h*0.68,a+c,rand() < 0.7 ? 3 : 4);
          riverStone(g,a+2,base-0.5,2+rand()*2,1+rand(),r-a,2);
          g.globalAlpha = 1;
        }
        g.restore();
      }
    }
  }

  // Thin caps of fractured slate above the pool. Only the inward face
  // catches reflected light. Let the parent rock show between the facets.
  function riverRockRim(g,rim,faceAt) {
    for (var i = 0; i < rim.length; i++) {
      var b = rim[i];
      if (!faceAt(b.r,b.c)) continue;
      g.save();
      g.translate((b.c+0.5-b.dx*0.5)*TILE,(b.r+0.5-b.dy*0.5)*TILE);
      g.rotate(Math.atan2(-b.dx,b.dy));
      var rand = hollowSeed(tileHash01(b.r,b.c,523+b.dx)*4294967295);
      if (rand() < 0.5) g.scale(-1,1);
      for (var a = -TILE/2; a < TILE/2-1;) {
        var w = Math.min(TILE/2-a,5+rand()*16), h = 2+rand()*8;
        var end = a+w, lip = a+w*(0.17+rand()*0.39), cut = end-w*0.21;
        var drop = 0.4+rand()*4.4;
        hollowPoly(g,[a,1,a+1,h*0.75,lip,h,cut,h*0.74,end+1,0,
          cut,-drop,lip,-drop-0.8,a,-1],'#202e36');
        hollowPoly(g,[a,1,a+1,h*0.75,lip,h,cut,h*0.74,end,1,
          cut,0,lip,-drop*0.42],'#415052');
        hollowPoly(g,[a+1,h*0.75,lip,h,cut,h*0.74,lip-1,h*0.52],
          rand() < 0.6 ? '#69706b' : '#767568');
        hollowPoly(g,[a,1,lip,-drop*0.42,cut,0,end,1,lip,1],'#627977');
        for (var n = 0; n < 3; n++) {
          var size = rand()*3+1.5;
          riverStone(g,a+rand()*w,rand()*h+1,size,size*0.66,b.r+b.c+n+a,rand()<0.5 ? 0 : 1);
        }
        a = end;
      }
      g.restore();
    }
  }

  // Where a shelf breaks, vary the thickness, tilt and spacing of the
  // exposed strata. Large stones key into the wall behind the small chips.
  function riverDrop(g,x,top,end,dir) {
    var rand = hollowSeed(x*527+top);
    for (var y = top; y < end-1;) {
      var h = Math.min(5+rand()*9,end-y), w = 8+rand()*11;
      var toe = (y-top)/(end-top), inset = 0.32+rand()*0.24-toe*0.17;
      riverStone(g,x+dir*w*inset,y+h*0.49,w,h+1,x+y,rand() < 0.7 ? 1 : 0);
      for (var n = 0; n < 4; n++) {
        var chip = 2+rand()*5;
        riverStone(g,x+dir*(rand()*6-2),y+rand()*h,chip,chip*0.68,x-y+n,Math.floor(rand()*3.99));
      }
      y += h;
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
