  // Bath-born guests take the dusk wind home. The local resident and creatures
  // hatched in the mine are separate populations. Only a discharged guest (or
  // a surface visitor from a save that predates journeys) gets a travel clock.
  function migrationJoin(b, identity) {
    var data = identity.journey;
    var legacy = data === undefined && identity.id > 0 && identity.home !== undefined &&
      Number.isFinite(identity.y) && identity.y < (SKY_ROWS + 4) * TILE;
    if (!identity.bathed && !legacy && !Array.isArray(data)) return;
    function read(i) {
      return data && Number.isFinite(data[i]) ? Math.max(0, Math.min(3600, data[i])) : 0;
    }
    b.surfaceSlime.journey = {
      age: read(0), quiet: read(1), flight: read(2), lift: 0, wind: 0, rise: 0, touched: 0
    };
  }

  function migrationPlaying(b, j) {
    if (b._grabbed || b._carried || (surfaceSlimeGrip && surfaceSlimeGrip.body === b)) return true;
    if (b._plyMs && b._plyMs !== j.touched) { j.touched = b._plyMs; return true; }
    if (bathMode || !player || !jelloBodyOnCamera(b)) return false;
    if (b._softRigContactFrame === jelloFrameNo) return true;
    var dx = b.cx - player.x - PLAYER_W / 2, dy = b.cy - player.y - PLAYER_H / 2;
    if (Math.abs(dx) < 45 && Math.abs(dy) < 53) return true;
    if (p4Fan.power > 0.05 && p4FanForce(b.cx, b.cy) > 0.02) return true;
    if (p3Jet.armed && p3Jet.force > 0.05) {
      var c = Math.cos(p3Jet.angle), s = Math.sin(p3Jet.angle), along = dx * c + dy * s;
      if (along > -24 && along < 330 && Math.abs(dx * s - dy * c) < 52) return true;
    }
    return false;
  }

  function migrationHeadroom(b) {
    var row = Math.floor(b.cy / TILE);
    if (row > SKY_ROWS + 4) return false;
    for (var r = SKY_ROWS; r <= row; r++) {
      if (tileAt(r, Math.floor(b.cx / TILE))) return false;
    }
    return true;
  }

  function migrationTick(dt) {
    if (!ENABLE_JELLO || softPlayEnabled || gamePaused || gameOver || gameWon ||
        shopState !== 'closed' || !(dt > 0) || !jelloBodies.length) return;
    dt = Math.min(dt, 0.05);
    var queued = bathGuests.some(function (g) { return g.st === 'exit' && g.t > 2; });
    // The landing windows can fill up well before the lattice budget does.
    // Let older groups go first if a guest has been waiting for a clear door.
    var high = jelloBodies.length >= JELLO_MAX_BODIES - 4 || jelloCount > JELLO_MAX_POINTS - 300;
    var wave = 0, removed = false;
    for (var i = 0; i < jelloBodies.length; i++) {
      var b = jelloBodies[i], m = b.surfaceSlime, j = m && m.journey;
      if (!j) continue;
      j.age += dt;
      if (migrationPlaying(b, j)) {
        if (j.lift) surfaceSlimeDetach(b, 0.5);
        j.quiet = j.flight = j.lift = 0;
        continue;
      }
      j.quiet += dt;
      var near = !bathMode && jelloBodyOnCamera(b);
      if (!j.flight) {
        var dusk = timeOfDay >= 0.714 + m.seed * 0.016 && timeOfDay < 0.81;
        var atDoor = queued && Math.abs(b.cx - (banyaDoorX0 + banyaDoorX1) / 2) < 200;
        if (wave >= 5 || j.quiet < 14 || j.age < 25 + 13 * m.seed) continue;
        if (!dusk && !high && !atDoor && j.age < DAY_CYCLE_SECONDS * 1.15) continue;
        // Never pull a guest through a ceiling. Keep underground visitors
        // unless the solver is full and their area is no longer being played.
        if (!migrationHeadroom(b) && !(high && !near)) continue;
        if (near && (Math.hypot(b.vx,b.vy) * JELLO_TIMESCALE > 63 || m.climb)) continue;
      }
      wave++;
      j.flight += dt;
      if ((!near && j.flight > 10 + 2 * m.seed) || b.cy < -TILE * 150) {
        // Before updateJello builds its active set, just like a bath recall.
        jelloBodies.splice(i--, 1);
        removed = true;
        continue;
      }
      if (!near) { j.lift = 0; continue; }
      if (!j.lift) surfaceSlimeDetach(b, 0.5);
      m.detach = 0.5;
      b.sleeping = false; b.sleepFrames = 0;
      var u = Math.min(1, j.flight / (2.5 + m.seed));
      j.lift = u * u * (3 - 2 * u);
      p4AirAt(b.cx, b.cy);
      var phase = m.seed * 43 + j.flight * 1.65;
      j.wind = 0.54 * p4AirX + 16 * Math.cos(phase);
      j.rise = 89 + 37 * m.seed + 9 * Math.sin(phase) - 0.19 * p4AirY;
      // A narrow ledge can trap a shoulder. Rest, then try on a later wind.
      if (j.flight > 10 && b.cy > (SKY_ROWS - 2) * TILE) {
        j.flight = j.quiet = j.lift = 0;
      }
    }
    if (removed) jelloCount = jelloTotalPoints();
  }

  // Each material point feels the same moving air as snow. Gas collects
  // towards the upper skin, letting a heavy lower edge peel off the ground.
  // Inject acceleration through the Verlet history before the normal solve.
  function migrationLift(b, h) {
    var j = b.surfaceSlime.journey;
    if (b._grabbed || b._carried) return;
    var dt = h / JELLO_TIMESCALE, k = j.lift * dt * dt;
    var lift = JELLO_GRAVITY + 3.6 * (j.rise + b.vy * JELLO_TIMESCALE);
    var wind = 2.7 * (j.wind - b.vx * JELLO_TIMESCALE);
    var top = 3.2 * (1 - j.lift * 0.67);
    for (var i = 0; i < b.n; i++) {
      b.ox[i] -= k * wind;
      b.oy[i] += k * (lift + top * (b.cy - b.py[i]));
    }
  }

  // Drawn inside the live gel outline ahead of its eye. A stroke is lit on
  // the side facing the sky, so even the tiniest inclusions read as hollow.
  function migrationBubbles(b) {
    var m = b.surfaceSlime, j = m.journey, r = m.radius;
    var t = j.flight, brightness = Math.min(1, t * 1.8);
    ctx.save();
    ctx.lineWidth = 0.8;
    for (var k = 0; k < 17; k++) {
      var phase = k * 4.863 + m.seed * 35, v = (t * (0.44 + 0.19 * Math.cos(phase)) + k * 0.23) % 1;
      var x = b.cx + r * (0.73 * Math.cos(phase) + 0.1 * Math.sin(phase + 8 * v));
      var y = b.cy + r * (0.91 - 1.9 * v);
      var size = 0.9 + (k % 4) * 0.48 + v;
      ctx.globalAlpha = brightness * Math.sin(v * Math.PI) * 0.82;
      ctx.beginPath(); ctx.arc(x,y,size,0,Math.PI*2);
      ctx.strokeStyle = '#f8fff3'; ctx.stroke();
      ctx.beginPath(); ctx.arc(x - size * 0.35,y - size * 0.36,size * 0.32,0,Math.PI*2);
      ctx.fillStyle = '#fffadd'; ctx.fill();
    }
    ctx.restore();
  }

  function migrationSky() {
    if (bathMode || softPlayEnabled || !ENABLE_JELLO || cam.y > (SKY_ROWS + 5) * TILE) return;
    ctx.save();
    for (var i = 0; i < jelloBodies.length; i++) {
      var b = jelloBodies[i], m = b.surfaceSlime, j = m && m.journey;
      if (!j || !j.lift || !jelloBodyOnCamera(b)) continue;
      var hue = 'hsl(' + m.hue + ',75%,82%)', radius = m.radius;
      var glow = ctx.createRadialGradient(b.cx,b.cy,radius*.7,b.cx,b.cy,radius*2.5);
      glow.addColorStop(0, hue); glow.addColorStop(1, 'hsla(' + m.hue + ',75%,82%,0)');
      ctx.globalAlpha = j.lift * .32; ctx.fillStyle = glow;
      ctx.fillRect(b.cx-radius*2.5,b.cy-radius*2.5,5*radius,5*radius);
      for (var p = 0; p < 11; p++) {
        var v = (j.flight * .94 + p * .341) % 1, a = p * 5.94 + m.seed * 13;
        var x = b.cx + Math.sin(a + v * 1.9) * (radius + 13 * v) - j.wind * v * .36;
        var y = b.cy + radius * .52 + v * Math.min(111,Math.max(0,(SKY_ROWS*TILE-b.cy)*.6));
        if (y > SKY_ROWS * TILE - 2) continue;
        ctx.globalAlpha = j.lift * (1-v) * .93;
        ctx.beginPath(); ctx.arc(x,y,.8 + (p % 3) * .85,0,Math.PI*2);
        ctx.strokeStyle = hue; ctx.lineWidth = 1.2; ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Later arrivals keep a stable name through a recall or a save.
  function migrationName(id) {
    var onset = ['Lu','Ne','Bo','Ka','Ti','Ru','Mi','Su','Pe','Do','Ta','Ke','No','Fa','Pi','Na',
                 'Ro','Lo','Va','Mo','Se','Nu','Li','To','Ve','Wi','Ko','Pa','Ki','Si','Ma','Tu'];
    var tail = ['mi','ri','na','no','lu','la','lio','nie','li','ko','ma','lae','to','sy','lo','nu',
                'rie','noa','riq','lin','sa','bo','vee','jo','va','sha','tie','su','be','me','ru','ke'];
    var n = Math.floor(id) - 16, code = (n * 397 + 86) % 1024;
    var name = onset[code % 32], extra = Math.floor(n / 1024);
    while (extra > 0) { name += onset[(extra - 1) % 32].toLowerCase(); extra = Math.floor((extra - 1) / 32); }
    return name + tail[Math.floor(code / 32)];
  }
