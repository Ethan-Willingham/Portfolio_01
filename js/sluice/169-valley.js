  // Painted alpine flats behind the town.
  // World-space details only. The water wheel is the mill's exterior flywheel,
  // driven by the wash state. No new static collisions or decorative particles
  // are inserted into the physical water, snow, exhaust or creature systems.
  var valleyArt = (function () {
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
    function tracePolygon(g, xy) {
      g.moveTo(xy[0], xy[1]);
      for (var i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
      g.closePath();
    }
    function polygon(g, color, xy) {
      g.fillStyle = color;
      g.beginPath();
      tracePolygon(g, xy);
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
    // These translucent planes extend to the cut bank. The mountain
    // renderer's solid silhouettes have a different baseline and snow line.
    var ridges = [];
    function ridgePath(points) {
      var path = new Path2D();
      tracePolygon(path, points);
      return path;
    }
    function valleyPeak(cfg, layer, i, sy) {
      var pk = buildMountainPeak(i, cfg.seed, cfg.step, sy + (cfg.baseYOffset || 0), cfg);
      var p = pk.pts, x = p[3][0], y = p[3][1], h = sy - y, seed = cfg.seed + i;
      var br = x + h * (hash(seed, 1) - 0.5) * 0.32;
      var f = x + (br - x) * 0.47, k = y + h * 0.29, l = y + h * 0.54;
      var outline = new Path2D();
      outline.moveTo(p[0][0], p[0][1]);
      for (var n = 1; n < p.length; n++) outline.lineTo(p[n][0], p[n][1]);
      outline.lineTo(p[6][0], sy + 4);
      outline.lineTo(p[0][0], sy + 4);
      outline.closePath();

      var flanks = [];
      for (var sign = -1; sign <= 1; sign += 2) {
        var a = p[3 + sign], b = p[3 + sign * 2];
        var side = {
          face: ridgePath([
            x, y, a[0], a[1], b[0], b[1], b[0] + sign * 4, sy + 4,
            br + sign * 9, sy + 4, br - sign * 4, l, f + sign * 2, k
          ]),
          shade: ridgePath([a[0], a[1], a[0] + sign * 2, l, b[0], sy + 2, br, sy + 2]),
          snow: null, fan: null
        };
        if (layer === 2 && h >= 79 && pk.isMajor) {
          var w = a[0] - x, u = Math.min(1, (0.21 * h) / Math.max(1, a[1] - y));
          side.snow = ridgePath([
            x, y, x + w * u, y + (a[1] - y) * u,
            x + w * u * 0.86, y + (a[1] - y) * u * 0.84 + h * 0.045,
            x + w * 0.48, y + h * 0.17, x + w * 0.45, y + h * 0.25,
            x + w * 0.22, y + h * 0.14, x + w * 0.2, y + h * 0.115,
            x + sign * 1.2, y + h * 0.185, x, y + h * 0.105
          ]);
        }
        // A scree fan on alternate flanks.
        if (sign * (a[0] - x) > 8 && sign * (hash(seed, 11) - 0.5) > 0) {
          side.fan = ridgePath([
            a[0], a[1], a[0] + sign * 3, a[1] + h * 0.16, b[0], b[1], a[0] + sign * 1.5, sy
          ]);
        }
        flanks.push(side);
      }
      return { outline: outline, flanks: flanks };
    }

    // Retain just the visible range and reuse overlapping peaks as it moves.
    // Parallax, sunlight and the cloud footprint still follow every frame.
    function valleyRidge(cfg, layer, from, to, sy) {
      var old = ridges[layer];
      if (old && (old.sy !== sy || old.seed !== cfg.seed)) old = null;
      if (old && old.from === from && old.to === to) return old;
      var ridge = { sy: sy, seed: cfg.seed, from: from, to: to, peaks: [], shadow: new Path2D() };
      for (var i = from; i <= to; i++) {
        var peak = old && i >= old.from && i <= old.to ? old.peaks[i - old.from] : valleyPeak(cfg, layer, i, sy);
        ridge.peaks.push(peak);
        // One fill per ridge keeps overlapping peaks from receiving the shadow twice.
        ridge.shadow.addPath(peak.outline);
      }
      ridges[layer] = ridge;
      return ridge;
    }

    function paintPlane(path, color, alpha) {
      ctx.fillStyle = color;
      ctx.globalAlpha = alpha;
      ctx.fill(path);
    }
    function peaks(left, right, sy, day, warmth, sun) {
      var layers = mountainLayers();
      var base = mtnMix(mtnRGB('#263757'), mtnRGB('#a5d9e9'), day);
      var haze = mtnMix(base, mtnRGB('#ffbe89'), warmth * 0.62);
      var snow = mtnCSS(mtnMix(mtnRGB('#8492b1'), mtnMix(mtnRGB('#fafffc'), mtnRGB('#ffd8ae'), warmth), day));
      for (var j = 2; j <= 3; j++) {
        var cfg = layers[j], step = cfg.step, dx = left * cfg.parallax;
        var from = Math.floor((left - dx) / step) - 1, to = Math.ceil((right - dx) / step) + 1;
        var ridge = valleyRidge(cfg, j, from, to, sy);
        var blue = mtnMix(mtnRGB('#26304d'), mtnRGB(j === 2 ? '#6999b2' : '#355f71'), day);
        var face = mtnCSS(mtnMix(blue, haze, j === 2 ? 0.36 : 0.13));
        var shade = mtnCSS(mtnMix(blue, haze, j === 2 ? 0.11 : 0.03));
        ctx.save();
        ctx.translate(dx, 0);
        for (var i = 0; i < ridge.peaks.length; i++) {
          var peak = ridge.peaks[i];
          paintPlane(peak.outline, shade, 0.86);
          for (var sign = -1; sign <= 1; sign += 2) {
            var side = peak.flanks[sign < 0 ? 0 : 1];
            var sunlit = 0.5 + sign * sun * 0.5;
            paintPlane(side.face, face, 0.24 + 0.67 * sunlit);
            paintPlane(side.shade, shade, 0.16 + 0.3 * sunlit);
            if (side.snow) paintPlane(side.snow, snow, 0.46 + 0.5 * sunlit);
            if (side.fan) paintPlane(side.fan, face, 0.35);
          }
        }
        if (weatherSunShade) {
          weatherShadePaint(ctx, cfg.parallax, dx, 0);
          ctx.fill(ridge.shadow);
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
        if (x > home - 825 && x < home + 1068) continue;
        var roll = hash(j, 284);
        if (roll < 0.44) continue;
        var ht = 74 + hash(j, 490) * 89;
        plant(x, ht, hash(j, 81) > 0.81 ? 2 : hash(j, 35) > 0.64 ? 1 : 0, j % 2 === 0);
        if (roll > 0.66) plant(x + 27, ht * 0.69, hash(j, 38) > 0.37 ? 1 : 3, false);
        if (roll > 0.82) plant(x - 24, ht * 0.5, 0, true);
      }
      plant(home - 810, 146, 0, false);
      plant(home - 781, 78, 2, true);
      plant(home - 475, 97, 0, false);
      plant(home - 303, 97, 1, true);
      plant(home - 258, 158, 0, true);
      plant(home - 219, 91, 2, false);
      plant(home - 73, 113, 0, false);
      plant(home - 102, 76, 2, false);
      plant(home + 67, 85, 1, true);
      plant(home + 201, 113, 0, true);
      plant(home + 224, 84, 2, false);
      plant(home + 427, 98, 0, false);
      plant(home + 454, 136, 1, true);
      plant(home + 545, 114, 0, false);
      plant(home + 593, 64, 2, true);
      plant(home + 845, 121, 0, true);
      plant(home + 1030, 121, 0, false);
      // The cut bank dips below the brush, exposing distant scenery in
      // excavations. Back the roots with earth until the bank takes over.
      ctx.fillStyle = mtnCSS(mtnMix(mtnRGB(BG.surfaceBankNight), mtnRGB(BG.surfaceBankLight), day * 0.58));
      ctx.fillRect(left - 1, sy - 0.5, right - left + 2, SURFACE_BANK_EDGE_DEPTH + 1);
      for (j = Math.floor((left - 70) / 71); j <= Math.ceil((right + 70) / 71); j++) {
        x = j * 71;
        var k = j & 3;
        // A narrow planting bed below the deck. The strip behind the player
        // creates separation from distant moving layers when the rig is parked.
        var bed = (x >= home - 800 && x < home - 320) || (x >= home - 164 && x <= home + 925);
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
      var home = stationCenterCol() * TILE + TILE / 2;
      var pad = pumpPadRect();
      if (right < home - 175 || left > home + 970) return;
      creekVillage.street(home, pad.x, sy);
      // The last run of street lights stops at the shop.
      stringLights(home + 45, sy - SHOP_HEIGHT + 2, home + 150, sy - 72, 17, night, 25);
      stringLights(home + 150, sy - 72, pad.x - 38, sy - PUMP_CANOPY + 2, 18, night, 26);
      if (typeof banyaX !== 'undefined' && bathsOpenForTrade() && banyaX > pad.x && banyaX < pad.x + 390)
        stringLights(pad.x + 100, sy - PUMP_CANOPY + 2, banyaX + 2, sy - 119, 30, night, 28);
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
      if (weatherSunShade) {
        weatherShadePaint(ctx, 0.74, center, sy);
        polygon(ctx, ctx.fillStyle, base);
      }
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
        // Match the filtered edge and the optional crisp inspection view.
        g.imageSmoothingEnabled = !!lightTune.soft;
        for (var pass = 0; pass < 2; pass++) g.drawImage(lightFogCanvas, 0, c.r * TILE - y0, c.w * TILE, c.h * TILE);
        g.globalCompositeOperation = 'source-over';
        g.imageSmoothingEnabled = true;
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
    var millSpeed = 0.44, drawer = 0;
    var gravel = ['#9c5940', '#6d4c3a', '#b07e54', '#6a6262', '#cea778'];
    var finds = ['#ffca34', '#f78943', '#a2ecff', '#4de8c3', '#ff91f9'];

    function flumeLoad(bed) {
      // Map the actual grains in the cutaway onto the open box. Recoveries
      // disappear here at the same instant that they land in the player's pan.
      for (var i = 0; i < bed.rocks.length; i++) {
        var g = bed.rocks[i];
        if (g.x < 95 || g.x > 975 || (g.item < 0 && g.r < 4.6)) continue;
        var px = (g.x - 95) * SLUICE_RUN / 880;
        var py = 10 - Math.min(13, Math.max(0, washFloor(g.x) - g.y) * 0.32);
        var heavy = g.item >= 0 && g.crust <= 0;
        var radius = heavy ? (g.item >= 3 ? 2.5 : 1.95) : g.r * 0.25;
        if (heavy) dot(ctx, '#211e24', px, py, radius + 0.7);
        dot(ctx, heavy ? finds[g.item] : gravel[g.tint], px, py, radius);
        if (heavy) dot(ctx, '#fff0ad', px - 0.5, py - 0.7, 0.7);
      }
    }

    function runWater(bed, t, night) {
      var run = SLUICE_RUN, grade = sluiceGrade();
      ctx.save();
      ctx.translate(SLUICE_HEAD, sluiceLip(SLUICE_HEAD));
      ctx.transform(1, grade, 0, 1, 0, 0);
      // Eight raised riffles in the bed. Their spacing and height follow
      // the traps in the cutaway. Slow water is trapped behind each bar.
      var lift = bed ? 1.8 + bed.lift * 5 : 4;
      var bar = run * 100 / 880;
      ctx.fillStyle = night > 0.5 ? '#26434b' : '#3d6b6c';
      ctx.fillRect(0, 3, run, 7);
      for (var r = 1; r <= 8; r++) {
        var at = r * bar;
        // Coarse gravel settles in uneven pockets on the upstream side.
        for (var g = 0; g < 6; g++) {
          var stoneX = at - 3.5 - hash(g + r * 6, 41) * 10;
          var stoneY = 7.8 + hash(g + r * 6, 85) * 1.7;
          var size = 0.6 + hash(g + r * 6, 38) * 1.25;
          dot(ctx, '#362e29', stoneX, stoneY, size + 0.5);
          dot(ctx, gravel[(g + r) % 5], stoneX, stoneY - 0.25, size);
        }
        polygon(ctx, '#253335', [at - 5, 2, at, 2, at + 3, 10, at, 10]);
        stroke(ctx, '#a99777', 1.45, [at - 4, 2, at, 10]);
      }
      // Sample the depth of the 88 water cells rather than moving a
      // solid stripe under the ore. Even the idle trickle breaks on wood.
      ctx.beginPath(); ctx.moveTo(0, 10);
      for (var i = 0; i <= 88; i++) {
        var depth = bed ? Math.max(4, Math.min(10, bed.h[Math.min(i,87)] * 0.30)) : 4;
        var u = i * run / 88;
        ctx.lineTo(u, 10 - depth + Math.sin(u * 0.3 - t * 5.1) * 0.7);
      }
      ctx.lineTo(run, 10); ctx.closePath();
      ctx.fillStyle = night > 0.5 ? '#33768aa8' : '#61abb6a3'; ctx.fill();
      if (bed) flumeLoad(bed);
      // Short streaks converge into a little standing wave at each riffle.
      var lit = night > 0.5 ? '#a1c4c3' : '#e2f6e7';
      for (var j = 0; j < (bed ? 36 : 16); j++) {
        var x = (t * (33 + hash(j, 31) * 28) + hash(j, 54) * run) % run;
        var y = 9 - hash(j, 37) * (bed ? 6 : 3.5);
        stroke(ctx, j % 3 ? '#8bc8ca' : lit, 0.9, [x, y, Math.min(x + 2 + hash(j, 33) * 6, run), y - 0.55]);
      }
      for (var z = 1; z <= 8; z++) {
        var px = bar * z;
        var rise = bed ? Math.min(5, bed.h[z * 10] * 0.13) : 0;
        var crest = 10 - lift - rise + Math.sin(t * (4 + hash(z, 17) * 5) + z) * 0.95;
        var churn = 0.5 + 0.5 * Math.sin(t * 4.3 + z * 7.34);
        stroke(ctx, lit, 0.7 + churn * 0.55, [px - 2 - churn * 5, crest + 1, px - 2, crest, px + 1, crest + 1.7]);
        dot(ctx, lit, px + 3 + churn * 4, crest + 2, 0.5 + churn * 0.44);
        if (bed) {
          var s = (t * 1.9 + z * 0.61) % 1;
          dot(ctx, lit, px - 2 + s * 8, crest - 10 * s * (1 - s), 0.85);
        }
      }
      // Small inlaid glass studs in the iron straps mark found hollows.
      for (var h = 0; h < hollowsSites.length; h++) {
        var site = hollowsSites[h], stud = 5.5 + h * 49;
        dot(ctx, '#201e20', stud, 14, 2.3);
        dot(ctx, site.found ? site.pal[2] : '#887e6a', stud, 14, 1.4);
        if (site.found) halo(stud, 14, 10, 0.53);
      }
      ctx.restore();
    }

    // The parked wheel belongs to the building sprite and its shadows.
    // Only the running mill redraws the wheel over the moving bypass.
    function drawWheel(g, angle) {
      if (!wheel) wheel = sheet(96, 96, 3, paintWheel);
      g.save(); g.translate(30, -32); g.rotate(angle);
      g.drawImage(wheel, -32, -32, 64, 64);
      g.restore();
    }
    function mill(x, sy, t, night) {
      ctx.save(); ctx.translate(x, sy);
      var batch = paydirt && paydirt.pending;
      var bed = batch && batch.status === 'washing' ? washBed : null;
      var ready = batch && batch.status === 'ready';
      var width = bed ? 4 + bed.flow * 5 : 3;
      var water = night > 0.5 ? '#497081' : '#659fa8';
      // The bypass turns a small wheel set under the screen.
      polygon(ctx, water, [36, -72, 36 + width, -72, 40 + width, -51, 37, -55]);
      for (var i = 0; i < 9; i++) {
        var k = (t * (0.95 + hash(i, 53)) + i * 0.18) % 1;
        var dx = 36 + width * hash(i, 91);
        stroke(ctx, '#cae4dd', 0.85, [dx + 2 * k, -71 + k * 13, dx + 2 * k + 0.5, -67 + k * 13]);
      }
      drawWheel(ctx, millTime);
      for (var d = 0; d < (bed ? 25 : 9); d++) {
        var n = (t * (0.52 + hash(d, 12) * 0.8) + hash(d, 28)) % 1;
        var off = hash(d, 74);
        var sx = 42 + off * 5 + n * (10 + off * 9);
        var ay = -55 - (9 + 7 * off) * n + (56 + off * 7) * n * n;
        dot(ctx, d % 2 ? '#bbe7e9' : '#719eac', sx, ay, 0.4 + off * 0.53);
      }
      var charge = bed && bed.queue.length ? 1 - bed.issued / bed.queue.length : paydirtStored() ? 0.44 : 0;
      if (charge > 0) {
        for (var p = 0; p < 24; p++) {
          var xg = 68 + (p * 11) % 40, radius = 1.1 + hash(p, 8) * 1.76;
          var yg = -100 + (xg - 60) * 0.17 - radius - charge * (1 - Math.abs(xg - 88) / 21) * (p % 5 + 1) * 2.1;
          polygon(ctx, '#352b28', [xg-radius-1,yg, xg-1,yg-radius-1, xg+radius,yg-radius, xg+radius+1,yg+radius, xg-radius,yg+radius+0.5]);
          dot(ctx, gravel[p % 5], xg, yg, radius);
          dot(ctx, '#c59e72', xg - radius * 0.34, yg - radius * 0.55, radius * 0.34);
        }
      }
      runWater(bed, t, night);
      // A free fall into the settling box, with foam breaking at the lip.
      var lip = SLUICE_HEAD + SLUICE_RUN, y = sluiceLip(lip);
      polygon(ctx, water, [lip, y + 3, lip + 7, y + 4, lip + 15, -30, lip + 2, -30, lip, y + 8]);
      stroke(ctx, '#b1d9d4', 1.4, [lip - 3, y + 4, lip + 4, y + 5, lip + 9, -31]);
      for (var b = 0; b < 8; b++) {
        var f = (t * (1.4 + hash(b, 7)) + b * 0.28) % 1;
        dot(ctx, '#cce5db', lip + 4 + f * 15, -31 - 10 * f * (1 - f), 0.8 + hash(b, 2) * 0.68);
      }
      // The gauge follows the water available to the mine standpipe.
      var level = p3 ? Math.min(1, p3.cistern / p3Capacity()) : 0;
      ctx.fillStyle = '#24232b'; ctx.fillRect(343, -21, 40, 11);
      ctx.fillStyle = '#31596a'; ctx.fillRect(345, -19, 36, 7);
      ctx.fillStyle = '#75c6cb'; ctx.fillRect(345, -19, 36 * level, 7);
      ctx.fillStyle = '#dcc49e';
      for (var mark = 0; mark <= 8; mark++) ctx.fillRect(345 + 4.4 * mark, -20, 0.8, mark % 2 ? 2 : 4);
      // A hooded lamp burns amber once the pan is ready for collection.
      ctx.fillStyle = '#241f25'; ctx.fillRect(383, -48, 10, 12);
      ctx.fillStyle = ready ? '#ffce66' : bed ? '#92c2ad' : '#614232'; ctx.fillRect(385, -46, 6, 8);
      polygon(ctx, '#332931', [380,-46,385,-51,391,-51,396,-46]);
      stroke(ctx, '#ab8662', 1.3, [382,-46,394,-46]);
      if (bed || ready) halo(388, -42, ready ? 28 : 14, ready ? 0.84 : 0.31);
      if (drawer > 0) {
        ctx.save(); ctx.translate(391, -29);
        ctx.beginPath(); ctx.rect(0, -6, 26, 20); ctx.clip();
        ctx.translate(-23 * (1 - drawer * drawer * (3 - 2 * drawer)), 0);
        polygon(ctx, '#291f24', [-2,0,22,0,18,12,-1,12]);
        polygon(ctx, '#a55a39', [0,2,20,2,17,9,0,9]);
        ctx.fillStyle = '#fad38a'; ctx.fillRect(-1, 1, 22, 2);
        ctx.fillStyle = '#4b2d30'; ctx.fillRect(5, 5, 9, 2);
        if (ready) {
          var shown = 0;
          for (var grade = batch.pan.length - 1; grade >= 0 && shown < 6; grade--) {
            for (var q = 0; q < batch.pan[grade] && shown < 6; q++, shown++) {
              dot(ctx, '#452931', 17 - 3 * shown, -1, 2.8);
              dot(ctx, finds[grade], 17 - 3 * shown, -1, 1.8);
              dot(ctx, '#fff4bc', 16.5 - 3 * shown, -2, 0.7);
            }
          }
        }
        ctx.restore();
      }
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
        if (bathsOpenForTrade() && banyaX > 0) {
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
      var running = millOpenForTrade();
      if (!gamePaused && running) {
        var rate = washing && washBed ? 0.74 + Math.min(2.35, washBed.q[88] / 8400) : 0.44;
        if (p3Gate) rate += 0.54;
        millSpeed += (rate - millSpeed) * (1 - Math.exp(-dt * 3.1));
        millTime += dt * millSpeed;
        var target = batch && batch.status === 'ready' ? 1 : 0;
        drawer += Math.max(-dt * 3.8, Math.min(dt * 3.8, target - drawer));
      }
      var x = sluiceAnchorX(),
        day = mtnLight ? Math.max(0, Math.min(1, mtnLight.day)) : 1;
      ctx.save();
      ctx.lineJoin = 'round';
      if (running && x > left - 420 && x < right + 16) mill(x, sy, millTime * 2.2, 1 - day);
      lights(left, right, sy, 1 - day);
      ctx.restore();
    }

    return { background: background, soil: soilOverlay, front: foreground, drawWheel: drawWheel };
  })();
  function drawValley(l, r, y) {
    valleyArt.background(l, r, y);
  }
  function drawValleySoil(l, r, y) {
    valleyArt.soil(l, r, y);
  }
  function drawValleyFront(l, r, y) {
    valleyArt.front(l, r, y);
  }
