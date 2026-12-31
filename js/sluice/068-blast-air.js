  /* ---- Blast wind: the moving pressure front in open air ---- */

  // One impulse per object per charge. A fast drop can cross the entire
  // front between frames, reverse direction and meet it again. The set
  // follows object identity through weather sorting and pool compaction.
  function bombAirScatter(ex, pool, front, speed) {
    var rr = front * front;
    for (var i = 0; i < pool.length; i++) {
      var p = pool[i], dx = p.x - ex.cx, dy = p.y - ex.cy;
      var d2 = dx * dx + dy * dy;
      if (d2 > rr || p.on === false || p.age < 0 || ex.struck.has(p)) continue;
      var d = Math.sqrt(d2);
      if (d > bombWaveLimit(ex, dx, dy)) continue;
      ex.struck.add(p);
      var fall = 1 - d2 / (ex.reach * ex.reach);
      var strength = speed * fall * (ex.large ? 1 : 0.77);
      var nx = d ? dx / d : 0, ny = d ? dy / d : -1;
      // The fast rain streaks can turn right back up through a shower.
      // They retain their mass and resume the ordinary terminal-speed law.
      if (pool === rain.drops) {
        p.vy *= 1 - 0.86 * fall;
        strength *= 1 - p.size * 0.22;
      }
      if (pool === snow.grains) strength *= 1 - p.size * 0.32;
      if (p.landed) p.landed = 0;
      var cap = pool === rain.drops || pool === rocketSparks ? 850 : 540;
      p.vx = Math.max(-cap, Math.min(cap, p.vx + nx * strength));
      p.vy = Math.max(-cap, Math.min(cap, p.vy + (ny - 0.23) * strength));
    }
  }

  // Bend each row of grass as the wave reaches its tips. Its own springs
  // handle the rebound, including the crosswind and the rig's jet wash.
  function bombAirSurface(ex, before, front) {
    var dy = SKY_ROWS * TILE - 6 - ex.cy, dx, d, i;
    if (Math.abs(dy) <= front && grassWindTune.enabled && gwFieldV && gwWorldRef === world) {
      var start = Math.max(0, Math.ceil((ex.cx - front) / GRASS_WIND_CELL));
      var end = Math.min(gwFieldLen - 1, Math.floor((ex.cx + front) / GRASS_WIND_CELL));
      for (i = start; i <= end; i++) {
        dx = i * GRASS_WIND_CELL - ex.cx;
        d = Math.sqrt(dx * dx + dy * dy);
        if (d <= before || d > front || d > bombWaveLimit(ex, dx, dy)) continue;
        var gust = (dx < 0 ? -1 : 1) * (ex.large ? 35 : 26) * (1 - d / ex.reach);
        gwFieldV[i] = Math.max(-36, Math.min(36, gwFieldV[i] + gust));
      }
    }

    if (!treesTune.enabled || !treesBuilt || treesWorldRef !== world) return;
    for (i = treesLowerBound(ex.cx - front); i < TREES.length; i++) {
      var t = TREES[i];
      if (t.x > ex.cx + front) break;
      if (t.st !== 0) continue; // Missing roots already trigger a fall.
      dx = t.x - ex.cx; dy = t.cy - ex.cy;
      d = Math.sqrt(dx * dx + dy * dy);
      if (d <= before || d > front || d > bombWaveLimit(ex, dx, dy)) continue;
      var side = dx < 0 ? -1 : 1, force = (1 - d / ex.reach) * (ex.large ? 1 : 0.7);
      t.angV += side * force * 2.1;
      if (force > 0.28 && t.birdN > 0) treesLaunchBird(t);
      if (t.kind === TREES_KIND_SNAG || combatReduceMotion) continue;
      var n = Math.min(8, Math.round(force * treesTune.leafRate * 12));
      for (var k = 0; k < n; k++) {
        var seed = t.c * 37 + k, u = treesHash(seed), v = treesHash(seed + 17);
        treesSpawnLeaf(t.x + (u - 0.5) * t.spr.w * 0.7, t.cy + (v - 0.5) * t.spr.h * 0.32,
          side * (65 + 130 * u) * force, -(22 + 95 * v) * force, t.kind, seed);
      }
    }
  }

  // Ambient smoke and purchased exhaust run on different clocks and grids.
  // Convert world impulses to each field's cell velocity. Only ambient air
  // gets the new dust or steam, preserving the colour of the custom exhaust.
  var bombSmokeFrame = -1, bombSmokeCount = 0;
  function bombAirPuff(x, y, vx, vy, radius, density, wet) {
    if (liquidWorldSolidAt(x, y)) return;
    if (smokeFluidActive) {
      var uv = smokeFluidWorldToUV(x, y);
      if (!uv.inView) return;
      var short = Math.min(smokeFluidDomainWorldW, smokeFluidDomainWorldH);
      var scale = smokeDriver.config.SIM_RESOLUTION / (short * Math.max(0.02, smokeTune.sim_time_scale));
      var rad = 100 * radius * radius / (smokeFluidDomainWorldH * Math.max(smokeFluidDomainWorldW, smokeFluidDomainWorldH));
      var color = density ? { r: density * (1 - 0.22 * wet), g: density * (0.70 + 0.22 * wet), b: density * (0.46 + 0.54 * wet) } : SMOKE_ZERO_COL;
      smokeDriver.splat(uv.uvX, uv.uvY, vx * scale, -vy * scale, color, rad);
      smokeMarkActive();
      if (rigExhaustAwake > 0 && rigExhaustAvailable()) {
        scale = rigExhaustFluid.config.SIM_RESOLUTION / short;
        rigExhaustFluid.splatVelocity(uv.uvX, uv.uvY, vx * scale, -vy * scale, rad);
      }
    } else if (fluidReady) {
      var gx = (x - fluidGridX) / FLUID_CELL, gy = (y - fluidGridY) / FLUID_CELL;
      var r = radius / FLUID_CELL;
      fluidSplatDisc(fluidU, gx, gy, r, vx);
      fluidSplatDisc(fluidV, gx, gy, r, vy);
      if (density) {
        fluidSplatDisc(fluidD, gx, gy, r, density * (1 - wet));
        fluidSplatDisc(fluidT, gx, gy, r, density * (1 - wet));
        fluidSplatDisc(fluidS, gx, gy, r, density * wet);
      }
    }
    bombSmokeCount++;
  }

  function bombAirSmoke(ex, prevT) {
    if (!devSmokeEnabled || PERF_DISABLE_SMOKE_FLUID || !smokeTune.enabled) return;
    // Leave room in the smoke batch for thrust, wind and water in a chain.
    if (bombSmokeFrame !== perfLive.frameId) { bombSmokeFrame = perfLive.frameId; bombSmokeCount = 0; }
    var budget = isMobile ? 12 : 24;
    if (bombSmokeCount >= budget) return;
    var wet = ex.wet || 0, scale = ex.large ? 1 : 0.74;
    if (prevT < 0) bombAirPuff(ex.cx, ex.cy, 0, -140 * scale, 19 * scale, 0.46, wet);
    // Successive pairs of jets flare in opposite directions. The pressure
    // solver curls them into rolls. At the outer edge the impulse moves
    // existing dye only, except for the spray rising through a wet blast.
    var rays = ex.large ? 8 : 6;
    for (var pass = 0; pass < 2; pass++) for (var i = 0; i < rays && bombSmokeCount < budget; i++) {
      var frac = (pass ? 0.46 : 0.11) + (i % 4) * (pass ? 0.085 : 0.034);
      var at = ex.travel * frac;
      if (at <= prevT || at > ex.t) continue;
      var angle = (i + pass * 0.34) * Math.PI * 2 / rays - Math.PI * 0.5;
      var nx = Math.cos(angle), ny = Math.sin(angle), dist = ex.reach * frac;
      var room = bombWaveLimit(ex, nx, ny) - dist;
      if (room < 3) continue;
      var curl = (i % 2 ? -1 : 1) * 0.37;
      var speed = (pass ? 136 : 248) * scale;
      var density = pass ? Math.max(0, -ny) * wet * 0.14 : 0.21;
      var radius = Math.min((pass ? 24 : 13) * scale, room + 4);
      bombAirPuff(ex.cx + nx * dist, ex.cy + ny * dist,
        (nx - ny * curl) * speed, (ny + nx * curl - 0.35) * speed, radius, density, wet);
    }
  }

  function bombAirPulse(ex, prevT) {
    if (bathMode || prevT >= ex.travel) return;
    var before = ex.reach * prevT / ex.travel;
    var front = ex.reach * Math.min(1, ex.t / ex.travel);
    bombAirSmoke(ex, prevT);
    if (weatherTune.enabled && !PERF_DISABLE_WEATHER) {
      if (worldRainEnabled && !PERF_DISABLE_WATER) {
        bombAirScatter(ex, rain.drops, front, 540);
        bombAirScatter(ex, snow.grains, front, 490);
      } else if (!worldRainEnabled && precipActive) {
        bombAirScatter(ex, precipParts, front, 210);
      }
    }
    bombAirScatter(ex, treeLeaves, front, 225);
    bombAirScatter(ex, bombSparks, front, 385);
    bombAirScatter(ex, rocketSparks, front, 430);
    bombAirScatter(ex, rocketWake, front, 325);
    bombAirScatter(ex, rocketWash, front, 290);
    bombAirScatter(ex, skySlimeDust, front, 215);
    bombAirSurface(ex, before, front);
  }
