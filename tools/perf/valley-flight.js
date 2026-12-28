// Injection for audit-sluice.mjs. Real keyboard flight between the two town
// lakes, with extra residents on the banks. Only setup changes the world.
// EXPERIMENT=tools/perf/valley-flight.js QUERY=snow=1 EXHAUST=copperhead \
// SCENES=human-flyover FLIGHT_ROUTE=town SECONDS=36 PROFILE=0 node tools/perf/audit-sluice.mjs
queueMicrotask(function () {
  var audit = window.__audit, start = audit.start, stop = audit.stop;
  var counts = { frames:0, moving:0, thrust:0, smoke:0, exhaust:0, snow:0,
    visibleSlime:0, movingSlime:0, reflection:0, combined:0, west:0, east:0, waterContact:0 };
  var west, east, smoke, exhaust;
  var positions = new WeakMap();
  function watchDisplay(driver, record) {
    var display = driver.displayPass;
    driver.displayPass = function () {
      var result = display.apply(this, arguments);
      record();
      return result;
    };
  }
  audit.start = function (name, disable) {
    start(name, disable);
    west = surfacePonds[1]; east = surfacePonds[2];
    if (!west || !east || !west.rainFed || !east.rainFed) throw Error('Expected two town lakes');
    var cols = [west.cL-3, west.cR+3, west.cR+6, east.cL-6, east.cL-3, east.cR+3];
    cols.forEach(function (col, i) {
      if (!surfaceSlimeBuild((col+.5)*TILE, SKY_ROWS*TILE-32,
        {id:9700+i, seed:.08+i*.115, hue:surfaceSlimeHues[i%surfaceSlimeHues.length], r:25}))
        throw Error('Resident fixture failed');
    });
    watchDisplay(smokeDriver, function () { smoke = true; });
    if (rigExhaustFluid) watchDisplay(rigExhaustFluid, function () { exhaust = true; });
    audit.flyState = function () {
      return {x:player.x, altitude:SKY_ROWS*TILE-(player.y+PLAYER_H), vy:player.vy,
        hull:player.hull, fuel:player.fuel, left:west.cL*TILE, right:(east.cR+1)*TILE};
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
    var moving = Math.abs(player.vx) > 20;
    var thrust = player.thrusting && rocketIntensity > .02;
    var snowy = snow.active > 0 && snow.grains.length > 0 && snowDrawEnabled();
    // lakeLast changes only after a successful GPU scene copy for this frame.
    var mirror = liquidWGPU && liquidWGPU.renderActive && liquidWGPU.lakeLast !== previous;
    var visible = false, moved = false;
    for (var i = 0; i < jelloBodies.length; i++) {
      var b = jelloBodies[i];
      if (!b.surfaceSlime) continue;
      var prev = positions.get(b);
      if (!b.sleeping && !b.frozen && b.cx > cam.x && b.cx < cam.x+screenW &&
          b.cy > cam.y && b.cy < cam.y+screenH) {
        visible = true;
        if (prev && Math.abs(prev.x-b.cx)+Math.abs(prev.y-b.cy) > .01) moved = true;
      }
      if (!prev) positions.set(b, prev = {});
      prev.x = b.cx; prev.y = b.cy;
    }
    if (moving) counts.moving++;
    if (thrust) counts.thrust++;
    if (smoke) counts.smoke++;
    if (exhaust) counts.exhaust++;
    if (snowy) counts.snow++;
    if (visible) counts.visibleSlime++;
    if (moved) counts.movingSlime++;
    if (player.waterFrac > .1) counts.waterContact++;
    if (mirror) {
      counts.reflection++;
      if (cam.x < (west.cR+1)*TILE && cam.x+screenW > west.cL*TILE) counts.west++;
      if (cam.x < (east.cR+1)*TILE && cam.x+screenW > east.cL*TILE) counts.east++;
      if (moving && thrust && smoke && snowy && moved && (!window.__auditExhaust || exhaust)) counts.combined++;
    }
  };
  audit.stop = function () {
    var result = stop();
    result.valleyFlight = counts;
    if (!counts.combined || !counts.west || !counts.east || (window.__auditExhaust && !counts.exhaust))
      throw Error('Missing flight coverage: ' + JSON.stringify(counts));
    return result;
  };
});
