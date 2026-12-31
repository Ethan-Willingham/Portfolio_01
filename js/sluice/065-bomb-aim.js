  // A live stick is still in play. Tap it to fire, or sweep from it in
  // the direction of a throw. The wick and gravity never stop for aiming.
  var bombAim = null;

  function bombAimStart(x, y, id) {
    if (bombAim || !liveBombs.length) return false;
    var b = bombUnderPointer(x, y);
    if (!b) return false;
    bombAim = {charge:b, id:id, x:x, y:y, vx:0, vy:0, moved:false};
    return true;
  }

  function bombAimMove(x, y, id) {
    var aim = bombAim;
    if (!aim || id !== aim.id) return false;
    var dx = x - aim.x, dy = y - aim.y, length = Math.hypot(dx, dy);
    if (length >= (isMobile ? 12 : 7)) aim.moved = true;
    // A level flick gives a low, skipping arc. A downward one can
    // drive a bundle into the face below, triggering its impact fuse.
    var k = Math.min(isMobile ? 4 : 2.9, 490 / Math.max(1, length));
    aim.vx = dx * k;
    aim.vy = dy * k - Math.min(108, Math.abs(aim.vx) * .54);
    return true;
  }

  function bombAimEnd(id, cancel) {
    var a = bombAim;
    if (!a || id !== a.id) return;
    bombAim = null;
    if (cancel || gamePaused || gameOver || gameWon || bathMode || bathFading || p3Pane ||
        cargoManifestOpen || ledgerOpen || lunarActive || mobileLandscapeBlocked || itemWheel.open) return;
    var b = a.charge;
    if (!a.moved) { b.boomNow = true; return; }
    if (Math.hypot(a.vx, a.vy) < 30) return;
    b.vx = a.vx; b.vy = a.vy;
    b.resting = false; b.bank = null; b.angVel = b.vx * .043; b.sampleT = 0;
    sfxPlay('bomb-throw', {pan:sfxPanAt(b.x), gain:.76, rate:1.16});
  }

  // Forecast the first contact only. Use the projectile integrator on a
  // copy so the prediction cannot play impact sounds or alter the fuse.
  function drawBombAim() {
    var a = bombAim;
    if (!a || !a.moved || Math.hypot(a.vx, a.vy) < 30) return;
    var b = Object.assign({}, a.charge, {vx:a.vx, vy:a.vy, angVel:a.vx*.043, resting:false, preview:true});
    var wait = 0, dt = 1/60, until = Math.min(1.1, b.fuseT);
    ctx.save();
    ctx.fillStyle = '#fff2c8'; ctx.lineWidth = 1; ctx.strokeStyle = '#583219';
    for (var t = 0; t < until; t += dt) {
      bombStep(b, dt);
      wait -= dt;
      if (wait <= 0 || b.contact) {
        ctx.globalAlpha = .94 - .48 * t;
        ctx.beginPath(); ctx.arc(b.x, b.y, b.contact ? 3.3 : 1.65, 0, Math.PI * 2);
        ctx.stroke(); ctx.fill();
        wait = .046;
      }
      if (b.contact) break;
    }
    ctx.restore();
  }

  // A long throw can put the fuse behind the bottom instruments or the
  // touch wheel. Only nudge the view when needed, then ease back after
  // the burst. The rig always stays within the middle half of the view.
  function bombFrameTarget(x, y) {
    var b = liveBombs[liveBombs.length - 1], weight = 1;
    if (!b) {
      var ex = explosions[explosions.length - 1];
      if (!ex || !ex.blast || ex.t >= .76) return null;
      weight = Math.min(1, (.76 - ex.t) / .46);
      b = {x:ex.cx, y:ex.cy};
    }
    var right = viewW - 28, bottom = viewH - consoleHeight(true) - 26;
    if (isMobile) right = Math.min(right, DPAD_CX - DPAD_SIZE * .94 - 24);
    var dx = b.x - x - right / worldScale;
    if (dx < 0) dx = Math.min(0, b.x - x - 30 / worldScale);
    var dy = Math.max(0, b.y - y - bottom / worldScale);
    return {x:weight * Math.min(screenW * .23, Math.max(-screenW * .23, dx)),
      y:weight * Math.min(screenH * .23, dy)};
  }
