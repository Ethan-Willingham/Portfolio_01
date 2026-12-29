  // Keep the long box parallel to the actual wash bed. Its open water
  // surface, riffles, particles, timber cradle and pick area share one grade.
  function sluiceAnchorX() { return (sluiceFootingLeft() + 0.5) * TILE; }
  var SLUICE_HEAD = 66, SLUICE_RUN = 294;
  function sluiceGrade() { return (washFloor(975) - washFloor(95)) / 880; }
  function sluiceLip(x) { return -91 + (x - SLUICE_HEAD) * sluiceGrade(); }

  function drawSluice() {
    var hx = sluiceAnchorX(), groundY = DECK_ROW * TILE;
    if (groundY + 3 * TILE < cam.y || groundY - 156 > cam.y + screenH) return;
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
    creekVillage.mill(sluiceAnchorX(), DECK_ROW * TILE);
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

  // A heavy timber box with an open, foreshortened top. The moving
  // water, gravel and catches are painted on the same incline later.
  function paintSluiceFlume(c, closed) {
    function rect(col, x, y, w, h) {
      c.fillStyle = col; c.fillRect(x, y, w, h);
    }
    function band(x, y, w, h) {
      rect('#211f24', x, y, w, h);
      rect('#4a5050', x + 1, y + 1, w - 2, h - 2);
      rect('#a6987b', x + 1, y + 1, w - 2, 1);
      rect('#cfb385', x + 2, y + h - 3.5, 1.5, 1.5);
    }
    var run = SLUICE_RUN;
    c.save();
    c.translate(SLUICE_HEAD, sluiceLip(SLUICE_HEAD));
    c.transform(1, sluiceGrade(), 0, 1, 0, 0);
    // An upstream sideboard, wet planks, moss-darkened bed and rubbed lip.
    rect('#271f22', -4, -4, run + 6, 27);
    rect('#895239', -3, -3, run + 4, 7);
    rect('#d09b64', -3, -3, run + 4, 1.8);
    rect('#563427', -2, 1, run + 2, 4);
    rect(closed ? '#39282a' : '#2d4d49', -2, 3, run + 3, 9);
    rect(closed ? '#674337' : '#547579', 0, 4, run, 5);
    if (closed) {
      for (var r = 1; r <= 8; r++) {
        var at = r * run * 100 / 880;
        rect('#332d31', at - 4, 3, 4, 8);
        rect('#96785c', at - 2, 3, 1, 7);
      }
    }
    for (var j = 0; j < 6; j++) {
      var left = j * 49;
      rect(j % 2 ? '#865034' : '#985a37', left, 11, 48, 9);
      rect('#573126', left, 16, 48, 0.75);
      rect('#bf8150', left, 17, 48, 0.85);
      rect('#d99b5b', left, 11, 49, 1.5);
      rect('#5b3626', left + 10 + j * 3, 14, 12, 0.7);
      rect('#512e28', left + 26 - j * 2, 19, 8, 0.65);
      band(left + 2, 9, 7, 14);
      rect('#86837a', left + 3, 12, 1, 7);
    }
    band(run - 6, 9, 8, 14);
    c.restore();

    // Slatted grizzly feeding the head. Oversize stones sit above the
    // bars. Only the material in the player's batch moves into the box.
    c.save();
    c.translate(60, -104); c.transform(1, 0.17, 0, 1, 0, 0);
    rect('#272329', 0, -2, 63, 12);
    rect('#655648', 1, -1, 61, 9);
    for (var n = 1; n <= 14; n++) {
      rect('#292733', n * 4, -1, 2.6, 8);
      rect('#b49e7e', n * 4, -1, 0.7, 7);
    }
    rect('#412e29', -1, 6, 65, 6);
    rect('#a86843', 0, 7, 63, 3);
    rect('#e7aa72', 0, 7, 63, 1);
    band(0, 4, 6, 11); band(53, 4, 6, 11);
    c.restore();

    // Covered settling box and water return, low enough to tip out a pan.
    rect('#262028', 334, -29, 59, 29);
    for (var slat = 0; slat < 7; slat++) {
      var sx = 336 + 8 * slat;
      rect(slat % 2 ? '#804331' : '#8f5437', sx, -25, 7.5, 22);
      rect('#b47848', sx, -24, 1, 20);
    }
    band(334, -7, 59, 6); band(332, -29, 63, 6);
    rect('#385357', 337, -31, 54, 2);
    rect('#abcac0', 337, -31, 32, 1);
    rect('#201f26', 386, -43, 4, 14);
    rect('#8f6241', 387, -42, 2, 11);
  }
