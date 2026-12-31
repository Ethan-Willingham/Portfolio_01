  /* ---- Shared rig contact silhouette ---- */
  // Scale the miner about the track contact. The tile movement box and
  // cutter dimensions stay in world units so the same tunnels still fit.
  var RIG_BODY_SCALE = 1.16;

  // Follow the painted cupola into the sloping shoulders. Keep a small
  // inset for the armour shake and a clear escape over each roller. The
  // last two points are the pressure and shear contacts of the belt.
  var RIG_HULL_LOCAL = [
    7.46, 8.85, 8.4, 8.07, 9.4, 7.31, 10.6, 6.65, 12.25, 6.04,
    13.48, 5.76, 14.4, 6.06, 14.81, 6.79, 15.19, 7.74, 15.46, 8.81,
    18.21, 24.15, 3.79, 24.15
  ];
  var rigHullCache = { n: RIG_HULL_LOCAL.length / 2, x: new Float64Array(12), y: new Float64Array(12),
    nx: new Float64Array(12), ny: new Float64Array(12) };
  var rigHullResult = { distance: 0, x: 0, y: 0, nx: 0, ny: 0 };

  function rigContactHull(x, y) {
    if (x === undefined) x = player.x;
    if (y === undefined) y = player.y;
    var scale = playerBodyScale(), sx = scale.x, sy = scale.y;
    var tilt = player.bodyTiltRender || 0, dip = playerFxLandOffset(), dir = player.dir < 0 ? -1 : 1;
    return rigPoseHull(rigHullCache, x, y, dir, tilt, sx, sy, dip);
  }

  function rigPoseHull(h, x, y, dir, tilt, sx, sy, dip) {
    if (h.ox === x && h.oy === y && h.sx === sx && h.sy === sy && h.tilt === tilt && h.dip === dip && h.dir === dir) return h;
    h.ox = x; h.oy = y; h.sx = sx; h.sy = sy; h.tilt = tilt; h.dip = dip; h.dir = dir;
    var co = Math.cos(tilt), si = Math.sin(tilt), cx = PLAYER_W * 0.5, cy = PLAYER_H * 0.56;
    h.l = h.t = Infinity; h.r = h.b = -Infinity;
    for (var i = 0; i < h.n; i++) {
      var lx = RIG_HULL_LOCAL[i * 2], ly = RIG_HULL_LOCAL[i * 2 + 1];
      // Suspension moves the cab alone; the lower track points stay planted.
      if (ly < 18) ly += dip;
      lx = cx + (lx - cx) * dir * sx;
      ly = PLAYER_H + (ly - PLAYER_H) * sy;
      var dx = lx - cx, dy = ly - cy;
      h.x[i] = x + cx + dx * co - dy * si;
      h.y[i] = y + cy + dx * si + dy * co;
      h.l = Math.min(h.l, h.x[i]); h.r = Math.max(h.r, h.x[i]);
      h.t = Math.min(h.t, h.y[i]); h.b = Math.max(h.b, h.y[i]);
    }
    for (i = 0; i < h.n; i++) {
      var j = (i + 1) % h.n, ex = h.x[j] - h.x[i], ey = h.y[j] - h.y[i], len = Math.hypot(ex, ey);
      h.nx[i] = ey / len * dir; h.ny[i] = -ex / len * dir;
    }
    return h;
  }

  // Signed nearest distance handles rounded particle contacts at the crown
  // and corners. The reusable result must be consumed before another query.
  function rigHullQuery(h, x, y) {
    var best = Infinity, inside = true, q = rigHullResult;
    for (var i = 0; i < h.n; i++) {
      var j = (i + 1) % h.n, ex = h.x[j] - h.x[i], ey = h.y[j] - h.y[i];
      var dx = x - h.x[i], dy = y - h.y[i];
      if (dx * h.nx[i] + dy * h.ny[i] > 0) inside = false;
      var u = Math.max(0, Math.min(1, (dx * ex + dy * ey) / (ex * ex + ey * ey)));
      var px = h.x[i] + ex * u, py = h.y[i] + ey * u;
      var d2 = (x - px) * (x - px) + (y - py) * (y - py);
      if (d2 < best) { best = d2; q.x = px; q.y = py; q.nx = h.nx[i]; q.ny = h.ny[i]; }
    }
    var dist = Math.sqrt(best);
    q.distance = inside ? -dist : dist;
    if (!inside && dist > 0.000001) { q.nx = (x - q.x) / dist; q.ny = (y - q.y) / dist; }
    return q;
  }

  function rigHullContains(h, x, y, radius) {
    radius = radius || 0;
    if (x < h.l - radius || x > h.r + radius || y < h.t - radius || y > h.b + radius) return false;
    return rigHullQuery(h, x, y).distance <= radius;
  }

  // Keep a separate outline for intermediate fluid steps. Rendering,
  // weather and slimes always see the current solved pose. Measure the
  // sweep between solver visits, including frames shorter than one step.
  var rigFluidStep = null;
  var rigMotion = {
    owner:null, dt:0, oldX:0, oldY:0, oldTilt:0, oldDip:0, oldSx:1, oldSy:1,
    dx:0, dy:0, turn:0, vx:0, vy:0, omega:0, current:null,
    pose:{ n:12, x:new Float64Array(12), y:new Float64Array(12),
      nx:new Float64Array(12), ny:new Float64Array(12) },
    sample:function (fraction) {
      var h = this.current, left = 1 - fraction;
      return rigPoseHull(this.pose, h.ox - this.dx * left, h.oy - this.dy * left,
        h.dir, h.tilt - this.turn * left, h.sx + (this.oldSx - h.sx) * left,
        h.sy + (this.oldSy - h.sy) * left, h.dip + (this.oldDip - h.dip) * left);
    }
  };
  function rigMotionCommit() {
    var m = rigMotion, h = m.current;
    if (h) {
      m.oldX = h.ox; m.oldY = h.oy; m.oldTilt = h.tilt;
      m.oldDip = h.dip; m.oldSx = h.sx; m.oldSy = h.sy;
    }
    m.dt = 0;
  }
  function rigMotionCapture(dt) {
    var m = rigMotion, h = m.current = rigContactHull();
    m.dt += dt || 0;
    var dx = h.ox - m.oldX, dy = h.oy - m.oldY;
    // Never sweep through a scene change, a teleport or a stale idle gap.
    if (m.owner !== player || m.world !== world || m.bath !== bathMode || !(m.dt > 0) ||
        m.dt > .16 || Math.hypot(dx, dy) > Math.min(4 * TILE, 8 + 1120 * m.dt)) {
      m.owner = player; m.world = world; m.bath = bathMode;
      rigMotionCommit();
      dx = dy = 0;
    }
    m.dx = dx; m.dy = dy; m.turn = h.tilt - m.oldTilt;
    var rate = 1 / Math.max(.001, m.dt);
    m.vx = Math.max(-600, Math.min(600, dx * rate));
    m.vy = Math.max(-680, Math.min(1080, dy * rate));
    m.omega = Math.max(-10, Math.min(10, m.turn * rate));
  }

  function rigLiquidHull() { return rigFluidStep || rigContactHull(); }
