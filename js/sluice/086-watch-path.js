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
  function watchMoveFoe(e, dt, speed) {
    if (!(dt > 0)) return;
    var h = watchFoeRadius(e);
    var p = null, x0 = e.x, y0 = e.y;
    var steps = Math.ceil(dt * Math.max(75, speed / 8)), t = dt / steps;
    for (var i = 0; i < steps; i++) {
      var x = e.x, y = e.y;
      var r = Math.floor(y / TILE), c = Math.floor(x / TILE);
      var cell = r * COLS + c;
      if (!e.sky && !p && r >= SKY_ROWS - 1) {
        p = watchPathField();
        if (p) watchExplore(p, cell);
      }
      var slot = p && p.slot[cell];
      if (e.sky || !slot) {
        // Fall ballistically on entry. In a disconnected passage, wait
        // where gravity takes us until the player opens a route again.
        watchSlide(e, e.sky ? e.vx * t : 0, Math.min(550, e.vy + 830 * t) * t, h);
        if (e.sky && e.y + h >= SKY_ROWS * TILE) e.sky = false;
      } else {
        var next = p.parent[slot - 1], nr = Math.floor(next / COLS), nc = next % COLS;
        var tx = (nc + .5) * TILE, ty = (nr + .5) * TILE;
        if (next === cell) {
          // Stay inside the final cell even when the rig is right on a lip.
          tx = Math.min((c + 1) * TILE - h, Math.max(c * TILE + h, watchTargetX));
          ty = Math.min((r + 1) * TILE - h, Math.max(r * TILE + h, watchTargetY));
        } else if (r === nr && tileAt(r + 1, nc)) {
          ty = (r + 1) * TILE - h;
        } else if (nr < r || (nr > r && !e.fromSky)) {
          // Local roaches cling to the shaft. Sky arrivals drop into it.
          if (tileAt(r, c - 1)) tx = c * TILE + h;
          else if (tileAt(r, c + 1)) tx = (c + 1) * TILE - h;
        }
        var step = speed * t;
        var fall = nr > r && e.fromSky ? Math.min(550, Math.max(0, e.vy) + 830 * t) * t : step;
        watchSlide(e, Math.max(-step, Math.min(step, tx - x)),
                    Math.max(-step, Math.min(fall, ty - y)), h);
      }
      e.vx = (e.x - x) / t;
      e.vy = (e.y - y) / t;
    }
    var dx = e.x - x0, dy = e.y - y0;
    if (Math.abs(dx) > .01) e.dir = dx < 0 ? -1 : 1;
    if (Math.abs(dx) + Math.abs(dy) > .01) {
      e.angle = Math.atan2(dy, dx);
      // Keep the feet on the wall when moving vertically.
      if (Math.abs(dy) > Math.abs(dx)) {
        var side = Math.floor(e.x / TILE), level = Math.floor(e.y / TILE);
        if (tileAt(level, side - 1)) e.dir = dy > 0 ? 1 : -1;
        else if (tileAt(level, side + 1)) e.dir = dy > 0 ? -1 : 1;
      }
      e.stride = (e.stride || 0) + Math.hypot(dx, dy);
    }
  }
