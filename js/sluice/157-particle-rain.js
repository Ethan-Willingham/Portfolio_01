  /* ---- Particle rain: a bounded, collectable water cycle ---- */
  // Airborne drops use ballistic motion, then hand ONE particle to the ordinary
  // water solver on contact. No decorative rain layer or multiplied water mass.
  // Origin 3 belongs to rain and finite rain lakes. Stored lake water,
  // legacy ponds, poured water and minerals are never recycled. Scooping rain transfers it into ordinary persistent water.
  var worldRainEnabled = false;
  var RAIN_ORIGIN = 3;
  var RAIN_DROP_CAP = 1800;
  var RAIN_WATER_CAP = 6000;
  var RAIN_CPU_CAP = 2400;
  var RAIN_STORAGE_CAP = 40000; // Three finite lakes plus loose rain, including offscreen storage.
  var RAIN_DAMP_CAP = 512; // Reusable drawing masks, independent of stored moisture.
  var RAIN_DIRT_FULL = 56; // Absorbed particles per wet block. Drainage continues at capacity.
  var RAIN_DIRT_WARM = 6;  // Sun exposure before moisture starts to fall.
  var RAIN_DIRT_DRY = 72;  // Full-sun seconds to dry from saturation after warming.
  var RAIN_PLOW_CAP = 96;
  var rain = { field: particleWeatherState(), time: 0, credit: 0, scan: 0, scanDt: 0, cursor: 0, parkedCursor: 0, waterCount: 0, lakeCount: 0, climate: null,
    drops: [], impacts: [], parked: [], cells: {}, waterCells: {}, intensity: 0,
    plow: { x0: 0, x1: 0, y0: 0, y1: 0, freshUntil: 0, until: 0 },
    damp: [], dampCells: {}, dampRows: [], masks: [], nextMask: 0, emitted: 0, landed: 0, recycled: 0, absorbed: 0, primed: false, coverage: null, sideCredit: 0 };

  function rainNewWorldEnabled() {
    if (snowNewWorldEnabled()) return true;
    var q = /[?&]rain=([01])(?:&|$)/.exec(window.location.search || '');
    return q ? q[1] === '1' : !!(window.SluiceOptions && window.SluiceOptions.particleRain);
  }
  function rainReset(enabled, snowMode) {
    // Material lifetime is independent of the current front. Rain may fall
    // onto snow left by the previous storm without hiding or resetting it.
    snowReset(enabled === true);
    worldRainEnabled = enabled === true;
    rain.time = rain.credit = rain.scan = rain.scanDt = rain.cursor = rain.parkedCursor = rain.waterCount = rain.lakeCount = 0;
    rain.emitted = rain.landed = rain.recycled = rain.absorbed = 0;
    rain.drops.length = rain.impacts.length = rain.parked.length = rain.damp.length = 0;
    rain.dampCells = {}; rain.dampRows = []; rain.masks = []; rain.nextMask = 0;
    rainSoilLayer = null;
    rain.plow.freshUntil = rain.plow.until = 0;
    rain.field = particleWeatherState(); rain.cells = {}; rain.waterCells = {}; rain.primed = false; rain.coverage = null; rain.sideCredit = 0; rain.intensity = 0;
    var kind = snowMode ? 'snow' : 'rain';
    rain.climate = { phase: snowMode ? 2 : 0, elapsed: 0,
      duration: rainFrontDuration(snowMode ? 2 : 0, kind), strength: snowMode ? 0.65 : 0.75,
      kind: kind, storm: false, run: 1, first: !snowMode };
    if (typeof precipParts !== 'undefined') { precipParts = null; precipActive = 0; }
    // Reset the wet mood too when making a normal world after a rain world.
    weatherSetMood(weatherForce >= 0 ? weatherForce : snowMode ? 4 : 0, true);
  }
  function rainWeather() {
    if (weatherForce >= 0) { weatherSetMood(weatherForce, false); return; }
    var front = rain.climate, phase = front.phase;
    weatherSetMood([0, 3, front.kind === 'rain' && front.storm ? 5 : 4, 2][phase], false);
    // Clouds arrive before the shower, and clear after its last drops.
    weather.tpcp = 0;
    if (phase === 2) {
      var edge = Math.min(1, front.elapsed / 7, (front.duration - front.elapsed) / 7);
      // Broken cloud cover lets sunlight through a light flurry. The wind
      // that moves the bank also intensifies precipitation below it.
      var gust = Math.min(1,.68+Math.abs(surfaceWind.current||0)*.48+(front.storm ? .16:0));
      if(front.kind==='snow'&&!front.storm) {
        weather.tcov=.26+Math.max(0,front.strength-.5)*.95+gust*.09;
        weather.tdark=.04+Math.max(0,front.strength-.5)*.45;
      }
      weather.tpcp = front.strength * Math.max(0, edge) * gust;
      weather.twind = front.storm ? 0.85 : 0.42;
    }
  }
  function rainCell(x, y) { return Math.floor(y / 6) * (Math.ceil(COLS * TILE / 6) + 1) + Math.floor(x / 6); }

  var rainContactBounds = { cells: null, min: Infinity, max: -Infinity, deep: false };
  function rainContactCount(key) { return rainCellCount(rain.cells, key); }
  function rainWaterCount(key) { return rainCellCount(rain.waterCells, key); }
  function rainCellCount(cells, key) {
    // Falling weather usually sits above every occupied liquid cell. The
    // bounds belong to this exact completed scan; a reset or replacement
    // table takes the ordinary lookup until the next scan publishes bounds.
    var bounds = rainContactBounds, G = cells.grid;
    if (bounds.cells === rain.cells && (key < bounds.min || key > bounds.max)) return 0;
    if (!G) return cells[key] || 0;
    var across = Math.ceil(COLS * TILE / 6) + 1, row = Math.floor(key / across), col = key - row * across - G.col;
    row -= G.row;
    return col >= 0 && col < G.w && row >= 0 && row < G.h ? cells.counts[row * G.w + col] : 0;
  }

  function rainUpdatePlow() {
    if (!player || !player.onGround || gameOver || gameWon || Math.abs(player.vx) < 12) return;
    var p = rain.plow, right = player.vx > 0, feet = player.y + PLAYER_H;
    // Only the advancing track gets a small pocket. Soil behind the rig and
    // beyond the bow wave keeps draining even during sustained driving.
    p.x0 = right ? player.x + PLAYER_W - 4 : player.x - 48;
    p.x1 = right ? player.x + PLAYER_W + 48 : player.x + 4;
    p.y0 = feet - 18; p.y1 = feet + 4;
    p.freshUntil = rain.time + 0.12;
    p.until = rain.time + 0.45;
  }
  function rainPlowHolds(i) {
    var p = rain.plow, x = liquidX[i], y = liquidY[i];
    if (rain.time >= p.until || x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) return false;
    // Once the rig stops, let the moving wake finish, then resume soaking.
    // Tiny solver jitter is not motion. No particle timers or extra readbacks.
    return rain.time < p.freshUntil || liquidVX[i] * liquidVX[i] + liquidVY[i] * liquidVY[i] > 144;
  }

  // Ore replaces its tile, but the dirt or stone behind it is chosen by
  // its neighbours. Match the rendered ground, even in a mixed vein.
  function rainSoil(r, c, tile) {
    if (!tile || tile === 'wall' || tile.pondBasin || tile.type === 'stone') return false;
    if (tile.type === 'dirt') return true;
    var ore = ORES[tile.type];
    return !!(ore && ore.host && clearedKindForTile(r, c, tile) === 'dirt');
  }

  function rainDrillSpeed(r, c) {
    var m = worldRainEnabled && rain.dampCells[r * COLS + c];
    return m ? 1 + 0.5 * m.strength : 1;
  }

  // Dirt tiles can share a frozen prototype. Keep moisture by location,
  // with the average point of entry across all exposed faces.
  // Only the surface needs an update list. Deeper blocks retain moisture
  // until mined, even at the bottom of a completely open shaft.
  function rainAddSoil(key, r, c, x, y, wet, sun) {
    var m = { key: key, r: r, c: c, x: x, y: y, strength: wet, sun: sun, start: wet, stamp: rain.time };
    rain.dampCells[key] = m;
    rain.dampRows[r] = (rain.dampRows[r] || 0) + 1;
    if (r === SKY_ROWS) rain.damp.push(m);
    return m;
  }
  function rainForgetSoil(m) {
    delete rain.dampCells[m.key];
    rain.dampRows[m.r]--;
  }
  function rainShown(m) {
    // Even a spill absorbed in one scan takes a moment to spread.
    return Math.min(m.strength, m.start + (rain.time - m.stamp) * 0.85);
  }
  function rainDampEdge(r, c, face, x, y) {
    var key = r * COLS + c, m = rain.dampCells[key] || rainAddSoil(key, r, c, 0, 0, 0, 0);
    m.sun = 0;
    var wet = m.strength;
    if (wet >= 1) return;
    m.start = rainShown(m);
    var weight = 1 / (1 + wet * RAIN_DIRT_FULL);
    var px = face === 2 ? 0 : face === 3 ? TILE : x - c * TILE;
    var py = face === 0 ? 0 : face === 1 ? TILE : y - r * TILE;
    m.x += (px - m.x) * weight;
    m.y += (py - m.y) * weight;
    m.strength = Math.min(1, wet + 1 / RAIN_DIRT_FULL);
    m.stamp = rain.time;
  }
  function rainSoilExposed(c, slope) {
    var x = (c + 0.5) * TILE, y = SKY_ROWS * TILE;
    if (worldSnowEnabled && snow.bed.size && snowTouchesBed(x, y - 1, snow.bed, 2.5)) return false;
    // Trace toward the sun through the few rows above ground, independent
    // of the camera. A roof or a standing tree crown shields the soil.
    for (var row = SKY_ROWS - 1; row >= 0; row--) {
      var col = Math.floor(c + 0.5 + slope * (SKY_ROWS - row - 0.5));
      if (col < 0 || col >= COLS) break;
      if (tileAt(row, col)) return false;
    }
    if (typeof TREES !== 'undefined' && treesTune.enabled) {
      for (var i = 0; i < TREES.length; i++) {
        var tree = TREES[i];
        if (tree.st || tree.kind === TREES_KIND_SNAG) continue;
        if (Math.abs(tree.x - x - slope * (y - tree.cy)) < tree.cr * 0.8) return false;
      }
    }
    return true;
  }
  function rainDrySurface(dt) {
    var angle = computeSunElevation(timeOfDay), height = Math.sin(angle);
    var sun = height > 0.12 && weather.pcp <= 0.015 && weather.cov < 0.5
      ? dt * Math.min(1, height / 0.7) * Math.min(1, (0.5 - weather.cov) / 0.2) : 0;
    var slope = sun ? Math.cos(angle) / height : 0;
    for (var d = rain.damp.length - 1; d >= 0; d--) {
      var m = rain.damp[d], tile = tileAt(m.r, m.c);
      if (rain.dampCells[m.key] === m && rainSoil(m.r, m.c, tile)) {
        if (sun && rainSoilExposed(m.c, slope)) {
          var warm = Math.min(sun, RAIN_DIRT_WARM - m.sun);
          m.sun += warm;
          m.strength = Math.max(0, m.strength - (sun - warm) / RAIN_DIRT_DRY);
        }
        if (m.strength > 0) continue;
      }
      if (rain.dampCells[m.key] === m) rainForgetSoil(m);
      rain.damp[d] = rain.damp[rain.damp.length - 1]; rain.damp.pop();
    }
  }
  function rainSoakAt(x, y) {
    // Only the first few pixels touching dirt or a foundation face drain. Water above that
    // film still falls and flows through the real solver. Four cheap probes
    // include shaft walls; no neighbor search or extra GPU readback.
    // Two six-pixel films nearly close the throat of a drill cut. Inside
    // the cut, let only the layer against the carved banks soak in.
    var source = tileAt(Math.floor(y / TILE), Math.floor(x / TILE));
    var reach = source && source.bore ? LIQUID_CELL : 6;
    for (var face = 0; face < 4; face++) {
      var px = x + (face === 2 ? reach : face === 3 ? -reach : 0);
      var py = y + (face === 0 ? reach : face === 1 ? -reach : 0);
      var r = Math.floor(py / TILE), c = Math.floor(px / TILE), t = tileAt(r, c);
      if (!t || t.pondBasin || (t.type !== 'foundation' && !rainSoil(r, c, t)) || !liquidWorldSolidAt(px, py)) continue;
      if (t.type !== 'foundation') {
        // Stain the actual contact face, including the back of a bore.
        if (t.bore) rainDampEdge(r, c, -1, px, py);
        else rainDampEdge(r, c, face, x, y);
      }
      rain.absorbed++;
      return true;
    }
    return false;
  }

  // rainLakeLined checks the stepped walls and floor. A six-pixel
  // drainage probe from inside can otherwise reach only the cavity or
  // the row immediately above it. Check those tiles once per scan, so a
  // changed wall or an obstruction in a saved lake takes effect at once.
  function rainLakeInteriorClear(pond) {
    for (var c = pond.cL; c <= pond.cR; c++) {
      var depth = rainLakeDepth(pond, c);
      if (!Number.isInteger(depth) || depth < 0 || depth > pond.d) return false;
      for (var d = -1; d < depth; d++) if (tileAt(SKY_ROWS + d, c)) return false;
    }
    return true;
  }

  // How many particles each 6 px cell near the view holds: one flat window
  // that play reads, and a spare the next scan fills.
  function rainGrid() {
    return { col: 0, row: 0, w: 0, h: 0, used: 0, all: new Uint32Array(0), water: new Uint32Array(0), top: new Float32Array(0), touched: new Int32Array(0) };
  }
  var rainScanGrid = rainGrid(), rainSpareGrid = rainGrid();
  // Which lake a point is in, by column. Asking lake by lake for every drop
  // was half of the scan. rainPonds: each lake's switches and counts, by number.
  var rainLakeCols = new Int8Array(0), rainLakeFloors = new Float64Array(0);
  var rainPonds = { sealed: new Uint8Array(128), asleep: new Uint8Array(128), rain: new Int32Array(128),
    other: new Int32Array(128), arriving: new Int32Array(128), layout: [] };
  function rainLakeTable() {
    if (rainLakeCols.length !== COLS) { rainLakeCols = new Int8Array(COLS); rainLakeFloors = new Float64Array(COLS); }
    rainLakeCols.fill(-1); rainLakeFloors.fill(-Infinity);
    for (var n = 0; n < surfacePonds.length && n < 127; n++) {
      rainPonds.sealed[n] = surfacePonds[n].rainSealed ? 1 : 0; rainPonds.asleep[n] = surfacePonds[n].rainAsleep ? 1 : 0;
      rainPonds.rain[n] = rainPonds.other[n] = rainPonds.arriving[n] = 0;
      rainPonds.layout[n] = null;
    }
    for (var p = surfacePonds.length - 1; p >= 0; p--) {
      var pond = surfacePonds[p];
      if (!pond.rainFed || p > 126) continue;
      for (var c = Math.max(0, pond.cL); c <= pond.cR && c < COLS; c++) {
        rainLakeCols[c] = p; rainLakeFloors[c] = (SKY_ROWS + rainLakeDepth(pond, c)) * TILE;
      }
    }
  }
  // The two loops that see every drop, thirty thousand of them near a lake.
  // Numbers and flat arrays only: when a rare case first turned up inside, the
  // browser dropped the compiled loop and ran a slow one, eight times as long.
  // Drops that need more thought are only listed, last first, with 1 for one
  // that drew the lot to soak in and 2 for one that has yet to draw.
  var rainWindow = new Float64Array(9), rainTally = new Int32Array(3), rainPicks = new Int32Array(256), rainPickSoaks = new Uint8Array(256);
  // Tiles that drink water (rainSoakAt), one byte each. Most drops that draw the
  // lot touch none of them, and a lake dug open from below has thousands.
  var rainDry = new Uint8Array(0), rainDryWorld = null;
  function rainDryTile(r, c) {
    var t = world[r] && world[r][c];
    return t && !t.pondBasin && (t.type === 'foundation' || rainSoil(r, c, t)) ? 1 : 0;
  }
  function rainDryReady() {
    if (rainDryWorld === world && rainDry.length === TOTAL_ROWS * COLS) return;
    if (rainDry.length !== TOTAL_ROWS * COLS) rainDry = new Uint8Array(TOTAL_ROWS * COLS);
    for (var r = 0; r < TOTAL_ROWS; r++) for (var c = 0; c < COLS; c++) rainDry[r * COLS + c] = rainDryTile(r, c);
    rainDryWorld = world;
  }
  function rainRefreshTile(r, c) {
    if (r < 0 || r >= TOTAL_ROWS || c < 0 || c >= COLS) return;
    var key = r * COLS + c, tile = world[r] && world[r][c];
    if (rain.dampCells[key] && !rainSoil(r, c, tile)) rainForgetSoil(rain.dampCells[key]);
    if (rainDryWorld === world) rainDry[key] = rainDryTile(r, c);
  }
  // Removing the last stone beside a vein can expose absorbent soil.
  function rainNoteTile(r, c) {
    if (rainSoilLayer) rainSoilLayer.clip = null;
    rainRefreshTile(r, c);
    rainRefreshTile(r - 1, c); rainRefreshTile(r + 1, c);
    rainRefreshTile(r, c - 1); rainRefreshTile(r, c + 1);
  }
  // Is a drinking tile within six pixels, up, down, left or right?
  function rainTouchesDry(dry, x, y, c, tile, across, rows) {
    var r = Math.floor(y / tile), fx = x - c * tile, fy = y - r * tile;
    if (r < 1 || r > rows - 2 || c < 1 || c > across - 2) return 1;
    return dry[(fy + 6 >= tile ? r + 1 : r) * across + c] | dry[(fy < 6 ? r - 1 : r) * across + c] |
      dry[r * across + (fx + 6 >= tile ? c + 1 : c)] | dry[r * across + (fx < 6 ? c - 1 : c)];
  }
  function rainPicksRoom() { if (rainPickSoaks.length < rainPicks.length) rainPickSoaks = new Uint8Array(rainPicks.length); }
  function rainScanLive(G, n) {
    rainPicksRoom();
    var X = liquidX, Y = liquidY, T = liquidType, O = liquidOrigin, V = rainWindow, picks = rainPicks, soaks = rainPickSoaks, found = 0;
    var x0 = V[0], y0 = V[1], x1 = V[2], y1 = V[3], soak = V[4], px0 = V[5], px1 = V[6], py0 = V[7], py1 = V[8];
    var cols = rainLakeCols, floors = rainLakeFloors, sealed = rainPonds.sealed, asleep = rainPonds.asleep, rainN = rainPonds.rain, otherN = rainPonds.other;
    var all = G.all, water = G.water, touchedCells = G.touched, touched = 0, W = G.w, row0 = G.row, col0 = G.col, count = 0, deep = 0;
    var dry = rainDry, across = COLS, rows = TOTAL_ROWS;
    var tile = TILE, last = COLS - 1, surf = SKY_ROWS * TILE, own = RAIN_ORIGIN, random = Math.random, floor = Math.floor;
    for (var i = n - 1; i >= 0; i--) {
      var type = T[i];
      if (type === 5) continue;
      var x = X[i], y = Y[i], c = floor(x / tile), lake = -1;
      if (y >= surf && c >= 0 && c <= last && y < floors[c]) lake = cols[c];
      var open = lake < 0 || sealed[lake] === 0, inside = x >= x0 && x <= x1 && y >= y0 && y <= y1, soaked = 0;
      if (type === 0) {
        if (x >= px0 && x <= px1 && y >= py0 && y <= py1) { soaks[found] = 2; picks[found++] = i; continue; }
        if (open && random() < soak) soaked = rainTouchesDry(dry, x, y, c, tile, across, rows);
      }
      if (soaked === 1 || (O[i] === own && (!inside || (lake >= 0 && asleep[lake] === 1)))) { soaks[found] = soaked; picks[found++] = i; continue; }
      if (O[i] === own) { count++; if (lake >= 0) rainN[lake]++; } else if (lake >= 0) otherN[lake]++;
      if (inside) {
        var spot = (floor(y / 6) - row0) * W + floor(x / 6) - col0;
        if (all[spot] === 0) touchedCells[touched++] = spot;
        all[spot]++;
        if (type === 0) {
          if (!water[spot] || y < G.top[spot]) G.top[spot] = y;
          if (++water[spot] >= 10) deep = 1;
        }
      }
    }
    rainTally[0] = count; rainTally[1] = touched; rainTally[2] = deep;
    return found;
  }
  function rainScanStored(list, n) {
    rainPicksRoom();
    var V = rainWindow, picks = rainPicks, soaks = rainPickSoaks, found = 0, x0 = V[0], y0 = V[1], x1 = V[2], y1 = V[3], soak = V[4];
    var cols = rainLakeCols, floors = rainLakeFloors, sealed = rainPonds.sealed, rainN = rainPonds.rain, asleep = rainPonds.asleep;
    var dry = rainDry, across = COLS, rows = TOTAL_ROWS;
    var tile = TILE, last = COLS - 1, surf = SKY_ROWS * TILE, random = Math.random, floor = Math.floor;
    for (var j = n - 2; j >= 0; j -= 2) {
      var x = list[j], y = list[j + 1], c = floor(x / tile), lake = -1, soaked = 0;
      if (y >= surf && c >= 0 && c <= last && y < floors[c]) lake = cols[c];
      if ((lake < 0 || sealed[lake] === 0) && random() < soak) soaked = rainTouchesDry(dry, x, y, c, tile, across, rows);
      if (soaked === 1 || (x >= x0 && x <= x1 && y >= y0 && y <= y1 && !(lake >= 0 && asleep[lake] === 1))) {
        if (lake >= 0) rainPonds.arriving[lake]++;
        soaks[found] = soaked; picks[found++] = j >> 1;
      } else if (lake >= 0) rainN[lake]++;
    }
    return found;
  }
  // One slow scan maintains contact occupancy and streams rain outside the
  // solver's camera window. Saved rain uses this same bounded coordinate list.
  function rainScan(dt) {
    liquidToolSync();
    var compact = typeof isMobile !== 'undefined' && isMobile;
    var gpu = liquidWGPU && liquidWGPU.simActive;
    var count = 0, held = 0, margin = compact ? 144 : 220;
    var minCell = Infinity, maxCell = -Infinity, deep = false;
    // Exponential removal gives the same drainage per second at any frame
    // rate. Individual subpixel particles disappear over several scans, so
    // a puddle subsides instead of an entire tile's water blinking away.
    var soakChance = 1 - Math.exp(-5.5 * (dt || 0));
    var x0 = cam.x - margin, x1 = cam.x + screenW + margin;
    var y0 = cam.y - margin, y1 = cam.y + screenH + margin;
    rain.lakeCount = 0;
    for (var p = 0; p < surfacePonds.length; p++) {
      var pond = surfacePonds[p];
      if (!pond.rainFed) continue;
      var mixed = pond.otherCount > 0;
      pond.rainCount = pond.otherCount = 0;
      var stored = mineralLiquidParkedSampleRect(pond.cL * TILE, SKY_ROWS * TILE,
        (pond.cR + 1) * TILE, (SKY_ROWS + pond.d) * TILE);
      for (var kind = 0; kind < stored.length; kind++) pond.otherCount += stored[kind];
      pond.catchable = rainLakeLined(pond);
      pond.rainSealed = pond.catchable && rainLakeInteriorClear(pond);
      // The solver's broad window spans both town lakes. Store intact basins
      // until they reach the weather strip, then keep them awake a little
      // farther on departure so a turn at the bank can't churn the whole lake.
      // Leave breached or mixed basins on the broad window. Loose drops
      // and the slower desktop CPU refill keep their usual margins.
      var wasNear = pond.rainNear, lead = wasNear ? 256 : 160;
      pond.rainNear = pond.cL * TILE < cam.x + screenW + lead && (pond.cR + 1) * TILE > cam.x - lead;
      pond.rainAsleep = !compact && gpu && pond.catchable && !!pond.beds &&
        !pond.rainNear && !mixed && !pond.otherCount;
      // A pour after the previous count can mix this lake just before
      // departure. Check once on exit, before parking any of its water.
      if (wasNear && pond.rainAsleep) {
        for (var q = liquidCount - 1; q >= 0; q--) {
          if (liquidOrigin[q] === RAIN_ORIGIN || liquidType[q] === 5) continue;
          if (rainLakeAt(liquidX[q], liquidY[q]) === pond) {
            pond.rainAsleep = false;
            break;
          }
        }
      }
      if (pond.rainAsleep) continue;
      // Keep a visible lake whole, matching the solver's active-region expansion.
      if (pond.filled && y0 < (SKY_ROWS + pond.d) * TILE && y1 > SKY_ROWS * TILE &&
          (!compact || (pond.cL * TILE < x1 && (pond.cR + 1) * TILE > x0))) {
        x0 = Math.min(x0, pond.cL * TILE - 8);
        x1 = Math.max(x1, (pond.cR + 1) * TILE + 8);
        // Approaching from a shaft or from the sky must include the bed
        // and the surface together, just like approaching along a bank.
        y0 = Math.min(y0, SKY_ROWS * TILE - 8);
        y1 = Math.max(y1, (SKY_ROWS + pond.d) * TILE + 8);
      }
    }
    if (rain.damp.length) rainDrySurface(dt || 0);
    var G = rainSpareGrid, W, size, surf = SKY_ROWS * TILE, plowing = rain.time < rain.plow.until;
    for (var u = 0; u < G.used; u++) G.all[G.touched[u]] = G.water[G.touched[u]] = 0;
    G.used = 0; G.col = Math.floor(x0 / 6); G.row = Math.floor(y0 / 6);
    G.w = W = Math.floor(x1 / 6) - G.col + 1; G.h = Math.floor(y1 / 6) - G.row + 1; size = W * G.h;
    if (G.all.length < size) { G.all = new Uint32Array(size); G.water = new Uint32Array(size); G.top = new Float32Array(size); G.touched = new Int32Array(size); }
    var all = G.all, water = G.water, touchedCells = G.touched, touched = 0;
    rainLakeTable();
    rainDryReady();
    var W0 = rainWindow;
    W0[0] = x0; W0[1] = y0; W0[2] = x1; W0[3] = y1; W0[4] = soakChance;
    W0[5] = plowing ? rain.plow.x0 : 1; W0[6] = plowing ? rain.plow.x1 : 0; W0[7] = rain.plow.y0; W0[8] = rain.plow.y1;
    if (rainPicks.length < liquidCount) rainPicks = new Int32Array(liquidCount * 2);
    var picks = rainScanLive(G, liquidCount), tally = rainTally;
    count = tally[0]; touched = tally[1]; deep = tally[2] === 1;
    // The few that may soak in, leave, or sit before the rig's bow wave. Later
    // slots are done with, so a removal can move the last particle into this one.
    for (var pick = 0; pick < picks; pick++) {
      var i = rainPicks[pick], x = liquidX[i], y = liquidY[i], type = liquidType[i], column = Math.floor(x / TILE);
      var lake = y >= surf && y < rainLakeFloors[column] ? rainLakeCols[column] : -1;
      var plowed = plowing && type === 0 && held < RAIN_PLOW_CAP && rainPlowHolds(i);
      if (plowed) held++;
      // Water remains absorbable after scooping/pouring. Stone lining, not
      // particle provenance or an old lake rectangle, keeps a lake sealed.
      if (type === 0 && !plowed && !(lake >= 0 && rainPonds.sealed[lake]) && (rainPickSoaks[pick] === 1 || (rainPickSoaks[pick] === 2 && Math.random() < soakChance)) && rainSoakAt(x, y)) {
        removeLiquidParticle(i); continue;
      }
      var inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
      if (liquidOrigin[i] === RAIN_ORIGIN) {
        if ((lake >= 0 && rainPonds.asleep[lake]) || !inside) {
          if (rain.parked.length < RAIN_STORAGE_CAP * 2) rain.parked.push(x, y);
          removeLiquidParticle(i);
          continue;
        }
        count++;
        if (lake >= 0) rainPonds.rain[lake]++;
      } else if (lake >= 0) rainPonds.other[lake]++;
      if (inside) {
        var spot = (Math.floor(y / 6) - G.row) * W + Math.floor(x / 6) - G.col;
        if (all[spot]++ === 0) touchedCells[touched++] = spot;
        if (type === 0) {
          if (!water[spot] || y < G.top[spot]) G.top[spot] = y;
          if (++water[spot] >= 10) deep = true;
        }
      }
    }
    G.used = touched;
    var wet = false;
    var across = Math.ceil(COLS * TILE / 6) + 1;
    for (var n = 0; n < touched; n++) {
      if (water[touchedCells[n]] >= 2) wet = true;
      var key = (G.row + Math.floor(touchedCells[n] / W)) * across + G.col + touchedCells[n] % W;
      if (key < minCell) minCell = key;
      if (key > maxCell) maxCell = key;
    }
    // A partly streamed lake collapses under gravity before the rest
    // arrives. Wake the basin together, but keep the trickle budget for
    // scattered rain and reserve headroom for the player’s tools.
    var space = Math.max(0, LIQUID_MAX_PARTICLES - liquidCount - 4096);
    var budget = 600, basinBudget = compact || gpu ? 11000 : 900;
    if (rainPicks.length < rain.parked.length / 2) rainPicks = new Int32Array(rain.parked.length);
    picks = rainScanStored(rain.parked, rain.parked.length);
    // rain[] counts the water already live or staying in storage. Only
    // settle an intact lake when all its water returns in the same scan.
    // Pours, mixed liquids and open drains keep their actual positions.
    if (picks && picks <= space) {
      var arriving = 0;
      for (p = 0; p < surfacePonds.length && p < 127; p++) arriving += rainPonds.arriving[p];
      if (arriving && arriving <= basinBudget) {
        for (p = 0; p < surfacePonds.length && p < 127; p++) {
          pond = surfacePonds[p];
          if (!rainPonds.arriving[p] || !pond.beds || !pond.rainSealed ||
              rainPonds.rain[p] || rainPonds.other[p] || pond.otherCount) continue;
          rainPonds.layout[p] = rainLakeRestRows(pond, rainPonds.arriving[p], gpu);
        }
      }
    }
    for (pick = 0; pick < picks; pick++) {
      var j = rainPicks[pick] * 2, px = rain.parked[j], py = rain.parked[j + 1], pc = Math.floor(px / TILE);
      var at = py >= surf && py < rainLakeFloors[pc] ? rainLakeCols[pc] : -1;
      // Parked rain drains as well, including spills left behind the camera.
      var gone = rainPickSoaks[pick] === 1 && rainSoakAt(px, py);
      if (!gone) {
        if (at >= 0) rainPonds.rain[at]++;
        var basin = at >= 0 && !!surfacePonds[at].beds;
        if (!space || (basin && rainPonds.asleep[at]) || (basin ? basinBudget : budget) <= 0) continue;
        if (px < x0 || px > x1 || py < y0 || py > y1) continue;
        var layout = basin && rainPonds.layout[at];
        if (layout) {
          var layer = layout[layout.length - 1];
          layer.n--;
          px = layer.x + (layer.n + 0.5) * layer.dx;
          py = layer.y;
          if (!layer.n) layout.pop();
        }
        if (liquidWorldSolidAt(px, py)) continue;
        if (addLiquidParticle(0, px, py, 0, 0, RAIN_ORIGIN) < 0) break;
        space--; count++;
        if (basin) basinBudget--; else budget--;
      }
      rain.parked[j] = rain.parked[rain.parked.length - 2];
      rain.parked[j + 1] = rain.parked[rain.parked.length - 1];
      rain.parked.length -= 2;
    }
    rain.lakeCount = 0;
    for (var each = 0; each < surfacePonds.length && each < 127; each++) if (surfacePonds[each].rainFed) {
      surfacePonds[each].rainCount = rainPonds.rain[each]; surfacePonds[each].otherCount += rainPonds.other[each];
      rain.lakeCount += rainPonds.rain[each];
    }
    rainSpareGrid = rainScanGrid; rainScanGrid = G;
    rain.cells = { grid: G, counts: all }; rain.waterCells = { grid: G, counts: water }; rain.waterCount = count;
    rainContactBounds.cells = rain.cells; rainContactBounds.min = minCell; rainContactBounds.max = maxCell; rainContactBounds.deep = deep; rainContactBounds.wet = wet;
  }

  function rainRecycle(count) {
    // A finite atmospheric reservoir: reclaim offscreen rain first, then spread
    // evaporation across live rain. Never touch any other origin or material.
    var parkedTries = Math.min(512, rain.parked.length / 2);
    while (count > 0 && parkedTries-- > 0 && rain.parked.length) {
      rain.parkedCursor %= rain.parked.length;
      var at = rain.parkedCursor; rain.parkedCursor += 2;
      if (rainLakeAt(rain.parked[at], rain.parked[at + 1])) continue;
      rain.parked[at] = rain.parked[rain.parked.length - 2];
      rain.parked[at + 1] = rain.parked[rain.parked.length - 1];
      rain.parked.length -= 2; rain.parkedCursor = at;
      count--; rain.recycled++;
    }
    var attempts = liquidCount;
    while (count > 0 && attempts-- > 0 && liquidCount) {
      rain.cursor %= liquidCount;
      var i = rain.cursor++;
      if (liquidType[i] !== 0 || liquidOrigin[i] !== RAIN_ORIGIN || rainPlowHolds(i) || rainLakeAt(liquidX[i], liquidY[i])) continue;
      removeLiquidParticle(i); rain.waterCount--; rain.recycled++; count--;
      rain.cursor--;
    }
  }

  function rainActiveLimit() { return liquidWGPU && liquidWGPU.simActive ? RAIN_WATER_CAP : RAIN_CPU_CAP; }
  function rainSpawn(x, y, size) {
    if (rain.drops.length >= RAIN_DROP_CAP || rainRoom(rainActiveLimit()) <= 0 || liquidWorldSolidAt(x, y)) return;
    if (size === undefined) size = Math.random();
    var p = { x: x, y: y, vx: p4WindSpeed() * .72,
      vy: 480 + size * 330, size: size, age: 0 };
    rain.drops.push(p); rain.emitted++; return p;
  }
  function rainImpact(x, y, wet, size) {
    if (rain.impacts.length >= 220 || Math.random() > 0.62) return;
    rain.impacts.push({ x: x, y: y, wet: wet, size: size, t: 0 });
  }
  function rainLand(p, x, y, wet, hit) {
    if (liquidCount >= LIQUID_MAX_PARTICLES - 4096) return false;
    // Use the last unobstructed point. The solver owns the splash, settling,
    // mixing, scoop transfer and rig interaction from here onward.
    if (addLiquidParticle(0, x, y, p.vx * 0.55, Math.max(-260, Math.min(260, p.vy)), RAIN_ORIGIN) < 0) return false;
    rain.waterCount++; rain.landed++;
    var lake = rainLakeAt(x, y);
    if (lake) { lake.rainCount = (lake.rainCount || 0) + 1; rain.lakeCount++; }
    if (hit) rainImpact(x, y + 2, wet, p.size);
    return true;
  }

  // Every falling drop, in one loop, like snowFlakesFall in 159. A drop falls
  // 25 px in a phone's frame, nine short steps, and nearly all of them are in
  // open air. Only a path near something solid, wet or white asks in full.
  function rainDropsFall(dt, hull, surf) {
    var drops = rain.drops, bed = snow.bed, open = surf - 10, sideR = COLS * TILE - 2;
    for (var b = 0; b < surfacePondBasins.length; b++) open = Math.min(open, surfacePondBasins[b].top * TILE - 6);
    var across = Math.ceil(COLS * TILE / 6) + 1, wetTop = rainContactBounds.cells === rain.cells ? rainContactBounds.min : -Infinity;
    var reach = snowContactRadius() * 2 + 0.01, bedTop = Infinity;
    if (worldSnowEnabled && bed.size) bedTop = bed.snowMinY === undefined ? -Infinity : bed.snowMinY - reach;
    var hl = hull ? hull.l : Infinity, hr = hull ? hull.r : -Infinity, ht = hull ? hull.t : Infinity, hb = hull ? hull.b : -Infinity;
    var ageL = cam.x - screenW, ageR = cam.x + screenW * 2, ageT = cam.y - screenH * 2;
    p4AirAll(drops);
    for (var i = drops.length - 1; i >= 0; i--) {
      var p = drops[i], x = p.x, y = p.y, air = y < surf, remove = false;
      p.age += dt;
      var vx = p.vx + ((air ? windX[i] * .72 : 0) - p.vx) * Math.min(1, dt * (air ? 1.8 : 4)), vy = p.vy;
      if (p4Fan.power) {
        var impulse = p4FanForce(x, y) * dt * 4400;
        vx += p4Fan.dx * impulse; vy += p4Fan.dy * impulse;
      }
      vy += (480 + p.size * 330 - vy) * Math.min(1, dt * 3);
      p.vx = vx; p.vy = vy;
      // A pressure wave can turn a falling drop straight back at a roof.
      var steps = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt / 3)), dx = vx * dt / steps, dy = vy * dt / steps;
      var x1 = x + dx * steps, y1 = y + dy * steps, l = x < x1 ? x : x1, rt = x < x1 ? x1 : x, t = y < y1 ? y : y1, low = y < y1 ? y1 : y;
      var clear = low < open && l >= 2 && rt < sideR && low < bedTop && (rt < hl - 1 || l > hr + 1 || low < ht - 1 || t > hb + 1) &&
        Math.floor((low + 0.01) / 6) * across + Math.floor((rt + 0.01) / 6) < wetTop;
      if (clear && low + 1.5 >= 0) {
        var c0 = Math.floor((l - 0.01) / TILE), c1 = Math.floor((rt + 0.01) / TILE), r1 = Math.floor((low + 1.51) / TILE);
        for (var r = Math.max(0, Math.floor((t + (vy < 0 ? -1.51 : 1.49)) / TILE)); r <= r1 && clear; r++) {
          var row = world[r];
          if (row) for (var c = c0; c <= c1; c++) if (row[c] !== null) clear = false;
        }
      }
      if (clear) {
        for (var s = 0; s < steps; s++) { x += dx; y += dy; }
        p.x = x; p.y = y;
        if (x >= ageL && x <= ageR && y >= ageT && p.age <= 20) continue;
        remove = true; rain.recycled++;
      } else {
        // Two partial bores can leave just a pixel of rock between
        // them. Sweep that short stretch at the cut's resolution.
        var cut = false;
        c0 = Math.floor((l - 1) / TILE); c1 = Math.floor((rt + 1) / TILE);
        r1 = Math.floor((low + 1.5) / TILE);
        for (r = Math.max(0, Math.floor((t - 1.5) / TILE)); r <= r1 && !cut; r++) {
          row = world[r];
          if (row) for (c = c0; c <= c1; c++) if (row[c] && row[c].bore) { cut = true; break; }
        }
        if (cut) {
          steps = Math.max(steps, Math.ceil(Math.hypot(vx, vy) * dt * 2));
          dx = vx * dt / steps; dy = vy * dt / steps;
        }
        for (var k = 0; k < steps; k++) {
          var nx = p.x + dx, ny = p.y + dy;
          var solid = liquidWorldSolidAt(nx, ny + 1.5) || (vy < 0 && liquidWorldSolidAt(nx, ny - 1.5)) ||
            (cut && (liquidWorldSolidAt(nx, ny) ||
            liquidWorldSolidAt(nx - 1, ny) || liquidWorldSolidAt(nx + 1, ny) || liquidWorldSolidAt(nx, ny - 1)));
          var wet = rainContactCount(rainCell(nx, ny)) >= 4;
          var rig = hull && rigHullContains(hull, nx, ny, 0);
          var snowContact = worldSnowEnabled && snowBedContact(nx, ny);
          if (solid || wet || rig || snowContact) {
            remove = rainLand(p, p.x, p.y, wet, true);
            // If the shared solver is full, retain this drop until it can enter.
            break;
          }
          p.x = nx; p.y = ny;
        }
        // Hand off shaft water at the viewport edge so the usual liquid streamer
        // carries it onward. No viewport-bottom deletion of water over a mine.
        if (!remove && p.y > cam.y + screenH + 50 && p.y >= surf && !liquidWorldSolidAt(p.x, p.y)) {
          remove = rainLand(p, p.x, p.y, false, false);
        }
        if (!remove && (p.x < 2 || p.x > sideR || p.x < ageL || p.x > ageR || p.y < ageT || p.age > 20)) {
          remove = true; rain.recycled++;
        }
      }
      if (remove) { drops[i] = drops[drops.length - 1]; drops.pop(); }
    }
  }
  function updateParticleRain(dt) {
    if (!worldRainEnabled || bathMode || PERF_DISABLE_WATER || PERF_DISABLE_WEATHER || !weatherTune.enabled) return;
    dt = Math.min(0.05, Math.max(0, dt));
    liquidToolSync();
    rain.time += dt;
    rainAdvanceWeather(dt);
    rain.intensity = weather.pcp > 0.015 ? weather.pcp : 0;
    rainUpdatePlow();
    rain.scan -= dt; rain.scanDt += dt;
    if (rain.scan <= 0) { rainScan(rain.scanDt); rain.scanDt = 0; rain.scan = 0.16; }
    var kind = weatherPrecipType(), rainIntensity = kind === 'rain' ? rain.intensity : 0;
    if (worldSnowEnabled) {
      var snowCPUAt = performance.now();
      updateSnow(dt, kind === 'snow' ? rain.intensity : 0);
      perfMark('snow.cpu', snowCPUAt);
    }
    // Both pools finish their trajectories when a front changes. Only the
    // source intensity changes; existing rain, snow and piles keep their mass.
    var gpu = liquidWGPU && liquidWGPU.simActive;
    var limit = gpu ? RAIN_WATER_CAP : RAIN_CPU_CAP;
    var surf = SKY_ROWS * TILE, sky = cam.y < surf, rect = particleWeatherRect();
    var left = rect.left, right = rect.right, top = rect.top;
    var width = Math.max(0, right - left), height = Math.max(0, rect.bottom - top);
    var wind = p4WindSpeed() * .72;
    var density = (gpu ? 760 : 280) / (1100 * 645);
    var target = sky ? Math.min(RAIN_DROP_CAP * 0.72, density * width * height) * Math.max(rainIntensity, rain.field.strength) : 0;
    var room = rainRoom(limit);
    if (room < target - rain.drops.length) rainRecycle(Math.ceil(target - rain.drops.length - room));
    particleWeatherField(rain.field, rect, rain.drops, density, RAIN_DROP_CAP, rainIntensity,
      wind, [480, 645, 810], dt, rainSpawn, function () { rain.recycled++; });
    rainCatchLakes(dt, sky, left, right, rain.field.strength, 760);
    // The rig pose is fixed through all the swept contacts in this pass.
    if (rain.drops.length) rainDropsFall(dt, player && !gameWon ? rigContactHull() : null, surf);
    for (var f = rain.impacts.length - 1; f >= 0; f--) {
      rain.impacts[f].t += dt;
      if (rain.impacts[f].t > 0.34) {
        rain.impacts[f] = rain.impacts[rain.impacts.length - 1]; rain.impacts.pop();
      }
    }
  }

  // A stain can cross a tile edge. Start at the water contact, then spread
  // into the bank. The soft outer edge stays inside the stamp at every size.
  var rainDampPixels, rainSoilLayer;
  function rainSoilKey(m, shown) {
    return (Math.ceil(shown * 48) * (TILE + 1) + Math.round(m.x)) * (TILE + 1) + Math.round(m.y);
  }
  function rainSoilMask(m, shown) {
    var key = rainSoilKey(m, shown);
    if (m.maskKey === key) return m.mask;
    if (!m.mask) {
      if (rain.masks.length < RAIN_DAMP_CAP) {
        m.mask = document.createElement('canvas');
        m.mask.width = m.mask.height = 32;
        rain.masks.push(m);
      } else {
        var old = rain.masks[rain.nextMask];
        m.mask = old.mask; old.mask = null; old.maskKey = -1;
        rain.masks[rain.nextMask] = m;
        rain.nextMask = (rain.nextMask + 1) % RAIN_DAMP_CAP;
      }
    }
    var g = m.mask.getContext('2d');
    if (!rainDampPixels) rainDampPixels = g.createImageData(32, 32);
    var level = Math.ceil(shown * 48), x0 = Math.round(m.x), y0 = Math.round(m.y);
    var reach = Math.sqrt(level / 48), inward = 0.55 * reach;
    m.cx = m.c * TILE + x0 + (TILE / 2 - x0) * inward;
    m.cy = m.r * TILE + y0 + (TILE / 2 - y0) * inward;
    var radius = 6 + 20 * reach, softness = 5 + 10 * reach;
    var strength = Math.pow(level / 48, 0.38);
    for (var i = 0; i < 1024; i++) {
      var dx = (i % 32) * 2 - 31, dy = (i >> 5) * 2 - 31;
      var dist = Math.sqrt(dx * dx + dy * dy), a = 0;
      if (dist < radius + 5) {
        var x = m.cx + dx, y = m.cy + dy;
        var grain = _voidNoise2D(x / 5, y / 5, 77);
        var edge = _voidNoise2D(x / 12, y / 12, 78) * 3.4 + grain * 1.6;
        a = (231 + grain * 22) * strength * _voidSmoothstep((radius + edge - dist) / softness);
      }
      rainDampPixels.data[i * 4 + 3] = a;
    }
    g.putImageData(rainDampPixels, 0, 0);
    m.maskKey = key;
    return m.mask;
  }

  // Cut the combined stain back to the same curved faces as the terrain.
  // Keep the paths while moisture changes. A dig invalidates them separately.
  function rainSoilClip(r0, r1, c0, c1) {
    var air = buildVoidContourPath(r0, r1, c0, c1);
    var rock = buildUnifiedStonePatchPath(r0, r1, c0, c1) || new Path2D();
    var other = new Path2D();
    if (r0 === SKY_ROWS) other.addPath(buildSurfaceVoidMouthPath(c0, c1));
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
      var t = world[r][c];
      if (!t) continue;
      if (t.type === 'stone') addOpenStoneFaces(rock, r, c);
      else if (t.pondBasin || (t.type !== 'dirt' && !(ORES[t.type] && ORES[t.type].host))) {
        other.rect(c * TILE, r * TILE, TILE, TILE);
      }
    }
    return {air:air, rock:rock, other:other};
  }

  // Combine overlapping stains before shading the ground once. This keeps
  // a soaked bank continuous without dark seams or tinting mineral sprites.
  function drawRainDamp(startRow, endRow, startCol, endCol) {
    if (!worldRainEnabled || PERF_DISABLE_WATER || PERF_DISABLE_WEATHER || !weatherTune.enabled) return;
    var layer = rainSoilLayer, count = 0, dirty = false;
    var top = TOTAL_ROWS, bottom = 0, left = COLS, right = 0;
    for (var r = Math.max(SKY_ROWS, startRow - 1); r <= Math.min(TOTAL_ROWS - 1, endRow + 1); r++) {
      if (!rain.dampRows[r]) continue;
      for (var c = Math.max(0, startCol - 1); c <= Math.min(COLS - 1, endCol + 1); c++) {
        var m = rain.dampCells[r * COLS + c];
        if (!m || lightFogFullyCovers(r, r, c, c)) continue;
        var shown = rainShown(m);
        if (shown <= 0) continue;
        if (!layer) {
          var cv = document.createElement('canvas');
          layer = rainSoilLayer = {canvas:cv, ctx:cv.getContext('2d'), marks:[], keys:[], clip:null};
        }
        // The composite can outlive a stamp evicted from the mask pool.
        var key = rainSoilKey(m, shown);
        if (layer.marks[count] !== m || layer.keys[count] !== key) dirty = true;
        layer.keys[count] = key;
        layer.marks[count++] = m;
        top = Math.min(top, r); bottom = Math.max(bottom, r);
        left = Math.min(left, c); right = Math.max(right, c);
      }
    }
    if (!count) return;
    var x = Math.max(0, left - 1) * TILE, y = Math.max(SKY_ROWS, top - 1) * TILE;
    var w = Math.min(COLS, right + 2) * TILE - x, h = Math.min(TOTAL_ROWS, bottom + 2) * TILE - y;
    var g = layer.ctx;
    if (x !== layer.x || y !== layer.y || w !== layer.canvas.width || h !== layer.canvas.height) {
      layer.x = x; layer.y = y;
      if (layer.canvas.width !== w) layer.canvas.width = w;
      if (layer.canvas.height !== h) layer.canvas.height = h;
      layer.clip = null;
    }
    if (dirty || !layer.clip || count !== layer.marks.length) {
      layer.marks.length = count;
      var clip = layer.clip || (layer.clip = rainSoilClip(Math.max(SKY_ROWS, top - 2),
        Math.min(TOTAL_ROWS - 1, bottom + 2), Math.max(0, left - 2), Math.min(COLS - 1, right + 2)));
      g.save();
      g.translate(-x, -y);
      g.clearRect(x, y, w, h);
      for (var i = 0; i < count; i++) {
        var mark = layer.marks[i], mask = rainSoilMask(mark, rainShown(mark));
        g.drawImage(mask, mark.cx - TILE, mark.cy - TILE, TILE * 2, TILE * 2);
      }
      g.globalCompositeOperation = 'destination-out';
      g.fill(clip.air); g.fill(clip.rock); g.fill(clip.other);
      g.restore();
    }
    var alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * 0.41;
    ctx.drawImage(layer.canvas, x, y);
    ctx.globalAlpha = alpha;
  }

  function drawParticleRain() {
    if (!worldRainEnabled || PERF_DISABLE_WATER || PERF_DISABLE_WEATHER || !weatherTune.enabled) return;
    var ws = dpr * worldScale, wp = weatherPalette();
    ctx.save();
    ctx.setTransform(ws, 0, 0, ws, -cam.x * ws, -cam.y * ws);
    ctx.lineCap = 'round';
    // Three optical size bands, each a single batched path. Trails run BEHIND
    // the particle, so the bright head never draws through the impact surface.
    for (var band = 0; band < 3; band++) {
      ctx.lineWidth = (0.45 + band * 0.34) / Math.max(0.7, worldScale);
      ctx.strokeStyle = wRGBA(band === 2 ? wp.rainFg : wp.rain, 0.22 + band * 0.14);
      ctx.beginPath();
      for (var i = 0; i < rain.drops.length; i++) {
        var p = rain.drops[i];
        if (Math.min(2, Math.floor(p.size * 3)) !== band) continue;
        var shutter = 0.009 + p.size * 0.012;
        ctx.moveTo(p.x - p.vx * shutter, p.y - p.vy * shutter);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
    }
    // Small impact crowns and expanding, foreshortened surface rings. These
    // are optical cues only; they never create extra water particles.
    ctx.lineWidth = 0.65 / Math.max(0.7, worldScale);
    for (var age = 0; age < 3; age++) {
      ctx.strokeStyle = wRGBA(wp.rainFg, 0.42 - age * 0.12);
      ctx.beginPath();
      for (var j = 0; j < rain.impacts.length; j++) {
        var f = rain.impacts[j], t = f.t;
        if (Math.min(2, Math.floor(t / 0.34 * 3)) !== age) continue;
        var spread = 1 + t * (19 + f.size * 15);
        var hop = Math.max(0, t * 42 - t * t * 155);
        if (f.wet) {
          ctx.moveTo(f.x + spread, f.y);
          ctx.ellipse(f.x, f.y, spread, Math.max(0.3, spread * 0.18), 0, 0, Math.PI * 2);
        }
        if (hop > 0) {
          ctx.moveTo(f.x - spread, f.y - hop);
          ctx.lineTo(f.x - spread * 0.7, f.y - hop - 1.6);
          ctx.moveTo(f.x + spread, f.y - hop);
          ctx.lineTo(f.x + spread * 0.7, f.y - hop - 1.6);
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function rainSave() {
    if (!worldRainEnabled) return { enabled: false };
    liquidToolSync();
    var water = rain.parked.slice(0, RAIN_STORAGE_CAP * 2);
    for (var i = 0; i < liquidCount && water.length < RAIN_STORAGE_CAP * 2; i++) {
      if (liquidType[i] === 0 && liquidOrigin[i] === RAIN_ORIGIN) water.push(Math.round(liquidX[i] * 4) / 4, Math.round(liquidY[i] * 4) / 4);
    }
    var soil = [];
    for (var key in rain.dampCells) {
      var m = rain.dampCells[key];
      soil.push(m.key, Math.round(m.x), Math.round(m.y), m.strength, m.sun);
    }
    return { enabled: true, mode: rain.climate.kind, snow: snowSave(), water: water, soil: soil,
      climate: { version: 3, phase: rain.climate.phase, elapsed: rain.climate.elapsed,
        duration: rain.climate.duration, strength: rain.climate.strength,
        kind: rain.climate.kind, storm: rain.climate.storm, run: rain.climate.run, first: rain.climate.first },
      sky: { cov: weather.cov, dark: weather.dark, pcp: weather.pcp, wind: weather.wind } };
  }
  function rainParkedInRect(x0, y0, x1, y1, take) {
    if (!worldRainEnabled) return 0;
    var count = 0;
    for (var i = rain.parked.length - 2; i >= 0; i -= 2) {
      var x = rain.parked[i], y = rain.parked[i + 1];
      if (x < x0 || x >= x1 || y < y0 || y >= y1) continue;
      count++;
      if (take > 0) {
        rain.parked[i] = rain.parked[rain.parked.length - 2];
        rain.parked[i + 1] = rain.parked[rain.parked.length - 1];
        rain.parked.length -= 2;
        if (count >= take) break;
      }
    }
    return count;
  }
  function rainRestore(data) {
    for (var n = liquidCount - 1; n >= 0; n--) if (liquidOrigin[n] === RAIN_ORIGIN || isSandGrain(n)) removeLiquidParticle(n);
    rainReset(!!(data && data.enabled === true), !!(data && data.mode === 'snow'));
    if (worldSnowEnabled) snowRestore(data.snow);
    if (!worldRainEnabled) return;
    var soil = data.soil;
    if (Array.isArray(soil)) {
      for (var d = 0; d + 4 < Math.min(soil.length, TOTAL_ROWS * COLS * 5); d += 5) {
        var key = soil[d], sx = soil[d + 1], sy = soil[d + 2], wet = soil[d + 3], sun = soil[d + 4];
        if (!Number.isInteger(key) || key < 0 || key >= TOTAL_ROWS * COLS || rain.dampCells[key] ||
            !Number.isInteger(sx) || sx < 0 || sx > TILE || !Number.isInteger(sy) || sy < 0 || sy > TILE ||
            !Number.isFinite(wet) || wet <= 0 || wet > 1) continue;
        var r = Math.floor(key / COLS), c = key % COLS, tile = tileAt(r, c);
        if (!rainSoil(r, c, tile)) continue;
        rainAddSoil(key, r, c, sx, sy, wet, Number.isFinite(sun) && sun > 0 ? Math.min(sun, RAIN_DIRT_WARM) : 0);
      }
    }
    var front = data.climate;
    if (front && Number.isInteger(front.phase) && front.phase >= 0 && front.phase <= 3 &&
        Number.isFinite(front.duration) && front.duration >= 1 && front.duration <= 900 &&
        Number.isFinite(front.elapsed) && front.elapsed >= 0 && front.elapsed <= front.duration &&
        Number.isFinite(front.strength) && front.strength >= 0.5 && front.strength <= 1) {
      var kind = front.kind === 'snow' || front.kind === 'rain' ? front.kind : data.mode === 'snow' ? 'snow' : 'rain';
      var duration = front.duration;
      // Old saves had only 20-24 seconds after a storm. Give their remaining
      // snow the same protected cloudy break as a newly reached aftermath.
      if (front.phase === 3) {
        if (!(front.version >= 2)) duration = front.elapsed + rainFrontDuration(3, kind);
        else if (front.version === 2 && kind === 'rain') {
          // The first mixed cycle gave rain the snow play interval too.
          // Shorten only its remaining cloud cover, preserving an earlier end.
          duration = Math.min(duration, front.elapsed + rainFrontDuration(3, kind));
        }
      }
      rain.climate = { phase: front.phase, elapsed: front.elapsed, duration: duration, strength: front.strength,
        kind: kind, storm: kind === 'rain' && front.storm === true, run: front.run === 2 ? 2 : 1, first: front.first === true };
      rainWeather();
      weather.cov = weather.tcov; weather.dark = weather.tdark;
      weather.pcp = weather.tpcp; weather.wind = weather.twind;
      var sky = data.sky;
      if (sky && ['cov', 'dark', 'pcp', 'wind'].every(function (key) {
        return Number.isFinite(sky[key]) && sky[key] >= 0 && sky[key] <= 1;
      })) { weather.cov = sky.cov; weather.dark = sky.dark; weather.pcp = sky.pcp; weather.wind = sky.wind; }
    }
    if (!Array.isArray(data.water)) return;
    for (var i = 0; i + 1 < data.water.length && rain.parked.length < RAIN_STORAGE_CAP * 2; i += 2) {
      var x = data.water[i], y = data.water[i + 1];
      if (typeof x === 'number' && typeof y === 'number' && isFinite(x) && isFinite(y) &&
          x > 0 && x < COLS * TILE && y > -20000 && y < TOTAL_ROWS * TILE) {
        // The old cached-sky system could thaw an unlanded storm patch
        // into stored water overhead. Retire that legacy weather cache;
        // turning it into physical snow would preserve the same dense wall.
        // Current saves and player-poured water are not migrated this way.
        if (data.mode === 'snow' && !(data.snow && data.snow.field) && y < SKY_ROWS * TILE - 24) {
          rain.recycled++;
        } else rain.parked.push(x, y);
      }
    }
  }
  function shaderWarmRain() {
    var enabled = worldRainEnabled, snowEnabled = worldSnowEnabled, drops = rain.drops, impacts = rain.impacts;
    try {
      worldRainEnabled = true; worldSnowEnabled = false;
      rain.drops = []; rain.impacts = [];
      for (var i = 0; i < 3; i++) {
        rain.drops.push({ x: cam.x + 40 + i * 12, y: cam.y + 60, vx: 90, vy: 650, size: i * 0.4 });
        rain.impacts.push({ x: cam.x + 80, y: cam.y + 100, size: 0.7, wet: true, t: 0.04 + i * 0.11 });
      }
      drawParticleRain();
      var c = Math.floor(cam.x / TILE) + 2;
      ctx.save();
      var ws = dpr * worldScale;
      ctx.setTransform(ws, 0, 0, ws, -cam.x * ws, -cam.y * ws);
      var mask = rainSoilMask({r:SKY_ROWS, c:c, x:TILE / 2, y:0}, 0.5);
      ctx.drawImage(mask, c * TILE, cam.y + TILE * 2, TILE * 2, TILE * 2);
      ctx.restore();
    } finally { worldRainEnabled = enabled; worldSnowEnabled = snowEnabled; rain.drops = drops; rain.impacts = impacts; }
  }
  window.__particleRain = {
    stats: function () { return { enabled: worldRainEnabled, airborne: rain.drops.length,
      water: rain.waterCount, parked: rain.parked.length / 2, emitted: rain.emitted,
      landed: rain.landed, recycled: rain.recycled, absorbed: rain.absorbed,
      dampEdges: Object.keys(rain.dampCells).length, intensity: rain.intensity, lakeWater: rain.lakeCount,
      weather: ['sunny', 'gathering', rain.climate.kind === 'snow' ? 'snow' : rain.climate.storm ? 'thunderstorm' : 'rain', 'cloudy'][rain.climate.phase],
      weatherRemaining: Math.max(0, rain.climate.duration - rain.climate.elapsed),
      mode: rain.climate.kind,
      backend: liquidWGPU && liquidWGPU.simActive ? 'webgpu' : 'cpu' }; }
  };
