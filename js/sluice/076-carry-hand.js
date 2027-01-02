  /* Lifting tongs share the mine's pointer coordinates. The grip tracks
     the mouse or one finger, leaving the other thumb free to drive. */
  var carryPicked=null,carryHoverCache=null,carryScan=0;
  function carryCanGrab() {
    return !bathFading && !lunarActive && !p3Pane && !mobileLandscapeBlocked && siphonAvailable() &&
      !siphonMounted() && !p3Jet.armed && !p4Fan.touchArmed && !surfaceSlimeGrip &&
      (!castRig.armed || (castRig.mode==='iron' && !castRig.charge));
  }
  function carryNearest(x,y,radius,visible) {
    var best=null, dist=radius*radius;
    var particles=castMelt.particles;
    for(var i=0;i<particles.length;i++) {
      var p=particles[i];
      if (!p.solid || (p.body && p.body.stowed)) continue;
      var dx=x-p.x,dy=y-p.y,d=dx*dx+dy*dy;
      if(d>=dist || (visible && (p.x<cam.x || p.x>cam.x+screenW || p.y<cam.y || p.y>cam.y+screenH)))continue;
      if (!carryOpen(x,y,p.x,p.y)) continue;
      best=p;dist=d;
    }
    return best;
  }
  function carryFind(x,y,touching) {
    var wx=x/worldScale+cam.x,wy=y/worldScale+cam.y;
    var a=player.x+PLAYER_W*.5-player.dir*10,b=player.y+13;
    if(carryRack && Math.hypot(a-wx,b-wy)<Math.max(9,(touching?22:10)/worldScale))
      return {rack:true,x:a,y:b,parts:carryRack.parts};
    var hit=carryNearest(wx,wy,Math.max(5,(touching?22:10)/worldScale),false);
    if (!hit)return null;
    var group;
    if (hit.body) group={parts:hit.body.parts,body:hit.body,links:hit.body.links};
    else if (carryHoverCache && carryHoverCache.rev===castMelt.revision && carryHoverCache.parts.indexOf(hit)>=0)
      group=carryHoverCache;
    else {
      group=carryCluster(hit,true);
      group.rev=castMelt.revision;carryHoverCache=group;
    }
    return {x:hit.x,y:hit.y,parts:group.parts,p:hit,group:group};
  }
  function carryPoint(x,y,touching) {
    if (carryGhost && carryGhost.id===null && !touching) {
      carryGhost.sx=x;carryGhost.sy=y;carryAimGhost();return true;
    }
    if (!castMelt.particles.length || carryGrip || !carryCanGrab() || isInDpadZone(x,y)) {
      carryHover=null;return false;
    }
    carryHover=carryFind(x,y,touching);
    return !!carryHover;
  }
  function carryCool(parts) {
    for(var i=0;i<parts.length;i++) if (!parts[i].solid || parts[i].temp>=CARRY_COOL)return false;
    return true;
  }
  function carryLift(p,group) {
    if (!p || !p.solid || castMelt.particles.indexOf(p)<0 || (p.body && p.body.stowed))return null;
    if (!group || group.body!==p.body || (!p.body && group.rev!==castMelt.revision)) group=carryCluster(p,true);
    if (!carryCool(group.parts)) { carryNotice('Hot iron. Let the whole piece cool.');return null; }
    var b=p.body || carryMake(group.parts,group.links,0);
    if (b.sleep || !b.lifted) carryFluidLift(b);
    b.lifted=true;
    b.sleep=false;
    carryWake(b.x,b.y,b.radius,b);
    carryHover=carryPending=carryPicked=carryHoverCache=carryNear=null;
    carryScan=0;carryIndex();
    sfxPlay('metal-latch',{gain:.29,rate:.92,pan:sfxPanAt(b.x)});
    return b;
  }
  function carryPack(b) {
    if (!b || carryRack)return false;
    var x=b.x,y=b.y;
    if (castRig.armed)castStow();
    carryRack=b;b.stowed=true;b.sleep=true;
    b.vx=b.vy=b.omega=0;
    carryFluidStep(b,1/120,x,y,b.angle);
    carryGrip=carryGhost=carryHover=carryPending=carryPicked=carryNear=null;
    carryIndex();carryWake(x,y,b.radius,b);
    liquidToolWake(x,y,b.radius+8);
    carryChanged();saveNow('pack-basin');
    carryNotice('Basin secured. Drive or fly, then choose Place.',3);
    sfxPlay('metal-latch',{gain:.39,rate:.78});return true;
  }
  function carryPlacement(x,y,id) {
    if(!carryRack)return;
    carryHover=null;
    carryGhost={body:carryRack,sx:x,sy:y,id:id,angle:0,valid:false};
    carryAimGhost();
  }
  function carryAimGhost() {
    var g=carryGhost,b=g.body;
    g.x=g.sx/worldScale+cam.x;g.y=g.sy/worldScale+cam.y;
    var cx=player.x+PLAYER_W*.5,cy=player.y+PLAYER_H*.5;
    // When the player points at a shelf, seat the underside on it. The
    // preview and the drop share this same fit test. No sideways search
    // through cliffs or lifting a buried outline out of solid earth.
    var bottom=0,co=Math.cos(g.angle),si=Math.sin(g.angle);
    for (var j=0;j<b.local.length;j+=2) bottom=Math.max(bottom,b.local[j]*si+b.local[j+1]*co);
    var original=g.y;
    g.valid=false;
    if (!(g.x>0 && g.x<COLS*TILE && g.y>-350*TILE && g.y<BEDROCK_ROW*TILE)) return;
    for (var lift=0;lift<=Math.min(64,bottom+4);lift+=2) {
      if (lift && liquidWorldSolidAt(g.x,original-3,true))break;
      var y=original-lift;
      if (carryOpen(cx,cy,g.x,y) && carryFits(b,g.x,y,g.angle)) {
        g.valid=true;g.y=y;break;
      }
    }
    if (!g.valid)return;
    for(var i=0;i<b.local.length;i+=2) {
      var x=b.local[i],y=b.local[i+1];
      if(Math.abs(g.x+co*x-si*y-cx)<PLAYER_W*.5+1 &&
         Math.abs(g.y+si*x+co*y-cy)<PLAYER_H*.5+1){g.valid=false;break;}
    }
  }
  function carryPlace() {
    var g=carryGhost;
    if(!g || !carryRack)return;
    carryAimGhost();
    if (!g.valid) {
      g.id=null;carryNotice('No room. Choose a clear spot or cancel.');return;
    }
    var b=g.body;
    b.x=g.x;b.y=g.y;b.angle=g.angle;b.vx=b.vy=b.omega=0;b.stowed=false;b.sleep=false;b.lifted=true;
    carryGhost=carryRack=null;
    carryProject(b);carryIndex();
    liquidToolWake(b.x,b.y,b.radius+8);
    carryChanged();carryMessageTime=0;
    sfxPlay('metal-latch',{gain:.24,rate:1.11});
  }
  function carryAction(action) {
    if (action==='pack') {
      if (carryGhost) {carryGhost=null;carryMessageTime=0;return;}
      if (carryGrip) {
        if (carryRack) {carryNotice('One basin fits on the rig.');return;}
        carryPack(carryGrip.body);return;
      }
      if (carryRack) {
        if (siphon.dump || lunarActive || bathMode || !siphonAvailable())return;
        castStow();siphonStop();siphon.equipped=false;p4Fan.touchArmed=false;p4Fan.pointer=null;
        p3Jet.armed=false;p3Jet.pointer=null;carryMessageTime=0;
        var cx=(player.x+PLAYER_W*.5-cam.x)*worldScale;
        var cy=(player.y-cam.y-Math.min(65,carryRack.radius*.60))*worldScale;
        carryPlacement(cx+player.dir*Math.min(viewW*.21,worldScale*(carryRack.radius+24)),Math.max(55,cy),null);
        return;
      }
      if (!carryCanGrab())return;
      var p=(carryHover && carryHover.p) || carryPicked || carryNear;
      if (!p || Math.hypot(player.x+PLAYER_W*.5-p.x,player.y+PLAYER_H*.5-p.y)>235 ||
          !carryOpen(player.x+PLAYER_W*.5,player.y+PLAYER_H*.5,p.x,p.y))
        p=carryNearest(player.x+PLAYER_W*.5,player.y+PLAYER_H*.5,205,true);
      if (p) {
        // A bead on the lip should not steal Pack from a whole casting
        // beside it. A deliberate tap on a small piece still wins.
        if (!carryPicked && (p.body?p.body.parts.length:carryCluster(p,true).parts.length)<6) {
          var cx=player.x+PLAYER_W*.5,cy=player.y+PLAYER_H*.5,seen=new Set(),alt=null;
          var range=205*205;
          for (var i=0;i<castMelt.particles.length;i++) {
            var q=castMelt.particles[i],dx=q.x-cx,dy=q.y-cy,d=dx*dx+dy*dy;
            if (!q.solid || q.temp>=CARRY_COOL || d>=range || seen.has(q) ||
              (q.body && q.body.stowed) || !carryOpen(cx,cy,q.x,q.y)) continue;
            var group=q.body||carryCluster(q,true);
            if (group.parts.length<6){group.parts.forEach(function(v){seen.add(v);});continue;}
            alt=q;range=d;
          }
          if (alt)p=alt;
        }
        var b=carryLift(p);
        if (b) {castStow();carryPack(b);}
      } else carryNotice('Move closer to a cooled casting.');
      return;
    }
    var turn=carryGrip||carryGhost;
    if(turn) {
      turn.angle=action==='balance'?0:turn.angle+(action==='tip-left'?-1:1)*Math.PI/12;
      if (carryGhost)carryAimGhost();
    }
  }
  function carryDown(x,y,id) {
    if (!carryCanGrab() || isInDpadZone(x,y) || carryGrip || carryPending)return false;
    if (carryGhost) {
      if (carryGhost.id===null) {carryGhost.id=id;carryGhost.sx=x;carryGhost.sy=y;carryAimGhost();}
      return true;
    }
    if (!castMelt.particles.length)return false;
    if (!carryPoint(x,y,id!=='mouse')) {
      // A press in a full vessel can start from the liquid surface. Require
      // both a real wet point and containment by this piece of iron.
      var wx=x/worldScale+cam.x,wy=y/worldScale+cam.y;
      var wet=false;
      for (var j=0;j<liquidCount;j++) if (liquidType[j]<5 && Math.abs(liquidX[j]-wx)<3 &&
          Math.abs(liquidY[j]-wy)<3) {wet=true;break;}
      if (!wet)return false;
      var p=carryNearest(wx,wy,180,false);
      if (!p)return false;
      var group=p.body||carryCluster(p,true),v=group;
      if (!p.body) {
        v={x:p.x,y:p.y,angle:0,links:group.links,local:[]};
        for (var k=0;k<group.parts.length;k++)v.local.push(group.parts[k].x-p.x,group.parts[k].y-p.y);
      }
      var f=carryFluidShape(v,v.angle);
      if(!f || f.mask[Math.floor(wy-v.y-f.oy)*f.w+Math.floor(wx-v.x-f.ox)]!==2)return false;
      carryHover={x:p.x,y:p.y,parts:group.parts,p:p,group:group};
    }
    if (carryHover.rack) {
      carryPlacement(x,y,id);return true;
    }
    if (!carryCool(carryHover.parts)) {carryNotice('Hot iron. Let the whole piece cool.');return true;}
    carryPending={id:id,sx:x,sy:y,hit:carryHover,wx:x/worldScale+cam.x,wy:y/worldScale+cam.y};
    return true;
  }
  function carryMove(x,y,id) {
    if (carryGhost && id===carryGhost.id) {
      carryGhost.sx=x;carryGhost.sy=y;carryAimGhost();return true;
    }
    if (carryPending && id===carryPending.id) {
      var pen=carryPending,h=pen.hit;
      if (Math.hypot(x-pen.sx,y-pen.sy)<3)return true;
      carryPending=null;
      var b=carryLift(h.p,h.group);
      if (!b)return true;
      var dx=h.x-b.x,dy=h.y-b.y,co=Math.cos(b.angle),si=Math.sin(b.angle);
      carryGrip={id:id,body:b,wx:h.x,wy:h.y,angle:Math.atan2(si,co),
        lx:dx*co+dy*si,ly:dy*co-dx*si,offsetX:h.x-pen.wx,offsetY:h.y-pen.wy};
      carryMessageTime=0;
    }
    if (!carryGrip || id!==carryGrip.id)return false;
    var g=carryGrip;
    if (x!==g.sx || y!==g.sy) g.movedAt=performance.now();
    g.sx=x;g.sy=y;return true;
  }
  function carryEnd(id,cancel) {
    if (carryGhost && (id===undefined || carryGhost.id===id)) {
      if (cancel)carryGhost=null;else carryPlace();
      return true;
    }
    if (carryPending && (id===undefined || carryPending.id===id)) {
      if(!cancel){carryPicked=carryPending.hit.p;carryNotice('Drag to lift. Pack secures this piece to the rig.');}
      carryPending=carryHover=null;return true;
    }
    if (carryGrip && (id===undefined || id===carryGrip.id)) {
      var g=carryGrip,b=g.body;
      var over=Math.hypot(g.sx/worldScale+cam.x-player.x-PLAYER_W*.5,
        g.sy/worldScale+cam.y-player.y-PLAYER_H*.5)<Math.max(16,23/worldScale);
      var packButton=false;
      if (!cancel && id==='mouse' && p3El.pack && !p3El.pack.hidden) {
        var box=p3El.pack.getBoundingClientRect(),view=canvas.getBoundingClientRect();
        packButton=g.sx+view.left>=box.left && g.sx+view.left<=box.right &&
          g.sy+view.top>=box.top && g.sy+view.top<=box.bottom;
      }
      if (!cancel && !carryRack && (packButton || (over && Math.hypot(b.x-player.x,b.y-player.y)<b.radius+62))) {
        carryPack(b);return true;
      }
      // Preserve the last flick even if move and up arrive between two
      // physics steps. Limit the correction to the tongs' drive speed.
      if (!cancel && performance.now()-g.movedAt<72) {
        var target=carryTarget(b),dx=target.x-b.x,dy=target.y-b.y;
        var speed=Math.hypot(dx,dy);
        if (speed>5) {
          var pull=Math.min(10,300/speed);
          b.vx+=(dx*pull-b.vx)*.54;b.vy+=(dy*pull-b.vy)*.54;
        }
      }
      carryGrip=carryHover=null;
      carryNoteTime=0;
      if (cancel)b.vx=b.vy=b.omega=0;
      carryChanged();return true;
    }
    return false;
  }
  function carryCancel() {
    carryEnd(undefined,true);
    carryHover=carryNear=carryPicked=carryPending=carryGhost=null;
  }
  function carryTarget(b) {
    var g=carryGrip;
    if (!g || g.body!==b)return null;
    g.wx=g.sx/worldScale+cam.x;g.wy=g.sy/worldScale+cam.y;
    var co=Math.cos(g.angle),si=Math.sin(g.angle);
    return {x:g.wx+g.offsetX-co*g.lx+si*g.ly,
      y:g.wy+g.offsetY-si*g.lx-co*g.ly,angle:g.angle};
  }
  function carryTick(dt) {
    carryMessageTime-=dt;carryNoteTime-=dt;
    if (carryHover && !carryCanGrab())carryHover=null;
    if (!castMelt.particles.length && !carryBodies.length) {carryHover=carryNear=carryPicked=null;return;}
    if(carryHover && !carryHover.rack && !carryPending &&
        Math.hypot(carryHover.x-(cam.x+mouseCursor.x/worldScale),carryHover.y-(cam.y+mouseCursor.y/worldScale))>22)
      carryHover=null;
    if (carryGhost || carryGrip || carryPending) {
      if (!carryCanGrab()) carryCancel();
      else if (carryGhost)carryAimGhost();
    }
    if (carrySaveDelay>0 && (carrySaveDelay-=dt)<=0 && !carryGrip)saveNow('move-basin');
    if (!carryBodies.length)return;
    var steps=Math.max(1,Math.ceil(dt*60-1e-6)),h=dt/steps;
    for (var j=0;j<steps;j++) {
      for (var i=0;i<carryBodies.length;i++) {
        var b=carryBodies[i];
        if (b.stowed) continue;
        if (b.sleep) {b.lifted=false;if(b.cargoCount)carryFluidSettle(b);continue;}
        var target=carryTarget(b),x=b.x,y=b.y,a=b.angle,speed=b.vy;
        if(!b.lifted && !target){carryFluidLift(b);b.lifted=true;}
        carryMotionStep(b,h,target);
        if (b.x!==x || b.y!==y || b.angle!==a) {
          carryProject(b);carryIndex();
          if (Math.abs(speed)>64 && Math.abs(b.vy)<Math.abs(speed)*.45 && carryNoteTime<=0 &&
            Math.abs(b.x-player.x)<screenW && Math.abs(b.y-player.y)<screenH) {
            sfxPlay('metal-latch',{gain:Math.min(.58,speed*.0017+.09),rate:.72,pan:sfxPanAt(b.x)});
            carryNoteTime=.26;
          }
        }
        if (b.cargoCount) carryFluidStep(b,h,x,y,a);
        if (b.sleep) {
          b.lifted=false;carryFluidSettle(b);carryChanged();
          liquidToolWake(b.x,b.y,b.radius+8);
        }
      }
    }
  }
  function carryDrawLiquid() {
    if (bathMode || lunarActive) return;
    for (var i=0;i<carryBodies.length;i++) {
      var b=carryBodies[i];
      if (!b.stowed && b.cargoCount && b.x+b.radius>cam.x && b.x-b.radius<cam.x+screenW &&
          b.y+b.radius>cam.y && b.y-b.radius<cam.y+screenH) carryFluidDraw(b);
    }
  }
