  // Orthographic projection for the lunar flyby. Rows are parallels in
  // screen space, columns are longitudes. Each longitude always sees the
  // same sunlight. Rotating to the far side only changes the read offset,
  // even at the poles and at the day/night line.
  var lunarDisc, lunarDiscWork;
  var LUNAR_TURN = 1.28;

  function lunarGlobeAtlas() {
    var size = Math.max(576, Math.min(1024, Math.ceil(viewH * dpr / 48) * 64));
    var r = size / 2, stride = Math.ceil((Math.PI + LUNAR_TURN) * r) + 4;
    var plate = lunarGlobe(size), map = new Uint8ClampedArray(stride * size * 4);
    plate.stride = stride;
    plate.r = r;
    plate.map = map;
    plate.lit = new Uint32Array(map.buffer);
    plate.pixels = new Uint32Array(plate.img.data.buffer);
    plate.u = new Uint16Array(size * size);
    plate.arc = new Float32Array(stride);
    plate.depth = new Float32Array(stride);
    plate.shift = -1;
    plate.crater = 0;
    plate.slope = new Float32Array(stride * size);
    for (var i = 0; i < stride; i++) {
      var angle = (i - 1) / r - Math.PI / 2 - .14;
      plate.arc[i] = Math.sin(angle);
      plate.depth[i] = Math.cos(angle);
    }
    return plate;
  }

  // Sample the same near-side map seen from the valley. If image decoding
  // is unavailable (including file URLs without a readable origin), leave
  // the relief and lighting intact over a field of volcanic plains.
  function lunarAlbedo(u, v) {
    if (!moonTexData) {
      return 159 - 63 * lunarEase((planetNoise(u * 14, v * 7) +
        planetNoise(u * 51, v * 25) * .17 - .54) * 12);
    }
    var x = u * (moonTexW - 1), y = v * (moonTexH - 1);
    var i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    var a = (j * moonTexW + i) * 4, b = a + moonTexW * 4;
    return (moonTexData[a] * (1 - fx) + moonTexData[a + 4] * fx) * (1 - fy) +
      (moonTexData[b] * (1 - fx) + moonTexData[b + 4] * fx) * fy;
  }

  // Add small relief below the resolution of the albedo map. Each crater's
  // raised lip and shaded inner wall foreshorten with latitude and longitude.
  function lunarRelief(plate, end) {
    var r = plate.r, stride = plate.stride, slope = plate.slope;
    for (var i = plate.crater; i < end; i++) {
      var cx = tileHash01(i, 1, 139) * stride, cy = tileHash01(i, 2, 139) * 2 * r;
      var latitude = cy / r - 1, cos = Math.sqrt(1 - latitude * latitude);
      if (cos < .17) continue;
      var radius = (1.1 + 8 * Math.pow(tileHash01(i, 3, 139), 9)) * r / 425;
      var rx = radius / cos, ry = radius * cos;
      var lon = cx / r - Math.PI / 2 - .14;
      var sx = -.65 * Math.cos(lon) - .64 * Math.sin(lon);
      var sy = -.41 * cos - latitude * (.64 * Math.cos(lon) - .65 * Math.sin(lon));
      var depth = .16 + .38 * tileHash01(i, 4, 139);
      for (var y = Math.max(0, Math.floor(cy - ry)); y < Math.min(r * 2, cy + ry); y++) {
        for (var x = Math.max(0, Math.floor(cx - rx)); x < Math.min(stride, cx + rx); x++) {
          var dx = (x - cx) / rx, dy = (y - cy) / ry, d = dx * dx + dy * dy;
          if (d >= 1) continue;
          var wall = d < .46 ? -.85 * lunarEase(d * 5) : .53 * (1 - d) * 2;
          slope[y * stride + x] += depth * wall * (dx * sx + dy * sy);
        }
      }
    }
    plate.crater = end;
  }

  // Spread the craters and the map projection over the first few metres of
  // the approach. A step is 100 craters, then one row. No work, including
  // allocation, is needed for a normal valley session.
  function lunarDiscLeft() {
    var p = lunarDiscWork;
    return p ? Math.ceil((5800 - p.crater) / 100) + 2 * p.r - p.row : 1100;
  }
  function buildLunarDisc(steps) {
    if (!lunarDiscWork) {
      lunarDiscWork = lunarGlobeAtlas();
      if (steps) return null;
    }
    var p = lunarDiscWork, r = p.r, stride = p.stride;
    if (p.crater < 5800) {
      lunarRelief(p, steps ? Math.min(5800, p.crater + steps * 100) : 5800);
      if (steps) return null;
    }
    var end = steps ? Math.min(p.row + steps, 2 * r) : 2 * r;
    for (var y = p.row; y < end; y++) {
      var ny = (y + .5 - r) / r, circle = Math.sqrt(1 - ny * ny);
      var v = .5 + Math.asin(ny) / Math.PI;
      for (var x = 0; x < 2 * r; x++) {
        var nx = (x + .5 - r) / (r * circle);
        var phi = Math.asin(Math.max(-1, Math.min(1, nx))) + Math.PI / 2;
        p.u[y * 2 * r + x] = Math.round(1 + phi * r);
      }
      for (var j = 0; j < stride; j++) {
        var u = .5 + ((j - 1) / r - Math.PI / 2 - .14) / (Math.PI * 2);
        var i = y * stride + j, k = 4 * i;
        var a = lunarAlbedo(u, v);
        var sun = (.64 * p.depth[j] - .65 * p.arc[j]) * circle - .41 * ny;
        var crags = (planetNoise(j * .27, y * .27) - .5) * .15 +
          (tileHash01(j, y, 93) - .5) * .09 + p.slope[i];
        var ridge = crags * (.38 + .62 * lunarEase((a - 96) / 64));
        var incident = sun + ridge, light = lunarEase((incident + .081) * 5.5);
        var value = Math.max(0, (a - 65) * 1.62 + 46 + ridge * 152);
        // Ivory highlands and steel-blue seas. Cool reflected light still
        // picks out the relief on the unlit side during the bank.
        var day = light * (.36 + .64 * Math.sqrt(Math.max(0, incident)));
        var night = (1 - light) * (.54 + .46 * lunarEase(.95 + sun));
        var pearl = lunarEase((a - 106) / 70);
        p.map[k]     = 8  + value * (day * (.86 + .21 * pearl) + night * .102);
        p.map[k + 1] = 13 + value * (day * (.94 + .09 * pearl) + night * .135);
        p.map[k + 2] = 29 + value * (day * (1.03 - .11 * pearl) + night * .206);
        p.map[k + 3] = 255;
      }
    }
    p.row = end;
    if (end < 2 * r) return null;
    p.slope = p.map = null;
    lunarDiscWork = null;
    return p;
  }

  function drawLunarGlobe(x, y, radius, turn, bank) {
    var p = lunarDisc || (lunarDisc = buildLunarDisc());
    var shift = Math.round(turn * p.r), width = p.r * 2;
    if (shift !== p.shift) {
      for (var row = 0; row < width; row++) {
        var start = row * p.stride + shift, stop = (row + 1) * width;
        for (var i = row * width; i < stop; i++) p.pixels[i] = p.lit[start + p.u[i]];
      }
      p.g.putImageData(p.img, 0, 0);
      p.shift = shift;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(bank);
    ctx.scale(radius, radius);
    ctx.imageSmoothingEnabled = true;
    if (radius < p.r * .48) ctx.imageSmoothingQuality = 'medium';
    var glow = ctx.createRadialGradient(-.064, -.08, .895, -.064, -.08, 1.067);
    glow.addColorStop(0, 'rgba(212,221,255,.29)');
    glow.addColorStop(.25, 'rgba(145,177,235,.085)');
    glow.addColorStop(1, 'rgba(88,114,206,0)');
    ctx.fillStyle = glow; ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(p.g.canvas, -1, -1, 2, 2);
    var rim = ctx.createRadialGradient(0, 0, .86, 0, 0, 1);
    rim.addColorStop(0, 'rgba(126,158,230,0)');
    rim.addColorStop(.88, 'rgba(123,164,241,.075)');
    rim.addColorStop(1, 'rgba(159,204,255,.39)');
    ctx.fillStyle = rim; ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
