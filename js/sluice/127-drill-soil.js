  // Sample the cut at fixed positions across the face. Each slice loses
  // material to the teeth and to the two banks breaking away behind them.
  // The inputs only advance, even as the piston backs off between hits.
  // Reconstruct the very same edge from an interrupted stroke or a save.
  function drillFront(s, f, advance) {
    var p = f.progress, bit = f.radius || (s.soil ? 6.3 : 6.4);
    // A wheel and a retired auger can have the same radius. Old slots
    // keep the original point until the wheel actually touches that face.
    var narrow = bit <= 7.4;
    var depth = Math.max(0, f.feed + bit) * f.bite;
    // Only the rigid drum starts its stroke partly inside the rock.
    if (!narrow) depth *= mtnEase(0, s.soil ? .19 : .095, p);
    var front = [];
    for (var i = 0; i <= 16; i++) {
      var y = i * 2 - 16, grain = s.grain[i], d = Math.abs(y - f.v);
      var side = y < f.v ? s.grain[2] : s.grain[14];
      var split = mtnEase(.12 + side * .095, .86 + .08 * grain, p);
      var shear = mtnEase(.25 + .17 * side, .48 + .16 * side, p);
      var u, chip = grain * (s.soil ? 1.05 : 1.36);
      if (narrow) {
        // Preserve pilot holes when resuming a saved cut. The wheel's
        // rounded edge can take more material, never put it back.
        var pilot = mtnEase(1, 3, d) * 2.2;
        var cone = (d - .65 - split * 3.6) * 2.08;
        chip *= .063 + .937 * mtnEase(5, 7, d);
        var shoulder = Math.max(0, d - bit) * 8;
        var flake = mtnEase(bit * .6, bit + 1.8, d) * (split * 2.4 + shear * (1.8 + side));
        var inset = Math.max(pilot, cone + shoulder - flake);
        if (f.wheel) {
          var rim = bit - Math.sqrt(Math.max(0, bit * bit - d * d));
          inset = Math.min(inset, rim + 5 * Math.max(0, d - bit));
        }
        u = p > 0 ? depth - inset + chip : -6;
      } else {
        // First the rounded tracks of the outer teeth, then uneven
        // wedges letting go on either side. Each shoulder has its own
        // threshold. A returning tool follows the same bedding planes.
        var frac = Math.min(1, d / bit);
        var edge = bit * .49 * (1 - Math.sqrt(1 - frac * frac));
        var widen = 1.25 + (2.7 + .8 * side) * split + (1.42 + .43 * grain) * shear;
        var outer = Math.max(0, d - bit + .47);
        var loss = Math.min(1, outer / widen);
        u = p > 0 ? (depth + 4) * (1 - loss * loss) - 4 - edge + chip : -6;
        u += frac * frac * (split * (1.4 + .7 * grain) + shear * (1.05 + .9 * side));
      }
      if (f.previousFront) u = Math.max(u, f.previousFront[i]);
      u = Math.max(-6, Math.min(30.8, u));
      // The back wall in a lunar pocket gives way before the fracture.
      // The valley has the track glide to finish this last stretch.
      if (s.moon) u += mtnEase(0.78, 1, p) * Math.max(0, 31 - u);
      if (advance) {
        // Break through at the face first. The two banks crumble on
        // staggered curves, matching the rounded lip left in the terrain.
        var lag = Math.min(1, d / 16);
        var shed = mtnEase(0, 0.34 + 0.49 * lag + 0.09 * grain, advance);
        u += (36 + chip - u) * shed;
      }
      front.push(Math.max(-6, u));
    }
    return front;
  }

  // The open side of this line always closes outside the tile. Keep that
  // closure off the stroke, even when the cut reaches both side walls.
  function drillContour(s, f, advance) {
    if (s.parked && s.contour) return s.contour;
    var p = drillProfile(s, f, advance), u = p.far, path = new Path2D();
    path.moveTo(-6, -20);
    path.lineTo(u[0], -20);
    for (var i = 0; i <= 64; i++) path.lineTo(u[i], i * .5 - 16);
    path.lineTo(u[64], 20);
    path.lineTo(-6, 20);
    s.profile = p;
    if (s.parked) s.contour = path;
    return path;
  }

  function drawSoilCut(s, f, moving, patch) {
    var advance = moving ? player.drillGlideTraveled / TILE : 0;
    if (moving && (!s.texture || advance >= 0.96)) return;
    // A nearly severed block can break from a fresh side before the
    // bit left any mark on it. Do not invent work at that entrance.
    if (moving && !s.mark) f = {progress:0, bite:0, feed:0, v:s.axis};
    var bank = drillContour(s, f, advance);
    var depth = (f.feed + (f.radius || 6.3)) * f.bite;
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    var pad = moving ? 4 : 0;
    var mouth = moving || s.moon ? 0 : 6;
    ctx.beginPath(); ctx.rect(-mouth, -16 - pad, TILE + pad + mouth, TILE + 2 * pad); ctx.clip();
    if (!moving) drawDrillCracks(s, f);
    if (moving) {
      // The collision tile has cleared. Keep only the original material
      // ahead of the bit, including the irregular edge of the next tile.
      var rim = new Path2D(bank);
      rim.rect(-6, -20, TILE + 10, 40);
      ctx.save();
      ctx.clip(rim, 'evenodd');
      ctx.globalAlpha = 1 - mtnEase(0.66, 0.95, advance);
      ctx.drawImage(cutStamp, -pad, -16 - pad, TILE + 2 * pad, TILE + 2 * pad);
      ctx.restore();
      shedDrillShelves(s, advance);
    } else {
      openDrillCut(s, bank, depth, patch);
    }
    drawDrillBanks(s, f, bank, 1 - mtnEase(.18, .68, advance));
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
