  // Lunar section. Geology is a continuous painting, separate from the
  // collision grid. Only a freshly exposed rim or a find knows about tiles.
  // Atlases are small and lazy. No work in the valley or on an ordinary boot.
  var lunarRockSheets = [], lunarRimSheets = [], lunarSampleSheet, lunarSeams;
  var lunarTones = [
    ['#0d101b','#111522','#191e2f','#1c2234','#23293b','#2a3144','#353b4b'], // wall
    ['#272e42','#494d63','#61687b','#73798b','#9298a5','#b7bbc1','#e6e5df'], // dust
    ['#1b2031','#2e344c','#414762','#505671','#646982','#80879d','#b4baca'], // basalt
    ['#0b1e3b','#143c6a','#235f9c','#328dc0','#50cfe8','#94f8f2','#f1fffb'], // ice
    ['#321622','#69271b','#a54617','#ea7a20','#ffae33','#ffe676','#fffbce'], // sunstone
    ['#170e30','#321e60','#5633a0','#8850df','#b780ff','#ebaafa','#fff3fa'], // star glass
    ['#141622','#262737','#343643','#404050','#575765','#817e80','#b8aca3']  // iron
  ];

  // Crisp scanlines, including the shared edges of two adjoining facets.
  function lunarFacet(g, ink, points) {
    var lo = points[1], hi = lo, n = points.length;
    for (var i = 3; i < n; i += 2) {
      lo = Math.min(lo, points[i]); hi = Math.max(hi, points[i]);
    }
    g.fillStyle = ink;
    for (var y = lo; y < hi; y++) {
      var a = Infinity, b = -Infinity;
      for (var j = n-2, k = 0; k < n; j = k, k += 2) {
        var y0 = points[j+1], y1 = points[k+1];
        if ((y0 > y) === (y1 > y)) continue;
        var x = points[j] + (y+0.5-y0)*(points[k]-points[j])/(y1-y0);
        a = Math.min(a,x); b = Math.max(b,x);
      }
      if (b > a) g.fillRect(Math.round(a),y,Math.round(b)-Math.round(a),1);
    }
  }

  // Broken strata follow long folds. Clasts and fractures wrap at the sheet
  // edges, so the faces continue through the next column and the next row.
  function lunarRockSheet(kind) {
    var sheet = document.createElement('canvas'), p = lunarTones[kind];
    var wall = !kind, dust = kind === 1, iron = kind === 6;
    var w = sheet.width = iron ? 256 : 512, h = sheet.height = iron ? 128 : 256;
    var g = sheet.getContext('2d'), spacing = wall ? 32 : 16;
    g.fillStyle = p[2]; g.fillRect(0,0,w,h);
    for (var i = 0; i < h/spacing; i++) {
      var phase = tileHash01(i,4,47)*6.28;
      for (var x = 0; x < w; x++) {
        var u = x * Math.PI * 2 / w;
        var arc = 6*Math.sin(2*u) + 5*Math.sin(4*u+phase) + 2*Math.cos(9*u-phase);
        var y = i*spacing + Math.round(arc + 1.5*tileHash01(x>>2,i,32));
        var lip = 3*Math.cos(5*u+phase)+2*Math.sin(16*u+phase);
        var height = Math.round(spacing*0.39 + 1.4*lip);
        g.fillStyle = p[3];
        g.fillRect(x,y,1,height);
        if (y < 0) g.fillRect(x,y+h,1,height);
        if (y+height > h) g.fillRect(x,y-h,1,height);
        if (lip > 2) {
          g.fillStyle = p[1];
          g.fillRect(x,(y+h-1)%h,1,1);
        }
      }
    }
    function clast(x,y,rx,ry,tone,seed) {
      var dx = Math.round(rx*0.5), dy = Math.max(1,Math.round(ry*0.6));
      var m = Math.floor(seed*rx)-dx;
      lunarFacet(g,p[tone],[x-rx,y,x+m,y-ry,x+rx,y-dy,x+dx,y+dy,x-dx,y+ry]);
      lunarFacet(g,p[tone+1],[x-rx,y,x+m,y-ry,x+rx,y-dy,x+m,y]);
      if (seed > 0.63) {
        lunarFacet(g,p[tone-1],[x+m,y,x+rx,y-dy,x+dx,y+dy,x-dx,y+ry]);
      }
    }
    var count = wall ? 140 : (iron ? 152 : (dust ? 920 : 615));
    for (i = 0; i < count; i++) {
      x = Math.floor(w*tileHash01(i,6,271)); y = Math.floor(h*tileHash01(i,2,274));
      var size = Math.pow(tileHash01(i,3,69),3);
      var rx = wall ? 12+Math.floor(30*size) : 2+Math.floor((dust ? 9 : 18)*size);
      var ry = iron ? Math.ceil(rx/4) : Math.max(1,Math.round(rx*(0.22+tileHash01(i,4,76)*0.53)));
      var seed = tileHash01(i,6,197);
      var tone = seed < 0.28 ? 1 : (seed < 0.85 ? 2 : 3);
      if (dust && rx <= 4 && seed > 0.95) tone = 4;
      var wx = x < rx ? w : (x+rx > w ? -w : 0);
      var wy = y < ry ? h : (y+ry > h ? -h : 0);
      clast(x,y,rx,ry,tone,seed);
      if (wx) clast(x+wx,y,rx,ry,tone,seed);
      if (wy) clast(x,y+wy,rx,ry,tone,seed);
      if (wx && wy) clast(x+wx,y+wy,rx,ry,tone,seed);
    }
    lunarRockSheets[kind] = sheet;
    return sheet;
  }

  // A sun-bleached lip over compacted powder, a much thinner chipped highlight
  // inside shafts, and an occlusion line on undersides and right faces.
  function lunarRimSheet(kind) {
    var sheet = document.createElement('canvas'), p = lunarTones[kind];
    sheet.width = 16*TILE; sheet.height = 4*TILE;
    var g = sheet.getContext('2d');
    for (var face = 0; face < 4; face++) {
      for (var i = 0; i < 16; i++) {
        g.save();
        g.translate((i+0.5)*TILE,(face+0.5)*TILE);
        g.rotate(face*Math.PI/2); g.translate(-TILE/2,-TILE/2);
        var top = face === 0, lit = top || face === 3;
        var wide = top && kind === 1;
        for (var x = 0; x < TILE; x++) {
          var u = i*TILE+x;
          var chips = tileHash01(u>>2,face,189), grain = tileHash01(u,face,231);
          var lip = Math.floor((wide ? 7 : 2) + 2*chips + 1.8*grain + (wide ? 2.1*Math.sin(u*0.21) : 0));
          g.fillStyle = p[lit ? 4 : 1]; g.fillRect(x,0,1,lip);
          g.fillStyle = p[lit ? 5 : 0]; g.fillRect(x,0,1,Math.floor(lip*0.55));
          if (top && chips+grain > 0.58) {
            g.fillStyle = p[6]; g.fillRect(x,0,1,wide && chips > 0.45 ? 2 : 1);
          }
          if (chips > 0.75 && grain > 0.2) {
            g.fillStyle = p[lit ? 2 : 0]; g.fillRect(x,lip-1,1,2);
          }
        }
        if (wide && tileHash01(i,4,105) > 0.38) {
          var a = 3 + Math.floor(tileHash01(i,3,99)*14);
          g.fillStyle = p[6]; g.fillRect(a,3,8,2);
          g.fillStyle = p[3]; g.fillRect(a-1,2,8,2);
          g.fillStyle = p[2]; g.fillRect(a,2,4,1);
          g.fillStyle = p[4]; g.fillRect(a+10,2,2,1);
        }
        g.restore();
      }
    }
    lunarRimSheets[kind] = sheet;
    return sheet;
  }

  // Keep the hand specimen and the seam recognizable at both scales.
  function lunarPaintSample(g,kind,v) {
    var p = lunarTones[kind];
    function face(tone, points) { lunarFacet(g,p[tone],points); }
    function dot(tone,x,y,w,h) { g.fillStyle = p[tone]; g.fillRect(x,y,w,h); }

    // Needle ice. The asymmetric roof catches the light on the left.
    function spire(x,y,lean,h,w) {
      var a = x+lean, b = y-h;
      face(0,[x-w,y-1,a-w-1,b+4,a,b-1,a+w+1,b+4,x+w,y-1,x,y+2]);
      face(2,[x-w+1,y-2,a-w,b+4,a,b,a+w,b+4,x+w-1,y-1,x,y+1]);
      face(4,[x-w+1,y-2,a-w,b+4,a+1,b+6,x,y]);
      face(5,[a-w,b+4,a,b,a+w,b+4,a+1,b+6]);
      face(6,[a-w,b+4,a,b,a+1,b+6]);
      face(3,[x,y,a+1,b+6,a+w,b+4]);
      face(5,[a-w+1,b+5,a-w+2,b+5,x-1,y-3,x-2,y-3]);
      dot(5,a+1,b+6,1,3);
    }

    // Broken metal and powder clasts share the sunstone's broad facets.
    function nugget(x,y,w,h) {
      var a = x-w, b = y-h, c = x+w, d = y+h;
      face(0,[a-1,y-2,x-2,b-1,c-1,b+1,c+1,y+1,x+2,d+1,a+1,d-1]);
      face(2,[a,y-2,x-2,b,c-2,b+2,c,y+1,x+2,d,a+2,d-2]);
      face(3,[a,y-2,x-2,b,x+2,y,x+2,d,a+2,d-2]);
      face(4,[x-2,b,c-2,b+2,x+2,y,a,y-2]);
      face(5,[x-2,b,c-2,b+2,x-2,b+3,a,y-2]);
      face(1,[x+2,y,c,y+1,x+2,d,a+2,d-2]);
      face(4,[x+2,y,c,y+1,x+2,d]);
      dot(6,x-2,b+1,3,1); dot(5,a+1,y-1,1,2);
      dot(3,x,d-2,2,1);
    }
    var d = v%3-1, z = v<3 ? 1 : -1;
    var shift = v === 1 ? 0 : Math.round(5*tileHash01(v,kind,7))-2;
    g.save(); g.translate(shift, v === 1 ? 0 : d*2);
    if (kind === 3) {
      if (v !== 3) spire(17,22,6+d,13-3*z,4);
      if (v !== 5) spire(13,24,-5+d,12+4*d,4);
      spire(15-3*d,25,8*d,20+z,5);
      if (v !== 2) spire(19+2*d,25,3-z*2,10+2*d,3);
      dot(4,7,24,2,2); dot(5,7,24,1,1);
    } else if (kind === 5) {
      var u = 16+6*d, a = 16-5*z;
      if (v === 0 || v === 5) spire(21,23,2,16,4);
      if (v === 2 || v === 3) spire(12,22,-4,14,4);
      face(1,[5,14,10,9,u,3,27,13,23,21,a,29,6,20]);
      face(3,[6,14,u,4,26,13,a,27]);
      face(5,[6,14,u,4,14,13]);
      face(4,[14,13,u,4,26,13]);
      face(1,[14,13,26,13,a,27]);
      face(2,[6,14,14,13,a,27]);
      face(0,[14,13,u,8,21,14,a,22]);
      face(3,[14,13,u,8,17,14,a,22]);
      face(5,[21,14,26,13,a,27]);
      face(4,[6,14,10,15,a,27]);
      dot(6,13,10,1,7); dot(6,10,13,7,1);
      dot(5,19,8,2,1); dot(6,20,9,2,1);
      dot(5,6,21,2,2); dot(4,24,6,2,2); dot(6,24,6,1,1);
    } else {
      if (v !== 2) nugget(10,13+3*z,5,5);
      if (v !== 4) nugget(20,12,6,5+d);
      nugget(15+d,18-z,8+d,7+d);
      if (v !== 0) nugget(23,21+d,4,4);
      dot(4,6,22,3,2); dot(5,7,22,1,1);
    }
    g.restore();
  }

  // Ore in a run shares one broken vein. Each half terminates exactly on
  // the tile boundary. Taking a single specimen severs both sides at once.
  function lunarBuildSeams() {
    var sheet = document.createElement('canvas');
    sheet.width = 12*TILE; sheet.height = 3*TILE;
    var g = sheet.getContext('2d');
    for (var kind = 3; kind <= 5; kind++) {
      var p = lunarTones[kind];
      for (var i = 0; i < 12; i++) {
        var side = i%4, j = Math.floor(i/4);
        var x = 16+(j-1)*(side >= 2 ? -6 : 6), w = 2+j;
        g.save(); g.translate((i+0.5)*TILE,(kind-2.5)*TILE);
        g.rotate(side*Math.PI/2); g.translate(-TILE/2,-TILE/2);
        lunarFacet(g,p[0],[x-w,0,x+w,0,21,11,19,16,6,17]);
        lunarFacet(g,p[1],[x-w+1,0,x+w-1,0,19,10,15,16,7,16]);
        lunarFacet(g,p[2],[x-1,0,x+1,0,15,8,9,14]);
        lunarFacet(g,p[3],[x-4,6,x-2,3,9,13]);
        lunarFacet(g,p[2],[19,5,28,11,20,9]);
        lunarFacet(g,p[4],[19,6,24,9,20,9]);
        g.restore();
      }
    }
    lunarSeams = sheet;
    return sheet;
  }

  function lunarSamples() {
    var sheet = document.createElement('canvas');
    sheet.width = 6*TILE; sheet.height = 5*TILE;
    var g = sheet.getContext('2d');
    for (var kind = 1; kind <= 5; kind++) {
      if (kind >= 3) {
        var glow = g.createRadialGradient(16,16,4,16,16,13);
        glow.addColorStop(0,lunarTones[kind][4]+'58');
        glow.addColorStop(1,lunarTones[kind][4]+'00');
        g.fillStyle = glow;
      }
      for (var i = 0; i < 6; i++) {
        g.save(); g.translate(i*TILE,(kind-1)*TILE);
        if (kind >= 3) g.fillRect(0,0,TILE,TILE);
        lunarPaintSample(g,kind,i);
        g.restore();
      }
    }
    lunarSampleSheet = sheet;
    return sheet;
  }

  function drawLunarSample(kind,x,y,size) {
    ctx.drawImage(lunarSampleSheet || lunarSamples(),TILE+3,(kind-1)*TILE+3,26,26,x,y,size,size);
  }

  function drawLunarWall(c,r,x,y,depth) {
    var sheet = lunarRockSheets[0] || lunarRockSheet(0);
    ctx.drawImage(sheet,(c&15)*TILE,(r&7)*TILE,TILE,TILE,x,y,TILE,TILE);
  }

  function drawLunarRock(c,r,x,y,depth,kind,edges,t) {
    var sample = kind >= 3 && kind <= 5;
    var host = sample ? (depth < 6 ? 1 : 2) : kind;
    var sheet = lunarRockSheets[host] || lunarRockSheet(host);
    var sx = (c*TILE)&(sheet.width-1), sy = (r*TILE)&(sheet.height-1);
    ctx.drawImage(sheet,sx,sy,TILE,TILE,x,y,TILE,TILE);
    // Fine ash works down through the upper basalt, softening the shelf.
    if (host !== 6 && depth >= 3 && depth <= 9) {
      var alpha = ctx.globalAlpha;
      var other = 3-host;
      ctx.globalAlpha = alpha*Math.max(0,0.4+(host === 1 ? depth-6 : 6-depth)*0.12);
      ctx.drawImage(lunarRockSheets[other] || lunarRockSheet(other),sx,sy,TILE,TILE,x,y,TILE,TILE);
      ctx.globalAlpha = alpha;
    }
    if (edges) {
      var rim = host === 1 && depth > 0 ? 2 : host;
      var trims = lunarRimSheets[rim] || lunarRimSheet(rim);
      for (var side = 3; side >= 0; side--) {
        if (!(edges & (1 << side))) continue;
        var index = side & 1 ? r : c;
        ctx.drawImage(trims,(index&15)*TILE,side*TILE,TILE,TILE,x,y,TILE,TILE);
      }
    }
    if (!sample) return;
    var seams = lunarSeams || lunarBuildSeams();
    var same = (lunarAt(c,r-1) === kind ? 1 : 0) | (lunarAt(c+1,r) === kind ? 2 : 0) |
               (lunarAt(c,r+1) === kind ? 4 : 0) | (lunarAt(c-1,r) === kind ? 8 : 0);
    for (side = 0; side < 4; side++) {
      if (!(same & (1 << side))) continue;
      var seam = Math.floor(3*tileHash01(side === 1 ? lunarCol(c+1) : c,side === 2 ? r+1 : r,114+(side&1)))%3;
      ctx.drawImage(seams,(4*seam+side)*TILE,(kind-3)*TILE,TILE,TILE,x,y,TILE,TILE);
    }
    var seed = tileHash01(c,r,571);
    var v = Math.floor(seed*6)%6;
    ctx.drawImage(lunarSampleSheet || lunarSamples(),v*TILE,(kind-1)*TILE,TILE,TILE,x,y,TILE,TILE);
    var glint = Math.sin(t*2.1 + seed*93.7);
    if (glint > 0.96) {
      var px = x + (kind === 5 ? 13 : 15+(v%3-1)*2);
      var py = y + (kind === 5 ? 13 : (kind === 4 ? 11 : 8));
      var span = glint > 0.99 ? 3 : 1;
      ctx.fillStyle = lunarTones[kind][6];
      ctx.fillRect(px-span,py,span*2+1,1); ctx.fillRect(px,py-span,1,span*2+1);
    }
  }
