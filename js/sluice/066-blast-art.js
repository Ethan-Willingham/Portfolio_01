  /* ---- Lit fuses, flash, pressure edge and falling cinders ---- */
  function drawBombCutGuide(b) {
    bombTarget(b);
    var n = b.size === 'large' ? 1 : 0;
    ctx.save();
    ctx.globalAlpha = .22 + .49 * Math.min(1, (1.2 - b.fuseT) * 4);
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = '#ffce77';
    ctx.fillStyle = 'rgba(242,119,51,.14)';
    // Bracket just the faces about to come out. Protected ground
    // stays unmarked even when the charge sits on the station slab.
    for (var r = b.r - n; r <= b.r + n; r++) for (var c = b.c - n; c <= b.c + n; c++) {
      var cell = getTileObj(r, c);
      if (!bombCanBreak(cell)) continue;
      var x = c * TILE, y = r * TILE;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.beginPath();
      for (var i = 0; i < 4; i++) {
        var u = i & 1 ? -1 : 1, v = i & 2 ? -1 : 1;
        var px = x + 16 - u * 13.5, py = y + 16 - v * 13.5;
        ctx.moveTo(px + 4.5 * u, py); ctx.lineTo(px, py); ctx.lineTo(px, py + 4.5 * v);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // The first fuse to expire owns the readout in a cluster.
  function bombFirstFuse(i) {
    var b = liveBombs[i];
    for (var j = 0; j < liveBombs.length; j++) {
      var other = liveBombs[j];
      if (other.fuseT > b.fuseT || (other.fuseT === b.fuseT && j >= i)) continue;
      if (Math.abs(other.x - b.x) < 22 && Math.abs(other.y - b.y) < 13) return false;
    }
    return true;
  }

  // The charge itself can disappear under snow or water. Its clock and
  // the aim dots sit above both layers, inside the same carved openings.
  function drawBombInstruments() {
    ctx.save();
    var clipped = !!bombAim;
    if (bombAim) { liquidCanvasClipTerrain(); drawBombAim(); }
    for (var i = 0; i < liveBombs.length; i++) {
      var b = liveBombs[i], aiming = bombAim && bombAim.charge === b;
      if (!aiming && !b.resting && !(b.wet >= .2) && b.fuseT > .55 && !b.chained) continue;
      if (!aiming && !bombFirstFuse(i)) continue;
      if (!clipped) { liquidCanvasClipTerrain(); clipped = true; }
      drawBombFuse(b, aiming);
    }
    ctx.restore();
  }

  function drawBombFuse(b, aiming) {
    var radius = b.size === 'large' ? 12 : 10.5, hot = b.chained || b.fuseT < .55;
    var fraction = Math.max(0, Math.min(1, b.fuseT / b.fuseMax));
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.lineCap = 'round';
    // Keep the complete gauge above the ground on a resting stick.
    ctx.beginPath(); ctx.arc(0, 0, radius, -Math.PI, 0);
    ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(35,21,16,.83)'; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, radius, -Math.PI, Math.PI * (fraction - 1));
    ctx.lineWidth = 1.2; ctx.strokeStyle = hot ? '#ff7946' : '#ffd581'; ctx.stroke();
    if (b.resting || aiming || b.fuseT <= .55) {
      var y = -radius - 6, x = 0;
      // A tight ceiling needs a side label to stay in the open tunnel.
      if (liquidWorldSolidAt(b.x, b.y + y - 4)) {
        x = liquidWorldSolidAt(b.x + 25, b.y) ? -22 : 22;
        y = 0;
      }
      var font = Math.min(11, Math.max(7.5, 12 / worldScale));
      ctx.font = 'bold ' + font + 'px ' + UI_FONT;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 2.4; ctx.lineJoin = 'round'; ctx.strokeStyle = '#291812';
      ctx.fillStyle = hot ? '#ffb47b' : '#ffedbf';
      var label = (Math.ceil(b.fuseT * 10) / 10).toFixed(1);
      ctx.strokeText(label, x, y); ctx.fillText(label, x, y);
    }
    ctx.restore();
  }

  function bombIgnition(ex) {
    var wet = ex.wet > .3, n = ex.quiet ? 9 : ex.large ? 54 : 30;
    // Packed in small fans with a few long outriders. Reuse the charge
    // angles every frame so the same points form a trail and cool in flight.
    for (var i = 0; i < n; i++) {
      var a = (Math.floor(i / 3) * 2.4) + mineRand(-.16, .16);
      var nx = Math.cos(a), ny = Math.sin(a);
      if (bombWaveLimit(ex, nx, ny) < 5) continue;
      var speed = (ex.large ? 520 : 380) * mineRand(.48, 1.15);
      var bubble = wet && i % 4 !== 0;
      ex.sparks.push({x:ex.cx + nx * 2, y:ex.cy + ny * 2, vx:nx * speed,
        vy:ny * speed - (wet ? 83 : 48), bubble:bubble, born:i % 3 * .013,
        size:bubble ? mineRand(.8, 2.35) : mineRand(.55, 1.3),
        life:ex.life * mineRand(.34, .92), bounce:0});
    }
    ex.plume = [];
    var count = ex.large ? 18 : 12, step = Math.PI * 2 / count;
    for (i = 0; i < count; i++) {
      a = (i + mineRand(-.27, .27)) * step;
      ex.plume.push({a:a, x:Math.cos(a), y:Math.sin(a), width:mineRand(.04, .2),
        distance:mineRand(.27, .63), bend:mineRand(-.16, .16), start:mineRand(0, .042)});
    }
  }

  function bombSparkStep(ex, dt) {
    for (var i = ex.sparks.length - 1; i >= 0; i--) {
      var p = ex.sparks[i], age = ex.t - p.born;
      if (age < 0) continue;
      if (age >= p.life) { ex.sparks.splice(i, 1); continue; }
      var h = Math.min(dt, age), damping = Math.exp(-(p.bubble ? 6.3 : 2.7) * h);
      p.vx *= damping;
      p.vy = p.vy * damping + (p.bubble ? -270 : 407) * h;
      var x = p.x + p.vx * h, y = p.y + p.vy * h;
      if (mineChipBlocked(p, x, y)) {
        if (p.bounce || p.bubble) { ex.sparks.splice(i, 1); continue; }
        if (mineChipBlocked(p, x, p.y)) p.vx *= -.4;
        else p.vy *= -.42;
        p.bounce = 1;
      } else { p.x = x; p.y = y; }
    }
  }

  // Broken glints follow the same pressure front that sweeps the grains.
  // Their angular positions stay fixed as the wave runs into the walls.
  function drawBombFront(ex, progress, wet, core) {
    var front = Math.max(2, ex.reach * progress);
    var g = ctx.createRadialGradient(0, 0, front * .86, 0, 0, front);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(.47, 'rgba(54,33,28,.13)');
    g.addColorStop(.88, wet ? 'rgba(199,245,255,.45)' : 'rgba(255,225,165,.33)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = Math.pow(1 - progress, .68);
    ctx.fillStyle = g;
    ctx.fillRect(-front, -front, 2 * front, 2 * front);
    ctx.beginPath();
    for (var i = 0; i < ex.plume.length; i += 2) {
      var q = ex.plume[i];
      ctx.moveTo(q.x * front, q.y * front);
      ctx.arc(0, 0, front, q.a, q.a + .08 + q.width);
    }
    ctx.lineWidth = 1.24 - .9 * progress; ctx.strokeStyle = core; ctx.stroke();
  }

  // Three uneven edges move at different speeds. The hot centre burns
  // away first, leaving the smoke solver and falling embers in view.
  function drawBombFlare(ex, progress, wet, core) {
    var r = ex.r, t = ex.t, heat = 1 - progress / 1.36;
    var reach = Math.min(1, .32 + progress * 2.2);
    var size = r * reach * (.54 + .43 * heat);
    var glow = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
    glow.addColorStop(0, core);
    glow.addColorStop(.14, wet ? 'rgba(175,247,255,.99)' : 'rgba(255,220,98,.99)');
    glow.addColorStop(.36, wet ? 'rgba(102,223,250,.68)' : 'rgba(255,135,28,.73)');
    glow.addColorStop(1, wet ? 'rgba(43,112,169,0)' : 'rgba(212,56,6,0)');
    if (!ex.quiet) ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = heat * (ex.quiet ? .24 : .86);
    ctx.fillStyle = glow;
    ctx.fillRect(-size, -size, 2 * size, 2 * size);
    if (ex.quiet) return;
    ctx.globalCompositeOperation = 'source-over';
    for (var layer = 0; layer < 3; layer++) {
      var power = 1 - progress * (1 + .27 * layer);
      if (power <= 0) break;
      ctx.fillStyle = layer === 2 ? core : wet ? (layer ? '#a7f5ff' : '#43b5db') :
        (layer ? '#ffcd52' : '#ff7024');
      ctx.globalAlpha = power * (layer ? .96 : .59);
      var rise = progress * progress * (wet ? 27 : 18);
      var span = r * (.68 + power * .32) * (wet ? .88 : 1);
      ctx.beginPath();
      for (var i = 0; i < ex.plume.length; i++) {
        var q = ex.plume[i], age = Math.max(0, t - q.start) / ex.travel;
        var advance = .21 + .79 * (1 - Math.exp(-6 * age));
        var d = span * (q.distance * advance + q.bend * age);
        d *= 1 - layer * (.19 + q.width * .67);
        var x = q.x * d, y = q.y * d;
        var offset = q.bend * d * (.25 + age);
        var tx = x - q.y * offset, ty = y + q.x * offset - rise;
        // Alternating swell and split. A thin curling lobe ends in an
        // angular notch, then gives way to the faster neighbour.
        if (i === 0) ctx.moveTo(tx, ty);
        else if (q.width > .13) ctx.lineTo(tx, ty);
        else ctx.quadraticCurveTo(x * 1.1 + y * .28, y * 1.1 - x * .28 - rise, tx, ty);
        ctx.lineTo(x * (.92 - q.width) - y * .12, y * (.92 - q.width) + x * .12 - rise);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  function drawBombBlast(ex) {
    var t = ex.t, wet = ex.wet > .3;
    var core = wet ? '#d5fcff' : '#fff3b6', edge = wet ? '#8ce5f6' : '#ffc468';
    var progress = t / ex.travel;
    if (progress >= 1.36 && !ex.sparks.length) return;
    ctx.save();
    liquidCanvasClipTerrain();
    ctx.translate(ex.cx, ex.cy);
    if (progress < 1.36) {
      ctx.save();
      ctx.clip(ex.aperture);
      if (progress < 1 && !ex.quiet) drawBombFront(ex, progress, wet, core);
      drawBombFlare(ex, progress, wet, core);
      ctx.restore();
    }
    for (var i = 0; i < ex.sparks.length; i++) {
      var p = ex.sparks[i], life = (t - p.born) / p.life;
      if (life < 0 || life > 1) continue;
      var x = p.x - ex.cx, y = p.y - ex.cy;
      ctx.globalAlpha = Math.min(1, (1 - life) * 1.75) * (ex.quiet ? .52 : 1);
      if (p.bubble) {
        ctx.strokeStyle = edge; ctx.lineWidth = .57;
        ctx.beginPath(); ctx.arc(x, y, p.size, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = core; ctx.fillRect(x - p.size * .67, y - p.size * .79, .96, .74);
      } else {
        var trail = Math.min(t - p.born, p.bounce ? .014 : .072 - p.born) * (1 - life);
        var width = p.size * .64 / Math.max(1, Math.hypot(p.vx, p.vy));
        ctx.fillStyle = life < .48 ? edge : wet ? '#63cbe6' : '#ff732c';
        ctx.beginPath(); ctx.moveTo(x - p.vx * trail, y - p.vy * trail);
        ctx.lineTo(x - p.vy * width, y + p.vx * width);
        ctx.lineTo(x + p.vy * width, y - p.vx * width);
        ctx.fill();
        ctx.fillStyle = life < .65 ? core : edge;
        ctx.fillRect(x - p.size * .76, y - p.size * .76, p.size * 1.52, p.size * 1.52);
      }
    }
    ctx.restore();
  }
