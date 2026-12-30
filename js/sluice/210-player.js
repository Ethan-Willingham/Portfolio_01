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
      spinDrill(drillPress(a.stroke, tile, dt), dt);
      return;
    }
    if (a.stroke && player.drillGlideT > 0 && player.drillGlideDir === a.stroke.drill.dirVec && !gameOver) {
      spinDrill(drillFollowThrough(a.stroke, dt), dt);
      return;
    }
    a.stroke = null;
    var settle = Math.exp(-dt * 24);
    a.shift *= settle; a.pitch *= settle; a.dip *= settle;
    if (Math.abs(a.pitch) < 0.00001) a.shift = a.pitch = a.dip = 0;
    spinDrill(0, dt);
    var rise = player.thrusting && player.fuel > 0 ? Math.min(1, rocketIntensity) : 0;
    var roll = player.onGround ? Math.max(0, Math.min(1, (Math.abs(player.vx) - 30) / 140)) : 0;
    var dir = player.dir;
    // Carry the whole assembly forward, even when the shield overlaps
    // a wall. Its position never depends on the occupancy of a tile.
    var local = Math.atan2(-1.55 - playerFxLandOffset(), DRILL_STANDOFF);
    local += (-Math.PI * 0.35 - local) * rise;
    a.targetAngle = dir > 0 ? local : Math.PI - local;
    a.targetExtension = 0.30 * rise + 0.55 * roll;
    var delta = drillSwingDelta(a.angle, a.targetAngle, dir);
    var rest = DRILL_STANDOFF + 1.3 * roll + 2.4 * rise;
    var rate = rise ? 23 : player.onGround || a.extension > .12 ? 16 : 9;
    a.angle += delta * (1 - Math.exp(-rate * dt));
    a.extension += (a.targetExtension - a.extension) * (1 - Math.exp(-dt * 19));
    a.reach += (rest - a.reach) * (1 - Math.exp(-dt * 35));
    if (Math.abs(rest - a.reach) < 0.01) a.reach = rest;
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
  function ensurePlayerGrads(ctx) {
    var g = playerGradientCache.get(ctx);
    if (g) return g;
    g = {};
    g.track = ctx.createLinearGradient(0, 18, 0, 25);
    g.track.addColorStop(0, '#344144');
    g.track.addColorStop(0.55, '#151817');
    g.track.addColorStop(1, '#070808');
    g.hull = ctx.createLinearGradient(0, 8, 0, 20);
    g.hull.addColorStop(0, '#ffcc73');
    g.hull.addColorStop(.29, '#ed9136');
    g.hull.addColorStop(.68, '#d26a25');
    g.hull.addColorStop(1, '#834020');
    g.cupola = ctx.createLinearGradient(0, 2, 0, 11);
    g.cupola.addColorStop(0, '#ffcf72');
    g.cupola.addColorStop(.32, '#eb8b2d');
    g.cupola.addColorStop(1, '#a34a20');
    g.window = ctx.createLinearGradient(0, 4, 0, 9);
    g.window.addColorStop(0, '#10272f');
    g.window.addColorStop(.4, '#246574');
    g.window.addColorStop(1, '#80e0df');
    // Upper-left light rolls around the cylinder into a cool form shadow.
    // A narrow reflected edge keeps the far side round instead of black.
    g.pipe = ctx.createLinearGradient(2.6, 0, 5.4, 0);
    g.pipe.addColorStop(0, '#526165');
    g.pipe.addColorStop(0.18, '#9caeab');
    g.pipe.addColorStop(0.42, '#647476');
    g.pipe.addColorStop(0.78, '#293339');
    g.pipe.addColorStop(1, '#47575a');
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
    var t = _pfxLandAge;
    if (_pfxLandDip <= 0 || t >= 0.20) return 0;
    if (t < 0.028) return _pfxLandDip * Math.sin(t / 0.028 * Math.PI * 0.5);
    var u = 1 - (t - 0.028) / 0.172;
    return _pfxLandDip * u * u * (3 - 2 * u);
  }

  // The belt advances with ground distance, never with camera position or
  // draw count. Keep its phase in world-facing coordinates so turning the
  // hull around does not mirror the tread motion or jump the wheel spokes.
  var PLAYER_TRACK_RUN = 16;
  var PLAYER_TRACK_RADIUS = 3.14;
  var PLAYER_TRACK_LENGTH = PLAYER_TRACK_RUN * 2 + Math.PI * PLAYER_TRACK_RADIUS * 2;
  var PLAYER_TRACK_LINKS = 26;
  var playerTrackAnim = {
    owner: null, x: 0, y: 0, travel: 0, speed: 0, frameTravel: 0,
    roadAngle: 0, driveAngle: 0
  };

  function updatePlayerTracks(dt) {
    var a = playerTrackAnim;
    if (a.owner !== player) {
      a.owner = player;
      a.x = player.x; a.y = player.y;
      a.travel = a.speed = a.frameTravel = a.roadAngle = a.driveAngle = 0;
      return;
    }
    var dx = player.x - a.x, dy = player.y - a.y;
    a.x = player.x; a.y = player.y;
    a.frameTravel = 0;
    // Teleports, save restores and respawns keep the belt still. The velocity
    // allowance admits a legitimate long movement step at a low frame rate.
    if (!(dt > 0) || !isFinite(dx) || !isFinite(dy) ||
        Math.abs(dx) > Math.max(TILE * 1.5, Math.abs(player.vx || 0) * dt * 2 + 4) ||
        Math.abs(dy) > TILE * 2) {
      a.speed = 0;
      return;
    }
    var moved = 0;
    if (player.onGround) {
      // A resting rig carried by gel is not driving its tracks.
      moved = player.onJello && !player.lastMoveL && !player.lastMoveR ? 0 : dx;
      a.speed = moved / dt;
    } else {
      // Brief free spin after leaving the ground, then silence. Integrate
      // the exponential exactly so 30/60/120 Hz settle at the same phase.
      var decay = Math.exp(-18 * dt);
      moved = a.speed * (1 - decay) / 18;
      a.speed *= decay;
      if (Math.abs(a.speed) < 0.1) a.speed = 0;
    }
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
      var x = bottom ? 19 - d : 3 + d;
      var y = bottom ? 21.7 + radius : 21.7 - radius;
      ctx.fillStyle = bottom ? '#344144' : '#667373';
      ctx.fillRect(x - pitch * 0.39, y - 0.42, pitch * 0.78, 0.84);
      return;
    }
    var angle = (d - run) / radius + (bottom ? 0.5 : -0.5) * Math.PI;
    var tilt = angle + Math.PI * 0.5;
    var light = -Math.sin(tilt) * 0.45 + Math.cos(tilt) * 0.8;
    ctx.save();
    ctx.translate((bottom ? 3 : 19) + Math.cos(angle) * radius, 21.7 + Math.sin(angle) * radius);
    ctx.rotate(tilt);
    ctx.fillStyle = light > 0.35 ? '#667373' : '#344144';
    ctx.fillRect(-pitch * 0.39, -0.42, pitch * 0.78, 0.84);
    ctx.restore();
  }

  function drawPlayerTracks(ctx, a, dir, finish) {
    var pitch = PLAYER_TRACK_LENGTH / PLAYER_TRACK_LINKS;
    ctx.save();
    // The body caller already mirrored the hull. This symmetric assembly
    // keeps its own world-facing frame, including its top-left metal light.
    if (dir < 0) { ctx.translate(PLAYER_W, 0); ctx.scale(-1, 1); }
    // The two sprockets carry the same dark steel and orange boss as
    // the cylinder pins. The three smaller rollers ride inside the belt.
    ctx.fillStyle = finish;
    roundRect(ctx, 0.05, 18.2, 21.9, 7.15, 3.05, true);
    ctx.strokeStyle = '#101619';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#465255';
    roundRect(ctx, 0.66, 18.95, 20.68, 5.56, 2.6, true);
    ctx.fillStyle = '#222c30';
    roundRect(ctx, 1.04, 19.58, 19.92, 4.72, 2.25, true);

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
      var drive = wheel === 0 || wheel === 4;
      var wx = 3 + wheel * 4, wy = drive ? 21.78 : 22.26;
      var radius = drive ? 2.53 : 1.94;
      ctx.save(); ctx.translate(wx, wy);
      ctx.fillStyle = '#101619';
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = drive ? '#bd6525' : '#667473';
      ctx.beginPath(); ctx.arc(0, 0, radius - .63, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = drive ? '#ffc46b' : '#a4b5ad'; ctx.lineWidth = .38;
      ctx.beginPath(); ctx.arc(0, 0, radius - .78, -2.97, -.5); ctx.stroke();
      ctx.rotate(drive ? a.driveAngle : a.roadAngle);
      ctx.fillStyle = '#182124';
      ctx.beginPath(); ctx.arc(0, 0, drive ? 1.07 : .73, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = alpha * detail;
      ctx.fillStyle = '#a8b4ae';
      ctx.fillRect(-.45, -.28, .90, .56);
      ctx.restore();
    }
    ctx.restore();
  }

  // The rig body draw pass (track bed, hull, cupola, stack, lamp), factored
  // out of drawPlayer so the rotation smear ghosts can re-run the exact same
  // draw path with an angle + alpha override. Expects the caller to have set
  // up the full body transform (translate + tilt + squash + flip); the drill
  // assembly is NOT part of this pass, it stays world-space in drawPlayer.
  function drawPlayerRigBody(ctx, t, suspension, motion, tracks, dir, lamp, level) {
    var pgrad = ensurePlayerGrads(ctx);

    // Rigid running gear stays planted while the sprung hull settles.
    drawPlayerTracks(ctx, tracks, dir, pgrad.track);

    ctx.save();
    ctx.translate(11 + motion.shift, 18 + (suspension || 0) + motion.dip);
    ctx.rotate(motion.pitch);
    ctx.translate(-11, -18);

    var ink = '#101619';
    var metal = drumMetals[level || drillArtTier(upgrades.drillLevel)];
    ctx.lineJoin = 'round';

    // ----- Heavy cast armor hull -----
    ctx.fillStyle = pgrad.hull;
    ctx.beginPath();
    ctx.moveTo(-.32, 16.75);
    ctx.lineTo(.28, 10.1);
    ctx.lineTo(2.05, 8.26);
    ctx.lineTo(15.75, 7.9);
    ctx.lineTo(21.1, 9.3);
    ctx.lineTo(21.85, 15.85);
    ctx.lineTo(19.1, 19.32);
    ctx.lineTo(2.27, 19.32);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.stroke();

    // Armoured sill and the shadow beneath the engine deck.
    rigPanel(ctx, '#763719', [0,15.93, 3,17, 18.3,17, 21.55,14.8, 21.55,16, 18.9,19.2, 2.6,19.2, 0,16.7]);
    rigPanel(ctx, ink, [-.45,17.54, 20.8,17.54, 21.7,18.41, 20.55,19.8, 1,19.8, -.45,18.74]);
    ctx.fillStyle = '#526064'; ctx.fillRect(.42, 18.13, 19.75, .83);
    ctx.fillStyle = '#b8b9a5'; ctx.fillRect(.68, 18.13, 6.17, .29);

    // Rear exhaust. The mouth remains on the simulation's smoke source.
    ctx.fillStyle = ink;
    roundRect(ctx, 2.43, .61, 3.14, 8.4, .54, true);
    ctx.fillStyle = pgrad.pipe; ctx.fillRect(2.98, .72, 2.04, 7.25);
    ctx.fillStyle = '#bac4af'; ctx.fillRect(3.21, 1.31, .32, 5.87);
    ctx.fillStyle = ink; roundRect(ctx, 1.86, 5.2, 4.23, 4.56, .64, true);
    ctx.fillStyle = '#596a69'; ctx.fillRect(2.44, 5.86, 3.02, 3.38);
    ctx.fillStyle = '#adb8ab'; ctx.fillRect(2.48, 5.88, 2.89, .51);
    ctx.fillStyle = '#253238'; ctx.fillRect(2.58, 7, 2.85, .57);
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.ellipse(4, .8, 1.91, .85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8d9e95'; ctx.lineWidth = .39;
    ctx.beginPath(); ctx.ellipse(4, .79, 1.45, .5, 0, 0, Math.PI * 2); ctx.stroke();

    // ----- Low command cupola and periscope slit -----
    ctx.fillStyle = pgrad.cupola;
    ctx.beginPath();
    ctx.moveTo(5.28, 9.55);
    ctx.lineTo(6.31, 3.83);
    ctx.lineTo(8.12, 2.4);
    ctx.lineTo(16.68, 2.4);
    ctx.lineTo(19.75, 5.54);
    ctx.lineTo(20.91, 10.61);
    ctx.lineTo(5.28, 10.61);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = .93; ctx.strokeStyle = ink; ctx.stroke();

    // Recessed safety glass under the projecting roof.
    rigPanel(ctx, ink, [6.57,9.32, 7.37,3.92, 16.2,3.92, 18.84,9.32]);
    rigPanel(ctx, pgrad.window, [7.52,8.56, 8.08,4.8, 15.66,4.8, 17.43,8.56]);
    rigPanel(ctx, '#7ec5c9', [8.07,4.8, 11.13,4.8, 8.57,8.56, 7.52,8.56]);
    rigPanel(ctx, '#bfefdf', [11.84,4.8, 12.37,4.8, 9.84,8.56, 9.31,8.56]);
    rigPanel(ctx, '#173239', [13.55,4.74, 14.36,4.74, 15.42,8.62, 14.53,8.62]);
    ctx.fillStyle = '#aef7e7'; ctx.fillRect(7.58, 8.16, 6.88, .4);
    rigPanel(ctx, ink, [5.78,4.12, 7.59,1.57, 16.8,1.57, 18.96,3.88, 18.74,4.34, 5.78,4.34]);
    rigPanel(ctx, '#f09632', [6.98,3.57, 7.97,2.24, 16.44,2.24, 17.77,3.57]);
    ctx.fillStyle = '#ffdc8c'; ctx.fillRect(8.02, 2.24, 8.44, .45);
    ctx.fillStyle = '#ffbf54'; ctx.fillRect(1.56, 10.14, 18.37, .54);
    ctx.fillStyle = '#884320'; ctx.fillRect(1.2, 10.68, 19.67, .39);

    // Louvered access cover, painted unit marks and recessed tail light.
    ctx.fillStyle = '#62331e'; roundRect(ctx, .94, 11.58, 5.75, 4.62, .65, true);
    ctx.fillStyle = '#293338'; roundRect(ctx, 1.34, 11.93, 4.92, 3.91, .39, true);
    for (var slot = 0; slot < 3; slot++) {
      ctx.fillStyle = '#87938a'; ctx.fillRect(1.7, 12.2 + slot * 1.2, 4.18, .44);
      ctx.fillStyle = ink; ctx.fillRect(1.7, 12.64 + slot * 1.2, 4.18, .5);
    }
    ctx.fillStyle = ink; roundRect(ctx, -.6, 14.26, 2, 2.57, .33, true);
    ctx.fillStyle = '#e44a28'; ctx.fillRect(-.17, 14.73, 1.14, 1.57);
    ctx.fillStyle = '#ffb275'; ctx.fillRect(-.17, 14.73, 1.14, .57);
    rigStripes(ctx, 7.24, 15.2, 1.03);

    // The two bearing seats share one gusset with the lower chassis rail.
    // Draw them in hull space so the arm pins stay on the bolt centres.
    rigPanel(ctx, ink, [8.18,13.97, 8.41,11.23, 12.1,10.98, 16.04,14.43, 20.69,14.52,
      20.87,17.79, 18.67,19.22, 14.34,19.22, 12.43,15.9]);
    rigPanel(ctx, '#4a5658', [8.89,13.44, 9.02,11.9, 11.91,11.82, 15.69,15.18, 20.04,15.18,
      20.16,17.44, 18.57,18.45, 14.84,18.45, 12.89,15.42]);
    rigPanel(ctx, metal[1], [11.68,12.69, 15.37,15.88, 18.04,15.88, 16.9,18.08, 15.16,18.08, 13.53,15.19]);
    ctx.fillStyle = metal[4]; ctx.fillRect(18.96, 15.74, .72, .72);
    ctx.fillStyle = '#ffcd77'; ctx.fillRect(7.01, 11.56, .64, .64);

    // Keep the lens above the stabiliser, on the forward cab pillar.
    var power = lamp.power;
    ctx.translate(RIG_LAMP_X, RIG_LAMP_Y);
    ctx.rotate(lamp.aim);
    if (power > 0) {
      ctx.save();
      ctx.globalAlpha *= power;
      ctx.fillStyle = pgrad.glass;
      ctx.fillRect(-7, -8, 16, 16);
      ctx.restore();
    }
    ctx.fillStyle = ink; roundRect(ctx, -1.95, -2, 4.28, 4.2, .95, true);
    ctx.fillStyle = '#657370'; roundRect(ctx, -1.37, -1.48, 3.12, 3.12, .56, true);
    ctx.fillStyle = '#452e21'; roundRect(ctx, -.96, -1.12, 2.99, 2.47, .5, true);
    ctx.fillStyle = '#ffae42'; roundRect(ctx, -.55, -.81, 2.34, 1.79, .37, true);
    ctx.globalAlpha *= .41 + .59 * power;
    ctx.fillStyle = '#fff4cc'; ctx.fillRect(-.12, -.57, 1.82, 1.21);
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
    var landOffset = playerFxLandOffset();
    var stretchK = 0;
    if (sq < 0.05 && landOffset <= 0.01 && !drilling) {
      var vyAbs = Math.abs(player.vy);
      if (vyAbs > 90) {
        stretchK = (vyAbs - 90) / 380;
        if (stretchK > 1) stretchK = 1;
        // Ascending under power feels punchier with stronger stretch
        if (player.vy < 0 && player.thrustSpool > 0.4) stretchK *= 1.25;
        else stretchK *= 0.7;
        if (stretchK > 0.55) stretchK = 0.55;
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
    playerBodyScaleValue.x = sx; playerBodyScaleValue.y = sy;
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
    var pivotWorldX = pivotWorld.x + shakeX;
    var pivotWorldY = pivotWorld.y + shakeY;
    var armAngle = drillAnim.angle + (drillAnim.stroke ? 0 : bodyTilt);
    var level = drillArtTier(upgrades.drillLevel);
    var radius = drillToothRadius(level);
    var cut = drillAnim.stroke, axis = armAngle;
    if (cut) {
      // Both rams articulate behind the shield while its face stays
      // square to the cut.
      axis += drillAngleDelta(armAngle, Math.atan2(cut.dy, cut.dx)) * cut.bite;
    }
    ctx.save();
    ctx.translate(pivotWorldX, pivotWorldY);
    drawMountedBore(ctx, level, drillAnim.reach, armAngle, axis, radius, drillAnim.coneSpin, pivotWorld);
    ctx.restore();
  }
