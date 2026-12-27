  // The lamp has a small lens on the sprung cab and a separate pool of
  // light on the world. Neither changes the mine's discovery mask.
  var RIG_LAMP_X = 19, RIG_LAMP_Y = 11.3;
  var rigLamp = {
    owner: null, aim: 0, wet: 0, power: 0, haze: 0, reach: 0,
    x: 0, y: 0, dx: 1, dy: 0, stops: new Float32Array(64)
  };

  // One time step per drill update. Keep aiming at the cut during the
  // glide between bites, including while excavating a vertical shaft.
  function updateRigLamp(dt) {
    var l = rigLamp;
    var dir = drilling ? drilling.dirVec : player.drillGlideT > 0 && player.drillGlideDir;
    var aim;
    if (dir) aim = dir === 'u' ? -1.47 : dir === 'd' ? 1.53 : 0.24;
    else if (player.onGround) aim = 0.51 - 0.27 * mtnEase(12, 155, Math.abs(player.vx));
    else aim = 0.25 + 0.70 * mtnEase(65, 350, player.vy) - 0.65 * mtnEase(35, 240, -player.vy);

    // A few stray drops at the treads should not dim the headlight.
    var wet = mtnEase(0.16, 0.65, player.waterFrac || 0);
    var reset = l.owner !== player || Math.abs(player.renderX - l.x) > TILE * 3 ||
      Math.abs(player.renderY - l.y) > TILE * 3;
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

  // Project only a small patch in lamp coordinates, independent of viewport
  // size and zoom. A first hit gets a feathered highlight across the rough
  // rock lip. Blend radiance, never depth, across an occluding edge.
  function rigLampFalloff(delta, haze) {
    var edge = Math.max(0, 1 - Math.abs(delta) / (delta > 0 ? 12 : 9));
    var air = delta < 0 ? haze : 0;
    return air + edge * edge * (3 - 2 * edge) * (0.59 - air);
  }

  function rigLampPatch(l) {
    if (!l.patch) {
      l.patch = document.createElement('canvas');
      l.patch.width = 64; l.patch.height = 80;
      l.g = l.patch.getContext('2d');
      l.pixels = l.g.createImageData(64, 80);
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
    // A near face bounces light around the cutter. Average across the
    // beam so the reflection dies away when only a corner remains.
    var weight = 0, distance = 0, offset = 0;
    for (var k = 16; k < 48; k++) {
      var w = 1 - mtnEase(7, 28, stops[k]);
      weight += w;
      distance += w * stops[k];
      offset += w * stops[k] * (k / 31.5 - 1);
    }
    l.bounce = weight / 32;
    l.bx = weight ? distance / weight : 0;
    l.by = weight ? offset / weight : 0;
    // Each texel spans 1.5 world pixels. A slope of -1 to +1 maps to
    // the first through last ray, shared with workLampAt in liquid-wgpu.
    var p = 0;
    for (var j = 0; j < 80; j++) {
      var v = (j - 39.5) * 1.5;
      for (var i = 0; i < 64; i++, p += 4) {
        var u = (i + 0.5) * 1.5;
        var side = Math.abs(v) / u;
        if (side >= 1 || u >= l.reach) { data[p + 3] = 0; continue; }
        var index = (1 + v / u) * 31.5, a = Math.floor(index);
        var hit = rigLampFalloff(u - stops[a], l.haze);
        hit += (rigLampFalloff(u - stops[a + 1], l.haze) - hit) * (index - a);
        var width = 0.97 - (0.31 - 0.28 * l.wet) * mtnEase(5, 29, u);
        var beam = 1 - mtnEase(0, width, side);
        var fade = 1 - mtnEase(0, l.reach, Math.sqrt(u * u + v * v));
        data[p] = 255 - 78 * l.wet;
        data[p + 1] = 152 + 55 * beam + 32 * l.wet;
        data[p + 2] = 64 + 59 * beam + 118 * l.wet;
        data[p + 3] = 255 * hit * beam * fade;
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
    l.power = light * (1 - 0.67 * height) * (1 - 0.18 * l.wet);
    l.haze = (0.155 + 0.095 * mist + 0.10 * l.wet) * (1 - 0.93 * height);
    l.reach = 90 - 45 * l.wet - 14 * mist;
    rigLampPatch(l);
    ctx.save();
    ctx.translate(l.x, l.y);
    ctx.transform(l.dx, l.dy, -l.dy, l.dx, 0, 0);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = l.power;
    ctx.drawImage(l.patch, 0, -60, 96, 120);
    if (l.bounce > 0) {
      ctx.translate(l.bx, l.by);
      ctx.globalAlpha *= l.bounce * (1 - 0.8 * l.wet);
      ctx.fillStyle = ensurePlayerGrads().bounce;
      ctx.fillRect(-18, -18, 36, 36);
    }
    ctx.restore();
  }
