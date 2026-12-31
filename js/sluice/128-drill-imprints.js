  // A bore belongs to a solid block. Only these numbers cross the save
  // boundary. No canvases, rig coordinates, live timers or particle state.
  var visibleDrillBores = [];
  var drillBoreShapes = new WeakMap();

  // The carved terrain edge is several pixels either side of the collision
  // grid. Keep the *real* wall behind each visible cut, including animated
  // layers, in a small reusable patch. Nothing is read back to the CPU or
  // stored with the cell. Capture and restore on integer device pixels.
  function captureDrillWalls(r0, r1, c0, c1) {
    var count = 0, m, side;
    // A neighbouring terrain chunk can still carry the old rim for a
    // frame or two after a break. Keep the open mouth clear until that
    // chunk catches up, even if the rig is still in the impact pause.
    var cut = drillAnim.stroke;
    if (cut && cut.released && cut.mark && !cut.moon) {
      var near = terrainChunkCache[terrainChunkKey(
        Math.floor((cut.drill.r - cut.dy) / TERRAIN_CHUNK_TILES),
        Math.floor((cut.drill.c - cut.dx) / TERRAIN_CHUNK_TILES))];
      if (!near || !near.dirty) cut = null;
    } else cut = null;
    for (var r = r0; r <= r1; r++) {
      var row = world[r];
      if (!row) continue;
      for (var c = c0; c <= c1; c++) {
        var tile = row[c];
        var exit = !tile && cut && cut.drill.r === r && cut.drill.c === c;
        if ((!exit && (!tile || !tile.bore)) || lightFogFullyCovers(r, r, c, c)) continue;
        if (!m) {
          m = ctx.getTransform();
          side = Math.ceil((TILE + 12) * m.a) + 2;
        }
        var patch = visibleDrillBores[count];
        if (!patch) {
          var sheet = document.createElement('canvas');
          sheet.width = sheet.height = 32 * Math.ceil(side / 32);
          patch = visibleDrillBores[count] = {sheet:sheet, g:sheet.getContext('2d')};
        }
        // Grow in steps during a zoom instead of resizing every frame.
        if (patch.sheet.width < side) {
          patch.sheet.width = patch.sheet.height = 32 * Math.ceil(side / 32);
        }
        patch.side = side;
        patch.x = Math.floor((c * TILE - 6) * m.a + m.e);
        patch.y = Math.floor((r * TILE - 6) * m.d + m.f);
        patch.r = r; patch.c = c; patch.tile = tile; patch.exit = exit ? cut : null;
        patch.g.clearRect(0, 0, side, side);
        patch.g.drawImage(canvas, patch.x, patch.y, side, side, 0, 0, side, side);
        count++;
      }
    }
    visibleDrillBores.length = count;
  }

  // The near edge of a vertical cut carries the tracks. Preserve two
  // ragged shelves of the actual terrain until the last hit frees them.
  function drillShelves(s) {
    if (s.shelves) return s.shelves;
    var pair = new Path2D();
    for (var side = -1; side <= 1; side += 2) {
      pair.moveTo(-6, side * 16);
      for (var i = 0; i <= 32; i++) {
        var v = side * i * .5;
        pair.lineTo(drillLedge(s, v), v);
      }
      pair.closePath();
    }
    s.shelves = pair;
    return pair;
  }

  function shedDrillShelves(s, advance) {
    if (s.dy !== 1 || s.moon || !s.mark || advance >= .36) return;
    var t = mtnEase(0, .36, advance);
    ctx.save();
    ctx.globalAlpha *= 1 - t;
    ctx.translate(combatReduceMotion ? 0 : 4 * t * t, 0);
    ctx.clip(drillShelves(s));
    ctx.drawImage(cutStamp, -4, -20, 40, 40);
    ctx.restore();
  }

  function restoreDrillWall(patch) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(patch.sheet, 0, 0, patch.side, patch.side, patch.x, patch.y, patch.side, patch.side);
    ctx.restore();
  }

  // The sides of the opening extend into empty space. Only the nose of
  // the cut gets a contact shadow. Its mouth stays open to the tunnel.
  function openDrillCut(s, path, depth, patch) {
    ctx.save();
    ctx.clip(path);
    if (s.dy === 1 && !s.moon && !s.released) {
      var mouth = new Path2D(drillShelves(s));
      mouth.rect(-7, -20, TILE + 10, 40);
      ctx.clip(mouth, 'evenodd');
    }
    if (patch) {
      restoreDrillWall(patch);
    } else if (s.moon) {
      // Keep the wrapped column transform. The lunar wall is an atlas
      // rendered at the rock pass, never the sky behind the whole scene.
      ctx.save();
      ctx.transform(s.dx, -s.dy, s.dy, s.dx, -s.x * s.dx - s.y * s.dy, s.x * s.dy - s.y * s.dx);
      var r = s.drill.r, c = s.drill.c;
      ctx.imageSmoothingEnabled = false;
      drawLunarWall(lunarCol(c), r, c * TILE, r * TILE);
      ctx.restore();
    } else {
      // Isolated tile previews have no terrain pass.
      ctx.fillStyle = s.mouth; ctx.fill(path);
    }
    var shade = ctx.createLinearGradient(0, 0, Math.max(1, depth), 0);
    shade.addColorStop(0, 'rgba(6,5,9,0)');
    shade.addColorStop(.32, 'rgba(6,5,9,0)');
    shade.addColorStop(.76, 'rgba(6,5,9,.12)');
    shade.addColorStop(1, 'rgba(6,5,9,.38)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, -16, TILE, TILE);
    shadeDrillSocket(s, path, depth);
    ctx.restore();
  }

  function validDrillBore(b) {
    if (!b || !Number.isFinite(b.progress) || b.progress <= 0 || b.progress >= 1 ||
        !b.faces || typeof b.faces !== 'object') return false;
    var maxRadius = DRILL_MODELS[DRILL_MODELS.length - 1].radius;
    var dirs = Object.keys(b.faces);
    if (!dirs.length || dirs.length > 4) return false;
    for (var i = 0; i < dirs.length; i++) {
      var dir = dirs[i], f = b.faces[dir];
      if (!/^[udlr]$/.test(dir) || !f || !Number.isFinite(f.v) || Math.abs(f.v) > 8 ||
          (f.wheel != null && f.wheel !== 1) ||
          (f.previousFront != null && (!Array.isArray(f.previousFront) || f.previousFront.length !== 17 ||
            f.previousFront.some(function (u) { return !Number.isFinite(u) || u < -6 || u > 31; }))) ||
          (f.radius != null && (!Number.isFinite(f.radius) || f.radius < 5 || f.radius > maxRadius)) ||
          !Number.isFinite(f.feed) || f.feed < -maxRadius || f.feed > 24 ||
          !Number.isFinite(f.bite) || f.bite <= 0 || f.bite > 1 ||
          !Number.isFinite(f.progress) || f.progress <= 0 || f.progress > b.progress) return false;
    }
    return true;
  }

  function drillTarget(r, c, dir, tile) {
    var time = drillHitTime(r, tile.type), hp = ORES[tile.type].hp;
    // Preserve only the fractional hit here. Whole hits are already in hp.
    // This also works if the player upgraded while away from the cut.
    var used = tile.bore ? Math.max(0, Math.min(1, tile.bore.progress * hp - (hp - tile.hp))) : 0;
    var d = {r:r, c:c, dirVec:dir, hitTime:time, timer:time * (1 - used),
      soft:tile.type === 'dirt', reseating:!!tile.bore};
    if (dir === 'd' || dir === 'u') {
      var center = c * TILE + (TILE - PLAYER_W) / 2;
      if (Math.abs(player.x - center) <= TILE / 2 && !solidAt(center, player.y, PLAYER_W, PLAYER_H)) {
        d.fromX = player.x; d.toX = center; d.align = 0;
        d.wide = Math.abs(d.fromX - center) > 5;
      }
    }
    return d;
  }

  // Run during the hit itself. The rest of the movement loop is suspended
  // while a direction is held, so post-movement assistance comes too late.
  function seatDrillTracks(d, dt) {
    player.bodyTiltRender = (player.bodyTiltRender || 0) * Math.exp(-20 * dt);
    if (d.toX == null || d.align >= 1) return;
    d.align = Math.min(1, d.align + dt / Math.min(0.14, Math.max(0.085, d.hitTime * 0.85)));
    var x = d.fromX + (d.toX - d.fromX) * mtnEase(0, 1, d.align);
    if (!solidAt(x, player.y, PLAYER_W, PLAYER_H)) {
      player.x = player.renderX = x; player.vx = 0;
    } else {
      // A moving obstruction may have entered the intended track.
      d.wide = false; d.align = 1; d.toX = null;
    }
  }

  function recordDrillBore(s, tile, depth) {
    var d = s.drill;
    if (d.reseating) {
      if (s.bite > 0.98) d.reseating = false;
      return;
    }
    if (s.progress <= 0 || s.progress >= 1 || s.bite <= 0.025 || depth <= 0) return;
    if (!tile.ownDebris) {
      // The first contact may be a fraction of a hit on a shared, frozen
      // dirt or stone cell. Never mark its neighbours or a replacement.
      if (!world[d.r] || world[d.r][d.c] !== tile) return;
      if (Object.isFrozen(tile)) tile = world[d.r][d.c] = Object.assign({}, tile);
      drillBoresDirty = true;
    }
    var b = tile.bore || (tile.bore = {progress:0, faces:{}});
    var f = b.faces[d.dirVec];
    if (!f) {
      f = b.faces[d.dirVec] = {v:s.axis, feed:-s.radius, progress:0, bite:0};
    }
    // A returning stroke can change this parked contour. This includes
    // the wrapped views of the same mark on the moon.
    drillBoreShapes.delete(f);
    // Capture the lip once if the player fits a drum halfway through a
    // wheel or auger cut. The wider bit has a different entrance profile.
    if (f.progress && (f.radius || 6.4) <= 7.4 && !s.model.wheel) {
      f.previousFront = drillFront(s, f, 0);
    }
    // Backing the piston off between strokes cannot fill the hole back in.
    f.bite = Math.max(f.bite, s.bite);
    // An upgrade changes only material the new bit actually touches.
    // An old save without a radius keeps its original contour until then.
    var radius = f.radius || (f.progress ? (s.soil ? 6.3 : 6.4) : 0);
    var tip = Math.max(f.feed + radius, s.feed + s.radius);
    f.v = s.axis;
    f.radius = Math.max(radius, s.radius);
    if (s.model.wheel && f.radius <= 7.4) f.wheel = 1;
    else if (f.wheel) delete f.wheel;
    f.feed = tip - f.radius;
    f.progress = Math.max(f.progress, depth);
    b.progress = Math.max(b.progress, s.progress);
    s.mark = f;
    if (!tile.ownDebris) drillBoreChanged(d.r, d.c);
  }

  function drawDrillBore(r, c, tile, patch) {
    if (patch && patch.exit) {
      var cut = patch.exit;
      ctx.save();
      ctx.transform(cut.dx, cut.dy, -cut.dy, cut.dx, cut.x, cut.y);
      ctx.beginPath(); ctx.rect(-6, -16, 7, TILE); ctx.clip();
      openDrillCut(cut, drillContour(cut, cut.mark, 0), TILE, patch);
      ctx.restore();
      return;
    }
    var faces = tile.bore.faces, live = !tile.ownDebris && drillAnim.stroke;
    var entrances = 0;
    for (var dir in faces) {
      entrances++;
      var f = faces[dir];
      if (live && live.mark === f) {
        drawDrillFace(live, f, patch);
        continue;
      }
      // Cache only the contour for an idle cut, never its animation,
      // moving fragments or unwrapped lunar coordinates.
      var shape = drillBoreShapes.get(f);
      if (!shape) {
        shape = drillFaceShape({r:r, c:c, dirVec:dir}, tile, f.v, true);
        drillBoreShapes.set(f, shape);
      }
      drawDrillFace(shape, f, patch);
    }
    if (entrances > 1 && patch) {
      // A fault struck from another side must never paint across an
      // older opening. Reveal one continuous wall through their union.
      ctx.save();
      ctx.clip(drillBorePath(r, c));
      restoreDrillWall(patch);
      ctx.restore();
    }
  }
