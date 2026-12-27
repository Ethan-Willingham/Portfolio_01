  /* ---- Freestanding cedar pools. A 21-column surface carries waves along
     the small vessels. Opening a sluice returns actual mass and heat to the
     particle simulation below. They sit behind the main diving plane. ---- */
  var bathLofts={}, bathWheel=0, bathLoftKeys=['falls','cold'];
  function bathLoftReset(saved) {
    bathWheel=0;
    bathLoftKeys.forEach(function(key) {
      var p=saved && saved[key], f=bathFixture(key);
      var r=bathLofts[key]={key:key, count:p && f.on ? Math.floor(bathLimit(p.count,0,1000)):0,
        temp:p && isFinite(p.temp)?bathLimit(p.temp,-30,100):20,open:!!(p&&f.on&&p.open),
        y:BATH_FLOORS[0].fr*TILE-(key==='falls'?68:43),
        width:key==='falls'?158:132,depth:key==='falls'?66:57,
        water:new Float32Array(21),speed:new Float32Array(21),flow:0,bank:0,wait:0};
      bathLoftMove(key,f.x);
    });
  }
  function bathLoftSave() {
    var data={};
    bathLoftKeys.forEach(function(key) {
      var r=bathLofts[key];data[key]={count:r.count,temp:r.temp,open:r.open};
    });return data;
  }
  function bathLoftMove(key,x) {
    var f=bathFixture(key), before=f.x;
    f.x=key==='falls'?bathLimit(x,1000,1100):bathLimit(x,1280,1500);
    var r=bathLofts[key];
    if(r&&before!==f.x){
      for(var i=0;i<=20;i++)r.speed[i]=bathLimit(r.speed[i]+(before-f.x)*(i-10)*0.4,-80,80);
      bathGuests.forEach(function(g){if(g.loft===key)g.s.x+=f.x-before;});
    }
  }
  function bathLoftFill(r) {
    var n=Math.min(1000-r.count,bathWaterCount());
    if(n<=0){bathRoomNote('Refill the reserve under Stock or bring back spring water.');return false;}
    var temp=20;
    if(!hearthDevSupplies()){
      bathSiloReserve(0,Math.max(0,n-bathSilos.pending[0]));
      temp=bathSilos.pendingHeat[0]/Math.max(1,bathSilos.pending[0]);
      if(!bathTakeWater(n))return false;
    }
    r.temp=(r.count*r.temp+temp*n)/(r.count+n);r.count+=n;r.open=false;
    r.speed[6]=95;r.speed[14]=-95;sfxPlay('liquid-enter',{gain:.25});
    return true;
  }
  function bathLoftSet(key,on) {
    var r=bathLofts[key];
    if(on){
      if(!r.count&&!bathLoftFill(r))return false;
      if(key==='cold' && bathFixture('bucket').on && Math.abs(bathFixture('bucket').x-bathFixture('cold').x)<125)
        bathFixture('bucket').x=1284;
    }else{
      if(r.count)bathSiloQueue(0,r.count,r.temp);
      r.count=0;r.open=false;
      bathGuests.forEach(function(g){if(g.loft===key)g.loft='';});
    }
    return true;
  }
  function bathLoftGate(key) {
    var r=bathLofts[key];if(!r||!bathFixture(key).on)return;
    if(!r.count){if(!bathLoftFill(r))return;}
    else r.open=!r.open;
    r.wait=0;sfxPlay('ui-click');saveNow('bath-sluice');
  }
  function bathLoftHit(p) {
    if(!bathHouse)return '';
    for(var i=0;i<2;i++){
      var k=bathLoftKeys[i], f=bathFixture(k),r=bathLofts[k];
      if(f.on&&r&&Math.abs(f.x-p.x)<=r.width/2+12&&Math.abs(p.y-r.y-r.depth*.58)<=Math.max(22/worldScale,r.depth*.63))return k;
    }
    var pump=bathFixture('current');
    return pump.on&&Math.hypot(p.x-pump.x,p.y-(BATH_FLOORS[0].fr*TILE+85))<Math.max(25,22/worldScale)?'current':'';
  }
  function bathLoftReady(g){var r=bathLofts[g.loft];return !!r&&r.count>350&&r.temp>=30&&r.temp<=48;}
  function bathLoftLine(r,i) {return r.y+r.depth-5-(r.depth-12)*r.count/1000+r.water[i];}
  function bathLoftGuest(g,dt) {
    if(!bathHouse)return false;
    var s=g.s, held=bathTool.held===g;
    if(!g.loft&&held){
      for(var i=0; i<2;i++){
        var k=bathLoftKeys[i],p=bathLofts[k],f=bathFixture(k);
        if(f.on&&Math.abs(s.x-f.x)<p.width/2-10&&s.y>p.y-25&&s.y<p.y+p.depth)g.loft=k;
      }
    }
    if(!g.loft)return false;
    var r=bathLofts[g.loft], fixture=bathFixture(g.loft);
    if(!r||!fixture.on||g.paid||!bathMode||(held&&(Math.abs(bathTool.x-fixture.x)>r.width*.56||
      bathTool.y<r.y-38||bathTool.y>r.y+r.depth+21))){g.loft='';return false;}
    var previous=s.wet||0, h=dt/Math.max(1,Math.ceil(120*dt));
    for(var time=0;time<dt-1e-7;time+=h){
      var idx=Math.round(bathLimit(10+(s.x-fixture.x)/r.width*20,0,20));
      var line=bathLoftLine(r,idx);
      s._bathLine=line;s.wet=r.count?skySlimeSubmerged(s,line,r.y+r.depth):0;
      s.vy+=SKY_SLIME_GRAVITY*(1-s.wet/.7)*h;
      if(held){
        s.vx+=((bathTool.x-s.x)*1300-62*s.vx)*h;
        s.vy+=((bathTool.y-s.y)*1300-62*s.vy)*h;
      }
      s.vx*=Math.exp(-(1+4*s.wet)*h);s.vy*=Math.exp(-5*s.wet*h);
      s.x+=h*s.vx;s.y+=h*s.vy;
      var ex=r.width*.5-s.r-3;
      if(Math.abs(s.x-fixture.x)>ex){s.x=fixture.x+Math.sign(s.x-fixture.x)*ex;s.vx*=-.44;}
      if(s.y>r.y+r.depth-s.r-3){s.y=r.y+r.depth-s.r-3;s.vy=-Math.max(0,s.vy)*.32;}
      s.angle+=s.spin*h;s.spin*=Math.exp(-3*h);
    }
    var change=(s.wet-previous)*85;
    r.speed[idx]=bathLimit(r.speed[idx]+change,-90,90);
    r.speed[20-idx]=bathLimit(r.speed[20-idx]-change,-90,90);
    if(previous<.1&&s.wet>.25)sfxPlay('liquid-enter',{gain:.28});
    g.st=!held&&s.wet>.25?'soak':'play';g.manual=true;
    if(r.count<150&&!held){
      g.loft='';s.vx=(fixture.x<1184?1:-1)*205;s.vy=-90;
    }
    return true;
  }
  function bathLoftTick(dt) {
    for(var j=0;j<2;j++){
      var key=bathLoftKeys[j],r=bathLofts[key], f=bathFixture(key);if(!f.on)continue;
      var n=Math.ceil(dt*90),h=dt/n,w=r.water,v=r.speed;
      for(var t=0;t<n;t++){
        for(var i=0;i<=20;i++)v[i]+=h*((w[Math.min(20,i+1)]+w[Math.max(0,i-1)]-2*w[i])*610-3*v[i]-5*w[i]);
        for(var i=0;i<=20;i++)w[i]=bathLimit(w[i]+v[i]*h,-5,6);
      }
      // Copper riser and outdoor cold-water jacket. Equal and opposite
      // energy leaves the boiler for the upper heated pool.
      if(r.count && bathThermal){
        var cap=r.count*.0418;
        if(key==='falls'){
          var diff=bathThermal.copperC-r.temp;
          var transfer=diff*Math.min(dt*3.1,1/(1/cap+1/BATH_COPPER_CAPACITY));
          r.temp+=transfer/cap;bathThermal.copperC-=transfer/BATH_COPPER_CAPACITY;
        }else r.temp+=(12-r.temp)*(1-Math.exp(-dt*.07));
      }
      r.flow+=((r.open?1:0)-r.flow)*(1-Math.exp(-dt*8));
      if(!r.open||!r.count)continue;
      r.bank+=dt*r.flow*(200+460*Math.sqrt(r.count/1000));
      var amount=Math.min(r.count,Math.floor(r.bank));r.bank-=Math.floor(r.bank);
      if(!amount)continue;
      var dir=j?-1:1,x=f.x+dir*(r.width/2+15),y=r.y+r.depth;
      var out=liquidToolEmit(0,amount,x,y,dir*(60+r.count*.085),48);
      if(out){bathThermalOnPour(0,out,r.temp,x,y);r.count-=out;r.wait=0;r.speed[j?0:20]+=dt*80;}
      else r.wait+=dt;
      if(!r.count||r.wait>1){r.open=false;saveNow('bath-cascade');}
    }
    var wheel=bathFixture('current');
    if(wheel.on&&bathWater>500){
      var side=bathHouse.reverse?-1:1,line=bathWaterline(), x=wheel.x;
      bathWheel+=dt*side*4;
      liquidToolImpulse(x,line+13,95,side*dt*840,-dt*70);
      liquidToolImpulse(1280,line+28,83,-side*dt*510,-dt*190);
      bathGuests.forEach(function(g){if(!g.loft&&g.s.wet>.2&&!g.paid&&bathTool.held!==g){
        g.s.vx+=side*dt*(g.s.y<line+14?140:-85);g.s.spin+=side*.7*dt;
      }});
    }
  }
  function bathLoftDraw(c) {
    if(!bathHouse)return;
    for(var j=0;j<2;j++){
      var k=bathLoftKeys[j], f=bathFixture(k), r=bathLofts[k];
      if(!f.on||!r)continue;
      var w=r.width,d=r.depth,x=f.x-w*.5,y=r.y, dir=j?-1:1;
      c.save();c.translate(x,y);
      var oak=c.createLinearGradient(0,0,w,0);
      oak.addColorStop(0,'#412421');oak.addColorStop(.15,'#a25c31');oak.addColorStop(.53,'#c27a45');
      oak.addColorStop(.86,'#995332');oak.addColorStop(1,'#482923');
      for(var i=0;i<2;i++){
        var px=i?w-9:9;
        c.fillStyle='#281914';c.fillRect(px-5,bathToolBounds().top-y,10,y-bathToolBounds().top+8);
        c.fillStyle='#ba8247';c.fillRect(px-2,bathToolBounds().top-y,4,y-bathToolBounds().top+4);
        c.fillStyle='#261a18';c.fillRect(px-6,d,12,11);
        c.fillStyle='#8c5033';c.fillRect(px-4,d,8,9);
      }
      c.lineJoin='round';c.fillStyle=oak;c.lineWidth=4;c.strokeStyle='#291719';
      c.beginPath();c.moveTo(-4,0);c.lineTo(9,d);c.lineTo(w-9,d);c.lineTo(w+4,0);c.closePath();c.fill();c.stroke();
      for(var col=1;col<10;col++){
        c.strokeStyle='#442521';c.lineWidth=2;c.beginPath();
        c.moveTo(w*col/10,0);c.lineTo(9+(w-18)*col/10,d);c.stroke();
      }
      c.save();c.beginPath();c.moveTo(4,4);c.lineTo(15,d-7);c.lineTo(w-15,d-7);c.lineTo(w-4,4);c.closePath();c.clip();
      c.fillStyle='rgba(31,15,21,.54)';c.fillRect(0,0,w,d);
      if(r.count){
        var water=c.createLinearGradient(0,0,0,d);water.addColorStop(0,j?'#93ebff':'#88e4d5');
        water.addColorStop(1,j?'#205780':'#176373');
        c.fillStyle=water;c.globalAlpha=.88;c.strokeStyle='#c0faff';c.lineWidth=2;
        c.beginPath();c.moveTo(0,d);
        for(var i=0;i<=20;i++)c.lineTo(w*i/20,bathLoftLine(r,i)-y);
        c.lineTo(w,d);c.fill();c.stroke();
      }
      c.restore();
      c.fillStyle='#302323';c.fillRect(-6,-4,w+12,9);c.fillRect(4,d-11,w-8,13);
      c.fillStyle=j?'#729599':'#b47c42';c.fillRect(-5,-2,w+10,5);c.fillRect(5,d-9,w-10,8);
      c.fillStyle=j?'#c9f0eb':'#ffdc87';c.fillRect(0,-2,w,2);c.fillRect(7,d-9,w-14,2);
      hearthIronBolt(c,12,d-6,2.6);hearthIronBolt(c,w-12,d-6,2.6);
      var ax=j?6:w-6;
      c.fillStyle='#2c2424';c.fillRect(ax+(j?-23:0),d-16,23,13);
      c.fillStyle='#c5834d';c.fillRect(ax+(j?-21:0),d-14,21,7);
      c.translate(ax,d-14);
      c.beginPath();c.arc(0,0,13,0,Math.PI*2);c.fillStyle='#2a1c18';c.fill();
      c.strokeStyle=r.open?'#7effe3':'#ffca75';c.lineWidth=3;c.stroke();
      c.rotate(r.flow*1.4);c.beginPath();c.moveTo(-9,0);c.lineTo(9,0);c.moveTo(0,-9);c.lineTo(0,9);c.stroke();hearthIronBolt(c,0,0,3);
      c.restore();
      var px=f.x,py=y+d+14/worldScale;
      c.save();c.translate(px,py);c.scale(1/worldScale,1/worldScale);
      c.fillStyle='#1f191aec';c.fillRect(-38,-9,76,18);
      hearthText(c,(r.count?Math.round(r.temp)+'°C ':'')+(r.open?'Shut':r.count?'Drain':'Fill'),0,0,11,'#ffdf96','center');c.restore();
    }
    var wheel=bathFixture('current');
    if(!wheel.on)return;
    c.save();c.translate(wheel.x,BATH_FLOORS[0].fr*TILE+85);
    c.lineCap='round';c.beginPath();c.moveTo(-68,56);c.lineTo(-68,4);c.lineTo(0,4);c.lineTo(90,4);c.lineTo(90,66);
    c.strokeStyle='#332322';c.lineWidth=12;c.stroke();c.strokeStyle='#b47444';c.lineWidth=7;c.stroke();
    c.rotate(bathWheel);
    c.fillStyle='#26252a';c.beginPath();c.arc(0,0,27,0,Math.PI*2);c.fill();
    for(var i=0;i<8;i++){c.rotate(Math.PI/4);c.fillStyle='#8e5835';c.fillRect(-3,4,6,22);c.fillStyle='#ffc269';c.fillRect(-4,20,11,5);}
    hearthIronBolt(c,0,0,6);c.restore();
  }
