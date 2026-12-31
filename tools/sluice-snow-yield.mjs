// node tools/sluice-snow-yield.mjs [--mobile | --cpu] [--report-only]
// --report-only permits comparisons against a different snow response.
// SLUICE_JS_DIR can point to an older pair of sluice.js and liquid-wgpu.js.
// DUMP writes time series, with heights in world pixels and times in seconds.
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
const cpu = process.argv.includes('--cpu'), mobile = cpu || process.argv.includes('--mobile');

// This hook runs inside the test page only. Once released, the rig is entirely
// under ordinary physics, including takeoff, the airborne arc and touchdown.
async function burn({ seconds, cpu, mobile }) {
  const x = 82.5 * TILE, ground = SKY_ROWS * TILE;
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
  for (let c = 66; c < 99; c++) {
    world[SKY_ROWS][c] = { type: 'dirt', hp: ORES.dirt.hp };
    invalidateTerrainAround(SKY_ROWS, c);
  }
  resetLandingFeedback();
  Object.assign(player, { x: x - PLAYER_W / 2, y: ground - PLAYER_H - 35, vx: 0, vy: 0,
    onGround: false, onJello: false, thrustSpool: 0, thrusting: false, fuel: maxFuel });
  cam.snap = true;
  updateCamera();
  for (let dx = -120; dx < 120; dx += 1.4) for (let h = 1; h < 26; h += 1.4) {
    const jitter = .24 * (wHash(Math.floor(dx * 10), Math.floor(h * 10), 915) - .5);
    if (addLiquidParticle(5, x + dx + jitter, ground - h, 0, 0, 3) < 0) throw Error('Fixture overflow');
    snow.active++;
  }
  const initial = snow.mass = snow.emitted = snow.active;
  const deadline = performance.now() + 20000, frames = [];
  const feet = () => ground - player.y - PLAYER_H;
  async function frame() {
    await new Promise(requestAnimationFrame);
    if (gameOver || performance.now() > deadline) throw Error('Flight stalled');
    liquidToolSync();
    if (__particleSnow.stats().mass !== initial) throw Error('Snow mass changed');
  }
  // A grain counts as lofted only 4px above the initial 99th percentile.
  // Depth uses continuous 2px layers under the original tread, independent
  // of the rig solver. Ignore scattered returning grains above the bed.
  function sample(t, surface) {
    const heights = [], rows = new Uint16Array(32);
    let loft = 0, center = 0, touching = 0;
    function point(px, py) {
      const h = ground - py;
      heights.push(h);
      if (h > surface + 4) loft++;
      if (Math.abs(px - x) <= PLAYER_W / 2 && h >= 0 && h < 64) {
        rows[Math.floor(h / 2)]++;
        if (h < 28) center++;
        if (h < 2.5) touching++;
      }
    }
    for (let i = 0; i < liquidCount; i++) if (liquidType[i] === 5) point(liquidX[i], liquidY[i]);
    for (let i = 0; i < snow.parked.length; i += 4) point(snow.parked[i], snow.parked[i + 1]);
    heights.sort((a, b) => a - b);
    // CPU grains rest on a wider ring and can straddle the 2px bin edge.
    let depth = touching >= 6 ? 2 : 0;
    while (rows[depth / 2] >= 6) depth += 2;
    return { t, depth, center, loft: 100 * loft / initial, p99: heights[Math.floor(initial * .99)], top: heights.at(-1) };
  }
  while (snow.time < 1.25) await frame();
  if (!player.onGround || feet() < 3) throw Error('No resting contact on powder');
  const before = sample(0, Infinity), start = snow.time, base = feet();
  let burnTime = 0, rise = 0, landed = false, generation = -1;
  while (snow.time - start < seconds + 2) {
    const on = snow.time - start < seconds;
    if (mobile) dpad.up = on;
    else keys.ArrowUp = on;
    await frame();
    const t = snow.time - start;
    if (on) burnTime = t;
    rise = Math.max(rise, feet() - base);
    if (!on && player.onGround) landed = true;
    if (!cpu && generation === liquidWGPU.readbackApplyGen) continue;
    if (!cpu) generation = liquidWGPU.readbackApplyGen;
    frames.push(sample(t, before.p99));
  }
  return { initial, before, frames, burnTime, rise, landed };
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
  const hook = 'window.__burn=' + burn + ';window.__ready=()=>introPhase==="done"&&{version:GAME_VERSION,gpu:!!liquidWGPU?.simActive};';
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
  for (const seconds of [.1, .75]) {
    const result = await page.evaluate(args => window.__burn(args), { seconds, cpu, mobile });
    const { initial, before, frames, burnTime, rise, landed } = result;
    if (process.env.DUMP) {
      mkdirSync(process.env.DUMP, { recursive: true });
      writeFileSync(join(process.env.DUMP, seconds + '.json'), JSON.stringify(result));
    }
    const peak = field => Math.max(...frames.map(f => f[field]));
    console.log({ seconds: +burnTime.toFixed(3), rise: +rise.toFixed(1), landed, grains: initial,
      initialCenter: before.center, finalCenter: frames.at(-1).center,
      peakLoftPercent: +peak('loft').toFixed(1), peakP99: +peak('p99').toFixed(1), peakTop: +peak('top').toFixed(1),
      initialDepth: before.depth, minDepth: Math.min(...frames.map(f => f.depth)), finalDepth: frames.at(-1).depth });
    assert(frames.length > 10 && frames.at(-1).t > seconds + 1.75, 'Fresh solver measurements');
    assert(burnTime >= seconds && burnTime < seconds + .06 && rise > (seconds < .2 ? 10 : 65), 'Pilot input lifted the rig');
    assert(landed, 'Rig returned to ground');
    assert(before.depth >= 8 && before.center > 100, 'Settled powder pad under the tracks');
    if (process.argv.includes('--report-only')) continue;
    if (seconds === .1) {
      const after = frames.at(-1);
      assert(after.center >= before.center * .65 && after.depth >= before.depth * .5,
        'A tap should leave most of the powder under the takeoff spot');
      assert(peak('loft') < 10, 'A tap should lift only a small fraction of the pad');
    } else {
      // CPU grid pressure moves powder sideways. Either a changing
      // footprint or visible loft is evidence of a responsive bed.
      const displaced = frames.some(f => Math.abs(f.center - before.center) > before.center * .04);
      assert(displaced || peak('loft') > .5, 'Sustained thrust should move powder');
      assert(peak('loft') < 50, 'A short burn should leave the majority of the pad down');
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
