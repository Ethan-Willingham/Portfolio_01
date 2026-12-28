  /* ====== PHONE TEST (?phonetest=1) ====== */
  // A slow phone cannot be profiled from a desk, so this lets the phone find
  // its own bottleneck. It plays a fresh, unsaved world, switches one part of
  // the game off at a time for about two seconds each, and shows the frame
  // rates on one screen to photograph. At the lake it also times the water by
  // itself: how many ms of GPU one second of it costs, which decides the rung
  // of PHONE_WATER (350) a phone can hold. A second pass (?phonetest=2, opened
  // by the first) repeats the drawing rows with smoke, sky and mountains on
  // the water's GPU device, which phones do not use by default.
  var phoneTest = (function () {
    var pass = +(/[?&]phonetest=([12])(?:&|$)/i.exec(location.search) || [0, 0])[1];
    if (!pass) return null;
    var SETTLE = 550, MEASURE = 1500, nothing = function () {}, kept = {}, rows = [], at = -1, mark = 0;
    var frames = 0, cpu = 0, behind = 0, behindN = 0, first = 0, last = 0, panel = null, done = false;

    var spot = null;
    function stand(x, y) {
      spot = { x: x, y: y }; drilling = null; cam.snap = true;
    }
    // Play is slowest on the move: the camera slides and the rig smokes. Drive
    // back and forth at a steady speed, turning once in every measurement.
    function drive(now) {
      if (!spot) stand(player.x, player.y);
      var part = now / MEASURE % 2, out = part < 1;
      player.x = player.renderX = spot.x + ((out ? part : 2 - part) - 0.5) * 180;
      player.y = player.renderY = spot.y;
      player.vx = out ? 120 : -120; player.vy = 0; player.dir = out ? 1 : -1;
      player.fuel = Math.max(player.fuel, 20);
    }
    // A lit pocket at the foot of a one-tile shaft, like a freshly dug mine.
    function mine() {
      var row = SKY_ROWS + 26, col = DECK_LEFT_COL - 9;
      for (var r = SKY_ROWS; r <= row; r++) for (var c = col - (r > row - 4 ? 5 : 0); c <= col + (r > row - 4 ? 5 : 0); c++) {
        var tile = world[r] && world[r][c];
        if (tile && tile.type !== 'foundation' && tile.type !== 'bedrock') { world[r][c] = null; markTerrainCleared(r, c, tile); }
      }
      stand(col * TILE, (row + 1) * TILE - PLAYER_H);
    }
    function lake() {
      var pond = surfacePonds[1] || surfacePonds[0];
      stand((pond.cL - 3) * TILE, SKY_ROWS * TILE - PLAYER_H);
    }
    function waterSet(lean, ticks, step, thrifty) {
      if (liquidWGPU) { liquidWGPU.leanSteps = lean; liquidWGPU.snowRate = ticks; liquidWGPU.stepScale = step; liquidWGPU.thrifty = !!thrifty; }
    }
    // The rung play starts on, and the last one it can fall back to.
    function rung(n) { if (liquidWGPU) { phoneEaseApply(n, 10); } }
    var coarse = { on: function () { rung(PHONE_WATER.length - 1); }, off: function () { rung(1); } };
    var mirror = { on: function () { kept.k = window.SluiceOptions.reflections; window.SluiceOptions.reflections = false; }, off: function () { window.SluiceOptions.reflections = kept.k; } };
    // Eight frames of 1/24 s handed over at once, then wait for the GPU.
    var busy = false, resume = false;
    function price() {
      var water = liquidWGPU, runs = [['desktop detail', 0, 3, 1], ['phone detail', 5, 1, 1, true], ['lightest', 5, 0.67, 2, true], ['water, no snow', 5, 0, 1, true]], n = 0;
      if (!water || !water.simActive || water.failed) return;
      busy = true; rows.push(['WATER, ms a second']);
      function next() {
        if (n >= runs.length) { waterSet(5, 1, 1, true); busy = false; mark = performance.now() + 400; return; }
        var r = runs[n++], i; waterSet(r[1], r[2] || 0.01, r[3], r[4]);
        for (i = 0; i < 2; i++) updateLiquids(1 / 24);
        water.queue.onSubmittedWorkDone().then(function () {
          var from = performance.now();
          for (i = 0; i < 8; i++) updateLiquids(1 / 24);
          return water.queue.onSubmittedWorkDone().then(function () { rows.push([r[0], (performance.now() - from) * 3]); next(); });
        }).catch(function () { busy = false; });
      }
      next();
    }
    var physics = { on: function () { kept.a = updateLiquids; updateLiquids = nothing; }, off: function () { updateLiquids = kept.a; } };
    var smoke = { on: function () { devSmokeEnabled = false; }, off: function () { devSmokeEnabled = true; } };
    var mountains = { on: function () { kept.d = drawSkyMountains; drawSkyMountains = nothing; }, off: function () { drawSkyMountains = kept.d; } };
    var sky = {
      on: function () { kept.e = drawNightSkyToScreen; drawNightSkyToScreen = function (y) { ctx.fillStyle = '#7fb0d8'; ctx.fillRect(0, 0, canvas.width, Math.max(0, y)); }; },
      off: function () { drawNightSkyToScreen = kept.e; }
    };
    var valley = {
      on: function () { kept.f = drawValley; kept.g = drawValleyFront; drawValley = drawValleyFront = nothing; },
      off: function () { drawValley = kept.f; drawValleyFront = kept.g; }
    };
    var scenery = {
      on: function () { kept.h = [drawSluice, drawStation, drawPumpPad, drawSurfaceGrassLine, drawTrees, drawBanyaExterior]; drawSluice = drawStation = drawPumpPad = drawSurfaceGrassLine = drawTrees = drawBanyaExterior = nothing; },
      off: function () { var h = kept.h; drawSluice = h[0]; drawStation = h[1]; drawPumpPad = h[2]; drawSurfaceGrassLine = h[3]; drawTrees = h[4]; drawBanyaExterior = h[5]; }
    };
    var water = { on: function () { kept.i = drawLiquids; drawLiquids = nothing; }, off: function () { drawLiquids = kept.i; } };
    var picture = { on: function () { kept.j = render; render = nothing; }, off: function () { render = kept.j; } };
    var plan = pass === 1 ? [
      ['TOWN', null, null], ['everything', null], ['no physics', physics], ['lightest water', coarse], ['no smoke', smoke],
      ['no mountains', mountains], ['no sky', sky], ['no valley art', valley], ['no buildings', scenery], ['no snow or water drawn', water],
      ['nothing drawn', picture], ['everything again', null],
      ['LAKE', null, lake], ['everything', null], ['no physics', physics], ['lightest water', coarse], ['no reflections', mirror], ['no water drawn', water], [null, null, price],
      ['MINE', null, mine], ['everything', null], ['no smoke', smoke], ['nothing drawn', picture]
    ] : [
      ['TOWN, SHARED GPU', null, null], ['everything', null], ['no smoke', smoke], ['no mountains', mountains], ['no sky', sky],
      ['MINE, SHARED GPU', null, mine], ['everything', null], ['no smoke', smoke]
    ];

    function say(text) {
      if (!panel) {
        panel = document.createElement('div');
        panel.style.cssText = 'position:fixed;left:8px;top:8px;z-index:200000;padding:8px 12px;background:#16202acc;color:#fff;' +
          'font:14px/1.35 "Commit Mono",monospace;white-space:pre;pointer-events:none;border-radius:4px;';
        document.body.appendChild(panel);
      }
      panel.textContent = text;
    }
    function store(value) {
      try { if (value === undefined) return JSON.parse(sessionStorage.getItem('sluice.phonetest') || '[]'); sessionStorage.setItem('sluice.phonetest', JSON.stringify(value)); } catch (e) {}
      return [];
    }
    function finish() {
      done = true;
      var all = (pass === 2 ? store() : []).concat(rows);
      if (pass === 1) {
        store(all);
        if (liquidWGPU && liquidWGPU.simActive && !liquidWGPU.failed) { location.replace(location.pathname + '?phonetest=2&gpusmoke=1&gpusky=1'); return; }
      }
      var device = liquidWGPU && liquidWGPU.device, info = (device && device.adapterInfo) || {};
      var head = 'Sluice ' + GAME_VERSION + ' phone test. Please send a screenshot of this page.\n' +
        'GPU ' + (info.vendor || '?') + ' ' + (info.architecture || '') + ' ' + (info.description || '') + '  canvas ' + canvas.width + 'x' + canvas.height +
        '  water ' + (liquidWGPU && liquidWGPU.simActive && !liquidWGPU.failed ? 'GPU' : 'CPU') + '  shared ' + (smokeWGPUDriving ? 'yes' : 'no') + '/' + (backdropActive() ? 'yes' : 'no') +
        '  cores ' + (navigator.hardwareConcurrency || '?') + '  memory ' + (navigator.deviceMemory || '?') + '\n';
      // One column per place, so a single landscape screenshot holds it all.
      var columns = [], title = '                         fps script  gpu';
      all.forEach(function (r) {
        if (r.length === 1) {
          if (!columns.length || !/^(MINE|WATER)/.test(r[0])) columns.push([title]);
          columns[columns.length - 1].push(r[0]);
          return;
        }
        columns[columns.length - 1].push(' ' + (r[0] + '                       ').slice(0, 22) + ('      ' + r[1].toFixed(r.length > 2 ? 1 : 0)).slice(-5) + (r.length > 2 ? ('      ' + r[2].toFixed(0)).slice(-6) + ('      ' + r[3].toFixed(0)).slice(-5) : ''));
      });
      gamePaused = true;
      var size = Math.max(7, Math.min(13, Math.floor(innerHeight / 21), Math.floor(innerWidth / (columns.length * 41 * 0.61))));
      panel.style.cssText = 'position:fixed;inset:0;z-index:200000;padding:6px 10px;background:#16202a;color:#fff;overflow:auto;' +
        'font:' + size + 'px/1.3 "Commit Mono",monospace;white-space:pre;';
      panel.textContent = head;
      var table = document.createElement('div');
      table.style.cssText = 'display:flex;gap:' + size * 1.6 + 'px;';
      columns.forEach(function (part) { var c = document.createElement('div'); c.textContent = part.join('\n'); table.appendChild(c); });
      panel.appendChild(table);
      window.__phoneTest = { rows: all, head: head };
    }
    function begin(now) {
      at++;
      while (at < plan.length && plan[at].length === 3) {
        if (plan[at][0]) rows.push([plan[at][0]]);
        if (plan[at][2]) { plan[at][2](); mark = now + 2600; }
        at++;
        if (busy) { resume = true; return; }
      }
      if (at >= plan.length) { finish(); return; }
      if (plan[at][1]) plan[at][1].on();
      mark = Math.max(mark, now) + SETTLE;
      frames = cpu = behind = behindN = 0;
      say('Phone test ' + pass + ' of 2: ' + (at + 1) + ' / ' + plan.length + '\nHold the phone sideways and leave this page open.');
    }
    var run = loop;
    loop = function (time) {
      if (done) return;
      if (busy) { gameRafId = demoActivity.requestFrame(loop); return; }
      var start = performance.now();
      if (resume) { resume = false; at--; begin(start); if (done) return; }
      if (introPhase === 'done') { startInPause = false; bootPauseFired = true; drive(start); }
      run(time);
      var now = performance.now();
      if (introPhase !== 'done') { mark = now + 2500; at = -1; return; }
      if (at < 0) { if (now > mark) { rung(1); begin(now); } else say('Phone test ' + pass + ' of 2: getting ready\nHold the phone sideways and leave this page open.'); return; }
      if (now < mark) { first = last = now; return; }
      frames++; cpu += now - start; last = now;
      var row = at;
      if (liquidWGPU && liquidWGPU.queue && !liquidWGPU.failed) liquidWGPU.queue.onSubmittedWorkDone().then(function () {
        if (row === at) { behind += performance.now() - now; behindN++; }
      }, nothing);
      if (now - mark < MEASURE) return;
      rows.push([plan[at][0], frames * 1000 / Math.max(1, last - first), cpu / frames, behindN ? behind / behindN : 0]);
      if (plan[at][1]) plan[at][1].off();
      begin(now);
    };
    return { pass: pass, rows: rows };
  })();
