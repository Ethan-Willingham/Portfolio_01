  // The headworks and wash channel share an origin with the working
  // waterwheel, plumbing and discovery lamps in the valley foreground.
  function sluiceAnchorX() { return stationCenterCol() * TILE + TILE / 2 - 395; }
  function drawSluice() {
    var hx = sluiceAnchorX(), groundY = DECK_ROW * TILE;
    if (hx + 294 < cam.x || hx - 76 > cam.x + screenW ||
        groundY + 4 < cam.y || groundY - 260 > cam.y + screenH) return;
    drawSluiceContent();
  }

  // The asset atlas paints this view independently of the camera.
  function drawSluiceContent() {
    creekVillage.mill(sluiceAnchorX(), DECK_ROW * TILE);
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
