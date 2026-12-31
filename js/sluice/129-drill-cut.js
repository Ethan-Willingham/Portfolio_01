  // A single set of fault lines supplies both the spreading cracks and the
  // silhouettes of the plates that come away when the last tooth breaks in.
  // Coordinates in this fragment are measured from the middle of the face.
  function makeCutFaults(s) {
    var salt = 723, col = s.moon ? lunarCol(s.drill.c) : s.drill.c;
    function sample() { return tileHash01(s.drill.r, col, salt++); }
    s.grain = drillGrain(s.drill.r, col);
    if (!s.moon && s.dy === 1 && s.drill.r === DECK_ROW && s.drill.c === sluiceShaftCol() && s.soft && !s.shiny) {
      makeHatchFaults(s);
      return;
    }
    s.soil = s.soft;
    var v = s.v, u = 4.6;
    // Seed the branches in the tile, so they remain attached to the
    // unbroken lip when a stroke stops and the hardware moves away.
    var forks = s.forks = [];
    function fracture(x, y, ex, ey) {
      var len = Math.hypot(ex - x, ey - y);
      var ray = [[x, y]], steps = Math.max(3, Math.ceil(len / 2.65));
      for (var j = 1; j < steps; j++) {
        var t = (j + sample() * 0.46 - 0.23) / steps;
        var k = (sample() * 2.85 - 1.42) / len;
        ray.push([x + (ex - x) * t - (ey - y) * k, y + (ey - y) * t + (ex - x) * k]);
      }
      ray.push([ex, ey]);
      return ray;
    }
    function branch(ray, start, end, width, sign) {
      forks.push({ray:ray, start:start, end:end, width:width});
      var joint = ray[Math.floor(ray.length * .54)];
      var twig = fracture(joint[0], joint[1], joint[0] + 2 + sample() * 4,
        joint[1] + sign * (2.6 + sample() * 4.2));
      forks.push({ray:twig, start:(start + end) * .5, end:end + .08, width:width * .48});
    }
    for (var side = -1; side <= 1; side += 2) {
      var start = .05 + sample() * .15;
      branch(fracture(7, v + side * 3, 4 + sample() * 8, side * 16), start + .16, start + .42, .9, side);
      branch(fracture(14, v + side * 5, 25 + sample() * 6, side * 16), start + .37, .92, 1.08, -side);
    }
    // Start the first fissure within sight of the teeth. The short
    // fans split a clod in earth, or run out to the long faults in rock.
    for (side = -1; side <= 1; side += 2) {
      var station = 5 + 2 * sample();
      branch(fracture(station, v + side * 2, station + 7 + 6 * sample(), v + side * 13),
        .19 + .08 * sample(), .48 + .07 * sample(), s.soil ? .91 : 1.24, -side);
      branch(fracture(17, v + side * 4, 28 + 3 * sample(), v + side * 12),
        .53 + .08 * sample(), .84, s.soil ? .83 : 1.2, side);
    }
    if (s.soil) return;
    var ends = [[0, v], [18 + 6 * sample(), -16], [32, -12 + 11 * sample()],
      [32, 2 + 10 * sample()], [16 + 7 * sample(), 16]];
    var corners = [[0, -16], [32, -16], null, [32, 16], [0, 16]];
    var rays = s.rays = [], plates = s.plates = [];
    for (var i = 0; i < ends.length; i++) {
      var fault = fracture(u, v, ends[i][0], ends[i][1]);
      rays.push(fault);
      if (i) branch(fault, .11 + .018 * i, .48 + .052 * i, 1.78, i <= 2 ? -1 : 1);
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
      for (var j = 0; j < pts.length; j++) {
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
    s.timber = true; s.lip = '#b77647'; s.mid = '#704331'; s.edge = '#e2aa67'; s.dark = '#39211a';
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
    shedDrillShelves(s, advance);
    if (!s.remnant) {
      s.remnant = s.mark ? drillContour(s, s.mark, 0) : new Path2D();
      s.remnant.rect(-8, -24, 48, 48);
    }
    // Start with the complete silhouette, right up to the neighbouring
    // tiles. No bevel or square outline around the back of the block.
    // Fracture starts on impact, even while the tracks are in the
    // short hit pause. Keep the slower travel of the starter wheel.
    var release = Math.max(advance, Math.min(1, s.released / (s.model.travel + s.model.pause)));
    var split = mtnEase(.015, .27, release);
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
      var t = mtnEase(.065 * back, .72 + .23 * back + p.scatter, release);
      if (t >= 1) continue;
      var fade = mtnEase(0.60, 1, t);
      var kick = combatReduceMotion ? 0 : t;
      var gravity = 12 * kick * kick;
      var du = -(4 + 13 * (1 - back)) * kick + gravity * s.dy;
      var dv = -p.v * .34 * kick + gravity * s.dx;
      var shrink = 1 - .46 * t;
      ctx.save();
      ctx.translate(p.u + du, p.v + dv);
      ctx.rotate(p.spin * kick * 1.13);
      ctx.scale(shrink, shrink * (1 - 0.22 * kick));
      ctx.translate(-p.u, -p.v);
      ctx.clip(s.remnant, 'evenodd');
      ctx.clip(p.path);
      ctx.globalAlpha = (1 - fade) * Math.min(1, split * 3);
      ctx.drawImage(cutStamp, -4, -20, 40, 40);
      // The veins stay with their original facets as they separate.
      ctx.globalAlpha *= s.crossCut ? 0 : .88 * Math.min(1, 4 * t);
      ctx.translate(-s.dy * 0.6, -s.dx * 0.6);
      ctx.strokeStyle = s.dark; ctx.lineWidth = 2.7; ctx.stroke(p.path);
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
    // Light catches just the exposed bank. A dark tapered core sits
    // over this hairline, with no bright outline around the crack.
    ctx.globalAlpha = alpha * .34;
    ctx.strokeStyle = '#211816'; ctx.lineWidth = width * 1.37; ctx.stroke();
    ctx.globalAlpha = alpha * .66;
    ctx.strokeStyle = edge; ctx.lineWidth = Math.min(.62, width * .53); ctx.stroke();
    ctx.globalAlpha = alpha;
    for (i = Math.ceil(end) - 1; i >= 0; i--) {
      var dx = x - ray[i][0], dy = y - ray[i][1];
      var w = width * (1 - 0.87 * i / end) / (Math.hypot(dx, dy) || 1);
      x = ray[i][0]; y = ray[i][1];
      ctx.lineTo(x - dy * w, y + dx * w);
    }
    ctx.closePath();
    ctx.fillStyle = '#160f0c'; ctx.fill();
  }

  function drawDrillCracks(s, f) {
    var p = f.progress;
    // Let a narrow pilot reach the fault before the line can spread.
    // A second face starts its own cracks even on a weakened block.
    if (!s.timber) {
      var reach = (f.feed + (f.radius || 6.4)) * f.bite;
      p = Math.min(p, reach * .035);
    }
    ctx.save();
    ctx.globalAlpha *= f.bite * (s.soil ? .63 : .97);
    if (s.timber) {
      for (var i = 0; i < s.rays.length; i++) {
        drawCutFault(s.rays[i], (p - i * .17) / .29, .72 + p * 1.13, s.edge);
      }
    } else {
      for (var j = 0; j < s.forks.length; j++) {
        var fork = s.forks[j];
        var amount = mtnEase(fork.start, fork.end, p);
        drawCutFault(fork.ray, amount, fork.width * (.32 + .48 * amount + .46 * p), s.ore ? s.lip : s.edge);
      }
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
    openDrillCut(s, socket, reach, patch);
    drawDrillBanks(s, f, socket, 1);
    ctx.restore();
  }

  // Contact light follows the turning teeth on the working side.
  function drawToothContact(s) {
    if (s.released >= 0.065 || s.bite <= 0 || !s.progress || s.drill.reseating) return;
    var u = (s.released ? s.frontU : s.feed) + s.radius;
    var v = s.released ? s.frontV : s.v;
    if (u <= 0) return;
    var heat = s.hard && !combatReduceMotion && player.waterFrac < 0.35 &&
      !(window.SluiceOptions && SluiceOptions.lowFlash);
    var wheel = s.model.wheel, r = s.radius;
    var angle = drillAnim.coneSpin * (wheel ? 1 : 0.5);
    ctx.save();
    ctx.transform(s.dx, s.dy, -s.dy, s.dx, s.x, s.y);
    ctx.translate(u, v);
    if (heat) {
      var y = Math.sin(angle) * r * (wheel ? 0.68 : 0.81);
      var x = wheel ? Math.sqrt(r * r - y * y) - r : -r * 0.39 * (1 - Math.abs(Math.cos(angle)));
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = s.bite * (0.34 + 0.08 * Math.cos(angle * 3)) * (1 - s.released / 0.065);
      var glow = ctx.createRadialGradient(x, y, 0, x, y, 6);
      glow.addColorStop(0, s.level >= 5 ? s.model.color : '#ffa137');
      glow.addColorStop(1, s.level >= 5 ? 'rgba(42,105,255,0)' : 'rgba(245,78,12,0)');
      ctx.fillStyle = glow; ctx.fillRect(x - 6, y - 6, 12, 12);
      ctx.globalCompositeOperation = 'source-over';
    }
    if (!s.released) {
      // Shed chips at the two shoulders, following the wheel arc on the smaller tools.
      for (var side = -1; side <= 1; side += 2) {
        var phase = angle / Math.PI + (side < 0 ? 0.5 : 0);
        phase -= Math.floor(phase);
        var along = Math.min(u, r * (wheel ? 0.55 + 0.85 * phase : 0.35 + 1.1 * phase));
        var edge = (wheel ? Math.sqrt(Math.max(0, along * (2 * r - along))) : r - 0.3 + phase * 0.8) * side;
        ctx.globalAlpha = s.bite * mtnEase(0, 3, u) * (1 - phase * phase);
        ctx.fillStyle = s.mid;
        ctx.beginPath();
        ctx.ellipse(-along, edge, s.soil ? 1.64 : 1.23, 0.83, -side * (wheel ? 0.45 : 0.22), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = s.edge;
        ctx.fillRect(-along - 0.56, edge - 0.55, 1.1, 0.39);
      }
    }
    ctx.restore();
  }

  // Cuttings leave the head under world gravity.
  // Use the tile hash, never the simulation's random stream.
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
      var face = (s.released ? s.frontU : s.feed) + s.radius;
      var along = s.model.wheel ? s.radius + 1.5 : s.radius * (0.36 + 0.93 * b);
      var u = Math.max(0, face - along);
      var edge = s.model.wheel ? s.radius - 2.4 + 1.8 * a : s.radius * (0.84 + 0.14 * a);
      var v = (s.released ? s.frontV : s.v) + side * edge;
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
      var len = Math.min(10, Math.hypot(p.vx, p.vy) * .056) * (1 - life);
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

  // The trailing edge of the cutter unloads the two shoulders in bursts.
  // Let the coarse pieces clear the tracks before gravity brings them
  // down. Finer chips come directly off the teeth in throwCuttings.
  function shedDrillChips(s, finish) {
    if (s.moon || combatReduceMotion || s.drill.reseating) return;
    var wet = player.waterFrac > .35, soil = s.soil;
    var count = finish ? (soil ? 7 : 6) : soil ? 3 : 2;
    var salt = 3960 + s.serial;
    function sample() { return tileHash01(s.drill.r, s.drill.c, salt++); }
    var first = sample() < .5 ? 1 : -1;
    for (var i = 0; i < count; i++) {
      var side = (i & 1) ? first : -first;
      var a = sample(), b = sample();
      var v = s.axis + side * (s.radius * .83 + 2.7 * b);
      var u = finish ? 2 + 9 * a : Math.max(0, s.feed - 4) * .42;
      var x = s.x + s.dx * u - s.dy * v, y = s.y + s.dy * u + s.dx * v;
      var jet = (finish ? 115 + 84 * a : 78 + 56 * a) * (wet ? .55 : 1);
      var spread = side * (32 + 60 * b) * (wet ? .52 : 1);
      var vx = -s.dx * jet - s.dy * spread, vy = -s.dy * jet + s.dx * spread - 22;
      var size = (i < 2 && finish ? 2.4 : 1.06) + 1.1 * sample();
      if (soil) {
        mineGrit.push({x:x, y:y, vx:vx, vy:vy, size:size * 1.26, soil:s, shape:b,
          t:0, maxT:.34 + .15 * a, cutting:true, source:s.drill, stuck:false});
      } else {
        var width = size * (s.timber ? 1.95 : 1.05 + .45 * b);
        var h = size * (s.timber ? .32 : .57 + .41 * a);
        mineChips.push({x:x, y:y, vx:vx, vy:vy, t:0, maxT:.36 + .22 * b,
          r:h, rot:a * Math.PI, vrot:side * (6 + 10 * b), rest:false, source:s.drill,
          base:s.ore && a > .59 ? s.lip : s.mid, hi:b > .28 ? s.edge : s.lip, lo:s.dark,
          outline:[[-width, -.27 * h], [-.28 * width, -h], [width, -.57 * h],
            [.57 * width, .71 * h], [-.55 * width, h]]});
      }
      if (i >= 2 || wet) continue;
      mineDust.push({x:x, y:y, vx:vx * .52, vy:vy * .39 - 8, t:0,
        delay:i * .035, r:2.8, r1:finish ? (soil ? 19 : 15) : 10,
        maxT:finish ? .4 : .27, color:soil ? s.edge : s.lip, cutting:true});
    }
  }
