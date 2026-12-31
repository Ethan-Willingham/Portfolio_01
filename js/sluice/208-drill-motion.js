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
      // Keep the cut centred, with a ledge on each side for the
      // treads. The swivel takes up the offset from the cab to the bore.
      var cross = (pivot.y - y) * dx - (pivot.x - x) * dy;
      v = Math.max(-1, Math.min(1, cross * (dy ? 0.11 : 0.18)));
    }
    var def = ORES[tile.type], soft = tile.type === 'dirt';
    var rock = soft || tile.type === 'stone';
    var layer = !tile.ownDebris && getLayerAt(d.r, d.c);
    var ice = layer && layer.requiresHeat, hot = layer && layer.dangerous;
    var pal = tile.palette || rock && materialPalette(tile.type, cacheLayerName(layer, tile.type));
    // Ore veins break out of their host rock. Use the mineral colour
    // only where a fresh facet or an ejected chip catches the light.
    var host = pal || materialPalette('stone', cacheLayerName(layer, 'stone'));
    var level = upgrades.drillLevel || 1, model = drillModel(level);
    var s = {
      drill:d, x:x, y:y, dx:dx, dy:dy, axis:v, v:v, age:0, progress:0, bite:0,
      parked:parked, moon:!!tile.ownDebris, level:level, model:model, radius:model.radius,
      mouth:tile.ownDebris ? '#171a28' : ice ? '#122e43' : hot ? '#36130e' : '#30241b',
      soft:soft, shiny:!!tile.shiny, hard:!soft && tile.type !== 'coal' && tile.type !== 'methaneice',
      mid:host.mid, lip:host.top || host.hi, dark:host.bot, ore:!rock,
      edge:rock ? pal.warm || pal.hi : mineShade(def.color, .32),
      nextChip:0, serial:0, hp:tile.hp, released:0, texture:false
    };
    makeCutFaults(s);
    return s;
  }

  function newDrillStroke(d, tile) {
    var b = tile.bore, previous = b && b.faces[d.dirVec];
    // Earlier, narrower heads could leave a notch off to one side.
    // Centre the new rim just enough to clear the next column of rock.
    var room = TILE * 0.5 - drillToothRadius(upgrades.drillLevel) - 0.4;
    var axis = previous && Math.max(-room, Math.min(room, previous.v));
    var s = drillFaceShape(d, tile, axis, false);
    s.startAngle = drillAnim.angle; s.startReach = drillAnim.reach; s.startExt = drillAnim.extension;
    // Work done on another side weakens this block, but a fresh entrance
    // still starts at its own surface. A repeat cut uses the original axis.
    s.otherWork = b ? Math.max(0, b.progress - (previous ? previous.progress : 0)) : 0;
    s.mark = previous;
    s.faces = b && b.faces;
    s.lastShed = previous ? previous.progress : 0;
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
  // between an overhead cut and a folded drill can go through the cab.
  function drillSwingDelta(from, to, dir) {
    var a = Math.atan2(Math.sin(from), dir * Math.cos(from));
    var b = Math.atan2(Math.sin(to), dir * Math.cos(to));
    return dir * (b - a);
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
    // The tungsten drum has a short hammer stroke. The precision heads trade
    // that impulse for an almost constant feed under load.
    var model = s.model, jaw = s.level === DRUM_TIER && s.hard;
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
    // The pilot starts at the surface. The rigid shield can already
    // overlap a wall, so open that contact patch as the drum spins up.
    var pivot = cabWorldPoint(17.8, 15.2);
    var gap = (s.x - pivot.x) * s.dx + (s.y - pivot.y) * s.dy;
    if (s.entry == null) s.entry = model.auger ? 0.55 : Math.max(0.55, Math.min(21, DRILL_STANDOFF - gap));
    var push = model.auger ? 0.43 * p + 0.57 * mtnEase(s.soft ? 0.20 : 0.09, 0.98, p)
      : 0.64 * p + 0.36 * mtnEase(0.06, 0.99, p);
    var end = model.auger ? (s.soil ? 18.5 : 20.5) + s.radius : (s.soil ? 29 : 28.6);
    var feed = s.entry + (end - s.entry) * push - s.radius;
    var beat = (stroke - 0.4) * (jaw ? 2.1 : 1.18) + tooth;
    s.feed = Math.max(0.15 - s.radius, feed + (s.soil ? 0.2 * tooth : beat) * motion);
    if (d.reseating && s.mark) {
      // Drive the face back to the old depth, even if the player
      // fitted a wider head or saved this cut with the rotary cutter.
      var oldRadius = s.mark.radius || (s.soil ? 6.3 : 6.4);
      var seat = (s.mark.feed + oldRadius) * s.mark.bite - s.radius;
      s.feedOffset = seat - s.feed;
      s.resumeAt = p;
      s.feed = seat;
    } else if (s.feedOffset) {
      s.feed += s.feedOffset * (1 - mtnEase(s.resumeAt, 1, p));
    }
    s.v = s.axis;
    var depth = s.feed + s.radius;
    // A legacy shallow mark may sit behind the rigid head. Respect
    // its saved depth while the overlapping teeth clear the entrance.
    var overlap = model.auger ? 0 : Math.max(0, DRILL_STANDOFF - gap - depth);
    var tx = s.x + s.dx * (depth + overlap) - s.dy * s.v - pivot.x;
    var ty = s.y + s.dy * (depth + overlap) + s.dx * s.v - pivot.y;
    // Aim with the moving carriage, then lock to the world-space mark.
    // This keeps the teeth clear of the window during an offset approach.
    var aimX = tx;
    if (d.wide && d.align < 1) aimX += (player.renderX - d.toX) * (1 - mtnEase(0.48, 1, d.align));
    var angle = Math.atan2(ty, aimX);
    var delta = drillSwingDelta(s.startAngle, angle, player.dir);
    // The auger tucks in to swing past the lamp. The drum stays rigid.
    var fold = model.auger ? mtnEase(0.65, 1.95, Math.abs(delta)) : 0;
    var extend = turn + fold * (mtnEase(0.43, 1, turn) - turn);
    var folded = s.startReach + (Math.min(s.startReach, 6.5) - s.startReach) * fold * mtnEase(0, 0.4, turn);
    if (d.wide) extend = Math.min(extend, mtnEase(0.40, 1, d.align));
    a.angle = s.startAngle + delta * turn;
    a.extension = s.startExt + (1 - s.startExt) * extend;
    a.reach = folded + (Math.hypot(aimX, ty) - folded) * extend;
    a.targetAngle = angle; a.targetExtension = 1;
    // The face cannot spark ahead of a long swing, especially overhead.
    var miss = Math.hypot(tx - a.reach * Math.cos(a.angle), ty - a.reach * Math.sin(a.angle));
    s.bite = seated * (1 - mtnEase(0.4, 2.6, miss));
    recordDrillBore(s, tile, p);
    if (s.bite > .7 && !tile.ownDebris && !d.reseating) {
      throwCuttings(s, dt, tile.hp < s.hp);
      // Throw the loosened banks at the two shear points, including
      // fast cutters that cross both thresholds in a single update.
      if ((s.lastShed < .31 && p >= .31) || (s.lastShed < .68 && p >= .68)) shedDrillChips(s, false);
      s.lastShed = Math.max(s.lastShed, p);
    }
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
    // Let the chassis catch up to the working stroke. Keep the complete
    // shield in front of the tracks even when there is another wall.
    var pivot = cabWorldPoint(17.8, 15.2);
    if (s.soil) a.extension = 1 - 0.18 * home;
    var advance = mtnEase(0, 1, t);
    var ready = s.model.auger ? (s.dx ? 3.7 : s.dy > 0 ? 10.35 : 14.75) : DRILL_STANDOFF;
    a.reach = s.lastReach + (ready - s.lastReach) * advance + 2.15 * bounce;
    if (s.model.auger) {
      // Stop the point at the next face while the tracks catch up.
      var ahead = (pivot.x - s.x) * s.dx + (pivot.y - s.y) * s.dy;
      var forward = Math.max(0.1, Math.cos(a.angle) * s.dx + Math.sin(a.angle) * s.dy);
      a.reach = Math.min(a.reach, Math.max(2, (TILE - ahead - 0.4) / forward));
    }
    var x = pivot.x + Math.cos(a.angle) * a.reach - s.x;
    var y = pivot.y + Math.sin(a.angle) * a.reach - s.y;
    s.frontU = x * s.dx + y * s.dy - s.radius;
    s.frontV = y * s.dx - x * s.dy;
    if (s.soil && s.frontU + s.radius < TILE - 2 && !s.moon && !combatReduceMotion) throwCuttings(s, dt, false);
    return s.model.spin * (s.soil ? 1 : 1.12 - (0.13 + 0.33 * s.model.load) * home);
  }

  function spinDrill(speed, dt) {
    var a = drillAnim, old = a.omega;
    // Bridge the brief pause between bites. The cab is open for travel.
    if (upgrades.hullLevel >= 5) {
      a.guardHold = speed > 0 ? 0.34 : Math.max(0, (a.guardHold || 0) - dt);
      var closing = a.guardHold > 0;
      a.guardSlide = combatReduceMotion ? (closing ? 1 : 0) :
        Math.max(0, Math.min(1, (a.guardSlide || 0) + dt * (closing ? 4.4 : -2.6)));
    }
    a.omega += (speed - old) * (1 - Math.exp(-(speed ? 35 : 13) * dt));
    if (a.omega < 0.02) a.omega = 0;
    a.coneSpin = (a.coneSpin + (a.omega + old) * 0.5 * dt) % (Math.PI * 200);
  }
