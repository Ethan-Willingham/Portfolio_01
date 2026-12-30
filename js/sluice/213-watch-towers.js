  // Copper instruments on bolted feet. The translucent pilot leans into a shot
  // and hits the roof on recoil. Only the guest's appearance is kept on duty.
  function watchStroke(g,x,y,xx,yy,color,width){
    g.beginPath();g.moveTo(x,y);g.lineTo(xx,yy);g.strokeStyle=color;g.lineWidth=width;g.stroke();
  }
  function watchDisk(g,x,y,r,fill,rim,line){
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=fill;g.fill();
    if(rim){g.strokeStyle=rim;g.lineWidth=line||1;g.stroke();}
  }
  function watchBox(g,x,y,w,h,fill,rim){
    g.fillStyle=fill;g.fillRect(x,y,w,h);
    if(rim){g.strokeStyle=rim;g.lineWidth=.9;g.strokeRect(x,y,w,h);}
  }
  function watchPilot(g,guest,time,hit,dir){
    var h=guest.hue,s=guest.seed,z=Math.sin(time*3.8+9*s),w=1+z*.044+hit*.14;
    g.save();g.scale(w,1/w);g.rotate(.075*z);
    g.beginPath();g.moveTo(-9,0);g.bezierCurveTo(-12,-3,-7,-14,-.7,-14);
    g.bezierCurveTo(6,-14,12,-3,9,0);g.quadraticCurveTo(0,2,-9,0);
    var gel=g.createLinearGradient(0,-14,0,0);
    gel.addColorStop(0,'hsl('+h+',68%,82%)');gel.addColorStop(.5,'hsl('+h+',60%,60%)');
    gel.addColorStop(1,'hsl('+h+',56%,36%)');
    g.fillStyle=gel;g.fill();g.strokeStyle='#192329';g.lineWidth=1;g.stroke();
    watchStroke(g,-5,-10,-2,-12,'#edfff0b8',1.5);
    for(var i=-1;i<=1;i+=2){
      var x=i*3+dir*1.4;
      if(hit>.75||(time+s*4)%4.8<.13)watchStroke(g,x-1.5,-6,x+1.5,-6,'#153039',1);
      else{
        watchDisk(g,x,-6,2.6,'#fff7d8');
        watchDisk(g,x+.75*dir,-6,1.55,'#12202a');
        watchDisk(g,x+.75*dir-.45,-6.7,.49,'white');
      }
    }
    g.restore();
  }
  function watchCoil(g,angle,fire,brass,small){
    g.save();g.rotate(angle);
    var dark='#18212b',edge='#422f29';
    g.translate(-fire*2,0);
    watchBox(g,0,-2,10,4,'#527077',dark);
    watchStroke(g,1,-1.2,10,-1.2,'#bee2d2',.75);
    for(var i=3;i<=9;i+=2){
      watchBox(g,i,-3,1.55,6,'#dd8746',edge);
      watchStroke(g,i+.15,-1.8,i+1,-1.8,'#ffdf8e',1);
    }
    watchBox(g,10,-2.7,2,5.4,'#748991',dark);
    watchDisk(g,13,0,fire?2.1:1.6,brass,dark);
    watchDisk(g,0,0,small?2.8:4,'#44636a',dark,1.25);
    watchDisk(g,-.5,-.4,small?1.3:2.25,'#e5a352',edge,.7);
    watchDisk(g,-1,-1,.7,'#fce1a1');
    g.restore();
  }
  function watchTower(g,t,time,low){
    var a=t.aim==null?-.32:t.aim,d=Math.cos(a)<0?-1:1;
    var bell=t.kind==='bell',f=Math.max(0,(t.fire||0)/.34);
    var dark='#192128',beam='#495860',lip='#e2b477',rust='#81452e',paint='#bd5933';
    var lamp=t.crew?'hsl('+t.crew.hue+',82%,75%)':'#5b564e';
    g.save();
    if(low){g.translate(0,5.5);g.scale(.88,.635);}
    g.lineJoin='round';g.lineCap='round';
    for(var j=-1;j<=1;j+=2){
      watchStroke(g,10*j,12,7*j,-1,dark,4.3);watchStroke(g,10*j,12,7*j,-1,beam,2.3);
      watchStroke(g,7*j,1,-6*j,11,dark,2.5);watchStroke(g,7*j,1,-6*j,11,'#947156',1.15);
      watchBox(g,11*j-3.5,11.5,7,3,beam,dark);
      watchStroke(g,11*j-2.5,12,11*j+2.5,12,'#8faba4',.65);
      watchStroke(g,j*10,-2,j*10,-15,dark,2.5);
      watchStroke(g,j*10,-2,j*10,-14,'#96775a',1.05);
    }
    watchBox(g,-13,-2,26,4.3,paint,dark);
    watchBox(g,-12,-1.75,24,.85,lip);
    for(j=-10;j<=10;j+=5)watchDisk(g,j,0,.65,dark);
    watchBox(g,-11,-14,22,11,'#304248b8',dark);
    if(t.crew){
      g.save();g.translate(0,-2.25-1.85*Math.sin(f*3.14));
      watchPilot(g,t.crew,time,f,d);g.restore();
    }else{
      watchStroke(g,-3,-8,3,-8,lip,1.5);watchStroke(g,0,-5,0,-11,lip,1.5);
    }
    watchBox(g,-12,-17,24,3.5,beam,dark);
    watchStroke(g,-11,-16,11,-16,'#b2b8a8',.85);
    if(!bell){
      watchBox(g,-4,-21,8,4,rust,dark);
      g.save();g.translate(0,-21);watchCoil(g,a,f,lamp);g.restore();
      watchStroke(g,-10,-16,-10,-26,dark,1.8);
      watchDisk(g,-10,-26,2,lamp,dark);
    }else{
      g.save();g.translate(0,-28);g.rotate(f*Math.sin(f*7)*.36);
      watchDisk(g,0,8,2.7,lip,dark);
      g.beginPath();g.moveTo(-9,7);g.bezierCurveTo(-4,6,-8,-1,0,-1);
      g.bezierCurveTo(8,-1,4,6,9,7);g.lineTo(9,9);g.lineTo(-9,9);g.closePath();
      g.fillStyle='#b76a36';g.fill();g.strokeStyle=dark;g.lineWidth=1.2;g.stroke();
      watchStroke(g,-3,1,-4,5,'#fada92',1.6);watchStroke(g,-8,7,8,7,lip,1.2);
      watchDisk(g,0,-1.5,1.8,lamp,dark);
      g.restore();
    }
    g.restore();
  }
  function watchInView(x,y,margin){
    return x>=cam.x-margin&&x<cam.x+viewW/worldScale+margin&&y>=cam.y-margin&&y<cam.y+viewH/worldScale+margin;
  }
  function watchDrawTowers(){
    if(!watch||!watch.seen||bathMode||lunarActive)return;
    for(var i=0;i<watch.towers.length;i++){
      var t=watch.towers[i];
      if(!watchInView(t.x,t.y,45))continue;
      ctx.save();ctx.translate(t.x,t.y);
      var c=Math.floor(t.x/TILE),r=Math.floor(t.y/TILE);
      if(!tileAt(r+1,c)){
        // Mount above a shaft or on a wall without blocking the cut.
        // Telescoping anchors bite into both sides of a one-tile chute.
        for(var j=-1;j<=1;j+=2){
          if(!tileAt(r,c+j))continue;
          watchStroke(ctx,7*j,10,17*j,3,'#232527',3);
          watchStroke(ctx,7*j,10,17*j,3,'#ab8661',1.6);
          watchBox(ctx,16*j-1.5,-2,3,15,'#79746a','#232527');
        }
        watchBox(ctx,-14,11,28,3,'#775343','#232527');
        watchStroke(ctx,-13,12,13,12,'#e2b477',.9);
        for(var side=-1;side<=1;side+=2)watchDisk(ctx,11*side,12,1.3,'#abb6a8','#25333a');
      }
      watchTower(ctx,t,watchRun.time,!!tileAt(r-1,c));
      ctx.restore();
    }
  }
  function watchDraw(){
    if(!watch||!watch.seen||bathMode||lunarActive)return;
    var run=watchRun,g=ctx;
    g.save();g.lineJoin='round';g.lineCap='round';
    if(run.lock){
      var x=player.renderX+PLAYER_W/2,y=player.renderY+3;
      g.save();g.translate(x,y);g.scale(.83,.83);
      watchCoil(g,Math.atan2(run.lock.y-y,run.lock.x-x),run.pulse/.18,'#a4f6ed',true);g.restore();
    }
    for(var i=0;i<watch.foes.length;i++){
      var e=watch.foes[i];
      if(e.hp<=0||!watchInView(e.x,e.y,105))continue;
      watchDrawFoe(e,run.time);
      if(e.wound>0&&e.hp<e.maxHp){
        g.save();g.translate(e.x,e.y-18);g.globalAlpha=Math.min(1,e.wound*4);
        watchBox(g,-10,-1.5,20,3,'#1e151a','#221b1a');
        watchBox(g,-10,-1,20*e.hp/e.maxHp,2,e.slow?'#98f3e0':'#ffb967');
        g.restore();
      }
    }
    for(i=0;i<run.fx.length;i++){
      var f=run.fx[i],q=f.left/f.life;
      if(!watchInView(f.x,f.y,240))continue;
      if(f.kind==='break'){watchDrawBreak(f);continue;}
      if(f.kind==='lip'){
        g.globalAlpha=1;
        watchDrawBurrow(f.site,WATCH_EMERGE+f.life-f.left);
        continue;
      }
      g.globalAlpha=Math.min(1,q*2.6);
      if(f.kind==='arc'){
        var dx=f.u-f.x,dy=f.v-f.y,inv=1/(Math.hypot(dx,dy)||1);
        g.beginPath();g.moveTo(f.x,f.y);
        for(var k=1;k<10;k++){
          var wobble=Math.sin(14*k+Math.floor(q*6))*Math.min(4,1/inv/20);
          g.lineTo(f.x+dx*k/10+wobble*dy*inv,f.y+dy*k/10-wobble*dx*inv);
        }
        g.lineTo(f.u,f.v);g.lineWidth=3.1*q+.6;g.strokeStyle=f.tint;g.stroke();
        g.strokeStyle='#fffcdf';g.lineWidth=1.2*q+.3;g.stroke();
      }else if(f.kind==='chip'){
        g.fillStyle=f.tint;g.fillRect(f.x,f.y,1.7*q+.52,1.7*q+.52);
      }else if(f.kind==='wave'){
        g.globalAlpha=.68*q;g.strokeStyle=f.tint;g.lineWidth=1.8*q+.5;
        g.beginPath();g.arc(f.x,f.y,(1-q)*f.u,0,Math.PI*2);g.stroke();
      }else{
        g.font='bold '+Math.max(7,13/worldScale)+'px '+UI_FONT;
        g.lineWidth=2.8;g.strokeStyle='#101d23';g.fillStyle=f.tint;
        g.textAlign='center';g.strokeText(f.word,f.x,f.y);g.fillText(f.word,f.x,f.y);
      }
    }
    g.globalAlpha=1;
    if(typeof watchDrawWater==='function')watchDrawWater(g);
    g.restore();
  }
