// Run: PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs node tools/audio/test-sfx.mjs
// The harness owns and closes only its Chrome for Testing process.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const bank = JSON.parse(await readFile(path.join(root, 'assets/sfx/bank.json')));
const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.css': 'text/css', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
const server = createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (name === '/__sfx-test') {
      res.setHeader('Content-Type', 'text/html');
      return res.end('<!doctype html><body><button>Start audio</button><script src="/js/demo-activity.js"></script><script src="/js/audio.js"></script>');
    }
    const filename = path.resolve(root, '.' + name);
    if (!filename.startsWith(root)) { res.writeHead(403); return res.end(); }
    let data = await readFile(filename);
    // Wait for the production manifest on both pages, including the bathhouse.
    if (name === '/js/audio.js') data = Buffer.from(data.toString()
      .replace('  // ===== public API', '  window.__sfxFiles = Object.keys(SFX_MANIFEST).flatMap(sfxFiles);\n  // ===== public API')
      .replace('function playSfx(name, opts) {',
        'function playSfx(name, opts) { window.__sfxCalls.push({name:name, gain:opts && opts.gain, pan:opts && opts.pan, rate:opts && opts.rate});'));
    // Game state access exists only in this test server's response, never the shipped bundle.
    if (name === '/js/sluice.js') data = Buffer.from(data.toString().replace(/\}\)\(\);\s*$/, `
      window.__sfxGameTest = {
        state: function () { return { x: player.x, y: player.y, paused: gamePaused, drilling: !!drilling, shop: shopState, version: GAME_VERSION }; },
        place: function (depth) { player.x = 90 * TILE; player.y = (SKY_ROWS + depth) * TILE; player.vx = player.vy = 0; player.hull = getMaxHull(); player.fuel = maxFuel; shopState = 'closed'; shopOpen = false; audioUpdate(0.016); },
        drill: function (type) { var r = Math.floor(player.y/TILE) + 1, c = Math.floor(player.x/TILE); world[r][c] = {type:type, hp:1}; keys['ArrowDown'] = true; drilling = {r:r,c:c,timer:.8,hitTime:.8,dirVec:'d'}; },
        shopAudio: function () { shopState = 'floor'; audioUpdate(.016); shopState = 'closed'; },
        die: function () { gameOver = true; audioUpdate(.016); },
        revive: function () { gameOver = false; audioUpdate(.016); }
      };
      window.__sfxGameTest.contact = function (opts) {
        var r = SKY_ROWS + 12, c = 90;
        gameOver = gameWon = shopOpen = ledgerOpen = cargoManifestOpen = false; shopState = 'closed';
        keys = {}; dpad.left = dpad.right = dpad.up = dpad.down = false;
        drilling = null; hitPauseT = drillBlockMsgCool = 0;
        player.drillCooldownT = player.drillGlideT = player.slideAssistT = 0;
        player.slideTargetX = null; player.thrustSpool = player.jetBufferT = 0;
        player.onGround = player.onCeiling = player.onJello = false;
        player.airTime = 1; player.jelloGroundT = 0; player.hull = opts.lethal ? 1 : getMaxHull(); player.fuel = maxFuel;
        player.x = c * TILE + (TILE - PLAYER_W) / 2; player.y = r * TILE - PLAYER_H;
        player.vx = 0; player.vy = opts.vy || 0; cargo = [];
        for (var rr = r - 3; rr <= r; rr++) for (var cc = c - 2; cc <= c + 2; cc++) {
          world[rr][cc] = rr === r ? {type:'foundation', hp:999999} : null;
        }
        if (opts.vy) player.y -= 1;
        if (opts.dir) {
          while (cargoUsed() < maxCargo) cargo.push({type:'coal'});
          var tr = r, tc = c;
          if (opts.dir === 'Left') { tr = r - 1; tc--; player.x = c * TILE; }
          if (opts.dir === 'Right') { tr = r - 1; tc++; player.x = (c + 1) * TILE - PLAYER_W; }
          if (opts.dir === 'Up') { tr = r - 2; upgrades.vertLevel = 1; player.y = (r - 1) * TILE; }
          world[tr][tc] = {type:opts.type || 'coal', hp:3};
          keys['Arrow' + opts.dir] = true;
        }
        window.__sfxCalls = [];
        // Dev rigs now include Starfall. Exercise an unprotected landing
        // explicitly, without changing the production damage model.
        var oldDev = devMode, crossed = valley.found.crossed;
        if (opts.vy) { devMode = false; valley.found.crossed = false; }
        try { for (var i = 0; i < (opts.frames || 1); i++) { update(.016); audioUpdate(.016); } }
        finally { devMode = oldDev; valley.found.crossed = crossed; }
        return {calls:window.__sfxCalls, drilling:!!drilling, hull:player.hull, dead:gameOver,
          tile:opts.dir ? world[tr][tc] : null};
      };
      window.__sfxGameTest.flightInput = function (dirs, fuel) {
        gameOver = gameWon = shopOpen = ledgerOpen = cargoManifestOpen = false; shopState = 'closed';
        keys = {}; dirs.forEach(function (d) { keys['Arrow' + d] = true; });
        drilling = null; hitPauseT = 0; player.drillGlideT = 0; player.slideTargetX = null;
        player.x = 90 * TILE; player.y = (SKY_ROWS - 20) * TILE;
        player.vx = player.vy = player.thrustSpool = 0; player.fuel = fuel ? maxFuel : 0;
        player.hull = getMaxHull(); reserveFuel = 0;
        player.onGround = player.onJello = false;
        var original = SluiceAudio.flight, state;
        SluiceAudio.flight = function (st) { state = st; original(st); };
        window.__sfxCalls = [];
        try { for (var i = 0; i < 4; i++) { update(.016); updateRocketPlume(.016); audioUpdate(.016); } }
        finally { SluiceAudio.flight = original; }
        return {spool:state.spool, visible:rocketJetVisible(), calls:window.__sfxCalls};
      };
      window.__sfxGameTest.jetRelease = function () {
        window.__sfxGameTest.flightInput(['Up', 'Right'], true);
        keys.ArrowUp = false;
        var original = SluiceAudio.flight, state;
        SluiceAudio.flight = function (st) { state = st; original(st); };
        try { update(.016); updateRocketPlume(.016); audioUpdate(.016); }
        finally { SluiceAudio.flight = original; }
        return {spool:state.spool, visible:rocketJetVisible(), smoke:rocketIntensity,
          steering:player.lastMoveR, physicalSpool:player.thrustSpool};
      };
      window.__sfxGameTest.slimeScene = function (mode) {
        var r = SKY_ROWS + 10, c = 90;
        gameOver = gameWon = shopOpen = ledgerOpen = cargoManifestOpen = false; shopState = 'closed';
        drilling = null; player.drillGlideT = 0; player.fuel = maxFuel;
        player.x = (c + 2) * TILE - PLAYER_W / 2; player.y = (r - 2) * TILE - PLAYER_H;
        player.renderX = player.x; player.renderY = player.y;
        player.flightTilt = player.bodyTiltRender = 0; player.vx = player.vy = 0;
        player.onGround = player.onJello = false;
        player.thrusting = player.lastMoveU = mode === 'jet' || mode === 'wall';
        rocketIntensity = 1; slimeAudioGap = 0;
        cam.x = (c - 5) * TILE; cam.y = (r - 5) * TILE;
        jelloBodies.length = 0; jelloCount = 0; jelloAccum = 0;
        for (var rr = r - 4; rr <= r + 6; rr++) for (var cc = c - 7; cc <= c + 9; cc++) {
          world[rr][cc] = rr === r + 3 || (mode === 'wall' && rr === r - 1)
            ? {type:'foundation', hp:999999} : null;
        }
        var a = jelloBuildBody([{r:r,c:c},{r:r,c:c+1},{r:r+1,c:c},{r:r+1,c:c+1}]);
        var b = jelloBuildBody([{r:r,c:c+2},{r:r,c:c+3},{r:r+1,c:c+2},{r:r+1,c:c+3}]);
        if (mode === 'collision') { jelloShiftBody(b, TILE, 0); jelloLaunchBody(a, 190, 0); jelloLaunchBody(b, -190, 0); }
        if (mode === 'offscreen') { cam.x -= screenW * 4; }
        var contacts = 0, jetContacts = 0, ripple = jelloRippleHit, jet = slimeAudioJet;
        jelloRippleHit = function (body, k, speed, gain, cd) {
          if (gain === .5 && speed >= 95) contacts++;
          ripple(body, k, speed, gain, cd);
        };
        slimeAudioJet = function (body, x, y, force) { jetContacts++; jet(body, x, y, force); };
        window.__sfxCalls = [];
        try {
          for (var i = 0; i < 180; i++) { updateJello(1/60); slimeAudioUpdate(1/60); }
        } finally { jelloRippleHit = ripple; slimeAudioJet = jet; }
        var active = window.__sfxCalls.filter(function (s) { return s.name.indexOf('jello-') === 0; });
        // A resting pile must not turn solver micro-contacts into a soundtrack.
        player.thrusting = player.lastMoveU = false;
        for (var j = 0; j < 360; j++) { updateJello(1/60); slimeAudioUpdate(1/60); }
        window.__sfxCalls = [];
        for (var j = 0; j < 120; j++) { updateJello(1/60); slimeAudioUpdate(1/60); }
        return {active:active, settled:window.__sfxCalls, contacts:contacts, jetContacts:jetContacts, ripple:JELLO_RIPPLE};
      };
      window.__sfxGameTest.waterAudio = function () {
        var original = playerWaterCushion;
        window.__sfxCalls = [];
        try {
          playerWaterCushion = function () { return 1; }; audioUpdate(.1);
          playerWaterCushion = function () { return 0; }; audioUpdate(.1);
        } finally { playerWaterCushion = original; }
        return window.__sfxCalls;
      };
      window.__sfxGameTest.shaft = function (level, dt, gap) {
        window.__sfxGameTest.contact({});
        var r = SKY_ROWS + 12, c = 90, oldTier = upgrades.drillLevel;
        var ds = drillSfx(), progress = ds.setProgress, bites = [];
        upgrades.drillLevel = level;
        ds.stop(); drillSfxActive = false; drillAnim.stroke = null;
        player.x += 7; player.renderX = player.x; player.renderY = player.y;
        for (var i = 0; i <= 4; i++) {
          var mat = i === 1 ? 'stone' : 'dirt';
          world[r+i][c] = gap && i === 3 ? null : {type:mat, hp:ORES[mat].hp};
        }
        window.__sfxCalls = [];
        ds.setProgress = function (depth, wet, bite) {
          bites.push(bite); progress(depth, wet, bite);
        };
        keys.ArrowDown = true;
        try {
          for (var frame = 0; frame < 12 / dt; frame++) {
            update(dt); audioUpdate(dt); playerFxTick(); updateDrillAnim(dt);
            if (world[r+2][c]) continue;
            if (!gap && drilling && drilling.r === r+3 && drilling.timer < .7 * drilling.hitTime) break;
            if (gap) {
              keys.ArrowDown = false;
              if (player.onGround && player.y + PLAYER_H > (r+3.5)*TILE) break;
            }
          }
          keys.ArrowDown = false;
          update(dt);
          return {calls:window.__sfxCalls.map(function (s) { return s.name; }),
            released:SluiceAudio.sfxStatus().drill, aligning:bites[0] === 0,
            contact:bites.some(function (b) { return b > .9; })};
        } finally { ds.setProgress = progress; upgrades.drillLevel = oldTier; }
      };
      window.__sfxGameTest.tunnel = function (dir) {
        window.__sfxGameTest.contact({dir:dir, type:'dirt', frames:5});
        var r = SKY_ROWS + 12, c = 90, oldTier = upgrades.drillLevel;
        upgrades.drillLevel = 6;
        for (var cc = c - 12; cc <= c + 12; cc++) {
          world[r][cc] = {type:'foundation', hp:999999};
          world[r - 2][cc] = {type:'foundation', hp:999999};
          world[r - 1][cc] = cc === c ? null : {type:'dirt', hp:1};
        }
        var flight = SluiceAudio.flight, loop = SluiceAudio.sfxLoop;
        var spools = [], drive = [], digging = 0, gliding = 0, startX = player.x;
        SluiceAudio.flight = function (st) { spools.push(st.spool); flight(st); };
        SluiceAudio.sfxLoop = function (name, opts) { drive.push(name); loop(name, opts); };
        try {
          for (var i = 0; i < 180; i++) {
            // Exercise the transient airborne state that caused the leak.
            if (drilling || player.drillGlideT > 0) player.onGround = false;
            update(.016); audioUpdate(.016);
            if (drilling) digging++;
            if (player.drillGlideT > 0) gliding++;
          }
        } finally { SluiceAudio.flight = flight; SluiceAudio.sfxLoop = loop; upgrades.drillLevel = oldTier; }
        return {spools:spools, drive:drive, digging:digging, gliding:gliding, moved:Math.abs(player.x-startX)};
      };
    })();`));
    res.setHeader('Content-Type', types[path.extname(filename)] || 'application/octet-stream');
    res.end(data);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_FOR_TESTING || '/Users/ethan/.local/bin/agent-chrome-for-testing', headless: true,
    args: ['--enable-unsafe-webgpu', '--use-angle='+(process.platform==='win32'?'d3d11':process.platform==='darwin'?'metal':'vulkan'), '--mute-audio'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  await context.addInitScript(() => {
    window.__sfxCalls = [];
    window.__oscStarts = 0;
    window.__panNodes = [];
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) { window.__oscStarts++; return start.apply(this, args); };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function(dest, ...args) {
      if (this instanceof StereoPannerNode) window.__panNodes.push(this);
      if (dest === this.context.destination) {
        const analyser = this.context.createAnalyser(); analyser.fftSize = 2048;
        window.__meter = analyser;
        connect.call(analyser, dest);
        return connect.call(this, analyser, ...args);
      }
      return connect.call(this, dest, ...args);
    };
    window.__peak = () => { const a = new Float32Array(2048); window.__meter.getFloatTimeDomainData(a); return Math.max(...a.map(Math.abs)); };
  });
  const page = await context.newPage();
  const errors = [], missing = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.url().includes('/assets/sfx/') && !r.ok()) missing.push(r.url()); });
  await page.goto(origin + '/__sfx-test');
  await page.getByRole('button').click();
  const files = await page.evaluate(() => window.__sfxFiles);
  const roster = new Set(files);
  assert.equal(roster.size, bank.sounds.length, 'The recipe covers every production sound');
  for (const sound of bank.sounds) assert(roster.has(sound.file), sound.file);
  await page.waitForFunction(n => SluiceAudio.sfxLoadedCount() === n, files.length, { timeout: 60000 });
  assert.deepEqual(missing, []);
  const panel = await page.evaluate(() => {
    const click = SluiceAudio.playSfx('ui-click');
    return [!!click, !!SluiceAudio.playSfx('ui-click')];
  });
  assert.deepEqual(panel, [true,false], 'A control press sounds once, not once per input handler');
  console.log('Loaded all', files.length, 'variants through the production loader');
  const decode = await page.evaluate(async sounds => {
    const ctx = new OfflineAudioContext(1, 1, 24000), results = [];
    for (const s of sounds) {
      const buf = await ctx.decodeAudioData(await (await fetch('/assets/sfx/' + s.file)).arrayBuffer());
      const x = buf.getChannelData(0);
      let peak = 0, energy = 0, delta = 0, finite = true;
      for (let i=0; i<x.length; i++) { peak = Math.max(peak, Math.abs(x[i])); energy += x[i]*x[i]; finite &&= Number.isFinite(x[i]); if(i) delta = Math.max(delta, Math.abs(x[i]-x[i-1])); }
      results.push({ file: s.file, channels: buf.numberOfChannels, duration: buf.duration, peak, rms: Math.sqrt(energy/x.length), finite,
        onset: x.findIndex(v => Math.abs(v) > .002) / buf.sampleRate, seam: Math.abs(x[x.length-1]-x[0]), maxDelta: delta, loop: s.loop });
    }
    return results;
  }, bank.sounds);
  for (const s of decode) {
    assert(s.finite && s.channels === 1 && s.peak < .8 && s.rms > .0001, JSON.stringify(s));
    if (!s.loop) assert(s.onset < .04, 'Delayed transient: ' + JSON.stringify(s));
    if (s.loop) assert(s.seam <= s.maxDelta * 1.1, 'Loop edge spike: ' + s.file);
  }
  console.log('Decoded bank: mono, finite, non-silent, headroom retained, seamless loop edges');
  await page.evaluate(() => { SluiceAudio.setMusicVolume(0); SluiceAudio.setVolume(.6); });
  const pairs = await page.evaluate(() => {
    let previous = null, repeats = 0;
    for (let i=0;i<80;i++) { const v = SluiceAudio.playSfx('drill-break-stone'); if(v.src.buffer === previous) repeats++; previous = v.src.buffer; }
    return {repeats, count:SluiceAudio.sfxStatus().voices};
  });
  assert.equal(pairs.repeats, 0); assert(pairs.count <= 24);
  await page.waitForTimeout(1000);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().voices), 0);
  await page.evaluate(() => { SluiceAudio.sfx.drill.start('malachite'); SluiceAudio.sfx.drill.setProgress(.7); });
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().drill), 'crystal');
  assert(await page.evaluate(() => __peak()) > .002);
  await page.waitForTimeout(500);
  assert(await page.evaluate(() => __peak()) < .0001, 'Modal stranded the drill');
  await page.evaluate(() => SluiceAudio.sfx.drill.setProgress(.8));
  await page.waitForTimeout(100);
  assert(await page.evaluate(() => __peak()) > .002, 'Drill failed to wake');
  await page.evaluate(() => SluiceAudio.setPaused(true));
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().drill), null);
  assert(await page.evaluate(() => __peak()) < .0001);
  // Auditioning does not unpause, awaken a drill, or consume a music cue.
  await page.evaluate(() => { SluiceAudio.sfx.ambience.setZone('snow'); SluiceAudio.previewLevel('ambvol'); });
  await page.waitForTimeout(290);
  assert(await page.evaluate(() => __peak() > .001 && SluiceAudio.sfxStatus().paused));
  await page.evaluate(() => { SluiceAudio.stopPreview(); SluiceAudio.setSfxVolume(0); SluiceAudio.previewLevel('sfxvol'); });
  await page.waitForTimeout(190);
  assert(await page.evaluate(() => __peak()) < .0001, 'Muted effects preview leaked');
  await page.evaluate(() => {
    SluiceAudio.setSfxVolume(1); SluiceAudio.setAmbienceVolume(0);
    SluiceAudio.setPaused(false);
    SluiceAudio.sfxLoop('bomb-fuse', {gain:.65,pan:-.77});
  });
  await page.waitForTimeout(185);
  assert(await page.evaluate(() => __panNodes.at(-1).pan.value < -.7), 'Charge is left of the listener');
  await page.evaluate(() => SluiceAudio.sfxLoop('bomb-fuse', {gain:.65,pan:.73}));
  await page.waitForTimeout(155);
  assert(await page.evaluate(() => __panNodes.at(-1).pan.value > .64), 'Fuse followed the moving charge');
  await page.evaluate(() => {
    SluiceAudio.stopLoop('bomb-fuse', 25);
    SluiceAudio.sfx.ambience.setZone('storm');
    SluiceAudio.playSfx('thunder', {delay:.32});
    SluiceAudio.sfx.ambience.setZone('shallow');
  });
  await page.waitForTimeout(440);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().voices), 0, 'A scheduled storm roll followed us underground');
  await page.evaluate(() => { SluiceAudio.sfx.ambience.setZone(null); SluiceAudio.sfxLoop('rig-drive'); });
  console.log('Mix previews, moving stereo fuse and cancellation of distant thunder passed');
  await page.waitForTimeout(150);
  assert(await page.evaluate(() => __peak()) > .001);
  await page.waitForTimeout(500);
  assert(await page.evaluate(() => __peak()) < .0001, 'Unattended loop leaked');
  await page.evaluate(() => { SluiceAudio.setSfxVolume(0); SluiceAudio.setMusic('town'); SluiceAudio.setTimeOfDay(1); });
  await page.waitForTimeout(700);
  await page.evaluate(() => SluiceAudio.playSfx('bomb-large'));
  await page.waitForTimeout(80);
  assert(await page.evaluate(() => __peak()) < .0001, 'Music or SFX mute bypassed');
  await page.evaluate(() => { SluiceAudio.setSfxVolume(1); SluiceAudio.setMusic(null); });
  await page.waitForTimeout(300);
  await page.evaluate(() => { for(let i=0;i<40;i++) SluiceAudio.playSfx('bomb-large'); });
  await page.waitForTimeout(65);
  assert(await page.evaluate(() => __peak()) < .99, 'Stacked bombs clipped');
  console.log('Mix: no repeat variants, 24-voice cap, audible drill, pause silence, loop watchdog, independent music/SFX mute, blast headroom');

  await page.waitForTimeout(2700);
  await page.evaluate(() => {
    window.__flightState = {air:true, speed:900, cap:400, spool:0, climb:-900, fx:{}};
    window.__flightTimer = setInterval(() => SluiceAudio.flight(__flightState), 25);
  });
  for (const climb of [-900, 0, 600]) {
    await page.evaluate(climb => { __flightState.climb = climb; __flightState.fx.landN = 1; }, climb);
    await page.waitForTimeout(300);
    assert(await page.evaluate(() => __peak()) < .0001, 'Passive flight or legacy landing counter made noise: ' + climb);
  }
  await page.evaluate(() => { __flightState.spool = 1; });
  await page.waitForTimeout(300);
  assert(await page.evaluate(() => __peak()) > .001, 'Shared jet is silent under thrust');
  const redundantTargets = await page.evaluate(() => {
    const target = AudioParam.prototype.setTargetAtTime;
    let writes = 0;
    AudioParam.prototype.setTargetAtTime = function (...args) {
      writes++;
      return target.apply(this, args);
    };
    try {
      for (let i = 0; i < 600; i++) SluiceAudio.flight(__flightState);
      return writes;
    } finally {
      AudioParam.prototype.setTargetAtTime = target;
    }
  });
  assert.equal(redundantTargets, 0, 'Steady thrust queued duplicate audio ramps');
  const starts = await page.evaluate(() => __oscStarts);
  await page.evaluate(() => { __flightState.fx.igniteN = 10; __flightState.climb = 0; });
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => __oscStarts), starts, 'Adding lift/direction retriggered ignition');
  const jetLevels = [];
  for (const speed of [0, 150, 900]) {
    await page.evaluate(speed => { __flightState.speed = __flightState.climb = speed; }, speed);
    await page.waitForTimeout(250);
    jetLevels.push(await page.evaluate(async () => {
      const x = new Float32Array(2048);
      let energy = 0, peak = 0;
      for (let i = 0; i < 24; i++) {
        __meter.getFloatTimeDomainData(x);
        for (const v of x) { energy += v*v; peak = Math.max(peak, Math.abs(v)); }
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      return {db:10*Math.log10(energy/(24*x.length)), peak};
    }));
  }
  assert(Math.max(...jetLevels.map(s=>s.db)) - Math.min(...jetLevels.map(s=>s.db)) < 1,
    'Jet grows louder with airspeed/climb: ' + JSON.stringify(jetLevels));
  assert(Math.max(...jetLevels.map(s=>s.peak)) < .05, 'Jet is louder than a subtle background cue: ' + JSON.stringify(jetLevels));
  console.log('Quiet jet at rest, moderate climb and fast climb:', JSON.stringify(jetLevels));
  await page.evaluate(() => clearInterval(__flightTimer));
  await page.waitForTimeout(750);
  assert(await page.evaluate(() => __peak()) < .0001, 'Jet watchdog failed to silence thrust');
  await page.evaluate(() => {
    SluiceAudio.flight(__flightState);
    window.__flightTimer = setInterval(() => SluiceAudio.flight(__flightState), 25);
  });
  await page.waitForTimeout(200);
  assert(await page.evaluate(() => __peak()) > .001, 'Same thrust failed to resume after watchdog');
  await page.evaluate(() => { __flightState.spool = 0; SluiceAudio.flight(__flightState); });
  // Includes the analyser's 46 ms history and the compressor's lookahead.
  await page.waitForTimeout(110);
  const releasedPeak = await page.evaluate(() => __peak());
  assert(releasedPeak < .0001, 'Releasing the jet left a falling sound: ' + releasedPeak);
  await page.evaluate(() => clearInterval(__flightTimer));
  console.log('Flight: silent coasting and free fall, audible shared thrust, no second ignition or landing layer');

  await page.goto(origin + '/grand-motherload.html?dev=1&nosave=1');
  await page.waitForFunction(() => window.gm && window.__sfxGameTest, null, { timeout: 60000 });
  await page.locator('#gm-pause-btn').click();
  await page.waitForFunction(() => document.querySelector('#game-pause').classList.contains('is-visible'));
  assert.equal(await page.locator('#gm-vol').inputValue(), '60');
  assert.equal(await page.locator('#gm-musicvol').inputValue(), '65');
  await page.locator('#gm-resume-btn').click();
  await page.waitForFunction(n => SluiceAudio.sfxLoadedCount() === n, files.length, {timeout:60000});
  await page.evaluate(() => { SluiceAudio.setMusicVolume(0); __sfxGameTest.place(12); __sfxGameTest.drill('stone'); });
  await page.waitForTimeout(120);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().drill), 'stone');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().paused), true);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().drill), null);
  assert(await page.evaluate(() => __peak()) < .0001, 'Real pause leaked SFX');
  await page.locator('#gm-options-btn').click();
  await page.locator('#gm-musicvol').fill('0');
  await page.locator('#gm-musicvol').dispatchEvent('input');
  assert.equal(await page.evaluate(() => localStorage.getItem('sluice.opt.musicvol')), '0');
  if (process.env.SFX_SCREENSHOT) {
    await page.setViewportSize({width:390,height:844});
    await page.locator('#gm-musicvol').scrollIntoViewIfNeeded();
    await page.locator('#game-pause').screenshot({path:process.env.SFX_SCREENSHOT});
    await page.setViewportSize({width:1280,height:850});
  }
  await page.locator('#gm-ambvol').fill('32');
  await page.locator('#gm-ambvol').dispatchEvent('input');
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().ambienceVolume), .32);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().sfxVolume), 1);
  await page.locator('#gm-sfxvol').fill('73');
  await page.locator('#gm-sfxvol').dispatchEvent('change');
  await page.waitForTimeout(60);
  assert(await page.evaluate(() => __peak()) > .0001, 'Effects control did not audition the new level');
  await page.locator('#gm-opt-back').click();
  await page.waitForTimeout(160);
  assert(await page.evaluate(() => __peak()) < .0001, 'Preview outlived Options');
  await page.locator('#gm-resume-btn').click();
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => SluiceAudio.sfxStatus().paused), false);
  for (const [depth, expected] of [[12,'shallow'], [90,'mid'], [210,'deep'], [290,'magma'], [0,'surface-']]) {
    const zone = await page.evaluate(depth => { __sfxGameTest.place(depth); return SluiceAudio.sfxStatus().zone; }, depth);
    assert(zone.startsWith(expected) || (depth === 0 && ['snow','storm'].includes(zone)), `depth ${depth}: ${zone}`);
  }
  const lifecycle = await page.evaluate(() => { __sfxGameTest.shopAudio(); const shop=SluiceAudio.sfxStatus().zone; __sfxGameTest.die(); const death=SluiceAudio.sfxStatus(); __sfxGameTest.revive(); return {shop,death,revived:SluiceAudio.sfxStatus().zone}; });
  assert.equal(lifecycle.shop,'station'); assert.equal(lifecycle.death.zone,null); assert.equal(lifecycle.death.drill,null); assert(lifecycle.revived);
  for (const dir of ['Down', 'Left', 'Right', 'Up']) {
    const blocked = await page.evaluate(dir => __sfxGameTest.contact({dir, frames:40}), dir);
    assert.equal(blocked.drilling, false, dir + ': full cargo allowed mining');
    assert.equal(blocked.tile.hp, 3);
    assert.equal(blocked.calls.filter(c => c.name === 'cargo-full').length, 1, JSON.stringify({dir,blocked}));
    assert.equal(blocked.calls.find(c => c.name === 'cargo-full').gain, .65);
    assert(!blocked.calls.some(c => c.name === 'drill-bounce'), 'Cargo block played the hard barrier clank');
  }
  const rubble = await page.evaluate(() => __sfxGameTest.contact({dir:'Down', type:'dirt', frames:5}));
  assert(rubble.drilling && !rubble.calls.some(c => c.name === 'cargo-full'), 'Full cargo incorrectly blocked rubble: ' + JSON.stringify(rubble));
  for (const [vy, cue, lethal] of [[120,'land-soft',false], [250,'land-hard',false], [400,'land-damage',false], [700,'land-damage',true]]) {
    const contact = await page.evaluate(opts => __sfxGameTest.contact(opts), {vy, lethal, frames:3});
    assert.deepEqual(contact.calls.filter(c => c.name.startsWith('land-') || c.name === 'hull-hit').map(c => c.name), [cue]);
    assert.equal(contact.dead, lethal, JSON.stringify({vy,contact}));
  }
  for (const dirs of [['Left'], ['Right'], ['Up','Left'], ['Up','Right']]) {
    const flight = await page.evaluate(dirs => __sfxGameTest.flightInput(dirs, true), dirs);
    assert.equal(flight.spool, dirs.includes('Up') ? 1 : 0, 'Jet sound disagrees with the visible exhaust');
    assert.equal(flight.visible, flight.spool > 0);
    assert(!flight.calls.some(c => c.name === 'air-pulse'));
  }
  assert.equal((await page.evaluate(() => __sfxGameTest.flightInput(['Left'], false))).spool, 0);
  assert.equal((await page.evaluate(() => __sfxGameTest.flightInput(['Left','Right'], true))).spool, 0);
  const release = await page.evaluate(() => __sfxGameTest.jetRelease());
  assert(release.steering && release.smoke > .02, 'Release did not exercise sideways coasting and smoke: ' + JSON.stringify(release));
  assert.equal(release.spool, 0); assert.equal(release.visible, false);
  console.log('Jet cuts on the first released frame, even while steering, coasting and trailing smoke');
  for (const dir of ['Left', 'Right']) {
    const tunnel = await page.evaluate(dir => __sfxGameTest.tunnel(dir), dir);
    assert(tunnel.digging > 0 && tunnel.gliding > 0 && tunnel.moved > 32, 'Tunnel test did not mine through blocks');
    assert.equal(tunnel.spools.length, 180, 'Drilling skipped the jet stop update');
    assert(tunnel.spools.every(s => s === 0), 'Jet leaked into horizontal mining: ' + JSON.stringify(tunnel));
    assert(!tunnel.drive.includes('rig-drive'), 'Stale mining velocity triggered the drive loop');
  }
  console.log('Horizontal tunnels: jet remains off through drilling, tile breaks and glides in both directions');
  for (const [level,dt,gap] of [[1,1/60,false], [2,.05,false], [7,1/60,false], [1,1/60,true]]) {
    const shaft = await page.evaluate(args => __sfxGameTest.shaft(...args), [level,dt,gap]);
    assert(shaft.aligning && shaft.contact, JSON.stringify(shaft));
    assert.equal(shaft.released, null, 'Grinding persisted after release');
    assert.deepEqual(shaft.calls.filter(s => /^(drill-|rock-chip|land-)/.test(s)), [
      'drill-spinup', 'drill-break-dirt', 'rock-chip', 'drill-break-stone', 'drill-break-dirt',
      ...(gap ? ['land-hard'] : [])
    ]);
  }
  console.log('One motor start per shaft, loaded teeth only on contact, one landing only after a real drop');
  for (const mode of ['jet', 'collision', 'wall', 'offscreen']) {
    const slime = await page.evaluate(mode => __sfxGameTest.slimeScene(mode), mode);
    assert.equal(slime.ripple, 0, 'Audio must not enable visual ripples');
    assert(slime.active.length <= 19, 'Slime pile flooded the mix: ' + JSON.stringify(slime));
    assert(!slime.settled.some(c => c.name.startsWith('jello-')), 'Settled slime keeps sounding: ' + JSON.stringify(slime));
    if (mode === 'jet') assert(slime.jetContacts > 0 && slime.active.some(c => c.name === 'jello-churn'), JSON.stringify(slime));
    if (mode === 'collision') assert(slime.contacts > 0 && slime.active.some(c => c.name === 'jello-slap'), JSON.stringify(slime));
    if (mode === 'wall') assert(!slime.active.some(c => c.name === 'jello-churn'), 'Jet sounded through solid rock');
    if (mode === 'offscreen') assert.equal(slime.active.length, 0, 'Offscreen slime sounded');
    assert(slime.active.every(c => c.gain > 0 && c.gain <= .9 && Math.abs(c.pan) <= .8 && c.rate >= .82 && c.rate <= 1.12));
    console.log('Slime', mode, JSON.stringify({cues:slime.active.length, jetContacts:slime.jetContacts, collisions:slime.contacts, settled:slime.settled.length}));
  }
  const water = await page.evaluate(() => __sfxGameTest.waterAudio());
  assert(!water.some(c => c.name.startsWith('liquid-')));
  console.log('Contacts: quiet cargo cue in all four directions, rubble still mines, single graded landing including fatal falls, visible jet only, silent water');
  await page.evaluate(() => localStorage.setItem('sluice.volume','0'));
  await page.reload();
  await page.waitForFunction(() => window.gm, null, {timeout:60000});
  assert.equal(await page.locator('#gm-vol').inputValue(),'0');
  assert.equal(await page.locator('#gm-musicvol').inputValue(),'0');
  assert.equal(await page.locator('#gm-ambvol').inputValue(),'32');
  assert.deepEqual(errors, []);
  assert.deepEqual(missing, []);
  console.log('Game: clean boot, mining hook, pause/resume, zone progression, shop/death/revive, saved mute and music preference');
  await page.goto(origin + '/archive/water-smoke-slime/water-smoke-slime.html');
  await page.waitForFunction(() => window.__toy && window.__toy.stats().fps > 0, null, {timeout:60000});
  await page.evaluate(() => __toy.slime(400, 220));
  await page.waitForTimeout(350);
  assert.deepEqual(errors, []);
  console.log('Shared physics playground boots and simulates with optional audio observers absent');
  console.log('PASS', JSON.stringify({sounds:decode.length, keys:new Set(bank.sounds.map(s=>s.key)).size, largestDecodedPeak:Math.max(...decode.map(s=>s.peak)), bytes:bank.sounds.reduce((n,s)=>n+s.bytes,0)}));
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
}
