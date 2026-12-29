  /* ---- Visitors. The little spring ring is also the liquid boundary. ---- */
  var BATH_PERSONALITIES = [
    { trait: 'Skips on water', hue: 338, mass: 0.72, density: 0.51, ideal: 34, softness: 0.45 },
    { trait: 'Heavy and soft', hue: 197, mass: 1.7, density: 0.94, ideal: 42, softness: 1 },
    { trait: 'Brittle crust', hue: 36, mass: 1.15, density: 0.79, ideal: 39, softness: 0.23 },
    { trait: 'Swells in water', hue: 271, mass: 0.92, density: 0.65, ideal: 37, softness: 0.64 },
    { trait: 'Traps bubbles', hue: 11, mass: 0.85, density: 0.72, ideal: 40, softness: 0.53 },
    { trait: 'Sticks to friends', hue: 155, mass: 0.96, density: 0.69, ideal: 36, softness: 0.78 }
  ];
  var bathGaze = { x: 0, y: 0, life: 0 }, bathMotes = [], bathBristles = [];
  var bathBrushAge = 0, bathBrushSound = 0;

  function bathPersonReset() {
    bathMotes.length = bathBristles.length = 0;
    bathGaze.life = bathBrushAge = bathBrushSound = 0;
  }
  function bathGazeAt(x, y) {
    if (isFinite(x + y)) { bathGaze.x = x; bathGaze.y = y; bathGaze.life = 2; }
  }
  function bathKind(g) { return 1 + (Math.max(1, Math.floor(g.s.id || 1)) - 1) % 6; }
  function bathTrait(g) { return BATH_PERSONALITIES[bathKind(g) - 1].trait; }
  function bathMood(g) { return g.paid ? 'Happy' : g.person ? g.person.mood : 'Curious'; }

  function bathPersonState(g) {
    if (g.person) return g.person;
    var s = g.s, kind = bathKind(g), t = BATH_PERSONALITIES[kind - 1];
    var memory = typeof bathMemory === 'function' ? bathMemory(g) : {};
    if (!isFinite(memory.comfortC)) memory.comfortC = t.ideal;
    if (!isFinite(memory.affinity)) memory.affinity = 0;
    if (!isFinite(memory.brushTrust)) memory.brushTrust = 0;
    var p = g.person = s._person = { kind: kind, t: t, memory: memory, radius: s.r,
      mood: 'Curious', gas: 0, pulse: 0, skip: 0, skipTime: 0, surprise: 0,
      dose: 0, doseC: 20, drink: 0, brush: 0, rinse: 0, pop: 0, toss: 0,
      lather: 0, froth: 0, scrubX: 0,
      grip: false, sticky: 0, wait: 0, bob: 0, happy: false, support: null,
      flex: new Float32Array(32), speed: new Float32Array(32), push: new Float32Array(32) };
    s._bathMass = t.mass;
    s._restRadius = s.r;
    return p;
  }

  function bathPersonSave(g) {
    var p = g.person;
    return p ? { base: p.radius, r: g.s.r, dose: p.dose, doseC: p.doseC, gas: p.gas } : null;
  }
  function bathPersonRestore(g, data) {
    if (!data || g.paid) return;
    var p = bathPersonState(g);
    if (p.kind === 4) {
      p.radius = g.s._restRadius = skySlimeClamp(Number(data.base) || g.s.r, 22, 27);
      g.s.r = skySlimeClamp(Number(data.r) || p.radius, p.radius, p.radius * 2.2);
      p.dose = skySlimeClamp(Math.floor(Number(data.dose) || 0), 0, 400);
      p.doseC = skySlimeClamp(Number(data.doseC) || 20, 0, 100);
    }
    if (p.kind === 5) p.gas = skySlimeClamp(Number(data.gas) || 0, 0, 1);
  }

  // The surface has 32 radial degrees of freedom. Load spreads along the
  // ring through damped neighbour springs. Removing the mean area change
  // makes a dent press the sides out instead of shrinking the guest.
  function bathDent(s, nx, ny, power) {
    var p = s._person;
    if (!p) return;
    var at = Math.round(Math.atan2(ny, nx) * 16 / Math.PI);
    for (var i = -4; i <= 4; i++) {
      var k = (at + i + 32) % 32;
      p.speed[k] = Math.max(-7, p.speed[k] - power * (1 - Math.abs(i) / 5) * (0.45 + p.t.softness));
    }
  }
  function bathFlex(g, p, dt, held) {
    var s = g.s, softness = p.t.softness * 0.7 + 0.3 * (s._bathMorph || 0);
    var support = null;
    if (!held && p.kind === 2) {
      if (typeof bathSoftSupport === 'function') support = bathSoftSupport(s);
      if (!support && (s._ground || g.st === 'wait')) {
        var b = bathToolBounds();
        if (s.x < b.curve.x0) support = { x0: b.left, x1: b.curve.x0, y: b.floor };
      }
    }
    p.support = support;
    var a = p.flex, v = p.speed, load = p.push, stretch = 0;
    if (held) {
      var tx = bathTool.x - s.x, ty = bathTool.y - s.y;
      stretch = Math.min(0.19, Math.hypot(tx, ty) / 360) * softness;
      var pull = Math.atan2(ty, tx);
    }
    // Shapes settle into the same ring that contacts the water. Distinct
    // rest strains show through as the rigid scales loosen. A held guest
    // also sags under its weight, most noticeably with Mochi.
    var gel = s.bathed ? 1 : s._bathMorph || 0;
    var sag = held ? 0.075 * p.t.mass : 0;
    var reach = p.sticky && p.partner ? Math.atan2(p.partner.y - s.y, p.partner.x - s.x) : 0;
    for (var i = 0; i < 32; i++) {
      var angle = i * Math.PI / 16, x = Math.cos(angle), y = Math.sin(angle);
      var target = stretch ? Math.cos(2 * (angle - pull)) * stretch : 0;
      target += (y * y - x * x) * sag;
      if (p.kind === 1) target += (x * x - y * y) * (0.048 * gel + 0.085 * p.skipTime / 0.28);
      if (p.kind === 2 && !support && !held) target += gel * (0.096 * (x * x - y * y) + y * 0.056);
      if (p.kind === 3) target += Math.cos(angle * 7 + 0.81) * (0.054 - 0.024 * gel);
      if (p.kind === 4) target += 0.055 * gel * (y * y - x * x + Math.sin(3 * angle));
      if (p.kind === 6 && p.sticky) {
        var along = Math.max(0, Math.cos(angle - reach));
        target += (1 - p.sticky) * 0.4 * along * along * along * along;
      }
      if (support) {
        var px = s.x + x * s.r * 1.34, overhang = Math.max(support.x0 - px, px - support.x1);
        target += 0.23 * (x * x - y * y) + 0.19 * y;
        // Unsupported gel pulls the centre of mass toward the free edge.
        if (overhang > 0 && y > 0) {
          var loadK = Math.min(1, overhang / (s.r * 0.65));
          target += loadK * y * 0.46; s.vx += x * loadK * 7 * dt;
        }
      }
      if (p.kind === 5 && y > 0) target -= y * y * p.gas * 0.19;
      load[i] = target;
    }
    var steps = Math.ceil(dt * 120), h = dt / steps;
    for (var step = 0; step < steps; step++) {
      var area = 0;
      for (var i = 0; i < 32; i++) {
        var lap = a[(i + 31) % 32] + a[(i + 1) % 32] - 2 * a[i];
        v[i] += ((load[i] - a[i]) * (370 - 225 * softness) + lap * 290 - v[i] * 15) * h;
        area += (1 + a[i]) * (1 + a[i]);
      }
      var correction = (area / 32 - 1) * 0.5;
      for (var i = 0; i < 32; i++)
        a[i] = skySlimeClamp(a[i] + v[i] * h - correction, -0.31, 0.42);
    }
  }

  // Fig stores actual parcels, then gives them back as it squeezes out.
  // The reserve is serialized with the visit. Always leave a working bath.
  function bathFigReturn(g, count) {
    var p = g.person;
    if (!p || !p.dose || !count) return;
    var s = g.s, c = bathToolBounds().curve, send = Math.min(count, p.dose);
    var cx = (c.x0 + c.x1) * 0.5;
    var x = skySlimeClamp(s.x, cx - 88, cx + 88), n = 0;
    var live = bathMode && typeof addLiquidParticle === 'function';
    // Over open water, the reserve drips from the lifted body and falls
    // back under gravity. Offscreen or outside the basin, keep the safe
    // return sites inside the liner so the parcel count survives a save.
    var lifted = live && !g.loft && send <= 40 && s.y + s.r < bathWaterline() - 16 &&
      s.x > c.x0 + s.r + 72 && s.x < c.x1 - s.r - 72;
    for (; n < send; n++) {
      var k = p.dose - n, dir = k % 2 ? 1 : -1;
      var px = x + dir * (s.r + 5 + (k % 31) * 1.38);
      var py = c.y0 + c.depthAt(px) - 11 - Math.floor(k / 31) * 1.38;
      if (live) {
        var dropX = px, dropY = py, vx = dir * 18, vy = -42;
        if (lifted) {
          var angle = dir * (0.18 + (k % 40) * 0.018);
          dropX = s.x + Math.sin(angle) * (s.r + 8);
          dropY = s.y + Math.cos(angle) * (s.r + 8);
          vx += skySlimeClamp(s.vx * 0.14, -41, 41); vy = 62;
        }
        if (addLiquidParticle(0, dropX, dropY, vx, vy, 0) >= 0) continue;
      }
      if (typeof mineralLiquidPark !== 'function') break;
      mineralLiquidPark(0, px, py);
    }
    p.dose -= n; bathWater += n;
    if (n && typeof bathThermalOnPour === 'function') bathThermalOnPour(0, n, p.doseC, x, s.y);
  }
  function bathFigTick(g, p, dt, swimming, c) {
    var s = g.s, progress = g.revisit ? 0.65 : g.soak / BATH_VISIT.seconds;
    var bobbing = !g.loft && bathTool.held !== g && p.bob > 0 && g.st === 'soak';
    p.drink -= dt;
    if (progress >= 0.78 || bathWater < BATH_MIN_WATER + 100 || (!swimming && !bobbing)) {
      if (p.dose && p.drink <= 0) { bathFigReturn(g, 40); p.drink = 0.15; }
    } else if (swimming && bathMode && p.drink <= 0 && p.dose < 400 &&
        typeof liquidExtractRect === 'function' && typeof mineralLiquidPark === 'function') {
      p.drink = 0.32;
      var spare = Math.min(32, 400 - p.dose, bathWater - BATH_MIN_WATER - 200);
      if (spare > 0) {
        var used = liquidExtractRect(s.x - s.r - 42, s.y - s.r, s.x + s.r + 42, s.y + s.r + 10, 0, spare);
        if (used) {
          p.doseC = (p.doseC * p.dose + bathThermalTemperature() * used) / (p.dose + used);
          p.dose += used; bathWater -= used;
        }
      }
    }
    // Hydration opens folds already inside the dry coat. Extra water
    // expands it further. Depth limits the expansion in a shallow wash.
    var depth = c.y0 + c.depthAt(s.x) - 3 - bathWaterline();
    var room = Math.max(p.radius, depth * 1.43);
    var swell = (0.58 * Math.min(1, progress * 2.8) + p.dose / 800) * Math.min(1, (1 - progress) * 5);
    var target = swimming || bobbing ? Math.min(room, p.radius * (1 + swell)) : p.radius;
    s.r += (target - s.r) * (1 - Math.exp(-dt * 2.8));
    s._bathMass = p.t.mass * p.radius / s.r;
  }

  function bathOrbitTick(g, p, dt, swimming) {
    var s = g.s;
    if (!swimming || bathTool.held === g) return;
    p.gas = Math.min(1, p.gas + dt * (0.17 + 0.09 * s.seed + 0.16 * Math.max(0, -s._bathFlowY || 0) / 60));
    // Even before it escapes, a growing bubble lifts Orbit's belly.
    s.vy -= 76 * dt * p.gas * s.wet;
    if (p.gas < 1 || (!g.revisit && g.soak > BATH_VISIT.seconds - 2)) return;
    p.gas = 0; p.pulse = 0.19; p.surprise = 0.55;
    s.vy = Math.min(s.vy, -211 - 29 * s.seed);
    s.spin += s.seed < 0.5 ? -2 : 2;
    if (!bathMode) return;
    if (typeof liquidToolImpulse === 'function') liquidToolImpulse(s.x, s.y + s.r, s.r * 1.7, 0, 112);
    bathMoteBurst(s.x, s.y + s.r * 0.65, 0, -42, 11, 'bubble');
    sfxPlay('liquid-exit', { gain: 0.34, rate: 1.2 });
  }

  // A fast plunge drives a pressure wave through the water under a
  // nearby floater. Transfer a share of the falling guest's kinetic energy.
  function bathCannonball(g, s, p) {
    if (!bathMode || s.vy < 234 || bathGuests.length !== 2) return;
    var other = bathGuests[bathGuests[0] === g ? 1 : 0], q = other.s;
    if (other.paid || other.loft || !other.manual || !other.person ||
        q.wet < 0.24 || bathTool.held === other || q.vy < -32) return;
    var dx = q.x - s.x, gap = Math.max(0, Math.abs(dx) - s.r - q.r);
    if (gap > 101) return;
    var ratio = (q.r * q.r * q._bathMass) / (s.r * s.r * s._bathMass);
    var kick = Math.min(208, s.vy * 0.53 * (1 - gap / 136) / Math.sqrt(ratio));
    if (kick < 54) return;
    s.vy = Math.sqrt(Math.max(0, s.vy * s.vy - ratio * kick * kick * 1.05));
    q.vy -= kick; q.vx += (dx < 0 ? -1 : 1) * kick * 0.2;
    other.person.pulse = 0.21; other.person.surprise = 0.57;
    bathDent(q, 0, 1, kick / 38);
    bathMoteBurst(q.x, q.y + q.r, q.vx, q.vy, 9, 'bubble');
    p.memory.cannonballs = Math.min(999, (p.memory.cannonballs || 0) + 1);
    if (g.playTime > 0 && typeof bathStarLight==='function') bathStarLight(g,'cannonballs');
  }

  function bathPersonEnter(g, s, held, p) {
    if (held) return;
    if (p.toss > 0 && s.vy > 85) {
      p.memory.throws = Math.min(999, (p.memory.throws || 0) + 1); p.toss = 0;
      p.memory.affinity = Math.min(100, p.memory.affinity + (p.kind === 1 ? 6 : 1));
    }
    if (p.kind !== 1) { bathCannonball(g, s, p); return; }
    if (p.skipTime > 0 || p.skip >= 2 || s.vy < 65 ||
        Math.abs(s.vx) < 52 || s.vy > Math.abs(s.vx) * 4.7) return;
    // Convert part of the incoming normal speed into a skip. A vertical
    // drop still sinks in and slowing down ends a run of skips.
    s.vy = -Math.min(121, s.vy * 0.57); s.vx *= 0.76; s.spin *= 0.75;
    p.skip++; p.skipTime = 0.28; p.surprise = 0.38;
    p.memory.skips = Math.min(9999, (p.memory.skips || 0) + 1);
    if (g.playTime > 0 && typeof bathStarLight==='function') bathStarLight(g,'skips');
    bathDent(s, 0, 1, 4);
  }

  // A finite, tension-only adhesive bridge, with a damped snap on release.
  function bathStick(a, b, dt) {
    var p = a.person;
    if (p.kind !== 6) return;
    var s = a.s, q = b.s, dx = q.x - s.x, dy = q.y - s.y, d = Math.hypot(dx, dy);
    var gap = d - s.r - q.r;
    if (!a.manual || !b.manual || a.paid || b.paid || p.partner !== q) {
      p.partner = q; p.sticky = 0;
    }
    if (!a.manual || !b.manual || a.paid || b.paid) return;
    if (gap < 4 && p.wait <= 0) p.sticky = 1;
    if (!p.sticky || d < 0.5) return;
    if (gap > 165) {
      p.sticky = 0; p.wait = 0.56;
      if (bathMode) sfxPlay('jello-slap', { gain: 0.28, rate: 1.36 });
      return;
    }
    var nx = dx / d, ny = dy / d;
    var stretch = (q.vx - s.vx) * nx + (q.vy - s.vy) * ny;
    var force = skySlimeClamp(gap * 14 + stretch * 4, 0, 1050);
    var impulse = force * dt;
    var pull = impulse * 625 / (s.r * s.r * s._bathMass);
    var back = impulse * 625 / (q.r * q.r * q._bathMass);
    s.vx += nx * pull; s.vy += ny * pull;
    q.vx -= nx * back; q.vy -= ny * back;
    s.spin += dt * ny * nx;
    p.sticky = skySlimeClamp(1 - gap / 210, 0.14, 1);
  }

  function bathPersonLook(g, p, dt, held) {
    var s = g.s, fascinated = bathMode && bathGaze.life > 0;
    var toward = g.st === 'hop' && g.hop && g.hop.next === 'plunge';
    var x = fascinated ? bathGaze.x - s.x : toward || g.st === 'wait' ? 126 : s.vx;
    var y = fascinated ? bathGaze.y - s.y : toward ? 48 : s.vy * 0.6;
    if (!fascinated && !held && p.memory.bond >= 15 && bathGuests.length === 2) {
      var friend = bathGuests[bathGuests[0] === g ? 1 : 0];
      if (friend.s.id === p.memory.buddy && (friend.person && friend.person.surprise > 0 ||
          Math.sin(s.age * 1.65 + s.seed * 5) > 0.47)) {
        x = friend.s.x - s.x; y = friend.s.y - s.y;
      }
    }
    var eye = s.r * s.eyeSize * 0.42 / Math.max(54, Math.hypot(x, y));
    s.pupilVX += (x * eye - s.pupilX) * 52 * dt;
    s.pupilVY += (y * eye - s.pupilY) * 52 * dt;
    if (held && !p.grip) {
      p.skip = 0;
      bathDent(s, 0, -1, 2);
    }
    if (!held && p.grip && Math.hypot(s.vx, s.vy) > 126) p.toss = 3;
    p.grip = held;
    if (s.vy > 128 && s.wet < 0.05 && s._bathLine - (s.y + s.r) < s.vy * 0.1)
      skySlimeBlink(s);
    if (toward) {
      // Compress against the rim just before taking off.
      var k = g.hop.t / g.hop.duration;
      s.squashV += Math.max(0, (k - 0.83) * 6) * dt * 44;
    }
  }

  function bathPersonSteer(g, p, dt, c) {
    var s = g.s, m = p.memory, waterY = s.y + 0.72 * s.r;
    var temp = typeof bathLocalTemp === 'function' ? bathLocalTemp(s.x, waterY) : bathThermalTemperature();
    if (!isFinite(temp)) temp = bathThermalTemperature();
    var ready = bathCanServe();
    p.temp = temp;
    if (ready && Math.abs(temp - m.comfortC) < 7) {
      m.affinity = Math.min(100, m.affinity + dt * 0.53);
      m.comfortC += (skySlimeClamp(temp, 30, 48) - m.comfortC) * dt * 0.015;
    }
    if (Math.abs(s.vx) > 75 || p.brush > 0) return;
    // Sample either side before moving. Local tastes can influence where
    // a guest relaxes, but cannot stop a safe bath from completing.
    var wish = 0;
    if (typeof bathLocalTemp === 'function') {
      var left = Math.abs(m.comfortC - bathLocalTemp(s.x - 37, waterY));
      var right = Math.abs(m.comfortC - bathLocalTemp(s.x + 37, waterY));
      if (isFinite(left + right)) wish = skySlimeClamp((left - right) * 4, -35, 35);
    }
    if (bathMode && m.affinity > 12 && bathGaze.life > 0 && Math.abs(bathGaze.y - s.y) < 76)
      wish += skySlimeClamp((bathGaze.x - s.x) * (0.55 + m.affinity / 130), -90, 90);
    if (bathMode && m.bubbles > 0 && typeof bathPlayTarget === 'function') {
      var vent = bathPlayTarget('jets');
      if (vent && s.wet > 0.34 && (g.revisit || g.soak < 8))
        wish += skySlimeClamp((vent.x - s.x) * 0.65, -40, 40);
    }
    var mid = (c.x0 + c.x1) / 2;
    if (s.wet < 0.33 || c.y0 + c.depthAt(s.x) - bathWaterline() < s.r * 0.85)
      wish = skySlimeClamp((mid - s.x) * 1.4, -68, 68);
    s.vx += wish * dt;
  }

  function bathPersonTick(dt) {
    if (!(dt > 0) || gamePaused) return;
    bathGaze.life = Math.max(0, bathGaze.life - dt);
    bathBrushAge = Math.max(0, bathBrushAge - dt);
    bathBrushSound = Math.max(0, bathBrushSound - dt);
    bathMoteTick(dt);
    if (!bathGuests.length) return;
    var c = bathToolBounds().curve;
    for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i], p = bathPersonState(g), s = g.s;
      if (g.paid) continue;
      var held = bathTool.held === g;
      if (g.playTime > 0) g.playTime = held || !bathMode ? 0 : Math.max(0, g.playTime - dt);
      p.brush = Math.max(0, p.brush - dt); p.rinse = Math.max(0, p.rinse - dt);
      p.lather = Math.max(0, p.lather - 0.43 * dt);
      p.toss = Math.max(0, p.toss - dt); p.skipTime = Math.max(0, p.skipTime - dt);
      p.pulse = Math.max(0, p.pulse - dt); p.pop = Math.max(0, p.pop - dt);
      p.wait = Math.max(0, p.wait - dt); p.surprise = Math.max(0, p.surprise - dt);
      if (p.skipTime === 0 && s.wet > 0.26) p.skip = 0;
      bathPersonLook(g, p, dt, held);
      bathFlex(g, p, dt, held);
      var swimming = s.wet > 0.13 && !held && g.manual && !g.loft;
      if (p.kind === 4) bathFigTick(g, p, dt, swimming, c);
      if (p.kind === 5 && !g.loft) bathOrbitTick(g, p, dt, swimming);
      if (swimming) bathPersonSteer(g, p, dt, c);
      var preparing = g.st === 'hop' && g.hop && g.hop.next === 'plunge';
      var pool = g.loft && typeof bathLofts !== 'undefined' && bathLofts[g.loft];
      var afloat = pool && s.wet > 0.13 && !held;
      if (afloat) p.temp = pool.temp;
      var resting = swimming || afloat || (p.bob > 0 && !held && !g.loft && g.st === 'soak');
      var temp = resting ? p.temp : 38;
      p.mood = held ? (Math.hypot(s.vx, s.vy) > 170 ? 'Wheee!' : 'Curious') :
        p.surprise > 0 ? 'Surprised' : preparing ? 'Nervous' :
        temp > 48 ? 'Too hot' : temp < 30 ? 'Chilly' : p.brush > 0 || p.rinse > 0 ? 'Ticklish' : resting ?
        (Math.abs(temp - p.memory.comfortC) < 5 ? 'Content' : 'Relaxed') :
        g.st === 'wait' ? 'Curious' : 'Playful';
      if (bathMode && !p.happy && p.mood === 'Content' && g.soak > 4) {
        p.happy = true; sfxPlay('jello-wobble', { gain: 0.21, rate: 0.78 + s.seed * 0.42 });
      }
    }
    if (bathGuests.length !== 2) {
      bathGuests[0].person.sticky = 0; bathGuests[0].person.partner = null;
      return;
    }
    var a = bathGuests[0], b = bathGuests[1];
    if (a.loft || b.loft || a.paid || b.paid) {
      a.person.sticky = b.person.sticky = 0;
      return;
    }
    if (a.person.kind === 6) bathStick(a, b, dt);
    else if (b.person.kind === 6) bathStick(b, a, dt);
    if (a.s.wet > 0.25 && b.s.wet > 0.25 && bathCanServe() && !bathTool.held) {
      var separation = Math.hypot(a.s.x - b.s.x, a.s.y - b.s.y);
      for (var i = 0; i < 2; i++) {
        var m = bathGuests[i].person.memory, buddy = bathGuests[1 - i].s.id;
        if (m.buddy !== buddy && m.bond > 0) m.bond = Math.max(0, m.bond - dt);
        else {
          m.buddy = buddy; m.bond = Math.min(100, (m.bond || 0) + dt * (separation < 140 ? 2.5 : 1));
        }
      }
    }
  }

  function bathMoteBurst(x, y, vx, vy, count, kind) {
    if (!bathMode) return;
    for (var i = 0; i < count; i++) {
      if (bathMotes.length >= 150) bathMotes.shift();
      var a = (i * 2.4 + x * 0.016), k = (i * 17 % 29) / 29;
      bathMotes.push({ x: x + Math.sin(a) * 4, y: y + Math.cos(a) * 3,
        vx: vx * 0.18 + Math.cos(a) * (26 + k * 56), vy: vy * 0.18 + Math.sin(a) * 36,
        r: 1.4 + k * 2.9, age: 0, life: kind === 'bubble' ? 1.4 :
          kind === 'foam' ? 0.48 + k * 0.35 : 4.8 + k * 2, type: kind });
    }
  }
  function bathMoteTick(dt) {
    if (!bathMode) { bathMotes.length = 0; return; }
    if (!bathMotes.length) return;
    var c = bathToolBounds().curve, line = bathWaterline();
    for (var i = bathMotes.length - 1; i >= 0; i--) {
      var m = bathMotes[i], bubble = m.type === 'bubble', foam = m.type === 'foam';
      m.age += dt;
      if (m.age > m.life || (bubble && m.y <= line) || m.x < c.x0 || m.x > c.x1) {
        bathMotes.splice(i, 1); continue;
      }
      var k = typeof bathThermalIndex === 'function' ? bathThermalIndex(m.x, m.y) : -1;
      var vx = k >= 0 ? bathThermal.vx[k] : 0, vy = k >= 0 ? bathThermal.vy[k] : 0;
      var flow = 1 - Math.exp(-dt * 3.6);
      m.vx += (vx * 0.58 - m.vx) * flow;
      m.vy += (vy * 0.44 + (foam ? -32 : bubble ? -68 : 8 + m.r) - m.vy) * flow;
      m.x += m.vx * dt; m.y += m.vy * dt;
      // Suspended dirt and free bubbles roll off a moving guest. They
      // should not settle on an eye or drift through the soft centre.
      for (var j = 0; j < bathGuests.length; j++) {
        var guest = bathGuests[j], s = guest.s;
        if (guest.loft || guest.paid) continue;
        var dx = m.x - s.x, dy = m.y - s.y, r = s.r + 0.5 * m.r;
        if (dx * dx + dy * dy >= r * r) continue;
        var d = Math.hypot(dx, dy);
        var nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0;
        var push = skySlimeClamp(nx * (s.vx - m.vx) + ny * (s.vy - m.vy), 0, 135);
        m.x = s.x + r * nx; m.y = s.y + r * ny;
        m.vx += nx * push; m.vy += ny * push;
      }
      var bottom = c.y0 + c.depthAt(m.x) - 4;
      if (m.y > bottom) { m.y = bottom; m.vy = 0; m.vx *= 0.4; }
    }
  }

  // Bristles are individual damped cantilevers. The same displaced tip
  // positions used for the drawing decide which mineral plates are brushed.
  function bathBrushStroke(x, y, vx, vy, dt) {
    if (!bathMode || gamePaused || !(dt > 0) || !isFinite(x + y + vx + vy)) return false;
    if (!bathBrushAge) bathBristles.length = 0;
    bathBrushAge = 0.13;
    var speed = Math.min(680, Math.hypot(vx, vy)), touched = false;
    for (var i = 0; i < 13; i++) {
      var offset = (i - 6) * 3.2;
      var strand = bathBristles[i] || (bathBristles[i] = { x: 0, y: 0, vx: 0, vy: 0 });
      var bend = skySlimeClamp(-vx * 0.036, -15, 15);
      var compression = skySlimeClamp(-vy * 0.023, -6, 3);
      var tipX = x + offset + strand.x, tipY = y + strand.y - offset * offset * 0.008;
      for (var j = 0; j < bathGuests.length; j++) {
        var g = bathGuests[j], s = g.s;
        if (g.paid || !g.skin || bathTool.held === g) continue;
        var dx = tipX - s.x, dy = tipY - s.y, distance = Math.hypot(dx, dy);
        if (distance > s.r + 4) continue;
        var nx = distance < 1 ? 0 : dx / distance, ny = distance < 1 ? -1 : dy / distance;
        var load = Math.min(1, (s.r + 4 - distance) / 12);
        bend += nx * load * 9; compression -= load * 12;
        if (!g.manual && g.st !== 'wait') continue;
        touched = true;
        var p = bathPersonState(g);
        var work = load * Math.min(1.3, speed / 148) * dt / 13;
        if (work <= 0) continue;
        if (speed > 18) p.brush = 0.36;
        bathDent(s, nx, ny, work * 106);
        if (g.manual) {
          var push = work * 185 / s._bathMass;
          s.vx += (skySlimeClamp(vx / 180, -1, 1) - nx * 0.28) * push;
          s.vy += (skySlimeClamp(vy / 225, -1, 1) - ny * 0.28) * push;
          s.spin += skySlimeClamp((vy * nx - vx * ny) / 160, -1, 1) * work * 13;
        }
        if (s.wet <= 0.05) continue;
        p.lather = Math.min(1, p.lather + work * 3);
        p.scrubX += (nx - p.scrubX) * Math.min(1, work * 18);
        p.froth += work;
        if (p.froth > 0.08) {
          p.froth -= 0.08;
          if (!g.loft) bathMoteBurst(tipX, tipY - 3, vx, -180, 3, 'foam');
        }
        if (!(g.loft && typeof bathLoftReady === 'function' ? bathLoftReady(g) : bathCanServe())) continue;
        bathScrubPatch(g, tipX, tipY, work, false);
        p.memory.brushTrust = Math.min(1, p.memory.brushTrust + work * 0.36);
        p.memory.affinity = Math.min(100, p.memory.affinity + work * 5);
      }
      var steps = Math.ceil(dt * 120);
      for (var n = 0; n < steps; n++) {
        var h = dt / steps;
        strand.vx += ((bend - strand.x) * 520 - strand.vx * 25) * h;
        strand.vy += ((compression - strand.y) * 620 - strand.vy * 27) * h;
        strand.x += strand.vx * h; strand.y += strand.vy * h;
      }
    }
    // The moving tips stir a narrow wake, including when they just miss
    // the guest. Use their bent centre, not the pointer or handle.
    if (speed > 18 && bathWater > 0 && typeof liquidToolImpulse === 'function') {
      var tip = bathBristles[6], curl = Math.min(4.2 * dt, 38 / Math.hypot(vx, vy));
      if (y + tip.y > bathWaterline() - 30)
        liquidToolImpulse(x + tip.x, y + tip.y, 27, vx * curl, vy * curl);
    }
    if (touched && speed > 60 && !bathBrushSound) {
      bathBrushSound = 0.18;
      sfxPlay('jello-churn', { gain: Math.min(0.24, speed / 1300), rate: 1.15 });
    }
    return touched;
  }

  function bathBrushDraw(c, x, y, vx, vy, down) {
    c.save(); c.translate(x, y); c.lineCap = 'round';
    for (var i = 0; i < 13; i++) {
      var offset = (i - 6) * 3.2;
      var tip = down && bathBristles[i];
      var dx = tip ? tip.x : skySlimeClamp(-vx * 0.015, -8, 8);
      var dy = (tip ? tip.y : 0) - offset * offset * 0.008;
      c.beginPath(); c.moveTo(offset * 0.9, -23);
      c.quadraticCurveTo(offset - dx * 0.36, -9, offset + dx, dy);
      c.lineWidth = 4.4; c.strokeStyle = '#754c39'; c.stroke();
      c.lineWidth = 3; c.strokeStyle = i % 3 ? '#ffda94' : '#ffeeba'; c.stroke();
    }
    c.beginPath(); c.moveTo(12, -29); c.lineTo(47, -59);
    c.strokeStyle = '#301f21'; c.lineWidth = 15; c.stroke();
    c.strokeStyle = '#aa5a33'; c.lineWidth = 11; c.stroke();
    c.strokeStyle = '#eca766'; c.lineWidth = 4; c.stroke();
    c.fillStyle = '#3d2524'; c.fillRect(-24, -35, 48, 15);
    c.fillStyle = '#bc6741'; c.fillRect(-22, -33, 44, 11);
    c.fillStyle = '#f3b26e'; c.fillRect(-21, -33, 42, 3);
    c.fillStyle = '#e4ac58'; c.fillRect(-23, -25, 46, 4);
    c.fillStyle = '#ffefbc'; c.fillRect(-17, -25, 8, 2);
    c.restore();
  }
  function bathPersonLeave(g) {
    var p = g.person;
    if (!p) return;
    if (p.dose) bathFigReturn(g, p.dose);
    g.s.r = p.radius;
    g.s._bathMass = p.t.mass;
    p.sticky = p.gas = p.lather = 0; p.mood = 'Happy';
  }
  function bathJetLift(g, power, dt) {
    var p = bathPersonState(g);
    if (p.kind === 5 && g.s.wet > 0.1) p.gas = Math.min(1, p.gas + dt * power * 0.53);
  }

  function bathPersonPlate(c, plate, patch, brittle) {
    var loosen = skySlimeClamp((patch.peel - 0.11) / 0.89, 0, 1);
    c.save(); c.translate(plate.x, plate.y);
    c.rotate((plate.tough - 0.5) * loosen * 0.83);
    c.scale(1 - loosen * 0.85, 1 - loosen * 0.58); c.translate(-plate.x, -plate.y);
    skySlimeDrawPlate(c, plate, patch.wet);
    var crack = Math.min(1, patch.wet * 2.7 + patch.peel * 0.48 + (brittle ? 0.42 : 0));
    if (crack > 0.07) {
      var pts = plate.points, a = pts[0], b = pts[1], x = plate.x, y = plate.y;
      c.beginPath(); c.moveTo(a.x, a.y);
      c.lineTo(a.x + (x - a.x) * crack * 0.78, a.y + (y - a.y) * crack * 0.52);
      c.lineTo(a.x + (x - a.x) * crack, a.y + (y - a.y) * crack);
      if (crack > 0.7) c.lineTo(x + (b.x - x) * (crack - 0.7) * 2, y + (b.y - y) * (crack - 0.7) * 2);
      c.lineWidth = brittle ? 2.85 : 2.25; c.strokeStyle = '#282332'; c.stroke();
      c.lineWidth = 1.2; c.strokeStyle = patch.wet > 0.13 ? '#95ddd5' : '#ffc777'; c.stroke();
    }
    c.restore();
  }

  // Each coat has its own inclusion. Its colour carries through the wet
  // stone, the bare gel, mineral treatments and the return to the valley.
  function bathPersonMark(c, p, r, hue) {
    c.save(); c.translate(r * 0.45, -r * 0.52);
    c.scale(r * 0.2, r * 0.2); c.rotate(0.49);
    c.lineJoin = 'round'; c.lineCap = 'round';
    c.strokeStyle = 'hsl(' + hue + ',52%,26%)';
    c.fillStyle = 'hsl(' + hue + ',89%,71%)'; c.lineWidth = 0.35;
    c.beginPath();
    if (p.kind === 1) {
      // Two skimming streaks
      c.moveTo(-1.2, -0.2); c.lineTo(1, -0.65); c.lineTo(0.47, 0.12);
      c.lineTo(0.99, 0.26); c.lineTo(-0.75, 0.91); c.lineTo(-0.27, 0.25);
    } else if (p.kind === 2) {
      c.moveTo(-1.15, 0.44); c.bezierCurveTo(-1.1, -1.26, 1.12, -1.26, 1.15, 0.44);
      c.quadraticCurveTo(0, 0.85, -1.15, 0.44);
    } else if (p.kind === 3) {
      c.moveTo(-0.72, 0.93); c.lineTo(-1.37, -0.32); c.lineTo(-0.45, 0.03);
      c.lineTo(-0.08, -1.06); c.lineTo(0.38, 0.04); c.lineTo(1.32, -0.4);
      c.lineTo(0.77, 0.91);
    } else if (p.kind === 4) {
      c.moveTo(0, 0.98); c.bezierCurveTo(-1.4, 0.42, -0.68, -0.48, 0, -0.98);
      c.bezierCurveTo(0.6, -0.49, 1.47, 0.43, 0, 0.98);
    } else if (p.kind === 5) {
      c.arc(0, 0, 0.8, 0, Math.PI * 2);
    } else {
      c.moveTo(-0.91, -0.65); c.bezierCurveTo(-0.25, -0.64, -0.1, 0.14, 0.37, -0.38);
      c.bezierCurveTo(1.05, -1.09, 1.84, 0.63, 0.89, 0.69);
      c.bezierCurveTo(0.17, 0.76, 0.05, 0.11, -0.54, 0.54);
      c.bezierCurveTo(-1.4, 1.23, -1.64, -0.69, -0.91, -0.65);
    }
    c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = '#fff9dd'; c.lineWidth = 0.29; c.beginPath();
    if (p.kind === 5) c.ellipse(0, 0, 1.29, 0.31, -0.8, 0, Math.PI * 2);
    else if (p.kind === 6) { c.moveTo(-1, -0.23); c.lineTo(-0.77, -0.19); }
    else { c.moveTo(-0.39, 0.05); c.lineTo(-0.11, -0.26); }
    c.stroke(); c.restore();
  }

  function bathPersonFace(c, s, p) {
    var r = s.r, mood = p.mood;
    var laughing = mood === 'Ticklish' || mood === 'Wheee!';
    var calm = mood === 'Content' || mood === 'Happy';
    var cold = mood === 'Chilly', worried = mood === 'Nervous' || mood === 'Too hot';
    var startled = mood === 'Surprised';
    var eyeY = -0.08 * r, er = s.eyeSize * r;
    var ink = '#291932', lid = calm ? 0.83 : cold ? 0.88 : startled ? 1.09 : 1;
    c.save(); c.lineJoin = c.lineCap = 'round';
    if (cold) c.translate(Math.sin(s.age * 42) * r * 0.03, 0);
    if (p.gas > 0.4) c.translate(0, -0.09 * r * p.gas);
    if (mood === 'Ticklish') {
      c.rotate(Math.sin(s.age * 22) * 0.11);
      c.beginPath(); c.moveTo(-0.32*r, eyeY + 0.08*r);
      c.quadraticCurveTo(0, eyeY - 0.35*r, 0.32*r, eyeY + 0.08*r);
      c.strokeStyle = '#ffe8c7'; c.lineWidth = r * 0.18; c.stroke();
      c.strokeStyle = ink; c.lineWidth = r * 0.106; c.stroke();
    } else {
      c.save(); c.translate(0.055*r, eyeY);
      c.scale(startled ? 1.05 : 1, lid); c.translate(0, -eyeY);
      if (s.blink <= 0) {
        c.fillStyle = ink; c.beginPath();
        c.arc(-0.055*r, eyeY, er + r*0.071, 0, Math.PI*2); c.fill();
      }
      skySlimeDrawRockEye(s);
      if (s.blink <= 0) {
        var limit = er * 0.47, scale = limit / Math.max(limit, Math.hypot(s.pupilX, s.pupilY));
        c.fillStyle = '#fffdf2'; c.beginPath();
        c.arc(-0.055*r + s.pupilX*scale - er*0.14, eyeY + s.pupilY*scale - er*0.17, er*0.13, 0, Math.PI*2); c.fill();
      }
      c.restore();
    }
    if (calm || laughing || mood === 'Too hot') {
      c.fillStyle = '#ff937f';
      for (var side = -1; side <= 1; side += 2) {
        c.beginPath(); c.ellipse(side * 0.49*r, 0.28*r, r*0.15, r*0.082, side * 0.22, 0, Math.PI*2); c.fill();
      }
    }
    c.lineWidth = r * 0.092; c.strokeStyle = ink;
    c.beginPath();
    if (startled) {
      c.ellipse(0, 0.59*r, r*0.105, r*0.117, 0, 0, Math.PI*2);
      c.fillStyle = '#663045'; c.fill();
    } else if (laughing || mood === 'Happy') {
      var y = r * (mood === 'Ticklish' ? 0.22 : 0.47);
      c.moveTo(-0.24*r, y); c.quadraticCurveTo(0, y + 0.085*r, 0.24*r, y);
      c.bezierCurveTo(0.19*r, y + 0.32*r, -0.19*r, y + 0.32*r, -0.24*r, y);
      c.fillStyle = '#512339'; c.fill(); c.stroke();
      c.fillStyle = '#ff9688'; c.beginPath();
      c.ellipse(0, y + 0.15*r, 0.126*r, 0.055*r, 0, 0, Math.PI*2); c.fill();
    } else if (cold) {
      c.moveTo(-r*0.23, r*0.52);
      for (var n=1; n<5; n++) c.lineTo((n-2)*r*0.115, r*(n%2 ? 0.41 : 0.52));
    } else {
      c.moveTo(-r*0.22, r*(worried ? 0.56 : 0.43));
      c.quadraticCurveTo(0, r*(worried ? 0.36 : calm ? 0.75 : 0.62), r*0.22, r*(worried ? 0.56 : 0.43));
    }
    if (!laughing && mood !== 'Happy') c.stroke();
    c.restore();
  }

  function bathPersonBody(c, s, p, shape) {
    var ring = bathGuestContour(s), r = s.r;
    var mix = typeof bathMix === 'function' ? bathMix() : {};
    var hue = isFinite(s.hue) ? s.hue : p.t.hue;
    var soft = s.bathed ? 1 : s._bathMorph;
    c.save(); c.beginPath();
    for (var i = 0; i < ring.length; i++) c.lineTo(ring[i].x, ring[i].y);
    c.closePath();
    var g = c.createRadialGradient(s.x - r * 0.41, s.y - r * 0.52, r * 0.1, s.x, s.y, r * 1.11);
    g.addColorStop(0, 'hsla(' + (hue + 11) + ',94%,87%,.98)');
    g.addColorStop(0.51, 'hsla(' + hue + ',87%,64%,' + (0.97 - 0.12 * soft) + ')');
    g.addColorStop(0.86, mix.amethyst ? '#9049c7' : 'hsl(' + (hue - 16) + ',62%,39%)');
    g.addColorStop(1, 'hsl(' + hue + ',72%,77%)');
    if (mix.rare && soft > 0.2) { c.shadowColor = 'hsl(' + hue + ',90%,74%)'; c.shadowBlur = soft * 12; }
    c.fillStyle = g; c.fill(); c.shadowBlur = 0;
    c.lineWidth = 4; c.strokeStyle = '#271c2b'; c.stroke();
    c.lineWidth = 1.45; c.strokeStyle = 'hsl(' + hue + ',87%,80%)'; c.stroke();
    c.clip(); c.translate(s.x, s.y);
    // The mineral pattern travels with the rolling body and is revealed
    // through gaps in the crust as the plates lose their grip.
    c.save(); c.rotate(s.angle);
    var spots = mix.rare ? 6 : 4;
    for (var i = 0; i < spots; i++) {
      var a = i * 2.4 + s.seed * 5, d = r * (0.66 + i % 4 * 0.044);
      var size = r * (0.048 + (i % 3) * 0.022);
      var x = Math.cos(a) * d, y = Math.sin(a) * d;
      c.fillStyle = mix.rare ? '#fff4ae' : mix.amethyst ? '#ffc6fe' : 'rgba(255,255,245,.22)';
      c.beginPath();
      if (mix.rare) {
        size *= 1.25 + 0.45 * Math.sin(s.age * 5 + a * 2);
        c.moveTo(x, y - size*1.55);
        c.quadraticCurveTo(x, y, x + size, y); c.quadraticCurveTo(x, y, x, y + size*1.55);
        c.quadraticCurveTo(x, y, x - size, y); c.quadraticCurveTo(x, y, x, y - size*1.55);
      } else if (mix.amethyst) {
        c.moveTo(x, y - size * 1.8); c.lineTo(x + size, y);
        c.lineTo(x, y + size * 1.8); c.lineTo(x - size, y);
      } else c.arc(x, y, size, 0, Math.PI * 2);
      c.fill();
    }
    if (!s.bathed && soft < 1) {
      c.scale(r / 60, r / 60);
      var plates = skySlimeCrustPlates(s);
      for (var i = 0; i < plates.length; i++)
        if (s._bathSkin[i].peel < 1) bathPersonPlate(c, plates[i], s._bathSkin[i], p.kind === 3);
    }
    c.restore();
    if (soft < 1) {
      var glaze = c.createLinearGradient(-0.45*r, -r, 0.45*r, r);
      glaze.addColorStop(0, 'hsla(' + hue + ',95%,81%,' + (1 - soft)*0.52 + ')');
      glaze.addColorStop(0.45, 'hsla(' + hue + ',74%,59%,' + (1 - soft)*0.18 + ')');
      glaze.addColorStop(1, 'rgba(28,22,40,' + (1 - soft)*0.47 + ')');
      c.fillStyle = glaze; c.fillRect(-2*r, -2*r, 4*r, 4*r);
    }
    c.fillStyle = 'rgba(255,255,247,' + (0.21 + soft * 0.64) + ')';
    c.beginPath(); c.ellipse(-0.44*r, -0.62*r, 0.23*r, 0.08*r, -0.57, 0, Math.PI*2); c.fill();
    c.beginPath(); c.arc(-0.71*r, -0.35*r, 0.058*r, 0, Math.PI*2); c.fill();
    if (soft > 0.3) {
      c.strokeStyle = 'hsla(' + hue + ',98%,85%,' + soft*0.75 + ')'; c.lineCap = 'round';
      c.lineWidth = 0.063*r; c.beginPath(); c.arc(0, 0, 0.77*r, 0.36, 1.23); c.stroke();
    }
    bathPersonMark(c, p, r, hue);
    bathGuestWash(c, s, shape);
    bathPersonFace(c, s, p);
    c.restore();
  }

  function bathFoamPearl(c, x, y, r) {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI*2);
    c.fillStyle = 'rgba(194,241,249,.77)'; c.fill();
    c.lineWidth = 0.85; c.strokeStyle = '#ecffff'; c.stroke();
    c.beginPath(); c.arc(x - r * 0.25, y - r * 0.33, r * 0.32, 0, Math.PI*2);
    c.fillStyle = '#ffffff'; c.fill();
  }

  function bathPersonDraw(c) {
    c.save();
    for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i], s = g.s, p = g.person;
      if (!p || g.paid) continue;
      if (p.lather > 0.04) {
        // The crest follows the most recently brushed side and slides
        // back toward the top as the foam drains and the body rolls.
        var crest = p.scrubX * p.lather * 0.56;
        for (var j = -2; j <= 2; j++) {
          var angle = crest + j * 0.255, rx = Math.sin(angle) * s.r * 0.87;
          var ry = -Math.cos(angle) * s.r * (0.88 + 0.06 * Math.sin(s.age * 7 + j));
          var pearl = (0.19 + 0.038 * Math.cos(j * 2)) * s.r * Math.sqrt(p.lather);
          bathFoamPearl(c, s.x + rx, s.y + ry, pearl);
        }
      }
      if (g.loft) continue;
      if (p.gas > 0.035) {
        var size = s.r * Math.sqrt(p.gas);
        var bowl = bathToolBounds().curve, bottom = bowl.y0 + bowl.depthAt(s.x) - 2;
        var y = s.y + s.r * 0.89;
        var height = Math.min(size * 0.36, Math.max(size * 0.19, (bottom - y + size * 0.36) * 0.5));
        var width = Math.min(s.r, 0.5 * size * Math.sqrt(size / height));
        y = Math.max(s.y + s.r * 0.78, Math.min(bottom - height, y));
        c.beginPath(); c.ellipse(s.x, y, width, height, 0, 0, Math.PI * 2);
        c.fillStyle = 'rgba(127,213,247,.61)'; c.fill();
        c.lineWidth = 1.45; c.strokeStyle = '#c7ffff'; c.stroke();
        c.beginPath(); c.ellipse(s.x - width*0.35, y - height*0.38, width*0.29, height*0.22, -0.19, 0, Math.PI * 2);
        c.fillStyle = '#f4fffe'; c.fill();
      }
      var q = p.partner;
      if (q && p.sticky && bathGuests.some(function(other) { return other.s === q && !other.paid; })) {
        var dx = q.x - s.x, dy = q.y - s.y, d = Math.hypot(dx, dy);
        var length = d - (s.r + q.r) * 0.77, width = 9 * p.sticky;
        if (length < 0.5) continue;
        var hue = isFinite(s.hue) ? s.hue : p.t.hue;
        var dip = dx / d * Math.min(12, length * 0.12);
        c.save(); c.translate(s.x, s.y); c.rotate(Math.atan2(dy, dx)); c.translate(s.r * 0.77, 0);
        c.beginPath(); c.moveTo(0, -width);
        c.bezierCurveTo(length*0.18, dip, length*0.82, dip, length, -width);
        c.lineTo(length, width);
        c.bezierCurveTo(length*0.82, dip + width*0.3, length*0.18, dip + width*0.3, 0, width);
        c.closePath(); c.fillStyle = 'hsla(' + hue + ',75%,62%,.85)'; c.fill();
        c.strokeStyle = 'hsl(' + hue + ',92%,87%)'; c.lineWidth = 1.2; c.stroke(); c.restore();
      }
    }
    for (var i = 0; i < bathMotes.length; i++) {
      var m = bathMotes[i], bubble = m.type === 'bubble';
      if (m.age === 0) continue;
      c.globalAlpha = Math.min(1, (m.life - m.age) * 2);
      if (m.type === 'foam') { bathFoamPearl(c, m.x, m.y, m.r); continue; }
      c.beginPath(); c.arc(m.x, m.y, m.r * (bubble ? 1 : 0.87 - Math.min(0.55, m.age * 0.48)), 0, Math.PI * 2);
      if (bubble) { c.lineWidth = 1.15; c.strokeStyle = '#d1fcff'; c.stroke(); }
      else { c.fillStyle = m.age < 1 ? 'rgba(207,175,120,.32)' : 'rgba(107,80,54,.6)'; c.fill(); }
    }
    c.restore();
  }
