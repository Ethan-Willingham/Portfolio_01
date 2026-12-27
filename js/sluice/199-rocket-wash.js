  // Each nozzle has its own footprint. Only the moving air is attached
  // to the rig. Loose material keeps its world position after a flyby.
  function newWashJet() {
    return { power:0, carry:0, age:0, x:0, y:0, nx:0, ny:0, swept:0, lastX:0, lastY:0, left:TILE, right:TILE };
  }
  var rocketWashJets = [newWashJet(), newWashJet()];
  function stopWashJet(j, dt) {
    j.power = j.carry = j.age = 0;
    j.swept = dt ? j.swept * Math.exp(-dt * 1.35) : 0;
  }
  function resetWashJets(dt) {
    for (var i = 0; i < rocketWashJets.length; i++) stopWashJet(rocketWashJets[i], dt);
  }

  // A hover gradually scours the loose surface clean. Short taps pick
  // up where the previous burn left off. Moving a tile onto fresh ground
  // restores most of the supply without a pop at a grid boundary.
  function washSupply(j, dt, moon) {
    var moved = Math.hypot(j.x - j.lastX, j.y - j.lastY);
    j.swept *= Math.exp(-moved / (TILE * 0.58));
    j.lastX = j.x; j.lastY = j.y;
    var supply = 1 - 0.66 * j.swept;
    j.swept += (1 - j.swept) * (1 - Math.exp(-dt * 4.2 * j.power));

    // Restrict the reflected light to continuous, exposed faces. A
    // corner has less room to vent, so it needs less airborne material.
    var solid = moon ? lunarWashSolid : rocketInSolid;
    var u = -j.ny * (j.x - j.col * TILE) + j.nx * (j.y - j.row * TILE);
    if (j.ny > 0 || j.nx < 0) u += TILE;
    j.left = j.right = TILE;
    for (var sign = -1; sign <= 1; sign += 2) {
      var edge = sign < 0 ? u : TILE - u;
      var x = j.x - sign * j.ny * (edge + 1), y = j.y + sign * j.nx * (edge + 1);
      var blocked = solid(x + j.nx, y + j.ny);
      if (blocked || !solid(x - j.nx, y - j.ny)) {
        if (sign < 0) j.left = edge;
        else j.right = edge;
      }
      if (blocked) supply *= 0.74;
    }
    return supply;
  }

  // Step along exact tile boundaries. A sampled distance can sit several
  // pixels inside the ground and lose an entire frame's worth of grit.
  function traceWashFace(j, x, y, dx, dy, reach, cellAt) {
    var col = Math.floor(x / TILE), row = Math.floor(y / TILE);
    var sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
    var stepX = dx ? TILE / Math.abs(dx) : Infinity;
    var stepY = dy ? TILE / Math.abs(dy) : Infinity;
    var tx = dx ? ((col + (dx > 0 ? 1 : 0)) * TILE - x) / dx : Infinity;
    var ty = dy ? ((row + (dy > 0 ? 1 : 0)) * TILE - y) / dy : Infinity;
    var nx = 0, ny = -1, d = 0, tile = cellAt(row, col);
    if (tile) {
      // Suspension and banking can tuck one nozzle just inside a lip.
      if (dy < 0.5 || y - row * TILE > 3 || cellAt(row - 1, col)) return false;
      y = row * TILE;
    }
    while (!tile) {
      d = Math.min(tx, ty);
      if (!(d < reach)) return false;
      if (tx < ty) { col += sx; tx += stepX; nx = -sx; ny = 0; }
      else { row += sy; ty += stepY; nx = 0; ny = -sy; }
      tile = cellAt(row, col);
    }
    j.x = x + dx * d; j.y = y + dy * d; j.nx = nx; j.ny = ny;
    j.dist = d; j.row = row; j.col = col; j.type = tile.type || tile; j.shiny = !!tile.shiny;
    return true;
  }

  // Snow and liquid already move under thrust. Use their contact grids
  // and let the physical material take the jet in place of dry dust.
  function washWetGrid() {
    return worldRainEnabled && !bathMode && !PERF_DISABLE_WATER && !PERF_DISABLE_WEATHER && weatherTune.enabled;
  }
  function dampWashFace(x, y, mapped) {
    if (worldSnowEnabled && snowBedContact(x, y)) return true;
    return mapped ? rainContactCount(rainCell(x, y)) >= 4 :
      !PERF_DISABLE_WATER && liquidCount && liquidSampleCircle(x, y, 6).wet > 0.18;
  }
  function washContact(j, nozzle, dir, reach) {
    if (!traceWashFace(j, nozzle.x, nozzle.y, dir.x, dir.y, reach, tileAt)) return false;
    if (j.type === 'wall' || j.type === 'jello') return false;
    var mapped = washWetGrid();
    for (var s = 0; s < j.dist; s += 3) {
      var px = nozzle.x + dir.x * s, py = nozzle.y + dir.y * s;
      if (rocketInJello(px, py) || rocketInSkySlime(px, py)) return false;
      if (mapped && rainContactCount(rainCell(px, py)) >= 4) return false;
    }
    var ax = j.x + j.nx * 1.2, ay = j.y + j.ny * 1.2;
    if (rocketInJello(ax, ay) || rocketInSkySlime(ax, ay)) return false;
    return !dampWashFace(ax, ay, mapped);
  }

  // The dust takes the tone of the host rock. Individual flakes pick
  // up the colour of its mineral inclusions, or the actual hatch slats.
  var washTimber = { mid:'#624138', bot:'#2c2224', top:'#977057', warm:'#d6a66c' };
  var washPaving = { mid:'#887061', bot:'#62443f', top:'#b3967a', hi:'#d8c3a7' };
  function washMaterial(j) {
    var kind = j.type;
    if (kind === 'dirt' || kind === 'stone') {
      if (j.row === DECK_ROW && j.col === sluiceShaftCol() && !j.shiny) return washTimber;
      return materialPalette(kind, cacheLayerName(getLayerAt(j.row, j.col), kind));
    }
    if (!kind || kind === 'foundation' || !ORES[kind]) return washPaving;
    return TILE_MATERIALS[kind] ? materialPalette(kind, 'default') : ORES[kind];
  }
  function washShade(j, pal) {
    if (pal === washTimber) return 0;
    if (pal === washPaving) return 1;
    if (pal === TILE_MATERIALS.dirt.permafrost) return 2;
    if (pal === TILE_MATERIALS.dirt.crystal) return 3;
    if (j.type === 'dirt' || (ORES[j.type] && ORES[j.type].host === 'dirt')) return 0;
    if (pal === TILE_MATERIALS.stone.topsoil || pal === TILE_MATERIALS.stone.fossil) return 1;
    return 2;
  }

  // Keep cosmetic randomness out of weather and world generation.
  var washSeed = 21873;
  function washRand() {
    washSeed = (Math.imul(washSeed, 1664525) + 1013904223) >>> 0;
    return washSeed / 4294967296;
  }

  function throwWash(j, outside, dir, delay) {
    var T = rocketTune, pal = j.material;
    var roll = washRand(), dust = roll < 0.44;
    var chip = roll > (pal === washPaving ? 0.975 : pal === washTimber ? 0.95 : 0.94);
    var size = Math.max(0, T.wash_size) * (0.68 + 0.64 * washRand());
    var power = Math.sqrt(j.power);
    var crest = dust && roll < 0.16;
    // The two inner streams meet and escape mostly outboard. Banking
    // tips the split downwind. A wall strike runs mainly down the face.
    var tangent = -dir.x * j.ny + dir.y * j.nx;
    var bias = outside * 0.30 * Math.abs(j.ny) + tangent * 0.88;
    var side = washRand() < 0.5 + Math.max(-0.47, Math.min(0.47, bias)) ? 1 : -1;
    var speed = T.wash_speed * power * (1 + (2 * washRand() - 1) * T.wash_speed_jitter);
    speed *= (dust ? (crest ? 1.62 : 1.18) : chip ? 1.06 : 1.68) * (1 + side * tangent * 0.53);
    var high = washRand();
    var lift = T.wash_lift * power * (dust ? (crest ? 0.48 + high * 0.80 : 0.12 + high * 0.28) :
      chip ? 1.24 + high * 2.42 : 0.75 + high * high * 3.12);
    var scatter = side * washRand() * (2 + j.dist * 0.045);
    var offset = chip ? 1.15 : 0.68;
    var x = j.x + j.nx * offset - j.ny * scatter, y = j.y + j.ny * offset + j.nx * scatter;
    if (rocketInSolid(x, y) || rocketInJello(x, y) || rocketInSkySlime(x, y)) return;
    var life = T.wash_life * (0.83 + washRand() * 0.48) * (dust ? (crest ? 1.80 : 1.25) : chip ? 1.21 : 0.94);
    var hot = pal.warm || pal.hi || pal.highlight || pal.color;
    rocketWash.push({
      kind:dust ? 'dust' : chip ? 'chip' : 'grit',
      x:x, y:y, vx:j.nx * lift - j.ny * speed * side, vy:j.ny * lift + j.nx * speed * side,
      age:-delay, life:life, power:power, phase:washRand() * 6.28,
      size:size * (dust ? 1.34 : chip ? 0.44 : 0.29), side:side, crest:crest,
      heat:Math.max(0, 1 - j.dist / (T.core_length * 1.3 + 1)),
      shade:j.shade, edge:hot, base:pal.mid || pal.base || pal.color,
      dark:pal.bot || pal.shadow || '#423a34', bounces:0
    });
  }

  function feedRocketWash(nozzles, dir, dt) {
    var T = rocketTune, distance = Math.min(400, T.wash_distance);
    if (!T.wash_enabled || !rocketJetVisible() || !(distance > 0 && T.wash_rate > 0 && dt > 0)) {
      resetWashJets(dt); return;
    }
    var force = Math.min(1.45, Math.max(0, rocketTuneNum(player.jetForce, 0) / 880));
    var quiet = combatReduceMotion;
    var slots = Math.max(0, 144 - rocketWash.length);
    for (var i = 0; i < 2; i++) {
      var j = rocketWashJets[i];
      if (!washContact(j, nozzles[i], dir, distance)) {
        stopWashJet(j, dt); continue;
      }
      j.age += dt;
      var near = 1 - j.dist / distance;
      // The jet already has a spool ramp. Use its real pressure once,
      // with a soft falloff on distant faces, even during a hard catch.
      j.power = rocketIntensity * near * near * (0.55 + force * 0.43);
      j.material = washMaterial(j);
      j.shade = washShade(j, j.material);
      var loose = j.material === washPaving || j.type === 'barrier' ? 0.49 :
        j.material === washTimber ? 0.77 : j.type === 'dirt' ? 1 : j.type === 'stone' ? 0.84 : 0.67;
      var supply = washSupply(j, dt, false) * loose;
      j.carry += Math.min(3000, T.wash_rate) * 0.405 * supply * j.power * (quiet ? 0.38 : 1) * dt;
      var count = Math.floor(j.carry);
      j.carry -= count;
      // Stagger births within the tick so a slow frame doesn't launch
      // a row of identical arcs. Leave headroom for independent landings.
      // Share the last few slots between both nozzles at high rates.
      count = Math.min(count, i ? 144 - rocketWash.length : Math.ceil(slots / 2));
      for (var n = 0; n < count; n++) {
        throwWash(j, i ? 1 : -1, dir, (n + washRand()) * dt / count);
      }
    }
  }

  function advanceWashGrain(p, dt, drag, moon) {
    var dust = p.kind === 'dust';
    if (dust) {
      // A low sheet rolls up as its leading edge slows. Near the surface
      // the same advected gusts that carry leaves and snow shear the cloud.
      p4AirAt(p.x, p.y);
      var turn = p.age / p.life, eddy = Math.sin(turn * 5.8 + p.phase);
      var windX = p4AirX, windY = p4AirY;
      if (p4Fan.power) {
        var fan = 330 * p4FanForce(p.x, p.y);
        windX += p4Fan.dx * fan; windY += p4Fan.dy * fan;
      }
      var follow = 1 - Math.exp(-drag * dt * (1.44 + 1.48 * turn));
      p.vx += (windX + 18 * eddy - p.vx) * follow;
      p.vy += (windY - (p.crest ? 1.1 + 0.62 * eddy : 0.42 + 0.38 * eddy) * rocketTune.wash_lift * p.power * Math.sin(turn * 4.3) - p.vy) * follow;
    } else if (moon) {
      p.vy += (760 / 6) * dt;
    } else {
      p.vy += 760 * dt;
      p.vx *= Math.exp(-drag * dt * (p.kind === 'chip' ? 0.42 : 0.82));
    }
    // Split long strides so even the fastest tuned preset stops at a
    // one-tile lip. Dust folds up a shaft wall, grit skips and settles.
    var solid = moon ? lunarWashSolid : rocketInSolid;
    var steps = Math.max(1, Math.ceil((Math.abs(p.vx) + Math.abs(p.vy)) * dt / 7));
    var h = dt / steps;
    for (var k = 0; k < steps; k++) {
      var x = p.x + p.vx * h;
      if (!solid(x, p.y)) p.x = x;
      else {
        // Resolve at the face instead of bouncing from the last
        // sample, which can still be several pixels away at low FPS.
        var wall = p.vx > 0 ? Math.floor(x / TILE) * TILE : (Math.floor(x / TILE) + 1) * TILE;
        p.x = wall - Math.sign(p.vx) * 0.3;
        if (dust) p.vy -= Math.abs(p.vx) * 0.34;
        p.vx *= dust ? -0.09 : -0.32;
      }
      var y = p.y + p.vy * h;
      if (!solid(p.x, y)) p.y = y;
      else if (dust) p.vy *= -0.16;
      else {
        if (++p.bounces > 2 || Math.abs(p.vy) < 16) return false;
        var floor = p.vy > 0 ? Math.floor(y / TILE) * TILE : (Math.floor(y / TILE) + 1) * TILE;
        p.y = floor - Math.sign(p.vy) * 0.4;
        p.vy *= -0.34; p.vx *= 0.64;
      }
    }
    return !solid(p.x, p.y) && (moon || (!rocketInJello(p.x, p.y) && !rocketInSkySlime(p.x, p.y)));
  }

  function stepRocketWash(dt, grains, moon) {
    var drag = rocketTuneNum(rocketTune && rocketTune.wash_drag, 1.9);
    var mapped = !moon && grains.length && washWetGrid();
    var write = 0;
    for (var k = 0; k < grains.length; k++) {
      var p = grains[k];
      p.age += dt;
      if (p.age >= p.life) continue;
      if (p.landing) {
        p.vx *= Math.exp(-drag * dt); p.vy *= Math.exp(-drag * dt * 0.5);
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (rocketInSolid(p.x, p.y)) continue;
      } else if (!advanceWashGrain(p, Math.min(dt, p.age), drag, moon)) continue;
      if (mapped && rainContactCount(rainCell(p.x, p.y)) >= 4) continue;
      grains[write++] = p;
    }
    grains.length = write;
  }

  // During free lunar flight there is no atmosphere to sustain a curl.
  // Use the Moon's own wrapped rock map, canted nozzles and gravity.
  // The scripted approach already has its own timed touchdown spray.
  function lunarWashTile(r, c) { return lunarAt(c, r); }
  function lunarWashSolid(x, y) { return lunarAt(Math.floor(x / TILE), Math.floor(y / TILE)); }

  function stepLunarWash(p, dt) {
    var T = rocketTune;
    var firing = p.thrusting && p.thrustSpool > 0.035 && !PERF_DISABLE_ROCKET &&
      T.enabled && T.wash_enabled && T.wash_rate > 0 && T.wash_distance > 0;
    if (lunar.depart) { p.wash = null; return; }
    if (!firing && !p.wash) return;
    var wash = p.wash || (p.wash = { jets:[newWashJet(), newWashJet()], grains:[] });
    var angle = p.bodyTiltRender, cs = Math.cos(angle), sn = Math.sin(angle);
    var reach = Math.min(110, T.wash_distance);
    for (var i = 0; i < 2; i++) {
      var j = wash.jets[i], side = i ? 1 : -1;
      var x = p.renderX + 11 + cs * side * 6 - sn * 10;
      var y = p.renderY + 14.56 + sn * side * 6 + cs * 10;
      var a = angle - side * 0.045;
      if (!firing || !traceWashFace(j, x, y, -Math.sin(a), Math.cos(a), reach, lunarWashTile)) {
        stopWashJet(j, dt); continue;
      }
      j.age += dt;
      j.power = p.thrustSpool * Math.pow(1 - j.dist / reach, 2);
      var tones = lunarTones[j.type];
      var supply = washSupply(j, dt, true);
      j.carry += Math.min(3000, T.wash_rate) * supply * j.power * (combatReduceMotion ? 0.058 : 0.235) * dt;
      var count = Math.floor(j.carry);
      j.carry -= count;
      for (var n = 0; n < count && wash.grains.length < 84; n++) {
        var chip = washRand() < 0.068, power = Math.sqrt(j.power);
        var run = (j.nx || side) * (0.52 + washRand() * 0.66) * T.wash_speed * power * (chip ? 0.53 : 1);
        var lift = (0.3 + washRand() * (chip ? 1.64 : 1.02)) * T.wash_lift * power * 1.46;
        wash.grains.push({
          kind:chip ? 'chip' : 'grit', side:side, x:j.x + j.nx, y:j.y + j.ny,
          vx:j.nx * lift - j.ny * run, vy:j.ny * lift + j.nx * run,
          age:-(n + washRand()) * dt / count, life:T.wash_life * (1.54 + washRand()),
          phase:washRand() * 6.28, size:T.wash_size * (chip ? 0.54 : 0.28),
          base:tones[4], edge:tones[6], dark:tones[1], bounces:0, power:power, heat:Math.max(0, 1 - j.dist / 30)
        });
      }
    }
    stepRocketWash(dt, wash.grains, true);
    if (!firing && !wash.grains.length) p.wash = null;
  }

  // Bake four ragged, backlit curls once under the loading cover. Air
  // stretches the skirt flat at birth; the crown opens as it slows.
  var washAtlas = null;
  function buildWashAtlas() {
    var cv = document.createElement('canvas');
    cv.width = 80 * 4; cv.height = 56 * 4;
    var g = cv.getContext('2d'), pixels = g.createImageData(cv.width, cv.height);
    var data = pixels.data;
    var shadow = [[89,54,34], [87,72,64], [63,65,73], [48,38,58]];
    var light = [[247,197,132], [224,203,176], [187,198,207], [180,158,195]];
    for (var i = 0; i < 4; i++) {
      var salt = 650 + i * 64;
      for (var py = 0; py < 56; py++) for (var px = 0; px < 80; px++) {
        var x = (px - 40) / 39, y = (py - 28) / 27;
        var a = _voidNoise2D(x * 2.7, y * 2.6, salt), b = _voidNoise2D(x * 4, y * 3, salt + 1);
        var u = x - 0.24 + 0.15 * a, v = y + 0.16 * b;
        var curl = 3.6 * Math.exp(-3 * (u * u + v * v));
        var xx = u * Math.cos(curl) - v * Math.sin(curl), yy = u * Math.sin(curl) + v * Math.cos(curl);
        var billow = _voidNoise2D(xx * 4, yy * 3, salt + 2);
        var fray = _voidNoise2D(xx * 11, yy * 9, salt + 3) + 0.54 * _voidNoise2D(x * 26, y * 21, salt + 4);
        var skirt = y - 0.24 + x * 0.29 + 0.12 * a;
        var density = Math.max(1 - u * u * 2.3 - v * v * 1.95, 0.72 - x * x - 6 * skirt * skirt);
        density = Math.max(0, density + 0.35 * billow + 0.23 * fray);
        var alpha = Math.min(1, density * 1.18) * Math.max(0, Math.min(1, (1 - Math.max(Math.abs(x),Math.abs(y))) * 5));
        var lit = Math.max(0, Math.min(1, 0.66 - y * 0.45 + 0.19 * billow + 0.18 * fray));
        for (var k = 0; k < shadow.length; k++) {
          var at = 4 * ((py + k * 56) * cv.width + i * 80 + px);
          for (var c = 0; c < 3; c++) data[at + c] = shadow[k][c] + (light[k][c] - shadow[k][c]) * lit;
          data[at + 3] = alpha * 255;
        }
      }
    }
    g.putImageData(pixels, 0, 0);
    return cv;
  }

  function washContactLight(j, tier, quiet) {
    var T = rocketTune;
    if (!j.power || !T.wash_impact_enabled || !T.wash_impact_size) return;
    var close = Math.max(0, 1 - j.dist / (T.core_length * (1.12 + 0.10 * tier) + 1));
    if (!close) return;
    var pulse = quiet ? 0.21 : 0.46 + 0.023 * Math.sin(j.age * T.wash_impact_pulse_freq * 6.28);
    var radius = T.wash_impact_size * (0.52 + 0.12 * close);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.44, T.wash_impact_alpha * close * j.power * pulse * Math.min(1, T.wash_alpha / 0.20));
    ctx.transform(-j.ny, j.nx, -j.nx, -j.ny, j.x, j.y);
    if (j.left < radius || j.right < radius) {
      ctx.beginPath(); ctx.rect(-j.left, -8, j.left + j.right, 16); ctx.clip();
    }
    ctx.scale(radius, 2.8 + close * 4.3);
    var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    // The middle booster has a violet flame between the two amber
    // models and their blue-white successors.
    glow.addColorStop(0, tier === 3 ? '#ffe1ffc9' : tier > 3 ? '#b5f6ffc9' : '#fff1b6d6');
    glow.addColorStop(0.22, tier === 3 ? '#e5a0ff86' : tier > 3 ? '#68c2ff86' : rocketRgba(T.wash_impact_r, T.wash_impact_g, T.wash_impact_b, 0.53));
    glow.addColorStop(0.56, tier === 3 ? '#9065ff31' : tier > 3 ? '#3e9cff31' : '#ff661738');
    glow.addColorStop(1, tier === 3 ? '#9065ff00' : tier > 3 ? '#3366ff00' : '#fd591000');
    ctx.fillStyle = glow;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  function drawRocketWash(moonWash) {
    var grains = moonWash ? moonWash.grains : rocketWash;
    var jets = moonWash ? moonWash.jets : rocketWashJets;
    var T = rocketTune, tier = moonWash ? 4 : upgrades.boosterLevel || 1;
    var quiet = combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    var warm = tier === 3 ? '#ebd2fc' : tier > 3 ? '#bce5f5' : '#ffda9f';
    // A speck needs about one screen pixel at normal zoom. Keep that
    // silhouette on high-DPI phones without thickening the close-up.
    var width = Math.max(0.35, 0.96 / worldScale, 1.04 / (dpr * worldScale));
    var light = moonWash ? 1 : 0.70 + 0.30 * Math.max(0, Math.min(1, computeSunY(timeOfDay) * 3 + 0.45));
    var strength = Math.max(0, T.wash_alpha / 0.26);
    if (!washAtlas) washAtlas = buildWashAtlas();
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    if (moonWash || rocketJetVisible()) {
      washContactLight(jets[0], tier, quiet);
      washContactLight(jets[1], tier, quiet);
    }
    // A chip's shadow contracts on the bounce. Cast it only onto the
    // nearest lip, never across a newly opened shaft.
    var solid = moonWash ? lunarWashSolid : rocketInSolid;
    for (var n = 0; n < grains.length; n++) {
      var chip = grains[n];
      if (chip.kind !== 'chip') continue;
      var floor = (Math.floor(chip.y / TILE) + 1) * TILE;
      var h = floor - chip.y;
      if (h >= 12 || !solid(chip.x, floor)) continue;
      ctx.globalAlpha = Math.min(1, strength * 0.31 * (1 - h / 12) * Math.min(1, (chip.life - chip.age) * 9));
      ctx.fillStyle = chip.dark;
      ctx.beginPath(); ctx.ellipse(chip.x, floor, chip.size + 0.05 * h, 0.37, 0, 0, 6.2832); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Reuse the liquid renderer's cutout, including the irregular walls
    // of a dug shaft. Only the reflected light falls on the solid face.
    if (!moonWash) liquidCanvasClipTerrain();
    ctx.imageSmoothingEnabled = true;
    for (var i = 0; !moonWash && i < grains.length; i++) {
      var p = grains[i], t = p.age / p.life;
      if (p.landing || p.kind === 'dust') {
        var ambient = p.y < SKY_ROWS * TILE + 4 ? light : 0.91;
        var fade = Math.min(1, p.age * 35) * (1 - t) * (1 - t) * ambient;
        var radius = p.size + (p.landing ? 3 : 1.42 * T.wash_growth) * p.age;
        var rx = radius * (2.65 + 0.61 * Math.sin(p.phase) + Math.min(1, Math.abs(p.vx) / 200));
        var ry = radius * ((p.crest ? 1.07 : 0.54) + 1.65 * Math.min(1, t * 3));
        ctx.save();
        ctx.globalAlpha = p.landing ? 0.26 * fade :
          Math.min(1, T.wash_alpha * p.power * fade * (p.crest ? 1.47 : 1.15));
        ctx.translate(p.x, p.y);
        ctx.scale(p.side, p.landing ? 0.55 : 1);
        ctx.rotate(-T.wash_rot_speed * p.age * (0.28 + 0.37 * Math.sin(p.phase)));
        ctx.drawImage(washAtlas, (Math.floor(p.phase * 2) % 4) * 80, p.shade * 56, 80, 56, -rx, -ry, 2 * rx, 2 * ry);
        ctx.restore();
      }
    }
    // Small fast grains draw short tapered tails. Larger flakes turn over
    // and show a light facet, then lose their heat before the first hop.
    for (var k = 0; k < grains.length; k++) {
      var q = grains[k];
      if (q.kind !== 'grit' && q.kind !== 'chip') continue;
      var ambient = !moonWash && q.y < SKY_ROWS * TILE + 4 ? light : 1;
      var opacity = Math.min(1, q.age * 70, (q.life - q.age) * 9, q.power * 1.17) * strength * ambient;
      var hot = !quiet && !q.bounces && q.phase > 3.1 && q.age < 0.095 * q.heat;
      var w = Math.max(width, q.size);
      if (q.kind === 'grit') {
        var trail = !quiet && T.wash_streak_enabled && !q.bounces && Math.abs(q.vx) + Math.abs(q.vy) > 86;
        ctx.fillStyle = hot ? warm : q.phase < 2.1 ? q.base : q.edge;
        if (trail) {
          var lag = Math.min(q.age, 0.30 * T.wash_streak_length, 5 / (1 + Math.abs(q.vx) + Math.abs(q.vy)));
          ctx.globalAlpha = Math.min(1, T.wash_streak_alpha * opacity);
          ctx.beginPath();
          ctx.moveTo(q.x - q.vx * lag, q.y - q.vy * lag);
          var half = 0.51 * w / Math.hypot(q.vx, q.vy);
          ctx.lineTo(q.x - q.vy * half, q.y + q.vx * half);
          ctx.lineTo(q.x + q.vy * half, q.y - q.vx * half); ctx.fill();
        }
        ctx.globalAlpha = Math.min(1, opacity * 0.9);
        ctx.fillRect(q.x - w * 0.5, q.y - w * 0.55, w * 1.25, w);
      } else {
        ctx.save();
        ctx.globalAlpha = Math.min(1, opacity);
        ctx.translate(q.x, q.y);
        ctx.rotate(q.phase + q.side * q.age * (9 + q.phase * 3));
        ctx.scale(w, w);
        ctx.fillStyle = q.dark;
        ctx.beginPath(); ctx.moveTo(-1, 0.1); ctx.lineTo(-0.63, -0.73); ctx.lineTo(0.74, -0.52);
        ctx.lineTo(1, 0.17); ctx.lineTo(0.18, 0.74); ctx.lineTo(-0.64, 0.52); ctx.fill();
        ctx.fillStyle = hot ? warm : q.edge;
        ctx.beginPath(); ctx.moveTo(-0.63, -0.73); ctx.lineTo(0.74, -0.52);
        ctx.lineTo(0.25, 0.04); ctx.lineTo(-1, 0.1); ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }
