  /* Moving castings borrow the actual trapped particles. While in transit
     they live on a small staggered pressure grid attached to the casting.
     The global solver gets each particle back once, at its exit position. */

  function carryFluidClear(b) { b.fluid = null; b.cargoCount = 0; }
  function carryFluidCounts(b) { return b.fluid ? b.fluid.counts.slice() : [0,0,0,0,0]; }

  // Rasterize just this connected piece of iron, including its cold welds.
  // The local axes coincide with gravity at pickup. A second grab after a
  // rotation therefore tests what the vessel can actually hold now.
  function carryFluidShape(b, angle, originX, originY) {
    var pts = b.local, links = b.links || [];
    if (!pts || pts.length < 6) return null;
    var xy = new Float32Array(pts.length), ca = Math.cos(angle), sa = Math.sin(angle);
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (var i = 0; i < pts.length; i += 2) {
      var x = xy[i] = ca * pts[i] - sa * pts[i+1], y = xy[i+1] = sa * pts[i] + ca * pts[i+1];
      minX = Math.min(minX,x); maxX = Math.max(maxX,x);
      minY = Math.min(minY,y); maxY = Math.max(maxY,y);
    }
    // Match the stationary solver's world-pixel lattice exactly at pickup.
    var ox = originX===undefined ? Math.floor(b.x+minX)-b.x-12 : originX;
    var oy = originY===undefined ? Math.floor(b.y+minY)-b.y-12 : originY;
    var w = Math.ceil(maxX-ox) + 12, h = Math.ceil(maxY-oy) + 12;
    if (!(w>0 && h>0 && w*h <= 4194304) || Math.abs(ox-minX+12)>1.1 || Math.abs(oy-minY+12)>1.1) return null;
    var mask = new Uint8Array(w*h);
    function wall(i,j) {
      var x = xy[i]-ox, y = xy[i+1]-oy, dx = xy[j]-xy[i], dy = xy[j+1]-xy[i+1];
      var inv = 1/(dx*dx+dy*dy || 1);
      var x1 = Math.min(w,Math.ceil(Math.max(x,x+dx)+1.65));
      var y1 = Math.min(h,Math.ceil(Math.max(y,y+dy)+1.65));
      for (var r = Math.floor(Math.min(y,y+dy)-1.65); r < y1; r++) {
        for (var c = Math.floor(Math.min(x,x+dx)-1.65); c < x1; c++) {
          var u = c+.5-x, v = r+.5-y, t = Math.max(0,Math.min(1,(u*dx+v*dy)*inv));
          u -= t*dx; v -= t*dy;
          if (u*u+v*v <= 1.65*1.65) mask[r*w+c] = 1;
        }
      }
    }
    for (var i = 0; i < xy.length; i += 2) wall(i,i);
    for (var i = 0; i < links.length; i += 2) wall(2*links[i],2*links[i+1]);

    // Sweep upward from below the casting. At each height flood the outside
    // through all openings AT OR BELOW the waterline. A parcel belongs to
    // the bowl only if it would have to climb to escape, even around a bend.
    // Each sample enters the queue at most once over the entire sweep.
    var seen = new Uint8Array(w*h), queue = new Int32Array(w*h), head = 0, tail = 0;
    function visit(k) {
      if (!seen[k] && mask[k] !== 1) { seen[k]=1; queue[tail++]=k; }
    }
    for (var r = h-1; r >= 0; r--) {
      var row = r*w;
      for (var c=0; c<w; c++) if (!c || c===w-1 || r===h-1 || seen[row+c+w]) visit(row+c);
      while (head<tail) {
        var k=queue[head++];
        if (k>=row+w) visit(k-w);
        if (k+w<w*h) visit(k+w);
        if (k%w) visit(k-1);
        if (k%w!==w-1) visit(k+1);
      }
      for (var k=row; k<row+w; k++) if (!seen[k] && !mask[k]) mask[k]=2;
    }
    return {w:w,h:h,ox:ox,oy:oy,angle:angle,mask:mask,counts:[0,0,0,0,0],
      vx:0,vy:0,spin:0,stowed:false,n:0,time:0};
  }

  function carryFluidArrays(b,f,a) {
    var n = Math.floor(a.length/5);
    if (!n) { carryFluidClear(b); return; }
    f.x=new Float32Array(n); f.y=new Float32Array(n);
    f.u=new Float32Array(n); f.v=new Float32Array(n); f.code=new Uint8Array(n);
    for (var i=0; i<n; i++) {
      var j=i*5, code=a[j], x=a[j+1]-f.ox, y=a[j+2]-f.oy, u=a[j+3], v=a[j+4];
      if (!Number.isInteger(code) || code<0 || code>=64 || (code&7)>4 ||
          !Number.isFinite(x+y+u+v) || x<5 || y<5 || x>=f.w-5 || y>=f.h-5) continue;
      var k=f.n++;
      f.x[k]=x; f.y[k]=y; f.u[k]=u; f.v[k]=v;
      f.code[k]=code; f.counts[code&7]++;
    }
    b.fluid=f.n ? f : null; b.cargoCount=f.n;
  }

  function carryFluidLift(b) {
    var f=carryFluidShape(b,b.angle);
    if (!f) return;
    var a=[], before=b.fluid, scale=LIQUID_TIMESCALE;
    // Keep any cargo which could not yet rejoin a full world pool.
    if (before) {
      var da=b.angle-before.angle, c=Math.cos(da), s=Math.sin(da);
      for (var i=0; i<before.n; i++) {
        var x=before.x[i]+before.ox, y=before.y[i]+before.oy;
        a.push(before.code[i],c*x-s*y,s*x+c*y,
          c*before.u[i]-s*before.v[i],s*before.u[i]+c*before.v[i]);
      }
    }
    var xmin=b.x+f.ox, ymin=b.y+f.oy, xmax=xmin+f.w, ymax=ymin+f.h;
    f.vx=b.vx || 0; f.vy=b.vy || 0; f.spin=b.omega || 0;
    function take(type,x,y,vx,vy,tag,origin) {
      if (type>4 || x<xmin || x>=xmax || y<ymin || y>=ymax) return false;
      var col=Math.floor(x-xmin),row=Math.floor(y-ymin),where=f.mask[row*f.w+col];
      if (!where) return false;
      if (where===1) {
        // A parked quarter-pixel position or newly welded seam can round
        // into iron. Resolve it to the nearest open pixel, only accepting
        // the wet side. Never enlarge the mask into the surrounding lake.
        var best=4.01,hit=0,hx=0,hy=0;
        for (var r=row-2;r<=row+2;r++) for (var c=col-2;c<=col+2;c++) {
          var kind=f.mask[r*f.w+c];
          if (kind===1) continue;
          var dx=xmin+c+.5-x,dy=ymin+r+.5-y,d2=dx*dx+dy*dy;
          if (d2>=best) continue;
          best=d2; hit=kind; hx=dx; hy=dy;
        }
        if (hit!==2) return false;
        x+=hx; y+=hy;
      }
      // Static pond seed origins are retired like a Scoop transfer. Finite
      // rain and discharged-mineral provenance must follow the water.
      var code=type | (tag ? 8 : 0) | (origin===3 ? 48 : 0);
      var dx=x-b.x, dy=y-b.y;
      a.push(code,dx,dy,vx*scale-f.vx+dy*f.spin,vy*scale-f.vy-dx*f.spin);
      return true;
    }
    liquidToolSync();
    for (var i=liquidCount-1; i>=0; i--) {
      if (take(liquidType[i],liquidX[i],liquidY[i],liquidVX[i],liquidVY[i],castReleased[i],liquidOrigin[i]))
        removeLiquidParticle(i);
    }
    // Reload and camera streaming have a finite admission budget. Capture
    // unseen parked parcels with exactly the same mask as the live ones.
    function extract(data,stride,tag) {
      if (!data) return;
      for (var i=data.length-stride; i>=0; i-=stride) {
        var type=stride===3 ? data[i] : 0;
        if (!take(type,data[i+stride-2],data[i+stride-1],0,0,tag,stride===2 ? 3 : 0)) continue;
        var end=data.length-stride;
        for (var j=0; j<stride; j++) data[i+j]=data[end+j];
        data.length=end;
      }
    }
    for (var bx=Math.floor(xmin/256); bx<=Math.floor(xmax/256); bx++) {
      for (var by=Math.floor(ymin/256); by<=Math.floor(ymax/256); by++) {
        var key=bx+':'+by;
        extract(castParked[key],3,true); extract(mineralLiquidParked[key],3,false);
        if (castParked[key] && !castParked[key].length) delete castParked[key];
        if (mineralLiquidParked[key] && !mineralLiquidParked[key].length) delete mineralLiquidParked[key];
      }
    }
    if (typeof rain!=='undefined' && rain) extract(rain.parked,2,false);
    carryFluidArrays(b,f,a);
    if (f.n) liquidToolWake(b.x,b.y,b.radius+TILE);
  }

  function carryFluidSave(b) {
    var f=b.fluid;
    if (!f || !f.n) return [];
    var a=[f.angle,f.vx,f.vy,f.spin,+f.stowed,f.ox,f.oy];
    for (var i=0; i<f.n; i++) a.push(f.code[i],f.x[i]+f.ox,f.y[i]+f.oy,f.u[i],f.v[i]);
    return a;
  }
  function carryFluidRestore(b,a) {
    carryFluidClear(b);
    if (!a || a.length<12 || a.length%5!==2 || !Number.isFinite(a[0]+a[1]+a[2]+a[3])) return;
    var f=carryFluidShape(b,a[0],a[5],a[6]);
    if (!f) return;
    f.vx=a[1]; f.vy=a[2]; f.spin=a[3]; f.stowed=!!a[4];
    carryFluidArrays(b,f,a.slice(7));
  }

  // Face velocities on a MAC grid. A full cell contains nine parcels at
  // rest spacing. The pixel mask also stops motion across sub-cell walls.
  function carryFluidGrid(f) {
    var d=3*LIQUID_CELL*LIQUID_PDELTA, w=Math.ceil(f.w/d)+1, h=Math.ceil(f.h/d)+1, size=w*h;
    var g={d:d,w:w,h:h,openU:new Uint8Array(size),openV:new Uint8Array(size),
      sumU:new Float32Array(size),sumV:new Float32Array(size),u:new Float32Array(size),v:new Float32Array(size),
      u0:new Float32Array(size),v0:new Float32Array(size),density:new Float32Array(size),
      pressure:new Float32Array(size),drift:new Float32Array(size),factor:new Float32Array(size),
      wet:new Uint8Array(size),cells:new Int32Array(size)};
    function iron(x,y) { return f.mask[Math.floor(y)*f.w+Math.floor(x)]===1; }
    for (var r=1;r<h-1;r++) for (var c=1;c<w-1;c++) {
      var k=r*w+c,x=c*d,y=r*d;
      g.openU[k]=+( !iron(x,y+d*.5) && !iron(x-d*.5,y+d*.5) && !iron(x+d*.5,y+d*.5) );
      g.openV[k]=+( !iron(x+d*.5,y) && !iron(x+d*.5,y-d*.5) && !iron(x+d*.5,y+d*.5) );
    }
    for (var k=w;k<size-w;k++) {
      var open=g.openU[k]+g.openU[k+1]+g.openV[k]+g.openV[k+w];
      g.factor[k]=open ? 1.58/open : 0;
    }
    return f.grid=g;
  }
  function carryFluidScatter(field,weight,x,y,w,value) {
    var i=x|0, j=y|0, k=j*w+i;
    var sx=x-i, sy=y-j, a=(1-sx)*(1-sy), b=sx*(1-sy), c=(1-sx)*sy, d=sx*sy;
    field[k]+=a*value; field[k+1]+=b*value; field[k+w]+=c*value; field[k+w+1]+=d*value;
    if (weight) { weight[k]+=a; weight[k+1]+=b; weight[k+w]+=c; weight[k+w+1]+=d; }
  }
  function carryFluidRead(field,x,y,w) {
    var i=x|0,j=y|0,k=j*w+i,sx=x-i,sy=y-j;
    return (field[k]*(1-sx)+field[k+1]*sx)*(1-sy)+(field[k+w]*(1-sx)+field[k+w+1]*sx)*sy;
  }
  // Sub-grid volume relaxation prevents two markers from converging to a
  // single cell centre during a long carry. Correct pairs equally, without
  // adding kinetic energy. The pixel contact stops a pair crossing a wall.
  function carryFluidSeparate(f) {
    var rest=LIQUID_CELL*LIQUID_PDELTA*.975, inv=1/rest, w=Math.ceil(f.w*inv);
    if (!f.bins) {
      f.bins=new Int32Array(w*Math.ceil(f.h*inv));
      f.next=new Int32Array(f.n);
    }
    var bins=f.bins,next=f.next,m=f.mask,X=f.x,Y=f.y;
    bins.fill(-1);
    for (var i=0;i<f.n;i++) {
      var x=X[i],y=Y[i],cell=(y*inv|0)*w+(x*inv|0);
      for (var row=cell-w;row<=cell+w;row+=w) for (var k=row-1;k<=row+1;k++) {
        for (var j=bins[k];j>=0;j=next[j]) {
          var dx=x-X[j],dy=y-Y[j],d2=dx*dx+dy*dy;
          if (d2>=rest*rest) continue;
          if (d2<1e-7) {dx=i&1 ? .01 : 0; dy=dx ? 0 : .01; d2=.0001;}
          var scale=.34*(rest/Math.sqrt(d2)-1);
          dx*=scale; dy*=scale;
          if (m[((y+dy)|0)*f.w+((x+dx)|0)]===2) {x+=dx; y+=dy;}
          if (m[((Y[j]-dy)|0)*f.w+((X[j]-dx)|0)]===2) {X[j]-=dx; Y[j]-=dy;}
        }
      }
      X[i]=x; Y[i]=y; next[i]=bins[cell]; bins[cell]=i;
    }
  }
  function carryFluidPressure(f,dt,ax,ay,dspin,spin,up) {
    var g=f.grid || carryFluidGrid(f), w=g.w, scale=1/g.d;
    var u=g.u,v=g.v,U=g.openU,V=g.openV,wu=g.sumU,wv=g.sumV;
    var cells=g.cells,n=0,wet=g.wet,pressure=g.pressure,drift=g.drift;
    u.fill(0); v.fill(0); wu.fill(0); wv.fill(0);
    g.density.fill(0); wet.fill(0); pressure.fill(0);
    var centrifugal=spin*spin*dt, coriolis=2*spin*dt;
    for (var i=0;i<f.n;i++) {
      var px=f.x[i]+f.ox,py=f.y[i]+f.oy;
      var x=f.x[i]*scale,y=f.y[i]*scale, k=(y|0)*w+(x|0);
      if (!wet[k]) { wet[k]=1; cells[n++]=k; }
      // Non-inertial terms in the vessel frame. Velocity increments use the
      // actual change in the body's momentum, including a landing impulse.
      var a=f.u[i],b=f.v[i],oldU=a;
      a=f.u[i]=a+ax+centrifugal*px+dspin*py+coriolis*b;
      b=f.v[i]=b+ay+centrifugal*py-dspin*px-coriolis*oldU;
      carryFluidScatter(u,wu,x,y-.5,w,a);
      carryFluidScatter(v,wv,x-.5,y,w,b);
      carryFluidScatter(g.density,null,x-.5,y-.5,w,1/9);
    }
    for (var k=0;k<u.length;k++) {
      g.u0[k]=u[k]=wu[k]>1e-5 ? u[k]/wu[k] : 0;
      g.v0[k]=v[k]=wv[k]>1e-5 ? v[k]/wv[k] : 0;
      u[k]*=U[k]; v[k]*=V[k];
    }
    // Project out compression. Air stays at zero pressure, so a free wave
    // can leave the lip. A small density correction resists long-term drift.
    for (var j=0;j<n;j++) {
      var k=cells[j];
      drift[k]=Math.min(28,Math.max(0,g.density[k]-1.025)*30);
    }
    var passes=n>5000 ? 6 : 12;
    for (var pass=0;pass<passes;pass++) {
      for (var j=0;j<n;j++) {
        var k=cells[j];
        var delta=(u[k]-u[k+1]+v[k]-v[k+w]+drift[k])*g.factor[k];
        delta=Math.max(-pressure[k],delta); pressure[k]+=delta;
        u[k]-=delta*U[k]; u[k+1]+=delta*U[k+1];
        v[k]-=delta*V[k]; v[k+w]+=delta*V[k+w];
      }
    }
    // Wall shear dissipates motion in the shallow trough. Scale it with
    // the normal load, so a tipped vessel drains freely. Water preserves
    // more short waves and spray than the thicker mineral streams.
    var load=dt*Math.max(0,up), waterDrag=Math.exp(-6*load);
    var mineralDrag=Math.exp(-9*load),nectarDrag=Math.exp(-11*load);
    for (var i=0;i<f.n;i++) {
      var x=f.x[i]*scale,y=f.y[i]*scale, type=f.code[i]&7;
      // A single bead leaving a corner is ballistic. A nearly dry cell's
      // extrapolated faces would otherwise suspend it against gravity.
      var k=(y|0)*w+(x|0);
      if (g.density[k]<.18 || !g.factor[k]) continue;
      var flip=type===3 ? .48 : type===1 ? .56 : type===2 ? .73 : .82;
      var vx=carryFluidRead(u,x,y-.5,w)+flip*(f.u[i]-carryFluidRead(g.u0,x,y-.5,w));
      var vy=carryFluidRead(v,x-.5,y,w)+flip*(f.v[i]-carryFluidRead(g.v0,x-.5,y,w));
      var speed2=vx*vx+vy*vy, cap=speed2>360000 ? 600/Math.sqrt(speed2) : 1;
      cap*=type===3 ? nectarDrag : type===0 ? waterDrag : mineralDrag;
      f.u[i]=vx*cap; f.v[i]=vy*cap;
    }
  }

  function carryFluidReturn(b,f,i,c,s,settle) {
    if (liquidCount>=LIQUID_MAX_PARTICLES) return false;
    var px=f.x[i]+f.ox,py=f.y[i]+f.oy, dx=c*px-s*py,dy=s*px+c*py;
    var x=b.x+dx,y=b.y+dy;
    if (liquidWorldSolidAt(x,y)) {
      // The global contact mask rounds in world axes. At rest let a point
      // sitting on the shared edge choose the closest clear side of the seam.
      if (!settle) return false;
      var found=false;
      for (var radius=.5;radius<=2 && !found;radius+=.5) {
        for (var j=0;j<8;j++) {
          var sx=Math.cos(j*Math.PI/4)*radius, sy=Math.sin(j*Math.PI/4)*radius;
          var k=Math.floor(f.x[i]+c*sx+s*sy)+f.w*Math.floor(f.y[i]-s*sx+c*sy);
          if (f.mask[k]===1 || liquidWorldSolidAt(x+sx,y+sy)) continue;
          x+=sx; y+=sy; found=true; break;
        }
      }
      if (!found) return false;
    }
    var vx=(b.vx||0)+c*f.u[i]-s*f.v[i]-(b.omega||0)*dy;
    var vy=(b.vy||0)+s*f.u[i]+c*f.v[i]+(b.omega||0)*dx;
    var code=f.code[i],type=code&7;
    var slot=addLiquidParticle(type,x,y,vx/LIQUID_TIMESCALE,vy/LIQUID_TIMESCALE,code>>4);
    if (slot<0) return false;
    if (code&8) castTag(slot);
    var end=--f.n;
    f.counts[type]--; b.cargoCount=end;
    if (i!==end) {
      f.x[i]=f.x[end]; f.y[i]=f.y[end]; f.u[i]=f.u[end]; f.v[i]=f.v[end]; f.code[i]=f.code[end];
    }
    return true;
  }

  function carryFluidStep(b,dt,prevX,prevY,prevAngle) {
    var f=b.fluid;
    if (!f) return;
    // Folded travel is sealed. There is no physical arc connecting the last
    // open pose to the deployment point from which to infer acceleration.
    if (b.stowed) { f.stowed=true; return; }
    if (!(dt>0)) return;
    var a=b.angle-f.angle,c=Math.cos(a),s=Math.sin(a);
    var vx=(b.x-prevX)/dt,vy=(b.y-prevY)/dt,da=b.angle-prevAngle;
    var spin=Math.atan2(Math.sin(da),Math.cos(da))/dt;
    if (f.stowed) {
      f.vx=vx=b.vx||0; f.vy=vy=b.vy||0; f.spin=spin=b.omega||0; f.stowed=false;
    }
    var dvx=f.vx-vx,dvy=f.vy-vy+LIQUID_GRAVITY*LIQUID_TIMESCALE*LIQUID_TIMESCALE*dt;
    carryFluidSeparate(f);
    carryFluidPressure(f,dt,c*dvx+s*dvy,c*dvy-s*dvx,spin-f.spin,spin,c);
    f.vx=vx; f.vy=vy; f.spin=spin; f.time+=dt;
    var w=f.w,m=f.mask,old=f.n;
    for (var i=f.n-1;i>=0;i--) {
      var x=f.x[i],y=f.y[i],dx=f.u[i]*dt,dy=f.v[i]*dt;
      // Sweep fast drops in sub-pixel segments so a gust cannot tunnel
      // through the thinnest welded seam. Slide along the first blocked axis.
      var steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
      dx/=steps; dy/=steps;
      for (var j=0;j<steps;j++) {
        var nx=x+dx,ny=y+dy;
        if (m[(ny|0)*w+(nx|0)]===1) {
          if (m[(ny|0)*w+(x|0)]!==1) { nx=x; dx=f.u[i]=0; }
          else if (m[(y|0)*w+(nx|0)]!==1) { ny=y; dy=f.v[i]=0; }
          else { f.u[i]=f.v[i]=0; break; }
        }
        x=nx; y=ny;
        if (!m[(y|0)*w+(x|0)]) break;
      }
      f.x[i]=x; f.y[i]=y;
      if (!m[(y|0)*w+(x|0)] && !carryFluidReturn(b,f,i,c,s,false)) {
        // No world slot yet, or a rock is flush with the spilling rim.
        // Keep the parcel on the safe side of the crossing and retry.
        f.x[i]=x-dx; f.y[i]=y-dy; f.u[i]=f.v[i]=0;
      }
    }
    if (old!==f.n) liquidToolWake(b.x,b.y,b.radius+TILE);
    if (!f.n) carryFluidClear(b);
  }

  function carryFluidSettle(b) {
    var f=b.fluid;
    if (!f || b.stowed) return !f;
    var a=b.angle-f.angle,c=Math.cos(a),s=Math.sin(a),old=f.n;
    liquidToolSync();
    for (var i=f.n-1;i>=0 && liquidCount<LIQUID_MAX_PARTICLES;i--) carryFluidReturn(b,f,i,c,s,true);
    if (old!==f.n) liquidToolWake(b.x,b.y,b.radius+TILE);
    if (!f.n) carryFluidClear(b);
    return f.n===0;
  }

  // A continuous skin from the moving parcels. The colour of each splat
  // travels with its mineral. Only upward-facing free surfaces catch light.
  function carryFluidDraw(b) {
    var f=b.fluid;
    if (!f || !f.n || b.stowed) return;
    var d=1.45,w=Math.ceil(f.w/d),h=Math.ceil(f.h/d);
    if (!f.paint) {
      var canvas=document.createElement('canvas');
      canvas.width=w; canvas.height=h;
      var painter=canvas.getContext('2d');
      f.paint={canvas:canvas,ctx:painter,image:painter.createImageData(w,h),field:new Float32Array(w*h*4),lumen:new Float32Array(w*h),nectar:new Float32Array(w*h)};
    }
    var p=f.paint,a=p.field,data=p.image.data;
    a.fill(0); p.lumen.fill(0); p.nectar.fill(0);
    for (var i=0;i<f.n;i++) {
      var x=f.x[i]/d,y=f.y[i]/d,xx=x|0,yy=y|0;
      var type=f.code[i]&7, color=liquidCatalog[type].rgb;
      for (var row=yy-1;row<=yy+1;row++) {
        var yDist=Math.abs(row+.5-y);
        var wy=yDist<.5 ? .75-yDist*yDist : .5*(1.5-yDist)*(1.5-yDist);
        for (var col=xx-1;col<=xx+1;col++) {
          var xDist=Math.abs(col+.5-x);
          var weight=wy*(xDist<.5 ? .75-xDist*xDist : .5*(1.5-xDist)*(1.5-xDist));
          var k=4*(row*w+col);
          a[k]+=weight; a[k+1]+=weight*color[0]; a[k+2]+=weight*color[1]; a[k+3]+=weight*color[2];
          if (type===4) p.lumen[k>>2]+=weight;
          if (type===3) p.nectar[k>>2]+=weight;
        }
      }
    }
    var angle=b.angle-f.angle,c=Math.cos(angle),s=Math.sin(angle),stride=4*w;
    for (var k=stride;k<a.length-stride;k+=4) {
      var density=a[k];
      if (density<.08) { data[k+3]=0; continue; }
      var up=(a[k+stride]-a[k-stride])*c+(a[k+4]-a[k-4])*s;
      var edge=Math.min(1,Math.max(0,up-.25)*1.1)*Math.min(1,Math.max(0,1.64-density));
      var px=(k>>2)%w,py=((k>>2)/w)|0;
      // Probe optical depth up the world vertical, even while tipping.
      var depth=1,lo=0;
      while (depth<18) {
        var tx=Math.round(px-depth*s),ty=Math.round(py-depth*c);
        if (tx<0 || ty<0 || tx>=w || ty>=h || a[4*(ty*w+tx)]<.27) break;
        lo=depth; depth=depth*1.65+1;
      }
      for (var j=0;j<3 && depth-lo>1;j++) {
        var mid=.5*(depth+lo);
        var tx=Math.round(px-mid*s),ty=Math.round(py-mid*c);
        if (tx<0 || ty<0 || tx>=w || ty>=h || a[4*(ty*w+tx)]<.27) depth=mid;
        else lo=mid;
      }
      var shallow=Math.exp(-.05*(lo+depth));
      var light=(.76+.24*shallow)*255/density;
      var red=a[k+1]*light,green=a[k+2]*light,blue=a[k+3]*light+9;
      var lumen=p.lumen[k>>2],rare=lumen+p.nectar[k>>2];
      if (rare>.01) {
        // Same dark pigment, moving pearl highlights and bright lip as
        // mineralSurface in the global renderer, at the local film scale.
        var t=f.time,x=px*d,y=py*d,L=lumen/rare,blend=rare/density;
        var roll=Math.sin(x*.094+y*.13-t*.97)+.43*Math.cos(x*.205-y*.17+t*.63);
        var curl=Math.sin(y*.39+.38*Math.sin(x*.21-t*1.29)+1.4*roll+.54*t);
        var sheen=Math.max(0,curl-.34)*(.29+.13*shallow);
        var body=.17+.75*shallow+.08*roll, shine=255*sheen;
        var base=255*(1-sheen);
        red+=(base*(.68-.421*L+(.32+.177*L)*body)+shine*(1-.47*L)-red)*blend;
        green+=(base*(.207-.084*L+(.568-.127*L)*body)+shine*.95-green)*blend;
        blue+=(base*(.019+.571*L+(.109+.301*L)*body)+shine*(.435+.565*L)-blue)*blend;
      }
      data[k]=red+(246-red)*edge;
      data[k+1]=green+(238-green)*edge;
      data[k+2]=blue+(245-blue)*edge;
      data[k+3]=Math.min(228,Math.max(0,density-.08)*570)+edge*25;
    }
    p.ctx.putImageData(p.image,0,0);
    ctx.save(); ctx.translate(b.x,b.y); ctx.rotate(angle); ctx.imageSmoothingEnabled=true;
    ctx.drawImage(p.canvas,f.ox,f.oy,w*d,h*d); ctx.restore();
  }
