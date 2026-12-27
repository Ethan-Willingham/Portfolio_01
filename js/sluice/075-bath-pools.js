  /* ---- Freestanding cedar pools. A 21-column surface carries waves along
     the small vessels. Opening a sluice returns actual mass and heat to the
     particle simulation below. They sit behind the main diving plane. ---- */
  var bathLofts={}, bathWheel=0, bathWheelSpeed=0, bathWheelTime=0, bathLoftKeys=['falls','cold'];
  function bathLoftReset(saved) {
    bathWheel=bathWheelSpeed=bathWheelTime=0;
    bathLoftKeys.forEach(function(key) {
      var p=saved && saved[key], f=bathFixture(key);
      var r=bathLofts[key]={key:key, count:p && f.on ? Math.floor(bathLimit(p.count,0,1000)):0,
        temp:p && isFinite(p.temp)?bathLimit(p.temp,-30,100):20,open:!!(p&&f.on&&p.open&&p.count>=1),
        y:BATH_FLOORS[0].fr*TILE-(key==='falls'?68:43),
        width:key==='falls'?158:132,depth:key==='falls'?66:57,
        water:new Float32Array(21),speed:new Float32Array(21),flow:0,bank:0,wait:0,clock:0};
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
      bathGuests.forEach(function(g){
        if(g.loft!==key)return;
        g.s.x+=f.x-before;
        g.s.vx=bathLimit(g.s.vx+(before-f.x)*.9,-120,120);
      });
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
      r.count=0;r.open=false;r.wait=r.bank=r.flow=0;
      r.water.fill(0);r.speed.fill(0);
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
    // A visible foreground object wins over the invisible padding at the
    // back of the bowl. Keep the whole little enamel sign pressable too.
    if(typeof bathPlayDown==='function' && bathPlayDown(p,null,true,true))return '';
    for(var i=0;i<2;i++){
      var k=bathLoftKeys[i], f=bathFixture(k),r=bathLofts[k];
      if(!f.on||!r)continue;
      var dx=Math.abs(f.x-p.x),dy=p.y-r.y;
      if(Math.abs((p.x-f.x)*worldScale-bathLoftBadgeOffset(r))<=(r.count?46:33)&&Math.abs((dy-r.depth)*worldScale-12)<=14)return k;
      if(dx<=r.width/2+12&&Math.abs(dy-r.depth*.5)<=Math.max(22/worldScale,r.depth*.5+9))return k;
    }
    var pump=bathFixture('current');
    return pump.on&&Math.hypot(p.x-pump.x,p.y-(BATH_FLOORS[0].fr*TILE+85))<Math.max(30,22/worldScale)?'current':'';
  }
  function bathLoftReady(g){var r=bathLofts[g.loft];return !!r&&r.count>350&&r.temp>=30&&r.temp<=48;}
  function bathLoftLine(r,i) {
    var depth=(r.depth-12)*r.count/1000;
    return r.y+r.depth-5-depth+r.water[i]*Math.min(1,depth/7);
  }
  // Inside a raised pool there is no collision with the main tub. Resolve
  // the pair against the two cedar ends here, including a held companion.
  function bathLoftPair(g,other,r,x) {
    if(other===g||other.loft!==g.loft||other.paid)return;
    var a=g.s,b=other.s;
    if(a.x>b.x||a.x===b.x&&g.slot>other.slot){a=other.s;b=g.s;}
    var dy=a.y-b.y,gap=a.r+b.r;
    if(Math.abs(dy)>=gap)return;
    var need=Math.sqrt(gap*gap-dy*dy)-(b.x-a.x);
    if(need<=0)return;
    var wa=bathTool.held&&bathTool.held.s===a?0:1/bathPlayMass(a);
    var wb=bathTool.held&&bathTool.held.s===b?0:1/bathPlayMass(b);
    var left=Math.max(0,a.x-(x-r.width*.5+a.r+3)),right=Math.max(0,x+r.width*.5-b.r-3-b.x);
    var shift=Math.min(left,Math.max(need-right,need*wa/(wa+wb)));
    a.x-=shift;b.x+=Math.min(right,need-shift);
    var impact=Math.max(0,a.vx-b.vx);
    if(impact>0){
      var j=1.21*impact/(wa+wb);
      a.vx-=j*wa;b.vx+=j*wb;
      if(impact>25){bathGuestHit(a,-1,0,impact);bathGuestHit(b,1,0,impact);}
    }
  }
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
    if(bathGuests.length===2)bathLoftPair(g,bathGuests[bathGuests[0]===g?1:0],r,fixture.x);
    // Push the neighbouring columns up as the guest sinks. Mirroring the
    // force about the centre used to cancel a perfectly centred splash.
    var change=(s.wet-previous)*92;
    r.speed[idx]=bathLimit(r.speed[idx]+change,-90,90);
    var lo=Math.max(0,idx-4),hi=Math.min(20,idx+4);
    if(lo===idx)lo=hi;if(hi===idx)hi=lo;
    r.speed[lo]=bathLimit(r.speed[lo]-change*.5,-90,90);
    r.speed[hi]=bathLimit(r.speed[hi]-change*.5,-90,90);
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
      r.clock+=dt;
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
      if(out){
        bathThermalOnPour(0,out,r.temp,x,y);r.count-=out;r.wait=0;
        r.speed[j?0:20]+=dt*80;
        if(typeof sfxLoop==='function')sfxLoop('fuel-fill',{gain:.20*r.flow,pitch:.92,filter:2120,ramp:.06});
      }
      else r.wait+=dt;
      if(!r.count||r.wait>1){r.open=false;saveNow('bath-cascade');}
    }
    var wheel=bathFixture('current');
    var active=wheel.on&&bathWater>500, target=active?(bathHouse.reverse?-4:4):0;
    bathWheelSpeed+=(target-bathWheelSpeed)*(1-Math.exp(-dt*8));
    bathWheel+=dt*bathWheelSpeed;
    if(active){
      var side=bathWheelSpeed/4,line=bathWaterline(), x=wheel.x;
      // Coalesce pump strokes to avoid synchronizing a full particle buffer
      // twice per display frame, especially at high refresh rates.
      bathWheelTime+=dt;
      if(bathWheelTime>=1/24){
        var pulse=bathWheelTime;bathWheelTime=0;
        liquidToolImpulse(x,line+12,95,side*pulse*645,-pulse*57);
        liquidToolImpulse(x+170,line+26,83,-side*pulse*408,-pulse*128);
      }
      bathGuests.forEach(function(g){if(!g.loft&&g.s.wet>.2&&!g.paid&&bathTool.held!==g){
        // The local flow solver carries guests farther down the basin.
        // Extending the full pump force to both rims strands light bathers.
        var reach=Math.max(0,1-Math.abs(g.s.x-(x+85))/260);
        var push=reach*side*dt*Math.min(1,g.s.wet*2);
        g.s.vx+=push*(g.s.y<line+14?112:-76);g.s.spin+=push*.7;
      }});
    }else bathWheelTime=0;
  }
  // Both signs stay clear of one another at the closest rail positions,
  // even on a narrow landscape screen. Their lettering stays in CSS pixels.
  function bathLoftBadgeOffset(r) {
    return (r.key==='cold'?1:-1)*Math.max(0,48-worldScale*90);
  }
  function bathLoftBadge(c,r) {
    c.save();c.translate(r.width/2,r.depth);
    c.scale(1/worldScale,1/worldScale);c.translate(bathLoftBadgeOffset(r),12);
    var w=r.count?44:31,light=r.open?'#83f7db':'#ffdf99';
    var enamel=c.createLinearGradient(0,-11,0,10);
    enamel.addColorStop(0,'#30626a');enamel.addColorStop(.4,'#133744');enamel.addColorStop(1,'#091d29');
    c.beginPath();c.roundRect(-w,-10,w*2,20,9);
    c.fillStyle=enamel;c.fill();bathPlayStroke(c,'#15171a',4);bathPlayStroke(c,r.open?'#80d8cd':'#b88c54',1.5);
    c.fillStyle=light;c.fillRect(-w+8,-9,w*2-16,1);
    for(var i=-1;i<=1;i+=2){
      c.beginPath();c.arc((w-5)*i,0,1.5,0,Math.PI*2);c.fill();
    }
    if(r.count){
      hearthText(c,Math.round(r.temp)+'°',-21,.5,12,r.temp<30?'#a9edff':r.temp>48?'#ffad88':'#92ffe1','center');
      c.fillStyle='#729895';c.fillRect(-6,-5,1,10);
    }
    hearthText(c,r.open?'Shut':r.count?'Drain':'Fill',r.count?15:0,.5,12,light,'center');
    c.restore();
  }
  function bathLoftWaterPath(c,r) {
    c.beginPath();c.moveTo(0,r.depth);
    for(var i=0;i<=20;i++)c.lineTo(r.width*i/20,bathLoftLine(r,i)-r.y);
    c.lineTo(r.width,r.depth);c.closePath();
  }
  function bathLoftGlass(c) {
    // A fine meniscus passes in front of the immersed part of the guest.
    for(var n=0;n<bathGuests.length;n++){
      var g=bathGuests[n],r=bathLofts[g.loft];
      if(!r||!r.count||!g.s.wet)continue;
      var pts=bathGuestContour(g.s,true);
      c.save();c.beginPath();
      for(var j=0;j<pts.length;j++)c.lineTo(pts[j].x,pts[j].y);
      c.closePath();c.clip();
      c.translate(bathFixture(g.loft).x-r.width*.5,r.y);
      bathLoftWaterPath(c,r);c.fillStyle=g.loft==='cold'?'rgba(98,211,248,.19)':'rgba(62,211,191,.17)';
      c.fill();bathPlayStroke(c,'rgba(211,255,250,.81)',2);
      c.restore();
    }
  }
  function bathLoftGateDraw(c,r,cold) {
    var dir=cold?-1:1;
    c.save();c.translate(cold?6:r.width-6,r.depth-14);
    c.beginPath();c.moveTo(0,0);c.lineTo(dir*16,0);c.quadraticCurveTo(dir*21,0,dir*21,6);c.lineTo(dir*21,11);
    bathPlayStroke(c,'#1a1e26',14);bathPlayStroke(c,'#a36034',10);bathPlayStroke(c,'#f0b76b',4);
    c.fillStyle='#281c1c';c.fillRect(dir*21-8,8,16,6);
    c.fillStyle='#e9a259';c.fillRect(dir*21-7,9,14,3);
    c.beginPath();c.arc(0,0,14,0,Math.PI*2);c.fillStyle='#112c35';c.fill();bathPlayStroke(c,'#160f12',4);
    var rim=r.open?'#82ffdf':'#ffc874';
    bathPlayStroke(c,rim,2.5);
    c.rotate(r.flow*1.75*dir);
    for(var j=0;j<4;j++){
      c.rotate(Math.PI/2);
      c.fillStyle='#9e6136';c.fillRect(-2,1,5,11);
      c.fillStyle=rim;c.fillRect(-2,1,3,10);
    }
    bathPlayPin(c,0,0,4);
    c.restore();
  }
  function bathLoftDraw(c) {
    if(!bathHouse)return;
    for(var j=0;j<2;j++){
      var k=bathLoftKeys[j],f=bathFixture(k),r=bathLofts[k];
      if(!f.on||!r)continue;
      var w=r.width,d=r.depth,x=f.x-w*.5,y=r.y,cold=k==='cold';
      var rim=cold?'#a7d9d2':'#f6bc68',edge=cold?'#466b76':'#974828';
      c.save();c.translate(x,y);c.lineJoin='round';c.lineCap='round';
      var top=bathToolBounds().top-y;
      // Slim hangers attach the sliding tubs to the brass track above.
      for(var i=0;i<2;i++){
        var px=i?w-10:10;
        c.fillStyle='#161f25';c.fillRect(px-4,top-1,8,-top+8);
        c.fillStyle='#855337';c.fillRect(px-2.5,top,5,-top+4);
        c.fillStyle='#e5b479';c.fillRect(px-2,top,1.5,-top);
        c.fillStyle='#41271d';c.fillRect(px-7,top-6,14,12);
        bathPlayPin(c,px,top,4.5);
        c.fillStyle=edge;c.fillRect(px-6,-11,12,11);
        c.fillStyle=rim;c.fillRect(px-6,-10,12,3);
      }
      var oak=c.createLinearGradient(0,0,w,0);
      oak.addColorStop(0,'#5c3120');oak.addColorStop(.18,'#c47f46');oak.addColorStop(.76,'#9f572d');oak.addColorStop(1,'#51241d');
      c.beginPath();c.moveTo(-4,0);c.lineTo(6,d-13);c.quadraticCurveTo(8,d,24,d);
      c.lineTo(w-24,d);c.quadraticCurveTo(w-8,d,w-6,d-13);c.lineTo(w+4,0);c.closePath();
      c.fillStyle=oak;c.fill();bathPlayStroke(c,'#211714',4);
      c.save();c.clip();
      for(var col=1;col<10;col++){
        c.beginPath();c.moveTo(w*col/10,0);c.lineTo(9+(w-18)*col/10,d);
        bathPlayStroke(c,'#673726',2);
      }
      // Recessed glass panel, graded from deep petrol to a bright crest.
      c.beginPath();c.moveTo(7,3);c.lineTo(w-7,3);c.lineTo(w-15,d-17);
      c.quadraticCurveTo(w-16,d-10,w-24,d-10);c.lineTo(24,d-10);c.quadraticCurveTo(16,d-10,15,d-17);
      c.closePath();c.fillStyle='rgba(9,29,40,.84)';c.fill();bathPlayStroke(c,'#331f1b',4);
      bathPlayStroke(c,rim,1);c.clip();
      if(r.count){
        var water=c.createLinearGradient(0,4,0,d);
        water.addColorStop(0,cold?'#b4f5ff':'#9cf5dc');water.addColorStop(.33,cold?'#458faa':'#279b9a');
        water.addColorStop(1,cold?'#123252':'#0e4050');
        bathLoftWaterPath(c,r);c.fillStyle=water;c.fill();bathPlayStroke(c,'#d3fff7',2);
        c.save();c.clip();
        for(var n=0;n<10;n++){
          var u=(n*.39+r.clock*(.17+.04*(n%3)))%1;
          var tx=(cold?w-32:32)+Math.sin(n*11+u*4)*13;
          c.globalAlpha=.44*Math.sin(Math.PI*u);
          c.beginPath();c.arc(tx,d-8-u*(d-14),1+n%3*.55,0,Math.PI*2);
          bathPlayStroke(c,'#ccfaf1',1.2);
        }
        c.restore();
      }
      var glint=c.createLinearGradient(0,0,w,0);
      glint.addColorStop(0,'#071c2cbd');glint.addColorStop(.27,'#164a5700');glint.addColorStop(.8,'#1f526000');
      glint.addColorStop(1,'#001019c7');c.fillStyle=glint;c.fillRect(0,0,w,d);
      for(var g=0;g<3;g++){
        var beam=g===0?42:g===1?53:w-12;
        c.beginPath();c.moveTo(beam,0);c.lineTo(beam-27,d);
        bathPlayStroke(c,'rgba(223,255,245,.17)',g===1?3:10);
      }
      c.restore();
      c.beginPath();c.moveTo(-4,0);c.lineTo(w+4,0);
      bathPlayStroke(c,'#201c1c',12);bathPlayStroke(c,edge,8);
      c.beginPath();c.moveTo(-4,-2);c.lineTo(w+4,-2);
      bathPlayStroke(c,rim,3);
      c.beginPath();c.moveTo(12,d-6);c.lineTo(w-12,d-6);
      bathPlayStroke(c,'#251b1d',10);bathPlayStroke(c,edge,7);bathPlayStroke(c,rim,2);
      for(var end=0;end<2;end++)bathPlayPin(c,end?w-9:9,-1,3.2);
      bathLoftGateDraw(c,r,cold);
      bathLoftBadge(c,r);
      c.restore();
    }
    var wheel=bathFixture('current');
    if(wheel.on)bathWheelDraw(c,wheel.x,BATH_FLOORS[0].fr*TILE+85);
  }
  function bathWheelDraw(c,x,y) {
    var dir=bathHouse.reverse?-1:1;
    c.save();c.translate(x,y);c.lineCap='round';c.lineJoin='round';
    // A pair of flared copper pipes beneath a reversible paddlewheel.
    for(var i=-1;i<=1;i+=2){
      var end=i<0?-66:88;
      c.beginPath();c.moveTo(0,6);c.lineTo(end-i*12,6);
      c.quadraticCurveTo(end,6,end,18);c.lineTo(end,46);c.quadraticCurveTo(end,56,end+i*9,56);
      bathPlayStroke(c,'#151c25',12);bathPlayStroke(c,'#935338',8);bathPlayStroke(c,'#ebae69',3);
      c.fillStyle='#2e1a18';c.fillRect(end+i*9-4,47,8,18);c.fillRect(end-8,20,16,7);
      c.fillStyle='#d1945c';c.fillRect(end+i*9-2,49,4,14);c.fillRect(end-7,21,14,3);
    }
    c.beginPath();c.arc(0,0,29,0,Math.PI*2);c.fillStyle='#102735';c.fill();
    bathPlayStroke(c,'#150f18',6);bathPlayStroke(c,'#b77a45',3);
    c.save();c.rotate(bathWheel);
    for(var k=0;k<8;k++){
      c.rotate(Math.PI/4);
      c.fillStyle='#965930';c.fillRect(-2,5,4,20);
      c.fillStyle='#e5b26d';c.fillRect(-2,5,1.8,19);
      c.beginPath();c.moveTo(-6,18);c.quadraticCurveTo(2,18,8,24);c.lineTo(-4,26);c.closePath();
      c.fillStyle=k%2?'#dd863b':'#f6bd6a';c.fill();
      c.fillStyle='#ffebae';c.fillRect(-4,23,7,1.5);
    }
    c.restore();
    c.beginPath();c.arc(0,0,12,0,Math.PI*2);c.fillStyle='#153e49';c.fill();bathPlayStroke(c,'#deaf72',2);
    c.scale(dir,1);
    c.beginPath();c.moveTo(-7,0);c.lineTo(6,0);c.moveTo(1,-5);c.lineTo(6,0);c.lineTo(1,5);
    bathPlayStroke(c,bathWater>500?'#b7ffea':'#dda561',3);
    c.restore();
  }
