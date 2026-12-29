  // Home is one continuous flight. An underground launch first follows
  // the open mine to the sky. The timed arc begins at the mouth of the cut.
  var LUNAR_AIR = 3.15, LUNAR_TOUCH = 6.1, LUNAR_END = 6.55;

  function lunarEscapeRoute(m) {
    var p=m.rig, x=p.x+11, y=p.y+13, c=lunarCol(Math.floor(x/TILE)), r=Math.floor(y/TILE);
    var path=[{x:x,y:y}];
    if (r<m.top[c]) return path;
    // A shortest path in open cells also works for horizontal galleries,
    // rising cuts and shafts that cross the wrap. Never drill on recall.
    var start=r*LUNAR_COLS+c, head=0, tail=1, goal=-1;
    var queue=new Int32Array(m.rock.length), from=new Int32Array(queue.length);
    from.fill(-1); from[start]=start; queue[0]=start;
    function visit(at,prev) {
      if (at>=0 && at<from.length && from[at]===-1 && !m.rock[at]) {
        from[at]=prev; queue[tail++]=at;
      }
    }
    while (head<tail) {
      var id=queue[head++], col=id%LUNAR_COLS, base=id-col;
      if (base/LUNAR_COLS<m.top[col]) { goal=id; break; }
      visit(id-LUNAR_COLS,id);
      visit(base+lunarCol(col-1),id);
      visit(base+lunarCol(col+1),id);
      visit(id+LUNAR_COLS,id);
    }
    if (goal===-1) return path; // Legacy save in a sealed natural cavity.
    var reverse=[];
    for (var n=goal;n!==start;n=from[n]) reverse.push(n);
    reverse.push(start);
    while (reverse.length) {
      var cell=reverse.pop();
      x+=lunarDelta(cell%LUNAR_COLS+.5,x/TILE)*TILE;
      y=(Math.floor(cell/LUNAR_COLS)+.5)*TILE;
      path.push({x:x,y:y});
    }
    return path;
  }

  function lunarPlanReturn(m) {
    var p=m.rig, path=lunarEscapeRoute(m), launch=p.thrustSpool||0;
    return {
      path:path, delay:path.length>1?Math.min(2.15,.24+Math.sqrt(path.length)*.145):0,
      // A powered escape starts inside lunarDrive. The rig and audio can
      // render before the first return step, with the throttle still open.
      quiet:combatReduceMotion, t:0, tilt:p.bodyTiltRender||0, launch:launch,
      power:combatReduceMotion?0:launch, heat:0, angle:0,
      initialX:m.camX,initialY:m.camY, grounded:p.onGround,
      homeX:player.x,homeY:player.y, landed:false
    };
  }

  function lunarReturnStep(m,dt) {
    var p=m.rig, f=m.flight;
    m.depart+=dt*(f.quiet?5.5:lunarDown()?2.35:m.trips>1?1.14:1);
    var t=f.t=m.depart-(f.quiet?0:f.delay);
    if (t>=LUNAR_END) { lunarHome(); return; }
    var rise=lunarEase(t/.95), steer=lunarEase((t-.55)/1.72);
    var r=Math.max(0,LUNAR_TOUCH-t);
    // Position and velocity agree throughout the final descent. The
    // rapidly falling rig sinks into the last few metres under power.
    f.height=f.quiet?0:r*(18+r*(29+54*r));
    f.speed=f.quiet || !r?0:18+58*r+162*r*r;
    f.heat=f.quiet?0:lunarEase((t-2.02)/1.02)*(1-lunarEase((t-3.49)/.97));
    f.angle=-.81+.44*lunarEase((t-2.12)/1.74)+.37*lunarEase((t-3.86)/.94);
    var launch=f.launch+(1-f.launch)*lunarEase(m.depart/.23);
    f.power=f.quiet?0:Math.max(launch*(1-lunarEase((t-1.15)/.72)),
      lunarEase((t-4.03)/.68)*(.35+.65*lunarEase(r/1.32))*lunarEase(r/.18));
    if (t>=LUNAR_TOUCH && !f.landed) {
      f.landed=true;
      if (!f.quiet) {
        player.airTime=1;
        recordLandingImpact(154,DECK_ROW*TILE,'ground',0);
        player.airTime=0;
        sfxPlay('land-soft',{gain:.76,pitch:.93});
      }
    }
    if (f.quiet) return;
    var last=f.path.length-1;
    var distance=last*(t<0?lunarEase(m.depart/f.delay):1);
    var i=Math.floor(distance),a=f.path[i],b=f.path[Math.min(i+1,last)];
    var lift=Math.min(1.65,Math.max(t,0));
    var x=a.x+(b.x-a.x)*(distance-i),y=a.y+(b.y-a.y)*(distance-i)-780*lift*lift;
    p.vx=(x-p.x-11)/Math.max(.001,dt); p.vy=(y-p.y-13)/Math.max(.001,dt);
    // Once clear of the Moon only projected speed affects the suspension.
    if (t>=1.65) p.vy=-470+940*lunarEase((t-1.65)/.96);
    p.x=p.renderX=x-11; p.y=p.renderY=y-13;
    p.onGround=false; p.thrustSpool=f.power; p.thrusting=f.power>.14;
    p.bodyTiltRender=f.tilt*(1-lunarEase(m.depart/.38))+.46*rise*(1-steer)+
      f.angle*.68*steer*(1-lunarEase((t-3.87)/.68));
    // No lag on a fast bend in a tunnel. Preserve the incoming camera
    // offsets and let them decay smoothly once the engines light.
    var lock=1-lunarEase(m.depart/.47);
    m.camX=x+(f.initialX-f.path[0].x)*lock;
    m.camY=y+13+(f.initialY-f.path[0].y-13)*lock;
  }
