  /* ---- Scene loading: freeze play while the destination becomes drawable ---- */
  var gameLoadingWorldDetail = '';
  var gameLoadingAssetsReady = false;
  var gameLoadingWorkPending = false;
  var gameLoadingGeneration = 0;
  var gameLoadingPauseReason = '';
  var gameLoadingFirstReadyAt = 0;
  var gameLoadingFence = null;
  var LOADING_COMPLETE_FRAMES = 6;
  var gamePhysicsBlocked = false;
  // First-use driver compilation can exceed the former eight-second gate.
  var PHYSICS_GPU_STARTUP_MS = 60000;

  // Phones and tablets must be playable from the normal link, including
  // embedded browsers without WebGPU. Keep desktop's strict solver checks.
  // On mobile both programs share one startup budget so a slow second
  // compiler can't strand a player after the first one finally finishes.
  var MOBILE_PHYSICS_STARTUP_MS = 6000;
  function loadingWaterGPURequired() {
    return !isMobile && USE_WEBGPU_LIQUID && !/[?&]cpuwater=1(?:&|$)/i.test(location.search);
  }
  function loadingFireGPURequired() {
    return ENABLE_BATH && loadingWaterGPURequired() && !/[?&]cpufire=1(?:&|$)/i.test(location.search);
  }
  function loadingPhysicsFailure(id, detail) {
    var message = (id === 'fire' ? 'Fire' : 'Water') + ' physics could not continue on WebGPU. ' + detail +
      ' Check that browser hardware acceleration is enabled, then reload.';
    if (window.SluiceLoading && !window.SluiceLoading.active()) beginSceneLoading('GPU physics unavailable', false);
    gamePhysicsBlocked = true;
    introPhase = 'blocked';
    clearLoadingInput();
    if (window.SluiceAudio) window.SluiceAudio.setPaused(true);
    window.__bootErr = message;
    if (window.SluiceLoading) window.SluiceLoading.fail(message, id);
    return false;
  }

  function loadingTask(id, state, detail, counts, caption) {
    if (window.SluiceLoading) window.SluiceLoading.task(id, state, detail, counts, caption);
  }

  // Count programs selected for this device. Reserve two checks for the
  // solver verification and the shared graphics programs that follow it.
  var waterProgramBatch = null;
  function loadingWaterPrograms(done, total, pending) {
    // Only the final outstanding program has an unambiguous wait of its own.
    var now = performance.now();
    if (done === 0) waterProgramBatch = { start: now, detail: '' };
    if (done === total - 1) {
      waterProgramBatch.last = pending;
      waterProgramBatch.since = now;
    }
    if (done === total && waterProgramBatch.last) {
      waterProgramBatch.detail = ' Program batch: ' + Math.round(now - waterProgramBatch.start) +
        ' ms. Last program pending alone: ' + waterProgramBatch.last + ' for ' +
        Math.round(now - waterProgramBatch.since) + ' ms.';
    }
    var detail = done === total ? 'Checking the water solver.' :
      /^snow/.test(pending) ? 'Preparing snow physics.' :
      /Boundary/.test(pending) ? 'Preparing flow around terrain.' :
      /collide|fallback/i.test(pending) ? 'Preparing water collisions.' :
      /surf|lake|render/i.test(pending) ? 'Preparing waves and reflections.' :
      'Compiling water physics.';
    loadingTask('water', 'running', detail, { done: done, total: total + 2, unit: 'checks',
      programs: { done: done, total: total, unit: 'programs' }, pending: pending });
  }

  function clearLoadingFence() {
    if (gameLoadingFence) {
      for (var i = 0; i < gameLoadingFence.gl.length; i++) {
        var item = gameLoadingFence.gl[i];
        try { item.gl.deleteSync(item.sync); } catch (e) {}
      }
    }
    gameLoadingFence = null;
  }

  function clearLoadingInput() {
    for (var k in keys) keys[k] = false;
    dpad.left = dpad.right = dpad.up = dpad.down = false;
    touch.active = false;
    player.thrusting = false;
  }

  function requireWaterGPU() {
    if (!gameLoadingAssetsReady || (liquidWGPU && liquidWGPU.simActive && !liquidWGPU.failed)) return true;
    if (isMobile) {
      // Still preparing: lateLoadingGPU hands over once it is ready.
      if (liquidWGPU && !liquidWGPU.simActive && !liquidWGPU.failed) return true;
      // A browser can discard the device while the phone is locked. The
      // CPU owns inventory and the latest synchronized particle positions.
      // Stop all shared-device work before stepping those same arrays, then
      // ask for a new device: the CPU cannot keep a lake at its real speed.
      if (liquidWGPU) {
        hearthFireCancel();
        abandonLoadingGPU(liquidWGPU);
        liquidStepAcc = liquidPendingDt = 0;
        liquidFrozenAll = false;
        if (window.SluiceLoading) window.SluiceLoading.environment({ water: 'CPU', fire: 'CPU' });
        retryLoadingGPU();
      }
      return true;
    }
    if (!worldSnowEnabled && !loadingWaterGPURequired()) return true;
    return loadingPhysicsFailure('water', 'The GPU water solver is unavailable.');
  }
  function requireFireGPU() {
    if (!gameLoadingAssetsReady || (hearthFireGPU && hearthFireGPU.available && !hearthFireGPU.failed)) return true;
    if (isMobile && hearthFireGPU) {
      hearthFireCancel();
      if (window.SluiceLoading) window.SluiceLoading.environment({ fire: 'CPU' });
    }
    if (!loadingFireGPURequired()) return true;
    return loadingPhysicsFailure('fire', 'The GPU fire solver is unavailable.');
  }

  function beginSceneLoading(label, hasWork) {
    gameLoadingGeneration++;
    introPhase = 'warmup';
    rainDryWorld = null; // building a room lays tiles without reporting each
    resetFrameRateReadout();
    introSettledFrames = 0;
    introWarmupFramesRun = 0;
    gameLoadingFirstReadyAt = 0;
    clearLoadingFence();
    terrainWarmupFrames = 3;
    clearLoadingInput();
    if (window.SluiceLoading) {
      window.SluiceLoading.begin(label, gameLoadingAssetsReady ? 'scene' : 'boot', hasWork);
      window.SluiceLoading.environment({ version: GAME_VERSION, graphics: window.gm ? gm.activePreset : 'initializing',
        gridCells: COLS * TOTAL_ROWS, particleLimit: LIQUID_MAX_PARTICLES,
        canvas: canvas.width + 'x' + canvas.height, water: liquidWGPU && liquidWGPU.simActive ? 'WebGPU' : 'CPU or initializing' });
    }
    if (!hasWork) loadingTask('scene', 'running', 'Preparing terrain, clouds, water, and scenery at the destination.', null, label);
    if (window.SluiceAudio) window.SluiceAudio.setPaused(true);
  }

  // Two animation frames let the browser paint the opaque cover before any
  // synchronous world generation. Never perform that work in a click handler.
  function queueSceneLoading(label, work, prepare) {
    // The art bench builds on DOMContentLoaded and needs synchronous state.
    if (!window.SluiceLoading) {
      work(prepare && prepare());
      if (!gameRafId) gameRafId = demoActivity.requestFrame(function (t) { lastTime = t; loop(t); });
      return;
    }
    beginSceneLoading(label, true);
    loadingTask('world', 'running', label + '.', null, label);
    gameLoadingWorkPending = true;
    var ticket = gameLoadingGeneration;
    function failed(e) {
      gameLoadingWorkPending = false;
      window.__bootErr = String(e) + '\n' + (e.stack || '');
      window.SluiceLoading.fail(e, 'world');
      console.error('Scene preparation failed:', e);
    }
    demoActivity.requestFrame(function () {
      if (ticket !== gameLoadingGeneration) return;
      // Read the save on the first of the two existing frames. The browser
      // can then show the correct action before init occupies the next frame.
      var input;
      try { if (prepare) input = prepare(); } catch (e) { failed(e); return; }
      demoActivity.requestFrame(function () {
        if (ticket !== gameLoadingGeneration) return;
        try {
          work(input);
          steadyWorld();
          loadingTask('world', 'done', (gameLoadingWorldDetail || label) + '. ' + COLS + ' columns x ' + TOTAL_ROWS + ' rows.');
          gameLoadingWorldDetail = '';
          gameLoadingWorkPending = false;
          if (!gameRafId) gameRafId = demoActivity.requestFrame(function (t) { lastTime = t; loop(t); });
        } catch (e) { failed(e); }
      });
    });
  }

  // Optional visual assets settle on success OR fallback. A broken font,
  // missing moon map or unavailable GPU must never strand the loading screen.
  function loadingBounded(promise, ms, onTimeout) {
    return new Promise(function (resolve) {
      var ended = false;
      function done() { if (ended) return; ended = true; clearTimeout(timer); resolve(); }
      var timer = setTimeout(function () { if (onTimeout) onTimeout(); done(); }, ms);
      Promise.resolve(promise).then(done, done);
    });
  }
  // Some embedded mobile browsers expose a GPU stub which throws
  // synchronously when asked for an adapter, before returning a promise.
  function createWaterGPU() {
    if (!USE_WEBGPU_LIQUID || /[?&]cpuwater=1/i.test(location.search) || !window.LiquidWGPU || (isMobile && !navigator.gpu)) return null;
    try { return window.LiquidWGPU.create(liquidWGPUOpts()); }
    catch (gpuError) {
      if (!isMobile) throw gpuError;
      return null;
    }
  }
  var waterGPURetries = 0;
  function retryLoadingGPU() {
    if (waterGPURetries >= 3) return;
    waterGPURetries++;
    setTimeout(function () {
      if (liquidWGPU) return;
      liquidWGPU = createWaterGPU();
      lateLoadingGPU(liquidWGPU);
    }, 400);
  }
  // A phone whose water programs miss the startup budget begins on the CPU
  // solver and hands over the moment they are ready. Giving up instead left
  // it, for the whole visit, on a solver too slow to keep water at its speed.
  function lateLoadingGPU(water) {
    if (!water || liquidWGPU !== water) return;
    function settled() {
      if (liquidWGPU !== water) return;
      if (!water.simActive || water.failed) { abandonLoadingGPU(water); return; }
      if (window.SluiceLoading) window.SluiceLoading.environment({ water: 'WebGPU, joined late' });
    }
    Promise.resolve(water.readyPromise).then(settled, settled);
  }
  function abandonLoadingGPU(water) {
    if (!water || liquidWGPU !== water) return;
    var jello = jelloWGPU, smoke = smokeWGPU;
    smokeWGPURetire();
    liquidWGPU = jelloWGPU = smokeWGPU = backdropGPU = null;
    function dispose() {
      water.failed = true;
      if (jello) { jello.failed = true; jello.simActive = false; }
      if (smoke) smoke.failed = true;
      try { if (smoke && smoke.dispose) smoke.dispose(); } catch (e) {}
      try { water.dispose(); } catch (e) {}
    }
    dispose();
    // Initialization may still be waiting for a device. Dispose again once
    // it and its dormant shared-device checks settle, including any canvas
    // allocated after the timeout. These promises never hold up the player.
    Promise.resolve(water.readyPromise).then(function () {
      return loadingBounded(Promise.all([
        jello && jello.readyPromise, smoke && smoke.readyPromise
      ]), 1000);
    }, function () {}).then(dispose, dispose);
  }

  // Each optional gate reports whether the real asset settled or a fallback won.
  // Late promise completion never overwrites the recorded timeout outcome.
  function loadingAsset(id, promise, ms, verify, onTimeout) {
    return new Promise(function (resolve) {
      var ended = false;
      function done(error, timeout) {
        if (ended) return;
        ended = true; clearTimeout(timer);
        if (timeout && onTimeout) onTimeout();
        var outcome = verify();
        if (outcome.required && (error || !outcome.ok)) {
          loadingPhysicsFailure(id, (timeout ? 'Startup exceeded ' + ms / 1000 + ' s. ' : error ? String(error) + '. ' : '') + outcome.detail);
          resolve();
          return;
        }
        loadingTask(id, error || !outcome.ok ? 'fallback' : 'done',
          (timeout ? 'Timed out after ' + ms / 1000 + ' s. ' : error ? String(error) + '. ' : '') + outcome.detail);
        resolve();
      }
      var timer = setTimeout(function () { done('timeout', true); }, ms);
      Promise.resolve(promise).then(function () { done(null, false); }, function (e) { done(e, false); });
    });
  }
  function prepareLoadingAssets() {
    function fontReady(id, spec) {
      loadingTask(id, 'running', 'Loading and checking ' + spec + '.');
      var loaded = false;
      var font = document.fonts ? document.fonts.load(spec).then(function (faces) {
        loaded = faces.length > 0;
        consoleBaySigs.length = 0;
      }) : Promise.resolve();
      return loadingAsset(id, font, 5000, function () {
        return { ok: loaded, detail: loaded ? spec + ' available.' : 'Using the browser monospace fallback.' };
      });
    }
    var water = liquidWGPU;
    loadingTask('moon', 'running', 'Loading and decoding assets/images/moon.jpg.');
    // The procedural moon is already drawable. Fetch the texture in parallel,
    // but never hold terrain and shader preparation behind decorative art.
    function moonReady() {
      loadingTask('moon', moonImageReady ? 'done' : 'fallback', moonImageReady ?
        'Moon image decoded: ' + moonTexW + 'x' + moonTexH + '.' :
        'Using the procedural moon disc. The texture will appear when available.');
    }
    Promise.resolve(moonImagePromise).then(moonReady, moonReady);
    loadingTask('fire', 'running', 'Waiting for the shared water GPU device.');
    var deadline = performance.now() + MOBILE_PHYSICS_STARTUP_MS;
    function remaining() { return isMobile ? Math.max(0, deadline - performance.now()) : PHYSICS_GPU_STARTUP_MS; }
    // The smoke, sky and mountain programs compile on the same device. Settle
    // them here too, so the scene warms up with the engines it will play with.
    var smoke = smokeWGPU, backdrop = backdropGPU;
    var backends = water && water.readyPromise.then(function () {
      var pending = [];
      if (smoke) pending.push(['smoke', smoke.readyPromise]);
      if (backdrop) pending.push(['sky and mountains', backdrop.readyPromise]);
      var total = pending.length;
      function update() {
        if (!pending.length) return;
        loadingTask('water', 'running', 'Preparing ' + pending.map(function (p) { return p[0]; }).join(', ') + '.',
          { done: total - pending.length, total: total, unit: 'effects', effects: true });
      }
      update();
      return Promise.all(pending.map(function (item) {
        return item[1].then(function () {
          pending.splice(pending.indexOf(item), 1);
          update();
        });
      }));
    });
    var waterLate = false;
    var waterReady = loadingAsset('water', backends, remaining(), function () {
      var gpu = water && liquidWGPU === water && water.simActive && !water.failed;
      if (!gpu && isMobile && !waterLate) abandonLoadingGPU(water);
      var cpuRequested = /[?&]cpuwater=1/i.test(location.search) || !USE_WEBGPU_LIQUID;
      if (window.SluiceLoading) window.SluiceLoading.environment({ water: gpu ? 'WebGPU' : 'CPU' });
      return { ok: gpu || cpuRequested, required: loadingWaterGPURequired(), detail: gpu ? 'WebGPU water solver ready.' +
        (waterProgramBatch ? waterProgramBatch.detail : '') : cpuRequested || isMobile ? 'CPU water solver selected.' : 'The GPU water solver did not become ready.' };
    }, function () {
      waterLate = isMobile;
      if (waterLate) lateLoadingGPU(water); else abandonLoadingGPU(water);
    });
    // Fire compilation depends on water's device. Its own bounded deadline
    // starts after that dependency settles, rather than expiring alongside it.
    var fireReady = waterReady.then(function () {
      if (!water || water !== liquidWGPU || !water.available || water.failed) {
        hearthFireCancel();
        if (loadingFireGPURequired()) {
          loadingPhysicsFailure('fire', 'No shared GPU device is available.');
          return;
        }
        if (window.SluiceLoading) window.SluiceLoading.environment({ fire: 'CPU' });
        loadingTask('fire', 'fallback', 'Using the CPU fire fallback. No shared GPU device is available.');
        return;
      }
      if (!hearthFireGPU || !hearthFireGPU.startup) loadingTask('fire', 'running', 'Compiling and warming the combustion solver.');
      return loadingAsset('fire', hearthFireReady, remaining(), function () {
        var ready = hearthFireGPU && hearthFireGPU.available && !hearthFireGPU.failed;
        if (!ready && isMobile && hearthFireGPU) hearthFireCancel();
        if (window.SluiceLoading) window.SluiceLoading.environment({ fire: ready ? 'WebGPU' : loadingFireGPURequired() ? 'unavailable' : 'CPU selected' });
        var startup = hearthFireGPU && hearthFireGPU.startup;
        return { ok: !!ready, required: loadingFireGPURequired(), detail: ready ? 'WebGPU combustion ready.' +
          (startup ? ' Startup: ' + startup.elapsedMs + ' ms; program times (ms): ' + JSON.stringify(startup.timings) + '.' : '') :
          /[?&]cpufire=1(?:&|$)/i.test(location.search) ? 'CPU fire solver explicitly selected.' :
          isMobile ? 'Using CPU fire.' :
          hearthFireGPU && hearthFireGPU.errors.length ? hearthFireGPU.errors.join('; ') : 'The GPU fire solver did not become ready.' };
      }, hearthFireCancel);
    });
    return Promise.all([
      fireReady,
      fontReady('font-regular', '400 14px "Commit Mono"'),
      fontReady('font-bold', '700 24px "Commit Mono"'),
      waterReady
    ]).then(function () {
      moonReady();
      gameLoadingAssetsReady = true;
      introSettledFrames = 0;
      loadingTask('scene', 'running', 'Preparing terrain, clouds, water, and scenery at the destination.');
    });
  }

  // Count resident water only. The pool also holds snow, oil and minerals.
  // Particle moves don't change the total and don't require a GPU readback.
  var loadingWaterSeq = -1, loadingWaterSlots = -1, loadingWaterCount = 0;
  function loadingWaterParticles() {
    if (loadingWaterSeq !== liquidMutationSeq || loadingWaterSlots !== liquidCount) {
      loadingWaterSeq = liquidMutationSeq;
      loadingWaterSlots = liquidCount;
      loadingWaterCount = 0;
      for (var i = 0; i < liquidCount; i++) if (liquidType[i] === 0) loadingWaterCount++;
    }
    return loadingWaterCount;
  }

  function loadingCacheCounts() {
    // Count exactly what drawTerrainChunks needed. Fully dark chunks can
    // stay unpainted even after the visible scene is complete.
    var total = terrainVisibleThisFrame;
    var ready = total - terrainChunkPendingThisFrame;
    var clouds = 0, cloudTotal = 0;
    if (!PERF_DISABLE_NIGHTSKY && !PERF_DISABLE_WEATHER && weatherTune.enabled && cam.y < SKY_ROWS * TILE && weather.cov >= 0.02 && cloudSprites) {
      for (var i = 0; i < cloudSprites.length; i++) for (var j = 0; j < cloudSprites[i].length; j++) {
        cloudTotal++;
        var sprite = cloudSprites[i][j];
        if (sprite.ready && !sprite.dirty && !sprite.recolorDirty) clouds++;
      }
      cloudTotal++;
      if (!veilTile.dirty && !veilTile.recolorDirty) clouds++;
    }
    var frames = Math.min(LOADING_COMPLETE_FRAMES, introSettledFrames);
    var water = bathMode ? null : loadingWaterParticles();
    return {
      detail: ready + '/' + total + ' terrain chunks; ' + clouds + '/' + cloudTotal + ' cloud images; ' +
        frames + '/' + LOADING_COMPLETE_FRAMES + ' complete frames.' + (water === null ? '' : ' ' + water + ' water particles.'),
      counts: { done: ready + clouds + frames, total: total + cloudTotal + LOADING_COMPLETE_FRAMES, unit: 'checks',
        waterParticles: water,
        frames: { done: frames, total: LOADING_COMPLETE_FRAMES, unit: 'frames' },
        terrain: { done: ready, total: total, unit: 'chunks' },
        clouds: { done: clouds, total: cloudTotal, unit: 'images' } } };
  }
  function loadingSceneTask(state, detail) {
    var cache = loadingCacheCounts();
    loadingTask('scene', state, cache.detail + (detail || ''), cache.counts);
  }

  function loadingCloudsReady() {
    if (PERF_DISABLE_NIGHTSKY || PERF_DISABLE_WEATHER || !weatherTune.enabled ||
        cam.y >= SKY_ROWS * TILE || weather.cov < 0.02) return true;
    if (!cloudSprites) return false;
    for (var c = 0; c < cloudSprites.length; c++) {
      for (var v = 0; v < cloudSprites[c].length; v++) {
        var sprite = cloudSprites[c][v];
        if (!sprite.ready || sprite.dirty || sprite.recolorDirty) return false;
      }
    }
    return !veilTile.dirty && !veilTile.recolorDirty;
  }

  function startLoadingFence() {
    var fence = gameLoadingFence = { gpuDone: true, gl: [], at: performance.now(), frames: 0, warnings: [], total: 0, completed: 0 };
    loadingTask('fence', 'running', 'Waiting for submitted graphics work to finish.');
    var water = liquidWGPU;
    if (water && water.queue && !water.failed) {
      fence.gpuDone = false; fence.total++;
      try {
        loadingBounded(water.queue.onSubmittedWorkDone().catch(function (e) { fence.warnings.push('WebGPU: ' + e); }), 2000, function () { fence.warnings.push('WebGPU queue wait exceeded 2 s.'); }).then(function () { fence.gpuDone = true; fence.completed++; });
      } catch (e) { fence.gpuDone = true; fence.completed++; fence.warnings.push(String(e)); }
    }
    var contexts = [smokeProbeGL(), rigExhaustGL(), skyGL, mtnGPU && !mtnGPUFailed ? mtnGPU.gl : null];
    for (var i = 0; i < contexts.length; i++) {
      var gl = contexts[i];
      if (!gl || !gl.fenceSync || gl.isContextLost()) continue;
      try {
        var sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) { fence.gl.push({ gl: gl, sync: sync }); fence.total++; }
        gl.flush();
      } catch (e) {}
    }
  }
  function loadingFenceReady() {
    var fence = gameLoadingFence;
    fence.frames++;
    for (var i = fence.gl.length - 1; i >= 0; i--) {
      var item = fence.gl[i], status;
      try { status = item.gl.clientWaitSync(item.sync, 0, 0); } catch (e) {}
      if (status !== item.gl.TIMEOUT_EXPIRED || performance.now() - fence.at > 2000) {
        if (status !== item.gl.ALREADY_SIGNALED && status !== item.gl.CONDITION_SATISFIED) fence.warnings.push('WebGL queue wait failed or exceeded 2 s.');
        fence.completed++;
        try { item.gl.deleteSync(item.sync); } catch (e) {}
        fence.gl.splice(i, 1);
      }
    }
    var ready = fence.gpuDone && !fence.gl.length && fence.frames >= 2;
    loadingTask('fence', ready ? (fence.warnings.length ? 'fallback' : 'done') : 'running',
      fence.completed + '/' + fence.total + ' graphics queues settled; ' + Math.min(2, fence.frames) + '/2 presentation frames.' +
      (fence.warnings.length ? ' ' + fence.warnings.join(' ') : ''),
      { done: fence.completed + Math.min(2, fence.frames), total: fence.total + 2, unit: 'checks' });
    return ready;
  }

  // Residency normally trickles in on maintenance clocks. Drain those batches
  // under the cover, without advancing weather, thaw, drainage or the clock.
  // A quiet pass means every nearby particle that fits is already drawable.
  // Explicit scene changes use this gate; ordinary residency continues in play.
  function prepareSceneMaterials() {
    var seq = liquidMutationSeq;
    mineralLiquidClock = 0;
    mineralLiquidTick(0);
    if (!bathMode && worldRainEnabled && !PERF_DISABLE_WATER && !PERF_DISABLE_WEATHER && weatherTune.enabled) {
      rainScan(0);
      if (worldSnowEnabled) snowScan(0, 0, true, true);
      updateParticleRain(0);
    }
    return seq === liquidMutationSeq;
  }

  // The restored world is ready before the GPU on most boots. Fill one
  // independent CPU cache per waiting frame. If the device finishes sooner,
  // normal rendering builds anything left, with no extra frame to wait for.
  var loadingCacheStep = 0;
  function primeLoadingCache() {
    if (loadingCacheStep === 0) treesUpdate(0);
    else if (loadingCacheStep === 1) {
      if (!bathMode && worldRainEnabled && !PERF_DISABLE_WATER && !PERF_DISABLE_WEATHER && weatherTune.enabled) rainDryReady();
    } else if (loadingCacheStep === 2) {
      buildPlanetSurface(canvas.width, canvas.height);
    } else {
      var layers = camLayerStack(), index = loadingCacheStep - 3;
      if (bathMode || PERF_DISABLE_CAVE_WALLS || index >= layers.length) return;
      getBiomeWallPattern(layers[index].name);
    }
    loadingCacheStep++;
  }

  // Called instead of gameplay, including while a focus pause is pending.
  // No rig physics, input, hazards, economy, autosave or clock ticks run here.
  function renderLoadingScene() {
    if (gameLoadingWorkPending || introPhase === 'revealing') return;
    if (!gameLoadingAssetsReady) { primeLoadingCache(); return; }
    clearLoadingInput();
    if (!gameLoadingFence) {
      // Keep the first destination frame while the hidden canvas exercises
      // effects. Redraw on resize, then validate six fresh frames after the
      // last test draw. No extra simulation ticks just to advance a draw list.
      if (shaderWarmState && !shaderWarmState.done && shaderWarmState.key === shaderWarmKey()) {
        prepareShaderWarmup();
        return;
      }
      updateCamera();
      treesUpdate(0);
      updateWeather(0);
      // Exercise the real advection/pressure passes while input is held. A zero
      // dt used to leave the first actual smoke simulation to the player's turn.
      updateSmoke(1 / 60);
      updateSurfacePondStreaming();
      var materialsReady = prepareSceneMaterials();
      updateLiquids(1 / 60);
      terrainWarmupFrames = 1;
      terrainVisibleThisFrame = terrainChunkPendingThisFrame = 0;
      render();
      // First-use GPU programs compile here, under the cover (046).
      if (prepareShaderWarmup()) {
        introSettledFrames = 0;
        loadingSceneTask('running');
        return;
      }
      // A surface-only warmup misses the art first exposed during takeoff.
      // Prepare the same viewport's planet and moon behind the loading cover.
      colourPlanetSurface(buildPlanetSurface(canvas.width, canvas.height));
      prepareMoonPhaseDisc();
      introWarmupFramesRun++;
      var ready = materialsReady && gameLoadingAssetsReady && terrainChunkPendingThisFrame === 0 && loadingCloudsReady();
      introSettledFrames = ready ? introSettledFrames + 1 : 0;
      if (ready && !gameLoadingFirstReadyAt) gameLoadingFirstReadyAt = performance.now();
      loadingSceneTask('running');
      // A complete frame can take more than 8 ms on a slower device. Require
      // consecutive complete frames, then wait for the actual GPU queues.
      if (introSettledFrames < LOADING_COMPLETE_FRAMES) return;
      loadingSceneTask(weatherBakeWorkerFailed ? 'fallback' : 'done', ' Planet and moon prepared.' +
        (weatherBakeWorkerFailed ? ' Cloud worker unavailable; images built on the main thread.' : ''));
      if (window.SluiceLoading) window.SluiceLoading.environment({ cloudWorker: weatherBakeWorkerFailed ? 'main-thread fallback' : 'available',
        graphics: window.gm ? gm.activePreset : 'default', canvas: canvas.width + 'x' + canvas.height });
      startLoadingFence();
      return;
    }
    // Stop submitting while the completed scene drains, then give the browser
    // two presentation opportunities. Never use a blocking GPU finish here.
    if (!loadingFenceReady()) return;
    clearLoadingFence();
    terrainWarmupFrames = 0;
    // Show the restored lunar view before lifting the loading cover.
    if (lunarActive) drawLunarScene(0);
    introPhase = 'revealing';
    var ticket = gameLoadingGeneration;
    function reveal() {
      if (ticket !== gameLoadingGeneration) return;
      clearLoadingInput();
      introPhase = 'done';
      lastTime = performance.now();
      if (gameLoadingPauseReason && !PAUSE_DISABLED) {
        gamePaused = true;
        playPerfPause(true, gameLoadingPauseReason);
        showPauseOverlay(gameLoadingPauseReason);
        gameLoadingPauseReason = '';
      }
      if (window.SluiceAudio) window.SluiceAudio.setPaused(gamePaused || mobileLandscapeBlocked);
    }
    if (window.SluiceLoading) window.SluiceLoading.finish(reveal);
    else reveal();
  }

  // Recovery and teleport destinations need the same material gate as boot.
  function prepareRecoveryScene() {
    if (introPhase !== 'done') return;
    // The destination can render before the next simulation frame.
    rocketWash.length = 0;
    resetWashJets();
    updateCamera();
    // A cached town can still have all of its water and snow parked elsewhere.
    // Recoveries need the material gate even when its terrain remains warm.
    beginSceneLoading('Returning to town');
  }
