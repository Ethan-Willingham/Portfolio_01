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
    if (d.k>=3 && m.samples[d.k]===5 && !pod) {
      lunarNotice(lunarPrism()?'The sky projector is on. Fly up to see it!':LUNAR_ORES[d.k]+' lens lit. Five of each to light the sky.');
      sfxPlay('ui-confirm');
    }
    if (pod) {
      m.cheer=m.crew.length===3 ? 8 : 2;
      m.sinceSave=12;
      lunarNotice(m.crew.length===3 ? pod.name+' is free. All three pilots are coming home!' :
        pod.name+' is free!  '+m.crew.length+' of 3 pilots aboard.');
      sfxPlay('ui-confirm');
    } else if (d.k>=3) {
      m.pickups.push({x:x,y:y,t:0,k:d.k});
      sfxPlay('ore-pickup',{gain:.5,pitch:.9+.08*(d.k-3)});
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
      var f=Math.min(1,dt*20);
      p.x+=(ax-p.x)*f; p.y+=(ay-p.y)*f;
    }
    p.vx=p.vy=0;
    var seconds=k===1? 0.23:k===2? 0.37:.44;
    d.seconds=seconds/(1+.105*(upgrades.drillLevel-1));
    // On return the wheel must first reach the bottom of the existing cut.
    if (d.reseating) return;
    d.progress+=dt/d.seconds;
    if (Math.random()<dt*24) lunarChips(p.x+11+sx*12,p.y+13+sy*13,LUNAR_COLORS[k],1,43);
    if (d.progress>=1) {
      lunarFracture(d);
      p.vy=sy*93; p.vx=sx*101;
    }
  }
  function lunarDrive(dt) {
    var m=lunar,p=m.rig;
    var left=keys.ArrowLeft||keys.a||keys.A||dpad.left;
    var right=keys.ArrowRight||keys.d||keys.D||dpad.right;
    var down=keys.ArrowDown||keys.s||keys.S||dpad.down;
    var steer=(right?1:0)-(left?1:0);
    if (!lunarLift()) m.thrustLock=false;
    var up=lunarLift() && !m.thrustLock;
    if (m.intro>0) { up=down=false; steer=0; }
    if (steer) p.dir=steer;
    var prev=p.onGround;
    var vx=steer*(prev?165:202);
    var dv=(steer?(prev?900:580):(prev?1180:170))*dt;
    p.vx+=Math.max(-dv,Math.min(dv,vx-p.vx));
    if (down && !up) p.vx=0;
    if (up && !p.lifting && p.vy>=0) p.vy=Math.min(-49,p.vy-65);
    p.lifting=up;
    p.vy=Math.max(-228,Math.min(265,p.vy+dt*(760/6-(up?555:0)+(down?360:0))));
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
    if (down && p.onGround) lunarBite(p,0,1,dt);
    else if (up && hitY<0 && !steer) lunarBite(p,0,-1,dt);
    else if (hitX && steer===hitX && !up) lunarBite(p,steer,0,dt);
    else m.dig=null;
    p.thrusting=!!(up && !m.dig);
    p.thrustSpool+=((p.thrusting?1:0)-p.thrustSpool)*(1-Math.exp(-dt*18));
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
    if (SluiceAudio.sfx && SluiceAudio.sfx.ambience && SluiceAudio.sfx.ambience.zone())
      SluiceAudio.sfx.ambience.setZone(null);
    if (SluiceAudio.flight) SluiceAudio.flight({spool:m.depart?0:p.thrustSpool,fx:p.fx,dt:dt});
    if (ds && m.dig) {
      ds.start(LUNAR_SFX[m.dig.k]); ds.setProgress(m.dig.progress); m.sounding=true;
    } else if (ds && m.sounding) { ds.stop(); m.sounding=false; }
    if (!m.depart && p.onGround && Math.abs(p.vx)>30) sfxLoop('rig-drive',{gain:.32,pitch:.8});
  }
  function lunarTick(dt) {
    var m=lunar,p=m.rig;
    lightingTick(dt,m);
    m.t+=dt; m.sinceSave+=dt; m.noticeTime-=dt; m.cheer=Math.max(0,m.cheer-dt);
    m.intro=Math.max(0,m.intro-dt);
    if (m.depart) {
      m.depart+=dt;
      if (m.depart>1.65) { lunarHome(); return; }
    } else {
      var steps=Math.ceil(dt*100);
      for (var j=0;j<steps && !m.depart;j++) lunarDrive(dt/steps);
    }
    var f=1-Math.exp(-dt*10);
    m.camX+=(p.x+11+p.vx*.12-m.camX)*f;
    m.camY+=(p.y+PLAYER_H-m.camY)*f;
    for (var i=m.dust.length-1;i>=0;i--) {
      var b=m.dust[i];
      b.life-=dt; b.vy+=127*dt; b.x+=b.vx*dt; b.y+=b.vy*dt;
      if (b.life<=0 || (b.vy>0 && lunarAt(Math.floor(b.x/TILE),Math.floor(b.y/TILE)))) m.dust.splice(i,1);
    }
    for (i=m.pickups.length-1;i>=0;i--) {
      m.pickups[i].t+=dt;
      if (m.pickups[i].t>1.25) m.pickups.splice(i,1);
    }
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
      m.dirty=!saveNow('lunar cut'); m.sinceSave=0;
    }
    try { lunarAudio(dt); } catch (e) { /* Audio can be unavailable during a device switch. */ }
  }
