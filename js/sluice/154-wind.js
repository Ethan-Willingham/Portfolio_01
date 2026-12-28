  // The same air mass carries weather, smoke and loose powder. Velocities
  // at every solver boundary are world pixels per second, +x down-valley.
  var surfaceWind = {};
  var WIND_VISUAL_MAX = 0.53, WIND_CALM = .083, WIND_GUST = .95;
  var P4_WIND_SCALE = 252;
  function p4WindSpeed() { return (surfaceWind.current || 0) * P4_WIND_SCALE; }
  function p4SnowCover() { return surfaceWind.cover || 0; }
  function initSurfaceWind() {
    var v = (Math.random() < .5 ? -1 : 1) * (.19 + Math.random() * .16);
    Object.assign(surfaceWind, {
      current:v, target:v, mean:v, shiftT:6+Math.random()*7, flutter:0,
      gust:0, gustGoal:0, gustT:1+Math.random()*2, noise:0,
      pulse:0, override:0, distance:0, age:0, cover:worldSnowEnabled ? .46 : 0
    });
    smokeTune.wind_x=v;
  }
  function p4WindSave(){return Object.assign({}, surfaceWind);}
  function p4WindRestore(data){
    if(!data)return;
    Object.keys(surfaceWind).forEach(function(k){
      if(Number.isFinite(data[k]))surfaceWind[k]=data[k];
    });
    smokeTune.wind_x=surfaceWind.current;
  }
  // The weather glass can call a gust. Let the natural pressure change
  // underneath it so the return to ambient wind never resets a plume.
  function p4CallWind(dir){
    surfaceWind.override=dir;
    surfaceWind.pulse=dir ? 24 : 0;
  }
  function updateSurfaceWind(dt) {
    if(!(dt>0))return;
    var b=surfaceWind, front=rain.climate;
    var wet=weather.pcp || 0, gale=front && front.storm && front.phase===2;
    b.age+=dt;
    if((b.shiftT-=dt)<=0) {
      var sign=Math.random()<.37 ? -Math.sign(b.mean || 1) : Math.sign(b.mean || 1);
      b.mean=sign*(.035+Math.random()*.35);
      b.shiftT=8+Math.random()*19;
    }
    if((b.gustT-=dt)<=0) {
      var roll=Math.random();
      b.gustGoal=roll<.26 ? -.14*Math.random() : roll<.65 ? .08*Math.random() : .14+Math.random()*.36;
      b.gustT=.8+Math.random()*(roll>.65 ? 3.5 : 5.8);
    }
    b.gust+=(b.gustGoal-b.gust)*(1-Math.exp(-dt*1.55));
    // Mean-reverting pressure fluctuation, independent of frame rate.
    var decay=Math.exp(-dt*2.3);
    b.noise=b.noise*decay+(Math.random()+Math.random()-1)*Math.sqrt(1-decay*decay)*.075;
    var prevailing=b.mean+Math.sign(b.mean)*(b.gust+wet*(gale ? .23 : .085));
    b.pulse=Math.max(0,b.pulse-dt);
    var bias=Math.min(1,b.pulse/3);
    b.target=Math.max(-1,Math.min(1,prevailing*(1-bias)+b.override*(.65+b.gust*.82)*bias+b.noise));
    b.current+=(b.target-b.current)*(1-Math.exp(-dt*(bias ? 3.6 : 2.35)));
    b.flutter+=dt*(3+Math.abs(b.current)*5);
    b.distance+=p4WindSpeed()*dt;
    smokeTune.wind_x=b.current;
    if(worldSnowEnabled){
      var snowing=front && front.kind==='snow' ? wet : 0;
      var melt=Math.max(0,snow.temperature)*.004+(wet-snowing)*.025;
      b.cover=Math.min(1,Math.max(0,b.cover+dt*(snowing*.021-melt)));
    }
  }

  // A curl field travels with the wind. Each corner has a random stream
  // function. Its spatial derivatives give continuous, circulating air,
  // so nearby flakes fold around each other instead of tracing parallel arcs.
  var p4AirX=0,p4AirY=0;
  function p4Curl(x,y,scale,amp,salt){
    var u=x/scale,v=y/scale,i=Math.floor(u),j=Math.floor(v);
    u-=i;v-=j;
    var a=particleWeatherHash(i,j,salt), b=particleWeatherHash(i+1,j,salt);
    var c=particleWeatherHash(i,j+1,salt), d=particleWeatherHash(i+1,j+1,salt);
    var fu=u*u*(3-2*u),fv=v*v*(3-2*v),cross=a-b-c+d;
    p4AirX+=amp*6*v*(1-v)*(c-a+cross*fu);
    p4AirY-=amp*6*u*(1-u)*(b-a+cross*fv);
  }
  function p4AirAt(x,y) {
    var b=surfaceWind,w=p4WindSpeed(),alt=SKY_ROWS*TILE-y;
    p4AirX=p4AirY=0;
    if(alt<=-12)return;
    var s=Math.abs(w), travel=b.distance, age=b.age;
    p4Curl(x-travel*.79-13*age,y+11*age,148,31+s*.285,659);
    p4Curl(x-travel-9*age,y-16*age,54,22+s*.14,233);
    p4Curl(x-travel*.92+19*age,y+17*age,22,9+s*.045,914);
    var shade=Math.max(0,Math.min(1,(alt+12)/36));
    p4AirX=(w+p4AirX)*shade;
    p4AirY*=shade;
  }

  // p4AirAt for a whole list of particles at once, into windX and windY. The
  // same arithmetic in the same order. One particle at a time, the browser
  // wraps every number it hands over in an object: with 700 flakes that was
  // 130 KB a frame, and cleaning it up is a pause.
  var windX = new Float64Array(1024), windY = new Float64Array(1024);
  var windFields = { salt: new Int32Array([659, 233, 914]), scale: new Float64Array([148, 54, 22]),
    ox: new Float64Array(3), dx: new Float64Array(3), dy: new Float64Array(3), amp: new Float64Array(3) };
  function p4AirAll(parts) {
    var n = parts.length, b = surfaceWind, w = p4WindSpeed(), F = windFields, imul = Math.imul, floor = Math.floor;
    if (windX.length < n) { windX = new Float64Array(n * 2); windY = new Float64Array(n * 2); }
    var s = Math.abs(w), travel = b.distance, age = b.age, ground = SKY_ROWS * TILE, outX = windX, outY = windY;
    var salt = F.salt, scale = F.scale, ox = F.ox, dx = F.dx, dy = F.dy, amp = F.amp;
    ox[0] = travel * .79; ox[1] = travel; ox[2] = travel * .92;
    dx[0] = 13 * age; dx[1] = 9 * age; dx[2] = -(19 * age);
    dy[0] = 11 * age; dy[1] = -(16 * age); dy[2] = 17 * age;
    amp[0] = 31 + s * .285; amp[1] = 22 + s * .14; amp[2] = 9 + s * .045;
    for (var k = 0; k < n; k++) {
      var p = parts[k], px = p.x, py = p.y, alt = ground - py, ax = 0, ay = 0;
      if (alt <= -12) { outX[k] = outY[k] = 0; continue; }
      for (var o = 0; o < 3; o++) {
        var u = (px - ox[o] - dx[o]) / scale[o], v = (py + dy[o]) / scale[o], i = floor(u), j = floor(v);
        u -= i; v -= j;
        var top = imul(j, 668265263) ^ imul(salt[o], 1274126177), low = imul(j + 1, 668265263) ^ imul(salt[o], 1274126177);
        var left = imul(i, 374761393), right = imul(i + 1, 374761393), h;
        h = left ^ top; h = imul(h ^ (h >>> 13), 1274126177); var ca = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        h = right ^ top; h = imul(h ^ (h >>> 13), 1274126177); var cb = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        h = left ^ low; h = imul(h ^ (h >>> 13), 1274126177); var cc = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        h = right ^ low; h = imul(h ^ (h >>> 13), 1274126177); var cd = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
        var fu = u * u * (3 - 2 * u), fv = v * v * (3 - 2 * v), cross = ca - cb - cc + cd, a = amp[o];
        ax += a * 6 * v * (1 - v) * (cc - ca + cross * fu);
        ay -= a * 6 * u * (1 - u) * (cb - ca + cross * fv);
      }
      var shade = Math.max(0, Math.min(1, (alt + 12) / 36));
      outX[k] = (w + ax) * shade; outY[k] = ay * shade;
    }
  }

  // The rig's little air line is always available. It can work alongside
  // the scoop and water jet. Its outlet actually pushes the four solvers.
  var p4Fan={x:0,y:0,dx:1,dy:0,power:0,angle:0,reach:0,
    touchArmed:false,pointer:null,aimX:0,aimY:0};
  function p4FanTick(dt) {
    var f=p4Fan;
    if(!player||bathMode||gameWon||gameOver||p3Pane||!siphonAvailable()){f.power=0;f.pointer=null;return;}
    // A second thumb aims independently of the drive wheel. Preserve the
    // last aim through the short pressure decay instead of snapping away.
    var aiming=f.touchArmed && !keys.Shift;
    var v=keys.Shift || (aiming && f.pointer!==null) ? 1:0;
    f.x=player.x+PLAYER_W*.5;f.y=player.y+6;
    var dx=(aiming?f.aimX:mouseCursor.x)/worldScale+cam.x-f.x;
    var dy=(aiming?f.aimY:mouseCursor.y)/worldScale+cam.y-f.y;
    var angle=Math.atan2(dy,dx);
    if(f.power<.018) f.angle=angle;
    var turn=angle-f.angle;
    f.angle+=Math.atan2(Math.sin(turn),Math.cos(turn))*(1-Math.exp(-25*dt));
    f.power+=(v-f.power)*(1-Math.exp(-15*dt));
    if(f.power<.018){f.power=0;return;}
    f.dx=Math.cos(f.angle);f.dy=Math.sin(f.angle);
    f.reach=0;
    for(var d=5;d<=245;d+=5){
      if(liquidWorldSolidAt(f.x+f.dx*d,f.y+f.dy*d))break;
      f.reach=d;
    }
    for(var i=0;i<skySlimes.length;i++){
      var s=skySlimes[i],x=s.x-f.x,y=s.y-f.y,along=x*f.dx+y*f.dy;
      var offset=Math.abs(x*f.dy-y*f.dx),width=s.r+11+along*.16;
      if(along<=0||along>f.reach+s.r||offset>width)continue;
      var thrust=dt*1800*f.power*(1-along/(270+s.r))*(1-offset/width);
      s.vx+=f.dx*thrust;s.vy+=f.dy*thrust;s.settled=false;s._interactT=1;
    }
  }
  function p4FanForce(x,y){
    var f=p4Fan;
    if(f.power<=0)return 0;
    var dx=x-f.x,dy=y-f.y,u=dx*f.dx+dy*f.dy;
    if(u<6||u>215)return 0;
    var across=Math.abs(dx*f.dy-dy*f.dx), width=13+u*.19;
    if(across>=width||!liquidLineClear(f.x,f.y,x,y))return 0;
    return f.power*(1-u/215)*(1-across/width);
  }
  function p4FanSmoke(driver,dt,scale){
    var f=p4Fan;
    if(!f.power||f.reach<18||!driver||!driver.splatVelocity)return;
    var dims=driver.simW>0&&driver.simH>0 ? {w:driver.simW,h:driver.simH} :
      smokeWGPUResDims(driver.config.SIM_RESOLUTION,smokeFluidWidth,smokeFluidHeight);
    for(var d=16;d<f.reach;d+=38){
      var uv=smokeFluidWorldToUV(f.x+f.dx*d,f.y+f.dy*d);
      if(!uv.inView)continue;
      var strength=2350*f.power*dt*(1-d/250)/(scale||1);
      driver.splatVelocity(uv.uvX,uv.uvY, f.dx*strength*dims.w/smokeFluidDomainWorldW,
        -f.dy*strength*dims.h/smokeFluidDomainWorldH,smokeClassicRadius(.014+d*.00022));
    }
  }
  function p4FanDraw(){
    var f=p4Fan;
    if(f.power<=0)return;
    ctx.save();ctx.translate(f.x,f.y);ctx.rotate(f.angle);
    ctx.fillStyle='#152324';ctx.fillRect(0,-4,18,8);
    ctx.fillStyle='#e2934d';ctx.fillRect(0,-3,16,6);
    ctx.fillStyle='#ffdda3';ctx.fillRect(2,-3,14,1);
    ctx.fillStyle='#90cbc5';ctx.fillRect(13,-4,3,8);
    ctx.fillStyle='#243636';ctx.beginPath();ctx.arc(0,0,5,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#c7f3ec';ctx.beginPath();ctx.arc(0,0,2,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle='#ddffff';ctx.lineWidth=1.1;
    for(var i=0;i<8;i++){
      var q=(surfaceWind.age*3.4+i*.381)%1, x=19+q*106;
      if(x>=f.reach)continue;
      ctx.globalAlpha=f.power*.65*(1-q);
      var spread=(i%3-1)*(.6+.37*Math.sin(i*14));
      ctx.beginPath();ctx.moveTo(x,spread*(3+q*18));
      ctx.lineTo(Math.min(f.reach,x+5+q*12),spread*(4+q*19));ctx.stroke();
    }
    ctx.restore();
  }
