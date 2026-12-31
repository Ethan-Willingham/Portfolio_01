  function sluiceAnchorX() { return (sluiceFootingLeft() + 0.5) * TILE; }
  function sluiceTop() {
    return DECK_ROW*TILE - washScreenY(paydirt ? paydirt.trays : 3) - 26;
  }
  function sluicePlatform() {
    // The grate supports the rig even before the store reopens the sluice.
    return {x:sluiceAnchorX()+44,y:sluiceTop(),w:120};
  }
  function drawSluice() {
    var hx = sluiceAnchorX(), groundY = DECK_ROW * TILE;
    if (groundY + 3 * TILE < cam.y || sluiceTop() - 62 > cam.y + screenH) return;
    if (hx + 420 > cam.x && hx - 16 < cam.x + screenW) {
      drawSluicePilings(groundY);
      drawSluiceContent();
    }
    if (sluiceOutletX() + 65 > cam.x && sluiceOutletX() - 48 < cam.x + screenW) {
      drawSluiceHatch(groundY);
      if (millOpenForTrade()) drawSpillway(groundY);
    }
  }

  // On earlier saves the mill spans part of the original pond. Use an
  // open pier behind the water and leave the old shoreline fully playable.
  function drawSluicePilings(groundY) {
    var row = world[DECK_ROW];
    for (var col = sluiceFootingLeft(); col <= sluiceFootingRight(); col++) {
      if (row[col]) continue;
      var depth = 1;
      while (depth < 4 && world[DECK_ROW + depth] && !world[DECK_ROW + depth][col]) depth++;
      var x = col * TILE, h = depth * TILE;
      ctx.fillStyle = '#211f26'; ctx.fillRect(x, groundY - 3, TILE, 8);
      ctx.fillStyle = '#76452e'; ctx.fillRect(x, groundY - 2, TILE, 5);
      ctx.fillStyle = '#cd834f'; ctx.fillRect(x, groundY - 2, TILE, 1);
      if ((col - sluiceFootingLeft()) % 2 && !row[col + 1]) continue;
      ctx.fillStyle = '#211f26'; ctx.fillRect(x + 9, groundY + 4, 10, h - 4);
      ctx.fillStyle = '#604336'; ctx.fillRect(x + 10, groundY + 5, 7, h - 5);
      ctx.fillStyle = '#987052'; ctx.fillRect(x + 10, groundY + 5, 1.5, h - 5);
      ctx.fillStyle = '#353841'; ctx.fillRect(x + 8, groundY + 9, 12, 4);
    }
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
    drawWashRack(sluiceAnchorX(), sluiceTop());
  }

  // Mine standpipe. The timber hatch and the actual water emitter stay
  // aligned with an existing shaft even when the sluice is off screen.
  function drawSpillway(groundY) {
    ctx.save();
    ctx.translate(sluiceOutletX(), groundY);
    ctx.lineJoin = 'round';
    // A bolted oak stanchion carries the overhanging pipe and valve.
    ctx.fillStyle = '#271f22'; ctx.fillRect(-43, -58, 15, 58);
    ctx.fillStyle = '#704032'; ctx.fillRect(-41, -57, 11, 55);
    ctx.fillStyle = '#a86c43'; ctx.fillRect(-41, -57, 2, 54);
    ctx.fillStyle = '#342729'; ctx.fillRect(-44, -60, 17, 5);
    ctx.fillStyle = '#a37a56'; ctx.fillRect(-43, -59, 15, 1.5);
    for (var band = -53; band < -5; band += 36) {
      ctx.fillStyle = '#24222a'; ctx.fillRect(-44, band, 21, 6);
      ctx.fillStyle = '#626064'; ctx.fillRect(-43, band + 1, 18, 3.5);
      ctx.fillStyle = '#d0a56d'; ctx.fillRect(-41, band + 2, 1.8, 1.8);
    }
    var inks = ['#211e27', '#77412d', '#ac6640', '#d59a60'];
    for (var i = 0; i < inks.length; i++) {
      ctx.beginPath();
      ctx.moveTo(-29, -1); ctx.lineTo(-29, -55); ctx.lineTo(-23, -61);
      ctx.lineTo(-5, -61); ctx.lineTo(0, -56); ctx.lineTo(0, -49);
      ctx.strokeStyle = inks[i]; ctx.lineWidth = [9, 6.5, 4.8, 1.2][i]; ctx.stroke();
    }
    ctx.fillStyle = inks[0]; ctx.fillRect(-44, -7, 25, 7);
    ctx.fillRect(-19, -67, 6, 12);
    ctx.fillStyle = '#a7734e'; ctx.fillRect(-18, -66, 4, 10);
    ctx.fillStyle = '#d59a60'; ctx.fillRect(-18, -65, 4, 2);
    ctx.fillStyle = inks[0];
    ctx.fillRect(-35, -19, 12, 5); ctx.fillRect(-7, -52, 14, 6);
    ctx.fillStyle = '#62666a'; ctx.fillRect(-37, -6, 16, 5);
    ctx.fillRect(-34, -18, 10, 2); ctx.fillRect(-6, -51, 12, 3);
    ctx.fillStyle = p3Gate ? '#a7e3df' : '#ac9d86'; ctx.fillRect(-5, -50, 10, 1.5);
    ctx.translate(-29, -38);
    ctx.rotate(p3Gate ? 0.75 : 0);
    ctx.beginPath(); ctx.arc(0, 0, 7, 0, 2 * Math.PI);
    ctx.strokeStyle = inks[0]; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = '#a34632'; ctx.lineWidth = 2.6; ctx.stroke();
    ctx.fillStyle = '#bc5d40'; ctx.fillRect(-7, -1, 14, 2); ctx.fillRect(-1, -7, 2, 14);
    ctx.fillStyle = '#efc17d'; ctx.fillRect(-1.5, -1.5, 3, 3);
    ctx.restore();
  }
