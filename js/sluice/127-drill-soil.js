  // A scoop through loose earth. The same contour cuts the standing face,
  // the saved notch and the sheet of soil that rolls back during travel.
  // +u points into the bank, +v across it. Only the rim is displaced.
  function drawSoilCut(s, f, moving, patch) {
    var advance = moving ? player.drillGlideTraveled : 0;
    var open = moving ? mtnEase(0, 0.118, s.released) : 0;
    if (moving && (!s.texture || advance >= TILE)) return;
    var v = f.v + open * ((s.frontV == null ? f.v : s.frontV) - f.v);
    var bit = f.radius || 6.3;
    var radius = bit + 0.4 + 0.82 * f.progress + 5.7 * open;
    var depth = (f.feed + bit) * f.bite;
    var nose = moving ? Math.max(depth, s.frontU + bit * 0.97) : depth;
    // The roof and floor pivots have different offsets. Keep a round cap
    // on both until the bank fades, even when the piston retracts early.
    var lip = moving ? Math.max(0, Math.min(advance + open * 3.2, nose - bit * 0.82)) : 0;
    // Trace around the circular end of the tool. Sample at equal angles
    // so the shoulders are just as round as the end, even on long cuts.
    var bank = new Path2D(), span = Math.max(0, nose - lip), cap = Math.min(span, radius);
    var root = nose - cap, flare = open * 2.25;
    if (moving) {
      bank.moveTo(lip + open * s.grain[0], -24);
      bank.lineTo(lip + open * s.grain[2], v - radius - flare);
      bank.quadraticCurveTo(lip, v - radius, root, v - radius);
    } else {
      // The tapered shoulders cross the organic bank. Do not stroke a
      // rectangle along the rest of the face when the cutter withdraws.
      bank.moveTo(-6, v - radius - 2.3);
      bank.quadraticCurveTo(-1, v - radius, root, v - radius);
    }
    for (var i = 1; i <= 16; i++) {
      var angle = Math.PI * i / 16, across = -Math.cos(angle);
      var rough = (0.45 + open * 0.84) * s.grain[i] * Math.sin(angle);
      var u = root + (cap + rough) * Math.sin(angle);
      var y = v + (radius + rough) * across;
      var mid = angle - Math.PI / 32, chip = Math.abs(s.grain[i - 1]) * 0.66;
      bank.quadraticCurveTo(root + (cap - chip) * Math.sin(mid), v - (radius - chip) * Math.cos(mid), u, y);
    }
    if (moving) {
      bank.quadraticCurveTo(lip, v + radius, lip + open * s.grain[14], v + radius + flare);
      bank.lineTo(lip + open * s.grain[16], 24);
    } else bank.quadraticCurveTo(-1, v + radius, -6, v + radius + 2.3);
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    var pad = moving ? 4 : 0;
    var mouth = moving || s.moon ? 0 : 6;
    ctx.beginPath(); ctx.rect(-mouth, -16 - pad, TILE + pad + mouth, TILE + 2 * pad); ctx.clip();
    if (moving) {
      var rim = new Path2D(bank);
      // The collision tile is already empty. Reveal that real tunnel from
      // the cutter backwards, carrying the original dirt right to the rim.
      rim.lineTo(TILE + pad, 24); rim.lineTo(TILE + pad, -24); rim.closePath();
      ctx.save();
      ctx.clip(rim);
      ctx.globalAlpha = 1 - mtnEase(21, 31.8, advance);
      ctx.drawImage(cutStamp, -pad, -16 - pad, TILE + 2 * pad, TILE + 2 * pad);
      ctx.restore();
    } else {
      openDrillCut(s, bank, depth, patch);
    }
    ctx.lineJoin = 'round';
    ctx.globalAlpha = moving ? 1 - mtnEase(20, 31.8, advance) : f.bite;
    if (moving) {
      var margin = 1.7 + 1.6 * open;
      ctx.beginPath(); ctx.rect(0, v - radius - margin, TILE, radius * 2 + margin * 2); ctx.clip();
    }
    // Fade the disturbed soil into the original rock-free lip.
    function soilEdge(color, width) {
      if (moving) {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(bank);
        return;
      }
      var tint = ctx.createLinearGradient(0, 0, Math.max(2.8, depth * .62), 0);
      tint.addColorStop(0, 'transparent'); tint.addColorStop(1, color);
      ctx.strokeStyle = tint;
      ctx.lineWidth = width; ctx.stroke(bank);
    }
    soilEdge(s.dark, 1.9);
    ctx.translate(0.6, 0);
    soilEdge(s.mid, 1.28);
    ctx.globalAlpha *= moving ? 0.49 - 0.22 * open : 0.36;
    ctx.translate(0.56, 0);
    soilEdge(s.edge, 0.62);
    ctx.restore();
  }

  // Round, two-tone clods tumble rather than throwing sharp stone facets.
  function drawSoilClod(p, size) {
    ctx.rotate(p.vx * p.t * 0.23);
    ctx.scale(size, size * (0.56 + 0.47 * p.shape));
    var split = p.shape * 0.64;
    ctx.fillStyle = p.soil.dark;
    ctx.beginPath(); ctx.moveTo(-0.85, 0.28);
    ctx.quadraticCurveTo(-0.9, -0.6, -0.13, -0.69);
    ctx.lineTo(0.23, -0.42 - split * 0.5);
    ctx.quadraticCurveTo(1.03, -0.34, 0.77, 0.24);
    ctx.lineTo(0.24, 0.67); ctx.lineTo(-0.42, 0.48); ctx.fill();
    ctx.fillStyle = p.shape > 0.66 ? p.soil.edge : p.soil.mid;
    ctx.beginPath(); ctx.moveTo(-0.85, 0.28);
    ctx.quadraticCurveTo(-0.9, -0.6, -0.13, -0.69);
    ctx.lineTo(0.23, -0.42 - split * 0.5); ctx.lineTo(0.67, -0.25);
    ctx.lineTo(0.26, 0.23); ctx.fill();
    if (p.shape < 0.4) {
      ctx.fillStyle = p.soil.edge;
      ctx.fillRect(-0.5, -0.52, 0.58, 0.26);
      ctx.fillRect(1.24, -0.82, 0.44, 0.36);
    }
  }
