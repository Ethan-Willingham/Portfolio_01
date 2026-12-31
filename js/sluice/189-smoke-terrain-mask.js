  // Cache the smoke mask's static terrain in world space. Replaying hundreds
  // of Canvas tile/contour draws on every pan caused missed display refreshes
  // even when JavaScript finished well inside the frame budget. Water and
  // moving bodies still update separately at their existing cadence.
  var smokeTerrainMask = null;
  var smokeTerrainMaskBuilds = 0;
  function smokeDrillBoreChanged() {
    // The rig can sit still while the bit advances or backs away.
    smokeObstPrevCamX = NaN;
  }

  // Returns the cached bitmap with its place in the world, or null when the
  // caller has to paint the mask directly.
  function smokeTerrainMaskUpdate(domainX, domainY, sxScale, syScale) {
    // A zoom changes the sampling scale every frame. Use the direct painter
    // during that short transition instead of repeatedly allocating bitmaps.
    if (worldScale !== targetWorldScale) return null;
    // Keep the direct edge coverage at the world's hard side/bottom limits.
    // A filtered cached tile edge can otherwise leave isolated half-covered
    // pixels where the mask meets a completely empty off-world column.
    if (domainX < 0 || domainX + smokeFluidDomainWorldW > COLS * TILE ||
        domainY + smokeFluidDomainWorldH > TOTAL_ROWS * TILE) return null;
    var step = 4;
    var c0 = Math.floor(domainX / (TILE * step)) * step - 2;
    var r0 = Math.floor(domainY / (TILE * step)) * step - 2;
    var cols = Math.ceil(smokeFluidDomainWorldW / TILE) + step + 5;
    var rows = Math.ceil(smokeFluidDomainWorldH / TILE) + step + 5;
    var c1 = c0 + cols - 1, r1 = r0 + rows - 1;
    // Twice the destination mask's density limits extra edge filtering when
    // the cached image follows the camera at fractional pixel positions.
    var sx = sxScale * 2, sy = syScale * 2;
    var w = Math.ceil(cols * TILE * sx), h = Math.ceil(rows * TILE * sy);
    if (!(w > 0 && h > 0) || w > 4096 || h > 4096 || cols * rows > 65536) return null;
    var left = Math.max(0, c0), right = Math.min(COLS - 1, c1);
    var path = buildVoidContourPath(r0, r1, left, right);
    var m = smokeTerrainMask;
    var changed = !m || m.c0 !== c0 || m.r0 !== r0 || m.cols !== cols ||
      m.rows !== rows || m.sx !== sxScale || m.sy !== syScale || m.path !== path;
    if (!m) {
      var cv = document.createElement('canvas');
      var mc = cv.getContext('2d');
      if (!mc) return null;
      m = smokeTerrainMask = { canvas: cv, ctx: mc, cuts: [] };
    }
    if (!m.cells || m.cells.length !== cols * rows) {
      m.cells = new Uint8Array(cols * rows);
      changed = true;
    }
    // Compare actual coverage, including the backing of empty edge cells.
    // This catches mining, bombs, save loads and direct dev edits without
    // relying on every terrain writer calling a particular invalidation hook.
    // Read a one-cell halo once. Empty sky used to inspect all eight
    // neighbours through dominantVoidBackingKind on every camera frame.
    // The mask needs only whether any neighbour is dirt or stone, so these
    // classifications preserve that coverage without repeating tile reads.
    // Keep the scan live: mining, save loads and direct edits still apply
    // immediately, including changes just outside the cached rectangle.
    var stride = cols + 2, haloSize = stride * (rows + 2);
    if (!m.kinds || m.kinds.length !== haloSize) m.kinds = new Uint8Array(haloSize);
    var kinds = m.kinds, at = 0;
    var cuts = m.cuts, nCuts = 0, cutsChanged = false;
    for (var r = r0 - 1; r <= r1 + 1; r++) {
      for (var c = c0 - 1; c <= c1 + 1; c++) {
        var t = tileAt(r, c);
        if (t && t.bore) {
          var rowsOpen = drillBoreRows(r, c);
          if (rowsOpen) {
            if (cuts[nCuts] !== rowsOpen) cutsChanged = true;
            cuts[nCuts++] = rowsOpen; cuts[nCuts++] = drillBorePath(r, c, true);
          }
        }
        kinds[at++] = t === null ? 1 : t != null && t !== 'wall' ?
          (t.type === 'dirt' || t.type === 'stone' ? 3 : 2) : 0;
      }
    }
    var i = 0, hasVoids = false;
    for (var r = r0; r <= r1; r++) {
      var at = (r - r0 + 1) * stride + 1;
      for (var c = c0; c <= c1; c++) {
        var kind = kinds[at];
        var filled = kind >= 2 ? 1 : kind === 1 &&
          (kinds[at - stride - 1] === 3 || kinds[at - stride] === 3 ||
           kinds[at - stride + 1] === 3 || kinds[at - 1] === 3 ||
           kinds[at + 1] === 3 || kinds[at + stride - 1] === 3 ||
           kinds[at + stride] === 3 || kinds[at + stride + 1] === 3) ? 2 : 0;
        if (filled === 2) hasVoids = true;
        if (m.cells[i] !== filled) { m.cells[i] = filled; changed = true; }
        i++; at++;
      }
    }
    var x = c0 * TILE, y = r0 * TILE;
    if (changed) {
      m.c0 = c0; m.r0 = r0; m.cols = cols; m.rows = rows;
      m.sx = sxScale; m.sy = syScale; m.path = path;
      if (m.canvas.width !== w) m.canvas.width = w;
      if (m.canvas.height !== h) m.canvas.height = h;
      var mc = m.ctx;
      mc.setTransform(1, 0, 0, 1, 0, 0);
      mc.clearRect(0, 0, w, h);
      mc.fillStyle = '#000';
      i = 0;
      for (var r = r0; r <= r1; r++) {
        for (var c = c0; c <= c1; c++) {
          if (m.cells[i++]) mc.fillRect((c * TILE - x) * sx, (r * TILE - y) * sy, TILE * sx, TILE * sy);
        }
      }
      if (hasVoids) {
        mc.save();
        mc.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
        mc.globalCompositeOperation = 'destination-out';
        mc.fill(path);
        if (r0 <= SKY_ROWS && r1 >= SKY_ROWS) {
          var oldCtx = ctx;
          try { ctx = mc; drawSurfaceVoidMouths(left, right); }
          finally { ctx = oldCtx; }
        }
        mc.restore();
      }
      smokeTerrainMaskBuilds++;
      m.x = x; m.y = y; m.version = smokeTerrainMaskBuilds;
    }
    if (cuts.length !== nCuts) { cuts.length = nCuts; cutsChanged = true; }
    if (!nCuts) return m;
    // Copy the static mask only on an actual shape change. Expanding a cut
    // does not require rebuilding every tile and void in the viewport.
    var carved = m.carved;
    if (!carved) {
      var sheet = document.createElement('canvas');
      carved = m.carved = {canvas:sheet, ctx:sheet.getContext('2d')};
    }
    if (changed || cutsChanged) {
      if (carved.canvas.width !== w) carved.canvas.width = w;
      if (carved.canvas.height !== h) carved.canvas.height = h;
      var g = carved.ctx;
      g.save();
      g.globalCompositeOperation = 'copy';
      g.drawImage(m.canvas, 0, 0);
      g.setTransform(sx, 0, 0, sy, -x * sx, -y * sy);
      g.globalCompositeOperation = 'destination-out';
      // Include the short mouth through the irregular lip of the cave.
      for (var k = 1; k < nCuts; k += 2) g.fill(cuts[k]);
      g.restore();
      carved.x = x; carved.y = y; carved.version = ++smokeTerrainMaskBuilds;
    }
    return carved;
  }
  function smokeTerrainMaskPaint(oc, domainX, domainY, sxScale, syScale) {
    var m = smokeTerrainMaskUpdate(domainX, domainY, sxScale, syScale);
    if (!m) return false;
    oc.save();
    oc.imageSmoothingEnabled = true;
    oc.drawImage(m.canvas, (m.x - domainX) * sxScale, (m.y - domainY) * syScale,
      m.canvas.width / 2, m.canvas.height / 2);
    oc.restore();
    return true;
  }
