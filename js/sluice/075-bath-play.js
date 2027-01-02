  /* ---- Banya play equipment. The saved fixtures provide mounting points.
     Motion, contacts and the current pointer belong to this room only. ---- */
  var bathPlay = {};
  var BATH_PLANK = 167, BATH_RAFT_ARM = 54, BATH_RAFT_R = 9;
  var BATH_RAFT_M = 0.76, BATH_RAFT_I = BATH_RAFT_M * BATH_RAFT_ARM * BATH_RAFT_ARM * 0.42;
  var BATH_PAIL = 800; // 8 L, billed per accepted particle at the lip
  function bathPlayReset() {
    bathPlay = { board: null, raft: null, bucket: null, jets: null, duck: null, pick: null };
  }
  bathPlayReset();
  function bathPlayCancel() { bathPlay.pick = null; }
  function bathPlayClamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function bathPlayMass(s) { return s.r * s.r / 625 * (s._bathMass || 1); }
  function bathPlaySound(name, gain, rate) {
    if (typeof sfxPlay === 'function') sfxPlay(name, { gain: gain, rate: rate });
  }
  // Guests remember their own antics too. The mosaic tracks the
  // keeper's tricks, including a chain started with one throw.
  function bathPlayLearn(g, key, passive) {
    if (typeof bathMemory !== 'function') return;
    var m = bathMemory(g);
    if (m) m[key] = Math.min(9999, (m[key] || 0) + 1);
    if (!passive && typeof bathStarLight==='function') bathStarLight(g,key);
  }
  function bathPlayFixture(key) {
    var f = typeof bathFixture === 'function' ? bathFixture(key) : null;
    return f && f.on ? f : null;
  }
  // The trolley can slide past other fittings. On release it settles in
  // the closest free stretch of rail, leaving room for the red pull cord.
  function bathBucketBerth(x, c) {
    var lo = c.x0 + 94, hi = c.x1 - 94, mid = (c.x0 + c.x1) / 2;
    var falls = bathPlayFixture('falls'), cold = bathPlayFixture('cold');
    var left = falls ? falls.x - 153 : mid - 71;
    var right = cold ? cold.x - 139 : hi;
    if (x <= left || x >= mid + 62 && x <= right || cold && x >= cold.x + 112) return x;
    var choices = [left, mid + 62, right, cold ? cold.x + 112 : hi], best = Infinity, berth = x;
    for (var i = 0; i < choices.length; i++) {
      var p = choices[i];
      if (p < lo || p > hi || p > left && p < mid + 62 || cold && p > right && p < cold.x + 112) continue;
      if (Math.abs(p - x) < best) { best = Math.abs(p - x); berth = p; }
    }
    return berth;
  }
  function bathPlayMount(b, key, fallback, margin) {
    var f = bathPlayFixture(key), toy = bathPlay[key], c = b.curve;
    if (!f) {
      if (bathPlay.pick && bathPlay.pick.key === key) bathPlayCancel();
      return bathPlay[key] = null;
    }
    var x = key === 'board' ? c.x0 - 14 :
      bathPlayClamp(isFinite(f.x) && f.x > 0 ? f.x : fallback, c.x0 + margin, c.x1 - margin);
    if (key === 'bucket') {
      if (!bathPlay.pick || bathPlay.pick.key !== key) f.x = x = bathBucketBerth(x, c);
      if (toy) toy.mount = x;
    }
    if (!toy || x !== toy.mount) {
      toy = bathPlay[key] = { x: x, mount: x, y: b.floor - 9, vx: 0, vy: 0, a: 0, w: 0 };
      if (key === 'duck') toy.time = toy.sampleT = 0;
      if (key === 'board') { toy.q = 0; toy.speed = 0; }
      if (key === 'raft') {
        toy.y = Math.min(bathWaterline() - 2, c.y0 + c.depthAt(x) - 19);
        toy.probes = [{}, {}]; toy.sampleT = 0; toy.splashT = 0;
      }
      if (key === 'jets') { toy.pulse = 0; toy.air = 0; toy.power = 0; toy.foam = []; }
      if (key === 'bucket') {
        toy.rail = x; toy.speed = 0; toy.tilt = 0; toy.turn = 0;
        toy.left = 0; toy.bank = 0; toy.blocked = 0; toy.tug = 0; toy.refill = 0;
      }
    }
    if (key === 'bucket') {
      toy.top = b.top - 3;
      toy.length = bathPlayClamp(b.floor - toy.top - 77, 52, 95);
      toy.y = toy.top + toy.length * Math.cos(toy.a);
    }
    if (key === 'jets') {
      toy.a = Math.atan(bathCurveSlope(c, x));
      toy.y = c.y0 + c.depthAt(x) - 11 / Math.cos(toy.a);
    }
    return toy;
  }
  function bathPlayTarget(key) {
    var t = bathPlay[key];
    if (!t || !bathPlayFixture(key)) return null;
    return key === 'board' ? { x: t.x + BATH_PLANK, y: t.y + t.q } : { x: t.x, y: t.y };
  }
  function bathSoftSupport(s) {
    var h = s._playSupport;
    return h && bathPlay[h.key] && typeof bathMode !== 'undefined' && bathMode ? h : null;
  }

  // Tip coordinate of the first cantilever mode. The mode's shape gives
  // less travel and a much shorter lever arm near the iron clamp.
  function bathBoardMode(u) { return u * u * (1.5 - 0.5 * u); }
  function bathBoardContact(t, g, b, dt) {
    var s = g.s, u = (s.x - t.x) / BATH_PLANK;
    var flex = bathBoardMode(Math.min(1, Math.max(0, u)));
    var surface = t.y + t.q * flex, overlap = s.y + s.r - surface;
    var held = bathTool.held === g, contact = s._bathBoardTime || 0;
    if (s._bathBoardCool > 0 || u < 0.05 || u > 1 + 0.65 * s.r / BATH_PLANK ||
        overlap < -1.2 || s.y - Math.max(0, s.vy) * dt > surface + 2) {
      s._bathBoardTime = 0; return;
    }
    var mass = bathPlayMass(s), relative = s.vy - t.speed * flex;
    var effective = 1 / (1 / mass + flex * flex / 0.68);
    if (relative > 0) {
      var force = Math.min(400, relative) * effective;
      s.vy -= force / mass; t.speed += force * flex / 0.68;
      if (typeof bathGuestHit === 'function') bathGuestHit(s, 0, -1, relative);
    }
    s.y -= Math.max(0, overlap);
    s._playSupport = { key: 'board', x0: t.x, x1: t.x + BATH_PLANK, y: surface };
    if (held) { s._bathBoardTime = 0; return; }
    s._bathBoardTime = contact + dt;
    if (u < 0.43) {
      // A slow guest walks from the stiff heel to the springy end.
      s.vx = Math.max(65, s.vx); return;
    }
    s.vx *= Math.exp(-dt * 10);
    if (bathPlay.pick && bathPlay.pick.key === 'board') return;
    // The ratchet unloads a pre-tensioned spring on the first rebound.
    // Landing speed, hand compression and guest mass all affect the dive.
    if (contact < 0.27 && !(t.speed < 0 && t.q > 2 && contact > 0.05)) return;
    var stroke = Math.max(0, t.q) * flex;
    var launch = Math.sqrt((124 * 124 + 92 * stroke * stroke) / mass);
    var roof = Math.sqrt(600 * Math.max(0, s.y - s.r - b.top - 28));
    var lift = Math.min(roof, 244, launch), fall = Math.max(0, bathWaterline() - s.r - s.y);
    var time = (lift + Math.sqrt(lift * lift + 600 * fall)) / 300;
    var target = (b.curve.x0 + b.curve.x1) / 2 + (g.slot ? 64 : -60);
    s.vx = bathPlayClamp((target - s.x) * 0.28 / (1 - Math.exp(-0.28 * Math.max(time, 0.35))), 135, 300);
    s.vy = -lift; s.spin = s.vx / Math.max(15, s.r * 1.9);
    s._bathBoardTime = 0; s._bathBoardCool = 0.52; s._playSupport = null;
    s._ground = s.settled = false; s.squashV = -2.7;
    t.speed = -Math.min(390, 100 + stroke * 11);
    if (t.pressed > 0) g.playTime = 3;
    bathPlayLearn(g, 'dives', !(g.playTime > 0));
    bathPlaySound('jello-wobble', 0.44, 1.25 - 0.14 * mass);
  }
  function bathBoardStep(t, pick, h) {
    if (t.pressed > 0) t.pressed -= h;
    var force = -158 * t.q - 5.8 * t.speed;
    if (pick && pick.key === 'board') {
      var load = bathPlayClamp(22 + pick.y - pick.sy, 0, 55);
      force += (load - t.q) * 660 - t.speed * 38;
    }
    t.speed = bathPlayClamp(t.speed + force * h, -550, 550);
    t.q += t.speed * h;
    if (t.q < -26 || t.q > 46) { t.q = bathPlayClamp(t.q, -26, 46); t.speed *= -0.22; }
  }

  // The two pontoons experience separate buoyancy and drag. Integrating
  // their moments about the centre permits a full roll under uneven loads.
  function bathRaftProbe(t, side, line, c) {
    var p = t.probes[side < 0 ? 0 : 1];
    var x = t.x + side * BATH_RAFT_ARM * Math.cos(t.a);
    var sample = typeof liquidSampleBall === 'function' && bathWater > 0 ?
      liquidSampleBall(x, line + 3, 19, 0) : null;
    var near = sample && isFinite(sample.surface);
    // No nearby water is different from running without a live solver.
    // Otherwise a trough or a dry end of the tub supports the raft in air.
    var surface = near ? bathPlayClamp(sample.surface, line - 29, line + 30) : sample ? Infinity : line;
    p.surface = bathWater > 0 && c.y0 + c.depthAt(x) > surface + 3 ? surface : Infinity;
    p.vx = near ? sample.vx : 0; p.vy = near ? sample.vy : 0;
  }
  function bathRaftKick(t, x, y, jx, jy) {
    t.vx += jx / BATH_RAFT_M; t.vy += jy / BATH_RAFT_M;
    t.w += ((x - t.x) * jy - (y - t.y) * jx) / BATH_RAFT_I;
  }
  function bathRaftWall(t, b, side) {
    var c = b.curve, rx = side * BATH_RAFT_ARM * Math.cos(t.a), ry = side * BATH_RAFT_ARM * Math.sin(t.a);
    var x = t.x + rx, y = t.y + ry, slope = bathCurveSlope(c, x), len = Math.hypot(1, slope);
    var nx = slope / len, ny = -1 / len, dep = (y - c.y0 - c.depthAt(x)) / len + BATH_RAFT_R + 3;
    if (x < c.x0 + BATH_RAFT_R) { nx = 1; ny = 0; dep = c.x0 + BATH_RAFT_R - x; }
    if (x > c.x1 - BATH_RAFT_R) { nx = -1; ny = 0; dep = x + BATH_RAFT_R - c.x1; }
    if (y < b.top + 28 + BATH_RAFT_R) { nx = 0; ny = 1; dep = b.top + 28 + BATH_RAFT_R - y; }
    if (dep <= 0) return;
    var arm = rx * ny - ry * nx, inv = 1 / BATH_RAFT_M + arm * arm / BATH_RAFT_I;
    var speed = t.vx * nx + t.vy * ny + arm * t.w;
    if (speed < 0) {
      var j = -speed * (speed < -28 ? 1.32 : 1) / inv;
      bathRaftKick(t, x, y, j * nx, j * ny);
    }
    t.x += dep * nx / (inv * BATH_RAFT_M); t.y += dep * ny / (inv * BATH_RAFT_M);
    t.a += bathPlayClamp(dep * arm / (inv * BATH_RAFT_I), -0.12, 0.12);
  }
  function bathRaftStep(t, pick, b, h, mix) {
    t.vy += 300 * h;
    var ca = Math.cos(t.a), sa = Math.sin(t.a);
    for (var side = -1; side <= 1; side += 2) {
      var p = t.probes[side < 0 ? 0 : 1], rx = side * BATH_RAFT_ARM * ca, ry = side * BATH_RAFT_ARM * sa;
      var wet = bathPlayClamp((t.y + ry + BATH_RAFT_R - p.surface) / (BATH_RAFT_R * 2), 0, 1);
      if (wet <= 0) continue;
      var vx = t.vx - t.w * ry, vy = t.vy + t.w * rx;
      var fx = (p.vx * 0.58 - vx) * 3.3 * mix.viscosity;
      var fy = (p.vy * 0.64 - vy) * 9.2 * mix.viscosity - 685 * mix.density;
      bathRaftKick(t, t.x + rx, t.y + ry, fx * wet * 0.5 * BATH_RAFT_M * h,
        fy * wet * 0.5 * BATH_RAFT_M * h);
      if (vy > 115 && wet < 0.86 && t.splashT <= 0) {
        t.splashT = 0.36;
        if (typeof liquidToolImpulse === 'function') liquidToolImpulse(t.x + rx, p.surface + 4,
          42, side * 0.28 * vy, -0.42 * vy);
        bathPlaySound('liquid-enter', 0.24, 1.15);
      }
    }
    if (pick && pick.key === 'raft') {
      var x = t.x + pick.arm * ca, y = t.y + pick.arm * sa;
      var dx = pick.x - x, dy = pick.y - y;
      var ax = 610 * dx - (t.vx - t.w * (y - t.y)) * 34;
      var ay = 610 * dy - (t.vy + t.w * (x - t.x)) * 34;
      var pull = BATH_RAFT_M * h * Math.min(1, 8100 / Math.max(1, Math.hypot(ax, ay)));
      bathRaftKick(t, x, y, ax * pull, ay * pull);
    }
    t.vx = bathPlayClamp(t.vx * Math.exp(-h * 0.36), -570, 570);
    t.vy = bathPlayClamp(t.vy, -570, 570);
    t.w = bathPlayClamp(t.w * Math.exp(-h * 0.62), -11, 11);
    t.x += t.vx * h; t.y += t.vy * h; t.a += t.w * h;
    for (var n = 0; n < 3; n++) {
      bathRaftWall(t, b, -1); bathRaftWall(t, b, 1);
    }
  }
  function bathRaftNearest(t, x, y) {
    var ca = Math.cos(t.a), sa = Math.sin(t.a);
    var arm = bathPlayClamp((x - t.x) * ca + (y - t.y) * sa, -BATH_RAFT_ARM, BATH_RAFT_ARM);
    return { x: t.x + ca * arm, y: t.y + sa * arm, arm: arm };
  }
  function bathRaftContact(t, g, dt, c) {
    var s = g.s, q = bathRaftNearest(t, s.x, s.y), dx = s.x - q.x, dy = s.y - q.y;
    var d = Math.hypot(dx, dy), gap = s.r + BATH_RAFT_R;
    if (d >= gap) { s._raftTime = 0; return; }
    var nx = d > 0.001 ? dx / d : 0, ny = d > 0.001 ? dy / d : -1;
    var arm = (q.x - t.x) * ny - (q.y - t.y) * nx;
    var invGuest = bathTool.held === g ? 0 : 1 / bathPlayMass(s);
    var inv = invGuest + 1 / BATH_RAFT_M + arm * arm / BATH_RAFT_I;
    var closing = t.vx * nx + t.vy * ny + t.w * arm - s.vx * nx - s.vy * ny;
    var j = Math.max(0, closing) * (closing > 35 ? 1.48 : 1) / inv;
    s.vx += nx * j * invGuest; s.vy += ny * j * invGuest;
    bathRaftKick(t, q.x, q.y, -nx * j, -ny * j);
    var dp = (gap - d) / inv;
    s.x += nx * dp * invGuest; s.y += ny * dp * invGuest;
    t.x -= nx * dp / BATH_RAFT_M; t.y -= ny * dp / BATH_RAFT_M; t.a -= dp * arm / BATH_RAFT_I;
    if (typeof bathGuestHit === 'function') bathGuestHit(s, nx, ny, j * invGuest);
    if (ny < -0.75) {
      var half = Math.abs(BATH_RAFT_ARM * Math.cos(t.a));
      s._playSupport = { key: 'raft', x0: t.x - half, x1: t.x + half, y: q.y + ny * BATH_RAFT_R };
      // A passenger can ride a while. In a ready bath, push off a dry
      // deck rather than getting stuck on top of a beached raft.
      s._raftTime = (s._raftTime || 0) + dt;
      if (s._raftTime > 0.75 && invGuest && s.wet < 0.28 && typeof bathCanServe === 'function' && bathCanServe()) {
        var dir = s.x > (c.x0 + c.x1) / 2 ? -1 : 1;
        s.vx += 108 * dir; s.vy -= 82; s._raftTime = 0;
        bathRaftKick(t, q.x, q.y, -108 * dir / invGuest, 82 / invGuest);
      }
    }
  }

  // A suspended, self-righting pail. The pull rope trips the latch.
  // No water is prepaid, even if the room closes in the middle of a pour.
  function bathBucketStart(t, c) {
    if (t.left > 0 || t.refill > 0) return;
    var supply = typeof bathWaterCount === 'function' ? bathWaterCount() : 0;
    if (!supply) {
      if (typeof bathSetNotice === 'function') bathSetNotice('The bucket is empty. Get water in Build → Stock.');
      return;
    }
    t.dir = t.x < (c.x0 + c.x1) / 2 ? 1 : -1;
    t.left = Math.min(BATH_PAIL, supply); t.blocked = t.bank = 0; t.turn = 4;
    t.w -= t.dir * 0.82; t.tug = 16;
    bathPlaySound('metal-latch', .34, .87);
  }
  function bathBucketStep(t, pick, h) {
    var old = t.speed;
    t.speed += ((t.mount - t.rail) * 122 - t.speed * 20) * h;
    t.speed = bathPlayClamp(t.speed, -520, 520); t.rail += t.speed * h;
    // Horizontal carriage acceleration and impact with a guest excite
    // the swing. The pail can rotate separately on its two brass pins.
    t.w -= ((440 / t.length) * Math.sin(t.a) + 1.85 * t.w) * h +
      (t.speed - old) * Math.cos(t.a) / t.length;
    t.a += t.w * h;
    if (Math.abs(t.a) > 0.82) { t.a = Math.sign(t.a) * 0.82; t.w *= -0.30; }
    t.vx = t.speed + t.length * Math.cos(t.a) * t.w;
    t.vy = -t.length * Math.sin(t.a) * t.w;
    t.x = t.rail + t.length * Math.sin(t.a); t.y = t.top + t.length * Math.cos(t.a);
    var pulled = pick && pick.key === 'bucket' && !pick.movedX ? bathPlayClamp(pick.y - pick.sy, 0, 20) : 0;
    t.tug += (pulled - t.tug) * (1 - Math.exp(-h * 14));
    var angle = t.left ? 2.02 : t.tug / 38;
    t.turn += ((angle - t.tilt) * 138 - t.turn * 15) * h; t.tilt += t.turn * h;
    t.refill = Math.max(0, t.refill - h);
  }
  function bathBucketPour(t, dt) {
    if (!t.left || t.tilt < 1.04) return;
    // The rotating lip and moving bail both contribute to the exit velocity.
    var angle = -t.a + t.dir * t.tilt;
    var x = 29 * t.dir * Math.cos(angle) + 21 * Math.sin(angle);
    var y = 29 * t.dir * Math.sin(angle) - 21 * Math.cos(angle);
    var w = t.dir * t.turn - t.w, vx = t.dir * 96 + (t.vx - w * y) * 0.38;
    var vy = 152 + (t.vy + w * x) * 0.38;
    t.bank += dt * Math.min(1910, 650 + (t.tilt - 1.04) * 1450);
    var want = Math.min(t.left, Math.floor(t.bank));
    if (!want) return;
    t.bank -= want;
    var n = typeof bathSiloEmit === 'function' ? bathSiloEmit(0, want, t.x + x, t.y + y, vx, vy) : 0;
    t.left -= n; t.blocked = n ? 0 : t.blocked + dt;
    if (n) {
      bathStreamAdd(.36 + .12 * Math.min(1, n / (1910 * dt)), .76 + .10 * t.tilt, 2530, t.x + x);
      t.w -= vx * n * 0.000005; // recoil of the moving water
    }
    if (!t.left || t.blocked > 0.26 || !bathWaterCount()) {
      t.left = 0; t.refill = 0.82;
      if (typeof saveNow === 'function') saveNow('bath-bucket');
    }
  }
  function bathBucketContact(t, obj, mass, r, held) {
    var dx = obj.x - t.x, dy = obj.y - t.y, d = Math.hypot(dx, dy);
    if (d >= 26 + r) return;
    if (d < 0.001) { dy = 1; d = 1; }
    var nx = dx / d, ny = dy / d, lever = Math.cos(t.a) * nx - Math.sin(t.a) * ny;
    var inv = held ? 0 : 1 / mass;
    var closing = (t.vx - obj.vx) * nx + (t.vy - obj.vy) * ny;
    var impulse = Math.min(400, Math.max(0, closing) * 1.42 / Math.max(0.45, inv + lever * lever / 1.6));
    obj.vx += nx * impulse * inv; obj.vy += ny * impulse * inv;
    t.w = bathPlayClamp(t.w - impulse * lever / (1.6 * t.length), -4.1, 4.1);
    if (!held) { obj.x += nx * (26 + r - d); obj.y += ny * (26 + r - d); }
    if (closing > 85) bathPlaySound('metal-latch', Math.min(.32, closing * .0016), 1.18);
    if (obj !== bathPlay.raft && typeof bathGuestHit === 'function') bathGuestHit(obj, nx, ny, closing);
  }

  // Air adds momentum, never liquid. A row of ports presses a column of
  // water upwards. Short pulses keep the mutation journal bounded on mobile.
  function bathJetsTick(t, dt, line, raft) {
    t.air -= dt;
    var pulse = t.air <= 0;
    if (pulse || t.lastX !== t.x || !bathWater) {
      t.lastX = t.x;
      t.line = bathWater > 0 ? line : Infinity;
      if (bathWater > 0 && typeof liquidSampleBall === 'function') {
        var water = liquidSampleBall(t.x, t.y - 10, 17, 0);
        t.line = water && isFinite(water.surface) && !(water.bottom < t.y - 16) ?
          Math.min(line + 25, water.surface) : Infinity;
      }
    }
    var wet = t.line < t.y - 1;
    if (wet) line = t.line;
    t.pulse = Math.max(0, t.pulse - dt);
    t.power = wet ? 1 + 3 * Math.min(1, t.pulse / 0.21) : 0;
    if (pulse) t.air = Math.max(0.025, t.air + 0.125);
    if (wet) {
      bathStreamAdd(.045 * t.power, .79 + t.power * .069, 1500, t.x);
      if (pulse) {
        if (typeof liquidToolImpulse === 'function') {
          // A resting nozzle ripples the surface. Save the full 232-unit
          // impulse for a burst so the idle spray cannot empty the tub.
          var burst = (t.power - 1) / 3;
          liquidToolImpulse(t.x, t.y - 7, 33, 0, -20 - 212 * burst);
        }
        var count = t.power > 1 ? 8 : 4;
        for (var i = 0; i < count && t.foam.length < 80; i++) {
          var edge = 38 * Math.random() - 19;
          t.foam.push({ x: t.x + edge * Math.cos(t.a), y: t.y + edge * Math.sin(t.a) - 7,
            vx: edge * 0.42 + Math.random() * 8 - 4, vy: -44 - 24 * Math.random() - 14 * t.power,
            r: 1.8 + 2.4 * Math.random(), age: 0 });
        }
      }
      if (raft && Math.abs(t.x - raft.x) < 95) {
        var nearest = bathRaftNearest(raft, t.x, line);
        if (nearest.y > line - 20 && Math.abs(t.x - nearest.x) < 36) {
          bathRaftKick(raft, nearest.x, nearest.y, 0, -125 * t.power * dt);
        }
      }
    }
    for (var j = t.foam.length - 1; j >= 0; j--) {
      var p = t.foam[j]; p.age += dt;
      if (!wet || p.age > 3 || p.y < line - 5) { t.foam.splice(j, 1); continue; }
      p.vx += Math.sin(p.y * 0.24 + p.r) * 54 * dt;
      p.vy = Math.max(-165, p.vy - dt * 48); p.x += dt * p.vx; p.y += dt * p.vy;
    }
  }
  function bathJetsLift(t, g, dt, line) {
    var s = g.s, dx = s.x - t.x;
    var span = s.r + 27 + Math.max(0, t.y - s.y) * 0.08;
    if (!t.power || Math.abs(dx) >= span || s.y + s.r < Math.min(line,t.line) - 5 || s.y - s.r > t.y ||
        typeof liquidSampleBall === 'function' && !(s.wet > 0)) return;
    var lift = t.power * (1 - Math.pow(dx / span, 2)) / bathPlayMass(s);
    if (bathTool.held !== g) {
      var thrust = (t.power > 1 ? 300 : 68) * lift * dt;
      s.vy -= thrust; s.vx += thrust * dx / span * 0.45;
      s.spin += dt * lift * dx / span * 3.2;
    }
    if (typeof bathJetLift === 'function') bathJetLift(g, t.power, dt);
    if (!(s._jetCool > 0)) { s._jetCool = 1.8; bathPlayLearn(g, 'bubbles', true); }
    // A tap must register even if the guest has just learned the idle stream.
    if (t.pulse > 0 && bathTool.held !== g && typeof bathStarLight==='function') bathStarLight(g,'bubbles');
  }

  // Like the raft, follow dense water beside the toy, ignoring airborne spray.
  // It has no collider, pointer target, or effect on guests or liquid.
  function bathDuckTick(t, curve, dt) {
    var mid = (curve.x0 + curve.x1) / 2, floor = curve.y0 + curve.depthAt(t.x);
    t.sampleT -= dt;
    if (!bathWater) {
      t.surface = Infinity; t.sampleT = 0;
    } else if (t.sampleT <= 0) {
      var line = bathWaterline();
      var pool = typeof liquidSampleBall === 'function' ? liquidSampleBall(t.x, line + 5, 21, 0) : null;
      t.surface = pool ? pool.surface : line;
      if (pool && pool.bottom < t.surface + 8) t.surface = Infinity;
      t.flow = pool ? bathPlayClamp(pool.vx * 0.65, -85, 85) : 0;
      t.sampleT = Math.max(0, t.sampleT + 1 / 20);
    }
    var floating = t.surface < floor - 10;
    var drift = 0, roll = Math.atan(bathCurveSlope(curve, t.x));
    if (floating) {
      var home = bathPlay.raft && bathPlay.raft.x > mid ? mid - 90 : t.mount;
      drift = t.flow + (home - t.x) * 0.33 + 12 * Math.sin(t.time * 0.73);
      roll = 0.065 * Math.sin(t.time * 2.6) + t.flow * 0.0016;
    } else if (bathWater > 0) {
      // Slide down the curved side as the water recedes.
      drift = (mid - t.x) * 0.8;
    }
    var rest = floor - 9;
    var y = floating ? t.surface + 1.6 * Math.sin(t.time * 3.1) : rest;
    t.y = t.time ? Math.min(rest, t.y + (y - t.y) * (1 - Math.exp(-dt * 16))) : y;
    t.a = t.time ? t.a + (roll - t.a) * (1 - Math.exp(-dt * 7)) : roll;
    t.vx += (drift - t.vx) * (1 - Math.exp(-dt * 3));
    t.x = bathPlayClamp(t.x + t.vx * dt, mid - 170, mid + 170);
    t.time += dt;
    t.wet = floating && Math.abs(t.y - t.surface) < 8;
  }

  // Water receives each edge's actual velocity via the same moving-boundary
  // path as the guests on both the grid and the surface-particle solver.
  function bathPlayHull(t, board) {
    if (typeof bathGuestColliders === 'undefined' || bathGuestColliders.length >= 8) return;
    var pts = [], x = t.x, y = t.y, hw = 0, hh = 0;
    function vertex(px, py, vx, vy) {
      hw = Math.max(hw, Math.abs(px - x)); hh = Math.max(hh, Math.abs(py - y));
      pts.push(px, py, vx, vy);
    }
    if (board) {
      x += BATH_PLANK / 2; y += t.q / 2;
      for (var face = 0; face < 2; face++) {
        for (var i = 0; i <= 6; i++) {
          var u = face ? 1 - i / 6 : i / 6, bend = bathBoardMode(u);
          vertex(t.x + BATH_PLANK * u, t.y + t.q * bend + face * 9, 0, t.speed * bend);
        }
      }
    } else {
      for (var side = -1; side <= 1; side += 2) {
        for (var k = 0; k <= 6; k++) {
          var a = t.a + (k / 6 - side * 0.5) * Math.PI;
          var rx = side * BATH_RAFT_ARM * Math.cos(t.a) + BATH_RAFT_R * Math.cos(a);
          var ry = side * BATH_RAFT_ARM * Math.sin(t.a) + BATH_RAFT_R * Math.sin(a);
          vertex(x + rx, y + ry, t.vx - ry * t.w, t.vy + rx * t.w);
        }
      }
    }
    bathGuestColliders.push({ x: x, y: y, hw: hw, hh: hh, pts: pts, vx: t.vx, vy: t.vy });
  }
  function bathPlayTick(dt) {
    if (!(dt > 0) || typeof bathMode === 'undefined' || !bathMode ||
        typeof bathFixture !== 'function' || typeof bathToolBounds !== 'function' ||
        (typeof bathFading !== 'undefined' && bathFading) || (typeof gamePaused !== 'undefined' && gamePaused)) return;
    var b = bathToolBounds(), board = bathPlayMount(b, 'board');
    var raft = bathPlayMount(b, 'raft', 1310, BATH_RAFT_ARM + BATH_RAFT_R);
    var bucket = bathPlayMount(b, 'bucket', 1410, 94), jets = bathPlayMount(b, 'jets', 1120, 31);
    var duck = bathPlayMount(b, 'duck', 1280, 250);
    dt = Math.min(0.10, dt);
    if (duck) bathDuckTick(duck, b.curve, dt);
    if (!(board || bucket || raft || jets)) return;
    var pick = bathPlay.pick, line = (raft || jets) ? bathWaterline() : Infinity;
    var steps = Math.ceil(dt * 120), h = dt / steps;
    if (raft) {
      raft.sampleT -= dt; raft.splashT -= dt;
      if (raft.sampleT <= 0) {
        bathRaftProbe(raft, -1, line, b.curve); bathRaftProbe(raft, 1, line, b.curve);
        raft.sampleT += 1 / 30;
      }
    }
    var mix = raft && (typeof bathMix === 'function' ? bathMix() : { density: 1, viscosity: 1 });
    if (jets) bathJetsTick(jets, dt, line, raft);
    for (var n = 0; n < steps; n++) {
      if (board) bathBoardStep(board, pick, h);
      if (bucket) bathBucketStep(bucket, pick, h);
      if (raft) bathRaftStep(raft, pick, b, h, mix);
    }
    if (bucket) bathBucketPour(bucket, dt);
    if (typeof bathGuests !== 'undefined') for (var i = 0; i < bathGuests.length; i++) {
      var g = bathGuests[i], s = g.s;
      s._playSupport = null;
      if (!g.manual || g.paid || g.loft) continue;
      s._bathBoardCool = Math.max(0, (s._bathBoardCool || 0) - dt);
      s._jetCool = Math.max(0, (s._jetCool || 0) - dt);
      if (board) bathBoardContact(board, g, b, dt);
      if (bucket) bathBucketContact(bucket, s, bathPlayMass(s), s.r, bathTool.held === g);
      if (jets) bathJetsLift(jets, g, dt, line);
      if (raft) bathRaftContact(raft, g, dt, b.curve);
      if (typeof bathGuestConstrain === 'function') bathGuestConstrain(s, b, bathTool.held === g);
    }
    if (raft) {
      if (bucket) bathBucketContact(bucket, raft, BATH_RAFT_M, BATH_RAFT_R, false);
      bathRaftWall(raft, b, -1); bathRaftWall(raft, b, 1);
      bathPlayHull(raft, false);
    }
    if (board) bathPlayHull(board, true);
  }

  function bathPlayPaddle(x, y, vx, vy, dt) {
    if (!isFinite(x + y + vx + vy) || !(dt > 0)) return;
    var t = bathPlay.raft, board = bathPlay.board, bucket = bathPlay.bucket;
    if (t) {
      var q = bathRaftNearest(t, x, y), d = Math.hypot(x - q.x, y - q.y);
      if (d < 52) {
        var scale = BATH_RAFT_M * (1 - d / 52) * Math.min(0.5, dt * 13);
        bathRaftKick(t, q.x, q.y, scale * (vx - t.vx), scale * (vy - t.vy));
      }
    }
    if (board && x >= board.x && x < board.x + BATH_PLANK + 18) {
      var flex = bathBoardMode(Math.min(1, (x - board.x) / BATH_PLANK));
      if (Math.abs(y - board.y - flex * board.q) < 30) board.speed += (vy - board.speed) * flex * Math.min(1, dt * 22);
    }
    if (bucket && Math.hypot(bucket.x - x, bucket.y - y) < 55)
      bucket.w += (vx - bucket.vx) * Math.min(dt * 10, 1) / bucket.length;
  }
  function bathPlayDown(p, id, probe, visibleOnly) {
    if (!p || bathPlay.pick || (typeof bathGuestAt === 'function' && bathGuestAt(p.x, p.y))) return false;
    var pad = visibleOnly ? 12 : Math.max(22, 22 / Math.max(0.1, typeof worldScale === 'number' ? worldScale : 1));
    var key = '', arm = 0, t = bathPlay.bucket, best = Infinity;
    if (t) {
      var body = Math.hypot(p.x - t.x, p.y - t.y);
      var cord = Math.hypot(p.x - t.x - 38, p.y - t.y - bathPlayClamp(p.y - t.y, 10, 47 + t.tug));
      if (body < Math.max(31, pad) || cord < Math.max(15, pad)) { key = 'bucket'; best = Math.min(body, cord); }
    }
    if (bathPlay.raft) {
      var q = bathRaftNearest(bathPlay.raft, p.x, p.y);
      var r = Math.hypot(p.x - q.x, p.y - q.y);
      if (r < pad && r < best) { key = 'raft'; best = r; arm = q.arm; }
    }
    if (bathPlay.jets) {
      var j = bathPlay.jets, dist = Math.hypot(j.x - p.x, j.y - p.y);
      if (dist < Math.max(pad, 31) && dist < best) { key = 'jets'; best = dist; }
    }
    var board = bathPlay.board;
    if (board) {
      var u = bathPlayClamp((p.x - board.x) / BATH_PLANK, 0, 1);
      var v = Math.hypot(p.x - board.x - BATH_PLANK * u, p.y - board.y - 4 - board.q * bathBoardMode(u));
      if (v < pad && v < best) key = 'board';
    }
    if (!key || !bathPlayFixture(key)) return false;
    if (probe) return key;
    bathPlay.pick = { key: key, id: id, x: p.x, y: p.y, sx: p.x, sy: p.y, arm: arm,
      mount: bathPlay[key].mount, moved: false, movedX: false, tipped: false,
      cord: key === 'bucket' && cord < body && p.y > t.y + 10 };
    return true;
  }
  function bathPlayMove(p, id) {
    var pick = bathPlay.pick;
    if (!pick || pick.id !== id) return false;
    if (!p) return true;
    var dx = p.x - pick.sx, dy = p.y - pick.sy;
    pick.x = p.x; pick.y = p.y;
    var slop = Math.max(8, 6 / Math.max(0.1, typeof worldScale === 'number' ? worldScale : 1));
    if (Math.hypot(dx, dy) > slop) pick.moved = true;
    var key = pick.key, t = bathPlay[key];
    if (key === 'bucket' || key === 'jets') {
      var f = bathPlayFixture(key), c = bathToolBounds().curve, margin = key === 'bucket' ? 94 : 31;
      if (!f) { bathPlayCancel(); return true; }
      if (Math.abs(dx) > slop && !pick.tipped && (!pick.cord || Math.abs(dx) > Math.abs(dy) * 1.35)) pick.movedX = true;
      if (pick.movedX) f.x = bathPlayClamp(pick.mount + dx, c.x0 + margin, c.x1 - margin);
      if (key === 'bucket') {
        if (pick.movedX) t.mount = f.x;
        if (dy > (pick.cord ? slop : 15) && !pick.movedX && !pick.tipped) {
          pick.tipped = true; bathBucketStart(t, c);
        }
      } else if (pick.movedX) {
        t.mount = t.x = f.x;
      }
    }
    return true;
  }
  function bathPlayUp(p, id) {
    if (!bathPlayMove(p, id) || !bathPlay.pick) return false;
    var pick = bathPlay.pick, key = pick.key, t = bathPlay[key];
    if (key === 'bucket' && !pick.moved && !pick.tipped) bathBucketStart(t, bathToolBounds().curve);
    if (key === 'bucket' && pick.movedX) {
      var gear = bathPlayFixture(key);
      if (gear) t.mount = gear.x = bathBucketBerth(gear.x, bathToolBounds().curve);
    }
    if (key === 'board') {
      t.pressed = 0.6;
      if (t.q < 4) t.speed += 195;
    }
    if (key === 'raft') {
      if (!pick.moved) bathRaftKick(t, pick.sx, pick.sy, 0, 135);
      var f = bathPlayFixture(key);
      if (f) {
        var c = bathToolBounds().curve, margin = BATH_RAFT_ARM + BATH_RAFT_R;
        f.x = t.mount = bathPlayClamp(t.x, c.x0 + margin, c.x1 - margin);
      }
    }
    if (key === 'jets' && !pick.moved) {
      t.pulse = 0.58; t.air = 0;
      if (bathWater > 0 && t.line < t.y - 1) bathPlaySound('liquid-exit', 0.34, 1.32);
      else if (typeof bathSetNotice === 'function') bathSetNotice('Slide the jets under the water to start bubbling.');
    }
    bathPlayCancel();
    return true;
  }

  // Painted in world space on the foreground glass. Keep the waterline,
  // direction of flex, moving hinge and grip points tied to the contacts.
  function bathPlayPin(c, x, y, r) {
    c.fillStyle = BLD.outline; c.beginPath(); c.arc(x, y, r + 1.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = BLD.goldBase; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = BLD.goldPale; c.fillRect(x - r * 0.6, y - r * 0.64, r, 1.7);
  }
  function bathPlayStroke(c, color, width) { c.strokeStyle = color; c.lineWidth = width; c.stroke(); }
  function bathBoardDraw(c, t) {
    c.save(); c.translate(t.x, t.y);
    // A steel shoe, pinned behind the landing, holds a loaded brass coil.
    c.fillStyle = BLD.outline; c.fillRect(-26, 3, 45, 23); c.fillRect(6, 15, 83, 8);
    c.beginPath(); c.moveTo(12, 18); c.lineTo(83, 18); c.lineTo(20, 44); c.closePath();
    c.fillStyle = '#1e4d58'; c.fill(); bathPlayStroke(c, BLD.outline, 3);
    c.fillStyle = '#b17b46'; c.fillRect(-21, 13, 106, 6);
    c.fillStyle = '#ffe0a2'; c.fillRect(-21, 13, 106, 2);
    c.beginPath(); c.moveTo(24, 22); c.lineTo(62, 22); c.lineTo(24, 36); c.closePath();
    c.fillStyle = BLD.outline; c.fill();
    c.beginPath(); c.moveTo(29, 35);
    var start = 5 + t.q * bathBoardMode(39 / BATH_PLANK);
    for (var i = 1; i <= 7; i++) c.lineTo(39 + (i % 2 ? 10 : -10), 35 + (start - 35) * i / 7);
    bathPlayStroke(c, BLD.outline, 5); bathPlayStroke(c, '#ffd58b', 2.3);
    for (var layer = 0; layer < 2; layer++) {
      var offset = layer ? 1 : 4.5;
      c.beginPath(); c.moveTo(-23, offset);
      for (var k = 0; k <= 16; k++) c.lineTo(BATH_PLANK * k / 16, offset + t.q * bathBoardMode(k / 16));
      if (layer) {
        bathPlayStroke(c, '#db9452', 6); bathPlayStroke(c, '#ffe09a', 1.9);
      } else {
        bathPlayStroke(c, BLD.outline, 16); bathPlayStroke(c, '#804027', 11);
      }
    }
    c.fillStyle = '#593120';
    for (var knot = 0; knot < 5; knot++) {
      var hx = 17 + 22 * knot;
      c.fillRect(hx, 5.5 + t.q * bathBoardMode(hx / BATH_PLANK), 8 + 5 * (knot % 2), 1.3);
    }
    for (var j = 0; j <= 5; j++) {
      var x = BATH_PLANK - j * 6, u = x / BATH_PLANK;
      c.save(); c.translate(x, t.q * bathBoardMode(u));
      c.rotate(Math.atan(t.q * (3 * u - 1.5 * u * u) / BATH_PLANK));
      c.fillStyle = j % 2 ? '#ffe49d' : '#df5436';
      c.fillRect(-3, -0.7, 6.1, 9); c.restore();
    }
    c.fillStyle = BLD.metalDark; c.fillRect(-24, -4, 32, 16);
    c.fillStyle = BLD.metalLight; c.fillRect(-22, -4, 28, 3);
    bathPlayPin(c, -13, 5, 5); bathPlayPin(c, 4, 17, 4); bathPlayPin(c, 78, 17, 3);
    c.restore();
  }
  function bathRaftDraw(c, t) {
    c.save(); c.translate(t.x, t.y); c.rotate(t.a);
    var L = BATH_RAFT_ARM;
    c.beginPath(); c.moveTo(-L, 0); c.lineTo(L, 0);
    bathPlayStroke(c, BLD.outline, 21); bathPlayStroke(c, BLD.woodDark, 17);
    var cedar = c.createLinearGradient(0, -8, 0, 9);
    cedar.addColorStop(0, '#ffde92'); cedar.addColorStop(.28, '#e89a53');
    cedar.addColorStop(.71, '#ad5930'); cedar.addColorStop(1, '#613123');
    c.fillStyle = cedar; c.fillRect(-L, -8, 2 * L, 16);
    c.fillStyle = '#ffe6ac'; c.fillRect(-L, -7, 2 * L, 1.4);
    c.fillStyle = '#793e25'; c.fillRect(-L, .3, 2 * L, 1.3);
    c.fillStyle = BLD.woodDark;
    for (var k = 0; k < 6; k++) c.fillRect(-44 + k * 16, 1 + 1.4 * Math.sin(k * 5), 10, 1.3);
    for (var i = -1; i <= 1; i += 2) {
      c.fillStyle = BLD.woodLight; c.beginPath(); c.arc(i * L, 0, 7, 0, Math.PI * 2); c.fill();
      c.beginPath(); c.arc(i * L, 0, 3.5, -1.4, 3); bathPlayStroke(c, BLD.woodDark, 1.4);
      for (var j = -1; j <= 1; j++) {
        var x = i * (L - 17) + 4.6 * j;
        c.beginPath(); c.moveTo(x - 2, -9); c.lineTo(x + 2, 9);
        bathPlayStroke(c, BLD.outline, 6); bathPlayStroke(c, BLD.goldBase, 3.5);
        c.beginPath(); c.moveTo(x - 2, -8); c.lineTo(x - 1, -3); bathPlayStroke(c, BLD.goldPale, 2.4);
      }
    }
    c.fillStyle = '#152427'; c.fillRect(-10, -10, 20, 20);
    c.fillStyle = '#275766'; c.fillRect(-8, -9, 16, 18);
    c.fillStyle = '#74aaa7'; c.fillRect(-7, -9, 14, 3); bathPlayPin(c, 0, 1, 4.8);
    c.restore();
    var left = t.probes[0].surface, right = t.probes[1].surface;
    if (!isFinite(left) && !isFinite(right)) return;
    c.save(); c.translate(t.x, t.y); c.rotate(t.a);
    c.beginPath(); c.roundRect(-L - 9, -9, L * 2 + 18, 18, 9); c.clip();
    c.rotate(-t.a);
    var y = (isFinite(left) && isFinite(right) ? (left + right) * 0.5 : Math.min(left, right)) - t.y;
    c.globalAlpha = 0.44; c.fillStyle = '#168197'; c.fillRect(-70, y, 140, 226);
    c.globalAlpha = 0.92; c.fillStyle = BLD.waterFoam; c.fillRect(-70, y, 140, 1.9);
    c.restore();
  }
  function bathBucketDraw(c, t) {
    c.save();
    c.fillStyle = BLD.outline; c.fillRect(t.rail - 18, t.top - 15, 36, 20);
    c.fillStyle = BLD.goldBase; c.fillRect(t.rail - 15, t.top - 12, 30, 13);
    bathPlayPin(c, t.rail, t.top - 7, 7);
    c.beginPath(); c.moveTo(t.rail, t.top); c.lineTo(t.x, t.y);
    bathPlayStroke(c, BLD.outline, 8); bathPlayStroke(c, BLD.goldBase, 4);
    c.translate(t.x, t.y);
    c.save(); c.rotate(-t.a);
    c.beginPath(); c.moveTo(-23, 2); c.lineTo(-19, -29); c.lineTo(0, -46); c.lineTo(19, -29); c.lineTo(23, 2);
    bathPlayStroke(c, BLD.outline, 7); bathPlayStroke(c, BLD.metalLight, 3);
    c.rotate((t.dir || 1) * t.tilt);
    c.beginPath(); c.moveTo(-30, -20); c.lineTo(30, -20); c.lineTo(22, 24); c.lineTo(-22, 24); c.closePath();
    var wood = c.createLinearGradient(-27, 0, 27, 0);
    wood.addColorStop(0, '#815337'); wood.addColorStop(.27, '#e4964d');
    wood.addColorStop(.72, '#9e4628'); wood.addColorStop(1, '#51271e');
    c.fillStyle = wood; c.fill(); bathPlayStroke(c, BLD.outline, 5);
    c.save(); c.clip();
    for (var i = -2; i <= 2; i++) {
      c.beginPath(); c.moveTo(i * 12 - 5, -19); c.lineTo(i * 9.2 - 4, 23);
      bathPlayStroke(c, BLD.woodDark, 2.7);
      c.beginPath(); c.moveTo(i * 12 - 2, -18); c.lineTo(i * 9.2 - 2, 22);
      bathPlayStroke(c, i < 1 ? BLD.woodPale : BLD.woodLight, 1.2);
    }
    c.fillStyle = BLD.woodDark; c.globalAlpha = 0.48; c.fillRect(13, -22, 21, 50); c.restore();
    for (var band = 0; band < 2; band++) {
      var w = band ? 25 : 30, by = band ? 12 : -15;
      c.fillStyle = BLD.outline; c.fillRect(-w, by, w * 2, 9);
      c.fillStyle = '#31555c'; c.fillRect(-w + 1, by + 2, w * 2 - 2, 5);
      c.fillStyle = '#92c4c1'; c.fillRect(-w + 3, by + 2, w * 1.6, 1.7);
      for (var rivet = -1; rivet <= 1; rivet += 2) {
        c.fillStyle = '#f4b764'; c.fillRect(rivet * (w - 7) - 1, by + 4, 2.5, 2);
      }
    }
    c.beginPath(); c.ellipse(0, -21, 31, 6, 0, 0, Math.PI * 2);
    c.fillStyle = BLD.woodDeep; c.fill(); bathPlayStroke(c, BLD.outline, 4); bathPlayStroke(c, BLD.woodPale, 2);
    var amount = t.left || (typeof bathWaterCount === 'function' && !t.refill ? Math.min(BATH_PAIL, bathWaterCount()) : 0);
    if (amount) {
      c.fillStyle = BLD.waterLight; c.beginPath();
      c.ellipse(0, -20, 27, 4.3 * amount / BATH_PAIL, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = BLD.waterFoam; c.fillRect(-20, -21, 12, 1.6);
    }
    bathPlayPin(c, -23, 1, 3.8); bathPlayPin(c, 23, 1, 3.8);
    c.restore();
    // Braided pull and a bright wooden toggle distinguish the latch from the bail.
    var end = 47 + t.tug;
    c.beginPath(); c.moveTo(23, 1); c.quadraticCurveTo(39, 5, 38, end);
    bathPlayStroke(c, BLD.outline, 7); bathPlayStroke(c, BLD.goldPale, 3);
    c.beginPath(); c.arc(38, end, 10, 0, Math.PI * 2); bathPlayStroke(c, BLD.outline, 10);
    bathPlayStroke(c, '#e75030', 6);
    c.beginPath(); c.arc(38, end, 10, -2.8, -0.7); bathPlayStroke(c, '#ffcb77', 2.8);
    c.restore();
  }
  function bathJetsDraw(c, t) {
    c.save(); c.translate(t.x, t.y); c.rotate(t.a);
    if (t.power) {
      var glow = c.createRadialGradient(0, -6, 3, 0, -6, 37 + t.power * 3);
      glow.addColorStop(0, 'rgba(98,245,255,' + (.24 + .12 * t.power) + ')');
      glow.addColorStop(1, 'rgba(86,246,255,0)');
      c.fillStyle = glow; c.fillRect(-51, -55, 102, 64);
    }
    c.fillStyle = BLD.outline; c.fillRect(-30, -4, 60, 15);
    c.fillStyle = BLD.goldDark; c.fillRect(-28, -2, 56, 10);
    c.fillStyle = BLD.goldPale; c.fillRect(-26, -2, 52, 2);
    for (var k = -1; k <= 1; k++) {
      c.fillStyle = '#181a22'; c.fillRect(k * 15 - 6, -9, 12, 14);
      c.fillStyle = '#41727c'; c.fillRect(k * 15 - 4, -7, 8, 11);
      c.fillStyle = '#8bbfba'; c.fillRect(k * 15 - 3, -7, 2, 9);
      c.fillStyle = '#e2ac65'; c.fillRect(k * 15 - 6, -5, 12, 2);
      c.fillStyle = t.power ? '#d5fffd' : BLD.outline; c.fillRect(k * 15 - 4, -9, 8, 3);
    }
    bathPlayPin(c, -25, 4, 2.3); bathPlayPin(c, 25, 4, 2.3);
    c.restore();
    for (var i = 0; i < t.foam.length; i++) {
      var f = t.foam[i];
      c.beginPath(); c.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      bathPlayStroke(c, BLD.waterBase, 1.8); bathPlayStroke(c, BLD.waterFoam, 1.1);
      c.fillStyle = BLD.waterFoam; c.fillRect(f.x - 1, f.y - f.r + 1, 1.6, 1.6);
    }
  }
  function bathDuckDraw(c, t) {
    c.save(); c.translate(t.x, t.y);
    if (t.wet) {
      c.beginPath(); c.ellipse(1, 3, 27, 4, 0, 0, Math.PI * 2);
      c.fillStyle = 'rgba(13,69,85,.34)'; c.fill();
      var wave = 32 + 3 * Math.sin(t.time * 3.1);
      c.beginPath(); c.ellipse(0, 1, wave, 4, 0, 2.48, 4.02);
      c.moveTo(wave * Math.cos(-0.72), 1 + 4 * Math.sin(-0.72));
      c.ellipse(0, 1, wave, 4, 0, -0.72, 0.74);
      bathPlayStroke(c, 'rgba(203,255,251,.7)', 1.6);
    }
    c.rotate(t.a);
    // A continuous moulded silhouette from the cheek to the upturned tail.
    c.beginPath(); c.moveTo(-19, -14);
    c.bezierCurveTo(-32, -23, -24, -42, -10, -40);
    c.bezierCurveTo(3, -39, 8, -26, 1, -17);
    c.bezierCurveTo(12, -17, 15, -9, 25, -20);
    c.bezierCurveTo(30, -10, 24, 5, 10, 7);
    c.lineTo(-9, 7); c.bezierCurveTo(-23, 6, -28, -7, -19, -14); c.closePath();
    var yellow = c.createLinearGradient(0, -40, 0, 7);
    yellow.addColorStop(0, '#fff38a'); yellow.addColorStop(.34, '#ffda1c');
    yellow.addColorStop(.65, '#ffcd16'); yellow.addColorStop(1, '#f18b13');
    c.fillStyle = yellow; c.fill(); bathPlayStroke(c, BLD.outline, 3.2);
    if (t.wet) {
      c.save(); c.clip(); c.rotate(-t.a);
      c.fillStyle = 'rgba(13,110,142,.62)'; c.fillRect(-30, 0, 60, 14);
      c.fillStyle = BLD.waterFoam; c.fillRect(-30, 0, 60, 1.6); c.restore();
    }
    // Raised wing, glossy crown and a two-part orange bill.
    c.beginPath(); c.moveTo(-6, -9);
    c.bezierCurveTo(-3, -18, 9, -7, 17, -11);
    c.bezierCurveTo(13, 1, -7, 2, -6, -9);
    c.fillStyle = '#ffdf39'; c.fill(); bathPlayStroke(c, '#d37a10', 1.8);
    c.beginPath(); c.moveTo(-3, -10); c.quadraticCurveTo(0, -12, 6, -9);
    c.moveTo(-18, -34); c.quadraticCurveTo(-14, -38, -8, -36);
    bathPlayStroke(c, '#fffad0', 2.6);
    c.beginPath(); c.moveTo(-23, -25); c.quadraticCurveTo(-27, -22, -34, -24);
    c.bezierCurveTo(-36, -17, -25, -12, -19, -18); c.closePath();
    c.fillStyle = '#ff7723'; c.fill(); bathPlayStroke(c, BLD.outline, 2.5);
    c.beginPath(); c.moveTo(-32, -21); c.quadraticCurveTo(-28, -19, -23, -20);
    bathPlayStroke(c, '#a83719', 1.6);
    c.fillStyle = '#291d22'; c.beginPath(); c.arc(-15, -26, 3.6, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(-16, -27.4, 1.3, 0, Math.PI * 2); c.fill();
    c.restore();
  }
  function bathPlayDraw(c) {
    if (!c || !bathPlay) return;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    if (bathPlay.jets) bathJetsDraw(c, bathPlay.jets);
    if (bathPlay.duck) bathDuckDraw(c, bathPlay.duck);
    if (bathPlay.board) bathBoardDraw(c, bathPlay.board);
    if (bathPlay.bucket) bathBucketDraw(c, bathPlay.bucket);
    if (bathPlay.raft) bathRaftDraw(c, bathPlay.raft);
    c.restore();
  }
