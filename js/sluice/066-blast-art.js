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

  function drawBombFuse(b, prog, first) {
    var radius = b.size === 'large' ? 12 : 10.5, hot = b.chained || b.fuseT < .55;
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, radius, -Math.PI * .5, Math.PI * (1.5 - 2 * prog));
    ctx.lineWidth = 2.8; ctx.strokeStyle = 'rgba(39,20,15,.76)'; ctx.stroke();
    ctx.lineWidth = 1.35; ctx.strokeStyle = hot ? '#ff7946' : '#ffd581'; ctx.stroke();
    if (first && b.fuseT <= 1.2) {
      ctx.font = 'bold 9px ' + UI_FONT;
      ctx.textAlign = 'center';
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#291812';
      ctx.fillStyle = hot ? '#ffb47b' : '#ffedbf';
      var label = (Math.ceil(b.fuseT * 10) / 10).toFixed(1);
      ctx.strokeText(label, 0, -16); ctx.fillText(label, 0, -16);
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
    for (i = 0; i < (ex.large ? 14 : 9); i++) {
      a = i * 2.4;
      ex.plume.push({x:Math.cos(a), y:Math.sin(a), radius:mineRand(.23, .41),
        distance:mineRand(.27, .65), start:mineRand(0, .06)});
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

  function drawBombBlast(ex) {
    var t = ex.t, r = ex.r, wet = ex.wet > .3;
    var core = wet ? '#d5fcff' : '#fff3b6', edge = wet ? '#8ce5f6' : '#ffc468';
    var progress = t / ex.travel;
    ctx.save();
    ctx.translate(ex.cx, ex.cy);
    if (progress < 1.7) {
      ctx.save();
      ctx.clip(ex.aperture);
      if (progress < 1 && !ex.quiet) {
        // Compressed air catches the lamp for a moment at the leading edge.
        var front = Math.max(2, ex.reach * progress);
        var g = ctx.createRadialGradient(0, 0, front * .81, 0, 0, front);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(.62, 'rgba(54,33,28,.18)');
        g.addColorStop(.94, wet ? 'rgba(199,245,255,.55)' : 'rgba(255,225,165,.48)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = Math.pow(1 - progress, .56);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, front, 0, 2 * Math.PI); ctx.fill();
        ctx.lineWidth = 1.4 - progress; ctx.strokeStyle = core; ctx.stroke();
      }
      var cool = Math.min(1, progress / 1.7);
      var expand = 1 - Math.pow(1 - cool, 4);
      var strength = (1 - cool) * (ex.quiet ? .28 : 1);
      ctx.globalAlpha = strength;
      var glow = ctx.createRadialGradient(0, 0, 1, 0, 0, r * (.65 + expand * .6));
      glow.addColorStop(0, core);
      glow.addColorStop(.31, wet ? 'rgba(144,245,255,.83)' : 'rgba(255,164,44,.92)');
      glow.addColorStop(1, wet ? 'rgba(43,112,169,0)' : 'rgba(212,56,6,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(-r * 1.3, -r * 1.3, 2.6 * r, 2.6 * r);
      // Two nested silhouettes make one irregular rolling fireball.
      // As it shrinks the smoke solver takes over the individual lobes.
      for (var layer = 0; layer < 2; layer++) {
        ctx.fillStyle = layer ? core : wet ? '#76d6ed' : '#ff8b31';
        ctx.globalAlpha = strength * (layer ? .96 : .78);
        ctx.beginPath();
        for (var j = 0; j < ex.plume.length; j++) {
          var q = ex.plume[j], age = t - q.start;
          if (age < 0) continue;
          var size = r * q.radius * (layer ? .68 : 1) * (1 - cool * .64);
          var dist = r * q.distance * expand * (layer ? .72 : 1);
          var cx = q.x * dist, cy = q.y * dist - age * 46;
          ctx.moveTo(cx + size, cy); ctx.arc(cx, cy, size, 0, 2 * Math.PI);
        }
        ctx.fill();
      }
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
        var trail = Math.min(t - p.born, p.bounce ? .014 : .052) * (1 - life);
        ctx.strokeStyle = life < .48 ? edge : wet ? '#63cbe6' : '#ff732c';
        ctx.lineWidth = p.size;
        ctx.beginPath(); ctx.moveTo(x - p.vx * trail, y - p.vy * trail); ctx.lineTo(x, y); ctx.stroke();
        ctx.fillStyle = life < .65 ? core : edge;
        ctx.fillRect(x - p.size * .76, y - p.size * .76, p.size * 1.52, p.size * 1.52);
      }
    }
    ctx.restore();
  }
