  // The weather scan already counts actual water particles in 6 px cells and
  // keeps the topmost particle in each. Its snow, oil and mineral counts are
  // separate. Sample the same mirror for CPU and GPU worlds, even at rest.
  var WATCH_DROWN = 3.2;
  function watchWaterGrid() {
    if (!liquidCount || PERF_DISABLE_WATER) return null;
    if (worldRainEnabled && weatherTune.enabled && !PERF_DISABLE_WEATHER) return rain.waterCells.grid;

    // Older saves can have the weather scan turned off. Bin the visible
    // water once per scan interval, shared by every creature and bubble.
    var g = watchRun.waterGrid;
    if (g && g.next > watchRun.time) return g;
    var w = Math.ceil((screenW + 160) / 6), h = Math.ceil((screenH + 160) / 6);
    if (!g || g.water.length < w * h) {
      g = watchRun.waterGrid = {water:new Uint16Array(w*h), top:new Float32Array(w*h)};
    } else g.water.fill(0);
    g.w = w; g.h = h; g.next = watchRun.time + .16;
    g.col = Math.floor((cam.x - 78) / 6); g.row = Math.floor((cam.y - 78) / 6);
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 0) continue;
      var c = Math.floor(liquidX[i] / 6) - g.col, r = Math.floor(liquidY[i] / 6) - g.row;
      if (c < 0 || r < 0 || c >= w || r >= h) continue;
      var k = r * w + c;
      if (!g.water[k] || liquidY[i] < g.top[k]) g.top[k] = liquidY[i];
      g.water[k]++;
    }
    return g;
  }

  function watchWaterTop(g, x, y) {
    if (!g) return Infinity;
    var c = Math.floor(x / 6) - g.col, r = Math.floor(y / 6) - g.row;
    if (c < 0 || r < 0 || c >= g.w || r >= g.h) return Infinity;
    var k = r * g.w + c;
    // A full cell holds about 23 particles. Ignore loose spray and films.
    // The first particle centre can be one rest spacing below the cell
    // boundary. Missing it briefly would pop bubbles inside a deep pool.
    return g.water[k] >= 9 && g.top[k] <= y + 1.25 ? g.top[k] : Infinity;
  }

  function watchWaterEdge(g,x,y) {
    var top=watchWaterTop(g,x,y+3);
    if (top===Infinity) return Infinity;
    for (var i=0; i<5; i++) {
      var above=watchWaterTop(g,x,Math.floor(top/6)*6-.1);
      if (above===Infinity) break;
      top=above;
    }
    return top;
  }

  function watchWetTick(e, dt) {
    var g = watchWaterGrid(), high = 0, mid = 0, low = 0, line = Infinity, at = e.x;
    // Require breadth *and* height. One narrow pour passing over a shell
    // can wet it, but cannot take its breath away.
    if (g) for (var i = -1; i <= 1; i++) {
      var x = e.x + 6 * i;
      var a = watchWaterTop(g,x,e.y-6), b = watchWaterTop(g,x,e.y), c = watchWaterTop(g,x,e.y+6);
      // A row below the shell must reach the legs. The one-particle
      // allowance for bubbles would otherwise pick up a floor film.
      if (a===Infinity && b===Infinity && c>e.y+6) c=Infinity;
      if (a < Infinity) high++;
      if (b < Infinity) mid++;
      if (c < Infinity) low++;
      var edge = Math.min(a,b,c);
      if (edge < line || (edge === line && !i)) { line = edge; at = x; }
    }
    var n = high + mid + low, wet = n < 2 ? 0 : Math.min(1,(n-1)/7);
    e.wet = (e.wet || 0) + (wet - (e.wet || 0)) * (1 - Math.exp(-dt * (wet ? 16 : 6)));
    if (e.wet < .005) e.wet = 0;
    e.submerged = n >= 7 && high >= 2 && mid >= 2 && low >= 2;
    e.soak = Math.max(0,(e.soak || 0) + dt * (e.submerged ? 1 : wet ? -1.2 : -2.6));
    if (e.splashDelay>0) e.splashDelay=Math.max(0,e.splashDelay-dt);
    if (e.bubbleDelay>0) e.bubbleDelay=Math.max(0,e.bubbleDelay-dt);
    if (!wet && !e.wading) return 1 - .58 * e.wet;

    var local = watchInView(e.x,e.y,45);
    var wading = n >= (e.wading ? 2 : 3);
    if (wading) { e.waterX = at; e.waterLine = line; }
    if (g && local && wading !== !!e.wading && !e.splashDelay) {
      // A hatch underneath a pool releases air, not a phantom splash.
      var sy = watchWaterEdge(g,e.waterX,e.waterLine);
      if (sy !== Infinity && sy >= e.y - 10 - Math.max(0,e.vy)*dt && !liquidWorldSolidAt(e.waterX,sy-2)) {
        watchWetSplash(e,e.waterX,sy,wading);
        e.splashDelay = .55;
      }
    }
    e.wading = wading;
    if (local && e.submerged && (!e.bubbleDelay || e.soak >= WATCH_DROWN)) {
      var last = e.soak >= WATCH_DROWN;
      var count = combatReduceMotion ? 1 : last ? 5 : 2;
      var nx=e.clinging ? e.nx : 0, ny=e.clinging ? e.ny : 0;
      for (var k=0; k<count; k++) {
        var bx = e.x + nx*2 + Math.cos(e.angle)*5 + (Math.random()-.5)*5;
        var by = e.y + ny*2 + Math.sin(e.angle)*5 + Math.random()*3 - 2;
        watchWaterMote('air',bx,by,nx*6+Math.random()*12-6,-18-Math.random()*22,k===0 ? 2.35 : 1+Math.random(),1.2);
      }
      e.bubbleDelay = .55 + Math.random()*.28 - .092 * e.soak;
    }
    if (e.soak >= WATCH_DROWN && e.hp > 0) watchHit(e,e.hp,e.x,e.y+1,'water');
    return 1 - .58 * e.wet;
  }

  function watchWaterMote(kind,x,y,vx,vy,r,life) {
    var list = watchRun.water || (watchRun.water = []);
    if (list.length >= 56 || liquidWorldSolidAt(x,y)) return;
    list.push({kind:kind,x:x,y:y,vx:vx,vy:vy,r:r,t:0,life:life});
  }

  function watchWetSplash(e,x,y,enter) {
    var force = Math.min(1,Math.hypot(e.vx,e.vy)/260);
    // Kick only the water already present. No particles are minted or
    // transferred into the tank. The impulse API handles GPU replay.
    if (enter) liquidToolImpulse(x,y+1,9,e.vx*.18,-26-52*force);
    sfxPlay(enter?'liquid-enter':'liquid-exit',{pan:sfxPanAt(x),gain:.08+.1*force,rate:1.55});
    watchWaterMote('ring',x,y,0,0,10+force*6,.44);
    if (!combatReduceMotion) for (var i=0; i<(enter?4:2); i++) {
      var side = i%2 ? 1 : -1;
      watchWaterMote('drop',x+side*2,y,side*(8+Math.random()*31),-26-Math.random()*23-force*27,.7+Math.random()*.7,.46);
    }
  }

  function watchWetEffects(dt) {
    var list = watchRun.water;
    if (!list || !list.length) return;
    var g = watchWaterGrid();
    for (var i=list.length-1; i>=0; i--) {
      var f=list[i];
      f.t+=dt;
      if (f.t>=f.life) { list[i]=list[list.length-1]; list.pop(); continue; }
      if (f.kind==='ring') {
        var edge=watchWaterEdge(g,f.x,f.y);
        if (Math.abs(edge-f.y)>6) f.t=f.life;
        else f.y+=(edge-f.y)*(1-Math.exp(-24*dt));
        continue;
      }
      var air = f.kind==='air';
      if (!air) f.vy+=375*dt;
      f.x+=dt*(f.vx + (air ? 10*Math.sin(16*f.t+f.r) : 0));
      f.y+=dt*f.vy;
      if (liquidWorldSolidAt(f.x,f.y)) { f.t=f.life; continue; }
      var top = watchWaterTop(g,f.x,f.y);
      if ((air && top===Infinity) || (!air && f.vy>0 && top<Infinity)) {
        // Pop at the actual waterline. Air squeezed against the rock or
        // exposed by a draining pool disappears without a floating ring.
        top=watchWaterEdge(g,f.x,f.y);
        if (Math.abs(top-f.y)>4) { f.t=f.life; continue; }
        f.kind='ring'; f.y=top; f.r*=3; f.t=0; f.life=.23;
      }
    }
  }

  function watchDrawWater(g) {
    var list=watchRun.water;
    if (!list || !list.length) return;
    g.save();
    for (var i=0; i<list.length; i++) {
      var f=list[i], q=f.t/f.life;
      if (q>=1) continue;
      g.globalAlpha=Math.min(1,(1-q)*3);
      g.strokeStyle='#d6faff'; g.lineWidth=.88; g.beginPath();
      if (f.kind==='ring') {
        g.globalAlpha*=.86*(1-q);
        var l=f.r*(.15+q),right=l;
        if (liquidWorldSolidAt(f.x-l,f.y)) l=f.x%TILE;
        if (liquidWorldSolidAt(f.x+right,f.y)) right=TILE-f.x%TILE;
        g.ellipse(f.x+(right-l)*.5,f.y,(l+right)*.5,.55+q,0,0,Math.PI*2); g.stroke();
      } else if (f.kind==='air') {
        var r=f.r*(.8+q*.6);
        g.arc(f.x,f.y,r,0,Math.PI*2); g.fillStyle='#1d627883'; g.fill(); g.stroke();
        g.beginPath(); g.arc(f.x,f.y,r*.6,-2.95,-1.3); g.strokeStyle='#fff'; g.stroke();
      } else {
        g.arc(f.x,f.y,f.r,0,Math.PI*2); g.fillStyle='#6dbbd4'; g.fill(); g.stroke();
      }
    }
    g.restore();
  }
