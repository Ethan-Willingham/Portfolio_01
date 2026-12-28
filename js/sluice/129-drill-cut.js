  // A single set of fault lines supplies both the spreading cracks and the
  // silhouettes of the plates that come away when the last tooth breaks in.
  // Coordinates in this fragment are measured from the middle of the face.
  function makeCutFaults(s) {
    var salt = 723, col = s.moon ? lunarCol(s.drill.c) : s.drill.c;
    function sample() { return tileHash01(s.drill.r, col, salt++); }
    s.grain = [];
    for (var g = 0; g <= 16; g++) s.grain.push(2 * tileHash01(s.drill.r, col, 863 + g) - 1);
    if (!s.moon && s.dy === 1 && s.drill.r === DECK_ROW && s.drill.c === sluiceShaftCol() && s.soft && !s.shiny) {
      makeHatchFaults(s);
      return;
    }
    if (s.soft) {
      s.soil = true;
      return;
    }
    var v = s.v, u = s.dx ? 7 : 4;
    var ends = [[0, v], [10 + 9 * sample(), -16], [32, -12 + 11 * sample()],
      [32, 2 + 10 * sample()], [13 + 9 * sample(), 16]];
    var corners = [[0, -16], [32, -16], null, [32, 16], [0, 16]];
    var rays = s.rays = [], plates = s.plates = [];
    for (var i = 0; i < ends.length; i++) {
      var ex = ends[i][0] - u, ey = ends[i][1] - v;
      var len = Math.hypot(ex, ey), steps = Math.ceil(len / 4);
      var ray = [[u, v]];
      for (var j = 1; j < steps; j++) {
        var t = (j + sample() * 0.5 - 0.25) / steps;
        var k = (sample() * 3.6 - 1.8) / len;
        ray.push([u + ex * t - ey * k, v + ey * t + ex * k]);
      }
      ray.push(ends[i]);
      rays.push(ray);
    }
    if (s.parked) return;
    for (i = 0; i < rays.length; i++) {
      // Lose the pulverised centre and chip away each outside corner:
      // there is no square border left around the freed material.
      var a = rays[i], b = rays[(i + 1) % rays.length];
      var startA = i ? 1 : a.length - 1, startB = i === 4 ? b.length - 1 : 1;
      var pts = a.slice(startA), corner = corners[i];
      var left = a[a.length - 1], right = b[b.length - 1];
      if (corner) {
        pts.push([left[0] * 0.33 + corner[0] * 0.67, left[1] * 0.33 + corner[1] * 0.67]);
        pts.push([corner[0] + (corner[0] ? -1 : 1) * (2 + sample() * 2), corner[1] * 0.85]);
        pts.push([right[0] * 0.41 + corner[0] * 0.59, right[1] * 0.41 + corner[1] * 0.59]);
      }
      pts = pts.concat(b.slice(startB).reverse());
      var path = new Path2D(), cx = 0, cy = 0;
      for (j = 0; j < pts.length; j++) {
        if (!j) path.moveTo(pts[j][0], pts[j][1]);
        else path.lineTo(pts[j][0], pts[j][1]);
        cx += pts[j][0]; cy += pts[j][1];
      }
      path.closePath();
      plates.push({ path:path, u:cx / pts.length, v:cy / pts.length,
        spin:(sample() * 1.1 + 0.48) * (i < 2 ? -1 : 1), scatter:0.055 * sample() });
    }
  }

  // Five bolted slats at the head of the mine. Break across the grain
  // at a slightly different point on each, preserving the painted arrows.
  function makeHatchFaults(s) {
    s.timber = true; s.mid = '#704331'; s.edge = '#e2aa67'; s.dark = '#39211a';
    s.plates = []; s.rays = [];
    for (var i = 0; i < 5; i++) {
      var u = i * 6, v = s.v * (1 - i * 0.21) + tileHash01(i, s.drill.c, 23) * 6 - 3;
      var split = [[u, v], [u + 1.5, v - 2.6], [u + 2.4, v + 2], [u + 4, v - 1.5], [u + 5.5, v + 0.6]];
      s.rays.push(split);
      if (s.parked) continue;
      for (var side = -1; side <= 1; side += 2) {
        var path = new Path2D();
        path.moveTo(u, side * 16);
        for (var j = 0; j < split.length; j++) path.lineTo(split[j][0], split[j][1]);
        path.lineTo(u + 5.5, side * 16); path.closePath();
        s.plates.push({path:path, u:u + 3, v:side * 11, spin:side * (1.9 + i * 0.26), scatter:i * 0.016});
      }
    }
  }

  // Keep a single small colour sample, before actors, overlays and fog. The
  // fragments carry the exact veins and grain of the block they came from.
  // No pixel readback, and no repeated copies while chewing through hard ore.
  var cutStamp = null;
  function sampleDrillFace(s) {
    if (s.texture || s.released || (s.bite < 0.025 && !s.faces)) return;
    if (!cutStamp) {
      cutStamp = document.createElement('canvas');
      cutStamp.width = cutStamp.height = 96;
    }
    var g = cutStamp.getContext('2d'), m = ctx.getTransform();
    // The terrain rim is organic. Cover four pixels beyond the grid on
    // both axes so even a break at a chunk corner stays joined to it.
    var pad = 4, side = TILE + pad * 2;
    var x = (s.drill.c * TILE - pad) * m.a + m.e, y = (s.drill.r * TILE - pad) * m.d + m.f;
    g.setTransform(s.dx, -s.dy, s.dy, s.dx, 48, 48);
    g.clearRect(-48, -48, 96, 96);
    if (s.soil) {
      // Copy the terrain itself. Never bake a moving guide, ore glint or
      // the work lamp into a sheet of soil as it falls away.
      var cr = Math.floor(s.drill.r / TERRAIN_CHUNK_TILES), cc = Math.floor(s.drill.c / TERRAIN_CHUNK_TILES);
      var chunk = terrainChunkCache[terrainChunkKey(cr, cc)];
      if (!chunk || !chunk.ready || chunk.dirty) return;
      var u = s.drill.c * TILE - cc * TERRAIN_CHUNK_PX + TERRAIN_CHUNK_PAD;
      var v = s.drill.r * TILE - cr * TERRAIN_CHUNK_PX + TERRAIN_CHUNK_PAD;
      g.drawImage(chunk.canvas, (u - pad) * chunk.scale, (v - pad) * chunk.scale,
        side * chunk.scale, side * chunk.scale, -48, -48, 96, 96);
    } else {
      g.drawImage(canvas, x, y, side * m.a, side * m.d, -48, -48, 96, 96);
    }
    // Only the overhang blends into adjacent cells. A neighbour can
    // change its exposed corner as soon as the collider disappears.
    g.save();
    g.globalCompositeOperation = 'destination-in';
    for (var axis = 0; axis < 2; axis++) {
      var fade = g.createLinearGradient(-48, 0, 48, 0);
      fade.addColorStop(0, 'transparent'); fade.addColorStop(pad / side, 'black');
      fade.addColorStop(1 - pad / side, 'black'); fade.addColorStop(1, 'transparent');
      g.fillStyle = fade;
      g.fillRect(-48, -48, 96, 96);
      g.rotate(Math.PI / 2);
    }
    g.restore();
    // A second approach may intersect an older cut. Mask the other
    // entrances out of the sample once, in their own local coordinates.
    // Separate operations preserve the union even where two cuts cross.
    for (var dir in s.faces) {
      if (dir === s.drill.dirVec) continue;
      s.crossCut = true;
      var f = s.faces[dir], other = drillFaceShape({r:s.drill.r,c:s.drill.c,dirVec:dir},
        world[s.drill.r][s.drill.c], f.v, true);
      g.save();
      var scale = 96 / side;
      g.scale(scale, scale);
      g.transform(other.dx, other.dy, -other.dy, other.dx, -16 * other.dx, -16 * other.dy);
      g.globalCompositeOperation = 'destination-out';
      g.fill(drillContour(other, f, 0));
      g.restore();
    }
    s.texture = true;
  }

  function drawCutPlates(s) {
    var advance = player.drillGlideTraveled / TILE;
    if (!s.texture || advance >= 0.95) return;
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    ctx.lineJoin = 'round';
    if (!s.remnant) {
      s.remnant = s.mark ? drillContour(s, s.mark, 0) : new Path2D();
      s.remnant.rect(-8, -24, 48, 48);
    }
    // Start with the complete silhouette, right up to the neighbouring
    // tiles. No bevel or square outline around the back of the block.
    var split = mtnEase(0, 0.24, advance);
    if (split < 1) {
      ctx.save();
      ctx.clip(s.remnant, 'evenodd');
      ctx.globalAlpha = 1 - split;
      ctx.drawImage(cutStamp, -4, -20, 40, 40);
      if (s.mark && !s.crossCut) {
        ctx.beginPath(); ctx.rect(0, -16, TILE, TILE); ctx.clip();
        drawDrillCracks(s, s.mark);
        ctx.strokeStyle = s.dark; ctx.lineWidth = 1.9;
        ctx.stroke(s.remnant);
      }
      ctx.restore();
    }
    if (!split) { ctx.restore(); return; }
    // Shed each shoulder before the back wall. All distances here
    // are fractions of the glide, so fast heads finish the same action.
    for (var i = 0; i < s.plates.length; i++) {
      var p = s.plates[i], back = p.u / TILE;
      var t = mtnEase(0.16 * back, 0.48 + 0.30 * back + p.scatter, advance);
      if (t >= 1) continue;
      var fade = mtnEase(0.60, 1, t);
      var kick = combatReduceMotion ? 0 : t;
      var gravity = 5 * kick * kick;
      var du = 2.6 * kick + gravity * s.dy;
      var dv = p.v * 0.28 * kick + gravity * s.dx;
      var shrink = 1 - 0.68 * t;
      ctx.save();
      ctx.translate(p.u + du, p.v + dv);
      ctx.rotate(p.spin * kick * 0.66);
      ctx.scale(shrink, shrink * (1 - 0.22 * kick));
      ctx.translate(-p.u, -p.v);
      ctx.clip(s.remnant, 'evenodd');
      ctx.clip(p.path);
      ctx.globalAlpha = (1 - fade) * Math.min(1, split * 3);
      ctx.drawImage(cutStamp, -4, -20, 40, 40);
      // The veins stay with their original facets as they separate.
      ctx.globalAlpha *= s.crossCut ? 0 : 0.58 * t;
      ctx.translate(-s.dy * 0.6, -s.dx * 0.6);
      ctx.strokeStyle = s.dark; ctx.lineWidth = 1.5; ctx.stroke(p.path);
      ctx.translate(s.dy * 1.4, s.dx * 1.4);
      ctx.strokeStyle = s.edge; ctx.lineWidth = 1.1; ctx.stroke(p.path);
      ctx.restore();
    }
    ctx.restore();
  }

  // Trim the last visible segment continuously: at high zoom the tips
  // should run through the material rather than blink on in four-pixel hops.
  function drawCutFault(ray, amount, width, edge) {
    if (amount <= 0) return;
    var end = Math.min(1, amount) * (ray.length - 1);
    var alpha = ctx.globalAlpha, x = ray[0][0], y = ray[0][1];
    ctx.beginPath(); ctx.moveTo(x, y);
    for (var i = 0; i < end; i++) {
      var a = ray[i], b = ray[i + 1], f = Math.min(1, end - i);
      x = a[0] + f * (b[0] - a[0]); y = a[1] + f * (b[1] - a[1]);
      ctx.lineTo(x, y);
    }
    // The taper runs back along one bank of the fissure, catching
    // reflected light. Each sharp end narrows to less than a pixel.
    for (i = Math.ceil(end) - 1; i >= 0; i--) {
      var dx = x - ray[i][0], dy = y - ray[i][1];
      var w = width * (1 - 0.85 * i / end) / (Math.hypot(dx, dy) || 1);
      x = ray[i][0]; y = ray[i][1];
      ctx.lineTo(x - dy * w, y + dx * w);
    }
    ctx.closePath();
    ctx.globalAlpha = alpha * 0.55;
    ctx.strokeStyle = edge; ctx.lineWidth = 0.72; ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#160f0c'; ctx.fill();
  }

  function drawDrillCracks(s, f) {
    var p = f.progress;
    ctx.save();
    ctx.globalAlpha *= f.bite * (0.31 + p * 0.55);
    for (var i = s.timber ? 0 : 1; i < s.rays.length; i++) {
      var delay = s.timber ? i * 0.17 : i === 2 ? 0 : i === 1 ? 0.04 : i === 4 ? 0.17 : 0.23;
      var amount = (p - delay) / (s.timber ? 0.29 : 0.79 - delay);
      drawCutFault(s.rays[i], amount, (0.72 + p * 1.13) * Math.min(1, amount * 3), s.edge);
    }
    ctx.restore();
  }

  function drawDrillFace(s, f, patch) {
    f = f || s;
    if (s.released || f.bite <= 0 || f.progress <= 0) return;
    if (s.soil) {
      drawSoilCut(s, f, false, patch);
      return;
    }
    var reach = Math.max(.25, (f.feed + (f.radius || 6.4)) * f.bite);
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    var apron = s.moon ? 0 : 6;
    ctx.beginPath(); ctx.rect(-apron, -16, TILE + apron, TILE); ctx.clip();
    ctx.lineJoin = 'bevel';
    drawDrillCracks(s, f);
    var socket = drillContour(s, f, 0);
    // Bevel only the solid side. The inside of the cut shares the same
    // parallax, mineral bands and lighting as the open tunnel.
    var fade = Math.max(3.2, reach * .53);
    var lip = ctx.createLinearGradient(0, 0, fade, 0);
    lip.addColorStop(0, 'transparent'); lip.addColorStop(1, s.dark);
    ctx.globalAlpha = .72 * f.bite;
    ctx.strokeStyle = lip; ctx.lineWidth = 2.25; ctx.stroke(socket);
    var glint = ctx.createLinearGradient(0, 0, fade, 0);
    glint.addColorStop(0, 'transparent'); glint.addColorStop(1, s.edge);
    ctx.save();
    // Light falls on the lower shelf. Keep it on the same world side
    // when the player turns, or when the tool reaches overhead.
    ctx.translate(s.dy * .68 + s.dx * .26, s.dx * .68 - s.dy * .26);
    ctx.globalAlpha = .5 * f.bite;
    ctx.strokeStyle = glint; ctx.lineWidth = .8; ctx.stroke(socket);
    ctx.restore();
    ctx.globalAlpha = 1;
    openDrillCut(s, socket, reach, patch);
    ctx.restore();
  }

  // Near-side contact. The two broken slivers ride over the tooth tips,
  // leaving the hub visible. Heat is confined to the cutting quadrant.
  function drawToothContact(s) {
    if (s.released >= 0.065 || s.bite <= 0 || !s.progress || s.drill.reseating) return;
    var a = drillAnim, spin = a.coneSpin;
    var cold = s.level >= 5, arc = s.level >= 6;
    var heat = s.hard && !combatReduceMotion && player.waterFrac < 0.35 &&
      !(window.SluiceOptions && SluiceOptions.lowFlash);
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    ctx.translate(s.released ? s.frontU : s.feed, s.released ? s.frontV : s.v);
    ctx.scale(s.radius / 6.4, s.radius / 6.4);
    if (heat) {
      var glint = 0.5 + 0.5 * Math.cos(spin * (arc ? 2 : 3));
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = s.bite * (0.29 + 0.15 * glint) * (1 - s.released / 0.065);
      var glow = ctx.createRadialGradient(5, 1, 0, 5, 1, 9);
      glow.addColorStop(0, cold ? s.model.color : '#ffa137');
      glow.addColorStop(1, cold ? 'rgba(42,105,255,0)' : 'rgba(245,78,12,0)');
      ctx.fillStyle = glow; ctx.fillRect(-4, -8, 18, 18);
      ctx.strokeStyle = cold ? '#cffcff' : '#ffe5a0';
      ctx.lineWidth = arc ? 1.1 : 0.87;
      ctx.beginPath(); ctx.arc(0, 0, 6.25, -0.64 + glint * 0.56, 0.28 + glint * 0.64); ctx.stroke();
      if (arc) {
        // The plasma edge leads its reflection. The helix carries a
        // second, finer streak in the opposite direction.
        ctx.strokeStyle = s.model.color;
        ctx.lineWidth = 0.68;
        ctx.beginPath(); ctx.arc(0, 0, 7.24, -1.2 + glint * 0.6, 0.2 + glint); ctx.stroke();
        if (s.level === 7) {
          ctx.beginPath(); ctx.arc(0, 0, 5.45, -0.2 - glint, 1.14 - glint * 0.43); ctx.stroke();
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    if (s.released) { ctx.restore(); return; }
    ctx.globalAlpha = s.bite;
    if (s.soil) {
      // A thin curl of loose material rides the outside tooth.
      for (var sign = -1; sign <= 1; sign += 2) {
        var wobble = 0.4 * Math.sin(spin * 4 + sign);
        ctx.fillStyle = s.mid;
        ctx.beginPath(); ctx.ellipse(3.4, (5.6 + wobble) * sign, 2.6, 1.15, -sign * 0.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = s.edge;
        ctx.beginPath(); ctx.ellipse(3, (5.3 + wobble) * sign, 1.2, 0.46, -sign * 0.55, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      return;
    }
    for (var i = -1; i <= 1; i += 2) {
      var offset = 0.42 * Math.sin(spin * 3 + i);
      ctx.fillStyle = s.mid;
      ctx.beginPath(); ctx.moveTo(0.6, 7 * i); ctx.lineTo(2.9, (4.7 + offset) * i);
      ctx.lineTo(5.3, 4.1 * i); ctx.lineTo(4.2, 6.1 * i); ctx.fill();
      ctx.fillStyle = s.edge;
      ctx.beginPath(); ctx.moveTo(0.6, 7 * i); ctx.lineTo(2.9, (4.7 + offset) * i);
      ctx.lineTo(4, 4.6 * i); ctx.lineTo(2, 6.6 * i); ctx.fill();
    }
    ctx.restore();
  }

  // Grit leaves the two shoulders of the wheel. World gravity takes over
  // immediately. Use the tile hash, never the simulation's random stream.
  function throwCuttings(s, dt, strike) {
    s.nextChip -= dt;
    if (!strike && s.nextChip > 0) return;
    var quiet = combatReduceMotion || (window.SluiceOptions && SluiceOptions.lowFlash);
    var wet = player.waterFrac > 0.35;
    s.nextChip = Math.min(0, s.nextChip) + (s.soft ? 0.043 : 0.057) * (combatReduceMotion ? 2 : 1);
    var count = combatReduceMotion ? 1 : strike ? (s.soil || s.level >= 5 ? 3 : 4) : 2;
    var dustSide = (s.serial >> 1) & 1;
    for (var i = 0; i < count; i++) {
      var id = s.serial++, a = tileHash01(s.drill.r, s.drill.c, 1280 + id);
      var b = tileHash01(s.drill.r, s.drill.c, 9821 + id);
      var side = (id & 1) ? 1 : -1;
      var v = (s.released ? s.frontV : s.v) + side * (s.radius - 2.4 + 1.8 * a);
      var u = (s.released ? s.frontU : s.feed) - 1.5;
      var x = s.x - s.dy * v + s.dx * u, y = s.y + s.dx * v + s.dy * u;
      var hot = s.hard && !quiet && !wet && (id % 3 === 0 || strike && i === 1);
      var across = side * (47 + 76 * a) * (hot ? 1.48 : 1);
      var back = (35 + 69 * b) * (strike ? 1.24 : 1);
      if (s.soil) { across *= 0.84; back *= 0.53; }
      // Guide chips back through the cut. A deeper tool has to eject
      // them farther before they spread into the open tunnel.
      var guide = mtnEase(0, 17, u);
      back += 77 * guide;
      across *= 1 - 0.58 * guide;
      if (wet) { across *= 0.48; back *= 0.56; }
      var vx = -s.dy * across - s.dx * back, vy = s.dx * across - s.dy * back - 27;
      mineGrit.push({x:x, y:y, vx:vx, vy:vy, size:hot ? 0.85 : 1 + 1.25 * b,
        t:0, maxT:hot ? 0.10 + a * 0.07 : 0.15 + b * 0.13,
        soil:s.soil ? s : null, shape:a,
        color:a < 0.3 ? s.mid : s.edge, hot:hot, cold:s.level >= 5 ? s.model.color : null,
        cutting:true, source:s.drill, timber:s.timber, stuck:false});
      if (i === dustSide && !wet && !combatReduceMotion && (s.level < 6 || s.soil || strike)) {
        mineDust.push({x:x, y:y, vx:vx * 0.43, vy:vy * 0.42 - 6, t:0, delay:0,
          r:3.6, r1:s.soft ? 13 : 9, maxT:s.soft ? 0.32 : 0.21, color:s.edge, cutting:true});
      }
    }
  }

  function drawCutting(p, life) {
    var size = p.size * (1 - life * 0.43);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(p.vy, p.vx));
    if (p.soil) {
      drawSoilClod(p, size * (0.65 + 0.58 * p.shape));
    } else if (p.hot && !p.stuck) {
      var len = Math.min(8, Math.hypot(p.vx, p.vy) * 0.046) * (1 - life);
      ctx.fillStyle = p.cold || '#ff9e37';
      ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, -0.65);
      ctx.lineTo(size, 0); ctx.lineTo(0, 0.65); ctx.fill();
      ctx.fillStyle = p.cold ? '#effffe' : '#fff2b8';
      ctx.fillRect(-0.6, -0.6, 1.2, 1.2);
    } else {
      ctx.scale(p.timber ? 2.3 * size : size, p.timber ? 0.6 * size : size);
      ctx.fillStyle = '#2b201a';
      ctx.beginPath(); ctx.moveTo(-0.83, 0.1); ctx.lineTo(-0.21, -0.62);
      ctx.lineTo(0.47, -0.3); ctx.lineTo(0.6, 0.25); ctx.lineTo(-0.13, 0.63); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.moveTo(-0.83, 0.1); ctx.lineTo(-0.21, -0.62);
      ctx.lineTo(0.47, -0.3); ctx.lineTo(0.06, 0.23); ctx.fill();
    }
    ctx.restore();
  }
