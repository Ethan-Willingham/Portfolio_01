  // One 256 x 208 sprite for the boiler and masonry. Only the glass, dial,
  // dampers, bellows and light from the coals need to move.
  var hearthDrumArt = null;
  function hearthMakeDrum(box, profile) {
    var sprite = document.createElement('canvas');
    sprite.width = 256; sprite.height = 208;
    var c = sprite.getContext('2d'), drum = box.drum;
    var ink = '#0d1019';
    var iron = ['#11131e','#1b222c','#293541','#40505a','#647477','#94a09a','#c5c8ad'];
    var cu = ['#291922','#462127','#6c2f27','#8f3d25','#af4e28','#cc6734','#e78843','#fba85e','#ffd185','#ffe9ae'];
    function rect(x,y,w,h,color) {
      c.fillStyle = color; c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
    }
    function disc(x,y,r,color) {
      for (var j=-r;j<=r;j++) {
        var a=Math.floor(Math.sqrt(r*r-j*j)+0.3);
        rect(x-a,y+j,2*a+1,1,color);
      }
    }
    function bolt(x,y) {
      disc(x,y,2,ink);rect(x-1,y-1,3,3,iron[3]);rect(x-1,y-1,2,1,iron[5]);
    }
    function metal(x,y,w,h,p,vertical) {
      var n=vertical?w:h;
      rect(x-1,y-1,w+2,h+2,ink);
      for(var i=0;i<n;i++){
        var k=[2,4,6,5,4,3,2,1,1,3][Math.floor(i*10/n)];
        var color=p===cu?cu[k+1]:iron[k];
        if(vertical)rect(x+i,y,1,h,color);else rect(x,y+i,w,1,color);
      }
    }

    // The stone plinth steps out at the left to support the bellows.
    // Stagger the courses and break up a few of the exposed edges.
    var clay=['#68332b','#743b30','#85432f','#70382e','#8b4832','#7c3d2f'];
    var stone=['#45424a','#514d52','#585158','#484650','#4c494e','#534b4d'];
    function course(x,y,end,w,h,grey,offset) {
      var n=0;
      while(x<end){
        var span=Math.min(end-x,n===0&&offset?Math.ceil(w*.57):w);
        if(end-x-span<10)span=end-x;
        var k=Math.floor(hearthArtHash(351*x+91*y)*6);
        rect(x,y,span,h,'#211922');
        rect(x+1,y,span-1,h-1,grey?'#292834':'#412328');
        rect(x+1,y+1,span-2,h-4,(grey?stone:clay)[k]);
        rect(x+2,y+1,span-5,1,grey?'#847977':'#b46a46');
        rect(x+2,y+2,1,h-6,grey?'#655f62':'#904c38');
        rect(x+4+k,y+3,3,1,grey?'#6f6667':'#945339');
        rect(x+span-5,y+h-5,3,2,grey?'#393440':'#55292a');
        if(k===3)rect(x+span-6,y,3,2,'#251c23');
        x+=span;n++;
      }
    }
    rect(6,199,244,8,'#090a14b8');
    rect(24,86,222,119,ink);
    for(var i=0;i<9;i++)course(26,90+i*12,244,29,12,false,i%2);
    rect(23,90,222,6,'#150e1b99');
    rect(236,92,8,101,'#1a101767');
    rect(21,81,227,10,ink);
    course(22,82,247,49,10,true);
    rect(6,193,244,12,ink);course(7,194,249,43,11,true);
    rect(8,204,241,1,iron[1]);
    rect(5,181,70,14,ink);course(7,182,73,37,12,true);

    // A shallow segmental arch of tapered firebricks over the iron
    // throat. Draw at native resolution to keep the mortar one pixel wide.
    var arch=['#aa5836','#93462d','#a35433','#b56037','#984b31'];
    for(var y=85;y<179;y++)for(var x=47;x<=227;x++){
      var dx=Math.abs(x-137), dy=Math.max(0,132-y);
      var r=Math.pow(Math.pow(dx/86,3.3)+Math.pow(dy/45,3.3),1/3.3);
      if(r>1.05)continue;
      var inner=Math.pow(dx/71,3.3)+Math.pow(dy/31,3.3);
      var joint=dy?Math.atan2(x-137,dy*2.7)*13/Math.PI+6.5:(y-132)/15;
      var j=joint-Math.floor(joint), red=arch[Math.floor(joint)%arch.length];
      if(inner<=1)red='#1b171e';
      else if(r>1.012||j<.045)red='#291922';
      else if(r>.986||j<.09)red='#d18a54';
      else if(inner<1.2||j>.91)red='#5f3029';
      rect(x,y,1,1,red);
    }
    // The dark inner lip exactly follows the coal collision surface.
    c.beginPath();
    profile.sides.concat(profile.roof).forEach(function(p,index){
      var px=(p[0]-drum.x)/drum.sx,py=(p[1]-drum.y)/drum.sy;
      if(index)c.lineTo(px,py);else c.moveTo(px,py);
    });
    c.closePath();c.lineJoin='round';
    function lip(w,color) {c.strokeStyle=color;c.lineWidth=w;c.stroke();}
    lip(13,ink);lip(11,'#53403c');lip(8,'#382829');lip(5,ink);
    // Long iron sill, ash pan, and the guide for the draught slide.
    rect(61,178,154,16,ink);rect(63,179,150,1,iron[4]);
    rect(65,181,146,11,iron[2]);rect(65,182,146,8,iron[1]);
    for(i=0;i<20;i++)rect(69+i*7,182,4,8,ink);
    rect(118,180,39,12,ink);metal(121,182,33,7,iron);
    rect(125,184,25,5,ink);rect(127,187,21,1,iron[4]);
    rect(220,99,16,80,ink);rect(221,100,14,77,iron[3]);
    rect(222,101,2,74,iron[4]);rect(225,104,6,70,iron[0]);
    bolt(228,103);bolt(228,174);
    for(i=0;i<6;i++)rect(232,111+11*i,3,1,iron[5]);

    // The left elbow dives into the brickwork behind the bellows.
    // The right union sits on the centreline of the flue under the pool.
    metal(9,70,13,19,cu,true);
    var elbow=[0,3,2,1,2,3,4,5,6,7,8,7,5,3,0];
    for(y=0;y<=25;y++)for(x=0;x<=25;x++){
      var radius=Math.round(Math.hypot(x,y));
      if(radius>=11&&radius<=25){
        rect(33-x,71-y,1,1,cu[elbow[radius-11]]);
        rect(33-x,88+y,1,1,cu[elbow[25-radius]]);
      }
    }
    metal(5,77,21,7,iron);
    rect(33,95,14,23,ink);rect(34,97,11,19,iron[2]);bolt(39,99);bolt(39,113);
    metal(31,100,10,12,cu);metal(32,98,5,16,iron,true);
    metal(31,47,20,13,cu);metal(29,44,7,19,iron,true);
    metal(206,46,28,15,cu);metal(224,42,8,23,iron,true);
    // Two bolted saddles support a horizontal rolled copper pressure vessel.
    for(i=0;i<2;i++){
      x=i?177:74;
      rect(x-14,66,29,16,ink);rect(x-10,68,21,12,iron[2]);
      metal(x-17,77,35,5,iron);bolt(x-13,79);bolt(x+13,79);
    }
    // Cylindrical shell and spun end caps. Long bands of reflected light
    // wrap around the ends. The three broken glints repeat the windows.
    for(y=25;y<=81;y++){
      var v=(y-53)/28, half=Math.round(22*Math.sqrt(1-v*v));
      rect(55-half,y-1,140+2*half,3,ink);
    }
    for(y=26;y<=80;y++){
      v=(y-53)/27;half=Math.round(21*Math.sqrt(1-v*v));
      for(x=57-half;x<=192+half;x++){
        var u=(x<57?x-57:x>192?x-192:0)/21;
        var z=Math.sqrt(Math.max(0,1-u*u-v*v));
        var k=3.1+z*1.55-v*2.35-u*1.65;
        var stripe=Math.abs(v+.48-.26*u*u);
        if(stripe<.13)k+=1.35;
        if(stripe<.045)k+=1.1;
        if(v>.23)k-=1;
        if(v>.72)k+=1.4;
        if(v>.86)k-=1;
        if(v<-.88)k-=1.5;
        if(u>.75&&z<.33)k+=2;
        if(hearthArtHash(17*x+101*y)>.987)k-=.6;
        rect(x,y,1,1,cu[Math.max(1,Math.min(8,Math.floor(k)))]);
      }
    }
    rect(58,26,134,1,cu[8]);rect(74,27,87,1,cu[6]);
    for(i=0;i<3;i++){
      x=92+i*24;
      for(y=0;y<6-i;y++){
        rect(x-y,36+y,19-i*3,1,y<2?cu[7]:cu[8]);
        if(y===4)rect(x-y,36+y,13-i*2,1,cu[9]);
      }
    }
    rect(82,45,51,1,cu[6]);rect(142,45,14,1,cu[6]);
    rect(85,67,83,1,cu[3]);rect(95,74,62,1,cu[5]);
    // Seams on the two spun caps, then the two retaining straps.
    for(i=0;i<2;i++){
      x=i?193:56;
      rect(x-1,27,3,52,cu[2]);rect(x,28,1,47,cu[6]);
      for(y=33;y<77;y+=10){rect(x-1,y,3,3,cu[1]);rect(x-1,y,2,1,cu[7]);}
      x=i?177:74;
      rect(x-6,23,13,56,ink);rect(x+7,26,3,50,'#26131c77');
      for(y=24;y<78;y++){
        var shade=y<27?3:y<34?4:y<41?5:y<45?4:y<57?3:y<70?2:1;
        rect(x-5,y,11,1,iron[shade]);rect(x-4,y,1,1,iron[shade+1]);rect(x+4,y,2,1,iron[shade-1]);
      }
      bolt(x,32);bolt(x,58);bolt(x,73);
    }
    // Water glass with two short stand-offs and a recessed blue backing.
    rect(83,32,14,44,cu[1]);rect(85,34,10,40,'#0b2331');
    rect(85,36,1,34,'#77a19a');metal(82,31,15,6,iron);metal(82,70,15,5,iron);
    // A capped relief stem on the left. The thermometer is on its own
    // short neck, clear of the light on the barrel.
    metal(58,12,8,13,cu,true);metal(54,21,16,5,iron);metal(53,9,18,6,iron);
    metal(150,11,10,15,cu,true);metal(145,22,20,5,iron);
    disc(155,17,16,ink);disc(155,16,15,iron[5]);disc(155,17,14,iron[3]);
    disc(155,16,13,ink);disc(155,16,11,'#c2baa3');disc(155,17,10,'#f7e4bf');
    for(i=-4;i<=4;i++){
      var a=i*.55;
      for(j=8;j<=10;j++)rect(155+j*Math.sin(a),16-j*Math.cos(a),1,1,i>2?'#ac3723':iron[1]);
    }
    // Two receding rows of refractory bricks, clipped to the working
    // opening at draw time. The centre is transparent over the back wall.
    var lining=document.createElement('canvas');
    lining.width=132;lining.height=74;c=lining.getContext('2d');
    for(y=0;y<74;y++)for(x=0;x<132;x++){
      dx=Math.abs(x-66);dy=Math.max(0,47-y);
      var depth=Math.hypot(dx/65,dy/48);
      if(depth<.72)continue;
      var course2=depth>.88;
      var seam=dy?Math.atan2(x-66,dy*1.36)*12/Math.PI+6:(y-47)/13+12;
      if(!course2)seam+=.5;
      var tint=course2?'#3c2929':'#271e22';
      if(depth<.745||course2&&depth<.91)tint=course2?'#62392d':'#48302a';
      if(depth>1.07||seam%1<.085)tint='#19141b';
      rect(x,y,1,1,tint);
    }
    return {shell:sprite,lining:lining};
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
      c.fillStyle='#238d96';c.fillRect(86,69-level,8,level);
      c.fillStyle='#6eddd2';c.fillRect(87,69-level,2,level);
      c.fillStyle='#d1fff1';c.fillRect(86,69-level,8,1);
    }
    for(var i=0;i<6;i++){c.fillStyle='#d5c490';c.fillRect(91,42+i*5,3,1);}
    // Same 20-88 C scale as the old copper thermometer.
    var a=-2.24+4.48*Math.min(1,Math.max(0,(bathThermal.copperC-20)/68));
    c.fillStyle='#a12d24';
    for(i=-2;i<=7;i++)c.fillRect(154+Math.round(i*Math.sin(a)),15-Math.round(i*Math.cos(a)),2,2);
    c.fillStyle='#321b1a';c.fillRect(153,14,4,4);
    c.fillStyle='#eea74f';c.fillRect(154,15,2,2);
    // A warm underglow on the copper between the two iron saddles.
    if(bed.heat>0.01){
      c.fillStyle=hearthArtColor('#fc7030',bed.heat*.32);c.fillRect(82,76,89,3);
      c.fillStyle=hearthArtColor('#ffb34a',bed.heat*.6);c.fillRect(99,79,52,1);
    }
    // Reflected firelight follows the active parts of the grate.
    for(i=0;i<20;i++){
      if(i>=7 && i<=12)continue;
      var x=69+7*i, heat=0;
      for(var j=0;j<bed.chunks.length;j++){
        var b=bed.chunks[j];
        if(b.held||!b.lit||b.ash)continue;
        var dx=(d.x+x*d.sx-L.box.x)*HEARTH_WIDTH/L.box.w-b.x, dy=HEARTH_FLOOR-b.y;
        heat+=b.heat*8400/(8400+dx*dx+dy*dy);
      }
      if(heat>0){
        c.fillStyle=hearthArtColor('#ff812e',Math.min(1,heat));c.fillRect(x,182,4,8);
        c.fillStyle=hearthArtColor('#ffca56',Math.min(1,heat*.7));c.fillRect(x,182,4,2);
      }
    }
    if(hearthHand.rake){c.fillStyle='#ffe397';c.fillRect(121,182,33,2);}
    c.restore();
  }

  function hearthDrawDamper(c,box,door,t,hover) {
    var d=box.drum, handleY=(door.y-d.y)/d.sy;
    // The grille retracts behind the arch. Clip against the same profile
    // as the fire so no bars hang in the air when fully open.
    var closed=(Math.cos(t.angle)-Math.cos(HEARTH_OPEN_ANGLE))/(1-Math.cos(HEARTH_OPEN_ANGLE));
    if(closed>.005){
      c.save();
      hearthCasingPath(c,hearthCasingProfile(box,true),true);c.clip();
      c.translate(d.x,d.y);c.scale(d.sx,d.sy);
      var y=99+closed*75;
      for(var i=-5;i<=5;i++){
        if(!i)continue;
        var x=137+i*11;
        c.fillStyle='#0d1019';c.fillRect(x-2,99,4,y-99);
        c.fillStyle='#556064';c.fillRect(x-1,99,1,y-99);
        c.fillStyle='#292f38';c.fillRect(x,99,1,y-99);
      }
      c.fillStyle='#100f19';c.fillRect(67,y-2,140,6);
      c.fillStyle='#455058';c.fillRect(67,y-1,140,3);
      c.fillStyle='#8f8977';c.fillRect(67,y-1,140,1);
      c.restore();
    }
    // Sliding cast-iron shoe and a red wooden grip on the right jamb.
    c.save();c.translate(d.x,d.y);c.scale(d.sx,d.sy);
    c.translate(228,Math.round(handleY));
    c.fillStyle='#0e111a';c.fillRect(-10,-8,20,17);
    c.fillStyle='#58666b';c.fillRect(-9,-7,18,12);
    c.fillStyle='#a0a99e';c.fillRect(-8,-7,16,1);
    c.fillStyle='#1a171c';c.fillRect(-14,-4,29,11);
    c.fillStyle='#821e1e';c.fillRect(-13,-3,27,8);
    c.fillStyle='#d33b20';c.fillRect(-12,-3,25,6);
    c.fillStyle=hover?'#c0fff1':'#ff8760';c.fillRect(-11,-2,23,2);
    for(var side=-11;side<=11;side+=22){
      c.fillStyle='#251e20';c.fillRect(side-1,-4,3,10);
      c.fillStyle='#c68a4c';c.fillRect(side,-3,2,7);
      c.fillStyle='#ffce83';c.fillRect(side,-2,2,2);
    }
    c.restore();
  }
