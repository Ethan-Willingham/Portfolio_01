  // Riveted iron jacket. The shell, flanges, soot and paint wear are
  // painted once on a pixel grid. All instruments use the live bed.
  var hearthDrumArt = null;
  function hearthMakeDrum() {
    var sprite=document.createElement('canvas');
    sprite.width=256;sprite.height=208;
    var c=sprite.getContext('2d'), ink='#14151d';
    var iron=['#1c1d25','#2b2c33','#383a40','#505054','#656261','#7c7870','#918b7e','#ada391','#bfb098'];
    var rust=['#21191c','#382123','#502e28','#68392b','#814735','#945839','#ae7149','#bc885d','#c29976'];
    function rect(x,y,w,h,color) {
      c.fillStyle=color;c.fillRect(Math.round(x),Math.round(y),Math.round(w),Math.round(h));
    }
    function line(x,y,x2,y2,color,w) {
      var n=Math.ceil(Math.max(Math.abs(x2-x),Math.abs(y2-y)))||1;
      for(var i=0;i<=n;i++)rect(x+(x2-x)*i/n,y+(y2-y)*i/n,w||1,w||1,color);
    }
    function disc(x,y,r,color) {
      for(var i=-r;i<=r;i++){
        var dx=Math.round(Math.sqrt(r*r-i*i));
        rect(x-dx,y+i,2*dx+1,1,color);
      }
    }
    function stud(x,y,p) {
      disc(x,y+1,2,ink);rect(x-2,y-1,4,3,p[2]);rect(x-1,y-2,3,3,p[4]);rect(x,y-2,2,1,p[7]);
    }
    function fitting(x,y,w,h,p) {
      rect(x-1,y-1,w+2,h+2,ink);
      rect(x,y,w,h,p[2]);rect(x+1,y,w-2,h-2,p[4]);
      rect(x+1,y,Math.ceil(w*.24),h-1,p[3]);rect(x+Math.floor(w*.68),y,Math.ceil(w*.23),h-2,p[5]);
      rect(x+2,y,w-4,1,p[6]);
    }
    function riser(x,y,w,h) {
      rect(x-1,y,w+2,h,ink);
      for(var i=0;i<w;i++){
        var k=[1,2,3,3,4,4,5,5,5,6,5,3][Math.floor(i*12/w)];
        rect(x+i,y,1,h,iron[k]);
      }
      for(i=0;i<3;i++)rect(x,y+h-10+2*i,w,1,'#281e2180');
      fitting(x-4,y+h-5,w+8,7,iron);
    }
    // Supply riser, threaded couplings and a short return into the wall.
    riser(78,0,22,32); fitting(72,0,34,7,iron);fitting(74,11,30,5,rust);
    riser(154,0,16,31);fitting(150,3,24,6,iron);
    // Feet and the wide floor flange leave room for the ash pit.
    rect(42,201,164,6,'#090b13a6');
    fitting(58,191,22,14,iron);fitting(169,191,22,14,iron);
    // Each cast section has its own rounded shoulder, seam and pitting.
    // Quantised diffuse shading keeps the worn jacket matte.
    function section(x0,x1,top,bottom,bend,base) {
      for(var x=x0;x<=x1;x++){
        var u=(x-x0)/(x1-x0), arc=Math.round(bend*Math.sqrt(Math.max(0,4*u*(1-u))));
        var y0=top+arc,y1=bottom+arc;
        rect(x,y0-1,1,y1-y0+3,ink);
        var tone=[1,2,3,3,4,4,4,5,5,5,6,6,6,7,7,6,5,3][Math.floor(u*17.99)];
        var streak=hearthArtHash(x*107+top*3);
        for(var y=y0;y<y1;y++){
          var grain=hearthArtHash(117*x+1777*y), chip=hearthArtHash(131*(x>>2)+71*(y>>2));
          var tint=tone+base+(y===y0?1:0)-(y>=y1-2?2:0);
          if(streak>.92&&y-y0<streak*10&&grain<.75)tint--;
          if(grain<.04||chip>.93&&grain<.42)tint--;
          if(grain>.973)tint++;
          var oxide=(y-y0<2||y1-y<3||streak>.96&&y-y0<16)&&chip+grain>1.23;
          rect(x,y,1,1,(oxide?rust:iron)[Math.max(0,Math.min(7,tint))]);
        }
      }
    }
    // Slightly elliptical top casting. The seams line up with the studs.
    for(var y=24;y<=44;y++){
      var rx=Math.round(75*Math.sqrt(Math.max(0,1-Math.pow((y-35)/11,2))));
      rect(124-rx,y,2*rx,1,ink);rect(125-rx,y,2*rx-2,1,iron[y<30?4:6]);
      for(var sand=0;sand<rx*.15;sand++){
        var grit=hearthArtHash(y*201+sand);
        rect(125-rx+grit*(2*rx-4),y,2,1,grit<.45?iron[4]:iron[5]);
      }
    }
    fitting(68,30,41,7,iron);fitting(147,29,29,7,iron);
    for(var i=0;i<5;i++){var sx=61+i*31;rect(sx,31+(i%2),6,5,iron[2]);rect(sx,31+(i%2),5,2,iron[6]);}
    section(50,199,35,42,6,0);
    section(51,198,43,68,6,0);
    section(52,197,70,99,6,-1);
    section(53,196,101,132,6,0);
    section(54,195,134,142,6,-1);
    section(56,193,144,185,6,0);
    section(53,196,186,193,6,-1);
    // Runoff below the inspection covers and along the cast seams.
    for(i=0;i<21;i++){
      var drop=hearthArtHash(i+97), px=61+Math.floor(125*drop);
      var py=[47,75,105,151,177][i%5];
      rect(px,py,1+i%2,6+Math.round(drop*7),'#3b2a2770');
    }
    // Rear tie bolts and the vertical level glass on the left.
    for(i=0;i<4;i++){
      var by=[49,78,109,143][i];
      fitting(49,by,12,7,iron);stud(55,by+3,iron);
    }
    rect(61,56,13,62,ink);rect(63,60,9,53,'#19282d');rect(63,61,1,50,'#719598');
    fitting(59,55,16,7,iron);fitting(59,110,16,7,iron);
    // Thermometer on its own elbow. The face is faded ivory.
    rect(34,46,6,12,ink);rect(35,50,4,7,iron[4]);fitting(34,54,21,6,iron);
    disc(36,34,19,ink);disc(35,33,17,iron[2]);disc(37,32,17,iron[5]);
    disc(37,32,15,iron[0]);disc(37,32,13,'#a18967');disc(37,33,12,'#d4bf94');
    for(i=-5;i<=5;i++){
      var a=.44*i;
      for(var j=i%2?10:8;j<=11;j++)rect(37+j*Math.sin(a),32-j*Math.cos(a),1,1,i>3?rust[4]:iron[1]);
    }
    rect(34,39,7,1,'#92744d');
    // Cast clean-out covers and the deeper loading port. The lower
    // plate carries the rotating register that meters air below the bed.
    function casting(x,y,w,h) {
      rect(x-2,y+2,w+4,h+3,'#170f16ad');rect(x,y-1,w,h+2,ink);rect(x-1,y,w+2,h,ink);
      for(var j=0;j<h;j++)for(var i=0;i<w;i++){
        var k=i<3||j>h-4?2:i<9?3:i>w*.76?5:4;
        if(j===0||i===w-1)k=6;
        var chip=hearthArtHash(x*59+(i>>1)*19+(j>>1)*233), grain=hearthArtHash(139*i+43*j);
        if(grain<.11)k--;else if(grain>.93)k++;
        rect(x+i,y+j,1,1,chip>.90&&grain<.5?iron[Math.min(k,5)]:rust[k]);
      }
    }
    casting(103,49,81,18);
    rect(110,52,66,10,rust[3]);rect(111,53,64,8,rust[4]);
    for(i=0;i<10;i++)rect(141-i,51+i,6,1,rust[2]);
    stud(108,58,iron);stud(179,58,iron);
    casting(86,72,106,66);
    rect(89,75,98,57,ink);rect(91,77,94,54,rust[1]);
    for(i=0;i<2;i++){
      fitting(82,80+i*36,8,14,iron);fitting(188,85+i*32,9,7,rust);
      stud(193,88+i*32,iron);
    }
    // A heavy lower sill with individual air slots just under the fuel.
    rect(93,130,91,9,ink);rect(93,130,91,1,iron[4]);
    for(i=0;i<13;i++)rect(94+i*7,132,3,6,iron[2]);
    casting(88,141,94,36);
    for(i=0;i<2;i++){
      fitting(177,143+i*24,11,8,iron);stud(183,146+i*24,rust);
      stud(93,145+i*27,iron);
    }
    // Draft linkage, tension spring and inspection tag.
    line(38,61,85,176,ink,3);line(39,61,86,176,iron[5]);
    for(i=0;i<8;i++)line(39+i,66+i*2,43+i,64+i*2,iron[3],2);
    rect(91,158,17,9,rust[1]);for(i=0;i<6;i++)rect(93+i*2,157,1,10,iron[5]);
    rect(154,153,21,14,rust[2]);rect(155,154,19,12,'#957658');
    for(i=0;i<3;i++)rect(159,157+i*3,11-2*i,1,'#553d32');
    stud(156,160,iron);stud(173,160,iron);
    // Grey iron backing keeps the round air holes visible in daylight.
    disc(132,160,21,rust[1]);disc(132,159,20,iron[1]);disc(132,159,19,rust[5]);disc(132,159,17,ink);
    // A small foot board and bracket carry the leather bellows.
    fitting(8,182,66,6,iron);fitting(14,188,8,14,iron);fitting(56,188,8,14,iron);
    rect(8,201,63,4,ink);rect(9,201,61,1,iron[4]);
    // The air trunk leads from the bellows into the register.
    rect(59,165,60,11,ink);rect(60,166,58,8,iron[3]);rect(60,168,58,4,iron[0]);
    fitting(80,164,6,12,iron);
    return sprite;
  }
  function hearthDrawDrum(c,L,bed) {
    var d=L.box.drum;
    if(!hearthDrumArt)hearthDrumArt=hearthMakeDrum();
    c.save();c.translate(d.x,d.y);c.scale(d.sx,d.sy);
    c.imageSmoothingEnabled=false;
    // Flanged connections into the underside of the deck.
    var capY=(L.landingY-d.y)/d.sy;
    for(var post=0;post<2;post++){
      var px=post?154:78,w=post?16:22;
      c.fillStyle='#16161e';c.fillRect(px-1,capY,w+2,1-capY);
      c.fillStyle='#484649';c.fillRect(px,capY+1,w,-capY);
      c.fillStyle='#69655f';c.fillRect(px+w*.65,capY+1,w*.24,-capY);
      c.fillStyle='#282529';c.fillRect(px-4,capY,w+8,2);
    }
    c.drawImage(hearthDrumArt,0,0);
    // Water rises in the glass with the fill. The needle measures the
    // actual copper, so it can lead the water temperature on the HUD.
    var level=Math.round(47*Math.min(1,Math.max(0,bathWater/BATH_FILL)));
    if(level){
      c.fillStyle='#307d80';c.fillRect(64,109-level,8,level);
      c.fillStyle='#6cc5bb';c.fillRect(65,109-level,2,level);
      c.fillStyle='#bde0cd';c.fillRect(64,109-level,8,1);
    }
    for(var i=0;i<6;i++){c.fillStyle='#c6be9b';c.fillRect(69,65+i*8,3,1);}
    var a=-2.2+4.4*Math.min(1,Math.max(0,(bathThermal.copperC-20)/68));
    c.fillStyle='#933720';
    for(i=-2;i<=9;i++)c.fillRect(36+Math.round(i*Math.sin(a)),31-Math.round(i*Math.cos(a)),2,2);
    c.fillStyle='#352422';c.fillRect(35,30,4,4);
    // Reflected firelight follows individual coals above the grate.
    for(i=0;i<13;i++){
      var x=97+7*i,heat=0;
      for(var j=0;j<bed.chunks.length;j++){
        var b=bed.chunks[j];
        if(b.held||!b.lit||b.ash)continue;
        var dx=(d.x+x*d.sx-L.box.x)*HEARTH_WIDTH/L.box.w-b.x,dy=HEARTH_FLOOR-b.y;
        heat+=b.heat*8400/(8400+dx*dx+dy*dy);
      }
      if(heat>0){
        c.fillStyle=hearthArtColor('#f0762b',Math.min(1,heat));c.fillRect(x,132,4,6);
        c.fillStyle=hearthArtColor('#ffc35c',Math.min(1,heat*.7));c.fillRect(x,132,4,2);
      }
    }
    if(hearthHand.rake){c.fillStyle='#d69955';c.fillRect(96,138,84,2);}
    c.restore();
  }

  function hearthDrawDamper(c,box,door,t,hover) {
    var d=box.drum, bed=hearthBeds.boiler, open=hearthDraftFraction(t.angle);
    var air=Math.min(1,bed.air*2)*(.48+.52*open);
    c.save();c.translate(d.x,d.y);c.scale(d.sx,d.sy);
    if(air>.01){
      // A compression stroke pushes air through the horizontal inlet
      // and up through the grate. Closing the register reduces the flow.
      var flow=t.airTravel;
      c.fillStyle=hearthArtColor('#acddda',air);
      for(var i=0;i<4;i++){
        var x=64+Math.floor((flow+12*i)%48);
        c.fillRect(x,169,6,2);
      }
      for(i=0;i<5;i++){
        var lift=(flow*.56+i*7)%16;
        c.fillStyle=hearthArtColor('#b2dcdb',air*(1-lift/16));
        c.fillRect(109+14*i,140-Math.floor(lift),2,4);
      }
    }
    // Three ports sit behind a second perforated disc. The overlap is
    // the same open fraction used by the combustion model.
    c.translate((door.x-d.x)/d.sx,(door.y-d.y)/d.sy);
    function sector(a,b,r,color) {
      if(b<=a)return;
      c.beginPath();c.moveTo(0,0);c.arc(0,0,r,a,b);c.closePath();
      c.fillStyle=color;c.fill();
    }
    var step=Math.PI/3, rot=step*(1-open);
    sector(0,6.29,16,'#5f3327');
    for(i=0;i<3;i++){
      var start=2*i*step-.53;
      sector(start+rot,start+rot+step,15,'#372225');
      sector(start+rot,start+step,15,'#14141b');
      if(bed.heat>.01)sector(start+rot,start+step,14,hearthArtColor('#ed6927',bed.heat*.76));
    }
    c.rotate(rot);
    for(i=0;i<3;i++){
      c.rotate(step*2);
      c.fillStyle='#a16846';c.fillRect(4,-1,12,2);
    }
    sector(0,6.29,5,'#281a1c');sector(0,6.29,3,'#977253');
    // Offset crank with a worn wooden knob. It follows the hand.
    c.rotate(-.52);
    c.fillStyle='#191b21';c.fillRect(3,-3,18,6);
    c.fillStyle='#6c6960';c.fillRect(4,-2,16,3);
    c.translate(19,0);
    sector(0,6.29,5.5,'#1b1519');sector(0,6.29,4.2,hover?'#f6cd79':'#b4532d');
    c.fillStyle=hover?'#fff3c7':'#de9460';c.fillRect(-2,-3,4,2);
    c.restore();
  }

  // The scuttle and flint use the same button handlers as the tool
  // rail. Nothing is spent until a piece actually enters the chamber.
  function hearthDrawSupplies(c,L,guide) {
    var d=L.box.drum, bin=L.scuttle, flint=L.striker, h=hearthHand;
    function over(r) { return h.visible&&!bathToolTouchControls()&&hearthContains(r,h.x,h.y); }
    function place(r) {
      c.save();c.translate(r.cx,r.cy);c.scale(d.sx,d.sy);
    }
    var count=hearthMaterialCount(h.material);
    var dragging=hearthPress&&hearthPress.action==='drop'&&hearthPress.dragging;
    var lit=over(bin)||guide.action==='drop';
    place(bin);
    // Splayed iron pail with a wire bail and the selected stock.
    c.lineWidth=2;c.strokeStyle='#75695e';
    c.beginPath();c.arc(0,-3,20,Math.PI,Math.PI*2);c.stroke();
    c.fillStyle='#14151b';c.fillRect(-23,-8,46,12);
    if(count>0){
      var piece=hearthRackIcon(h.material), pile=Math.min(5,count)-(dragging?1:0);
      for(var j=0;j<pile;j++){
        var xy=[[-11,-7],[3,-10],[14,-6],[-6,-16],[9,-15]][j];
        c.save();c.translate(xy[0],xy[1]);c.rotate(j*2.3);
        hearthDrawCoal(c,piece,0,0,10/piece.r,hearthToolTime);c.restore();
      }
    }
    function side(x0,x1,x2,x3,color) {
      c.fillStyle=color;c.beginPath();c.moveTo(x0,-5);c.lineTo(x1,-5);
      c.lineTo(x2,21);c.lineTo(x3,21);c.closePath();c.fill();
    }
    side(-24,24,20,-20,'#10111b');side(-22,22,18,-18,'#505254');
    side(-22,-10,-8,-18,'#373842');side(9,18,14,7,'#696965');
    c.fillStyle='#323339';c.fillRect(-20,15,40,2);
    c.fillStyle='#191822';c.fillRect(-25,-7,50,6);c.fillRect(-20,20,40,4);
    c.fillStyle=lit?'#e1ac63':'#887a69';c.fillRect(-24,-6,48,2);c.fillRect(-19,20,38,1);
    hearthIronBolt(c,0,2,2.5);c.restore();
    place(flint);
    var ready=guide.fuel>guide.lit, glow=over(flint)||ready;
    // Rest the striker on a bracket within reach of the fuel port.
    c.fillStyle='#14151d';c.fillRect(-34,7,56,8);
    c.fillStyle='#46454a';c.fillRect(-31,8,51,5);
    c.fillStyle=glow?'#dfa360':'#817b72';c.fillRect(-31,8,51,2);
    c.fillStyle='#302d33';c.fillRect(-26,12,8,11);
    c.beginPath();c.moveTo(-23,21);c.lineTo(2,13);c.strokeStyle='#383841';c.lineWidth=3;c.stroke();
    hearthIronBolt(c,-22,18,2);
    if(!hearthPress||hearthPress.action!=='light'||!hearthPress.dragging){
      hearthDrawStriker(c,-1,-3,.75,0);
      if(ready){
        var sz=1+Math.round(2*(1+Math.sin(hearthToolTime*5)));
        c.fillStyle='#ffcd73';c.fillRect(-4,-12-sz,2,sz*2+1);c.fillRect(-3-sz,-12,sz*2+1,2);
      }
    }
    c.restore();
  }
