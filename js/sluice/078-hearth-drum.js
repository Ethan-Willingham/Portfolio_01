  // Enamelled pressure drum. Paint at native pixel resolution once. The
  // instrument needles, door, sight glass and combustion stay live.
  var hearthDrumArt = null;
  function hearthMakeDrum(box, profile) {
    var sprite = document.createElement('canvas');
    sprite.width = 256; sprite.height = 208;
    var c = sprite.getContext('2d'), drum = box.drum;
    var ink='#100f19';
    var bronze=['#2b1820','#542b26','#884733','#be7038','#e59f4f','#ffdb86','#fff1b2'];
    var copper=['#291622','#51252a','#85352a','#af4d2f','#da7844','#ffae66','#ffda92'];
    var enamel=['#0d161e','#11262f','#19383e','#235452','#30776b','#50a28a','#87c8a5'];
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
    function bolt(x,y) {
      disc(x,y+1,3,ink);disc(x,y,2,bronze[3]);rect(x-1,y-1,2,1,bronze[6]);rect(x,y+1,2,1,bronze[1]);
    }
    function band(x,y,w,h,p,vertical) {
      rect(x-1,y-1,w+2,h+2,ink);
      var steps=[2,5,6,4,4,3,3,2,1,3];
      for(var j=0;j<(vertical?w:h);j++){
        var color=p[steps[Math.floor(j*steps.length/(vertical?w:h))]];
        if(vertical)rect(x+j,y,1,h,color);else rect(x,y+j,w,1,color);
      }
    }
    // Return elbows tucked behind the shoulders. Stepped strokes keep
    // both the glints and the shadow on the outside of each bend.
    function elbow(x,y,r,w,sign,p) {
      for(var j=w;j>=-w;j--){
        var color=j===w||j===-w?ink:p[Math.round((j+w)/(2*w)*5)];
        rect(x+sign*(r+j),y,1,76,color);
        rect(sign<0?x:x-33,y-r-j,34,1,color);
        for(var a=0;a<=64;a++){
          var t=a*Math.PI/128;
          rect(x+sign*(r+j)*Math.cos(t),y-(r+j)*Math.sin(t),2,2,color);
        }
      }
    }
    elbow(39,61,23,9,-1,copper);
    elbow(216,70,24,8,1,bronze);
    band(5,64,24,9,bronze);band(5,113,24,10,bronze);
    band(229,84,23,8,copper);band(229,132,23,9,copper);
    band(13,120,12,30,copper,true);band(16,137,32,10,bronze);
    band(204,45,31,16,copper);band(224,42,7,22,bronze,true);
    band(208,141,39,13,copper);
    // Two valves rise at different heights behind the domed head.
    function stem(x,y,w) {
      band(x,y,w,44,copper,true); band(x-3,y-2,w+6,6,bronze);
      band(x-2,y+10,w+4,5,iron);
      band(x+2,y-7,w-4,4,iron,true);band(x-1,y-9,w+2,3,copper);
    }
    stem(61,12,15);stem(181,22,12);
    // Low cast plinth and feet.
    rect(26,202,203,4,'#0a0a12b3');
    for(var side=0;side<2;side++){
      var x=side?175:44;
      band(x+4,180,29,20,iron,true); band(x,196,37,7,bronze);
      band(x-4,201,45,5,iron);
    }
    // A tall enamel cylinder with a curved crown. Quantise the light into
    // hard bands, using a fixed speckle at the transitions in the glaze.
    for(var y=13;y<=193;y++){
      var v=y<52?(52-y)/39:y>171?(y-171)/23:0;
      var half=Math.round(95*Math.sqrt(1-v*v));
      rect(126-half,y,2*half+5,1,ink);
      for(var i=-half;i<=half;i++){
        var u=i/95, z=Math.sqrt(Math.max(0,1-u*u-v*v));
        var light=z*0.79-u*0.56+(y<52?0.58:-1)*v;
        var shine=Math.max(0,1-Math.abs(u+0.66)*8);
        var speck=hearthArtHash(y*277+i+103);
        var k=Math.floor(1.15+light*3.1+shine*1.4+(speck-0.5)*0.46);
        if(y>62&&y<70||y>172&&y<178)k-=1;
        if(speck>0.987)k--;
        rect(128+i,y,1,1,enamel[Math.min(6,Math.max(0,k))]);
      }
    }
    // Segmented dome, brass hoops and achromatic iron reinforcing ribs.
    for(side=-1;side<=1;side+=2){
      for(var j=1;j<=3;j++){
        for(y=15;y<52;y++){
          var bend=Math.sqrt(1-Math.pow((52-y)/39,2));
          x=128+side*Math.round((37+j*17)*bend);
          rect(x-1,y,3,1,enamel[1]);rect(x,y,1,1,j===3?bronze[4]:enamel[5]);
        }
      }
    }
    band(30,50,196,13,bronze);band(30,175,196,14,bronze);
    for(i=0;i<13;i++){bolt(38+15*i,56);bolt(38+15*i,182);}
    for(side=0;side<2;side++){
      x=side?212:34;
      band(x,64,10,109,iron,true);
      rect(x+1,67,1,103,bronze[4]);
      for(i=0;i<3;i++)bolt(x+5,75+41*i);
    }
    // Fluted brass wings flank the thermometer like a rising sun.
    for(side=-1;side<=1;side+=2){
      for(i=0;i<4;i++){
        var reach=72-i*9, y0=34+i*6;
        x=side<0?128-reach:140;
        rect(x-2,y0-2,reach-8,9,ink);
        rect(x,y0,reach-12,5,bronze[2]);
        rect(x,y0,reach-12,2,bronze[5]);
        rect(x,y0+2,reach-12,1,bronze[4]);
      }
      for(i=0;i<5;i++){
        var ux=side*Math.sin(0.18+i*0.25), uy=-Math.cos(0.18+i*0.25);
        var len=35-(i%2)*6;
        line(126+ux*20,35+uy*20,126+ux*len,35+uy*len,ink,5);
        line(127+ux*20,36+uy*20,127+ux*len,36+uy*len,bronze[4],3);
        line(127+ux*20,36+uy*20,127+ux*len,36+uy*len,bronze[6]);
      }
    }
    // Raised fire door bezel follows the solver's arch exactly.
    function bezel(dy,w,color) {
      c.beginPath();
      profile.sides.concat(profile.roof).forEach(function(p,index){
        var x=(p[0]-drum.x)/drum.sx,y=(p[1]-drum.y)/drum.sy+dy;
        if(index)c.lineTo(x,y);else c.moveTo(x,y);
      });
      c.closePath();c.lineJoin='round';c.strokeStyle=color;c.lineWidth=w;c.stroke();
    }
    bezel(3,30,ink);bezel(0,27,bronze[1]);bezel(-1,24,bronze[5]);
    bezel(0,22,bronze[3]);bezel(0,18,bronze[2]);bezel(0,15,ink);
    bezel(0,12,iron[3]);bezel(1,9,iron[1]);bezel(0,5,ink);
    for(i=0;i<7;i++)bolt(71+19*i,63+(i===3?1:0));
    for(side=-1;side<=1;side+=2){
      bolt(128+side*79,84);bolt(128+side*78,138);
      bolt(128+side*69,159);bolt(128+side*54,172);
    }
    // Cast hinge knuckles, grille track and the water-level sight tube.
    for(i=0;i<2;i++){
      y=96+i*32; band(36,y-4,23,8,bronze);
      band(42,y-8,9,16,iron,true);band(41,y-7,11,3,bronze);
    }
    band(214,75,11,92,bronze,true);rect(217,78,5,86,ink);
    for(i=0;i<13;i++)rect(218,81+6*i,3,1,iron[4]);
    rect(9,73,15,39,ink);rect(11,74,11,37,'#305053');
    rect(12,75,9,35,'#0a202e');rect(13,76,1,33,'#92bcaa');
    band(7,72,19,5,bronze);band(7,108,19,5,bronze);
    // Coal grate and removable ash drawer.
    band(73,177,110,16,iron);rect(77,179,102,11,ink);
    for(i=0;i<17;i++)rect(79+6*i,180,3,9,iron[3]);
    band(112,180,32,10,bronze);rect(116,183,24,4,ink);rect(117,186,22,1,bronze[4]);
    // A warm ivory face under a double bezel.
    disc(128,38,27,ink);disc(128,36,25,bronze[2]);disc(128,35,24,bronze[5]);
    disc(128,36,23,bronze[3]);disc(128,36,21,ink);disc(128,36,19,'#99724a');
    disc(128,37,18,'#ffda8f');disc(128,38,16,'#ffebba');
    for(i=-12;i<=12;i++){
      var angle=i*0.187, cs=Math.cos(angle), sn=Math.sin(angle);
      var r=i%3===0?11:14;
      line(128+16*sn,36-16*cs,128+r*sn,36-r*cs,i>6?'#b73223':'#452625',i%3===0?2:1);
    }
    rect(124,46,9,1,bronze[3]);rect(126,48,5,1,bronze[3]);
    // Red enamel valve wheel. Its position and rotation follow the grille.
    var wheel=document.createElement('canvas');wheel.width=wheel.height=43;
    c=wheel.getContext('2d');
    disc(21,21,20,ink);disc(21,21,18,'#712427');disc(21,20,17,'#da4626');
    disc(21,19,16,'#ff9250');disc(21,21,15,'#b02f22');disc(21,21,13,ink);
    c.globalCompositeOperation='destination-out';disc(21,21,11,ink);c.globalCompositeOperation='source-over';
    for(i=0;i<6;i++){
      var a=i*Math.PI/3;
      x=21+Math.cos(a)*15;y=21+Math.sin(a)*15;
      line(19,19,x-2,y-2,ink,5);line(20,20,x-1,y-1,'#c43220',3);
      line(20,20,x-1,y-1,'#ff9850');
    }
    disc(21,21,7,ink);disc(21,21,5,bronze[4]);disc(21,20,3,bronze[6]);disc(21,21,2,bronze[2]);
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
      c.fillStyle='#238d96';c.fillRect(14,107-level,7,level);
      c.fillStyle='#6eddd2';c.fillRect(15,107-level,2,level);
      c.fillStyle='#d1fff1';c.fillRect(14,107-level,7,1);
    }
    for(var i=0;i<6;i++){c.fillStyle='#d5c490';c.fillRect(18,80+i*5,3,1);}
    // Same 20-88 C scale as the old copper thermometer.
    var a=-2.24+4.48*Math.min(1,Math.max(0,(bathThermal.copperC-20)/68));
    c.fillStyle='#a12d24';
    for(i=-4;i<=13;i++)c.fillRect(127+Math.round(i*Math.sin(a)),35-Math.round(i*Math.cos(a)),2,2);
    c.fillStyle='#321b1a';c.fillRect(125,33,6,6);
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
      c.fillStyle=hearthArtColor('#ff812e',Math.min(1,heat));c.fillRect(x,181,3,7);
    }
    if(hearthHand.rake){c.fillStyle='#ffe397';c.fillRect(113,180,30,2);}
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
      c.fillStyle='#8e532e';c.fillRect(x,y-1,w,3);
      c.fillStyle='#e4ae64';c.fillRect(x,y-1,w,1);
      for(var j=x+3;j<x+w;j+=20){
        c.fillStyle='#272733';c.fillRect(j,y-2,4,5);
        c.fillStyle='#deb464';c.fillRect(j+1,y-1,2,2);
      }
    }
    // Two hangers fasten the fixed rail to the arch.
    for(var side=78;side<=178;side+=100){
      c.fillStyle='#100f19';c.fillRect(side-4,66,8,13);
      c.fillStyle='#394b52';c.fillRect(side-3,67,6,10);
      c.fillStyle='#83958a';c.fillRect(side-2,67,1,10);
      c.fillStyle='#e4ae64';c.fillRect(side-1,68,3,3);
      c.fillStyle='#ffdb86';c.fillRect(side-1,68,2,1);
    }
    rail(72,78,112);rail(76,y,144);
    c.translate(219,y);c.rotate(t.angle*Math.PI/HEARTH_OPEN_ANGLE);
    if(hover){c.shadowColor='#ffba57';c.shadowBlur=9;}
    c.imageSmoothingEnabled=false;c.drawImage(hearthDrumArt.wheel,-21,-21);
    c.restore();
  }
