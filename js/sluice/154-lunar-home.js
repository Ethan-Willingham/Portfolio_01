  // The tracking shot is shared by the orbital and valley passes. The
  // second camera is in world units. It converges on updateCamera's home
  // framing before the player regains control.
  function lunarHomeCamera(m,f) {
    var t=f.t,w=viewW,h=viewH;
    var scale=Math.min(worldScale,Math.max(1.15,(h-68)/176));
    var alt=LUNAR_SURFACE*TILE-m.camY;
    var focus=(h-66)*(.636-.13*lunarEase(-alt/195));
    var climb=lunarEase(Math.max(0,t)/1.24);
    var arc=lunarEase((t-1.3)/1.96);
    var track=lunarEase((t-3.2)/2.46);
    var approach=Math.min(3.65,Math.max(1.38,h/217));
    var z=scale+(approach-scale)*lunarEase((t-.28)/2.18);
    var settle=lunarEase((t-3.43)/1.29);
    f.zoom=f.quiet?worldScale:z+(worldScale-z)*settle;
    f.sx=w*(.5-.13*climb+.16*arc-.03*track);
    f.sy=(focus-13*scale)*(1-climb)+h*(.32*climb+.086*arc+.144*track);
  }

  function lunarHeatTrail(f) {
    if (f.heat<=0) return;
    ctx.save();ctx.rotate(f.angle);
    drawLunarPlasma(f.t,f.heat,window.SluiceOptions && window.SluiceOptions.lowFlash);
    ctx.restore();
  }

  function drawLunarLaunch(m,dt,f) {
    var t=f.t,w=viewW,h=viewH,p=m.rig;
    var ctxBefore=ctx;
    ctx=uiTopEnsure()||ctx;
    ctx.save();
    try {
      ctx.setTransform(dpr,0,0,dpr,0,0);
      ctx.fillStyle='#050817';ctx.fillRect(0,0,w+1,h+1);
      ctx.imageSmoothingEnabled=false;
      if (f.quiet) {
        drawLunarSurface(dt);
        return;
      }
      lunarReturnSky(m,f);
      // Pull the foreground away faster than the distant ridges. At
      // launch the live terrain, lighting and any bore marks stay visible.
      var left=m.camX-f.sx/f.zoom,top=m.camY-13-f.sy/f.zoom;
      var right=left+w/f.zoom,bottom=top+h/f.zoom;
      ctx.save();
      try {
        ctx.scale(f.zoom,f.zoom);ctx.translate(-left,-top);
        if (bottom>0) {
          lunarTerrain(left,right,top,bottom);
          lunarDrawBores(left,right,top,bottom);
          if (f.grounded && f.delay===0)
            drawLunarWash(f.path[0].x,f.path[0].y+13,t-.2,f.zoom);
        }
      } finally { ctx.restore(); }
      ctx.save();
      ctx.translate(f.sx,f.sy);ctx.scale(f.zoom,f.zoom);
      lunarHeatTrail(f);
      ctx.translate(-p.x-11,-p.y-13);
      var old=player,intensity=rocketIntensity;
      try {
        player=p;rocketIntensity=f.power;
        playerFxTick();updateDrillAnim(dt);
        if (f.power>0) drawRigBurn(p,m.skyTime+m.t,f.power,false,lunarEase((t-.17)/.36),54);
        drawPlayer();
      } finally { player=old;rocketIntensity=intensity;ctx.restore(); }
      lunarAirRush(f);
    } finally { ctx.restore();ctx=ctxBefore; }
  }

  function drawLunarBrake(f) {
    if (f.quiet) return;
    ctx.save();
    ctx.translate(player.x+11,player.y+13);
    ctx.scale(f.zoom/worldScale,f.zoom/worldScale);
    lunarHeatTrail(f);
    ctx.restore();
    if (f.t<3.9) return;
    if (!PERF_DISABLE_ROCKET && rocketTune.wash_enabled) drawRocketWash();
    drawRigBurn(player,f.t,f.power,false,0,Math.max(.01,f.height+1));
  }

  function drawLunarReturningCab(f) {
    ctx.save();
    var x=player.x+11,y=player.y+13;
    ctx.translate(x,y);ctx.scale(f.zoom/worldScale,f.zoom/worldScale);ctx.translate(-x,-y);
    drawPlayer();
    ctx.restore();
  }

  // Render the real town, weather, landing shadow, suspension and exhaust.
  // Keep the simulation parked on its intact foundation between frames:
  // a save made during the burn must never restore at hypersonic speed.
  function drawLunarDescent(m,dt,f) {
    var h=f.height, p=player, old=ctx;
    var dir=p.dir, spool=p.thrustSpool, thrust=p.thrusting, pose=p.bodyTiltRender;
    var last=p.lastMoveU,force=p.jetForce;
    try {
      var bank=lunarEase(h/430);
      p.x=p.renderX=f.homeX-.41*h*bank;
      p.y=p.renderY=f.homeY-h;
      p.dir=m.rig.dir;
      p.vy=f.speed;p.vx=.41*f.speed*(bank+6*Math.pow(h/430,2)*Math.max(0,1-h/430));
      p.bodyTiltRender=f.quiet?0:m.rig.bodyTiltRender-.13*Math.sin(Math.PI*lunarEase((f.t-4.15)/1.48));
      p.onGround=h===0;
      p.thrustSpool=f.power;p.jetForce=900*f.power;
      // Feed the normal dust solver both booster positions. No fuel or
      // damage tick runs during this automatic braking manoeuvre.
      p.thrusting=p.lastMoveU=f.power>.03;
      cam.snap=true;updateCamera();
      if (!f.quiet) {
        var follow=1-lunarEase((f.t-4.78)/1.18);
        cam.x+=(p.x+11-f.sx/worldScale-cam.x)*follow;
        cam.y+=(p.y+13-f.sy/worldScale-cam.y)*follow;
      }
      updateSmoke(dt);
      playerFxTick();
      updateDrillAnim(dt);
      render(f);
      ctx=uiTopEnsure()||old;
      lunarAirRush(f);
    } finally {
      p.x=p.renderX=f.homeX;p.y=p.renderY=f.homeY;
      p.vx=p.vy=0;p.onGround=true;p.dir=dir;
      p.thrustSpool=spool;p.thrusting=thrust;p.lastMoveU=last;
      p.bodyTiltRender=pose;p.jetForce=force;
      ctx=old;
    }
  }

  function drawLunarReturn(m,dt) {
    var f=m.flight;
    lunarHomeCamera(m,f);
    if (f.t<LUNAR_AIR) drawLunarLaunch(m,dt,f);
    else drawLunarDescent(m,dt,f);
    if (f.quiet) {
      var g=uiTopEnsure()||ctx;
      g.save();g.setTransform(dpr,0,0,dpr,0,0);
      g.globalAlpha=1-lunarEase(Math.abs(f.t-LUNAR_AIR)/2.84);
      g.fillStyle='#060d20';g.fillRect(0,0,viewW+1,viewH+1);
      g.restore();
    }
  }
