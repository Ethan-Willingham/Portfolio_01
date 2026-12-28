  /* ---- One moving weather field shared by the whole outdoor world ---- */
  var WEATHER_NEAR = 160; // how far to each side of the view it keeps falling
  function particleWeatherRect() {
    return { left: Math.max(3, cam.x - WEATHER_NEAR), right: Math.min(COLS * TILE - 3, cam.x + screenW + WEATHER_NEAR),
      // The upper stratosphere sits above the highest weather cell.
      top: Math.max(cam.y - 160, (SKY_ROWS - 52) * TILE), bottom: Math.min(SKY_ROWS * TILE - 8, cam.y + screenH + 160) };
  }
  function particleWeatherState() { return { time: 0, wind: 0, seen: {}, tick: 0, rect: null, level: -1, strength: -1 }; }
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
    var active = {};
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i], outside = p.x < rect.left - 32 || p.x > rect.right + 32 || p.y < rect.top - 32 || p.y > rect.bottom + 32;
      var hidden = p.x < cam.x - 96 || p.x > cam.x + screenW + 96 || p.y < cam.y - 96 || p.y > cam.y + screenH + 96;
      // Physical powder and shaft water keep their own life after contact.
      if (hidden && !p.physical && p.y < SKY_ROWS * TILE - 10 && ((p.weatherRank !== undefined && p.weatherRank >= level) || outside)) {
        retire(p); parts[i] = parts[parts.length - 1]; parts.pop();
      } else if (p.weatherKey !== undefined) active[p.weatherKey] = 1;
    }
    if (cam.y >= SKY_ROWS * TILE || density <= 0 || level <= 0 || rect.bottom <= rect.top || rect.right <= rect.left) { state.seen = {}; return; }
    var pitch = Math.sqrt(speeds.length / density), seen = {};
    for (var layer = 0; layer < speeds.length; layer++) {
      var speed = speeds[layer], offsetY = state.time * speed, salt = 31 + layer * 11;
      var c0 = Math.floor((rect.left - state.wind - 24) / pitch), c1 = Math.floor((rect.right - state.wind + 24) / pitch);
      var r0 = Math.floor((rect.top - offsetY - 6) / pitch), r1 = Math.floor((rect.bottom - offsetY + 6) / pitch);
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
        var rank = particleWeatherHash(c, r, salt);
        if (rank >= level) continue;
        var key = layer + ':' + c + ':' + r;
        var size = layer / (speeds.length - 1), phase = particleWeatherHash(c, r, salt + 3) * Math.PI * 2;
        var x = (c + particleWeatherHash(c, r, salt + 1)) * pitch + state.wind;
        var y = (r + particleWeatherHash(c, r, salt + 2)) * pitch + offsetY;
        if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) continue;
        if (state.seen[key] || active[key]) { seen[key] = 1; continue; }
        // Prime the whole scene under its cover. During play, new weather
        // enters from beyond the view instead of appearing beside the rig as
        // intensity rises or the camera exposes a new part of the field.
        if (typeof introPhase !== 'undefined' && introPhase === 'done' &&
            x >= cam.x && x < cam.x + screenW && y >= cam.y && y < cam.y + screenH) {
          seen[key] = 1; continue;
        }
        var born = spawn(x, y, size, phase);
        if (born) { born.weatherKey = key; born.weatherRank = rank; seen[key] = 1; }
      }
    }
    // Remember consumed flakes until their source leaves, preserving the
    // rig's wake and preventing a scooped or landed particle from duplicating.
    state.seen = seen;
  }
  function particleWeatherSave(state) {
    return { time: state.time, wind: state.wind, strength: state.strength, seen: Object.keys(state.seen) };
  }
  function particleWeatherRestore(data) {
    var state = particleWeatherState();
    if (!data || !Number.isFinite(data.time) || data.time < 0 || !Number.isFinite(data.wind)) return state;
    state.time = data.time; state.wind = data.wind;
    if (Number.isFinite(data.strength) && data.strength >= 0 && data.strength <= 1) state.strength = data.strength;
    if (Array.isArray(data.seen)) for (var i = 0; i < Math.min(30000, data.seen.length); i++) {
      var key = data.seen[i];
      if (typeof key === 'string' && /^[0-2]:-?\d{1,10}:-?\d{1,10}$/.test(key)) state.seen[key] = 1;
    }
    return state;
  }
