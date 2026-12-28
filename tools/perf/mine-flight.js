// Injection for audit-sluice.mjs. Prepare the chamber once, then let the
// real controller, physics and camera handle every subsequent frame.
// EXPERIMENT=tools/perf/mine-flight.js FLIGHT_ROUTE=mine QUERY=snow=1 \
// SCENES=human-flyover EXHAUST=copperhead PROFILE=0 SECONDS=24 node tools/perf/audit-sluice.mjs
queueMicrotask(function () {
  var audit = window.__audit, start = audit.start, stop = audit.stop;
  var counts = { frames:0, moving:0, flight:0, immersed:0, drill:0, cuts:0, smoke:0,
    exhaust:0, slime:0, reflection:0, combined:0 };
  var smoke, exhaust;
  function watch(driver, onDraw) {
    var display = driver.displayPass;
    driver.displayPass = function () {
      var result = display.apply(this, arguments);
      if (result !== false && (!driver.isReady || driver.isReady())) onDraw();
      return result;
    };
  }
  audit.start = function (name, disable) {
    start(name, disable);
    var floor = SKY_ROWS+58, center = 154;
    // A long gallery, a stone pool and diggable soil below both banks.
    for (var r = floor-14; r <= floor+6; r++) {
      for (var c = center-36; c <= center+36; c++) {
        var pool = Math.abs(c-center) <= 5;
        var open = r > floor-14 && Math.abs(c-center) < 36 && r < floor+(pool?2:0);
        var kind = Math.abs(c-center) <= 6 && r <= floor+2 ? 'stone' : 'dirt';
        world[r][c] = open ? null : {type:kind, hp:ORES[kind].hp};
      }
    }
    auditOpenShaft(center-32, floor-1);
    if (!lightArr[(floor+1)*lightCols+center]) throw Error('Unlit mine pool');
    for (var y = (floor+2)*TILE-0.625; y > floor*TILE+9; y -= 1.25)
      for (var x = (center-5)*TILE+0.625; x < (center+6)*TILE; x += 1.25)
        if (addLiquidParticle('water', x, y, 0, 0) < 0) throw Error('Chamber water did not fit');
    [-13,-7,8,14].forEach(function (offset,i) {
      if (!surfaceSlimeBuild((center+offset+.5)*TILE, floor*TILE-32,
        {id:9600+i, seed:.1+i*.2, hue:surfaceSlimeHues[i], r:25})) throw Error('Could not place resident');
    });
    player.x = player.renderX = (center-10)*TILE;
    player.y = player.renderY = floor*TILE-PLAYER_H-4;
    player.vx = player.vy = 0;
    player.onJello = player.onGround = false;
    cam.snap = true;
    updateCamera();
    watch(smokeDriver, function () { smoke = true; });
    if (rigExhaustFluid) watch(rigExhaustFluid, function () { exhaust = true; });
    var clear = markTerrainCleared;
    markTerrainCleared = function (r, c) {
      if (window.__auditRecording && drilling && drilling.r === r && drilling.c === c) counts.cuts++;
      return clear.apply(this, arguments);
    };
    canvas.focus({preventScroll:true});
    return audit.state();
  };
  var run = loop;
  loop = function (time) {
    var previous = liquidWGPU && liquidWGPU.lakeLast;
    smoke = exhaust = false;
    run(time);
    if (!window.__auditRecording || introPhase !== 'done') return;
    counts.frames++;
    var moving = Math.abs(player.vx)+Math.abs(player.vy) > 15;
    var mirror = liquidWGPU && liquidWGPU.renderActive && liquidWGPU.lakeLast && liquidWGPU.lakeLast !== previous;
    var active = jelloBodies.some(function (b) {
      return b.surfaceSlime && !b.sleeping && !b.frozen && b.cx > cam.x && b.cx < cam.x+screenW &&
        b.cy > cam.y && b.cy < cam.y+screenH;
    });
    if (moving) counts.moving++;
    if (moving && player.thrusting) counts.flight++;
    if (smoke) counts.smoke++;
    if (exhaust) counts.exhaust++;
    if (active) counts.slime++;
    if (mirror) counts.reflection++;
    if (drilling) counts.drill++;
    if (player.waterFrac > .1) counts.immersed++;
    if (moving && smoke && active && mirror && (!window.__auditExhaust || exhaust) &&
        lightArr[Math.floor((player.y+PLAYER_H/2)/TILE)*lightCols+Math.floor((player.x+PLAYER_W/2)/TILE)])
      counts.combined++;
  };
  audit.stop = function () {
    var result = stop();
    result.mineFlight = counts;
    if (!counts.combined || !counts.flight || !counts.drill || !counts.cuts || !counts.immersed ||
        gameOver || player.hull <= 0 || player.fuel <= 0 || (window.__auditExhaust && !counts.exhaust))
      throw Error('Missing mine coverage: ' + JSON.stringify(counts));
    return result;
  };
});
