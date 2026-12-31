  /* ---- Passing showers and finite, stone-lined rain lakes ---- */
  function rainFrontDuration(phase, kind) {
    // Seconds of active outdoor play. Snowstorms leave a long, dry cloud
    // cover for play. Rain clears sooner.
    var ranges = [[62, 126], [35, 65], kind === 'snow' ? [90, 150] : [75, 120], kind === 'snow' ? [64, 105] : [30, 60]];
    var range = ranges[phase];
    return range[0] + Math.random() * (range[1] - range[0]);
  }
  function rainAdvanceWeather(dt) {
    if (weatherForce >= 0) return; // Keep the existing weather test controls usable.
    var front = rain.climate;
    front.elapsed += dt;
    while (front.elapsed >= front.duration) {
      front.elapsed -= front.duration;
      front.phase = (front.phase + 1) % 4;
      if (front.phase === 1) {
        // No more than two consecutive fronts of the same kind. Within that
        // bound, let the next system vary instead of replaying one sequence.
        var next = front.first ? front.kind : front.run >= 2 ? (front.kind === 'snow' ? 'rain' : 'snow') : Math.random() < 0.5 ? 'rain' : 'snow';
        front.run = front.first ? 1 : next === front.kind ? (front.run || 1) + 1 : 1;
        front.kind = next; front.first = false;
        front.storm = next === 'rain' && Math.random() < 0.55;
        front.strength = front.storm ? 0.85 + Math.random() * 0.15 : 0.65 + Math.random() * 0.15;
      }
      front.duration = rainFrontDuration(front.phase, front.kind);
      if (front.phase === 0) rain.primed = false;
    }
  }

  function rainRoom(limit) {
    var total = rain.waterCount + rain.parked.length / 2 + rain.drops.length;
    return Math.max(0, Math.min(limit - (total - rain.lakeCount), RAIN_STORAGE_CAP - total));
  }

  // Cross sections run from bank to bank. Keep each contiguous at every
  // height so that one waterline can settle across the whole catchment.
  function rainBasinSites() {
    return [
      { left: (SINGLE_TOWN && COLS===640 ? DECK_CENTER_COL-118 : Math.floor(COLS * 0.13)), beds: [1, 2, 2, 3, 2, 1], line: 7 },
      { left: DECK_CENTER_COL - 37, beds: [1, 1, 1, 1, 2, 3, 3, 2, 2, 1, 1], line: 10 },
      { left: DECK_CENTER_COL + 31, beds: [1, 1, 2, 3, 3, 2, 2, 1, 1], line: 9 }
    ];
  }

  function rainGenerateLakes() {
    var sites = rainBasinSites();
    for (var i = 0; i < sites.length; i++) {
      var site = sites[i], beds = site.beds, left = site.left, right = left + beds.length - 1;
      if (left < 2 || right >= COLS - 2) continue;
      // Stone follows the steps of the actual shoreline. Cutting away any
      // part of this shell gives water a path into the dirt below.
      for (var k = -1; k <= beds.length; k++) {
        var depth = beds[k] || 0, wall = Math.max(depth, beds[k-1] || 0, beds[k+1] || 0);
        for (var d = 0; d <= wall; d++)
          world[SKY_ROWS+d][left+k] = d < depth ? null : STONE_PROTO;
      }
      surfacePonds.push({ cL:left, cR:right, d:Math.max.apply(null, beds),
        beds:beds, line:site.line, rainFed:true, filled:false });
    }
  }

  function rainLakeAt(x, y) {
    if (y < SKY_ROWS * TILE) return null;
    var col = Math.floor(x / TILE);
    for (var p = 0; p < surfacePonds.length; p++) {
      var lake = surfacePonds[p];
      if (!lake.rainFed || col < lake.cL || col > lake.cR) continue;
      if (y < (SKY_ROWS + (lake.beds ? lake.beds[col-lake.cL] : lake.d)) * TILE) return lake;
    }
    return null;
  }

  function rainLakeDepth(lake, c) {
    if (c < lake.cL || c > lake.cR) return 0;
    return lake.beds ? lake.beds[c-lake.cL] : lake.d;
  }

  function rainLakeLined(lake) {
    // A mined floor or wall stops the offscreen approximation. The real
    // particles still fall through the opening when this bank is on screen.
    for (var c = lake.cL-1; c <= lake.cR+1; c++) {
      var depth = rainLakeDepth(lake,c);
      var end = Math.max(depth+1, rainLakeDepth(lake,c-1), rainLakeDepth(lake,c+1));
      for (var d = depth; d < end; d++) {
        var t = tileAt(SKY_ROWS+d,c);
        if (!t || t.type !== 'stone') return false;
        // A cut entering the water adds space outside the rectangular
        // resting rows. Keep those particles at their real positions.
        if (t.bore) {
          var open = drillBoreRows(SKY_ROWS + d, c);
          if (d === depth && depth && open[0]) return false;
          var sides = (rainLakeDepth(lake, c - 1) > d ? 1 : 0) |
            (rainLakeDepth(lake, c + 1) > d ? 0x80000000 : 0);
          if (sides) for (var y = 0; y < TILE; y++) if (open[y] & sides) return false;
        }
      }
    }
    return true;
  }

  // Cache the resting lattice by horizontal span, deepest first. This also
  // handles flat-bottomed lakes from existing saves. No virtual water level
  // is retained: actual active + parked particles decide the next free slot.
  function rainLakeRows(lake) {
    if (lake.layers) return lake.layers;
    var step = LIQUID_CELL * LIQUID_PDELTA, inset = step * 0.85;
    var rows = [], count = 0;
    lake.startVolume = 0;
    for (var d = lake.d; d >= 1; d--) {
      var c0 = lake.cL, c1 = lake.cR;
      while (c0 <= c1 && rainLakeDepth(lake,c0) < d) c0++;
      while (c1 >= c0 && rainLakeDepth(lake,c1) < d) c1--;
      var left = c0*TILE+inset, width = (c1-c0+1)*TILE-2*inset;
      var columns = Math.floor(width/step);
      if (columns <= 0) continue;
      var low = d*TILE-inset, high = Math.max(4,(d-1)*TILE+step-inset);
      for (var y = low; y >= high; y -= step) {
        rows.push({ base:count, n:columns, x:left, dx:width/columns, y:SKY_ROWS*TILE+y });
        count += columns;
        if (y >= lake.line) lake.startVolume = count;
      }
    }
    lake.capacity = count;
    return lake.layers = rows;
  }

  // The solver compresses water under its own weight. Uniform spacing
  // lets the deep middle drop much farther than the shelves on the first
  // few steps, sending a wave back up both banks. Estimate that compression
  // once as a parked lake returns. Keep the original rows for capacity,
  // rainfall and saves, and use exactly the number of drops still here.
  function rainLakeRestRows(lake, count, gpu) {
    var rows = rainLakeRows(lake);
    if (!rows.length || count < 2 * rows[0].n) return null;
    if (player && player.x + PLAYER_W > lake.cL * TILE && player.x < (lake.cR + 1) * TILE &&
        player.y + PLAYER_H > SKY_ROWS * TILE && player.y < (SKY_ROWS + lake.d) * TILE) return null;
    // A saved bed with separate hollows cannot share one waterline.
    var rising = false;
    for (var i = 1; i < lake.beds.length; i++) {
      if (lake.beds[i] < lake.beds[i - 1]) rising = true;
      if (rising && lake.beds[i] > lake.beds[i - 1]) return null;
    }
    var dt = LIQUID_SUBSTEP_DT * (gpu && liquidWGPU.stepScale > 1 ? liquidWGPU.stepScale : 1);
    var slope = LIQUID_DENSITY * LIQUID_GRAVITY * dt * dt / (LIQUID_CELL * LIQUID_CELL * LIQUID_PRESSURE_STIFF);
    if (!(slope > 0) || !isFinite(slope)) return null;
    var knee = gpu ? LIQUID_KNEE_W : 0;
    var top = rows[rows.length - 1].y, sizes = [], layout = [];
    // Refine the waterline from the bottom up. Invert the pressure
    // curve, including WebGPU's soft knee. The packing corrections for
    // gaps at the shelves and wall cells were fitted on the town lakes
    // with each solver. They affect placement only.
    for (var pass = 0; pass < 5; pass++) {
      var left = count;
      for (i = 0; left > 0 && i < rows.length; i++) {
        var row = rows[i], pressure = Math.max(0, row.y - top) * slope;
        var excess = pressure < knee * 0.5 ? Math.sqrt(2 * knee * pressure) : pressure + knee * 0.5;
        var packing = gpu ? 1.02 + 1.35 * excess : 1.04 + 1.65 * excess;
        sizes[i] = Math.min(left, Math.round(row.n * packing));
        left -= sizes[i];
      }
      if (left) return null; // Keep the actual positions of an overflowing lake.
      if (top === row.y) break;
      top = row.y;
    }
    for (var j = 0; j < i; j++) {
      row = rows[j];
      // Spread a partial top row across the whole span. Leave a little
      // clearance so the first collision probe misses the floor.
      layout.push({ n:sizes[j], x:row.x, dx:row.dx * row.n / sizes[j], y:row.y - 0.15 });
    }
    return layout;
  }

  function rainStoreInLake(lake, count) {
    var rows = rainLakeRows(lake);
    var occupied = (lake.rainCount || 0) + (lake.otherCount || 0);
    var room = RAIN_STORAGE_CAP - rain.waterCount - rain.parked.length / 2 - rain.drops.length;
    count = Math.max(0, Math.min(count, lake.capacity - occupied, room));
    var limit = occupied + count;
    for (var r = 0; r < rows.length && occupied < limit; r++) {
      var row = rows[r], end = Math.min(limit, row.base + row.n);
      for (; occupied < end; occupied++)
        rain.parked.push(row.x + (occupied - row.base + 0.5) * row.dx, row.y);
    }
    lake.rainCount = (lake.rainCount || 0) + count;
    rain.lakeCount += count;
    return count;
  }

  function rainSeedLakes() {
    if (!worldRainEnabled) return;
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i];
      if (!lake.rainFed) continue;
      lake.rainCount = lake.otherCount = lake.rainCredit = 0;
      rainLakeRows(lake);
      rainStoreInLake(lake, lake.startVolume);
    }
  }

  function rainCatchLakes(dt, sky, left, right, intensity, rate) {
    if (intensity === undefined) intensity = rain.intensity;
    if (rate === undefined) rate = 760;
    if (intensity <= 0) return;
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i];
      if (!lake.rainFed || !lake.catchable) continue;
      var x0 = lake.cL * TILE, x1 = (lake.cR + 1) * TILE;
      // Only the part beyond the emitted drop strip needs bookkeeping. This
      // lets lakes fill while mining without running offscreen fluid physics.
      var covered = sky ? Math.max(0, Math.min(x1, right) - Math.max(x0, left)) : 0;
      var width = x1 - x0 - covered;
      if (width <= 0) continue;
      lake.rainCredit = (lake.rainCredit || 0) + width * (rate / 1100) * intensity * dt;
      var count = Math.floor(lake.rainCredit);
      if (!count) continue;
      lake.rainCredit -= count;
      rainStoreInLake(lake, count);
    }
  }
