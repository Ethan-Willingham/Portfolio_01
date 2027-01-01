  /* ---- Winter glass, terry cloth, copper reflections and lamp light. ---- */
  var bathWeather=null;
  function bathWeatherReset() {
    bathWeather={drops:[[],[]],snow:0,damp:.12,clock:0,flutter:0,swing:0,brush:0,fire:0,splash:0};
  }
  function bathWeatherTick(dt) {
    if(!bathWeather)bathWeatherReset();
    var a=bathWeather, warm=bathLimit((bathThermalTemperature()-21)/26,0,1);
    var cold=rain.climate && rain.climate.kind==='snow';
    a.clock+=dt;a.snow=bathLimit(a.snow+dt*(cold&&weather.pcp>.05?weather.pcp*.13:-.008),0,1);
    var open=bathVentOpening();
    a.damp+=((.12+warm*.82*(1-.8*open))-a.damp)*(1-Math.exp(-dt*(.24+open*.8)));
    a.fire+=((Math.min(1,hearthBeds.boiler.thermalKW*.85))-a.fire)*(1-Math.exp(-dt*3));
    var breeze=Math.sin(a.clock*1.9)*.04+Math.sin(a.clock*.75)*.06+open*.42;
    var stirring=bathTool.mode==='stir'||bathHand.target==='paddle';
    a.splash+=((stirring||bathTap.left||bathTool.spraying?1:.05)-a.splash)*(1-Math.exp(-dt*3));
    a.flutter+=((breeze+a.splash*.11-a.swing)*13-a.flutter*3.5)*dt;a.swing+=dt*a.flutter;
    if(bathHand.target==='brush' || bathHand.target==='paddle')bathVaporImpulse(bathHand.x,bathHand.y,.55);
    for(var pane=0;pane<2;pane++){
      var drops=a.drops[pane], width=pane?218:425;
      if(drops.length<width/8 && (drops.length<15||Math.random()<dt*(2+a.damp*11))){
        drops.push({x:Math.random()*width,y:Math.random(),mass:.38+Math.random()*1.75,speed:0,tail:0});
      }
      for(var i=drops.length-1;i>=0;i--){
        var q=drops[i];q.mass+=dt*a.damp*.8;
        q.speed+=dt*(Math.max(0,(q.mass-4)*.64)-2.5*q.speed);
        q.y+=dt*q.speed;q.tail=Math.min(30,q.tail+100*dt*q.speed);
        if(q.y>1){drops.splice(i,1);continue;}
        if(q.speed<.01)continue;
        for(var j=0;j<i;j++){
          var r=drops[j];
          if(Math.abs(r.x-q.x)>3 || Math.abs(r.y-q.y)>.04)continue;
          q.x=(q.mass*q.x+r.mass*r.x)/(q.mass+r.mass);q.mass+=r.mass;
          drops.splice(j,1);i--;break;
        }
      }
    }
  }
  function bathWindowDew(c,w,h,side) {
    var a=bathWeather;if(!a)return;
    c.save();
    var fog=c.createLinearGradient(0,0,0,h);
    fog.addColorStop(0,'rgba(206,242,255,.12)');fog.addColorStop(.4,'rgba(206,242,255,.03)');
    fog.addColorStop(1,'rgba(224,251,255,.62)');
    c.globalAlpha=a.damp;c.fillStyle=fog;c.fillRect(0,0,w,h);
    c.globalAlpha=.92;c.fillStyle='#ecfaff';
    if(a.snow>.05){
      c.beginPath();c.moveTo(0,h);
      for(var i=0;i<=w+2;i+=2)c.lineTo(i,h-a.snow*(9+3*Math.sin(i/36)+2*Math.cos(i/12)+hearthArtHash(i)*1.5));
      c.lineTo(w,h);c.closePath();c.fill();
    }
    var drops=a.drops[side];
    for(var i=0;i<drops.length;i++){
      var q=drops[i],r=Math.sqrt(q.mass), y=q.y*h;
      c.globalAlpha=.45;
      if(q.tail>1){c.fillStyle='#9bdee962';c.fillRect(q.x-r*.65,y-q.tail,1.3*r,q.tail);}
      c.fillStyle='#183954';c.beginPath();c.ellipse(q.x,y,r,r+q.speed*3,0,0,Math.PI*2);c.fill();
      c.fillStyle='#ecffff';c.globalAlpha=.85;c.fillRect(q.x-r*.44,y-1,r,1.3);
    }
    c.restore();
  }
  function bathGlow(c,x,y,r,color,strength) {
    if(strength<.002)return;
    var halo=c.createRadialGradient(x,y,0,x,y,r);
    halo.addColorStop(0,hearthArtColor(color,strength));halo.addColorStop(.41,hearthArtColor(color,strength*.35));
    halo.addColorStop(1,hearthArtColor(color,0));c.fillStyle=halo;c.fillRect(x-r,y-r,r*2,r*2);
  }
  function bathWallDetails(c,curve,left,floor,glassTop,glassHeight) {
    var a=bathWeather;if(!a)return;
    var mid=(curve.x0+curve.x1)/2,now=a.clock;
    c.save();c.globalCompositeOperation='lighter';
    // Slanted skylight falls across the waiting bench. Wind moves the
    // snow outside, droplets travel on the glass, dust drifts inside.
    var day=bathLimit(Math.sin((timeOfDay-.25)*Math.PI*2)*1.5+.42,0,1);
    var sunrise=Math.cos((timeOfDay-.25)*Math.PI*2);
    var shafts=c.createLinearGradient(0,glassTop,0,floor+95);
    shafts.addColorStop(0,'rgba(255,230,166,.075)');shafts.addColorStop(1,'rgba(255,205,168,0)');
    c.globalAlpha=.25+.75*day;c.fillStyle=shafts;
    for(var i=0;i<6;i++){
      var x=mid-630+i*71,dx=sunrise*130;
      c.beginPath();c.moveTo(x,glassTop+7);c.lineTo(x+62,glassTop+7);
      c.lineTo(x+dx+72,floor+68);c.lineTo(x+dx-10,floor+68);c.fill();
    }
    c.globalAlpha=1;
    for(var i=0;i<39;i++){
      var t=hearthArtHash(725+i),time=now*(.22+t*.39);
      var x=left+12+hearthArtHash(914-i)*1250+7*Math.sin(time);
      var y=floor-18-((t*180+now*(.8+2*t))%163);
      c.fillStyle=hearthArtColor('#ffeab4',(.23+.17*Math.cos(i*14+time))*(.4+.6*day));
      c.fillRect(x,y,1.5,1.5);
    }
    c.restore();
    // Handwoven cloth anchored to a rod, with the free hem trailing in
    // the warmer moving air. Each striped course shares its edge nodes.
    var ox=left+57, y0=glassTop+33;
    if(floor-y0<70)return;
    c.save();c.translate(ox,y0);
    c.fillStyle='#281916';c.fillRect(-10,-4,121,9);c.fillStyle='#bc7740';c.fillRect(-9,-2,119,4);
    hearthIronBolt(c,-5,1,3);hearthIronBolt(c,106,1,3);
    for(var k=0;k<2;k++){
      var length=Math.min(floor-y0-17,k?70:88),tx=k?53:3;
      var towel=k?'#a64230':'#33747b';
      for(var j=0;j<9;j++){
        var u=j/9, du=1/9;
        function edge(v){return [tx+v*43+length*a.swing*.65+1.5*Math.sin(v*10+now*2),length+3*Math.sin(v*10+now)];}
        var q=edge(u),r=edge(u+du);
        function strip(from,to,color){
          c.fillStyle=color;c.beginPath();c.moveTo(tx+u*43+(q[0]-tx-u*43)*from,q[1]*from);
          c.lineTo(tx+(u+du)*43+(r[0]-tx-(u+du)*43)*from+.6,r[1]*from);
          c.lineTo(tx+(u+du)*43+(r[0]-tx-(u+du)*43)*to+.6,r[1]*to);
          c.lineTo(tx+u*43+(q[0]-tx-u*43)*to,q[1]*to);c.closePath();c.fill();
        }
        strip(0,1,towel);strip(.75,.77,'#ffc984');strip(.81,.89,'#fff1cb');strip(.93,.95,'#ffc984');
        strip(.03,1,j%3===0?'rgba(40,16,30,.23)':j%3===1?'rgba(255,235,194,.10)':'rgba(71,23,13,.05)');
        c.fillStyle='#d7c593';c.fillRect(q[0],q[1],2,5);
      }
    }
    c.restore();
    // Cedar and juniper sprigs hung from the left beam.
    c.save();c.translate(ox+149,glassTop-14);c.rotate(.08+a.swing*.45);
    c.fillStyle='#6f4326';c.fillRect(-2,0,4,47);
    for(var i=0;i<28;i++){
      var u=(i+1)/29,dir=i%2?1:-1;
      var x=dir*(8+Math.sin(u*2.8)*17),y=20+u*48;
      c.fillStyle=['#263f34','#55733f','#819655','#364e36'][i%4];
      c.beginPath();c.moveTo(0,y-14);c.quadraticCurveTo(x,y-12,x,y+8);c.quadraticCurveTo(x*.1,y,0,y-14);c.fill();
    }
    c.fillStyle='#e9a55a';c.fillRect(-6,11,12,5);c.restore();
  }
  function bathAtmosphere(c) {
    var a=bathWeather;if(!a||!bathHouse)return;
    var curve=bathToolBounds().curve,mid=(curve.x1+curve.x0)/2,floor=curve.y0-20;
    var glow=a.fire*(.92+.05*Math.sin(a.clock*10)+.03*Math.cos(a.clock*17));
    var scale=Math.max(.65,.6/worldScale),ly=curve.y0-104+23*scale;
    c.save();c.globalCompositeOperation='lighter';
    var front=hearthBeds.boiler.chunks, total=0,sum=0;
    for(var i=0;i<front.length;i++)if(front[i].lit){var q=front[i].heat||.1;total+=q;sum+=front[i].x*q;}
    var source=total?mid+(sum/total/HEARTH_WIDTH-.5)*(curve.x1-curve.x0):mid;
    bathGlow(c,source,curve.y0+curve.D+30,395,'#ff7b29',glow*.23);
    for(var side=-1;side<=1;side+=2){
      var x=mid+side*167, quartz=bathUpgrade('quartz');
      bathGlow(c,x,ly,122,quartz?'#9ad9ff':'#ff942e',.235+glow*.10);
      bathGlow(c,x,ly,49,quartz?'#dbf3ff':'#ffc562',.25);
      if(quartz){
        for(var j=0;j<5;j++){
          var beam=c.createLinearGradient(x,ly,x,ly+275);
          var color=['#81fdfe','#a1b5ff','#ffd974','#fe939e','#bbcfff'][j];
          beam.addColorStop(0,hearthArtColor(color,.13));beam.addColorStop(1,hearthArtColor(color,0));
          c.fillStyle=beam;c.beginPath();c.moveTo(x-6,ly);c.lineTo(x+6,ly);
          c.lineTo(x+(j-1.65)*53,ly+270);c.lineTo(x+(j-2.4)*53,ly+270);c.fill();
        }
      }
    }
    c.restore();
    if(bathUpgrade('gold')){bathRimBand(c,curve,6,10,'#fbc652');bathRimBand(c,curve,11,13,'#a46419');}
    c.save();c.beginPath();bathVesselPath(c,curve,0,0);c.clip();
    if(bathUpgrade('copper')){
      c.strokeStyle='#6c3524';c.lineWidth=10;c.lineJoin='round';c.beginPath();
      for(var i=0;i<=80;i++){var x=mid-198+i*4.95;c.lineTo(x,curve.y0+curve.depthAt(x)-25+11*Math.cos(i*.86));}
      c.stroke();c.strokeStyle='#e79145';c.lineWidth=5;c.stroke();c.strokeStyle='#ffca87';c.lineWidth=1;c.stroke();
    }
    // Heat-grid samples carry flow beneath the reflected line. Moving a
    // paddle or working a water jet changes where the highlights meet.
    if(bathWater>700){
      var t=bathThermal,line=bathWaterline();
      c.globalCompositeOperation='lighter';c.lineWidth=1.3;c.lineCap='round';
      for(var j=0;j<10;j++){
        var x=mid-250+j*52,k=t.surfaceCell[j+1];if(!(k>=0))continue;
        var flow=bathLimit(t.vx[k]*.11,-17,17),rise=bathLimit(t.vy[k]*.14,-10,10);
        var height=Math.min(74,line-curve.y0)*(.42+.12*Math.sin(4*j+a.clock)+a.splash*.34);
        var y=line-height+rise,dx=Math.sin(x*.019+a.clock*.87)*14+flow;
        var glint=c.createLinearGradient(0,y,0,line+3);
        glint.addColorStop(0,'rgba(113,223,249,0)');glint.addColorStop(.7,'rgba(109,217,249,.12)');glint.addColorStop(1,'rgba(240,255,225,0)');
        c.strokeStyle=glint;c.beginPath();c.moveTo(x-30,line);c.quadraticCurveTo(x+dx,y,x+22,line);c.stroke();
        c.beginPath();c.moveTo(x+2,line);c.quadraticCurveTo(x+dx-14,y-12,x+43,line);c.stroke();
      }
    }
    c.restore();
    if(bathWater>100){
      c.save();c.globalCompositeOperation='lighter';
      for(var i=0;i<14;i++){var x=390+i*23,a1=Math.sin(i*2.4+a.clock*.78)*.02;
        c.fillStyle=hearthArtColor('#92bfc3',.05+a.splash*.12+a1);c.fillRect(x,floor,7+12*hearthArtHash(i),2);}
      c.restore();
    }
  }
