  // One offscreen field for the Station Store. The mounted canvas owns its
  // clock, so closing the desk stops the test without leaving a RAF running.
  // Coordinates are rig pixels. The parked rig is centred over the deck,
  // putting its stack at (44,40) and its tracks on the deck at y=65.
  // Frame a close-up inside a larger field so eddies can roll out of view.
  var storeSmokeFluid, STORE_SMOKE_W = 224, STORE_SMOKE_H = 144;
  function storeExhaustStart() {
    var el = p3El.desk.querySelector('.store-test-bay canvas');
    var def = RIG_EXHAUST_CATALOG[storeShelf];
    el.setAttribute('aria-label', def.name + ' rising from the parked rig');
    el.testRun = { def: def, material: rigExhaustSettings(def.id), time: 0, start: performance.now(),
      reduced: combatReduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches };
    storeExhaustPaint(el, el.testRun);
  }

  function storeExhaustPrime(run) {
    if (storeSmokeFluid === undefined) {
      var surface = document.createElement('canvas');
      surface.width = STORE_SMOKE_W * 2;
      surface.height = STORE_SMOKE_H * 2;
      var field = SmokeFluid.create();
      storeSmokeFluid = null;
      try {
        if (field.init(surface, { SIM_RESOLUTION: 96, DYE_RESOLUTION: 224,
          PRESSURE_ITERATIONS: 10, SHADING: false })) storeSmokeFluid = field;
      } catch (err) { console.warn('Store smoke using canvas fallback', err); }
      surface.addEventListener('webglcontextlost', function () { storeSmokeFluid = null; });
    }
    var fluid = storeSmokeFluid;
    if (!fluid) return;
    fluid.clear();
    run.units = (640 / 224) * RIG_EXHAUST_SCALE * fluid.config.SIM_RESOLUTION / STORE_SMOKE_H;
    if (run.def.recipe) {
      rigExhaustConfigure(fluid, run.def, run.material, run.units, 0);
    } else {
      Object.assign(fluid.config, { OPTICAL_DENSITY: 1, OPTICAL_BRIGHTNESS: 0.88,
        OPTICAL_ABSORPTION: 7, EDGE_SHARPNESS: 0,
        DENSITY_DISSIPATION: 1.6, VELOCITY_DISSIPATION: 0.4, CURL: 26 });
      if (smokeHeavyOn()) smokeHeavyConfig(fluid.config);
      fluid.setPhysics({}, 0);
    }
  }

  function storeExhaustStep(run) {
    var fluid = storeSmokeFluid, def = run.def, t = run.time;
    if (!fluid) return;
    // A gentle updraft carries old dye out of the test bay.
    fluid.scroll((0.065 + 0.04 * Math.sin(t * 2.5)) * RIG_EXHAUST_DT, 0.09 * RIG_EXHAUST_DT);
    var throttle = Math.min(1, t * 4) * (0.92 + 0.16 * Math.sin(t * 3.6));
    if (def.recipe) {
      var packets = window.SmokePresets.sample(def.recipe, t, 0, run.material.tuning, def.scale.values, throttle);
      run.source = packets.length ? packets[0].color : null;
      var radius = 0.9 * 1120 * 640 * RIG_EXHAUST_SCALE * RIG_EXHAUST_SCALE / (STORE_SMOKE_W * STORE_SMOKE_H);
      for (var i = 0; i < packets.length; i++) {
        var p = packets[i];
        fluid.splat(0.5 + p.x * RIG_EXHAUST_SCALE / STORE_SMOKE_W, 0.25 + p.y * RIG_EXHAUST_SCALE / STORE_SMOKE_H,
          p.vx * 2 * run.units, p.vy * 2 * run.units, p.color, p.radius * radius * Math.min(1, t * 3));
      }
    } else {
      // Stock normally cuts out at rest. Rev it without moving the tracks.
      var heavy = smokeHeavyOn(), rate = smokeTune.diesel_rate_moving * throttle * 2;
      var dye = heavy ? { r: SMOKE_HEAVY.r, g: SMOKE_HEAVY.g, b: SMOKE_HEAVY.b } :
        { r: smokeTune.diesel_color_r, g: smokeTune.diesel_color_g, b: smokeTune.diesel_color_b };
      if (heavy) rate *= SMOKE_HEAVY.dye_gain * SMOKE_HEAVY.rate_mul * smokeTune.diesel_color_r;
      run.source = dye;
      fluid.splat(0.5, 0.25 + smokeTune.diesel_source_lift / STORE_SMOKE_H,
        Math.sin(t * smokeTune.diesel_shed_freq) * 4 - 2, 12 * throttle,
        { r: rate * dye.r, g: rate * dye.g, b: rate * dye.b }, 0.044 * (heavy ? SMOKE_HEAVY.radius_mul : 1));
    }
    fluid.step(RIG_EXHAUST_DT);
  }

  function storeExhaustFrame() {
    var el = p3El.desk.querySelector('.store-test-bay canvas');
    if (!el || !el.testRun) return;
    var run = el.testRun, target = (performance.now() - run.start) / 1000;
    if (run.reduced) target = Math.min(1.5, target);
    // Bound catch-up on slow frames. A fresh selection always gets one
    // clear frame, then the first puff within a single source tick.
    var steps = Math.min(2, Math.floor((target - run.time) / RIG_EXHAUST_DT));
    if (steps < 1 && el.width === el.clientWidth * 2 && el.height === el.clientHeight * 2) return;
    if (steps > 0 && !run.time) storeExhaustPrime(run);
    for (var n = 0; n < steps; n++) {
      run.time += RIG_EXHAUST_DT;
      storeExhaustStep(run);
    }
    storeExhaustPaint(el, run);
  }

  // No WebGL float textures (or a lost context). Still show the selected
  // palette leaving the same outlet without touching the mine's CPU solver.
  function storeExhaustPuffs(g, run) {
    var colors = run.def.recipe || smokeHeavyOn() ? run.def.colors : ['#b6aba0','#837e76'];
    for (var i = 0; i < 48; i++) {
      var age = (run.time + i / 24) % 2;
      if (age > run.time) continue;
      var x = 44 - age * 5 + Math.sin(i * 1.7 + age * 4) * age * 3;
      var y = 40 - age * 22, r = 1.6 + age * 6;
      var puff = g.createRadialGradient(x, y, 0, x, y, r);
      var color = colors[Math.floor((run.time - age + 0.001) * 2) % colors.length];
      puff.addColorStop(0, color);
      puff.addColorStop(1, color + '00');
      g.fillStyle = puff; g.globalAlpha = 0.72 - age * 0.36;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    g.globalAlpha = 1;
  }

  // Cache the two stationary layers while the desk stays open. Only
  // the smoke between them and the light at the mouth change per tick.
  function storeExhaustLayers(el, w, h) {
    el.width = w; el.height = h;
    el.back = document.createElement('canvas');
    el.rig = document.createElement('canvas');
    el.back.width = el.rig.width = w;
    el.back.height = el.rig.height = h;
    var g = el.back.getContext('2d'), scale = Math.min(h / 72, w / 69);
    var left = 56 - w / (2 * scale), right = 112 - left, top = 72 - h / scale;
    g.setTransform(scale, 0, 0, scale, -left * scale, -top * scale);
    var light = g.createRadialGradient(55, 54, 4, 55, 54, 64);
    light.addColorStop(0, '#354a4d'); light.addColorStop(1, '#0b151a');
    g.fillStyle = light;
    g.fillRect(left, top, right - left, 72 - top);
    g.fillStyle = 'rgba(160,204,191,.09)';
    for (var x = 56; x < right; x += 8) {
      g.fillRect(x, top, 0.18, 65 - top); g.fillRect(112 - x, top, 0.18, 65 - top);
    }
    for (var y = 65; y > top; y -= 8) g.fillRect(left, y, right - left, 0.18);
    // Height marks stamped into the sides of the bay.
    g.fillStyle = 'rgba(182,204,194,.36)';
    for (var tick = 0; tick <= 14; tick++) {
      var len = tick % 4 ? 1 : 2.5;
      g.fillRect(left + 2, 57 - tick * 4, len, 0.32);
      g.fillRect(right - 2 - len, 57 - tick * 4, len, 0.32);
    }
    g.fillStyle = '#0e171b'; g.fillRect(left, 65, right - left, 7);
    g.fillStyle = '#768886'; g.fillRect(left, 65, right - left, 0.65);
    g.fillStyle = '#354448'; g.fillRect(left, 65.65, right - left, 1.6);
    g.save();
    g.transform(1, 0, -0.65, 1, 45, 0);
    g.fillStyle = '#bb9558';
    for (var mark = 0; mark < 4; mark++) {
      g.fillRect(left + 3 + mark * 4, 68, 2, 2.5);
      g.fillRect(right - 5 - mark * 4, 68, 2, 2.5);
    }
    g.restore();
    var rig = el.rig.getContext('2d');
    el.bayTransform = g.getTransform();
    rig.setTransform(el.bayTransform);
    // The bay fits the cab to a fixed height. Keep the track centre at
    // x=51 so the stack stays under the smoke emitter.
    drawShopDrill(rig, drillArtTier(upgrades.drillLevel), 51 + 11 / RIG_BODY_SCALE, 52.3, 45, 28, -0.2);
  }

  function storeExhaustPaint(el, run) {
    var w = el.clientWidth * 2, h = el.clientHeight * 2;
    if (!w || !h) return;
    if (!el.back || el.width !== w || el.height !== h) storeExhaustLayers(el, w, h);
    var g = el.getContext('2d');
    g.drawImage(el.back, 0, 0);
    if (run.time) {
      g.save();
      g.setTransform(el.bayTransform);
      if (storeSmokeFluid) storeSmokeFluid.render(g, 44 - 70, 40 - 67.5, 140, 90);
      else storeExhaustPuffs(g, run);
      g.restore();
    }
    g.drawImage(el.rig, 0, 0);
    // Bridge the few pixels between the broad fluid source and pipe lip
    // with the current injected dye, including Prismatic's changing hue.
    if (run.source && storeSmokeFluid) {
      var c = run.source, k = 230 / Math.max(0.001, c.r, c.g, c.b);
      var rgb = [Math.round(c.r * k), Math.round(c.g * k), Math.round(c.b * k)].join(',');
      var core = g.createRadialGradient(0, 0, 0, 0, 0, 2.3);
      core.addColorStop(0, 'rgba(' + rgb + ',0.74)');
      core.addColorStop(1, 'rgba(' + rgb + ',0)');
      g.save();
      g.setTransform(el.bayTransform);
      g.globalAlpha = Math.min(1, run.time * 6);
      g.translate(44, 40); g.scale(1, 3);
      g.fillStyle = core;
      g.fillRect(-3, -3, 6, 3);
      g.restore();
    }
  }
