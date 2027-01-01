  /* ---- Snow optics: one grain from sky to ground ---- */
  function snowRenderRGB() {
    var day = scatDayWeight(computeSunElevation(timeOfDay));
    return [0.86 + 0.12 * day, 0.86 + 0.115 * day, 0.845 + 0.11 * day];
  }
  function sandRenderRGB() {
    var day = scatDayWeight(computeSunElevation(timeOfDay));
    return [.52 + .35 * day, .36 + .31 * day, .23 + .17 * day];
  }
  function snowDrawEnabled() {
    return worldSnowEnabled && !bathMode && !PERF_DISABLE_WEATHER && weatherTune.enabled;
  }
  function snowCanvasColor() {
    var rgb = snowRenderRGB();
    return 'rgb(' + Math.round(rgb[0] * 255) + ',' + Math.round(rgb[1] * 255) + ',' + Math.round(rgb[2] * 255) + ')';
  }
  // GPU and WebGL draw airborne flakes in the SAME pass as material 5.
  // This is only the Canvas fallback, using the same grain as its snow pile.
  function drawSnowflakes() {
    if (!snowDrawEnabled() || (liquidWGPU && liquidWGPU.renderActive) || (liquidGL && liquidGLProgram)) return;
    var ws = dpr * worldScale, radius = LIQUID_SNOW_DIAMETER * 0.5;
    ctx.save();
    ctx.setTransform(ws, 0, 0, ws, -cam.x * ws, -cam.y * ws);
    liquidCanvasClipTerrain();
    ctx.fillStyle = snowCanvasColor();
    for (var i = 0; i < snow.grains.length; i++) {
      var p = snow.grains[i];
      if (p.x < cam.x - 8 || p.x > cam.x + screenW + 8 || p.y < cam.y - 8 || p.y > cam.y + screenH + 8) continue;
      ctx.fillRect(p.x - radius, p.y - radius, radius * 2, radius * 2);
    }
    ctx.restore();
  }
  // The inset contact hull ends at the tracks. Let the viewer see the
  // moving ram and cutter through packed powder, without excavating snow.
  // Wheels turn about the axle. A drum extends back from the cutting face.
  var snowTool = new Float32Array(4);
  function snowToolPose() {
    var pivot = cabWorldPoint(17.8, 15.2), a = drillAnim;
    var angle = a.angle + (a.stroke ? 0 : player.bodyTiltRender || 0);
    var model = drillModel(drillArtTier(upgrades.drillLevel));
    var radius = model.radius, back = 0, axis = angle;
    if (model.wheel) radius *= .90 + .10 * a.extension;
    else {
      if (a.stroke) axis += drillAngleDelta(angle, Math.atan2(a.stroke.dy, a.stroke.dx)) * a.stroke.bite;
      back = .86 * radius;
    }
    snowTool[0] = pivot.x + Math.cos(angle) * a.reach - Math.cos(axis) * back;
    snowTool[1] = pivot.y + Math.sin(angle) * a.reach - Math.sin(axis) * back;
    snowTool[2] = radius;
    snowTool[3] = model.wheel ? 1.6 : 2.9;
    return snowTool;
  }
  // The phone fallback draws individual grains over the equipment.
  function snowToolCover(x, y) {
    var l = rigLamp, tool = l.snowTool;
    if (!tool || Math.abs(x - l.x) > 60 || Math.abs(y - l.y) > 60) return 1;
    var head = Math.hypot(x - tool[0], y - tool[1]) / tool[2];
    var dx = tool[0] - l.x, dy = tool[1] - l.y;
    var ax = dx * l.xx + dy * l.xy + 1.2, ay = dx * l.yx + dy * l.yy - 3.9;
    var u = (x - l.x) * l.xx + (y - l.y) * l.xy + 1.2;
    var v = (x - l.x) * l.yx + (y - l.y) * l.yy - 3.9;
    var t = Math.max(0, Math.min(1, (u * ax + v * ay) / Math.max(.01, ax * ax + ay * ay)));
    var ram = Math.hypot(u - t * ax, v - t * ay) / tool[3];
    return Math.min(mtnEase(.53, 1.04, head), mtnEase(.56, 1.35, ram));
  }
  function shaderWarmSnow() {
    // Shared snow shaders are compiled with the liquid renderer. Prime its
    // small atmospheric upload too, without touching simulation particles.
    if (liquidWGPU && liquidWGPU.renderActive) liquidWGPU.draw();
    else drawSnowflakes();
  }
