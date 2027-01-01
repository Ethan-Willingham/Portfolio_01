// Live rig and particle solver. Run after building with node tools/sluice-soft-ground-check.mjs
// --mobile exercises landscape D-pad input and --cpu selects the mobile fallback.
// Optional SCEN=snow-left,brake narrows the run. DUMP=... writes per-frame traces.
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
const cpu = process.argv.includes('--cpu'), mobile = cpu || process.argv.includes('--mobile');
const dump = process.env.DUMP;
const cases = ['snow-right', 'snow-left', 'ripples', 'sand-left', 'sand-right', 'mixed', 'return', 'shaft', 'tunnel', 'brake', 'impact', 'drill'];
const selected = process.env.SCEN ? process.env.SCEN.split(',') : cases;
for (const name of selected) assert(cases.includes(name), 'Unknown scenario ' + name);

// Injected in memory. Place the rig once per run. The game then owns its pose
// and velocity. Drive by simulation time so slow frames do not shorten a run.
async function trial({ name, touch }) {
  const ramp = name.includes('-') || name === 'mixed' || name === 'return', dir = name.endsWith('left') ? -1 : 1;
  const ripples = name === 'ripples';
  const confined = name === 'tunnel', gap = name === 'shaft', impact = name === 'impact';
  const center = (82 + .5) * TILE, surface = SKY_ROWS * TILE;
  const setInput = (axis = 0, up = false, down = false) => {
    const pad = touch ? dpad : keys;
    pad[touch ? 'right' : 'ArrowRight'] = axis > 0;
    pad[touch ? 'left' : 'ArrowLeft'] = axis < 0;
    pad[touch ? 'down' : 'ArrowDown'] = down;
    pad[touch ? 'up' : 'ArrowUp'] = up;
  };
  setInput();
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
  for (let r = -3; r < 9; r++) {
    for (let c = 68; c <= 96; c++) {
      const wall = confined && (r === -3 || c === 85);
      const ground = r >= 0 && !(gap && r < 6 && Math.abs(c - 82) <= 1);
      world[SKY_ROWS + r][c] = wall ? { type: 'foundation', hp: ORES.foundation.hp }
        : ground ? { type: 'dirt', hp: ORES.dirt.hp } : null;
      invalidateTerrainAround(SKY_ROWS + r, c);
    }
  }
  drilling = null;
  resetLandingFeedback();
  const start = ripples ? -210 : ramp ? -dir * 166 : name === 'brake' ? -48 : 0;
  const drop = ramp ? 0 : confined ? 35 : impact ? 215 : 70;
  Object.assign(player, {
    x: center + start - PLAYER_W / 2, y: surface - PLAYER_H - drop,
    vx: 0, vy: impact ? flyTune.maxFall : 0, onGround: ramp, onJello: false,
    thrustSpool: 0, thrusting: false, drillGlideT: 0, drillCooldownT: 0, dir, fuel: maxFuel
  });
  cam.snap = true;
  updateCamera();
  // Identical packing for both materials. Only their origin differs.
  const half = ripples ? 268 : 120;
  for (let dx = -half; dx <= half; dx += 1.4) {
    if (gap && Math.abs(dx) > 20 || confined && dx > 78) continue;
    // A level approach exposes false pitch from the rig's own rut.
    // Follow it with closely spaced, uneven bumps on the same bed.
    const height = ripples ? 19 + (dx < 0 ? 0 : 3 * Math.sin(.17 * dx) + 1.5 * Math.sin(.31 * dx))
      : ramp ? Math.min(30, (120 - Math.abs(dx)) * .32) : gap ? 8 : 26;
    const sand = name.startsWith('sand') || name === 'mixed' && dx > 0;
    for (let h = 1; h < height; h += 1.4) {
      const x = center + dx + .24 * (wHash(Math.floor(dx * 10), Math.floor(h * 10), 915) - .5);
      if (addLiquidParticle(5, x, surface - h - (gap ? 22 : 0), 0, 0, sand ? 2 : 3) < 0) throw Error('Fixture overflow');
      snow.active++;
    }
  }
  snow.mass = snow.emitted = snow.active;
  const initial = snow.active, frames = [], deadline = performance.now() + 20000;
  const duration = { return: 5, shaft: .85, tunnel: 2.15, brake: 2.86, drill: 3.5, impact: 2 }[name] || 4;
  let t = 0, collected = 0;
  while (t < duration) {
    if (name === 'return') {
      // Release uphill, wait on the sloping bed, then reverse three times.
      setInput(t < .5 ? 0 : t < 1.13 ? 1 : t < 2.2 ? 0 : t < 2.6 ? -1 : t < 3.7 ? 1 : -1);
    } else if (ripples) setInput(t < 1 ? 0 : 1);
    else if (ramp) setInput(t < .5 ? 0 : dir);
    if (confined) setInput(t >= .95 ? 1 : 0, t >= 1.8);
    if (name === 'brake') setInput(t >= 1.5 && t < 1.78 ? 1 : 0, t >= 2.5);
    if (name === 'drill') setInput(0, false, t >= 1.25);
    if (impact && t >= 1.25 && !collected) collected = liquidToolExtract(center, surface - 12, 52, 2048)[5];
    await new Promise(requestAnimationFrame);
    if (performance.now() > deadline || gameOver) throw Error(name + ' stalled');
    t = snow.time;
    const x = player.x + PLAYER_W / 2 - center, h = surface - player.y - PLAYER_H;
    const { vx, vy, onGround } = player;
    if (!Number.isFinite(x + h + vx + vy) || solidAt(player.x, player.y, PLAYER_W, PLAYER_H))
      throw Error(name + ' in solid or invalid ' + JSON.stringify({ t, x, h, vx, vy }));
    frames.push({ t, x, h, vx, vy, onGround, drilling: !!drilling, dug: !world[SKY_ROWS][82],
      tilt: player.bodyTiltRender, load: player.softLoad, plow: player.softPlow, slope: player.softSlope, sand: player.softSand });
    if (((ramp || ripples) && dir * x >= 220) || (name === 'drill' && h < -16)) break;
  }
  setInput();
  return { initial, remaining: __particleSnow.stats().mass, collected, frames };
}

function verify(name, { initial, remaining, collected, frames }) {
  const failed = [], last = frames.at(-1);
  const check = (ok, msg) => { if (!ok) failed.push(name + ' ' + msg); };
  const max = samples => Math.max(...samples.map(p => p.h)), min = samples => Math.min(...samples.map(p => p.h));
  const rest = frames.filter(p => p.t > .8 && p.t < 1.24);
  const loaded = frames.filter(p => p.load > 0 && p.onGround);
  console.log(name, 'loaded frames', loaded.length, 'ride height', loaded.length ? max(loaded).toFixed(1) : 'none',
    'end x,h', last.x.toFixed(1), last.h.toFixed(1), 'grains', initial, remaining + collected);
  check(remaining + collected === initial, 'lost or gained material');
  if (name === 'ripples') {
    const flat = frames.filter(p => p.x > -145 && p.x < -30);
    const rough = frames.filter(p => p.x > 10 && p.x < 190);
    const degrees = 180 / Math.PI;
    const pitch = degrees * Math.max(...flat.map(p => Math.abs(p.tilt)));
    // Integrate angular travel over the same distance at any frame rate.
    const travel = key => rough.slice(1).reduce((sum, p, i) => sum + Math.abs(p[key] - rough[i][key]), 0);
    console.log('  peak level pitch (deg)', pitch.toFixed(1), 'total rocking (deg)', (travel('tilt') * degrees).toFixed(1),
      'vertical travel (px)', travel('h').toFixed(1));
    check(last.x > 190 && flat.length > 4 && rough.length > 8 && min(rough) > 5, 'failed to ride across the bumps');
    check(pitch < 7, 'rig climbed its own ridge on level powder');
    check(travel('tilt') * degrees < 48 && travel('h') < 16, 'excessive rocking or bounce over small bumps');
  } else if (name.includes('-') || name === 'mixed') {
    // Momentum can carry the rig briefly off a crest. Require contact on the
    // approach and actual chassis height over the summit independently.
    const center = frames.filter(p => Math.abs(p.x) < 25), dir = name.endsWith('left') ? -1 : 1;
    check(max(center) > 12, 'tracks did not climb the bank');
    if (name.startsWith('snow') || name.startsWith('sand')) {
      const climb = frames.filter(p => dir * p.x > -73 && dir * p.x < -22);
      const speed = climb.reduce((sum, p) => sum + dir * p.vx, 0) / climb.length;
      console.log('  uphill px/s', speed.toFixed(1));
      if (name.startsWith('snow')) {
        check(speed > 95 && speed < 177 && climb.some(p => p.plow > .2), 'powder gave no resistance or stalled the rig');
      } else check(climb.every(p => !p.plow), 'snow resistance applied to sand');
    }
    check(loaded.some(p => dir * p.x < -25 && dir * p.slope < -.04), 'did not pitch uphill');
    check(dir * last.x >= 220 && Math.abs(last.h) < 2, 'failed to descend to dirt');
    if (!name.startsWith('sand')) check(loaded.some(p => p.sand < .1), 'no snow contact');
    if (!name.startsWith('snow')) check(loaded.some(p => p.sand > .9), 'no sand contact');
  } else if (name === 'return') {
    const parked = frames.filter(p => p.t >= 1.75 && p.t < 2.18);
    check(parked.length && parked.every(p => Math.abs(p.vx) < 2) && min(parked) > 4, 'did not come to rest on the bank');
    check(parked.some(p => p.load > 0 && p.slope < -.04), 'not supported on the slope');
    check(frames.some(p => p.t > 2.2 && p.t < 2.6 && p.vx < -80) &&
      frames.some(p => p.t > 2.6 && p.t < 3.7 && p.x > 15) && last.x < -85, 'reversals lost steering');
  } else if (name === 'shaft') {
    check(!frames.some(p => p.onGround && p.h > -160) && min(frames) < -100, 'airborne snow held the rig over a shaft');
  } else if (name === 'tunnel') {
    check(last.x > 48 && last.x <= 70 && max(frames) <= 38 && last.h > 32, 'tunnel jam or wall penetration');
  } else {
    check(rest.length > 2 && min(rest) > 8 && max(rest) - min(rest) < 4 && rest.at(-1).onGround, 'unstable or sunken tracks');
    if (name === 'brake') {
      const stopped = frames.filter(p => p.t > 2.3 && p.t < 2.5);
      check(stopped.length && stopped.every(p => p.x > -26 && p.x < 65 && Math.abs(p.vx) < 5 && p.h > 6), 'braking');
      check(last.h > max(stopped) + 35 && last.vy < 0 && !last.onGround, 'jet failed to release');
    } else if (name === 'impact') {
      check(collected > 0 && Math.abs(last.h) < 2 && last.onGround, 'stale support after scooping');
    } else {
      check(frames.some(p => p.drilling && p.h < 3) && last.dug && last.h < -12, 'Down failed to reach and drill dirt');
    }
  }
  return failed;
}

const browser = await playwright.chromium.launch({
  executablePath: join(homedir(), '.local/bin/agent-chrome-for-testing'),
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--disable-gpu-sandbox']
});
try {
  const page = await browser.newPage({ isMobile: mobile, hasTouch: mobile,
    viewport: mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 } });
  const errors = [], failed = [];
  page.on('pageerror', e => errors.push(e.message));
  // Never expose the injected test hook on the network or open a real save.
  const src = readFileSync(join(root, 'js/sluice.js'), 'utf8'), at = src.lastIndexOf('})();');
  assert(at > 0);
  const hooks = 'window.__groundTrial=' + trial + '; window.__groundReady=()=>introPhase==="done" && {version:GAME_VERSION,gpu:!!(liquidWGPU&&liquidWGPU.simActive)};';
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), path = resolve(root, '.' + url.pathname);
    if (url.hostname !== 'localhost' || !path.startsWith(root) || !existsSync(path)) return route.abort();
    if (path === join(root, 'js/sluice.js'))
      return route.fulfill({ body: src.slice(0, at) + hooks + src.slice(at), contentType: 'text/javascript' });
    return route.fulfill({ path });
  });
  await page.goto('http://localhost/grand-motherload.html?snow=1&nosave=1&nopause=1&cpufire=1' + (cpu ? '&cpuwater=1' : ''));
  await page.waitForFunction(() => window.__groundReady?.() || window.__bootErr, null, { timeout: 90000 });
  const ready = await page.evaluate(() => window.__groundReady?.() || window.__bootErr);
  assert.equal(ready.gpu, !cpu, JSON.stringify({ ready, errors }));
  console.log(ready.version, cpu ? 'CPU' : 'WebGPU', mobile ? 'D-pad' : 'keyboard');
  for (const name of selected) {
    const data = await page.evaluate(args => window.__groundTrial(args), { name, touch: mobile });
    if (dump) {
      mkdirSync(dump, { recursive: true });
      writeFileSync(join(dump, name + '.json'), JSON.stringify(data));
    }
    failed.push(...verify(name, data));
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(failed, []);
} finally {
  await browser.close();
}
