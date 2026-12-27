  // The tool works in the frame of the face being drilled. +u points into
  // the rock, +v across it. Save the cut in this frame so neither the
  // cab nor the camera can move an existing mark.
  function drillFaceShape(d, tile, v, parked) {
    var dx = d.dirVec === 'l' ? -1 : d.dirVec === 'r' ? 1 : 0;
    var dy = d.dirVec === 'u' ? -1 : d.dirVec === 'd' ? 1 : 0;
    var x = (d.c + 0.5 - dx * 0.5) * TILE, y = (d.r + 0.5 - dy * 0.5) * TILE;
    if (v == null) {
      var pivot = cabWorldPoint(17.8, 15.2);
      // Leave room for both shoulders of the bit on a half-overhanging rig.
      var cross = (pivot.y - y) * dx - (pivot.x - x) * dy;
      v = Math.max(-8, Math.min(8, cross * (dy ? 0.74 : 0.38)));
    }
    var def = ORES[tile.type], soft = tile.type === 'dirt';
    var rock = soft || tile.type === 'stone';
    var pal = tile.palette || rock && materialPalette(tile.type, cacheLayerName(getLayerAt(d.r, d.c), tile.type));
    var s = {
      drill:d, x:x, y:y, dx:dx, dy:dy, v:v, age:0, progress:0, bite:0,
      parked:parked, moon:!!tile.ownDebris,
      soft:soft, shiny:!!tile.shiny, hard:!soft && tile.type !== 'coal' && tile.type !== 'methaneice',
      mid:rock ? pal.mid : def.color, edge:rock ? pal.warm || pal.hi : mineShade(def.color, 0.45),
      dark:rock ? pal.bot : mineShade(def.color, -0.56),
      nextChip:0, serial:0, hp:tile.hp, released:0, texture:false
    };
    makeCutFaults(s);
    return s;
  }

  function newDrillStroke(d, tile) {
    var b = tile.bore, previous = b && b.faces[d.dirVec];
    var s = drillFaceShape(d, tile, previous && previous.v, false);
    s.startAngle = drillAnim.angle; s.startReach = drillAnim.reach; s.startExt = drillAnim.extension;
    // Work done on another side weakens this block, but a fresh entrance
    // still starts at its own surface. A repeat cut uses the original axis.
    s.otherWork = b ? Math.max(0, b.progress - (previous ? previous.progress : 0)) : 0;
    s.mark = previous;
    return s;
  }

  // x and y are in the unmirrored cab. Share its small suspension motion
  // between the pivot, exhaust pipe and work light, never the running gear.
  function cabWorldPoint(x, y) {
    var a = drillAnim, scale = playerBodyScale(), dir = player.dir < 0 ? -1 : 1;
    var co = Math.cos(a.pitch), si = Math.sin(a.pitch);
    var u = x - PLAYER_W * 0.5, v = y - 18;
    var lx = (u * co - v * si + a.shift) * dir;
    var ly = 18 + u * si + v * co + playerFxLandOffset() + a.dip;
    var at = playerLocalToWorld(PLAYER_W * 0.5 + lx * scale.x, PLAYER_H - (PLAYER_H - ly) * scale.y);
    at.x += a.alignX;
    return at;
  }

  function drillAngleDelta(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
  }

  // Shape each piston stroke inside the existing time per hit, even on a
  // fast drill. The rock remembers cumulative HP damage across these beats.
  function drillPress(s, tile, dt) {
    var a = drillAnim, d = s.drill, hp = ORES[tile.type].hp;
    var t = Math.max(0, Math.min(1, 1 - d.timer / d.hitTime));
    s.progress = Math.min(1, (hp - tile.hp + t) / hp);
    var p = Math.max(0, s.progress - s.otherWork);
    s.rigX = player.renderX;
    s.age += dt;
    var turn = mtnEase(0, Math.min(0.105, d.hitTime * 0.54), s.age);
    var seated = mtnEase(0.38, 0.98, turn);
    var load = mtnEase(0.08, 0.84, t);
    var stroke = load - (tile.hp > 1 ? mtnEase(0.84, 1.01, t) : 0);
    var pressure = seated * (0.4 + 0.6 * stroke);
    var tooth = Math.sin(a.coneSpin * 3) * 0.15 + Math.sin(a.coneSpin * 5.1) * 0.07;
    var motion = combatReduceMotion ? 0 : 1;
    var recoil = (pressure * (s.soft ? 0.72 : 1) + tooth * seated) * motion;
    if (s.soil) recoil *= 0.56;
    a.shift = s.dx ? -1.1 * recoil : -0.2 * recoil;
    a.pitch = (s.dy ? -s.dy * 0.056 : -0.07) * recoil;
    a.dip = s.dy ? -s.dy * 0.75 * recoil : 0.22 * recoil;
    // A shallow first bite, a long working stroke and a final push through
    // the web. The telescoping sleeve takes up the difference in reach from
    // the forward clevis to a floor, short sidewall or high ceiling.
    var feed = (s.dx ? 2.6 : -3.3) + (s.dx ? 5.6 : 10.4) * (p * 0.7 + mtnEase(0.35, 1, p) * 0.3);
    s.feed = feed + (stroke - 0.4) * 1.25 + tooth * motion;
    if (s.soil) {
      var entry = s.dx ? 1.55 : -4;
      s.feed = entry + (9 - entry) * p + 0.24 * tooth * motion;
    }
    if (d.reseating && s.mark) s.feed = s.mark.feed;
    var pivot = cabWorldPoint(17.8, 15.2);
    var tx = s.x + s.dx * s.feed - s.dy * s.v - pivot.x;
    var ty = s.y + s.dy * s.feed + s.dx * s.v - pivot.y;
    var angle = Math.atan2(ty, tx);
    var delta = drillAngleDelta(s.startAngle, angle);
    // For overhead work swing out past the lamp, never through the boiler.
    // Unwrap against the previous target so an off-axis stroke cannot
    // change its mind halfway through the turn as the suspension moves.
    if (s.turnDelta != null) delta = s.turnDelta + drillAngleDelta(s.turnDelta, delta);
    else if (s.dy < 0 && Math.abs(delta) > 2.55 && delta * player.dir > 0) delta -= player.dir * Math.PI * 2;
    s.turnDelta = delta;
    a.angle = s.startAngle + delta * turn;
    a.extension = s.startExt + (1 - s.startExt) * turn;
    a.reach = s.startReach + (Math.hypot(tx, ty) - s.startReach) * turn;
    a.targetAngle = angle; a.targetExtension = 1;
    // The face cannot spark ahead of a long swing, especially overhead.
    var miss = Math.hypot(tx - a.reach * Math.cos(a.angle), ty - a.reach * Math.sin(a.angle));
    s.bite = seated * (1 - mtnEase(0.4, 2.6, miss));
    recordDrillBore(s, tile, p);
    if (s.bite > 0.7 && !tile.ownDebris && !d.reseating) throwCuttings(s, dt, tile.hp < s.hp);
    s.hp = tile.hp;
    return 17.8 + Math.min(4, upgrades.drillLevel - 1) - pressure * (s.soft ? 2.4 : 5.5);
  }

  function drillFollowThrough(s, dt) {
    var a = drillAnim;
    if (!s.released) {
      s.lastReach = a.reach; s.lastAngle = a.angle;
      s.pitch = a.pitch; s.shift = a.shift; s.dip = a.dip;
    }
    s.released += dt;
    // A vertical break may snap the collider to the middle of a shaft.
    // Let the running gear cover that last fraction of a tile in the
    // pause and the first few frames of travel, before it enters the gap.
    var dx = s.rigX - player.renderX;
    if (s.dy && !combatReduceMotion && Math.abs(dx) <= TILE / 2) {
      a.alignX = dx * (1 - mtnEase(0, 0.095, s.released));
    }
    // The break pause lets the stored load spring forward before the
    // tracks advance. Strip extension as the track bed catches up.
    var t = 1 - player.drillGlideT / player.drillGlideDur;
    var pop = mtnEase(0, 0.06, s.released), relax = mtnEase(0.06, 0.65, t);
    var bounce = (combatReduceMotion ? 0 : 1) * pop * (1 - relax);
    if (s.soil) bounce *= 0.25;
    a.pitch = s.pitch * (1 - pop) + (s.dy || 1) * 0.059 * bounce;
    a.shift = s.shift * (1 - pop) + (s.dx ? 1.05 : 0.15) * bounce;
    a.dip = s.dip * (1 - pop) + 0.77 * s.dy * bounce;
    var home = mtnEase(0.04, 0.85, t);
    a.angle = s.lastAngle + drillAngleDelta(s.lastAngle, Math.atan2(s.dy, s.dx)) * home;
    a.extension = 1 - 0.62 * home;
    var ready = s.dx ? 6.5 : s.dy > 0 ? 7.4 : 11;
    a.reach = s.lastReach + (ready - s.lastReach) * home + 2.9 * bounce;
    if (s.soil) {
      // Stay in the furrow as the tracks take up the ram. The soil rolls
      // back from the hub in world space, including off-centre entrances.
      a.angle = s.lastAngle + drillAngleDelta(s.lastAngle, a.angle) * 0.35;
      a.extension = 1 - 0.18 * home;
      var pivot = cabWorldPoint(17.8, 15.2);
      var x = pivot.x + Math.cos(a.angle) * a.reach - s.x;
      var y = pivot.y + Math.sin(a.angle) * a.reach - s.y;
      s.frontU = x * s.dx + y * s.dy;
      s.frontV = y * s.dx - x * s.dy;
      if (s.frontU < TILE - 3 && !s.moon && !combatReduceMotion) throwCuttings(s, dt, false);
      return 17.8 + Math.min(4, upgrades.drillLevel - 1);
    }
    return 20 - 8 * home;
  }

  function spinDrill(speed, dt) {
    var a = drillAnim, old = a.omega;
    a.omega += (speed - old) * (1 - Math.exp(-(speed ? 35 : 13) * dt));
    if (a.omega < 0.02) a.omega = 0;
    a.coneSpin = (a.coneSpin + (a.omega + old) * 0.5 * dt) % (Math.PI * 200);
  }
