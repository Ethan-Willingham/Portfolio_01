  // Hollow Creek • a series of painted alpine flats behind the original town.
  // World-space details only. The water wheel is the mill's exterior flywheel,
  // driven by the wash state. No new static collisions or decorative particles
  // are inserted into the physical water, snow, exhaust or creature systems.
  var hollowCreekArt = (function () {
    var tau = 2 * Math.PI;
    var mist,
      firBanks,
      nursery,
      lowBrush,
      firefly,
      soil,
      soilPatch,
      wheel,
      millTime = 0,
      lastTick = null;
    var hash = function (a, k) {
      return tileHash01(a, k, 139351);
    };
    function sheet(w, h, scale, paint) {
      var c = document.createElement('canvas');
      c.width = Math.ceil(w * scale);
      c.height = Math.ceil(h * scale);
      var g = c.getContext('2d');
      g.scale(scale, scale);
      if (paint) paint(g);
      return c;
    }
    function polygon(g, color, xy) {
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(xy[0], xy[1]);
      for (var i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
      g.closePath();
      g.fill();
    }
    function stroke(g, color, width, xy) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(xy[0], xy[1]);
      for (var i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
      g.stroke();
    }
    function dot(g, color, x, y, r) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, r, 0, tau);
      g.fill();
    }
    function ring(g, color, x, y, r, width) {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(x, y, r, 0, tau);
      g.stroke();
    }
    function halo(x, y, radius, strength) {
      if (strength <= 0.005) return;
      if (!firefly)
        firefly = sheet(96, 96, 1, function (g) {
          var v = g.createRadialGradient(48, 48, 0, 48, 48, 48);
          v.addColorStop(0, 'rgba(255,251,206,1)');
          v.addColorStop(0.09, 'rgba(255,221,142,.9)');
          v.addColorStop(0.28, 'rgba(255,169,76,.48)');
          v.addColorStop(0.6, 'rgba(255,108,48,.15)');
          v.addColorStop(1, 'rgba(255,110,38,0)');
          g.fillStyle = v;
          g.fillRect(0, 0, 96, 96);
        });
      ctx.globalAlpha = Math.min(1, strength);
      ctx.drawImage(firefly, x - radius, y - radius, 2 * radius, 2 * radius);
      ctx.globalAlpha = 1;
    }
    // Trace bright ribs and planes on the same peaks that the mountain renderer
    // computes. The sun switches faces across noon. Original skyline stays intact.
    function peaks(left, right, sy, day, warmth, sun) {
      var layers = mountainLayers();
      var base = mtnMix(mtnRGB('#263757'), mtnRGB('#a5d9e9'), day);
      var haze = mtnMix(base, mtnRGB('#ffbe89'), warmth * 0.62);
      for (var j = 2; j <= 3; j++) {
        var cfg = layers[j],
          step = cfg.step,
          dx = left * cfg.parallax;
        var from = Math.floor((left - dx) / step) - 1,
          to = Math.ceil((right - dx) / step) + 1;
        var blue = mtnMix(mtnRGB('#26304d'), mtnRGB(j === 2 ? '#6999b2' : '#355f71'), day);
        var face = mtnCSS(mtnMix(blue, haze, j === 2 ? 0.36 : 0.13));
        var shade = mtnCSS(mtnMix(blue, haze, j === 2 ? 0.11 : 0.03));
        var snow = mtnCSS(mtnMix(mtnRGB('#8492b1'), mtnMix(mtnRGB('#fafffc'), mtnRGB('#ffd8ae'), warmth), day));
        ctx.save();
        ctx.translate(dx, 0);
        for (var i = from; i <= to; i++) {
          var pk = buildMountainPeak(i, cfg.seed, step, sy + (cfg.baseYOffset || 0), cfg);
          var p = pk.pts,
            x = p[3][0],
            y = p[3][1],
            h = sy - y,
            seed = cfg.seed + i;
          var br = x + h * (hash(seed, 1) - 0.5) * 0.32;
          var f = x + (br - x) * 0.47,
            k = y + h * 0.29,
            l = y + h * 0.54;
          ctx.globalAlpha = 0.86;
          polygon(ctx, shade, [
            p[0][0],
            p[0][1],
            p[1][0],
            p[1][1],
            p[2][0],
            p[2][1],
            x,
            y,
            p[4][0],
            p[4][1],
            p[5][0],
            p[5][1],
            p[6][0],
            p[6][1],
            p[6][0],
            sy + 4,
            p[0][0],
            sy + 4
          ]);
          for (var sign = -1; sign <= 1; sign += 2) {
            var a = p[3 + sign],
              b = p[3 + sign * 2],
              max = sign * (a[0] - x),
              sunlit = 0.5 + sign * sun * 0.5;
            ctx.globalAlpha = 0.24 + 0.67 * sunlit;
            polygon(ctx, face, [
              x,
              y,
              a[0],
              a[1],
              b[0],
              b[1],
              b[0] + sign * 4,
              sy + 4,
              br + sign * 9,
              sy + 4,
              br - sign * 4,
              l,
              f + sign * 2,
              k
            ]);
            ctx.globalAlpha = 0.16 + 0.3 * sunlit;
            polygon(ctx, shade, [a[0], a[1], a[0] + sign * 2, l, b[0], sy + 2, br, sy + 2]);
            if (j === 2 && h >= 79 && pk.isMajor) {
              ctx.globalAlpha = 0.46 + 0.5 * sunlit;
              var w = a[0] - x,
                u = Math.min(1, (0.21 * h) / Math.max(1, a[1] - y));
              polygon(ctx, snow, [
                x,
                y,
                x + w * u,
                y + (a[1] - y) * u,
                x + w * u * 0.86,
                y + (a[1] - y) * u * 0.84 + h * 0.045,
                x + w * 0.48,
                y + h * 0.17,
                x + w * 0.45,
                y + h * 0.25,
                x + w * 0.22,
                y + h * 0.14,
                x + w * 0.2,
                y + h * 0.115,
                x + sign * 1.2,
                y + h * 0.185,
                x,
                y + h * 0.105
              ]);
            }
            // A scree fan on alternate flanks.
            if (max > 8 && sign * (hash(seed, 11) - 0.5) > 0) {
              ctx.globalAlpha = 0.35;
              polygon(ctx, face, [a[0], a[1], a[0] + sign * 3, a[1] + h * 0.16, b[0], b[1], a[0] + sign * 1.5, sy]);
            }
          }
        }
        ctx.restore();
      }
      var v = ctx.createLinearGradient(0, sy - 133, 0, sy);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      var c = 'rgba(' + Math.round(haze.r) + ',' + Math.round(haze.g) + ',' + Math.round(haze.b) + ',';
      v.addColorStop(0.54, c + '.3)');
      v.addColorStop(1, c + '.83)');
      ctx.fillStyle = v;
      ctx.fillRect(left - 8, sy - 133, right - left + 16, 135);
    }

    // Layered needles, with irregular clearings opening into the valley.
    function fir(g, x, y, h, w, colors, seed, rich) {
      var layers = rich ? 15 : 4;
      g.fillStyle = colors[0];
      g.fillRect(x - w * 0.04, y - h, w * 0.08, h);
      for (var i = layers - 1; i >= 0; i--) {
        var t = (i + 1) / layers,
          b = y - h * (1 - 0.87 * t),
          a = b - h * (0.1 + 0.13 * t);
        var r = w * (0.105 + 0.91 * t) * (0.73 + 0.27 * hash(seed, i));
        for (var sign = -1; sign <= 1; sign += 2) {
          var s = sign * r * (0.65 + hash(seed, i + 29 + sign) * 0.41);
          var tip = b - (b - a) * hash(seed, i + 17 + sign) * 0.24;
          polygon(g, colors[1], [
            x - sign * 0.9,
            a,
            x + s * 0.32,
            a + (b - a) * 0.42,
            x + s,
            tip,
            x + s * 0.67,
            b - 1,
            x + s * 0.78,
            b + 1,
            x + s * 0.49,
            b - 1,
            x + s * 0.3,
            b + 2,
            x,
            b - 2
          ]);
          if (!rich) continue;
          polygon(g, colors[sign === -1 ? 2 : 3], [
            x,
            a,
            x + s * 0.35,
            a + (b - a) * 0.5,
            x + s,
            tip,
            x + s * 0.55,
            tip - 1,
            x + s * 0.67,
            tip + 1,
            x + s * 0.22,
            tip - 2
          ]);
          if (sign === -1 && i % 3 !== 1)
            stroke(g, colors[4], 0.75, [x + s * 0.96, tip - 0.2, x + s * 0.46, tip - (b - a) * 0.3]);
        }
      }
    }
    function woodline(id, night) {
      var w = 1536,
        h = 112;
      return sheet(w, h, 1.5, function (g) {
        var c = night ? (id === 0 ? '#252d4a' : '#101e31') : id === 0 ? '#416e7a' : '#214a4c';
        var c2 = night ? (id === 0 ? '#162645' : '#0b1726') : id === 0 ? '#3b596a' : '#214449';
        var q = g.createLinearGradient(0, 32, 0, h);
        q.addColorStop(0, c);
        q.addColorStop(1, c2);
        function hill(x) {
          var a = (x * tau) / w;
          return (
            h - 12 - ((id ? 9 : 24) + (id ? 7 : 13) * Math.sin(a * 3 + id * 4) + 7 * Math.cos(a * 4 + id) + 4 * Math.cos(a * 8))
          );
        }
        g.fillStyle = q;
        g.beginPath();
        g.moveTo(0, h);
        for (var x = 0; x <= w; x += 4) g.lineTo(x, hill(x));
        g.lineTo(w, h);
        g.fill();
        for (var i = 0; i < (id ? 260 : 450); i++) {
          var px = hash(i, id + 81) * w,
            y = hill(px) + 4;
          var ht =
            4 + (id ? 40 : 22) * (0.1 + 0.9 * hash(i + 126, id)) * Math.pow(0.75 + 0.25 * Math.sin((11 * tau * px) / w), 2);
          var wid = ht * (0.11 + 0.18 * hash(i, 3)),
            colors = [c, hash(i, 40) > 0.54 ? q : c];
          fir(g, px, y, ht, wid, colors, i, false);
          if (px < wid) fir(g, px + w, y, ht, wid, colors, i, false);
          if (px > w - wid) fir(g, px - w, y, ht, wid, colors, i, false);
        }
      });
    }
    function trees(left, right, sy, day, warmth) {
      if (!firBanks) {
        firBanks = [woodline(0, false), woodline(1, false), woodline(0, true), woodline(1, true)];
        mist = sheet(1024, 66, 1, function (g) {
          for (var i = 0; i < 26; i++) {
            var x = 145 + hash(i, 368) * 734,
              y = 16 + hash(i, 514) * 33;
            var w = 5 + hash(i, 576) * 6;
            g.save();
            g.translate(x, y);
            g.scale(w, 0.6 + hash(i, 133));
            var v = g.createRadialGradient(0, 0, 0, 0, 0, 13);
            v.addColorStop(0, 'rgba(255,248,225,.27)');
            v.addColorStop(1, 'rgba(255,248,225,0)');
            g.fillStyle = v;
            g.fillRect(-13, -13, 26, 26);
            g.restore();
          }
        });
      }
      for (var k = 0; k < 2; k++) {
        var step = 1536,
          ox = left * (k ? 0.115 : 0.205);
        var off = Math.floor((left - ox - 2) / step) * step + ox;
        for (var x = off; x < right + 2; x += step) {
          ctx.globalAlpha = 1;
          if (day < 1) ctx.drawImage(firBanks[k + 2], x, sy - 110, step + 0.4, 112);
          ctx.globalAlpha = day;
          if (day > 0) ctx.drawImage(firBanks[k], x, sy - 110, step + 0.4, 112);
        }
        if (k === 0) {
          var dx = left * 0.14 + timeOfDay * 1024;
          ctx.globalAlpha = 0.08 + 0.62 * day + 0.24 * warmth;
          for (x = Math.floor((left - dx) / 1024) * 1024 + dx; x < right + 1; x += 1024) ctx.drawImage(mist, x, sy - 67);
        }
      }
      ctx.globalAlpha = 1;
    }

    // Closer stands are composed as individual sprites. Dawn, afternoon and
    // moonlight use the same twig locations, changing only the apparent light.
    function treeSprite(kind, night) {
      return sheet(90, 165, 2, function (g) {
        if (kind < 2) {
          var pine = night
            ? ['#101528', '#0e1725', '#182b41', '#112031', '#355470']
            : kind
              ? ['#281b18', '#172f2d', '#416b46', '#255144', '#7b944d']
              : ['#392b2a', '#113433', '#376053', '#20493f', '#95aa6b'];
          fir(g, 45, 166, 161, kind ? 34 : 39, pine, 216 + kind * 225, true);
          return;
        }
        // A grove of two thin aspens with bright ochre crowns.
        var bright = night
          ? ['#101825', '#15283b', '#253a49', '#344756', '#52616a']
          : kind === 2
            ? ['#513d21', '#93601e', '#b77021', '#dd9826', '#ffcf5e']
            : ['#1a372c', '#29533b', '#43702c', '#78943c', '#bbbd52'];
        var seed = kind * 316;
        for (var a = 0; a < 2; a++) {
          var x = 36 + a * 24;
          var top = a === 0 ? 31 : 65;
          var bend = a === 0 ? -1 : 1;
          var bark = night ? '#324054' : '#95836c';
          stroke(g, bright[0], 5, [x, 166, x - 2, 128, x + 4 * bend, 92, x + bend, top]);
          stroke(g, bark, 3, [x - 1, 166, x - 3, 128, x + 4 * bend - 1, 92, x + bend - 1, top]);
          for (var i = 0; i < 18; i++) {
            var y = 126 - ((127 - top) * i) / 18;
            var bx = x + bend * (3 + 22 * hash(seed, i)) * (i & 1 ? 1 : -0.77);
            var by = y - (11 + 18 * hash(seed, i + 40));
            stroke(g, bright[0], 1.45, [x + bend, y, bx, by + 5]);
            stroke(g, bright[0], 1, [x - 3, y + 26, x + 1, y + 25]);
            for (var j = 0; j < 42; j++) {
              var leaf = i * 133 + j + 149 * a;
              var r = Math.sqrt(hash(seed + 45, leaf)),
                b = tau * hash(seed, leaf);
              var lx = Math.sin(b) * r,
                ly = Math.cos(b) * r;
              var color = Math.max(0, Math.min(4, Math.floor(1.61 - ly * 1.4 + hash(seed + 78, leaf) * 1.25 - lx * 0.53)));
              dot(g, bright[color], bx + lx * 9, by + ly * 13, 1.3 + hash(seed + 332, leaf) * 2.6);
            }
          }
        }
      });
    }
    function underbrush(seed, night) {
      return sheet(96, 44, 2, function (g) {
        var forest = night
          ? ['#08101b', '#0f1924', '#152b34', '#213849', '#495849']
          : ['#182822', '#2b472c', '#425f2f', '#7a8b39', '#ced05f'];
        var bloom = night ? ['#919374', '#997873'] : ['#f9e187', '#f78753'];
        // A broken fringe of roots carries the leaves into the soil.
        var fringe = [0, 38];
        for (var i = 0; i <= 96; i += 3) fringe.push(i, 41 + hash(seed, i) * 3);
        fringe.push(96, 38);
        polygon(g, night ? forest[2] : forest[1], fringe);
        // Shade, leaves, sunlit leaf tips, and a few tall flowering stems.
        for (var j = 0; j < 155; j++) {
          var x = hash(seed, j) * 87 + 4;
          var h = (0.5 + 0.5 * Math.sin(x * 0.248 + seed) + 0.4 * Math.sin(x * 0.12)) * 7 + 11;
          var l = h * hash(seed + 2, j),
            w = hash(seed + 10, j) * 8 - 4;
          var y = 40 - l,
            a = Math.min(4, Math.floor(1.25 + hash(seed + 57, j) * 1.8 - (l / h) * 0.4));
          polygon(g, forest[a], [x - 1, 40, x + w - 1, y + 3, x + w, y, x + w + 2, y + 4, x + 2, 40]);
          if (j % 3 !== 0) polygon(g, forest[a + 1], [x + w, y, x + w + 1.5, y + 4, x + w - 0.1, y + 6]);
          if (j % 37 === 0) {
            stroke(g, forest[2], 0.78, [x, 40, x + w, y - 7]);
            dot(g, bloom[j % 2], x + w, y - 7, 1.3);
          }
        }
      });
    }
    function groves(left, right, sy, day) {
      if (!nursery) {
        nursery = [];
        lowBrush = [];
        for (var n = 0; n <= 1; n++)
          for (var m = 0; m < 4; m++) {
            nursery.push(treeSprite(m, n));
            lowBrush.push(underbrush(m + 84, n));
          }
      }
      // Keep the settlement's natural clearings legible. Trees are on the
      // bank behind the excavatable turf and use a hint of motion parallax.
      var home = stationCenterCol() * TILE + TILE / 2;
      var dx = (left + screenW * 0.5 - home) * 0.056;
      function plant(x, h, kind, mirror) {
        var w = h * (kind < 2 ? 0.53 : 0.47),
          center = x + dx;
        if (center + w < left || center - w > right) return;
        ctx.save();
        ctx.translate(center, sy + 1);
        var breeze =
          (0.4 + 0.3 * Math.sin(timeOfDay * tau * 51 + x)) * (typeof surfaceWind !== 'undefined' ? surfaceWind.current : 0);
        ctx.transform(mirror ? -1 : 1, 0, -0.012 * breeze, 1, 0, 0);
        if (day < 1) ctx.drawImage(nursery[kind + 4], -w * 0.5, -h, w, h);
        if (day > 0) {
          ctx.globalAlpha = day;
          ctx.drawImage(nursery[kind], -w * 0.5, -h, w, h);
        }
        ctx.restore();
      }
      for (var j = Math.floor((left - dx - 90) / 52); j <= Math.ceil((right - dx + 90) / 52); j++) {
        var x = j * 52 + hash(j, 114) * 35;
        if (x > home - 540 && x < home + 958) continue;
        var roll = hash(j, 284);
        if (roll < 0.44) continue;
        var ht = 74 + hash(j, 490) * 89;
        plant(x, ht, hash(j, 81) > 0.81 ? 2 : hash(j, 35) > 0.64 ? 1 : 0, j % 2 === 0);
        if (roll > 0.66) plant(x + 27, ht * 0.69, hash(j, 38) > 0.37 ? 1 : 3, false);
        if (roll > 0.82) plant(x - 24, ht * 0.5, 0, true);
      }
      plant(home - 533, 168, 0, false);
      plant(home - 492, 132, 1, true);
      plant(home - 454, 88, 2, true);
      plant(home - 268, 77, 1, false);
      plant(home - 73, 113, 0, false);
      plant(home - 102, 76, 2, false);
      plant(home + 67, 85, 1, true);
      plant(home + 201, 113, 0, true);
      plant(home + 224, 84, 2, false);
      plant(home + 427, 98, 0, false);
      plant(home + 454, 136, 1, true);
      plant(home + 504, 88, 2, false);
      plant(home + 713, 183, 0, true);
      plant(home + 862, 105, 1, true);
      plant(home + 923, 146, 0, false);
      // The cut bank dips below the brush, exposing distant scenery in
      // excavations. Back the roots with earth until the bank takes over.
      ctx.fillStyle = mtnCSS(mtnMix(mtnRGB(BG.surfaceBankNight), mtnRGB(BG.surfaceBankLight), day * 0.58));
      ctx.fillRect(left - 1, sy - 0.5, right - left + 2, SURFACE_BANK_EDGE_DEPTH + 1);
      for (j = Math.floor((left - 70) / 71); j <= Math.ceil((right + 70) / 71); j++) {
        x = j * 71;
        var k = j & 3;
        // A narrow planting bed below the deck. The strip behind the player
        // creates separation from distant moving layers when the rig is parked.
        var bed = x >= home - 410 && x <= home + 871;
        var hh = (bed ? 0.48 : 0.9) * (25 + hash(j, 3) * 29);
        var height = (hh + 1) * 44 / 40; // Keep the original 40px of leaves at the same scale.
        if (day < 1) ctx.drawImage(lowBrush[k + 4], x - 13, sy - hh, 97, height);
        if (day > 0) {
          ctx.globalAlpha = day;
          ctx.drawImage(lowBrush[k], x - 13, sy - hh, 97, height);
          ctx.globalAlpha = 1;
        }
      }
    }

    function stringLights(x0, y0, x1, y1, drop, night, distance) {
      // A gust lifts the middle of the span. Each little socket swings
      // below its own anchor, with a slight lag along the line.
      var breeze = surfaceWind.current || 0, flutter = surfaceWind.flutter || 0;
      drop += Math.abs(breeze) * (2 * Math.sin(flutter * 0.56 + x0) - 3);
      var count = Math.max(2, Math.round((x1 - x0) / distance));
      ctx.strokeStyle = 'rgba(24,26,35,.9)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + drop * 2, x1, y1);
      ctx.stroke();
      for (var i = 1; i < count; i++) {
        var t = i / count,
          x = x0 + t * (x1 - x0),
          y = y0 + t * (y1 - y0) + drop * 4 * t * (1 - t);
        var dx = breeze * (2.4 + Math.sin(flutter * 1.2 - i * 0.62));
        stroke(ctx, '#312b29', 2, [x, y, x + dx, y + 3]);
        x += dx;
        dot(ctx, '#553424', x, y + 3.3, 2.1);
        dot(ctx, night > 0.46 ? '#ffda7e' : '#ffc266', x, y + 3.4, 1.52);
        halo(x, y + 3.4, 17, night * 0.88);
      }
    }
    function buildings(left, right, sy, night) {
      var home = stationCenterCol() * TILE + TILE / 2,
        tower = sluiceAnchorX();
      var pad = pumpPadRect();
      if (right < home - 525 || left > home + 910) return;
      creekVillage.street(home, pad.x, sy);
      // Arching runs of copper wire hung from the eaves. Lamps have their own
      // tiny pools of light so their silhouettes remain readable during dusk.
      stringLights(tower + 37, sy - 175, home - 46, sy - SHOP_HEIGHT + 2, 15, night, 32);
      stringLights(home + 45, sy - SHOP_HEIGHT + 2, home + 150, sy - 72, 17, night, 25);
      stringLights(home + 150, sy - 72, pad.x - 38, sy - PUMP_CANOPY + 2, 18, night, 26);
      if (typeof banyaX !== 'undefined' && ENABLE_BATH && banyaX > pad.x && banyaX < pad.x + 390)
        stringLights(pad.x + 100, sy - PUMP_CANOPY + 2, banyaX + 2, sy - 119, 30, night, 28);
      // Weathered trestles and a runoff pipe on the rear plane.
      var x = tower + 108;
      stroke(ctx, '#261e1b', 5, [x, sy - 16, x + 71, sy - 59, x + 71, sy - 10, x, sy - 77]);
      stroke(ctx, '#806054', 2.5, [x, sy - 17, x + 71, sy - 60, x + 71, sy - 11, x, sy - 78]);
      stroke(ctx, '#261e1b', 7, [x + 2, sy - 76, x + 69, sy - 76]);
      stroke(ctx, '#715045', 4, [x + 2, sy - 77, x + 69, sy - 77]);
    }

    // A pair of distant glacial spires visible from the sluice. Their faces
    // respond to the same sun used for the snow and the atmospheric rendering.
    // Place them on their own far layer to let the closer ridges drift across.
    function glacier(left, right, sy, day, warm, sun) {
      var shop = stationCenterCol() * TILE + TILE * 0.5;
      var center = shop + 49 + (left + screenW * 0.5 - shop) * 0.74;
      if (center - 298 > right || center + 325 < left) return;
      var noon = mtnRGB('#7cabc3'),
        dark = mtnRGB('#18223c');
      var face = mtnMix(mtnMix(dark, noon, day), mtnRGB('#d2937e'), warm * 0.42);
      var alt = mtnMix(mtnRGB('#212e4a'), mtnRGB('#a8cbd5'), day);
      var snow = mtnMix(mtnRGB('#536480'), mtnMix(mtnRGB('#f1f8fc'), mtnRGB('#ffdea6'), warm), day);
      var snowDark = mtnMix(face, snow, 0.48),
        shade = mtnMix(face, mtnRGB('#28456b'), day * 0.41);
      ctx.save();
      ctx.translate(center, sy);
      var base = [
        -304, -18, -215, -78, -184, -113, -170, -110, -139, -87, -86, -113, -70, -107, -56, -113, -42, -110, -26, -133, -19,
        -132, -6, -157, 1, -161, 7, -173, 12, -168, 22, -147, 38, -133, 55, -117, 67, -124, 82, -103, 90, -105, 102, -93, 127,
        -108, 153, -109, 165, -125, 172, -114, 179, -117, 192, -102, 234, -91, 293, -33, 321, 6, -298, 5
      ];
      polygon(ctx, mtnCSS(face), base);
      polygon(
        ctx,
        mtnCSS(shade),
        [7, -173, 12, -168, 22, -147, 38, -133, 55, -117, 74, -64, 5, -25, -5, -69, 2, -84, -2, -97, 8, -124, 4, -143]
      );
      polygon(ctx, mtnCSS(shade), [-184, -113, -170, -110, -139, -87, -100, -39, -134, -64]);
      polygon(ctx, mtnCSS(alt), [-184, -113, -194, -81, -222, -67, -203, -89]);
      var lit = mtnCSS(mtnMix(face, mtnMix(alt, snow, warm * 0.6), 0.34 - 0.31 * sun));
      polygon(ctx, lit, [7, -173, -5, -139, -4, -130, -19, -104, -32, -98, -74, -45, -49, -91, -27, -119, -17, -127]);
      polygon(ctx, lit, [-86, -113, -126, -71, -173, -57, -139, -87]);
      polygon(ctx, lit, [66, -123, 55, -117, 72, -69, 73, -95]);
      polygon(ctx, lit, [164, -124, 132, -67, 105, -54, 145, -91, 153, -109]);
      // Broken fields of snow turn each peak into a landmark.
      var west = mtnCSS(mtnMix(snowDark, snow, 0.62 - 0.38 * sun));
      var east = mtnCSS(mtnMix(snowDark, snow, 0.36 + 0.36 * sun));
      polygon(
        ctx,
        west,
        [-19, -132, -6, -157, 1, -161, 7, -173, 4, -145, 7, -130, 1, -142, -7, -135, -15, -121, -11, -137, -21, -124]
      );
      polygon(ctx, east, [7, -173, 12, -168, 22, -147, 36, -134, 26, -138, 29, -131, 16, -141, 15, -132, 10, -143, 4, -145]);
      polygon(ctx, west, [-42, -110, -26, -133, -20, -132, -26, -122, -24, -114, -29, -119, -36, -108, -34, -114]);
      polygon(ctx, east, [11, -129, 13, -119, 10, -113, 9, -117]);
      polygon(
        ctx,
        east,
        [-200, -95, -184, -113, -170, -110, -162, -104, -174, -106, -170, -96, -184, -108, -189, -96, -190, -101]
      );
      polygon(
        ctx,
        east,
        [149, -109, 153, -109, 165, -125, 172, -114, 179, -117, 188, -107, 175, -113, 168, -110, 166, -104, 162, -116, 153, -97]
      );
      ctx.restore();
    }
    function background(left, right, sy) {
      if (cam.y + screenH < sy - 218 || cam.y > sy + SURFACE_BANK_EDGE_DEPTH || !mtnLight) return;
      var light = mtnLight,
        day = Math.max(0, Math.min(1, light.day)),
        warmth = light.warmth;
      var sun = Math.cos(computeSunElevation(timeOfDay));
      ctx.save();
      ctx.lineJoin = 'round';
      glacier(left, right, sy, day, warmth, sun);
      peaks(left, right, sy, day, warmth, sun);
      trees(left, right, sy, day, warmth);
      groves(left, right, sy, day);
      buildings(left, right, sy, 1 - day);
      ctx.restore();
    }

    // A dark cross-section covers only unexplored terrain, with no ore or
    // cavity information. The existing fog texture masks the
    // whole illustration, preserving exactly the original discovery radius.
    var soilSig = '',
      deepSoil;
    function makeSoil(g) {
      var w = 1536,
        h = 544;
      var bg = g.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#39251f');
      bg.addColorStop(0.14, '#322124');
      bg.addColorStop(0.34, '#1e1921');
      bg.addColorStop(0.67, '#0e111a');
      bg.addColorStop(1, '#000106');
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      function height(x, j) {
        var t = (x * tau) / w,
          k = hash(j, 17),
          z = j * 0.14;
        return (
          18 +
          j * 16 +
          8 * k +
          12 * Math.cos(3 * t + z) +
          8 * Math.sin(5 * t - z * 0.2) +
          3 * Math.cos(13 * t + k) +
          2 * Math.sin(34 * t - z)
        );
      }
      g.lineJoin = 'round';
      // Broken and folded shale. Keep the tone well below the value of rock
      // close enough to mine, including when fully connected tunnels cross it.
      for (var j = 0; j < 29; j++) {
        var i,
          x,
          y,
          up = hash(j, 48) > 0.44,
          path = [],
          ridge = [];
        for (i = 0; i <= 128; i++) {
          x = i * 12;
          y = height(x, j) + (hash(i % 128, j) * 4 - 2);
          path.push(x, y);
          if (hash(i, j + 182) > 0.67) {
            path.push(x + 4, y - 0.7);
            ridge.push([x - 1, y + 2, x + 8, y + 0.1, x + 12, y + 1]);
          }
        }
        for (i = 128; i >= 0; i--) {
          x = i * 12;
          path.push(x, height(x, j) + 2 + hash(i % 128, j + 197) * 6 + Math.sin((x * tau) / 384) * 2);
        }
        g.globalAlpha = 0.024 + hash(j, 81) * 0.088;
        polygon(g, up ? '#040412' : '#997157', path);
        g.globalAlpha = 0.064;
        for (i = 0; i < ridge.length; i++) stroke(g, '#c39870', 1, ridge[i]);
      }
      // Lenses of rounded rock, with small basalt glints and dust.
      for (i = 0; i < 180; i++) {
        var x0 = w * hash(i, 13013),
          y0 = height(x0, 1 + 25 * hash(i, 185));
        var wide = 3 + hash(i, 118) * 15;
        for (j = 0; j < 8; j++) {
          x = (w + x0 + (hash(i, 154 + j) - 0.5) * wide * 6) % w;
          y = y0 + 12 * hash(i, 58 + j);
          var r = wide * Math.pow(hash(i, 142 + j), 3) * 0.6 + 1;
          g.globalAlpha = 0.11;
          polygon(g, '#00040f', [
            x - r,
            y,
            x - r * 0.4,
            y - r * 0.45,
            x + r * 0.63,
            y - r * 0.36,
            x + r,
            y - 0.25,
            x + r * 0.56,
            y + r * 0.2,
            x - r * 0.8,
            y + r * 0.25
          ]);
          g.globalAlpha = 0.055;
          stroke(g, '#d5874c', 0.85, [x - r, y, x - r * 0.4, y - r * 0.45, x + r * 0.63, y - r * 0.36]);
        }
      }
      g.globalAlpha = 1;
      for (i = 0; i < 8300; i++) {
        g.fillStyle = i % 2 ? 'rgba(255,229,160,.045)' : 'rgba(0,4,14,.13)';
        g.fillRect(hash(i, 40) * w, hash(i, 377) * h, hash(i, 58) * 2.4 + 0.3, 1.1);
      }
      var fade = g.createLinearGradient(0, 0, 0, h);
      fade.addColorStop(0, '#0000');
      fade.addColorStop(0.48, '#0000');
      fade.addColorStop(0.76, 'rgba(0,0,0,.75)');
      fade.addColorStop(1, '#000');
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = fade;
      g.fillRect(0, 0, w, h);
    }

    // Below the root zone, keep just a faint suggestion of bedding and
    // fractured shale. A repeating paint tile avoids any per-pixel shader.
    function makeDeepSoil(g) {
      var w = 1280,
        h = 768;
      g.fillStyle = '#090b13';
      g.fillRect(0, 0, w, h);
      for (var j = 0; j < 33; j++) {
        var ridge = [],
          base = [],
          crests = [];
        var weight = 4 + hash(j, 212) * 12;
        for (var i = 0; i <= 80; i++) {
          var v = i % 80,
            t = (tau * v) / 80;
          var y =
            (j * h) / 33 +
            19 * Math.sin(t * 2 + j * 0.16) +
            11 * Math.cos(5 * t + j * 0.32) +
            5 * Math.cos(t * 10 + j * 0.11) +
            8 * hash(v, j + 87);
          ridge.push(i * 16, y);
          base.push(i * 16, y + weight * (0.15 + hash(v, j + 14)));
          if (i > 2 && i < 78 && hash(v, j + 90) > 0.75) crests.push([i * 16 - 6, y + 2, i * 16, y, i * 16 + 6, y + 2]);
        }
        for (i = base.length - 2; i >= 0; i -= 2) ridge.push(base[i], base[i + 1]);
        var tint = j % 4 === 1 ? '#1e1921' : j % 4 === 3 ? '#1e2530' : '#03040a';
        for (var dy = -h; dy <= h; dy += h) {
          if ((j < 29 && dy < 0) || (j > 4 && dy > 0)) continue;
          g.save();
          g.translate(0, dy);
          g.globalAlpha = 0.1 + hash(j, 202) * 0.15;
          polygon(g, tint, ridge);
          g.globalAlpha = 0.08;
          for (i = 0; i < crests.length; i++) stroke(g, '#6c6455', 1.25, crests[i]);
          g.restore();
        }
      }
      for (var n = 0; n < 130; n++) {
        var px = 60 + hash(n, 11) * (w - 120),
          py = 50 + hash(n, 32) * (h - 100);
        var r = 3 + hash(n, 117) * 14;
        for (j = 0; j < 5; j++) {
          var x = px + hash(n, 71 + j) * 2 * r,
            y = py + hash(n, 261 + j) * r * 1.4;
          polygon(g, 'rgba(0,0,8,.19)', [
            x - r * 0.7,
            y + r * 0.2,
            x - r * 0.12,
            y - 0.4 * r,
            x + r * 0.53,
            y - 0.55 * r,
            x + r * 0.8,
            y,
            x + r * 0.2,
            y + 0.25 * r
          ]);
          stroke(g, 'rgba(155,133,126,.04)', 1.5, [
            x - r * 0.7,
            y + r * 0.2,
            x - r * 0.12,
            y - 0.4 * r,
            x + r * 0.53,
            y - 0.55 * r
          ]);
          r *= 0.75;
        }
      }
    }
    function soilOverlay(left, right, sy) {
      var c = lightFogCull;
      if (!c || !lightTune.enabled || !lightFogCanvas || !lightFogSig || cam.y + screenH < sy || lightTune.darkAlpha < 0.99)
        return;
      var x0 = c.c * TILE,
        y0 = Math.max(c.r * TILE, sy),
        w = c.w * TILE,
        h = (c.r + c.h) * TILE - y0;
      if (h <= 0 || w <= 0) return;
      // Keep one patch across tile crossings. Grow only for a larger view.
      if (!soilPatch || soilPatch.width < w || soilPatch.height < h) {
        soilPatch = sheet(w + 2 * TILE, c.h * TILE + 2 * TILE, 1);
        soilSig = '';
      }
      if (soilSig !== lightFogSig) {
        var g = soilPatch.getContext('2d');
        g.clearRect(0, 0, w, h);
        if (y0 + h > sy + 252) {
          if (!deepSoil) deepSoil = sheet(1280, 768, 0.5, makeDeepSoil);
          for (var y = sy + Math.floor((y0 - sy) / 768) * 768; y < y0 + h; y += 768)
            for (var x = Math.floor(x0 / 1280) * 1280; x < x0 + w; x += 1280) g.drawImage(deepSoil, x - x0, y - y0, 1280, 768);
        }
        if (y0 < sy + 544) {
          if (!soil) soil = sheet(1536, 544, 1, makeSoil);
          for (x = Math.floor(x0 / 1536) * 1536; x < x0 + w; x += 1536) g.drawImage(soil, x - x0, sy - y0);
        }
        g.globalCompositeOperation = 'destination-in';
        // Repeated alpha multiplication keeps light cells clear while tracing
        // the same bilinear penumbra as the main darkness pass.
        for (var pass = 0; pass < 2; pass++) g.drawImage(lightFogCanvas, 0, c.r * TILE - y0, c.w * TILE, c.h * TILE);
        g.globalCompositeOperation = 'source-over';
        soilSig = lightFogSig;
      }
      ctx.drawImage(soilPatch, 0, 0, w, h, x0, y0, w, h);
    }

    // Tread wheel and paddle details are a single cached sprite. Its rotation
    // accumulates from elapsed time, so opening the sluice speeds it up smoothly.
    function paintWheel(g) {
      g.translate(48, 48);
      var iron = '#211d28',
        oak = '#93472b',
        copper = '#f5a456';
      ring(g, iron, 0, 0, 31, 9);
      ring(g, '#793925', 0, 0, 31, 6);
      ring(g, '#ce7b38', 0, 0, 28, 1);
      for (var i = 0; i < 20; i++) {
        g.save();
        g.rotate((i * tau) / 20);
        if (!(i % 2)) {
          // Cedar spokes and recessed mortises.
          stroke(g, iron, 6, [0, 31, 0, 7]);
          stroke(g, oak, 4, [0, 31, 0, 7]);
          stroke(g, copper, 0.8, [-1.25, 29, -1.25, 8]);
          g.fillStyle = iron;
          g.fillRect(-3.5, 27, 7, 5);
          g.fillStyle = '#834327';
          g.fillRect(-2.5, 26, 5, 4);
        }
        // Water catches on the outward angle of each paddle.
        polygon(g, iron, [-3, 32, 3, 31, 5, 38, -3, 40, -6, 39]);
        polygon(g, i % 2 ? '#7b3223' : '#8e4327', [-2, 32, 2, 32, 4, 37, -3, 39, -5, 38]);
        stroke(g, '#d68945', 1.2, [-4, 38, 4, 36]);
        stroke(g, '#fff2b6', 0.75, [-3, 38, 0, 37.3]);
        g.restore();
      }
      ring(g, '#26191b', 0, 0, 32, 6.2);
      ring(g, '#b55a31', 0, 0, 32, 4.2);
      ring(g, '#e4a966', 0, 0, 33.7, 0.9);
      ring(g, '#622d23', 0, 0, 31, 1);
      for (i = 0; i < 20; i++) {
        var x = Math.sin((i * tau) / 20) * 32,
          y = Math.cos((i * tau) / 20) * 32;
        dot(g, iron, x, y, 1.22);
        dot(g, copper, x - 0.32, y - 0.28, 0.7);
      }
      dot(g, iron, 0, 0, 11);
      dot(g, '#b06330', 0, 0, 9.6);
      ring(g, copper, 0, 0, 7.9, 1.6);
      dot(g, iron, 0, 0, 6);
      dot(g, '#727277', 0, 0, 4);
      stroke(g, '#a8bbbc', 1.3, [-3, 0, 3, 0]);
    }
    // Clockwise travel up the exposed side of the elevator and down
    // the return. All twelve cups follow one belt with two semicircular ends.
    var elevatorTravel = 0, millSpeed = 0.44, drawer = 0;
    // Match the five grades in the sluice close-up.
    var finds = ['#ffca34', '#f78943', '#a2ecff', '#4de8c3', '#ff91f9'];
    var gravel = ['#9c5940', '#6d4c3a', '#b07e54', '#6a6262', '#cea778'];
    function bucketLift(feeding, night) {
      var r = 8, top = -145, bottom = -32, rise = bottom - top;
      var wrap = Math.PI * r, loop = 2 * (rise + wrap);
      stroke(ctx, '#211b22', 3.5, [-42, bottom, -42, top]);
      stroke(ctx, '#211b22', 3.5, [-26, bottom, -26, top]);
      stroke(ctx, '#966d4d', 1, [-42, bottom, -42, top]);
      stroke(ctx, '#867264', 1, [-26, bottom, -26, top]);
      for (var i = 0; i < 2; i++) {
        var cy = i ? bottom : top;
        dot(ctx, '#1d1d28', -34, cy, 9.5);
        ring(ctx, '#9d6950', -34, cy, 7, 2);
        var a = elevatorTravel / r, dx = Math.cos(a) * 6, dy = Math.sin(a) * 6;
        stroke(ctx, '#9f805c', 2, [-34 - dx, cy - dy, -34 + dx, cy + dy]);
        dot(ctx, '#ffce85', -34, cy, 1.75);
      }
      // Connect the lower drum to the countershaft across the foot of the tower.
      stroke(ctx, '#181921', 2, [-35, -40, 4, -51]);
      stroke(ctx, '#181921', 2, [-32, -24, 7, -33]);
      var dirt = paydirtStored() || feeding;
      for (var j = 0; j < 12; j++) {
        var k = (elevatorTravel + loop * j / 12) % loop;
        var x, y, turn;
        if (k < rise) { x = -42; y = bottom - k; turn = 0; }
        else if (k < rise + wrap) {
          turn = (k - rise) / r;
          x = -34 - r * Math.cos(turn); y = top - r * Math.sin(turn);
        } else if (k < 2 * rise + wrap) {
          turn = Math.PI; x = -26; y = top + k - rise - wrap;
        } else {
          turn = Math.PI + (k - 2 * rise - wrap) / r;
          x = -34 - r * Math.cos(turn); y = bottom - r * Math.sin(turn);
        }
        ctx.save(); ctx.translate(x, y); ctx.rotate(turn);
        if (dirt && k < rise + 5) {
          dot(ctx, '#241d20', -5, -3, 4.4);
          dot(ctx, gravel[j % 5], -5, -4, 3);
          dot(ctx, '#d89a59', -4, -6, 1.1);
        }
        polygon(ctx, '#211a20', [-11, -4, 2, -4, 2, 5, -8, 5]);
        polygon(ctx, '#8d4a33', [-9, -3, 1, -3, 1, 4, -7, 4]);
        ctx.fillStyle = '#e09c5e'; ctx.fillRect(-10, -3, 11, 1.7);
        dot(ctx, '#2f2523', 0, 0, 1.9);
        dot(ctx, '#cec39c', 0, 0, 0.85);
        ctx.restore();
      }
      if (dirt) {
        for (var n = 0; n < 7; n++) {
          dot(ctx, '#271f24', -49 + n * 3.7, -23, 3.2);
          dot(ctx, gravel[n % 5], -49 + n * 3.7, -23, 2.2);
        }
      }
      halo(-33, -145, 17, night * 0.35);
    }

    function flumeLoad(bed) {
      // Project the actual wash over the shorter outdoor trough. Resolved
      // grains leave with the bed simulation rather than a separate timer.
      var charge = bed.queue.length ? 1 - bed.issued / bed.queue.length : 0;
      if (charge > 0) {
        for (var j = 0; j < 11; j++) {
          var x = 30 + j * 2.8, y = -198 - (1 - Math.abs(j - 5) / 6) * charge * 9;
          ctx.fillStyle = gravel[j % 5]; ctx.fillRect(x, y, 3, -197 - y);
          dot(ctx, '#392630', x + 1, y, 2.3);
          dot(ctx, gravel[(j + 1) % 5], x + 1, y, 1.55);
        }
      }
      for (var i = 0; i < bed.rocks.length; i++) {
        var g = bed.rocks[i];
        if (g.x < 95 || g.x > 975 || (g.item < 0 && g.r < 4.6)) continue;
        var px = 52 + (g.x - 95) * 179 / 880;
        var py = -159 + (px - 42) * 0.545 + 11 - Math.min(10, Math.max(0, (washFloor(g.x) - g.y) * .25));
        var heavy = g.item >= 0 && g.crust <= 0;
        var radius = heavy ? (g.item >= 3 ? 2.6 : 1.95) : g.r * .22;
        if (heavy) dot(ctx, '#211e24', px, py, radius + 0.7);
        var tint = heavy ? finds[g.item] : gravel[g.tint];
        dot(ctx, tint, px, py, radius);
        if (heavy) dot(ctx, '#fff0ad', px - 0.5, py - 0.7, 0.7);
      }
    }

    function mill(x, sy, t, speed, night) {
      if (!wheel) wheel = sheet(96, 96, 3, paintWheel);
      ctx.save();
      ctx.translate(x, sy);
      var batch = paydirt && paydirt.pending;
      var washing = batch && batch.status === 'washing' && washBed;
      var ready = batch && batch.status === 'ready';
      bucketLift(washing && washBed.issued < washBed.queue.length, night);
      // The feed pipe turns around the steel tower.
      stroke(ctx, '#2a2425', 8, [-12, -158, -12, -119, 6, -110, 43, -110]);
      stroke(ctx, '#8a4d30', 5.5, [-12, -158, -12, -119, 6, -110, 43, -110]);
      stroke(ctx, '#ecae62', 1.5, [-14, -157, -14, -118, 6, -108, 43, -108]);
      for (var v = 0; v < 2; v++) {
        ctx.fillStyle = '#341f1a';
        ctx.fillRect(-17, -149 + 22 * v, 10, 5);
        ctx.fillStyle = '#bd7643';
        ctx.fillRect(-16, -148 + 22 * v, 8, 2);
      }
      // Access ladder to the headrace.
      ctx.save();
      ctx.translate(11, 0);
      for (var rib = 0; rib < 9; rib++) {
        var ry = -151 + rib * 14;
        stroke(ctx, '#29212a', 1.7, [9, ry, 19, ry]);
        stroke(ctx, '#ce8c50', 0.85, [10, ry - 1, 19, ry - 1]);
      }
      stroke(ctx, '#242433', 3, [7, -152, 7, -54]);
      stroke(ctx, '#ab8262', 1.6, [7, -152, 7, -54]);
      stroke(ctx, '#242037', 3, [20, -151, 20, -38]);
      stroke(ctx, '#b48766', 1.6, [20, -151, 20, -38]);
      ctx.restore();
      dot(ctx, '#211d26', -10, -79, 7.6);
      dot(ctx, '#c7894b', -10, -79, 6.4);
      dot(ctx, '#443030', -10, -79, 5.4);
      dot(ctx, '#ead3a5', -10, -79, 4.8);
      var flow = washing ? washBed.flow : p3Gate ? 0.88 : 0.15;
      var gaugeAngle = Math.PI * (0.82 + 1.34 * flow) + 0.065 * Math.sin(8 * t);
      stroke(ctx, '#923127', 1.25, [-10, -79, -10 + Math.cos(gaugeAngle) * 4, -79 + Math.sin(gaugeAngle) * 4]);
      // Feed the forward paddles off-centre, on the descending side.
      stroke(ctx, '#181a20', 10, [42, -110, 67, -110, 78, -102, 78, -96]);
      stroke(ctx, '#a75b34', 7, [42, -110, 67, -110, 78, -102, 78, -96]);
      stroke(ctx, '#e7a960', 1.8, [41, -112, 67, -112, 80, -103, 80, -97]);
      ctx.fillStyle = '#341f1a'; ctx.fillRect(46, -116, 6, 12); ctx.fillRect(71, -99, 14, 6);
      ctx.fillStyle = '#c57548'; ctx.fillRect(47, -115, 4, 10); ctx.fillRect(72, -98, 12, 3);
      ctx.fillStyle = '#f4bc6f'; ctx.fillRect(72, -98, 10, 1);
      // The sluice tail empties into a gated tank. The outlet is directly
      // above the starting shaft. The six discovery lamps hang under the flume.
      stroke(ctx,'#17181c',10,[244,-35,244,-62,267,-62,267,-47]);
      stroke(ctx,'#b16a39',7,[244,-35,244,-62,267,-62,267,-47]);
      stroke(ctx,'#ffce89',1.4,[242,-36,242,-64,269,-64,269,-50]);
      ctx.fillStyle='#23222a';ctx.fillRect(260,-52,14,6);
      ctx.fillStyle=p3Gate?'#8afcf4':'#f0b663';ctx.fillRect(261,-51,12,3);
      // Red valve and graduated sight glass on the catch tank.
      dot(ctx, '#271e24', 244, -62, 10);
      ring(ctx, '#bb4530', 244, -62, 7.5, 3.5);
      ring(ctx, '#fd9960', 244, -62, 8.5, 0.9);
      for (var spoke = 0; spoke < 4; spoke++) {
        var va = spoke * Math.PI / 2 + (p3Gate ? 0.78 : 0);
        stroke(ctx, '#e37841', 1.9, [244, -62, 244 + Math.cos(va) * 7, -62 + Math.sin(va) * 7]);
      }
      dot(ctx, p3Gate ? '#98ffd6' : '#ffd783', 244, -62, 2.5);
      ctx.fillStyle = '#141e29'; ctx.fillRect(232, -21, 48, 11);
      var level = p3 ? Math.min(1, p3.cistern / p3Capacity()) : 0;
      ctx.fillStyle = '#3688a3'; ctx.fillRect(234, -19, 44 * level, 7);
      ctx.fillStyle = '#98f1f6'; ctx.fillRect(234, -19, 44 * level, 2);
      ctx.fillStyle = '#eee2b9';
      for (var mark = 0; mark <= 8; mark++) ctx.fillRect(234 + 5.4 * mark, -20, 1, mark % 2 ? 2 : 4);
      // Enamel shades attached to the six discovery lamps.
      for(var z=0;z<hollowsSites.length;z++){
        var site=hollowsSites[z], px=68+z*26,py=-121+z*14.15;
        stroke(ctx,'#271f24',1.5,[px,py-12,px,py-4]);
        ctx.fillStyle='#301f26';ctx.fillRect(px-3,py-7,6,4);
        ctx.fillStyle='#c48c60';ctx.fillRect(px-2,py-6,4,1);
        dot(ctx,'#211920',px,py,5.1);ring(ctx,'#df985a',px,py,4.1,.9);
        dot(ctx,'#29505a',px,py,3.4);dot(ctx,'#a2b4b4',px-1,py-1,0.9);
        if(site.found){
          halo(px,py,22,.78);
          dot(ctx,site.pal[2],px,py,3.5);dot(ctx,'#fffee8',px-1,py-1,1.55);
        }
      }
      var bx = 62,
        by = -45;
      // Narrow waterfall bends over the tips. Detached glints follow gravity.
      var water = 4.5 + flow * 6;
      var k = 78 - water * 0.5;
      polygon(ctx, '#4fa6c1', [k, -93, k + water, -93, 84 + water, -73, 76, -75]);
      for (var i = 0; i < 11; i++) {
        var s = (t * (1.8 + hash(i, 12) * 0.45) + hash(i, 292)) % 1;
        var dx = hash(i, 34) * water;
        stroke(ctx, i % 2 ? '#c1eff5' : '#88d8e7', 1, [k + dx + s * 3, -93 + s * 12, k + dx + s * 4, -89 + s * 13]);
      }
      // Trough below the wheel and old oak end-grain supports.
      ctx.fillStyle = '#292124';
      ctx.fillRect(21, -9, 82, 9);
      ctx.fillStyle = '#447a90';
      ctx.fillRect(22, -8, 80, 4);
      ctx.fillStyle = '#96d2d7';
      ctx.fillRect(22, -8, 80, 1);
      ctx.fillStyle = '#996247';
      ctx.fillRect(22, -4, 80, 3);
      stroke(ctx, '#2a1f20', 7, [43, -5, 62, -46, 81, -5]);
      stroke(ctx, '#795446', 5, [43, -5, 62, -46, 81, -5]);
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(millTime);
      ctx.drawImage(wheel, -48, -48, 96, 96);
      ctx.restore();
      // The countershaft pulley and its drive belt.
      stroke(ctx, '#251e20', 1.5, [5, -51, 62, -50]);
      stroke(ctx, '#251e20', 1.5, [5, -33, 62, -40]);
      dot(ctx, '#1d1820', 5, -42, 9.5);
      dot(ctx, '#7a4a30', 5, -42, 8.4);
      ring(ctx, '#d89442', 5, -42, 6.8, 1.15);
      var a = millTime * 0.64;
      stroke(ctx, '#382019', 1.85, [5 - 6 * Math.cos(a), -42 - 6 * Math.sin(a), 5 + 6 * Math.cos(a), -42 + 6 * Math.sin(a)]);
      dot(ctx, '#ffdd97', 5, -42, 1.6);
      dot(ctx, '#e5ad6a', 62, -45, 2.25);
      ctx.globalAlpha = 0.73;
      for (i = 0; i < (speed ? 49 : 26); i++) {
        var n = (t * (0.46 + hash(i, 22) * 0.74) + hash(i, 3)) % 1;
        var sx = hash(i, 56) * 14 - 6;
        var ax, ay;
        if (i % 3 === 0) {
          ax = 79 + sx + n * (10 + hash(i, 39) * 15);
          ay = -79 - 23 * n + 39 * n * n;
        } else if (i % 3 === 1) {
          ax = 91 + n * (8 + hash(i, 136) * 10);
          ay = -68 + 16 * n + 44 * n * n;
        } else {
          ax = 84 + sx + 16 * n;
          ay = -7 - 38 * n + 38 * n * n;
        }
        dot(ctx, i & 1 ? '#f0fcfb' : '#88d5f2', ax, ay, 0.35 + hash(i, 17) * 0.7);
      }
      ctx.globalAlpha = 1;
      // Small fast streaks on top of the longer riffle channel, including
      // when the wash controller is idling and its cached bitmap is static.
      for (i = 0; i < 28; i++) {
        var u = (hash(i, 157) + t * 0.38 * (0.74 + hash(i, 646) * 0.53)) % 1;
        var fx = 52 + u * 179,
          fy = -159 + ((fx - 42) * 109) / 200 + hash(i, 299) * 7 + 2;
        var run = 2 + hash(i, 811) * 5;
        ctx.globalAlpha = 0.38 + 0.55 * Math.sin(Math.PI * u);
        stroke(ctx, i % 2 ? '#8fdcf1' : '#ebffff', 1, [fx, fy, fx + run, fy + run * 0.545]);
      }
      ctx.globalAlpha = 1;
      if (washing) flumeLoad(washBed);
      // A gleam over each timber support under the blue channel.
      for (i = 0; i < 4; i++) {
        var tab = 77 + i * 40;
        var z = -141 + ((tab - 42) * 109) / 200;
        stroke(ctx, '#392826', 3, [tab, z, tab + 3, z - 5]);
        stroke(ctx, '#d89f60', 1.2, [tab, z - 0.5, tab + 2.8, z - 5]);
      }
      // Dock bell above the collection drawer. The tray stays out until
      // the player takes the pan, including after a save and reload.
      ctx.fillStyle = '#211f29'; ctx.fillRect(278, -44, 5, 12);
      ctx.fillStyle = '#c98453'; ctx.fillRect(279, -44, 2, 11);
      dot(ctx, '#241a24', 280, -47, 6);
      dot(ctx, ready ? '#ffda5a' : washing ? '#80e7bf' : '#814934', 280, -47, 4.5);
      dot(ctx, '#ffeac1', 279, -49, 1);
      if (washing || ready) halo(280, -47, 26, ready ? 0.83 + 0.14 * Math.sin(t * 4) : 0.32);
      if (drawer > 0) {
        ctx.save();
        ctx.beginPath(); ctx.rect(280, -37, 26, 20); ctx.clip();
        ctx.translate(-23 * (1 - drawer * drawer * (3 - 2 * drawer)), 0);
        polygon(ctx, '#291f24', [279,-31,303,-31,299,-19,280,-19]);
        polygon(ctx, '#a55a39', [281,-29,301,-29,298,-22,281,-22]);
        ctx.fillStyle = '#fad38a'; ctx.fillRect(280, -30, 22, 2);
        ctx.fillStyle = '#4b2d30'; ctx.fillRect(286, -26, 9, 2);
        // Arrange the rarest finds at the lip before filling it with fines.
        if (ready) {
          var shown = 0;
          for (var grade = batch.pan.length - 1; grade >= 0 && shown < 6; grade--) {
            for (var q = 0; q < batch.pan[grade] && shown < 6; q++, shown++) {
              dot(ctx, '#452931', 298 - 3 * shown, -32, 2.8);
              dot(ctx, finds[grade], 298 - 3 * shown, -32, 1.8);
              dot(ctx, '#fff4bc', 297.5 - 3 * shown, -33, 0.7);
            }
          }
        }
        ctx.restore();
      }
      halo(45, -149, 24, night * 0.45);
      ctx.restore();
    }
    function lights(left, right, sy, night) {
      var home = stationCenterCol() * TILE + TILE / 2,
        pad = pumpPadRect();
      // A scatter of tiny summer lights around the grasses. Suppressed in snow.
      if (night > 0.1 && !(typeof weather !== 'undefined' && weather.pcp > 0.018)) {
        var q = timeOfDay * tau * 45;
        for (var i = Math.floor(left / 44) - 1; i <= Math.ceil(right / 44); i++) {
          var x = i * 44 + Math.sin(q * 0.69 + i * 82) * 9;
          if (x > home - 67 && x < home + 896) continue;
          var y = sy - 13 - hash(i, 225) * 33 + Math.sin(q + i * 328) * 7;
          var power = night * Math.max(0, Math.sin(q * (2 + Math.round(hash(i, 10) * 4) / 3) + i * 273));
          if (power < 0.05) continue;
          halo(x, y, 6, power * 0.83);
          ctx.globalAlpha = power;
          dot(ctx, '#ffeca7', x, y, 0.9);
        }
        ctx.globalAlpha = 1;
      }
      if (night > 0.005) {
        // A pooled wash of blue cools the street. Warm light is put back
        // around the doors and over the forge, before dynamic sprites.
        var cool = ctx.createLinearGradient(0, sy - 85, 0, sy + 23);
        cool.addColorStop(0, 'rgba(2,13,42,0)');
        cool.addColorStop(0.7, 'rgba(5,17,48,.28)');
        cool.addColorStop(0.8, 'rgba(5,17,50,.24)');
        cool.addColorStop(1, 'rgba(5,17,50,0)');
        ctx.globalAlpha = night;
        ctx.fillStyle = cool;
        ctx.fillRect(left - 3, sy - 85, right - left + 6, 108);
        ctx.globalAlpha = 1;
        if (right < home - 590 || left > home + 917) return;
        halo(home - 43, sy - 30, 39, 0.59 * night);
        halo(home - 23, sy - 48, 48, 0.38 * night);
        halo(pad.x + 32, sy - PUMP_CANOPY + 23, 55, 0.57 * night);
        halo(pad.x + 32, sy - 12, 43, 0.26 * night);
        halo(home + 150, sy - 10, 49, 0.54 * night);
        if (ENABLE_BATH && banyaX > 0) {
          halo(banyaX + 62, sy - 38, 54, 0.41 * night);
          halo(banyaX + 121, sy - 61, 58, 0.46 * night);
          halo(banyaX + 121, sy - 14, 44, 0.25 * night);
        }
      }
    }

    function foreground(left, right, sy) {
      if (cam.y + screenH < sy - 205 || cam.y > sy + 25) return;
      var now = performance.now() / 1000,
        dt = lastTick === null ? 0 : Math.min(0.06, Math.max(0, now - lastTick));
      lastTick = now;
      var batch = paydirt && paydirt.pending;
      var washing = batch && batch.status === 'washing';
      var running = p3Gate || washing;
      if (!gamePaused) {
        var rate = washing && washBed ? 0.74 + Math.min(2.35, washBed.q[88] / 8400) : 0.44;
        if (p3Gate) rate += 0.54;
        millSpeed += (rate - millSpeed) * (1 - Math.exp(-dt * 3.1));
        millTime += dt * millSpeed;
        elevatorTravel = millTime * 0.64 * 9;
        var target = batch && batch.status === 'ready' ? 1 : 0;
        drawer += Math.max(-dt * 3.8, Math.min(dt * 3.8, target - drawer));
      }
      var x = sluiceAnchorX(),
        day = mtnLight ? Math.max(0, Math.min(1, mtnLight.day)) : 1;
      ctx.save();
      ctx.lineJoin = 'round';
      if (x > left - 305 && x < right + 58) mill(x, sy, millTime * 2.2, running, 1 - day);
      lights(left, right, sy, 1 - day);
      ctx.restore();
    }

    return { background: background, soil: soilOverlay, front: foreground };
  })();
  function drawValley(l, r, y) {
    hollowCreekArt.background(l, r, y);
  }
  function drawValleySoil(l, r, y) {
    hollowCreekArt.soil(l, r, y);
  }
  function drawValleyFront(l, r, y) {
    hollowCreekArt.front(l, r, y);
  }
