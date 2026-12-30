  // One flood from the rig guides every crawler, including those still on
  // the road. The road is one tile high so a creature can't fly over rock.
  // No search or allocation until a creature or an ambush needs a route.
  var watchPath = null, watchTargetX = 0, watchTargetY = 0;
  function watchPathReset() {
    watchPath = null;
    watchTargetX = watchTargetY = 0;
  }
  function watchPathTick(dt, x, y) {
    watchTargetX = x;
    watchTargetY = y;
    if (watchPath) watchPath.age += dt;
  }

  function watchPathField() {
    var c = Math.floor(watchTargetX / TILE);
    var r = Math.max(SKY_ROWS - 1, Math.floor(watchTargetY / TILE));
    if (c < 0 || c >= COLS || r >= TOTAL_ROWS || !isFinite(c + r)) return null;
    if (tileAt(r, c) !== null) {
      // During a cut the rendered rig can enter the tile a fraction ahead
      // of the actual break. Keep the destination on an open face.
      if (r >= SKY_ROWS && tileAt(r - 1, c) === null) r--;
      else if (tileAt(r, c - 1) === null) c--;
      else if (tileAt(r, c + 1) === null) c++;
      else if (tileAt(r + 1, c) === null) r++;
      else return null;
    }
    var root = r * COLS + c, p = watchPath;
    if (!p) {
      // Direct indexing makes each enemy's lookup constant time. Only
      // clear cells reached in the last search, never the full valley.
      var cap = Math.min(65535, COLS * TOTAL_ROWS);
      p = watchPath = {
        slot: new Uint16Array(COLS * TOTAL_ROWS), cells: new Int32Array(cap),
        parent: new Int32Array(cap), depth: new Uint16Array(cap),
        viaRoad: new Uint8Array(cap), count: 0, root: -1, age: Infinity, mouth: null
      };
    }
    // Refresh a stationary search too. A bomb can open a new shortcut
    // beneath a parked rig. Discontinuous travel invalidates it at once.
    if (p.age < .4 && (p.root === root ||
        (p.age < .09 && p.slot[root] && p.depth[p.slot[root] - 1] <= 2))) return p;
    for (var i = 0; i < p.count; i++) p.slot[p.cells[i]] = 0;
    p.rev = (p.rev || 0) + 1;
    p.age = p.head = 0;
    p.root = p.cells[0] = p.parent[0] = root;
    p.count = p.slot[root] = 1;
    p.mouth = null;
    p.viaRoad[0] = r < SKY_ROWS;
    return p;
  }

  // Extend this breadth-first search only until the requested tile, depth,
  // or first shaft. A roach a few metres away never floods a cavern system.
  function watchExplore(p, dest, maxDepth) {
    while (p.head < p.count && p.count < p.cells.length) {
      if (dest != null && p.slot[dest]) break;
      if (maxDepth != null && p.depth[p.head] >= maxDepth) break;
      if (dest == null && maxDepth == null && p.mouth !== null) break;
      var i = p.head++, cell = p.cells[i];
      var c = cell % COLS, r = Math.floor(cell / COLS);
      if (p.mouth === null && r === SKY_ROWS && tileAt(r - 1, c) === null)
        p.mouth = (c + .5) * TILE;
      // Walk toward the surface first when there are equal-length paths.
      if (r >= SKY_ROWS) add(cell - COLS, r - 1, c);
      if (c > 0) add(cell - 1, r, c - 1);
      if (c + 1 < COLS) add(cell + 1, r, c + 1);
      if (r + 1 < TOTAL_ROWS) add(cell + COLS, r + 1, c);
    }
    function add(id, row, col) {
      if (p.slot[id] || p.count >= p.cells.length || tileAt(row, col) !== null) return;
      var j = p.count++;
      p.slot[id] = j + 1;
      p.cells[j] = id;
      p.parent[j] = cell;
      p.depth[j] = p.depth[i] + 1;
      p.viaRoad[j] = p.viaRoad[i] || row < SKY_ROWS;
    }
  }

  function watchShaftX() {
    var p = watchPathField();
    if (!p) return null;
    watchExplore(p);
    return p.mouth;
  }
  // In tunnel coordinates +X is along the surface and -Y points into air.
  // The signed face index also records which way the crawler was facing.
  var watchNormals=[[0,-1],[1,0],[-1,0],[0,1]];
  function watchBank(r,c,face){
    var n=watchNormals[Math.abs(face)-1];
    if(!n)return null;
    var rock=tileAt(r-n[1],c-n[0]);
    if(!rock||rock==='wall'||rock.type==='bedrock'||rock.type==='barrier'||rock.type==='jello')return null;
    return rock;
  }
  function watchPickBank(r,c){
    var face=0,score=0;
    for(var i=1;i<=4;i++){
      var tile=watchBank(r,c,i);
      if(!tile)continue;
      var rank=(tile.type==='dirt'?4:0)+(i===1?3:i===4?1:2);
      if(rank>score){score=rank;face=i;}
    }
    return face;
  }
  function watchBurrowSite(r,c,face){
    if(!watchBank(r,c,face))return null;
    var n=watchNormals[Math.abs(face)-1],sign=face>0?1:-1;
    return {r:r-n[1],c:c-n[0],nx:n[0],ny:n[1],tx:-n[1]*sign,ty:n[0]*sign,
      x:(c+.5-n[0]*.5)*TILE,y:(r+.5-n[1]*.5)*TILE,face:face};
  }
  function watchCrawlPoint(minTiles, maxTiles) {
    var p = watchPathField();
    if (!p) return null;
    watchExplore(p, null, maxTiles);
    // Sample by path length. A natural pocket behind a thin wall is
    // ineligible, even if the pocket is close to the rig in screen space.
    var total = 0, chosen = -1, row = Math.floor(p.root / COLS);
    for (var i = 1; i < p.count && p.depth[i] <= maxTiles; i++) {
      if (p.depth[i] < minTiles || p.viaRoad[i]) continue;
      var id = p.cells[i], r = Math.floor(id / COLS), c = id % COLS;
      if (r < SKY_ROWS || tileAt(r, c) !== null) continue;
      var bank=watchPickBank(r,c);
      if(!bank)continue;
      var weight = r < row ? 3 : 1;
      if (watchBank(r,c,bank).type==='dirt') weight *= 2;
      total += weight;
      if (Math.random() * total < weight) chosen = id;
    }
    return chosen < 0 ? null : {
      x: (chosen % COLS + .5) * TILE, y: (Math.floor(chosen / COLS) + .5) * TILE
    };
  }

  var WATCH_ROACH_SCALE = .82;
  function watchFoeRadius() { return 11 * WATCH_ROACH_SCALE; }
  // Check both corners of the leading edge, one axis at a time. Clipping
  // against the real rock on every short step makes a stale route harmless.
  function watchSlide(e, dx, dy, h) {
    var edge, a, b;
    if (dx) {
      edge = Math.floor((e.x + dx + (dx > 0 ? h : -h)) / TILE);
      a = Math.floor((e.y - h + .001) / TILE);
      b = Math.floor((e.y + h - .001) / TILE);
      if (tileAt(a, edge) || (b !== a && tileAt(b, edge)))
        e.x = (dx > 0 ? edge * TILE - h : (edge + 1) * TILE + h);
      else e.x += dx;
    }
    if (dy) {
      edge = Math.floor((e.y + dy + (dy > 0 ? h : -h)) / TILE);
      a = Math.floor((e.x - h + .001) / TILE);
      b = Math.floor((e.x + h - .001) / TILE);
      if (tileAt(edge, a) || (b !== a && tileAt(edge, b)))
        e.y = (dy > 0 ? edge * TILE - h : (edge + 1) * TILE + h);
      else e.y += dy;
    }
  }

  // Follow the boundary of the solid tiles expanded by the crawler's
  // half-width. There are only two exits from any exposed edge. A straight
  // run ends at the tile boundary; an inside corner ends one radius before
  // it, and an outside corner wraps one radius beyond. The resulting track
  // never cuts through a diagonal corner, or crosses empty air between banks.
  // A rim stores the AIR cell and its normal. +u follows (-ny,nx).
  function watchTurn(a, sign) {
    var c=a.c-sign*a.ny, r=a.r+sign*a.nx;
    if(tileAt(r,c))return -1;
    return tileAt(r-a.ny,c-a.nx)?0:1;
  }
  function watchRound(a, sign, turn) {
    var tx=-sign*a.ny, ty=sign*a.nx;
    if(turn>=0){a.c+=tx-turn*a.nx;a.r+=ty-turn*a.ny;}
    if(turn){a.nx=turn*tx;a.ny=turn*ty;}
  }
  function watchAlong(a,x,y) {
    return (y-(a.r+.5)*TILE)*a.nx-(x-(a.c+.5)*TILE)*a.ny;
  }
  function watchGap(a,x,y) {
    return (x-(a.c+.5)*TILE)*a.nx+(y-(a.r+.5)*TILE)*a.ny+TILE*.5;
  }

  // Recover the feet after a save, a knockback, or a change in the rock.
  // A legacy crawler saved in the centre of a one-tile tunnel gets a
  // one-time grip. Once a miner removes the support, only gravity acts.
  function watchGrip(e,h) {
    var a=e.rim, u;
    if(a&&tileAt(a.r-a.ny,a.c-a.nx)&&!tileAt(a.r,a.c)&&
       Math.abs(watchGap(a,e.x,e.y)-h)<.001){
      u=watchAlong(a,e.x,e.y);
      if(Math.abs(u)<=TILE*.5+watchTurn(a,u<0?-1:1)*h+.001)return a;
    }
    e.route=null;
    var c=Math.floor(e.x/TILE),r=Math.floor(e.y/TILE), best=null, cost=Infinity;
    var legacy=e.clinging==null&&!e.fromSky;
    for(var i=0;i<4;i++){
      var nx=watchNormals[i][0],ny=watchNormals[i][1];
      var face={r:r,c:c,nx:nx,ny:ny};
      var gap=watchGap(face,e.x,e.y), d=Math.abs(gap-h);
      if(d>.001&&!(legacy&&gap<=TILE*.5+.001&&tileAt(r+ny,c+nx)))continue;
      if(!tileAt(r-ny,c-nx)){
        // At the outer lip the final foot can still touch the last tile.
        var side=watchAlong(face,e.x,e.y)<0?-1:1;
        face.c-=side*ny;face.r+=side*nx;
        if(d>.001||!tileAt(face.r-ny,face.c-nx)||
           Math.abs(watchAlong(face,e.x,e.y))>TILE*.5+h+.001)continue;
      }
      var score=d-(nx*(e.nx||0)+ny*(e.ny||0))*.01;
      if(score<cost){cost=score;best=face;}
    }
    if(best){
      var adjust=h-watchGap(best,e.x,e.y);
      e.x+=best.nx*adjust;e.y+=best.ny*adjust;
    }
    return e.rim=best;
  }

  // The open-cell field still finds the nearest shaft and rejects sealed
  // chambers, but cells are never movement waypoints. Trace both directions
  // around THIS contour and keep the shortest route into biting distance.
  // Alternate the two probes so a close target stops both searches early.
  function watchTrace(e,a,p,h) {
    var route={rev:p.rev,x:watchTargetX,y:watchTargetY,left:0,dir:e.dir};
    var cell=a.r*COLS+a.c;
    watchExplore(p,cell);
    var slot=p.slot[cell];
    if(!slot)return route;
    // A face on the next tile can be closer to the rig than a face in
    // its own cell, especially with the rig straddling a seam.
    watchExplore(p,null,2);
    // The road has no ceiling. A sky arrival can just follow the surface
    // toward the next shaft instead of tracing the entire valley wall.
    var next=p.parent[slot-1];
    if(e.fromSky&&a.r===SKY_ROWS-1&&a.ny===-1&&watchTargetY>=SKY_ROWS*TILE&&Math.abs(next-cell)===1){
      route.dir=next-cell;
      route.left=Math.max(0,TILE+TILE*.5-route.dir*watchAlong(a,e.x,e.y));
      return route;
    }
    var best=Infinity, nearest=Infinity;
    var probes=[probe(1),probe(-1)];
    function probe(sign){
      return {r:a.r,c:a.c,nx:a.nx,ny:a.ny,sign:sign,walked:0,
        start:sign*watchAlong(a,e.x,e.y)};
    }
    // Bounded on very long valley contours. A fresh probe on the next
    // field update follows the best reachable section of the old route.
    var limit=Math.min(4096,128+p.depth[slot-1]*3);
    var targetRow=Math.floor(p.root/COLS),targetCol=p.root%COLS;
    for(var i=0;i<limit;i++){
      var live=false;
      for(var k=0;k<2;k++){
        var b=probes[k];
        if(b.walked>=best)continue;
        live=true;
        var s=b.sign, turn=watchTurn(b,s), end=TILE*.5+turn*h;
        var aim=s*watchAlong(b,watchTargetX,watchTargetY);
        var dest=Math.max(b.start,Math.min(end,aim));
        var gap=watchGap(b,watchTargetX,watchTargetY)-h;
        var distance=Math.hypot(gap,aim-dest), walked=b.walked+dest-b.start;
        var j=p.slot[b.r*COLS+b.c];
        if(j){
          // Prefer the closest actual point. Penalise detours through
          // rock so a near face behind a thin wall does not win.
          var detour=p.depth[j-1]-Math.abs(targetRow-b.r)-Math.abs(targetCol-b.c);
          var rank=Math.max(0,detour)*TILE+distance;
          if((distance<=20&&walked<best)||(best===Infinity&&rank<nearest)){
            if(distance<=20)best=walked;
            nearest=rank;route.left=walked;route.dir=s;
          }
        }
        b.walked+=end-b.start;
        watchRound(b,s,turn);
        b.start=-end;
        // The valley has no climbable sky or invisible side rails.
        if(b.r<SKY_ROWS-1||b.r>=TOTAL_ROWS||
           b.r===a.r&&b.c===a.c&&b.nx===a.nx&&b.ny===a.ny)b.walked=Infinity;
      }
      if(!live)break;
      // Two nearby walls may connect only around the far end of a
      // shaft. Before stopping across a gap, look for that long way round.
      if(i+1===limit&&best===Infinity&&(route.left<1||e.route&&e.route.reaches))limit=4096;
    }
    route.reaches=best<Infinity;
    return route;
  }

  // Sweep the body smoothly through a quarter turn around a planted foot.
  // The handedness is independent of screen direction on ceilings.
  function watchPose(e,a,u,h) {
    var side=u<0?-1:1, turn=watchTurn(a,side);
    var distance=TILE*.5+turn*h-Math.abs(u);
    var angle=Math.atan2(a.ny,a.nx);
    e.toeOffset=0;
    if(turn>0&&distance<h){
      // The body collider rounds the square corner; legs sweep an arc
      // against the actual rock with the outermost toe as their pivot.
      angle+=side*Math.atan2(h-distance,h);
      e.toeOffset=h-Math.hypot(h,h-distance);
    }else if(turn<0){
      // Lift the rear of the shell away from the wall while the front
      // feet reach around a concave turn. Ease back onto the new face.
      var blend=Math.max(0,Math.min(1,1-distance/(TILE*.5-h)));
      angle-=side*blend*Math.PI*.25;
      e.toeOffset=5.8*blend*blend*(3-2*blend);
    }
    e.nx=Math.cos(angle);e.ny=Math.sin(angle);
    e.angle=angle+e.dir*Math.PI*.5;
  }

  function watchFall(e,t,h) {
    e.clinging=false;e.rim=e.route=null;e.toeOffset=0;
    var wet=e.submerged?1:e.wet||0;
    var x=e.x,y=e.y;
    var vx=e.vx*Math.exp(-wet*5*t),vy=Math.min(550-445*wet,e.vy+(830-615*wet)*t);
    watchSlide(e,vx*t,vy*t,h);
    e.vx=(e.x-x)/t;e.vy=(e.y-y)/t;
    if(e.sky&&e.y+h>=SKY_ROWS*TILE-.001)e.sky=false;
    if(Math.abs(e.vx)+Math.abs(e.vy)>.01)e.angle=Math.atan2(e.vy,e.vx);
    if(vy>0&&e.vy<vy-.001){
      e.vx=e.vy=0;e.clinging=true;e.nx=0;e.ny=-1;
      e.angle=e.dir<0?Math.PI:0;
    }
  }

  function watchMoveFoe(e,dt,speed) {
    if(!(dt>0))return;
    var h=watchFoeRadius(e);
    var steps=Math.ceil(dt*Math.max(75,speed/8)),t=dt/steps;
    for(var i=0;i<steps;i++){
      var a=!e.sky&&e.clinging!==false&&watchGrip(e,h);
      if(!a){watchFall(e,t,h);continue;}
      e.clinging=true;
      var x=e.x,y=e.y,u=watchAlong(a,x,y);
      if(speed>0){
        var p=watchPathField(),route=e.route;
        if(p&&(!route||route.rev!==p.rev||
            route.left<TILE&&Math.abs(route.x-watchTargetX)+Math.abs(route.y-watchTargetY)>4))
          route=e.route=watchTrace(e,a,p,h);
        if(p&&route){
          var step=Math.min(speed*t,route.left);
          if(step>0){
            var sign=e.dir=route.dir, turn=watchTurn(a,sign);
            var end=TILE*.5+turn*h;
            u+=sign*step;
            e.stride=(e.stride||0)+step;
            route.left-=step;
            if(sign*u>=end){
              var over=sign*u-end;
              // Sky intruders release their grip over an open shaft.
              // A local crawler follows the wall down at its usual pace.
              if(e.fromSky&&a.ny===-1&&turn===1&&watchTargetY>y+h){
                e.x=(a.c+.5)*TILE+sign*end;
                e.vx=e.vy=0;
                watchFall(e,t,h);continue;
              }
              watchRound(a,sign,turn);
              u=sign*(over-end);
            }
            e.x=(a.c+.5)*TILE-a.nx*(TILE*.5-h)-a.ny*u;
            e.y=(a.r+.5)*TILE-a.ny*(TILE*.5-h)+a.nx*u;
          }
        }
      }
      e.vx=(e.x-x)/t;e.vy=(e.y-y)/t;
      watchPose(e,a,u,h);
    }
  }
