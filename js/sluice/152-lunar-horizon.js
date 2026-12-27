  // The flyby looks across the same two mountain ranges as the landing.
  // Scroll them separately on a flat strip, then bend each run of columns
  // to the near limb of the globe. Its far edge still clips the terrain
  // while the whole disc fits on screen.
  var lunarHorizonArt;

  function lunarHorizonPlates() {
    if (!lunarRange) lunarRange = buildLunarRange(false);
    if (!lunarMare) lunarMare = buildLunarRange(true);
    var rim = lunarPlate(1024, 92), g = rim.getContext('2d');
    g.drawImage(lunarRange, 0, 0);
    var data = g.getImageData(0, 0, 1024, 92).data;
    var peaks = new Uint8Array(1024);
    for (var x = 0; x < 1024; x++) {
      var y = 0;
      while (y < 91 && !data[(y * 1024 + x) * 4 + 3]) y++;
      peaks[x] = y;
      g.fillStyle = y < peaks[x - 1] ? '#f4ceaa' : '#c3b6b5';
      g.fillRect(x, y, 1, y < peaks[x - 1] ? 2 : 1);
    }
    return {rim:rim, peaks:peaks, strip:lunarPlate(1024, 340), frame:lunarPlate(1, 1)};
  }

  // Sunlight spilling over a notch. A small, steady core and long tapered
  // rays keep the glare local, including when the camera pauses on the rim.
  function lunarHorizonSun(g, x, y, size, amount, quiet) {
    g.save();
    g.translate(x, y);
    g.scale(size, size);
    g.globalAlpha = amount * (quiet ? 0.4 : 1);
    var halo = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, '#fff4d9');
    halo.addColorStop(0.075, '#ffdcaf');
    halo.addColorStop(0.19, 'rgba(255,163,91,.68)');
    halo.addColorStop(0.52, 'rgba(243,107,65,.18)');
    halo.addColorStop(1, 'rgba(228,86,63,0)');
    g.fillStyle = halo;
    g.fillRect(-1,-1,2,2);
    if (!quiet) {
      var ray = g.createLinearGradient(-1,0,1,0);
      ray.addColorStop(0, 'rgba(255,146,88,0)');
      ray.addColorStop(0.5, '#fff4d9');
      ray.addColorStop(1, 'rgba(255,146,88,0)');
      g.fillStyle = ray;
      for (var i = 0; i < 4; i++) {
        g.save();
        g.rotate(i * Math.PI / 4 - 0.08);
        g.scale(i === 0 ? 1.72 : i === 2 ? 0.68 : 0.46, i === 0 ? 0.022 : 0.012);
        g.beginPath();
        g.moveTo(-1,0); g.lineTo(0,-1); g.lineTo(1,0); g.lineTo(0,1);
        g.closePath(); g.fill(); g.restore();
      }
    }
    g.restore();
  }

  function drawLunarHorizon(w, h, cx, cy, r, t, fade, glint, target) {
    if (fade <= 0 || r <= 0 || h <= 0 || w <= 0 || cy - r > h * 1.15) return;
    var art = lunarHorizonArt || (lunarHorizonArt = lunarHorizonPlates());
    var quiet = combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    var zoom = lunarEase((r / h - 0.32) / 2.68);
    var cell = Math.max(h / 320, w / 960, 1);
    var width = Math.ceil(w / cell), height = Math.ceil(h / cell);
    var sx = width / w, sy = height / h;
    var frame = art.frame;
    if (frame.width !== width || frame.height !== height) {
      frame.width = width; frame.height = height;
    }
    var g = frame.getContext('2d'), strip = art.strip.getContext('2d');
    g.clearRect(0, 0, width, height);
    g.imageSmoothingEnabled = strip.imageSmoothingEnabled = false;
    strip.clearRect(0, 0, 1024, 340);
    var move = quiet ? 0 : zoom + Math.sin(t * 0.45) * 0.012;
    // Unroll the ridge into the very same columns drawn by drawLunarBand.
    // The two depth planes meet their respective scrolls and heights
    // independently. A dissolve here would put two Earths in the sky.
    var mix = target.mix, arc = 1 - mix;
    var far = Math.round((move * 37 - 48) * arc + target.farX * mix);
    var near = Math.round((move * 125 - 148) * arc + target.nearX * mix);
    var gap = Math.round(22 * arc + (target.nearY - target.farY) * sy * mix);
    for (var k = -1024; k <= 1024; k += 1024) {
      strip.drawImage(lunarRange, k - far, 0);
      if (arc>0) {
        strip.globalAlpha=arc;
        strip.drawImage(art.rim, k - far, 0);
        strip.globalAlpha=1;
      }
      strip.drawImage(lunarMare, k - near, gap);
    }
    strip.fillStyle = LUNAR_BG.basin[2];
    strip.fillRect(0,290+gap,1024,50);
    var R = r * sx, X = cx * sx, Y = cy * sy;
    var unit = Math.min(1, r / h * 0.66 + 0.14);
    var l = Math.max(0, Math.ceil(X - R)), end = Math.min(width, Math.floor(X + R));
    if (mix>0) { l=0; end=width; }
    if (l >= end) return;
    var sunX = Math.round(Math.max(X - R * 0.68, Math.min(X + R * 0.68, width * 0.25)));
    var origin = Math.floor((1024 - width) / 2);
    var sunY, first = l, lastTop, lastBottom;
    for (var x = l; x <= end; x++) {
      var dx = x + 0.5 - X;
      var chord = Math.sqrt(Math.max(0, R * R - dx * dx)) * sy / sx;
      var top = Math.floor((Y - chord - unit * 68)*arc + target.farY*sy*mix);
      var bottom = Math.min(height, Math.ceil(Y + chord));
      if (x === sunX) sunY = top + art.peaks[(x + origin + far) & 1023] * unit;
      if (x === l) { lastTop = top; lastBottom = bottom; }
      if (x !== end && top === lastTop && bottom === lastBottom) continue;
      var depth = lastBottom - lastTop;
      if (depth > 0 && lastBottom > 0 && lastTop < height) {
        var rows = Math.min(340, Math.ceil(depth / unit));
        var visible = Math.min(depth, rows * unit);
        g.drawImage(art.strip, origin + first, 0, x - first, rows, first, lastTop, x - first, visible);
        if (visible < depth) {
          g.fillStyle = LUNAR_BG.basin[2];
          g.fillRect(first, lastTop + Math.floor(visible), x - first, depth - Math.floor(visible));
        }
      }
      first = x; lastTop = top; lastBottom = bottom;
    }
    if (glint > 0 && sunY !== undefined) {
      lunarHorizonSun(g, sunX, sunY - 1, Math.min(height * 0.22, R * 0.34), glint, quiet);
    }
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha *= fade;
    ctx.drawImage(frame, 0, 0, w, h);
    ctx.restore();
  }
