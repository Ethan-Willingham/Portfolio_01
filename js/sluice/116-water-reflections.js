  // Optical waves only. Read the rig's normal immersion at draw time so
  // neither the controller nor any liquid source has to know about mirrors.
  var reflectedWorld = null, reflectedWet = 0, reflectedEntry = -1;
  var reflectionWaves = [];
  // Strength, 0 to 1. Only a struggling phone fades it (phoneEaseApply in 350);
  // the player's own switch is never touched.
  var reflectionShine = 1;
  function waterReflectionView() {
    if (!window.SluiceOptions.reflections || reflectionShine <= 0 || ctx.canvas !== canvas || liquidCount < 12) return null;
    if (bathMode) {
      // The alpine room has its own clock. Its wall is already painted,
      // but guests, controls and the furnace overlay are separate layers.
      reflectedWorld = null;
      return { world: bathHouse, time: hearthToolTime, shine: reflectionShine, x: 0, y: 0, pulse: 0,
        rigX: -10000, rigY: -10000, wet: 0, speed: 0 };
    }
    var wet = player.waterFrac || 0;
    if (reflectedWorld !== hollowsSites) {
      reflectedWorld = hollowsSites;
      reflectedWet = wet;
      reflectedEntry = -1;
      reflectionWaves.length = 0;
    }
    if (reflectedWet < .22 && wet >= .22 && hollowTime - reflectedEntry > .65) {
      var impact = Math.abs(player.vy) + .33 * Math.abs(player.vx);
      if (impact > 48) {
        reflectedEntry = hollowTime;
        reflectionWaves.unshift({ x: player.x + PLAYER_W * .5, y: player.y + PLAYER_H + 6,
          at: hollowTime, strength: Math.min(1.2, impact / 235) });
        if (reflectionWaves.length > 2) reflectionWaves.pop();
      }
    }
    reflectedWet = wet;

    // The CPU copy only screens out dry views. Current GPU bulk density
    // determines every reflecting pixel, never spray or an old waterline.
    var x0 = cam.x - 96, x1 = cam.x + screenW + 96;
    var y0 = cam.y - 96, y1 = cam.y + screenH + 96;
    for (var i = 0; i < liquidCount; i++) {
      if ((liquidType[i] !== 0 && liquidType[i] !== 2 && !castNeedsBasin(liquidType[i])) || liquidX[i] < x0 || liquidX[i] > x1 ||
          liquidY[i] < y0 || liquidY[i] > y1) continue;
      var rose = hollowsSites[3];
      var lit = rose && rose.open && hollowVisible(rose);
      return { world: hollowsSites, time: hollowTime, shine: reflectionShine, waves: reflectionWaves,
        x: lit ? rose.entryX : 0, y: lit ? (rose.crown + rose.base) * TILE * .5 : 0,
        pulse: lit && !window.SluiceOptions.lowFlash ? rose.pulse : 0,
        wet: wet, speed: Math.hypot(player.vx, player.vy),
        rigX: player.renderX + PLAYER_W * .5, rigY: player.renderY + PLAYER_H * .5 };
    }
    return null;
  }
