  // The tool works in the frame of the face being drilled. +u points into
  // the rock, +v across it. Save the cut in this frame so neither the
  // cab nor the camera can move an existing mark.
  function drillFaceShape(d, tile, v, parked) {
    var dx = d.dirVec === 'l' ? -1 : d.dirVec === 'r' ? 1 : 0;
    var dy = d.dirVec === 'u' ? -1 : d.dirVec === 'd' ? 1 : 0;
    var x = (d.c + 0.5 - dx * 0.5) * TILE, y = (d.r + 0.5 - dy * 0.5) * TILE;
    if (v == null) {
      var pivot = cabWorldPoint(17.8, 15.2);
      // Aim at the final track position, even while straddling the rim.
      if (dy && d.toX != null) pivot.x += d.toX - player.renderX;
      // Leave room for both shoulders of the bit on a half-overhanging rig.
      var cross = (pivot.y - y) * dx - (pivot.x - x) * dy;
      v = Math.max(-8, Math.min(8, cross * (dy ? 0.74 : 0.38)));
    }
    var def = ORES[tile.type], soft = tile.type === 'dirt';
    var rock = soft || tile.type === 'stone';
    var layer = !tile.ownDebris && getLayerAt(d.r, d.c);
    var ice = layer && layer.requiresHeat, hot = layer && layer.dangerous;
    var pal = tile.palette || rock && materialPalette(tile.type, cacheLayerName(layer, tile.type));
    var level = upgrades.drillLevel || 1, model = drillModel(level);
    var s = {
      drill:d, x:x, y:y, dx:dx, dy:dy, axis:v, v:v, age:0, progress:0, bite:0,
      parked:parked, moon:!!tile.ownDebris, level:level, model:model, radius:model.radius,
      mouth:tile.ownDebris ? '#171a28' : ice ? '#122e43' : hot ? '#36130e' : '#30241b',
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
    s.faces = b && b.faces;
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

  // Measure both bearings from the nose of the rig. The shortest path
  // between an overhead cut and a tucked wheel can go through the cab.
  function drillSwingDelta(from, to, dir) {
    var a = Math.atan2(Math.sin(from), dir * Math.cos(from));
    var b = Math.atan2(Math.sin(to), dir * Math.cos(to));
    return dir * (b - a);
  }

  // Start under the pivot, then steer towards the centre of the tunnel.
  // This path is a function of work on *this face*, including on reload.
  function drillLane(axis, progress) {
    return axis * (1 - 0.92 * mtnEase(0.22, 0.88, progress));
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
    if (d.wide) turn = Math.min(turn, mtnEase(0, 1, d.align));
    var seated = mtnEase(0.38, 0.98, turn);
    // The jaw has a short hammer stroke. The precision heads trade
    // that impulse for an almost constant feed under load.
    var model = s.model, jaw = s.level === 4 && s.hard;
    var load = jaw ? mtnEase(0.28, 0.61, t) : mtnEase(0.08, 0.84, t);
    var stroke = load - (tile.hp > 1 ? mtnEase(jaw ? 0.67 : 0.84, 1, t) : 0);
    var pressure = seated * (0.4 + 0.6 * stroke);
    var tooth = Math.sin(a.coneSpin * 3) * 0.14 + Math.sin(a.coneSpin * 5) * (s.level === 1 ? 0.09 : 0.035);
    var motion = combatReduceMotion ? 0 : model.load;
    var recoil = (pressure * (s.soft ? 0.72 : 1) + tooth * seated) * motion;
    if (s.soil) recoil *= 0.44;
    a.shift = s.dx ? -1.1 * recoil : -0.2 * recoil;
    a.pitch = (s.dy ? -s.dy * 0.056 : -0.07) * recoil;
    a.dip = s.dy ? -s.dy * 0.75 * recoil : 0.22 * recoil;
    // A shallow first bite, a long working stroke and a final push through
    // the web. The telescoping sleeve takes up the difference in reach from
    // the forward clevis to a floor, short sidewall or high ceiling.
    var entry = s.dx ? 0.45 : 2.7 - s.radius;
    var push = 0.43 * p + 0.57 * mtnEase(s.soft ? 0.20 : 0.09, 0.98, p);
    var feed = entry + ((s.soil ? 16.6 : 18.4) - entry) * push;
    var beat = (stroke - 0.4) * (jaw ? 2.1 : 1.18) + tooth;
    s.feed = feed + (s.soil ? 0.2 * tooth : beat) * motion;
    if (d.reseating && s.mark) {
      // Earlier saves have a much shorter ram. Ease into the longer
      // travel instead of skipping straight over the remaining rock.
      s.shortfall = Math.max(0, s.feed - s.mark.feed - 1.5);
      s.resumeAt = p;
      s.feed = s.mark.feed;
    } else if (s.shortfall) {
      s.feed -= s.shortfall * (1 - mtnEase(s.resumeAt, 1, p));
    }
    s.v = drillLane(s.axis, p);
    var pivot = cabWorldPoint(17.8, 15.2);
    var tx = s.x + s.dx * s.feed - s.dy * s.v - pivot.x;
    var ty = s.y + s.dy * s.feed + s.dx * s.v - pivot.y;
    // Aim with the moving carriage, then lock to the world-space mark.
    // This keeps the teeth clear of the window during an offset approach.
    var aimX = tx;
    if (d.wide && d.align < 1) aimX += (player.renderX - d.toX) * (1 - mtnEase(0.48, 1, d.align));
    var angle = Math.atan2(ty, aimX);
    var delta = drillSwingDelta(s.startAngle, angle, player.dir);
    // Fold against the nose while passing the lamp. Pay out the piston
    // only once it points towards the face, including a quick reversal.
    var fold = mtnEase(0.65, 1.95, Math.abs(delta));
    var extend = turn + fold * (mtnEase(0.43, 1, turn) - turn);
    if (d.wide) extend = Math.min(extend, mtnEase(0.40, 1, d.align));
    var folded = s.startReach + (Math.min(s.startReach, 4.3) - s.startReach) * fold * mtnEase(0, 0.4, turn);
    a.angle = s.startAngle + delta * turn;
    a.extension = s.startExt + (1 - s.startExt) * extend;
    a.reach = folded + (Math.hypot(aimX, ty) - folded) * extend;
    a.targetAngle = angle; a.targetExtension = 1;
    // The face cannot spark ahead of a long swing, especially overhead.
    var miss = Math.hypot(tx - a.reach * Math.cos(a.angle), ty - a.reach * Math.sin(a.angle));
    s.bite = seated * (1 - mtnEase(0.4, 2.6, miss));
    recordDrillBore(s, tile, p);
    if (s.bite > 0.7 && !tile.ownDebris && !d.reseating) throwCuttings(s, dt, tile.hp < s.hp);
    s.hp = tile.hp;
    return model.spin - pressure * model.load * (s.soft ? 1.6 : jaw ? 6.2 : 4.8);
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
    var bounce = (combatReduceMotion ? 0 : s.model.load) * pop * (1 - relax);
    if (s.soil) bounce *= 0.25;
    a.pitch = s.pitch * (1 - pop) + (s.dy || 1) * 0.059 * bounce;
    a.shift = s.shift * (1 - pop) + (s.dx ? 1.05 : 0.15) * bounce;
    a.dip = s.dip * (1 - pop) + 0.77 * s.dy * bounce;
    var home = mtnEase(0.04, 0.85, t);
    a.angle = s.lastAngle + drillAngleDelta(s.lastAngle, Math.atan2(s.dy, s.dx)) * home;
    a.extension = 1 - 0.62 * home;
    var ready = s.dx ? 3.8 : (s.dy > 0 ? 10.8 : 15.2) - s.radius * 0.88;
    if (s.soil) {
      // Hold the angle of the furrow. The carriage takes up the stroke
      // as the tracks advance, keeping the wheel on the rolling bank.
      a.angle = s.lastAngle + drillAngleDelta(s.lastAngle, a.angle) * 0.35;
      a.extension = 1 - 0.18 * home;
      ready += s.dx ? 0.8 : 1.5;
    }
    // Recover the longer stroke in proportion to actual travel. Retracting
    // it early would drag the teeth backwards through a newly opened gap.
    var advance = mtnEase(0, 1, t);
    a.reach = s.lastReach + (ready - s.lastReach) * advance + 2.15 * bounce;
    var pivot = cabWorldPoint(17.8, 15.2);
    var x = pivot.x + Math.cos(a.angle) * a.reach - s.x;
    var y = pivot.y + Math.sin(a.angle) * a.reach - s.y;
    s.frontU = x * s.dx + y * s.dy;
    s.frontV = y * s.dx - x * s.dy;
    if (s.soil && s.frontU < TILE - 3 && !s.moon && !combatReduceMotion) throwCuttings(s, dt, false);
    return s.model.spin * (s.soil ? 1 : 1.12 - (0.13 + 0.33 * s.model.load) * home);
  }

  function spinDrill(speed, dt) {
    var a = drillAnim, old = a.omega;
    a.omega += (speed - old) * (1 - Math.exp(-(speed ? 35 : 13) * dt));
    if (a.omega < 0.02) a.omega = 0;
    a.coneSpin = (a.coneSpin + (a.omega + old) * 0.5 * dt) % (Math.PI * 200);
  }
