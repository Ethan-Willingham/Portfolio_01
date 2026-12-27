  /* ---- Drill animation (update loop + cutter spin) ---- */
  function updateDrillAnim(dt, cutTile) {
    drillAnim.alignX = 0;
    updatePlayerTracks(dt);
    updateRigLamp(dt);
    var a = drillAnim, tile = cutTile || (drilling && world[drilling.r] && world[drilling.r][drilling.c]);
    if (a.facing && a.facing !== player.dir) {
      a.angle = Math.PI - a.angle;
      a.reach = Math.min(6.2, a.reach);
    }
    a.facing = player.dir;
    if (tile && !gameOver && !gameWon) {
      a.withdraw = 0;
      if (!a.stroke || a.stroke.drill !== drilling) a.stroke = newDrillStroke(drilling, tile);
      spinDrill(drillPress(a.stroke, tile, dt), dt);
      return;
    }
    if (a.stroke && player.drillGlideT > 0 && player.drillGlideDir === a.stroke.drill.dirVec && !gameOver) {
      spinDrill(drillFollowThrough(a.stroke, dt), dt);
      return;
    }
    // A key release with no glide is an interrupted cut, never a break.
    if (a.stroke && !a.stroke.released && a.extension > 0.6) a.withdraw = 0.062;
    a.stroke = null;
    var settle = Math.exp(-dt * 24);
    a.shift *= settle; a.pitch *= settle; a.dip *= settle;
    if (Math.abs(a.pitch) < 0.00001) a.shift = a.pitch = a.dip = 0;
    spinDrill(0, dt);
    var rise = player.thrusting && player.fuel > 0 ? Math.min(1, rocketIntensity) : 0;
    var roll = player.onGround ? Math.max(0, Math.min(1, (Math.abs(player.vx) - 30) / 140)) : 0;
    var dir = player.dir, radius = drillToothRadius(upgrades.drillLevel) * 0.90;
    var x = 5.3 + 4.3 * roll, y = (10.1 - radius - playerFxLandOffset()) * (1 - roll);
    // A parked rig can be flush against a wall, or in a one-tile shaft.
    // Tuck the wheel against the forward track in that space.
    var pivot = cabWorldPoint(17.8, 15.2);
    var row = Math.floor(pivot.y / TILE), col = Math.floor((pivot.x + dir * (x + radius)) / TILE);
    var wall = typeof lunarActive !== 'undefined' && lunarActive ? lunarAt(col, row) : tileAt(row, col);
    if (wall != null && wall !== 0) {
      var room = dir * ((dir > 0 ? col : col + 1) * TILE - pivot.x);
      x = Math.min(x, room - radius - 0.25);
      y = 10.1 - radius - playerFxLandOffset();
      roll = 0;
    }
    var local = Math.atan2(y, x);
    local += (-Math.PI * 0.35 - local) * rise;
    a.targetAngle = dir > 0 ? local : Math.PI - local;
    a.targetExtension = 0.30 * rise + 0.55 * roll;
    var delta = drillSwingDelta(a.angle, a.targetAngle, dir);
    var rest = Math.hypot(x, y) + 2.4 * rise;
    if (a.withdraw > 0) {
      // Pull straight out of the existing socket before swinging home.
      // A new dig can still take over immediately at any point.
      a.withdraw = Math.max(0, a.withdraw - dt);
      rest = Math.min(rest, 4);
    } else {
      var rate = rise ? 23 : player.onGround || a.extension > .12 ? 16 : 9;
      a.angle += delta * (1 - Math.exp(-rate * dt));
      rest -= Math.max(0, rest - 4) * mtnEase(0.45, 1.7, Math.abs(delta));
    }
    a.extension += (a.targetExtension - a.extension) * (1 - Math.exp(-dt * 19));
    a.reach += (rest - a.reach) * (1 - Math.exp(-dt * 35));
    if (Math.abs(rest - a.reach) < 0.01) a.reach = rest;
  }

  // v12.2 — World Y of the first solid surface directly below the rig, or
  // null if nothing solid is within range. Used to ground-cast the rig's
  // contact shadow instead of gluing it to the rig's feet.
  function groundYBelowPlayer() {
    var col = Math.floor((player.renderX + PLAYER_W / 2) / TILE);
    var startRow = Math.floor((player.renderY + PLAYER_H) / TILE);
    var endRow = startRow + 96;   // scan deep enough that the shadow persists while flying
    var left = Math.floor((player.renderX + 1) / TILE), right = Math.floor((player.renderX + PLAYER_W - 1) / TILE);
    for (var r = startRow; r <= endRow; r++) {
      if (tileAt(r, col) !== null || (left !== right && tileAt(r, col === left ? right : left) !== null)) return r * TILE;
    }
    return null;
  }

  // Ground-cast contact shadow for the rig, drawn standalone in world space
  // (v17.91) BEFORE the jello + body so both render on top of it — otherwise
  // the shadow shows through the translucent gel. Drops onto the first solid
  // surface below the rig; widens + fades as the rig lifts off.
  function drawPlayerShadow() {
    var cut = drillAnim.stroke;
    // Newly revealed ground behind a peeling bank cannot yet receive
    // the track shadow. Land it as the last of the soil clears.
    var groundFade = cut && cut.soil && cut.released && cut.dy > 0 ?
      mtnEase(21, TILE, player.drillGlideTraveled) : 1;
    if (groundFade <= 0) return;
    var shGroundY = groundYBelowPlayer();
    if (shGroundY === null) return;
    var shH = shGroundY - (player.renderY + PLAYER_H);
    if (shH < 0) shH = 0;
    // v24.60 — drop shadow reads as the rig's contact patch: full + dark on the
    // deck, then it SHRINKS and lightens as the rig lifts, gone by ~2 blocks up
    // (a quick read on height + where you'll set down, the way a platformer drop
    // shadow works). (Supersedes v24.41, which GREW the shadow wider on the way
    // up and only faded it out ~12 tiles up.)
    var shK = shH / (TILE * 2); if (shK > 1) shK = 1;  // gone by ~2 blocks up
    if (shK >= 1) return;                              // 2+ blocks up -> no shadow
    var grip = 1 - shK;                                // 1 on the deck -> 0 at 2 blocks
    var shA = 0.40 * grip * groundFade;                             // darkens toward the deck
    var shRX = 10.5 * grip + 0.8;                      // width shrinks with the lift
    var shRY = 2.4 * grip + 0.3;                       // height shrinks with the lift
    var shCX = player.renderX + drillAnim.alignX + PLAYER_W / 2;          // world X, centred on the rig
    var shCY = shGroundY - 0.8;                        // ride the block lip, don't sink in
    var shCol = 'rgba(0,0,0,' + shA.toFixed(3) + ')';
    var shGrad = ctx.createRadialGradient(shCX, shCY, 0, shCX, shCY, shRX);
    shGrad.addColorStop(0, shCol);
    shGrad.addColorStop(0.4, shCol);
    shGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(shCX, shCY, shRX, shRY, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // v23.36 — static rig-part gradients built once, not every frame. drawPlayer
  // runs every frame (the rig is always on screen) and re-created 7 gradients
  // whose endpoints and stops are pure literals (the hull/cupola/etc.
  // bodywork). These are drawn in the rig's LOCAL coordinate frame, and a
  // canvas gradient's coordinates are applied in whatever user space is active
  // at fill time, so a reused object paints identically frame to frame
  // regardless of the rig's world position/zoom/flip. The drill bit gradients
  // are deliberately NOT cached: their endpoints follow the live drill
  // extension and their stops switch on drill tier. Pixel-identical.
  // Built lazily with the main ctx (drawPlayer only ever runs in the main
  // render pass, never with ctx swapped to a chunk canvas), and a CanvasGradient
  // is bound to its creating context, so this stays valid for the run.
  var _playerGrads = null;
  function ensurePlayerGrads() {
    if (_playerGrads) return _playerGrads;
    var g = {};
    g.track = ctx.createLinearGradient(0, 18, 0, 25);
    g.track.addColorStop(0, '#2a2f2c');
    g.track.addColorStop(0.55, '#151817');
    g.track.addColorStop(1, '#070808');
    g.hull = ctx.createLinearGradient(0, 5, 0, 20);
    g.hull.addColorStop(0, '#ffe09c');
    g.hull.addColorStop(0.42, '#e7953c');
    g.hull.addColorStop(0.78, '#b9521d');
    g.hull.addColorStop(1, '#512724');
    g.collar = ctx.createLinearGradient(16, 8, 21, 15);
    g.collar.addColorStop(0, '#ffd484');
    g.collar.addColorStop(1, '#824921');
    g.cupola = ctx.createLinearGradient(0, 4, 0, 11);
    g.cupola.addColorStop(0, '#ffdf91');
    g.cupola.addColorStop(1, '#864123');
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
    _playerGrads = g;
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
  var PLAYER_TRACK_RUN = 12.8;
  var PLAYER_TRACK_RADIUS = 2.65;
  var PLAYER_TRACK_LENGTH = PLAYER_TRACK_RUN * 2 + Math.PI * PLAYER_TRACK_RADIUS * 2;
  var PLAYER_TRACK_LINKS = 24;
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
  function playerTrackPoint(distance) {
    var run = PLAYER_TRACK_RUN, radius = PLAYER_TRACK_RADIUS;
    var arc = Math.PI * radius;
    var d = ((distance % PLAYER_TRACK_LENGTH) + PLAYER_TRACK_LENGTH) % PLAYER_TRACK_LENGTH;
    if (d < run) return { x: 4.6 + d, y: 21.7 - radius, angle: 0 };
    d -= run;
    if (d < arc) {
      var angle = d / radius - Math.PI * 0.5;
      return { x: 17.4 + Math.cos(angle) * radius, y: 21.7 + Math.sin(angle) * radius, angle: angle + Math.PI * 0.5 };
    }
    d -= arc;
    if (d < run) return { x: 17.4 - d, y: 21.7 + radius, angle: Math.PI };
    d -= run;
    var angle = d / radius + Math.PI * 0.5;
    return { x: 4.6 + Math.cos(angle) * radius, y: 21.7 + Math.sin(angle) * radius, angle: angle + Math.PI * 0.5 };
  }

  function drawPlayerTracks() {
    var a = playerTrackAnim;
    var pitch = PLAYER_TRACK_LENGTH / PLAYER_TRACK_LINKS;
    ctx.save();
    // The body caller already mirrored the hull. This symmetric assembly
    // keeps its own world-facing frame, including its top-left metal light.
    if (player.dir < 0) { ctx.translate(PLAYER_W, 0); ctx.scale(-1, 1); }
    // Keep the original compact, dark track housing and plain wheel faces.
    ctx.fillStyle = ensurePlayerGrads().track;
    roundRect(ctx, 1.3, 18.3, 19.4, 6.8, 2.2, true);
    ctx.strokeStyle = '#050606';
    ctx.lineWidth = 1;
    roundRect(ctx, 1.3, 18.3, 19.4, 6.8, 2.2, false, true);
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
        var pt = playerTrackPoint(link * pitch + a.travel + offset);
        var light = -Math.sin(pt.angle) * 0.45 + Math.cos(pt.angle) * 0.8;
        ctx.save(); ctx.translate(pt.x, pt.y); ctx.rotate(pt.angle);
        // Low-contrast tread marks carry the motion without bright metal
        // plates competing with the hull. The five wheels cover the web.
        ctx.fillStyle = light > 0.35 ? '#3c413c' : '#2a2f2c';
        ctx.fillRect(-pitch * 0.36, -0.42, pitch * 0.72, 0.84);
        ctx.restore();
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
    ctx.restore();
  }

  // The rig body draw pass (track bed, hull, cupola, stack, lamp), factored
  // out of drawPlayer so the rotation smear ghosts can re-run the exact same
  // draw path with an angle + alpha override. Expects the caller to have set
  // up the full body transform (translate + tilt + squash + flip); the drill
  // assembly is NOT part of this pass, it stays world-space in drawPlayer.
  function drawPlayerRigBody(t, suspension) {
    var pgrad = ensurePlayerGrads();

    // Rigid running gear stays planted while the sprung hull settles.
    drawPlayerTracks();

    ctx.save();
    ctx.translate(11 + drillAnim.shift, 18 + (suspension || 0) + drillAnim.dip);
    ctx.rotate(drillAnim.pitch);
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
    var power = rigLamp.power;
    ctx.save();
    ctx.globalAlpha *= 0.24 + 0.41 * power;
    ctx.lineWidth = 0.65;
    ctx.strokeStyle = '#ffe2a5';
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
    ctx.rotate(rigLamp.aim);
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
    drawPlayerRigBody(t, suspension);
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
    var headX = drillAnim.reach;
    var radius = drillToothRadius(level) * (0.90 + 0.10 * drillAnim.extension);

    ctx.save();
    ctx.translate(pivotWorldX, pivotWorldY);
    ctx.rotate(armAngle);
    drawDrillRam(ctx, level, headX, upgrades.heatLevel > 0);
    drawDrillHead(ctx, level, headX, 0, radius, drillAnim.coneSpin, armAngle);

    // The lamp stays fixed to the cab. Its reflection crosses the hub
    // independently of the teeth, with no pulsing or flashing highlights.
    if (level < 6 && rigLamp.power > 0 && !gameOver) {
      var lx = rigLamp.x - pivotWorldX, ly = rigLamp.y - pivotWorldY;
      var ca = Math.cos(armAngle), sa = Math.sin(armAngle);
      var glint = Math.atan2(ly * ca - lx * sa, lx * ca + ly * sa - headX);
      ctx.globalAlpha *= rigLamp.power * 0.38;
      ctx.strokeStyle = '#ffe6b0';
      ctx.lineWidth = 0.57;
      ctx.beginPath();
      ctx.arc(headX, 0, radius * 0.46, glint - 0.78, glint + 0.78);
      ctx.stroke();
    }
    ctx.restore();
  }
