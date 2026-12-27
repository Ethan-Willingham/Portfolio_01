  // A bore belongs to a solid block. Only these numbers cross the save
  // boundary. No canvases, rig coordinates, live timers or particle state.
  var visibleDrillBores = [];
  var drillBoreShapes = new WeakMap();

  function validDrillBore(b) {
    if (!b || !Number.isFinite(b.progress) || b.progress <= 0 || b.progress >= 1 ||
        !b.faces || typeof b.faces !== 'object') return false;
    var dirs = Object.keys(b.faces);
    if (!dirs.length || dirs.length > 4) return false;
    for (var i = 0; i < dirs.length; i++) {
      var dir = dirs[i], f = b.faces[dir];
      if (!/^[udlr]$/.test(dir) || !f || !Number.isFinite(f.v) || Math.abs(f.v) > 8 ||
          (f.radius != null && (!Number.isFinite(f.radius) || f.radius < 5 || f.radius > 8)) ||
          !Number.isFinite(f.feed) || f.feed < -8 || f.feed > 24 ||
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
      f = b.faces[d.dirVec] = {v:s.v, feed:-8, progress:0, bite:0};
    }
    // Backing the piston off between strokes cannot fill the hole back in.
    f.bite = Math.max(f.bite, s.bite);
    // An upgrade changes only material the new wheel actually touches.
    // An old save without a radius keeps its original contour until then.
    f.radius = Math.max(f.radius || (f.progress ? (s.soil ? 6.3 : 6.4) : 0), s.radius);
    f.feed = Math.max(f.feed, s.feed);
    f.progress = Math.max(f.progress, depth);
    b.progress = Math.max(b.progress, s.progress);
    s.mark = f;
  }

  function drawDrillBore(r, c, tile) {
    var faces = tile.bore.faces, live = !tile.ownDebris && drillAnim.stroke;
    for (var dir in faces) {
      var f = faces[dir];
      if (live && live.mark === f) {
        drawDrillFace(live, f);
        continue;
      }
      // Cache only the contour for an idle cut, never its animation,
      // moving fragments or unwrapped lunar coordinates.
      var shape = drillBoreShapes.get(f);
      if (!shape) {
        shape = drillFaceShape({r:r, c:c, dirVec:dir}, tile, f.v, true);
        drillBoreShapes.set(f, shape);
      }
      drawDrillFace(shape, f);
    }
  }
