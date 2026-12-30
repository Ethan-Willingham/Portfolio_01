  // Copper boiler. Paint at native pixel resolution once. The
  // thermometer, door, sight glass and combustion stay live.
  var hearthDrumArt = null;
  function hearthMakeDrum(box, profile) {
    var sprite = document.createElement('canvas');
    sprite.width = 256; sprite.height = 208;
    var c = sprite.getContext('2d'), drum = box.drum;
    var ink='#100f19';
    var copper=['#301a20','#512525','#723122','#934128','#b5542b','#ca6839','#e48748','#ffa960','#ffca80'];
    var iron=['#0d111a','#19202a','#25343d','#394b52','#596d6b','#83958a','#b9b89a'];
    function rect(x,y,w,h,color) { c.fillStyle=color; c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h)); }
    function disc(x,y,r,color) {
      for (var j=-r;j<=r;j++) {
        var a=Math.floor(Math.sqrt(r*r-j*j)+0.3);
        rect(x-a,y+j,2*a+1,1,color);
      }
    }
    function line(x,y,x1,y1,color,size) {
      var n=Math.max(1,Math.ceil(Math.max(Math.abs(x1-x),Math.abs(y1-y))));
      for(var j=0;j<=n;j++)rect(x+(x1-x)*j/n,y+(y1-y)*j/n,size||1,size||1,color);
    }
    function strap(x,y,w,h) {
      rect(x-1,y-1,w+2,h+2,ink);
      rect(x,y,w,h,iron[2]); rect(x,y,w,h-3,iron[3]);
      rect(x,y,w,1,iron[5]); rect(x+5,y+1,26,1,iron[4]);
      rect(x+w-14,y+1,14,h-1,iron[2]);
    }
    // The drum rests on a pair of cast shoes. The outlet fits the
    // horizontal section of the pipe behind the right shoulder.
    rect(29,202,198,4,'#0a0a12a8');
    for(var i=0;i<2;i++){
      var x=i?174:51;
      rect(x,182,31,19,ink); rect(x+2,185,27,16,iron[2]);
      rect(x+5,185,4,16,iron[3]);strap(x-4,199,39,5);
    }
    rect(212,45,24,16,ink); rect(212,47,23,12,copper[3]);
    rect(212,49,23,3,copper[7]);rect(212,52,23,3,copper[5]);
    rect(226,41,8,24,ink);rect(227,42,6,22,iron[3]);rect(228,44,4,6,iron[5]);
    // Hammered copper in the same warm browns as the tub. Light falls
    // from the high windows on the left, with a narrow reflected edge.
    for(var y=9;y<=192;y++){
      var v=y<48?(48-y)/39:y>176?(y-176)/16:0;
      var half=Math.round(98*Math.sqrt(1-v*v));
      rect(126-half,y,2*half+5,1,ink);
      if(y<11||y>190)continue;
      for(i=-half;i<=half;i++){
        var u=i/98, z=Math.sqrt(Math.max(0,1-u*u-v*v));
        var light=z*0.76-u*0.38+(y<48?0.74:-0.8)*v;
        var shine=Math.max(0,1-Math.abs(u+0.68-0.33*v)*9);
        var rim=Math.max(0,1-Math.abs(u-0.91)*22);
        var k=Math.floor(1.4+4.3*light+shine*2.5+rim*2.2);
        if(half-Math.abs(i)<2)k=y<39?7:2;
        if(y>=56&&y<60||y>=186)k-=1;
        rect(128+i,y,1,1,copper[Math.min(8,Math.max(0,k))]);
      }
    }
    for(i=0;i<2;i++){
      var at=i?177:47;
      strap(26,at,205,9);
      for(var j=0;j<6;j++)hearthIronBolt(c,37+j*36,at+4,2);
    }
    // A narrow water glass is recessed into the side of the shell.
    rect(36,68,13,47,ink);rect(38,70,9,43,iron[2]);
    rect(39,73,1,35,'#799b9a');
    strap(35,67,15,5);strap(35,108,15,5);
    // Raised fire door bezel follows the solver's arch exactly.
    function bezel(dy,w,color) {
      c.beginPath();
      profile.sides.concat(profile.roof).forEach(function(p,index){
        var x=(p[0]-drum.x)/drum.sx,y=(p[1]-drum.y)/drum.sy+dy;
        if(index)c.lineTo(x,y);else c.moveTo(x,y);
      });
      c.closePath();c.lineJoin='round';c.strokeStyle=color;c.lineWidth=w;c.stroke();
    }
    bezel(2,25,copper[1]);bezel(0,23,ink);bezel(-1,20,iron[4]);
    bezel(0,17,iron[3]);bezel(0,12,iron[2]);bezel(0,7,ink);
    // Cast hinges and the slide for the damper.
    for(i=0;i<2;i++){
      y=125+i*23;
      strap(43,y-3,16,7);rect(48,y-6,8,13,ink);
      rect(49,y-5,6,11,iron[3]);rect(50,y-5,2,10,iron[5]);
    }
    rect(214,76,10,92,ink);rect(215,77,8,90,iron[3]);rect(217,78,4,88,iron[1]);
    strap(73,176,110,13);rect(77,178,102,10,ink);
    for(i=0;i<17;i++)rect(79+6*i,179,3,9,iron[3]);
    strap(112,178,32,10);rect(116,181,24,5,ink);rect(117,185,22,1,iron[4]);
    // Small steel thermometer attached directly to the dome.
    disc(128,38,19,ink);disc(128,36,18,iron[5]);disc(128,37,17,iron[3]);
    disc(128,36,15,ink);disc(128,36,13,'#c5b7a1');disc(128,37,12,'#f1e4c9');
    for(i=-4;i<=4;i++){
      var angle=i*0.56, cs=Math.cos(angle), sn=Math.sin(angle);
      line(128+11*sn,36-11*cs,128+8*sn,36-8*cs,i>2?'#ae4028':iron[1]);
    }
    // Four-spoke handwheel on the damper slide.
    var wheel=document.createElement('canvas');wheel.width=wheel.height=43;
    c=wheel.getContext('2d');
    disc(21,22,15,ink);disc(21,21,14,'#6a2921');disc(21,20,13,'#d25d36');
    disc(21,21,12,'#a73b25');disc(21,21,10,ink);
    c.globalCompositeOperation='destination-out';disc(21,21,9,ink);c.globalCompositeOperation='source-over';
    rect(20,9,3,25,'#ac3f22');rect(9,20,25,3,'#ac3f22');
    rect(20,9,1,24,'#de7041');rect(9,20,24,1,'#de7041');
    disc(21,21,5,ink);disc(21,21,3,iron[4]);rect(20,19,3,2,iron[6]);
    return { shell:sprite, wheel:wheel };
  }
  function hearthDrawDrum(c,L,bed) {
    var d=L.box.drum;
    if(!hearthDrumArt)hearthDrumArt=hearthMakeDrum(L.box,hearthCasingProfile(L.box,true));
    c.save();c.translate(d.x,d.y);c.scale(d.sx,d.sy);
    c.imageSmoothingEnabled=false;
    c.drawImage(hearthDrumArt.shell,0,0);
    // Level glass shares the bath's measured fill. Tick marks stay
    // visible when the vessel is empty.
    var level=Math.round(30*Math.min(1,Math.max(0,bathWater/BATH_FILL)));
    if(level){
      c.fillStyle='#238d96';c.fillRect(40,107-level,7,level);
      c.fillStyle='#6eddd2';c.fillRect(41,107-level,2,level);
      c.fillStyle='#d1fff1';c.fillRect(40,107-level,7,1);
    }
    for(var i=0;i<6;i++){c.fillStyle='#d5c490';c.fillRect(44,80+i*5,3,1);}
    // Same 20-88 C scale as the old copper thermometer.
    var a=-2.24+4.48*Math.min(1,Math.max(0,(bathThermal.copperC-20)/68));
    c.fillStyle='#a12d24';
    for(i=-2;i<=9;i++)c.fillRect(127+Math.round(i*Math.sin(a)),35-Math.round(i*Math.cos(a)),2,2);
    c.fillStyle='#321b1a';c.fillRect(126,34,4,4);
    c.fillStyle='#eea74f';c.fillRect(127,35,2,2);
    // The intake vents pick up light only from nearby burning pieces.
    for(i=0;i<16;i++){
      if(i>=5 && i<=10)continue;
      var x=82+6*i, heat=0;
      for(var j=0;j<bed.chunks.length;j++){
        var b=bed.chunks[j];
        if(b.held||!b.lit||b.ash)continue;
        var dx=(d.x+x*d.sx-L.box.x)*HEARTH_WIDTH/L.box.w-b.x, dy=HEARTH_FLOOR-b.y;
        heat+=b.heat*6800/(6800+dx*dx+dy*dy);
      }
      c.fillStyle=hearthArtColor('#ff812e',Math.min(1,heat));c.fillRect(x,180,3,7);
    }
    if(hearthHand.rake){c.fillStyle='#ffe397';c.fillRect(113,178,30,2);}
    c.restore();
  }

  function hearthDrawDamper(c,box,door,t,hover) {
    if(!hearthDrumArt)return;
    var d=box.drum, y=(door.y-d.y)/d.sy;
    c.save();c.translate(d.x,d.y);c.scale(d.sx,d.sy);
    // A geared shaft moves the shutter. The two central bars are spaced
    // farther apart so sparks and the hottest part of the bed stay visible.
    for(var i=-5;i<=5;i++){
      if(!i)continue;
      var x=128+i*10;
      c.fillStyle='#0e121a';c.fillRect(x-2,79,4,y-79);
      c.fillStyle='#526364';c.fillRect(x-1,79,1,y-79);
      c.fillStyle='#2f4146';c.fillRect(x,79,1,y-79);
    }
    function rail(x,y,w) {
      c.fillStyle='#130f14';c.fillRect(x-1,y-2,w+2,6);
      c.fillStyle='#38454b';c.fillRect(x,y-1,w,3);
      c.fillStyle='#788682';c.fillRect(x,y-1,w,1);
      for(var j=x+3;j<x+w;j+=20){
        c.fillStyle='#272733';c.fillRect(j,y-2,4,5);
        c.fillStyle='#a4aba1';c.fillRect(j+1,y-1,2,2);
      }
    }
    // Two hangers fasten the fixed rail to the arch.
    for(var side=78;side<=178;side+=100){
      c.fillStyle='#100f19';c.fillRect(side-4,66,8,13);
      c.fillStyle='#394b52';c.fillRect(side-3,67,6,10);
      c.fillStyle='#83958a';c.fillRect(side-2,67,1,10);
      c.fillStyle='#788682';c.fillRect(side-1,68,3,3);
      c.fillStyle='#bcc5bf';c.fillRect(side-1,68,2,1);
    }
    rail(72,78,112);rail(76,y,144);
    c.translate(219,y);c.rotate(t.angle*Math.PI/HEARTH_OPEN_ANGLE);
    if(hover){c.shadowColor='#ffba57';c.shadowBlur=9;}
    c.imageSmoothingEnabled=false;c.drawImage(hearthDrumArt.wheel,-21,-21);
    c.restore();
  }
