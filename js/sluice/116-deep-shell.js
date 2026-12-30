  // The buried shell lies entirely under the former floor. Old valleys can
  // acquire it without replacing even one tile a player could have dug.
  var buriedShell=null, shellLeft=DECK_CENTER_COL-159, shellDrop=70;
  function belowSite(carve){
    var b=buriedShell={time:0,open:0,still:0,seen:false,tx:0,ty:0,look:0,point:null,treasures:[],rim:[],tiles:new Map()};
    function set(c,d,t){if(carve&&d+shellDrop>=400)world[d+SKY_ROWS+shellDrop][c+shellLeft]=t}
    function cut(c,u,v){for(var d=Math.floor(u);d<v;d++)set(c,d,null)}
    function stone(c,u,v){for(var d=u;d<v;d++)set(c,d,STONE_PROTO)}
    function vein(c,d,key){
       set(c,d,{type:key,hp:ORES[key].hp});
    }
    function pool(c,u,width,h){
      for(var i=c;i<c+width;i++){
        cut(i,u,u+h);stone(i,u+h,u+h+2);
      }
      stone(c-1,u,u+h+2);stone(c+width,u,u+h+2);
      valleyPool(c+shellLeft,u+shellDrop,width,h,0);
    }
    // A varying bed leaves the sides closed and the old seam on a spur.
    for(var c=17;carve&&c<=174;c++){
      var q=(c-95)/79;
      var bed=Math.min(550,400+Math.floor(169*Math.sqrt(Math.max(0,1-q*q))+Math.sin(c*.31)*2));
      for(var d=400;d<bed;d++){
        var n=tileHash01(d,c,1208);
        set(c,d-shellDrop,Math.sin(c*.28+d*.11)+Math.cos(d*.45-c*.04)+n>.72?STONE_PROTO:DIRT_PROTO);
        if(n<.009)vein(c,d-shellDrop,['gold','opal','ruby','platinum','cobalt'][d%5]);
      }
    }
    // Only the last few metres of the approach are naturally open.
    for(c=65;c<=66;c++)cut(c,330,346);
    for(c=37;c<=85;c++){
      var roof=335+Math.sin(.58*c)+Math.sin(.3*c)*2+(c<53?(53-c)*.63:0)+(c>75?(c-75)*.7:0);
      cut(c,Math.min(343,roof),346);
      stone(c,346,348);
    }
    // Long cut, crooked upper gallery and the diving pool.
    for(c=72;c<=80;c++){
      cut(c,345,407);
      for(d=350;d<390;d++) {
        var split=Math.sin(d*.36)*1.7+Math.sin(d*.65);
        if((c===72&&split<-1.2)||(c===80&&split>1.2))set(c,d,STONE_PROTO);
      }
    }
    for(c=50;c<=141;c++){
      var ceiling=390+Math.sin(c*.21)*3+Math.cos(c*.6)*1.35+Math.max(0,Math.abs(c-96)-26)*.53;
      if(c>=82&&c<=115)ceiling=Math.min(ceiling,387+Math.abs(c-98)*.22+Math.sin(c*.61));
      var floor=c<71?407-Math.floor((71-c)*.24):407;
      if(c>117)floor+=Math.floor((c-117)*.30);
      cut(c,Math.min(ceiling,floor-4),floor);
      stone(c,floor,floor+2);
    }
    pool(71,407,11,3);
    // West shoulder. An older, much longer way around.
    for(c=41;c<49;c++)cut(c,344,377);
    for(c=26;c<60;c++){
      var f=c<40?376+Math.floor((40-c)*.65):376;
      cut(c,365+Math.sin(c*.23)*3+Math.cos(c*.84),f);
      stone(c,f,f+2);
    }
    for(c=43;c<=45;c++){cut(c,376,377);stone(c,377,379)}
    for(c=30;c<=38;c++)cut(c,376,420);
    for(c=28;c<62;c++) {
      var floor=425-Math.max(0,Math.floor((c-43)*1.25));
      cut(c,411-Math.max(0,(c-43)*1.25)+Math.sin(.5*c)*1.8,floor);
    }
    for(c=55;c<59;c++)cut(c,373,402);
    // The concave underside climbs toward the actual Great Seam on the east.
    for(c=112;c<=154;c++){
      var hi=398-Math.sin((c-110)*.14)*4;
      cut(c,hi-4-Math.sin(c*.4),hi+4);
    }
    for(c=131;c<139;c++)cut(c,388,441);
    for(c=44;c<=148;c++){
      var dip=465-0.0135*(c-95)*(c-95);
      var lower=Math.floor(dip+1.6*Math.sin(c*.29));
      cut(c,dip-11-Math.cos(.24*c)*2.8+Math.sin(.57*c),lower);stone(c,lower,lower+1);
    }
    for(c=46;c<=50;c++)cut(c,407,436);
    for(c=87;c<=107;c++){
      cut(c,411+Math.abs(c-98)*.76+Math.sin(c*.87),452+6*Math.sin(c*.12));
    }
    for(c=94;c<103;c++)cut(c,441,462);
    for(c=68;c<=83;c++)cut(c,415+Math.cos(c*.44)*3,434+Math.cos(c*.42)*2);
    for(c=76;c<=84;c++)cut(c,432,460);
    for(c=59;c<77;c++)cut(c,422+Math.cos(c*.5)*3,432+Math.cos(c*.28)*3);
    for(c=88;c<=108;c++){cut(c,457,465);stone(c,465,467)}
    pool(92,465,13,2);
    for(c=130;c<=138;c++){cut(c,432,446);stone(c,446,448)}
    pool(131,446,7,2);
    // Actual ore. Each has to be dug out of the face, one by one.
    for (var a of [[99,409,'diamond'],[90,410,'ruby'],[108,409,'emerald'],[96,384,'painite']]){
      b.treasures.push({c:a[0]+shellLeft,d:a[1]+shellDrop,ore:a[2],x:(a[0]+shellLeft+.5)*32,y:(a[1]+shellDrop+4.5)*32});
      stone(a[0],a[1]-1,a[1]+2);vein(a[0],a[1],a[2]);
    }
    for(var a of [[58,346,'ruby'],[113,407,'emerald'],[49,376,'ruby'],[46,378,'emerald'],[99,470,'painite'],[100,470,'ruby'],[135,449,'diamond'],[136,450,'platinum'],[84,466,'diamond'],[108,465,'opal'],[109,465,'opal'],[110,464,'opal'],[106,422,'emerald'],[139,408,'platinum'],[152,397,'diamond']]){
      if(world[a[1]+4+shellDrop][a[0]+shellLeft]&&ORES[a[2]])vein(a[0],a[1],a[2]);
    }
    for(var near of [98,100]){
      stone(near,408,411);vein(near,409,'platinum');
      b.treasures.push({c:near+shellLeft,d:409+shellDrop,ore:'platinum',x:(near+shellLeft+.5)*32,y:(413.5+shellDrop)*32});
    }
    for(c=23+shellLeft;c<156+shellLeft;c++)for(d=330+shellDrop;d<=478+shellDrop;d++){
      if(world[d+4][c]||!world[d+5][c])continue;
      if(tileHash01(c,d,573)>.42)b.rim.push([c,d]);
    }
  }
  function belowCue(){
    var b=buriedShell;if(!b)return '';
    if(b.sight && b.time-b.sight<10)return 'Your lamp blinked. Stop anywhere underground to look for ore.';
    if(b.seen && b.since<4 && b.open>.35)return 'Try holding still.';
    if(b.look>.64&&b.still>4&&b.point)return 'Watch where it looks.';
    return '';
  }
  function belowLook(dt){
    var b=buriedShell;if(!b)return;b.time+=dt;
    var dx=player.x+11-(shellLeft+98.5)*32,dy=player.y+12-(shellDrop+406.5)*32;
    var dist=Math.hypot(dx,dy);
    belowFind(b,dt);
    if(dist<414&&!b.seen && lightArr[(SKY_ROWS+shellDrop+402)*COLS+shellLeft+98]){
      b.seen=true;b.since=0;valleyMark('shell');
    }
    if(b.seen)b.since+=dt;
    b.open+=(+(dist<520&&b.seen)-b.open)*(1-Math.exp(-dt*3));
    if((dist>390||player.y>(412+shellDrop)*32)||Math.abs(player.vx)+Math.abs(player.vy)>11||drilling)b.still=0;
    else b.still+=dt;
    b.point=b.treasures.find(function(pt){var t=world[pt.d+4][pt.c];return t&&t.type===pt.ore});
    b.look+=((b.point&&b.still>1.35?1:0)-b.look)*(1-Math.exp(-dt*4));
    b.jewel=Math.max((b.jewel||0)-dt*.22,b.look*.88);
    var p=b.point,k=b.look,ux=p?p.x-(shellLeft+98.5)*32:dx,uy=p?p.y-(shellDrop+406.5)*32:dy;
    var u=ux*k+dx*(1-k),v=uy*k+dy*(1-k),g=1/Math.max(220,Math.hypot(u,v));
    b.tx+=(u*g-b.tx)*(1-Math.exp(-dt*5));
    b.ty+=(v*g-b.ty)*(1-Math.exp(-dt*5));
  }

  // This wall spans many cached cells. Only the outer rim of the whole
  // shell fades, never the internal 512-pixel joins.
  function belowWallInset(x,y) {
    return Math.min(x-(20+shellLeft)*TILE,(166+shellLeft)*TILE-x,
      y-(325+shellDrop)*TILE,(SKY_ROWS+550)*TILE-y)/(7*TILE);
  }
  function belowTextureCell(b,u,v) {
    var id=v*1000+u,cell=b.tiles.get(id);if(cell)return cell;
    var el=document.createElement('canvas');el.width=el.height=512;
    var g=el.getContext('2d');g.save();
    var ox=u*512,oy=v*512;
    g.translate(-ox,-oy);
    var cx=(shellLeft+98.5)*32, cy=(shellDrop+406.5)*32;
    var grd=g.createRadialGradient(cx,cy,90,cx,cy,2420);
    grd.addColorStop(0,'#256562');grd.addColorStop(.31,'#122837');grd.addColorStop(.72,'#151120');grd.addColorStop(1,'#2f120e');
    g.fillStyle=grd;g.fillRect(ox,oy,512,512);
    // Long, irregular flakes curl around one common centre. Paint each scale only once.
    for(var row=0;row<35;row++){
      var r=142+row*87;
      var dist=Math.hypot(ox+256-cx,oy+256-cy);if(Math.abs(dist-r)>580)continue;
      var n=Math.max(8,Math.round(6.28*r/(79+row*8)));
      for(var k=0;k<n;k++){
        var rand=hollowSeed(33782+row*20007+k*14747),angle=(k+rand()*.36+row*.53)*Math.PI*2/n;
        var x=cx+Math.cos(angle)*r,y=cy+Math.sin(angle)*r;
        if(x<ox-370||x>ox+880||y<oy-370||y>oy+880)continue;
        g.save();g.translate(x,y);g.rotate(angle+Math.PI/2);
        var w=(1.45+rand()*.44)*Math.PI*r/n,h=74+rand()*74;
        var shade=196+Math.sin(angle*4+row*.84)*29+rand()*9;
        var light=7+rand()*10+Math.max(0,6-row)*1.4;
        var pts=[-w,-.30*h,-w*.68,-.81*h,-w*.06,-.9*h,w*.81,-h*.71,w,.1*h,w*.65,h*.53,w*.10,h*.74,-w*.61,h*.64,-w,h*.18];
        var gg=g.createLinearGradient(0,-h*.9,0,h*.74);
        gg.addColorStop(0,'hsl('+shade+',31%,'+(light*.54)+'%)');
        gg.addColorStop(.76,'hsl('+shade+',30%,'+light+'%)');
        gg.addColorStop(1,'hsl('+shade+',38%,'+(light+6)+'%)');
        hollowPoly(g,pts,gg);g.strokeStyle='#040a168c';g.lineWidth=3.5;g.stroke();
        hollowPoly(g,[w,.1*h,w*.65,h*.53,.1*w,h*.74,-w*.61,h*.64,-w,h*.18,-w*.57,h*.53,w*.12,h*.65,w*.6,h*.44],rand()<.22?'#eca67446':'#9decda2c');
        hollowPoly(g,[-w,-h*.30,-w*.68,-h*.81,-w*.14,-h*.21,w*.68,.54*h,-w*.43,.49*h],'#11132637');
        for(var a=0;a<15;a++){
          var px=(rand()-.5)*w*1.55,py=(rand()-.5)*h*.9;
          hollowLine(g,px,py,px+w*(rand()-.5)*.36,py+rand()*24,rand()<.6?'#07092029':'#7ecae10f',rand()*2+.7);
        }
        if(rand()<.44){
          var tone=rand()<.39?'#ffc78d':'#85eada',step=rand()*.82+.1;
          var xe=w*(.10+step*.55),ye=h*(.74-step*.21);
          hollowLine(g,w*.1,h*.74,xe,ye,tone+'99',1.15);
          hollowGlow(g,xe,ye,16,tone,.45);
          hollowDisk(g,xe,ye,1+rand()*1.25,tone);
        }
        g.restore();
      }
    }
    var dust=hollowSeed(50161+id*2772);
    for(var n=0;n<2700;n++){
      var x=ox+dust()*512,y=oy+dust()*512;
      g.fillStyle=n%2?'#04041424':'#ffefc30b';g.fillRect(x,y,1+n%3,1+n%2);
    }
    // Cache the calcium rings with the scales so both fade together.
    var rnd=hollowSeed(3328612);
    for(var i=0;i<74;i++){
      var r=278+Math.floor(i/8)*222+rnd()*52,start=rnd()*6.29;
      hollowArc(g,cx,cy,r,start,start+1.6+rnd()*2,i%7===0?'#ddb77c46':i%5===0?'#5cecd02b':'#070c2277',.9+2.5*rnd());
    }
    g.restore();
    if(belowWallInset(ox,oy)<1 || belowWallInset(ox+512,oy+512)<1)
      featherCaveArt(g,ox,oy,512,512,belowWallInset);
    if(b.tiles.size>39)b.tiles.delete(b.tiles.keys().next().value);b.tiles.set(id,el);return el;
  }
  function belowEye(g,b){
    var t=b.time,r=106,opening=b.open,phase=(t%8.9);
    opening*=1-Math.exp(-Math.pow((phase-.74)/.116,2))*.985;
    var sz=opening*(1+.023*Math.sin(t*1.9)),light=b.point&&b.look>.03?ORES[b.point.ore].color:'#68d6d4';
    g.save();g.translate((shellLeft+98.5)*32,(shellDrop+406.5)*32);
    hollowGlow(g,0,0,315,'#66d2ca',.28+.22*sz);
    var rr=hollowSeed(821);
    for(var i=0;i<52;i++){
      var a=(i/52)*Math.PI*2+.032*rr(),s=112+rr()*18,w=8+rr()*12,h=25+rr()*63;
      g.save();g.rotate(a);
      g.translate(0,-s-3*Math.sin(t*1.2+a*3));
      hollowPoly(g,[-w,0,-w*.83,-h*.55,w*.18,-h,w*.84,-h*.57,w*.76,0],['#224452','#122d3b','#254754','#193440'][i%4]);
      hollowPoly(g,[-w,0,-w*.83,-h*.55,w*.18,-h,-w*.48,-h*.49,-w*.58,0],'#68aea64a');
      hollowLine(g,.18*w,-h,.84*w,-.57*h,i%3?'#61979a':'#e5b584',1.15);
      var glow=.5+.5*Math.cos(i*.85-t*1.5);
      if(i%2===1){hollowGlow(g,.18*w,-h,13,'#e8c793',glow*.54);hollowDisk(g,.18*w,-h,1.4,'#ffd6a3')}
      g.restore()
    }
    var socket=g.createRadialGradient(-4,-9,17,0,0,135);
    socket.addColorStop(0,'#112b33');socket.addColorStop(.72,'#081923');socket.addColorStop(.9,'#1f4952');socket.addColorStop(.97,'#4e827d');socket.addColorStop(1,'#0f222c');
    hollowDisk(g,0,0,135,socket);
    for(i=0;i<4;i++)hollowArc(g,0,0,130-i*4,-2.34+i*.07,-.58+i*.12,i%2?'#1e3940':'#c4caa2',1.4);
    var top=-r*sz,bottom=r*sz;
    function aperture(){
      g.beginPath();g.moveTo(-r,1);
      g.bezierCurveTo(-r*.95,top*1.33+6,r*.95,top*1.33+6,r,1);
      g.bezierCurveTo(r*.94,bottom*1.33+6,-r*.94,bottom*1.33+6,-r,1);g.closePath();
    }
    aperture();g.strokeStyle='#0e151e';g.lineWidth=13;g.stroke();
    g.save();aperture();g.clip();
    var white=g.createRadialGradient(12,-16,30,0,0,115);
    white.addColorStop(0,'#fffdf0');white.addColorStop(.55,'#f0ead4');white.addColorStop(.78,'#d8c5a8');white.addColorStop(1,'#70695f');
    g.fillStyle=white;g.fillRect(-r,-r-3,2*r,2*r+10);
    g.save();g.translate(b.tx*47,b.ty*46);
    hollowDisk(g,0,0,56,'#253637');
    var iris=g.createRadialGradient(6,13,12,0,0,54);iris.addColorStop(0,'#071116');iris.addColorStop(.68,'#135156');iris.addColorStop(1,'#0d585d');
    hollowDisk(g,0,0,53,iris);
    for(i=0;i<124;i++){var u=i*.05067,v=39+rr()*9,q=50+rr()*3;
      hollowLine(g,Math.cos(u)*v,Math.sin(u)*v,Math.cos(u)*q,Math.sin(u)*q,[light+'a0','#b1e4be88','#03131bd4','#f6be7491'][i%4],.8+rr()*1.2)}
    var pupil=41+Math.sin(t*2)*1.7-b.look*3;
    hollowDisk(g,0,0,pupil,'#050f18');
    // The real front lamp reflects back from the glass of the eye.
    hollowGlow(g,b.tx*25,b.ty*24,18,'#ffdd9f',.72);
    hollowDisk(g,b.tx*25,b.ty*24,2.7,'#ffefa9');
    hollowGlow(g,-14,-25,34,'#68b8fa',.4);
    hollowDisk(g,-18,-23,8.2,'#ffffffef');hollowDisk(g,-5,-28,3.2,'#ffffffd9');
    hollowArc(g,0,0,47,.32,1.69,light+'bb',1.9);
    g.restore();
    var film=g.createLinearGradient(0,top,0,top+48);
    film.addColorStop(0,'#112634bc');film.addColorStop(1,'#06253700');
    g.fillStyle=film;g.fillRect(-r,top-5,2*r,56);g.restore();
    g.beginPath();g.moveTo(-r,4);g.bezierCurveTo(-r*.94,bottom*1.33+9,r*.94,bottom*1.33+9,r,4);
    g.strokeStyle='#e1be8f';g.lineWidth=2.5;g.stroke();
    if(b.point&&b.look>.05&&(!b.sight||b.still>1)){
      var vx=b.point.x-(shellLeft+98.5)*32,vy=b.point.y-(shellDrop+406.5)*32;
      var len=Math.hypot(vx,vy);
      g.globalAlpha=b.look;
      for(i=0;i<24;i++){
        var z=(i/24+t*.32)%1;
        var l=109+Math.max(1,len-109)*z,w=7*Math.cos(i*11+z*6.28)*Math.sin(Math.PI*z);
        var x=(vx*l-vy*w)/len,y=(vy*l+vx*w)/len;
        if(i%4===0)hollowGlow(g,x,y,26,light,.75);
        hollowDisk(g,x,y,1.2+rr(),i%3?light:'#ffebc2');
      }
    }
    g.restore();
  }

  function belowWall(){
    var b=buriedShell;
    if(!b||bathMode||cam.x+screenW<(20+shellLeft)*32||cam.y+screenH<(325+shellDrop)*32||cam.x>(167+shellLeft)*32)return;
    var g=ctx;g.save();
    var xl=Math.max((20+shellLeft)*32,cam.x),yt=Math.max((325+shellDrop)*32,cam.y);
    var xr=Math.min((166+shellLeft)*TILE,cam.x+screenW);
    var yb=Math.min((SKY_ROWS+550)*TILE,cam.y+screenH);
    for(var i=Math.floor(xl/512);i<xr/512;i++){
      for(var j=Math.floor(yt/512);j<yb/512;j++)
        g.drawImage(belowTextureCell(b,i,j),i*512,j*512);
    }
    var rnd=hollowSeed(3328612);
    if(Math.abs(player.x-(shellLeft+98.5)*32)<screenW+300&&Math.abs(player.y-(shellDrop+406.5)*32)<screenH+300)belowEye(g,b);
    var t=b.time;
    for(i=0;i<145;i++){
      var x=(rnd()*2048+19*Math.cos(t*.42+i)),y=rnd()*1480-10*t;
      x+=2048*Math.ceil((cam.x-x-40)/2048);y+=1480*Math.ceil((cam.y-y-40)/1480);
      var lit=.5+.5*Math.sin(i+t*.94);
      if(x>cam.x+screenW+22||y>cam.y+screenH+22)continue;
      g.globalAlpha=Math.max(0,Math.min(1,belowWallInset(x,y)));
      if(!g.globalAlpha)continue;
      hollowGlow(g,x,y,17,'#6ce4bf',.34*lit);hollowDisk(g,x,y,.64+1.28*lit,'#83d6ae');
    }
    g.restore();
  }
  function belowEdge(){
    var b=buriedShell;if(!b||bathMode||cam.y+screenH<(330+shellDrop)*32)return;
    var g=ctx,t=b.time;
    g.save();
    b.rim.forEach(function(k){
      var x=k[0]*32,y=(k[1]+5)*32;
      if(x<cam.x-50||x>cam.x+screenW+50||y<cam.y-24||y>cam.y+screenH+65||!world[k[1]+5][k[0]])return;
      var rand=hollowSeed(k[0]*348179+k[1]*331313);
      var n=5+Math.floor(rand()*12);
      var life=.65+.35*Math.cos(t*1.9+k[0]*.46+k[1]*.17);
      var hue=k[1]<360+shellDrop?'#ffa553':'#62f1bf';
      var big=rand()>.78;
      if(big)hollowGlow(g,x+13,y-10,60,hue,.34*life);
      for(var i=0;i<n;i++){
        var a=x+32*rand(),h=(big?25:10)*rand()+3,z=a+Math.sin(t*1.1+i)*1.5+rand()*10-5;
        hollowLine(g,a,y+1,z,y-h,'#356d66',1.6);
        if(i%2===0){hollowGlow(g,z,y-h,11,hue,life*.56);hollowDisk(g,z,y-h,1.1+rand(),i%4===0?'#ffcf8d':hue)}
      }
    });
    if((b.look>.03||b.jewel)&&b.point&&player.y<(413+shellDrop)*32){
      var pt=b.point,dx=pt.x-(shellLeft+98.5)*32,dy=pt.y-(shellDrop+406.5)*32;
      g.globalAlpha=Math.max(b.look,b.jewel||0);
      var color=ORES[pt.ore].color;
      for(var j=0;j<=25;j++){
        var l=.58+.42*j/25,x=pt.x-dx*(1-l),y=pt.y-dy*(1-l);
        if(!tileAt(Math.floor(y/32),Math.floor(x/32)))continue;
        var z=Math.sin(2.7*t-l*17)*.5+.5;
        if(j%3===1)hollowGlow(g,x,y,28,color,z*.64);
        hollowDisk(g,x+4*Math.sin(j*2),y+3*Math.cos(j*5),.6+1.45*z,color);
      }
    }
    g.restore();
  }
  function belowFind(b,dt) {
    if(!b.sight&&b.seen&&b.treasures.some(function(t){return !world[t.d+4][t.c]})){
      b.sight=b.time;b.quiet=0;b.aura=0;
      valleyMark('sight');
      sfxPlay('discovery',{gain:.52});
    }
    if(!b.sight)return;
    var calm=player.y>6*32&&!drilling&&Math.abs(player.vx)+Math.abs(player.vy)<12;
    b.quiet=calm?b.quiet+dt:0;
    if(b.look>.06&&player.y<(412+shellDrop)*32){b.search=false;b.aura=0;return}
    var c=Math.floor((player.x+11)/32),r=Math.floor((player.y+11)/32);
    if(b.quiet>.75 && !b.search){
      b.search=true;
      b.gem=null;
      var best=0;
      for(var v=-11;v<12;v++)for(var u=-11;u<12;u++){
        var d=Math.hypot(v,u);if(d>11||d<1)continue;
        var tile=getTileObj(r+v,c+u);
        if(!tile||!ORES[tile.type]||tile.type==='greatseam'||tile.type==='coal'||!ORES[tile.type].value)continue;
        var score=cargoUnitValue(tile)/(1+.029*d*d);
        if(score>best){best=score;b.gem={x:32*(c+u+.5),y:32*(r+v+.5),color:ORES[tile.type].color}}
      }
    }
    if(!calm)b.search=false;
    b.aura+=((b.gem&&b.quiet>.75?1:0)-b.aura)*(1-Math.exp(-dt*(calm?4:2.5)));
  }
  function belowSight() {
    var b=buriedShell;if(!b||!b.sight||bathMode||lunarActive||player.y<6*32)return;
    var t=b.time,k=b.aura,p=b.gem;
    var g=ctx,x=player.x+11,y=player.y-11;
    var show=Math.max(k,b.time-b.sight<6 ? .84 : 0);
    if(show<.01)return;
    g.save();
    var dx=p?p.x-x:0,dy=p?p.y-y:1,d=Math.max(1,Math.hypot(dx,dy)),ux=dx/d,uy=dy/d;
    if(p&&k>.02&&d<475){
      g.globalAlpha=k;
      var glint=.58+.42*Math.cos(t*5);
      hollowGlow(g,p.x,p.y,55,p.color,.56+.22*glint);
      hollowGlow(g,p.x,p.y,25,'#cafffb',glint*.63);
      var sz=3.5+glint*5;
      hollowPoly(g,[p.x-sz,p.y,p.x-1.8,p.y-1.5,p.x,p.y-sz*1.6,p.x+1.8,p.y-1.5,p.x+sz,p.y,p.x+1.8,p.y+1.5,p.x,p.y+sz*1.6,p.x-1.8,p.y+1.5],'#fcf7dc');
      for(var i=0;i<23;i++){
        var w=(i/23+.49*t)%1,a=Math.sin(Math.PI*w),off=Math.sin(i*42+w*7)*a*9;
        var X=x+w*dx+uy*off,Y=y+w*dy-ux*off;
        if(i%3===0)hollowGlow(g,X,Y,11,p.color,.64);
        hollowDisk(g,X,Y,a*1.64+.15,i%3===0?'#fff9d0':p.color);
      }
    }
    g.globalAlpha=show;g.translate(x,y);
    hollowGlow(g,0,0,30,'#73ecd2',.52);
    g.scale(1,1-.96*Math.exp(-Math.pow(((t%3.9)-.74)/.096,2)));
    hollowDisk(g,0,0,7.6,'#11252f');hollowDisk(g,0,0,6.55,'#fff0cf');
    hollowDisk(g,ux*2,uy*2,3.75,'#1f6663');hollowDisk(g,ux*2,uy*2,2.98,'#0d131f');
    hollowDisk(g,ux*2-1,uy*2-1,1,'#ffffff');
    g.restore()
  }
