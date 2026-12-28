  // Project the landing site's actual two rock plates onto the globe.
  // Sample each plate once on ascent. The camera path changes their
  // projection, never the shape of the painted silhouettes.
  var lunarHorizonArt;

  function lunarHorizonPlates() {
    if (!lunarRange) lunarRange = buildLunarRange(false);
    if (!lunarMare) lunarMare = buildLunarRange(true);
    function read(plate) {
      // The painter's own pixels: reading them back from the GPU stalls it.
      var pixels = new Uint8ClampedArray(plate.ink.buffer);
      var peaks = new Uint8Array(1024);
      for (var x = 0; x < 1024; x++) {
        var y = 0;
        while (y < plate.height - 1 && !pixels[(y * 1024 + x) * 4 + 3]) y++;
        peaks[x] = y;
      }
      return {pixels:pixels, words:plate.ink, peaks:peaks};
    }
    return {far:read(lunarRange), near:read(lunarMare), frame:lunarPlate(1, 1)};
  }

  // The corona is drawn behind the silhouette. Render the diffraction
  // spikes at display resolution so the thinnest tips stay sharp.
  function lunarHorizonSun(x, y, size, amount, quiet, behind) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.globalAlpha *= amount * (quiet ? 0.38 : 1);
    var halo = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    halo.addColorStop(0, '#fffbe3');
    halo.addColorStop(0.055, '#ffeac4');
    halo.addColorStop(0.135, 'rgba(255,177,102,.76)');
    halo.addColorStop(0.42, 'rgba(245,120,68,.23)');
    halo.addColorStop(1, 'rgba(214,76,59,0)');
    var base = ctx.globalAlpha;
    if (!behind) ctx.globalAlpha *= 0.46;
    ctx.fillStyle = halo;
    ctx.fillRect(-1,-1,2,2);
    if (!quiet && !behind) {
      var ray = ctx.createLinearGradient(-1,0,1,0);
      ray.addColorStop(0, 'rgba(255,146,88,0)');
      ray.addColorStop(0.38, 'rgba(255,203,139,.77)');
      ray.addColorStop(0.5, '#fffde9');
      ray.addColorStop(0.62, 'rgba(255,203,139,.77)');
      ray.addColorStop(1, 'rgba(255,146,88,0)');
      ctx.globalAlpha = base;
      ctx.fillStyle = ray;
      for (var i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate(i * Math.PI / 6 - 0.08);
        ctx.scale(i === 0 ? 1.45 : i === 3 ? 0.59 : 0.34, i === 0 ? 0.017 : 0.009);
        ctx.beginPath();
        ctx.moveTo(-1,0); ctx.lineTo(0,-1); ctx.lineTo(1,0); ctx.lineTo(0,1);
        ctx.closePath(); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = '#fffbe2';
      ctx.beginPath(); ctx.arc(0,0,0.032,0,Math.PI*2); ctx.fill();
    }
    ctx.restore();
  }

  function drawLunarHorizon(w, h, cx, cy, r, t, fade, glint, target) {
    if (fade <= 0 || r <= 0 || h <= 0 || w <= 0 || cy - r > h * 1.15) return;
    var art = lunarHorizonArt || (lunarHorizonArt = lunarHorizonPlates());
    if (target.mix >= 1 && !glint) {
      drawLunarBand(lunarRange, w, h, target.farX, target.farY, LUNAR_BG.highlands[1]);
      drawLunarBand(lunarMare, w, h, target.nearX, target.nearY, LUNAR_BG.basin[2]);
      return;
    }
    var quiet = combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    var frame = art.frame, width = Math.min(1280, Math.ceil(320 * w / h)), height = 320;
    if (frame.width !== width || frame.height !== height) {
      frame.width = width; frame.height = height;
      art.g = frame.getContext('2d');
      art.image = art.g.createImageData(width, height);
      art.words = new Uint32Array(art.image.data.buffer);
      art.skyline = new Int16Array(width);
    }
    var out = art.image.data, words = art.words, skyline = art.skyline;
    out.fill(0); skyline.fill(height);

    // Flatten by reducing curvature continuously, so the flanks roll
    // beyond the viewport with no exposed vertical ends. At zero curvature
    // this is exactly the orthographic view used by drawLunarBand.
    var mix = target.mix, arc = 1 - mix, scale = height / h;
    var R = r * scale, X = (cx * arc + w * 0.5 * mix) * scale;
    var top = ((cy - r) * arc + Math.round(target.farY) * mix) * scale;
    var curvature = arc / R, step = w * scale / width;
    var move = quiet ? 0 : lunarEase((r / h - 0.32) / 2.68);
    // drawLunarBand rounds each plate in CSS pixels after scaling.
    // Reproduce the same sampling origin, even on ultrawide phones.
    var plateW = Math.ceil(1024 / scale);
    var farX = Math.round((w - plateW) / 2 - target.farX * plateW / 1024);
    var nearX = Math.round((w - plateW) / 2 - target.nearX * plateW / 1024);
    var offset = 512 - w * 0.5 * scale;
    var far = (offset + move * 37 - 48) * arc - farX * 1024 / plateW * mix;
    var near = (offset + move * 125 - 148) * arc - nearX * 1024 / plateW * mix;
    var gap = 22 * arc + (Math.round(target.nearY) - Math.round(target.farY)) * scale * mix;
    var scaleX = arc + mix * 1024 / (scale * plateW);
    var farScale = arc + mix * 92 / (scale * Math.ceil(92 / scale));
    var nearScale = arc + mix * 290 / (scale * Math.ceil(290 / scale));
    var unit = Math.min(1, r / h * 0.66 + 0.14) * arc + mix;
    var lift = lunarEase((fade - 0.25) / 0.75);
    // The foreshortened horizon resolves first. Leave the real albedo
    // map visible a little longer over the broad, lower crater field.
    var edge = lunarEase((fade - 0.10) / 0.45), body = lunarEase((fade - 0.22) / 0.78);
    var maxRise = 68 * arc * unit * lift;
    var farRock = art.far, nearRock = art.near;
    // Compute signed radial depth and arc length in the same coordinates.
    // Ridges and crater bowls turn with the local tangent rather than
    // stretching into upright stripes at the ends of the horizon.
    for (var y = Math.max(0, Math.floor(top - maxRise - 1)); y < height; y++) {
      var dy = y + 0.5 - top, ny = 1 - dy * curvature;
      var extent = curvature > 0 ? Math.sqrt(Math.max(0, (maxRise + dy) *
        (2 / curvature + maxRise - dy))) : width * step;
      var up = curvature ? lunarEase(ny * 1.6) : 0;
      var relief = Math.max(0.001, lift * up);
      var start = Math.max(0, Math.floor((X - extent) / step)) & ~7;
      var end = Math.min(width, Math.ceil((X + extent) / step));
      // Longitude changes smoothly along each scanline. Interpolate
      // between fixed eight-pixel boundaries, keeping curvature exact.
      var slope = up ? scaleX * up / curvature : 0;
      var offsetX = (start + 0.5) * step - X;
      var next = (X + offsetX * (1 - up)) * scaleX + Math.atan2(offsetX * curvature, ny) * slope;
      var u, du;
      for (var x = start; x < end; x++, u += du) {
        var dx = (x + 0.5) * step - X, nx = dx * curvature;
        if (!(x & 7)) {
          u = next;
          var ahead = dx + 8 * step;
          next = (X + ahead * (1 - up)) * scaleX + Math.atan2(ahead * curvature, ny) * slope;
          du = (next - u) * 0.125;
        }
        var norm = Math.sqrt(nx * nx + ny * ny);
        var depth = (2 * dy - (dy * dy + dx * dx) * curvature) / (1 + norm);
        if (depth < -maxRise * up) continue;
        var a = Math.floor(u + far) & 1023, b = Math.floor(u + near) & 1023;
        // Start exactly at the disc. As the rock takes over, raise its
        // silhouette out of that same edge. Never dissolve a second
        // translucent skyline onto the stars above the Moon.
        var v = 68 * arc + depth / (unit * (depth < 0 ? relief : 1));
        var local = (v - gap) * nearScale, onMare = local >= nearRock.peaks[b];
        var row = onMare ? Math.min(289, Math.floor(local)) : Math.min(91, Math.floor(v * farScale));
        if (!onMare && row < farRock.peaks[a]) continue;
        var source = onMare ? nearRock : farRock;
        var i = row * 1024 + (onMare ? b : a), j = y * width + x;
        var rim = y < skyline[x];
        if (rim) skyline[x] = y;
        if (fade >= 1 && !rim) {
          words[j] = source.words[i];
          continue;
        }
        var src = source.pixels;
        i *= 4; j *= 4;
        var facing = Math.max(0, Math.min(1, 0.6 * ny - 0.72 * nx));
        var skin = lunarEase(1 - depth / 35);
        var solar = (1 - fade) * (12 + 105 * facing + 38 * skin * up);
        var light = rim ? arc * up * edge * (0.14 + facing * 0.75) : 0;
        out[j] = src[i] + solar + light * 140;
        out[j+1] = src[i+1] + solar * 0.94 + light * 105;
        out[j+2] = src[i+2] + solar * 0.76 + light * 72;
        out[j+3] = 255 * (body + (edge - body) * skin);
      }
    }
    art.g.putImageData(art.image, 0, 0);
    var sunX = Math.max(0, Math.min(width - 1, Math.round(
      Math.max(X - R * 0.58, Math.min(X + R * 0.58, width * step * 0.25)) / step)));
    var sunY = 0, weight = 0;
    for (var k = -4; k <= 4; k++) {
      var sample = skyline[sunX + k];
      if (sample < height) { sunY += sample * (5 - Math.abs(k)); weight += 5 - Math.abs(k); }
    }
    var glow = weight && glint * edge;
    var size = Math.min(h * 0.235, r * 0.34);
    sunX = (sunX + 0.5) * w / width;
    sunY = (sunY / Math.max(1, weight) + 1.5 - glint * 3.5) / scale;
    if (glow) lunarHorizonSun(sunX, sunY, size, glow, quiet, true);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(frame, 0, 0, w, h);
    ctx.restore();
    if (glow) lunarHorizonSun(sunX, sunY, size, glow, quiet, false);
  }
