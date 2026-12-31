  /* ---- Detonation and travelling pressure ---- */
  // Split the outer bank along the same profiles that a drill can finish.
  // The inner face has to be open. Leave structural rock, sealed ore, and
  // the block currently under the drill alone. A second hit can open another
  // face but only the normal clearing path can take the last piece.
  function bombCraterRim(row, col) {
    function split(r, c, dy, dx, dir) {
      var t = getTileObj(r, c);
      if (!t || r < SKY_ROWS || tileAt(r - dy, c - dx) ||
          (t.type !== 'dirt' && t.type !== 'stone') || t.pondBasin ||
          (drilling && drilling.r === r && drilling.c === c)) return;
      var old = t.bore, faces = Object.assign({}, old && old.faces);
      if (faces[dir]) return;
      var work = t.type === 'dirt' ? .48 : .34;
      var part = work * (.86 + .22 * tileHash01(r, c, 846));
      var progress = Math.max(old ? old.progress : 0, part);
      var radius = 8.6 + tileHash01(r, c, 357) * 2;
      var center = 6 * tileHash01(r, c, 189) - 3;
      faces[dir] = {v:center, radius:radius, feed:part * 14 - radius, bite:1, progress:part};
      world[r][c] = Object.assign({}, t, {bore:{faces:faces, progress:progress}});
      drillBoresDirty = true;
      saveNoteRow(r);
      drillBoreChanged(r, c);
    }
    // Only the middle of each wall takes the normal impact. A shallow
    // bite leaves one fault for the drill, without cutting a row of
    // identical sockets into the floor under the sand.
    split(row + 2, col, 1, 0, 'd');
    split(row - 2, col, -1, 0, 'u');
    split(row, col + 2, 0, 1, 'r');
    split(row, col - 2, 0, -1, 'l');
  }

  function bombQuiet() {
    return combatReduceMotion || !!(window.SluiceOptions && SluiceOptions.lowFlash);
  }

  // All receivers, including the liquid shaders, use this same 96-ray
  // aperture. Scan once per detonation after the cut, never once per
  // grain. Skip empty cells and sample the actual mask inside a notch.
  var BOMB_RAYS = 96;
  function bombTrace(cx, cy, dx, dy, reach) {
    var x = Math.floor(cx / TILE), y = Math.floor(cy / TILE);
    var sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    var tx = Math.abs(dx) < 1e-7 ? Infinity : ((x + (sx > 0 ? 1 : 0)) * TILE - cx) / dx;
    var ty = Math.abs(dy) < 1e-7 ? Infinity : ((y + (sy > 0 ? 1 : 0)) * TILE - cy) / dy;
    var stepX = TILE / Math.abs(dx), stepY = TILE / Math.abs(dy);
    var d = 0;
    while (d < reach) {
      var t = tileAt(y, x);
      if (t) {
        if (!t.bore) return d;
        for (var s = d + .01, end = Math.min(tx, ty, reach); s < end; s += .5)
          if (!drillBoreOpenAt(y, x, cx + dx * s, cy + dy * s)) return s;
      }
      if (tx < ty) { d = tx; tx += stepX; x += sx; }
      else { d = ty; ty += stepY; y += sy; }
    }
    return reach;
  }

  function bombWaveLimit(ex, dx, dy) {
    var k = Math.round(Math.atan2(dy, dx) * (BOMB_RAYS / (2 * Math.PI)));
    return ex.limits[k < 0 ? k + BOMB_RAYS : k];
  }

  // Also used by shader warm-up. No state changes and no sound here.
  function buildExplosion(cx, cy, r, large, wet) {
    var ex = {blast:true, cx:cx, cy:cy, large:large, wet:wet || 0, t:0, r:r,
      reach:TILE * (large ? 5 : 3), travel:large ? .24 : .17, life:large ? .98 : .78,
      limits:new Float32Array(BOMB_RAYS), struck:new WeakSet(), sparks:[], quiet:bombQuiet()};
    ex.aperture = new Path2D();
    for (var k = 0; k < BOMB_RAYS; k++) {
      var a = k * 2 * Math.PI / BOMB_RAYS, x = Math.cos(a), y = Math.sin(a);
      var d = ex.limits[k] = bombTrace(cx, cy, x, y, ex.reach);
      // A sliver of reflected light on the stone at the end of each ray.
      ex.aperture.lineTo(x * (d + 2.5), y * (d + 2.5));
    }
    ex.aperture.closePath();
    bombIgnition(ex);
    return ex;
  }

  function bombFire(ex, b) {
    var large = ex.large, pan = sfxPanAt(ex.cx);
    var distance = Math.hypot(player.x + PLAYER_W / 2 - ex.cx, player.y + PLAYER_H / 2 - ex.cy);
    var close = Math.max(0, 1 - distance / (ex.reach * 1.85));
    if (bombTune.SHAKE && !ex.quiet)
      addTrauma((large ? .53 : .32) * bombTune.SHAKE * close);
    if (!ex.quiet) player.tremor = Math.max(player.tremor || 0, close * (large ? 1 : .7));
    if (close > .3 && !combatReduceMotion) _hapPulse(close * (large ? .92 : .51), .45, large ? 120 : 65);
    var rate = 1 - .23 * ex.wet + (b.chained ? .08 : b.boomNow ? -.04 : 0);
    var body = bombAudibility(ex.cx, ex.cy, (large ? 35 : 27) * TILE);
    var surface = bombAudibility(ex.cx, ex.cy, 17 * TILE);
    if (body > .025) sfxPlay(large ? 'bomb-large' : 'bomb-small',
      {pan:pan, rate:rate, gain:body * (b.chained ? .82 : 1)});
    if (surface > .04) {
      if (ex.wet > .25) sfxPlay('liquid-enter', {pan:pan, gain:.65 * surface, rate:.77});
      else if (ex.cleared) sfxPlay(ex.stone ? 'drill-break-stone' : 'drill-break-dirt',
        {pan:pan, gain:.49 * surface, rate:large ? .81 : 1.12});
    }
    bombPressure(ex, -1);
  }

  // Each charge or chip receives a single impulse even if carried along
  // the front. Include the whole interior so a piece crossing the front
  // between frames still gets its kick. A second blast can pick up the same piece and throw it again.
  function bombSweep(ex, list, radius, kind) {
    var rr = radius * radius;
    for (var i = 0; i < list.length; i++) {
      var p = list[i], dx = p.x - ex.cx, dy = p.y - ex.cy, d2 = dx * dx + dy * dy;
      if (d2 > rr || ex.struck.has(p)) continue;
      var d = Math.sqrt(d2);
      if (d > bombWaveLimit(ex, dx, dy)) continue;
      ex.struck.add(p);
      var fall = 1 - d / ex.reach, nx = d > 1 ? dx / d : 0, ny = d > 1 ? dy / d : -1;
      if (kind === 'charge') {
        if (fall < .09 || p.boomNow) continue;
        // A very close stack fans apart in firing order. The shortened
        // fuses stay distinct even when two sticks settled on the same lip.
        var slot = ex.chainCount || 0;
        ex.chainCount = slot + 1;
        if (d < p.rad * 2) nx = slot % 2 ? -.59 : .59;
        var kick = (ex.large ? 330 : 232) * fall * (1 - .42 * ex.wet);
        if (bombAim && bombAim.charge === p) bombAim = null;
        p.resting = false;
        p.vx = Math.max(-460, Math.min(460, p.vx + nx * kick));
        p.vy = Math.max(-335, Math.min(440, p.vy + (ny * .72 - .47) * kick));
        p.angVel += nx * 10;
        if (!p.chained) {
          p.fuseT = Math.min(p.fuseT, .115 + .13 * (1 - fall) + Math.min(slot, 5) * .068);
          p.chained = true;
        }
        continue;
      }
      var force = (ex.large ? 325 : 235) * fall * (1 - .33 * ex.wet);
      if (kind === 'dust') {
        p.cutting = true;
        p.vx = (p.vx || 0) + nx * force * .72;
        p.vy -= (.46 - .31 * ny) * force;
        p.r1 *= 1.3;
      } else {
        // Vent down-facing fragments upward off the new crater floor.
        // Light grit goes farther and settles before the heavy rubble.
        var chip = kind === 'chip';
        p.rest = p.stuck = false;
        var lift = chip ? .52 + .54 * mineRand(0, 1) : .93;
        var side = nx * .93 + mineRand(-.21, .21);
        p.vx = Math.max(-510, Math.min(510, p.vx + side * force));
        p.vy = Math.max(-510, Math.min(510, p.vy + (ny * .64 - lift) * force));
        if (chip) p.vrot = side * 13;
        p.maxT = Math.max(p.maxT, p.t + (chip ? .78 : .38) + .22 * fall);
      }
    }
  }

  function bombPressure(ex, prevT) {
    var radius = Math.max(4, Math.min(1, ex.t / ex.travel) * ex.reach);
    if (bombTune.CHAIN) bombSweep(ex, liveBombs, radius, 'charge');
    bombSweep(ex, mineChips, radius, 'chip');
    bombSweep(ex, mineGrit, radius, 'grit');
    bombSweep(ex, mineDust, radius, 'dust');
    // Loose cinders and gel droplets caught by a second detonation.
    bombAirScatter(ex, jelloSplats, radius, 285);
    bombAirScatter(ex, combatSparks, radius, 305);
    for (var i = 0; i < explosions.length; i++) {
      var other = explosions[i];
      if (other !== ex && other.blast) bombAirScatter(ex, other.sparks, radius, 235);
    }
    bombWashPulse(ex, radius);
    bombSlimePulse(ex, prevT);
    bombAirPulse(ex, prevT);
  }

  function bombAdvance(ex, dt) {
    var prevT = ex.t;
    ex.t += dt;
    if (prevT < ex.travel) bombPressure(ex, prevT);
    // One delayed tail for the shower, independent of the number of
    // particles or cut cells. No wall-clock callbacks while paused.
    if (prevT < ex.travel && ex.t >= ex.travel && (ex.cleared || ex.wet > .3)) {
      var heard = bombAudibility(ex.cx, ex.cy, 17 * TILE);
      if (heard > .04) sfxPlay(ex.wet > .3 ? 'liquid-exit' : 'debris',
        {pan:sfxPanAt(ex.cx), rate:ex.large ? .83 : 1.18, gain:heard * (ex.large ? .55 : .36)});
    }
    bombSparkStep(ex, dt);
  }

  // The mill is a separate WebGPU world. When the leading edge catches
  // its frame, jolt the rack once through its native material solver.
  // The screen, pump and mats keep ownership of all the original parcels.
  function bombWashPulse(ex, front) {
    var b = washBed;
    if (ex.hitRack || !b || !b.ready || !b.count || b.lifting || b.retired) return;
    var x = ex.cx - sluiceAnchorX(), y = ex.cy - sluiceTop();
    var dx = washClamp(x, WASH_LEFT, WASH_RIGHT) - x;
    var dy = washClamp(y, 0, b.sump) - y;
    var d = Math.hypot(dx, dy);
    if (d > front || d > bombWaveLimit(ex, dx, dy)) return;
    ex.hitRack = true;
    var side = x < (WASH_LEFT + WASH_RIGHT) * .5 ? 1 : -1;
    try { b.model.jolt(side * (ex.large ? 80 : 42) * (1 - d / ex.reach)); }
    catch (e) { washFault(b, e); }
  }
