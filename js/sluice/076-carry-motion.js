  /* Rigid castings. Only the centre of mass and rotation are integrated.
     The collision samples follow the inside and outside of the casting,
     including welded spans. Convex hulls would close the mouth of a bowl. */
  function carryMotionShape(b) {
    var local = b.local, links = b.links, n = local.length, old = b._motion;
    if (old && old.local === local && old.n === n && old.links === links &&
        old.linkCount === (links ? links.length : 0)) return old;
    var samples = [], sum = 0, radius = 0;
    for (var i = 0; i < n; i += 2) {
      var x = local[i], y = local[i+1], d2 = x*x + y*y;
      sum += d2; radius = Math.max(radius, d2);
      samples.push(x, y);
    }
    // Only the iron carries weight. A weld closes the collision gap but
    // does not create another charge of metal at each interpolated point.
    for (var j = 0; links && j + 1 < links.length; j += 2) {
      var a = 2*links[j], c = 2*links[j+1];
      var dx = local[c]-local[a], dy = local[c+1]-local[a+1];
      var dist = Math.sqrt(dx*dx + dy*dy);
      if (dist <= 3) continue;
      var steps = Math.ceil(dist/2);
      for (var k = 1; k < steps; k++) samples.push(local[a]+dx*k/steps, local[a+1]+dy*k/steps);
    }
    // A fast-moving drop can freeze flush against a corner. Measure its
    // actual clearance once. Never inflate a finished piece into its mould.
    var skin = new Float32Array(samples.length/2);
    var ca=Math.cos(b.angle), sa=Math.sin(b.angle);
    for (var h=0;h<samples.length;h+=2) {
      var wx=b.x+samples[h]*ca-samples[h+1]*sa;
      var wy=b.y+samples[h]*sa+samples[h+1]*ca;
      skin[h/2]=carryMotionRock(wx,wy,.82) ? 0 : .82;
    }
    var shape = {local:local, links:links, n:n, skin:skin, linkCount:links ? links.length : 0,
      samples:new Float64Array(samples), mass:Math.max(1,n/2),
      gyration:Math.max(1,sum/Math.max(1,n/2)), radius:Math.max(1,Math.sqrt(radius)),
      quiet:0, grip:false, contacts:[], count:0};
    // Derived data never belongs to the save.
    Object.defineProperty(b, '_motion', {value:shape, writable:true, configurable:true});
    return shape;
  }
  function carryMotionMass(b, s) {
    // Four fluid samples per unit area of iron, and a lighter material.
    // The load is spread across the trough, below its outlying ends.
    var load = .055 * Math.max(0, b.cargoCount || 0);
    s.invMass = 1/(s.mass + load);
    s.invInertia = 1/((s.mass + .7*load)*s.gyration);
  }
  function carryMotionRock(x, y, r) {
    // The raw bore is sampled on a one-pixel lattice. Leave a little
    // clearance inside the melt's 1.04 px contact distance for extraction.
    return liquidWorldSolidAt(x,y,true) || (r && (
      liquidWorldSolidAt(x-r,y,true) || liquidWorldSolidAt(x+r,y,true) ||
      liquidWorldSolidAt(x,y-r,true) || liquidWorldSolidAt(x,y+r,true)));
  }
  function carryMotionContact(s, other, nx, ny, x, y) {
    // The two endpoints of a contact patch bound its supporting interval.
    // Keep both: averaging at the midpoint makes a flat sole teeter.
    var r = x*ny - y*nx;
    for (var i=0; i<s.count; i++) {
      var p = s.contacts[i];
      if (p.nx!==nx || p.ny!==ny || p.other!==other) continue;
      if (r<p.lo) {p.lo=r; p.first.x=x; p.first.y=y;}
      if (r>p.hi) {p.hi=r; p.last.x=x; p.last.y=y;}
      return;
    }
    var q = s.contacts[s.count] || (s.contacts[s.count] = {first:{},last:{}});
    s.count++;
    q.other=other; q.nx=nx; q.ny=ny; q.lo=q.hi=r;
    q.first.x=q.last.x=x; q.first.y=q.last.y=y;
  }
  // Fit the local bank where a curved lake or a bore supplies a slope.
  // A cliff lacks ground on one side. Keep its two sharp normals then.
  function carryMotionHeight(x, y) {
    var lo=y-5, hi=y+5;
    if (liquidWorldSolidAt(x,lo,true) || !liquidWorldSolidAt(x,hi,true)) return NaN;
    for (var i=0;i<7;i++) {
      var mid=(lo+hi)*.5;
      if (liquidWorldSolidAt(x,mid,true)) hi=mid; else lo=mid;
    }
    return hi;
  }
  function carryMotionClear(b, s, x, y, angle, collect) {
    var pts = s.samples, ca = Math.cos(angle), sa = Math.sin(angle);
    var oc = Math.cos(b.angle), os = Math.sin(b.angle);
    var others = typeof carryOtherSolid==='function' &&
      !(typeof castMelt!=='undefined' && b.parts && castMelt.particles.length===b.parts.length &&
        (typeof carryBodies==='undefined' || carryBodies.length<=1));
    if (collect) s.count=0;
    for (var i=0; i<pts.length; i+=2) {
      var u=pts[i], v=pts[i+1], px=x+u*ca-v*sa, py=y+u*sa+v*ca;
      var r=s.skin[i/2], rock=carryMotionRock(px,py,r), hit=!rock && others && carryOtherSolid(b,px,py,1.95);
      if (!rock && !hit) continue;
      if (!collect) return false;
      var rx=u*oc-v*os, ry=u*os+v*oc, ox=b.x+rx, oy=b.y+ry;
      var dx=px-ox, dy=py-oy;
      var blockX=Math.abs(dx)>1e-8 && (rock ? carryMotionRock(px,oy,r) : carryOtherSolid(b,px,oy,1.95));
      var blockY=Math.abs(dy)>1e-8 && (rock ? carryMotionRock(ox,py,r) : carryOtherSolid(b,ox,py,1.95));
      // Diagonal entry at a corner, where neither axis alone would hit.
      if (!blockX && !blockY) {
        if (Math.abs(dx)>Math.abs(dy)) blockX=true;
        else blockY=true;
      }
      var other=hit && hit!==true && hit.local ? hit : null;
      if (rock && !s.grip && (blockX || dy>0) &&
          liquidWorldSolidAt(px-3,py+1,true)!==liquidWorldSolidAt(px+3,py+1,true)) {
        var rise=carryMotionHeight(px+3,py)-carryMotionHeight(px-3,py);
        if (Math.abs(rise)>.25) {
          var norm=Math.sqrt(36+rise*rise);
          carryMotionContact(s,null,rise/norm,-6/norm,rx,ry);
          continue;
        }
      }
      if (blockX) carryMotionContact(s,other,dx>0?-1:1,0,rx,ry);
      if (blockY) carryMotionContact(s,other,0,dy>0?-1:1,rx,ry);
    }
    return !collect || !s.count;
  }
  function carryFits(b,x,y,angle) {
    return !!(b && b.local && b.local.length && isFinite(x+y+angle) &&
      carryMotionClear(b,carryMotionShape(b),x,y,angle,false));
  }

  // Sequential contact impulses in world space. Normal impulse is one-way,
  // friction is limited by the current normal load. Angular velocities are
  // in radians per second about each casting's own centre.
  function carryMotionImpulse(b,s,p,q,first) {
    var o=p.other, t=o && o._motion, nx=p.nx, ny=p.ny, rx=q.x, ry=q.y;
    var ox=o ? b.x+rx-o.x : 0, oy=o ? b.y+ry-o.y : 0;
    var im=s.invMass, ii=s.grip ? 0 : s.invInertia;
    var om=o ? t.invMass : 0, oi=o && !t.grip ? t.invInertia : 0;
    var dvx=b.vx-b.omega*ry-(o ? o.vx-o.omega*oy : 0);
    var dvy=b.vy+b.omega*rx-(o ? o.vy+o.omega*ox : 0);
    var rn=rx*ny-ry*nx, on=ox*ny-oy*nx, vn=dvx*nx+dvy*ny;
    if (first) {
      q.jn=q.jt=0;
      q.rebound=!s.grip && vn < -80 ? -.085*vn : 0;
    }
    var normal=Math.max(-q.jn,(q.rebound-vn)/(im+om+rn*rn*ii+on*on*oi));
    q.jn+=normal;
    var rt=rx*nx+ry*ny, ot=ox*nx+oy*ny;
    var tangent=(dvx*ny-dvy*nx)/(im+om+rt*rt*ii+ot*ot*oi);
    var limit=q.jn*(s.grip ? .04 : s.edge ? .12 : .58);
    tangent=Math.max(-limit,Math.min(limit,q.jt+tangent))-q.jt;
    q.jt+=tangent;
    var jx=normal*nx-tangent*ny, jy=normal*ny+tangent*nx;
    b.vx+=jx*im; b.vy+=jy*im; b.omega+=(rn*normal+rt*tangent)*ii;
    if (o) {
      o.vx-=jx*om; o.vy-=jy*om; o.omega-=(on*normal+ot*tangent)*oi;
      if (normal*om>1) {o.sleep=false; t.quiet=0;}
    }
  }
  function carryMotionResolve(b,s) {
    for (var i=0;i<s.count;i++) {
      var o=s.contacts[i].other;
      if (o) carryMotionMass(o,carryMotionShape(o));
    }
    for (var pass=0;pass<7;pass++) {
      for (var j=0;j<s.count;j++) {
        var p=s.contacts[j];
        carryMotionImpulse(b,s,p,p.first,pass===0);
        if (p.hi-p.lo>.5) carryMotionImpulse(b,s,p,p.last,pass===0);
      }
    }
  }
  function carryMotionAdvance(b,s,h) {
    var x=b.x+b.vx*h, y=b.y+b.vy*h, angle=b.angle+b.omega*h;
    if (carryMotionClear(b,s,x,y,angle,true)) {
      b.x=x; b.y=y; b.angle=angle;
      return false;
    }
    var left=Infinity, right=-Infinity;
    for (var j=0;j<s.count;j++) if (s.contacts[j].ny<0) {
      var p=s.contacts[j];
      left=Math.min(left,p.first.x,p.last.x);
      right=Math.max(right,p.first.x,p.last.x);
    }
    var support=left<=right;
    s.edge=support && (left>1 || right<-1);
    carryMotionResolve(b,s);
    h=Math.min(h,.9/(Math.hypot(b.vx,b.vy)+Math.abs(b.omega)*s.radius+.001));
    // A free casting may now pivot about the impact point. A held one
    // stays level and can slide straight up out of a close-fitting mould.
    if (!s.grip) {
      for (var t=0;t<3;t++) {
        x=b.x+b.vx*h; y=b.y+b.vy*h; angle=b.angle+b.omega*h;
        if (carryMotionClear(b,s,x,y,angle,true)) {
          b.x=x; b.y=y; b.angle=angle;
          return support;
        }
        carryMotionResolve(b,s);
      }
    }
    if (Math.abs(b.vy)>.001) {
      if (carryMotionClear(b,s,b.x,b.y+b.vy*h,b.angle,false)) b.y+=b.vy*h;
      else if (s.grip || Math.abs(b.omega)<.01) b.vy=0;
    }
    if (Math.abs(b.vx)>.001) {
      if (carryMotionClear(b,s,b.x+b.vx*h,b.y,b.angle,false)) b.x+=b.vx*h;
      else if (s.grip || Math.abs(b.omega)<.01) b.vx=0;
    }
    if (Math.abs(b.omega)>.0001) {
      if (carryMotionClear(b,s,b.x,b.y,b.angle+b.omega*h,false)) b.angle+=b.omega*h;
      else b.omega=0;
    }
    return support;
  }
  function carryMotionStep(b,dt,target) {
    if (!b || !(dt>0) || !isFinite(dt) || (!target && b.sleep) || !b.local.length) return;
    var s=carryMotionShape(b);
    s.grip=!!target;
    if (target) { b.sleep=false; s.quiet=0; }
    carryMotionMass(b,s);
    var load=Math.sqrt(1/(s.mass*s.invMass)), gravity=GRAVITY;
    var support=false, elapsed=dt;
    b.omega=Math.max(-6,Math.min(6,b.omega));
    while (dt>1e-8) {
      // Bound the displacement of the fastest point, including spin.
      var speed=Math.hypot(b.vx,b.vy)+Math.abs(b.omega)*s.radius;
      var accel=target ? 4900+(2.5+Math.abs(b.omega))*27*s.radius : gravity;
      var h=Math.min(dt,1/120,1.8/(speed+Math.sqrt(speed*speed+3.6*accel)));
      dt-=h;
      if (target) {
        // Balanced powered lift with finite response and acceleration.
        // The spring controls the centre, leaving velocity on release.
        var dx=target.x-b.x, dy=target.y-b.y;
        var gain=Math.min(14,330/(Math.hypot(dx,dy)+.001))/load;
        var ax=(dx*gain-b.vx)*27, ay=(dy*gain-b.vy)*27;
        var scale=Math.min(1,4900/(Math.hypot(ax,ay)+.001)/load);
        b.vx+=ax*scale*h; b.vy+=ay*scale*h;
        var da=(isFinite(target.angle)?target.angle:0)-b.angle;
        da=Math.atan2(Math.sin(da),Math.cos(da));
        var turn=Math.max(-2.5,Math.min(2.5,da*12));
        b.omega+=(turn-b.omega)*Math.min(1,27*h/load);
      } else {
        b.vy=Math.min(550,b.vy+gravity*h);
        b.vx*=1-.08*h;
        b.omega*=1-.44*h;
      }
      b.omega=Math.max(-6,Math.min(6,b.omega));
      if (carryMotionAdvance(b,s,h)) support=true;
    }
    if (!target) {
      var slow=Math.hypot(b.vx,b.vy)+Math.abs(b.omega)*s.radius<9;
      if (support && slow) s.quiet+=elapsed;
      else if (!slow) s.quiet=0;
      if (s.quiet>=.15) {b.vx=b.vy=b.omega=0; b.sleep=true; s.quiet=0;}
    }
  }
