  /* ---- A pressure wave crossing a guest ----
     A resident's near side folds in first. The pulse crosses the moving
     lattice and leaves its springs to carry the recoil. Keep the hit marks
     on this wave, so another charge can catch the guest in mid-flight. */
  function bombSlimePulse(ex, prevT) {
    if (bathMode || prevT >= ex.travel || (!jelloBodies.length && !skySlimes.length)) return;
    var front = ex.reach * Math.min(1, ex.t / ex.travel);
    var hits = ex.slimeHits || (ex.slimeHits = new WeakMap());
    if (ENABLE_JELLO) for (var i = 0; i < jelloBodies.length; i++) {
      var b = jelloBodies[i];
      if (b._carried || b.bboxL > ex.cx + front || b.bboxR < ex.cx - front ||
          b.bboxT > ex.cy + front || b.bboxB < ex.cy - front) continue;
      bombGelPressure(ex, front, hits, b);
    }
    for (var j = 0; j < skySlimes.length; j++) {
      var s = skySlimes[j];
      if (hits.has(s)) continue;
      var dx = s.x - ex.cx, dy = s.y - ex.cy, d = Math.hypot(dx, dy);
      var edge = Math.max(0, d - s.r);
      if (edge > front || edge >= bombWaveLimit(ex, dx, dy)) continue;
      hits.set(s, true);
      // Cross section grows with radius, mass with its square. Catch the
      // lower flank of a sideways hit and impart a little forward roll.
      var nx = d > 1 ? dx / d : 0, ny = d > 1 ? dy / d : -1;
      var mass = SKY_SLIME_MASS * s.r * s.r / 625;
      var kick = (ex.large ? 660 : 440) * (s.r / 25) * (1 - edge / ex.reach) / mass;
      var lift = kick * Math.abs(nx) * 0.55;
      // Cap a chain without braking a fast incoming visitor on a glancing hit.
      var cap = Math.max(480, Math.hypot(s.vx, s.vy));
      var vx = s.vx + nx * kick, vy = s.vy + ny * kick - lift;
      var scale = cap / Math.max(cap, Math.hypot(vx, vy));
      s.vx = vx * scale; s.vy = vy * scale;
      s.spin = skySlimeClamp(s.spin + nx * lift * 0.5 / s.r, -12, 12);
      s._impactNX = nx; s._impactNY = ny;
      s.squashV = Math.min(5, s.squashV + kick * 0.015);
      s.settled = false;
      if (kick > 35) { skySlimePlayContact(s); skySlimeBlink(s); }
    }
  }

  function bombGelPressure(ex, front, hits, b) {
    var marked = hits.get(b);
    var h = JELLO_H * jelloImpulseScale();
    var shift = h / Math.max(0.02, JELLO_TIMESCALE);
    var extent = Math.hypot(b.cx - ex.cx, b.cy - ex.cy);
    var nx = extent > 2 ? (b.cx - ex.cx) / extent : 0;
    var ny = extent > 2 ? (b.cy - ex.cy) / extent : -1;
    var hit = false;
    for (var k = 0; k < b.n; k++) {
      if (marked && marked[k]) continue;
      var dx = b.px[k] - ex.cx, dy = b.py[k] - ex.cy;
      if (dx * dx + dy * dy > front * front) continue;
      var d = Math.hypot(dx, dy);
      if (d >= bombWaveLimit(ex, dx, dy)) continue;
      var fall = 1 - d / ex.reach;
      if (!marked) {
        marked = new Uint8Array(b.n);
        hits.set(b, marked);
        jelloRippleInject(b, ex.cx, ex.cy, -fall * JELLO_RIPPLE_MAX, 4);
        b.rippleCd = 0.08;
        if (fall > 0.12) {
          b._plyMs = performance.now();
          surfaceSlimeDetach(b, 0.85);
          jelloSfxWobble(fall);
        }
      }
      marked[k] = 1;
      // A broad shove plus local divergence keeps a point-blank blast
      // from stretching the gel in opposite directions. History stores
      // displacement per solver substep, not per displayed frame.
      var impulse = (ex.large ? 385 : 265) * fall * shift;
      var radial = 0.28 / Math.max(1, d);
      b.ox[k] -= (0.72 * nx + radial * dx) * impulse;
      b.oy[k] -= (0.72 * ny + radial * dy - 0.58 * Math.abs(nx)) * impulse;
      hit = true;
    }
    if (hit) {
      b.sleeping = false; b.sleepFrames = 0;
      jelloClampVelocity(b, h);
    }
  }
