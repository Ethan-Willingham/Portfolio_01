  // The native wash is a longitudinal section. A hinged, removable
  // insert tips across that section, out towards the player. Lift only
  // the contents of the actual open cells when the gate closes.
  var WASH_MAT_WIDTH=44, WASH_RIB_HEIGHT=3, WASH_TIP_DELAY=.32;
  var WASH_RIBS=[[-24,2,3],[-16,2,3],[-8,2,3],[0,6,6],[14,2,3],[22,2,3]];
  function washMatCell(b,x,y) {
    for (var i=0;i<b.trays.length;i++) {
      var t=b.trays[i],s=(x-t.x)*t.dir,h=t.y+s*WASH_SLOPE-y;
      if (s<0 || s>WASH_RUN || h<0 || h>WASH_RIB_HEIGHT) continue;
      var j=Math.round((s-WASH_RIFFLE_START)/WASH_RIFFLE_STEP);
      if (j<0 || j>=3) continue;
      var start=WASH_RIFFLE_START+j*WASH_RIFFLE_STEP;
      for (var k=1;k<WASH_RIBS.length;k++) {
        var left=start+WASH_RIBS[k-1][0]+WASH_RIBS[k-1][1],right=start+WASH_RIBS[k][0];
        if (s>left && s<right) return {tier:i,left:left,right:right,s:s,h:h};
      }
    }
    return null;
  }
  function washTurnEase(f) { f=washClamp(f,0,1);return f*f*(3-2*f); }
  function washTurnPose(time,i,close) {
    // The crank pauses below the angle of repose before the lip opens.
    var t=time-.18-i*WASH_TIP_DELAY;
    var raise=.59*washTurnEase(t/.87)+.72*washTurnEase((t-1.22)/.86);
    var lower=close<0 ? 0 : washTurnEase((time-close)/1.05);
    var angle=raise*(1-lower);
    return {angle:angle,sin:Math.sin(angle),cos:Math.cos(angle)};
  }
  // Local right-handed frame about the near longitudinal edge. The
  // up-vector turns toward the viewer and the far side swings into view.
  var WASH_COS=1/Math.sqrt(1+WASH_SLOPE*WASH_SLOPE),WASH_SIN=WASH_SLOPE*WASH_COS;
  function washMatPoint(t,pose,s,d,h) {
    var up=d*pose.sin+h*pose.cos;
    return {x:t.x+t.dir*(s+up*WASH_SIN),y:t.y+s*WASH_SLOPE-up*WASH_COS,
      z:h*pose.sin-d*pose.cos};
  }
  function washTurnBegin(b,p,snapshot) {
    var clean=b.clean={time:0,lag:0,close:-1,landed:0,grains:[],poses:[],chime:0,
      bins:new Uint16Array(330),insert:0};
    b.caught.fill(0);
    for (var i=b.count-1;i>=0;i--) {
      var grain=b.slots[i];
      if (!grain) continue;
      var pos=snapshot.positions,k=i*4,cell=washMatCell(b,pos[k],pos[k+1]);
      if (!cell) continue; // still in the water, free to wash out
      var tray=b.trays[cell.tier];
      // The 2D GPU has no transverse position. Spread the lifted grains
      // deterministically across the width without changing the catch.
      var depth=1+((i*.61803398875+cell.s*.319+cell.h*.141)%1)*(WASH_MAT_WIDTH-2);
      var u=(pos[k+2]*tray.dir+WASH_SLOPE*pos[k+3])*WASH_COS*1.55;
      clean.grains.push({g:grain,tier:cell.tier,s:cell.s-cell.h*WASH_COS*WASH_SIN,d:depth,h:cell.h*WASH_COS,
        left:cell.left+.68,right:cell.right-.68,u:u,v:0,
        x:pos[k],y:pos[k+1],z:-depth,stage:0,r:grain.item<0?.78:1.12});
      washRemove(b,i);
    }
    b.gpu.prepareMaterialState();
    b.model.setCascadeMats(false);
    b.trays.forEach(function(t,i){clean.poses[i]=washTurnPose(0,i,-1);});
    if (sluiceAudible()) sfxPlay('sluice-hinge',{gain:.44,rate:.91});
  }
  function washTurnSlide(b,q,pose,dt,g) {
    var t=b.trays[q.tier];
    // Gravity on the sloping insert, with Coulomb friction against its
    // rubber backing. The cross ribs keep each grain in its own groove.
    var still=Math.abs(q.v)+Math.abs(q.u)<.001;
    var mu=q.g.item<0 ? (still ? .88 : .52) : (still ? .79 : .43);
    q.u+=g*WASH_SIN*dt;
    q.v+=g*WASH_COS*pose.sin*dt;
    var friction=mu*g*WASH_COS*pose.cos*dt;
    var keep=Math.max(0,1-friction/Math.max(.0001,Math.hypot(q.u,q.v)));
    q.u*=keep;q.v*=keep;
    q.s+=q.u*WASH_COS*dt;
    if (q.s<q.left || q.s>q.right) {
      q.s=washClamp(q.s,q.left,q.right);q.u*=-.12;
    }
    q.d-=q.v*dt;
    // The hinged front lip holds the concentrate until the insert has
    // cleared the water channel. It then opens across the whole width.
    if (pose.angle<.81 && q.d<1) {q.d=1;q.v=0;}
    var point=washMatPoint(t,pose,q.s,Math.max(0,q.d),q.h);
    q.x=point.x;q.y=point.y;q.z=point.z;
    if (q.d<=0) {
      q.stage=1;
      q.vx=t.dir*(q.u*WASH_COS-q.v*pose.sin*WASH_SIN);
      q.vy=q.u*WASH_SIN+q.v*pose.sin*WASH_COS;
      q.vz=q.v*pose.cos;
    }
  }
  function washPanFloor(b,x) {
    return b.sump+16-Math.abs(x-(WASH_RIGHT+WASH_LEFT)/2)*.052;
  }
  function washTurnFall(b,p,q,dt,g) {
    var c=b.clean;
    q.vy+=g*dt;
    q.x+=q.vx*dt;q.y+=q.vy*dt;q.z+=q.vz*dt;
    if (q.x<WASH_LEFT+3 || q.x>WASH_RIGHT-3) {
      q.x=washClamp(q.x,WASH_LEFT+3,WASH_RIGHT-3);q.vx*=-.32;
    }
    if (q.z>64) {q.z=64;q.vz*=-.2;}
    var bin=Math.floor(q.x-WASH_LEFT),floor=washPanFloor(b,q.x)-q.r-Math.min(6,c.bins[bin]*.65);
    if (q.y<floor || q.vy<0) return;
    q.y=floor;
    if (q.stage===1) {
      // It only enters the pan ledger on a physical impact with the pan.
      q.stage=2;c.landed++;
      washResolve(b,p,q.g,true,q.tier);
      if (q.g.item>=0 && c.chime<=0 && sluiceAudible()) {
        sfxPlay('sluice-pan',{gain:Math.min(.52,.23+q.vy/1900),rate:.94+.07*q.g.item,pan:(q.x-217)/240});
        c.chime=.064;
      }
    }
    var slope=q.x<217?.052:-.052;
    var impulse=(q.vy-q.vx*slope)/(1+slope*slope);
    q.vx=(q.vx+impulse*slope)*.65;q.vy-=impulse*1.145;q.vz*=.38;
    if (Math.abs(q.vy)<8) {
      q.rest=true;c.bins[bin]++;
    }
  }
  function washTurnStep(b,p,dt) {
    var c=b.clean;
    // Same gravity and wall-time scale as the native water. Mechanical
    // linkage timing controls the hinge only, never a grain trajectory.
    c.lag+=dt*120;
    while (c.lag>=1) {
      var step=1/120,g=250*1.55*1.55;
      c.lag--;c.time+=step;c.chime-=step;
      for (var i=0;i<b.trays.length;i++) c.poses[i]=washTurnPose(c.time,i,c.close);
      for (i=0;i<c.grains.length;i++) {
        var q=c.grains[i];
        if (q.stage===0) washTurnSlide(b,q,c.poses[q.tier],step,g);
        else if (!q.rest) washTurnFall(b,p,q,step,g);
      }
      if (c.close<0 && c.time>2.93+WASH_TIP_DELAY*(b.trays.length-1) && c.landed===c.grains.length) {
        c.close=c.time;
        if (sluiceAudible()) sfxPlay('sluice-hinge',{gain:.35,rate:1.09});
      }
    }
    if (c.close<0) return;
    var lower=c.time-c.close;
    // Slide the metal back up through the thin layer of drainage in
    // small increments. The GPU continues to own every water parcel.
    var inserted=washClamp((lower-.82)/.48,0,1);
    if (inserted>c.insert) {
      b.model.setCascadeMats(inserted);
      c.insert=inserted;
    }
    if (lower<1.32) return;
    // Empty the underlying tailings screen before returning to service.
    for (i=b.count-1;i>=0;i--) {
      var loose=b.slots[i];
      if (loose) {washResolve(b,p,loose,false);washRemove(b,i);}
    }
    b.gpu.prepareMaterialState();
    b.pan=c.grains;b.clean=null;
    if (sluiceAudible()) sfxPlay('metal-latch',{gain:.33,rate:.76});
    washFinish(b,p);
  }
