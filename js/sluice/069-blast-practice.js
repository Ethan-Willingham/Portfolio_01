  // A disposable winter visit to the eastern lake. The ordinary pond,
  // controls, inventory, drill and damage rules all stay live.
  function bombPracticeStart() {
    if (!SAVE_DISABLED || !/[?&]blasts=1(?:&|$)/.test(location.search)) return;
    var shore = rainBasinSites()[2].left * TILE, ground = SKY_ROWS * TILE;
    player.x = player.renderX = shore - PLAYER_W - 3;
    player.y = player.renderY = ground - PLAYER_H;
    player.vx = player.vy = 0;
    player.onGround = true; player.dir = 1;
    bombsSmall = 30; bombsLarge = 30;
    p3.oreSales = MILL_TRADE;
    money = 1200;
    upgrades.scoopLevel = 1;
    surfaceSlimeBuild(shore - 82, ground - 54, {hue:147, seed:.27});
    surfaceSlimeBuild(shore - 155, ground - 43, {hue:283, seed:.69});
    // Frame the complete throw and the lake bottom above the rail.
    // Keep room to zoom out again and leave the saved preference alone.
    ZOOM_TILES.in = Math.max(16, Math.ceil(viewW / Math.max(1.2, (viewH - consoleHeight(true)) / 255) / TILE));
    zoomMode = 'in';
    resize(); cam.snap = true; updateCamera();
    showMsg(isMobile ? 'Practice lake  ·  Tap Items for charges' : 'Practice lake  ·  1 small charge   2 large charge', false, {dur:6, key:'blast-practice'});
  }
