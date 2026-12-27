  // The lamp has a small lens on the sprung cab and a separate pool of
  // light on the world. Neither changes the mine's discovery mask.
  var RIG_LAMP_X = 19, RIG_LAMP_Y = 11.3;
  var rigLamp = {
    owner: null, aim: 0, wet: 0, cut: 0, power: 0, haze: 0, reach: 0,
    hold: 0, lastCut: null, x: 0, y: 0, dx: 1, dy: 0, stops: new Float32Array(64)
  };

  // One time step per drill update. Keep aiming at the cut during the
  // glide between bites, including while excavating a vertical shaft.
  function updateRigLamp(dt) {
    var l = rigLamp;
    var reset = l.owner !== player || Math.abs(player.renderX - l.x) > TILE * 3 ||
      Math.abs(player.renderY - l.y) > TILE * 3;
    var dir = drilling ? drilling.dirVec : player.drillGlideT > 0 && player.drillGlideDir;
    // A short gap follows each glide before the input can start the next
    // cut. Hold the angle and exposure so they cannot pulse on that gap.
    if (dir) {
      l.hold = 0.10;
      l.lastCut = dir;
    } else {
      l.hold = reset ? 0 : Math.max(0, l.hold - dt);
      if (l.hold > 0) dir = l.lastCut;
    }
    var aim;
    if (dir) aim = dir === 'u' ? -1.47 : dir === 'd' ? 1.53 : 0.24;
    else if (player.onGround) aim = 0.51 - 0.27 * mtnEase(12, 155, Math.abs(player.vx));
    else aim = 0.25 + 0.70 * mtnEase(65, 350, player.vy) - 0.65 * mtnEase(35, 240, -player.vy);

    // A few stray drops at the treads should not dim the headlight.
    var wet = mtnEase(0.16, 0.65, player.waterFrac || 0);
    // The arm shields the light most when extended horizontally.
    var cut = dir === 'l' || dir === 'r' ? 1 : dir ? 0.55 : 0;
    l.cut += (cut - l.cut) * (reset ? 1 : 1 - Math.exp(-dt * (cut > l.cut ? 22 : 5)));
    l.owner = player;
    l.aim += (aim - l.aim) * (reset ? 1 : 1 - Math.exp(-dt * 14));
    l.wet += (wet - l.wet) * (reset ? 1 : 1 - Math.exp(-dt * 9));
  }

  // Parameter t measures distance along the beam axis. Step exactly between
  // cell boundaries so a thin corner casts a shadow even during fast flight.
  function rigLampStop(x, y, vx, vy) {
    var c = Math.floor(x / TILE), r = Math.floor(y / TILE);
    var sx = vx > 0 ? 1 : -1, sy = vy > 0 ? 1 : -1;
    var tx = vx ? ((c + (sx > 0 ? 1 : 0)) * TILE - x) / vx : Infinity;
    var ty = vy ? ((r + (sy > 0 ? 1 : 0)) * TILE - y) / vy : Infinity;
    var stepX = TILE / Math.abs(vx), stepY = TILE / Math.abs(vy);
    var t = 0;
    while (t < 96) {
      if (tileAt(r, c) !== null) return t;
      // A diagonal contact between two solid tiles is not an opening.
      if (tx === ty && tileAt(r, c + sx) !== null) return tx;
      if (tx < ty) { t = tx; tx += stepX; c += sx; }
      else { t = ty; ty += stepY; r += sy; }
    }
    return 128;
  }

  // Each visible piece of rock returns a soft spot at its point of contact.
  // A ray covers less rock as the cutter comes closer. Weight by that width
  // so converging rays cannot build a hot spot beside the glass. A ledge
  // picks up light on its lip without drawing a line into the void below.
  function rigLampReflect(field, u, v, strength) {
    // 1.5 world pixels per texel, with an eight-texel margin behind the lamp.
    var x = u / 1.5 + 7.5, y = v / 1.5 + 39.5;
    var left = Math.max(0, Math.ceil(x - 8)), right = Math.min(63, Math.floor(x + 8));
    var bottom = Math.min(79, Math.floor(y + 8));
    for (var j = Math.max(0, Math.ceil(y - 8)); j <= bottom; j++) {
      var span = 1 - (j - y) * (j - y) / 64;
      for (var i = left; i <= right; i++) {
        var q = span - (i - x) * (i - x) / 64;
        if (q > 0) field[j * 64 + i] += strength * q * q;
      }
    }
  }

  function rigLampPatch(l) {
    if (!l.patch) {
      l.patch = document.createElement('canvas');
      l.patch.width = 64; l.patch.height = 80;
      l.g = l.patch.getContext('2d');
      l.pixels = l.g.createImageData(64, 80);
      l.field = new Float32Array(64 * 80);
    }
    // Reuse the same pixels for a parked rig, zoom and camera motion.
    // Test the local stops every draw so a fresh cut takes effect at once.
    var dirty = l.lastWet === undefined || Math.abs(l.wet - l.lastWet) > 0.002 ||
      Math.abs(l.haze - l.lastHaze) > 0.001 || Math.abs(l.reach - l.lastReach) > 0.05;
    var data = l.pixels.data, stops = l.stops;
    for (var ray = 0; ray < stops.length; ray++) {
      var slope = ray / 31.5 - 1;
      var stop = rigLampStop(l.x, l.y, l.dx - slope * l.dy, l.dy + slope * l.dx);
      if (Math.abs(stop - stops[ray]) > 0.03) { stops[ray] = stop; dirty = true; }
    }
    if (!dirty) return;
    l.lastWet = l.wet; l.lastHaze = l.haze; l.lastReach = l.reach;
    var field = l.field;
    field.fill(0);
    for (var k = 0; k < stops.length; k++) {
      var u = stops[k], v = u * (k / 31.5 - 1);
      var distance = Math.sqrt(u * u + v * v);
      if (u <= 0 || distance >= l.reach || Math.abs(v) >= 0.8 * u) continue;
      var spread = 1 - mtnEase(0, 0.80, Math.abs(v / u));
      var fade = 1 - mtnEase(0, l.reach, distance);
      // u / 31.5 is the spacing between rays. A cross-section of the
      // twelve-pixel reflection kernel integrates to 12.8 world pixels.
      rigLampReflect(field, u, v, 0.58 * spread * fade * u / (31.5 * 12.8));
    }

    // A little scattering in rain or water. In dry air the reflection
    // carries the direction. Feather the last few pixels before a face.
    var p = 0;
    for (var j = 0; j < 80; j++) {
      v = (j - 39.5) * 1.5;
      for (var i = 0; i < 64; i++, p += 4) {
        u = (i - 7.5) * 1.5;
        var light = field[j * 64 + i];
        if (u > Math.abs(v) && u < l.reach) {
          var side = v / u;
          var index = (1 + side) * 31.5, a = Math.floor(index);
          var visible = mtnEase(0, 14, stops[a] - u);
          visible += (mtnEase(0, 14, stops[a + 1] - u) - visible) * (index - a);
          var beam = 1 - mtnEase(0, 0.80 + 0.16 * l.wet, Math.abs(side));
          light += l.haze * visible * beam * (1 - mtnEase(0, l.reach, Math.sqrt(u * u + v * v)));
        }
        if (light < 0.002) { data[p + 3] = 0; continue; }
        data[p] = 255 - 78 * l.wet;
        data[p + 1] = 193 + 42 * l.wet;
        data[p + 2] = 105 + 128 * l.wet;
        data[p + 3] = 255 * light;
      }
    }
    l.g.putImageData(l.pixels, 0, 0);
  }

  function drawRigLamp() {
    var l = rigLamp;
    l.power = 0;
    if (!player || gameOver || gameWon || bathMode || deathSceneCapture ||
        !isFinite(player.renderX + player.renderY)) return;
    if (l.owner !== player) updateRigLamp(0);

    // As with the exhaust, attach to the actual cab transform. Leave the
    // subpixel drill shake on the bulb so it cannot jitter a distant wall.
    var face = player.dir < 0 ? -1 : 1, scale = playerBodyScale();
    var mount = playerLocalToWorld(PLAYER_W * 0.5 + face * (RIG_LAMP_X - PLAYER_W * 0.5) * scale.x,
      PLAYER_H - (PLAYER_H - RIG_LAMP_Y - playerFxLandOffset()) * scale.y);
    // The cab sits proud of its particle collider. Use its inverse basis
    // to transmit the lens and its housing through water and piled snow.
    var tilt = player.bodyTiltRender || 0, angle = l.aim + face * tilt;
    var co = Math.cos(tilt), si = Math.sin(tilt);
    l.xx = face * co / scale.x; l.xy = face * si / scale.x;
    l.yx = -si / scale.y; l.yy = co / scale.y;
    l.x = mount.x; l.y = mount.y;
    l.dx = face * Math.cos(angle); l.dy = Math.sin(angle);

    var depth = l.y - SKY_ROWS * TILE;
    var outside = 1 - mtnEase(-12, 72, depth);
    var day = scatDayWeight(computeSunElevation(timeOfDay));
    var sky = day * (1 - (weatherTune.enabled ? 0.76 * weather.dark : 0));
    var mist = weatherTune.enabled ? outside * weather.pcp : 0;
    var height = mtnEase(26, 110, -depth);
    var light = 1 - outside * (0.12 + 0.84 * sky);
    // Let the room's own colours carry the scene as its light comes up.
    for (var i = 0; i < hollowsSites.length; i++) {
      var site = hollowsSites[i];
      if (!(site.awake > 0)) continue;
      var away = Math.max(Math.abs(site.entryX - l.x) - site.w * TILE,
        site.crown * TILE - l.y, l.y - site.base * TILE);
      light *= 1 - 0.48 * site.awake * (1 - mtnEase(0, 2 * TILE, away));
    }
    l.power = light * (1 - 0.67 * height) * (1 - 0.18 * l.wet) * (1 - 0.65 * l.cut);
    l.haze = (0.026 + 0.057 * mist + 0.08 * l.wet) * (1 - 0.93 * height);
    l.reach = 72 - 36 * l.wet - 11 * mist;
    rigLampPatch(l);
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.transform(l.dx, l.dy, -l.dy, l.dx, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = l.power;
    ctx.drawImage(l.patch, -12, -60, 96, 120);
    ctx.restore();
  }
