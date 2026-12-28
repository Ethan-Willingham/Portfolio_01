// Hitches as a budget phone would feel them. Plays a scripted trip with real
// touches on an emulated phone, with the page's processor slowed, and reports
// every frame's gap beside the game's own timers. No profiler: attaching one
// makes memory cleanup look ten times longer than it is.
//
//   node tools/perf/hitches.mjs [surface|flight|lake|dig] [--cpu=5] [--warm] [--desktop] [--ref=<commit>]
//
// --cpu=5   how many times slower than this computer (5 matched a Galaxy A15 on an M1 Pro)
// --warm    make the trip once first, so the browser has compiled the code it needs
// --ref     play an older version of the game's scripts, for comparison
// Compare two versions side by side, or one right after the other, never against an old number.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2), flag = name => (args.find(a => a.startsWith('--' + name + '=')) || '').split('=')[1];
const trip = args.find(a => !a.startsWith('--')) || 'surface', slow = Number(flag('cpu') || 5), ref = flag('ref'), desktop = args.includes('--desktop');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.m4a': 'audio/mp4' };

const server = http.createServer((request, response) => {
  try {
    const name = decodeURIComponent(new URL(request.url, 'http://x').pathname).slice(1), file = path.join(root, name);
    if (!file.startsWith(root + path.sep)) throw new Error('outside');
    let data = ref && /^js\/(sluice|liquid-wgpu|smoke-wgpu|fire-wgpu|audio)\.js$/.test(name) ? execFileSync('git', ['show', ref + ':' + name], { cwd: root, maxBuffer: 64 << 20 }) : fs.readFileSync(file);
    // A door into the game's own scope, for its timers and for placing the rig.
    if (name === 'js/sluice.js') { const text = data.toString(), end = text.lastIndexOf('})();'); data = text.slice(0, end) + '\nwindow.__game=function(code){return eval(code);};\n' + text.slice(end); }
    response.writeHead(200, { 'Content-Type': types[path.extname(name)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); response.end(data);
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port, profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-hitches-'));
const browser = spawn(process.env.CHROME || path.join(os.homedir(), '.local/bin/agent-chrome-for-testing'),
  ['--headless=new', '--mute-audio', '--enable-unsafe-webgpu', '--no-first-run', '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'], { stdio: 'ignore' });
let socket;
async function close(code) {
  try { socket.close(); } catch {}
  if (browser.exitCode === null) browser.kill();
  server.close(); await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => { browser.kill(); process.exit(1); });
setTimeout(() => { console.error('Gave up after three minutes.'); browser.kill(); process.exit(2); }, 180000).unref();

try {
  let debug = 0;
  for (let i = 0; i < 150 && !debug; i++) { try { debug = +fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { await sleep(100); } }
  const target = (await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json()).find(t => t.type === 'page');
  socket = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r, j) => { socket.onopen = r; socket.onerror = j; });
  let id = 0; const waiting = new Map(), errors = [];
  socket.onmessage = event => {
    const m = JSON.parse(event.data), p = waiting.get(m.id); waiting.delete(m.id);
    if (p) m.error ? p[1](new Error(JSON.stringify(m.error))) : p[0](m.result);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((r, j) => { waiting.set(++id, [r, j]); socket.send(JSON.stringify({ id, method, params })); });
  const run = async code => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const game = code => run('__game(' + JSON.stringify(code) + ')');
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls: ['*googletagmanager.com*', '*google-analytics.com*'] });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (desktop) await send('Emulation.setDeviceMetricsOverride', { width: 1512, height: 860, deviceScaleFactor: 2, mobile: false });
  else {
    await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Mobile Safari/537.36', platform: 'Linux armv8l' });
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await send('Emulation.setDeviceMetricsOverride', { width: 891, height: 411, deviceScaleFactor: 2.625, mobile: true, screenWidth: 891, screenHeight: 411, screenOrientation: { type: 'landscapePrimary', angle: 90 } });
  }
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `addEventListener('DOMContentLoaded',()=>{document.body.classList.add('gm-fs');document.body.appendChild(document.querySelector('.game-wrapper'));const c=document.createElement('style');c.textContent='#game-pause,.game-header,#gm-pause-btn{display:none!important}.game-wrapper{max-width:none!important}.game-canvas-area{width:100%!important;height:100%!important}';document.head.appendChild(c);dispatchEvent(new Event('resize'));});` });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/grand-motherload.html?snow=1&nosave=1&nopause=1` });
  for (let i = 0; ; i++) { let ready = false; try { ready = await run(`!!window.__game&&__game("introPhase==='done'")`); } catch {} if (ready) break; if (i > 600) throw new Error('the game did not start ' + errors.join(' | ')); await sleep(100); }

  // The drive wheel takes one finger; between two directions means both.
  const parts = [], keys = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }, codes = { up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39] };
  const hold = async (name, seconds, ...ways) => {
    parts.push([await run('performance.now()'), name]);
    const key = (way, type) => send('Input.dispatchKeyEvent', { type, key: codes[way][0], code: codes[way][0], windowsVirtualKeyCode: codes[way][1] });
    if (desktop) for (const way of ways) await key(way, 'rawKeyDown');
    else if (ways.length) { const v = ways.reduce((a, w) => [a[0] + keys[w][0], a[1] + keys[w][1]], [0, 0]), n = Math.hypot(...v); await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 782 + v[0] / n * 66, y: 238 + v[1] / n * 66 }] }); }
    await sleep(seconds * 1000);
    if (desktop) for (const way of ways) await key(way, 'keyUp'); else if (ways.length) await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const place = async (column, drill) => { await game(`(function(){player.x=player.renderX=(${column})*TILE+2;player.y=player.renderY=SKY_ROWS*TILE-PLAYER_H-2;player.vx=player.vy=0;player.fuel=getMaxFuel();player.hull=getMaxHull();cargo.length=0;${drill ? 'upgrades.drillLevel=' + drill + ';' : ''}cam.snap=true;})()`); await sleep(500); };
  let site = 0;
  const trips = {
    surface: async () => { await hold('standing', 1.5); await hold('drive right', 2.5, 'right'); await hold('drive left', 2.5, 'left'); await hold('hop', 1.2, 'up'); await hold('land', 1.5); await hold('hop again', 1, 'up'); await hold('land again', 1.5); },
    flight: async () => { await hold('fly right', 3.5, 'up', 'right'); await hold('glide', 1.5, 'right'); await hold('fly left', 4, 'up', 'left'); await hold('land', 2.5); },
    lake: async () => { await place('surfacePonds[1].cL-6'); await hold('into the lake', 3.5, 'right'); await hold('swim', 2, 'left'); await hold('dive', 1.5, 'down'); await hold('fly out', 2, 'up', 'right'); },
    dig: async () => { await place('DECK_LEFT_COL-24-' + 8 * site++, 6); await hold('dig down', 5, 'down'); await hold('dig right', 2.5, 'right'); await hold('fly up', 2, 'up'); }
  };
  if (!trips[trip]) throw new Error('trips: ' + Object.keys(trips).join(', '));
  if (args.includes('--warm')) { await trips[trip](); parts.length = 0; }
  await game(`(function(){window.__frames=[];var step=loop,last=0,skipped=0;loop=function(t){var a=performance.now(),r=step(t),b=performance.now();if(gpuGateSkips!==skipped){skipped=gpuGateSkips;if(b-a<1)return r;}if(last)__frames.push([a,a-last,b-a,Object.assign({},perfBucketsRaw)]);last=a;return r;};})()`);
  await send('Emulation.setCPUThrottlingRate', { rate: slow }); await sleep(400); await run('__frames.length=0');
  await trips[trip]();
  const frames = (await run('__frames')).slice(3), at = (list, p) => { const s = [...list].sort((a, b) => a - b); return s[Math.floor(p * (s.length - 1))] || 0; };
  const gaps = frames.map(f => f[1]), script = frames.map(f => f[2]), usualGap = at(gaps, 0.5), usual = at(script, 0.5), seconds = gaps.reduce((a, b) => a + b, 0) / 1000;
  // A hitch: the picture stood still at least one display refresh longer than usual.
  const hitches = gaps.filter(g => g > usualGap + 13), show = list => 'usual ' + at(list, 0.5).toFixed(1) + ', 95% ' + at(list, 0.95).toFixed(1) + ', 99% ' + at(list, 0.99).toFixed(1) + ', worst ' + at(list, 1).toFixed(0) + ' ms';
  console.log(`${ref || await game('GAME_VERSION')} ${trip}, ${desktop ? 'desktop' : 'phone'}, processor slowed ${slow}x${args.includes('--warm') ? ', second lap' : ''}`);
  console.log(`  ${(frames.length / seconds).toFixed(1)} fps   gaps: ${show(gaps)}   script: ${show(script)}`);
  console.log(`  ${(hitches.length / seconds).toFixed(2)} hitches a second, ${(hitches.reduce((a, g) => a + g - usualGap, 0) / seconds).toFixed(1)} ms lost to them a second`);
  const typical = {}; for (const f of frames) for (const k in f[3]) typical[k] = typical[k] ?? at(frames.map(g => g[3][k] || 0), 0.5);
  const part = time => { let name = 'start'; for (const [t, n] of parts) if (t <= time) name = n; return name; };
  for (const f of frames.filter(f => f[2] > usual + 8).sort((a, b) => b[2] - a[2]).slice(0, 12)) console.log('  ' + f[2].toFixed(0).padStart(4) + ' ms, ' + part(f[0]) + ': ' + Object.entries(f[3]).map(([k, v]) => [k, v - typical[k]]).filter(([k, v]) => v > 1.5 && !/total|update.main/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => k + ' +' + v.toFixed(0)).join(', '));
  if (errors.length) console.log('  errors: ' + errors.slice(0, 3).join(' | '));
  await close(errors.length ? 1 : 0);
} catch (error) { console.error(error); await close(1); }
