  // The loose seam takes its colour from the surrounding stratum. An ore
  // face sheds its soil matrix without producing collectible mineral chips.
  function watchEarthPalette(site) {
    var tile = getTileObj(site.r, site.c);
    var kind = tile && tile.type === 'stone' ? 'stone' : 'dirt';
    return materialPalette(kind, cacheLayerName(getLayerAt(site.r, site.c), kind));
  }

  function watchEarthBurst(site, beat) {
    var kick = beat === 2, crumble = beat === 1;
    var bank = getTileObj(site.r, site.c);
    var crack = bank && bank.type === 'stone' ? 'drill-break-stone' : 'drill-break-dirt';
    watchSound('burrowAt', crumble ? crack : 'debris', site.x, site.y,
      kick ? .48 : crumble ? .39 : .28, kick ? 1.18 : crumble ? .94 : .81, .11);
    var quiet = combatReduceMotion;
    if (quiet && !crumble) return;
    var pal = watchEarthPalette(site), salt = 7319 + beat * 127;
    function rand() { return tileHash01(site.r, site.c, salt++); }

    // Lift a few grains first, split the crust, then throw the last soil
    // behind the feet. Start in the air so fragments can hit the same face.
    var clods = quiet ? 1 : kick ? 2 : crumble ? 3 : 0;
    var grains = quiet ? 0 : kick ? 6 : crumble ? 5 : 3;
    for (var i = 0; i < clods + grains; i++) {
      var chip = i < clods;
      if (chip ? mineChips.length >= 500 : mineGrit.length >= 400) continue;
      var side = (i & 1) ? 1 : -1;
      var along = side * (1 + rand() * (beat ? 6 : 3)) - (kick ? 3 : 0);
      var out = (quiet ? 24 : kick ? 80 : crumble ? 62 : 39) * (.7 + .55 * rand());
      var sweep = side * (9 + rand() * (beat ? 35 : 14)) - (kick ? 28 : 0);
      var radius = chip ? 1.1 + rand() * .95 : .65 + rand() * .6;
      var p = {
        x: site.x + site.tx * along + site.nx * (radius + .6),
        y: site.y + site.ty * along + site.ny * (radius + .6),
        vx: site.nx * out + site.tx * sweep,
        vy: site.ny * out + site.ty * sweep - Math.abs(site.nx) * 24,
        t: 0, maxT: (chip ? .33 : .15) + rand() * .11
      };
      if (chip) {
        p.r = radius; p.rot = rand() * 6.28; p.vrot = side * (5 + 9 * rand());
        p.rest = false; p.base = pal.mid; p.hi = pal.top; p.lo = pal.bot;
        p.outline = [[-radius, -.3 * radius], [.2 * radius, -radius],
          [radius, -.2 * radius], [.5 * radius, .75 * radius], [-.6 * radius, .8 * radius]];
        mineChips.push(p);
      } else {
        p.color = i % 3 ? pal.top : pal.mid; p.size = radius; p.stuck = false;
        mineGrit.push(p);
      }
    }
    // The cuttings solver damps dust horizontally and lets it drift upward.
    var wisps = quiet ? 0 : crumble ? 2 : 1;
    for (var j = 0; j < wisps && mineDust.length < 80; j++) {
      var drift = kick ? -24 : j ? 16 : -12;
      mineDust.push({
        x: site.x + 3 * site.nx + .21 * drift * site.tx,
        y: site.y + 3 * site.ny + .21 * drift * site.ty,
        vx: 24 * site.nx + drift * site.tx, vy: 14 * site.ny + .45 * drift * site.ty - 6,
        cutting: true, color: pal.top, r: 2.2, r1: beat ? 10 : 6,
        delay: .04 * j, t: 0, maxT: beat ? .34 : .22
      });
    }
  }
