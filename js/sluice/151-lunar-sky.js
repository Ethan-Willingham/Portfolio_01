  // The sky beyond the weather. These small art plates are baked only on
  // ascent. No dependency on the clock, weather, terrain RNG or save state.
  var lunarStars, lunarEarth, lunarDisc, lunarRange, lunarMare;
  var LUNAR_BG = {
    highlands: ['#303549', '#41485c', '#5d6477', '#797f91', '#9497a0'],
    basin: ['#1f2232', '#2d3142', '#404559', '#54576b', '#686b7a']
  };

  function lunarPlate(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  function lunarEase(v) {
    v = Math.max(0, Math.min(1, v));
    return v * v * (3 - 2 * v);
  }

  // A narrow river of stars with a split dust lane. Bake the faint stars
  // into the sky. Only the handful of bright ones need to breathe.
  function lunarStarPlate() {
    var w = 576, h = 288, plate = lunarPlate(w, h), g = plate.getContext('2d');
    var img = g.createImageData(w, h), data = img.data;
    for (var y = 0; y < h; y += 2) {
      for (var x = 0; x < w; x += 2) {
        var grain = planetNoise(x / 23, y / 16) + planetNoise(x / 7, y / 5) * 0.45;
        var d = Math.abs(y + x * 0.39 - 179 + grain * 14);
        var glow = Math.max(0, 1 - d / 74) * Math.min(1, 0.45 + d / 9) * grain;
        for (var i = 0; i < 4; i++) {
          var xx = x + (i & 1), yy = y + (i >> 1);
          var n = tileHash01(xx, yy, 351), dust = n > 0.995 ? 33 : n * 2;
          if (n > 0.951 && glow > 0.3) dust += glow * (n - 0.951) * 800;
          var k = (yy * w + xx) * 4;
          data[k] = 9 + glow * 10 + dust;
          data[k + 1] = 12 + glow * 11 + dust;
          data[k + 2] = 23 + glow * 22 + dust * 1.25;
          data[k + 3] = 255;
        }
      }
    }
    g.putImageData(img, 0, 0);
    var colours = [SKY.starDim, SKY.starDim, SKY.starMid, SKY.starBlue, SKY.starWarm];
    for (var s = 0; s < 230; s++) {
      g.fillStyle = colours[Math.floor(tileHash01(s, 1, 37) * 4.25)];
      g.fillRect(Math.floor(tileHash01(s, 2, 37) * w), Math.floor(tileHash01(s, 3, 37) * h), 1, 1);
    }
    return plate;
  }

  function drawLunarStars(w, h, t, lift) {
    if (!lunarStars) lunarStars = lunarStarPlate();
    ctx.drawImage(lunarStars, 0, 0, w, h);
    var a = ctx.globalAlpha, size = Math.max(1, Math.round(h / 350));
    for (var s = 0; s < 38; s++) {
      var x = Math.floor(tileHash01(s, 27, 946) * w);
      var y = Math.floor((tileHash01(s, 36, 986) * h + lift * h * (1 + s % 3)) % h);
      var pulse = 0.5 + 0.5 * Math.sin(t * (2 + s % 5) + s * 13.8);
      ctx.globalAlpha = a * (0.42 + pulse * 0.52);
      ctx.fillStyle = s % 7 ? SKY.starBright : SKY.starHot;
      ctx.fillRect(x, y, size, size);
      if (s % 7 === 0) {
        ctx.globalAlpha = a * (0.14 + pulse * 0.15);
        ctx.fillRect(x - size * 2, y, size * 5, size);
        ctx.fillRect(x, y - size * 2, size, size * 5);
      }
    }
    // A short trail in a different patch of the sky on each pass.
    var seq = Math.floor(t / 11), f = (t % 11 - 3) * 1.5;
    if (f > 0 && f < 1) {
      var headX = w * (0.28 + tileHash01(seq, 0, 850) * 0.63 - f * 0.19);
      var headY = h * (0.035 + tileHash01(seq, 1, 850) * 0.14 + f * 0.15);
      ctx.fillStyle = SKY.starBright;
      for (var j = 0; j < 24; j++) {
        ctx.globalAlpha = a * Math.sin(f * Math.PI) * (1 - j / 24);
        ctx.fillRect(Math.round(headX + j * size * 2), Math.round(headY - j * size), size * 2, size);
      }
    }
    ctx.globalAlpha = a;
  }

  // Shade the globes a strip at a time while they are still out of sight.
  // Resuming a save or skipping ahead can finish a plate immediately.
  var lunarEarthWork, lunarDiscWork;
  function lunarGlobe(w) {
    var g = lunarPlate(w, w).getContext('2d');
    return {g: g, img: g.createImageData(w, w), row: 0};
  }

  // Viewed from a distance the same little world has polar ice, curling
  // fronts and a scattering of lit settlements just across the terminator.
  function buildLunarEarth(finish) {
    var w = 416;
    if (!lunarEarthWork) lunarEarthWork = lunarGlobe(w);
    var work = lunarEarthWork, d = work.img.data;
    var end = finish ? w : Math.min(work.row + 20, w);
    for (var y = work.row; y < end; y++) {
      for (var x = 0; x < w; x++) {
        var k = (y * w + x) * 4, nx = (x + 0.5 - w / 2) / 160, ny = (y + 0.5 - w / 2) / 160;
        var rr = nx * nx + ny * ny, nz = Math.sqrt(Math.max(0, 1 - rr));
        var sun = -0.71 * nx - 0.53 * ny + 0.46 * nz, light = lunarEase(0.32 + sun * 2.3);
        if (rr > 1) {
          var air = Math.exp((1 - rr) * 19) * 0.65 + Math.exp((1 - rr) * 6) * 0.35;
          d[k] = 74; d[k + 1] = 164; d[k + 2] = 240;
          d[k + 3] = air * (56 + 170 * light) * lunarEase((1.65 - rr) * 6);
          continue;
        }
        // Project a tilted map onto the sphere. Domain warping roughens
        // coastlines without filling the open water with single pixels.
        var u = Math.atan2(nx * 0.94 + ny * 0.34, nz) * 2.2 + 7;
        var v = Math.asin(ny * 0.94 - nx * 0.34) * 2.2;
        var warp = planetNoise(u * 2.1, v * 2.1) - 0.5;
        var land = planetNoise(u + warp * 0.6, v + warp * 0.4) * 0.76 +
          planetNoise(u * 3.7, v * 3.7) * 0.17 + planetNoise(u * 9, v * 9) * 0.07;
        var green = land > 0.53, coast = land > 0.505 && !green;
        var sand = green && (warp > 0.18 || land > 0.71);
        var r = sand ? 171 : green ? 93 : coast ? 47 : 28;
        var gr = sand ? 154 : green ? 139 : coast ? 156 : 97;
        var b = sand ? 104 : green ? 112 : coast ? 182 : 174;
        // A spiral wind field breaks up the long horizontal weather bands.
        var cx = nx + 0.32, cy = ny - 0.19, radial = cx * cx + cy * cy;
        var spin = 3.5 / (1 + radial * 20), sn = Math.sin(spin), cs = Math.cos(spin);
        var sx = cx * cs - cy * sn, sy = cy * cs + cx * sn;
        var swirl = planetNoise(sx * 3, sy * 3);
        var cloud = planetNoise(sx * 6, sy * 19 + swirl * 4) * 0.72 +
          planetNoise(sx * 22, sy * 37) * 0.28;
        var frost = Math.abs(v) + warp > 2.45;
        var veil = frost ? 0.93 : cloud > 0.64 ? 0.92 : cloud > 0.56 ? 0.63 : cloud > 0.49 ? 0.26 : 0;
        var haze = Math.pow(1 - nz, 3), day = light * (0.64 + 0.36 * Math.max(0, sun));
        var town = green && light < 0.35 && tileHash01(x, y, 62) > 0.956 && veil < 0.3;
        d[k] = 12 + ((r * (1 - veil) + 201 * veil) * day) + haze * (18 + light * 63) + (town ? 157 : 0);
        d[k + 1] = 25 + ((gr * (1 - veil) + 201 * veil) * day) + haze * (46 + light * 67) + (town ? 94 : 0);
        d[k + 2] = 51 + ((b * (1 - veil) + 181 * veil) * day) + haze * (90 + light * 29) + (town ? 27 : 0);
        d[k + 3] = 255;
      }
    }
    work.row = end;
    if (end < w) return null;
    work.g.putImageData(work.img, 0, 0);
    lunarEarthWork = null;
    return work.g.canvas;
  }

  // A relief map for the Moon on approach. Each impact has a bowl and
  // raised rim, then the entire field is shaded once by the same low sun.
  function lunarCraterMap(w) {
    var relief = new Float32Array(w * w), i, x, y;
    for (i = 0; i < 510; i++) {
      var cx = tileHash01(i, 1, 138) * w, cy = tileHash01(i, 2, 138) * w;
      var radius = 0.9 + 12 * Math.pow(tileHash01(i, 3, 138), 12);
      var sq = 1.0 - (cx / w - 0.5) * (cx / w - 0.5) * 2.3;
      for (y = Math.max(0, Math.floor(cy - radius)); y < Math.min(w, cy + radius); y++) {
        for (x = Math.max(0, Math.floor(cx - radius)); x < Math.min(w, cx + radius); x++) {
          var dx = (x - cx) / sq, dy = y - cy, q = Math.sqrt(dx * dx + dy * dy) / radius;
          if (q < 1) relief[y * w + x] += radius * (q < 0.74 ? 0.29 * q * q - 0.115 : 0.17 * (1 - q));
        }
      }
    }
    return relief;
  }

  function buildLunarDisc(finish) {
    var w = 256;
    if (!lunarDiscWork) {
      lunarDiscWork = lunarGlobe(w);
      lunarDiscWork.relief = lunarCraterMap(w);
      lunarDiscWork.row = 1;
    }
    var work = lunarDiscWork, data = work.img.data, relief = work.relief;
    var end = finish ? w - 1 : Math.min(work.row + 32, w - 1);
    for (var y = work.row; y < end; y++) {
      for (var x = 1; x < w - 1; x++) {
        var i = y * w + x;
        var nx = (x - 127.5) / 126, ny = (y - 127.5) / 126;
        var rr = nx * nx + ny * ny;
        if (rr > 1) continue;
        var nz = Math.sqrt(1 - rr);
        var light = -nx * 0.72 - ny * 0.40 + nz * 0.57;
        var height = (relief[i + 1] - relief[i - 1]) * 0.61 + (relief[i + w] - relief[i - w]) * 0.34;
        var plains = planetNoise(nx * 3.7, ny * 3.7) * 0.8 + planetNoise(nx * 19, ny * 19) * 0.2;
        var maria = lunarEase((plains - 0.49) * 13) * lunarEase(1.1 - ny);
        var grain = (planetNoise(x * 0.32, y * 0.32) - 0.5) * 32 + (tileHash01(x, y, 551) - 0.5) * 14;
        var rays = Math.atan2(ny - 0.46, nx + 0.32);
        var streak = Math.pow(Math.max(0, Math.sin(rays * 17) * Math.sin(rays * 25)), 8) *
          Math.max(0, 1 - Math.hypot(ny - 0.46, nx + 0.32) * 1.35);
        var face = 176 - 73 * maria + grain + streak * 65;
        var value = face * Math.sqrt(Math.min(1.42, Math.max(0, light + height))) * lunarEase(light * 4 + 0.5);
        data[i * 4] = 22 + value;
        data[i * 4 + 1] = 26 + value * 0.979;
        data[i * 4 + 2] = 44 + value * 0.865;
        data[i * 4 + 3] = 255;
      }
    }
    work.row = end;
    if (end < w - 1) return null;
    work.g.putImageData(work.img, 0, 0);
    lunarDiscWork = null;
    return work.g.canvas;
  }

  // Two independently scrolling silhouettes. Across each range read the
  // same ridges at increasing distance down the slope, giving long sunlit
  // facets broken by smaller gullies. The periodic samples wrap at 1024.
  function lunarFold(x, step, seed) {
    var i = Math.floor(x / step), mask = 1024 / step - 1, f = x / step - i;
    return tileHash01(i & mask, seed, 488) * (1 - f) + tileHash01((i + 1) & mask, seed, 488) * f;
  }

  function buildLunarRange(near) {
    var w = 1024, h = near ? 290 : 92, c = lunarPlate(w, h), g = c.getContext('2d');
    var ramp = near ? LUNAR_BG.basin : LUNAR_BG.highlands;
    var seed = near ? 813 : 130, ridge = new Float32Array(w);
    var x, y;
    // Hold a lower saddle behind the landing site. Break up the primary
    // peaks with short ridgelines and terraces on the sunward side.
    for (x = 0; x < w; x++) {
      var swell = lunarFold(x, 128, seed) * 0.6 + lunarFold(x, 64, seed + 1) * 0.4;
      var saddle = Math.max(0, 1 - Math.abs(x - 540) / 150);
      var teeth = lunarFold(x, 32, seed + 2) * 13 + lunarFold(x, 16, seed + 3) * 8 +
        lunarFold(x, 4, seed + 4) * 4 + lunarFold(x, 2, seed + 5) * 2;
      ridge[x] = Math.max(0, 62 - (near ? 26 : 47) * swell - teeth + saddle * (near ? 7 : 15));
    }
    // Each run of the same tone takes a single draw.
    for (x = 0; x < w; x++) {
      var bottom = near ? 57 : 77;
      var start = Math.min(bottom - 1, Math.floor(ridge[x]));
      var prev = -1, run = start;
      for (y = start; y <= bottom; y++) {
        var f = (y - start) / Math.max(1, bottom - start);
        var shear = lunarFold(x + y, 64, seed + 6) - 0.42;
        var u = (x - Math.round(f * (15 + shear * 36)) + w) & (w - 1);
        var slope = (ridge[(u + 22) & 1023] - ridge[(u - 22) & 1023]) * 0.10 +
          (ridge[(u + 4) & 1023] - ridge[(u - 4) & 1023]) * 0.18;
        var sun = -slope + (lunarFold(x - y, 16, seed + 12) - 0.55) * 1.1 - f * 0.43;
        var rill = lunarFold(u - (y >> 1), 8, seed + 16) - 0.5;
        sun += rill * (near ? 0.66 : 0.42);
        var index = sun > 1.45 ? 4 : sun > 0.38 ? 3 : sun > 0.05 ? 2 : sun > -1.0 ? 1 : 0;
        if (y === start && slope < 0) index = 4;
        if (prev !== index) {
          if (prev >= 0) { g.fillStyle = ramp[prev]; g.fillRect(x, run, 1, y - run); }
          run = y;
          prev = index;
        }
      }
      g.fillStyle = ramp[prev];
      g.fillRect(x, run, 1, bottom - run + 1);
      var base = near ? Math.floor(50 + lunarFold(x, 64, 25) * 6 + lunarFold(x, 16, 29) * 3) : bottom;
      g.fillStyle = ramp[near ? 2 : 1]; g.fillRect(x, base, 1, h - base);
    }
    if (near) paintLunarBasin(g, ramp, w, h);
    return c;
  }

  // Low, foreshortened impact bowls grow wider towards the observer.
  // The crescent at the inside right is the only part in direct light.
  function paintLunarBasin(g, ramp, w, h) {
    for (var j = 0; j < 600; j++) {
      var x = Math.floor(tileHash01(j, 8, 67) * w), y = 56 + Math.floor(tileHash01(j, 5, 89) * (h - 56));
      var length = Math.floor((y - 32) * 0.25 * tileHash01(j, 7, 84));
      g.fillStyle = ramp[tileHash01(j, 6, 94) > 0.5 ? 1 : 3];
      g.fillRect(x, y, length, 1);
      if (x + length >= w) g.fillRect(x - w, y, length, 1);
    }
    for (var row = 0; row < 9; row++) {
      var space = 78 + row * 19, count = Math.floor(w / space);
      for (var i = 0; i < count; i++) {
        if (tileHash01(i, row, 62) > 0.78) continue;
        var cy = Math.floor(59 + row * 6 + row * row * 2.2 + tileHash01(i, row, 389) * (6 + row * 0.54));
        var cx = Math.floor((i + 0.15 + tileHash01(i, row, 985) * 0.67) * w / count);
        var r = Math.floor((0.065 + Math.pow(tileHash01(i, row, 764), 2) * 0.26) * space);
        for (var dx = -r; dx <= r; dx++) {
          var col = (cx + dx + w) & (w - 1);
          var half = Math.round(Math.sqrt(r * r - dx * dx) * 0.177);
          var light = Math.max(0, Math.min(half, Math.round(half * (0.56 + 0.7 * dx / r))));
          g.fillStyle = ramp[dx < 0 ? 0 : 1]; g.fillRect(col, cy - half, 1, half * 2 + 1);
          g.fillStyle = ramp[3]; g.fillRect(col, cy + half - light, 1, light);
          g.fillStyle = ramp[dx < 0 ? 4 : 1]; g.fillRect(col, cy - half - 1, 1, 1);
          g.fillStyle = ramp[dx < 0 ? 3 : 1]; g.fillRect(col, cy + half, 1, 1);
          if (dx > 0 && half > 3) { g.fillStyle = ramp[0]; g.fillRect(col, cy - half, 1, half - light + 1); }
        }
      }
    }
  }

  function drawLunarBand(plate, w, h, offset, top, base) {
    var scale = h / 320, width = Math.ceil(plate.width * scale), height = Math.ceil(plate.height * scale);
    var x = Math.round((w - width) / 2 - offset * width / plate.width);
    x = ((x % width) + width) % width - width;
    var y = Math.round(top);
    if (y >= h) return;
    for (; x < w; x += width) ctx.drawImage(plate, x, y, width, height);
    if (y + height < h) {
      ctx.fillStyle = base;
      ctx.fillRect(0, y + height, w, h - y - height);
    }
  }

  function drawLunarSky(w, h, scrollX, altitude, t) {
    // The rock wall covers the full frame below the deepest crater.
    if (altitude < -h - 10 * TILE) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    drawLunarStars(w, h, t, 0);
    if (!lunarEarth) lunarEarth = buildLunarEarth(true);
    // One circuit of the basin must join at the meridian, even when
    // the camera position has been wrapped for a long-running save.
    var longitude = scrollX / (LUNAR_COLS * TILE);
    var drift = Math.sin(longitude * Math.PI * 2);
    if (lunarPrism()) lunarProject(w,h,t,drift);
    var diameter = Math.min(w * 0.43, h * 0.41);
    var x = w * 0.705 - drift * 10;
    var y = h * (0.238 + 0.33 * lunarEase(0.5 - 0.5 * Math.cos(longitude * Math.PI * 2))) + Math.max(-0.2 * h, Math.min(h * 0.12, altitude * 0.038));
    ctx.drawImage(lunarEarth, Math.round(x - diameter / 2), Math.round(y - diameter / 2), diameter, diameter);
    if (!lunarRange) lunarRange = buildLunarRange(false);
    if (!lunarMare) lunarMare = buildLunarRange(true);
    drawLunarBand(lunarRange, w, h, drift * 50, h * 0.306 + altitude * 0.15, LUNAR_BG.highlands[1]);
    drawLunarBand(lunarMare, w, h, longitude * 1024, h * 0.343 + altitude * 0.27, LUNAR_BG.basin[2]);
    ctx.restore();
  }

  function drawLunarApproach(w, h, p, t) {
    if (p <= 0) return;
    // Spread the last two bakes over the latter half of the flight, so
    // landing only needs a few blits. Restores can still build on demand.
    if (p > 0.49 && !lunarRange) lunarRange = buildLunarRange(false);
    else if (p > 0.67 && !lunarMare) lunarMare = buildLunarRange(true);
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    var a = ctx.globalAlpha, fade = lunarEase(p / 0.39);
    ctx.globalAlpha = a * fade;
    drawLunarStars(w, h, t, p * 0.19);
    if (!lunarEarth) lunarEarth = buildLunarEarth(p > 0.095);
    if (p > 0.095) {
      var retreat = lunarEase((p - 0.05) / 0.95);
      var size = Math.max(w,h)*2.16*(1-retreat)+Math.min(w*.43,h*.41)*1.24*retreat;
      var center = w*(.5+.3*retreat);
      // Track the visible edge, excluding the transparent halo. The
      // planet recedes monotonically and never passes through the rig.
      var top = h*.646*(1-retreat)+(h*1.015-Math.min(w*.43,h*.41)*1.24/2.6)*retreat;
      ctx.globalAlpha=a*lunarEase((p-.095)*4.4);
      ctx.drawImage(lunarEarth,center-size*.5,top-size*(.5-1/2.6),size,size);
    }
    if (p>.08 && !lunarDisc) lunarDisc=buildLunarDisc(p>.18);
    if (p>.18) {
      var approach=(p-.18)/.82;
      var zoom=.08+.37*approach*approach+.55*Math.pow(approach,6);
      var diameter=Math.min(h*.32,w*.28)*zoom*256/126;
      var x=w*(.505-.131*lunarEase(approach));
      var y=h*(.155+.089*lunarEase(approach));
      ctx.globalAlpha=a*lunarEase((p-.18)*6.5);
      lunarSlipstream(w,h,t,0,.68*lunarEase((p-.46)/.54));
      ctx.drawImage(lunarDisc,x-diameter*.5,y-diameter*.5,diameter,diameter);
      if (p>.67 && !lunarHorizonArt) lunarHorizonArt=lunarHorizonPlates();
    }
    ctx.restore();
  }
