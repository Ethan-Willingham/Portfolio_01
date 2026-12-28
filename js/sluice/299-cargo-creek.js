  // The valley in the lid. Coordinates are measured from the water
  // wheel. Crop the woods first, then the trestle on very narrow windows.
  function cargoCreekArt(canvas, enamel) {
    var h = 36;
    var w = Math.round(canvas.clientWidth * h / Math.max(1,canvas.clientHeight));
    if (w < 34) { canvas.width = 0; canvas.paint = null; return; }
    w = Math.min(312, Math.max(w, 60));
    canvas.width = w; canvas.height = h;
    var c = canvas.getContext('2d'), mid = Math.floor(w/2);
    c.translate(mid,0);
    var sun = computeSunY(timeOfDay), night = sun < -0.075;
    var twilight = sun <= 0.49 && !night;
    var snowing = weather.pcp > .08 && weatherPrecipType() === 'snow';
    var ink = '#142933', forest = '#213e43';
    var sky = night ? ['#192c48','#284061','#435b77','#687e8d','#9c9b9b'] :
      twilight ? ['#4d667b','#858798','#c59089','#f9b075','#ffdf99'] :
      ['#41718a','#6398ab','#8cb7bf','#b7d5cc','#e9dfb3'];
    var rock = night ? '#293d59' : twilight ? '#67617a' : '#628495';
    var face = night ? '#445775' : twilight ? '#ae7977' : '#93afba';
    var snow = night ? '#8ba3b0' : twilight ? '#ffe1aa' : '#e0efe7';
    var water = night ? '#315063' : '#426f78';
    var glint = night ? '#99bac5' : twilight ? '#ffd292' : '#baded5';
    function box(color,x,y,a,b) {
      c.fillStyle = color;
      c.fillRect(Math.round(x),Math.round(y),a,b);
    }
    function dot(color,x,y) { box(color,x,y,1,1); }
    function fir(x,base,height,dark,lit,seed) {
      // Broken boughs, one side catching the last light.
      var top = base-height;
      box(dark,x,top,1,height);
      for (var i=2;i<height-1;i++) {
        var reach = Math.floor(i*.235 + .65);
        var off = (height-i+seed)%5;
        if (off===0) reach = Math.max(0,reach-2);
        if (off===1) reach = Math.max(0,reach-1);
        var left = reach+(i%6===0?1:0);
        box(dark,x-left,top+i,left+reach+1,1);
        if (i%3 && reach) box(lit,x+(x>0?-left:reach-1),top+i,1+(i%2),1);
      }
    }
    function summit(x,top,left,right,shade,light,peak) {
      for (var y=top;y<27;y++) {
        var d = y-top;
        var a = Math.round(d*left + Math.sin(d*.8));
        var b = Math.round(d*right + Math.cos(d*.53)-1);
        var seam = Math.floor(d*.27) + (d%4===2?1:0);
        box(shade,x-a,y,a+b+1,1);
        box(light,x-a,y,a+seam+1,1);
        if (!peak) continue;
        if (d<4) box(snow,x-a,y,a+seam+1,1);
        if (d>=3 && d<8) {
          box(snow,x-a,y,Math.max(1,6-d),1);
          if (d<6) box(snow,x+seam-1,y,2,1);
          if (d<5) dot(snow,x+b-1,y);
        }
        if (d>=5 && d<11) box(shade,x-Math.round(1.9*(d-4)),y,d-4,1);
      }
    }
    // A sky in five inks leaves a clear space for the sun over the pass.
    for (var i=0;i<5;i++) box(sky[i],-mid,i*4,w,5);
    box(sky[4],-mid,20,w,16);
    if (night) {
      for (i=0;i<36;i++) dot(i%3 ? '#718da8' : '#c4d6d5',tileHash01(i,3,88)*w-mid,1+tileHash01(i,8,11)*11);
    }
    var sy = night ? 6 : Math.min(15,Math.round(15-13*sun));
    var disc = night ? '#f3e7c3' : '#fff0bc';
    if (night) {
      box(disc,3,sy-3,1,6); box(disc,4,sy-2,1,5); box(disc,5,sy-1,1,3);
      box(disc,0,sy+2,4,1); box(disc,1,sy+3,3,1); dot(disc,-1,sy+1);
    } else {
      box(disc,1,sy-3,3,7); box(disc,0,sy-2,5,5); box(disc,-1,sy-1,7,3);
    }
    if (!night) {
      [[-32,5,15],[-20,6,7],[-12,9,6],[6,4,8],[11,3,6],[39,6,11],[46,5,6]].forEach(function (s) {
        box(twilight?'#ffce9599':'#fff9d694',s[0],s[1],s[2],1);
      });
    }
    summit(-43,6,1.18,1.84,rock,face,true);
    summit(-12,14,1.8,1.2,rock,face,false);
    summit(43,10,2,1.3,rock,face,false);
    summit(25,3,1.22,1.54,rock,face,true);
    summit(11,12,1.7,1.25,night?'#253955':'#4f6573',rock,false);
    // Distant pines, bank and the creek bending past the mill.
    for (var x=-mid;x<=mid;x++) {
      var distance = Math.abs(x);
      var bank = Math.round(22-0.11*distance+Math.sin(x*.13)*1.5-tileHash01(x,744,2)*3);
      box(night?'#213747':'#375758',x,bank,1,28-bank);
      box(forest,x,Math.round(bank+(distance>30?2:4)),1,11);
    }
    for (i=0;i<12;i++) {
      var fx = [-57,-53,-46,-43,-36,-30,14,31,36,39,47,56][i];
      fir(fx,27,9+Math.round(tileHash01(i,732,23)*10),forest,'#3e6260',i);
    }
    box(ink,-mid,26,w,10);
    for (i=0;i<10;i++) {
      var edge = [-45,-23,-10,-7,1,6,1,-3,-12,-18][i];
      var opposite = [67,42,30,20,22,32,38,34,27,24][i];
      box(water,edge,26+i,opposite-edge,1);
      box('#76a29b',edge,26+i,3,1);
      box('#35565d',opposite-4,26+i,4,1);
    }
    // Braced wash box running downhill from the shed to the outlet.
    for (i=0;i<4;i++) {
      var post=5+i*9, level=18+i;
      box(ink,post,level,2,11-i);
      box('#a46745',post,level,1,8-i);
      for (var k=0;k<4;k++) dot('#a46745',post+1+k,level+5-k);
    }
    for (x=-1;x<37;x++) {
      var lip = Math.floor(16+(x+1)/8);
      box(ink,x,lip,1,4); dot('#a86747',x,lip+2);
      dot(snowing?snow:'#d89d66',x,lip);
      if (x%5===0) box('#23373f',x,lip,1,4);
    }
    // Mill cladding, little attic, tin drip edge and divided-light panes.
    box(ink,-32,14,29,15); box('#804632',-30,14,25,13);
    for (i=0;i<8;i++) box(i%2?'#aa6038':'#924d34',-29+i*3,16,2,11);
    box(ink,-33,13,30,3); box('#bb7745',-31,15,27,1);
    box(ink,-13,6,3,6); box('#342e31',-14,6,5,2); box('#b48665',-14,5,5,1);
    for (i=0;i<5;i++) {
      box('#23323d',-30-i,9+i,23+i*2,1);
      box('#605158',-28-i,10+i,20+i*2,1);
    }
    box(snowing?snow:'#9ca9a2',-31,9,25,1);
    box(ink,-34,14,31,1); box('#e1ac70',-33,13,30,1);
    for (i=0;i<5;i++) box(ink,-25-i,10+i,2+i*2,1);
    box('#ac5b35',-26,13,4,2); box('#ffc46c',-25,12,2,2);
    box(ink,-28,18,8,10); box('#493236',-27,19,6,8);
    box('#c57d46',-27,19,1,8); dot('#eabb63',-22,24);
    box(ink,-18,18,8,7); box('#f5a047',-17,19,6,5);
    box('#ffea9b',-17,19,6,2); box('#62372c',-15,19,1,5);
    box('#804232',-17,21,6,1); box('#cb8750',-19,25,9,1);
    box('#fde19e',-30,17,1,2);
    // Two different sized trees frame each side. Their outer branches
    // meet the unpainted steel behind the title and the cash window.
    var reach = Math.min(90,mid-1);
    var near = Math.round(reach*.78);
    fir(-near+7,30,25,ink,forest,1);
    fir(near-3,30,22,ink,forest,3);
    fir(-near+3,32,19,ink,forest,4);
    fir(near+6,32,30,ink,forest,1);
    for (var s=-1;s<=1;s+=2) {
      for (i=0;i<h;i++) {
        var taper = near - Math.max(0,8-i) + Math.min(6,Math.floor(i*.36));
        var end = Math.min(mid,Math.max(10,taper+i%3-2));
        box(enamel,s===1?end:-mid,i,mid-end+1,1);
      }
      fir(s*(near+4),32,29,enamel,enamel,1);
      fir(s*(near-1),34,24,enamel,enamel,3);
      fir(s*(near-7),34,17,enamel,enamel,4);
      fir(s*(near-14),35,13,enamel,enamel,2);
    }
    // Keep the bottom edge of the painting continuous with the lid.
    for (i=0;i<6;i++) {
      var l = Math.round(-near+3+i*near/7), r = Math.round(near-i*(near-17)/5);
      box(enamel,-mid,30+i,mid+l,1); box(enamel,r,30+i,mid-r+1,1);
    }
    // The rest of the mine remains paused. Only the miniature wheel,
    // chimney and ripples move, at the pace of a hand-cranked model.
    var fixed = document.createElement('canvas');
    fixed.width=w; fixed.height=h;
    fixed.getContext('2d').drawImage(canvas,0,0);
    var wind = surfaceWind.current<0 ? -1 : 1;
    var visitor = jelloBodies.find(function (b) { return b.surfaceSlime; });
    var hue = visitor ? Math.round(visitor.surfaceSlime.hue) : 0;
    canvas.paint = function (tick) {
      c.drawImage(fixed,-mid,0);
      for (var n=0;n<3;n++) {
        var f = (n*5+tick)%15;
        box(night?'#aed2de88':'#ffe0bd91',-12+wind*Math.floor(f*.84),4-Math.floor(f*.36),2+Math.floor(f/6),f<7?1:2);
      }
      // Spoked drive wheel on the mill wall.
      var wx=-4, wy=23;
      for (var a=-6;a<=6;a++) {
        var half = Math.round(Math.sqrt(36-a*a));
        box(ink,wx-half-1,wy+a,half*2+3,1);
        if (Math.abs(a)===6) box('#dca363',wx-2,wy+a,5,1);
        else {
          var plank = Math.abs(a)===5 ? 2 : 1;
          box('#e6a45b',wx-half,wy+a,plank,1);
          box('#ac6935',wx+half-plank+1,wy+a,plank,1);
        }
      }
      for (n=0;n<8;n++) {
        var angle = n*Math.PI/4+tick*Math.PI/48;
        for (var r=2;r<6;r++) dot('#ad7041',wx+r*Math.cos(angle),wy+r*Math.sin(angle));
        dot('#f3b362',wx+6*Math.cos(angle),wy+6*Math.sin(angle));
      }
      box('#d08540',wx-1,wy-1,3,3); dot('#fff0b1',wx,wy);
      for (n=0;n<8;n++) {
        var step=(tick+3*n)%14;
        var streamX=n<3 ? 2+step : n<6 ? 21-step : 12-step;
        box(n%3===0?glint:'#83b1ab',streamX,28+n%7,1+n%4,1);
      }
      if (snowing) for (n=0;n<13;n++) {
        var flake = (n*11+tick)%31;
        dot('#e1efe7cf', (n*23)%68-34 + wind* Math.floor(flake/6),flake);
      }
      // A resident of this save peeks out from the far bank.
      if (visitor && near>47) {
        var base=28+(tick%61===59 ? 1 : 0);
        box(ink,30,28,12,2);
        box('hsl('+hue+',32%,39%)',31,base-3,9,4);
        box('hsl('+hue+',40%,62%)',32,base-4,7,3);
        box('hsl('+hue+',46%,76%)',33,base-5,5,1);
        if (tick%43===35) box(ink,33,base-2,2,1);
        else { box('#fcf9dd',33,base-3,2,2); dot(ink,33,base-2); }
      }
    };
    canvas.paint(0);
  }
