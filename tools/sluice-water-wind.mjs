// Exercise the mine's actual water steps in a closed trough. Hold the
// chassis clear of the water so hull contact cannot stand in for jet wash.
// node tools/sluice-water-wind.mjs [--mobile | --cpu]
import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright-core')); }
catch (e) {
  if (e.code !== 'MODULE_NOT_FOUND') throw e;
  ({ chromium } = require(join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright-core')));
}
const root = fileURLToPath(new URL('../', import.meta.url));
const js = resolve(process.env.SLUICE_JS_DIR || join(root, 'js'));
const cpu = process.argv.includes('--cpu'), mobile = process.argv.includes('--mobile');
const dump = process.env.DUMP;

// Installed in the private scope of the test response only.
function chamber() {
  demoActivity.cancelFrame(gameRafId);
  gameRafId = 0;
  gamePaused = false;
  tutorialDone = true;
  p3.hints = false;
  clearLoadingInput();
  document.getElementById('hc-cue').hidden = true;
  skySlimes = []; jelloBodies = [];
  surfacePonds = []; surfacePondBasins = [];
  rainReset(true, true);
  const gpu = liquidWGPU?.simActive ? liquidWGPU : null;
  const cx = 82 * TILE, ground = SKY_ROWS * TILE;
  const floor = ground + 2 * TILE, line = ground + 18, half = 4 * TILE;
  let count, surfaceY;
  function reset({ gap = 52, tilt = 0, roof = false, sleep = false, drop = false }) {
    liquidCount = liquidOps.length = 0;
    liquidOpsOverflow = true;
    liquidMutationSeq++;
    liquidPendingDt = liquidStepAcc = 0;
    liquidFrozenAll = false;
    liquidStimT = 12;
    LIQUID_CALM = LIQUID_CALM_MAX;
    liquidFracEMA = 0;
    surfaceWind.age = surfaceWind.current = surfaceWind.distance = 0;
    surfaceY = roof ? line + 21 : line;
    for (let r = SKY_ROWS; r <= SKY_ROWS + 2; r++) for (let c = 76; c < 88; c++) {
      world[r][c] = c >= 78 && c < 86 && r < SKY_ROWS + 2 && !(roof && r === SKY_ROWS)
        ? null : {type:'stone', hp:ORES.stone.hp};
      invalidateTerrainAround(r, c);
    }
    const x = cx - PLAYER_W / 2, y = line - gap - PLAYER_H;
    Object.assign(player, { x, y, renderX:x, renderY:y, dir:1, vx:0, vy:0, waterFrac:0, fuel:maxFuel,
      bodyTiltRender:tilt, onGround:false, thrusting:false, lastMoveU:false, thrustSpool:0 });
    rigMotion.owner = rigMotion.current = null;
    rocketIntensity = 0;
    zoomMode = 'in'; resize(); cam.snap = true; updateCamera();
    lightingInit();
    cam.y = ground - screenH * .52;
    if (drop) {
      // A moving drop can catch wind far below a resting pool's wake
      // threshold, so it also checks wind shielding independently.
      addLiquidParticle(0, cx + 40, roof ? ground + 39 : ground - 60, 0, 0, 0);
      count = liquidCount;
      return;
    }
    const lake = {cL:78,cR:85,d:2,beds:Array(8).fill(2),line:roof ? 35 : 10};
    rainLakeRows(lake);
    const rows = rainLakeRestRows(lake,lake.startVolume,!!gpu);
    for (const row of rows) for (let i=0; i<row.n; i++)
      if (addLiquidParticle(0, row.x + (i+.5)*row.dx, row.y, 0, 0, 0) < 0) throw Error('Trough overflow');
    count = liquidCount;
    if (sleep) liquidSleeping.fill(1, 0, count);
  }
  async function advance({ wind = 0, power = 0, frames, hz = 60 }) {
    const start = gpu?.simulationClock;
    surfaceWind.current = wind;
    player.lastMoveU = player.thrusting = power > 0;
    player.thrustSpool = rocketIntensity = power;
    for (let f = 0; f < frames; f++) {
      const dt = 1 / hz;
      surfaceWind.age += dt;
      surfaceWind.distance += p4WindSpeed() * dt;
      updateLiquids(dt);
      if (gpu && f % 12 === 11) await gpu.queue.onSubmittedWorkDone();
    }
    if (liquidCount !== count || (gpu && !gpu.simActive)) throw Error('Lost water or GPU');
    // Sample the exact final step, independently of the async game mirror.
    let pos;
    if (gpu) {
      const size = count * 16;
      const buf = gpu.device.createBuffer({size, usage:GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST});
      const enc = gpu.device.createCommandEncoder();
      enc.copyBufferToBuffer(gpu.buf.pos, 0, buf, 0, size);
      gpu.queue.submit([enc.finish()]);
      await buf.mapAsync(GPUMapMode.READ);
      pos = new Float32Array(buf.getMappedRange().slice(0));
      buf.unmap(); buf.destroy();
    }
    let total = 0, peak = 0, spread = 0, m = 0, crest = 0, surface = 0, n = 0, left = 0, right = 0;
    const top = new Array(32).fill(floor);
    for (let i = 0; i < count; i++) {
      const x = (gpu ? pos[4*i] : liquidX[i]) - cx, y = gpu ? pos[4*i+1] : liquidY[i];
      const u = gpu ? pos[4*i+2] : liquidVX[i], v = gpu ? pos[4*i+3] : liquidVY[i];
      if (!Number.isFinite(x+y+u+v)) throw Error('Nonfinite water');
      const speed = Math.hypot(u, v);
      total += speed; peak = Math.max(peak, speed);
      crest = Math.max(crest, surfaceY - y);
      const b = Math.floor((x+half)/8);
      if (b >= 0 && b < top.length) top[b] = Math.min(top[b], y);
      if (y < surfaceY + 10 && Math.abs(x) < half - 20) {
        surface += u; n++;
        if (Math.abs(x) < 46) { spread += Math.sign(x) * u; m++; }
      }
      if (Math.abs(x) < 70) { if (x < 0) left += speed; else right += speed; }
    }
    const rate = gpu ? { rate:(gpu.simulationClock-start)/(frames/hz*LIQUID_TIMESCALE) } : {};
    if (count === 1) return {peak, drift:gpu ? pos[2] : liquidVX[0], ...rate};
    return { motion:total/count, peak, crest, drift:surface/Math.max(n,1), spread:spread/Math.max(m,1),
      bias:(right-left)/Math.max(1,right+left), depth:(top[15]+top[16])/2-surfaceY,
      rough:Math.max(...top.slice(3,-3))-Math.min(...top.slice(3,-3)), ...rate };
  }
  return { reset, advance, draw:() => render(), gpu:!!gpu, version:GAME_VERSION };
}

const browser = await chromium.launch({executablePath:join(homedir(), '.local/bin/agent-chrome-for-testing'),
  args:['--enable-unsafe-webgpu','--use-angle=metal','--disable-gpu-sandbox','--mute-audio']});
try {
  const page = await browser.newPage({hasTouch:mobile, isMobile:mobile,
    viewport:mobile ? {width:844, height:390} : {width:1280, height:720}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,500)); });
  const src = readFileSync(join(js, 'sluice.js'), 'utf8'), at = src.lastIndexOf('})();');
  assert(at > 0);
  const hook = 'window.__chamber=' + chamber + ';window.__loaded=()=>introPhase==="done"&&(' + cpu + '||liquidWGPU?.simActive);';
  await page.route('**/*', route => {
    const u = new URL(route.request().url()), path = resolve(root, '.' + u.pathname);
    if (u.hostname !== 'localhost' || !path.startsWith(root) || !existsSync(path)) return route.abort();
    if (path === join(root,'js/sluice.js'))
      return route.fulfill({body:src.slice(0,at)+hook+src.slice(at),contentType:'text/javascript'});
    return route.fulfill({path:path===join(root,'js/liquid-wgpu.js') ? join(js,'liquid-wgpu.js') : path});
  });
  await page.goto('http://localhost/grand-motherload.html?nosave=1&nopause=1&snow=0&rain=0&cpufire=1' + (cpu ? '&cpuwater=1' : ''));
  await page.waitForFunction(() => window.__loaded?.() || window.__bootErr, null, {timeout:90000});
  const boot = await page.evaluate(() => {
    if (window.__bootErr) return window.__bootErr;
    const api = window.trial = window.__chamber();
    return {version:api.version,gpu:api.gpu};
  });
  console.log(boot);
  assert.equal(boot.gpu,!cpu,JSON.stringify(errors));
  const reset = (opts={}) => page.evaluate(o=>trial.reset(o),opts);
  const results = {};
  async function run(name, opts) {
    const result = results[name] = await page.evaluate(o=>trial.advance(o),opts);
    console.log(name, Object.entries(result).map(([k,v])=>k+'='+v.toFixed(2)).join(' '));
    if (dump) {
      mkdirSync(dump,{recursive:true});
      await page.evaluate(()=>trial.draw());
      await page.screenshot({path:join(dump, name+'.png')});
    }
  }
  await reset();
  await run('still',{frames:160});
  await run('breeze',{frames:75,wind:.32});
  await run('right',{frames:90,wind:.85});
  await run('left',{frames:90,wind:-.85});
  await run('ease',{frames:160});
  for (const [name, setup] of Object.entries({
    wash:{}, bank:{tilt:-.42}, high:{gap:188,sleep:true}, roof:{roof:true,sleep:true}, asleep:{sleep:true}
  })) {
    await reset(setup);
    await run(name,{frames:18,power:1,wind:setup.roof ? 1 : 0});
    if (name==='wash') {
      await run('hover',{frames:45,power:1});
      await run('rebound',{frames:30});
      // The CPU's whole-pool rest brake can wait six seconds for large
      // waves to die down. The GPU damps individual quiet cells sooner.
      await run('release',{frames:cpu ? 510 : 150});
    }
  }
  for (const roof of [false, true]) {
    await reset({drop:true, roof});
    await run(roof ? 'coveredDrop' : 'spray',{frames:9,wind:.85});
  }
  if (!cpu) {
    await reset();
    for (const hz of [60,30,24,15]) await run('fps'+hz,{hz,frames:hz,wind:.55,power:.35});
  }
  const { right, left, breeze, ease, wash, hover, release, bank, high, roof, asleep } = results;
  assert(right.drift > 4 && left.drift < -4, 'Surface flow follows a gust and reverses');
  assert(Math.abs(breeze.drift) < Math.max(right.drift, -left.drift), 'Lighter wind has less effect');
  assert(Math.abs(ease.drift) < 4, 'Current subsides in still air');
  assert(wash.spread > 10 && wash.depth > 7 && wash.crest > 4, 'Thrust pushes the centre down and both crests outward');
  assert(hover.depth > 6 && hover.depth < 40, 'A steady hover maintains a hollow without excavating the lake');
  assert(results.rebound.depth < hover.depth * .5, 'The hollow refills within half a second');
  assert(Math.abs(release.depth) < 9 && release.rough < hover.rough, 'Water returns when thrust stops');
  assert(bank.drift > 3 && bank.depth < wash.depth - 4, 'Banking aims the splash off centre');
  assert(asleep.spread > 5 && asleep.depth > 6, 'Jet wakes a resting pool without touching it');
  assert.equal(high.peak, 0, 'Water outside the plume stays at rest');
  assert.equal(roof.peak, 0, 'Solid rock shields the pool from wind and jets');
  assert(results.spray.drift > right.drift, 'Spray follows the wind more readily than the pool');
  assert(Math.abs(results.coveredDrop.drift) < .2, 'A falling drop under rock feels no crosswind');
  if (!cpu) assert(results.spray.rate > .95, 'Fresh spray never inherits sleep from the last readback');
  for (const [key,row] of Object.entries(results)) {
    assert(row.peak < 400, key + ' has bounded water speeds');
    if (key.startsWith('fps')) assert(Math.abs(row.rate - 1) < .007, key + ' keeps real time within a water step');
  }
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
