  /* ====== WEATHER: clouds, precipitation, storms ====== */
  // Full dynamic above-ground weather. Three subsystems share one mood-driven
  // state machine:
  //   1. Clouds: cached continuous volumes, scattered in broad banks with
  //      open sky between them. Soft unions join billows BEFORE shading;
  //      depth drives opacity, surface slope and height drive diffuse light.
  //      One bank is one sprite, with no secondary outlines stamped over it.
  //      Day/night recolouring, world altitude, wind and the overcast veil
  //      share the existing weather state and tuning controls.
  //   2. Precip  — WORLD-anchored rain streaks / snow flakes, wind-skewed,
  //                pooled. Drops live at world positions (the field stays put
  //                while the camera moves) and die on the first solid tile,
  //                so precip lands on the ground but falls on down shafts.
  //   3. Storm   - coverage→1, dark clouds, heavy precip, lightning down open shafts.
  //
  // Evolving volumes are prepared off-thread for visible banks. Interpolate
  // the light and density maps before drawing a single image per cloud.
  // BACKGROUND_STYLE.md §15 documents the
  // deviation from strict pixel-dither discipline (clouds are smooth-upscaled,
  // matching the GL sky) that "gorgeous, overdone" buys us.

  // ----- Feel / look levers (gm 'weather' group; see TUNING.md §5.4) -----
  // deckDensity / deckAltScale / deckThin keep their deck-era NAMES (the sky
  // presets in 380 dial them) but now shape the instanced-cloud field:
  // instance density, field altitudes, and high-altitude thinning toward space.
  var weatherTune = {
    enabled:    1,     // master on/off
    driftScale: 1.0,   // surfaceWind → cloud-drift multiplier
    baseDrift:  6,     // px/s gentle drift in dead calm
    precipRate: 1.0,   // precip particle-count multiplier
    precipSpeed:1.0,   // precip fall-speed multiplier
    lightning:  1,     // storms light the surface
    rimGlow:    1.0,   // silver-lining edge brightness (bake)
    highlight:  1.0,   // sunlit-face brightness scale
    shadow:     1.0,   // cloud-base brightness scale (lower = moodier)
    contrast:   1.0,   // cloud internal contrast
    layerAlpha: 1.0,   // global cloud opacity
    softness:   1.0,   // cloud-edge feather (puff hardness; re-bakes on change)
    morphSpeed: 0.075,  // active-play rate for rising and evaporating billows, 0 freezes shape
    precipMode: 0,     // 0 weather front / 1 force rain / 2 force snow
    veil:       1.0,   // overcast/storm stratus-sheet strength
    deckDensity:  1.0, // cloud-instance density across the whole field
    deckAltScale: 1.0, // multiplies every cloud altitude — the field rides higher / lower
    deckThin:     0.50 // fade rate toward space (higher = thinner up high, 0 = solid to the top)
  };

  // ----- Mood table: targets the sim eases toward -----
  //   cov   = cloud coverage 0..1   dark = storm-darkening 0..1
  //   pcp   = precip intensity 0..1  wind = extra wind bias 0..1   lit = lightning
  var WEATHER_MOODS = [
    { name: 'clear',    cov: 0.05, dark: 0.00, pcp: 0.00, wind: 0.00, lit: 0 },
    { name: 'fair',     cov: 0.30, dark: 0.04, pcp: 0.00, wind: 0.05, lit: 0 },
    { name: 'cloudy',   cov: 0.58, dark: 0.16, pcp: 0.00, wind: 0.15, lit: 0 },
    { name: 'overcast', cov: 0.90, dark: 0.40, pcp: 0.06, wind: 0.25, lit: 0 },
    { name: 'precip',   cov: 0.93, dark: 0.50, pcp: 0.58, wind: 0.42, lit: 0 },
    { name: 'storm',    cov: 1.00, dark: 0.72, pcp: 1.00, wind: 0.85, lit: 1 }
  ];
  // Markov transition weights (index → [idx, weight] pairs). Keeps fair/cloudy
  // skies dominant, storms reachable but transient.
  var WEATHER_NEXT = [
    [[0, 0.30], [1, 0.70]],                          // clear
    [[0, 0.25], [1, 0.35], [2, 0.40]],               // fair
    [[1, 0.35], [2, 0.30], [3, 0.35]],               // cloudy
    [[2, 0.35], [3, 0.25], [4, 0.40]],               // overcast
    [[3, 0.45], [4, 0.30], [5, 0.25]],               // precip
    [[4, 0.60], [3, 0.40]]                           // storm
  ];

  var weather = {
    mood: 1, moodT: 30,
    cov: 0.30, dark: 0.04, pcp: 0.0, wind: 0.0,    // live eased values
    tcov: 0.30, tdark: 0.04, tpcp: 0.0, twind: 0.0, // targets
    driftAccum: 0,                                   // wind-drift integral (world px; rows scale it)
    veilDrift: 0,
    morph: 0, rollWind: 0, breeze: 0,                // shape clock, wind shear and bank velocity
    flash: 0, flashT: 8, dbl: 0, strikes: 0          // lightning
  };
  var weatherForce = -1;   // dev override: -1 auto, else locked mood index

  // The current world is a single cold (permafrost) surface biome, so precip is
  // snow. When the horizontal town/biome expansion (015-regions.js) feeds
  // worldgen, key this to surface temperature instead.
  function weatherCold() { return true; }
  function weatherPrecipType() {
    if (weatherTune.precipMode === 1) return 'rain';
    if (weatherTune.precipMode === 2) return 'snow';
    if (typeof worldRainEnabled !== 'undefined' && worldRainEnabled && rain.climate) return rain.climate.kind || 'rain';
    return weatherCold() ? 'snow' : 'rain';
  }

  // ----- Value-noise base (wrapped in X; sprites zero their borders anyway) -----
  function wHash(ix, iy, seed) {
    var n = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 0x9E3779B1);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function wSmooth(t) { return t * t * (3 - 2 * t); }
  function wClamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  // Value noise, lattice wrapped mod `px` in X (Y is free — the envelopes fade
  // top and bottom so it never needs to wrap).
  function wVal(gx, gy, px, seed) {
    var ix0 = Math.floor(gx), iy0 = Math.floor(gy);
    var fx = gx - ix0, fy = gy - iy0;
    var wx0 = ((ix0 % px) + px) % px;
    var wx1 = ((ix0 + 1) % px + px) % px;
    var iy1 = iy0 + 1;
    var v00 = wHash(wx0, iy0, seed), v10 = wHash(wx1, iy0, seed);
    var v01 = wHash(wx0, iy1, seed), v11 = wHash(wx1, iy1, seed);
    var sx = wSmooth(fx), sy = wSmooth(fy);
    var a = v00 + (v10 - v00) * sx;
    var b = v01 + (v11 - v01) * sx;
    return a + (b - a) * sy;
  }
  // Billow fbm in [0,1]. u ∈ [0,1) across tile width; ny in the same scale.
  // Periodic in u so the veil tile repeats seamlessly across the screen.
  function wBillow(u, ny, baseCells, seed, oct) {
    var amp = 0.55, sum = 0, norm = 0;
    for (var o = 0; o < oct; o++) {
      var period = baseCells << o;
      var n = wVal(u * period, ny * period, period, seed + o * 1013);
      n = Math.abs(n * 2 - 1);          // billow → puffy lobes
      sum += n * amp; norm += amp; amp *= 0.5;
    }
    return 1 - sum / norm;              // invert so masses are bright, creases dark
  }
  // ----- Cloud sprite pool -----
  // Three scale families, each with eight deterministic silhouettes. The
  // generous transparent gutter prevents a clipped edge under any seed.
  // Main billows sketched as (centre x, half width, height above the base),
  // in percent of the tile. The small banks have room to stand up on their
  // own. The big ones spread out, sometimes with a saddle or a long shelf.
  // The worker receives the same profiles as the synchronous baker.
  var CLOUD_CLASSES = [
    { tw: 288, th: 80, worldW: 440, contrast: 0.66, alpha: 0.56, cirrus: true, baseSeed: 41011 },
    { tw: 288, th: 144, worldW: 285, contrast: 0.84, alpha: 0.98, cirrus: false, baseSeed: 52021,
      forms: [
        [[23,13,21], [37,18,35], [48,15,61], [61,12,47], [70,13,25], [82,12,10]],
        [[19,17,10], [40,24,15], [58,19,23], [74,15,29], [85,11,11]],
        [[18,14,18], [30,15,28], [39,14,43], [52,15,16], [70,14,32], [80,14,16]],
        [[21,19,8], [38,14,17], [54,15,34], [65,14,61], [76,12,39], [82,11,21]],
        [[18,12,25], [31,15,42], [47,13,24], [61,15,19], [77,20,7]],
        [[26,12,16], [38,14,40], [54,17,56], [65,12,51], [74,12,20]],
        [[15,11,11], [30,17,31], [47,15,22], [59,17,34], [74,14,15], [84,11,7]],
        [[22,13,19], [34,12,56], [43,14,64], [55,15,27], [73,15,15]]
      ] },
    { tw: 384, th: 176, worldW: 430, contrast: 0.88, alpha: 1.00, cirrus: false, baseSeed: 63031,
      forms: [
        [[16,12,15], [28,14,38], [37,15,57], [48,14,46], [60,13,25], [72,14,19], [84,13,8]],
        [[18,15,10], [36,17,22], [49,18,36], [63,13,23], [76,18,31]],
        [[18,15,13], [33,15,30], [42,13,50], [54,14,53], [70,15,38], [81,13,17]],
        [[18,15,8], [34,18,14], [53,17,19], [67,15,25], [80,15,13]],
        [[20,14,20], [33,14,21], [46,19,13], [64,15,40], [73,14,57], [84,12,22]],
        [[15,12,8], [28,15,13], [45,19,24], [57,15,32], [69,14,31], [83,14,13]],
        [[16,13,21], [31,15,34], [43,13,29], [57,17,18], [77,22,7]],
        [[16,12,15], [29,13,27], [40,14,41], [51,17,23], [68,13,37], [80,14,24]]
      ] }
  ];
  var CLOUD_VARIANTS = 8;          // four per row parity, see weatherCloudVariant
  var cloudSprites = null;         // [class][variant] = { color, ctx, img, lum, den, ready, dirty }
  var cloudBakeCursor = 0;        // carry the queue position across tuning changes
  var cloudBakeKey = -1;           // softness/rim bake-lever bucket → re-bake on change
  var cloudLightBucket = -999999, cloudLightControls = null;
  var cloudFrame = 0, cloudMotionCursor = 0, cloudLastMorph = 0, cloudLastSync = -1;

  // ----- The cloud FIELD — a continuous-altitude scatter you fly THROUGH -----
  // v26.38: the LANES this replaced (fixed altitudes + small jitter) still read
  // as horizontal rows of clouds, the same defect as the decks one level up.
  // Now ONE 2D hash lattice covers (x, altitude): rows of cells from just
  // above the ridge to the top of the weather (CLOUD_ROWS), and
  // slot (k, j) hashes whether it holds a cloud and WHERE inside the cell —
  // full-cell jitter in BOTH axes, so cloud altitude is CONTINUOUS and nothing
  // can line up. Every look property is a smooth function of the cloud's OWN
  // altitude (inline in the draw walk): near the ridge clouds are small, pale
  // and far (the valley-distance depth cue that used to be a special horizon
  // lane), the low-mid sky carries full-size cumulus, cirrus wisps take over
  // past ~1.7k via a dithered blend, and density thins toward space. Vertical
  // screen position tracks true world altitude (parallax 1) — you fly through
  // the field, sizes locked (the deck-era expand/contract bug stays dodged:
  // sprites have fixed world size). Horizontal MOTION (camera parallax hPar +
  // wind drift) is shared per ROW so cell enumeration stays consistent under
  // any camera x and unbounded drift accumulation; several motion planes read as
  // smooth depth while POSITIONS stay continuous. Coverage fills and empties
  // the same slots low-hash-first, so weather changes fade individual clouds.
  // Rows follow a geometric progression — short/narrow cells low (the sky is
  // bottom-heavy and the resting view needs the candidates), tall/wide cells
  // high (space thins out). Altitude stays continuous: full-height jitter
  // inside each row and the rows abut, so no boundary can show.
  var CLOUD_FIELD_SEED = 7372;
  var CLOUD_ROWS = (function () {
    var rows = [], lo = 70, h = 150, w = 290;
    while (lo < 3400) {
      rows.push({ lo: lo, h: h, w: w });
      lo += h; h = Math.round(h * 1.26); w = Math.round(w * 1.13);
    }
    return rows;   // Geometrically increasing cells, from the ridge to ~4k altitude
  })();
  var CLOUD_ALT_TOP = CLOUD_ROWS[CLOUD_ROWS.length - 1].lo + CLOUD_ROWS[CLOUD_ROWS.length - 1].h;

  // ----- Overcast stratus VEIL — one continuous sheet, eases in cov ≳ 0.7 -----
  // The deliberate "solid grey day" reading comes from a single soft repeating
  // tile stretched over the whole sky + a top-weighted gradient (denser aloft),
  // NOT from stacking strips. Fades with player altitude so a high climb
  // breaks out above the weather into clear sky.
  var VEIL_TW = 480, VEIL_TH = 288;
  var VEIL_WORLD_W = 1150;         // world px per horizontal repeat
  var VEIL_ALT_FADE0 = 2000, VEIL_ALT_FADE1 = 3600;   // player alt → veil gone
  var veilTile = null;             // { color, ctx, img, lum, den, ready, dirty }

  function weatherInitSprites() {
    cloudSprites = [];
    cloudLastMorph = weather.morph; cloudLastSync = -1;
    for (var ci = 0; ci < CLOUD_CLASSES.length; ci++) {
      var C = CLOUD_CLASSES[ci], row = [];
      for (var vi = 0; vi < CLOUD_VARIANTS; vi++) {
        var c = document.createElement('canvas');
        c.width = C.tw; c.height = C.th;
        row.push({
          lum: new Uint8ClampedArray(C.tw * C.th),
          den: new Uint8ClampedArray(C.tw * C.th),
          color: c, from: { canvas: c, ctx: c.getContext('2d'), pose: null }, to: null, blend: null,
          step: 0.056 + 0.012 * wHash(vi, 37, C.baseSeed), seen: -1, next: null,
          ready: false, dirty: true, recolorDirty: false
        });
      }
      cloudSprites.push(row);
    }
    var v = document.createElement('canvas');
    v.width = VEIL_TW; v.height = VEIL_TH;
    var vctx = v.getContext('2d');
    veilTile = {
      lum: new Uint8ClampedArray(VEIL_TW * VEIL_TH),
      den: new Uint8ClampedArray(VEIL_TW * VEIL_TH),
      color: v, ctx: vctx, hi: null, job: null,
      pat: null, ready: false, dirty: true, recolorDirty: false
    };
  }

  // A shared wraparound erosion field. Only the lookup coordinates change
  // as air rises and shears. Build once per worker, including at warmup.
  function weatherErosionField() {
    if (weatherErosionField.tile) return weatherErosionField.tile;
    var tile = new Float32Array(128 * 128);
    for (var period = 8, weight = 0.54; period <= 64; period *= 2, weight *= 0.5) {
      var mask = period - 1;
      for (var y = 0; y < 128; y++) {
        var fy = y * period / 128, j = fy | 0, j1 = (j + 1) & mask;
        var sy = wSmooth(fy - j);
        for (var x = 0; x < 128; x++) {
          var fx = x * period / 128, i = fx | 0, i1 = (i + 1) & mask;
          var sx = wSmooth(fx - i);
          var a = wHash(i, j, period), b = wHash(i1, j, period);
          var c = wHash(i, j1, period), d = wHash(i1, j1, period);
          tile[y * 128 + x] += ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy - 0.5) * weight;
        }
      }
    }
    weatherErosionField.tile = tile;
    return tile;
  }
  function weatherErode(tile, x, y) {
    var i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    var row = (j & 127) << 7, next = ((j + 1) & 127) << 7;
    var l = i & 127, r = (i + 1) & 127;
    var a = tile[row + l], b = tile[next + l];
    return (a + (tile[row + r] - a) * fx) * (1 - fy) + (b + (tile[next + r] - b) * fx) * fy;
  }

  // Rasterize each ellipsoid only inside its own footprint. The margin
  // leaves room for the upwind shoulder outside the final sprite. Volume
  // unions happen BEFORE erosion and lighting, never as painted outlines.
  function weatherCloudRoll(field, width, height, x, y, rx, ry, depth) {
    var cx = x * width * 0.84 + width * 0.08, cy = y * height * 0.84 + height * 0.08;
    rx *= width * 0.84; ry *= height * 0.84;
    var startY = Math.max(0, Math.ceil(cy - ry)), endY = Math.min(height - 1, Math.floor(cy + ry));
    var invX = 1 / rx;
    for (var py = startY; py <= endY; py++) {
      var dy = (py - cy) / ry, q = 1 - dy * dy;
      if (q <= 0) continue;
      var extent = Math.sqrt(q) * rx;
      var endX = Math.min(width - 1, Math.floor(cx + extent));
      for (var px = Math.max(0, Math.ceil(cx - extent)); px <= endX; px++) {
        var idx = py * width + px, dx = (px - cx) * invX;
        var z = field[idx], lz = depth * Math.sqrt(Math.max(0, q - dx * dx));
        var h = Math.max(0, Math.min(0.10 - Math.abs(z - lz), z * 2, lz * 2));
        field[idx] = Math.max(z, lz) + h * h * 2.5;
      }
    }
  }

  // Follow a slanting ray from just inside the visible skin. The depth
  // field is the front half of the bank, so a neighbour only intercepts
  // light above the ray's current z. Four successively wider footprints
  // approximate the optical path through the near folds and far towers.
  function weatherCloudBeam(depth, i, stride, room, d) {
    var z = d * 0.90, tau = 0;
    if (room >= 1)  tau += 1.9 * Math.max(0, depth[i + stride] - Math.max(0, z - 0.008));
    if (room >= 3)  tau += 2.9 * Math.max(0, depth[i + stride * 3] - Math.max(0, z - 0.023));
    if (room >= 7)  tau += 3.6 * Math.max(0, depth[i + stride * 7] - Math.max(0, z - 0.049));
    if (room >= 13) tau += 4.5 * Math.max(0, depth[i + stride * 13] - Math.max(0, z - 0.080));
    return Math.exp(-tau);
  }

  // Each tower has a different updraft. Smaller rolls grow out of its
  // shoulder, travel upward, curl downwind and evaporate. Keep the base at
  // its condensation altitude. Time and air travel come from active play.
  function weatherBuildSprite(C, vi, edgeSoftness, rimGlow, morph, wind, travel) {
    var tw = C.tw, th = C.th, seed = C.baseSeed + vi * 7919, size = tw * th;
    var S = { lum: new Uint8ClampedArray(size), den: new Uint8ClampedArray(size), sides: new Uint16Array(size),
      span: new Uint16Array(th * 2) };
    var scratch = weatherBuildSprite.scratch;
    if (!scratch || scratch.volume.length < size) {
      scratch = weatherBuildSprite.scratch = { volume: new Float32Array(size),
        depth: new Float32Array(size), detail: new Float32Array(size) };
    }
    var volume = scratch.volume, depth = scratch.depth, detail = scratch.detail;
    volume.fill(0, 0, size); depth.fill(0, 0, size);
    var tile = weatherErosionField(), li, px, py, idx;
    var base = 0.70 + wHash(vi, 5, seed) * 0.05;
    var lean = (wHash(vi, 7, seed) - 0.5) * 0.22;
    var shear = wHash(vi, 27, seed);
    var t = morph * (0.87 + wHash(vi, 73, seed) * 0.29);
    var air = wind || 0, flow = travel || 0;
    if (C.cirrus) {
      // A soft head sheds long ribbons on separate currents.
      var head = 0.24 + wHash(vi, 11, seed) * 0.52 + 0.026 * Math.sin(t * 1.36 + vi);
      var bend = (wHash(vi, 13, seed) - 0.5) * 2.1 + 0.25 * Math.sin(t * 1.22 + seed);
      var count = 3 + vi % 3;
      var spread = 0.10 + 0.32 * wHash(vi, 29, seed);
      weatherCloudRoll(volume, tw, th, head, 0.50, 0.16 + 0.17 * shear,
        0.09 + 0.09 * (1 - shear) + 0.025 * Math.cos(t * 1.7 + seed), 0.178);
      for (li = 1; li < count; li++) {
        var wave = t * (1 + li * 0.23) + 6.283 * wHash(li, 23, seed);
        weatherCloudRoll(volume, tw, th, 0.32 + 0.36 * wHash(li, 15, seed) + 0.032 * Math.sin(wave),
          0.50 + (wHash(li, 17, seed) - 0.5) * spread + 0.023 * Math.cos(wave),
          0.19 + 0.33 * wHash(li, 19, seed) + 0.038 * Math.cos(wave * 0.7) + 0.044 * Math.abs(air),
          0.022 + 0.043 * wHash(li, 21, seed), 0.105 + 0.030 * Math.sin(wave));
      }
    } else {
      var form = C.forms[vi];
      var slope = (wHash(vi, 9, seed) - 0.5) * 0.09;
      var first = form[0][0] * 0.01, last = form[form.length - 1][0] * 0.01;
      weatherCloudRoll(volume, tw, th, (first + last) * 0.5, base - 0.065,
        (last - first) * 0.5 + 0.065, 0.116, 0.21);
      for (li = 0; li < form.length; li++) {
        var x = form[li][0] * 0.01, rx = form[li][1] * 0.01, height = form[li][2] * 0.01;
        var mass = wClamp01((height - 0.05) / 0.32);
        var phase = wHash(li, 89, seed) * Math.PI * 2;
        var rise = t * (1.16 + 0.74 * wHash(li, 79, seed)) + phase;
        // A thermal passes across several neighbouring columns. A slower,
        // broad pressure change and a local roll prevent a repeated pulse.
        var thermal = wVal(x * 3.1 - flow * 0.45, t * 0.91, 16381, seed + 179) * 2 - 1;
        var lift = 0.48 * Math.sin(rise) + 0.19 * Math.sin(rise * 1.67 + phase) + 0.46 * thermal;
        height += (0.016 + 0.052 * mass) * lift - 0.67 * Math.max(0, height - 0.56);
        x += (0.005 + 0.010 * mass) * Math.cos(rise * 0.81 + phase);
        rx *= 1 - 0.052 * lift + 0.032 * Math.sin(rise * 1.52);
        var ry = height * 0.59;
        var y = base - height + ry + (x - 0.5) * slope + (wHash(li, 11, seed) - 0.5) * 0.046;
        var thick = 0.095 + 0.235 * mass + 0.075 * wHash(li, 15, seed);
        weatherCloudRoll(volume, tw, th, x, y, rx, ry, thick);
        var children = Math.floor(mass * 4 + wHash(li, 13, seed) * 2);
        for (var child = 0; child < children; child++) {
          var age = t * (0.29 + 0.19 * wHash(li, child + 61, seed)) + wHash(li, child + 51, seed);
          age -= Math.floor(age);
          var bloom = Math.sin(Math.PI * age);
          bloom *= bloom;
          var angle = Math.PI * (1 + (child + wHash(li, child + 31, seed)) / children);
          var r = (0.25 + wHash(li, child + 41, seed) * 0.23) * (0.55 + bloom * 0.60);
          var span = 0.64 + 0.22 * bloom;
          weatherCloudRoll(volume, tw, th, x + (Math.cos(angle) * span + air * (age - 0.5) * 0.34) * rx,
            y + (Math.sin(angle) * span - (age - 0.5) * 0.34) * ry,
            rx * r, Math.min(rx * 2.2, ry) * r, thick * (0.78 * bloom));
        }
      }
    }
    var softness = 0.70 + edgeSoftness * 0.30;
    var ox = 128 * wHash(vi, 53, seed), oy = 128 * wHash(vi, 59, seed);
    for (py = 1; py < th - 1; py++) {
      var v = py / (th - 1);
      var skirt = 0.82 * shear * wSmooth(wClamp01((v - base + 0.23) / 0.23));
      var grainY = C.cirrus ? v * 1.20 : v * 0.69 + skirt * 0.17;
      var broadY = oy + v * 57 + t * 2.9, fineY = ox + grainY * 224 + t * 9.5;
      var broadX = ox - flow * 4.2, fineX = oy - flow * 14 - air * skirt * 4;
      var vTaper = wSmooth(wClamp01(v / 0.08)) * wSmooth(wClamp01((1 - v) / 0.08));
      if (!C.cirrus && v > base + 0.16) break;
      for (px = 1, idx = py * tw + 1; px < tw - 1; px++, idx++) {
        var u = px / (tw - 1);
        var n = weatherErode(tile, broadX + u * 112, broadY);
        var grain = weatherErode(tile, fineX + u * 224, fineY);
        var ux = u + grain * (C.cirrus ? 0.064 : 0.048);
        var vy = v + n * 0.106 + grain * 0.045;
        if (C.cirrus) vy += (u - head) * (lean * 4.7 + bend * (u - head) + air * 0.16) + n * 0.025;
        else ux += (v - base) * (lean + air * 0.061) + grain * skirt * 0.085;
        // Sample the continuous volume after the moving erosion field
        // displaces it. Sunlight follows the resulting surface normals.
        var gx = (ux * 0.84 + 0.08) * tw, gy = (vy * 0.84 + 0.08) * th;
        if (gx < 0 || gy < 0 || gx >= tw - 1 || gy >= th - 1) continue;
        var xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi, p = yi * tw + xi;
        var a = volume[p], b = volume[p + tw];
        var z = (a + (volume[p + 1] - a) * fx) * (1 - fy) + (b + (volume[p + tw + 1] - b) * fx) * fy;
        if (z <= 0) continue;
        var taper = vTaper * wSmooth(wClamp01(u / 0.08)) * wSmooth(wClamp01((1 - u) / 0.08));
        if (!C.cirrus && v > base - 0.01) {
          var baseY = base + 0.025 + (wVal(u * 10 - flow * 0.27, 3.7, 99991, seed + 91) - 0.5) * 0.055;
          taper *= 1 - wSmooth(wClamp01((v - baseY) / 0.105));
        }
        var erosion = 0.034 - n * 0.082 - grain * (0.088 + 0.035 * skirt);
        depth[idx] = Math.max(0, z - Math.max(0, erosion)) * taper;
        detail[idx] = n + 0.5;
      }
    }
    // Cache three incident directions per pose. Relighting can now turn
    // through a whole day even if deformation is stopped. The two grazing
    // directions share one 16-bit word, with dusk in the low byte.
    var reach = Math.max(2, Math.round(th * 0.038)), rise = Math.max(1, Math.round(reach * 0.30));
    var leftStep = -reach - rise * tw, rightStep = reach - rise * tw;
    for (py = 0, idx = 0; py < th; py++) {
      var crown = 1 - wSmooth(wClamp01((py / th - base + 0.37) / 0.45));
      var room = py / rise, first = tw, end = 0;
      for (px = 0; px < tw; px++, idx++) {
        var d = depth[idx];
        if (d <= 0.001) continue;
        if (px < first) first = px;
        end = px + 1;
        var left = depth[py * tw + Math.max(0, px - 4)];
        var right = depth[py * tw + Math.min(tw - 1, px + 4)];
        var up = depth[Math.max(0, py - 4) * tw + px];
        var down = depth[Math.min(th - 1, py + 4) * tw + px];
        var nx = (left - right) * tw * 0.084, ny = (up - down) * th * 0.084;
        var inv = 1 / Math.sqrt(1 + nx * nx + ny * ny);
        var topLight = weatherCloudBeam(depth, idx, -reach * tw, py / reach, d);
        var west = weatherCloudBeam(depth, idx, leftStep, Math.min(px / reach, room), d);
        var east = weatherCloudBeam(depth, idx, rightStep, Math.min((tw - 1 - px) / reach, room), d);
        // Isotropic skylight and light scattered back into the folds from
        // both sides keep a blue-grey shadow floor, even at grazing angles.
        var edge = Math.exp(-d * 13) * wSmooth(wClamp01(d / 0.09));
        var diffuse = 0.208 + 0.142 * crown + 0.062 * (west + east) + 0.092 * topLight +
          0.084 * (detail[idx] - 0.5) + 0.021 * inv;
        var beam = 0.137 + rimGlow * edge * 0.19;
        var high = diffuse + topLight * beam + 0.164 * Math.max(0, (0.58 - 0.82 * ny) * inv);
        var slope = 0.37 - ny * 0.29;
        var l = diffuse + west * beam + 0.17 * Math.max(0, (slope - 0.88 * nx) * inv);
        var r = diffuse + east * beam + 0.17 * Math.max(0, (slope + 0.88 * nx) * inv);
        var alpha = 1 - Math.exp(-d * (C.cirrus ? 12 : 28) / softness);
        alpha *= wSmooth(wClamp01(d / (0.13 * softness)));
        S.lum[idx] = wClamp01(high) * 255;
        S.sides[idx] = Math.round(wClamp01(l) * 255) | (Math.round(wClamp01(r) * 255) << 8);
        S.den[idx] = wClamp01(alpha) * 255;
      }
      S.span[py * 2] = first; S.span[py * 2 + 1] = end;
    }
    return S;
  }
  // Adopt a whole map only at initialization or when the user changes
  // geometry controls. A motion job is the far end of a short transition.
  // A late reply can only slow that cloud, never jump its silhouette.
  function weatherAcceptSprite(S, data, job) {
    if (job && job.key !== cloudBakeKey) return;
    if (job && job.motion) {
      data.wind = job.wind; data.travel = job.travel;
      S.next = data;
      return;
    }
    S.lum = data.lum; S.den = data.den; S.sides = data.sides; S.span = data.span;
    S.phase = job ? job.phase : weather.morph;
    S.wind = S.travel = S.mix = S.progress = 0;
    S.next = null;
    S.dirty = false; S.recolorDirty = true; S.ready = true;
  }
  function weatherBakeSprite(ci, vi, job) {
    var S = cloudSprites[ci][vi];
    var data = weatherBuildSprite(CLOUD_CLASSES[ci], vi, weatherTune.softness, weatherTune.rimGlow,
      job ? job.phase : weather.morph, job && job.wind, job && job.travel);
    weatherAcceptSprite(S, data, job);
  }

  // Bake the stratus veil tile: broad soft translucency variation (NOT
  // thresholded masses — it is a sheet), matte lighting, seamless in X.
  function weatherBuildVeil(VEIL_TW, VEIL_TH) {
    var T = { lum: new Uint8ClampedArray(VEIL_TW * VEIL_TH), den: new Uint8ClampedArray(VEIL_TW * VEIL_TH) }, idx = 0;
    for (var py = 0; py < VEIL_TH; py++) {
      var ny = py / VEIL_TW;
      // seamless in Y too: crossfade the last rows back into the first
      var yFade = Math.min(1, (VEIL_TH - 1 - py) / 46);
      for (var px = 0; px < VEIL_TW; px++, idx++) {
        var u = px / VEIL_TW;
        var F = wBillow(u, ny, 3, 60607, 4);
        if (yFade < 1) {
          var F0 = wBillow(u, (py - VEIL_TH) / VEIL_TW, 3, 60607, 4);
          F = F0 + (F - F0) * yFade;
        }
        T.den[idx] = ((0.62 + 0.38 * F) * 242) | 0;
        T.lum[idx] = ((0.52 + 0.34 * F) * 255) | 0;
      }
    }
    return T;
  }
  function weatherBakeVeil() {
    var data = weatherBuildVeil(VEIL_TW, VEIL_TH);
    veilTile.lum = data.lum; veilTile.den = data.den;
    veilTile.dirty = false; veilTile.recolorDirty = true; veilTile.ready = true;
  }

  // Geometry baking is pure numeric work. Keep the same noise, resolution and
  // lighting, but run it away from the animation thread. Only completed maps
  // replace a sprite; clouds keep their previous image while a new one bakes.
  var weatherBakeWorker = null, weatherBakeJobs = [], weatherBakeWorkerFailed = false;
  function weatherStopBakeWorker() {
    if (weatherBakeWorker) weatherBakeWorker.terminate();
    weatherBakeWorker = null; weatherBakeJobs.length = 0; weatherBakeWorkerFailed = true;
  }
  function weatherShapeKey() {
    return Math.round(weatherTune.softness * 8) * 97 + Math.round(weatherTune.rimGlow * 8);
  }
  // All initial shapes use the same fixed clock. Queue the set on the one
  // worker before world setup blocks the main thread. Messages and results
  // stay in order. Live morphs still sample the wind one request at a time.
  function weatherPrimeClouds() {
    if (cloudSprites || !weatherTune.enabled || PERF_DISABLE_WEATHER || PERF_DISABLE_NIGHTSKY ||
        weather.cov < 0.02 || typeof Worker !== 'function') return;
    weatherInitSprites();
    cloudBakeKey = weatherShapeKey();
    for (var ci = 0; ci < CLOUD_CLASSES.length; ci++) {
      for (var vi = 0; vi < CLOUD_VARIANTS; vi++) {
        if (!weatherQueueBake(ci, vi, false, true)) return;
      }
    }
    weatherQueueBake(-1, 0, false, true);
  }
  function weatherQueueBake(ci, vi, motion, preload) {
    if (!preload && weatherBakeJobs.length) return false;
    if (!weatherBakeWorker && !weatherBakeWorkerFailed) {
      var url;
      try {
        var code = [wHash, wSmooth, wClamp01, wVal, wBillow, weatherErosionField, weatherErode,
          weatherCloudRoll, weatherCloudBeam, weatherBuildSprite, weatherBuildVeil]
          .map(function (fn) { return fn.toString(); }).join('\n');
        code += '\nonmessage=function(e){var p=e.data;var d=p.veil?weatherBuildVeil(p.w,p.h):weatherBuildSprite(p.c,p.vi,p.softness,p.rim,p.morph,p.wind,p.travel);var buffers=[d.lum.buffer,d.den.buffer];if(d.sides)buffers.push(d.sides.buffer,d.span.buffer);postMessage(d,buffers);};';
        url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
        weatherBakeWorker = new Worker(url);
        weatherBakeWorker.onmessage = function (event) {
          var job = weatherBakeJobs.shift();
          if (!job) return;
          var target = job.target;
          if (job.veil) {
            target.lum = event.data.lum; target.den = event.data.den;
            target.ready = true; target.recolorDirty = true; target.dirty = false;
          } else weatherAcceptSprite(target, event.data, job);
          // The timeout measures a stall in the worker, not the whole batch.
          if (weatherBakeJobs.length) { weatherBakeJobs[0].at = performance.now(); return; }
          // The loading cover needs the whole cast. Keep the worker busy
          // between frames instead of paying a frame of idle time per image.
          // Live weather retains its usual one-dispatch-per-draw pacing.
          if (typeof introPhase !== 'undefined' && introPhase === 'warmup' &&
              weatherTune.enabled && !PERF_DISABLE_WEATHER && weather.cov >= 0.02) weatherQueueNextBake();
        };
        weatherBakeWorker.onerror = function (event) { event.preventDefault(); weatherStopBakeWorker(); };
        weatherBakeWorker.onmessageerror = weatherStopBakeWorker;
      } catch (e) { weatherStopBakeWorker(); }
      finally { if (url) URL.revokeObjectURL(url); }
    }
    var S = ci < 0 ? veilTile : cloudSprites[ci][vi];
    var wind = motion ? S.wind + Math.max(-0.094, Math.min(0.094, weather.rollWind - S.wind)) : 0;
    var job = { target: S, veil: ci < 0, key: cloudBakeKey, motion: motion,
      phase: motion ? S.phase + S.step : weather.morph, wind: wind,
      travel: motion ? S.travel + (wind + S.wind) * 0.5 * S.step : 0 };
    if (!weatherBakeWorker) {
      if (preload) return false;
      // Worker unavailable or blocked: the synchronous renderer is
      // still a complete fallback, including during the loading screen.
      if (ci < 0) weatherBakeVeil(); else weatherBakeSprite(ci, vi, job);
      return true;
    }
    job.at = performance.now();
    weatherBakeJobs.push(job);
    try {
      weatherBakeWorker.postMessage({ veil: ci < 0, w: VEIL_TW, h: VEIL_TH,
        c: ci < 0 ? null : CLOUD_CLASSES[ci], vi: vi, softness: weatherTune.softness,
        rim: weatherTune.rimGlow, morph: job.phase, wind: wind, travel: job.travel });
    } catch (e) { weatherStopBakeWorker(); return false; }
    return true;
  }

  function weatherQueueNextBake() {
    if (weatherBakeJobs.length && performance.now() - weatherBakeJobs[0].at > 3000) weatherStopBakeWorker();
    if (weatherBakeJobs.length) return;
    var bakeCount = CLOUD_CLASSES.length * CLOUD_VARIANTS;
    for (var bi = 0; bi < bakeCount; bi++) {
      var slot = (cloudBakeCursor + bi) % bakeCount;
      var bc = Math.floor(slot / CLOUD_VARIANTS), bv = slot % CLOUD_VARIANTS;
      if (cloudSprites[bc][bv].dirty) {
        if (weatherQueueBake(bc, bv)) cloudBakeCursor = (slot + 1) % bakeCount;
        return;
      }
    }
    if (veilTile.dirty) weatherQueueBake(-1, 0);
  }

  // Only the exact variants seen on this draw participate. The clock
  // advances in simulation time, so pause, repeated renders and the loading
  // cover never run a second animation loop. A variant stays exactly where
  // it was between visits. Limit uploads and submissions independently.
  function weatherAdvanceClouds() {
    var dt = Math.min(0.032, weather.morph - cloudLastMorph);
    cloudLastMorph = weather.morph;
    if (dt <= 0 || weatherTune.morphSpeed <= 0 ||
        (typeof introPhase !== 'undefined' && introPhase === 'warmup')) return;
    var count = CLOUD_CLASSES.length * CLOUD_VARIANTS;
    var budget = 2, start = cloudMotionCursor, request = -1;
    for (var i = 0; i < count; i++) {
      var slot = (start + i) % count, ci = Math.floor(slot / CLOUD_VARIANTS), vi = slot % CLOUD_VARIANTS;
      var S = cloudSprites[ci][vi];
      if (S.seen !== cloudFrame || S.dirty || !S.ready) continue;
      if (S.next) {
        S.progress = Math.min(1, S.progress + dt / S.step);
        if (budget > 0 && (S.progress >= 1 || S.progress - S.mix >= 0.087)) {
          // The normal lighting pass uploads the blended map before the
          // next draw. The field still needs only one blit per cloud.
          S.mix = S.progress;
          S.recolorDirty = true;
          budget--;
          cloudMotionCursor = (slot + 1) % count;
          if (S.mix >= 1) {
            S.lum = S.next.lum; S.den = S.next.den; S.sides = S.next.sides; S.span = S.next.span;
            S.wind = S.next.wind; S.travel = S.next.travel;
            S.phase += S.step;
            // The picture painted for that shape is now the one to leave from.
            if (S.to) { var painted = S.to; S.to = S.from; S.from = painted; }
            S.mix = S.progress = 0; S.next = null;
          }
        }
      }
      if (!S.next && request < 0) request = slot;
    }
    if (request < 0 || weatherBakeJobs.length || veilTile.dirty) return;
    // With no Worker, leave some frames clear even in a very crowded sky.
    if (weatherBakeWorkerFailed && weather.morph - cloudLastSync < 0.010) return;
    if (weatherQueueBake(Math.floor(request / CLOUD_VARIANTS), request % CLOUD_VARIANTS, true))
      cloudLastSync = weather.morph;
  }

  function wMix(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  // Fixed cloud/precip colour anchors, parsed once from the SKY palette (170).
  // Lazy because SKY is defined in a later fragment; only read at draw time.
  var _wp = null;
  function weatherPalette() {
    if (_wp) return _wp;
    function a(hex) { var c = nightSkyHexRGB(hex); return [c.r, c.g, c.b]; }
    _wp = {
      sunsetHi: a(SKY.cloudSunsetHi), dayBase: a(SKY.cloudDayBase), duskBase: a(SKY.cloudDuskBase),
      sunHi: a(SKY.cloudSunHi), moonHi: a(SKY.cloudMoonHi), nightBase: a(SKY.cloudNightBase),
      stormHi: a(SKY.cloudStormHi), stormBase: a(SKY.cloudStormBase),
      rain: a(SKY.rainStreak), rainFg: a(SKY.rainStreakFg),
      snow: a(SKY.snowFlake), flash: a(SKY.lightningFlash)
    };
    return _wp;
  }
  function wRGBA(c, alpha) { return 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + alpha.toFixed(3) + ')'; }
  var cloudAzimuth = 0;
  // The colours of every light level between a cloud's shade and its crown.
  var cloudPalettes = {};
  function weatherPaletteFor(hi, sh, ct) {
    var P = cloudPalettes[ct];
    if (!P) P = cloudPalettes[ct] = { hi: null, sh: null, words: new Uint32Array(256) };
    if (P.hi !== hi || P.sh !== sh) {
      P.hi = hi; P.sh = sh;
      var rgb = new Uint8ClampedArray(P.words.buffer);
      for (var j = 0; j < 256; j++) {
        var l = wClamp01(0.5 + (j / 255 - 0.5) * ct);
        rgb[j * 4] = (sh[0] + (hi[0] - sh[0]) * l) | 0;
        rgb[j * 4 + 1] = (sh[1] + (hi[1] - sh[1]) * l) | 0;
        rgb[j * 4 + 2] = (sh[2] + (hi[2] - sh[2]) * l) | 0;
        rgb[j * 4 + 3] = 0;
      }
    }
    return P.words;
  }
  // Paint rows of one pose. The overhead and grazing solutions are mixed at
  // the current solar angle. Density is independent of light. Only the
  // occupied span of each scanline is visited.
  function weatherPaintRows(pixels, palette, lum, den, side, span, width, row0, row1, azimuth) {
    var shift = azimuth > 0 ? 8 : 0, amount = side ? Math.abs(azimuth) : 0, top = 128 - amount;
    for (var row = row0; row < row1; row++) {
      var off = row * width, i = off + (span ? span[row * 2] : 0), end = off + (span ? span[row * 2 + 1] : width);
      for (; i < end; i++) {
        var a = den[i];
        if (a) pixels[i] = palette[amount ? (top * lum[i] + amount * ((side[i] >> shift) & 255) + 64) >> 7 : lum[i]] | (a << 24);
      }
    }
  }
  // One sheet of pixels per sprite size, shared: a canvas keeps its own copy.
  var cloudPaper = {};
  function weatherPaper(g, width, height) {
    var key = width + 'x' + height, P = cloudPaper[key];
    if (!P) {
      P = cloudPaper[key] = { img: g.createImageData(width, height), pixels: null };
      P.pixels = new Uint32Array(P.img.data.buffer, P.img.data.byteOffset, width * height);
    }
    return P;
  }

  /* A cloud is always on its way from one shape to the next. Mixing the two
     pixel by pixel, fifteen times a second for each cloud, was the costliest
     thing on the page in open air. Colour each shape once, when it arrives,
     and let the canvas cross-fade the two finished pictures. Both are
     premultiplied, so the fade adds up to the same picture. */
  function weatherTonePaint(T, pose, hi, sh, ct) {
    var w = T.canvas.width, h = T.canvas.height, P = weatherPaper(T.ctx, w, h);
    P.pixels.fill(0);
    weatherPaintRows(P.pixels, weatherPaletteFor(hi, sh, ct), pose.lum, pose.den, pose.sides, pose.span, w, 0, h, cloudAzimuth);
    T.ctx.putImageData(P.img, 0, 0);
    T.pose = pose.den; T.hi = hi; T.sh = sh; T.ct = ct; T.azimuth = cloudAzimuth;
  }
  // Has the light moved on since a picture was painted? A cloud in motion gets
  // a new shape in today's light every second or so, and fades to it. Repaint
  // sooner only for a difference that would show in that second. slack 1 is
  // that much; 0 is any difference at all, for clouds that hold still.
  function weatherToneStale(T, hi, sh, ct, slack) {
    if (T.hi === hi && T.sh === sh && T.ct === ct && T.azimuth === cloudAzimuth) return false;
    if (!slack || T.ct !== ct || Math.abs(T.azimuth - cloudAzimuth) > 9 * slack) return true;
    for (var c = 0; c < 3; c++) if (Math.abs(T.hi[c] - hi[c]) > 7 * slack || Math.abs(T.sh[c] - sh[c]) > 7 * slack) return true;
    return false;
  }
  function weatherSlack() { return weatherTune.morphSpeed > 0 && !weatherBakeWorkerFailed ? 1 : 0; }
  function weatherSpriteStale(S, ci, hi, sh, slack) {
    var ct = weatherTune.contrast * CLOUD_CLASSES[ci].contrast;
    return S.from.pose !== S.den || weatherToneStale(S.from, hi, sh, ct, slack) ||
      !!(S.next && S.mix && (!S.to || S.to.pose !== S.next.den || weatherToneStale(S.to, hi, sh, ct, slack)));
  }
  function weatherCanvasLike(c) {
    var n = document.createElement('canvas');
    n.width = c.width; n.height = c.height;
    return n;
  }
  // Bring one sprite up to date with at most this many shapes painted.
  // Returns how many it took. It stays dirty while one is still missing.
  function weatherRecolorSprite(ci, vi, hi, sh, turns) {
    var S = cloudSprites[ci][vi], ct = weatherTune.contrast * CLOUD_CLASSES[ci].contrast, took = 0, slack = weatherSlack();
    var mix = S.next ? S.mix : 0;
    if (S.from.pose !== S.den || weatherToneStale(S.from, hi, sh, ct, slack)) {
      if (took >= turns) return took;
      weatherTonePaint(S.from, S, hi, sh, ct); took++;
    }
    if (mix) {
      if (!S.to) { var c = weatherCanvasLike(S.from.canvas); S.to = { canvas: c, ctx: c.getContext('2d'), pose: null }; }
      if (S.to.pose !== S.next.den || weatherToneStale(S.to, hi, sh, ct, slack)) {
        if (took >= turns) return took;
        weatherTonePaint(S.to, S.next, hi, sh, ct); took++;
      }
      if (!S.blend) { S.blend = weatherCanvasLike(S.from.canvas); S.blendCtx = S.blend.getContext('2d'); }
      var g = S.blendCtx;
      g.globalCompositeOperation = 'copy'; g.globalAlpha = 1 - mix; g.drawImage(S.from.canvas, 0, 0);
      g.globalCompositeOperation = 'lighter'; g.globalAlpha = mix; g.drawImage(S.to.canvas, 0, 0);
      S.color = S.blend;
    } else S.color = S.from.canvas;
    S.recolorDirty = false;
    return took;
  }
  // The storm veil is one large sheet without gaps. In play, a quarter of it
  // a frame, from the light it began with.
  function weatherRecolorVeil(hi, sh, parts) {
    var V = veilTile, w = VEIL_TW, h = VEIL_TH, P = weatherPaper(V.ctx, w, h), job = V.job;
    if (!job) job = V.job = { hi: hi, sh: sh, ct: weatherTune.contrast * 0.6, row: 0 };
    var end = Math.min(h, job.row + Math.ceil(h / parts));
    weatherPaintRows(P.pixels, weatherPaletteFor(job.hi, job.sh, job.ct), V.lum, V.den, null, null, w, job.row, end, 0);
    job.row = end;
    if (end < h) return;
    V.ctx.putImageData(P.img, 0, 0);
    V.hi = job.hi; V.job = V.pat = null;
    V.recolorDirty = job.hi !== hi || job.sh !== sh;
  }

  // ----- Precip pool (world-anchored, world px) -----
  // Drops live at WORLD positions (v24.126) — the field stays put while the
  // camera moves, and each drop dies on the first solid tile it meets, so
  // precip lands on the ground line yet falls freely down dug shafts and
  // holes. Render-only: drops never touch the liquid sim (the v24.125
  // resting-calm baseline stays locked). Positions + speeds are world px;
  // the draw projects through cam + dpr*worldScale like the cloud field.
  var PRECIP_CAP = 1100;
  var PRECIP_MARGIN = 140;     // off-view spawn/cull margin, world px
  var precipParts = null, precipActive = 0;
  function weatherInitPrecip() {
    precipParts = [];
    for (var i = 0; i < PRECIP_CAP; i++) {
      precipParts.push({ on: false, x: 0, y: 0, vx: 0, vy: 0, len: 0, sz: 1, ph: 0, wob: 0 });
    }
    precipActive = 0;
  }
  // side: 0 = seed above the view top (rain arriving from the sky);
  // ±1 = refill just past that screen edge at a random height, so lateral
  // flight re-stocks the leading edge without visible pop-in.
  function weatherSpawnDrop(p, snow, windV, side) {
    p.on = true;
    var surfY = SKY_ROWS * TILE;
    if (side) {
      p.x = (side > 0) ? cam.x + screenW + Math.random() * PRECIP_MARGIN
                       : cam.x - Math.random() * PRECIP_MARGIN;
      var yLo = Math.min(cam.y, surfY) - 60;
      var yHi = Math.min(cam.y + screenH, surfY);   // never seed below the surface line
      p.y = yLo + Math.random() * Math.max(20, yHi - yLo);
    } else {
      p.x = cam.x - PRECIP_MARGIN + Math.random() * (screenW + PRECIP_MARGIN * 2);
      p.y = Math.min(cam.y, surfY) - 12 - Math.random() * 80;
    }
    if (snow) {
      p.vy = (30 + Math.random() * 55) * weatherTune.precipSpeed;
      p.vx = windV * (0.5 + Math.random() * 0.5);
      p.sz = 1 + (Math.random() * 2.4) | 0;
      p.wob = 5 + Math.random() * 12;
      p.ph = Math.random() * 6.283;
      p.len = 0;
    } else {
      p.vy = (430 + Math.random() * 330) * weatherTune.precipSpeed;
      p.vx = windV * (1.4 + Math.random() * 0.8);
      p.len = 0.018 + Math.random() * 0.012;
      p.sz = Math.random() < 0.25 ? 2 : 1;
      p.wob = 0; p.ph = 0;
    }
  }

  // ----- Mood machine + per-frame integration -----
  function weatherSetMood(idx, snap) {
    idx = Math.max(0, Math.min(WEATHER_MOODS.length - 1, idx | 0));
    weather.mood = idx;
    var m = WEATHER_MOODS[idx];
    weather.tcov = m.cov; weather.tdark = m.dark; weather.tpcp = m.pcp; weather.twind = m.wind;
    if (snap) { weather.cov = m.cov; weather.dark = m.dark; weather.pcp = m.pcp; weather.wind = m.wind; }
  }
  function weatherRollMood() {
    var row = WEATHER_NEXT[weather.mood], r = Math.random(), acc = 0, pick = row[0][0];
    for (var i = 0; i < row.length; i++) { acc += row[i][1]; if (r <= acc) { pick = row[i][0]; break; } }
    weatherSetMood(pick, false);
    // calmer moods linger; wet moods pass through
    weather.moodT = (pick <= 1) ? (60 + Math.random() * 80) :
                    (pick >= 4) ? (24 + Math.random() * 46) : (38 + Math.random() * 52);
  }
  function weatherCycleMood() {
    weatherForce = (weatherForce + 1) % WEATHER_MOODS.length;
    weatherSetMood(weatherForce, false);
    weather.moodT = 9e9;
  }
  function weatherMoodName() {
    return (weatherForce >= 0 ? '[locked] ' : '') + WEATHER_MOODS[weather.mood].name;
  }

  // Dev boot lever (mirrors ?wdbg= for water): ?wmood=N locks the weather to
  // mood N (0 clear … 5 storm) from the first frame, values snapped — for
  // screenshot harnesses and cloud work. Parsed once on the first update.
  var weatherBootMood = -2;   // -2 unparsed, -1 none
  function weatherBootMoodCheck() {
    if (weatherBootMood !== -2) return;
    weatherBootMood = -1;
    try {
      var m = /[?&]wmood=(\d)/.exec(location.search);
      if (m) {
        weatherBootMood = +m[1];
        weatherForce = Math.min(weatherBootMood, WEATHER_MOODS.length - 1);
        weatherSetMood(weatherForce, true);
        weather.moodT = 9e9;
      }
    } catch (e) {}
  }

  function updateWeather(dt) {
    if (!weatherTune.enabled) return;
    if (!precipParts) weatherInitPrecip();
    weatherBootMoodCheck();
    weatherUpkeep();
    // mood timing
    if (worldRainEnabled) rainWeather();
    else if (weatherForce < 0) {
      weather.moodT -= dt;
      if (weather.moodT <= 0) weatherRollMood();
    }
    // ease live values toward targets (different time constants)
    var ke = function (T) { return 1 - Math.exp(-dt / T); };
    weather.cov  += (weather.tcov  - weather.cov)  * ke(7);
    weather.dark += (weather.tdark - weather.dark) * ke(8);
    weather.pcp  += (weather.tpcp  - weather.pcp)  * ke(5);
    weather.wind += (weather.twind - weather.wind) * ke(6);
    // The valley gusts drive smoke and snow immediately. A large bank
    // responds to the prevailing wind over several seconds. Integrate the
    // exponential response exactly so frame rate cannot change travel.
    var flow = p4WindSpeed(), lag = weather.breeze - flow, response = ke(4.6);
    weather.breeze -= lag * response;
    if (weatherTune.morphSpeed > 0) {
      var breeze = Math.max(-1, Math.min(1, flow / 126));
      weather.rollWind += (breeze - weather.rollWind) * ke(3.8);
      weather.morph += dt * weatherTune.morphSpeed * (0.79 + 0.37 * Math.abs(weather.rollWind) + 0.22 * weather.wind);
    }

    var travel = (flow * dt + lag * 4.6 * response) * (0.22 + weather.wind * 0.128) * weatherTune.driftScale;
    weather.driftAccum += travel;
    weather.veilDrift += travel * 0.30;

    // lightning (storm only)
    weather.flash *= Math.exp(-dt * 7.5);
    if (weather.flash < 0.003) weather.flash = 0;
    var stormy = WEATHER_MOODS[weather.mood].lit && weather.pcp > 0.6 && weatherTune.lightning;
    if (stormy) {
      weather.flashT -= dt;
      if (weather.flashT <= 0) {
        weather.strikes++;   // A secondary flash shares this bolt and its thunder.
        weather.flash = 0.8 + Math.random() * 0.5;
        weather.dbl = Math.random() < 0.5 ? 1 : 0;
        weather.flashT = 3.5 + Math.random() * 9;
      }
    }
    if (weather.dbl && weather.flash < 0.35 && weather.flash > 0) { weather.flash = 0.9; weather.dbl = 0; }

    // precip particles — world-anchored; new drops only spawn while the sky
    // is on screen (active ones keep falling, e.g. down an open shaft, and
    // drain out on their own collisions/culls)
    if (worldRainEnabled) { precipActive = 0; return; }
    var skyVisible = (cam.y < SKY_ROWS * TILE + screenH * 0.4);
    var snow = (weatherPrecipType() === 'snow');
    var windV = (surfaceWind.current || 0) * 110 * (1 + weather.wind) * (snow ? 0.7 : 1);   // world px/s
    var targetN = skyVisible ? Math.round(weather.pcp * weatherTune.precipRate * (snow ? 520 : 900)) : 0;
    if (targetN > PRECIP_CAP) targetN = PRECIP_CAP;
    // grow / shrink the active set gently
    var spawnBudget = Math.ceil(Math.abs(targetN - precipActive) * 0.12) + 2;
    for (var s = 0; s < spawnBudget && precipActive < targetN; s++) {
      for (var k = 0; k < precipParts.length; k++) {
        if (!precipParts[k].on) { weatherSpawnDrop(precipParts[k], snow, windV, 0); precipActive++; break; }
      }
    }
    var deactivate = (precipActive > targetN) ? Math.ceil((precipActive - targetN) * 0.10) + 1 : 0;
    var left = cam.x - PRECIP_MARGIN, right = cam.x + screenW + PRECIP_MARGIN;
    var below = cam.y + screenH + 80, above = cam.y - 320;
    var wobT = performance.now() / 1000;
    for (var j = 0; j < precipParts.length; j++) {
      var p = precipParts[j];
      if (!p.on) continue;
      p.y += p.vy * dt;
      p.x += p.vx * dt + (snow ? Math.sin(wobT * 1.7 + p.ph) * p.wob * dt : 0);
      var gone = 0, side = 0;
      // ground strike — tileAt is null only in open air, so a drop dies on
      // the ground line but sails on down dug shafts and holes
      if (tileAt((p.y / TILE) | 0, (p.x / TILE) | 0) !== null) gone = 1;
      else if (p.y > below || p.y < above) gone = 1;     // left the view vertically
      else if (p.x < left)  { gone = 1; side = 1; }      // camera ran right → refill right edge
      else if (p.x > right) { gone = 1; side = -1; }
      if (gone) {
        if (deactivate > 0 || precipActive > targetN) { p.on = false; precipActive--; deactivate--; }
        else weatherSpawnDrop(p, snow, windV, side);
      }
    }
  }

  // Neighbouring altitudes drift past one another, so give them disjoint
  // silhouettes (even and odd). Within each row, alternate pairs and
  // shuffle each one independently. Empty and offscreen cells count too.
  function weatherCloudVariant(k, j) {
    var pair = Math.floor(k / 2);
    var swap = wHash(pair, j * 257 + 23, CLOUD_FIELD_SEED) < 0.5 ? 0 : 1;
    var side = (k & 1) ^ swap;
    var rowSet = 1 - (j & 1);
    return 4 * side + 2 * ((pair + j) & 1) + rowSet;
  }

  // A cloud can cut across the actual sun or moon. Work only in a small
  // angular neighbourhood of that disc. All banks contribute to the same
  // transmittance field, including partial coverage and overlap. Never
  // read the scene back from the GPU or tint a shared sprite in place.
  var cloudScatter = null, CLOUD_SCATTER_SIZE = 56;
  function weatherScatterSource(cw, ch, bottom, moon, phase, veil) {
    if (typeof celestialPos !== 'function' || veil >= 0.99) return null;
    var disc = !moon && typeof skyGLLastDrew !== 'undefined' && skyGLLastDrew ? skyGLSun : celestialPos(moon ? 'moon' : 'sun', cw, bottom);
    var power = disc.vis * (moon ? 0.13 * phase : 0.33) * (1 - veil) * (1 - weather.dark) *
      Math.min(1.4, weatherTune.rimGlow) * weatherTune.highlight;
    var radius = Math.min(ch * 0.155, cw * 0.13);
    if ((moon ? power < 0.002 : disc.vis <= 0) || radius < 4 || disc.x + radius <= 0 || disc.x - radius >= cw ||
        disc.y + radius <= 0 || disc.y - radius >= bottom) return null;
    var n = CLOUD_SCATTER_SIZE;
    if (!cloudScatter) {
      var c = document.createElement('canvas');
      c.width = c.height = n;
      var g = c.getContext('2d'), beam = new Float32Array(n * n);
      for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
        var u = (x + 0.5) * 2 / n - 1, v = (y + 0.5) * 2 / n - 1, r2 = u * u + v * v;
        var fall = Math.max(0, 1 - r2) / (1 + r2 * 3.6);
        beam[y * n + x] = fall * fall;
      }
      cloudScatter = { color: c, ctx: g, img: g.createImageData(n, n), beam: beam,
        trans: new Float32Array(n * n), light: new Float32Array(n * n) };
    }
    var P = cloudScatter;
    P.x = disc.x - radius; P.y = disc.y - radius; P.w = 2 * radius;
    P.sun = moon ? 0 : disc.vis;
    P.power = power; P.tint = moon ? weatherPalette().moonHi : _wLastHi;
    P.weight = P.casterX = 0;
    P.active = false;
    return P;
  }

  function weatherCloudCover(P, S, sx, sy, w, h, alpha) {
    if (sx >= P.x + P.w || sy >= P.y + P.w || sx + w <= P.x || sy + h <= P.y) return;
    var n = CLOUD_SCATTER_SIZE, step = P.w / n;
    var tw = S.color.width, th = S.color.height, den = S.den, next = S.next && S.mix ? S.next.den : null, mix = S.mix;
    var dx = step * tw / w, dy = step * th / h;
    var x0 = (P.x + step * 0.5 - sx) * tw / w - 0.5;
    var y0 = (P.y + step * 0.5 - sy) * th / h - 0.5;
    var start = Math.max(0, Math.ceil(-x0 / dx)), end = Math.min(n, Math.ceil((tw - 1 - x0) / dx));
    if (start >= end) return;
    if (!P.active) P.trans.fill(1);
    var weight = 0;
    for (var y = 0; y < n; y++) {
      var v = y0 + y * dy;
      if (v < 0 || v >= th - 1) continue;
      var row = (v | 0) * tw, fy = v - (v | 0);
      for (var x = start; x < end; x++) {
        var u = x0 + x * dx, fx = u - (u | 0);
        var i = row + (u | 0), j = i + tw;
        var a = den[i] + (den[i + 1] - den[i]) * fx;
        var b = den[j] + (den[j + 1] - den[j]) * fx;
        if (next) {
          a += (next[i] + (next[i + 1] - next[i]) * fx - a) * mix;
          b += (next[j] + (next[j + 1] - next[j]) * fx - b) * mix;
        }
        var cover = (a + (b - a) * fy) * alpha / 255;
        if (cover > 0) {
          var cell = y * n + x;
          P.trans[cell] *= 1 - cover;
          weight += cover * P.beam[cell] * P.beam[cell];
          P.active = true;
        }
      }
    }
    // Keep following the actual bank even while the disc is completely
    // buried. Overlapping clouds hand off in proportion to their cover.
    P.weight += weight;
    P.casterX += weight * (sx + w * 0.5);
  }

  function weatherDiffuse(field, n, rate) {
    var i, j, k, v;
    for (var pass = 0; pass < 2; pass++) {
      var pitch = pass ? n : 1;
      for (i = 0; i < n; i++) {
        var base = pass ? i : i * n;
        for (j = 0, v = 0; j < n; j++) {
          k = base + j * pitch;
          field[k] = v += (field[k] - v) * rate;
        }
        for (j = n - 1, v = 0; j >= 0; j--) {
          k = base + j * pitch;
          field[k] = v += (field[k] - v) * rate;
        }
      }
    }
  }

  // Separable exponential diffusion transports some of the transmitted
  // light sideways into adjacent vapour. A clear sky or a fully occluded
  // source adds nothing. This is bounded work at every device scale.
  function weatherScatterLight(P) {
    if (!P || !P.active || P.power < 0.002) return;
    var n = CLOUD_SCATTER_SIZE, field = P.light, trans = P.trans, beam = P.beam;
    var i, j;
    for (i = 0; i < field.length; i++) field[i] = beam[i] * trans[i];
    weatherDiffuse(field, n, 0.24);
    var out = P.img.data, tint = P.tint, peak = 0;
    for (i = 0, j = 0; i < field.length; i++, j += 4) {
      var gain = (1 - trans[i]) * (beam[i] * trans[i] * 1.55 + field[i] * 1.18);
      out[j] = tint[0]; out[j + 1] = tint[1]; out[j + 2] = tint[2];
      out[j + 3] = 255 * gain * P.power;
      if (out[j + 3] > peak) peak = out[j + 3];
    }
    if (!peak) return;
    P.ctx.putImageData(P.img, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(P.color, P.x, P.y, P.w, P.w);
  }

  // The sun and the landscape share the same 56 x 56 transmission grid.
  // A broad penumbra is the diffuse image of the intervening vapour. The
  // much smaller solar disc controls how much direct light can be lost.
  // No scene readback, second cloud animation or screen-sized light map.
  var weatherSunShade = null;
  function weatherProjectShade(P, cw, ch, sunY, veil) {
    if (!P || !P.active || !P.sun || !P.weight || sunY <= 0.08 || veil >= 0.98) return;
    var ws = dpr * worldScale, sy = SKY_ROWS * TILE;
    if ((sy - cam.y - 235) * ws >= ch || cam.y > sy + TILE) return;
    var n = CLOUD_SCATTER_SIZE, mid = n / 2, blocked = 0, total = 0;
    for (var y = mid - 10; y < mid + 10; y++) {
      for (var x = mid - 10; x < mid + 10; x++) {
        var i = y * n + x, k = P.beam[i] * P.beam[i];
        total += k;
        blocked += k * (1 - P.trans[i]);
      }
    }
    var strength = P.sun * (1 - veil) * (1 - weather.dark) *
      wSmooth(wClamp01((sunY - 0.08) / 0.44)) * wSmooth(wClamp01(1.52 * blocked / total));
    if (strength < 0.014) return;

    // P.light is scratch again once the silver lining has been painted.
    var field = P.light;
    for (i = 0; i < field.length; i++) field[i] = 1 - P.trans[i];
    weatherDiffuse(field, n, 0.25);
    if (!P.shade) {
      var c = document.createElement('canvas');
      c.width = c.height = n;
      var g = c.getContext('2d'), img = g.createImageData(n, n);
      var edge = new Float32Array(n);
      for (i = 0; i < n; i++) edge[i] = wSmooth(wClamp01(Math.min(i, n - 1 - i) / 13));
      for (i = 0; i < img.data.length; i += 4) {
        img.data[i] = 14; img.data[i + 1] = 32; img.data[i + 2] = 61;
      }
      P.shade = { canvas: c, ctx: g, img: img, edge: edge, matrix: new DOMMatrix() };
    }
    var S = P.shade, out = S.img.data;
    for (y = 0, i = 0; y < n; y++) {
      for (x = 0; x < n; x++, i++) {
        out[4 * i + 3] = 255 * field[i] * S.edge[x] * S.edge[y];
      }
    }
    S.ctx.putImageData(S.img, 0, 0);
    S.pattern = ctx.createPattern(S.canvas, 'no-repeat');
    if (!S.pattern) return;
    S.strength = strength;
    var discX = P.x + P.w * 0.5;
    S.width = Math.min(cw * 0.98, P.w * 4.85) / ws;
    S.travel = 0.44 * Math.tanh((P.casterX / P.weight - discX) / P.w);
    S.center = cam.x + cw * 0.5 / ws;
    S.sun = wClamp01(discX / cw) * 2 - 1;
    weatherSunShade = S;
  }

  // Project one footprint onto successively more distant planes. Surface
  // height shifts the shadow toward the sun, and the ridges intercept it
  // at different depths. The caller supplies its local coordinate origin.
  function weatherShadePaint(g, depth, originX, originY) {
    var S = weatherSunShade, n = CLOUD_SCATTER_SIZE;
    var w = S.width * (1 - depth * 0.26), h = 660 + 132 * depth;
    var skew = -S.sun * 0.62, top = -h * (0.59 + depth * 0.075);
    var x = S.center + S.travel * w - S.sun * (0.26 - depth * 0.10) * S.width;
    var m = S.matrix;
    m.a = w / n; m.c = skew * h / n; m.d = h / n;
    m.e = x - w * 0.5 + skew * top - originX;
    m.f = SKY_ROWS * TILE + top - originY;
    S.pattern.setTransform(m);
    g.globalAlpha = S.strength * (0.078 - depth * 0.013);
    g.fillStyle = S.pattern;
  }

  // Keep the source sprite pristine. Source-atop shades only its painted
  // pixels, so the spaces between pillars still show the distant ridges.
  // The atlas and loading probes use their own drawing contexts.
  function weatherShadeStructure(slot, source, x, y, w, h) {
    var S = weatherSunShade;
    if (!S || ctx.canvas !== canvas || x + w <= cam.x || x >= cam.x + screenW) return source;
    var center = S.center + (S.travel - S.sun * 0.26) * S.width;
    var margin = S.width * 0.5 + Math.abs(S.sun) * 0.62 * h;
    if (x + w <= center - margin || x >= center + margin) return source;
    var g = slot.cloudLight;
    if (!g) g = slot.cloudLight = document.createElement('canvas').getContext('2d');
    if (g.canvas.width !== source.width) g.canvas.width = source.width;
    if (g.canvas.height !== source.height) g.canvas.height = source.height;
    g.save();
    g.globalCompositeOperation = 'copy';
    g.imageSmoothingEnabled = false;
    g.drawImage(source, 0, 0);
    g.imageSmoothingEnabled = true;
    g.globalCompositeOperation = 'source-atop';
    g.scale(source.width / w, source.height / h);
    weatherShadePaint(g, 0, x, y);
    g.fillRect(0, 0, w, h);
    g.restore();
    return g.canvas;
  }

  // Draw every visible cloud in ONE row of the field. Far (high) rows are
  // drawn before near (low) ones by the caller.
  // One row of the field: shared row MOTION (hPar/drift → `shift`), continuous
  // per-cloud everything else. All randomness keys on (k, j*257 + off) so no
  // two uses collide and the field is deterministic forever.
  function weatherDrawFieldRow(j, cw, skyBottomPx, e, ws, surfaceY, altScale, thin, swell, globalA, scatter) {
    var R = CLOUD_ROWS[j];
    var jy = j * 257;
    var rowMid = R.lo + R.h * 0.5;
    var hParRow, driftRow;
    if (j === 0) {
      // the ridge row doubles as the valley-distance backdrop: far and slow
      hParRow = 0.88; driftRow = 0.30;
    } else {
      var tm = wClamp01((rowMid - 360) / 2800);
      hParRow = 0.52 + 0.42 * Math.pow(tm, 0.8);
      driftRow = 1.0 - 0.85 * Math.pow(tm, 0.9);
    }
    var shift = cam.x * (1 - hParRow) - weather.driftAccum * driftRow;
    var k0 = Math.floor((shift - 520) / R.w);
    var k1 = Math.floor((shift + cw / ws + 520) / R.w);
    for (var k = k0; k <= k1; k++) {
      var h0 = wHash(k, jy + 11, CLOUD_FIELD_SEED);
      // continuous altitude: anywhere inside this cell
      var alt = R.lo + wHash(k, jy + 29, CLOUD_FIELD_SEED) * R.h;
      var tA = wClamp01((alt - 150) / (CLOUD_ALT_TOP - 150));   // 0 low → 1 top of the field
      var dens = 1 - 0.35 * tA * tA;                    // the sky empties toward space (cell area already grows)
      // large-scale CLUSTER noise (~4-cell wavelength, correlated across
      // neighbouring rows): clouds bunch into banks with real gaps between the
      // groups. An even one-per-cell spread reads as countable cloud UNITS.
      var clus = wSmooth(wVal(k * 0.26, j * 1.7, 99991, CLOUD_FIELD_SEED + 13));
      var eEff = e * dens * (0.50 + 1.05 * clus);
      var fadeA = 1 - thin * Math.pow(tA, 1.2);         // deckThin: high clouds thin out
      if (fadeA <= 0.01) continue;
      var cirrusW = wSmooth(wClamp01((alt - 1550) / 450));
      var valley = 1 - wSmooth(wClamp01((alt - 70) / 160));
      var sBaseCum = 0.34 + 0.72 * wSmooth(wClamp01((alt - 60) / 280));
      var aFade = wSmooth(wClamp01((eEff - h0) / 0.115));         // clouds fade in low-hash first
      if (aFade <= 0.01) continue;
      // class by altitude with a dithered blend: big+mid low, mid-heavy middle,
      // cirrus from ~1.55k fully by ~2k
      var cls;
      if (wHash(k, jy + 59, CLOUD_FIELD_SEED) < cirrusW) cls = 0;
      else cls = (wHash(k, jy + 47, CLOUD_FIELD_SEED) < 0.55 - 0.30 * wClamp01((alt - 400) / 900)) ? 2 : 1;
      var vi = weatherCloudVariant(k, j);
      var S = cloudSprites[cls][vi];
      if (!S || !S.ready) continue;
      var C = CLOUD_CLASSES[cls];
      // size runs its whole small → big progression INSIDE the resting view
      // (tiny puffs at the ridge, full cumulus by ~330), so no height reads as
      // "the one size"; cirrus streaks widen with height instead. The jitter
      // is SMALL-BIASED (h²): mostly modest clouds, the odd giant — a sky of
      // same-sized clouds counts as units.
      var sBase = (cls === 0) ? 0.9 + 0.5 * wClamp01((alt - 1500) / 1800) : sBaseCum;
      var sj = wHash(k, jy + 67, CLOUD_FIELD_SEED);
      var scale = sBase * (0.70 + 0.65 * sj * sj) * swell;
      var wW = C.worldW * scale;
      // per-cloud aspect squash — same sprite reads squat or towering
      var wH = wW * (C.th / C.tw) * (0.86 + 0.28 * wHash(k, jy + 73, CLOUD_FIELD_SEED));
      // Compress the distant banks into the haze above the ridge.
      wH *= 1 - 0.40 * valley;
      var x0 = (k + 0.08 + 0.84 * wHash(k, jy + 41, CLOUD_FIELD_SEED)) * R.w;
      var sx = (x0 - shift) * ws - wW * ws * 0.5;
      var top = (surfaceY - alt * altScale - cam.y) * ws - wH * ws * 0.5;
      var wPx = wW * ws, hPx = wH * ws;
      // Cull only when the whole bank has left the view.
      if (top >= skyBottomPx || top + hPx <= 0 || sx + wPx <= 0 || sx >= cw) continue;
      // cores stay near-opaque: translucent cumulus TERRACE where they
      // overlap (repeated arc seams); merged solid masses read as one cloud
      var instA = wClamp01(globalA * fadeA * aFade * C.alpha * (1 - 0.45 * valley));
      if (instA <= 0) continue;
      // Re-entering the view after a change of light must never show
      // yesterday's colours. A small difference can wait for its turn.
      if (S.seen < cloudFrame - 1 && weatherSpriteStale(S, cls, _wLastHi, _wLastSh, weatherSlack())) {
        if (weatherSpriteStale(S, cls, _wLastHi, _wLastSh, 3 * weatherSlack())) weatherRecolorSprite(cls, vi, _wLastHi, _wLastSh, 2);
        else S.recolorDirty = true;
      }
      S.seen = cloudFrame;
      ctx.globalAlpha = instA;
      // Keep the light direction consistent across the sky. Silhouette
      // variety comes from geometry, never a mirror of the baked lighting.
      ctx.drawImage(S.color, sx, top, wPx, hPx);
      if (scatter) weatherCloudCover(scatter, S, sx, top, wPx, hPx, instA);
    }
  }

  // The sun or moon on the clouds: the two ends of their palette and the side
  // it comes from, in small steps. A step marks the visible sprites it leaves
  // too far behind.
  var cloudLight = { up: 0, phase: 1 };
  function weatherLight() {
    var elev = (typeof computeSunElevation === 'function') ? computeSunElevation(timeOfDay) : 0;
    var sElev = Math.sin(elev);
    var dayW = Math.max(0, Math.min(1, (typeof atmosDayWeight !== 'undefined') ? atmosDayWeight : 0));
    // Finer steps near the horizon let the rolling faces pick up sunset
    // gradually. Only an explicit lighting adjustment changes the full pool.
    var lowSun = wClamp01(1 - sElev * 2.4);
    var controls = [weatherTune.highlight, weatherTune.shadow, weatherTune.contrast].join(':');
    var lightB = Math.round(lowSun * 80) + 128 * Math.round(weather.dark * 64) + 16384 * Math.round(dayW * 96);
    var phase = typeof moonPhase === 'number' ? (1 - Math.cos(moonPhase * Math.PI * 2)) * 0.5 : 1;
    var moon = sElev < 0;
    var sideLight = Math.cos(elev) * (moon ? -0.52 * phase : 1);
    var direct = (1 - 0.77 * weather.dark) * wSmooth(wClamp01(Math.abs(sElev) / 0.095));
    var azimuth = Math.round(128 * sideLight * direct);
    if (lightB !== cloudLightBucket || controls !== cloudLightControls || azimuth !== cloudAzimuth) {
      cloudAzimuth = azimuth;
      var refreshAll = controls !== cloudLightControls;
      cloudLightBucket = lightB; cloudLightControls = controls;
      var wp = weatherPalette();
      // Sunlit crowns: white high in the sky → warm gold near the horizon (driven
      // by sun elevation so they catch dusk) → moon-silver at night.
      var dayHi = wMix(wp.sunHi, wp.sunsetHi, lowSun * dayW);
      var hi = wMix(wMix(wp.nightBase, wp.moonHi, 0.36 + 0.12 * phase), dayHi, dayW);
      // Shaded undersides: a cool grey high → dusky violet near the horizon →
      // deep blue at night. Kept darker + greyer than the sky so the cloud FORM
      // reads instead of blending in (the v1 sky-tinted shadow washed out).
      var dayShadow = wMix(wp.dayBase, wp.duskBase, lowSun);
      var sh = wMix(wp.nightBase, dayShadow, dayW);
      // Storm pulls both toward flat slate.
      var dk = weather.dark;
      hi = wMix(hi, wp.stormHi, dk * 0.5);
      sh = wMix(sh, wp.stormBase, dk * 0.6);
      for (var c = 0; c < 3; c++) { hi[c] *= weatherTune.highlight; sh[c] *= weatherTune.shadow; }
      _wLastHi = hi; _wLastSh = sh;
      for (var rc = 0; rc < cloudSprites.length; rc++) {
        for (var rv = 0; rv < CLOUD_VARIANTS; rv++) {
          var lit = cloudSprites[rc][rv];
          if (lit.ready && !lit.recolorDirty && (refreshAll || lit.seen === cloudFrame - 1)) lit.recolorDirty = refreshAll || weatherSpriteStale(lit, rc, hi, sh, weatherSlack());
        }
      }
      if (veilTile.ready && (refreshAll || weather.cov > 0.66)) veilTile.recolorDirty = true;
    }
    cloudLight.up = sElev; cloudLight.phase = phase;
    return cloudLight;
  }
  // Out of sight, in the mine or indoors, the light still moves. Repaint one
  // sprite now and then, so that coming back up does not need them all at once.
  var cloudUnseen = 0, cloudUnseenFrame = -1, cloudUnseenTurn = 0;
  function weatherUpkeep() {
    if (!cloudSprites || cloudFrame !== cloudUnseenFrame) { cloudUnseenFrame = cloudFrame; cloudUnseen = 0; return; }
    if (++cloudUnseen % 20 || !_wLastHi || weather.cov < 0.02) return;
    if (typeof updateAtmosCacheGL === 'function') updateAtmosCacheGL();
    weatherLight();
    for (var n = 0, casts = cloudSprites.length * CLOUD_VARIANTS; n < casts; n++) {
      var turn = cloudUnseenTurn, ci = Math.floor(turn / CLOUD_VARIANTS), vi = turn % CLOUD_VARIANTS, S = cloudSprites[ci][vi];
      cloudUnseenTurn = (turn + 1) % casts;
      if (S.ready && weatherSpriteStale(S, ci, _wLastHi, _wLastSh, 1)) { weatherRecolorSprite(ci, vi, _wLastHi, _wLastSh, 2); return; }
    }
  }

  // ----- Draw: clouds (called from drawNightSkyToScreen, sky-clipped) -----
  function drawWeatherClouds(cw, ch, skyBottomPx) {
    weatherSunShade = null;
    if (!weatherTune.enabled || PERF_DISABLE_WEATHER) return;
    if (weather.cov < 0.02 || cw <= 0 || ch <= 0) return;
    if (!cloudSprites) weatherInitSprites();

    // STAGE 1: dispatch one dirty sprite at a time. Loading waits for the
    // completed cast; live changes keep drawing each previous complete map.
    var bakeKey = weatherShapeKey();
    cloudFrame++;
    if (bakeKey !== cloudBakeKey) {
      cloudBakeKey = bakeKey;
      for (var mc = 0; mc < cloudSprites.length; mc++) {
        for (var mv = 0; mv < CLOUD_VARIANTS; mv++) cloudSprites[mc][mv].dirty = true;
      }
    }
    weatherQueueNextBake();

    // STAGE 2: the light of the moment, and repaints where it has moved on.
    var L = weatherLight(), sElev = L.up, phase = L.phase, moon = sElev < 0;
    // Painting a shape takes about half a millisecond, so during play one a
    // frame, in turn. Blending two painted ones costs next to nothing.
    var loadingSky = typeof introPhase === 'undefined' || introPhase !== 'done';
    var recolorBudget = loadingSky ? 4 : 1;
    var lastHi = _wLastHi, lastSh = _wLastSh;
    for (var q = 0, casts = cloudSprites.length * CLOUD_VARIANTS, first = cloudRecolorCursor; q < casts; q++) {
      var turn = (first + q) % casts, qc = Math.floor(turn / CLOUD_VARIANTS), qv = turn % CLOUD_VARIANTS, Q = cloudSprites[qc][qv];
      if (!Q.ready || !Q.recolorDirty) continue;
      var took = weatherRecolorSprite(qc, qv, lastHi, lastSh, recolorBudget);
      if (took) { recolorBudget -= took; cloudRecolorCursor = (turn + (Q.recolorDirty ? 0 : 1)) % casts; }
    }
    if (recolorBudget > 0 && veilTile.ready && veilTile.recolorDirty) weatherRecolorVeil(lastHi, lastSh, loadingSky ? 1 : 4);

    var ws = dpr * worldScale;
    var surfaceY = SKY_ROWS * TILE;
    var globalA = weatherTune.layerAlpha;
    var altScale = weatherTune.deckAltScale, thin = weatherTune.deckThin;
    var e = weather.cov * 1.06 * weatherTune.deckDensity;   // field fill level
    var swell = 1 + weather.cov * 0.18;                     // heavy skies fatten each cloud
    var playerAlt = Math.max(0, surfaceY - (cam.y + (ch / ws) * 0.5));
    ctx.save();
    ctx.imageSmoothingEnabled = true;

    // Overcast/storm stratus veil — behind every cumulus, one continuous sheet.
    var veilA = wSmooth(wClamp01((weather.cov - 0.66) / 0.24)) * weatherTune.veil *
                wClamp01(1 - (playerAlt - VEIL_ALT_FADE0) / (VEIL_ALT_FADE1 - VEIL_ALT_FADE0));
    if (veilA > 0.01 && veilTile.ready) {
      if (veilTile.hi !== lastHi && !veilTile.recolorDirty) weatherRecolorVeil(lastHi, lastSh, 1);
      var vwPx = VEIL_WORLD_W * ws;
      var vShift = (cam.x * 0.10 - weather.veilDrift) * ws;
      var vOff = ((vShift % vwPx) + vwPx) % vwPx;
      ctx.globalAlpha = wClamp01(veilA * globalA * 0.95);
      if (!veilTile.pat) veilTile.pat = ctx.createPattern(veilTile.color, 'repeat');
      veilTile.pat.setTransform(new DOMMatrix([vwPx / VEIL_TW, 0, 0, (skyBottomPx * 1.02) / VEIL_TH, -vOff, 0]));
      ctx.fillStyle = veilTile.pat;
      ctx.fillRect(0, 0, cw, skyBottomPx);
      // top-weighted density: the sheet is heavier aloft, lighter at the horizon
      var vg = ctx.createLinearGradient(0, 0, 0, skyBottomPx);
      var shC = _wLastSh || [70, 74, 86];
      vg.addColorStop(0, wRGBA(shC, wClamp01(veilA * globalA * 0.40)));
      vg.addColorStop(1, wRGBA(shC, 0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, cw, skyBottomPx);
    }

    // Walk the field rows top (far) → bottom (near) so low clouds overlap on
    // top. Row-level screen culling keeps the walk to the 2-4 rows in view.
    var scatter = weatherScatterSource(cw, ch, skyBottomPx, moon, phase, veilA);
    var rowMargin = 520 * ws;   // worst-case half-sprite overhang, device px
    for (var j = CLOUD_ROWS.length - 1; j >= 0; j--) {
      var R = CLOUD_ROWS[j];
      var rowTopPx = (surfaceY - (R.lo + R.h) * altScale - cam.y) * ws - rowMargin;
      var rowBotPx = (surfaceY - R.lo * altScale - cam.y) * ws + rowMargin;
      if (rowTopPx >= skyBottomPx || rowBotPx <= 0) continue;
      weatherDrawFieldRow(j, cw, skyBottomPx, e, ws, surfaceY, altScale, thin, swell, globalA, scatter);
    }
    weatherScatterLight(scatter);
    weatherProjectShade(scatter, cw, ch, sElev, veilA);
    ctx.restore();
    weatherAdvanceClouds();
  }
  var _wLastHi = null, _wLastSh = null, cloudRecolorCursor = 0;

  // Sample only the top eight tiles, at three points per tile. The water
  // collision grid already knows about partial drill cuts and lake beds.
  // The same small image serves the whole strike, including a double flash.
  var FLASH_DEPTH = 8, shaftFlash = null;
  function drawShaftFlash(cw, ws, groundPx, tint) {
    var step = TILE / 3, rows = FLASH_DEPTH * 3;
    // Snap to eight-tile camera intervals, with six tiles of spill on
    // either side so an offscreen entrance can still light a passage.
    var left = Math.floor(cam.x / (TILE * 8)) * 8 - 6;
    var w = (Math.ceil(cw / (ws * TILE * 8)) * 8 + 20) * 3;
    var m = shaftFlash;
    if (!m || m.canvas.width !== w) {
      var layer = document.createElement('canvas');
      layer.width = w; layer.height = rows + 2;
      var g = layer.getContext('2d');
      m = shaftFlash = {canvas:layer, ctx:g, pixels:g.createImageData(w, rows + 2),
        solid:new Uint8Array(w * rows), strike:-1};
    }
    if (m.strike !== weather.strikes || m.left !== left) {
      m.strike = weather.strikes; m.left = left; m.visible = false;
      liquidWorldSolidGrid(m.solid, left * TILE + step / 2, SKY_ROWS * TILE + step / 2, step, w, rows);
      var p = m.pixels.data;
      for (var y = 0; y < rows; y++) {
        // Pass the strongest incoming light down, then sideways in both
        // directions. A bend costs more than a straight drop. Rock stops both.
        var side = 0, lit = false, i, a;
        for (i = y * w; i < (y + 1) * w; i++) {
          a = (i + w) * 4 + 3;
          var down = y ? p[a - 4 * w] * 0.88 - 1 : 150;
          side = m.solid[i] ? 0 : Math.max(down, side * 0.7) | 0;
          p[a - 3] = tint[0]; p[a - 2] = tint[1]; p[a - 1] = tint[2]; p[a] = side;
        }
        side = 0;
        for (i--; i >= y * w; i--) {
          a = (i + w) * 4 + 3;
          side = m.solid[i] ? 0 : Math.max(p[a], side * 0.7) | 0;
          p[a] = side;
          if (side) lit = true;
        }
        if (!lit) {
          p.fill(0, (y + 2) * w * 4);
          break;
        }
        m.visible = true;
      }
      if (m.visible) m.ctx.putImageData(m.pixels, 0, 0);
    }
    if (!m.visible) return;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(m.canvas, (left * TILE - cam.x) * ws, groundPx - step * 1.5 * ws,
      w * step * ws, m.canvas.height * step * ws);
  }

  // ----- Draw: precipitation + lightning (world-anchored) -----
  function drawWeatherPrecip(cw, ch) {
    if (!weatherTune.enabled || PERF_DISABLE_WEATHER) return;
    var wp = weatherPalette();
    var ws = dpr * worldScale;
    if (weather.flash > 0.003 && cam.y < (SKY_ROWS + FLASH_DEPTH) * TILE) {
      var groundPx = (SKY_ROWS * TILE - cam.y) * ws;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.min(0.85, weather.flash * 0.6);
      if (groundPx > 0) {
        var flash = ctx.createLinearGradient(0, groundPx - TILE * 0.5 * ws, 0, groundPx);
        flash.addColorStop(0, wRGBA(wp.flash, 1));
        flash.addColorStop(1, wRGBA(wp.flash, 0));
        ctx.fillStyle = flash;
        ctx.fillRect(0, 0, cw, Math.min(ch, groundPx));
      }
      if (groundPx < ch + TILE * ws / 3) drawShaftFlash(cw, ws, groundPx, wp.flash);
      ctx.restore();
    }
    if (worldRainEnabled) { drawParticleRain(); if (worldSnowEnabled) drawSnowflakes(); return; }
    if (!precipParts || precipActive <= 0 || weather.pcp <= 0.01) return;
    var snow = (weatherPrecipType() === 'snow');
    var a = Math.max(0, Math.min(1, weather.pcp * 1.15));
    var cx0 = cam.x, cy0 = cam.y;
    ctx.save();
    if (snow) {
      ctx.fillStyle = wRGBA(wp.snow, 0.85 * a);
      for (var i = 0; i < precipParts.length; i++) {
        var p = precipParts[i]; if (!p.on) continue;
        var d = Math.max(1, Math.round(p.sz * ws * 0.4));
        ctx.fillRect(((p.x - cx0) * ws) | 0, ((p.y - cy0) * ws) | 0, d, d);
      }
    } else {
      // rain: one batched path of skewed streaks
      ctx.strokeStyle = wRGBA(wp.rain, 0.42 * a);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var j = 0; j < precipParts.length; j++) {
        var q = precipParts[j]; if (!q.on) continue;
        var sx = (q.x - cx0) * ws, sy = (q.y - cy0) * ws;
        ctx.moveTo(sx, sy);
        ctx.lineTo(sx + q.vx * q.len * ws, sy + q.vy * q.len * ws);
      }
      ctx.stroke();
      // a few fatter foreground streaks for depth
      ctx.strokeStyle = wRGBA(wp.rainFg, 0.5 * a);
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (var n = 0; n < precipParts.length; n++) {
        var w = precipParts[n]; if (!w.on || w.sz < 2) continue;
        var wx = (w.x - cx0) * ws, wy = (w.y - cy0) * ws;
        ctx.moveTo(wx, wy);
        ctx.lineTo(wx + w.vx * w.len * ws * 1.3, wy + w.vy * w.len * ws * 1.3);
      }
      ctx.stroke();
    }
    ctx.restore();
  }
