#!/usr/bin/env node
// Compare the WebGPU smoke (js/smoke-wgpu.js) with the WebGL SmokeFluid it
// replaces on desktop. Both receive the same sources, camera motion, rock and
// water masks, moving slime, water field and material forces. The rendered
// smoke is composited over the same background and compared pixel by pixel.
//
//   node tools/perf/smoke-webgpu-parity.mjs
//   DUMP=/tmp/smoke BENCH=1 node tools/perf/smoke-webgpu-parity.mjs
//
// DUMP keeps side by side images and results.json. BENCH=1 also times both
// engines doing a game frame's work for two fields.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = process.env.DUMP || fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-smoke-parity-'));
fs.mkdirSync(out, { recursive: true });
const port = Number(process.env.PORT || 8891), debug = port + 1000;
const fragment = fs.readFileSync(path.join(root, 'js/sluice/190-smoke-webgl.js'), 'utf8');
const end = fragment.indexOf('  // ====== Smoke:');
assert(end > 0, 'SmokeFluid closure boundary');
const reference = fragment.slice(0, end) + '\nwindow.SmokeFluid = SmokeFluid;';
const candidate = fs.readFileSync(process.env.CANDIDATE || path.join(root, 'js/smoke-wgpu.js'), 'utf8');

// Runs in the page.
async function compare(bench) {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  const device = await adapter.requestDevice();
  const errors = [];
  device.addEventListener('uncapturederror', e => errors.push(e.error.message));
  console.error = (...a) => errors.push(a.join(' '));
  const W = 1058, H = 602, MASK_W = 768, MASK_H = 576;   // the game's domain at half size
  const worldW = 1344, worldH = 764;                      // the domain in world pixels

  // ----- Obstacles, built the way the game builds them -----
  const terrain = document.createElement('canvas');
  const sx = MASK_W / worldW, sy = MASK_H / worldH, originX = -160, originY = -96, landW = 1760, landH = 1056;
  terrain.width = Math.ceil(landW * sx * 2); terrain.height = Math.ceil(landH * sy * 2);
  const tc = terrain.getContext('2d');
  tc.scale(sx * 2, sy * 2); tc.translate(-originX, -originY);
  tc.fillRect(originX, 560, landW, 500);
  tc.fillRect(980, 380, 90, 200);
  tc.globalCompositeOperation = 'destination-out';
  tc.beginPath(); tc.ellipse(430, 600, 170, 62, 0, 0, 7); tc.fill();
  const water = new ImageData(96, 40), waterCanvas = document.createElement('canvas');
  for (let y = 0; y < 40; y++) for (let x = 0; x < 96; x++) {
    const r = Math.hypot((x - 48) / 44, (y - 26) / 12);
    water.data[(y * 96 + x) * 4 + 3] = Math.round(255 * Math.max(0, Math.min(1, (1.15 - r) * 4)));
  }
  waterCanvas.width = 96; waterCanvas.height = 40;
  waterCanvas.getContext('2d').putImageData(water, 0, 0);
  const waterWorld = [250, 548, 384, 160];                // world rectangle of the water image
  const mask = document.createElement('canvas'); mask.width = MASK_W; mask.height = MASK_H;
  const mc = mask.getContext('2d');
  function rockMask(cx, cy) {
    mc.clearRect(0, 0, MASK_W, MASK_H);
    mc.drawImage(terrain, (originX - cx) * sx, (originY - cy) * sy, terrain.width / 2, terrain.height / 2);
  }
  function rect(x, y, w, h, cx, cy) {
    return [(x - cx) / worldW, (y - cy) / worldH, (x + w - cx) / worldW, (y + h - cy) / worldH];
  }

  // ----- Two materials, tuned like the game's -----
  const cases = {
    ambient: { lane: 0, iterations: 17, scale: 0.22, options: { SIM_RESOLUTION: 160, DYE_RESOLUTION: 533, SHADING: false,
      DENSITY_DISSIPATION: 1.5, VELOCITY_DISSIPATION: 0.03, CURL: 28.5, PRESSURE: 0.24, PRESSURE_ITERATIONS: 17 }, physics: {} },
    exhaust: { lane: 1, iterations: 20, scale: 1, options: { SIM_RESOLUTION: 224, DYE_RESOLUTION: 640, SHADING: false,
      DENSITY_DISSIPATION: 0.3, VELOCITY_DISSIPATION: 0.15, CURL: 12, PRESSURE: 0.8, PRESSURE_ITERATIONS: 20 },
      physics: { HEAT: 1.4, COOLING: 0.9, BUOYANCY: 60, WEIGHT: 14, VISCOSITY: 1.5, EDGE_SPIN: 22 },
      look: { OPTICAL_DENSITY: 1, OPTICAL_BRIGHTNESS: 0.9, OPTICAL_ABSORPTION: 2.4, EDGE_SHARPNESS: 0.35 }, liquid: true }
  };
  const liquid = { n: 2600, x: new Float32Array(2600), y: new Float32Array(2600), vx: new Float32Array(2600), vy: new Float32Array(2600) };
  let seed = 7;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < liquid.n; i++) {
    liquid.x[i] = 300 + random() * 290; liquid.y[i] = 585 + random() * 60;
    liquid.vx[i] = 60 * Math.sin(i); liquid.vy[i] = 20 * Math.cos(i);
  }
  const body = { ringN: 24, ring: Array.from({ length: 24 }, (_, i) => i), px: new Float32Array(24), py: new Float32Array(24) };

  function drive(engine, spec, frame, camera, gpu, nudge = 0) {
    const cx = camera.x, cy = camera.y, dt = 1 / 60;
    if (frame) engine.scroll((cx - camera.px) / worldW, (cy - camera.py) / worldH);
    if (gpu) engine.setMasked(true);
    else {
      rockMask(cx, cy);
      if (spec.lane === 0) mc.drawImage(waterCanvas, (waterWorld[0] - cx) * sx, (waterWorld[1] - cy) * sy, waterWorld[2] * sx, waterWorld[3] * sy);
      engine.setObstacleAlpha(mask);
    }
    engine.config.wind_x = 0.02; engine.config.wind_above_y = 0.3;
    const x = (620 + 130 * Math.sin(frame * 0.05) - cx) / worldW + nudge, y = 1 - (430 + 26 * Math.cos(frame * 0.07) - cy) / worldH;
    const heat = spec.lane ? 0.035 : 0.02;
    engine.splat(x, y, 9 * Math.sin(frame * 0.3), 36, { r: heat, g: heat * 0.86, b: heat * 0.7 }, 0.05);
    engine.splat(x + 0.01, y + 0.02, 0, 14, { r: heat * 0.5, g: heat * 0.5, b: heat * 0.5 }, 0.12);
    for (let j = 0; j < 6; j++) engine.splatVelocity(x, y - 0.02 * j, 3, -40 + j * 3, 0.03 + j * 0.02);
    for (let j = 0; j < 24; j++) {
      const angle = j / 24 * Math.PI * 2;
      body.px[j] = 380 + frame * 3 + Math.cos(angle) * 46; body.py[j] = 380 + Math.sin(angle) * (34 + 5 * Math.sin(frame * 0.2));
    }
    engine.setMovingBodies([body], cx, cy, worldW, worldH, dt * spec.scale, MASK_W, MASK_H, true);
    if (spec.liquid && frame % 4 === 0) engine.setLiquidField(liquid.x, liquid.y, liquid.vx, liquid.vy, liquid.n, cx, cy, worldW, worldH, 0.64);
    engine.step(dt * spec.scale);
  }
  function cameraAt(frame) {
    const at = f => ({ x: 40 * Math.sin(f * 0.031) + f * 0.35, y: 18 * Math.sin(f * 0.043) });
    const now = at(frame), before = at(Math.max(0, frame - 1));
    return { x: now.x, y: now.y, px: before.x, py: before.y };
  }
  function background(g) {
    const sky = g.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#6d3a3f'); sky.addColorStop(0.6, '#c9a473'); sky.addColorStop(1, '#22303a');
    g.globalCompositeOperation = 'source-over'; g.fillStyle = sky; g.fillRect(0, 0, W, H);
  }
  function capture(source) {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    background(g); g.drawImage(source, 0, 0, W, H);
    return { canvas: c, data: g.getImageData(0, 0, W, H).data };
  }
  const plain = document.createElement('canvas'); plain.width = W; plain.height = H;
  const pg = plain.getContext('2d', { willReadFrequently: true }); background(pg);
  const bare = pg.getImageData(0, 0, W, H).data;

  const results = [], images = [];
  for (const [name, spec] of Object.entries(cases)) {
    const glCanvas = document.createElement('canvas'); glCanvas.width = W; glCanvas.height = H;
    const gl = window.SmokeFluid.create();
    if (!gl.init(glCanvas, spec.options)) throw Error('WebGL smoke unavailable');
    const twinCanvas = document.createElement('canvas'); twinCanvas.width = W; twinCanvas.height = H;
    const twin = window.SmokeFluid.create();
    twin.init(twinCanvas, spec.options);
    const hub = window.SmokeWGPU.create({ device });
    await hub.readyPromise;
    if (!hub.pipelinesReady) throw Error('WebGPU smoke unavailable: ' + errors.join(' | '));
    const field = spec.lane ? hub.exhaust : hub.ambient;
    field.init({ width: W, height: H }, spec.options);
    hub.view(W, H, [0, 0, 1, 1], 0);
    for (const engine of [gl, twin, field]) { engine.setPhysics(spec.physics, 0); Object.assign(engine.config, spec.look || {}); }
    for (let frame = 0; frame < 150; frame++) {
      const camera = cameraAt(frame);
      drive(gl, spec, frame, camera, false);
      drive(twin, spec, frame, camera, false, 1e-6);
      hub.paintMask(MASK_W, MASK_H, terrain, 1, rect(originX, originY, terrain.width / 2 / sx, terrain.height / 2 / sy, camera.x, camera.y),
        water, 1, rect(...waterWorld, camera.x, camera.y));
      drive(field, spec, frame, camera, true);
      const look = [5, 29, 74, 149].includes(frame);
      if (!look) { hub.submit(null); continue; }
      gl.displayPass();
      const a = capture(glCanvas);
      twin.displayPass();
      const t = capture(twinCanvas);
      field.displayPass(); hub.present();
      const b = capture(hub.renderCanvas);
      let sum = 0, square = 0, max = 0, smokeA = 0, smokeB = 0, touched = 0, drift = 0, smokeT = 0;
      for (let i = 0; i < a.data.length; i += 4) for (let c = 0; c < 3; c++) {
        const d = Math.abs(a.data[i + c] - b.data[i + c]);
        const da = Math.abs(a.data[i + c] - bare[i + c]);
        sum += d; square += d * d; if (d > max) max = d;
        const e = a.data[i + c] - t.data[i + c]; drift += e * e;
        smokeA += da; smokeB += Math.abs(b.data[i + c] - bare[i + c]); smokeT += Math.abs(t.data[i + c] - bare[i + c]);
        if (da > 3) touched++;
      }
      const n = W * H * 3;
      results.push({ name, frame, mean: sum / n, rms: Math.sqrt(square / n), max, psnr: 10 * Math.log10(65025 / Math.max(1e-9, square / n)),
        smokeWebGL: smokeA / n, smokeWebGPU: smokeB / n, smokeTwin: smokeT / n,
        twinPsnr: 10 * Math.log10(65025 / Math.max(1e-9, drift / n)), coverage: touched / n, relative: sum / Math.max(1, smokeA) });
      const pair = document.createElement('canvas'); pair.width = W * 2 + 8; pair.height = H;
      const g = pair.getContext('2d'); g.drawImage(a.canvas, 0, 0); g.drawImage(b.canvas, W + 8, 0);
      images.push({ name: name + '-' + frame, png: pair.toDataURL('image/png') });
    }
    hub.dispose();
  }

  let timing = null;
  if (bench) {
    // A game frame for two fields: masks, sources, one step and a display.
    const frames = 240, specs = Object.values(cases);
    const engines = specs.map(s => { const c = document.createElement('canvas'); c.width = W * 2; c.height = H * 2; const e = window.SmokeFluid.create(); e.init(c, s.options); e.setPhysics(s.physics, 0); return { e, c }; });
    const hub = window.SmokeWGPU.create({ device }); await hub.readyPromise;
    hub.ambient.init({ width: W * 2, height: H * 2 }, specs[0].options); hub.exhaust.init({ width: W * 2, height: H * 2 }, specs[1].options);
    hub.exhaust.setPhysics(specs[1].physics, 0);
    hub.view(1512, 860, [1 / 7, 1 / 7, 5 / 7, 5 / 7], 90);
    const settle = async () => {
      await device.queue.onSubmittedWorkDone();
      for (const { c } of engines) { const g = c.getContext('webgl2'), p = new Uint8Array(4); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, p); }
    };
    async function run(gpu) {
      await settle();
      const started = performance.now(); let script = 0;
      for (let f = 0; f < frames; f++) {
        const camera = cameraAt(f), t = performance.now();
        if (gpu) {
          hub.paintMask(MASK_W, MASK_H, terrain, 1, rect(originX, originY, terrain.width / 2 / sx, terrain.height / 2 / sy, camera.x, camera.y), water, 1, rect(...waterWorld, camera.x, camera.y));
          specs.forEach((s, i) => { const e = i ? hub.exhaust : hub.ambient; drive(e, s, f, camera, true); e.displayPass(); });
          hub.present();
        } else specs.forEach((s, i) => { drive(engines[i].e, s, f, camera, false); engines[i].e.displayPass(); });
        script += performance.now() - t;
        if (f % 8 === 7) await new Promise(r => setTimeout(r, 0));
      }
      await settle();
      return { script: script / frames, total: (performance.now() - started) / frames };
    }
    await run(false); await run(true);
    timing = { webgl: [], webgpu: [] };
    for (let i = 0; i < 3; i++) { timing.webgl.push(await run(false)); timing.webgpu.push(await run(true)); }
  }
  return { results, images, errors, timing };
}

const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><body></body>'); });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-smoke-chrome-'));
let chrome, ws, seq = 0; const pending = new Map();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const stop = () => { if (chrome && chrome.exitCode === null) chrome.kill(); };
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { stop(); process.exit(1); });
try {
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const executable = process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : path.join(os.homedir(), '.local/bin/agent-chrome-for-testing'));
  chrome = spawn(executable, ['--headless=new', '--mute-audio', '--disable-gpu-vsync', '--disable-frame-rate-limit', '--enable-unsafe-webgpu',
    '--use-angle=' + (process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'metal' : 'vulkan'), '--no-first-run',
    '--user-data-dir=' + profile, '--remote-debugging-port=' + debug, 'http://127.0.0.1:' + port + '/'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 100 && !target; i++) { try { target = (await (await fetch('http://127.0.0.1:' + debug + '/json/list')).json()).find(t => t.type === 'page' && t.url.includes(port)); } catch {} if (!target) await sleep(100); }
  assert(target, 'Browser started');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = e => { const m = JSON.parse(e.data), p = pending.get(m.id); if (p) { pending.delete(m.id); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++seq, { resolve, reject }); ws.send(JSON.stringify({ id: seq, method, params })); });
  const run = async expression => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)); return r.result.value; };
  for (let i = 0; i < 50 && !(await run(`document.readyState === 'complete' && location.port === '${port}'`)); i++) await sleep(50);
  await run(reference + ';0'); await run(candidate + ';0');
  const report = await run('(' + compare.toString() + ')(' + (process.env.BENCH === '1') + ')');
  for (const { name, png } of report.images) fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(png.split(',')[1], 'base64'));
  delete report.images;
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2));
  for (const r of report.results) console.log(`${r.name.padEnd(8)} frame ${String(r.frame).padStart(3)}  PSNR ${r.psnr.toFixed(1)} dB  mean ${r.mean.toFixed(3)}  max ${r.max}  smoke ${r.smokeWebGL.toFixed(3)} / ${r.smokeWebGPU.toFixed(3)}  (WebGL against itself nudged: ${r.twinPsnr.toFixed(1)} dB, ${r.smokeTwin.toFixed(3)})`);
  if (report.timing) for (const k in report.timing) console.log(k.padEnd(7), report.timing[k].map(t => `script ${t.script.toFixed(2)} ms, complete ${t.total.toFixed(2)} ms`).join(' | '));
  if (report.errors.length) console.log('errors', report.errors.slice(0, 6));
  assert.equal(report.errors.length, 0, 'No GPU errors');
  // Turbulence amplifies rounding. Early frames have to agree outright. Later
  // ones may drift about as far as the reference drifts from itself, with the
  // same amount of smoke in the air.
  for (const r of report.results) {
    assert(r.psnr > (r.frame < 30 ? 55 : Math.min(45, r.twinPsnr - 6)), `${r.name} frame ${r.frame} looks different`);
    const spread = Math.abs(r.smokeTwin / r.smokeWebGL - 1);
    assert(Math.abs(r.smokeWebGPU / r.smokeWebGL - 1) < 0.05 + 2 * spread, `${r.name} frame ${r.frame} has a different amount of smoke`);
  }
  console.log('Smoke matches. Images: ' + out);
} finally {
  if (ws) ws.close();
  stop(); server.close();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
}
