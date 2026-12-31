  /* ---- Skipping a live charge across a pool ---- */
  // Probe the same particle mirror as the Scoop. Keep a short vertical
  // profile under the moving nose so spray, loose snow and a thin wet film
  // cannot impersonate a deep surface. No GPU readback is requested here.
  var bombWaterRows = new Uint16Array(32);
  var bombWaterTop = new Float32Array(32);
  var bombWaterWakes = [];

  function bombSampleWater(b, dt) {
    if (b.waterWake) {
      b.waterWake.t += dt;
      if (b.waterWake.t > b.waterWake.travel + .16 + LIQUID_LONGEST_FRAME) b.waterWake = null;
    }
    if (b.skips && b.vy < -215) b.skips = 0;   // another hard throw
    b.sampleT = (b.sampleT || 0) - dt;
    var speed = Math.max(1, b.vy, Math.abs(b.vx) * .6);
    if (b.sampleT > 0 && (b.resting || speed * dt < 3.5)) return false;
    b.sampleT = b.resting ? .095 : Math.min(.07, 3.5 / speed);
    var wetBefore = b.wet;
    b.wet = 0;
    if (!liquidCount || bathMode || lunarActive) return true;

    var feet = b.y + b.rad, top = feet - 5, width = b.rad + 1;
    var entry = !b.resting && !b.waterWake && b.vy > 36 && wetBefore < .24;
    var approach = b.vy + bombTune.GRAV * dt;
    var reach = feet + approach * dt;
    var radius = b.rad + 2, count = 0;
    if (entry) bombWaterRows.fill(0);
    for (var i = 0; i < liquidCount; i++) {
      if (liquidType[i] === 5) continue;
      var y = liquidY[i], dy = y - b.y;
      if (dy < -radius || (dy > radius && (!entry || y > reach + 7))) continue;
      var dx = liquidX[i] - b.x;
      if (dx * dx + dy * dy <= radius * radius) count++;
      if (!entry || y < top || y > reach + 7) continue;
      var at = Math.min(dt, Math.max(0, (y - feet) / approach));
      if (Math.abs(dx - b.vx * at) > width) continue;
      var row = Math.floor((y - top) / 3);
      if (row >= bombWaterRows.length) continue;
      if (!bombWaterRows[row]++ || y < bombWaterTop[row]) bombWaterTop[row] = y;
    }
    var step = LIQUID_CELL * LIQUID_PDELTA;
    b.wet = Math.min(1, count * step * step / (Math.PI * radius * radius));
    if (!entry || b.wet > .55) return true;
    // Two consecutive occupied strips confirm a connected patch. Trigger
    // on the swept bottom of the charge, before a shallow pool's floor.
    var dense = Math.ceil(width * 6 * .31 / (step * step));
    for (var j = 0; j < bombWaterRows.length - 1 && top + 3 * j <= reach; j++) {
      if (bombWaterRows[j] < dense || bombWaterRows[j + 1] < dense) continue;
      var surface = bombWaterTop[j];
      if (surface > reach) break;
      var eta = Math.max(0, (surface - feet) / approach);
      var x = b.x + b.vx * eta;
      if (liquidLineClear(b.x, b.y, x, surface) && !liquidWorldSolidAt(x, surface))
        bombWaterEntry(b, x, surface, dt - eta);
      break;
    }
    return true;
  }

  function bombWaterEntry(b, x, y, elapsed) {
    var large = b.size === 'large', along = Math.abs(b.vx);
    var energy = Math.min(1, (b.vy + along * .35) / 355);
    var skip = !b.skips && (large ? along > 175 && along > b.vy * 1.2 :
      along > 95 && along > b.vy * .36);
    // A small, short pressure pulse just below the contact point moves
    // only material already in the pool. It travels through open space
    // like the detonation, but cannot damage rock or trip another fuse.
    var cy = liquidWorldSolidAt(x, y + 3) ? y : y + 3;
    var wake = b.waterWake = {cx:x, cy:cy, t:elapsed, travel:.042, wet:.65,
      reach:(large ? 17 : 14) + 9 * energy, entrySpeed:(large ? 79 : 65) + 92 * energy,
      limits:new Float32Array(BOMB_RAYS)};
    for (var k = 0; k < BOMB_RAYS; k++) {
      var a = k * 2 * Math.PI / BOMB_RAYS;
      wake.limits[k] = bombTrace(x, cy, Math.cos(a), Math.sin(a), wake.reach);
    }
    var heard = bombAudibility(x, y, 15 * TILE);
    if (heard > .04) sfxPlay('liquid-enter', {pan:sfxPanAt(x), gain:(.18 + .35 * energy) * heard, rate:large ? .93 : 1.21});
    // The horizontal sweep still belongs to the projectile integrator.
    // Never snap the body down through the lip it is about to clear.
    if (!skip || liquidWorldSolidAt(b.x, y + 1) || liquidWorldSolidAt(b.x, y + 1 - 2 * b.rad)) return;
    var rebound = Math.min(195, (large ? .32 : .48) * b.vy + along * .22);
    b.y = y - b.rad + 1;
    b.vx *= large ? .69 : .83;
    b.vy = -rebound;
    b.angVel = b.vx / b.rad * .81;
    b.skips = 1;
    b.wet = 0;
  }

  // A wake belongs to its live charge. Collect it once per liquid frame
  // so detonations, resets and scene changes leave no detached splash.
  function bombCollectWaterWakes() {
    bombWaterWakes.length = 0;
    if (bathMode || lunarActive) return;
    for (var i = 0; i < liveBombs.length; i++) {
      if (liveBombs[i].waterWake) bombWaterWakes.push(liveBombs[i].waterWake);
    }
  }
