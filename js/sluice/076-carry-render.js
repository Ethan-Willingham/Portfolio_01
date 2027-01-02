  // Cold iron stays in the normal metal renderer. The seams below use the
  // same pair indices as the rigid body, including the ones in a placement
  // preview. Never fill a convex hull over an open mouth or a drilled hole.
  var carryPrints = new WeakMap();
  function carryArtStroke(path, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke(path);
  }

  function carryDrawUnder() {
    if (bathMode || lunarActive || (!carryBodies.length && !carryHover)) return;
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    var h = carryHover;
    if (h && !h.rack && !carryGrip && !carryGhost) {
      // A narrow brass edge identifies the connected piece, even when two
      // cool castings or a few drops of scrap lie next to each other.
      var rim = new Path2D();
      for (var i = 0; i < h.parts.length; i++) {
        var p = h.parts[i];
        rim.moveTo(p.x, p.y); rim.lineTo(p.x + .01, p.y);
      }
      var tint = carryCool(h.parts) ? 'rgba(252,181,85,.73)' : 'rgba(235,86,47,.74)';
      carryArtStroke(rim, tint, 4.2 + 2.2 / worldScale);
    }
    var seams = null;
    for (var k = 0; k < carryBodies.length; k++) {
      var b = carryBodies[k], pad = b.radius + 6;
      if (b.stowed || !b.links.length || b.x + pad < cam.x || b.x - pad > cam.x + screenW ||
          b.y + pad < cam.y || b.y - pad > cam.y + screenH) continue;
      if (!seams) seams = new Path2D();
      for (var j = 0; j < b.links.length; j += 2) {
        var a = b.parts[b.links[j]], z = b.parts[b.links[j + 1]];
        seams.moveTo(a.x, a.y); seams.lineTo(z.x, z.y);
      }
    }
    if (seams) {
      // Tempered blue cheek, warm return, narrow upper-left reflection.
      carryArtStroke(seams, '#171c27', 3.8);
      carryArtStroke(seams, '#3c485b', 3.12);
      ctx.translate(-.43, -.55);
      carryArtStroke(seams, '#758a9c', 1.68);
      ctx.translate(-.16, -.19);
      carryArtStroke(seams, '#c7d6da', .57);
    }
    ctx.restore();
  }

  // Stamp the whole mould once in its own coordinate system. One alpha
  // composite keeps overlapping kernels translucent even in the deep foot.
  function carryPrint(b, valid) {
    var cache = carryPrints.get(b), xy = b.local, links = b.links;
    if (!cache || cache.xy !== xy || cache.links !== links ||
        cache.len !== xy.length || cache.welds !== links.length) {
      var path = new Path2D(), left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
      for (var i = 0; i < xy.length; i += 2) {
        var x = xy[i], y = xy[i + 1];
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
        path.moveTo(x, y); path.lineTo(x + .01, y);
      }
      for (var j = 0; j < links.length; j += 2) {
        var a = links[j] * 2, z = links[j + 1] * 2;
        path.moveTo(xy[a], xy[a + 1]); path.lineTo(xy[z], xy[z + 1]);
      }
      var w = Math.ceil(right - left) + 10, h = Math.ceil(bottom - top) + 10;
      cache = {path:path, xy:xy, links:links, len:xy.length, welds:links.length,
        left:left - 5, top:top - 5, w:w, h:h, scale:Math.min(2.5, 1600 / Math.max(w, h))};
      carryPrints.set(b, cache);
    }
    var key = valid ? 'clear' : 'blocked';
    if (!cache[key]) {
      var cv = cache[key] = document.createElement('canvas'), s = cache.scale;
      cv.width = Math.ceil(cache.w * s); cv.height = Math.ceil(cache.h * s);
      var g = cv.getContext('2d');
      g.setTransform(s, 0, 0, s, -cache.left * s, -cache.top * s);
      g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = valid ? '#09282b' : '#3b171c'; g.lineWidth = 5.7; g.stroke(cache.path);
      g.strokeStyle = valid ? '#9ffff0' : '#ffd1ab'; g.lineWidth = 4.92; g.stroke(cache.path);
      g.strokeStyle = valid ? '#36d89f' : '#ff5f44'; g.lineWidth = 3.86; g.stroke(cache.path);
      // Hatching leaves a second cue when green and red are hard to tell apart.
      if (!valid) {
        g.globalCompositeOperation = 'source-atop';
        g.fillStyle = '#952932';
        g.beginPath();
        for (var u = cache.left - cache.h; u < cache.left + cache.w; u += 7) {
          g.moveTo(u, cache.top + cache.h); g.lineTo(u + cache.h, cache.top);
          g.lineTo(u + cache.h + 2.45, cache.top); g.lineTo(u + 2.45, cache.top + cache.h);
        }
        g.fill();
      }
      g.globalCompositeOperation = 'destination-out';
      g.strokeStyle = 'rgba(0,0,0,.59)'; g.lineWidth = 3.86; g.stroke(cache.path);
    }
    return cache;
  }

  function carryDrawPreview(ghost) {
    if (!ghost.body.local.length) return;
    var print = carryPrint(ghost.body, ghost.valid), cv = ghost.valid ? print.clear : print.blocked;
    ctx.save();
    ctx.translate(ghost.x, ghost.y); ctx.rotate(ghost.angle);
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = .9;
    ctx.drawImage(cv, print.left, print.top, cv.width / print.scale, cv.height / print.scale);
    ctx.restore();
  }

  // The claw rests on the picked grain, not at the centre of the casting.
  // Its arms pivot at the brass pin. The two feet open away from each other
  // on hover and seat under the pick point when the line takes the weight.
  function carryDrawClaw(closed) {
    var spread = closed ? 0 : 2.4, ink = '#281a15';
    var arms = new Path2D();
    for (var side = -1; side <= 1; side += 2) {
      arms.moveTo(-side * 2.7, -8.3);
      arms.lineTo(0, -5.7);
      arms.quadraticCurveTo(side * (6.45 + spread), -3.5, side * (4.3 + spread), .45);
      arms.lineTo(side * (2.45 + spread), 1.1);
    }
    carryArtStroke(arms, ink, 3.16);
    carryArtStroke(arms, '#a9612e', 1.96);
    ctx.save(); ctx.translate(-.24, -.31);
    carryArtStroke(arms, '#ffce77', .92);
    ctx.restore();
    ctx.fillStyle = ink; ctx.beginPath(); ctx.arc(0, -5.7, 2.02, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d99044'; ctx.beginPath(); ctx.arc(0, -5.7, 1.34, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff0b3'; ctx.fillRect(-.94, -6.68, 1.17, .96);
    ctx.fillStyle = '#64412e'; ctx.fillRect(.03, -5.6, .82, .67);
  }

  function carryDrawGrip(grip) {
    var b = grip.body, co = Math.cos(b.angle), si = Math.sin(b.angle);
    var x = b.x + co * grip.lx - si * grip.ly;
    var y = b.y + si * grip.lx + co * grip.ly;
    var dx = grip.wx - x, dy = grip.wy - y, length = Math.hypot(dx, dy);
    var size = Math.max(1, 1.63 / worldScale);
    var turn = length > 2 ? Math.atan2(dx, -dy) : b.angle;
    ctx.save();
    ctx.translate(x, y); ctx.rotate(turn);
    var head = Math.min(size, Math.max(.62 * size, length / 13));
    var base = head * 8.1;
    if (length > base + 1) {
      // Load takes up the slack. Project gravity into the axis across the
      // cable, so a vertical pull stays straight and a side pull sags.
      var sag = Math.sin(turn) * Math.min(3.6, (length - base) * .11) / (1 + b.cargoCount * .001);
      var line = new Path2D();
      line.moveTo(0, -length); line.quadraticCurveTo(sag, -(length + base) * .5, 0, -base);
      carryArtStroke(line, '#191820', 2.35 * size);
      carryArtStroke(line, '#879198', 1.22 * size);
      ctx.setLineDash([1.23 * size, 1.56 * size]);
      carryArtStroke(line, '#e0e2d1', .76 * size); ctx.setLineDash([]);
    }
    ctx.save(); ctx.scale(head, head);
    var bridle = new Path2D();
    bridle.moveTo(-2.75, -8.1); bridle.lineTo(0, -10); bridle.lineTo(2.75, -8.1);
    carryArtStroke(bridle, '#21191d', 2.13); carryArtStroke(bridle, '#d8bc89', 1);
    carryDrawClaw(true);
    ctx.restore();
    // The centre of the grip follows the pointer. Hide the crossbar only
    // while it folds all the way down against the tong pivot.
    if (length >= 7 * size) {
      ctx.translate(0, -length); ctx.scale(size, size);
      ctx.fillStyle = '#19171b'; ctx.fillRect(-2, -.32, 4, 3.88);
      ctx.fillStyle = '#b97534'; ctx.fillRect(-1.3, -.32, 2.6, 3.17);
      var bar = new Path2D(); bar.moveTo(-5.7, 0); bar.lineTo(5.7, 0);
      carryArtStroke(bar, '#17181c', 4.7); carryArtStroke(bar, '#9a4a27', 3.2);
      ctx.translate(0, -.75); carryArtStroke(bar, '#ef994a', 1.45);
      ctx.fillStyle = '#ffe2a1';
      for (var pin = -4.6; pin < 5; pin += 4.6) ctx.fillRect(pin - .6, -.87, 1.2, 2.88);
    }
    ctx.restore();
  }

  function carryDrawRack() {
    var x = player.x + PLAYER_W * .5 - player.dir * 10, y = player.y + 13;
    var hover = carryHover && carryHover.rack;
    ctx.save(); ctx.translate(x, y);
    var ink = '#121921';
    var handle = new Path2D();
    handle.moveTo(-3.4, -4); handle.lineTo(-2.7, -7.34); handle.lineTo(2.7, -7.34); handle.lineTo(3.4, -4);
    carryArtStroke(handle, ink, 3.06);
    carryArtStroke(handle, hover ? '#fff2af' : '#e5ab58', 1.53);
    ctx.fillStyle = ink; ctx.fillRect(-7.9, -5.4, 15.8, 11.8);
    for (var i = 0; i < 3; i++) {
      var row = -4.49 + i * 3.45;
      var flip = i === 1 ? -1 : 1;
      // Three folded steel leaves, alternating the exposed return.
      ctx.fillStyle = '#546773'; ctx.fillRect(-7.14, row, 14.28, 2.82);
      ctx.fillStyle = '#b5ced3'; ctx.fillRect(-6.76, row, 13.04, .79);
      ctx.fillStyle = '#26323e'; ctx.fillRect(-6.8, row + 1.71, 13.67, .89);
      ctx.fillStyle = '#8698a4'; ctx.fillRect(flip * 6.5 - .53, row + .37, 1.06, 2.14);
    }
    for (var side = -1; side <= 1; side += 2) {
      var strap = side * 3.95;
      ctx.fillStyle = '#34211d'; ctx.fillRect(strap - 1.39, -5.35, 2.78, 11.42);
      ctx.fillStyle = '#a9562d'; ctx.fillRect(strap - .82, -4.97, 1.64, 10.46);
      ctx.fillStyle = '#f6b861'; ctx.fillRect(strap - .86, -4.84, .64, 8.9);
      ctx.fillStyle = ink; ctx.fillRect(strap - 1.87, -1.17, 3.74, 3.72);
      ctx.fillStyle = '#fbd78b'; ctx.fillRect(strap - 1.43, -.84, 2.86, 2.61);
      ctx.fillStyle = '#8d4d27'; ctx.fillRect(strap - .67, .05, 1.34, 1.16);
    }
    if (carryRack.cargoCount > 0) {
      var contents = carryFluidCounts(carryRack), main = 0;
      for (var k = 1; k < liquidCatalog.length; k++) {
        if ((contents[k] || 0) > (contents[main] || 0)) main = k;
      }
      ctx.fillStyle = ink; ctx.fillRect(-2.15, -1.42, 4.3, 3.86);
      ctx.fillStyle = liquidCatalog[main].color; ctx.fillRect(-1.55, -.86, 3.1, 2.68);
      ctx.fillStyle = '#f4ffe9'; ctx.fillRect(-1.24, -.71, 1.57, .69);
    }
    if (!carryGhost) {
      // Small brass lifting chevron above the loop. It opens into the jaws
      // only when the pointer is actually over the package.
      if (hover) { ctx.translate(0, -7); carryDrawClaw(false); }
      else {
        var mark = new Path2D();
        mark.moveTo(-2.29, -10.1); mark.lineTo(0, -11.99); mark.lineTo(2.29, -10.1);
        carryArtStroke(mark, ink, 2.59); carryArtStroke(mark, '#ffda8d', 1.34);
      }
    }
    ctx.restore();
  }

  function carryDrawOver() {
    if (bathMode || lunarActive || deathSceneCapture || gameOver ||
        (!carryGrip && !carryGhost && !carryRack && !carryHover)) return;
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    if (carryGhost) carryDrawPreview(carryGhost);
    if (carryRack) carryDrawRack();
    if (carryGrip) carryDrawGrip(carryGrip);
    else if (carryHover && !carryHover.rack && !carryGhost) {
      ctx.translate(carryHover.x, carryHover.y);
      var size = Math.max(1, 1.66 / worldScale);
      ctx.scale(size, size);
      if (carryCool(carryHover.parts)) carryDrawClaw(false);
      else {
        // A partly solid casting can still be too hot to lift.
        var heat = new Path2D();
        for (var x = -2; x <= 2; x += 4) {
          heat.moveTo(x, -2); heat.bezierCurveTo(x + 4, -5, x - 4, -7, x, -10);
        }
        carryArtStroke(heat, '#522322', 2.84); carryArtStroke(heat, '#ffb373', 1.29);
      }
    }
    ctx.restore();
  }
