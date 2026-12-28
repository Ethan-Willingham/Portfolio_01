  /* ---- One moving weather field shared by the whole outdoor world ---- */
  var WEATHER_NEAR = 160; // how far to each side of the view it keeps falling
  function particleWeatherRect() {
    return { left: Math.max(3, cam.x - WEATHER_NEAR), right: Math.min(COLS * TILE - 3, cam.x + screenW + WEATHER_NEAR),
      // The upper stratosphere sits above the highest weather cell.
      top: Math.max(cam.y - 160, (SKY_ROWS - 52) * TILE), bottom: Math.min(SKY_ROWS * TILE - 8, cam.y + screenH + 160) };
  }
  // seen: lattice cells already used, one byte each in a window per layer.
  // restored: the same from a save, by name, until the first refresh.
  function particleWeatherState() { return { time: 0, wind: 0, seen: [], restored: null, tick: 0, rect: null, level: -1, strength: -1 }; }
  function particleWeatherWindow() { return { c0: 0, r0: 0, w: 0, h: 0, on: new Uint8Array(0), spare: new Uint8Array(0) }; }
  function particleWeatherHash(c, r, salt) {
    var n = Math.imul(c, 374761393) ^ Math.imul(r, 668265263) ^ Math.imul(salt, 1274126177);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function particleWeatherField(state, rect, parts, density, cap, intensity, wind, speeds, dt, spawn, retire) {
    state.time += dt; state.wind += wind * dt; state.tick += dt;
    // Ease the source down globally, including while the camera is underground.
    // A passing front takes several seconds to stop supplying
    // flakes. Existing visible particles always finish their own trajectories.
    intensity = Math.max(0, Math.min(1, intensity));
    if (state.strength < 0 || intensity >= state.strength) state.strength = intensity;
    else state.strength = Math.max(intensity, state.strength - dt * (speeds[0] < 100 ? 0.073 : 0.12));
    // The moving world lattice selects the same scattered fraction everywhere.
    // A broad offscreen margin hides thinning even during upward flight.
    var level = state.strength * Math.min(1,
      cap * 0.72 / Math.max(1, density * (screenW + 320) * (screenH + 320)));
    var old = state.rect;
    if (state.tick < 0.1 && old && Math.abs(rect.left - old.left) < 32 && Math.abs(rect.right - old.right) < 32 &&
        Math.abs(rect.top - old.top) < 32 && Math.abs(rect.bottom - old.bottom) < 32 && Math.abs(level - state.level) < 0.005) return;
    state.tick = 0; state.rect = rect; state.level = level;
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i], outside = p.x < rect.left - 32 || p.x > rect.right + 32 || p.y < rect.top - 32 || p.y > rect.bottom + 32;
      var hidden = p.x < cam.x - 96 || p.x > cam.x + screenW + 96 || p.y < cam.y - 96 || p.y > cam.y + screenH + 96;
      // Physical powder and shaft water keep their own life after contact.
      if (hidden && !p.physical && p.y < SKY_ROWS * TILE - 10 && ((p.weatherRank !== undefined && p.weatherRank >= level) || outside)) {
        retire(p); parts[i] = parts[parts.length - 1]; parts.pop();
      }
    }
    var windows = state.seen;
    if (cam.y >= SKY_ROWS * TILE || density <= 0 || level <= 0 || rect.bottom <= rect.top || rect.right <= rect.left) {
      for (var w = 0; w < windows.length; w++) windows[w].w = windows[w].h = 0;
      state.restored = null; return;
    }
    // Name cells by number. Text keys for a few thousand of them, ten times a
    // second, were a hitch of their own on a phone.
    var pitch = Math.sqrt(speeds.length / density), restored = state.restored, next = particleWeatherNext;
    for (var layer = 0; layer < speeds.length; layer++) {
      if (!windows[layer]) windows[layer] = particleWeatherWindow();
      var N = next[layer] || (next[layer] = { c0: 0, r0: 0, w: 0, h: 0, on: null }), offsetY = state.time * speeds[layer];
      N.c0 = Math.floor((rect.left - state.wind - 24) / pitch); N.w = Math.floor((rect.right - state.wind + 24) / pitch) - N.c0 + 1;
      N.r0 = Math.floor((rect.top - offsetY - 6) / pitch); N.h = Math.floor((rect.bottom - offsetY + 6) / pitch) - N.r0 + 1;
      N.on = windows[layer].spare;
      if (N.on.length < N.w * N.h) N.on = new Uint8Array(Math.ceil(N.w * N.h * 1.3)); else N.on.fill(0, 0, N.w * N.h);
    }
    // 2 marks a cell whose flake is still falling, 1 a used cell.
    for (var k = 0; k < parts.length; k++) {
      var living = parts[k];
      if (living.weatherLayer === undefined) continue;
      var L = next[living.weatherLayer], lc = living.weatherCol - L.c0, lr = living.weatherRow - L.r0;
      if (lc >= 0 && lr >= 0 && lc < L.w && lr < L.h) L.on[lr * L.w + lc] = 2;
    }
    var playing = typeof introPhase !== 'undefined' && introPhase === 'done';
    for (layer = 0; layer < speeds.length; layer++) {
      var G = next[layer], old = windows[layer], on = G.on, was = old.on, salt = 31 + layer * 11;
      offsetY = state.time * speeds[layer];
      for (var row = 0; row < G.h; row++) for (var col = 0; col < G.w; col++) {
        var c = G.c0 + col, r = G.r0 + row, spot = row * G.w + col, rank = particleWeatherHash(c, r, salt);
        if (rank >= level) continue;
        var size = layer / (speeds.length - 1), phase = particleWeatherHash(c, r, salt + 3) * Math.PI * 2;
        var x = (c + particleWeatherHash(c, r, salt + 1)) * pitch + state.wind;
        var y = (r + particleWeatherHash(c, r, salt + 2)) * pitch + offsetY;
        if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) continue;
        var oc = c - old.c0, or = r - old.r0;
        if (on[spot] || (oc >= 0 && or >= 0 && oc < old.w && or < old.h && was[or * old.w + oc] === 1) ||
            (restored && restored[layer + ':' + c + ':' + r])) { on[spot] = 1; continue; }
        // Prime the whole scene under its cover. During play, new weather
        // enters from beyond the view instead of appearing beside the rig as
        // intensity rises or the camera exposes a new part of the field.
        if (playing && x >= cam.x && x < cam.x + screenW && y >= cam.y && y < cam.y + screenH) { on[spot] = 1; continue; }
        var born = spawn(x, y, size, phase);
        if (born) { born.weatherLayer = layer; born.weatherCol = c; born.weatherRow = r; born.weatherRank = rank; on[spot] = 1; }
      }
      // Remember consumed flakes until their source leaves, preserving the
      // rig's wake and preventing a scooped or landed particle from duplicating.
      old.spare = was; old.on = on; old.c0 = G.c0; old.r0 = G.r0; old.w = G.w; old.h = G.h;
    }
    state.restored = null;
  }
  var particleWeatherNext = [];
  function particleWeatherSeen(state) {
    if (state.restored) return Object.keys(state.restored);
    var names = [];
    for (var layer = 0; layer < state.seen.length; layer++) {
      var W = state.seen[layer];
      for (var i = 0; i < W.w * W.h; i++) if (W.on[i] === 1) names.push(layer + ':' + (W.c0 + i % W.w) + ':' + (W.r0 + Math.floor(i / W.w)));
    }
    return names;
  }
  function particleWeatherSave(state) {
    return { time: state.time, wind: state.wind, strength: state.strength, seen: particleWeatherSeen(state) };
  }
  function particleWeatherRestore(data) {
    var state = particleWeatherState();
    if (!data || !Number.isFinite(data.time) || data.time < 0 || !Number.isFinite(data.wind)) return state;
    state.time = data.time; state.wind = data.wind;
    if (Number.isFinite(data.strength) && data.strength >= 0 && data.strength <= 1) state.strength = data.strength;
    if (Array.isArray(data.seen)) state.restored = {};
    if (Array.isArray(data.seen)) for (var i = 0; i < Math.min(30000, data.seen.length); i++) {
      var key = data.seen[i];
      if (typeof key === 'string' && /^[0-2]:-?\d{1,10}:-?\d{1,10}$/.test(key)) state.restored[key] = 1;
    }
    return state;
  }
