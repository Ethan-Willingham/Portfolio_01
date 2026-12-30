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

  // Shadow, body, lit face and a small wet glint. Pick colours in groups:
  // most pieces split off the same slate, with a few warmer inclusions.
  var riverStoneTones = [
    ['#1c2a30','#425856','#71857b','#afc2ad'],
    ['#1a292f','#3d515b','#667b82','#9eb6b8'],
    ['#35352f','#706c57','#a39774','#d5c89d'],
    ['#252e35','#50595f','#818584','#bec1b4'],
    ['#382e29','#735747','#a47c5d','#ccaa82'],
    ['#151f29','#2b3943','#475964','#809699']
  ];

  function riverStone(g,x,y,w,h,seed,tone) {
    var p = riverStoneTones[tone];
    var rand = hollowSeed(tileHash01(Math.round(x*5),Math.round(y*5),seed)*4294967295);
    var shape = rand(), tiny = Math.max(w,h) < 4;
    var tilt = (rand()-0.5)*(tiny ? 1.5 : 0.55);
    g.save();
    g.translate(x,y);
    g.rotate(tilt);
    g.scale(w,h);
    g.translate(-0.5,-0.5);

    // At grain size a cut face and its shadow survive downsampling better
    // than the full set of facets. Some splinters taper almost to a point.
    if (tiny) {
      var tip = 0.15+rand()*0.69;
      hollowPoly(g,[0,0.65,tip,0,1,0.31+rand()*0.44,0.68,1,0.19,0.9],p[0]);
      hollowPoly(g,[0,0.65,tip,0,0.86,0.34,0.26+rand()*0.5,0.65],p[shape < 0.18 ? 3 : 2]);
      g.restore();
      return;
    }

    // Worn cobbles have broad curved shoulders. Slate breaks along a
    // bedding plane, while fractured chunks keep one steep, chipped end.
    var round = shape < 0.36, slab = shape > 0.72;
    var l = 0.04+rand()*0.2, r = 0.77+rand()*0.19;
    var a = l+rand()*(slab ? 0.12 : 0.38), b = a+(r-a)*(slab ? 0.95 : 0.23+rand()*0.65);
    var peak = rand()*0.16, rise = slab ? 0.04 : rand()*0.22;
    var left = 0.25+rand()*0.36, right = 0.24+rand()*0.33;
    var foot = 0.22+rand()*0.44, bevel = 0.53+rand()*0.26;
    // Short contact shadow. Broad stones settle into the fines below.
    hollowPoly(g,[-0.06,0.68,0.47,0.49,1.04,0.64,1.09,0.9,foot,1.16,0.07,1.01],'#0c151d78');
    // The same outline clips the facets, the strata and the crown.
    g.beginPath();
    if (round) {
      g.moveTo(0,0.57);
      g.bezierCurveTo(0,left*0.37,a*0.6,0,(a+b)*0.5,0);
      g.bezierCurveTo(b+0.14,0,1,right*0.66,1,0.61);
      g.bezierCurveTo(1,0.9,r,1,foot,1);
      g.quadraticCurveTo(0,1,0,0.57);
    } else {
      g.moveTo(0,left);
      g.lineTo(a,peak); g.lineTo(b,0);
      if (!slab && rand() < 0.6) {
        g.lineTo(b+0.03,0.17); g.lineTo(r,0.21);
      }
      g.lineTo(1,right); g.lineTo(0.9+rand()*0.1,0.81);
      g.lineTo(r,0.91+rand()*0.09); g.lineTo(l,0.96);
      g.lineTo(rand()*l,0.66);
    }
    g.closePath();
    g.fillStyle = p[0]; g.fill();
    g.clip();
    var split = 0.24+rand()*0.45;
    hollowPoly(g,[-0.1,0.58,0,-0.1,1,-0.1,1,bevel-0.1,
      r,bevel,foot,0.87,0.1,0.72],p[1]);
    hollowPoly(g,[b,0,r,right,1.1,right-0.1,1,0.87,foot,0.87,
      split+0.15,bevel-0.17],'#14233456');
    if (round) {
      g.fillStyle = p[2]; g.beginPath();
      g.moveTo(0,0.61); g.quadraticCurveTo(split,0.24,r,0.25+rise);
      g.lineTo(b,0); g.lineTo(0,0); g.fill();
    } else {
      hollowPoly(g,[0,left,a,peak,b,0,r,rise+0.16,split,0.24+rise,l,0.55],p[2]);
    }
    if (Math.max(w,h) > 7) {
      if (slab) {
        var seam = 0.43+rand()*0.22;
        hollowPoly(g,[0,seam,split,seam-0.08,1,seam-0.03,split,seam+0.04],p[0]);
      } else if (rand() < 0.54) {
        hollowPoly(g,[0.08,0.57,split,0.3,split+0.12,0.48,foot,0.67],'#c8c2a323');
      }
      if (rand() < 0.68) {
        hollowPoly(g,[a*0.31,0.24,a,peak*0.55,b,0.07,a+0.06,0.15+rise*0.55],p[3]);
      }
      // Small inclusions, left at grain scale even on the largest stones.
      for (var i = 0; i < 4; i++) {
        g.fillStyle = i === 0 ? '#d4cda563' : '#0f212c51';
        g.fillRect(rand(),rand()*0.63+0.12,(0.4+rand()*0.8)/w,0.45/h);
      }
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
        var depth = 4+8*surfaceBankNoise(x,24,level)+tileHash01(x,level,43)*5;
        var grain = tileHash01(x,level,48);
        var size = 1.6+grain*grain*6.4;
        var tone = Math.min(5,Math.floor(tileHash01(x,level,54)*6));
        riverStone(g,x+tileHash01(x,level,33)*4,level+depth,size,size*(0.4+grain*0.32),x-level,tone);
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

  // Divide the ledge into irregular groups anchored in the world. Leave
  // some low stretches of grit between the larger stones. Trimming one
  // end of a ledge never re-rolls the rest of it.
  function riverGravel(g,x0,y,x1) {
    for (var k = Math.floor((x0-10)/18); k*18 < x1; k++) {
      var a = k*18+tileHash01(k,y,21)*10;
      var b = (k+1)*18+tileHash01(k+1,y,21)*10;
      var start = Math.max(a,x0), end = Math.min(b,x1), span = end-start;
      if (span < 1) continue;
      var rand = hollowSeed(tileHash01(k,y,620)*4294967295);
      var seed = k+y*17, bank = surfaceBankNoise(a,39,y);
      var tone = Math.floor(rand()*4), low = rand() < 0.22;
      var x = start, level = y+1.6-bank*3.4;
      // A second course of half-buried pebbles ties loose stones into
      // the bank. Use a separate stream so changing grit cannot move them.
      var grit = hollowSeed(tileHash01(k,y,185)*4294967295);
      g.globalAlpha = 0.68;
      for (var u = start+1; u < end; u += 2+grit()*4) {
        var chip = 2.2+grit()*5.5, depth = (low ? 2 : 4)+grit()*3;
        riverStone(g,u,level+depth,chip,chip*(0.39+grit()*0.35),k+u,grit()<0.42 ? tone : 5);
      }
      g.globalAlpha = 1;
      while (x < end-1) {
        var size = rand(), w = Math.min(end-x,low ? 2+size*5 : 4+size*size*12);
        var h = Math.min(10,w*(0.37+rand()*0.48));
        var top = Math.max(y-3.7,level+rand()*2-h*0.24);
        riverStone(g,x+w/2,top+h/2,w+0.8,h,seed++,rand()<0.57 ? tone : (rand()<0.8 ? 5 : 4));
        x += w+rand()*0.84;
      }
      // Small grains settle against one end of a group or in a hollow.
      var count = Math.floor(2+rand()*span*0.57), pile = rand();
      for (var j = 0; j < count; j++) {
        var ox = (pile*0.44+rand()*0.56)*span;
        chip = 1.1+rand()*rand()*4.3;
        depth = (low ? 2 : 4)+rand()*4.5;
        if (j === 0) { ox = span-0.7; depth = 1.3; }
        riverStone(g,start+ox,level+depth,chip,chip*(0.45+rand()*0.55),seed++,Math.floor(rand()*6));
      }
    }
  }

  function riverToe(g,x,y,dir,rim) {
    var rand = hollowSeed(tileHash01(x,y,111)*4294967295);
    var reach = rim ? 13+rand()*10 : 8+rand()*5;
    var height = rim ? 7+rand()*5 : 3+rand()*2;
    // Interlock the big foot stone with one or two smaller neighbours.
    // The fan changes slope at each bend and thins into loose shingle.
    var w = 8+height*0.7;
    riverStone(g,x+dir*1.7,y-height*0.4,w,height*1.24,x-y,rand()<0.5 ? 1 : 3);
    var count = 6+Math.floor(rand()*(rim ? 9 : 4));
    for (var i = 0; i < count; i++) {
      var run = rand(), depth = (1-run)*(1-run)*height;
      var size = i === 0 ? 7+rand()*5 : 1.8+rand()*(6-run*2);
      var dx = i ? run*reach : w*0.6;
      var dy = i ? 0.7+rand()*3.4-depth : -1;
      riverStone(g,x+dir*dx,y+dy,size,size*(0.5+rand()*0.43),x+y+i,Math.floor(rand()*6));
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

  // Wedged stones along the ceiling and vertical walls. Place them in
  // world axes so a turn in the wall never flips the direction of light.
  function riverRockRim(g,rim,faceAt) {
    for (var i = 0; i < rim.length; i++) {
      var b = rim[i];
      if (!faceAt(b.r,b.c)) continue;
      var rand = hollowSeed(tileHash01(b.r,b.c,523+b.dx)*4294967295);
      var x = (b.c+0.5-b.dx*0.5)*TILE, y = (b.r+0.5-b.dy*0.5)*TILE;
      var wall = b.dx !== 0;
      // Insert dark flakes in the joints before setting the exposed
      // stones. Leave an occasional bare break along the same stratum.
      g.globalAlpha = 0.64;
      var shale = hollowSeed(tileHash01(b.r,b.c,645+b.dx)*4294967295);
      for (var u = -12; u < 14; u += 4+shale()*8) {
        var reach = Math.min(2*(16-Math.abs(u)),4+shale()*11);
        var inset = 1.5+shale()*5;
        riverStone(g,x-b.dy*u+b.dx*inset,y+b.dx*u+b.dy*inset,
          wall ? inset : reach,wall ? reach : inset,b.r+b.c+u,shale()<0.6 ? 5 : 0);
      }
      g.globalAlpha = 1;
      for (var a = -TILE/2; a < TILE/2-1;) {
        var w = Math.min(TILE/2-a,4+rand()*rand()*16);
        var h = Math.min(w*1.04,2.8+rand()*7.9);
        var into = h*(0.18+rand()*0.32), along = a+w*0.5;
        var tone = rand() < 0.48 ? 5 : rand() < 0.52 ? 3 : 1;
        var cx = x+b.dx*into-b.dy*along, cy = y+b.dy*into+b.dx*along;
        riverStone(g,cx,cy,wall ? h : w+1,wall ? w+1 : h,b.r*79+b.c+a,tone);
        var chips = 1+Math.floor(rand()*w*0.39);
        for (var n = 0; n < chips; n++) {
          var size = 1.3+rand()*3.3, at = (rand()-0.5)*w, d = rand()*h*0.6;
          riverStone(g,cx+b.dx*d-b.dy*at,cy+b.dy*d+b.dx*at,
            size,size*(0.5+rand()*0.45),b.r+b.c+n+a,rand()<0.54 ? tone : 0);
        }
        a += w+rand()*1.8;
      }
    }
  }

  function riverDrop(g,x,top,end,dir) {
    var rand = hollowSeed(tileHash01(x,top,527)*4294967295);
    for (var y = top; y < end-1;) {
      var h = Math.min(4+rand()*10,end-y), w = 5+rand()*10;
      var toe = (y-top)/(end-top), inset = 0.32+rand()*0.24-toe*0.17;
      riverStone(g,x+dir*w*inset,y+h*0.49,w,h+1,x+y,rand() < 0.7 ? 1 : 0);
      var count = 1+Math.floor(rand()*h*0.48);
      for (var n = 0; n < count; n++) {
        var chip = 1.6+rand()*4.6;
        riverStone(g,x+dir*rand()*6,y+rand()*h,chip,chip*(0.44+rand()*0.49),x-y+n,Math.floor(rand()*6));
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
