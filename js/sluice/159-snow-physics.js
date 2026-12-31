  /* ---- Snow weather feeding persistent WebGPU grain physics ---- */
  // Type 5 holds snow and sand. Both count against the same active and
  // stored grain budgets. Only weather deposits can melt or enter a tank.
  var worldSnowEnabled = false;
  // plenty: how much falls near the view. Only a struggling phone lowers it.
  var snow = { plenty: 1, field: particleWeatherState(), time: 0, tick: 0, credit: 0, primed: false, grains: [], parked: [], parkedSand: new Set(),
    bed: snowEmptyBed(), bedKey: null, airParked: {}, airCount: 0, coverage: null, sideCredit: 0, readbackGen: 0, active: 0, mass: 0, emitted: 0, recycled: 0, melted: 0, collected: 0, temperature: -4 };
  var snowSupportJob = null;

  function snowNewWorldEnabled() {
    var q = /[?&]snow=([01])(?:&|$)/.exec(window.location.search || '');
    if (q) return q[1] === '1';
    if (/[?&]rain=[01](?:&|$)/.test(window.location.search || '')) return false;
    return !!(window.SluiceOptions && window.SluiceOptions.particleSnow);
  }
  function snowReset(enabled) {
    worldSnowEnabled = enabled === true;
    snow.time = snow.tick = snow.credit = snow.active = snow.mass = 0;
    snow.emitted = snow.recycled = snow.melted = snow.collected = 0;
    snow.grains.length = snow.parked.length = 0;
    snow.parkedSand.clear();
    snowColumns.head = new Int32Array(0); snowColumns.count = snowColumns.turn = 0;
    snowAirReset(); snow.field = particleWeatherState();
    snow.bed = snowEmptyBed(); snow.bedKey = null; snowSupportJob = null;
    snow.airParked = {}; snow.airCount = snow.sideCredit = snow.readbackGen = 0; snow.coverage = null; snow.primed = false; snow.temperature = -4;
  }
  function snowActiveCap() { return SNOW_ACTIVE_CAP; }
  // Grains this far outside the view stay in the solver, the rest are parked.
  // Phones keep fewer (350), except in fast flight, to have the ground ready.
  var SNOW_NEAR = 180;
  function snowMargin() {
    return SNOW_NEAR < 180 ? Math.min(180, SNOW_NEAR + 0.25 * Math.max(Math.abs(player.vx), Math.abs(player.vy))) : 180;
  }
  function snowVisible(x, y) {
    var m = snowMargin();
    return x > cam.x - m && x < cam.x + screenW + m && y > cam.y - m && y < cam.y + screenH + m;
  }
  function isSandGrain(i) {
    return typeof SAND_ORIGIN === 'number' && liquidType[i] === 5 && liquidOrigin[i] === SAND_ORIGIN;
  }
  function snowStore(x, y, vx, vy, sand) {
    if (snow.parked.length >= SNOW_MASS_CAP * 4) return false;
    if (sand) snow.parkedSand.add(snow.parked.length / 4);
    snow.parked.push(x, y, vx || 0, vy || 0);
    if (snowColumns.count === snow.parked.length / 4 - 1) snowColumnLink(snowColumns.count++);
    return true;
  }
  // Stored grains, linked by column. Upkeep looks at the columns in view, not
  // at every grain in the world: a long game stores a hundred thousand.
  var snowColumns = { count: 0, turn: 0, head: new Int32Array(0), next: new Int32Array(0), prev: new Int32Array(0) };
  function snowColumnOf(k) { return Math.max(0, Math.min(COLS - 1, Math.floor(snow.parked[k * 4] / TILE))); }
  function snowColumnLink(k) {
    var S = snowColumns, c;
    if (S.head.length !== COLS) S.head = new Int32Array(COLS).fill(-1);
    if (S.next.length <= k) {
      var next = new Int32Array(Math.max(4096, k * 2)), prev = new Int32Array(next.length);
      next.set(S.next); prev.set(S.prev); S.next = next; S.prev = prev;
    }
    c = snowColumnOf(k);
    var first = S.head[c];
    S.next[k] = first; S.prev[k] = -1; S.head[c] = k;
    if (first >= 0) S.prev[first] = k;
  }
  function snowColumnUnlink(k) {
    var S = snowColumns, before = S.prev[k], after = S.next[k];
    if (before >= 0) S.next[before] = after; else S.head[snowColumnOf(k)] = after;
    if (after >= 0) S.prev[after] = before;
  }
  function snowColumnsReady() {
    // Anything that filled or emptied the list directly is picked up here.
    var S = snowColumns, n = snow.parked.length / 4;
    if (S.count === n && S.head.length === COLS) return;
    S.head = new Int32Array(COLS).fill(-1); S.count = 0;
    while (S.count < n) snowColumnLink(S.count++);
  }
  // Take stored grain k off the list. The last grain moves into its place.
  function snowUnstore(k) {
    var list = snow.parked, last = list.length / 4 - 1, S = snowColumns;
    snowColumnUnlink(k);
    snow.parkedSand.delete(k);
    if (snow.parkedSand.delete(last)) snow.parkedSand.add(k);
    if (k !== last) {
      var before = S.prev[k] = S.prev[last], after = S.next[k] = S.next[last];
      if (before >= 0) S.next[before] = k; else S.head[snowColumnOf(last)] = k;
      if (after >= 0) S.prev[after] = k;
      for (var i = 0; i < 4; i++) list[k * 4 + i] = list[last * 4 + i];
    }
    list.length -= 4; S.count = last;
    return last;
  }
  function snowParticle(x, y, vx, vy) {
    if (!snowVisible(x, y)) return snowStore(x, y, vx, vy);
    if (snow.active >= snowActiveCap() || liquidCount >= LIQUID_MAX_PARTICLES - 4096) return snowStore(x, y, vx, vy);
    if (addLiquidParticle(5, x, y, vx, vy, RAIN_ORIGIN) < 0) return false;
    snow.active++;
    // Later flakes in this frame must see this grain, before the next
    // solver readback. Otherwise an entire returning plume can deposit
    // at the same point and spend seconds expanding out of that overlap.
    // A reconstruction in progress carries the grain into its new bed.
    if (snowSupported(x, y)) {
      snowInsertContact(snow.bed, x, y);
      if (snowSupportJob) snowSupportJob.inserted.push(x, y);
    }
    return true;
  }
  function snowLand(p, parked) {
    if (p.physical) return parked ? snowStore(p.x, p.y, p.vx, p.vy) : snowParticle(p.x, p.y, p.vx, p.vy);
    // Deposited material owns its mass permanently. Only excess unlanded
    // weather can return to the atmosphere when the deposition budget fills.
    if (snow.active + snow.parked.length / 4 >= SNOW_MASS_CAP - SNOW_FLAKE_CAP) {
      snow.mass--; snow.recycled++; return true;
    }
    return parked ? snowStore(p.x, p.y, p.vx, p.vy) : snowParticle(p.x, p.y, p.vx, p.vy);
  }
  function snowSeedWorld() {
    if (!worldSnowEnabled) return;
    var shore = sandSeedShore();
    // Rest-spaced, overlapping windrows. The road through town has been
    // cleared, with the deepest deposits against its two shoulders.
    var spacing=LIQUID_CELL/Math.sqrt(LIQUID_SNOW_DENSITY), base=SKY_ROWS*TILE;
    var season=Math.floor(Math.random()*9999), home=(DECK_CENTER_COL+.5)*TILE;
    var westLip=sluiceFootingLeft()*TILE, hatch=sluiceShaftCol();
    function drift(x,period,seed) {
      var i=Math.floor(x/period), f=x/period-i;
      f=f*f*(3-2*f);
      return wHash(i,season,seed)*(1-f)+wHash(i+1,season,seed)*f;
    }
    for (var x=3; x<COLS*TILE-3 && snow.mass<23500; x+=spacing) {
      var col=Math.floor(x/TILE), tile=tileAt(SKY_ROWS,col);
      // Start the hatch plowed like the granite around it. Fresh snowfall
      // can still settle or tumble through an open shaft.
      if(col===hatch || !tile || tile.type==='foundation'||!liquidWorldSolidAt(x,base+1))continue;
      var away=Math.abs(x-home)/TILE, scale=away<48?1:.36;
      var lip=Math.min(Math.abs(x-westLip),Math.abs(x-(DECK_RIGHT_COL+1)*TILE));
      var bank=drift(x,173,730)*9+drift(x,50,731)*5+drift(x,15,732)*2-3.6;
      var layers=Math.max(0,Math.floor(scale*bank+10*Math.exp(-lip*lip/2000)));
      // Start the shore exposed. The storm can deposit on the moving
      // sand, but two initial beds must never occupy the same space.
      if (shore !== null) layers = Math.floor(layers * Math.max(0, Math.min(1, Math.abs(x - shore) / TILE - 2.5)));
      for(var row=0;row<layers;row++){
        var grit=wHash(Math.floor(x/spacing),row,733);
        if(snowStore(x+((row&1)*.5+grit*.13)*spacing,base-.8-(row+grit*.14)*spacing,0,0)){
          snow.mass++;snow.emitted++;
        }
      }
    }
  }
  function snowTemperature() {
    var day=scatDayWeight(computeSunElevation(timeOfDay));
    var opening=Math.max(0,Math.min(1,(.56-weather.cov)/.41));
    var wet=weather.pcp;
    if(wet>.02)return weatherPrecipType()==='snow' ? -4 : 1+wet*4;
    // Clear cold nights preserve banks. Sunlight and warm rain both
    // convert grains to runoff, even while a few stragglers are falling.
    return -3.2+opening*(.65+day*6.8);
  }
  var snowSkyExposure = new Map();
  function snowDrillBoreChanged(r, c) {
    if (!worldSnowEnabled) return;
    snowSkyExposure.clear();
    // The physical grains wake with the water. The weather landing bed
    // can lose its footing even before a newer particle snapshot arrives.
    // Invalidate its key, letting a sliced search finish without restarting
    // all the other piles on each tooth of the drill.
    if (snowSupportJob) snowSupportJob.key = null;
    if (r * TILE <= snow.bed.snowMaxY + 2 && (r + 1) * TILE >= snow.bed.snowMinY) snow.bedKey = null;
  }
  function snowOpenSky(x, y) {
    var col = Math.floor(x / TILE), row = Math.floor(y / TILE);
    if (row < SKY_ROWS) return true;
    // Cache the columns of sky reaching the top of this tile. A pocket
    // drilled in from the side can still have a roof over part of it.
    var key = row * COLS + col, open = snowSkyExposure.get(key);
    if (open === undefined) {
      open = -1;
      for (var r = row; r >= SKY_ROWS && open; r--) {
        var above = tileAt(r, col);
        if (above && above.bore) {
          if (r === row) continue;
          var rows = drillBoreRows(r, col);
          for (var i = 0; i < TILE && open; i++) open &= rows[i];
        } else if (liquidWorldSolidAt(x, r * TILE + 0.5)) open = 0;
      }
      snowSkyExposure.set(key, open);
    }
    var bit = 1 << (Math.floor(x) - col * TILE);
    if (!(open & bit)) return false;
    var here = tileAt(row, col);
    if (!here || !here.bore) return true;
    var cut = drillBoreRows(row, col);
    for (var j = Math.floor(y) - row * TILE; j >= 0; j--) if (!(cut[j] & bit)) return false;
    return true;
  }
  // Sum of a grain radius and a water particle radius, rounded for
  // contact slop. Keep in step with wetGrain in liquid-wgpu.js.
  var SNOW_WATER_GAP = 1.35;
  // Use the uppermost water particle in the local row, including thin
  // films. A single flying droplet cannot support a raft. The probe below
  // the grain also catches a surface across a cell boundary.
  function snowWaterSurface(x, y) {
    var G = rain.waterCells.grid;
    if (!G) return rainWaterCount(rainCell(x, y)) >= 2 ? y : Infinity;
    var col = Math.floor(x / 6) - G.col, row = Math.floor(y / 6) - G.row;
    if (col < 0 || col >= G.w || row < 0 || row >= G.h) return Infinity;
    var i = row * G.w + col;
    return G.water[i] >= 2 ? G.top[i] : Infinity;
  }
  function snowHeat(x, y) {
    // Water contact is the only local source of thaw. Tracks, exhaust,
    // foundations and proximity to the player supply no heat to snow.
    var wet = snowWaterSurface(x, y + 2) <= y + 2 || snowWaterSurface(x, y) <= y + 2 ? 5 : 0;
    return wet + (snow.temperature > 0 && snowOpenSky(x, y) ? snow.temperature * 0.007 : 0);
  }
  function snowThawChance(x, y, dt) {
    var heat = snowHeat(x, y);
    return heat > 0 ? 1 - Math.exp(-heat * dt) : 0;
  }
  // Thaw a share of the stored grains at each visit, for the time since their
  // last one. The melt is the same, spread over a couple of seconds.
  function snowThawStored(dt) {
    var total = snow.parked.length / 4, share = Math.min(total, Math.max(600, Math.ceil(total / 16))), since = dt * total / share;
    for (var n = 0; n < share && snow.parked.length; n++) {
      var k = snowColumns.turn - 1;
      if (k < 0 || k >= snow.parked.length / 4) k = snow.parked.length / 4 - 1;
      snowColumns.turn = k;
      if (snow.parkedSand.has(k)) continue;
      var x = snow.parked[k * 4], y = snow.parked[k * 4 + 1];
      if (Math.random() >= snowThawChance(x, y, since) || rain.waterCount + rain.parked.length / 2 >= RAIN_STORAGE_CAP) continue;
      rain.parked.push(x, y); snow.melted++; snowUnstore(k);
    }
  }
  function snowMeltParticle(i) {
    // Change material IN PLACE, retaining the solver's current position and
    // velocity. WAKE is an ordered GPU identity op, not a stale CPU respawn.
    if (liquidType[i] !== 5 || isSandGrain(i) || rain.waterCount + rain.parked.length / 2 >= RAIN_STORAGE_CAP) return false;
    liquidType[i] = 0; liquidOrigin[i] = RAIN_ORIGIN;
    liquidG00[i] = liquidG01[i] = liquidG10[i] = liquidG11[i] = 0;
    liquidSleeping[i] = liquidRestFrames[i] = 0;
    if (liquidOps.length < LIQUID_OPS_MAX) liquidOps.push(4, i, 0, RAIN_ORIGIN);
    else liquidOpsOverflow = true;
    liquidMutationSeq++; snow.melted++; snow.active--; rain.waterCount++;
    return true;
  }
  function snowContactRadius() { return LIQUID_CELL / Math.sqrt(LIQUID_SNOW_DENSITY) * 0.5; }
  // The phone fallback uses liquidMoveParticle's slightly larger terrain
  // ring. Its first grain must support the next one at the same height
  // where it landed, including on the floor of a drilled pocket.
  function snowTerrainRadius() {
    return typeof isMobile !== 'undefined' && isMobile && !(liquidWGPU && liquidWGPU.simActive) ?
      LIQUID_CELL * LIQUID_PDELTA * 0.85 : snowContactRadius();
  }
  function snowGroundAt(x, bottom) {
    if (liquidWorldSolidAt(x, bottom)) return true;
    // A narrow step can carry a grain on either lower diagonal even
    // when its bottom probe hangs over the edge. Only cuts need this.
    var tile = typeof drillBoreRows === 'function' && tileAt(Math.floor(bottom / TILE), Math.floor(x / TILE));
    if (!tile || !tile.bore) return false;
    var radius = snowTerrainRadius(), d = radius * Math.SQRT1_2;
    return liquidWorldSolidAt(x - d, bottom - radius + d) || liquidWorldSolidAt(x + d, bottom - radius + d);
  }
  var snowSupportPoints = new Float64Array(0);
  var snowSupportNext = new Int32Array(0), snowSupportQueue = new Int32Array(0);
  function snowSupportDistance() { return snowContactRadius() * 2 + 0.25; }
  var snowSupportCoordinates = new Float64Array(0);
  var snowSupportDirectHeads = new Int32Array(0), snowSupportDirectStamps = new Uint32Array(0);
  var snowSupportDirectEpoch = 0;
  function snowEmptyBed() {
    var bed = new Map();
    bed.snowMinY = Infinity; bed.snowMaxY = -Infinity;
    return bed;
  }
  function snowBedInclude(bed, y) {
    // A tracked bed is append-only until the next complete reconstruction.
    // Untracked Maps (including diagnostic fixtures) retain the full query.
    if (y < bed.snowMinY) bed.snowMinY = y;
    if (y > bed.snowMaxY) bed.snowMaxY = y;
  }
  function snowBuildSupport() {
    // A chain of touching grains rooted in terrain carries contact,
    // including while it slides or compacts. Velocity cannot make a pile
    // permeable to returning powder. Detached clouds have no terrain root.
    // Contact crosses bucket boundaries; bucket occupancy is not support.
    var reach = snowSupportDistance(), reach2 = reach * reach;
    var cell = Math.max(LIQUID_CELL, reach), width = Math.ceil(COLS * TILE / cell) + 1;
    var count = liquidCount, types = liquidType, xs = liquidX, ys = liquidY;
    var floor = Math.floor, solid = snowGroundAt, groundReach = snowTerrainRadius() + 0.3;
    // Every point/link/queue slot below is written before use. Retain only
    // scratch capacity between builds; logical counts never include its tail.
    if (snowSupportNext.length < count) {
      var capacity = Math.max(256, count, snowSupportNext.length * 2);
      snowSupportPoints = new Float64Array(capacity * 2);
      snowSupportNext = new Int32Array(capacity);
      snowSupportQueue = new Int32Array(capacity);
    }
    var heads = new Map(), bed = snowEmptyBed(), points = snowSupportPoints, next = snowSupportNext, queue = snowSupportQueue;
    var pointCount = 0, queueCount = 0;
    // Only bounded, canonical bucket coordinates admit a cell-range proof.
    // Any unsupported snow point retains the complete original traversal.
    var pruneCells = cell >= 1 && cell <= 1048576 && reach >= 1 / 1024 &&
      reach <= cell && width >= 3 && width <= 67108864 && width === floor(width);
    // Whole-build admission precedes every terrain callback. Cached floor
    // results remain Number/Float64, including signed zero. Original Map
    // traversal is retained for borders, malformed or excessive rectangles.
    var direct = pruneCells && count >= 0 && count <= 2147483647 && count === floor(count) &&
      types instanceof Uint8Array && (xs instanceof Float32Array || xs instanceof Float64Array) &&
      (ys instanceof Float32Array || ys instanceof Float64Array) &&
      types.buffer instanceof ArrayBuffer && xs.buffer instanceof ArrayBuffer && ys.buffer instanceof ArrayBuffer &&
      types.length >= count && xs.length >= count && ys.length >= count;
    var coordinateCount = 0, minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity;
    if (direct) {
      try {
        if (snowSupportCoordinates.length < count * 2) {
          var coordinateCapacity = Math.max(256, count, snowSupportCoordinates.length / 2 * 2);
          snowSupportCoordinates = new Float64Array(coordinateCapacity * 2);
        }
      } catch (coordinateAllocationError) { direct = false; }
    }
    if (direct) for (var preflight = 0; preflight < count; preflight++) {
      if (types[preflight] !== 5) continue;
      var px = xs[preflight], py = ys[preflight], pc = floor(px / cell), pr = floor(py / cell);
      if (!(px >= 0 && px <= 1048576 && py >= -1048576 && py <= 1048576 &&
          pc >= 1 && pc <= width - 2 && pr >= -1048576 && pr <= 1048576 &&
          Number.isSafeInteger(pr * width + pc))) { direct = false; break; }
      snowSupportCoordinates[coordinateCount * 2] = pc;
      snowSupportCoordinates[coordinateCount * 2 + 1] = pr; coordinateCount++;
      if (pc < minCol) minCol = pc; if (pc > maxCol) maxCol = pc;
      if (pr < minRow) minRow = pr; if (pr > maxRow) maxRow = pr;
    }
    var directBaseCol = minCol - 1, directBaseRow = minRow - 1;
    var directWidth = maxCol - minCol + 3, directHeight = maxRow - minRow + 3;
    var directArea = directWidth * directHeight;
    if (direct && !(coordinateCount > 0 && Number.isSafeInteger(directArea) && directArea <= 262144 &&
        Number.isSafeInteger((minRow - 1) * width + minCol - 1) &&
        Number.isSafeInteger((maxRow + 1) * width + maxCol + 1))) direct = false;
    if (direct && snowSupportDirectHeads.length < directArea) {
      try {
        var directCapacity = Math.min(262144, Math.max(256, directArea, snowSupportDirectHeads.length * 2));
        var newDirectHeads = new Int32Array(directCapacity);
        var newDirectStamps = new Uint32Array(directCapacity);
        snowSupportDirectHeads = newDirectHeads; snowSupportDirectStamps = newDirectStamps;
        snowSupportDirectEpoch = 0;
      } catch (directAllocationError) { direct = false; }
    }
    var directHeads = snowSupportDirectHeads, directStamps = snowSupportDirectStamps, epoch = 0;
    if (direct) {
      snowSupportDirectEpoch = (snowSupportDirectEpoch + 1) >>> 0;
      if (snowSupportDirectEpoch === 0) { directStamps.fill(0); snowSupportDirectEpoch = 1; }
      epoch = snowSupportDirectEpoch;
    }
    for (var i = 0; i < count; i++) {
      if (types[i] !== 5) continue;
      var x = xs[i], y = ys[i], n = pointCount++;
      points[n * 2] = x; points[n * 2 + 1] = y;
      var pointCol = direct ? snowSupportCoordinates[n * 2] : floor(x / cell);
      var pointRow = direct ? snowSupportCoordinates[n * 2 + 1] : floor(y / cell);
      if (pruneCells && !(x >= 0 && x <= 1048576 && y >= -1048576 && y <= 1048576 &&
          pointCol >= 0 && pointCol < width)) pruneCells = false;
      if (solid(x, y + groundReach)) {
        queue[queueCount++] = n; next[n] = -1;
      } else {
        var key = pointRow * width + pointCol;
        var directSlot = direct ? (pointRow - directBaseRow) * directWidth + pointCol - directBaseCol : 0;
        var head = direct ? (directStamps[directSlot] === epoch ? directHeads[directSlot] : undefined) : heads.get(key);
        next[n] = head === undefined ? -1 : head;
        if (direct) { directStamps[directSlot] = epoch; directHeads[directSlot] = n; }
        else heads.set(key, n);
      }
    }
    for (var q = 0; q < queueCount; q++) {
      var n = queue[q], x = points[n * 2], y = points[n * 2 + 1];
      var col = direct ? snowSupportCoordinates[n * 2] : floor(x / cell);
      var row = direct ? snowSupportCoordinates[n * 2 + 1] : floor(y / cell), key = row * width + col;
      var bucket = bed.get(key);
      if (!bucket) { bucket = []; bed.set(key, bucket); }
      bucket.push(x, y);
      snowBedInclude(bed, y);
      var rMin = -1, rMax = 1, cMin = -1, cMax = 1;
      if (pruneCells && col > 0 && col < width - 1) {
        // 64 Number epsilons cover contact and endpoint rounding. Divide
        // these outward endpoints with the same positive bucket cell.
        var pad = 1.4210854715202004e-14 * (x + Math.abs(y) + cell + reach + 1);
        rMin = floor((y - reach - pad) / cell) - row;
        rMax = floor((y + reach + pad) / cell) - row;
        cMin = floor((x - reach - pad) / cell) - col;
        cMax = floor((x + reach + pad) / cell) - col;
        if (rMin < -1) rMin = -1; if (rMax > 1) rMax = 1;
        if (cMin < -1) cMin = -1; if (cMax > 1) cMax = 1;
      }
      for (var r = rMin; r <= rMax; r++) for (var c = cMin; c <= cMax; c++) {
        var nearKey = (row + r) * width + col + c;
        var directSlot = direct ? (row + r - directBaseRow) * directWidth + col + c - directBaseCol : 0;
        var current = direct ? (directStamps[directSlot] === epoch ? directHeads[directSlot] : undefined) : heads.get(nearKey), previous = -1;
        while (current !== undefined && current >= 0) {
          var following = next[current];
          var dx = x - points[current * 2], dy = y - points[current * 2 + 1];
          if (dx * dx + dy * dy <= reach2) {
            // Remove visited grains from candidate lists. Dense reached
            // buckets therefore do not get rescanned for every neighbour.
            if (previous < 0) {
              if (direct) { directStamps[directSlot] = epoch; directHeads[directSlot] = following; }
              else heads.set(nearKey, following);
            }
            else next[previous] = following;
            queue[queueCount++] = current;
          } else previous = current;
          current = following;
        }
      }
    }
    return bed;
  }
  // Ordinary GPU play rebuilds the same rooted bed over several frames.
  // The job copies one snapshot of the snow points, then runs the search
  // above (same point order, terrain roots, buckets, pruned neighbour range
  // and breadth-first order) within a small time slice per frame. Flakes
  // keep landing on the previous complete bed until the new one is ready,
  // so a 36,000-grain bed never stalls a single frame.
  var SNOW_SUPPORT_SLICE_MS = 0.6;
  var snowJobPoints = new Float64Array(0), snowJobCoords = new Float64Array(0);
  var snowJobNext = new Int32Array(0), snowJobQueue = new Int32Array(0);
  var snowJobHeads = new Int32Array(0), snowJobStamps = new Uint32Array(0), snowJobEpoch = 0;
  function snowSupportJobStart(key) {
    var reach = snowSupportDistance(), cell = Math.max(LIQUID_CELL, reach);
    var width = Math.ceil(COLS * TILE / cell) + 1, floor = Math.floor, count = liquidCount;
    if (snowJobNext.length < count) {
      var capacity = Math.max(256, count, snowJobNext.length * 2);
      snowJobPoints = new Float64Array(capacity * 2); snowJobCoords = new Float64Array(capacity * 2);
      snowJobNext = new Int32Array(capacity); snowJobQueue = new Int32Array(capacity);
    }
    var pruneCells = cell >= 1 && cell <= 1048576 && reach >= 1 / 1024 &&
      reach <= cell && width >= 3 && width <= 67108864 && width === floor(width);
    var direct = pruneCells, n = 0, minCol = Infinity, maxCol = -Infinity, minRow = Infinity, maxRow = -Infinity;
    for (var i = 0; i < count; i++) {
      if (liquidType[i] !== 5) continue;
      var x = liquidX[i], y = liquidY[i], col = floor(x / cell), row = floor(y / cell);
      snowJobPoints[n * 2] = x; snowJobPoints[n * 2 + 1] = y;
      snowJobCoords[n * 2] = col; snowJobCoords[n * 2 + 1] = row; n++;
      if (pruneCells && !(x >= 0 && x <= 1048576 && y >= -1048576 && y <= 1048576 &&
          col >= 0 && col < width)) pruneCells = false;
      if (direct && !(x >= 0 && x <= 1048576 && y >= -1048576 && y <= 1048576 &&
          col >= 1 && col <= width - 2 && row >= -1048576 && row <= 1048576 &&
          Number.isSafeInteger(row * width + col))) direct = false;
      if (col < minCol) minCol = col; if (col > maxCol) maxCol = col;
      if (row < minRow) minRow = row; if (row > maxRow) maxRow = row;
    }
    var baseCol = minCol - 1, baseRow = minRow - 1, span = maxCol - minCol + 3, area = span * (maxRow - minRow + 3);
    if (direct && !(n > 0 && Number.isSafeInteger(area) && area <= 262144)) direct = false;
    if (direct && snowJobHeads.length < area) {
      snowJobHeads = new Int32Array(Math.min(262144, Math.max(256, area, snowJobHeads.length * 2)));
      snowJobStamps = new Uint32Array(snowJobHeads.length); snowJobEpoch = 0;
    }
    if (direct) {
      snowJobEpoch = (snowJobEpoch + 1) >>> 0;
      if (snowJobEpoch === 0) { snowJobStamps.fill(0); snowJobEpoch = 1; }
    }
    snowSupportJob = { key: key, count: n, cell: cell, width: width, reach: reach, reach2: reach * reach,
      groundReach: snowTerrainRadius() + 0.3, pruneCells: pruneCells, direct: direct, epoch: snowJobEpoch,
      baseCol: baseCol, baseRow: baseRow, span: span, heads: direct ? null : new Map(), bed: snowEmptyBed(),
      phase: 0, cursor: 0, q: 0, queued: 0, inserted: [] };
  }
  function snowSupportJobStep(budgetMs) {
    var job = snowSupportJob;
    if (!job) return;
    var deadline = performance.now() + budgetMs, floor = Math.floor, solid = snowGroundAt;
    var points = snowJobPoints, coords = snowJobCoords, next = snowJobNext, queue = snowJobQueue;
    var heads = snowJobHeads, stamps = snowJobStamps, epoch = job.epoch, direct = job.direct, map = job.heads;
    var cell = job.cell, width = job.width, reach = job.reach, reach2 = job.reach2, work = 0;
    while (job.phase === 0 && job.cursor < job.count) {
      var n = job.cursor++, x = points[n * 2], y = points[n * 2 + 1];
      if (solid(x, y + job.groundReach)) { queue[job.queued++] = n; next[n] = -1; }
      else {
        var key = coords[n * 2 + 1] * width + coords[n * 2];
        var slot = direct ? (coords[n * 2 + 1] - job.baseRow) * job.span + coords[n * 2] - job.baseCol : 0;
        var head = direct ? (stamps[slot] === epoch ? heads[slot] : undefined) : map.get(key);
        next[n] = head === undefined ? -1 : head;
        if (direct) { stamps[slot] = epoch; heads[slot] = n; } else map.set(key, n);
      }
      if ((++work & 255) === 0 && performance.now() >= deadline) return;
    }
    job.phase = 1;
    while (job.q < job.queued) {
      var p = queue[job.q++], px = points[p * 2], py = points[p * 2 + 1];
      var col = coords[p * 2], row = coords[p * 2 + 1], cellKey = row * width + col;
      var bucket = job.bed.get(cellKey);
      if (!bucket) { bucket = []; job.bed.set(cellKey, bucket); }
      bucket.push(px, py);
      snowBedInclude(job.bed, py);
      var rMin = -1, rMax = 1, cMin = -1, cMax = 1;
      if (job.pruneCells && col > 0 && col < width - 1) {
        var pad = 1.4210854715202004e-14 * (px + Math.abs(py) + cell + reach + 1);
        rMin = floor((py - reach - pad) / cell) - row;
        rMax = floor((py + reach + pad) / cell) - row;
        cMin = floor((px - reach - pad) / cell) - col;
        cMax = floor((px + reach + pad) / cell) - col;
        if (rMin < -1) rMin = -1; if (rMax > 1) rMax = 1;
        if (cMin < -1) cMin = -1; if (cMax > 1) cMax = 1;
      }
      for (var r = rMin; r <= rMax; r++) for (var c = cMin; c <= cMax; c++) {
        var nearKey = (row + r) * width + col + c;
        var nearSlot = direct ? (row + r - job.baseRow) * job.span + col + c - job.baseCol : 0;
        var current = direct ? (stamps[nearSlot] === epoch ? heads[nearSlot] : undefined) : map.get(nearKey), previous = -1;
        while (current !== undefined && current >= 0) {
          var following = next[current];
          var dx = px - points[current * 2], dy = py - points[current * 2 + 1];
          if (dx * dx + dy * dy <= reach2) {
            if (previous < 0) {
              if (direct) { stamps[nearSlot] = epoch; heads[nearSlot] = following; }
              else map.set(nearKey, following);
            }
            else next[previous] = following;
            queue[job.queued++] = current;
          } else previous = current;
          current = following;
        }
      }
      if ((++work & 63) === 0 && performance.now() >= deadline) return;
    }
    // Complete: publish, keeping grains admitted while the search ran.
    for (var k = 0; k < job.inserted.length; k += 2) snowInsertContact(job.bed, job.inserted[k], job.inserted[k + 1]);
    snow.bed = job.bed; snow.bedKey = job.key; snowSupportJob = null;
  }
  function snowInsertContact(bed, x, y) {
    var cell = Math.max(LIQUID_CELL, snowSupportDistance()), width = Math.ceil(COLS * TILE / cell) + 1;
    var key = Math.floor(y / cell) * width + Math.floor(x / cell), bucket = bed.get(key);
    if (!bucket) { bucket = []; bed.set(key, bucket); }
    bucket.push(x, y);
    snowBedInclude(bed, y);
  }
  function snowTouchesBed(x, y, bed, reach) {
    if (!bed.size) return false;
    // Most weather flakes are still far above the deposited powder. A
    // conservative vertical bound rejects those nine empty bucket probes.
    // Pad outward for the same floating-point distance test used below.
    var extent = Math.abs(reach);
    var pad = 1.4210854715202004e-14 * (Math.abs(y) + extent + 1);
    if (y + extent + pad < bed.snowMinY || y - extent - pad > bed.snowMaxY) return false;
    var cell = Math.max(LIQUID_CELL, snowSupportDistance()), width = Math.ceil(COLS * TILE / cell) + 1;
    var col = Math.floor(x / cell), row = Math.floor(y / cell), reach2 = reach * reach;
    for (var r = -1; r <= 1; r++) for (var c = -1; c <= 1; c++) {
      var grains = bed.get((row + r) * width + col + c);
      if (!grains) continue;
      for (var i = 0; i < grains.length; i += 2) {
        var dx = x - grains[i], dy = y - grains[i + 1];
        if (dx * dx + dy * dy <= reach2) return true;
      }
    }
    return false;
  }
  function snowSupported(x, y, bed) {
    return snowGroundAt(x, y + snowTerrainRadius() + 0.3) ||
      snowTouchesBed(x, y, bed || snow.bed, snowSupportDistance());
  }
  function snowBedContact(x, y) {
    return snowTouchesBed(x, y, snow.bed, snowContactRadius() * 2);
  }
  // Heat comes only from wet cells or a thaw under open sky. With neither,
  // every thaw probability below is exactly zero.
  function snowThawPossible() {
    if (snow.temperature > 0) return true;
    if (rainContactBounds.cells === rain.cells && rainContactBounds.wet !== undefined) return rainContactBounds.wet;
    for (var key in rain.waterCells) if (rain.waterCells[key] >= 2) return true;
    return false;
  }
  function snowScan(dt, maintenanceDt, deferBed, restoreScene) {
    if (maintenanceDt === undefined) maintenanceDt = dt;
    liquidToolSync();
    // Snapshots refresh only weather landing, storage and thaw bookkeeping.
    // Resident physical grains never transfer out of their contact solver.
    var gpu = liquidWGPU && liquidWGPU.simActive;
    var generation = gpu ? liquidWGPU.readbackApplyGen | 0 : 0;
    var fresh = !gpu || generation !== snow.readbackGen;
    if (gpu && fresh) snow.readbackGen = generation;
    var thaw = !!maintenanceDt && snowThawPossible(), active = 0, tidy = !!maintenanceDt || !!restoreScene;
    var m = snowMargin(), x0 = cam.x - m, x1 = cam.x + screenW + m, y0 = cam.y - m, y1 = cam.y + screenH + m;
    for (var i = liquidCount - 1; i >= 0; i--) {
      if (liquidType[i] !== 5) continue;
      if (tidy) {
        var x = liquidX[i], y = liquidY[i];
        if (!(x > x0 && x < x1 && y > y0 && y < y1) && snowStore(x, y, liquidVX[i], liquidVY[i], isSandGrain(i))) { removeLiquidParticle(i); continue; }
        // Physical snow stays in the contact solver in flight and on land.
        // GPU readback is only for maintenance, never a motion-mode switch.
        if (thaw && Math.random() < snowThawChance(x, y, maintenanceDt) && snowMeltParticle(i)) continue;
      }
      active++;
    }
    snow.active = active;
    if (tidy && snow.parked.length) {
      snowColumnsReady();
      var budget = Math.min(600, snowActiveCap() - active, LIQUID_MAX_PARTICLES - liquidCount - 4096);
      var c1 = Math.min(COLS - 1, Math.floor(x1 / TILE));
      for (var c = Math.max(0, Math.floor(x0 / TILE)); c <= c1 && budget > 0; c++) {
        for (var k = snowColumns.head[c]; k >= 0 && budget > 0;) {
          var px = snow.parked[k * 4], py = snow.parked[k * 4 + 1], after = snowColumns.next[k];
          if (px > x0 && px < x1 && py > y0 && py < y1 && !liquidWorldSolidAt(px, py) &&
              addLiquidParticle(5, px, py, snow.parked[k * 4 + 2], snow.parked[k * 4 + 3], snow.parkedSand.has(k) ? SAND_ORIGIN : RAIN_ORIGIN) >= 0) {
            budget--; snow.active++;
            if (snowUnstore(k) === after) after = k;
          }
          k = after;
        }
      }
      if (thaw) snowThawStored(maintenanceDt);
    }
    // Atmospheric snow keeps the storm's identity. Thawing a stored sky
    // flake here created water high overhead, then rain on the return trip.
    // Only deposited or rig-contact material can thaw, including stored snow.
    // Do not leave removed/lofted grains in this frame's landing surface.
    // Maintenance does not query support; build only the final landing surface.
    // The same snapshot, particle set and terrain produce the same bed.
    var bedKey = generation + ':' + liquidMutationSeq;
    if (!deferBed) { snow.bed = snowBuildSupport(); snow.bedKey = bedKey; snowSupportJob = null; }
    else if (bedKey !== snow.bedKey && !snowSupportJob) snowSupportJobStart(bedKey);
    snow.mass = snow.active + snow.parked.length / 4 + snow.grains.length + snow.airCount;
  }
  function snowScoop(x, y, radius, ry, fromX, fromY, count) {
    // Landed snow is already extracted by the ordinary liquid tool. This
    // handles only slow weather flakes before their first solver contact.
    if (!worldSnowEnabled || count <= 0) return 0;
    var taken = 0;
    for (var i = snow.grains.length - 1; i >= 0 && taken < count; i--) {
      var p = snow.grains[i], dx = (p.x - x) / radius, dy = (p.y - y) / ry;
      if (dx * dx + dy * dy > 1 || !liquidLineClear(fromX, fromY, p.x, p.y)) continue;
      snow.grains[i] = snow.grains[snow.grains.length - 1]; snow.grains.pop(); taken++;
    }
    snow.collected += taken; snow.mass -= taken; return taken;
  }
  function snowSpawn(x, y, size, phase) {
    if (snow.mass >= SNOW_MASS_CAP || snow.grains.length >= SNOW_FLAKE_CAP || liquidWorldSolidAt(x, y)) return null;
    if (size === undefined) size = Math.random();
    // The source lattice only supplies an offscreen flux. Each crystal has
    // its own continuously distributed mass and relaxation time.
    size=Math.max(.03,Math.min(1,size*.32+Math.random()*.68));
    p4AirAt(x,y);
    var p = { x: x, y: y, vx: p4AirX, vy: p4AirY + 22 + size * 56,
      size: size, phase: phase === undefined ? Math.random() * Math.PI * 2 : phase };
    snow.grains.push(p); snow.mass++; snow.emitted++; return p;
  }
  function snowRetire(p) { snow.mass--; snow.recycled++; }
  // Every falling flake, in one loop. Most are in open air with nothing to
  // touch, and take the few lines at the end of the loop. One whose path comes
  // near ground, the rig, water or the snow bed asks snowFlakeStep in full.
  function snowFlakesFall(dt, hull) {
    var grains = snow.grains, bed = snow.bed, a = snowAir, field = a.field, moves = 0;
    // Resolve the lowest falling grains first. Each landing immediately
    // becomes a contact for the grains above it; arbitrary storage order
    // could otherwise grow the bed through an unprocessed lower grain. They
    // are nearly in order from the last frame, so nudge them into place.
    for (var n = 1; n < grains.length; n++) {
      var g = grains[n], gy = g.y, at = n - 1;
      while (at >= 0 && grains[at].y > gy) { grains[at + 1] = grains[at]; at--; }
      grains[at + 1] = g; moves += n - 1 - at;
      if (moves > 60000) { grains.sort(function (p, q) { return p.y - q.y; }); break; }
    }
    p4AirAll(grains);
    var surf = SKY_ROWS * TILE, radius = snowContactRadius(), reach = snowContactRadius() * 2 + 0.01;
    // Above this only a tile can stop a flake, and one outside the view is not
    // yet near enough to the ground to settle there.
    var open = surf - 10 - radius;
    for (var b = 0; b < surfacePondBasins.length; b++) open = Math.min(open, surfacePondBasins[b].top * TILE - 4 - radius);
    var bedTop = !bed.size ? Infinity : bed.snowMinY === undefined ? -Infinity : bed.snowMinY - reach;
    var cellRow = Math.ceil(COLS * TILE / 6) + 1, wetTop = rainContactBounds.cells === rain.cells ? rainContactBounds.min : -Infinity;
    var hl = hull ? hull.l : Infinity, hr = hull ? hull.r : -Infinity, ht = hull ? hull.t : Infinity, hb = hull ? hull.b : -Infinity;
    var sideR = COLS * TILE - 2, floorY = TOTAL_ROWS * TILE, blown = a.active;
    var cx = (hl + hr) * .5, cy = (ht + hb) * .5;
    var passing = hull && player && !drilling && (Math.abs(player.vx) + Math.abs(player.vy) > 24);
    for (var i = grains.length - 1; i >= 0; i--) {
      var p = grains[i], x = p.x, y = p.y, size = p.size, airX = 0, airY = 0, lift = 0;
      if (blown) {
        // snowAirAt, written out.
        var fx = (x - a.x) / a.cell - 0.5, fy = (y - a.y) / a.cell - 0.5;
        if (fx >= 0 && fy >= 0 && fx < a.w - 1 && fy < a.h - 1) {
          var ix = Math.floor(fx), iy = Math.floor(fy); fx -= ix; fy -= iy;
          for (var c = 0; c < 4; c++) {
            var f = ((iy + (c >> 1)) * a.w + ix + (c & 1)) * 4, share = (c & 1 ? fx : 1 - fx) * (c >> 1 ? fy : 1 - fy);
            airX += field[f] * share; airY += field[f + 1] * share; lift += field[f + 3] * share;
          }
        }
      }
      // Air displaced by the passing cab bends a flake's approach
      // before contact. Use relative wind, which side the flake is on
      // and its own drag time. A rock face blocks this short wake.
      if (passing && Math.abs(x - cx) < 38 && Math.abs(y - cy) < 38) {
        var rx = x - cx, ry = y - cy, rr = rx * rx + ry * ry;
        if (rr < 1444 && liquidLineClear(cx, cy, x, y)) {
          var ux = player.vx - windX[i], uy = player.vy - windY[i];
          var distance2 = Math.max(90, rr), along = 2 * (rx * ux + ry * uy) / distance2;
          var coupling = Math.min(.92, 175 / distance2) * (1 - rr / 1444);
          airX += (rx * along - ux) * coupling;
          airY += (ry * along - uy) * coupling;
        }
      }
      // Light grains curl with the air. Bigger ones carry more momentum
      // through the turn. Neither has a prescribed path or speed floor.
      var fall = 22 + size * 56, drag = 1 / (.072 + .185 * size * size), force = 1 - Math.exp(-drag * dt);
      var vx = p.vx + (windX[i] + airX - p.vx) * force, vy = p.vy + (windY[i] + airY - lift + fall - p.vy) * force;
      p.vx = vx; p.vy = vy;
      var steps = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt / 2)), sx = vx * dt / steps, sy = vy * dt / steps;
      var x1 = x + sx * steps, y1 = y + sy * steps, l = x < x1 ? x : x1, rt = x < x1 ? x1 : x, t = y < y1 ? y : y1, low = y < y1 ? y1 : y;
      var clear = low < open && l >= 2 && rt < sideR && (vy < 0 || low < bedTop) &&
        (rt < hl - 1 || l > hr + 1 || low < ht - 1 || t > hb + 1) &&
        Math.floor((low + 2.01) / 6) * cellRow + Math.floor((rt + 0.01) / 6) < wetTop;
      if (clear && low + radius >= 0) {
        // The world's few sky rows can hold a tile. A path this short crosses
        // two of them each way at most.
        var c0 = Math.floor((l - radius - 0.01) / TILE), c1 = Math.floor((rt + radius + 0.01) / TILE), r0 = Math.floor((t - radius - 0.01) / TILE), r1 = Math.floor((low + radius + 0.01) / TILE);
        for (var r = r0 < 0 ? 0 : r0; r <= r1 && clear; r++) {
          var row = world[r];
          if (row && (row[c0] !== null || row[c1] !== null)) clear = false;
        }
      }
      if (clear) {
        for (var step = 0; step < steps; step++) { x += sx; y += sy; }
        p.x = x; p.y = y;
        if (!p.physical || snowVisible(x, y)) continue;
      }
      if (clear ? snowStore(p.x, p.y, vx, vy) : snowFlakeStep(p, dt, steps, hull, surf)) {
        grains[i] = grains[grains.length - 1]; grains.pop();
        // It may have raised the bed under the flakes still to come.
        if (bed.size && bed.snowMinY !== undefined) bedTop = bed.snowMinY - reach;
      }
    }
  }
  // Keep the usual single floor probe everywhere except at a cut. There
  // even a narrow lip can stop a flake from the side or from above.
  function snowFlakeNearBore(p, dt, radius) {
    var x = p.x + p.vx * dt, y = p.y + p.vy * dt;
    var c0 = Math.floor((Math.min(p.x, x) - radius) / TILE), c1 = Math.floor((Math.max(p.x, x) + radius) / TILE);
    var r0 = Math.floor((Math.min(p.y, y) - radius) / TILE), r1 = Math.floor((Math.max(p.y, y) + radius) / TILE);
    for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
      var t = tileAt(r, c);
      if (t && t.bore) return true;
    }
    return false;
  }
  function snowFlakeBlocked(x, y, radius, cut) {
    if (liquidWorldSolidAt(x, y + radius)) return true;
    if (!cut) return false;
    var d = radius * Math.SQRT1_2;
    return liquidWorldSolidAt(x, y) || liquidWorldSolidAt(x, y - radius) ||
      liquidWorldSolidAt(x - radius, y) || liquidWorldSolidAt(x + radius, y) ||
      liquidWorldSolidAt(x - d, y - d) || liquidWorldSolidAt(x + d, y - d) ||
      liquidWorldSolidAt(x - d, y + d) || liquidWorldSolidAt(x + d, y + d);
  }
  // One flake near something it may touch. True when it leaves the air.
  function snowFlakeStep(p, dt, steps, minerHull, surf) {
    var remove = false, radius = snowContactRadius();
    var cut = snowFlakeNearBore(p, dt, Math.max(radius, SNOW_WATER_GAP));
    if (cut) {
      // Match the receiving solver's footprint and sweep with subpixel
      // steps. A two-pixel weather stride can skip a thin uncut ridge.
      radius = snowTerrainRadius();
      steps = Math.max(steps, Math.ceil(Math.hypot(p.vx, p.vy) * dt / (radius * 0.5)));
    }
    for (var step = 0; step < steps; step++) {
      var nx = p.x + p.vx * dt / steps, ny = p.y + p.vy * dt / steps;

      var floor = snowFlakeBlocked(nx, ny, radius, cut);
      var bed = p.vy >= 0 && snowBedContact(nx, ny);
      var hull = minerHull && rigHullContains(minerHull, nx, ny, 0);
      var probe = ny + SNOW_WATER_GAP;
      var key = rainCell(nx, probe);
      var liquid = rainContactCount(key) > 1;
      var crossedRow = Math.floor(probe / 6) > Math.floor((p.y + SNOW_WATER_GAP) / 6);
      if (!hull && !bed && (liquid || crossedRow)) {
        var top = snowWaterSurface(nx, probe);
        // The sweep can cross a thin film in the last pixel of a row.
        if (crossedRow) top = Math.min(top, snowWaterSurface(nx, p.y + SNOW_WATER_GAP));
        if (top <= probe && !liquidWorldSolidAt(nx, top - SNOW_WATER_GAP) &&
            (!cut || (!floor && top >= p.y && !snowFlakeBlocked(nx, top - SNOW_WATER_GAP, radius, true)))) {
          // Atmospheric flakes add one quiet particle right at the waterline.
          // At capacity, land as physical snow and let it float until thaw.
          p.x = nx; p.y = top - SNOW_WATER_GAP; p.vy = 0;
          if (rain.waterCount + rain.parked.length / 2 < RAIN_STORAGE_CAP &&
              liquidCount < LIQUID_MAX_PARTICLES - 4096 &&
              addLiquidParticle(0, p.x, p.y, p.vx * 0.25, 0, RAIN_ORIGIN) >= 0) {
            rain.waterCount++; snow.melted++; snow.mass--; return true;
          }
          remove = snowLand(p, false); break;
        }
        // Sharing a cell with water below the flake is not contact.
        liquid = liquid && top === Infinity;
      }
      if (floor || bed || hull || liquid) {
        if (floor || bed) {
          // Resolve the first touch, rather than parking at the start of
          // the last swept segment (which can still be two pixels away).
          var lo = 0, hi = 1;
          for (var bisect = 0; bisect < 8; bisect++) {
            var mid = (lo + hi) * 0.5;
            var tx = p.x + (nx - p.x) * mid, ty = p.y + (ny - p.y) * mid;
            if (snowFlakeBlocked(tx, ty, radius, cut) || (bed && snowBedContact(tx, ty))) hi = mid;
            else lo = mid;
          }
          p.x += (nx - p.x) * lo; p.y += (ny - p.y) * lo;
        }
        // Dry powder's landing is inelastic. Do not inject the incoming
        // normal momentum into pile pressure and turn it into a rebound.
        if ((floor || bed) && p.vy > 0) p.vy = 0;
        remove = snowLand(p, false); break;
      }
      p.x = nx; p.y = ny;
    }
    if (!remove && (p.physical || p.y > surf - 10) && !snowVisible(p.x, p.y)) {
      remove = p.physical ? snowStore(p.x, p.y, p.vx, p.vy) : snowLand(p, true);
    }
    if (p.x < 2 || p.x >= COLS * TILE - 2 || p.y >= TOTAL_ROWS * TILE) {
      p.x = Math.max(2, Math.min(COLS * TILE - 2, p.x)); p.y = Math.min(TOTAL_ROWS * TILE - 2, p.y);
      if (!remove) { p.vx = p.vy = 0; remove = snowLand(p, true); }
    }
    return remove;
  }
  function updateSnow(dt, intensity) {
    if (intensity === undefined) intensity = rain.intensity;
    // Migrate physical powder from older saves back to persistent grains.
    for (var old = snow.grains.length - 1; old >= 0; old--) {
      var grain = snow.grains[old];
      if (grain.physical && snowLand(grain, false)) {
        snow.grains[old] = snow.grains[snow.grains.length - 1]; snow.grains.pop();
      }
    }
    var snowProfile = perfLive.enabled || playPerfActive, snowPhaseAt = snowProfile ? performance.now() : 0;
    snow.time += dt; snow.temperature = snowTemperature();
    snow.tick += dt;
    snowSkyExposure.clear();
    // Storage and thaw use a slower budget. Newly solved snapshots refresh
    // the landing surface for atmospheric flakes without moving any grains.
    var maintenanceDt = snow.tick >= 0.12 ? snow.tick : 0;
    // GPU snapshots are consumed on this maintenance clock, not on every
    // readback: wet residents request a readback every second frame, and
    // rebuilding the landing bed for each one cost 3 ms of CPU 30 to 60
    // times a second. The bed is rebuilt only when the snapshot or particle
    // set changed, as a search spread over frames.
    var gpuMirror = !!(liquidWGPU && liquidWGPU.simActive);
    var liveCPUContact = !gpuMirror && snow.active > 0 && snow.grains.length > 0;
    if (snowProfile) snowPhaseAt = performance.now();
    if (maintenanceDt || liveCPUContact) snowScan(dt, maintenanceDt, gpuMirror);
    if (snowProfile) { perfMark('snow.scanCPU', snowPhaseAt); snowPhaseAt = performance.now(); }
    // Restore nearby snow first so a newly arrived grain gets airflow
    // immediately, including snow carried into a deep mine.
    updateSnowAir(dt);
    if (snowProfile) { perfMark('snow.airCPU', snowPhaseAt); snowPhaseAt = performance.now(); }
    if (gpuMirror) snowSupportJobStep(SNOW_SUPPORT_SLICE_MS);
    if (snowProfile) { perfMark('snow.supportCPU', snowPhaseAt); snowPhaseAt = performance.now(); }
    if (maintenanceDt) snow.tick = 0;
    var surf = SKY_ROWS * TILE, sky = cam.y < surf, rect = particleWeatherRect();
    var left = rect.left, right = rect.right, top = rect.top, bottom = rect.bottom;
    var width = Math.max(0, right - left), height = Math.max(0, bottom - top);
    particleWeatherField(snow.field, rect, snow.grains, SNOW_RATE / (1100 * 53), SNOW_FLAKE_CAP,
      intensity * snow.plenty, p4WindSpeed(), [38, 50, 62], dt, snowSpawn, snowRetire);
    rainCatchLakes(dt, sky, left, right, snow.field.strength, SNOW_RATE / snow.plenty);
    // The rig cannot move during this flake pass. Resolve its animated hull
    // once, instead of reevaluating its suspension/scale for every tiny step.
    snowFlakesFall(dt, player && !gameWon ? rigContactHull() : null);
    if (snowProfile) perfMark('snow.flakesCPU', snowPhaseAt);
  }
  function snowSave() {
    if (!worldSnowEnabled) return null;
    liquidToolSync();
    // Keep the packed four-float rows and their existing compression.
    // Only sand needs an extra index. Old saves contain snow alone.
    var particles = snow.parked.slice(), sandRows = Array.from(snow.parkedSand);
    for (var i = 0; i < liquidCount; i++) if (liquidType[i] === 5) {
      if (isSandGrain(i)) sandRows.push(particles.length / 4);
      particles.push(liquidX[i], liquidY[i], liquidVX[i], liquidVY[i]);
    }
    var pack = function (p) {
      var row = [p.x, p.y, p.vx, p.vy, 1, p.physical ? 1 : 0, p.size, p.phase];
      if (p.weatherLayer !== undefined) row.push(p.weatherLayer, p.weatherCol, p.weatherRow, p.weatherRank);
      return row;
    };
    return { version: 2, particles: particles, sandRows: sandRows, grains: snow.grains.map(pack), airParked: [], field: particleWeatherSave(snow.field) };
  }
  function snowRestore(data) {
    if (!worldSnowEnabled || !data) return;
    var valid = function (x, y, vx, vy) {
      return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(vx) && Number.isFinite(vy) &&
        x >= 1 && x < COLS * TILE && y >= -20000 && y < TOTAL_ROWS * TILE && Math.abs(vx) <= 1200 && Math.abs(vy) <= 1200;
    };
    var particles = Array.isArray(data.particles) ? data.particles : [];
    var sandRows = new Set(Array.isArray(data.sandRows) ? data.sandRows.slice(0, SNOW_MASS_CAP) : []);
    for (var i = 0; i + 3 < particles.length && snow.parked.length < SNOW_MASS_CAP * 4; i += 4) {
      if (valid(particles[i], particles[i + 1], particles[i + 2], particles[i + 3])) snowStore(particles[i], particles[i + 1], particles[i + 2], particles[i + 3], sandRows.has(i / 4));
    }
    // Migrate the short-lived column saves without losing their water mass.
    var banks = Array.isArray(data.banks) ? data.banks : [], seen = {};
    for (var b = 0; b < Math.min(8192, banks.length); b++) {
      var bank = banks[b];
      if (!Array.isArray(bank) || bank.length < 4 || !bank.every(Number.isFinite) || !Number.isInteger(bank[0]) || !Number.isInteger(bank[1]) ||
          !Number.isInteger(bank[2]) || bank[2] <= 0 || bank[2] > 128 || bank[3] < 0 || bank[3] > 1) continue;
      var bx = bank[0] * 4, by = bank[1] * TILE, key = bank[0] + ':' + bank[1];
      if (seen[key] || !valid(bx + 2, by - 2, 0, 0)) continue;
      seen[key] = true;
      for (var m = 0; m < bank[2]; m++) snowStore(bx + 0.7 + (m % 3) * 1.3, by - 1.3 - Math.floor(m / 3) * 1.3, 0, 0);
    }
    var grains = Array.isArray(data.grains) ? data.grains : [], weatherCount = 0;
    for (var g = 0; g < Math.min(SNOW_MASS_CAP, grains.length) && snow.parked.length / 4 + snow.grains.length < SNOW_MASS_CAP; g++) {
      var p = grains[g];
      if (!Array.isArray(p) || p.length < 8 || !p.every(Number.isFinite) || !valid(p[0], p[1], p[2], p[3]) || !Number.isInteger(p[4]) || p[4] < 1 || p[4] > 12) continue;
      if (p[4] > 1) {
        // Older saves bundled several grains into one record. Expand only
        // within the shared material budget, including restored flight.
        for (var n = 0; n < p[4] && snow.parked.length / 4 + snow.grains.length < SNOW_MASS_CAP; n++)
          snowStore(p[0] + (n % 3) * 1.3, p[1] - Math.floor(n / 3) * 1.3, p[2], p[3]);
      } else if (p[5] || (data.field && weatherCount < SNOW_FLAKE_CAP)) {
        var grain = { x: p[0], y: p[1], vx: p[2], vy: p[3], size: Math.max(0, Math.min(1, p[6])), phase: p[7] };
        if (p[5]) grain.physical = true;
        else weatherCount++;
        if (!p[5] && p.length === 12 && Number.isInteger(p[8]) && p[8] >= 0 && p[8] <= 2 && Number.isInteger(p[9]) && Number.isInteger(p[10]) && p[11] >= 0 && p[11] <= 1) {
          grain.weatherLayer = p[8]; grain.weatherCol = p[9]; grain.weatherRow = p[10]; grain.weatherRank = p[11];
        }
        snow.grains.push(grain);
      }
    }
    // Old cached sky is transient weather, not deposited material. Do not
    // revive frozen strips from a previous version or another storm phase.
    snow.field = particleWeatherRestore(data.field);
    snow.time = snow.field.time;
    snow.mass = snow.parked.length / 4 + snow.grains.length + snow.airCount; snow.emitted = snow.mass; snow.primed = true;
  }
  window.__particleSnow = { stats: function () {
    var active = 0, moving = 0, sand = 0;
    for (var i = 0; i < liquidCount; i++) if (liquidType[i] === 5) { active++; if (isSandGrain(i)) sand++; if (Math.abs(liquidVX[i]) + Math.abs(liquidVY[i]) > 30) moving++; }
    return { enabled: worldSnowEnabled, model: 'shared-particles', active: active, parked: snow.parked.length / 4,
      activeSand: sand, parkedSand: snow.parkedSand.size,
      mass: active + snow.parked.length / 4 + snow.grains.length + snow.airCount, airborne: snow.grains.length, parkedAirborne: snow.airCount, moving: moving,
      airflow: { active: snowAir.active, ms: snowAir.ms, peak: snowAir.peak, fan:p4Fan.power,
        wind:p4WindSpeed(), override:surfaceWind.pulse, cover:p4SnowCover() },
      emitted: snow.emitted, recycled: snow.recycled, melted: snow.melted, collected: snow.collected, temperature: snow.temperature };
  } };
