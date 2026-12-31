// node tools/sluice-rig-flow.mjs [--left] [--mobile | --cpu] [--report-only]
// SCEN=water or SCEN=snow isolates one trial. --report-only skips response limits.
// The pocket behind the tracks is sampled away from both banks in a
// 44px-deep pool. Rest measures decay 3-4s after jet release, not sleep.
// --dense requests a GPU observation every two frames. Normally keep the
// production readback policy, including its return to idle cadence.
// SLUICE_JS_DIR selects a matching game bundle and liquid-wgpu.js. DUMP writes
// traces in world px and seconds. Add --shots for cropped, live screenshots.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); }
catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || process.env.PLAYWRIGHT_MODULE) throw error;
  playwright = require(join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
}
const root = fileURLToPath(new URL('../', import.meta.url));
const js = process.env.SLUICE_JS_DIR || join(root, 'js');
const dense = process.argv.includes('--dense');
const cpu = process.argv.includes('--cpu'), mobile = cpu || process.argv.includes('--mobile'), dir = process.argv.includes('--left') ? -1 : 1;

async function drive({ powder, dir, mobile, cpu, shots, dense }) {
  const cx = 82 * TILE, floor = (SKY_ROWS + (powder ? 0 : 2)) * TILE;
  const gpu = cpu ? null : liquidWGPU, poses = [], frames = [], path = [];
  const deadline = performance.now() + 45000;
  if (gpu && dense) {
    LIQUID_DBG_READBACK = 2;
    gpu.setSimParam('DBG_READBACK_EVERY', 2);
  }
  clearLoadingInput();
  while (liquidCount) removeLiquidParticle(liquidCount - 1);
  mineralLiquidReset();
  surfacePonds = [];
  surfacePondBasins = [];
  rainReset(true, true);
  SNOW_RATE = 0;
  weatherForce = 4;
  weatherSetMood(4, true);
  p4WindRestore({ current: 0, mean: 0, shiftT: 99, gust: 0, gustGoal: 0, gustT: 99, noise: 0 });
  tutorialDone = true;
  p3.hints = false;
  zoomMode = 'in';
  resize();
  for (let r = SKY_ROWS; r <= SKY_ROWS + 3; r++) for (let c = 62; c < 102; c++) {
    world[r][c] = c >= 77 && c < 87 && r * TILE < floor ? null : { type: 'stone', hp: ORES.stone.hp };
    invalidateTerrainAround(r, c);
    if (!world[r][c]) { lightingOnClear(r, c); liquidWakeForDig(r, c); }
  }
  // Let the pool settle before dropping the rig. After release only the
  // normal movement controls act on it, including its second landing.
  function place(x, y, vy) {
    resetLandingFeedback();
    Object.assign(player, { x: x - PLAYER_W / 2, y: y - PLAYER_H, vx: 0, vy,
      dir, onGround: !vy, onJello: false, thrustSpool: 0, thrusting: false, fuel: maxFuel });
    cam.snap = true;
    updateCamera();
  }
  place(cx - 186, SKY_ROWS * TILE, 0);
  const spacing = powder ? 1.4 : 1.25;
  for (let h = spacing * .5; h < (powder ? 26 : 44); h += spacing) {
    for (let dx = -160 + spacing * .5; dx < 160; dx += spacing) {
      if (addLiquidParticle(powder ? 5 : 0, cx + dx, floor - h, 0, 0, powder ? RAIN_ORIGIN : 0) < 0)
        throw Error('Fixture overflow');
      if (powder) snow.active++;
    }
  }
  const count = liquidCount;
  if (!powder) {
    // A truly level lake at rest, with no residual waves from pouring.
    // The normal moving hull contact wakes these particles on entry.
    liquidSleeping.fill(1, 0, count);
    liquidRestFrames.fill(60, 0, count);
    liquidOpsOverflow = true;
  }
  const parked = () => rain.parked.length / 2 + snow.parked.length / 4 +
    Object.values(mineralLiquidParked).reduce((n, bin) => n + bin.length / 3, 0);
  snow.mass = snow.emitted = snow.active;
  const sent = new Set();
  function shot(tag) {
    if (!shots || sent.has(tag)) return;
    sent.add(tag);
    const r = canvas.getBoundingClientRect();
    window.__snap(tag, r.x + (player.x + PLAYER_W / 2 - cam.x) * r.width / screenW,
      r.y + (player.y + PLAYER_H / 2 - cam.y) * r.height / screenH);
  }
  async function advance() {
    await new Promise(requestAnimationFrame);
    if (dense) liquidToolSync();
    if (performance.now() > deadline || gameOver || (gpu && !gpu.simActive)) throw Error('Drive stalled');
    const total = liquidCount + parked() + rain.absorbed;
    if (total !== count) throw Error('Mass changed from ' + count + ' to ' + total);
  }
  while (snow.time < 1.4) await advance();
  const initial = Array.from(liquidY.subarray(0, count)).sort((a, b) => a - b);
  const surface = initial[Math.floor(count * .01)], start = snow.time;
  const quiet = { speed: 0, surface };
  for (let i = 0; i < liquidCount; i++) quiet.speed += Math.hypot(liquidVX[i], liquidVY[i]) / liquidCount;
  place(cx, surface - 118, flyTune.maxFall);
  let phase = 'fall', since = 0, gen = gpu?.readbackApplyGen;
  const next = name => { phase = name; since = snow.time - start; };
  while (true) {
    const pad = mobile ? dpad : keys;
    const drive = phase === 'out' ? dir : phase === 'back' ? -dir : 0;
    pad[mobile ? 'left' : 'ArrowLeft'] = drive < 0;
    pad[mobile ? 'right' : 'ArrowRight'] = drive > 0;
    pad[mobile ? 'up' : 'ArrowUp'] = phase === 'jet';
    await advance();
    const t = snow.time - start, elapsed = t - since, x = player.x + PLAYER_W / 2, d = dir * (x - cx);
    const height = surface - player.y - PLAYER_H, hull = rigContactHull();
    const pose = { t, d, x, height, vx: player.vx, vy: player.vy, wet: player.waterFrac, phase, elapsed };
    path.push(pose);
    if (!gpu) poses.length = 0;
    poses.push({ ...pose, clock: gpu ? gpu.simulationClock : snow.time, hull: structuredClone(hull) });
    if (!gpu || gen !== gpu.readbackApplyGen) {
      gen = gpu?.readbackApplyGen;
      // Measure penetration relative to the hull from the same solve.
      while (gpu && poses.length > 1 && poses[1].clock <= gpu.readbackAppliedTime + 1e-6) poses.shift();
      const { hull: h, clock, ...p } = poses[0];
      let inside = 0, depth = 0, roof = 0, fast = 0, fastest = 0, motion = 0, high = 0;
      let left = 0, right = 0, reachL = 0, reachR = 0, ahead = 0, wake = 0, n = 0, m = 0;
      const sign = Math.sign(p.vx);
      // Measure the low-density pocket at floor level behind the rig.
      const trail = new Uint16Array(16);
      let behind = 0, front = 0;
      for (let i = 0; i < liquidCount; i++) {
        const px = liquidX[i], py = liquidY[i], vx = liquidVX[i], vy = liquidVY[i];
        const speed = Math.sqrt(vx * vx + vy * vy), dx = px - p.x, rise = surface - py;
        if (!Number.isFinite(px + py + speed)) throw Error('Nonfinite particle');
        if (rigHullContains(h, px, py, 0)) {
          const pen = -rigHullQuery(h, px, py).distance;
          if (pen > .5) inside++;
          depth = Math.max(depth, pen);
        }
        if (Math.abs(dx) < 9 && py < h.t && py > h.t - 12 && rise > 4) roof++;
        if (speed > 450) fast++;
        fastest = Math.max(speed, fastest);
        motion += speed;
        high = Math.max(high, rise);
        if (rise > 4) {
          if (dx < 0) { left++; reachL = Math.max(reachL, -dx); }
          else { right++; reachR = Math.max(reachR, dx); }
        }
        const along = sign * dx;
        if (py >= floor - 16 && py <= floor) {
          if (along >= 12 && along < 44) front++;
          if (along <= -12 && along > -44) behind++;
          if (along <= -12 && along > -76) trail[Math.floor((-along - 12) / 4)]++;
        }
        // Snow pressure is transmitted below the tread, unlike water
        // flowing around the full side of a submerged cab.
        if (py > h.t && py < h.b + (powder ? 6 : 0) && along > 10 && along < 30) {
          ahead += sign * vx;
          n++;
        }
        if (rise > -10 && along < -12 && along > -52) { wake += sign * vx; m++; }
      }
      let gap = 0;
      while (trail[gap / 4] < 12) gap += 4;
      frames.push({ ...p, inside, depth, roof, fast, fastest, gap, motion: motion / liquidCount,
        live: liquidCount, absorbed: rain.absorbed, parked: parked(), front, behind, high, left, right,
        reachL, reachR, ahead: ahead / Math.max(1, n), wake: wake / Math.max(1, m) });
    }
    if (phase === 'fall') {
      if (height <= 75) shot('entry');
      if (elapsed > .34) shot('splash');
      if (elapsed > 1.05) next('out');
    } else if (phase === 'out') {
      if (d > 50) shot('drive');
      if (d > 123 || elapsed > 2) next('back');
    } else if (phase === 'back') {
      if (elapsed > .15) shot('reverse');
      if (d < 6 || elapsed > 2) next('brake');
    } else if (phase === 'brake' && elapsed > .5) next('jet');
    else if (phase === 'jet') {
      if (height > 8) shot('exit');
      if (height > 75 || elapsed > 2) next('return');
    } else if (phase === 'return') {
      if (elapsed > 1.6) shot('settle');
      if (elapsed > 4) break;
    }
  }
  return { count, quiet, frames, path };
}

function summarize(material, { count, quiet, frames, path }) {
  const max = (set, field) => Math.max(...set.map(f => f[field]));
  const mean = (set, field) => set.reduce((sum, f) => sum + f[field], 0) / set.length;
  const stats = {};
  const launch = path.filter(p => p.phase === 'jet'), out = frames.filter(f => f.phase === 'out');
  const right = path.filter(p => p.phase === 'out'), back = path.filter(p => p.phase === 'back');
  console.log('Initial', quiet, 'jet height', max(launch, 'height').toFixed(1));
  for (const phase of ['fall', 'out', 'back', 'jet', 'return', 'rest']) {
    const a = frames.filter(f => phase === 'rest' ? f.phase === 'return' && f.elapsed > 3 : f.phase === phase);
    const travel = a.filter(f => Math.abs(f.vx) > 80);
    const mid = travel.filter(f => Math.abs(f.d) < 108);
    const r = v => +v.toFixed(1);
    stats[phase] = { n: a.length, inside: max(a, 'inside'), depth: r(max(a, 'depth')), roof: max(a, 'roof'),
      fast: max(a, 'fast'), speed: r(max(a, 'fastest')), mean: r(mean(a, 'motion')), high: r(max(a, 'high')),
      L: max(a, 'left'), R: max(a, 'right'), reachL: r(max(a, 'reachL')), reachR: r(max(a, 'reachR')),
      ahead: travel.length ? r(mean(travel, 'ahead')) : 0, wake: travel.length ? r(mean(travel, 'wake')) : 0,
      rear: mid.length ? +(mean(mid, 'behind') / (mean(mid, 'front') || 1)).toFixed(2) : 0,
      gap: mid.length ? r(mean(mid, 'gap')) : null };
  }
  const last = frames.at(-1);
  console.log(material, count, 'particles', last.live, 'active', last.absorbed, 'absorbed', last.parked, 'parked');
  console.table(stats);
  if (process.argv.includes('--report-only')) return;
  assert(max(right, 'd') > 100 && back.at(-1).d < 25 && max(launch, 'height') > 40, 'Drive, reverse and launch');
  assert(out.length >= 3 && stats.back.n >= 3 && stats.rest.n >= 2, 'Fresh observations for each phase');
  assert(max(frames, 'depth') < 2, 'No deep penetration through the hull');
  assert(max(frames, 'fastest') < 800, 'Bounded particle speeds');
  assert(stats.out.ahead > 0 && stats.back.ahead > 0, 'The bow pushes material in both directions');
  if (material === 'water') {
    assert(quiet.speed < 3 && max(path, 'wet') > .6, 'Still pool and actual immersion');
    const { L, R } = stats.fall;
    assert(Math.min(L, R) > .05 * Math.max(L, R), 'The plunge sends spray to both sides');
    // Allow isolated fast droplets, but never a persistent jet at the
    // speed limit. The high-energy plunge is deliberately separate.
    for (const leg of [stats.out, stats.back]) {
      assert(leg.gap !== null && leg.gap < 32 && leg.rear > .12, 'Water refills behind the tracks');
    }
    const jet = frames.filter(f => f.phase === 'jet');
    assert(jet.length >= 2 && jet.filter(f => f.fastest > 520).length < .25 * jet.length,
      'The exhaust does not sustain near-limit water speeds');
    assert(Math.max(stats.out.fast, stats.back.fast, stats.jet.fast) < count * .025,
      'Ordinary movement does not accelerate a large sheet to near the speed cap');
    assert(stats.rest.mean < stats.jet.mean, 'Water loses energy after release');
  } else {
    assert(Math.max(stats.out.roof, stats.back.roof) < count * .01, 'No large sheet climbing over the cab');
    assert(stats.rest.mean < 6, 'Powder settles after landing');
  }
}

const browser = await playwright.chromium.launch({
  executablePath: join(homedir(), '.local/bin/agent-chrome-for-testing'),
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--disable-gpu-sandbox']
});
try {
  const page = await browser.newPage({ hasTouch: mobile, isMobile: mobile,
    viewport: mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const src = readFileSync(join(js, 'sluice.js'), 'utf8'), at = src.lastIndexOf('})();');
  assert(at > 0);
  const hook = 'window.__drive=' + drive + ';window.__ready=()=>introPhase==="done"&&{version:GAME_VERSION,gpu:!!liquidWGPU?.simActive};';
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), path = resolve(root, '.' + url.pathname);
    if (url.hostname !== 'localhost' || !path.startsWith(root) || !existsSync(path)) return route.abort();
    if (path === join(root, 'js/sluice.js'))
      return route.fulfill({ body: src.slice(0, at) + hook + src.slice(at), contentType: 'text/javascript' });
    return route.fulfill({ path: path === join(root, 'js/liquid-wgpu.js') ? join(js, 'liquid-wgpu.js') : path });
  });
  await page.goto('http://localhost/grand-motherload.html?snow=1&nosave=1&nopause=1&cpufire=1' + (cpu ? '&cpuwater=1' : ''));
  await page.waitForFunction(() => window.__ready?.() || window.__bootErr, null, { timeout: 90000 });
  // Phones can switch from CPU to WebGPU just after loading.
  if (mobile && !cpu) await page.waitForFunction(() => window.__ready?.().gpu || window.__bootErr, null, { timeout: 60000 });
  const ready = await page.evaluate(() => window.__ready?.() || window.__bootErr);
  assert.equal(ready.gpu, !cpu, JSON.stringify({ ready, errors }));
  console.log(ready.version, cpu ? 'CPU' : 'WebGPU', mobile ? 'D-pad' : 'keyboard');
  const dump = process.env.DUMP, shots = !!dump && process.argv.includes('--shots');
  if (dump) mkdirSync(dump, { recursive: true });
  let scene;
  const pending = [];
  if (shots) await page.exposeFunction('__snap', (tag, x, y) => {
    const clip = { x: Math.min(page.viewportSize().width - 500, Math.max(0, Math.round(x - 250))),
      y: Math.min(page.viewportSize().height - 300, Math.max(0, Math.round(y - 150))), width: 500, height: 300 };
    pending.push(page.screenshot({ path: join(dump, scene + '-' + tag + '.png'), clip }));
  });
  for (scene of (process.env.SCEN || 'water,snow').split(',')) {
    const result = await page.evaluate(args => window.__drive(args), { powder: scene === 'snow', dir, mobile, cpu, shots, dense });
    if (dump) writeFileSync(join(dump, scene + '.json'), JSON.stringify(result));
    summarize(scene, result);
  }
  await Promise.all(pending);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
