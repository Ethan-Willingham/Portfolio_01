// node tools/sluice-track-pressure.mjs [--left] [--mobile | --cpu] [--report-only]
// SLUICE_JS_DIR selects a saved pair of sluice.js and liquid-wgpu.js.
// DUMP writes all observations in world pixels and seconds.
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
const cpu = process.argv.includes('--cpu'), mobile = cpu || process.argv.includes('--mobile'), dir = process.argv.includes('--left') ? -1 : 1;

async function drive({ sand, dir, mobile, cpu }) {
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
    dir, onGround: false, onJello: false, thrustSpool: 0, thrusting: false, fuel: maxFuel });
  cam.snap = true;
  updateCamera();
  for (let dx = -100; dx < 356; dx += 1.4) for (let h = 1; h < 26; h += 1.4) {
    const jitter = .24 * (wHash(Math.floor(dx * 10), Math.floor(h * 10), 915) - .5);
    if (addLiquidParticle(5, x + dir * (dx + jitter), ground - h, 0, 0, sand ? SAND_ORIGIN : RAIN_ORIGIN) < 0) throw Error('Fixture overflow');
    snow.active++;
  }
  const count = snow.mass = snow.emitted = snow.active;
  const gpu = cpu ? null : liquidWGPU, frames = [], poses = [], deadline = performance.now() + 20000;
  async function advance() {
    await new Promise(requestAnimationFrame);
    liquidToolSync();
    if (performance.now() > deadline || gameOver || (gpu && !gpu.simActive)) throw Error('Drive stalled');
    if (liquidCount !== count || __particleSnow.stats().mass !== count) throw Error('Grain count changed');
    const d = dir * (player.x + PLAYER_W / 2 - x);
    if (!gpu) poses.length = 0;
    poses.push({ clock: gpu ? gpu.simulationClock : snow.time, d, speed: player.vx * dir, feet: ground - player.y - PLAYER_H });
    return d;
  }
  while (snow.time < 1.25) await advance();
  if (!player.onGround || !player.softLoad) throw Error('Rig did not settle on the bed');
  const start = snow.time;
  let released = 0, gen = gpu?.readbackApplyGen;
  while (!released || snow.time < released + 1.6) {
    if (mobile) dpad[dir > 0 ? 'right' : 'left'] = !released;
    else keys[dir > 0 ? 'ArrowRight' : 'ArrowLeft'] = !released;
    const distance = await advance();
    if (distance >= 200 && !released) released = snow.time;
    if (gpu && gen === gpu.readbackApplyGen) continue;
    gen = gpu?.readbackApplyGen;
    // Match the delayed GPU snapshot to the rig pose for that solve.
    while (gpu && poses.length > 1 && poses[1].clock <= gpu.readbackAppliedTime + 1e-6) poses.shift();
    const { d, speed, feet } = poses[0];
    // The raised trail that rolls over the cab is separate from the ridge.
    // Measure five-pixel strips from 10px behind to 60px ahead of the
    // center. Only count connected layers rooted on the floor.
    const strips = Array.from({ length: 14 }, () => []);
    let push = 0, moving = 0, loft = 0, flux = 0, strain = 0;
    for (let i = 0; i < count; i++) {
      const offset = dir * (liquidX[i] - x) - d, h = ground - liquidY[i];
      if (gpu) strain = Math.max(strain, liquidG01[i]);
      if (offset < -30 || offset >= 60) continue;
      const k = Math.floor(offset / 5) + 2;
      if (strips[k]) strips[k].push(h);
      if (offset >= 10 && offset < 30 && dir * liquidVX[i] > 4 && h < 30) {
        push++;
        flux += dir * liquidVX[i];
      }
      if (Math.abs(offset) <= 30 && Math.hypot(liquidVX[i], liquidVY[i]) > 10) moving++;
      if (h > 34) loft++;
    }
    const tops = strips.map(bucket => {
      bucket.sort((a, b) => a - b);
      let n = 0, edge = 0;
      while (n < bucket.length && bucket[n] - edge < 2.4) edge = bucket[n++];
      return n >= 2 ? (edge + bucket[n - 2]) / 2 : 0;
    });
    // Compare the forward lip (10-30px) and the wider shoulder beyond
    // the nose (15-30px) with material still 40-60px away from the rig.
    const virgin = (tops[10] + tops[11] + tops[12] + tops[13]) / 4;
    const ridge = Math.max(...tops.slice(4, 8)) - virgin;
    const shoulder = (tops[5] + tops[6] + tops[7]) / 3 - virgin;
    const dip = virgin - (tops[1] + tops[2]) / 2;
    frames.push({ t: snow.time - start, d, speed, feet, virgin, ridge, shoulder, dip, push,
      flux: speed > 1 ? flux / speed : 0, moving, loft, tops, strain });
  }
  return { count, frames, released: released - start };
}

function summarize(material, { count, frames, released }) {
  // Weight equal distances equally, including when sand takes less time to cross.
  const run = [], rest = frames.filter(f => f.t > released + 1);
  for (let d = 40; d < 200; d += 10) {
    const bin = frames.filter(f => f.d >= d && f.d < d + 10 && f.t < released);
    if (bin.length) run.push(bin.reduce((a, b) => Math.abs(a.d - d - 5) < Math.abs(b.d - d - 5) ? a : b));
  }
  const avg = (set, key) => set.reduce((a, f) => a + f[key], 0) / set.length;
  const peak = (set, key) => Math.max(...set.map(f => f[key]));
  const round = v => +v.toFixed(2);
  const stats = { material, count, distanceBins: run.length, speed: round(avg(run, 'speed')),
    ridge: round(avg(run, 'ridge')), crest: round(peak(run, 'ridge')), shoulder: round(avg(run, 'shoulder')),
    dip: round(avg(run, 'dip')), pushed: round(avg(run, 'push')), flux: round(avg(run, 'flux')),
    moving: round(avg(run, 'moving')), loft: peak(run, 'loft'),
    strainPercent: round(100 * peak(run, 'strain')), settledPercent: round(100 * peak(rest, 'strain')),
    restRidge: round(avg(rest, 'ridge')), restShoulder: round(avg(rest, 'shoulder')),
    restMoving: round(avg(rest, 'moving')), restSpeed: round(avg(rest, 'speed')) };
  console.log(stats);
  assert(run.length >= 8 && rest.length >= 2, 'Enough fresh solver observations');
  assert(Math.abs(stats.restSpeed) < 2 && avg(rest, 'feet') > 5, 'Rig settled above dirt');
  if (!process.argv.includes('--report-only')) {
    assert(stats.ridge < 10 && stats.shoulder < 5, 'The berm stays low');
    assert(stats.restMoving < 10 + stats.moving * .25, 'Loose grains settle after braking');
  }
  return stats;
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
  const stats = [];
  for (const material of ['snow', 'sand']) {
    const result = await page.evaluate(args => window.__drive(args), { sand: material === 'sand', dir, mobile, cpu });
    if (process.env.DUMP) {
      mkdirSync(process.env.DUMP, { recursive: true });
      writeFileSync(join(process.env.DUMP, material + '.json'), JSON.stringify(result));
    }
    stats.push(summarize(material, result));
  }
  assert.deepEqual(errors, []);
  if (!process.argv.includes('--report-only')) {
    const [snow, sand] = stats;
    assert(snow.speed < sand.speed, 'Snow resists the tracks more than sand');
    assert(snow.flux > sand.flux && snow.ridge > .2, 'Snow rolls forward under the leading edge');
    if (!mobile) assert(snow.dip > sand.dip + .5, 'The tread presses deeper into snow');
    if (!cpu) {
      assert(snow.strainPercent > 0 && snow.strainPercent <= 6.5, 'Snow has bounded compression');
      assert(snow.settledPercent < .1, 'Snow relaxes after the drive');
      assert.equal(sand.strainPercent, 0, 'Sand grains retain their size');
    }
  }
} finally {
  await browser.close();
}
