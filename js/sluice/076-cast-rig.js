  /* ---- Rig crucible ----
     A batch uses plain cargo or the boiler's saved reserves. No change to
     automatic ore sales. Track enthalpy through the latent plateau at 1538 C.
     The ladle has a small firebox. A cold heel can be remelted with coal. */
  var CAST_BATCH=600, CAST_BURN=45, CAST_HOT=1720;
  var CAST_READY=(CAST_MELT_FREEZE-CAST_MELT_ROOM+CAST_MELT_LATENT)/(CAST_HOT-CAST_MELT_ROOM+CAST_MELT_LATENT);
  var castRig={}, castSteamCloud=null;
  function castRigReset() {
    castRig={armed:false,mode:'iron',type:4,charge:0,heat:0,burn:0,scrap:0,
      pouring:false,aim:null,pointer:null,carry:0,blocked:0,leak:0,steam:0,
      survey:null,check:0,tip:'',timer:0,hotHull:0,practice:false,side:1};
    castSteamCloud=null;
  }
  function castTemperature() {
    var h=castRig.heat*(CAST_HOT-CAST_MELT_ROOM+CAST_MELT_LATENT)+CAST_MELT_ROOM;
    return Math.round(Math.min(h,Math.max(CAST_MELT_FREEZE,h-CAST_MELT_LATENT)));
  }
  function castRelease(id) {
    if (id!==undefined && id!==castRig.pointer) return;
    castRig.pointer=null; castRig.carry=0; castRig.pouring=false; castRig.blocked=0;
  }
  function castStow() {
    castRelease(); castRig.armed=false; castRig.aim=null; castRig.survey=null;
  }
  function castTip(text,sec) {
    castRig.tip=text; castRig.timer=sec||3;
  }
  function castAction(action) {
    var t=castRig;
    if (!siphonAvailable() || p3Pane || bathFading || lunarActive || siphon.dump) return;
    if (action==='cast') {
      if (t.armed) { castStow(); return; }
      if (!upgrades.scoopLevel) {showMsg('The Scoop includes a crucible. '+siphonShopHint());return;}
      siphonMount('suck'); siphon.equipped=false;
      p4Fan.touchArmed=false; p4Fan.pointer=null; p4Fan.power=0;
      t.armed=true; t.side=player.dir; t.mode='iron'; t.check=0; t.timer=0;
      sfxPlay('metal-latch',{gain:.31,rate:.91});
      return;
    }
    if (!t.armed) return;
    castRelease(); t.timer=0;
    if (action==='recover') {
      t.mode=t.mode==='recover'?'iron':'recover';
    } else if (action==='decant') {
      var selected=siphon.selected;
      if (t.mode==='mineral') {
        if (siphon.tank[7-t.type]) t.type=7-t.type;
        else t.mode='iron';
      } else {
        if (!siphon.tank[3] && !siphon.tank[4]) return castTip('Scoop up Nectar or Lumen first.');
        t.mode='mineral'; t.type=siphon.tank[3]?3:4;
        if (castNeedsBasin(selected) && siphon.tank[selected]) t.type=selected;
      }
    } else if (action==='smelt') {
      if (t.mode!=='iron') { t.mode='iron';return; }
      if (t.charge && (t.burn>0 || t.heat>=CAST_READY)) return;
      var iron=!t.charge && !t.scrap;
      if (iron && !forgeCount('iron')) return castTip('Mine ordinary iron at 22 to 158 m.');
      if (!forgeCount('coal')) return castTip('Mine coal at 2 to 70 m or restock at Baths.');
      if (iron) forgeTake('iron',1);
      forgeTake('coal',1);
      if (!t.charge) {
        t.charge=iron ? CAST_BATCH : Math.min(CAST_BATCH,t.scrap);
        if (!iron) t.scrap-=t.charge;
        t.heat=0;
      }
      t.burn=CAST_BURN;
      sfxPlay('hearth-coal',{gain:.44});
      sfxPlay('hearth-flint',{gain:.27,rate:.92});
      saveNow('cast-iron');
      return;
    }
    sfxPlay('metal-latch',{gain:.24});
  }
  function castAim(x,y) {castRig.aim={x:x,y:y};}
  function castNozzle() {
    var t=castRig, cx=player.x+PLAYER_W*.5, cy=player.y+PLAYER_H*.5;
    var x=t.aim ? t.aim.x/worldScale+cam.x-cx : player.dir*85;
    var y=t.aim ? t.aim.y/worldScale+cam.y-cy : 65;
    var speed=t.mode==='mineral'?170:290;
    // Low ballistic arc to the pointer, accounting for the 18 px arm.
    // Aiming past the reachable range gives the longest throw.
    var g=t.mode==='mineral'?LIQUID_GRAVITY:GRAVITY;
    var sign=x<0?-1:1, angle=Math.atan2(y,Math.abs(x)), v2=speed*speed;
    if(t.mode!=='recover' && Math.hypot(x,y)>20) for (var i=0;i<3;i++) {
      var dx=Math.max(.001,Math.abs(x)-Math.cos(angle)*18), dy=y-Math.sin(angle)*18;
      angle=Math.atan2(2*dy*v2-g*dx*dx,dx*(v2+Math.sqrt(Math.max(0,v2*v2+g*(2*dy*v2-g*dx*dx)))));
    }
    var ax=Math.cos(angle)*sign,ay=Math.sin(angle);
    return {x:cx+ax*18,y:cy+ay*18,dx:ax,dy:ay,vx:ax*speed+player.vx*.55,vy:ay*speed+player.vy*.55};
  }
  function castMagnet() {
    var a=castNozzle(), x=player.x+PLAYER_W*.5, y=player.y+PLAYER_H*.5;
    var d=castRig.aim ? Math.hypot(castRig.aim.x/worldScale+cam.x-x,castRig.aim.y/worldScale+cam.y-y) : 70;
    for(var i=0;i<Math.min(156,d);i++){
      if (liquidWorldSolidAt(x+a.dx,y+a.dy,true)) break;
      x+=a.dx;y+=a.dy;
    }
    return {x:x,y:y};
  }
  function castSpoutClear(a) {
    // Sample the whole arm through narrow bores. Never fire from the far
    // side of a rock sliver or through an existing steel lining.
    for (var i=0;i<18;i+=.75) if (liquidWorldSolidAt(a.x-i*a.dx,a.y-i*a.dy)) return false;
    return true;
  }
  function castFlow(dt) {
    var t=castRig, iron=t.mode==='iron', recover=t.mode==='recover';
    t.pouring=false;
    if (!t.armed || t.pointer===null) return;
    if (iron && (!t.charge || t.heat<CAST_READY)) {
      if (!t.charge) castTip('Smelt a batch before pouring.',1.5);
      return;
    }
    var rate=iron?240:recover?360:1380, sent=0;
    t.carry+=dt*rate;
    var want=Math.floor(t.carry);
    t.carry-=want;
    if (!want) return;
    var a=castNozzle();
    if (recover) {
      var p=castMagnet();
      sent=castMeltTake(p.x,p.y,14,Math.min(want,CAST_MELT_MAX-t.scrap));
      if (sent) {
        t.scrap+=sent;
        liquidToolWake(p.x,p.y,64);
        if (t.clank<=0 || !t.clank) {sfxPlay('hearth-rake',{gain:.27,rate:1.17});t.clank=.38;}
      }
    } else if (castSpoutClear(a)) {
      if (iron) {
        sent=castMeltPour(a.x,a.y,a.vx,a.vy,Math.min(want,t.charge),castTemperature());
        t.charge-=sent;
        if (!t.charge) { t.burn=0; castRelease(); t.check=0; }
      } else {
        var type=t.type;
        sent=liquidToolEmit(type,Math.min(want,siphon.tank[type]),a.x,a.y,a.vx,a.vy,true);
        siphon.tank[type]-=sent; siphon.flow=sent;
        if (!siphon.tank[type]) {
          if (siphon.selected===type) siphonCycle();
          castRelease();
        }
      }
      // Recoil is proportional to the momentum that left the gate.
      if (sent) {
        var impulse=sent*(iron ? .00031 : .000036);
        player.vx-=a.vx*impulse;player.vy-=a.vy*impulse;
      }
    }
    t.pouring=sent>0;
    t.blocked=sent?0:t.blocked+dt;
  }
  function castMeltSteam(x,y,n) {
    if (x<cam.x || x>cam.x+screenW || y<cam.y || y>cam.y+screenH || bathMode) return;
    castRig.steam=.32;
    if (!castSteamCloud) castSteamCloud={x:x,y:y,n:0};
    var c=castSteamCloud;
    c.x+=(x-c.x)*n/(c.n+n); c.y+=(y-c.y)*n/(c.n+n); c.n+=n;
  }
  function castSteamTick() {
    var c=castSteamCloud; castSteamCloud=null;
    if (!c || !smokeFluidActive || !smokeDriver || !smokeTune.enabled) return;
    var uv=smokeFluidWorldToUV(c.x,c.y-3);
    if (!uv.inView) return;
    var v=Math.min(.55,.07*Math.sqrt(c.n));
    smokeMarkActive();
    smokeDriver.splat(uv.uvX,uv.uvY,0,.6+v,{r:v*.8,g:v*.9,b:v},smokeClassicRadius(.012+.02*v));
  }
  function castTouchHeat(dt) {
    var t=castRig, heat=(t.contact||0)*4;
    t.contact=0;
    if (upgrades.shieldLevel>=2 || bathMode || !castMelt.active.length) return;
    for (var i=0;i<castMelt.active.length;i++) {
      var p=castMelt.active[i];
      if (p.temp<600 || p.x<player.x-1 || p.x>player.x+PLAYER_W+1 ||
          p.y<player.y-1 || p.y>player.y+PLAYER_H+2) continue;
      heat+=Math.max(0,p.temp-600)/1100;
    }
    if (heat<=0) return;
    t.hotHull=1.6;
    player.hull-=dt*Math.min(18,heat*.85)*(upgrades.shieldLevel?.4:1);
    if (player.hull<=0) endGame({type:'burned',heat:Math.round(32+1.8*CAST_MELT_FREEZE)});
  }
  function castTick(dt) {
    var t=castRig;
    if (t.armed && (!upgrades.scoopLevel || !siphonAvailable() || lunarActive || bathFading || siphonMounted() || p3Jet.armed)) castStow();
    if (t.charge && t.burn>0) {
      var old=t.heat;
      t.burn=Math.max(0,t.burn-dt);t.heat=Math.min(1,t.heat+dt*.36);
      if (old<CAST_READY && t.heat>=CAST_READY) sfxPlay('metal-latch',{gain:.3,rate:1.14});
    } else if (t.heat>0) t.heat=Math.max(0,t.heat-dt*(t.charge?.011:.28));
    t.timer-=dt;t.leak-=dt;t.steam-=dt;t.hotHull-=dt;t.clank=(t.clank||0)-dt;
    // Feed the stream at its own integration cadence. On a long frame a
    // single fresh packet would jump ahead and leave a dry gap at the gate.
    var n=t.armed && t.mode==='iron' && t.pointer!==null ? Math.max(1,Math.ceil(dt/CAST_MELT_DT-1e-6)) : 1;
    var flow=false;
    for (var sub=0;sub<n;sub++) {
      castFlow(dt/n);
      flow=flow||t.pouring;
      if (castMelt.particles.length) castMeltStep(dt/n);
    }
    t.pouring=flow;
    if (castMelt.particles.length || castTiles.size || castSparks.length) {
      castRebuildTiles(); castArtStep(dt);
      castTouchHeat(dt); castSteamTick();
    }
    carryTick(dt);
    if (castActive) castSeep(dt);
    if (t.armed && (t.check-=dt)<=0) {t.check=.24;castMeasure();}
    if (t.steam>0 || t.hotHull>1 || (t.pouring && t.mode==='iron')) {
      sfxLoop('lava-sizzle',{gain:t.steam>0?.36:.19,pitch:t.steam>0?1.25:.83,ramp:.055});
    }
    if (!bathMode && t.armed && t.burn>0) sfxLoop('hearth-fire',{gain:t.heat<1?.22:.11,pitch:.9+.21*t.heat});
  }
