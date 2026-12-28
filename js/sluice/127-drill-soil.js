  // Sample the cut at fixed positions across the face. Each slice loses
  // material to the teeth and to the two banks breaking away behind them.
  // The inputs only advance, even as the piston backs off between hits.
  // Reconstruct the very same edge from an interrupted stroke or a save.
  function drillFront(s, f, advance) {
    var p = f.progress, bit = f.radius || (s.soil ? 6.3 : 6.4);
    var depth = Math.max(0, f.feed + bit) * f.bite;
    var tip = drillLane(f.v, p), lo = Math.min(f.v, tip), hi = Math.max(f.v, tip);
    // Evaluate each shoulder only once. In rock, flakes break away
    // along short facets. Loose earth rolls back in a continuous wave.
    function spread(lag) {
      return s.soil ? mtnEase(0.21, 0.96, p) :
        0.46 * mtnEase(0.20 + lag, 0.40 + lag, p) +
        0.36 * mtnEase(0.45 - lag, 0.66 - lag, p) +
        0.18 * mtnEase(0.68 + lag, 0.89 + lag, p);
    }
    var first = spread(0), second = spread(0.10);
    var open = mtnEase(0, 1.04, advance);
    var front = [];
    for (var i = 0; i <= 16; i++) {
      var y = i * 2 - 16, grain = s.grain[i];
      // The cutter sweeps back towards the centreline. Preserve the
      // entrance side of the sweep when the hub moves away from it.
      var d = Math.max(0, lo - y, y - hi);
      var cap = bit - Math.sqrt(Math.max(0, bit * bit - d * d)) + 5 * Math.max(0, d - bit);
      var widening = (y < 0) === (s.grain[0] < 0) ? first : second;
      var bank = (0.21 - 0.17 * widening) * y * y + (1 - widening) * 6;
      // Ease into the organic tunnel walls without tracing the grid.
      var rim = Math.max(0, Math.abs(y) - 13);
      bank += 0.94 * rim * rim;
      var chip = grain * (s.soil ? 0.72 : 1.65);
      var u = f.progress > 0 ? depth - Math.min(cap, bank) + chip : -6;
      // The back wall in a lunar pocket gives way before the fracture.
      // The valley has the track glide to finish this last stretch.
      if (s.moon) u += mtnEase(0.78, 1, p) * Math.max(0, 31 - u);
      if (advance) {
        u += (36 + chip - u) * open;
        u = Math.max(u, -6 + advance * (42 + chip));
      }
      front.push(Math.max(-6, u));
    }
    return front;
  }

  // The open side of this line always closes outside the tile. Keep that
  // closure off the stroke, even when the cut reaches both side walls.
  function drillContour(s, f, advance) {
    if (s.parked && s.contour) return s.contour;
    var u = drillFront(s, f, advance), path = new Path2D();
    path.moveTo(-6, -20);
    path.lineTo(u[0], -20);
    path.lineTo(u[0], -16);
    for (var i = 1; i <= 16; i++) {
      var y = 2 * i - 16;
      if (s.soil) path.quadraticCurveTo(u[i - 1], y - 2, (u[i - 1] + u[i]) * 0.5, y - 1);
      else path.lineTo(u[i], y);
    }
    path.lineTo(u[16], 16);
    path.lineTo(u[16], 20);
    path.lineTo(-6, 20);
    if (s.parked) s.contour = path;
    return path;
  }

  function drawSoilCut(s, f, moving, patch) {
    var advance = moving ? player.drillGlideTraveled / TILE : 0;
    if (moving && (!s.texture || advance >= 0.96)) return;
    // A nearly severed block can break from a fresh side before the
    // wheel left any mark on it. Do not invent work at that entrance.
    if (moving && !s.mark) f = {progress:0, bite:0, feed:0, v:s.axis};
    var bank = drillContour(s, f, advance);
    var depth = (f.feed + (f.radius || 6.3)) * f.bite;
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    var pad = moving ? 4 : 0;
    var mouth = moving || s.moon ? 0 : 6;
    ctx.beginPath(); ctx.rect(-mouth, -16 - pad, TILE + pad + mouth, TILE + 2 * pad); ctx.clip();
    if (moving) {
      // The collision tile has cleared. Keep only the original material
      // ahead of the wheel, including the irregular edge of the next tile.
      var rim = new Path2D(bank);
      rim.rect(-6, -20, TILE + 10, 40);
      ctx.save();
      ctx.clip(rim, 'evenodd');
      ctx.globalAlpha = 1 - mtnEase(0.66, 0.95, advance);
      ctx.drawImage(cutStamp, -pad, -16 - pad, TILE + 2 * pad, TILE + 2 * pad);
      ctx.restore();
    } else {
      openDrillCut(s, bank, depth, patch);
    }
    ctx.beginPath(); ctx.rect(0, -16, TILE, TILE); ctx.clip();
    ctx.lineJoin = 'round';
    ctx.globalAlpha = f.bite * (1 - mtnEase(0.55, 0.91, advance));
    function soilEdge(color, width) {
      var tint = ctx.createLinearGradient(0, 0, Math.max(2.8, depth * .62), 0);
      tint.addColorStop(0, 'transparent'); tint.addColorStop(1, color);
      ctx.strokeStyle = tint;
      ctx.lineWidth = width; ctx.stroke(bank);
    }
    soilEdge(s.dark, 1.9);
    ctx.translate(0.6, 0);
    soilEdge(s.mid, 1.28);
    ctx.globalAlpha *= 0.36;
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
