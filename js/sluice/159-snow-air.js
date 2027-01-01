  /* Local staggered-grid air solver for snow entrainment.
     Velocity advection + pressure projection, driven by the actual nozzles.
     No snow is emitted here: this field moves the existing particle mass. */
  // Each pressure solve starts from the last one's answer (warm). Ten sweeps
  // from there land as close to the exact flow as 28 from nothing did, with a
  // fifth of the leftover error. Phones take longer steps (350).
  var snowAir = { w: 64, h: 64, cell: 12, x: 0, y: 0, active: false, life: 0,
    sweeps: 10, longest: 1 / 90, warm: true,
    revision: 0, time: 0, ms: 0, peak: 0, trail: 0, divergenceBefore: 0, divergenceAfter: 0 };
  (function () {
    var n = snowAir.w * snowAir.h;
    ['u', 'v', 'tu', 'tv', 'pressure', 'divergence', 'inletU', 'inletV'].forEach(function (key) { snowAir[key] = new Float32Array(n); });
    snowAir.solid = new Uint8Array(n);
    snowAir.field = new Float32Array(n * 4);
    snowAir.grainField = new Float32Array(n * 4);
  })();
  function snowAirReset() {
    snowAir.active = false; snowAir.life = snowAir.time = snowAir.peak = snowAir.trail = 0;
    snowAir.u.fill(0); snowAir.v.fill(0); snowAir.field.fill(0); snowAir.pressure.fill(0); snowAir.revision++;
  }
  function snowAirBilerp(a, x, y) {
    x = Math.max(0, Math.min(snowAir.w - 1.001, x)); y = Math.max(0, Math.min(snowAir.h - 1.001, y));
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, i = iy * snowAir.w + ix;
    return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + snowAir.w] * (1 - fx) + a[i + snowAir.w + 1] * fx) * fy;
  }
  function snowAirShift(x, y) {
    var a = snowAir, w = a.w, h = a.h, dx = Math.round((x - a.x) / a.cell), dy = Math.round((y - a.y) / a.cell);
    if (!dx && !dy) return;
    a.tu.fill(0); a.tv.fill(0);
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var sc = c + dx, sr = r + dy;
      if (sc < 0 || sc >= w || sr < 0 || sr >= h) continue;
      a.tu[r * w + c] = a.u[sr * w + sc]; a.tv[r * w + c] = a.v[sr * w + sc];
    }
    a.u.set(a.tu); a.v.set(a.tv); a.x = x; a.y = y;
    if (!a.warm) return;
    a.tu.fill(0);
    for (r = 0; r < h; r++) for (c = 0; c < w; c++) {
      sc = c + dx; sr = r + dy;
      if (sc >= 0 && sc < w && sr >= 0 && sr < h) a.tu[r * w + c] = a.pressure[sr * w + sc];
    }
    a.pressure.set(a.tu);
  }
  function snowAirAdvect(keep, travel) {
    var a = snowAir, w = a.w, h = a.h, u = a.u, v = a.v, tu = a.tu, tv = a.tv, right = w - 1.001, floor = h - 1.001;
    for (var r = 0; r < h; r++) for (var c = 0; c < w; c++) {
      var i = r * w + c, crossV, crossU;
      if (c > 0 && c < w - 1 && r > 0 && r < h - 1) {
        // These staggered samples always lie at exact half-cell offsets.
        // Retain the bilinear arithmetic order, without clamping/flooring.
        crossV = (v[i - 1] * 0.5 + v[i] * 0.5) * 0.5 +
          (v[i + w - 1] * 0.5 + v[i + w] * 0.5) * 0.5;
        crossU = (u[i - w] * 0.5 + u[i - w + 1] * 0.5) * 0.5 +
          (u[i] * 0.5 + u[i + 1] * 0.5) * 0.5;
      } else {
        crossV = snowAirBilerp(v, c - 0.5, r + 0.5);
        crossU = snowAirBilerp(u, c + 0.5, r - 0.5);
      }
      // snowAirBilerp, written out: this pair runs for every cell and step.
      var x = Math.max(0, Math.min(right, c - u[i] * travel)), y = Math.max(0, Math.min(floor, r - crossV * travel));
      var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, k = iy * w + ix;
      tu[i] = ((u[k] * (1 - fx) + u[k + 1] * fx) * (1 - fy) + (u[k + w] * (1 - fx) + u[k + w + 1] * fx) * fy) * keep;
      x = Math.max(0, Math.min(right, c - crossU * travel)); y = Math.max(0, Math.min(floor, r - v[i] * travel));
      ix = Math.floor(x); iy = Math.floor(y); fx = x - ix; fy = y - iy; k = iy * w + ix;
      tv[i] = ((v[k] * (1 - fx) + v[k + 1] * fx) * (1 - fy) + (v[k + w] * (1 - fx) + v[k + w + 1] * fx) * fy) * keep;
    }
  }
  function snowAirWalls() {
    var a = snowAir, w = a.w;
    for (var y = 1; y < a.h; y++) for (var x = 1; x < w; x++) {
      var i = y * w + x;
      if (a.solid[i] || a.solid[i - 1]) a.u[i] = 0;
      if (a.solid[i] || a.solid[i - w]) a.v[i] = 0;
    }
  }
  function snowAirStencil() {
    var a = snowAir, w = a.w, h = a.h, s = a.solid;
    // Wall geometry is fixed across every substep of this frame.
    // Assemble each parity once: runs of cells open on all four sides (first
    // and last index, every other cell between), then the cells beside walls.
    // Same-parity cells never read each other, so the two lists can run in
    // sequence without changing Gauss-Seidel's dependency or addition order.
    var stencil = a.projectStencil;
    if (!stencil || stencil.size !== w * h) {
      stencil = a.projectStencil = { size: w * h, runs: [], edge: [], mask: [], count: [], source: new Float64Array(w * h) };
      for (var side = 0; side < 2; side++) {
        stencil.runs[side] = new Int32Array(w * h * 2);
        stencil.edge[side] = new Int32Array(w * h);
        stencil.mask[side] = new Uint8Array(w * h);
        stencil.count[side] = new Uint8Array(w * h);
      }
    }
    var runs0 = 0, runs1 = 0, edge0 = 0, edge1 = 0;
    for (var sy = 1; sy < h - 1; sy++) for (var sx = 1; sx < w - 1; sx++) {
      var si = sy * w + sx;
      if (s[si]) continue;
      var parity = (sx + sy + 1) & 1;
      var mask = (!s[si - 1] ? 1 : 0) | (!s[si + 1] ? 2 : 0) |
        (!s[si - w] ? 4 : 0) | (!s[si + w] ? 8 : 0);
      if (mask === 15) {
        var runs = stencil.runs[parity], tail = parity ? runs1 : runs0;
        if (tail && runs[tail - 1] === si - 2) runs[tail - 1] = si;
        else { runs[tail] = runs[tail + 1] = si; if (parity) runs1 += 2; else runs0 += 2; }
      }
      else if (mask) {
        var at = parity ? edge1++ : edge0++;
        stencil.edge[parity][at] = si; stencil.mask[parity][at] = mask;
        stencil.count[parity][at] = (mask & 1) + ((mask >> 1) & 1) +
          ((mask >> 2) & 1) + ((mask >> 3) & 1);
      }
    }
    stencil.runs0 = runs0; stencil.runs1 = runs1;
    stencil.edge0 = edge0; stencil.edge1 = edge1;
    return stencil;
  }
  function snowAirProject(stencil) {
    var a = snowAir, w = a.w, h = a.h, p = a.pressure, s = a.solid, d = a.divergence;
    if (!stencil) stencil = snowAirStencil();
    if (!a.warm) p.fill(0);
    var before = 0, after = 0, count = 0;
    snowAirWalls();
    for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) {
      var i = y * w + x;
      if (s[i]) { d[i] = 0; continue; }
      d[i] = a.u[i + 1] - a.u[i] + a.v[i + w] - a.v[i];
      before += d[i] * d[i]; count++;
    }
    // Red/black Gauss-Seidel, zero-pressure open border and zero normal
    // flow on solid faces. The Poisson stencil matches the MAC divergence.
    // Walking runs lets each cell reuse its left neighbour's read.
    var source = stencil.source;
    for (var c = 0; c < d.length; c++) source[c] = d[c];
    for (var iteration = 0; iteration < a.sweeps; iteration++) for (var parity = 0; parity < 2; parity++) {
      var runs = stencil.runs[parity], edges = stencil.edge[parity];
      var masks = stencil.mask[parity], counts = stencil.count[parity];
      var runN = parity ? stencil.runs1 : stencil.runs0, edgeN = parity ? stencil.edge1 : stencil.edge0;
      for (var n = 0; n < runN; n += 2) {
        var j = runs[n], end = runs[n + 1], left = p[j - 1];
        for (; j <= end; j += 2) {
          var right = p[j + 1];
          p[j] = (left + right + p[j - w] + p[j + w] - source[j]) * 0.25;
          left = right;
        }
      }
      for (var k = 0; k < edgeN; k++) {
        var mask = masks[k], sum = 0;
        j = edges[k];
        if (mask & 1) sum += p[j - 1];
        if (mask & 2) sum += p[j + 1];
        if (mask & 4) sum += p[j - w];
        if (mask & 8) sum += p[j + w];
        p[j] = (sum - d[j]) / counts[k];
      }
    }
    for (var fy = 1; fy < h; fy++) for (var fx = 1; fx < w; fx++) {
      var k = fy * w + fx;
      if (!s[k] && !s[k - 1]) a.u[k] -= p[k] - p[k - 1];
      if (!s[k] && !s[k - w]) a.v[k] -= p[k] - p[k - w];
    }
    for (var ay = 1; ay < h - 1; ay++) for (var ax = 1; ax < w - 1; ax++) {
      var q = ay * w + ax;
      if (s[q]) continue;
      var div = a.u[q + 1] - a.u[q] + a.v[q + w] - a.v[q]; after += div * div;
    }
    a.divergenceBefore = Math.sqrt(before / Math.max(1, count));
    a.divergenceAfter = Math.sqrt(after / Math.max(1, count));
  }
  var snowAirNozzleOps = new Float64Array(0);
  // Running totals of solid cells, for constant-time box counts.
  var snowAirWallSums = null;
  function snowAirWallCounts() {
    var a = snowAir, w = a.w, h = a.h, sums = snowAirWallSums || (snowAirWallSums = new Int32Array((w + 1) * (h + 1)));
    for (var y = 0; y < h; y++) {
      var run = 0, at = (y + 1) * (w + 1) + 1, from = y * w;
      for (var x = 0; x < w; x++) { run += a.solid[from + x]; sums[at + x] = sums[at + x - w - 1] + run; }
    }
    return sums;
  }
  // Is any terrain near the box around a ray? A solid tile spans at least two
  // cell centers each way, so three cells of margin cannot miss one the ray
  // samples. The caller still walks every ray this cannot rule out.
  function snowAirMayBlock(sums, gx, gy, c, r) {
    var w = snowAir.w, h = snowAir.h, row = w + 1;
    var x0 = Math.floor(Math.min(gx, c)) - 3, x1 = Math.ceil(Math.max(gx, c)) + 4;
    var y0 = Math.floor(Math.min(gy, r)) - 3, y1 = Math.ceil(Math.max(gy, r)) + 4;
    x0 = x0 < 0 ? 0 : x0; y0 = y0 < 0 ? 0 : y0; x1 = x1 > w ? w : x1; y1 = y1 > h ? h : y1;
    return sums[y1 * row + x1] - sums[y0 * row + x1] - sums[y1 * row + x0] + sums[y0 * row + x0] !== 0;
  }
  // The solved flow, faded toward the edge of the grid, for the grains and the
  // flakes. Four thousand cells: numbers and flat arrays only (see rainScanLive).
  function snowAirExport(ox, oy, rigX, rigY, time) {
    var A = snowAir, w = A.w, h = A.h, cell = A.cell, u = A.u, v = A.v, solid = A.solid, field = A.field, grainField = A.grainField;
    var inletU = A.inletU, inletV = A.inletV, peak = 0;
    for (var by = 0; by < h; by++) for (var bx = 0; bx < w; bx++) {
      var bi = by * w + bx, f = bi * 4;
      if (solid[bi]) {
        // Solid cells export zero in every channel. Avoid evaluating the
        // wake's fade and gust functions for underground cells and the rig.
        grainField[f] = grainField[f + 1] = grainField[f + 2] = grainField[f + 3] = 0;
        field[f] = field[f + 1] = field[f + 2] = field[f + 3] = 0;
        continue;
      }
      var right = bx + 1 < w ? bi + 1 : bi, down = by + 1 < h ? bi + w : bi;
      var ux = (u[bi] + u[right]) * 0.5;
      var vy = (v[bi] + v[down]) * 0.5;
      // Fade the outer wake in world space before the finite grid ends.
      // Keep nearby flurries strong, with a rounded, gradual transition to
      // undisturbed snow instead of exposing the simulation's rectangle.
      var dx = ox + (bx + 0.5) * cell - rigX - PLAYER_W * 0.5;
      var dy = oy + (by + 0.5) * cell - rigY - PLAYER_H;
      var rx = dx / 348, ry = dy / (dy < 0 ? 235 : 530);
      var radius = Math.sqrt(Math.sqrt(rx * rx * rx * rx + ry * ry * ry * ry));
      var fade = Math.max(0, Math.min(1, (1 - radius) / 0.3));
      fade = fade * fade * (3 - 2 * fade);
      var edge = Math.max(0, Math.min(1, Math.min(bx, by, w - 1 - bx, h - 1 - by) / 4));
      edge = edge * edge * (3 - 2 * edge) * fade;
      var inletX = (inletU[bi] + inletU[right]) * 0.5;
      var inletY = (inletV[bi] + inletV[down]) * 0.5;
      grainField[f] = inletX * edge; grainField[f + 1] = inletY * edge;
      grainField[f + 2] = 1; grainField[f + 3] = 0;
      ux *= edge; vy *= edge;
      // Sample the projected flow itself. Suppressing its forward or
      // opposing components removed real return eddies and required an
      // artificial particle kick to make a plume rise behind the miner.
      // The air grid cannot resolve grain-scale turbulent lift at the
      // ground. Strong tangential flow scours exposed powder into the wall
      // jet; the resolved eddies then carry it. Keep this entrainment speed
      // separate from the projected velocity, bounded and local to a floor.
      // No lift inside solids, under ceilings, or in still air.
      var surface = 0;
      for (var below = 1; below <= 3 && by + below < h; below++) {
        if (solid[bi + below * w]) { surface = (4 - below) / 3; break; }
      }
      // Uneven gusts break up the smooth wall jet into overlapping puffs.
      // World-space phases keep them independent of the rig and camera.
      var lift = Math.min(460, Math.max(0, Math.abs(ux) - 12) * 4.8) * surface;
      if (lift !== 0) {
        // Zero scouring or no nearby floor makes the gust immaterial.
        // Preserve the original multiplication order whenever lift exists.
        var wx = ox + (bx + 0.5) * cell, wy = oy + (by + 0.5) * cell;
        var gust = 0.72 + 0.28 * Math.sin(wx * 0.17 + wy * 0.11 + time * 9.7)
          * Math.sin(wx * 0.071 - wy * 0.13 - time * 6.3);
        lift = lift * gust * edge;
      }
      field[f] = ux; field[f + 1] = vy; field[f + 2] = 1; field[f + 3] = lift;
      peak = Math.max(peak, Math.sqrt(ux * ux + vy * vy));
    }
    return peak;
  }
  function updateSnowAir(dt) {
    var a = snowAir;
    a.wind = p4WindSpeed(); a.clock = surfaceWind.age;
    if (typeof treadContactUpdate === 'function') {
      treadContactUpdate();
      a.tread = treadContact; a.pressurePatch = treadPressure;
      a.shaftX = trackShaftX;
    }
    a.surfaceY = SKY_ROWS * TILE; a.travel = surfaceWind.distance;
    a.rigX = player.x + PLAYER_W * 0.5; a.rigY = player.y + PLAYER_H;
    // Keep the wake for a siphon load poured just after the jet cuts out.
    // Leave a full grid of approach distance above a deep, empty gallery.
    // Water, smoke and the fan have separate solvers and keep running.
    if (!worldSnowEnabled || bathMode ||
        (snow.active === 0 && !snow.grains.length && !siphon.tank[5] &&
          cam.y > a.surfaceY + a.h * a.cell)) {
      if (a.active) snowAirReset();
      a.ms = 0;
      return;
    }
    var firing = player.thrusting && rocketIntensity > 0.02 && !gameOver && !gameWon;
    if (firing||p4Fan.power) a.life = 3; else a.life = Math.max(0, a.life - dt);
    if (a.life <= 0) { if (a.active) snowAirReset(); return; }
    var start = performance.now(), w = a.w, h = a.h, cell = a.cell;
    var ox = Math.floor((player.x + PLAYER_W * 0.5 - w * cell * 0.5) / cell) * cell;
    var oy = Math.floor((player.y - 228) / cell) * cell;
    if (!a.active) { a.x = ox; a.y = oy; a.u.fill(0); a.v.fill(0); }
    else snowAirShift(ox, oy);
    a.active = true; a.time += dt;
    var minerHull = player && !gameWon ? rigContactHull() : null;
    liquidWorldSolidGrid(a.solid, ox + 0.5 * cell, oy + 0.5 * cell, cell, w, h);
    var nozzles = firing ? rocketNozzles() : [], dir = rocketExhaustDir();
    // Read the same bank as the visible jets. In horizontal flight, powder
    // should stream into the exhaust's wake, not leap ahead of the miner.
    // A vertical hover keeps its two-sided wash. Ease turns through neutral
    // so an existing plume does not snap across the rig on a reversal.
    var travel = Math.max(0, Math.min(1, (Math.abs(player.vx) - 20) / 100));
    var bank = Math.max(0, Math.min(1, (Math.abs(dir.x) - 0.04) / 0.18));
    var bias = Math.max(travel, bank);
    bias = bias * bias * (3 - 2 * bias);
    var tail = Math.abs(dir.x) > 0.04 ? Math.sign(dir.x) : -Math.sign(player.vx);
    // After release, keep the fading wake's last direction until it idles.
    if (firing) a.trail += (tail * bias - a.trail) * (1 - Math.exp(-10 * dt));
    var steps = Math.max(1, Math.ceil(Math.min(dt, 0.05) / a.longest)), step = Math.min(dt, 0.05) / steps;
    // Geometry, terrain rays and inlet coefficients are constant during this
    // update. Cache Number-precision operands, retaining nozzle/cell order.
    var airLine=p4Fan.power && p4Fan.reach>14;
    if(airLine){
      nozzles=nozzles.slice();
      nozzles.push({x:p4Fan.x+14*p4Fan.dx,y:p4Fan.y+14*p4Fan.dy,line:true});
    }
    var nozzleCapacity = nozzles.length * w * h * 4;
    if (snowAirNozzleOps.length < nozzleCapacity) snowAirNozzleOps = new Float64Array(nozzleCapacity);
    var nozzleOps = snowAirNozzleOps, nozzleOpCount = 0;
    // Most rays cross open air. Count the terrain cells before the rig joins
    // them, so a ray with none near its path skips the walk along it.
    var walls = nozzles.length ? snowAirWallCounts() : null;
    if (minerHull) {
      var hx0 = Math.max(0, Math.floor((minerHull.l - ox) / cell) - 1), hx1 = Math.min(w - 1, Math.ceil((minerHull.r - ox) / cell) + 1);
      var hy0 = Math.max(0, Math.floor((minerHull.t - oy) / cell) - 1), hy1 = Math.min(h - 1, Math.ceil((minerHull.b - oy) / cell) + 1);
      for (var y = hy0; y <= hy1; y++) for (var x = hx0; x <= hx1; x++) {
        if (!a.solid[y * w + x] && rigHullContains(minerHull, ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, 0)) a.solid[y * w + x] = 1;
      }
    }
    for (var n = 0; n < nozzles.length; n++) {
        var nz = nozzles[n];
        if(nz.line)dir={x:p4Fan.dx,y:p4Fan.dy};
        // A spreading, fading downwash reaches powder far below the visible
        // flame. Each sample still needs an unobstructed path from its nozzle.
        var reach = nz.line?246:600, endX = nz.x + dir.x * reach, endY = nz.y + dir.y * reach;
        var spread = 14 + reach * 0.15;
        var c0 = Math.max(1, Math.floor((Math.min(nz.x, endX) - ox - spread) / cell));
        var c1 = Math.min(w - 2, Math.ceil((Math.max(nz.x, endX) - ox + spread) / cell));
        var r0 = Math.max(1, Math.floor((Math.min(nz.y,endY) - oy - spread) / cell));
        var r1 = Math.min(h - 2, Math.ceil((Math.max(nz.y,endY) - oy + spread) / cell));
        for (var nr = r0; nr <= r1; nr++) for (var nc = c0; nc <= c1; nc++) {
          var ni = nr * w + nc;
          if (a.solid[ni]) continue;
          var dx = ox + (nc + 0.5) * cell - nz.x, dy = oy + (nr + 0.5) * cell - nz.y;
          var along = dx * dir.x + dy * dir.y, across = dx * -dir.y + dy * dir.x;
          var width = 12 + along * 0.15;
          if (along < 0 || along > reach || Math.abs(across) > width * 2 ||
              (snowAirMayBlock(walls, (nz.x - ox) / cell, (nz.y - oy) / cell, nc, nr) && !liquidLineClear(nz.x, nz.y, nz.x + dx, nz.y + dy))) continue;
          var fade = Math.max(0, Math.min(1, (reach - along) / 140));
          var inlet = Math.exp(-across * across / (width * width)) * fade * fade;
          var force = (1 - Math.exp(-32 * step * inlet)) * (nz.line?p4Fan.power:rocketIntensity);
          var speed = (nz.line?840:1100) / (1 + along * 0.006);
          nozzleOps[nozzleOpCount++] = ni;
          nozzleOps[nozzleOpCount++] = force;
          nozzleOps[nozzleOpCount++] = dir.x * speed;
          nozzleOps[nozzleOpCount++] = dir.y * speed + player.vy * 0.15;
        }
      }
    var stencil = snowAirStencil();
    for (var sub = 0; sub < steps; sub++) {
      // Advect each velocity component from its own staggered face position.
      snowAirAdvect(Math.exp(-0.75 * step), step / cell);
      a.u.set(a.tu); a.v.set(a.tv);
      // Finite nozzle inlet. The pressure solve turns its downward momentum
      // into wall jets; advection carries their shear and returning eddies.
      for (var op = 0; op < nozzleOpCount; op += 4) {
        var ni = nozzleOps[op], force = nozzleOps[op + 1];
        a.u[ni] += (nozzleOps[op + 2] - a.u[ni]) * force;
        a.v[ni] += (nozzleOps[op + 3] - a.v[ni]) * force;
      }
      // Preserve inlet momentum before the terrain-only projection. The
      // snow boundary projects it once against terrain and the actual bed.
      if (sub === steps - 1) { a.inletU.set(a.u); a.inletV.set(a.v); }
      snowAirProject(stencil);
    }
    a.peak = snowAirExport(ox, oy, player.x, player.y, a.time);
    a.revision++; a.ms = performance.now() - start;
  }
  var snowAirSample = [0, 0, 0];
  function snowAirAt(x, y) {
    var a = snowAir, out = snowAirSample; out[0] = out[1] = out[2] = 0;
    if (!a.active) return out;
    var gx = (x - a.x) / a.cell - 0.5, gy = (y - a.y) / a.cell - 0.5;
    if (gx < 0 || gy < 0 || gx >= a.w - 1 || gy >= a.h - 1) return out;
    var ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
    for (var r = 0; r < 2; r++) for (var c = 0; c < 2; c++) {
      var i = ((iy + r) * a.w + ix + c) * 4, weight = (c ? fx : 1 - fx) * (r ? fy : 1 - fy);
      out[0] += a.field[i] * weight; out[1] += a.field[i + 1] * weight;
      out[2] += a.field[i + 3] * weight;
    }
    return out;
  }
  // The jets' air solver first runs when the rig takes off, and its first calls
  // cost several milliseconds each while the browser compiles them. Run it on
  // an idle field behind the loading screen instead. See prepareShaderWarmup.
  function snowAirRehearse() {
    if (!worldSnowEnabled || bathMode || snowAir.active) return;
    var a = snowAir, thrusting = player.thrusting, rocket = rocketIntensity, revision = a.revision;
    try {
      player.thrusting = true; rocketIntensity = 1;
      for (var i = 0; i < 14; i++) updateSnowAir(1 / 120);
    } finally {
      player.thrusting = thrusting; rocketIntensity = rocket;
      snowAirReset(); a.revision = revision;
    }
  }
