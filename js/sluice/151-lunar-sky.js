  // The sky beyond the weather. These small art plates are baked only on
  // ascent. No dependency on the clock, weather, terrain RNG or save state.
  var lunarStars, lunarEarth, lunarRange, lunarMare;
  var LUNAR_BG = {
    highlands: ['#393e59','#444c67','#515a74','#5b657e','#667087','#79849a',
      '#8994a9','#9ba4b6','#b6bac6','#d2c9bd','#f4d0a0'],
    dust: ['#171b30','#232a42','#2d354e','#333b56','#3b455f','#4a546d',
      '#5e6981','#848c9d','#a39f9f'],
    basin: ['#191e36','#242b44','#333b56','#414963','#535d76','#6b7792',
      '#8494ad','#a3b0c5','#c7cdd4','#e7d6be','#f6d59b']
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

  // The plates are painted during the climb, never all in one frame. The
  // painters below take a number of steps and return null until they are
  // done, or finish at once when called without one. A bake gets about a
  // quarter of each frame, and more only if the rig climbs so fast that the
  // art would first show (at approach `due`) before it is ready.
  var lunarBakeP = 0, lunarBakeRate = 0;
  function lunarBake(p, due, left, paint) {
    var frames = Math.max(1, (due - p) / Math.max(1e-5, lunarBakeRate));
    var until = performance.now() + simNominal * 250, art = paint(Math.max(1, Math.ceil(left / frames)));
    while (!art && performance.now() < until) art = paint(1);
    return art;
  }

  // A narrow river of stars with a split dust lane. Bake the faint stars
  // into the sky. Only the handful of bright ones need to breathe.
  var lunarStarWork;
  function buildLunarStars(steps) {
    var w = 576, h = 288;
    if (!lunarStarWork) {
      var art = lunarPlate(w, h).getContext('2d');
      lunarStarWork = {g: art, img: art.createImageData(w, h), row: 0};
    }
    var g = lunarStarWork.g, img = lunarStarWork.img, data = img.data;
    var end = steps ? Math.min(h, lunarStarWork.row + steps * 2) : h;
    for (var y = lunarStarWork.row; y < end; y += 2) {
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
    lunarStarWork.row = end;
    if (end < h) return null;
    g.putImageData(img, 0, 0);
    var colours = [SKY.starDim, SKY.starDim, SKY.starMid, SKY.starBlue, SKY.starWarm];
    for (var s = 0; s < 230; s++) {
      g.fillStyle = colours[Math.floor(tileHash01(s, 1, 37) * 4.25)];
      g.fillRect(Math.floor(tileHash01(s, 2, 37) * w), Math.floor(tileHash01(s, 3, 37) * h), 1, 1);
    }
    lunarStarWork = null;
    return g.canvas;
  }

  function drawLunarStars(w, h, t, lift) {
    if (!lunarStars) lunarStars = buildLunarStars();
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
    if (!combatReduceMotion && f > 0 && f < 1) {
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

  // Shade the globes a few rows at a time while they are still out of sight.
  // Resuming a save or skipping ahead can finish a plate immediately.
  var lunarEarthWork;
  function lunarGlobe(w) {
    var g = lunarPlate(w, w).getContext('2d');
    return {g: g, img: g.createImageData(w, w), row: 0};
  }

  // Viewed from a distance the same little world has polar ice, curling
  // fronts and a scattering of lit settlements just across the terminator.
  function buildLunarEarth(steps) {
    var w = 572;
    if (!lunarEarthWork) lunarEarthWork = lunarGlobe(w);
    var work = lunarEarthWork, d = work.img.data;
    var end = steps ? Math.min(work.row + steps, w) : w;
    for (var y = work.row; y < end; y++) {
      for (var x = 0; x < w; x++) {
        var k = (y * w + x) * 4, nx = (x + 0.5 - w / 2) / 220, ny = (y + 0.5 - w / 2) / 220;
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
        var r = sand ? 163 : green ? 79 : coast ? 36 : 16;
        var gr = sand ? 132 : green ? 115 : coast ? 120 : 64;
        var b = sand ? 96 : green ? 91 : coast ? 147 : 134;
        // A spiral wind field breaks up the long horizontal weather bands.
        var cx = nx + 0.32, cy = ny - 0.19, radial = cx * cx + cy * cy;
        var spin = 3.5 / (1 + radial * 20), sn = Math.sin(spin), cs = Math.cos(spin);
        var sx = cx * cs - cy * sn, sy = cy * cs + cx * sn;
        var swirl = planetNoise(sx * 3, sy * 3);
        var wisps = planetNoise(sx * 82, sy * 119 + swirl * 6);
        var cloud = planetNoise(sx * 6, sy * 19 + swirl * 4) * 0.54 +
          planetNoise(sx * 22, sy * 37) * 0.24 + wisps * 0.16 + tileHash01(x,y,802) * 0.06;
        var frost = lunarEase((Math.abs(v) + warp - 2.23) * 4);
        var veil = Math.max(frost, lunarEase((cloud - .395) * 3.4)) * .93;
        var haze = Math.pow(1 - nz, 3), day = light * (.38 + .62 * Math.max(0, sun));
        var town = green && light < 0.35 && tileHash01(x, y, 62) > 0.956 && veil < 0.3;
        d[k] = 8 + ((r * (1 - veil) + 210 * veil) * day) + haze * (18 + light * 49) + (town ? 157 : 0);
        d[k + 1] = 17 + ((gr * (1 - veil) + 221 * veil) * day) + haze * (38 + light * 84) + (town ? 94 : 0);
        d[k + 2] = 39 + ((b * (1 - veil) + 217 * veil) * day) + haze * (80 + light * 56) + (town ? 27 : 0);
        d[k + 3] = 255;
      }
    }
    work.row = end;
    if (end < w) return null;
    work.g.putImageData(work.img, 0, 0);
    lunarEarthWork = null;
    return work.g.canvas;
  }

  // Silhouette of the two walls of the impact basin. Gaps between the
  // fractured peaks of the outer wall frame Earth over the landing site.
  var LUNAR_CREST = [
    [0,34, 38,21, 52,24, 87,8, 116,26, 162,33, 178,26, 196,37, 245,19,
     272,29, 302,14, 314,19, 326,17, 347,30, 372,22, 387,6, 399,2, 404,9,
     415,8, 440,30, 453,28, 471,36, 493,41, 518,27, 529,29, 544,22,
     566,36, 595,42, 621,36, 642,40, 665,37, 686,32, 708,15, 718,17,
     727,8, 749,25, 762,24, 806,39, 831,32, 855,37, 909,10, 924,23,
     954,17, 974,30, 999,26, 1024,34],
    [0,42, 30,34, 47,36, 66,26, 99,38, 121,23, 138,18, 175,32, 209,39,
     248,30, 269,12, 299,27, 313,29, 324,38, 355,33, 365,26, 394,28,
     415,40, 438,36, 461,26, 483,34, 512,43, 536,40, 563,32, 582,36,
     607,31, 632,40, 657,34, 683,21, 695,27, 713,33, 736,40, 763,30,
     778,18, 805,22, 817,20, 839,38, 871,34, 919,40, 959,29, 977,35,
     1008,30, 1024,42]
  ];

  function lunarFold(x, step, seed) {
    var i = Math.floor(x / step), mask = 1024 / step - 1, f = x / step - i;
    return tileHash01(i & mask, seed, 488) * (1 - f) + tileHash01((i + 1) & mask, seed, 488) * f;
  }

  function lunarFault(x, z, step, seed) {
    var row = Math.floor(z / step), t = z / step - row;
    var a = lunarFold(x, step, seed + row), b = lunarFold(x, step, seed + row + 1);
    return Math.abs(a + (b - a) * t - 0.5);
  }

  function lunarInks(ramp) {
    var bytes = new Uint8ClampedArray(4 * ramp.length);
    for (var i = 0; i < ramp.length; i++) {
      var rgb = parseInt(ramp[i].slice(1), 16);
      bytes[i*4] = rgb >> 16;
      bytes[i*4+1] = (rgb >> 8) & 255;
      bytes[i*4+2] = rgb & 255;
      bytes[i*4+3] = 255;
    }
    return new Uint32Array(bytes.buffer);
  }

  // A step is one depth of the slopes, then one part of the basin floor.
  var lunarRangeWork = {};
  function buildLunarRange(near, steps) {
    var w = 1024, h = near ? 290 : 92, work = lunarRangeWork[near];
    if (!work) {
      var g = lunarPlate(w, h).getContext('2d'), image = g.createImageData(w, h);
      work = lunarRangeWork[near] = {g: g, image: image, art: new Uint32Array(image.data.buffer),
        ramp: lunarInks(near ? LUNAR_BG.basin : LUNAR_BG.highlands), seed: near ? 813 : 130,
        floor: near ? 55 : 66, ridge: new Float32Array(w), run: new Float32Array(w),
        old: new Float32Array(w), line: new Float32Array(w), edge: new Uint8Array(w), step: 0};
      lunarRangeCrest(work, near);
    }
    var slopes = near ? 33 : 41, all = lunarRangeSteps(near);
    for (var end = steps ? Math.min(all, work.step + steps) : all; work.step < end; work.step++) {
      if (work.step < slopes) lunarRangeSlope(work, near, work.step, slopes - 1);
      else if (work.step === slopes) lunarRangeRim(work);
      else paintLunarBasin(work.art, w, h, work.step - slopes - 1);
    }
    if (work.step < all) return null;
    work.g.putImageData(work.image, 0, 0);
    lunarRangeWork[near] = null;
    work.g.canvas.ink = work.art;
    return work.g.canvas;
  }
  function lunarRangeSteps(near) { return near ? 34 + 8 + LUNAR_IMPACTS.length + 4 : 42; }

  function lunarRangeCrest(work, near) {
    var w = 1024, marks = LUNAR_CREST[near ? 1 : 0], floor = work.floor, seed = work.seed;
    work.art.fill(work.ramp[near ? 2 : 1], w * floor);
    work.edge.fill(floor);
    for (var x = 0, i = 0; x < w; x++) {
      if (x >= marks[i + 2]) i += 2;
      var f = (x - marks[i]) / (marks[i + 2] - marks[i]);
      work.ridge[x] = floor - 5 - marks[i+1] - (marks[i+3] - marks[i+1]) * f;
      work.run[x] = (lunarFold(x, 64, seed) - 0.5) * 80 + (lunarFold(x, 32, seed + 1) - 0.5) * 22;
    }
  }

  // Build the front slopes in depth order. Broad spurs fan out at the
  // foot, cut at different angles by two sets of finer rock fractures.
  // Project each row over the previous one, including its cast shadows.
  function lunarRangeSlope(work, near, sample, steps) {
    var w = 1024, floor = work.floor, seed = work.seed, ridge = work.ridge, run = work.run;
    var art = work.art, ramp = work.ramp, edge = work.edge, old = work.old, line = work.line, x, y;
    var t = sample / steps, z = t * 56, slope = 1 - t, bulge = 4 * t * slope;
    var base = floor - 5 + t * 5;
    for (x = 0; x < w; x++) {
      var u = x + t * run[x], j = Math.floor(u);
      var peak = ridge[j & 1023] * (1 - u + j) + ridge[(j + 1) & 1023] * (u - j);
      var shoulder = lunarFault(x - z * 0.37, z, 32, seed + 12);
      var ravine = lunarFault(u + z * 0.35, z * 0.7, 8, seed + 28);
      var cuts = lunarFault(x - z * 0.72, z * 0.8, 4, seed + 52);
      var height = peak * slope + bulge * (shoulder * 24 - 3.5);
      height += (ravine * 8 + cuts * 3.5 - 1.9) * (slope + bulge * 0.35);
      height += (tileHash01(x, z, seed) - 0.5) * 0.32;
      line[x] = height;
    }
    // Start up-sun of the seam so shadows also wrap on a full circuit.
    var shade = -1;
    for (x = -184; x < w; x++) {
      var here = line[x & 1023];
      shade = Math.max(shade - 0.24, here);
      if (x < 0) continue;
      var dx = (line[(x + 2) & 1023] - line[(x - 2) & 1023]) * 0.25;
      var dz = z ? (old[x] - here) * steps / 56 : 0.4;
      var light = (dx * 0.91 + dz * 0.11 + 0.29) / Math.sqrt(1 + dx * dx + dz * dz);
      var dark = shade > here + 0.25;
      var lit = dark ? 1.8 + light * 1.6 - Math.min(1, (shade - here) / 10) :
        3.4 + 7.0 * light - t * 2.20;
      if (near) lit = lit * (1 - 0.54*t) + 0.25*t;
      // Abrupt shelves along the tilted bedding. The upper shoulder
      // catches the raking sun and the step below drops into shadow.
      var bed = here + x * 0.125 + 2.8 * Math.abs(dx);
      var seam = bed - 8 * Math.floor(bed * 0.125);
      if (seam < 1.15) lit += dark ? 0.7 : 0.85;
      else if (seam < 2.3) lit -= 0.8;
      if (here > 16 && light > 0.35 && !dark) lit += 0.34;
      var ink = Math.max(0, Math.min(10, Math.floor(lit)));
      var y0 = Math.max(0, Math.floor(base - here)), y1 = z ? Math.floor(base - old[x] - 5 / steps) : y0;
      for (y = Math.max(0, Math.min(y0, y1)); y <= Math.max(y0, y1); y++) art[y * w + x] = ramp[ink];
      if (y0 < edge[x]) edge[x] = y0;
    }
    work.line = old; work.old = line;
  }

  function lunarRangeRim(work) {
    var w = 1024, edge = work.edge;
    for (var x = 0; x < w; x++) {
      var up = edge[(x - 3) & 1023] - edge[(x + 3) & 1023];
      if (up > 0) work.art[edge[x] * w + x] = work.ramp[up > 2 ? 10 : 8];
    }
  }

  // A low view across the ejecta. The broken outer lip catches sunlight
  // on the left. Inside the bowl only the opposite wall sees the sun.
  function lunarBowl(art, ink, cx, cy, r, seed) {
    var ry = r * (0.113 + tileHash01(seed, 6, 72)*0.049 + cy * 0.00035), skew = tileHash01(seed, 18, 352) * 0.14 - 0.07;
    var x0 = Math.floor(-r * 1.65), y0 = Math.floor(-ry * 1.68);
    var age = tileHash01(seed, 3, 511), central = r > 38 && age < 0.45;
    var aspect = 0.29 + tileHash01(seed, 1, 992) * 0.27;
    var wear = r < 11 ? 0.6 : age * 0.68;
    if (r > 27 && age < 0.55) {
      for (var j = 0; j < 47; j++) {
        var angle = tileHash01(j, seed, 24) * Math.PI * 2;
        var dx = Math.cos(angle), dy = Math.sin(angle) * ry / r;
        var length = r * (1.26 + tileHash01(j, seed, 47) * 1.3);
        for (var along = r; along < length; along++) {
          var sy = cy + Math.round(dy * along);
          if (sy < 55 || sy > 285) continue;
          if (tileHash01(j, along, 832) > (along / length) * 0.8)
            art[sy*1024 + ((cx + Math.round(dx*along)) & 1023)] = ink[along > r * 1.42 ? 4 : 5];
        }
      }
    }
    for (var y = y0; y <= -y0; y++) {
      var row = y + cy;
      if (row < 54 || row > 287) continue;
      for (var x = x0; x <= -x0; x++) {
        var u = x / r, v = y / ry + u * skew;
        if (u*u + v*v > 2.25) continue;
        var noise = tileHash01(x, y, seed) - 0.5;
        var d = Math.sqrt(u * u + v * v) + noise * 0.053 +
          (0.11 + age * 0.13) * (lunarFold(x + y * 3, 8, seed + 32) - 0.5);
        var sun = u * 0.90 + v * aspect;
        var tone, k = row * 1024 + ((x + cx) & 1023);
        if (d > 1.11) {
          // Discontinuous apron, with debris shadow streaming down-sun.
          if (d + noise * 0.45 > 1.39) continue;
          if (sun > 0.67 && d < 1.33) tone = 1;
          else if (noise > 0.10 && d < 1.20) tone = 4;
          else continue;
        } else if (d > 0.90 + age * 0.10) {
          tone = sun < -0.48 ? 7 : sun < 0.18 ? 5 : 2;
          if (noise > 0.32 && sun < 0.32) tone++;
          if (d > 1.05 && noise < -0.18) tone = 3;
        } else if (d > 0.78 - 0.32 * sun && sun > 0.12) {
          tone = d > 0.83 ? 6 : d > 0.68 ? 5 : 3;
          if (noise < -0.2) tone--;
        } else {
          tone = sun < -0.23 + age * 0.67 + 0.31 * v * v + noise * 0.09 || d > 0.76 ? 0 : 1;
          if (central && Math.abs(u + 0.11) + Math.abs(v + 0.12) * 0.42 + noise * 0.09 < 0.18)
            tone = u < -0.10 ? 5 : 2;
        }
        art[k] = ink[Math.round(tone + (3 - tone) * wear)];
      }
    }
  }

  var LUNAR_IMPACTS = [
    [33,68,25], [191,82,41], [277,61,9], [330,71,25], [389,79,9],
    [451,63,14], [557,85,17], [610,68,38], [703,78,12], [829,68,22],
    [913,78,10], [56,106,18], [134,148,71], [299,103,42], [392,138,21],
    [492,112,40], [699,97,36], [902,120,84], [83,225,108], [348,195,85],
    [531,251,63], [709,174,27], [740,183,13], [932,238,111]
  ];

  // Part 0 is the scree, 1 to 7 the ridges, then each large impact in turn
  // and the small ones in four groups. Later parts paint over earlier ones.
  function paintLunarBasin(art, w, h, part) {
    var ink = lunarInks(LUNAR_BG.dust), x, y;
    // Rolling scree at the foot of the scarps. The shadow follows the
    // windward hills across the plain and breaks up on narrow ridges.
    if (part === 0) for (x = 0; x < w; x++) {
      var edge = Math.floor(48 + lunarFold(x, 32, 646) * 6 + lunarFold(x, 8, 9) * 2);
      var shadow = 3 + lunarFold(x - 23, 64, 366) * 7;
      for (y = edge; y < 66; y++) {
        var n = tileHash01(x, y, 894);
        var shade = y - edge + 2 * n < shadow;
        art[y * w + x] = ink[shade ? (n < 0.12 ? 2 : 1) : (n > 0.94 ? 4 : 3)];
      }
    }
    // Foreshortened ridges of rock dust, with only isolated raised edges.
    if (part > 0 && part < 8) for (var i = part * 500 - 500; i < part * 500; i++) {
      x = Math.floor(tileHash01(i, 2, 72) * w);
      y = 57 + Math.floor(tileHash01(i, 1, 72) * (h - 61));
      var width = 1 + Math.floor((y * 0.096) * tileHash01(i, 3, 72));
      var tilt = (tileHash01(i, 4, 72) - 0.5) * 0.22;
      var tone = tileHash01(i, 5, 72) > 0.53 ? 2 : 4;
      for (var j = 0; j < width; j++) {
        var row = y + Math.round(j * tilt + lunarFold(x + j, 8, 43));
        art[row * w + ((x + j) & 1023)] = ink[tone];
      }
    }
    var large = part - 8, small = large - LUNAR_IMPACTS.length;
    if (large >= 0 && small < 0) {
      var bowl = LUNAR_IMPACTS[large];
      lunarBowl(art, ink, bowl[0], bowl[1], bowl[2], 237 + large);
    }
    if (small >= 0) for (i = small * 16; i < Math.min(62, small * 16 + 16); i++) {
      x = Math.floor(tileHash01(i, 17, 862) * w);
      y = 58 + Math.floor(tileHash01(i, 18, 862) * 214);
      lunarBowl(art, ink, x, y, 4 + tileHash01(i, 34, 862) * y * 0.067, 163 + i);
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

  function drawLunarEarth(x, y, size) {
    if (!lunarEarth) lunarEarth = buildLunarEarth();
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(lunarEarth, x-size/2, y-size/2, size, size);
    ctx.restore();
  }

  function drawLunarSky(w, h, scrollX, altitude, t) {
    // The rock wall covers the full frame below the deepest crater.
    if (altitude < -h - 10 * TILE) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    drawLunarStars(w, h, t, 0);
    // One circuit of the basin must join at the meridian, even when
    // the camera position has been wrapped for a long-running save.
    var longitude = scrollX / (LUNAR_COLS * TILE);
    var drift = Math.sin(longitude * Math.PI * 2);
    if (lunarPrism()) lunarProject(w,h,t,drift);
    var diameter = Math.min(w * 0.43, h * 0.41);
    var x = w * 0.705 - drift * 10;
    var y = h * (0.238 + 0.33 * lunarEase(0.5 - 0.5 * Math.cos(longitude * Math.PI * 2))) + Math.max(-0.2 * h, Math.min(h * 0.12, altitude * 0.038));
    drawLunarEarth(x,y,diameter);
    if (!lunarRange) lunarRange = buildLunarRange(false);
    if (!lunarMare) lunarMare = buildLunarRange(true);
    drawLunarBand(lunarRange, w, h, drift * 50, h * 0.306 + altitude * 0.15, LUNAR_BG.highlands[1]);
    drawLunarBand(lunarMare, w, h, longitude * 1024, h * 0.343 + altitude * 0.27, LUNAR_BG.basin[2]);
    ctx.restore();
  }

  // Keep an open lane alongside the limb, even in narrow windows.
  function lunarArrivalRadius(w,h) { return Math.min(h*.31,w*.215); }
  function lunarArrivalX(w,h,course) {
    var r=lunarArrivalRadius(w,h);
    var center=Math.min(w*.294,w*.5-r*1.14);
    return Math.max(r+w*.01,center-w*.048*(course||0));
  }

  function drawLunarApproach(w, h, p, t) {
    if (p <= 0) { lunarBakeP = 0; return; }
    // A brief view past the limb. Drive the reveal in both directions
    // with height, so an early release and a fast launch look different.
    var edge=.315, suborbital=!lunarActive && !lunarLaunchReady();
    if (suborbital) {
      var rise=lunarAltitude()-lunarCeiling();
      p=edge*(1-Math.exp(-p/edge))+.16*lunarEase((rise+7)/10)+.11*lunarEase((rise-.5)/5);
    }
    lunarBakeRate = Math.max(p - lunarBakeP, lunarBakeRate * 0.95); lunarBakeP = p;
    // One bake at a time, in the order the climb needs them, so landing only
    // needs a few blits. Restores can still build on demand.
    if (!lunarStars) lunarStars = lunarBake(p, 0.03, 144, buildLunarStars);
    else if (!lunarEarth) lunarEarth = lunarBake(p, 0.09, 572 - (lunarEarthWork ? lunarEarthWork.row : 0), buildLunarEarth);
    else if (!lunarDisc) lunarDisc = lunarBake(p, 0.175, lunarDiscLeft(), buildLunarDisc);
    else if (p > 0.49 && !lunarRange) lunarRange = lunarBake(p, 0.66, lunarRangeSteps(false), function (n) { return buildLunarRange(false, n); });
    else if (p > 0.67 && !lunarMare) lunarMare = lunarBake(p, 0.96, lunarRangeSteps(true), function (n) { return buildLunarRange(true, n); });
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    var a = ctx.globalAlpha, fade = lunarEase(p / edge);
    var course=combatReduceMotion?0:lunarCourse;
    ctx.globalAlpha = a * fade;
    // Under a third of a percent visible until the plate is ready.
    if (lunarStars || p > 0.03) drawLunarStars(w, h, t, p * 0.19);
    if (p > 0.095) {
      var retreat = lunarEase((p - 0.05) / 0.95);
      var size = Math.max(w,h)*2.16*(1-retreat)+Math.min(w*.43,h*.41)*1.24*retreat;
      var center = w*(.5+.3*retreat-.025*course);
      // Track the visible edge, excluding the transparent halo. The
      // planet recedes monotonically and never passes through the rig.
      var top = h*.646*(1-retreat)+(h*1.015-Math.min(w*.43,h*.41)*1.24/2.6)*retreat;
      ctx.globalAlpha=a*lunarEase((p-.095)*4.4);
      drawLunarEarth(center,top+size/2.6,size);
    }
    if (suborbital) lunarSlipstream(w,h,0,0,.76*lunarEase((rise+10)/9),0,player);
    if (p>.18) {
      var approach=(p-.18)/.82;
      var zoom=.08+.37*approach*approach+.55*Math.pow(approach,6);
      var radius=lunarArrivalRadius(w,h)*zoom;
      var x=w*.5+(lunarArrivalX(w,h,course)-w*.5)*lunarEase(approach);
      var y=h*(.16+.19*approach*approach);
      // Leave room for the lift warning above the distant disc on phones.
      if (suborbital && isMobile) y=Math.max(y,66+radius);
      ctx.globalAlpha=a*lunarEase((p-.18)*6.5);
      if (!suborbital) lunarSlipstream(w,h,t,0,.68*lunarEase((p-.46)/.54),lunarBank);
      drawLunarGlobe(x,y,radius,.14*approach*approach,-.105);
      if (lunarRange && lunarMare && !lunarHorizonArt) lunarHorizonArt=lunarHorizonPlates();
    }
    ctx.restore();
  }
