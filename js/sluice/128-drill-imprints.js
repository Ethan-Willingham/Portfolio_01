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
    return {r:r, c:c, dirVec:dir, hitTime:time, timer:time * (1 - used), reseating:!!tile.bore};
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
