  // Coalesce intact pixels into rectangles for the mobile smoke mesh and
  // slime contacts. A new cut replaces the row mask, dropping the old cache.
  var drillSolidRectCache = new WeakMap();
  function drillBoreSolidRects(r, c) {
    var rows = drillBoreRows(r, c);
    if (!rows) return null;
    var rects = drillSolidRectCache.get(rows);
    if (rects) return rects;
    rects = [];
    var left = c * TILE, top = r * TILE;
    for (var y = 0; y < TILE; y++) {
      var bits = rows[y];
      for (var x = 0; x < TILE;) {
        if ((bits >>> x) & 1) { x++; continue; }
        var start = x++;
        while (x < TILE && !((bits >>> x) & 1)) x++;
        var joined = false;
        for (var k = rects.length - 1; k >= 0; k--) {
          var box = rects[k];
          if (box.b === top + y && box.l === left + start && box.r === left + x) {
            box.b++; joined = true; break;
          }
        }
        if (!joined) rects.push({l:left + start, t:top + y, r:left + x, b:top + y + 1});
      }
    }
    drillSolidRectCache.set(rows, rects);
    return rects;
  }

  // A short suction ray can start and end inside one tile, on either
  // side of a rib thinner than a normal line-of-sight sample. Reuse the
  // same exact segment test that keeps a stretched gel edge out of rock.
  function drillBoreBlocksLine(x0, y0, x1, y1) {
    var left = Math.max(0, Math.floor(Math.min(x0, x1) / TILE));
    var right = Math.min(COLS - 1, Math.floor(Math.max(x0, x1) / TILE));
    var top = Math.max(0, Math.floor(Math.min(y0, y1) / TILE));
    var bottom = Math.min(TOTAL_ROWS - 1, Math.floor(Math.max(y0, y1) / TILE));
    for (var r = top; r <= bottom; r++) {
      var row = world[r];
      if (!row) continue;
      for (var c = left; c <= right; c++) {
        if (row[c] && row[c].bore && softTerrainBoreHit(drillBoreSolidRects(r,c), x0, y0, x1, y1)) return true;
      }
    }
    return false;
  }

  // The gel's smoothed outline extends past its physical nodes. Mask just
  // the remaining rock, retaining the whole opening where two cuts meet.
  function slimeClipDrillWalls(left, top, right, bottom) {
    var clip = null;
    for (var i = 0; i < visibleDrillBores.length; i++) {
      var cut = visibleDrillBores[i], x = cut.c * TILE, y = cut.r * TILE;
      if (!cut.tile || x > right + 10 || y > bottom + 10 ||
          x + TILE < left - 10 || y + TILE < top - 10) continue;
      var open = drillBorePath(cut.r, cut.c);
      if (!open) continue;
      if (!clip) {
        clip = new Path2D();
        clip.rect(left - 64, top - 64, right - left + 128, bottom - top + 128);
      }
      // Reverse the tile winding, then add the clockwise union of cuts.
      clip.rect(x + TILE, y, -TILE, TILE);
      clip.addPath(open);
    }
    if (!clip) return false;
    ctx.save(); ctx.clip(clip);
    return true;
  }
