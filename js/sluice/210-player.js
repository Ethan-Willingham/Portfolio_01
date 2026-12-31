  /* ---- Drill animation (update loop + cutter spin) ---- */
  function updateDrillAnim(dt, cutTile) {
    drillAnim.alignX = 0;
    updatePlayerTracks(dt);
    updateRigLamp(dt);
    var a = drillAnim, tile = cutTile || (drilling && world[drilling.r] && world[drilling.r][drilling.c]);
    if (a.facing && a.facing !== player.dir) {
      a.angle = Math.PI - a.angle;
    }
    a.facing = player.dir;
    if (tile && !gameOver && !gameWon) {
      if (!a.stroke || a.stroke.drill !== drilling) a.stroke = newDrillStroke(drilling, tile);
      a.withdraw = 0;
      spinDrill(drillPress(a.stroke, tile, dt), dt);
      return;
    }
    if (a.stroke && player.drillGlideT > 0 && player.drillGlideDir === a.stroke.drill.dirVec && !gameOver) {
      spinDrill(drillFollowThrough(a.stroke, dt), dt);
      return;
    }
    var auger = drillModel(upgrades.drillLevel).auger;
    if (auger && a.stroke && !a.stroke.released && a.extension > 0.6) a.withdraw = 0.062;
    a.stroke = null;
    var settle = Math.exp(-dt * 24);
    a.shift *= settle; a.pitch *= settle; a.dip *= settle;
    if (Math.abs(a.pitch) < 0.00001) a.shift = a.pitch = a.dip = 0;
    if (typeof watchSwing==='function' && watchSwing(a,dt)) return;
    spinDrill(0, dt);
    var rise = player.thrusting && player.fuel > 0 ? Math.min(1, rocketIntensity) : 0;
    var roll = player.onGround ? Math.max(0, Math.min(1, (Math.abs(player.vx) - 30) / 140)) : 0;
    var dir = player.dir;
    var moon = typeof lunarActive !== 'undefined' && lunarActive;
    var local, rest, pivot, wall;
    if (auger) {
      // Park the screw clear of the ground and fold it down in a shaft.
      var x = 17.5 + 3.5 * roll, y = (3.7 - playerFxLandOffset()) * (1 - roll);
      pivot = cabWorldPoint(17.8, 15.2);
      var row = Math.floor(pivot.y / TILE), col = Math.floor((pivot.x + dir * x) / TILE);
      wall = moon ? lunarAt(col, row) : tileAt(row, col);
      if (wall) {
        x = Math.max(1, dir * ((dir > 0 ? col : col + 1) * TILE - pivot.x) - 0.9);
        y = 9.1 - playerFxLandOffset();
        roll = 0;
      }
      local = Math.atan2(y, x);
      rest = Math.hypot(x, y);
    } else {
      local = Math.atan2(-1.55 - playerFxLandOffset(), DRILL_STANDOFF);
      rest = DRILL_STANDOFF + 1.3 * roll;
    }
    local += (-Math.PI * 0.35 - local) * rise;
    a.targetAngle = dir > 0 ? local : Math.PI - local;
    a.targetExtension = 0.30 * rise + 0.55 * roll;
    var delta = drillSwingDelta(a.angle, a.targetAngle, dir);
    rest += 2.4 * rise;
    if (auger && a.withdraw > 0) {
      // Pull straight out of the socket before swinging home.
      a.withdraw = Math.max(0, a.withdraw - dt);
      rest = Math.min(rest, 5);
    } else {
      var rate = rise ? 23 : player.onGround || a.extension > .12 ? 16 : 9;
      a.angle += delta * (1 - Math.exp(-rate * dt));
      if (auger) rest -= Math.max(0, rest - 6) * mtnEase(0.45, 1.7, Math.abs(delta));
    }
    a.extension += (a.targetExtension - a.extension) * (1 - Math.exp(-dt * 19));
    a.reach += (rest - a.reach) * (1 - Math.exp(-dt * 35));
    if (Math.abs(rest - a.reach) < 0.01) a.reach = rest;

    // At the foot of a bank the cab can still be pointing downhill when
    // the parked tool reaches rock. Lift just the hinge, preserving the
    // length of the ram. A cut, a swing or a stowed auger owns its pose.
    if (dir * player.bodyTiltRender > 0 && !wall && !rise && !moon &&
        (player.onGround || playerTrackAnim.snow || playerTrackAnim.sand)) {
      pivot = pivot || cabWorldPoint(17.8, 15.2);
      var rim = auger ? 0 : drillToothRadius(upgrades.drillLevel);
      var pitch = Math.atan2(Math.sin(a.angle), dir * Math.cos(a.angle)) + dir * player.bodyTiltRender;
      var floorRow = Math.ceil((player.y + PLAYER_H - 1) / TILE);
      var room = floorRow * TILE - pivot.y - 0.5;
      if (pitch > -0.5 && pitch < 0.95 && room > 0 && a.reach * Math.sin(pitch) + rim * Math.cos(pitch) > room) {
        var nose = pivot.x + dir * (a.reach * Math.cos(pitch) - rim * Math.sin(pitch));
        if (tileAt(floorRow, Math.floor(nose / TILE))) {
          var limit = Math.asin(Math.min(1, room / Math.hypot(a.reach, rim))) - Math.atan2(rim, a.reach);
          a.angle += dir * (limit - pitch);
        }
      }
    }
  }

  // A tread can straddle two different floors. Keep the falloff centred on
  // the rig and clip each projection to the part of the floor that caught it.
  var RIG_SHADOW_RADIUS = 15; // Less than half a tile, at most two columns.
  function rigShadowFloor(c, feet, range, moon) {
    for (var r = Math.floor(feet / TILE); r * TILE < feet + range; r++) {
      if (!(moon ? lunarAt(c, r) : getTileObj(r, c))) continue;
      // The soft fringe can reach a wall beside the cab. A buried tile
      // or a ledge already above the tracks cannot catch a downward ray.
      if (r * TILE < feet - 1 || (moon ? lunarAt(c, r - 1) : tileAt(r - 1, c))) return null;
      return r;
    }
    return null;
  }

  // Use the same local window as drawSmoothVoids, including its two tiles
  // of padding. The curve cache follows mining, blasts and save changes.
  function rigShadowEdge(r, first, last) {
    if (r === SKY_ROWS) {
      if (!tileAt(r, first - 1) || !tileAt(r, last + 1))
        return buildSurfaceVoidMouthPath(first - 1, last + 1);
      return null;
    }
    var n = TERRAIN_CHUNK_TILES;
    var top = Math.floor(r / n) * n, left = Math.floor(first / n) * n;
    return buildVoidContourPath(Math.max(SKY_ROWS, top - 2), Math.min(TOTAL_ROWS - 1, top + n + 1),
      Math.max(0, left - 2), Math.min(COLS - 1, left + n + 1));
  }

  function paintRigShadow(x, y, lift, left, right, edge, moon, fade) {
    var grip = 1 - Math.max(0, lift) / (TILE * (moon ? 4 : 2));
    if (grip <= 0) return;
    var width = RIG_SHADOW_RADIUS - 7 * (1 - grip), depth = 3.8 + 1.6 * (1 - grip);
    var cave = edge && y > SKY_ROWS * TILE;
    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(left, cave ? y - 3 : y, right - left, 9);
      ctx.clip();
      if (edge) {
        // Subtract air from this strip, leaving the rounded rock shoulder.
        var solid = new Path2D(edge);
        solid.rect(left - 1, y - 4, right - left + 2, 12);
        ctx.clip(solid, 'evenodd');
      }
      // Soft occlusion extends beyond the track links. Scale the gradient
      // itself so both axes feather out, even when seen at high zoom.
      var tint = moon ? 'rgba(9,11,24,' : 'rgba(12,8,9,';
      var soft = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      soft.addColorStop(0, tint + '0.48)');
      soft.addColorStop(.48, tint + '0.34)');
      soft.addColorStop(.78, tint + '0.11)');
      soft.addColorStop(1, tint + '0)');
      ctx.globalAlpha *= fade * grip;
      ctx.fillStyle = soft;
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(width, depth);
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();

      // A narrow, darker band follows the actual lip and falls away
      // quickly on takeoff, leaving just the diffuse landing cue.
      if (lift < 12) {
        // Intersect the solid with the air outline shifted down a tread
        // thickness. This hugs uneven floors without tracing vertical walls.
        if (cave) {
          ctx.translate(0, 1.3);
          ctx.clip(edge);
          ctx.translate(0, -1.3);
        }
        ctx.globalAlpha *= 1 - Math.max(0, lift) / 12;
        ctx.translate(x, y);
        ctx.scale(11, cave ? 5 : 1.9);
        ctx.fillRect(-1, -1, 2, 2);
      }
    } finally { ctx.restore(); }
  }

  function drawRigShadow(x, feet, moon, fade) {
    var range = TILE * (moon ? 4 : 2);
    if (!moon && feet <= chimneyCapTopY()) {
      var deck = sluicePlatform();
      if (deck && feet <= deck.y && deck.y - feet < range &&
          x > deck.x - RIG_SHADOW_RADIUS && x < deck.x + deck.w + RIG_SHADOW_RADIUS)
        paintRigShadow(x, deck.y, deck.y - feet, deck.x, deck.x + deck.w, null, false, fade);
      var cap = chimneyCapCenterX(), top = chimneyCapTopY();
      if (top - feet < range && Math.abs(x - cap) < 12 + RIG_SHADOW_RADIUS)
        paintRigShadow(x, top, top - feet, cap - 12, cap + 12, null, false, fade);
      return; // The deck is 100 px below the cap, beyond shadow range.
    }
    var first = Math.floor((x - RIG_SHADOW_RADIUS) / TILE);
    var last = Math.floor((x + RIG_SHADOW_RADIUS) / TILE);
    var a = rigShadowFloor(first, feet, range, moon);
    var b = first === last ? a : rigShadowFloor(last, feet, range, moon);
    // One draw across level joins avoids a hairline at fractional zoom.
    for (var c = first; c <= last; c++) {
      var r = c === first ? a : b;
      if (r === null) continue;
      var end = a === b ? last : c;
      var edge = moon ? null : rigShadowEdge(r, c, end);
      paintRigShadow(x, r * TILE, r * TILE - feet, c * TILE, (end + 1) * TILE, edge, moon, fade);
      c = end;
    }
  }

  function drawPlayerShadow() {
    var cut = drillAnim.stroke;
    // Newly revealed ground behind a peeling bank cannot yet receive
    // the track shadow. Land it as the last fragments clear.
    var fade = cut && cut.released && cut.dy > 0 ?
      mtnEase(21, TILE, player.drillGlideTraveled) : 1;
    if (fade > 0) drawRigShadow(player.renderX + drillAnim.alignX + PLAYER_W / 2,
      player.renderY + PLAYER_H, false, fade);
  }

  // Static finishes are painted in local rig coordinates. Cache a set per
  // drawing context, letting the Outfit canvases go when the panel closes.
  var playerGradientCache = new WeakMap();
  function ensurePlayerGrads(ctx, finish) {
    var g = playerGradientCache.get(ctx);
    if (g && g.finish === finish) return g;
    g = {finish:finish};
    g.track = ctx.createLinearGradient(0, 18, 0, 25);
    g.track.addColorStop(0, '#2a2f2c');
    g.track.addColorStop(0.55, '#151817');
    g.track.addColorStop(1, '#070808');
    // A little reflected light reaches the wheels from the bed below.
    g.snow = ctx.createLinearGradient(0, 21, 0, 24.5);
    g.snow.addColorStop(0, 'rgba(164,175,186,0)');
    g.snow.addColorStop(1, 'rgba(164,175,186,0.42)');
    g.sand = ctx.createLinearGradient(0, 21, 0, 24.5);
    g.sand.addColorStop(0, 'rgba(230,213,168,0)');
    g.sand.addColorStop(1, 'rgba(230,213,168,0.29)');
    g.hull = ctx.createLinearGradient(0, 5, 0, 20);
    g.hull.addColorStop(0, finish.top);
    g.hull.addColorStop(0.42, finish.paint);
    g.hull.addColorStop(0.78, finish.shade);
    g.hull.addColorStop(1, finish.base);
    g.collar = ctx.createLinearGradient(16, 8, 21, 15);
    g.collar.addColorStop(0, finish.collar || finish.light);
    g.collar.addColorStop(1, finish.collarShade || finish.edge);
    g.cupola = ctx.createLinearGradient(0, 4, 0, 11);
    g.cupola.addColorStop(0, finish.roof || finish.top);
    g.cupola.addColorStop(1, finish.roofShade || finish.edge);
    // Upper-left light rolls around the cylinder into a cool form shadow.
    // A narrow reflected edge keeps the far side round instead of black.
    g.pipe = ctx.createLinearGradient(2.6, 0, 5.4, 0);
    g.pipe.addColorStop(0, '#59665c');
    g.pipe.addColorStop(0.18, '#929b87');
    g.pipe.addColorStop(0.42, '#626e60');
    g.pipe.addColorStop(0.78, '#29332f');
    g.pipe.addColorStop(1, '#4b5850');
    g.pod = ctx.createLinearGradient(0, -1.4, 0, 1.4);
    g.pod.addColorStop(0, '#758075');
    g.pod.addColorStop(0.52, '#303a35');
    g.pod.addColorStop(1, '#0b0f0e');
    g.glass = ctx.createRadialGradient(1, 0, 0, 1, 0, 8);
    g.glass.addColorStop(0, 'rgba(255,215,136,0.41)');
    g.glass.addColorStop(0.32, 'rgba(255,182,81,0.19)');
    g.glass.addColorStop(0.65, 'rgba(255,158,50,0.05)');
    g.glass.addColorStop(1, 'rgba(255,145,47,0)');
    playerGradientCache.set(ctx, g);
    return g;
  }

  // ----- Flight FX state (render-only) -----
  // Touchdown suspension travel + rotation smear ghosts + buffet tremble.
  // Event counters in player.fx (bumped by the flight integrator in 080) are
  // consumed here by diffing against last-seen values, the same pattern as
  // the haptics shim (057). Everything below is a draw-transform trick: no
  // physics state is written, and drawPlayerShadow never sees any of it, so
  // the ground-cast shadow stays honest.
  var _pfxTime = 0;            // render-time accumulator, seconds
  var _pfxLast = 0;            // previous performance.now() sample
  var _pfxPlayer = null;       // reset the envelope when init replaces the rig
  var _pfxLandSeen = 0;        // last-seen player.fx.landN
  var _pfxLandAge = 9;         // seconds since the touchdown settle started
  var _pfxLandDip = 0;         // hull travel in world pixels at touchdown

  // Advance the render-time clock and diff the landing counter. Called once
  // before the work lamp and rig draw; deltas come from performance.now() and clamp
  // to 50ms so a backgrounded tab cannot fast-forward the suspension recovery.
  function playerFxTick() {
    var now = performance.now();
    var dtl = (now - _pfxLast) / 1000;
    _pfxLast = now;
    if (dtl < 0) dtl = 0;
    if (dtl > 0.05) dtl = 0.05;
    _pfxTime += dtl;
    _pfxLandAge += dtl;
    var fx = player.fx;
    if (_pfxPlayer !== player) {
      _pfxPlayer = player;
      _pfxLandSeen = fx ? fx.landN : 0;
      _pfxLandAge = 1;
      _pfxLandDip = 0;
    }
    if (fx && fx.landN !== _pfxLandSeen) {
      _pfxLandSeen = fx.landN;
      // Only the sprung hull moves. Maximum travel is 1.35 world pixels;
      // the tracks keep their silhouette and gel supplies its own suspension.
      var k = Math.max(0, Math.min(1, ((fx.landVy || 0) - 80) / 480));
      _pfxLandDip = fx.landSurface === 'jello' ? 0 :
        (0.25 + 1.1 * k) * (1 - 0.75 * (fx.landCushion || 0));
      _pfxLandAge = 0;
    }
  }

  // Fast compression, then one smooth recovery. No bounce, stretch or width
  // change: this is short suspension travel under a rigid metal chassis.
  function playerFxLandOffset() {
    // Settling into a bank and a touchdown share the same suspension
    // travel. The contact hull and everything fixed to the cab read this.
    var t = _pfxLandAge, ride = player.fx && player.fx.rideDip || 0;
    if (_pfxLandDip <= 0 || t >= 0.20) return ride;
    var impulse = _pfxLandDip * (1 - ride / 1.35);
    if (t < 0.028) return ride + impulse * Math.sin(t / 0.028 * Math.PI * 0.5);
    var u = 1 - (t - 0.028) / 0.172;
    return ride + impulse * u * u * (3 - 2 * u);
  }

  // The belt advances with ground distance, never with camera position or
  // draw count. Keep its phase in world-facing coordinates so turning the
  // hull around does not mirror the tread motion or jump the wheel spokes.
  var PLAYER_TRACK_RUN = 12.8;
  var PLAYER_TRACK_RADIUS = 2.65;
  var PLAYER_TRACK_LENGTH = PLAYER_TRACK_RUN * 2 + Math.PI * PLAYER_TRACK_RADIUS * 2;
  var PLAYER_TRACK_LINKS = 24;
  var playerTrackAnim = {
    owner: null, x: 0, y: 0, travel: 0, speed: 0, frameTravel: 0,
    roadAngle: 0, driveAngle: 0, snow: 0, sand: 0
  };

  function updatePlayerTracks(dt) {
    var a = playerTrackAnim;
    if (a.owner !== player) {
      a.owner = player;
      a.x = player.x; a.y = player.y;
      a.travel = a.speed = a.frameTravel = a.roadAngle = a.driveAngle = 0;
      a.snow = a.sand = 0;
      if (player.fx) player.fx.rideDip = 0;
      return;
    }
    var dx = player.x - a.x, dy = player.y - a.y;
    a.x = player.x; a.y = player.y;
    a.frameTravel = 0;
    // Teleports, save restores and respawns keep the belt still. The velocity
    // allowance admits a legitimate long movement step at a low frame rate.
    if (!(dt > 0)) return;
    if (!isFinite(dx) || !isFinite(dy) ||
        Math.abs(dx) > Math.max(TILE * 1.5, Math.abs(player.vx || 0) * dt * 2 + 4) ||
        Math.abs(dy) > TILE * 2) {
      a.speed = a.snow = a.sand = 0;
      if (player.fx) player.fx.rideDip = 0;
      return;
    }
    // Allow a brief unloading over a crest without a step in the cab.
    // The tracks themselves always follow the solved contact position.
    var load = player.onGround && !player.onJello ? player.softLoad || 0 : 0;
    var ride = player.fx && player.fx.rideDip || 0;
    if (load || ride || a.snow || a.sand) {
      var sand = load * (player.softSand || 0);
      var follow = 1 - Math.exp(-24 * dt);
      a.snow += (load - sand - a.snow) * follow;
      a.sand += (sand - a.sand) * follow;
      if (a.snow < 0.001) a.snow = 0;
      if (a.sand < 0.001) a.sand = 0;
      if (player.fx) {
        var target = combatReduceMotion ? 0 : 0.8 * load * (player.softCompression || 0);
        ride += (target - ride) * follow;
        player.fx.rideDip = ride < 0.001 ? 0 : ride;
      }
    }
    var moved = 0;
    if (player.onGround) {
      // A resting rig carried by gel is not driving its tracks.
      moved = player.onJello && !player.lastMoveL && !player.lastMoveR ? 0 : dx;
      // Follow the distance along the grade. Sinking, a vertical landing
      // and settling in place must never turn the belt.
      if (load && moved) moved *= Math.hypot(1, player.softSlope || 0) * treadSlip();
      a.speed = moved / dt;
    } else {
      // Brief free spin after leaving the ground, then silence. Integrate
      // the exponential exactly so 30/60/120 Hz settle at the same phase.
      var decay = Math.exp(-18 * dt);
      moved = a.speed * (1 - decay) / 18;
      a.speed *= decay;
      if (Math.abs(a.speed) < 0.1) a.speed = 0;
    }
    // Belt length and wheel radii are measured in the artwork's local units.
    moved /= RIG_BODY_SCALE;
    a.frameTravel = moved;
    a.travel = ((a.travel + moved) % PLAYER_TRACK_LENGTH + PLAYER_TRACK_LENGTH) % PLAYER_TRACK_LENGTH;
    a.roadAngle = (a.roadAngle + moved / 1.65) % (Math.PI * 2);
    // Sprocket teeth follow the belt pitch circle, not the smaller hub face.
    a.driveAngle = (a.driveAngle + moved / PLAYER_TRACK_RADIUS) % (Math.PI * 2);
  }

  // Arc-length parameterization of the complete belt: top run, nose, contact
  // run, heel. Positive travel sends the bottom shoes backward under the rig.
  function drawPlayerTrackLink(ctx, distance, pitch) {
    var run = PLAYER_TRACK_RUN, radius = PLAYER_TRACK_RADIUS;
    var arc = Math.PI * radius;
    var d = ((distance % PLAYER_TRACK_LENGTH) + PLAYER_TRACK_LENGTH) % PLAYER_TRACK_LENGTH;
    var bottom = d >= run + arc;
    if (bottom) { d -= run; d -= arc; }
    // A half turn leaves a solid rectangle unchanged. Only the curved
    // ends need their own canvas transform, even during a blurred pass.
    if (d < run) {
      var x = bottom ? 17.4 - d : 4.6 + d;
      var y = bottom ? 21.7 + radius : 21.7 - radius;
      ctx.fillStyle = bottom ? '#2a2f2c' : '#3c413c';
      ctx.fillRect(x - pitch * 0.36, y - 0.42, pitch * 0.72, 0.84);
      return;
    }
    var angle = (d - run) / radius + (bottom ? 0.5 : -0.5) * Math.PI;
    var tilt = angle + Math.PI * 0.5;
    var light = -Math.sin(tilt) * 0.45 + Math.cos(tilt) * 0.8;
    ctx.save();
    ctx.translate((bottom ? 4.6 : 17.4) + Math.cos(angle) * radius, 21.7 + Math.sin(angle) * radius);
    ctx.rotate(tilt);
    ctx.fillStyle = light > 0.35 ? '#3c413c' : '#2a2f2c';
    ctx.fillRect(-pitch * 0.36, -0.42, pitch * 0.72, 0.84);
    ctx.restore();
  }

  function drawPlayerTracks(ctx, a, dir, grad) {
    var pitch = PLAYER_TRACK_LENGTH / PLAYER_TRACK_LINKS;
    ctx.save();
    // The body caller already mirrored the hull. This symmetric assembly
    // keeps its own world-facing frame, including its top-left metal light.
    if (dir < 0) { ctx.translate(PLAYER_W, 0); ctx.scale(-1, 1); }
    // Keep the original compact, dark track housing and plain wheel faces.
    ctx.fillStyle = grad.track;
    roundRect(ctx, 1.3, 18.3, 19.4, 6.8, 2.2, true);
    ctx.strokeStyle = '#050606';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#262d28';
    roundRect(ctx, 2.2, 19.0, 17.6, 5.5, 1.6, true);

    // A short shutter exposure on the links suppresses the wagon-wheel
    // reversal that a tiny, repeating pattern produces at driving speed.
    var exposure = Math.min(pitch, Math.abs(a.frameTravel) * 0.65);
    var blur = Math.max(0, Math.min(1, (exposure / pitch - 0.12) / 0.5));
    var samples = blur > 0 ? 5 : 1;
    var alpha = ctx.globalAlpha;
    for (var sample = 0; sample < samples; sample++) {
      var weight = sample === 0 ? 1 - blur : blur / 4;
      if (weight <= 0) continue;
      var offset = sample === 0 ? 0 : ((sample - 1) / 3 - 0.5) * exposure * (a.frameTravel < 0 ? -1 : 1);
      ctx.globalAlpha = alpha * weight;
      for (var link = 0; link < PLAYER_TRACK_LINKS; link++) {
        drawPlayerTrackLink(ctx, link * pitch + a.travel + offset, pitch);
      }
    }
    ctx.globalAlpha = alpha;
    var detail = 1 / (1 + Math.pow(Math.abs(a.frameTravel) / 1.65, 2));
    for (var wheel = 0; wheel < 5; wheel++) {
      var wx = 4.0 + wheel * 3.5;
      ctx.fillStyle = '#090a0a';
      ctx.beginPath(); ctx.arc(wx, 22.0, 1.65, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#525a50';
      ctx.beginPath(); ctx.arc(wx, 22.0, 0.72, 0, Math.PI * 2); ctx.fill();
      // A tiny hub slot conveys slow rotation, without visible spokes or rims.
      ctx.save(); ctx.translate(wx, 22.0); ctx.rotate(a.roadAngle);
      ctx.globalAlpha = alpha * detail * 0.35;
      ctx.fillStyle = '#262d28';
      ctx.fillRect(-0.43, -0.09, 0.86, 0.18);
      ctx.restore();
    }
    if (a.snow || a.sand) {
      roundRect(ctx, 2.2, 19.0, 17.6, 5.5, 1.6, false);
      if (a.snow) { ctx.globalAlpha = alpha * a.snow; ctx.fillStyle = grad.snow; ctx.fill(); }
      if (a.sand) { ctx.globalAlpha = alpha * a.sand; ctx.fillStyle = grad.sand; ctx.fill(); }
    }
    ctx.restore();
  }

  // The rig body draw pass (track bed, hull, cupola, stack, lamp), factored
  // out of drawPlayer so the rotation smear ghosts can re-run the exact same
  // draw path with an angle + alpha override. Expects the caller to have set
  // up the full body transform (translate + tilt + squash + flip); the drill
  // assembly is NOT part of this pass, it stays world-space in drawPlayer.
  function drawPlayerRigBody(ctx, t, suspension, motion, tracks, dir, lamp, finish) {
    finish = finish || hullFinish();
    var pgrad = ensurePlayerGrads(ctx, finish);

    // Rigid running gear stays planted while the sprung hull settles.
    if (tracks) drawPlayerTracks(ctx, tracks, dir, pgrad);

    ctx.save();
    ctx.translate(11 + motion.shift, 18 + (suspension || 0) + motion.dip);
    ctx.rotate(motion.pitch);
    ctx.translate(-11, -18);

    // ----- Heavy cast armor hull -----
    ctx.fillStyle = pgrad.hull;
    ctx.beginPath();
    ctx.moveTo(2.6, 17.6);
    ctx.lineTo(4.9, 10.0);
    ctx.quadraticCurveTo(8.6, 5.6, 14.6, 5.7);
    ctx.lineTo(19.8, 10.2);
    ctx.lineTo(19.0, 17.7);
    ctx.quadraticCurveTo(14.0, 20.6, 7.0, 20.1);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#070909';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Forward borer collar welded into the glacis.
    ctx.fillStyle = pgrad.collar;
    ctx.beginPath();
    ctx.moveTo(16.8, 8.6);
    ctx.lineTo(21.2, 10.4);
    ctx.lineTo(21.2, 14.2);
    ctx.lineTo(16.7, 16.2);
    ctx.quadraticCurveTo(18.6, 12.4, 16.8, 8.6);
    ctx.fill();

    // ----- Low command cupola and periscope slit -----
    ctx.fillStyle = pgrad.cupola;
    ctx.beginPath();
    ctx.moveTo(6.4, 9.6);
    ctx.quadraticCurveTo(8.5, 5.1, 13.7, 4.7);
    ctx.quadraticCurveTo(16.6, 5.0, 17.5, 8.6);
    ctx.lineTo(16.9, 10.8);
    ctx.lineTo(6.1, 11.0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#080a09';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    ctx.fillStyle = '#0a0d0c';
    roundRect(ctx, 8.0, 7.4, 7.2, 1.7, 0.7, true);
    ctx.fillStyle = '#a8fbfe';
    ctx.fillRect(8.4, 7.4, 6.4, 1.65);

    // ----- Connected rear exhaust stack -----
    // The angled collector seats the pipe in the armor. Its lower/right
    // face carries the shadow; no detached dark patch or pulsing heat stripe.
    ctx.fillStyle = '#414d42';
    ctx.beginPath();
    ctx.moveTo(2.4, 8.0);
    ctx.lineTo(5.7, 8.0);
    ctx.lineTo(7.0, 11.0);
    ctx.lineTo(3.4, 12.2);
    ctx.lineTo(2.1, 10.0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#28332d';
    ctx.beginPath();
    ctx.moveTo(5.7, 8.0);
    ctx.lineTo(7.0, 11.0);
    ctx.lineTo(3.4, 12.2);
    ctx.lineTo(3.7, 11.3);
    ctx.lineTo(6.1, 10.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#77816e';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(2.5, 8.25);
    ctx.lineTo(5.4, 8.25);
    ctx.lineTo(6.05, 9.7);
    ctx.stroke();

    ctx.fillStyle = pgrad.pipe;
    roundRect(ctx, 2.6, 0.8, 2.8, 8.3, 0.65, true);
    // Rolled mounting collar: lit top, cylindrical face, short contact seam.
    ctx.fillStyle = '#4b5850';
    roundRect(ctx, 2.35, 7.8, 3.35, 1.4, 0.35, true);
    ctx.fillStyle = '#89927c';
    ctx.fillRect(2.7, 7.85, 2.05, 0.35);
    ctx.fillStyle = '#29332f';
    ctx.fillRect(2.8, 8.85, 2.55, 0.35);
    ctx.fillStyle = '#697660';
    ctx.fillRect(2.65, 8.2, 0.5, 0.6);

    // Recessed mouth stays centered on the smoke anchor (4, 0.7). A solid
    // lip and dark inner wall give it thickness without an outlined black dot.
    ctx.fillStyle = '#7f8976';
    ctx.beginPath();
    ctx.ellipse(4, 0.85, 1.7, 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#222b28';
    ctx.beginPath();
    ctx.ellipse(4.05, 0.75, 1.15, 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#a5ac93';
    ctx.lineWidth = 0.3;
    ctx.beginPath();
    ctx.ellipse(4, 0.85, 1.55, 0.6, 0, Math.PI, Math.PI * 1.62);
    ctx.stroke();

    // Small running light.
    var blink = (Math.sin(t * 4) + 1) * 0.5;
    ctx.fillStyle = 'rgba(255,70,58,' + (0.45 + blink * 0.45).toFixed(3) + ')';
    ctx.beginPath();
    ctx.arc(6.0, 16.5, 0.9, 0, Math.PI * 2);
    ctx.fill();

    // The cab catches a thin reflection on the rolled lip and rear
    // shoulder. Keep the tread contact dark, even in the deepest tunnels.
    var power = lamp.power;
    ctx.save();
    ctx.globalAlpha *= 0.24 + 0.41 * power;
    ctx.lineWidth = 0.65;
    ctx.strokeStyle = finish.glint || finish.top;
    ctx.beginPath();
    ctx.moveTo(6.5, 9.1);
    ctx.quadraticCurveTo(8.7, 5.4, 13.6, 4.95);
    ctx.stroke();
    ctx.strokeStyle = '#bfdbd5';
    ctx.beginPath();
    ctx.moveTo(2.75, 1.65); ctx.lineTo(2.75, 7.7);
    ctx.moveTo(3.0, 17.2); ctx.lineTo(4.35, 12.25);
    ctx.stroke();
    ctx.restore();

    // Recess the amber lens in a dark hood. The glow sits behind the
    // rim, keeping the miner's silhouette intact against a close wall.
    ctx.translate(RIG_LAMP_X, RIG_LAMP_Y);
    ctx.rotate(lamp.aim);
    if (power > 0) {
      ctx.save();
      ctx.globalAlpha *= power;
      ctx.fillStyle = pgrad.glass;
      ctx.fillRect(-7, -8, 16, 16);
      ctx.restore();
    }
    ctx.fillStyle = '#2d211b';
    roundRect(ctx, -2.45, -2.5, 4.9, 5, 1.35, true);
    ctx.fillStyle = '#a7642b';
    roundRect(ctx, -1.35, -1.98, 3.7, 3.96, 1.1, true);
    ctx.fillStyle = '#ecac56';
    ctx.beginPath();
    ctx.ellipse(0.95, 0, 1.36, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha *= 0.30 + 0.62 * power;
    ctx.fillStyle = '#ffe6ad';
    ctx.fill();
    ctx.fillStyle = '#fff3cd';
    ctx.beginPath();
    ctx.arc(1.25, -0.38, 0.68, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Applies one full rig-body pass: world translate, tilt about the rig
  // centre, feet-anchored squash scale, then the facing flip, in the same
  // order the body transform has always used, and draws the body inside it.
  // The rotation smear ghosts call this with a past angle and a low alpha;
  // the main sprite calls it with alpha 1. One body pass per call, no
  // allocations, and the save/restore keeps the ghost alpha self-contained.
  function drawRigBodyPass(ox, oy, tilt, sx, sy, flip, alpha, t, suspension) {
    ctx.save();
    if (alpha < 1) ctx.globalAlpha = alpha;
    ctx.translate(ox, oy);
    if (Math.abs(tilt) > 0.0001) {
      ctx.translate(PLAYER_W * 0.5, PLAYER_H * 0.56);
      ctx.rotate(tilt);
      ctx.translate(-PLAYER_W * 0.5, -PLAYER_H * 0.56);
    }
    if (sy !== 1 || sx !== 1) {
      ctx.translate(PLAYER_W / 2, PLAYER_H);
      ctx.scale(sx, sy);
      ctx.translate(-PLAYER_W / 2, -PLAYER_H);
    }
    if (flip) {
      ctx.translate(PLAYER_W, 0);
      ctx.scale(-1, 1);
    }
    drawPlayerRigBody(ctx, t, suspension, drillAnim, playerTrackAnim, player.dir, rigLamp);
    ctx.restore();
  }

  // One body shape for drawing and the attached smoke source.
  var playerBodyScaleValue = { x: 1, y: 1 };
  function playerBodyScale() {
    // Drill/wall recoil (positive) + airborne stretch (driven by vy).
    // Stretch is computed every frame from current motion so the rig
    // visibly elongates during a hard climb or free-fall — selling the speed
    // without any extra state. Squash always wins over stretch when present
    // so landing feedback never gets diluted.
    var sq = player.squash || 0;
    var ride = player.fx && player.fx.rideDip || 0;
    var landOffset = playerFxLandOffset() - ride;
    var stretchK = 0;
    if (sq < 0.05 && landOffset <= 0.01 && !drilling && !(player.onGround && player.softLoad)) {
      var vyAbs = Math.abs(player.vy);
      if (vyAbs > 90) {
        stretchK = (vyAbs - 90) / 380;
        if (stretchK > 1) stretchK = 1;
        // Ascending under power feels punchier with stronger stretch
        if (player.vy < 0 && player.thrustSpool > 0.4) stretchK *= 1.25;
        else stretchK *= 0.7;
        if (stretchK > 0.55) stretchK = 0.55;
        // Roll into flight stretch as the cab unloads off a crest.
        if (ride) stretchK *= 1 - ride / 0.8;
      }
    }
    var sy = 1, sx = 1;
    if (sq > 0) {
      sy = 1 - sq * 0.18;
      sx = 1 + sq * 0.15;
    } else if (stretchK > 0) {
      sy = 1 + stretchK * 0.18;
      sx = 1 - stretchK * 0.10;
    }
    playerBodyScaleValue.x = RIG_BODY_SCALE * sx;
    playerBodyScaleValue.y = RIG_BODY_SCALE * sy;
    return playerBodyScaleValue;
  }

  function drawPlayer() {
    var t = performance.now() / 1000;

    var shakeX = 0, shakeY = 0;
    // Airframe shiver (v24.117): EVENT-driven only. Discrete moments (a bomb
    // blast nearby, 065) kick player.tremor and it decays out in ~0.3s in the
    // integrator (080); there is NO continuous source. Barely-there by design
    // (motion you feel, not see): ~0.45 deg of rotational strain plus a
    // ~0.25px lateral whisper at the kick instant, fading fast. Angular into
    // bodyTilt below so hull + arm strain together; camera/world/HUD solid.
    var trembleTilt = 0;
    if ((player.tremor || 0) > 0) {
      var bufK = player.tremor;
      trembleTilt = (Math.sin(_pfxTime * 53) + 0.5 * Math.sin(_pfxTime * 37 + 1.3)) * 0.0055 * bufK;
      shakeX += Math.sin(_pfxTime * 41 + 0.7) * 0.25 * bufK;
    }

    // v23.70 — rotational free-flight points the whole rig along its thrust
    // heading (angle 0 = thrust right, -pi/2 = thrust up; +pi/2 maps the rig's
    // natural "up" onto the heading). Otherwise use the small legacy flight bank.
    // v23.82 — single eased source (computed in update), so the rig + its exhaust
    // rotate in lockstep and the rotation->upright boundary eases instead of snapping.
    var bodyTilt = (player.bodyTiltRender || 0) + trembleTilt;

    // v17.91 — the ground-cast contact shadow is now drawn by
    // drawPlayerShadow() BEFORE the jello (from render()), so the translucent
    // gel renders over the shadow instead of the shadow showing through it.

    var landOffset = playerFxLandOffset();
    var bodyScale = playerBodyScale(), sx = bodyScale.x, sy = bodyScale.y;
    // Flip horizontally if facing left. The bank is a lean, never a
    // reorientation (v25.49: the one flight model never rotates the rig),
    // so the mirror always follows the travel direction.
    var rigFlip = player.dir < 0;

    var rigOX = player.renderX + drillAnim.alignX + shakeX;
    var rigOY = player.renderY + shakeY;

    // Main body pass. The render position follows the solved contact position
    // so the shared inset hull never runs ahead of the visible miner.
    // The drill assembly below renders AFTER this pass pops the mirrored
    // frame, so it can use true world-space angles without having to
    // compensate for the horizontal flip.
    if (player.divePower>.035 && !player.onGround && !drilling)
      drawDiveJets(player,t);
    drawRigBodyPass(rigOX, rigOY, bodyTilt, sx, sy, rigFlip, 1, t, landOffset);

    // ===== Drill assembly (world-space pivot, no mirroring) =====
    // The pivot lives on the front-bottom of the body. "Front" depends
    // on facing direction in world space, so we compute it here from
    // player.dir without going through the mirrored frame at all.
    // Drilling angles stay in true world space, while idle/thrust poses add
    // the chassis bank so the arm remains physically bolted to the rig.
    // Anchor the drill to the same solved pose used by the body above.
    var pivotWorld = cabWorldPoint(17.8, 15.2);
    if (siphonMounted()) {
      var cx = player.renderX + PLAYER_W * .5, feet = player.renderY + PLAYER_H;
      // Fold the pump against the cab as the tool reaches a shaft wall.
      var edge = pivotWorld.x + player.dir * 15;
      var col = Math.floor(edge / TILE);
      var room = liquidWorldSolidAt(edge, pivotWorld.y + 3) ?
        Math.max(PLAYER_W * .5, player.dir * ((player.dir > 0 ? col : col + 1) * TILE - cx)) : Infinity;
      var turn = combatReduceMotion ? 0 : siphon.dump ? -siphon.dump.age * 17 : siphon.clock * 8;
      ctx.save();
      ctx.translate(cx + shakeX, feet + shakeY);
      ctx.scale(player.dir, 1);
      drawMountedScoop(ctx, (pivotWorld.x - cx) * player.dir, pivotWorld.y - feet,
        siphonMouthOffset(), turn, hullFinish(), room);
      ctx.restore();
      return;
    }
    var pivotWorldX = pivotWorld.x + shakeX;
    var pivotWorldY = pivotWorld.y + shakeY;
    var armAngle = drillAnim.angle + (drillAnim.stroke ? 0 : bodyTilt);
    var level = drillArtTier(upgrades.drillLevel);
    var radius = drillToothRadius(level);
    var cut = drillAnim.stroke, axis = armAngle;
    if (cut) {
      // The arm articulates behind the head while it stays square to the cut.
      axis += drillAngleDelta(armAngle, Math.atan2(cut.dy, cut.dx)) * cut.bite;
    }
    ctx.save();
    ctx.translate(pivotWorldX, pivotWorldY);
    drawMountedBore(ctx, level, drillAnim.reach, armAngle, axis, radius, drillAnim.coneSpin, pivotWorld);
    ctx.restore();
  }
