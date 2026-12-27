  // The tray and the illuminated weighing pan share one transparent sprite
  // per stack. All art is painted on open or selection, never per game tick.
  function cargoStar(c, x, y, size) {
    c.fillStyle = '#ffc04e';
    c.fillRect(x - 1, y - 1, 3, 3);
    c.fillStyle = '#fff5b7';
    c.fillRect(x - size, y, 2 * size + 1, 1);
    c.fillRect(x, y - size, 1, 2 * size + 1);
    c.fillStyle = '#fff';
    c.fillRect(x, y, 1, 1);
  }

  function cargoDrawSample(canvas, row) {
    var c = canvas.getContext('2d');
    c.imageSmoothingEnabled = false;
    canvas.cargoBottom = 30;
    if (row.bulk) {
      cargoDrawHeap(c, row);
    } else if (ORES[row.type]) {
      // Use the ledger's exact mineral and variant with the dirt host removed.
      // Frame the opaque part so the smallest nuggets read as well as geodes.
      var sample = document.createElement('canvas');
      sample.width = sample.height = TILE;
      var g = sample.getContext('2d', {willReadFrequently:true});
      var fr = 4001 + row.specimenIndex * 37, fc = 4007 + row.specimenIndex * 53;
      var saved = ctx;
      try {
        ctx = g;
        if (!drawEarlyOreAtlas(0, 0, fr, fc, row.type)) {
          oreDepositPath(0, 0, fr, fc, row.type);
          g.clip();
          drawEarlyOreBase(0, 0, fr, fc, row.type);
        }
      } finally { ctx = saved; }
      var pixels = g.getImageData(0, 0, TILE, TILE).data;
      var left = TILE, top = TILE, right = 0, bottom = 0;
      for (var y = 0; y < TILE; y++) for (var x = 0; x < TILE; x++) {
        if (pixels[(y * TILE + x) * 4 + 3] < 158) continue;
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      var w = right - left + 1, h = bottom - top + 1;
      var scale = Math.min(32 / w, 28 / h);
      var dw = Math.round(w * scale), dh = Math.round(h * scale);
      // The mine paints separated veins through a host tile. Leave some
      // fractured country rock behind those veins when lifting a specimen.
      var host = ['coal','copper','magnetite','pyrite','iron','silver','cobalt','gold','cinnabar',
        'amethyst','uranium','fossil','peridot','platinum','diamond','painite','sulfur','unobtanium','emerald'];
      var rock = host.indexOf(row.type) >= 0;
      if (rock) cargoDrawMatrix(c, row);
      canvas.cargoBottom = rock ? 35 : Math.round(20 - dh / 2) + dh;
      if (w > 0 && h > 0) c.drawImage(sample, left, top, w, h, Math.round(20 - dw / 2), Math.round(20 - dh / 2), dw, dh);
      if (row.shiny) {
        cargoStar(c, 31, 7, 4);
        cargoStar(c, 6, 24, 3);
        cargoStar(c, 27, 33, 2);
      }
    } else {
      c.fillStyle = '#edf1ce'; c.font = 'bold 22px ' + UI_FONT;
      c.fillText('?', 14, 27);
    }
  }

  function cargoDrawMatrix(c, row) {
    var dirt = ORES[row.type].host === 'dirt' || row.type === 'fossil';
    var ramp = dirt ? ['#261e1b','#55362a','#784934','#976047','#bb8359','#e1ad74'] :
      ['#111722','#242534','#343747','#505365','#717786','#a1a29a'];
    var seed = row.specimenIndex + 51;
    function hash(n) { return tileHash01(seed, 107, n); }
    // The sloping top and chipped silhouette are keyed to the mineral type.
    // Keep the cut high enough to carry the uppermost loose chips.
    var high = ['gold','amethyst','emerald','unobtanium','diamond'].indexOf(row.type) < 0;
    for (var x=3; x<=36; x++) {
      var u = x-19, h = hash(x);
      var top = Math.round((high ? 9 : 18) + Math.abs(u) * .49 + Math.max(0, Math.abs(u)-12) * 1.45 +
        1.4 * Math.sin(x * .62 + seed) + h * 1.6);
      var bottom = Math.round(34 - Math.max(0, Math.abs(u)-8)*.62 + h*.7);
      for (var y=top; y<=bottom; y++) {
        var side = u + (y-22)*.45, v = y-top;
        var tone = v < 2 ? 4 : v < 4 ? 3 : side < -7 ? 3 : side > 10 ? 1 : 2;
        if (y > 27+Math.abs(u-2)*.22) tone--;
        if (hash(x*211+y) < .09) tone++;
        if (y === bottom || x===3 || x===36) tone=0;
        c.fillStyle = ramp[tone]; c.fillRect(x,y,1,1);
      }
    }
  }

  function cargoDrawHeap(c, row) {
    // Shaded strata in the same order as PAYDIRT_TYPES. Topsoil and river
    // gravel need their own colours, independent of the ore in their loot.
    var ramps = [
      '43241c 693922 93502b b9743d e79f55 89ac55', '28303b 474f5c 757e82 a19f92 d0c4aa eadab3',
      '4a1f1c 873224 b54829 d96542 f49557 ffcc85', '191e31 2b3549 475368 68788e 97a3ae b6cad5',
      '5d341a 935524 b87531 d69844 f4bd60 ffdf91', '393345 75647c 9c9095 cdbcb2 fceadb fff8fc',
      '314660 526677 708b9f a0c0d0 cfe6ee edffff', '263559 375585 5083af 86bad3 c1eff9 ffffff',
      '231f2f 373040 554958 786571 9a8985 e27041', '181d23 222833 40434e 645864 918788 c2b2aa',
      '441f30 652638 8e3634 b8533c e58048 ffb866', '32234a 4b3e77 735bb1 9685dc cfc1ed ffe8ff'
    ];
    var palette = ramps[row.specimenIndex].split(' ').map(function (s) { return '#' + s; });
    var stone = row.kind === 'stone', seed = 905;
    function rand() { return tileHash01(row.specimenIndex, 401, seed++); }
    function chip(x, y, r) {
      var h = Math.max(1, Math.round(r * (row.type === 'shale' ? 0.35 : 0.72)));
      var tone = 1 + Math.floor(rand() * 3);
      for (var dy = -h; dy <= h; dy++) {
        var half = Math.round(r * (1 - 0.5 * Math.pow(Math.abs(dy) / h, 2)));
        c.fillStyle = palette[dy === h ? 0 : dy > 0 ? tone - 1 : tone];
        c.fillRect(x - half, y + dy, half * 2, 1);
        c.fillStyle = palette[tone + (dy === -h ? 2 : 1)];
        c.fillRect(x - half, y + dy, dy === -h ? half * 2 - 1 : 1, 1);
      }
    }
    for (var i = 0; i < 17; i++) {
      var wide = Math.round(2 + i * 0.8 + rand() * 2);
      var offset = Math.round(2 * Math.sin(0.49 * i));
      for (var j = -wide; j <= wide; j++) {
        var shade = 3 - (j > 1 ? 1 : 0) - (i > 13 ? 1 : 0);
        c.fillStyle = palette[Math.max(0, Math.min(4, shade + Math.floor(rand() * 3) - 1))];
        c.fillRect(20 + j + offset, 12 + i, 1, 1);
      }
    }
    if (stone) {
      [[18,12,5],[25,16,5],[13,17,4],[20,20,5],[30,22,4],[8,24,4],[13,26,3],[24,25,4],[31,27,3]].forEach(function (v) {
        chip(v[0], v[1], v[2]);
      });
    }
    for (var k = 0; k < 31; k++) {
      var sy = 13 + Math.floor(rand() * 18);
      var sx = Math.floor(20 + (rand() - 0.5) * (sy - 11) * 1.92);
      c.fillStyle = palette[rand() < 0.22 ? 5 : (rand() < 0.5 ? 1 : 4)];
      c.fillRect(sx, sy, rand() < 0.45 ? 2 : 1, 1);
    }
  }

  // A shop-built timber ore cart, on the lid and on the empty bench.
  function cargoDrawCart(c, loaded) {
    function rect(color,x,y,w,h) { c.fillStyle = color; c.fillRect(x,y,w,h); }
    var ink = '#0b151c', iron = '#46525c', light = '#9da99e';
    if (loaded) {
      var rocks = [[10,9,'#729198'],[16,6,'#eda948'],[25,3,'#80dbcb'],[32,8,'#da7a43'],[21,10,'#ffce65']];
      rocks.forEach(function (r) {
        rect(ink,r[0]-2,r[1]+2,10,8); rect(ink,r[0],r[1],6,2);
        rect(r[2],r[0]-1,r[1]+3,8,6); rect(r[2],r[0]+1,r[1]+1,4,2);
        rect('#fff5c1',r[0],r[1]+3,3,1); rect('#17223165',r[0]+4,r[1]+3,3,6);
      });
    }
    rect(ink,5,11,38,5); rect(ink,9,24,30,4); rect(ink,4,25,40,2);
    rect('#65757d',6,12,36,3); rect('#dbd1ad',7,12,34,1);
    for (var y = 0; y < 10; y++) {
      var inset = Math.floor(y / 3);
      rect(ink,6+inset,15+y,36-inset*2,1);
      rect(['#6c3325','#d7873f','#a65b32','#a65b32','#6c3325'][y%5],8+inset,15+y,32-inset*2,1);
    }
    rect('#edac54',10,17,7,1); rect('#733921',24,22,7,1);
    rect('#9d6333',9,25,30,1);
    [12,32].forEach(function (x) {
      rect(ink,x,14,4,12); rect(iron,x,14,3,11); rect(light,x,16,2,1); rect(light,x,23,2,1);
      rect(ink,x-3,27,10,5); rect(ink,x-2,26,8,7); rect(ink,x-1,25,6,9);
      rect(iron,x-2,28,8,3); rect(iron,x-1,27,6,5); rect(light,x,27,4,1);
      rect(ink,x,28,4,3); rect('#fab65b',x+1,28,2,2);
    });
    rect(ink,1,34,46,2); rect('#899898',2,34,44,1);
  }

  function cargoDrawBench(canvas, sample, row) {
    var c = canvas.getContext('2d'), ink = '#0b1318';
    c.save();
    c.imageSmoothingEnabled = false;
    // Extra wall either side lets short windows show the entire scale.
    c.translate(100, 0);
    function rect(color,x,y,w,h) { c.fillStyle = color; c.fillRect(x,y,w,h); }
    function oval(color,x,y,rx,ry) {
      c.fillStyle = color;
      for (var i = -ry; i <= ry; i++) {
        var dx = Math.round(rx * Math.sqrt(1 - i*i/(ry*ry)));
        c.fillRect(x-dx,y+i,dx*2,1);
      }
    }
    function bolt(x,y) {
      rect(ink,x,y,3,3); rect('#596668',x,y,2,2); rect('#b3b193',x,y,1,1);
    }
    var wall = c.createLinearGradient(0,0,0,96);
    wall.addColorStop(0,'#0a161a'); wall.addColorStop(0.64,'#283941'); wall.addColorStop(1,'#0e191e');
    rect(wall,-100,0,400,112);
    // Enamel panels, shadows in the joints and routed electrical cables.
    for (var x = -80; x < 300; x += 40) {
      rect('#050b105e',x,0,2,96); rect('#98abb615',x+2,0,1,96);
      for (var y = 6; y < 95; y += 32) {
        rect('#081419',x+5,y,2,2); rect('#536165',x+5,y,1,1);
      }
    }
    for (var s = 0; s < 2; s++) {
      c.save();
      if (s) { c.translate(200,0); c.scale(-1,1); }
      [0,1].forEach(function (k) {
        for (var n = 10; n < 90; n++) {
          var lineY = Math.round((s ? 8 : 3) + k*4 + (s ? 16 : 22) * Math.sin((n-11)/72*Math.PI) - n/7);
          rect('#080f13',n,lineY,1,3); rect(k ? '#444d48' : '#524137',n,lineY,1,1);
        }
      });
      rect(ink,-57,26,49,39);
      rect('#2c3b3e',-55,28,45,35);
      for (var vent=0;vent<7;vent++) {
        rect('#0b171b',-52,31+4*vent,39,3);
        rect('#465153',-51,31+4*vent,37,1);
      }
      rect(ink,6,0,18,95); rect('#243136',8,0,13,94);
      rect('#485658',10,0,2,94); rect('#111c22',17,0,3,94);
      rect('#0e171b',25,0,7,94); rect('#754730',26,0,5,94);
      rect('#b07345',27,0,1,94); rect('#442b25',30,0,1,94);
      [17,67].forEach(function (y) {
        rect(ink,4,y,30,8); rect('#3f5055',5,y+1,28,5); rect('#69736c',6,y+1,26,1);
        bolt(9,y+2); bolt(26,y+2);
      });
      rect('#0e181f',36,50,7,37); rect('#3f504f',37,51,5,35);
      for (var j=0;j<11;j++) rect('#bac1a2',38,53+j*3,j%5 ? 2 : 4,1);
      c.restore();
    }

    // Inlaid timber counter and the pan's cast-iron housing.
    rect('#131414',-100,87,400,25);
    for (var board = 0; board < 4; board++) {
      rect('#543729',-100,88+board*6,400,5); rect('#825839',-100,88+board*6,400,1);
      for (var v=0;v<26;v++) {
        rect(v%2 ? '#9c633a85' : '#20191a7d',Math.floor(200 * tileHash01(v,board,701)),89+board*6+v%4,2+v%17,1);
      }
    }
    oval('#130f10aa',100,101,70,9);
    if (sample) {
      rect(ink,52,94,96,11); rect('#394449',54,92,92,11);
      rect('#17232c',55,98,90,5); rect('#9e7041',55,102,90,1);
      [58,127].forEach(function (x) {
        for (var l=0;l<6;l++) rect(ink,x+l*3,95,2,5);
      });
      oval(ink,100,93,53,9); oval('#674329',100,91,52,8);
      oval('#be8544',100,90,52,8); oval('#704528',100,89,52,7);
      oval('#f1bf71',100,87,53,8); oval('#a77941',100,87,50,7);
      oval('#594639',100,87,46,6); oval('#856c45',100,86,43,5);
      // Enamel dial, brass bezel, painted graduations and a red pointer.
      oval(ink,100,101,12,8); oval('#ba793a',100,101,11,7); oval('#ffe0a2',100,101,9,6);
      for (var d=-3;d<=3;d++) rect('#514435',100+d*2,96+Math.round(d*d*.32),1,2);
      var load = row.bulk ? row.quantity / paydirtCapacity() : row.slots / maxCargo;
      var angle = (Math.min(load,1) - 0.5) * 2.25;
      for (var a=0;a<7;a++) rect('#a83526',100+Math.round(a*Math.sin(angle)),103-Math.round(a*Math.cos(angle)),2,1);
      rect(ink,99,102,3,2);
      bolt(79,98); bolt(119,98);
    }
    // A single warm pool of light under the wired pendant shade.
    var beam = c.createLinearGradient(0,16,0,95);
    beam.addColorStop(0,'#ffdc88ac'); beam.addColorStop(0.34,'#ffda743d'); beam.addColorStop(1,'#ffdf8420');
    for (var py=19;py<91;py++) {
      var r = Math.round(16+(py-19)*0.59);
      rect(beam,100-r,py,r*2,1);
    }
    var glow = c.createRadialGradient(100,21,0,100,21,47);
    glow.addColorStop(0,'#ffd67a9f'); glow.addColorStop(1,'#ffd67a00');
    rect(glow,48,0,104,80);
    rect(ink,96,0,8,9); rect('#9e7241',98,0,2,8);
    rect(ink,91,5,18,6); rect('#bd7641',93,6,14,4);
    for (var stripe=0;stripe<10;stripe++) {
      var half = stripe+10;
      rect(ink,100-half,8+stripe,half*2,1);
      rect('#92532c',102-half,8+stripe,half*2-4,1);
      rect('#c68945',103-half,8+stripe,half-1,1);
      rect('#edb45e',106-half,8+stripe,3,1);
    }
    rect(ink,78,17,44,4); rect('#e49b43',79,17,42,2); rect('#ffce75',83,20,34,2);
    rect('#fffbc2',86,21,28,2); rect('#fffde5',93,23,14,1);
    for (var mote = 0; mote < 44; mote++) {
      var my = Math.floor(26+tileHash01(mote,9,44)*57);
      var mx = Math.floor(100+(tileHash01(mote,7,3)-.5)*my*1.24);
      rect(mote%3 ? '#ffe39b65' : '#fff1b3c9',mx,my,1,1);
    }
    if (sample) {
      oval('#201912aa',100,86,32,4);
      // Seat even the flattest rock against the pan instead of centering
      // its transparent padding in mid-air.
      c.drawImage(sample,60,87 - 2 * sample.cargoBottom,80,80);
      if (row.shiny) { cargoStar(c,57,54,3); cargoStar(c,138,66,4); }
    } else {
      c.save(); c.translate(52,27); c.scale(2,2);
      cargoDrawCart(c,false); c.restore();
    }
    var shade = c.createLinearGradient(0,0,200,0);
    shade.addColorStop(0,'#040c12ad'); shade.addColorStop(0.32,'#040c1200');
    shade.addColorStop(0.68,'#040c1200'); shade.addColorStop(1,'#040c12ad');
    rect(shade,-100,0,400,112);
    c.restore();
  }

  // Paint the same cut letters used on the rig. Thicken the downstrokes
  // by one pixel to keep the enamel legible against the ironwork.
  function cargoDrawLettering(title, coins) {
    var c = title.getContext('2d');
    for (var i = 0; i < 5; i++) {
      var letter = STENCIL_FONT['CARGO'[i]];
      for (var y = 0; y < 7; y++) for (var x = 0; x < 5; x++) {
        if (letter[y][x] !== 'X') continue;
        var u = 14*i + 2*x;
        c.fillStyle = '#15232c'; c.fillRect(u,y*2+2,3,2);
        c.fillStyle = y < 4 ? '#fff0c9' : '#dbc394'; c.fillRect(u,y*2,3,2);
      }
    }
    c = coins.getContext('2d');
    function rect(color,x,y,w,h) { c.fillStyle = color; c.fillRect(x,y,w,h); }
    function coin(x,y) {
      rect('#251912',x-1,y,14,4); rect('#251912',x+1,y-1,10,6);
      rect('#9f5222',x,y+1,12,2); rect('#ed962e',x+1,y,10,4);
      rect('#ffce50',x,y,12,2); rect('#fff399',x+2,y,8,1);
      rect('#fff3a3',x+2,y+1,2,3); rect('#b16627',x+8,y+2,1,2);
    }
    coin(1,12); coin(1,8); coin(1,4); coin(2,1); coin(11,13); coin(10,9);
  }

  // The shell follows the tray height. Work in two-pixel steps, including
  // the worn paint, split pins and ventilation cuts around the header.
  function cargoDrawCase(canvas) {
    var shell = canvas.parentNode;
    var w = canvas.width = Math.round(shell.clientWidth/2);
    var h = canvas.height = Math.round(shell.clientHeight/2);
    var head = Math.round(shell.querySelector('header').offsetHeight/2);
    var c = canvas.getContext('2d'), ink = '#0b1319';
    function rect(color,x,y,width,height) { c.fillStyle = color; c.fillRect(x,y,width,height); }
    function bolt(x,y) {
      rect('#657276',x-2,y-1,5,5); rect(ink,x-3,y-1,7,3); rect(ink,x-2,y-2,5,5);
      rect('#788182',x-1,y-2,3,4); rect('#97a09a',x-2,y-1,5,2);
      rect('#d3c9a8',x-1,y-2,3,1); rect('#30373a',x-1,y,3,1);
    }
    rect(ink,0,0,w,h);
    rect('#1e2831',2,2,w-4,h-4);
    rect('#526368',2,2,w-4,h-7);
    rect('#2e4149',4,4,w-8,h-11);
    rect('#31474d',6,head+2,w-12,h-head-11);
    rect('#496169',2,2,w-4,head-3);
    rect('#40535a',2,head-9,w-4,9);
    rect('#73898a',2,2,w-4,2); rect('#a0a999',6,2,w-12,1);
    rect('#738488',2,4,2,h-10);
    rect('#232e36',w-4,4,2,h-10);
    rect('#142129',2,head-1,w-4,2);
    rect('#54696c',3,head+1,w-6,1);
    rect('#161f26',4,h-7,w-8,2);
    rect('#58686b',5,h-5,w-10,1);
    // Paint chips with a light-catching lower edge.
    for (var i=0;i<w*h/48;i++) {
      var x = Math.floor(tileHash01(i,55,31)*(w-10))+5;
      var y = Math.floor(tileHash01(65,i,91)*(h-11))+4;
      var width = 1 + (i%7 === 0 ? 4 : i%2);
      rect(i%6 ? '#13263229' : '#c9d4ae20',x,y,width,1);
      if (i%13 === 0) rect('#c9cbb330',x+1,y+1,width-1,1);
    }
    if (w > 268) {
      var mid = Math.floor(w*.48), top = Math.floor(head/2)-5;
      for (var v=0;v<3;v++) {
        rect('#738184',mid-19,top+v*5,38,4);
        rect('#0e181f',mid-20,top+v*5,40,3);
        rect('#23303a',mid-19,top+v*5+2,38,1);
      }
    }
    for (var side=0;side<2;side++) {
      c.save();
      if (side) { c.translate(w,0); c.scale(-1,1); }
      rect(ink,0,0,5,2); rect(ink,0,2,2,3); rect('#7c9092',3,3,2,2);
      rect('#26333c',0,h-8,7,6); rect(ink,0,h-5,2,3); rect(ink,0,h-3,6,3);
      bolt(7,8); bolt(7,h-9);
      // Two short brass keeper plates clamp the bottom rail.
      rect(ink,16,h-9,21,8); rect('#915027',17,h-8,19,6);
      rect('#d8943f',17,h-8,19,3); rect('#f6c566',18,h-8,17,1);
      rect('#7e411e',20,h-6,2,2); rect('#7e411e',31,h-6,2,2);
      c.restore();
    }
  }
