  // Type 5 uses the grain solver. The two origin bits distinguish sand
  // from snow without changing the particle layout or adding a liquid.
  var SAND_ORIGIN = 2;

  // Initial conditions only. After the bank enters the solver the actual
  // grains decide where its crest, slopes and any tracks will be.
  function sandSeedBank(centerX, width, height) {
    if (!(width > 0 && height > 0 && isFinite(centerX + width + height))) return 0;
    var step = 2 * snowContactRadius(), floorY = SKY_ROWS * TILE;
    var left = centerX - width / 2, right = centerX + width / 2;
    var room = SNOW_MASS_CAP - SNOW_FLAKE_CAP - snow.mass, added = 0;
    for (var x = Math.max(2, left + step / 2); x < Math.min(COLS * TILE - 3, right) && added < room; x += step) {
      var col = Math.floor(x / TILE), ground = tileAt(SKY_ROWS, col);
      if (col === sluiceShaftCol() || !ground || ground.type === 'foundation' || ground.pondBasin ||
          !liquidWorldSolidAt(x, floorY + 1)) continue;
      // A windward shoulder and a shorter lee slope. Stagger rows to
      // start near the grain contacts' natural packing density.
      var u = (x - left) / width, rise = Math.sin(Math.PI * u);
      var h = height * rise * rise * (1 + 0.46 * (u - 0.5));
      for (var r = 0; (r + 0.5) * step < h && added < room; r++) {
        var px = x + (r & 1) * step * 0.5, py = floorY - 0.78 - r * step;
        if (liquidWorldSolidAt(px, py) || !snowStore(px, py, 0, 0, true)) break;
        added++;
      }
    }
    snow.mass += added; snow.emitted += added;
    return added;
  }

  function sandSeedShore() {
    // Dry strip between the bathhouse plinth and the east pond.
    for (var i = 0; i < surfacePonds.length; i++) {
      var lake = surfacePonds[i];
      if (!lake.rainFed || lake.cL < DECK_CENTER_COL + 31) continue;
      var center = (lake.cL - 2.5) * TILE, span = 5 * TILE - 8;
      if (sandSeedBank(center, span, 23)) return center;
    }
    return null;
  }
