  // The unpowered acceleration here is one sixth of the stock rig's.
  // Directional cutting, including the roof, is available to every visitor.
  function lunarSolid(x,y) {
    var l=Math.floor((x+.001)/TILE), r=Math.floor((x+PLAYER_W-.001)/TILE);
    var a=Math.floor((y+.001)/TILE), b=Math.floor((y+PLAYER_H-.001)/TILE);
    return lunarAt(l,a)||lunarAt(r,a)||lunarAt(l,b)||lunarAt(r,b);
  }
  function lunarChips(x,y,color,n,speed) {
    var m=lunar;
    for (var i=0;i<n && m.dust.length<170;i++) {
      var angle=(i+Math.random())/n*Math.PI, v=speed*(.3+.7*Math.random());
      m.dust.push({x:x,y:y,vx:v*Math.cos(angle),vy:-v*Math.sin(angle),life:.35+Math.random()*.65,
        size:1+Math.random()*2, color:i%4===0?'#fdf3d1':color});
    }
  }
  function lunarNotice(s) { lunar.notice=s; lunar.noticeTime=4.8; }
  function lunarFracture(d) {
    var m=lunar,x=(d.c+.5)*TILE,y=(d.r+.5)*TILE;
    var pod=lunarRemove(m,d.r*LUNAR_COLS+lunarCol(d.c));
    lunarChips(x,y,LUNAR_COLORS[d.k],d.k>=3?25:13,70);
    var lens=d.k>=3 && m.samples[d.k]===5;
    if (lens && !pod) {
      lunarNotice(lunarPrism()?'The sky projector is on. Fly up to see it!':LUNAR_ORES[d.k]+' lens lit. Five of each to light the sky.');
      sfxPlay('ui-confirm');
    }
    if (pod) {
      m.cheer=m.crew.length===3 ? 8 : 2;
      m.sinceSave=12;
      var status=m.crew.length===3?'All three aboard!':m.crew.length+' of 3 aboard.';
      if (lens && lunarPrism()) status+=' Fly up to see the lights!';
      else if (m.crew.length===3 && !lunarPrism()) status+=' Tracking lens minerals.';
      else if (lens) status+=' '+LUNAR_ORES[d.k]+' lens lit.';
      lunarNotice(pod.name+' is free! '+status);
      sfxPlay('ui-confirm');
    } else if (d.k>=3) {
      var repeat=m.pickup && m.pickup.k===d.k;
      m.pickup={k:d.k, count:repeat?m.pickup.count+1:1, left:1.65};
      sfxPlay('ore-pickup',{gain:.6,rate:.9+.08*(d.k-3),delay:.075});
    }
    m.dirty=true;
    m.dig=null;
    var ds=drillSfx();
    if (ds) ds.breakHit(LUNAR_SFX[d.k]);
  }
  // Use the face actually blocking motion, including the narrower contact
  // when a tread straddles a shaft. Never take a diagonal or a remote cell.
  function lunarBite(p,sx,sy,dt) {
    var m=lunar;
    var c=Math.floor((p.x+(sx>0 ? PLAYER_W+.1 : sx<0 ? -.1 : PLAYER_W/2))/TILE);
    var r=Math.floor((p.y+(sy>0 ? PLAYER_H+.1 : sy<0 ? -.1 : PLAYER_H/2))/TILE);
    if (!lunarAt(c,r)) {
      if (sy) c=Math.floor((p.x+.01)/TILE)===c ? Math.floor((p.x+PLAYER_W-.01)/TILE) : Math.floor((p.x+.01)/TILE);
      else r=Math.floor((p.y+.01)/TILE)===r ? Math.floor((p.y+PLAYER_H-.01)/TILE) : Math.floor((p.y+.01)/TILE);
    }
    var k=lunarAt(c,r);
    if (!k || k===6) {
      if (k===6 && m.noticeTime<=0) {
        lunarNotice(r>=LUNAR_FLOOR?'Solid iron. Try cutting sideways.':'Lander footing. Dig beside the legs.');
        var ds=drillSfx(); if (ds) ds.bounce();
      }
      m.dig=null;
      return;
    }
    var dir=sy>0?'d':sy<0?'u':sx>0?'r':'l';
    var d=m.dig;
    if (!d || d.c!==c || d.r!==r || d.dirVec!==dir) {
      var idx=r*LUNAR_COLS+lunarCol(c), bore=m.bores[idx];
      d=m.dig={c:c,r:r,k:k,idx:idx,dirVec:dir,progress:bore?bore.progress:0,reseating:!!bore};
    }
    // Centre the treads in a new shaft without crossing a solid corner.
    var ax=sy?(c+.5)*TILE-PLAYER_W/2:p.x;
    var ay=sx?(r+1)*TILE-PLAYER_H:p.y;
    if (!lunarSolid(ax,ay)) {
      if (sy) {
        if (d.toX==null) { d.wide=Math.abs(p.x-ax)>5; d.fromX=p.x; }
        d.toX=ax;
      }
      var f=Math.min(1,dt*20);
      p.x+=(ax-p.x)*f; p.y+=(ay-p.y)*f;
      if (d.wide) d.align=Math.min(1,1.12*(p.x-d.fromX)/(ax-d.fromX));
    }
    p.vx=p.vy=0;
    var seconds=k===1? 0.23:k===2? 0.37:.44;
    // Lunar materials have their own base times, but fitting a head buys
    // the same speed multiplier on either body.
    d.seconds=seconds/drillModel(upgrades.drillLevel).speed;
    // On return the bit must first reach the bottom of the existing cut.
    if (d.reseating || (d.wide && d.align<.55)) return;
    d.progress+=dt/d.seconds;
    if (d.progress>=1) {
      lunarFracture(d);
      p.vy=sy*93; p.vx=sx*101;
      // Keep the drill moving through the block it just cut in a solid seam.
      p.cutEndY=sy>0 && lunarAt(c,r+1) ? p.y+TILE : null;
    }
  }
  function lunarDown() { return keys.ArrowDown || keys.s || keys.S || dpad.down; }
  function lunarAxis() {
    var left=keys.ArrowLeft||keys.a||keys.A||dpad.left;
    var right=keys.ArrowRight||keys.d||keys.D||dpad.right;
    return (right?1:0)-(left?1:0);
  }

  // Choose a basin while the ground is out of view. After the flyby
  // the same controls trim the landing by up to six columns. Finish
  // aligning above the highest rim before the vertical braking burn.
  function lunarGuide(m,dt) {
    var e=m.entry,axis=lunarAxis();
    lunarSteer(axis,dt);
    if (axis) m.rig.dir=axis;
    if (e.elapsed<1.5) {
      e.site=lunarDestination();
      e.bearing=lunarCourse;
    }
    if (e.elapsed<2.25 && (!e.quiet || e.elapsed<1.5)) {
      var trim=Math.round(3*(lunarCourse-e.bearing));
      var col=lunarLandingColumn(e.site+trim);
      e.pad=(col+.5)*TILE-PLAYER_W/2;
      e.floor=m.top[col]*TILE-PLAYER_H;
      if (e.elapsed<1.5) {
        e.pathX=e.pad;
        e.pathFloor=e.floor;
      }
    }
    var follow=1-Math.exp(-dt*9);
    e.pathX+=(e.pad-e.pathX)*follow;
    e.pathFloor+=(e.floor-e.pathFloor)*follow;
  }

  // The last part of the approach follows a braking arc. World coordinates
  // agree with the final tracking shot, including on a later visit when the
  // original site has become a borehole.
  var LUNAR_LAND_TIME=3.55;
  function lunarSetApproach(m,t) {
    var e=m.entry,p=m.rig;
    var r=m.intro=Math.max(0,LUNAR_LAND_TIME-t);
    e.elapsed=t;
    // Round off the top of the descent. At both joins the speed is
    // the derivative of lift, so the suspension loads progressively.
    var blend=Math.max(0,Math.min(1,(2.15-r)/.8));
    var flight=r<=1.35?r:1.75-.4*blend*blend;
    var lift=e.quiet?14*lunarEase(r/LUNAR_LAND_TIME):flight*(22+184*flight);
    var aligned=e.quiet?1:lunarEase((t-2.25)/.53);
    var ground=LUNAR_SURFACE*TILE-PLAYER_H;
    var glide=e.quiet?0:lift*.39*lunarEase((lift-72)/248);
    p.x=p.renderX=e.pathX+(e.pad-e.pathX)*aligned-e.dir*glide;
    var floor=e.pathFloor+(e.floor-e.pathFloor)*aligned;
    p.y=p.renderY=ground+(floor-ground)*(e.quiet?1:lunarEase((t-1.5)/1.28))-lift;
    p.vy=e.quiet || !r?0:(22+368*flight)*blend+(e.vy||0)*(1-lunarEase(t/.76));
    p.vx=p.vy*.39*e.dir;
    var past=lunarEase((t-1.55)/1.23);
    var lean=lunarBank*lunarEase(t/.22)*lunarEase(r/.65);
    var arc=e.dir*(.32*Math.sin(Math.min(1,t/2)*Math.PI)-.20*Math.sin(past*Math.PI));
    p.bodyTiltRender=e.quiet?0:(e.tilt*(1-lunarEase(t/.5))+arc)*(1-Math.abs(lean))+.43*lean;
    var release=lunarEase((t-.38)/.72);
    var brake=lunarEase((t-1.99)/.78);
    var launch=.93*(1-(1-e.spool)*(1-lunarEase(t/.21)));
    p.thrustSpool=Math.max((1-release)*launch,brake*(.62+.38*lunarEase(r/.44))*lunarEase(r/.12));
    p.thrusting=p.thrustSpool>.18;
    p.onGround=r===0;
    m.camX=p.x+11; m.camY=p.y+PLAYER_H;
  }
  function lunarDrive(dt) {
    var m=lunar,p=m.rig;
    var powered=player.fuel>0;
    var down=powered && lunarDown();
    var steer=powered?lunarAxis():0;
    if (!lunarLift()) m.thrustLock=false;
    var up=powered && lunarLift() && !m.thrustLock;
    if (up) down=false;
    if (steer && !(m.dig && m.dig.dirVec==='d' && down && p.onGround)) p.dir=steer;
    var prev=p.onGround;
    var vx=steer*(prev?165:202);
    var dv=(steer?(prev?900:580):(prev?1180:170))*dt;
    p.vx+=Math.max(-dv,Math.min(dv,vx-p.vx));
    // Keep Down for drilling on every rig. Only fitted jets can reverse
    // a climb or add downward thrust near the surface.
    var thrustDown=down && upgrades.diveLevel===1;
    var diving=thrustDown && !prev && !m.dig && (p.diving || !lunarSolid(p.x,p.y+TILE));
    if (down && (!steer || prev)) p.vx=0;
    if (diving && !p.diving) p.vy=Math.max(76,p.vy+84);
    p.diving=diving;
    p.divePower+=((diving?1:0)-p.divePower)*(1-Math.exp(-dt*26));
    if (up && !p.lifting && p.vy>=0) p.vy=Math.min(-49,p.vy-65);
    p.lifting=up;
    var limit=diving?490:Math.max(265,p.vy-690*dt);
    var feed=down && p.cutEndY!=null && p.y<p.cutEndY;
    var drive=diving?1620:(thrustDown || feed)?360:0;
    p.vy=Math.max(-228,Math.min(limit,p.vy+dt*(760/6-(up?555:0)+drive)));
    var hitX=0,hitY=0;
    var nx=p.x+p.vx*dt,ny=p.y+p.vy*dt;
    if (p.vx && lunarSolid(nx,p.y)) {
      hitX=p.vx>0?1:-1;
      nx=hitX>0?Math.floor((nx+PLAYER_W)/TILE)*TILE-PLAYER_W:Math.ceil(nx/TILE)*TILE;
      p.vx=0;
    }
    p.x=nx;
    if (p.vy && lunarSolid(p.x,ny)) {
      hitY=p.vy>0?1:-1;
      ny=hitY>0?Math.floor((ny+PLAYER_H)/TILE)*TILE-PLAYER_H:Math.ceil(ny/TILE)*TILE;
      if (hitY>0 && !prev && p.vy>78) {
        p.fx.landN++; p.fx.landVy=p.vy;
        lunarChips(p.x+11,ny+PLAYER_H-2,'#c9d1df',15,Math.min(91,p.vy*.44));
        sfxPlay('land-soft',{gain:.42});
      }
      p.vy=0;
    }
    p.y=ny;
    p.onGround=hitY===1;
    if (!feed || p.onGround) p.cutEndY=null;
    if (p.onGround || up) { p.diving=false; p.divePower=0; }
    var cuts=m.total;
    if (down && p.onGround) lunarBite(p,0,1,dt);
    else if (up && hitY<0 && !steer) lunarBite(p,0,-1,dt);
    else if (hitX && steer===hitX && !up) lunarBite(p,steer,0,dt);
    else m.dig=null;
    p.thrusting=!!(up && !m.dig);
    p.thrustSpool=diving?0:p.thrustSpool+((p.thrusting?1:0)-p.thrustSpool)*(1-Math.exp(-dt*18));
    // Charge the saved tank once per step, including the bite that clears
    // m.dig. A free fall, the automatic landing and the ride home cost nothing.
    if (powered && !devMode) {
      var rate=0;
      if (m.dig || m.total!==cuts) rate=(FUEL_DRAIN+DRILL_FUEL)*drillModel(upgrades.drillLevel).fuel;
      else if (up || (thrustDown && !p.onGround)) rate=FUEL_DRAIN+DRILL_FUEL*.5;
      else if (steer || feed) rate=FUEL_DRAIN;
      if (rate) {
        player.fuel=Math.max(0,player.fuel-rate*dt);
        m.dirty=true;
      }
    }
    p.bodyTiltRender+=((p.onGround||m.dig?0:p.vx*.0014)-p.bodyTiltRender)*(1-Math.exp(-dt*9));
    if (p.onGround && Math.abs(p.vx)>50 && Math.random()<dt*17)
      lunarChips(p.x+11-p.dir*9,p.y+PLAYER_H-1,'#aebdd5',2,32);
    p.renderX=p.x; p.renderY=p.y;
    // A sustained escape burn is the scenic way back. Short hops are safe.
    if (p.y+PLAYER_H<(LUNAR_SURFACE-24)*TILE && up) lunarRequestReturn();
  }
  function lunarAudio(dt) {
    var m=lunar, p=m.rig, ds=drillSfx();
    if (!window.SluiceAudio) return;
    SluiceAudio.listen('moon', !!m.dig, false);
    if (SluiceAudio.musicMode() !== 'travel') {
      SluiceAudio.setMusic('travel'); SluiceAudio.setDepth(0); SluiceAudio.fall(false);
    }
    SluiceAudio.sfx.ambience.setZone('moon');
    if (SluiceAudio.flight) SluiceAudio.flight({spool:m.depart?Math.max(m.flight.power,m.flight.heat*.6):Math.max(p.thrustSpool,p.divePower),fx:p.fx,dt:dt});
    if (m.depart && !m.flight.quiet) {
      var t=m.flight.t;
      var air=lunarEase((t-2.02)/1.13)*(1-lunarEase((t-3.71)/1.65));
      if (air>.001) sfxLoop('air-hose',{gain:.75*air,pitch:.71+.61*air,filter:800+3600*air,ramp:.065});
    }
    if (ds && m.dig) {
      ds.start(LUNAR_SFX[m.dig.k], drillModel(upgrades.drillLevel).wheel ? 'wheel' : 'drum');
      if (!m.sounding) ds.setSpeed(Math.sqrt(drillModel(upgrades.drillLevel).speed / DRILL_SPEED[DRILL_SPEED.length-1]));
      var cut = drillAnim.stroke;
      var seated = !m.dig.reseating && !(m.dig.wide && m.dig.align < .55);
      ds.setProgress(m.dig.progress, 0, seated && cut && cut.drill === m.dig ? cut.bite : 0);
      m.sounding=true;
    } else if (ds && m.sounding) { ds.stop(); m.sounding=false; }
    if (!m.depart && !m.dig && p.onGround && Math.abs(p.vx)>30)
      sfxLoop('rig-drive',{gain:.37,pitch:.69+.24*Math.min(1,Math.abs(p.vx)/180),filter:880});
    else sfxStopLoop('rig-drive',75);
  }
  function lunarTick(dt) {
    var m=lunar,p=m.rig;
    lightingTick(dt,m);
    m.t+=dt; m.sinceSave+=dt; m.noticeTime-=dt; m.cheer=Math.max(0,m.cheer-dt);
    if (m.intro>0) {
      if (!lunarLift()) m.thrustLock=false;
      // Holding Down shortens the automatic burn on repeat visits.
      var rate=m.entry.quiet?3.2:lunarDown()?1.85:m.trips>1?1.32:1;
      lunarGuide(m,dt*rate);
      lunarSetApproach(m,Math.min(LUNAR_LAND_TIME,m.entry.elapsed+dt*rate));
      if (!m.intro) {
        m.skyTime=m.entry.skyTime+LUNAR_LAND_TIME-m.t;
        if (m.entry.pad!==m.entry.firstPad) m.dirty=!saveNow('moon course');
        p.fx.landN++; p.fx.landVy=165;
        sfxPlay('land-soft',{gain:.64,pitch:.86});
      }
      try { lunarAudio(dt); } catch (_) {}
      return;
    }
    if (m.entry) {
      m.entry.elapsed+=dt;
      if (m.entry.elapsed>LUNAR_LAND_TIME+1.62) m.entry=null;
    }
    if (m.depart) {
      lunarReturnStep(m,dt);
      if (lunarActive) { try { lunarAudio(dt); } catch (_) {} }
      return;
    }
    var steps=Math.ceil(dt*100);
    for (var j=0;j<steps && !m.depart;j++) lunarDrive(dt/steps);
    stepLunarWash(p,dt);
    // Allow the warning to read before recall. The regular route works
    // underground and on a dry save, without opening a reserve tank.
    if (!m.depart && player.fuel<=0) {
      m.hidden=false;
      m.emptyTime+=dt;
      if (m.emptyTime>=2.5) lunarRequestReturn();
    } else m.emptyTime=0;
    var f=1-Math.exp(-dt*10);
    m.camX+=(p.x+11+p.vx*.12-m.camX)*f;
    m.camY+=(p.y+PLAYER_H-m.camY)*f;
    for (var i=m.dust.length-1;i>=0;i--) {
      var b=m.dust[i];
      b.life-=dt; b.vy+=127*dt; b.x+=b.vx*dt; b.y+=b.vy*dt;
      if (b.life<=0 || (b.vy>0 && lunarAt(Math.floor(b.x/TILE),Math.floor(b.y/TILE)))) m.dust.splice(i,1);
    }
    if (m.pickup && (m.pickup.left-=dt)<=0) m.pickup=null;
    for (i=0;i<m.crew.length;i++) {
      var friend=m.friends[i];
      if (!friend) friend=m.friends[i]={x:p.x+11,y:p.y};
      // Queue vertically in a shaft and trail horizontally in a gallery.
      var a=m.t*2.3+i*2.1, k=1-Math.exp(-dt*11);
      var tx=p.x+11-p.dir*(20+14*i)+Math.cos(a)*3, ty=p.y+5+Math.sin(a)*4;
      if (lunarAt(Math.floor(tx/TILE),Math.floor(ty/TILE))) {
        tx=p.x+11+Math.cos(a)*7; ty=p.y-6-13*i+Math.sin(a)*3;
        if (lunarAt(Math.floor(tx/TILE),Math.floor(ty/TILE))) ty=p.y+3;
      }
      friend.x+=(tx-friend.x)*k;
      friend.y+=(ty-friend.y)*k;
    }
    if (m.dirty && m.sinceSave>12) {
      m.dirty=!saveNow('lunar trip'); m.sinceSave=0;
    }
    try { lunarAudio(dt); } catch (e) { /* Audio can be unavailable during a device switch. */ }
  }
