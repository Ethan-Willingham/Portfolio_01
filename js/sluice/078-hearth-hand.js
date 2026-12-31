  /* ---- Easy drops and aimed strikes use the same bed as direct handling. ---- */
  function hearthEmptyNotice(material) {
    return material === 'coal' ? 'Out of coal. Restock in Build or mine more in the valley.' :
      'Out of ' + hearthMaterial(material).label.toLowerCase() + '. Choose another piece or mine more.';
  }
  function hearthReleaseFuel(at, vx, vy) {
    var bed = hearthBeds.boiler, material = hearthHand.material;
    if (bed.chunks.length >= HEARTH_CAP) {
      bathSetNotice('The grate is full. Rake the ash or return cold pieces.'); return false;
    }
    if (hearthMaterialCount(material) < 1) {
      hearthHand.mode = 'hand';
      bathSetNotice(hearthEmptyNotice(material));
      return false;
    }
    var body = hearthDropMaterial('boiler', at.x, at.y, material, hearthHandPreview());
    if (!body) { bathSetNotice('Drop the piece inside the firebox.'); return false; }
    body.vx = hearthNumber(vx, 0, -440, 440); body.vy = hearthNumber(vy, 0, -360, 440);
    body.spin = body.vx * 0.018;
    hearthHand.preview = null; bathNoticeT = 0;
    // Exhausting a stack must give the hand back to the player. A ghost
    // with no stock would intercept attempts to pick up the piece just placed.
    if (!hearthMaterialCount(material) || bed.chunks.length >= HEARTH_CAP) hearthHand.mode = 'hand';
    sfxPlay('metal-latch', { gain: .14, rate: 1.22, pan: -.28 }); saveNow('hearth-place');
    return true;
  }
  function hearthQuickFuel() {
    if (!bathMode || bathFading || gamePaused) return false;
    hearthRoomLayout(); // Refresh the curved copper ceiling before a keyboard drop.
    var bed = hearthBeds.boiler, piece = hearthHandPreview(), aim = hearthDropX();
    // Stagger the first three starts so several fast taps form a loose cluster.
    // Throw slightly inwards and leave gravity, spin and contact to the solver.
    var side = bed.chunks.length % 2 ? 1 : -1;
    var spread = bed.chunks.length < 3 ? (bed.chunks.length - 1) * 25 : side * 19;
    var start = { x: aim + spread, y: HEARTH_TOP + piece.r + 4 };
    if (!hearthPlacementValid(start)) {
      start.x = aim;
      if (!hearthPlacementValid(start)) { bathSetNotice('Make room in the firebox.'); return false; }
    }
    return hearthReleaseFuel(start, (aim - start.x) * 2 + (piece.seed - 0.5) * 16, 24 + piece.seed * 28);
  }
  function hearthQuickStrike() {
    if (!bathMode || bathFading || gamePaused) return false;
    var box = hearthRoomLayout().box, bed = hearthBeds.boiler;
    var target = null, best = Infinity, alreadyLit = false;
    for (var i = 0; i < bed.chunks.length; i++) {
      var b = bed.chunks[i];
      if (b.held || b.ash || !(b.fuel > 0) || hearthMaterial(b.material).role !== 'fuel') continue;
      if (b.lit) { alreadyLit = true; continue; }
      var score = b.y - b.r + Math.abs(b.x - HEARTH_WIDTH / 2) * 0.45;
      if (score < best) { target = b; best = score; }
    }
    if (!target) {
      bathSetNotice(alreadyLit ? 'The fire is lit. Use the bellows for more heat.' : 'Add fuel to the firebox first.');
      return false;
    }
    // Find headroom under the actual copper. For a piece still in flight,
    // cast close to its top face and give the sparks its initial velocity.
    var x = target.x, y = target.y - target.r - 84;
    while (y < target.y && !hearthChamberContains(x, y, 0)) y += 4;
    if (!hearthCastSparks({ x: box.x + x * box.w / HEARTH_WIDTH,
      y: box.y + (y - HEARTH_TOP) * box.h / HEARTH_HEIGHT }, 32, 0, target)) return false;
    bed.strike = { x: x, y: y, time: bed.time };
    bathNoticeT = 0;
    return true;
  }
  function hearthDrawQuickStrike(c, box) {
    var bed = hearthBeds.boiler, strike = bed.strike;
    if (!strike) return;
    var t = (bed.time - strike.time) / 0.42;
    if (t >= 1) return;
    var scale = Math.max(0.65, Math.min(1.25, box.w / HEARTH_WIDTH * 1.3));
    c.save();
    c.translate(box.x + strike.x * box.w / HEARTH_WIDTH, box.y + (strike.y - HEARTH_TOP) * box.h / HEARTH_HEIGHT);
    c.rotate(-0.45 + 0.75 * (1 - Math.exp(-10 * t)));
    c.globalAlpha = Math.min(1, (1 - t) * 2.1);
    hearthDrawStriker(c, -8 * scale, (-3 - 16 * t * t) * scale, scale, 1.65 - 3 * Math.exp(-12 * t));
    c.restore();
  }
