  // Wrecks are scenery. They have no inventory, collision with the live
  // miner or link to its equipment. Tool 0 is the Scoop. Parts use their
  // bottom centre as the contact point, in world pixels.
  var minerWrecks = [], wreckRevision = 0;
  var wreckShapes = [
    {offset:0,   half:9, height:18}, // cracked cab
    {offset:-21, half:8, height:7},  // tracks
    {offset:22,  half:7, height:9},  // drill or Scoop
    {offset:-36, half:4, height:4}   // snapped exhaust
  ];

  // Once dislodged, a piece is a short-lived effect. The remaining parts
  // keep their original locations even if digging has widened the chamber.
  function saveMinerWrecks() {
    var saved = [];
    minerWrecks.forEach(function (w) {
      var at = [];
      w.parts.forEach(function (p) { if (!p.age) at[p.id] = p.x; });
      if (at.length) saved.push({x:w.x, y:w.y, dir:w.dir, hull:w.hull, tool:w.tool, at:at});
    });
    return saved;
  }

  function restoreMinerWrecks(saved) {
    minerWrecks.length = 0;
    if (!Array.isArray(saved)) return;
    saved.forEach(function (w) {
      if (!w || !Number.isFinite(w.x) || !Number.isFinite(w.y) ||
          w.x < 0 || w.x >= WORLD_COLS * TILE ||
          w.y < -LUNAR_CROSSING * TILE || w.y > TOTAL_ROWS * TILE) return;
      scatterMinerWreck({x:w.x, y:w.y, dir:w.dir === -1 ? -1 : 1,
        hull:Number.isInteger(w.hull) && hullFinishes[w.hull] ? w.hull : 1,
        tool:w.tool === 0 ? 0 : drillArtTier(Number.isInteger(w.tool) ? w.tool : 1)}, w.at);
    });
  }

  function minerWreckFloor(x, feet, limit, half) {
    if (feet < DECK_ROW * TILE) {
      var px = x - PLAYER_W / 2, deck = sluiceDeckUnder(px);
      if (deck && deck.y >= feet && deck.y <= limit) return deck.y;
      var cap = chimneyCapTopY();
      if (playerOverChimneyCap(px) && cap >= feet && cap <= limit) return cap;
    }
    var first = Math.max(SKY_ROWS, Math.ceil(feet / TILE));
    for (var r = first; r <= TOTAL_ROWS && r * TILE <= limit; r++) {
      if (deathFragmentSolid(x - half, r * TILE) || deathFragmentSolid(x + half, r * TILE)) return r * TILE;
    }
    return Infinity;
  }

  // Scatter new wrecks and older single-sprite saves along the ledge.
  // In a narrow shaft the loose parts stay close to the cab.
  function scatterMinerWreck(w, at) {
    w.parts = [];
    for (var id = 0; id < wreckShapes.length; id++) {
      var shape = wreckShapes[id], x = w.x;
      if (Array.isArray(at)) {
        x = at[id];
        if (!Number.isFinite(x) || Math.abs(x - w.x) > 40 || x < 0 || x >= WORLD_COLS * TILE) continue;
      } else if (id) {
        var step = Math.sign(shape.offset) * w.dir;
        var spread = Math.abs(shape.offset) + Math.round(2 * Math.sin(w.x + w.y + id * 5));
        for (var i = 0; i < spread; i++) {
          var edge = x + step * (shape.half + 1);
          if (deathFragmentSolid(edge, w.y - 1) || minerWreckFloor(x + step, w.y, w.y, 0) !== w.y) break;
          x += step;
        }
      }
      w.parts.push({id:id, x:x, y:w.y, vx:0, vy:0, angle:0, age:0, fade:0, wet:false, grounded:true,
        n:0, flowX:0, flowY:0});
    }
    if (w.parts.length) minerWrecks.push(w);
    return w;
  }

  function leaveMinerWreck() {
    var x = player.x + PLAYER_W / 2;
    var y = minerWreckFloor(x, player.y + PLAYER_H - 2, TOTAL_ROWS * TILE, PLAYER_W / 2 - PLAYER_FOOT_OFFSETS[0]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    wreckRevision++;
    return scatterMinerWreck({x:x, y:y, dir:player.dir < 0 ? -1 : 1,
      hull:upgrades.hullLevel, tool:siphonMounted() ? 0 : drillArtTier(upgrades.drillLevel)});
  }

  // Sample the existing particle mirror in one pass for all nearby pieces.
  // The wreck never pushes on the water or requests a GPU readback.
  var wreckNearby = [], wreckSampleT = 0;
  function sampleWreckWater(parts) {
    var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], s = wreckShapes[p.id];
      p.n = p.flowX = p.flowY = 0;
      left = Math.min(left, p.x - s.half); right = Math.max(right, p.x + s.half);
      top = Math.min(top, p.y - s.height); bottom = Math.max(bottom, p.y);
    }
    for (var k = 0; k < liquidCount; k++) {
      var y = liquidY[k];
      if (y < top || y > bottom) continue;
      var x = liquidX[k];
      if (x < left || x > right || liquidType[k] !== 0 || liquidFrozen[k]) continue;
      var vx = liquidVX[k], vy = liquidVY[k];
      if (!Number.isFinite(x + y + vx + vy)) continue;
      for (i = 0; i < parts.length; i++) {
        p = parts[i]; s = wreckShapes[p.id];
        if (Math.abs(x - p.x) > s.half || y > p.y || y < p.y - s.height) continue;
        p.n++; p.flowX += vx; p.flowY += vy;
      }
    }
    var spacing = LIQUID_CELL * LIQUID_PDELTA;
    for (i = 0; i < parts.length; i++) {
      p = parts[i]; s = wreckShapes[p.id];
      // Require a body of water at the part, not isolated spray.
      if (p.n < 4 || p.n * spacing * spacing < 0.15 * 2 * s.half * s.height) { p.n = 0; continue; }
      var scale = LIQUID_TIMESCALE / p.n;
      p.flowX = Math.max(-260, Math.min(260, p.flowX * scale));
      p.flowY = Math.max(-260, Math.min(260, p.flowY * scale));
    }
  }

  function tickWreckPart(p, dt) {
    var s = wreckShapes[p.id], half = s.half * 0.65;
    if (!p.age) {
      if (!p.n && minerWreckFloor(p.x, p.y, p.y, half) === p.y) return;
      wreckRevision++;
    }
    if (p.n && !p.wet) { p.wet = true; p.age = 0; }
    p.age += dt;
    if (p.n) {
      // Drag towards the local current. Small hollow parts lift first.
      var drag = 1 - Math.exp(-dt * (p.id ? 10 : 6));
      p.vx += (p.flowX - p.vx) * drag;
      p.vy += (p.flowY - 15 - 5 * p.id - p.vy) * drag;
    } else {
      p.vy = Math.min(480, p.vy + GRAVITY * dt);
    }
    var x = p.x + p.vx * dt, edge = x + Math.sign(p.vx) * half;
    if (p.vx && (deathFragmentSolid(edge, p.y - 1) || deathFragmentSolid(edge, p.y - s.height))) p.vx = 0;
    else p.x = x;
    var next = p.y + p.vy * dt, floor = minerWreckFloor(p.x, p.y, next, half);
    p.grounded = next >= floor;
    if (p.vy < 0 && (deathFragmentSolid(p.x - half, next - s.height) ||
        deathFragmentSolid(p.x + half, next - s.height))) p.vy = 0;
    else if (p.grounded) {
      p.y = floor; p.vy = 0;
      if (!p.n) p.vx = 0;
    } else p.y = next;
    if (p.grounded) p.angle *= Math.exp(-dt * 14);
    else if (!combatReduceMotion && (p.vx || p.vy)) {
      p.angle += dt * (p.vx / 42 + (p.id % 2 ? 1 : -1) * (p.id ? 2.6 : 1.15));
    }
    // Keep the fall readable before fading. Long drops and currents also
    // finish once the pieces have passed out of sight.
    if (p.wet ? p.age > 1.15 : p.grounded || p.age > 0.75) p.fade += dt / 0.72;
  }

  function tickMinerWrecks(dt) {
    if (!(dt > 0)) return;
    wreckNearby.length = 0;
    for (var i = 0; i < minerWrecks.length; i++) {
      var parts = minerWrecks[i].parts;
      for (var j = 0; j < parts.length; j++) {
        var p = parts[j];
        if (p.x >= cam.x - TILE && p.x <= cam.x + screenW + TILE &&
            p.y >= cam.y - TILE && p.y <= cam.y + screenH + TILE) wreckNearby.push(p);
        else p.n = 0;
      }
    }
    wreckSampleT -= dt;
    if (wreckNearby.length && wreckSampleT <= 0) {
      sampleWreckWater(wreckNearby);
      wreckSampleT = 1 / 30;
    }
    for (i = minerWrecks.length - 1; i >= 0; i--) {
      parts = minerWrecks[i].parts;
      for (j = parts.length - 1; j >= 0; j--) {
        p = parts[j];
        tickWreckPart(p, dt);
        if (p.fade >= 1) parts.splice(j, 1);
      }
      if (!parts.length) minerWrecks.splice(i, 1);
    }
  }

  function drawWreckCab(g, finish, tool) {
    var sag = {shift:-2.4, dip:3.3, pitch:0.47, guardSlide:0};
    g.save();
    g.scale(RIG_BODY_SCALE, RIG_BODY_SCALE);
    g.translate(-11, -26);
    drawPlayerRigBody(g, 0, 0, sag, null, 1, {power:0, aim:0}, finish, tool);
    g.translate(11 + sag.shift, 18 + sag.dip);
    g.rotate(sag.pitch);
    g.translate(-11, -18);
    // Snapped stack, dark glass, broken lamp and a split through the shell.
    g.clearRect(2, -1, 4, 6.5);
    g.fillStyle = '#101414';
    g.fillRect(2.55, 5.5, 2.9, 0.8);
    roundRect(g, 7.72, 6.94, 7.86, 2.67, 1.3, true);
    g.beginPath(); g.arc(6, 16.5, 1, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(RIG_LAMP_X + 0.6, RIG_LAMP_Y, 1.95, 0, Math.PI * 2); g.fill();
    g.beginPath();
    g.moveTo(13.8, 4.6); g.lineTo(12.2, 9.3); g.lineTo(14.5, 12.1);
    g.lineTo(11.6, 13.7); g.lineTo(12, 16); g.lineTo(9, 19.8);
    g.lineTo(10.5, 15.5); g.lineTo(9.4, 13.2); g.lineTo(5.5, 11.9);
    g.lineTo(10.3, 12.2); g.lineTo(11.8, 11.4); g.lineTo(10.1, 9);
    g.lineTo(11.8, 5); g.fill();
    g.strokeStyle = '#aa9270'; g.lineWidth = 0.5;
    g.beginPath(); g.moveTo(13, 9.1); g.lineTo(15.2, 12.2); g.lineTo(12.2, 14); g.stroke();
    g.restore();
  }

  // Reuse the actual paint and installed hardware. Cache stamps by part,
  // with the same keys as the visible parts on a running miner.
  var minerWreckArt = {};
  function minerWreckSprite(id, hull, tool) {
    var key = id === 0 ? 'cab' + hull + ':' + tool : id === 1 ? 'track' + hull :
      id === 2 ? (tool ? 'bit' + tool : 'scoop' + hull) : id;
    if (minerWreckArt[key]) return minerWreckArt[key];
    var stamp = document.createElement('canvas');
    stamp.width = 112; stamp.height = 96;
    var g = stamp.getContext('2d'), finish = hullFinish(hull);
    g.setTransform(4, 0, 0, 4, 56, 96);
    g.save();
    if (id === 0) {
      g.translate(0, 1.3);
      drawWreckCab(g, finish, tool);
    } else if (id === 1) {
      g.rotate(-0.10); g.scale(0.82, 0.88); g.translate(-11, -26);
      drawPlayerTracks(g, shopTracks, 1, ensurePlayerGrads(g, finish));
    } else if (id === 2 && tool) {
      var wheel = drillModel(tool).wheel;
      g.translate(0, wheel ? -7.5 : -5); g.rotate(wheel ? 0.76 : 0.40);
      drawDrillHead(g, tool, 0, 0, 7.5, 0.8);
    } else if (id === 2) {
      g.translate(-2, 0); g.scale(0.72, 0.8);
      drawMountedScoop(g, 6, -6, -1, 0.8, finish, 15);
    } else {
      g.translate(-4, -2.2); g.rotate(0.08);
      g.fillStyle = '#151817'; g.fillRect(-0.5, -1.8, 9, 3.8);
      g.fillStyle = '#59665c'; g.fillRect(0, -1.4, 7.8, 2.4);
      g.fillStyle = '#a5ac93'; g.fillRect(0, -1.4, 7.8, 0.6);
      g.fillStyle = '#29332f'; g.fillRect(5.6, -2.2, 1.8, 4.4);
    }
    g.restore();
    g.globalCompositeOperation = 'source-atop';
    var soot = g.createLinearGradient(0, -wreckShapes[id].height, 0, 0);
    soot.addColorStop(0, 'rgba(52,42,36,0.22)');
    soot.addColorStop(1, 'rgba(27,23,22,0.65)');
    g.fillStyle = soot; g.fillRect(-14, -24, 28, 24);
    minerWreckArt[key] = stamp;
    return stamp;
  }

  function drawWreckPart(w, p, x, y, angle) {
    var s = wreckShapes[p.id];
    ctx.save();
    ctx.globalAlpha *= 1 - p.fade * p.fade * (3 - 2 * p.fade);
    ctx.translate(x, y + 0.6);
    if (p.grounded && !p.wet) {
      ctx.fillStyle = 'rgba(12,8,9,0.45)';
      ctx.beginPath(); ctx.ellipse(0, 0, s.half + 1, 1.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    var lift = p.grounded && p.age ? Math.abs(Math.sin(angle)) * s.half : 0;
    ctx.translate(0, -s.height / 2 - lift); ctx.rotate(angle); ctx.scale(w.dir, 1);
    ctx.drawImage(minerWreckSprite(p.id, w.hull, w.tool), -14, s.height / 2 - 24, 28, 24);
    ctx.restore();
  }

  // The same parts fan out under the rupture and settle into the exact
  // positions used on the next visit. Reduced motion skips the extra arc.
  function drawMinerWreck(w, x, y, age) {
    for (var i = 0; i < w.parts.length; i++) {
      var p = w.parts[i], u = Math.min(1, age / (0.28 + p.id * 0.06));
      var lift = 4 * u * (1 - u) * (p.id ? 5 + p.id : 1.5);
      drawWreckPart(w, p, x + (p.x - w.x) * u, y - lift, (1 - u) * (p.id % 2 ? 1 : -1) * p.id * 0.65);
    }
  }

  function drawMinerWrecks(left, top, right, bottom) {
    for (var i = 0; i < minerWrecks.length; i++) {
      var w = minerWrecks[i];
      if (deathSceneCapture && deathSequence && w === deathSequence.wreck) continue;
      for (var j = 0; j < w.parts.length; j++) {
        var p = w.parts[j];
        if (p.x < left - 20 || p.x > right + 20 || p.y < top - 12 || p.y > bottom + 32) continue;
        drawWreckPart(w, p, p.x, p.y, p.angle);
      }
    }
  }
