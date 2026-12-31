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
    b.resting = false; b.angVel = b.vx * .033;
    sfxPlay('bomb-throw', {pan:sfxPanAt(b.x), gain:.76, rate:1.16});
  }

  // Forecast the first contact only. Use the projectile integrator on a
  // copy so the prediction cannot play impact sounds or alter the fuse.
  function drawBombAim() {
    var a = bombAim;
    if (!a || !a.moved || Math.hypot(a.vx, a.vy) < 30) return;
    var b = Object.assign({}, a.charge, {vx:a.vx, vy:a.vy, resting:false, preview:true});
    var wait = 0, dt = 1/60, until = Math.min(1.1, b.fuseT);
    ctx.save();
    ctx.fillStyle = '#fff2c8'; ctx.lineWidth = 1; ctx.strokeStyle = '#583219';
    for (var t = 0; t < until; t += dt) {
      b.armT += dt;
      bombWaterDrag(b, dt);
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
