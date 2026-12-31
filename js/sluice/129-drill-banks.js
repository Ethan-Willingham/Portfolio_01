  // The underside of an overhang, the fresh break and its chipped lip
  // take light differently. Build the facets on the solid side of each
  // segment. Normals stay in world space when the head turns.
  function drawDrillBanks(s, f, bank, fade) {
    var profile = s.profile, u = profile.far;
    var alpha = ctx.globalAlpha * f.bite * fade * mtnEase(0, .13, f.progress);
    if (alpha <= 0) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, -16, TILE, TILE); ctx.clip();
    var outside = new Path2D(bank);
    outside.rect(-8, -22, 48, 44);
    ctx.clip(outside, 'evenodd');
    ctx.lineJoin = s.soil ? 'round' : 'bevel';
    ctx.globalAlpha = .82 * alpha;
    ctx.strokeStyle = s.dark;
    ctx.lineWidth = s.soil ? 3.1 : 3.8;
    ctx.stroke(bank);

    function facet(x, y, ex, ey, seed, index) {
      var du = ex - x, dv = ey - y;
      var len = Math.hypot(du, dv);
      if (len < .45) return;
      var nx = dv / len, ny = -du / len;
      var light = nx * (.48 * s.dx + .88 * s.dy) + ny * (.88 * s.dx - .48 * s.dy);
      var chip = s.grain[(index + 5) % 17];
      var depth = (s.soil ? 1.18 : 1.52) + seed * .63 + Math.min(1, len * .083);
      var m = .46 + .19 * chip;
      var px = x + du * m, py = y + dv * m;
      var fx = px + nx * depth, fy = py + ny * depth;
      var bright = light + .35 * seed;
      ctx.fillStyle = bright < -.25 ? s.dark : bright < .36 ? s.mid : s.lip;
      ctx.globalAlpha = alpha * .94;
      ctx.beginPath();
      ctx.moveTo(x, y);
      if (s.soil) {
        ctx.quadraticCurveTo(fx + nx * depth, fy + ny * depth, ex, ey);
      } else {
        ctx.lineTo(x + .16 * du + nx * depth * .64, y + .16 * dv + ny * depth * .64);
        ctx.lineTo(fx, fy);
        ctx.lineTo(ex + nx * depth * .52, ey + ny * depth * .52);
        ctx.lineTo(ex, ey);
      }
      ctx.fill();
      // Short wedges catch the lamp. Leave breaks between the bright
      // marks, especially where the lip turns away into shadow.
      var tint = bright > .4 ? s.edge : bright > -.53 ? s.lip : s.mid;
      ctx.fillStyle = tint;
      ctx.globalAlpha = alpha * (s.soil ? .48 : .88) * (.76 + .24 * chip);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(px + .08 * du + nx * depth * .46, py + .08 * dv + ny * depth * .46);
      ctx.lineTo(ex - .09 * du, ey - .09 * dv);
      ctx.fill();
      if (seed < .18 || len < 1.5) return;
      // A few exposed grains and short splits lead back into the bank.
      var z = .55 + .22 * chip;
      ctx.globalAlpha = alpha * .82;
      ctx.fillStyle = s.dark;
      ctx.beginPath();
      ctx.moveTo(fx - nx * .4, fy - ny * .4);
      ctx.lineTo(fx + nx * 1.32 - ny * z, fy + ny * 1.32 + nx * z);
      ctx.lineTo(fx + nx * .83 + ny * z, fy + ny * .83 - nx * z);
      ctx.fill();
      ctx.fillStyle = s.ore && chip > .2 ? s.edge : s.lip;
      ctx.fillRect(fx + nx * 1.35, fy + ny * 1.35, z, z * .63);
    }

    for (var i = 0; i < 16; i++) {
      var j = i * 4, x = u[j], next = u[j + 4], y = i * 2 - 16;
      if (Math.max(x, next) <= 0 || Math.min(x, next) >= TILE) continue;
      var grain = s.grain[i];
      if (Math.abs(x - next) > 5) {
        facet(x, y, u[j + 2], y + 1, grain, i);
        facet(u[j + 2], y + 1, next, y + 2, s.grain[16 - i], i + 1);
      } else {
        facet(x, y, next, y + 2, grain, i);
      }
    }
    ctx.restore();
  }

  // Cast a short shadow down the inside of the pocket. The wall itself
  // remains the game's live parallax layer, visible between the banks.
  function shadeDrillSocket(s, path, depth) {
    var a = ctx.globalAlpha;
    // The apron extends outside the wall. Do not outline its closure
    // in the air above the lip or paint a neck around the opening.
    ctx.beginPath(); ctx.rect(0, -16, TILE, TILE); ctx.clip();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#140f12';
    ctx.globalAlpha = a * .15;
    ctx.lineWidth = Math.min(depth * 1.1, 6.6);
    ctx.stroke(path);
    ctx.globalAlpha = a * .4;
    ctx.lineWidth = 1.55;
    ctx.stroke(path);
    if (s.dy === 1 && !s.moon && !s.released) {
      ctx.globalAlpha = .32 * a;
      ctx.lineWidth = 3.2;
      ctx.stroke(drillShelves(s));
    }
    ctx.globalAlpha = a;
  }
