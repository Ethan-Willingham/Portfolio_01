  // The headworks and wash channel share an origin with the working
  // waterwheel, plumbing and discovery lamps in the valley foreground.
  function sluiceAnchorX() { return stationCenterCol() * TILE + TILE / 2 - 395; }
  function drawSluice() {
    var hx = sluiceAnchorX(), groundY = DECK_ROW * TILE;
    if (hx + 294 < cam.x || hx - 76 > cam.x + screenW ||
        groundY + TILE < cam.y || groundY - 260 > cam.y + screenH) return;
    drawSluiceContent();
    drawSluiceHatch(groundY);
  }

  // The feed gate sits over the original dig site. The timber cover
  // belongs to the soil tile, so drilling it leaves an open watercourse.
  function drawSluiceHatch(groundY) {
    var col = sluiceShaftCol(), row = world[DECK_ROW], cover = row[col];
    ctx.save();
    ctx.translate(col * TILE, groundY);
    for (var side = -1; side <= 1; side += 2) {
      var neighbor = row[col + side];
      if (!neighbor || neighbor.type !== 'foundation') continue;
      var edge = side < 0 ? -4 : TILE;
      ctx.fillStyle = '#161924'; ctx.fillRect(edge, 0, 4, TILE);
      ctx.fillStyle = '#556067'; ctx.fillRect(edge + 1, 0, 2, TILE - 2);
      ctx.fillStyle = '#d59d59'; ctx.fillRect(edge + 1, 4, 2, 2); ctx.fillRect(edge + 1, 24, 2, 2);
    }
    if (cover && (cover.type === 'dirt' || cover.type === 'stone') && !cover.shiny) {
      ctx.fillStyle = '#211e25'; ctx.fillRect(0, 0, TILE, TILE);
      for (var slat = 0; slat < 5; slat++) {
        var y = slat * 6;
        ctx.fillStyle = slat % 2 ? '#563831' : '#624138'; ctx.fillRect(0, y, TILE, 5);
        ctx.fillStyle = '#977057'; ctx.fillRect(0, y, TILE, 1);
        ctx.fillStyle = '#2c2224'; ctx.fillRect(3, y + 2, 2, 2); ctx.fillRect(TILE - 5, y + 2, 2, 2);
      }
      // Two ochre cuts still point down when snow covers the deck.
      ctx.lineWidth = 2.6;
      for (var k = 0; k < 2; k++) {
        var at = 8 + k * 8;
        ctx.strokeStyle = '#f4c16c'; ctx.beginPath();
        ctx.moveTo(9, at); ctx.lineTo(TILE / 2, at + 5); ctx.lineTo(23, at); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // The asset atlas paints this view independently of the camera.
  function drawSluiceContent() {
    creekVillage.mill(sluiceAnchorX(), DECK_ROW * TILE);
  }

  // Steel tower and landing in local coordinates, overlaid by the moving
  // wheel, ladder and pipework on the foreground layer.
  function paintSluiceTower(c) {
    var saved = ctx;
    ctx = c;
    try {
      drawSluiceTower(0, 36, -159, 0);
      drawSluicePlatform(-48, -177, 96, 20);
      drawSignBoard(-43, -173, 40, 12, 'ШЛЮЗ');
      drawRedStar(8, -169, 5, 0.2);
    } finally { ctx = saved; }
  }

  function drawSluiceTower(cx, w, topY, groundY) {
    var x = Math.round(cx - w / 2), h = groundY - topY;
    ctx.fillStyle = BLD.outline; ctx.fillRect(x - 1, topY - 1, w + 2, h + 2);   // silhouette
    var lw = Math.max(2, Math.round(w * 0.20)), sw = Math.max(2, Math.round(w * 0.20));
    ctx.fillStyle = BLD.metalBase;  ctx.fillRect(x, topY, w, h);                // base
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(x + 2, topY, lw, h);           // lit band
    ctx.fillStyle = BLD.metalPale;  ctx.fillRect(x, topY, 2, h);                // highlight edge
    ctx.fillStyle = BLD.metalDark;  ctx.fillRect(x + w - 2 - sw, topY, sw, h);  // shadow band
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(x + w - 2, topY, 2, h);        // reflected rim (rounds it)
    // Bolted seam bands every 24 px: embossed recess + lit lip + two shaded bolts.
    for (var sy = topY + 20; sy < groundY - 12; sy += 24) {
      ctx.fillStyle = BLD.outline;    ctx.fillRect(x + 1, sy, w - 2, 1);
      ctx.fillStyle = BLD.metalLight; ctx.fillRect(x + 1, sy + 1, w - 2, 1);
      var b1 = x + 5, b2 = x + w - 7;
      ctx.fillStyle = BLD.metalDark;  ctx.fillRect(b1, sy - 3, 2, 2); ctx.fillRect(b2, sy - 3, 2, 2);
      ctx.fillStyle = BLD.metalPale;  ctx.fillRect(b1, sy - 3, 1, 1); ctx.fillRect(b2, sy - 3, 1, 1);
    }
    drawRustStreak(x + 5, topY + 24, groundY - 14, 0.30);                       // weathering
    drawRustStreak(x + w - 7, topY + 52, groundY - 16, 0.22);
    // Flared base plinth (grounds it) + top cap collar (the platform junction) -
    // bookends that break the long uniform shaft. Both beveled to the light.
    var pbW = w + 10, pbx = Math.round(cx - pbW / 2), pbH = 17;
    ctx.fillStyle = BLD.outline;    ctx.fillRect(pbx - 1, groundY - pbH - 1, pbW + 2, pbH + 2);
    ctx.fillStyle = BLD.metalBase;  ctx.fillRect(pbx, groundY - pbH, pbW, pbH);
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(pbx, groundY - pbH, pbW, 1); ctx.fillRect(pbx, groundY - pbH, 1, pbH);
    ctx.fillStyle = BLD.metalDark;  ctx.fillRect(pbx + pbW - 1, groundY - pbH, 1, pbH); ctx.fillRect(pbx, groundY - 1, pbW, 1);
    ctx.fillStyle = BLD.metalDark;  ctx.fillRect(pbx + 1, groundY - pbH + 7, pbW - 2, 1);   // mid seam
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(pbx + 1, groundY - pbH + 8, pbW - 2, 1);
    ctx.fillStyle = BLD.metalPale;  ctx.fillRect(pbx + 3, groundY - pbH + 2, 1, 1); ctx.fillRect(pbx + pbW - 4, groundY - pbH + 2, 1, 1);
    var capW = w + 7, capx = Math.round(cx - capW / 2), capH = 9;
    ctx.fillStyle = BLD.outline;    ctx.fillRect(capx - 1, topY - 1, capW + 2, capH + 2);
    ctx.fillStyle = BLD.metalBase;  ctx.fillRect(capx, topY, capW, capH);
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(capx, topY, capW, 1); ctx.fillRect(capx, topY, 1, capH);
    ctx.fillStyle = BLD.metalDark;  ctx.fillRect(capx + capW - 1, topY, 1, capH); ctx.fillRect(capx, topY + capH - 1, capW, 1);
    ctx.fillStyle = BLD.metalPale;  ctx.fillRect(capx + 3, topY + 2, 1, 1); ctx.fillRect(capx + capW - 4, topY + 2, 1, 1);
  }

  // ----- The big landing platform: beveled iron underframe + wood deck + rail -----
  function drawSluicePlatform(x, topY, w, h) {
    ctx.fillStyle = BLD.outline; ctx.fillRect(x - 1, topY - 1, w + 2, h + 2);
    var fy = topY + h - 7;                                                      // iron underframe
    ctx.fillStyle = BLD.metalBase;  ctx.fillRect(x, fy, w, 7);
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(x, fy, w, 1);                  // top lit edge
    ctx.fillStyle = BLD.metalDark;  ctx.fillRect(x, fy + 6, w, 1);             // bottom shadow
    ctx.fillStyle = BLD.metalPale;  ctx.fillRect(x + 2, fy, 1, 1); ctx.fillRect(x + w - 3, fy, 1, 1);
    drawWoodPlanking(x, topY, w, h - 6, 7);                                     // wood deck (grained)
    ctx.fillStyle = BLD.woodPale;   ctx.fillRect(x + 1, topY, w - 2, 1);        // sun-bleached landing top
    strokeRect1(x, topY, w, h, BLD.outline);
    // Low iron edge rail along the LEFT (the right stays open for the rig + chute).
    var railY = topY - 9, railW = Math.floor(w * 0.42);
    ctx.fillStyle = BLD.outline;
    ctx.fillRect(x + 2, railY, 1, 9); ctx.fillRect(x + railW, railY, 1, 9);
    ctx.fillRect(x + 2, railY, railW - 1, 1);
    ctx.fillRect(x + 2 + Math.floor(railW / 2), railY + 2, 1, 7);
    ctx.fillStyle = BLD.metalLight; ctx.fillRect(x + 3, railY, railW - 3, 1);   // rail highlight
    // Diagonal corner gussets (tower -> deck underside).
    ctx.fillStyle = BLD.outline;
    for (var g = 0; g < 8; g++) { ctx.fillRect(x + 7 + g, topY + h + g, 2, 1); ctx.fillRect(x + w - 9 - g, topY + h + g, 2, 1); }
  }

  // One fixed painting behind the flowing water and moving brasswork.
  // Coordinates relative to the mill: water descends 109 in a run of 200.
  function paintSluiceFlume(c) {
    function plate(x, y, w, h) {
      c.fillStyle = '#1f1e29'; c.fillRect(x - 1, y - 1, w + 2, h + 2);
      c.fillStyle = '#18343d'; c.fillRect(x, y, w, h);
      c.fillStyle = '#315558'; c.fillRect(x, y, w - 2, h - 2);
      c.fillStyle = '#769d91'; c.fillRect(x, y, w - 1, 1); c.fillRect(x, y, 1, h - 1);
      c.fillStyle = '#ffd884'; c.fillRect(x + 2, y + 2, 1.5, 1.5); c.fillRect(x + w - 4, y + h - 4, 1.5, 1.5);
    }
    function strap(x, y, width) {
      c.fillStyle = '#2b2026'; c.fillRect(x - 1, y - 1, width + 2, 5);
      c.fillStyle = '#9e5836'; c.fillRect(x, y, width, 3);
      c.fillStyle = '#edb36d'; c.fillRect(x, y, width, 1);
    }
    for (var i = 0; i < 2; i++) {
      var x = 106 + i * 74;
      var top = Math.round(-146 + (x - 42) * 109 / 200);
      plate(x - 5, top, 10, -top - 4);
      plate(x - 8, -7, 16, 6);
      strap(x - 6, top + 11, 12); strap(x - 6, -15, 12);
      c.fillStyle = '#243445'; c.fillRect(x - 2, top + 14, 4, -top - 33);
    }
    // The channel has a dark upstream lip, a translucent ribbon of water
    // and a weathered front rail. Live foam rides this same slope.
    c.save();
    c.translate(42, -159);
    c.transform(1, 109 / 200, 0, 1, 0, 0);
    plate(0, -3, 200, 22);
    var water = c.createLinearGradient(0, 0, 0, 12);
    water.addColorStop(0, '#e2fffe');
    water.addColorStop(0.18, '#8adddf');
    water.addColorStop(0.5, '#3e9eb5');
    water.addColorStop(1, '#225571');
    c.fillStyle = water; c.fillRect(0, 0, 200, 12);
    c.fillStyle = '#8fc2b7'; c.fillRect(0, 12, 200, 1.3);
    c.fillStyle = '#d9945b'; c.fillRect(0, 18, 200, 1);
    for (var b = 9; b < 200; b += 12) {
      c.fillStyle = '#f5be75'; c.fillRect(b, 14.5, 1.5, 1.5);
      c.fillStyle = '#172631'; c.fillRect(b + 2, 13.5, 0.8, 4);
    }
    c.restore();

    // Feed hopper and the brass spout at the top of the long wash.
    plate(40, -178, 9, 23); plate(33, -191, 22, 17);
    c.fillStyle = '#171820'; c.fillRect(35, -188, 18, 5);
    c.fillStyle = '#916750'; c.fillRect(38, -186, 3, 2); c.fillRect(42, -185, 4, 1);
    strap(33, -182, 22);
    plate(35, -163, 16, 26); strap(35, -146, 16);
    c.fillStyle = '#bcf3ed'; c.fillRect(46, -158, 6, 3);
    c.fillStyle = '#6dc7d4'; c.fillRect(48, -155, 4, 2);

    // Catch basin. The gauge across its face reads the live reserve and
    // the release gate above the basin is painted by the wheel controller.
    plate(229, -32, 54, 31);
    for (var j = 0; j < 6; j++) {
      c.fillStyle = j % 2 ? '#924638' : '#ad593e';
      c.fillRect(232 + j * 8, -28, 7, 22);
    }
    strap(228, -28, 56); strap(228, -6, 56);
    c.fillStyle = '#f3b86a'; c.fillRect(233, -21, 44, 1.2);
    c.fillStyle = '#61bacc'; c.fillRect(230, -34, 52, 2);
    c.fillStyle = '#c8f2ff'; c.fillRect(234, -35, 21, 1.5);
    plate(236, -54, 14, 19); strap(236, -40, 14);
    c.fillStyle = '#caefed'; c.fillRect(237, -37, 11, 4);
  }
