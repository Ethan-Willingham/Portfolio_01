  // A wreck is scenery in the mine. It has no inventory, interaction target,
  // terrain tile or link to the replacement rig. Coordinates are track centre
  // and ground contact, in world pixels. Tool 0 is the Scoop.
  var minerWrecks = [];

  function restoreMinerWrecks(saved) {
    minerWrecks.length = 0;
    if (!Array.isArray(saved)) return;
    saved.forEach(function (w) {
      if (!w || !Number.isFinite(w.x) || !Number.isFinite(w.y) ||
          w.x < 0 || w.x >= WORLD_COLS * TILE ||
          w.y < -LUNAR_CROSSING * TILE || w.y > TOTAL_ROWS * TILE) return;
      minerWrecks.push({x:w.x, y:w.y, dir:w.dir === -1 ? -1 : 1, vy:0,
        hull:Number.isInteger(w.hull) && hullFinishes[w.hull] ? w.hull : 1,
        tool:w.tool === 0 ? 0 : drillArtTier(Number.isInteger(w.tool) ? w.tool : 1)});
    });
  }

  // Sweep the track footprint through open air and liquid, stopping at the
  // same rock and one-way ledges as the miner. A blast can remove the floor.
  function minerWreckFloor(x, feet, limit) {
    if (feet < DECK_ROW * TILE) {
      var px = x - PLAYER_W / 2, deck = sluiceDeckUnder(px);
      if (deck && deck.y >= feet && deck.y <= limit) return deck.y;
      var cap = chimneyCapTopY();
      if (playerOverChimneyCap(px) && cap >= feet && cap <= limit) return cap;
    }
    var first = Math.max(SKY_ROWS, Math.ceil(feet / TILE));
    var half = PLAYER_W / 2 - PLAYER_FOOT_OFFSETS[0];
    for (var r = first; r <= TOTAL_ROWS && r * TILE <= limit; r++) {
      if (deathFragmentSolid(x - half, r * TILE) || deathFragmentSolid(x + half, r * TILE)) return r * TILE;
    }
    return Infinity;
  }

  function leaveMinerWreck() {
    // A fatal landing can precede the last render-position update.
    var x = player.x + PLAYER_W / 2;
    var y = minerWreckFloor(x, player.y + PLAYER_H - 2, TOTAL_ROWS * TILE);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    var w = {x:x, y:y, dir:player.dir < 0 ? -1 : 1, vy:0,
      hull:upgrades.hullLevel, tool:siphonMounted() ? 0 : drillArtTier(upgrades.drillLevel)};
    minerWrecks.push(w);
    return w;
  }

  function tickMinerWrecks(dt) {
    for (var i = 0; i < minerWrecks.length; i++) {
      var w = minerWrecks[i];
      if (!w.vy && (w.x < cam.x - TILE || w.x > cam.x + screenW + TILE ||
          w.y < cam.y - TILE || w.y > cam.y + screenH + TILE)) continue;
      var speed = Math.min(480, w.vy + GRAVITY * dt);
      var next = w.y + speed * dt, floor = minerWreckFloor(w.x, w.y, next);
      w.y = Math.min(next, floor);
      w.vy = next >= floor ? 0 : speed;
    }
  }

  // One small stamp per paint and attachment combination. Reuse the actual
  // track and cab art with a collapsed suspension and a sheared-off tool.
  var minerWreckArt = {};
  function minerWreckSprite(hull, tool) {
    var key = hull + ':' + tool;
    if (minerWreckArt[key]) return minerWreckArt[key];
    var stamp = document.createElement('canvas');
    stamp.width = 160; stamp.height = 128;
    var g = stamp.getContext('2d'), finish = hullFinish(hull);
    g.setTransform(4, 0, 0, 4, 80, 128);
    var sag = {shift:-2.4, dip:3.3, pitch:0.47};
    g.save();
    g.scale(RIG_BODY_SCALE, RIG_BODY_SCALE);
    g.translate(-11, -26);
    drawPlayerRigBody(g, 0, 0, sag, shopTracks, 1, {power:0, aim:0}, finish);
    g.translate(11 + sag.shift, 18 + sag.dip);
    g.rotate(sag.pitch);
    g.translate(-11, -18);
    // Snapped stack, dark glass, broken lamp and a split through the shell.
    g.clearRect(2, -1, 4, 6.5);
    g.fillStyle = '#101414';
    g.fillRect(2.55, 5.5, 2.9, 0.8);
    g.fillRect(8, 7.2, 7.3, 2);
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
    // The severed head lies across the front of the tracks, inside one shaft.
    if (tool) {
      g.save(); g.translate(8, -4.3); g.rotate(0.76);
      drawDrillHead(g, tool, 0, 0, 7.5, 0.8);
      g.restore();
    } else {
      drawMountedScoop(g, 6, -6, -1, 0.8, finish, 15);
    }
    g.globalCompositeOperation = 'source-atop';
    var soot = g.createLinearGradient(0, -22, 0, 0);
    soot.addColorStop(0, 'rgba(52,42,36,0.22)');
    soot.addColorStop(1, 'rgba(27,23,22,0.65)');
    g.fillStyle = soot; g.fillRect(-20, -32, 40, 32);
    minerWreckArt[key] = stamp;
    return stamp;
  }

  function drawMinerWreck(w, x, y) {
    ctx.save();
    ctx.translate(x, y + 1);
    ctx.scale(w.dir, 1);
    ctx.drawImage(minerWreckSprite(w.hull, w.tool), -20, -32, 40, 32);
    ctx.restore();
  }

  function drawMinerWrecks(left, top, right, bottom) {
    for (var i = 0; i < minerWrecks.length; i++) {
      var w = minerWrecks[i];
      if (w.x < left - 20 || w.x > right + 20 || w.y < top || w.y > bottom + 32) continue;
      if (deathSceneCapture && deathSequence && w === deathSequence.wreck) continue;
      drawRigShadow(w.x, w.y, false, 0.65);
      drawMinerWreck(w, w.x, w.y);
    }
  }
