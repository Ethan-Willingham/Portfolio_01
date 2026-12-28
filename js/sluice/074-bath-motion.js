  /* ---- Bath guests share the sky visitors' gravity, mass and eye spring. ---- */
  var BATH_AIR_DRAG = 0.28;

  function bathGuestLaunch(g) {
    var s = g.s, c = bathToolBounds().curve;
    var lift = Math.sqrt(2 * SKY_SLIME_GRAVITY * (g.slot ? 55 : 43));
    var p = g.person;
    var board = bathMode && p && typeof bathPlayTarget === 'function' &&
      (p.kind === 1 || p.memory.throws > 0 || p.memory.dives > 0) ? bathPlayTarget('board') : null;
    if (board) lift = 126;
    var fall = Math.max(-20, (board ? board.y : bathWaterline()) - s.r - s.y);
    var time = (lift + Math.sqrt(lift * lift + 2 * SKY_SLIME_GRAVITY * fall)) / SKY_SLIME_GRAVITY;
    // Aim once, compensating for air resistance. The water and other guest
    // can still deflect the jump, as can a grab or a jet from the hose.
    var target = board ? board.x - 33 : (c.x0 + c.x1) * 0.5 + (g.slot ? 4 : -84);
    if (bathMode && !board && p && p.memory.cannonballs && bathGuests.length === 2) {
      var friend = bathGuests[bathGuests[0] === g ? 1 : 0];
      if (friend.s.wet > 0.25 && !friend.paid && !friend.loft && !bathTool.held) {
        var side = friend.s.x < (c.x0 + c.x1) * 0.5 ? 1 : -1;
        target = friend.s.x + side * (friend.s.r + s.r + 12);
      }
    }
    s.vx = (target - s.x) * BATH_AIR_DRAG / (1 - Math.exp(-BATH_AIR_DRAG * time));
    s.vy = -lift; s.spin = s.vx / (s.r * 5);
    s._impactNX = 0; s._impactNY = -1; s.squashV = -2.5;
    s._ground = false; s.settled = false;
    g.manual = true; g.st = 'play';
  }

  function bathGuestHit(s, nx, ny, speed) {
    if (speed < 38 || s._impactT > 0) return;
    s._impactT = 0.12; s._impactNX = nx; s._impactNY = ny;
    s.squashV = Math.min(5.5, speed * 0.016);
    if (s._person) {
      bathDent(s, -nx, -ny, Math.min(6, speed / 48));
      if (s._person.kind === 3 && speed > 118) bathBrittleHit(s, -nx, -ny, speed);
    }
    if (speed > 180) skySlimeBlink(s);
    if (bathMode && speed > 100 && s.wet < 0.25)
      sfxPlay('jello-slap', { gain: Math.min(0.48, speed / 850), rate: 25 / s.r });
  }

  // Contact squashes the guest along the normal, preserving the area seen
  // by both the renderer and the water solver. The spring never adds momentum.
  function bathGuestShape(s) {
    var n = 1 + (s.squash || 0), k = 1 / n - n;
    var x = s._impactNX || 0, y = s._impactNY === undefined ? -1 : s._impactNY;
    return { xx: n + k * x * x, xy: k * x * y, yy: n + k * y * y };
  }

  function bathGuestDraw(s) {
    if (!ENABLE_JELLO) { skySlimeDrawBody(s); return; }
    var m = bathGuestShape(s);
    ctx.save(); ctx.translate(s.x, s.y);
    ctx.transform(m.xx, m.xy, m.xy, m.yy, 0, 0);
    ctx.translate(-s.x, -s.y);
    if (s._person && s._bathSkin) bathPersonBody(ctx, s, s._person, m);
    else skySlimeDrawBody(s);
    ctx.restore();
    if (s._person) return;
    if (!(s.wet > 0.04) || !isFinite(s._bathLine) || !s._bathSkin) return;
    // The guest is on the foreground canvas. Tint the submerged part
    // inside its own live outline so the belly sits below the meniscus.
    var contour = bathGuestContour(s, true);
    ctx.save(); ctx.beginPath();
    for (var i = 0; i < contour.length; i++) ctx.lineTo(contour[i].x, contour[i].y);
    ctx.closePath(); ctx.clip(); ctx.translate(s.x, s.y);
    bathGuestWash(ctx, s);
    ctx.restore();
  }

  function bathGuestWash(c, s, shape) {
    if (!(s.wet > 0.04) || !isFinite(s._bathLine)) return;
    // A loose stream passing overhead only wets a small portion of the
    // guest. Do not paint a whole submerged body from a spray sample.
    if (s.wet < 0.24 && s._bathLine < s.y) return;
    c.save();
    // Undo the area-preserving squash inside the clip so the waterline
    // stays level. Reflections cross the gel behind the raised eye.
    if (shape) c.transform(shape.yy, -shape.xy, -shape.xy, shape.xx, 0, 0);
    var r = s.r, y = s._bathLine - s.y;
    var wash = c.createLinearGradient(0, y, 0, y + 2*r);
    wash.addColorStop(0, 'rgba(146,247,252,.22)'); wash.addColorStop(1, 'rgba(10,64,98,.46)');
    c.fillStyle = wash; c.fillRect(-2*r, y, 4*r, 4*r);
    c.fillStyle = 'rgba(210,255,248,.73)'; c.fillRect(-2*r, y, 4*r, 1.25/worldScale);
    c.restore();
  }

  function bathGuestWall(s, nx, ny, depth, held) {
    if (depth <= 0) return;
    s.x += nx * depth; s.y += ny * depth;
    var speed = -(s.vx * nx + s.vy * ny);
    if (speed <= 0) return;
    var bounce = s._person && s._person.kind === 2 ? 0.22 : 0.58;
    var restitution = held || speed < 34 ? 0 : bounce * (1 - s.wet);
    var normal = speed * (1 + restitution);
    // Friction turns sliding into rolling. Disc inertia is m*r*r/2.
    var slip = -s.vx * ny + s.vy * nx - s.spin * s.r;
    var grip = skySlimeClamp(slip / 3, -normal * 0.18, normal * 0.18);
    s.vx += nx * normal + ny * grip;
    s.vy += ny * normal - nx * grip;
    s.spin += 2 * grip / s.r;
    if (ny < -0.6 && !restitution) s._ground = true;
    bathGuestHit(s, nx, ny, speed);
  }

  function bathGuestConstrain(s, b, held) {
    var c = b.curve, r = s.r;
    bathGuestWall(s, 1, 0, b.left + r - s.x, held);
    bathGuestWall(s, -1, 0, s.x - b.right + r, held);
    bathGuestWall(s, 0, 1, b.top + 28 + r - s.y, held);
    if (s.y + r < b.floor) return;
    var side = s.x < (c.x0 + c.x1) / 2 ? 1 : -1;
    var inset = side > 0 ? s.x - c.x0 : c.x1 - s.x;
    if (inset <= 0) {
      bathGuestWall(s, 0, -1, s.y + r - b.floor, held);
      return;
    }
    // Roll over the actual lip rather than jumping from the landing to
    // the lower edge of the liner when the guest's centre crosses the rim.
    if (inset < r) {
      var dy = Math.min(0, s.y - b.floor), d = Math.hypot(inset, dy);
      bathGuestWall(s, side * inset / d, dy / d, r - d, held);
    }
    var slope = bathCurveSlope(c, s.x), len = Math.hypot(1, slope);
    var depth = (s.y - c.y0 - c.depthAt(s.x)) / len + r + 3;
    bathGuestWall(s, slope / len, -1 / len, depth, held);
  }

  function bathGuestPair(a, b) {
    if (a.paid || b.paid || a.loft || b.loft || (!a.manual && !b.manual) ||
        (!a.manual && a.st !== 'wait') || (!b.manual && b.st !== 'wait')) return;
    var p = a.s, q = b.s, gap = p.r + q.r;
    if (Math.hypot(q.x - p.x, q.y - p.y) >= gap) return;
    var bounds = bathToolBounds(), invP = 1 / (p.r * p.r * (p._bathMass || 1));
    var invQ = 1 / (q.r * q.r * (q._bathMass || 1));
    var shareP = invP / (invP + invQ), shareQ = 1 - shareP;
    a.manual = b.manual = true;
    // Repeat positional correction where a moving guest pins a neighbour
    // against copper. Only closing velocities receive a collision impulse.
    for (var pass = 0; pass < 5; pass++) {
      var dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d >= gap - 0.01) break;
      var nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0;
      var dep = gap - d;
      p.x -= nx * dep * shareP; p.y -= ny * dep * shareP;
      q.x += nx * dep * shareQ; q.y += ny * dep * shareQ;
      var speed = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny;
      if (speed > 0) {
        var kick = speed * (speed < 22 ? 1 : 1.72 - 0.36 * Math.max(p.wet, q.wet));
        p.vx -= nx * kick * shareP; p.vy -= ny * kick * shareP;
        q.vx += nx * kick * shareQ; q.vy += ny * kick * shareQ;
        bathGuestHit(p, -nx, -ny, speed * shareP);
        bathGuestHit(q, nx, ny, speed * shareQ);
      }
      bathGuestConstrain(p, bounds, bathTool.held === a);
      bathGuestConstrain(q, bounds, bathTool.held === b);
    }
  }

  function bathGuestSplash(s, line, speed) {
    if (!bathMode || speed < 68 || s._splashT > 0) return;
    s._splashT = 0.32;
    var impact = Math.min(speed, 440);
    // A pair of outward, rising wakes around the descending body. Impulse
    // only, so throwing a guest repeatedly cannot mint or drain liquid.
    if (typeof liquidToolImpulse === 'function') {
      for (var dir = -1; dir <= 1; dir += 2)
        liquidToolImpulse(s.x + dir * s.r, line + 5, s.r * 1.28,
          dir * impact * 0.32 + s.vx * 0.13, -impact * 0.62);
    }
    bathSplashPoof(s.x, line, impact / 310);
    sfxPlay('liquid-enter', { gain: impact / 700, rate: 25 / s.r });
    skySlimeBlink(s);
  }
