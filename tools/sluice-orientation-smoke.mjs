// Real browser rotations: mobile freezes in portrait, desktop stays responsive.
// Run: node tools/sluice-orientation-smoke.mjs. Owns its testing browser.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8321), debug = port + 1000;
const profile = fs.mkdtempSync('/tmp/sluice-orientation-');
const out = process.env.DUMP || '/tmp/sluice-orientation-qa';
fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], pending = new Map();
let ws, chrome, seq = 0;
const server = createServer((req, res) => {
  try {
    const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + '/')) { res.writeHead(403).end(); return; }
    let data = fs.readFileSync(file);
    if (file === path.join(root, 'js/sluice.js')) {
      const src = data.toString(), end = src.lastIndexOf('})();');
      assert(end >= 0, 'bundle IIFE seam exists');
      data = Buffer.from(src.slice(0, end) + 'window.__orientationTest = function(source) { return eval(source); };\n' + src.slice(end));
    }
    const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' };
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' }); res.end(data);
  } catch { res.writeHead(404).end(); }
});
function cleanup() {
  try { ws?.close(); } catch {}
  chrome?.kill(); server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch {}
}
process.on('SIGINT', () => { cleanup(); process.exit(130); });
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 60000);
    pending.set(id, { resolve(value) { clearTimeout(timer); resolve(value); }, reject(error) { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
  return r.result?.value;
}
const game = source => ev(`__orientationTest(${JSON.stringify(source)})`);
function check(label, condition) { assert.ok(condition, label); console.log('PASS ' + label); }
async function waitFor(expression, label, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await ev(expression)) return;
    await sleep(100);
  }
  throw new Error('Timed out: ' + label + ' ' + JSON.stringify(await ev('window.__bootErr || window.SluiceLoading?.report()')));
}
async function metrics(width, height, mobile = true) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 3, mobile });
  await waitFor(`innerWidth===${width} && innerHeight===${height}`, 'viewport resize');
  await sleep(150);
}
async function checkMobileFit(label) {
  // No fullscreen request, reparenting or synthetic resize. The public
  // entry page must fill the available in-tab viewport on its own.
  const fit = await ev(`(() => {
    const r = document.querySelector('.game-canvas-area').getBoundingClientRect();
    return !document.fullscreenElement && !document.body.classList.contains('gm-fs') &&
      scrollX === 0 && scrollY === 0 && Math.abs(r.x) < 1 && Math.abs(r.y) < 1 &&
      Math.abs(r.width - visualViewport.width) < 1 && Math.abs(r.height - visualViewport.height) < 1;
  })()`);
  check(label, fit);
}
async function checkCash(view) {
  check(view + ' shows cash between depth and cargo on the bottom rail', await ev(`(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    const rail = rect('#hc-rail'), cash = rect('#hc-cash');
    return cash.width > 0 && Math.abs(rail.bottom - rect('#hc').bottom) < 1 &&
      cash.top >= rail.top && cash.bottom <= rail.bottom &&
      cash.left >= rect('#hc-depth').right && cash.right <= rect('#hc-cargo').left;
  })()`));
}
async function screenshot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(out, name + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('SCREENSHOT ' + file);
}
const snapshot = () => game('({time:timeOfDay,x:player.x,y:player.y,fuel:player.fuel,stock:bathLiquidCount(0),water:bathWater,chunks:hearthBeds.boiler.chunks.map(b=>[b.x,b.y,b.mass,b.temp])})');
async function frozen(label) {
  await sleep(200); // Drain work already submitted by the final landscape frame.
  const before = await snapshot();
  await sleep(1000);
  assert.deepEqual(await snapshot(), before, label);
  check(label, await game('gameRafId===0 && mobileLandscapeBlocked && SluiceAudio.sfxStatus().paused'));
}
async function touchAt(x, y, id = 1) {
  await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id }] });
}
async function tapButton(id) {
  const point = await ev(`(() => {
    const b = document.getElementById(${JSON.stringify(id)}), r = b.getBoundingClientRect();
    const x = r.left + r.width/2, y = r.top + r.height/2;
    return b.contains(document.elementFromPoint(x,y)) && { x, y };
  })()`);
  assert.ok(point, id + ' is reachable');
  await touchAt(point.x, point.y);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function pressBath(action) {
  await waitFor(`document.getElementById('game-intro').dataset.state==='ready' &&
    __orientationTest("introPhase==='done' && bathMode && !bathFading && !canvas.inert && hearthButtons.some(b=>b.action==='${action}')")`, 'bath control ' + action, 15000);
  const p = await game(`(function(){var b=hearthButtons.find(b=>b.action===${JSON.stringify(action)}),r=canvas.getBoundingClientRect();if(!b)throw Error('missing button');return{x:r.left+b.x+b.w/2,y:r.top+b.y+b.h/2};})()`);
  await touchAt(p.x, p.y, 4);
  await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(100);
}

try {
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  chrome = spawn(process.env.CHROME || `${process.env.HOME}/.local/bin/agent-chrome-for-testing`, [
    '--headless=new', '--enable-unsafe-webgpu', '--use-angle=metal', '--no-first-run', '--disable-gpu-sandbox',
    `--user-data-dir=${profile}`, `--remote-debugging-port=${debug}`, 'about:blank'
  ], { stdio: 'ignore' });
  let endpoint;
  for (let i = 0; i < 100; i++) {
    try { const pages = await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json(); endpoint = pages.find(p => p.type === 'page')?.webSocketDebuggerUrl; if (endpoint) break; } catch {}
    await sleep(100);
  }
  assert(endpoint, 'testing browser started');
  ws = new WebSocket(endpoint); await new Promise(resolve => ws.addEventListener('open', resolve));
  ws.addEventListener('message', event => {
    const m = JSON.parse(event.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p?.reject(m.error) : p?.resolve(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value || a.description));
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Page.bringToFront');
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', platform: 'iPhone' });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/grand-motherload.html` });
  await waitFor(`typeof __orientationTest==='function' && __orientationTest("introPhase==='done'") && document.getElementById('game-intro').dataset.state==='ready'`, 'portrait boot', 90000);
  await checkMobileFit('portrait cold boot fills the browser tab automatically');
  check('portrait cold boot finishes behind the rotate screen', await game('isMobile && mobileLandscapeBlocked && !gamePaused') && await ev("!document.getElementById('gm-rotate-screen').hidden && document.getElementById('game-canvas').inert && document.getElementById('game-intro').dataset.state==='ready'"));
  await frozen('portrait boot freezes clock, physics, supplies and sound');
  check('rotate screen explains the landscape Full screen button', await ev(`(() => {
    const t=document.querySelector('.gm-toolbar-tip'), r=t.getBoundingClientRect();
    return r.width>0 && r.bottom<=innerHeight && t.textContent.includes('Full screen');
  })()`));
  await screenshot('portrait-rotate-screen');

  await metrics(844, 390);
  await checkMobileFit('landscape uses the whole tab without fullscreen');
  const noon = await game('timeOfDay');
  await sleep(700);
  check('rotation to landscape starts normal play', await game('!mobileLandscapeBlocked && gameRafId!==0 && timeOfDay>'+noon+' && !SluiceAudio.sfxStatus().paused') && await ev("document.getElementById('gm-rotate-screen').hidden && !document.getElementById('game-canvas').inert"));
  await checkCash('landscape phone');
  check('first landscape view labels Full screen clear of the instruments', await ev(`(() => {
    const label=document.querySelector('.gm-full-label').getBoundingClientRect();
    return label.width>0 && document.querySelector('.hc-left').getBoundingClientRect().right<label.left &&
      document.querySelector('.hc-right').getBoundingClientRect().right<label.left;
  })()`));
  // Emulate an iPhone tab with toolbar space reserved and no element
  // fullscreen. Dispatch a real touch drag, then simulate the viewport gain
  // separately, since headless Chromium has no iPhone browser toolbar.
  await ev(`Object.defineProperty(document,'fullscreenEnabled',{value:false,configurable:true});
    Object.defineProperty(screen,'height',{value:390,configurable:true});
    Object.defineProperty(screen,'width',{value:844,configurable:true});true`);
  await metrics(844, 318);
  await tapButton('gm-fullscreen-btn');
  await waitFor("document.body.classList.contains('gm-fs') && !document.getElementById('gm-toolbar-swipe').hidden", 'iPhone page mode', 3000);
  check('Full screen expands in place with the simulation still running',
    await game('!gamePaused && gameRafId!==0 && !canvas.inert') &&
    await ev(`document.querySelector('body > .game-wrapper') &&
      document.getElementById('gm-fullscreen-btn').getAttribute('aria-pressed')==='true'`));
  await screenshot('iphone-swipe');
  const start = await ev(`(() => {
    const b=document.getElementById('gm-toolbar-swipe'), r=b.getBoundingClientRect();
    const x=r.left+r.width/2, y=r.top+r.height/2;
    return b.contains(document.elementFromPoint(x,y)) && r.height>=44 && {x,y,scrollY};
  })()`);
  assert(start, 'swipe prompt is reachable');
  await touchAt(start.x, start.y);
  for (let dy=6; dy<=66; dy+=6) {
    await send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:start.x,y:start.y-dy,id:1}]});
    await sleep(18);
  }
  await send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await waitFor('scrollY>'+ (start.scrollY+15), 'native document scroll', 2500);
  check('swiping scrolls only the document behind the fixed game',
    await ev("document.getElementById('game-canvas').getBoundingClientRect().top===0") &&
    await game('!touch.active && !player.thrusting && !gamePaused && dpadTouchId===null'));
  await waitFor("document.querySelector('#gm-toolbar-swipe.is-tip')", 'toolbar still showing', 3000);
  check('an unchanged viewport gets a brief Safari hint that lets touches through',
    await ev(`(() => {
      const hint=document.getElementById('gm-toolbar-swipe');
      return getComputedStyle(hint).pointerEvents==='none' && hint.innerText.includes('Hide Toolbar');
    })()`));
  await metrics(844, 390);
  check('expanded game uses the extra toolbar space and retires the prompt', await ev(`(() => {
    const r=document.getElementById('game-canvas').getBoundingClientRect();
    return r.top===0 && r.bottom===390 && document.getElementById('gm-toolbar-swipe').hidden;
  })()`));
  const fullPad = await game('({x:DPAD_CX,y:DPAD_CY-DPAD_SIZE*.25})');
  await touchAt(fullPad.x, fullPad.y);
  await sleep(130);
  check('the flight control stays aligned after the document scrolls', await game('touch.active && dpad.up'));
  await send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await tapButton('gm-fullscreen-btn');
  await waitFor("!document.body.classList.contains('gm-fs') && scrollY===0", 'exit page mode');
  await checkMobileFit('a second tap restores the original tab layout');
  await tapButton('gm-fullscreen-btn');
  check('no swipe needed with the entire screen already available',
    await ev("document.body.classList.contains('gm-fs') && document.getElementById('gm-toolbar-swipe').hidden && scrollY===0"));
  await tapButton('gm-fullscreen-btn');
  await tapButton('gm-pause-btn');
  await waitFor(`__orientationTest("gamePaused && pauseMenuPage==='main'")`, 'open Pause after fullscreen');
  await tapButton('gm-screen-help-btn');
  await waitFor(`__orientationTest("gamePaused && gameRafId===0 && pauseMenuPage==='screen'")`, 'optional fullscreen help', 3000);
  check('optional browser instructions remain available under Pause', await ev(`document.getElementById('game-canvas').inert &&
    document.querySelector('.gm-screen-ways').innerText.includes('Add to Home Screen')`));
  await metrics(568, 218);
  check('compact Safari instructions and Resume fit above browser controls', await ev(`(() => {
    const b=document.querySelector('.pause-body'), r=document.getElementById('gm-screen-resume').getBoundingClientRect();
    return b.scrollHeight<=b.clientHeight && b.scrollWidth<=b.clientWidth && r.bottom<=innerHeight && r.height>=44;
  })()`));
  await screenshot('iphone-full-screen');
  await metrics(844, 390);
  await checkMobileFit('hiding the toolbar expands the paused game to fit');
  await tapButton('gm-screen-resume');
  await waitFor(`__orientationTest("!gamePaused && gameRafId!==0")`, 'close iPhone guide');
  check('corner remains a full touch target during play', await ev(`document.querySelector('.gm-full-label').getBoundingClientRect().width===0 &&
    document.getElementById('gm-fullscreen-btn').getBoundingClientRect().width>=44`));
  const dpadPoint = await game('(function(){var r=canvas.getBoundingClientRect();return{x:r.left+DPAD_CX,y:r.top+DPAD_CY-DPAD_SIZE*.25};})()');
  await touchAt(dpadPoint.x, dpadPoint.y);
  await sleep(150);
  check('landscape touch can hold thrust', await game('touch.active && dpad.up'));
  await metrics(390, 844);
  check('portrait cancels the held dpad and thrust', await game('!touch.active && !dpad.up && !dpad.left && !dpad.right && !dpad.down && !player.thrusting && dpadTouchId===null'));
  await send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await ev("window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp'}));document.getElementById('game-canvas').dispatchEvent(new PointerEvent('pointerdown',{pointerId:88,bubbles:true,cancelable:true,clientX:200,clientY:200}));");
  check('portrait rejects delayed keyboard and canvas input', await game('!keys.ArrowUp && !touch.active && !bathTool.pointer'));
  await frozen('rotation freezes the running mine');
  await metrics(844, 340);
  await checkMobileFit('game fits the reduced browser toolbar height');
  check('landscape resume starts with controls released', await game('!mobileLandscapeBlocked && !dpad.up && !touch.active'));

  await tapButton('gm-pause-btn');
  await waitFor('__orientationTest("gamePaused")', 'tap pause', 3000);
  check('manual pause stops the loop', await game('gamePaused && gameRafId===0'));
  await tapButton('gm-screen-help-btn');
  await waitFor(`__orientationTest("pauseMenuPage==='screen'")`, 'open display guide from Pause');
  await tapButton('gm-opt-back');
  check('leaving the guide for Pause keeps manual pause', await game("gamePaused && pauseMenuPage==='main'"));
  await metrics(390, 844);
  await metrics(844, 390);
  check('rotation preserves a manual pause and its menu', await game('gamePaused && gameRafId===0 && SluiceAudio.sfxStatus().paused') && await ev("document.getElementById('game-pause').classList.contains('is-visible')"));
  await tapButton('gm-resume-btn');
  await sleep(250);
  check('Resume restores the manually paused game in landscape', await game('!gamePaused && gameRafId!==0'));

  // A new town needs ore sales before the Baths button becomes available.
  await game('p3.oreSales = BATH_TRADE');
  await waitFor("!document.getElementById('hc-bath').hidden", 'bath trade unlock');
  await tapButton('hc-bath');
  await pressBath('tools');
  await pressBath('hose');
  const bowl = await game(`(() => {
    const c = bathToolBounds().curve, r = canvas.getBoundingClientRect();
    return { x:r.left+((c.x0+c.x1)/2-cam.x)*worldScale, y:r.top+(c.y0+c.D*.3-cam.y)*worldScale };
  })()`);
  const waterBefore = await game('bathLiquidCount(0)');
  await touchAt(bowl.x, bowl.y, 5);
  await waitFor(`__orientationTest("bathTool.spraying && bathLiquidCount(0)<${waterBefore}")`, 'touch hose flow from reserves', 5000);
  check('holding over the bath pours from finite storage', await game("bathTool.mode==='hose' && bathTool.pointer!==null && bathTool.spraying"));
  await metrics(390, 844);
  check('rotation closes the bath valve and releases tools', await game('!bathTool.valve && !bathTool.pointer && !bathTool.held && !bathTool.spraying && !hearthDrag && !bathPtrDown'));
  await send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await frozen('portrait freezes the bath and its finite water');
  await metrics(844, 390);
  await sleep(250);
  check('bath resumes with the shared joined basin and furnace and no open valve', await game('!mobileLandscapeBlocked && !!hearthRoomLayout().box.bowl && !hearthRoomLayout().mobile && !bathTool.valve && gameRafId!==0'));
  await screenshot('landscape-bath');

  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15', platform: 'MacIntel' });
  await metrics(768, 1024);
  await send('Page.reload');
  await waitFor(`typeof __orientationTest==='function' && __orientationTest("introPhase==='done'")`, 'iPad boot', 90000);
  check('iPadOS desktop-style user agent still requires landscape', await game('isMobile && mobileLandscapeBlocked') && await ev('navigator.maxTouchPoints>1'));
  await metrics(1024, 768);
  await checkMobileFit('landscape iPad auto-fits in a normal tab');
  await sleep(250);
  check('iPad keeps its native fullscreen control', await ev(`!document.getElementById('gm-fullscreen-btn').hidden &&
    !document.querySelector('.gm-full-label').getBoundingClientRect().width && document.getElementById('gm-screen-help-btn').hidden`));
  check('landscape iPad plays normally', await game('!mobileLandscapeBlocked && gameRafId!==0'));
  await checkCash('landscape iPad');

  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', platform: 'MacIntel' });
  await metrics(390, 844, false);
  await send('Page.reload');
  await waitFor(`typeof __orientationTest==='function' && __orientationTest("introPhase==='done'")`, 'narrow desktop boot', 90000);
  const desktopTime = await game('timeOfDay');
  await sleep(500);
  check('narrow desktop remains playable in portrait-shaped windows', await game('!isMobile && !mobileLandscapeBlocked && timeOfDay>'+desktopTime) && await ev("document.getElementById('gm-rotate-screen').hidden"));
  await checkCash('narrow desktop');
  check('no browser exceptions', errors.length === 0);
} finally { cleanup(); }
