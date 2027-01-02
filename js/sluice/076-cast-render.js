  // The poured metal is one surface reconstructed from the iron particles.
  // Small world-aligned patches let a long, cold lining stay cached while a
  // second pour softens just one corner. The halo samples cross patch edges.
  var CAST_PATCH = 48, CAST_RASTER = (CAST_PATCH + 2) * 2, CAST_STRIDE = CAST_RASTER + 2;
  var castPatches = new Map(), castSurface, castRadiance;
  var castSparks = [], castSparkSerial = 0;

  function castArtReset() {
    castPatches.clear();
    castSparks.length = castSparkSerial = 0;
  }

  // Only the oxidation sparks are cosmetic. Every glob of iron, including
  // splash and detached shot, comes from the melt solver and carries mass.
  function castSpark(x, y, vx, vy, energy, isSteam) {
    if (combatReduceMotion || castSparks.length >= 80 || energy <= .08 ||
        x < cam.x - 72 || x > cam.x + screenW + 72 ||
        y < cam.y - 72 || y > cam.y + screenH + 72) return;
    var seed = ++castSparkSerial;
    var u = tileHash01(seed, 1, 723), v = tileHash01(seed, 2, 723);
    var d = Math.min(1, energy);
    if (u > .12 + .62 * d) return;
    castSparks.push({x:x, y:y, vx:vx * .38 + (v - .5) * (70 + 146 * d),
      vy:Math.min(0, vy * .38) - (58 + 138 * d) * (.68 + tileHash01(seed, 3, 723)),
      life:.14 + tileHash01(seed, 4, 723) * .27, age:0, steam:isSteam});
  }

  function castArtStep(dt) {
    for (var i = castSparks.length - 1; i >= 0; i--) {
      var s = castSparks[i];
      s.age += dt;
      s.vx *= Math.exp(-2 * dt);
      s.vy += GRAVITY * dt;
      s.x += s.vx * dt; s.y += s.vy * dt;
      if (s.age >= s.life || liquidWorldSolidAt(s.x, s.y)) {
        castSparks[i] = castSparks[castSparks.length - 1];
        castSparks.pop();
      }
    }
  }

  function castArtGlow(x, y, radius, power) {
    if (!castRadiance) {
      castRadiance = document.createElement('canvas');
      castRadiance.width = castRadiance.height = 128;
      var g = castRadiance.getContext('2d');
      var glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      glow.addColorStop(0, 'rgba(255,181,55,.86)');
      glow.addColorStop(.12, 'rgba(255,116,21,.57)');
      glow.addColorStop(.34, 'rgba(238,73,13,.25)');
      glow.addColorStop(.65, 'rgba(195,39,12,.082)');
      glow.addColorStop(1, 'rgba(155,22,11,0)');
      g.fillStyle = glow; g.fillRect(0, 0, 128, 128);
    }
    ctx.globalAlpha = power;
    ctx.drawImage(castRadiance, x - radius, y - radius, radius * 2, radius * 2);
  }

  function castPatchAt(c, r) {
    var key = c + 16384 * r, patch = castPatches.get(key);
    if (patch) return patch;
    patch = {x:c * CAST_PATCH, y:r * CAST_PATCH, points:[], rev:-1, fixed:null,
      cold:true, lights:new Float32Array(27)};
    castPatches.set(key, patch);
    return patch;
  }

  // Compact, directionally stretched density kernels. The extension follows
  // the actual velocity, so a fast jet has a continuous core but breaks up
  // into separate drops when it necks down. One half-pixel halo for normals.
  function castSplat(p, ox, oy, f) {
    var x = (p.x - ox) * 2 + .5, y = (p.y - oy) * 2 + .5;
    var vx = p.vx * .047, vy = p.vy * .047;
    var speed2 = vx * vx + vy * vy;
    var r = 7.8, elong = Math.min(3.05, speed2 / (r * r));
    var k = speed2 > .0001 ? elong / ((1 + elong) * speed2) : 0;
    var reach = r * Math.sqrt(1 + elong);
    var x0 = Math.max(0, Math.ceil(x - reach)), x1 = Math.min(CAST_STRIDE - 1, Math.floor(x + reach));
    var y0 = Math.max(0, Math.ceil(y - reach)), y1 = Math.min(CAST_STRIDE - 1, Math.floor(y + reach));
    // Trace of scale travels with the iron even as particles change order.
    var oxide = tileHash01(p.id, 2, 711);
    for (var j = y0; j <= y1; j++) {
      var dy = j - y, at = j * CAST_STRIDE + x0;
      for (var i = x0; i <= x1; i++, at++) {
        var dx = i - x, dot = dx * vx + dy * vy;
        var a = 1 - (dx * dx + dy * dy - dot * dot * k) / (r * r);
        if (a <= 0) continue;
        var w = a * a * a * a;
        f.mass[at] += w;
        f.temp[at] += w * p.temp;
        f.phase[at] += w * p.wet;
        f.oxide[at] += w * oxide;
      }
    }
  }

  // A freeze or mine cut increments the solver revision for the whole
  // valley. Check cold patches against their own last positions so a new
  // pour doesn't re-rasterize thousands of unrelated settled particles.
  function castPatchReady(patch) {
    var fixed = patch.fixed;
    if (!patch.cold || patch.rev < 0 || !fixed || fixed.length !== patch.points.length * 3) return false;
    if (patch.rev !== castMelt.revision) {
      for (var i = 0, j = 0; i < patch.points.length; i++, j += 3) {
        var p = patch.points[i];
        if (p.id !== fixed[j] || p.x !== fixed[j + 1] || p.y !== fixed[j + 2]) return false;
      }
      patch.rev = castMelt.revision;
    }
    return true;
  }

  function castRasterPatch(patch) {
    if (!patch.canvas) {
      var cv = patch.canvas = document.createElement('canvas');
      cv.width = cv.height = CAST_RASTER;
      patch.g = cv.getContext('2d');
    }
    if (!castSurface) {
      var n = CAST_STRIDE * CAST_STRIDE;
      castSurface = {mass:new Float32Array(n), temp:new Float32Array(n),
        phase:new Float32Array(n), oxide:new Float32Array(n),
        image:patch.g.createImageData(CAST_RASTER, CAST_RASTER)};
    }
    var f = castSurface, field = f.mass, rgba = f.image.data;
    field.fill(0); f.temp.fill(0); f.phase.fill(0); f.oxide.fill(0);
    for (var i = 0; i < patch.points.length; i++) castSplat(patch.points[i], patch.x - 1, patch.y - 1, f);
    for (var j = 1, out = 0; j <= CAST_RASTER; j++) {
      for (var x = 1, m = j * CAST_STRIDE + 1; x <= CAST_RASTER; x++, m++, out += 4) {
        var d = field[m];
        if (d <= .24) { rgba[out + 3] = 0; continue; }
        var t = f.temp[m] / d, wet = f.phase[m] / d, oxide = f.oxide[m] / d;
        // Density slope is the surface normal. A cool shoulder, a dark
        // return and a narrow key-light reflection keep thin castings legible.
        var nx = field[m - 1] - field[m + 1];
        var ny = field[m - CAST_STRIDE] - field[m + CAST_STRIDE];
        var key = Math.max(-1, Math.min(1, -nx * .98 - ny * 1.6)) *
          Math.min(1, Math.max(.17, (2.3 - d) * .85));
        var face = Math.max(0, Math.min(1, (d - .36) * 2.75));
        var glint = Math.max(0, (key - .54) * 2.17);
        var iron = 14 + face * (48 + 46 * key + 105 * glint + 70 * (oxide - .5));
        // A broken reflection in the cooled iron follows the casting.
        if (t < 850 && d > .8) {
          var u = patch.x * 2 + x, v = patch.y * 2 + j;
          var sheen = .38 * u + v + 1.7 * oxide;
          var band = Math.abs(sheen - Math.round(sheen / 41) * 41);
          var polish = Math.min(1, (850 - t) / 500);
          if (band < 5) iron += (band < 2 ? 41 : 14) * polish;
          else if (band < 8) iron -= 14 * polish;
        }
        var red = iron * .91, green = iron * 1.07, blue = iron * 1.19 + 6;
        if (t > 350) {
          // The phase fraction changes through the latent plateau, even when
          // temperature holds steady. The oxidized skin dulls from the edge in.
          var emission = Math.min(1, (t - 350) / 610);
          var skin = (1 - wet) * (.12 + .29 * oxide);
          var heat = Math.max(0, (t - 480) / 1230) *
            (.59 + .38 * face - skin + .30 * (oxide - .5) + .15 * glint);
          var bright = Math.min(1, heat * heat);
          red += (Math.min(255, 102 + 315 * heat) - red) * emission;
          green += (16 + 202 * bright + 27 * glint - green) * emission;
          blue += (9 + 141 * bright * bright * bright + 40 * glint - blue) * emission;
        }
        rgba[out] = red; rgba[out + 1] = green; rgba[out + 2] = blue;
        rgba[out + 3] = (d - .24) * 1110;
      }
    }
    patch.g.putImageData(f.image, 0, 0);
    patch.rev = patch.cold ? castMelt.revision : -1;
    if (patch.cold) {
      var len = patch.points.length * 3;
      if (!patch.fixed || patch.fixed.length !== len) patch.fixed = new Float64Array(len);
      for (var z = 0; z < patch.points.length; z++) {
        var pt = patch.points[z];
        patch.fixed[z * 3] = pt.id;
        patch.fixed[z * 3 + 1] = pt.x; patch.fixed[z * 3 + 2] = pt.y;
      }
    }
  }

  function castDrawWorld() {
    if (bathMode || lunarActive) return;
    var points = castMelt.particles;
    if (!points.length && !castSparks.length) {
      if (castPatches.size) castPatches.clear();
      return;
    }
    // Bin radiance independently of the surface. Each 16 px neighbourhood
    // shines from its energy centroid, so the rock glows under a deep pool
    // and a single falling drop still carries a tiny moving point of light.
    for (var i = 0; i < points.length; i++) {
      var p = points[i], x = p.x, y = p.y;
      if (p.body && p.body.stowed) continue;
      if (x < cam.x - 64 || x > cam.x + screenW + 64 ||
          y < cam.y - 64 || y > cam.y + screenH + 64) continue;
      // Largest stretched support plus the normal and filter gutters.
      var c0 = Math.floor((x - 9) / CAST_PATCH), c1 = Math.floor((x + 9) / CAST_PATCH);
      var r0 = Math.floor((y - 9) / CAST_PATCH), r1 = Math.floor((y + 9) / CAST_PATCH);
      for (var r = r0; r <= r1; r++) for (var c = c0; c <= c1; c++) {
        var patch = castPatchAt(c, r);
        patch.points.push(p);
        if (!p.solid || p.temp > 350) patch.cold = false;
        var dx = x - patch.x, dy = y - patch.y;
        if (p.temp <= 600 || dx < 0 || dx >= CAST_PATCH || dy < 0 || dy >= CAST_PATCH) continue;
        var at = 3 * (Math.floor(dx / 16) + 3 * Math.floor(dy / 16));
        var power = (p.temp - 600) / 1120;
        power *= power * (.52 + .48 * p.wet);
        patch.lights[at] += power;
        patch.lights[at + 1] += power * dx; patch.lights[at + 2] += power * dy;
      }
    }
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.globalCompositeOperation = 'lighter';
    var quiet = combatReduceMotion || (window.SluiceOptions && window.SluiceOptions.lowFlash);
    castPatches.forEach(function (patch, key) {
      if (!patch.points.length) { castPatches.delete(key); return; }
      var lights = patch.lights;
      for (var j = 0; j < lights.length; j += 3) {
        var power = lights[j];
        if (power < .01) continue;
        var glow = Math.min(1, Math.sqrt(power / 16));
        castArtGlow(patch.x + lights[j + 1] / power, patch.y + lights[j + 2] / power,
          8 + glow * 50, glow * (quiet ? .26 : .48));
      }
      lights.fill(0);
    });
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    // Cut at native pixel boundaries. Keep the half-pixel camera motion
    // inside each sample rectangle and read from the shared 1 px gutter.
    var view = ctx.getTransform();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    castPatches.forEach(function (patch) {
      if (!castPatchReady(patch)) castRasterPatch(patch);
      var u = patch.x * view.a + view.e, v = patch.y * view.d + view.f;
      var left = Math.round(u), top = Math.round(v);
      var w = Math.round(u + CAST_PATCH * view.a) - left;
      var h = Math.round(v + CAST_PATCH * view.d) - top;
      ctx.drawImage(patch.canvas, 2 + (left - u) * 2 / view.a, 2 + (top - v) * 2 / view.d,
        w * 2 / view.a, h * 2 / view.d, left, top, w, h);
      patch.points.length = 0; patch.cold = true;
    });
    ctx.restore();
    ctx.lineCap = 'round';
    for (var n = 0; n < castSparks.length; n++) {
      var s = castSparks[n], life = 1 - s.age / s.life;
      if (castMeltSolid(s.x, s.y)) continue;
      ctx.globalAlpha = life * (quiet ? .48 : 1);
      ctx.strokeStyle = s.steam ? '#f6e3cb' : life > .68 ? '#fff2ad' : life > .34 ? '#ffb439' : '#f96420';
      ctx.lineWidth = .35 + .84 * life;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * .018, s.y - s.vy * .018); ctx.stroke();
    }
    ctx.restore();
  }

  // Refit the same arm with the iron pickup or a glass metering chamber
  // connected to the Scoop. Both tools share the actual discharge point.
  function castDrawFitting(x, y, a, recover, open) {
    var ink = '#0c1a20', pale = '#dbf8ef', aqua = '#4baab7';
    var tint = recover ? '#e58b43' : liquidCatalog[castRig.type].color;
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x, y + 5, a.x - 4 * a.dx, a.y - 4 * a.dy);
    ctx.strokeStyle = ink; ctx.lineWidth = 4.6; ctx.stroke();
    ctx.strokeStyle = '#506b76'; ctx.lineWidth = 2.8; ctx.stroke();
    ctx.strokeStyle = open ? tint : '#b9cac8'; ctx.lineWidth = 1.15; ctx.stroke();
    ctx.fillStyle = ink;
    ctx.beginPath(); ctx.arc(x, y, 5.94, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#88a9b5'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.arc(x, y, 4.54, 0, Math.PI * 2); ctx.stroke();
    if (recover) {
      // Copper field winding. The pole tips brighten while energized.
      for (var i = -1; i <= 1; i++) {
        ctx.fillStyle = tint; ctx.fillRect(x - 3, y + i * 2.12 - .74, 6, 1.48);
        ctx.fillStyle = '#ffe194'; ctx.fillRect(x - 2, y + i * 2.12 - .74, 1.38, .82);
      }
      ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(a.dy, a.dx));
      ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(-3, -4);
      ctx.bezierCurveTo(-9, -4, -9, 4, -3, 4); ctx.lineTo(0, 4);
      ctx.lineCap = 'butt'; ctx.lineWidth = 5.9; ctx.strokeStyle = ink; ctx.stroke();
      ctx.lineWidth = 3.95; ctx.strokeStyle = '#b54732'; ctx.stroke();
      ctx.lineWidth = 1.18; ctx.strokeStyle = '#fc9560'; ctx.stroke();
      for (var side = -4; side <= 4; side += 8) {
        ctx.fillStyle = aqua; ctx.fillRect(-2.7, side - 2.03, 2.45, 4.06);
        ctx.fillStyle = open ? pale : '#a9cccb'; ctx.fillRect(-1.52, side - 2.03, 1.47, 4.06);
      }
    } else {
      var level = Math.min(1, (siphon.tank[castRig.type] || 0) / siphon.capacity);
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, 3.64, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = '#2c4953'; ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.fillStyle = tint; ctx.fillRect(x - 4, y + 3.67 - level * 7.34, 8, level * 7.34);
      ctx.strokeStyle = 'rgba(222,246,245,.78)'; ctx.lineWidth = 1.18;
      ctx.beginPath(); ctx.moveTo(x - 3, y + .3); ctx.lineTo(x + .4, y - 3.1); ctx.stroke();
      ctx.restore();
      ctx.translate(a.x, a.y); ctx.rotate(Math.atan2(a.dy, a.dx));
      ctx.fillStyle = aqua; ctx.strokeStyle = ink; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-7, -3); ctx.lineTo(-1, -2.2); ctx.lineTo(-1, 2.2);
      ctx.lineTo(-7, 3); ctx.closePath(); ctx.stroke(); ctx.fill();
      ctx.fillStyle = pale; ctx.fillRect(-6.8, -2.5, 3.5, .95);
      ctx.fillStyle = ink; ctx.fillRect(-3, -3.1, 3, 6.2);
      ctx.fillStyle = tint; ctx.fillRect(-2.3, -2.6, 1.77, 5.2);
    }
    ctx.restore();
  }

  // The crucible hangs upright from the same suspension pin as the Scoop.
  // Only the insulated arm and the gate swing. The lip touches the solver's
  // emission plane even when the cab leans or the player aims behind it.
  function castDrawRig() {
    if (!castRig.armed || gameOver || gameWon || bathMode || lunarActive || deathSceneCapture) return;
    var a = castNozzle(), pivot = cabWorldPoint(17.8, 15.2);
    var x = pivot.x - player.dir * 1.3, y = pivot.y + 1.9;
    var hot = Math.max(0, Math.min(1, castRig.heat)), open = castRig.pouring;
    if (castRig.mode === 'recover' || castRig.mode === 'mineral') {
      castDrawFitting(x, y, a, castRig.mode === 'recover', open);
      return;
    }
    var fill = Math.max(0, Math.min(1, castRig.charge / CAST_BATCH));
    var fire = hot > .88 ? '#ffe786' : hot > .58 ? '#ff942d' : hot > .2 ? '#cc421f' : '#7f7770';
    var rim = '#12161c';
    ctx.save();
    if (hot) {
      ctx.globalCompositeOperation = 'lighter';
      castArtGlow(x, y - 4, 21, .41 * hot);
      if (open) castArtGlow(a.x, a.y, 18, .54 * hot);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    // Bronze return pipe and heat shield with a dark seam below the cap.
    ctx.beginPath(); ctx.moveTo(x, y + 2);
    ctx.quadraticCurveTo(x, y + 6, a.x - 5 * a.dx, a.y - 5 * a.dy);
    ctx.strokeStyle = rim; ctx.lineWidth = 5.3; ctx.stroke();
    ctx.strokeStyle = '#844427'; ctx.lineWidth = 3.65; ctx.stroke();
    ctx.strokeStyle = '#e8a05a'; ctx.lineWidth = 1.3; ctx.stroke();
    ctx.save();
    ctx.translate(x, y);
    var shell = ctx.createLinearGradient(-5, 0, 5, 0);
    shell.addColorStop(0, '#485560'); shell.addColorStop(.21, '#b3c3c7');
    shell.addColorStop(.37, '#67747c'); shell.addColorStop(.75, '#31343f');
    shell.addColorStop(1, '#645652');
    ctx.beginPath(); ctx.moveTo(-5.3, -4.3); ctx.lineTo(5.3, -4.3);
    ctx.lineTo(3.9, 3.75); ctx.lineTo(2, 5.45);
    ctx.lineTo(-2, 5.45); ctx.lineTo(-3.9, 3.75); ctx.closePath();
    ctx.strokeStyle = rim; ctx.lineWidth = 1.85; ctx.stroke();
    ctx.fillStyle = shell; ctx.fill();
    // Refractory mouth and a level window in the trunnion band.
    ctx.fillStyle = rim; ctx.fillRect(-4.5, -2.9, 9, 5.55);
    ctx.fillStyle = '#57231e'; ctx.fillRect(-3.55, -2.2, 7.1, 4.05);
    ctx.fillStyle = fire; ctx.fillRect(-3.55, 1.85 - 4.05 * fill, 7.1, 4.05 * fill);
    ctx.fillStyle = rim;
    ctx.fillRect(-1.8, -2.6, 1, 4.9); ctx.fillRect(.8, -2.6, 1, 4.9);
    ctx.fillStyle = '#e7a757'; ctx.fillRect(-4, 2.78, 8, .84);
    ctx.fillStyle = '#ffdf9c'; ctx.fillRect(-3.6, 2.7, 2.4, .79);
    ctx.fillStyle = '#bc6b35';
    ctx.beginPath(); ctx.ellipse(0, -4.52, 5.8, 1.96, 0, 0, Math.PI * 2);
    ctx.lineWidth = 1.3; ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#ffcf85'; ctx.fillRect(-4.5, -5.7, 4.9, .74);
    ctx.fillStyle = fill ? fire : rim;
    ctx.beginPath(); ctx.ellipse(0, -4.8, 4.3, 1.02, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Cast nozzle, ceramic collar and a sliding stopper. A slight flare
    // at the end keeps the aperture distinct from a mounted drill.
    ctx.translate(a.x, a.y);
    ctx.rotate(Math.atan2(a.dy, a.dx));
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.moveTo(-7, -3); ctx.lineTo(-2, -3.6);
    ctx.lineTo(-2, -4.6); ctx.lineTo(.5, -4.6);
    ctx.lineTo(.5, 4.6); ctx.lineTo(-2, 4.6);
    ctx.lineTo(-2, 3.6); ctx.lineTo(-7, 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#54606b'; ctx.fillRect(-6.35, -2.4, 4.9, 4.8);
    ctx.fillStyle = '#afc1c1'; ctx.fillRect(-6.3, -2.36, 4.93, 1.13);
    ctx.fillStyle = '#23242b'; ctx.fillRect(-6.3, 1, 4.93, .94);
    ctx.fillStyle = '#c38a52'; ctx.fillRect(-1.96, -4.07, 1.25, 8.14);
    ctx.fillStyle = '#ffe298'; ctx.fillRect(-1.96, -4.08, 1.25, 2);
    ctx.fillStyle = rim; ctx.fillRect(-4.62, -3.75, 1.92, 7.5);
    ctx.fillStyle = '#e96732'; ctx.fillRect(-4.19, open ? -4.22 : -2.9, 1, 5.8);
    ctx.fillStyle = open ? '#fff1a4' : fire;
    ctx.fillRect(-.62, -3.6, open ? 1.5 : .57, 7.2);
    ctx.restore();
  }
