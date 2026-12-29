  // The inspection window uses the same coordinates as washStep. Backplate
  // and foreground are drawn separately to put the ore inside the glass.
  var washPlate = null;
  function paydirtDrawMachine(c,box,state) {
    if (!c || box.w <= 0 || box.h <= 0) return;
    var b = washBed || washCreate(), t = b.time, f = b.flow;
    var w = 1200, h = 480, scale = Math.min(box.w/w,box.h/h);
    var p = paydirt && paydirt.pending, q = state && state.quantity || 0;
    var metal = '#182024', rim = '#0b141a', brass = '#d9984a', hi = '#ffe093', copper = '#a34e27';
    var lift = 5.2+b.lift*15, slope = Math.atan(.164), jetX = b.nozzle;
    var i,j,x,y,a,u,v,r,s;
    var light = typeof computeSunY === 'function' ? computeSunY(timeOfDay) : .4;
    var phase = light < -.13 ? 0 : light < .28 ? 1 : 2;
    function mix(a,b,p) { return a+(b-a)*p; }
    function hash(i) { var h = Math.sin(i*78.233+33.4)*45348.9; return h-Math.floor(h); }
    function grad(y,y2,colors,horizontal) {
      var g = horizontal ? c.createLinearGradient(y,0,y2,0) : c.createLinearGradient(0,y,0,y2);
      for(var k=0;k<colors.length;k++) g.addColorStop(k/(colors.length-1),colors[k]);
      return g;
    }
    function glow(x,y,r,color) {
      var g = c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color); g.addColorStop(1,'rgba(255,193,86,0)');
      c.fillStyle=g; c.fillRect(x-r,y-r,2*r,2*r);
    }
    function rect(x,y,w,h,fill,edge,th) {
      if (fill){ c.fillStyle=fill; c.fillRect(x,y,w,h); }
      if(edge){ c.strokeStyle=edge; c.lineWidth=th||2; c.strokeRect(x,y,w,h); }
    }
    function circle(x,y,r,fill,edge,th) {
      c.beginPath(); c.arc(x,y,r,0,2*Math.PI);
      if(fill){ c.fillStyle=fill; c.fill(); }
      if(edge){ c.strokeStyle=edge; c.lineWidth=th||2; c.stroke(); }
    }
    function trace(l) {
      c.beginPath(); c.moveTo(l[0],l[1]);
      for(var k=2;k<l.length;k+=2)c.lineTo(l[k],l[k+1]);
    }
    function stroke(l,col,th) { trace(l); c.strokeStyle=col; c.lineWidth=th||1; c.stroke(); }
    function poly(l,fill,edge,th) {
      trace(l); c.closePath(); c.fillStyle=fill; c.fill();
      if(edge){ c.strokeStyle=edge; c.lineWidth=th||2; c.stroke(); }
    }
    function bolt(x,y,r) {
      r=r||3.1; circle(x,y,r,'#7c8177',rim,1.3);
      stroke([x-r*.4,y-r*.48,x+r*.3,y-r*.48],'#ded5b8',1.1);
    }
    function pipe(l,d) {
      stroke(l,rim,d+5);stroke(l,'#512713',d+1);stroke(l,'#a5572e',d-4);
      c.save(); c.translate(-1.5,-1.5);stroke(l,'#de9651',d*.46);
      c.translate(-1.6,-1.6);stroke(l,'#ffda86',d*.09); c.restore();
    }
    function band(x,y,ang) {
      c.save(); c.translate(x,y); c.rotate(ang);
      rect(-13,-5,26,10,grad(-13,13,['#292c30','#b5b2a2','#40474b'],true),rim);
      c.restore();
    }
    function word(x,y,size,text,col) {
      c.fillStyle=col; c.font='bold '+size+'px '+(typeof UI_FONT === 'string' ? UI_FONT : 'monospace');
      c.textAlign='center'; c.fillText(text,x,y);
    }
    // When the same riffle catches several packs in a burst, give each
    // price its own line. All float at the same speed, so choose it once.
    function placePrice(e,index) {
      e.gain=(e.n>1?e.n+' for $':'+$')+e.v.toLocaleString();
      e.priceY=e.y-49;
      for(var y=e.priceY;y>55;y-=24){
        var j=0;
        for(;j<index;j++){
          var prev=b.flashes[j];
          if(Math.abs(prev.x-e.x)>6*(prev.gain.length+e.gain.length)+6)continue;
          if(Math.abs(prev.priceY-y-(prev.age-e.age)*44)<22)break;
        }
        if(j===index){e.priceY=y;return;}
      }
    }
    function trestle(x,y) {
      c.save();c.translate(x,y);
      var base=431-y;
      for(var d=-1;d<=1;d+=2) {
        var dx=35*d;
        poly([-12,0,10,0,dx+12,base,dx-10,base],d===-1?'#73402a':'#452c21',rim);
        stroke([-7,0,dx-5,base],'#ac6b3d',2);
        stroke([3,8,dx+5,base-14],'#321d19',1.5);
        rect(dx-12,base-13,26,14,'#40474a',rim);
        bolt(dx,base-7);
      }
      rect(-31,base*.62-6,62,12,'#402f28',rim);
      bolt(-20,base*.62);bolt(20,base*.62);
      rect(-68,base,136,14,'#51473e',rim);
      rect(-65,base+1,130,2,'#978778');
      c.restore();
    }
    // Inside the mill the outdoor simulation rests. The view through
    // the panes keeps its own small, visual sample of the same front.
    function millView(){
      var wet=weather.pcp, cover=p4SnowCover();
      if(wet<.01 && cover<.03)return;
      var flakes=weatherPrecipType()==='snow', wind=p4WindSpeed();
      var ww=888,hh=257;
      c.save();
      c.beginPath();
      for(var k=0;k<5;k++){
        var left=284+179.8*k, right=left+166;
        c.rect(left,50,166,85);
        var y0=110+left*.164, y1=110+right*.164;
        c.moveTo(left,146);c.lineTo(right,146);c.lineTo(right,y1);c.lineTo(left,y0);c.closePath();
      }
      c.clip();
      c.globalAlpha=wet*(phase===0 ? .26:.49);
      rect(277,48,899,256,grad(48,300,['#24354e','#7f9dab']));
      var count=Math.ceil(wet*(flakes?292:137));
      var particles=b.panes||(b.panes=[]), dt=Math.max(0,Math.min(.07,t-(b.glassTime||0)));
      b.glassTime=t;
      for(k=0;k<count;k++){
        var drop=particles[k];
        if(!drop)drop=particles[k]={x:hash(k+6)*ww,y:hash(k+427)*hh,size:hash(k+324),vx:wind,vy:0};
        var distance=.42+drop.size*.47;
        var terminal=flakes?23+drop.size*41:508+133*drop.size;
        p4AirAt(drop.x+sluiceAnchorX(),drop.y-280);
        drop.vx+=(p4AirX-drop.vx)*dt*5.5;
        drop.vy+=((flakes?p4AirY:0)+terminal-drop.vy)*dt*7;
        drop.x=(drop.x+drop.vx*distance*dt+ww)%ww;
        drop.y=(drop.y+drop.vy*distance*dt+hh)%hh;
        var sx=drop.x+282, sy=drop.y+42;
        c.globalAlpha=flakes ? .18+distance*.56:.16+distance*.21;
        if(flakes)circle(sx,sy,.5+drop.size*1.45,'#e4f8ff');
        else stroke([sx,sy,sx+drop.vx*.013,sy+terminal*.018],'#c7f1ff',.6+drop.size*.6);
      }
      for(k=0;k<5;k++){
        var lx=285+k*179.8;
        c.globalAlpha=cover*.84;
        c.fillStyle=grad(135,121,['#b3dfe8a8','#afd8e100']);
        c.fillRect(lx,120,165,16);
        for(var h=0;h<32;h++){
          var dx=hash(k*51+h)*166, ht=1.1+hash(k*77+h)*3.8;
          circle(lx+dx,135,ht,'#cbedfa72');
        }
        if(!flakes){
          c.globalAlpha=wet*.34;
          for(var m=0;m<16;m++){
            var progress=(hash(8+m+k*127)+t*(.035+.13*hash(m+61)))%1;
            var ax=lx+hash(m+k*68)*164+progress*3;
            stroke([ax,progress*126,ax+1,progress*126+8],'#a2d3e4',1.1);
          }
        }
      }
      c.restore();
    }
    function plate(){
      rect(0,0,w,h,grad(0,h,['#402f26','#1d2124','#111a21']));
      for(var x=0;x<w;x+=50){
        rect(x,0,2,h,'#120d0d');rect(x+2,0,1,h,'#57453a');
        for(var j=0;j<10;j++)rect(x+hash(x+j)*48,hash(j*x+4)*337,1,48,'rgba(0,0,0,.2)');
      }
      c.save(); rect(273,10,909,296,'#151b22',rim,8);
      c.beginPath(); c.rect(282,20,891,274); c.clip();
      var sky = [['#071128','#244366','#9c7667'],['#532e43','#c5604d','#ffba63'],['#345b78','#80abb4','#ffd9a0']][phase];
      rect(282,20,891,274,grad(10,244,sky));
      var west = typeof timeOfDay === 'undefined' || timeOfDay >= .5;
      var sunX = west ? 382 : 1045, sunY = phase===0 ? 78 : phase===1 ? 106 : 75;
      if(!phase)for(i=0;i<125;i++)circle(285+hash(i+95)*880,20+hash(i+3)*150,.95*hash(i+5)+.22,'#d7ebfb');
      glow(sunX,sunY,120,phase ? '#ffb966bb' : '#97cbff99');
      circle(sunX,sunY,phase===0 ? 13 : 19,phase ? '#ffebbc' : '#bbdaea');
      if(!phase)circle(sunX+6,sunY-5,11,'#213d57');
      for(j=0;j<3;j++){
        var col = [['#2d384e','#1b2840','#0f1b2e'],['#8a4944','#51333b','#202032'],['#5d747e','#344d5a','#1a2f3b']][phase][j];
        for(i=0;i<11;i++){
          x=238+109*i+hash(i+j)*32;
          y=68+j*48+hash(i*3+j)*74;
          poly([x-151,y+140,x-28,y+21,x,y,x+37,y+31,x+70,y+64,x+137,y+160,x+160,300,x-190,300],col);
          if(j===0){
            poly([x-38,y+32,x-28,y+21,x,y,x+37,y+31,x+13,y+20,x+6,y+24,x-4,y+17],['#455476','#de8063','#acbfc0'][phase]);
            poly([x,y,x-9,y+17,x-31,y+39,x-11,y+40,x-80,y+104,x-151,y+140,x-28,y+21],'#111b2926');
          }
        }
      }
      for(i=0;i<94;i++){
        x=276+i*10; y=150+hash(i+4)*81;
        for(j=0;j<4;j++)poly([x,y+j*12,x-7-j*4,y+28+j*14,x+7+j*4,y+28+j*14],'#13222a');
        rect(x-1.5,y+31,3,100,'#13222a');
      }
      for(i=0;i<12;i++) {
        x=310+hash(i*17+3)*884;
        poly([x,18,x+7+hash(i)*35,18,x-154,300,x-187,300],'#c7f2ff09');
      }
      rect(280,16,900,280,'#121d2629'); c.restore();
      for(i=0;i<6;i++){
        x=277+179.8*i; rect(x-5,13,10,284,'#342922',rim);
        rect(x-4,16,2,266,'#86543a');bolt(x,27);bolt(x,146);
      }
      rect(276,137,905,7,'#432c23',rim);rect(276,138,905,1,'#996043');
      rect(0,0,w,15,'#342820',rim,3);rect(0,12,w,2,'#7c4e31');
      for(x=23;x<1198;x+=56)bolt(x,7);
      for(i=0;i<2;i++){
        x=i?1132:297;
        stroke([x,4,x,64],rim,4);
        rect(x-10,53,20,33,'#ffcf76',rim,3);
        rect(x-5,55,9,26,'#fff2c1');
        for(j=0;j<3;j++)rect(x-13,56+j*12,26,2,'#382318');
        poly([x-22,54,x-9,40,x+9,40,x+22,54],'#693b26',rim);
        rect(x-16,84,32,7,'#67311d',rim);
        glow(x,68,83,'rgba(255,182,80,.47)');
      }
      rect(0,432,w,48,'#161718',rim,3);
      // Side channels and tin patches keep the plate dry.
      for(i=0;i<4;i++) {
        x=89+hash(i)*205; y=295+hash(17*i+77)*100;
        rect(x,y,18,28,'#202427',rim,1.5);
        bolt(x+9,y+8,2.2);bolt(x+9,y+21,2.2);
      }
      for (i=0;i<3;i++){
        x=232+i*5;
        stroke([x,448,x,420,290+i*3,388,290+i*3,342],rim,5);
        stroke([x,448,x,420,290+i*3,388,290+i*3,342],i===0?'#96562e':'#474d4c',2);
      }
      rect(269,316,57,37,'#393932',rim,3);
      rect(275,321,45,25,'#182128',rim,1);
      for (i=0;i<7;i++)rect(278+i*6,324,3,19,'#473222');
      bolt(274,349,2);bolt(320,349,2);

      rect(0,436,w,3,'#47413a');
      for(i=0;i<32;i++){x=hash(i)*1197;rect(x,440,4,34,'#272522');}
      trestle(185,201);trestle(826,304);
      pipe([45,106,45,451,1139,451,1139,422],19);
      for(x=103;x<1100;x+=123)band(x,451,Math.PI/2);
      for(y=142;y<411;y+=83)band(45,y,0);
      pipe([45,107,54,97,86,97,99,108,99,133],19);
      band(99,127,0);
      circle(45,286,34,'#4b2d21',rim,4);circle(45,286,30,brass,rim,1);
      circle(45,286,26,grad(260,311,['#ebdcbc','#988560']),rim);
      for(i=0;i<13;i++){
        a=2.43+i*.38;
        stroke([45+Math.cos(a)*17,286+Math.sin(a)*17,45+Math.cos(a)*22,286+Math.sin(a)*22],i>9?'#a32a1d':rim,2);
      }
      rect(919,354,257,76,grad(350,430,['#13272e','#09191e']),rim,4);
      rect(928,363,237,63,grad(362,419,['#24454a','#1a3036']));
      rect(90,421,170,11,'#2b2421',rim);
      // Rail, pump body and granite counterweight.
      rect(273,37,760,11,'#292e34',rim);
      rect(273,37,760,2,'#9da49b');
      for(i=0;i<29;i++)rect(281+i*26,46,10,3,'#6e6a54');
      for(i=0;i<2;i++){
        x=i?1012:325;
        rect(x-13,18,26,34,'#49382d',rim);
        bolt(x,25);bolt(x,44);
      }
      // Concentrate chute under the whole deck.
      poly([176,198,899,317,701,393,408,393],'#181e23af','#10171a',4);
      stroke([178,202,407,392,701,392,891,319],'#82603b',6);
      stroke([182,202,408,390,699,390,888,317],'#d8954c',2);
      stroke([309,271,445,383,556,383],'#91bad113',8);
      for(i=0;i<8;i++){
        x=195+100*i;y=washFloor(x);
        stroke([x,y+10,x,y+36],'#0a151a',17);stroke([x,y+10,x,y+34],'#975f35',11);
        stroke([x-2,y+12,x-2,y+35],'#dda858',2);
        rect(x-9,y+29,18,7,'#755237',rim);
      }
      rect(359,380,364,51,'#30231d',rim,3);
      rect(369,387,342,36,'#131b1e',rim);
      rect(369,419,342,6,'#493525');
      rect(365,389,4,35,'#845938');rect(711,389,4,35,'#845938');
      for(i=0;i<2;i++){
        x=i?705:376;
        bolt(x,381,2.6);bolt(x,426,2.6);
      }
      // Brass nameplate, copper drawer handle and dark felt.
      rect(475,376,127,7,'#674429',rim);
      rect(487,371,105,8,'#8d5932',rim);rect(489,372,101,2,'#f1b465');
      rect(501,378,77,6,'#463122',rim);
      rect(356,377,370,8,'#a76230',rim);
      rect(357,378,366,2,'#d99c58');
      for(i=0;i<3;i++) {
        x=390+146*i;
        rect(x,426,15,8,'#282b28',rim);
      }
      // Back glass of the channel.
      poly([94,113,975,257,975,323,94,179],'#0c242db5',rim,4);
      stroke([95,116,975,260],'#58818a',1.6);
    }
    function wheel(cx,cy) {
      c.save();c.translate(cx,cy);c.rotate(-b.wheel);
      circle(0,0,62,'#1533417a',rim,12);circle(0,0,62,null,'#894120',7);
      for(var i=0;i<14;i++){
        c.rotate(Math.PI/7);
        rect(-5,-65,10,60,'#713e22',rim);rect(-4,-60,2,43,'#bc7745');
        poly([-7,-79,7,-64,8,-53,-5,-61,-17,-77],'#975533',rim);
        stroke([-13,-75,-7,-75,5,-63],'#d3934d',2);
        bolt(0,-62);
      }
      circle(0,0,47,null,rim,7);circle(0,0,47,null,'#4a4d4a',4);
      circle(0,0,21,'#492c20',rim,4);circle(0,0,15,brass,rim);circle(0,0,8,'#78391b',rim);
      c.restore();
      poly([cx-12,cy,cx-30,425,cx+31,425,cx+12,cy],'#3a4140',rim,3);
      circle(cx,cy,15,'#5b5c56',rim,3);bolt(cx,cy,7);
      bolt(cx-16,411,4);bolt(cx+16,411,4);
    }
    function jewel(x,y,item,r,angle,tint,unwashed) {
      c.save(); c.translate(x,y); c.rotate(angle);
      var colors=unwashed ? ['#524235','#87512b','#e5a558'] :
        item<0 ? [['#5d3c23','#916744','#c49060'],['#302a27','#675346','#99846b'],['#262c30','#535a5c','#889293'],['#57311e','#9a4f2a','#c38142'],['#3b332a','#635847','#a29b8a']][tint] :
        item===4 ? ['#c75390','#ff91f9','#ffe6ff'] : item===3 ? ['#438d79','#4de8c3','#e0ffff'] :
        item===2 ? ['#6ab3bb','#a2ecff','#f5fff9'] : item===1 ? ['#a8421a','#f78943','#ffcea1'] : ['#c27918','#ffca34','#fffb9b'];
      var size=r;
      c.scale(size,size);
      poly([-1,-.23,-.24,-.97,.63,-.8,1,.18,.32,.8,-.8,.63],colors[0],item>=0?'#301e11':'#241b16',1.2/size);
      poly([-.96,-.21,-.19,-.9,.59,-.76,.94,.15,-.09,.49,-.6,.24],colors[1]);
      poly([-.9,-.24,-.13,-.86,.6,-.73,.1,-.45],colors[2]);
      if(item>=0&&!unwashed)poly([.63,-.68,.93,.14,.39,.22],colors[2]);
      if(unwashed)circle(.32,.14,.28,'#ffcf55');
      c.restore();
    }
    function glint(x,y,r) {
      poly([x-r,y,x-r*.15,y-r*.13,x,y-r*1.25,x+r*.13,y-r*.14,x+r,y,x+r*.13,y+r*.13,x,y+r,x-r*.15,y+r*.13],'#fffbe0');
    }
    c.save();
    c.beginPath(); c.rect(box.x,box.y,box.w,box.h); c.clip();
    rect(box.x,box.y,box.w,box.h,'#0e161b');
    c.translate(box.x+(box.w-w*scale)/2,box.y+(box.h-h*scale)/2);
    c.scale(scale,scale);
    c.lineJoin='round';c.lineCap='round';
    var key = phase*2 + (typeof timeOfDay!=='undefined' && timeOfDay>=.5?1:0);
    if (!washPlate || washPlate.id !== key) {
      var bg=document.createElement('canvas'); bg.width=1800;bg.height=720;
      var target=c; c=bg.getContext('2d'); c.scale(1.5,1.5); c.lineJoin='round'; c.lineCap='round';
      plate(); c=target; washPlate={canvas:bg,id:key};
    }
    c.drawImage(washPlate.canvas,0,0,w,h);
    millView();
    // Telltale on the return pipe, wired to the outdoor spillway.
    var tank=p3?p3.cistern:0;
    var charge=tank/p3Capacity();
    rect(87,299,30,108,'#573523',rim,3);
    rect(92,303,20,99,'#17262e','#b88043',1.5);
    if(charge>0){
      var level=400-94*charge;
      rect(94,level,16,400-level,grad(level,402,['#97fff5','#369cb4','#154160']));
      for(var n=0;n<9;n++)circle(97+10*hash(n+8),400-92*charge*((t*(.31+hash(n)*.2)+n*.26)%1),.6+hash(n),'#befffc99');
      rect(94,level,16,1,'#ebfff9');
    }
    for(var tick=0;tick<=10;tick++)rect(93,305+9.4*tick,tick%5?4:9,1,'#e8bc7c');
    rect(98,306,2,93,'#cff6ff3a');
    band(102,301,0);band(102,404,0);
    word(102,422,12,Math.ceil(tank/100)+' L','#ffe1a2');
    // Light the copper under each riffle while a grain falls into the pan.
    for(i=0;i<b.flashes.length;i++){
      var found=b.flashes[i];
      if(found.age<.58)glow(found.x,washFloor(found.x)+26,48,'rgba(255,189,81,'+(.55*(1-found.age/.58))+')');
    }
    // Soft lamp cones and floating motes.
    for(i=0;i<2;i++){
      x=i?1132:297;
      poly([x-11,85,x+11,85,x+76,268,x-76,268],grad(85,268,['#ffcc7320','#ffcc7300']));
      glow(x,72,69+Math.sin(t*3+i)*4,'#ffd28637');
      for(j=0;j<23;j++){
        a=(hash(i*64+j+3)+t*.073)%1;
        circle(x+44*Math.sin(33*j+t*.52+i)*(.2+a),92+155*a,.4+hash(j*31+7),a>.8?'#ffe59316':'#ffe8a875');
      }
    }
    // Pressure-operated impeller.
    for(i=0;i<7;i++) {
      y=324+12*(.5+.5*Math.sin(i*.5+t*(4+8*f)));
      rect(278+i*6,y,3,5, i>4 ? '#bc763d' : '#74c3c8');
    }
    c.save(); c.translate(45,180); c.rotate(f*5.8);
    circle(0,0,7,'#5a2922',rim,3);
    circle(0,0,21,null,rim,8); circle(0,0,21,null,'#9d3b22',5);
    for(i=0;i<4;i++) {
      c.rotate(Math.PI*.5);
      stroke([0,6,0,21],rim,6);
      stroke([0,6,0,21],'#bf5c30',3.5);
      rect(-1,17,3,3,'#e2b670');
    }
    bolt(0,0,5); c.restore();
    wheel(1080,322);
    // Wake and overflow behind falling grains.
    var brink=319-b.h[87];
    var end=washClamp(979+b.v[87]*.31,1003,1159);
    c.beginPath(); c.moveTo(968,brink);
    c.quadraticCurveTo((975+end)/2,brink+3,end,412);
    c.lineTo(982+(end-980)*.32,412);
    c.quadraticCurveTo(983+(end-980)*.15,324,969,322);
    c.closePath();c.fillStyle=grad(288,410,['#4ca7c6','#236e9399','#80ebf4ba']);c.fill();
    for(i=0;i<27;i++){
      a=(t*(1.25+hash(i))+hash(8*i))%1;
      var branch=.4+.56*hash(i*12+14);
      x=975+(end-975)*a*branch;y=mix(321,brink,branch)+a*a*(85+branch*b.h[87]);
      stroke([x,y,x+(end-975)*.041*branch,y+a*(7+hash(i)*11)],i%3?'#c7fffd88':'#1a6687',1+hash(i)*2);
    }
    // Adjustable pump and the traveling hand jet.
    a=mix(2.43,6.99,f)+.025*Math.sin(18*t);
    stroke([45,286,45+19*Math.cos(a),286+19*Math.sin(a)],'#ac2922',3);
    bolt(45,286);
    c.save(); c.translate(jetX,43);
    rect(-28,-13,56,25,'#7e391e',rim,2.8);rect(-27,-12,54,4,'#ed9b4e');
    for(i=-1;i<2;i+=2)bolt(i*18,0,4);
    var tx=b.jet?b.jet.x:jetX;
    var ty=washFloor(tx)-b.h[washClamp(Math.floor((tx-95)/10),0,87)];
    a=-Math.atan2(tx-jetX,ty-43);
    c.rotate(a);
    if(b.jet){
      r=Math.hypot(tx-jetX,ty-43);
      poly([-4,38,-10,r,9,r,4,38],grad(48,r,['#e0fdff','#3da7d8','#bfeaffbb']));
      stroke([1,38,Math.sin(t*84)*4,r],'#fff',2.1);
      for(i=0;i<11;i++){
        u=(i*.21+3.8*t)%1;
        x=(hash(i)*2-1)*(6+9*u);
        stroke([x,mix(37,r-16,u),x,mix(46,r,u)],'#c8edffaf',1.8);
      }
    }
    poly([-12,1,-7,39,7,39,12,1],grad(-10,10,['#672d19','#ffae59','#88401b'],true),rim);
    band(0,14,0);rect(-8,33,16,8,'#26363e',rim); c.restore();
    var stream = [];
    for(i=0;i<88;i++){
      x=95+10*i;
      y=washFloor(x)-b.h[i]+Math.sin(1.6*i-t*13)*1.8+Math.sin(.44*i-t*6)*1.25;
      stream.push(x,y);
    }
    stream.push(975,brink);
    poly(stream.concat([975,322,95,178]),grad(114,340,['#409eae','#18667d','#174a68','#2c859a']));
    for(i=0;i<88;i++) {
      var z = (i*27.9+t*(95+f*350)*(.7+hash(i)*.35))%850;
      x=95+z; y=washFloor(x)-b.h[Math.floor(z*.1)]*(.08+hash(5*i)*.8);
      stroke([x,y,x+8+hash(i*9)*15,y+3],i%3?'#b9f1fc42':'#133e5d69',.8+hash(i)*2);
    }
    stroke(stream,'#bffbf9',2.8);
    // Intake sheet from the copper outlet, with a rolling white lip.
    var inlet=washFloor(152)-b.h[5];
    c.save();
    c.beginPath(); c.moveTo(91,131);
    c.quadraticCurveTo(99,155,159,inlet+9);
    c.lineTo(162,inlet-2);
    c.quadraticCurveTo(118,inlet-6,108,131);
    c.closePath();c.fillStyle=grad(130,168,['#91d8ebbb','#3b9ac393']);c.fill();
    c.restore();
    stroke([93,132,97,142,116,inlet+7], '#daf9ffab',1.5);
    for(i=0;i<12;i++) {
      x=96+hash(i)*16;
      u=(t*2.7+i/11)%1;
      stroke([x+35*u,mix(132,inlet+2,u),x+43*u+3,mix(135,inlet+4,u)],'#e0ffffba',2);
    }
    // Gravel and liberated inclusions share the same bed contacts.
    for (var pass=0;pass<2;pass++)for(i=0;i<b.rocks.length;i++){
      var g=b.rocks[i]; if ((g.item===-1)!==(pass===0))continue;
      if(g.item>=0 && g.crust<=0)glow(g.x,g.y,24,'#ffc93d99');
      jewel(g.x,g.y,g.item,g.r+(g.crust>0?3:0),g.rot,g.tint,g.crust>0);
      if(g.item>=0 && g.crust<=0) glint(g.x-g.r*.4,g.y-g.r*.36,3+3*Math.sin(t*9+g.x*.02));
    }
    poly(stream.concat([975,322,95,178]),'#228ba82b');
    for(i=0;i<88;i++) {
      var swirl=(t*(1.3+hash(i)*2.7)+i*.593)%1;
      var at=(i%8+1)*100+95;
      var delta=(swirl-.18)*32;
      x=at+delta;
      y=washFloor(x)-lift-4-Math.sin(swirl*Math.PI)*6;
      circle(x,y,.42+1.65*hash(i*7+91),'#b9eaf2a0');
    }
    // Steel riffles, slot mouths and indicator lamps.
    for(i=0;i<8;i++) {
      x=195+100*i; y=washFloor(x);
      poly([x-21,y-3,x-4,y-2,x+2,y+7,x-17,y+7],'#071819');
      poly([x-4,y+3,x-5,y-lift,x+2,y-lift+1,x+6,y+5],brass,rim);
      stroke([x-5,y-lift,x+1,y-lift+1],hi,2.3);
    }
    stroke([95,177,975,321],rim,13);
    stroke([95,177,975,321],'#5f777b',7);
    stroke([95,174,975,318],'#c3d0c1',2);
    c.save(); c.translate(95,186); c.rotate(slope);
    rect(0,-4,892,20,'#41494a',rim);
    rect(0,-2,892,2,'#798482');rect(4,11,885,2,'#242a2b');
    for(i=0;i<23;i++)bolt(i*40+6,5);
    c.restore();
    for(i=0;i<b.drops.length;i++) {
      var d=b.drops[i]; c.globalAlpha=washClamp(1.7*d.t/d.max,0,1);
      if (d.k===1)circle(d.x,d.y,d.r,'#d9feff');
      else stroke([d.x,d.y,d.x+d.u*.021,d.y+d.v*.021],i%4?'#75deed':'#f0ffff',d.r*.76);
    }
    c.globalAlpha=1;
    // Tail basin, framed with steel.
    rect(925,404,241,23,'#386f7f');
    for(i=0;i<35;i++){
      x=930+hash(i)*214;y=405+Math.sin(x*31+9*t)*4;
      stroke([x,y,x+15,y+2],i%3?'#9ddfe3':'#75bedc',2);
    }
    stroke([920,361,920,430,1176,430,1176,352],rim,15);
    stroke([920,361,920,430,1176,430,1176,352],'#617073',9);
    for(i=0;i<6;i++)bolt(920+51*i,430);
    // Feed hopper. The charge recedes as the gate opens.
    poly([108,22,249,22,246,49,208,94,150,94,111,49],grad(20,100,['#a65f30','#682d19']),rim,3);
    poly([118,30,238,30,235,45,202,83,156,83,122,45],'#211b17',rim);
    var frac=p ? p.status==='ready'?0:1-Math.min(1,b.feedTime/b.active) : q ? 1 : 0;
    var fill=b.practice>0 ? .6 : frac;
    if(fill > 0) {
      y=83-fill*48;x=201+fill*37;
      poly([357-x,y,x,y,200,82,157,82], '#95542e');
      for(i=0;i<48*fill;i++){
        u=hash(i+3);y=81-u*fill*44;
        x=178+(hash(i*2.3)*2-1)*(18+u*fill*32);
        jewel(x+b.fade*Math.sin(t*14+i)*3,y,-1,4+3*hash(i),i,i%5,false);
      }
    }
    rect(102,16,152,12,'#815238',rim);rect(103,17,149,2,'#db9e67');
    rect(144-b.fade*15,89,70-32*b.fade,8,'#657272',rim);
    bolt(112,22);bolt(243,22);
    // Collected minerals accumulate in the actual assay drawer.
    var pan=p && p.pan;
    if (pan)for(j=0;j<pan.length;j++){
      var n=0;
      for(i=0;i<j;i++)n+=pan[i];
      var landed=pan[j];
      for(i=0;i<b.flashes.length;i++)if(b.flashes[i].item===j && b.flashes[i].age<.56)landed-=b.flashes[i].n;
      for(i=0;i<Math.min(landed,55);i++){
        x=384+((i+n)*119.15)%312;y=411-Math.min(1,Math.floor((n+i)/19))*11-hash(i+66)*4;
        jewel(x,y,j,j>2?10:7.6,hash(i+42)*1.5,0,false);
        if((i+n)%7===0)glint(x-4,y-3,5+Math.sin(t*4+i)*3);
      }
    }
    for(i=0;i<b.flashes.length;i++) {
      var e=b.flashes[i];
      a=washClamp(e.age/.56,0,1);
      if(a<1) {
        var before=0;
        for(j=0;j<e.item;j++)before+=pan[j];
        var targetX=384+((before+Math.min(54,e.slot))*119.15)%312;
        x=mix(e.x,targetX,a*a);y=mix(washFloor(e.x)+32,406,a);
        if(a<.2)glow(e.x,washFloor(e.x)+19,35,'#ffe079a0');
        glow(x,y,20,'#f7c95588');jewel(x,y,e.item,7,9*a,0,false);
      }
      c.globalAlpha=washClamp((1.07-e.age)*3,0,1);
      if(!e.gain)placePrice(e,i);
      x=e.x;y=e.priceY-e.age*44;glow(x,e.y,46,'#ffdd599d');
      word(x+1,y+2,19,e.gain,rim);word(x,y,19,e.gain,e.item===4?'#ffb8f9':e.item===3?'#89fada':'#ffea86');
      c.globalAlpha=1;
    }
    if(p && p.rare) glow(540,407,75,'#ffba553b');
    // Direct controls light up under the pointer as well as on the rail.
    if(b.hot==='pump')glow(45,181,59,'#ffe69587');
    if(b.hot==='hopper')glow(178,55,94,'#ffdb6f72');
    if(b.hot==='drawer')glow(542,410,174,'#ffda6048');
    if(b.hot==='bar'){
      for(i=0;i<8;i++)glow(195+100*i,washFloor(195+100*i)-5,22,'#ffc86980');
    }
    c.restore();
  }
