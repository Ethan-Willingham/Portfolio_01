  /* ---- Bank a live charge off a passing guest ---- */
  var bombPatchWeights = new Float64Array(0);

  // The normal points out of the guest. Resolve overlap by moving only the
  // charge, with the same circle / cut-rock test as the rocky visitors.
  // A pinned charge cannot push its way through a ledge or a thin rib.
  function bombGuestBounce(b, guest, h, nx, ny, depth, guestSpeed, invGuest) {
    var gap = b.rad - depth;
    if (Math.abs(gap) > .001) {
      var side = gap < 0 ? 1 : -1;
      if (bombTrace(b.x, b.y, side * nx, side * ny, Math.abs(gap)) < Math.abs(gap)) return 0;
    }
    var shift = Math.min(depth + .01, 820 * h);
    var x = b.x + nx * shift, y = b.y + ny * shift;
    if (skySlimeTerrainBlocked({r:b.rad}, x, y)) return 0;
    b.x = x; b.y = y;

    // Only the incoming normal velocity can supply a rebound. Continuous
    // contact carries the load without repeatedly launching a resting fuse.
    var normal = b.vx * nx + b.vy * ny, closing = guestSpeed - normal;
    var fresh = !(b.guestHold > 0) && closing > 38;
    b.guestHold = .045;
    if (closing <= 0 || normal >= 520) return 0;
    var mass = b.size === 'large' ? .135 : .066;
    var rebound = fresh ? Math.min(380, closing) * (guest.surfaceSlime ? .92 : .88) : 0;
    var impulse = Math.min((closing + rebound) / (1 / mass + invGuest), (520 - normal) * mass, 104);
    b.vx += nx * impulse / mass; b.vy += ny * impulse / mass;
    if (fresh) {
      b.resting = false;
      if (guest.surfaceSlime) {
        if (closing > 100) { surfaceSlimeDetach(guest, .45); guest._plyMs = performance.now(); }
        jelloSfxWobble(Math.min(1, closing / 320));
      } else {
        guest.settled = false;
        skySlimePlayContact(guest);
        skySlimeImpact(guest, -nx, -ny, closing);
      }
    }
    return impulse;
  }

  function bombResidentContact(b, h) {
    if (b.preview || b.boomNow || bathMode) return;
    if (b.guestHold > 0) b.guestHold -= h;
    if (ENABLE_JELLO) for (var i = 0; i < jelloBodies.length; i++) {
      var g = jelloBodies[i];
      if (!g.surfaceSlime || g.frozen || g._carried || b.x + b.rad < g.bboxL ||
          b.x - b.rad > g.bboxR || b.y + b.rad < g.bboxT || b.y - b.rad > g.bboxB) continue;
      bombGelContact(b, h, g);
    }
    for (var j = 0; j < skySlimes.length; j++) {
      var s = skySlimes[j], dx = b.x - s.x, dy = b.y - s.y, reach = b.rad + s.r;
      if (dx * dx + dy * dy >= reach * reach) continue;
      var d = Math.hypot(dx, dy), nx = d > .001 ? dx / d : 0, ny = d > .001 ? dy / d : -1;
      var mass = SKY_SLIME_MASS * s.r * s.r / 625;
      var impulse = bombGuestBounce(b, s, h, nx, ny, reach - d, s.vx * nx + s.vy * ny, 1 / mass);
      if (!(impulse > 0)) continue;
      s.vx -= nx * impulse / mass; s.vy -= ny * impulse / mass;
    }
  }

  function bombGelContact(b, h, g) {
    var q = jelloNearestOnRing(g, b.x, b.y);
    var dx = b.x - q.x, dy = b.y - q.y, d = Math.hypot(dx, dy);
    var inside = jelloPointInRing(g, b.x, b.y);
    if (!inside && d >= b.rad) return;
    var sign = inside ? -1 : 1;
    var nx = sign * dx, ny = sign * dy;
    if (d <= .001) { nx = b.x - g.cx; ny = b.y - g.cy; }
    var length = Math.hypot(nx, ny) || 1;
    nx /= length; ny /= length;
    // Read the moving patch from the live Verlet history. The same weights
    // define the effective mass and share out the opposite momentum.
    if (bombPatchWeights.length < g.n) bombPatchWeights = new Float64Array(g.n);
    var reach = b.rad + 15, sum = 0, sum2 = 0, motion = 0;
    var step = JELLO_H * jelloImpulseScale() / Math.max(.02, JELLO_TIMESCALE);
    for (var k = 0; k < g.n; k++) {
      var w = Math.max(0, 1 - Math.hypot(g.px[k] - q.x, g.py[k] - q.y) / reach);
      bombPatchWeights[k] = w; sum += w; sum2 += w * w;
      motion += w * ((g.px[k] - g.ox[k]) * nx + (g.py[k] - g.oy[k]) * ny);
    }
    if (!(sum > 0)) return;
    var speed = motion / (step * sum);
    var invGel = sum2 / (sum * sum * SOFT_CONTACT_POINT_MASS);
    var impulse = bombGuestBounce(b, g, h, nx, ny, b.rad - sign * d, speed, invGel);
    if (!(impulse > 0)) return;
    for (k = 0; k < g.n; k++) {
      var kick = impulse * step * bombPatchWeights[k] / (SOFT_CONTACT_POINT_MASS * sum);
      g.ox[k] += nx * kick; g.oy[k] += ny * kick;
    }
    g.sleeping = false; g.sleepFrames = 0;
  }
