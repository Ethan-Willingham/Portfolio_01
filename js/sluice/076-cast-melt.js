  /* ---- Cast iron. Equal mass particles, world pixels, seconds, degrees C. ----
   * Project the pressure and contact constraints on predicted positions
   * using a local density kernel. Neighbours trade momentum and enthalpy
   * pairwise. A hot stream can spread farther than a pasty one. Chilled
   * iron sticks to a cold mould first, then new metal freezes against it.
   * The actual cooled particles are the lining, including any missed spots.
   * Cold castings stay in a separate sparse index until disturbed. */
  var CAST_MELT_SPACING = 2.5, CAST_MELT_MAX = 16000, CAST_MELT_H = 5;
  var CAST_MELT_ROOM = 22, CAST_MELT_FREEZE = 1538, CAST_MELT_LATENT = 340;
  var CAST_MELT_DT = 1 / 120;
  var castMelt = { particles: [], active: [], fixed: new Map(), mobile: new Map(),
    revision: 0, serial: 0, time: 0, quench: 0, check: false };

  function castMeltReset() {
    var m = castMelt;
    m.particles.length = m.active.length = 0;
    m.fixed.clear(); m.mobile.clear(); castMeltPairs.length = 0;
    m.time = m.serial = m.quench = 0; m.check = false; m.revision++;
  }

  function castMeltKey(x, y) {
    return Math.floor(x / CAST_MELT_H) + 1048576 * Math.floor(y / CAST_MELT_H);
  }
  function castMeltIndex(grid, p) {
    var key = castMeltKey(p.x, p.y);
    p.next = grid.get(key);
    grid.set(key, p);
  }
  function castMeltLined(x, y, radius) {
    if (!castMelt.fixed.size) return false;
    if (radius === undefined) radius = 6;
    var r2 = radius * radius, h = CAST_MELT_H;
    var right = Math.floor((x + radius) / h), bottom = Math.floor((y + radius) / h);
    for (var row = Math.floor((y - radius) / h); row <= bottom; row++) {
      for (var col = Math.floor((x - radius) / h); col <= right; col++) {
        for (var p = castMelt.fixed.get(col + row * 1048576); p; p = p.next) {
          var dx = p.x - x, dy = p.y - y;
          if (dx * dx + dy * dy <= r2) return true;
        }
      }
    }
    return false;
  }
  function castMeltSolid(x, y) { return castMeltLined(x, y, 1.53); }

  // Enthalpy in heat-capacity units. The latent interval releases energy
  // while temperature holds at the freezing point. Preserve it on reload.
  function castMeltPhase(p, e) {
    p.e = Math.max(CAST_MELT_ROOM, e);
    p.wet = Math.max(0, Math.min(1, (p.e - CAST_MELT_FREEZE) / CAST_MELT_LATENT));
    p.temp = p.e - p.wet * CAST_MELT_LATENT;
  }
  function castMeltAdd(x, y, vx, vy, e, solid, nx, ny) {
    var m = castMelt, p = { id: ++m.serial, x: x, y: y, vx: vx, vy: vy,
      e: 0, wet: 0, temp: 0, solid: solid, nx: nx, ny: ny, next: null,
      px: x, py: y, dx: 0, dy: 0, de: 0, rho: 0, dvx: 0, dvy: 0,
      quenchNext: null, active: true, struck: false };
    castMeltPhase(p, e);
    m.particles.push(p);
    if (solid) castMeltIndex(m.fixed, p);
    if (!solid || p.temp > CAST_MELT_ROOM) m.active.push(p);
    else p.active = false;
  }
  function castMeltRock(x, y) { return liquidWorldSolidAt(x, y, true); }
  function castMeltPour(x, y, vx, vy, count, temperature) {
    var m = castMelt;
    if (!(count > 0) || !isFinite(x + y + vx + vy + count) ||
        castMeltRock(x, y) || castMeltSolid(x, y)) return 0;
    var moving = 0;
    if (m.active.length >= 1500 - count) {
      for (var k = 0; k < m.active.length; k++) if (!m.active[k].solid) moving++;
    }
    var n = Math.min(Math.floor(count), CAST_MELT_MAX - m.particles.length, 1500 - moving);
    var speed = Math.sqrt(vx * vx + vy * vy), ax = speed ? vx / speed : 0, ay = speed ? vy / speed : 1;
    var temp = isFinite(temperature) ? Math.max(CAST_MELT_FREEZE, Math.min(1720, temperature)) : 1720;
    var sent = 0, d = CAST_MELT_SPACING, base = m.serial;
    // A faster stream necks down. Stagger the strands axially, so each
    // starts at the same mass flux without laying rows on top of each other.
    var strands = Math.max(2, Math.min(7, Math.ceil(240 * d / Math.max(speed, 1))));
    var pitch = Math.max(d / strands, speed / 240);
    // Fan across the spout. A blocked part of the stream stays in the pot.
    for (var i = 0; i < n; i++) {
      var seq = base + i, wavering = Math.sin(seq * .147) * .16 + Math.cos(seq * .731) * .035;
      var side = ((seq % strands) - (strands - 1) * .5 + wavering) * d;
      var ahead = (n - i - 1) * pitch;
      var px = x - ay * side + ax * ahead, py = y + ax * side + ay * ahead;
      var clear = true, steps = Math.ceil(Math.abs(side) + ahead);
      for (var j = 1; j <= steps; j++) {
        var ix = x + (px - x) * j / steps, iy = y + (py - y) * j / steps;
        if (castMeltRock(ix, iy) || castMeltSolid(ix, iy)) { clear = false; break; }
      }
      if (!clear) continue;
      castMeltAdd(px, py, vx + ay * side * 1.5, vy - ax * side * 1.5,
        temp + CAST_MELT_LATENT, false, 0, 0);
      sent++;
    }
    return sent;
  }

  // Recover only cool, reachable iron. Ray test the actual bore at sub-pixel
  // intervals so even its thinnest remaining wall blocks the tool.
  function castMeltTake(x, y, radius, maxCount) {
    var m = castMelt, count = Math.floor(maxCount), near = [];
    if (!(count > 0 && radius > 0) || !isFinite(x + y + radius + count)) return 0;
    for (var i = 0; i < m.particles.length; i++) {
      var p = m.particles[i];
      if (!p.solid || p.temp >= 325 || (p.body && (p.body.stowed || !p.body.sleep || p.body.cargoCount))) continue;
      var dx = p.x - x, dy = p.y - y, d2 = dx * dx + dy * dy;
      if (d2 <= radius * radius) near.push({p: p, d2: d2});
    }
    near.sort(function (a, b) { return a.d2 - b.d2; });
    var taken = new Set();
    for (var j = 0; j < near.length && taken.size < count; j++) {
      var q = near[j].p, n = Math.ceil(Math.sqrt(near[j].d2) * 1.5), k;
      for (k = 0; k < n; k++) {
        if (castMeltRock(x + (q.x - x) * k / n, y + (q.y - y) * k / n)) break;
      }
      if (k === n) taken.add(q);
    }
    if (!taken.size) return 0;
    taken.forEach(function(p){if (p.body) carryBreak(p.body);});
    m.particles = m.particles.filter(function (pt) { return !taken.has(pt); });
    m.active = m.active.filter(function (pt) { return !taken.has(pt); });
    m.revision++;
    castMeltRecheck();
    return taken.size;
  }

  // A drill cut can remove support through part of a tile. Check each
  // contact against the new bore, even when its parent tile still exists.
  function castMeltDig(r, c) {
    var m = castMelt;
    if (!m.fixed.size || m.check) return;
    var h = CAST_MELT_H;
    var right = Math.floor(((c + 1) * TILE + 3) / h), bottom = Math.floor(((r + 1) * TILE + 3) / h);
    for (var row = Math.floor((r * TILE - 3) / h); row <= bottom; row++) {
      for (var col = Math.floor((c * TILE - 3) / h); col <= right; col++) {
        if (m.fixed.has(col + row * 1048576)) { m.check = true; return; }
      }
    }
  }
  function castMeltBed(p) {
    var key = castMeltKey(p.x, p.y), flank = 0;
    for (var row = 0; row <= 1; row++) {
      for (var col = -1; col <= 1; col++) {
        for (var q = castMelt.fixed.get(key + row * 1048576 + col); q; q = q.next) {
          var dy = q.y - p.y, dx = q.x - p.x;
          if (dy <= .55 || dx * dx + dy * dy > (p.temp < 325 ? 12.25 : 9.61)) continue;
          // One steep support, or a cradle on both sides. A single
          // shallow contact cannot sustain an overhang after a cut.
          if (dy >= Math.abs(dx) * .46 || dx * flank < 0) return true;
          flank = dx;
        }
      }
    }
    return false;
  }
  function castMeltRecheck() {
    var m = castMelt, stack = [];
    m.check = false;
    m.fixed.clear();
    for (var i = 0; i < m.particles.length; i++) {
      var p = m.particles[i];
      if (p.solid && p.body) {
        if (!p.body.stowed) castMeltIndex(m.fixed,p);
      } else if (p.solid) stack.push(p);
      p.quenchNext = null;
    }
    // Rebuild upwards. Lateral contact alone cannot bridge a new hole.
    stack.sort(function (a, b) { return b.y - a.y; });
    for (var k = 0; k < stack.length; k++) {
      var q = stack[k];
      castMeltNormal(q);
      if (q.nx || q.ny || castMeltBed(q)) castMeltIndex(m.fixed, q);
      else {
        q.solid = false; m.revision++;
        if (!q.active) { m.active.push(q); q.active = true; }
      }
    }
  }

  // Reuse the pair list for pressure, viscosity and heat. Each bond is
  // resolved once. Cold iron carries part of the heat back into the bank.
  var castMeltPairs = [];
  function castMeltNeighbours() {
    var m = castMelt, list = m.active, pairs = castMeltPairs, count = 0;
    m.mobile.clear();
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      p.dx = p.dy = p.de = p.dvx = p.dvy = p.rho = 0;
      p.px = p.x; p.py = p.y;
      if (!p.solid) {
        p.vy = Math.min(550, p.vy + GRAVITY * CAST_MELT_DT);
        p.px += p.vx * CAST_MELT_DT; p.py += p.vy * CAST_MELT_DT;
      }
    }
    for (var j = 0, total = list.length; j < total; j++) {
      var a = list[j];
      // Immobile contacts exchange heat at 30 Hz. Stagger them so a long
      // hot casting never needs to visit every solid bond on one substep.
      if (a.solid && ((a.id + m.quench) & 3)) continue;
      if (a.body && a.body.stowed) continue;
      var key = castMeltKey(a.px, a.py);
      var grid = m.fixed;
      for (var g = 0; g < 2; g++, grid = m.mobile) {
        // Mobile/solid pairs are found by mobile particles only.
        if (a.solid && g) break;
        for (var row = -1; row <= 1; row++) {
          for (var col = -1; col <= 1; col++) {
            for (var b = grid.get(key + row * 1048576 + col); b; b = b.next) {
              if (a.solid && (b === a || (b.active && a.id > b.id))) continue;
              var x = b.px - a.px, y = b.py - a.py, d2 = x * x + y * y;
              if (d2 >= CAST_MELT_H * CAST_MELT_H) continue;
              if (d2 < .000001) { x = a.id % 2 ? .001 : -.001; y = 0; d2 = .000001; }
              var d = Math.sqrt(d2), w = 1 - d / CAST_MELT_H, w2 = w * w;
              var heat = (b.temp - a.temp) * w2 * (a.solid ? .172 : .043);
              a.de += heat;
              if (b.active) b.de -= heat;
              else if (heat < -.01) {
                b.de = -heat; b.active = true; list.push(b);
              }
              if (a.solid) continue;
              a.rho += w2;
              if (!b.solid) b.rho += w2;
              var pair = pairs[count] || (pairs[count] = {});
              pair.a = a; pair.b = b; pair.d = d; pair.w = w; pair.x = x / d; pair.y = y / d;
              count++;
            }
          }
        }
      }
      if (!a.solid) {
        a.next = m.mobile.get(key);
        m.mobile.set(key, a);
      }
    }
    return count;
  }
  function castMeltPressure(count) {
    for (var i = 0; i < count; i++) {
      var pair = castMeltPairs[i], a = pair.a, b = pair.b, w = pair.w, d = pair.d;
      var fluid = Math.min(a.wet, b.wet);
      // Compressible pressure vanishes on an exposed surface. Short-range
      // exclusion still acts on isolated beads. Cohesion holds a thread
      // together without pulling an entire puddle into one dense knot.
      var crowd = Math.max(0, a.rho + (b.solid ? 1.6 : b.rho) - 3.25);
      var push = Math.max(0, CAST_MELT_SPACING - d) * .37 +
        Math.min(1, crowd * .14) * w - fluid * .017 * w;
      if (b.solid) push *= 1.55;
      var sx = pair.x * push, sy = pair.y * push;
      a.dx -= sx; a.dy -= sy;
      // Resist compressive shock and shear, increasingly as crystals form.
      var dvx = b.vx - a.vx, dvy = b.vy - a.vy;
      var shear = (.073 + .12 * (1 - fluid)) * w * w;
      var impact = Math.min(0, dvx * pair.x + dvy * pair.y) * w * .10;
      var mx = dvx * shear + pair.x * impact, my = dvy * shear + pair.y * impact;
      a.dvx += mx; a.dvy += my;
      pair.a = pair.b = null;
      if (!b.solid) {
        b.dx += sx; b.dy += sy;
        b.dvx -= mx; b.dvy -= my;
      }
    }
  }
  function castMeltNormal(p) {
    // Sub-tile cuts can leave just one pixel of material. Check the inner
    // ring too, and retain contact if both sides of a narrow slit touch.
    var x = p.x, y = p.y;
    p.nx = castMeltRock(x - 1.91, y) || castMeltRock(x - .95, y) ? 1 :
      castMeltRock(x + 1.91, y) || castMeltRock(x + .95, y) ? -1 : 0;
    p.ny = castMeltRock(x, y + 1.91) || castMeltRock(x, y + .95) ? -1 :
      castMeltRock(x, y - 1.91) || castMeltRock(x, y - .95) ? 1 : 0;
    if (p.nx && p.ny) { p.nx *= Math.SQRT1_2; p.ny *= Math.SQRT1_2; }
  }
  function castMeltMove(p) {
    var dt = CAST_MELT_DT;
    var f = Math.min(1, 1.6 / (Math.sqrt(p.dx * p.dx + p.dy * p.dy) + .00001));
    var vx = p.vx + p.dx * f / dt, vy = p.vy + p.dy * f / dt;
    var n = Math.max(1, Math.ceil(Math.max(Math.abs(vx), Math.abs(vy)) * dt));
    var step = dt / n, hitX = false, hitY = false;
    var sweep = n > 1 && p.rho > .001 && castMelt.fixed.size;
    // A fast drop can advance farther than one bead. Make sure its
    // projected path does not tunnel through the already hardened skin.
    // Swept, axis-separated contacts preserve sliding along the full cut,
    // including the small teeth at the end of an incomplete drill stroke.
    for (var k = 0; k < n; k++) {
      var dx = vx * step, dy = vy * step;
      if (!hitX && (castMeltRock(p.x + dx + (dx < 0 ? -1.04 : 1.04), p.y) ||
          castMeltRock(p.x + dx, p.y) || (sweep && castMeltSolid(p.x + dx, p.y)))) hitX = true;
      if (!hitX) p.x += dx;
      if (!hitY && (castMeltRock(p.x, p.y + dy + (dy < 0 ? -1.04 : 1.04)) ||
          castMeltRock(p.x, p.y + dy) || (sweep && castMeltSolid(p.x, p.y + dy)))) hitY = true;
      if (!hitY) p.y += dy;
    }
    // The casting strikes the same sloping hull as lake water. Projection
    // tests the escape path against rock and the previous frozen crust.
    if (typeof liquidProjectMiner==='function' && !bathMode && !lunarActive &&
        p.x>player.x-4 && p.x<player.x+PLAYER_W+4 &&
        p.y>player.y-4 && p.y<player.y+PLAYER_H+4) {
      var hit=liquidProjectMiner(p.x,p.y,vx,vy,1.04,false);
      if (hit) {
        p.x=hit[0]; p.y=hit[1]; vx=hit[2]; vy=hit[3];
        if (p.temp>600) castRig.contact=Math.max(castRig.contact||0, (p.temp-600)/1100);
      }
    }
    castMeltNormal(p);
    var speed = Math.max(hitX ? Math.abs(vx) : 0, hitY ? Math.abs(vy) : 0,
      p.vy > 110 && p.rho > .55 ? p.vy - vy - p.dvy : 0);
    if (!p.struck && (p.id & 1) && speed > 85 && p.wet > .2 && typeof castSpark === 'function') {
      p.struck = true;
      castSpark(p.x, p.y, p.vx, p.vy, Math.min(1, speed / 370), false);
    }
    // The impact sheet runs tangentially along the bank. Convert just
    // part of the normal speed and lose the rest to deformation and heat.
    var side = p.id % 2 ? 1 : -1;
    if (hitY && !hitX) vx += Math.abs(vy) * .44 * p.wet * (Math.abs(vx) < 18 ? side : Math.sign(vx));
    if (hitX && !hitY) vy += Math.abs(vx) * .44 * p.wet * (Math.abs(vy) < 18 ? side : Math.sign(vy));
    var drag = p.nx || p.ny ? .7 + .275 * p.wet : .999;
    if (!p.wet && p.rho > .45 && (p.nx || p.ny || castMeltBed(p))) drag *= .34;
    if (p.nx && !p.ny && p.wet && p.rho < 1.5) {
      // A thin film wets the bank. Draw the free edge to rock and bleed
      // speed into the boundary layer until the wet patch freezes.
      vx -= p.nx * 18;
      drag *= .77;
    }
    p.vx = Math.max(-550, Math.min(550, hitX ? 0 : (vx + p.dvx) * drag));
    p.vy = Math.max(-550, Math.min(550, hitY ? 0 : (vy + p.dvy) * drag));
  }
  function castMeltCool(p) {
    var dt = CAST_MELT_DT, contact = p.nx || p.ny;
    var excess = p.temp - CAST_MELT_ROOM, t = (p.temp + 273) / 1811;
    var exposure = 1 - Math.min(.9, p.rho * .5);
    // Air convection plus radiation from the exposed free surface. Rock
    // conducts far more heat away than air, so a skin forms at the mould.
    var skin = p.nx && !p.solid && p.rho < 1.5 ? 4.25 : 1.52;
    var loss = excess * (contact ? skin : p.solid ? .47 : .085) +
      58 * exposure * (t * t * t * t - .0007);
    castMeltPhase(p, p.e + p.de - loss * dt);
    if (p.solid && p.wet > .28) {
      if (p.body) {
        carryBreak(p.body);
        if (p.body) return;
      }
      p.solid = false; castMelt.revision++; castMelt.check = true;
    }
    if (p.solid) return;
    if (!p.wet && (contact || castMeltBed(p)) && p.vx * p.vx + p.vy * p.vy < 4900) {
      p.solid = true; p.vx = p.vy = 0; p.px = p.x; p.py = p.y;
      castMeltIndex(castMelt.fixed, p); castMelt.revision++;
    }
  }

  // Probe the last completed GPU positions (also the CPU fallback) at a
  // fixed cadence. Snow thaws in place. Boiling water really leaves its
  // solver. Reverse order keeps each swap removal valid on both devices.
  function castMeltQuench() {
    if (typeof liquidCount !== 'number' || !liquidCount) return;
    var list = castMelt.active, grid = castMelt.mobile;
    grid.clear();
    var x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (var j = 0; j < list.length; j++) {
      var p = list[j];
      if (p.temp < 130 || (p.body && p.body.stowed)) continue;
      var key = castMeltKey(p.x, p.y);
      p.quenchNext = grid.get(key); grid.set(key, p);
      x0 = Math.min(x0, p.x - 4); x1 = Math.max(x1, p.x + 4);
      y0 = Math.min(y0, p.y - 4); y1 = Math.max(y1, p.y + 4);
    }
    if (!grid.size) return;
    liquidToolSync();
    for (var i = liquidCount - 1; i >= 0; i--) {
      var x = liquidX[i], y = liquidY[i];
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      var type = liquidType[i];
      if (type !== 0 && (type !== 5 || isSandGrain(i))) continue;
      var center = castMeltKey(x, y), best = null, distance = 13;
      for (var row = -1; row <= 1; row++) {
        for (var col = -1; col <= 1; col++) {
          for (var b = grid.get(center + row * 1048576 + col); b; b = b.quenchNext) {
            var dx = b.x - x, dy = b.y - y, d = dx * dx + dy * dy;
            if (d < distance && b.temp > (type === 5 ? 130 : 220)) { best = b; distance = d; }
          }
        }
      }
      if (!best || castMeltRock((best.x + x) * .5, (best.y + y) * .5)) continue;
      if (type === 5) {
        if (!snowMeltParticle(i)) continue;
        snow.mass--; castMeltPhase(best, best.e - 42);
      } else {
        if (liquidOrigin[i] === RAIN_ORIGIN) rain.waterCount = Math.max(0, rain.waterCount - 1);
        removeLiquidParticle(i);
        castMeltPhase(best, best.e - 154);
        if (typeof castMeltSteam === 'function') castMeltSteam(x, y, 1);
        if (typeof castSpark === 'function') castSpark(x, y, best.vx, best.vy, .5, true);
      }
    }
  }

  function castMeltStep(dt) {
    var m = castMelt, list = m.active;
    if (!m.particles.length || !(dt > 0) || !isFinite(dt)) return;
    if (m.check) castMeltRecheck();
    if (!list.length) return;
    m.time += dt;
    while (m.time + 1e-9 >= CAST_MELT_DT && list.length) {
      m.time -= CAST_MELT_DT;
      castMeltPressure(castMeltNeighbours());
      var n = 0;
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p.solid) castMeltMove(p);
        castMeltCool(p);
        if (p.solid && p.temp < CAST_MELT_ROOM + 1) {
          castMeltPhase(p, CAST_MELT_ROOM); p.active = false;
        } else list[n++] = p;
      }
      list.length = n;
      if (m.check) castMeltRecheck();
      if (++m.quench % 2 === 0) castMeltQuench();
    }
    if (!list.length) m.time = 0;
  }

  // Quantise positions to 1/64 px. Store only the first three numbers for
  // sleeping metal, keeping old basins inexpensive on the two save slots.
  function castMeltSave() {
    var data = [], list = castMelt.particles;
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      data.push(Math.round(p.x * 64), Math.round(p.y * 64), Math.round(p.e * 16) * (p.solid ? 1 : -1));
      if (!p.solid) data.push(Math.round(p.vx * 16), Math.round(p.vy * 16));
    }
    return data;
  }
  function castMeltRestore(data) {
    castMeltReset();
    if (!Array.isArray(data)) return;
    for (var i = 0; i + 2 < data.length && castMelt.particles.length < CAST_MELT_MAX;) {
      var x = data[i++] / 64, y = data[i++] / 64, val = data[i++] / 16, solid = val > 0;
      var vx = solid ? 0 : data[i++] / 16, vy = solid ? 0 : data[i++] / 16;
      if (!isFinite(x + y + val + vx + vy) || x < 0 || x > COLS * TILE ||
          y < -400 * TILE || y > TOTAL_ROWS * TILE || Math.abs(val) > 2400 ||
          Math.abs(vx) > 1000 || Math.abs(vy) > 1000) continue;
      castMeltAdd(x, y, vx, vy, Math.abs(val), solid, 0, 0);
    }
    castMelt.check = true;
  }
