  // The bathhouse is built around a single uninterrupted mountain view.
  // Paint the joinery, shale, pines and roofs to a reusable layer, so only
  // the weather, fire and equipment need to move on the live canvases.
  var bathAlpineCache = null;
  function bathWash(c,x,y,w,h,stops,horizontal) {
    var g=c.createLinearGradient(x,y,horizontal?x+w:x,horizontal?y:y+h);
    for(var i=0;i<stops.length;i++)g.addColorStop(i/(stops.length-1),stops[i]);
    c.fillStyle=g;c.fillRect(x,y,w,h);
  }
  function bathShape(c,color,pts){
    c.fillStyle=color;c.beginPath();c.moveTo(pts[0],pts[1]);
    for(var i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
    c.closePath();c.fill();
  }
  function bathLineArt(c,color,w,pts){
    c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(pts[0],pts[1]);
    for(var i=2;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);
    c.stroke();
  }
  function bathArch(c,x,y,w,h,r) {
    var top=y+Math.min(h*.43,r);
    c.beginPath();c.moveTo(x,y+h);c.lineTo(x,top);
    c.bezierCurveTo(x,y-14,x+w,y-14,x+w,top);
    c.lineTo(x+w,y+h);c.closePath();
  }
  function bathMountainView(c,width,h,day,sunset){
    var rand=hearthArtHash;
    function ink(a,b,t) {return mtnCSS(mtnMix(mtnRGB(a),mtnRGB(b),t));}
    function mix(a,b,dusk){var ab=ink(a,b,day);return dusk?mtnCSS(mtnMix(mtnMix(mtnRGB(a),mtnRGB(b),day),mtnRGB(dusk),sunset)):ab;}
    var sky=mix('#12233e','#487fa7','#735c84');
    bathWash(c,0,0,width,h,[sky,mix('#234269','#9bcfe2','#ed9183'),mix('#547595','#ffe3b9','#ffe19c'),'#bad9dc']);
    for(var i=0;i<110;i++){
      c.fillStyle='rgba(255,251,206,'+(1-day)*.78+')';
      c.fillRect(rand(i+873)*width,rand(i*41)*h*.45,i%4?1:2,i%4?1:2);
    }
    for(var i=0;i<42;i++){
      var x=rand(37*i+381)*width,y=h*(.09+.4*rand(97*i+37));
      c.fillStyle='rgba(250,220,197,.14)';
      c.beginPath();c.ellipse(x,y,10+76*rand(i+22),.7+rand(i+32)*3,-.04,0,7);c.fill();
    }
    // Jagged ridge spines divide shadow and lit snow. Branching scree
    // follows each face instead of repeating a row of triangular peaks.
    function ridge(ax,ay,span,seed,far){
      c.save();c.translate(ax,h*ay);c.scale(span/140,h/210);
      var face=far?mix('#354967','#80a2b7','#93748b'):mix('#253c5d','#557e99','#675476');
      var cold=far?mix('#507098','#abccd7','#e0b2ac'):mix('#345679','#7aa1bb','#a47f91');
      var light=mix('#6683a4','#e7f1ef','#ffd7b5'), rock=mix('#203551','#3f6382','#584c6f');
      var profile=[-155,116,-102,65,-85,55,-66,33,-52,42,-30,20,-24,21,-7,3,0,0,12,12,19,13,36,31,49,28,58,36,69,49,80,51,119,81,159,117,159,190,-156,190];
      bathShape(c,face,profile);
      c.save();c.clip();
      bathShape(c,cold,[-160,0,0,0,-6,16,2,21,-18,30,-7,32,-39,51,-34,56,-79,97,-129,140,-162,159]);
      bathShape(c,rock,[0,0,14,13,7,19,44,57,30,50,78,99,1,52,-7,32,-18,30,2,21,-6,16]);
      for(var j=0;j<38;j++){
        var sign=j%2?1:-1,u=rand(seed+j*3)*115,v=rand(seed+j*19)*29;
        var px=u*sign,py=u*.64+v-8,len=(7+rand(j+seed)*55)*sign;
        bathShape(c,j%4<2?cold:face,[px,py,px+len*.34,py+Math.abs(len)*.5,px+len,py+Math.abs(len)*.8,px+len*.31,py+Math.abs(len)*.21]);
      }
      bathShape(c,light,[-93,8,0,-4,26,18,17,17,21,22,7,14,4,19,-2,13,-18,26,-13,15,-41,36,-34,26,-58,44,-66,39,-75,54,-95,63]);
      bathShape(c,cold,[33,30,53,17,81,47,69,41,62,47,56,37,45,42,38,34]);
      bathShape(c,light,[36,32,51,19,60,35,48,31,39,39,41,33]);
      c.restore();c.restore();
    }
    for(var i=0;i<11;i++)ridge(i*134,.20+rand(i+918)*.23,157,i*31,true);
    [[-10,.14,212],[167,.28,168],[363,.10,204],[514,.37,180],[722,.31,179],[898,.13,214],[1080,.32,202],[1239,.16,202]].forEach(function(a,i){ridge(a[0],a[1],a[2],217*i,false);});
    bathWash(c,0,h*.36,width,h*.48,['#b1dcee00','#b1dcee38','#b1dcee75']);
    var dark=mix('#102738','#19485a','#343753'),pine=mix('#163249','#326776','#444862');
    function spruce(x,y,size,k,snow){
      c.save();c.translate(x,y);c.scale(size/100,size/100);
      c.fillStyle=dark;c.fillRect(-1.8,-94,3.6,98);
      for(var j=7;j>=0;j--){
        var u=6+j*2.7,v=-100+j*11,off=(rand(j+17*k)-.5)*4;
        bathShape(c,j%3?dark:pine,[off,v-4,-u*.63,v+13,-u*.42,v+12,-u,v+23,-4,v+19,-1,v+24,u,v+22,u*.49,v+14,u*.7,v+15]);
        if(snow){
          bathShape(c,k%2?'#8bb5c4':'#b9d1d5',[off,v-3,-u*.69,v+12,-u*.36,v+11,-u*.73,v+17,-.8,v+12,u*.34,v+15,u*.25,v+10,u*.55,v+13]);
          bathShape(c,'#cee0dc',[off,v-3,-u*.64,v+12,1,v+6]);
        }
      }
      c.restore();
    }
    for(var i=0;i<295;i++){
      var x=i*4.5,y=h*(.71+.087*Math.sin(x*.015)+.06*Math.sin(x*.032));
      c.fillStyle=pine;c.fillRect(x,y,6,h);
      spruce(x,y+4,10+rand(i+55)*26,i,false);
    }
    var snow=mix('#4e7196','#b4d4e0','#aaa9bf');
    bathWash(c,0,h*.815,width,h*.2,[snow,mix('#193958','#548196','#5b5977')]);
    function cabin(x,y,size){
      c.save();c.translate(x,y);c.scale(size,size);
      c.fillStyle='#263442';c.fillRect(-30,-22,58,22);c.fillRect(19,-42,5,22);
      bathShape(c,'#263442',[-40,-19,-17,-41,16,-41,38,-19]);
      bathShape(c,'#5d4451',[-29,-20,-13,-34,1,-20,1,0,-29,0]);
      bathShape(c,snow,[-39,-19,-16,-43,16,-43,41,-18,2,-19,-14,-35,-32,-17]);
      bathLineArt(c,'#d7e8e6',3,[-38,-19,-16,-43,16,-43,40,-19]);
      c.fillStyle='#ffd58c';
      for(var j=0;j<5;j++){c.fillRect(-24+j*10,-15,5,8);bathGlow(c,-22+j*10,-11,12,'#ffb853',.43);}
      c.restore();
    }
    cabin(225,h*.854,.78);cabin(301,h*.849,.99);cabin(342,h*.889,.65);
    cabin(781,h*.853,.85);cabin(863,h*.907,1.13);cabin(927,h*.866,.65);cabin(1204,h*.83,.9);
    for(var i=0;i<88;i++){
      var x=rand(i*13+12)*width;
      if(Math.abs(x-289)<82||Math.abs(x-865)<95)continue;
      spruce(x,h+6,27+rand(i*4+33)*h*.4,i,!!(i%3));
    }
    // Cool window glass gives shaded snow a blue cast after dark.
    bathWash(c,0,0,width,h,['#15203850','#30527408','#5fb9cc16','#1835483b']);
  }
  function bathLodgePlank(c,x,y,w,h,vertical){
    var edge=['#190f18','#4a2623','#995235','#663328','#3e221f','#28171d'];
    bathWash(c,x,y,w,h,edge,vertical);
    c.fillStyle='#c57243';c.fillRect(x+2,y+2,vertical?1:w-4,vertical?h-4:1);
    c.fillStyle='#1a1018';c.fillRect(x,y+h-2,w,2);c.fillRect(x+w-2,y,2,h);
    for(var i=0;i<9;i++){
      var p=hearthArtHash(x*91+y+i),q=hearthArtHash(y*391+i*53);
      c.fillStyle=i%2?'#3716225e':'#ef956623';
      if(vertical)c.fillRect(x+w*p,y+h*q*.8,1.3,(1-p)*h*.18);
      else c.fillRect(x+w*q*.85,y+h*p,w*(1-p)*.14,1.2);
    }
  }
  function bathMasonry(c,x,y,w,h){
    c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
    c.fillStyle='#10151f';c.fillRect(x,y,w,h);
    var tints=['#26303a','#282d34','#2e3940','#30343c','#252b33','#35323a'];
    for(var row=0;row<h/30;row++)for(var j=-1;j<w/71;j++){
      var tx=x+j*71+(row%2)*35,ty=y+row*30;
      c.fillStyle=tints[Math.floor(hearthArtHash(j+52*row)*5.99)];
      hearthChamfer(c,tx+1,ty+1,69,28,3);c.fill();
      c.fillStyle='#99abaf24';c.fillRect(tx+5,ty+2,60,1.7);
      c.fillStyle='#0a141c5c';c.fillRect(tx+3,ty+22,65,6);
      for(var k=1;k<7;k++)c.fillRect(tx+7+hearthArtHash(k+tx+ty)*50,ty+6+hearthArtHash(tx*ty+k)*17,2+k%4,1);
    }
    bathWash(c,x,y,w,h,['#1a0f1fe0','#27121940','#0f172272','#09111dbe']);c.restore();
  }
  function bathAlpinePaint(c,day,sunset) {
    // Coordinates in this cache put the landing at y = 0.
    var rand=hearthArtHash,top=-238,h=208,x0=328,w=1296;
    c.fillStyle='#170f17';c.fillRect(-1100,-670,2890,680);
    for(var r=0;r<20;r++)bathLodgePlank(c,-900,-670+r*34,2600,34,false);
    bathWash(c,-900,-670,2600,696,['#15131a','#150c19de','#2c172454','#33151b47']);
    var posts=[329,655,1017,1351,1611];
    for(var i=0;i<posts.length-1;i++){
      var x=posts[i]+9,span=posts[i+1]-x-9;
      bathArch(c,x,top,span,h,72);c.lineJoin='round';
      c.strokeStyle='#1b1016';c.lineWidth=25;c.stroke();
      c.strokeStyle='#b36837';c.lineWidth=15;c.stroke();
      c.strokeStyle='#f4b862';c.lineWidth=9;c.stroke();
      c.strokeStyle='#361e21';c.lineWidth=6;c.stroke();
    }
    c.save();c.beginPath();
    for(var i=0;i<posts.length-1;i++){
      var x=posts[i]+10,span=posts[i+1]-x-10,y=top+72;
      c.moveTo(x,-30);c.lineTo(x,y);c.bezierCurveTo(x,top-14,x+span,top-14,x+span,y);c.lineTo(x+span,-30);c.closePath();
    }
    c.clip();c.translate(x0,top);bathMountainView(c,w,h,day,sunset);
    for(var i=0;i<posts.length-1;i++){
      var x=posts[i]-x0,span=posts[i+1]-posts[i];
      bathWash(c,x,0,span,h,['#15213585','#18233109','#fff9ea06','#15213506','#181d3290'],true);
      for(var k=1;k<3;k++){
        var xp=x+k*span/3;
        c.fillStyle='#211722';c.fillRect(xp-3,0,6,h);
        c.fillStyle='#89533b';c.fillRect(xp-2,0,2,h);c.fillStyle='#efae65';c.fillRect(xp-3,0,.8,h);
        bathShape(c,'#dff9ff14',[xp+4,0,xp+38,0,xp-12,h,xp-36,h]);
      }
      c.fillStyle='#352022';c.fillRect(x,83,span,6);
      c.fillStyle='#b1774c';c.fillRect(x,83,span,1.6);
      c.fillStyle='#e8fdff31';c.fillRect(x,89,span,1);
    }
    c.restore();
    bathLodgePlank(c,245,-32,1420,22,false);
    for(var i=0;i<posts.length;i++){
      var x=posts[i];
      bathLodgePlank(c,x-16,-274,32,264,true);
      for(var k=0;k<2;k++){
        var y=k?-52:-220;
        c.fillStyle='#190f15';c.fillRect(x-21,y,42,25);
        bathWash(c,x-19,y+2,38,20,['#263139','#60656a','#32363d','#1a2025'],true);
        c.fillStyle='#cb904c';c.fillRect(x-19,y+3,38,2);
        hearthIronBolt(c,x,y+11,3.6);
      }
    }
    for(var i=-3;i<5;i++) {
      var x=290+i*354;
      bathLineArt(c,'#221219',27,[x,-243,x+177,-350,x+354,-243]);
      bathLineArt(c,'#75412a',18,[x,-243,x+177,-350,x+354,-243]);
      bathLineArt(c,'#a6653a',2,[x,-250,x+177,-357,x+354,-250]);
    }
    bathLodgePlank(c,-860,-274,2540,31,false);
    c.fillStyle='#d59055';c.fillRect(255,-244,1400,2);
    // A little row of colored glass and folded linen on the sill.
    function bottle(x,y,color,t){
      c.save();c.translate(x,y);c.scale(t,t);
      c.fillStyle='#261822';hearthChamfer(c,-9,-24,18,24,4);c.fill();c.fillRect(-5,-32,10,14);
      c.fillStyle=color;hearthChamfer(c,-7,-22,14,19,3);c.fill();c.fillRect(-3,-30,6,11);
      c.fillStyle='#e5ab6b';c.fillRect(-5,-34,10,5);c.fillStyle='#fcf3bb96';c.fillRect(-5,-20,2,13);
      c.fillStyle='#e3caa1';c.fillRect(-6,-15,12,7);c.restore();
    }
    bottle(381,-31,'#4f9b88',.92);bottle(397,-31,'#bd5537',.68);
    for(var i=0;i<3;i++){
      var x=1519+5*i,y=-44-i*12;
      c.fillStyle='#291724';hearthChamfer(c,x,y,68-4*i,14,6);c.fill();
      c.fillStyle=['#6b988e','#ae613d','#d2ae82'][i];
      hearthChamfer(c,x+2,y+2,64-4*i,10,4);c.fill();c.fillStyle='#f9e3ab';c.fillRect(x+7,y+3,53-4*i,2);
      c.fillRect(x+46,y+2,2,9);c.fillRect(x+50,y+2,1,9);
    }
    // Overhead wrought iron track and a scalloped, weighted light cable.
    for(var a=0;a<posts.length-1;a++){
      var x=posts[a],span=posts[a+1]-x;
      c.strokeStyle='#3f2523';c.lineWidth=2.5;c.beginPath();c.moveTo(x,-219);c.quadraticCurveTo(x+span*.5,-153,x+span,-219);c.stroke();
      for(var j=1;j<10;j++){
        var u=j/10,bx=x+span*u,by=-219+132*u*(1-u);
        c.fillStyle='#32242a';c.fillRect(bx-2,by-1,4,8);
        bathGlow(c,bx,by+8,21,'#ff983c',.67);
        c.fillStyle=j%3?'#ffdf8d':'#ffeec9';c.beginPath();c.ellipse(bx,by+8,3.3,4.5,0,0,7);c.fill();
      }
    }
    bathMasonry(c,-900,0,2600,850);
    bathLodgePlank(c,-900,-14,2600,22,false);
  }
  function bathAlpineRoom(c,floor) {
    var day=bathLimit(.49+Math.sin((timeOfDay-.25)*Math.PI*2)*1.5,0,1);
    var sun=bathLimit(1-Math.abs(Math.sin((timeOfDay-.25)*Math.PI*2))*3.9,0,1);
    var key=Math.round(day*16)+'/'+Math.round(sun*16);
    if(!bathAlpineCache) {
      // This backing store is warmed even in the mine. A landscape phone
      // draws the full mural below native size, including at a high DPR.
      var scale=typeof isMobile!=='undefined' && isMobile ? .65 : 1;
      var image=document.createElement('canvas');image.width=2520*scale;image.height=Math.ceil(1450*scale);
      bathAlpineCache={image:image,ctx:image.getContext('2d'),key:'',scale:scale};
    }
    var cache=bathAlpineCache;
    if(cache.key!==key){
      cache.ctx.setTransform(cache.scale,0,0,cache.scale,800*cache.scale,640*cache.scale);
      bathAlpinePaint(cache.ctx,day,sun);cache.key=key;
    }
    c.fillStyle='#151722';c.fillRect(cam.x-4,cam.y-4,screenW+8,screenH+8);
    c.drawImage(cache.image,-800,floor-640,2520,1450);
    // Wind and accumulation are shared with the outside weather.
    var a=bathWeather,now=a?a.clock:0;
    c.save();c.translate(328,floor-238);
    var pane=[1,327,689,1023,1283];c.beginPath();
    for(var i=0;i<4;i++){
      var x=pane[i]+16,w=pane[i+1]-pane[i]-32;
      c.moveTo(x,206);c.lineTo(x,72);c.bezierCurveTo(x,-10,x+w,-10,x+w,72);c.lineTo(x+w,206);c.closePath();
    }
    c.clip();
    var precip=weather.pcp||0,cold=rain.climate&&rain.climate.kind==='snow';
    c.fillStyle='#eefbff';c.strokeStyle='#c7efff99';c.lineWidth=1;
    for(var i=0;i<Math.floor(470*precip);i++){
      var seed=hearthArtHash(73*i+19),speed=(cold?21:262)*(1+seed*1.4);
      var px=(hearthArtHash(i*19)*1296+now*6+Math.sin(now+seed*248)*12)%1296;
      var py=(hearthArtHash(i*74)*218+now*speed)%218;
      c.globalAlpha=.32+seed*.53;
      if(cold)c.fillRect(px,py,1+2*seed,1+2*seed);
      else bathLineArt(c,'#dafaff',1,[px,py,px-1,py+9]);
    }
    c.globalAlpha=1;
    if(a)for(var i=0;i<4;i++){
      c.save();c.translate(pane[i]+16,0);c.scale((pane[i+1]-pane[i]-32)/(i%2?218:425),1);
      bathWindowDew(c,i%2?218:425,208,i%2);c.restore();
    }
    c.restore();
  }

  // Fired into the ceramic under the glaze. Real liquid obscures the low
  // slopes first, leaving the constellation readable on a normal fill.
  var bathTileCache=null;
  function bathTileMural(c,x,y,w) {
    if(!bathTileCache) {
      var image=document.createElement('canvas');
      var scale=typeof isMobile!=='undefined' && isMobile ? 1 : 2;
      image.width=864*scale;image.height=220*scale;
      var pen=image.getContext('2d');pen.scale(scale,scale);
      bathTilePaint(pen,0,0,864);
      bathTileCache=image;
    }
    c.drawImage(bathTileCache,x,y,w,220);
  }
  function bathTilePaint(c,x,y,w) {
    c.save(); c.translate(x+w/2,y); c.scale(w/864,1);
    bathWash(c,-432,20,864,156,['#0d2739','#1b4458','#397079','#28475b']);
    for (var side=-1;side<=1;side+=2) {
      c.save(); c.scale(side,1);
      bathShape(c,'#518087',[0,130,63,95,77,103,126,80,143,88,219,49,266,88,324,52,392,99,417,178,0,178]);
      bathShape(c,'#abc5b3',[104,92,126,80,143,88,219,49,246,72,219,61,205,71,192,70,144,94,126,85]);
      bathShape(c,'#1b4656',[0,153,66,125,162,60,222,112,306,69,372,113,389,212,0,212]);
      bathShape(c,'#497684',[0,153,66,125,162,60,136,97,145,94,97,136,49,149]);
      bathShape(c,'#bbcca8',[106,98,162,60,206,98,165,77,175,93,148,77,134,93,135,85]);
      bathShape(c,'#193648',[0,165,54,152,146,129,202,115,234,86,252,94,328,41,359,60,441,38,441,193,0,218]);
      // Fir-tree relief and brass pin stars.
      for(var k=0;k<17;k++) {
        var tx=80+16*k,ty=157-k*4, ht=16+36*hearthArtHash(59*k+12);
        for(var tier=0;tier<3;tier++){
          var hh=ht*.43,ww=ht*(.13+tier*.044),tip=ty-ht+tier*ht*.26;
          bathShape(c,'#122f42',[tx-ww,tip+hh,tx,tip,tx+ww,tip+hh,tx,tip+hh-3]);
          bathLineArt(c,'#71958e',1,[tx-ww,tip+hh,tx,tip]);
        }
      }
      for(var j=0;j<28;j++){
        var sx=104+275*hearthArtHash(j*9+21),sy=28+41*hearthArtHash(j*6+68);
        c.fillStyle=j%3?'#d4c68b':'#9bcbd1'; c.fillRect(sx,sy,j%4?1.7:2.4,1.8);
      }
      c.restore();
    }
    bathWash(c,-431,101,862,82,['#122a3900','#11233670','#102434']);
    c.restore();
  }
  function bathTileStars(c,x,y) {
    c.save(); c.translate(x,y);
    var mask=bathHouse?bathHouse.stars:0, flash=bathStarFlash;
    for(var i=0;i<5;i++) {
      var d=i-2, sx=d*57, sy=48+d*d*7, lit=mask & (1<<i);
      var pulse=flash && flash.index===i ? Math.max(0,1-(hearthToolTime-flash.at)/1.6):0;
      if(i)bathLineArt(c,lit?'#e8bd7f':'#baa376',1.2,[sx-43,48+(d-1)*(d-1)*7,sx-16,sy]);
      if(lit)bathGlow(c,sx,sy,31+48*pulse,'#ffad3a',.6+pulse*.24);
      c.save(); c.translate(sx,sy); c.scale(1+pulse*.55,1+pulse*.55);
      for(var k=0;k<2;k++){
        c.rotate(Math.PI/4);
        var a=k?14:9;
        bathShape(c,lit?k?'#ffe99c':'#f4a43b':k?'#aa9163':'#8c754e',[-a,0,-3,-3,0,-a,3,-3,a,0,3,3,0,a,-3,3]);
      }
      bathShape(c,lit?'#fffee1':'#203446',[-7,0,0,-7,7,0,0,7]);
      c.restore();
    }
    c.restore();
  }
