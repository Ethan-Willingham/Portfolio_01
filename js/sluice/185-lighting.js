  // ====== LIGHTING / FOG OF WAR (connectivity reveal) ======
  // lightArr is the permanent, four-connected discovery map. A breakthrough
  // reaches gameplay (springs, hollows and water clipping) in the same tick.
  // Only the paint travels. Loading a mine reconstructs it fully settled.
  var lightTune = {
    enabled: 1,
    darkAlpha: 1,
    soft: 1,           // 0 keeps the instantaneous tile view for inspection
    reach: 1.5         // first rock face clear, second face in half-light
  };
  var lightArr = null, lightCols = 0, lightRev = 0;
  var lightPending = new Map();   // newly connected cells only, keyed by flat index
  var lightMotion = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');

  // The valley stops at the map edges. Lunar galleries meet on the other
  // side of the meridian. The two grids never share a bit or a pending cut.
  var lightValley;
  function lightIndex(grid, r, c) {
    if (r < 0 || r >= grid.rows) return -1;
    if (c < 0 || c >= grid.cols) {
      if (!grid.wrap) return -1;
      c = lunarCol(c);
    }
    return r * grid.cols + c;
  }

  // Breadth first, so a bend delays the light and each fork spreads at once.
  // Never walk through a shared corner. Enqueueing sets the bit exactly once.
  function lightFlood(grid, queue, animate) {
    var cols = grid.cols, arr = grid.lit, end = queue.length, steps = 0;
    var sourceR = Math.floor(queue[0] / cols), sourceC = queue[0] % cols;
    function visit(row, col) {
      var id = lightIndex(grid, row, col);
      if (id < 0 || arr[id] || !grid.air(row, id % cols)) return;
      arr[id] = 1;
      queue.push(id);
    }
    lightRev++;
    for (var i = 0; i < queue.length; i++) {
      var idx = queue[i], r = Math.floor(idx / cols), c = idx - r * cols;
      if (i === end) { end = queue.length; steps++; }
      if (animate) {
        // Round off the diamond without skipping a turn. Each step still
        // costs at least half a tile, even across the lunar seam.
        var dx = Math.abs(c - sourceC);
        if (grid.wrap) dx = Math.min(dx, cols - dx);
        var distance = steps - 0.5 * Math.min(Math.abs(r - sourceR), dx);
        grid.pending.set(idx, { cut: i === 0, age: -distance, gain: 0 });
      }
      visit(r - 1, c); visit(r + 1, c);
      visit(r, c - 1); visit(r, c + 1);
    }
    // Scale the whole wave for very long passages. A hard time cap on
    // each tile would switch the far end on in a single frame.
    if (animate) {
      var travel = Math.min(0.028, 0.52 / Math.max(1, steps));
      for (i = 0; i < queue.length; i++) grid.pending.get(queue[i]).age *= travel;
    }
  }

  function lightingInit(moon) {
    var grid;
    if (moon) {
      grid = moon.light = {
        cols:LUNAR_COLS, rows:LUNAR_FLOOR, sky:1, wrap:true, pending:new Map(),
        air:function (r,c) { return !moon.rock[r * LUNAR_COLS + c]; }
      };
    } else {
      lightPending.clear();
      lightFogCull = null;
      grid = lightValley = {
        cols:COLS, rows:TOTAL_ROWS, sky:SKY_ROWS, wrap:false, pending:lightPending,
        air:function (r,c) { return tileAt(r,c) === null; }
      };
    }
    grid.lit = new Uint8Array(grid.rows * grid.cols);
    if (!moon) { lightCols = grid.cols; lightArr = grid.lit; }
    var seeds = [];
    for (var c = 0; c < grid.cols; c++) {
      if (grid.air(0,c)) { grid.lit[c] = 1; seeds.push(c); }
    }
    lightFlood(grid, seeds, false);
  }

  // Drill, blast, erosion and dissolved tiles all use the same path.
  function lightingOnClear(r, c, moon) {
    var grid = moon ? moon.light : lightValley;
    if (!grid) return;
    var idx = lightIndex(grid, r, c), arr = grid.lit;
    if (idx < 0 || arr[idx] || !grid.air(r, idx % grid.cols)) return;
    var connected = r < grid.sky || arr[idx - grid.cols] || arr[idx + grid.cols] ||
      arr[lightIndex(grid, r, c - 1)] || arr[lightIndex(grid, r, c + 1)];
    if (!connected) {
      // A detached blast changed rock to sealed air. It must stay hidden.
      lightRev++;
      return;
    }
    arr[idx] = 1;
    lightFlood(grid, [idx], lightTune.enabled && lightTune.soft && !(lightMotion && lightMotion.matches));
  }

  function lightEase(t) {
    return t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  }

  // Game time only. Pauses, loading frames, extra redraws and tab switches
  // cannot advance a reveal. A second cut leaves every earlier front intact.
  function lightingTick(dt, moon) {
    var pending = moon ? moon.light.pending : lightPending;
    if (!pending.size || !(dt > 0)) return;
    lightRev++;
    if (!lightTune.enabled || !lightTune.soft || (lightMotion && lightMotion.matches)) {
      pending.clear();
      return;
    }
    pending.forEach(function (p, idx) {
      p.age += dt;
      var duration = p.cut ? 0.15 : 0.19;
      if (p.age >= duration) pending.delete(idx);
      else p.gain = lightEase(p.age / duration);
    });
  }

  // Springs and mineral traces ask whether a face touches known air.
  // The crisp inspection view uses these same rings for both maps.
  function litRingHit(r, c, d, grid) {
    grid = grid || lightValley;
    if (!grid) return false;
    var lit = grid.lit;
    for (var k = -d; k <= d; k++) {
      if (lit[lightIndex(grid, r-d, c+k)] || lit[lightIndex(grid, r+d, c+k)] ||
          lit[lightIndex(grid, r+k, c-d)] || lit[lightIndex(grid, r+k, c+d)]) return true;
    }
    return false;
  }

  function lightCellShade(grid, r, c, reach) {
    if (r < 0) return 0;
    var id = lightIndex(grid, r, c);
    if (id < 0) return 1;
    if (grid.air(r, id % grid.cols)) return grid.lit[id] ? 0 : 1;
    for (var d = 1; d <= Math.ceil(reach); d++) {
      if (litRingHit(r, c, d, grid)) return Math.max(0, d - reach);
    }
    return 1;
  }

  // Soft shadows use a small world-space field. Each discovered cell sheds
  // light with a rounded shoulder. Max-composition keeps a long wall as
  // bright as a short one and prevents hot seams at tunnel intersections.
  // A second, tighter footprint protects sealed air from the filtered edge.
  var LIGHT_SAMPLES = 4;
  var lightFalloff, lightSeal, lightReach;
  var lightField, lightCover, lightRows;
  function lightFootprint(radius, seal) {
    var n = LIGHT_SAMPLES, side = n * (2 * radius + 1);
    var values = new Uint16Array(side * side);
    var core = seal ? 0.42 : 0.22;
    for (var y = 0; y < side; y++) {
      var dy = Math.max(0, Math.abs(y + 0.5 - side / 2) / n - core);
      for (var x = 0; x < side; x++) {
        var dx = Math.max(0, Math.abs(x + 0.5 - side / 2) / n - core);
        var d = Math.sqrt(dx * dx + dy * dy);
        // Preserve a clear center through the filter, especially where a
        // one-block wall separates the rig from a sealed room. The extra
        // range above 255 is a lower bound on visibility after smoothing.
        // For sealed air include the half-texel that bilinear sampling
        // reaches beyond each side, even at a diagonal saddle.
        var strength = seal ? lightEase((0.98 - d) / 0.68) :
          lightEase((lightReach + 1.5 - core - d) / 2) + lightEase((1.38 - d) / 0.78);
        values[y * side + x] = Math.round(255 * strength);
      }
    }
    return { radius: radius, side: side, values: values };
  }

  function lightStamp(field, w, h, col, row, stamp, gain) {
    var x = (col - stamp.radius) * LIGHT_SAMPLES;
    var y = (row - stamp.radius) * LIGHT_SAMPLES;
    var side = stamp.side, values = stamp.values;
    var x0 = Math.max(0, -x), x1 = Math.min(side, w - x);
    var y0 = Math.max(0, -y), y1 = Math.min(side, h - y);
    for (var j = y0; j < y1; j++) {
      var k = (j + y) * w + x, line = j * side;
      for (var i = x0; i < x1; i++) {
        var v = (values[line + i] * gain + 0.5) | 0;
        if (v > field[k + i]) field[k + i] = v;
      }
    }
  }

  function lightBuildField(grid, c0, r0, bw, bh, reach) {
    if (reach !== lightReach) {
      lightReach = reach;
      lightFalloff = lightFootprint(Math.ceil(reach + 1), false);
      if (!lightSeal) lightSeal = lightFootprint(2, true);
    }
    var w = bw * LIGHT_SAMPLES, h = bh * LIGHT_SAMPLES;
    if (!lightField || lightField.length !== w * h) {
      lightField = new Uint16Array(w * h);
      lightRows = new Uint16Array(w * h);
      lightCover = new Uint8Array(w * h);
    } else {
      lightField.fill(0);
      lightCover.fill(0);
    }
    // Sources beyond the bitmap still illuminate the visible edge. The
    // window moving one tile must never change an overlapping sample.
    var pad = lightFalloff.radius;
    var left = grid.wrap ? c0 - pad : Math.max(0, c0 - pad);
    var right = grid.wrap ? c0 + bw + pad : Math.min(grid.cols, c0 + bw + pad);
    var bottom = Math.min(grid.rows, r0 + bh + pad);
    for (var r = Math.max(0, r0 - pad); r < bottom; r++) {
      for (var c = left; c < right; c++) {
        var idx = lightIndex(grid, r, c);
        if (!grid.lit[idx]) {
          if (grid.air(r, idx % grid.cols)) lightStamp(lightCover, w, h, c - c0, r - r0, lightSeal, 1);
          continue;
        }
        var p = grid.pending.size && grid.pending.get(idx);
        if (!p || p.gain > 0) lightStamp(lightField, w, h, c - c0, r - r0, lightFalloff, p ? p.gain : 1);
        // The newly drilled rock was already in view. Only previously sealed
        // air needs to hold back light from the other side of a thin wall.
        if (p && !p.cut) lightStamp(lightCover, w, h, c - c0, r - r0, lightSeal, 1 - p.gain);
      }
    }
    // Average in both axes to lose individual cell outlines, especially
    // while a wave is crossing the middle of a chamber. The one-tile pad
    // supplies the entire filter, even at a fractional viewport edge.
    var radius = LIGHT_SAMPLES - 1, diameter = 2 * radius + 1;
    for (var y = 0; y < h; y++) {
      var line = y * w, sum = 0;
      for (var x = -radius; x < w; x++) {
        var add = line + x + radius, drop = line + x - radius - 1;
        if (x + radius < w) sum += Math.min(lightField[add], 255 - lightCover[add]);
        if (x > radius) sum -= Math.min(lightField[drop], 255 - lightCover[drop]);
        if (x >= 0) lightRows[line + x] = sum;
      }
    }
    for (x = 0; x < w; x++) {
      sum = 0;
      for (y = -radius; y < h; y++) {
        if (y + radius < h) sum += lightRows[(y + radius) * w + x];
        if (y > radius) sum -= lightRows[(y - radius - 1) * w + x];
        if (y >= 0) {
          var k = y * w + x;
          var v = sum / (diameter * diameter);
          // Keep sealed air fully opaque, including the bilinear footprint.
          var light = Math.max(0, lightField[k] - 255, (v - 20) * 1.18);
          lightField[k] = Math.min(255, (255 - lightCover[k]) * 3, light);
        }
      }
    }
  }

  // Modulate only the penumbra with the cave renderer's continuous noise.
  // The strata stay in place at fractional zoom, and both endpoints remain
  // exact so the effect cannot expose a mineral inside an opaque region.
  function lightSoftShade(k, x, y) {
    var lit = lightField[k];
    if (lit === 0 || lit === 255) return lit === 0 ? 1 : 0;
    var shade = 1 - lit / 255;
    var grain = 0.76 * _voidNoise2D(x * 0.80, y * 1.37, 681) +
                0.23 * _voidNoise2D(x * 2.8, y * 3.7, 895);
    return shade + shade * (1 - shade) * grain;
  }

  var lightFogCanvas = null, lightFogCtx = null, lightFogImg = null;
  var lightFogSig = '', lightFogPrefix = null, lightFogCull = null;
  var terrainHiddenChunks = 0, terrainHiddenTiles = 0;
  function prepareDarknessOverlay(startRow, endRow, startCol, endCol, moon) {
    var grid = moon ? moon.light : lightValley;
    if (!lightTune.enabled || !grid || endRow < grid.sky || endRow < startRow || endCol < startCol) {
      lightFogCull = null;
      return false;
    }
    var n = lightTune.soft ? LIGHT_SAMPLES : 1;
    var c0 = startCol - 1, r0 = Math.max(grid.sky, startRow) - 1;
    var bw = endCol - c0 + 2, bh = endRow - r0 + 2;
    var w = bw * n, h = bh * n;
    var a = Math.round(255 * Math.max(0, Math.min(1, lightTune.darkAlpha)));
    var reach = Math.max(1, Math.min(3, lightTune.reach + (moon ? 1 : 0)));
    var sig = [c0, r0, bw, bh, lightRev, a, reach, n, grid.wrap].join(',');
    if (sig !== lightFogSig) {
      if (!lightFogCanvas) {
        lightFogCanvas = document.createElement('canvas');
        lightFogCtx = lightFogCanvas.getContext('2d');
      }
      if (!lightFogImg || lightFogImg.width !== w || lightFogImg.height !== h) {
        lightFogCanvas.width = w;
        lightFogCanvas.height = h;
        lightFogImg = lightFogCtx.createImageData(w, h);
      }
      if (n > 1) lightBuildField(grid, c0, r0, bw, bh, reach);
      var data = lightFogImg.data;
      var stride = bw + 1, prefixSize = stride * (bh + 1);
      if (!lightFogPrefix || lightFogPrefix.length !== prefixSize) lightFogPrefix = new Uint32Array(prefixSize);
      lightFogPrefix.fill(0, 0, stride);
      for (var j = 0; j < bh; j++) {
        var rr = r0 + j, visible = 0;
        lightFogPrefix[(j + 1) * stride] = 0;
        for (var i = 0; i < bw; i++) {
          var cc = c0 + i, clear = 0;
          for (var y = 0; y < n; y++) {
            var k = (j * n + y) * w + i * n;
            for (var x = 0; x < n; x++, k++) {
              var shade = rr < grid.sky ? 0 : n === 1 ? lightCellShade(grid, rr, cc, reach) :
                lightSoftShade(k, (moon ? lunarCol(cc) : cc) + (x + 0.5) / n, rr + (y + 0.5) / n);
              var alpha = Math.round(a * shade);
              // Cool reflected light between the warm face and dark shale.
              var blue = n > 1 ? 1 - shade : 0;
              data[4*k] = (moon ? 7 : 0) + 15 * blue;
              data[4*k+1] = (moon ? 10 : 0) + 23 * blue;
              data[4*k+2] = (moon ? 25 : 0) + 40 * blue;
              data[4*k+3] = alpha;
              if (alpha < 255) clear = 1;
            }
          }
          visible += clear;
          lightFogPrefix[(j + 1) * stride + i + 1] = visible + lightFogPrefix[j * stride + i + 1];
        }
      }
      lightFogCtx.putImageData(lightFogImg, 0, 0);
      lightFogSig = sig;
    }
    if (!lightFogCull) lightFogCull = {};
    lightFogCull.r = r0; lightFogCull.c = c0; lightFogCull.w = bw; lightFogCull.h = bh;
    lightFogCull.rev = lightRev; lightFogCull.arr = grid.lit; lightFogCull.reach = lightTune.reach;
    lightFogCull.target = ctx.canvas; lightFogCull.cx = cam.x; lightFogCull.cy = cam.y;
    return true;
  }

  // Count non-opaque fog texels over a rectangle in constant time. Keep two
  // extra tiles for filtered fog edges and artwork extending beyond its tile.
  // Only skip draws proven to end beneath solid black. Partial darkness,
  // disabled lighting, loading and stale visibility all retain the full path.
  function lightFogFullyCovers(r0, r1, c0, c1) {
    var b = lightFogCull;
    if (introPhase !== 'done' || !b || !lightTune.enabled || !(lightTune.darkAlpha >= 1) ||
        b.rev !== lightRev || b.arr !== lightArr || b.reach !== lightTune.reach ||
        b.target !== ctx.canvas || b.cx !== cam.x || b.cy !== cam.y) return false;
    // The fog bitmap only extends one tile past the world's hard limits.
    // Do not infer coverage for on-screen terrain beyond that bitmap.
    if (cam.x < 0 || cam.x + screenW > COLS * TILE || cam.y + screenH > TOTAL_ROWS * TILE) return false;
    var x0 = Math.max(0, c0 - 2 - b.c), x1 = Math.min(b.w, c1 + 3 - b.c);
    var y0 = Math.max(0, r0 - 2 - b.r), y1 = Math.min(b.h, r1 + 3 - b.r);
    if (x0 >= x1 || y0 >= y1) return false;
    var p = lightFogPrefix, s = b.w + 1;
    return p[y1 * s + x1] - p[y0 * s + x1] - p[y1 * s + x0] + p[y0 * s + x0] === 0;
  }

  // Keep the teeth readable where the shaded side of a sealed pocket
  // touches the cut. Only erase fog on the transparent effects layer,
  // inside the struck block and its already open approach.
  function lightDrillFace(s) {
    if (!lightFogCull || !lightTune.soft || !s || !s.bite) return;
    var d = s.drill, r = d.r - s.dy, c = d.c - s.dx;
    if (c < 0 || c >= lightCols || !lightArr[r * lightCols + c]) return;
    var strength = s.bite * (1 - lightEase(s.released / 0.16));
    if (strength <= 0) return;
    var u = s.released ? s.frontU : s.feed, v = s.released ? s.frontV : s.v;
    var x = s.x + s.dx * u - s.dy * v;
    var y = s.y + s.dy * u + s.dx * v;
    ctx.save();
    ctx.beginPath();
    ctx.rect(Math.min(d.c, c) * TILE, Math.min(d.r, r) * TILE,
      (1 + Math.abs(s.dx)) * TILE, (1 + Math.abs(s.dy)) * TILE);
    ctx.clip();
    var bit = ctx.createRadialGradient(x, y, 5, x, y, 13);
    bit.addColorStop(0, '#000');
    bit.addColorStop(1, 'transparent');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.globalAlpha = strength;
    ctx.fillStyle = bit;
    ctx.fillRect(x - 13, y - 13, 26, 26);
    ctx.restore();
  }

  function drawDarknessOverlay() {
    var b = lightFogCull;
    if (!b) return;
    ctx.save();
    ctx.imageSmoothingEnabled = !!lightTune.soft;
    ctx.drawImage(lightFogCanvas, b.c * TILE, b.r * TILE, b.w * TILE, b.h * TILE);
    ctx.restore();
  }
