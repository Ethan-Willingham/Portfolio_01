// Run: node tools/sluice-menu-smoke.mjs
// Add --cargo to exercise just the native cargo desk.
// Optional DUMP=/tmp/sluice-menus saves screenshots outside the repository.
// Owns a disposable Chrome for Testing profile and closes its exact process.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8794), debugPort = port + 1000;
const dump = process.env.DUMP;
const cargoOnly = process.argv.includes('--cargo');
if (dump) fs.mkdirSync(dump, { recursive: true });
const profile = fs.mkdtempSync('/tmp/sluice-menu-smoke-');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], pending = new Map();
let chrome, ws, sequence = 0, checks = 0;
// Read-only inspection and deterministic specimen seeding, injected by this
// test server only. No test accessors are added to the production bundle.
const probe = `
window.__menuSmoke = {
  state: function () { return { version: GAME_VERSION, intro: introPhase,
    paused: gamePaused, page: pauseMenuPage, ledger: ledgerOpen,
    shop: shopState, wheel: itemWheel.open, wheelRect: itemWheelButtonRect(),
    width: viewW, height: viewH, modal: ukModal ? ukModal.id : null,
    money: money, x: player.x, y: player.y }; },
  seedConsole: function (scenario) {
    update = function () {};
    introPhase = 'done';
    player.vx = player.vy = 0; speedoMphSmooth = 0;
    player.y = SKY_ROWS * TILE; player.fuel = maxFuel; player.hull = getMaxHull();
    cargo = []; reserveFuel = 0; money = displayMoney = 1250;
    saveLastOk = true; saveLastWallMs = 0; saveLampT = saveLampFailT = 0;
    _ftsTime = performance.now() + 1e9; _ftsValue = 0;
    if (scenario === 'working') {
      player.y += 182 * TILE; player.fuel = maxFuel * 0.72; player.hull = getMaxHull() * 0.86;
      reserveFuel = 2; _ftsValue = maxFuel * 0.18;
      cargo = [{type:'coal',shiny:false},{type:'gold',shiny:false}]; money = displayMoney = 18250;
    }
    if (scenario === 'critical') {
      player.y += 380 * TILE; player.fuel = maxFuel * 0.09; player.hull = getMaxHull() * 0.18;
      reserveFuel = 4; _ftsValue = maxFuel * 1.12;
      cargo = [{type:'unobtanium',shiny:true}]; money = displayMoney = 12345678;
      saveLastOk = false;
    }
    consoleBaySigs = []; consoleInstKey = '';
  },
  consoleInfo: function () { return { rect: consoleRect(), layout: consoleBayLayout, height: consoleHeight(), mobile: isMobile, dpad: {x:DPAD_CX,y:DPAD_CY,r:DPAD_SIZE*0.91},
    used: cargoUsed(), capacity: maxCargo, fuel: consoleFuelReading(), save: consoleSaveState(),
    signatures: CONSOLE_BAYS.map(function (bay) {return consoleBaySig(bay.id);}) }; },
  controls: function () { return {dpad:Object.assign({},dpad),equipped:siphon.equipped,selected:siphon.selected,buttons:siphonButtons}; },
  deviceLayout: function (mobile, zoom) {
    var previous = {mobile:isMobile,zoom:zoomMode,ctx:ctx,siphon:siphon,buttons:siphonButtons,available:siphonAvailable};
    try {
      isMobile=mobile; zoomMode=zoom; resize();
      var rail=consoleRect(), panel=null;
      var scratch=document.createElement('canvas');scratch.width=canvas.width;scratch.height=canvas.height;
      ctx=scratch.getContext('2d');
      var fill=ctx.fillRect;
      ctx.fillRect=function(x,y,w,h) {if(!panel)panel={x:x+1,y:y+1,w:w-2,h:h-2};fill.call(this,x,y,w,h);};
      siphon=Object.assign({},siphon,{equipped:true,dump:null,noticeT:0,tank:[0,0,0,0,0,0],passenger:null});
      siphonAvailable=function(){return true;};
      siphonHUD();
      return {console:rail,scoop:panel,worldScale:worldScale,saleScale:srUiScale(),
        buttons:siphonButtons.map(function(b){return {x:b.x,y:b.y,w:b.w,h:b.h,action:b.action};})};
    } finally {
      isMobile=previous.mobile;zoomMode=previous.zoom;ctx=previous.ctx;siphon=previous.siphon;
      siphonButtons=previous.buttons;siphonAvailable=previous.available;resize();
    }
  },
  consoleScan: function () {
    var oldCtx = ctx, oldText = consoleText, bounds = [], current;
    var scratch = document.createElement('canvas'); scratch.width=canvas.width; scratch.height=canvas.height;
    ctx = scratch.getContext('2d');
    consoleText = function (text, x, y, size, color, align, bold) {
      oldText(text, x, y, size, color, align, bold);
      var width = ctx.measureText(text).width;
      bounds.push({ text:text, size:size, color:color, left:align==='right'?x-width:x,
        right:align==='right'?x:x+width, bottom:y, bay:current });
    };
    try { consoleBayLayout.forEach(function (cell) {current=cell; drawConsoleInstrument(cell.bay,cell.bx,cell.by,cell.bw,cell.bh);}); }
    finally {ctx=oldCtx;consoleText=oldText;}
    return bounds;
  },
  resetConsole: function () { SAVE_DISABLED=true;localStorage.removeItem(SAVE_KEY_A);localStorage.removeItem(SAVE_KEY_B); },
  upgradeCargo: function () { maxCargo += 4; },
  consolePaint: function (cached) {
    var old=PERF_CONSOLE_CACHE,oldCtx=ctx;
    var scratch=document.createElement('canvas');scratch.width=canvas.width;scratch.height=canvas.height;
    ctx=scratch.getContext('2d'); PERF_CONSOLE_CACHE=cached;
    try {drawConsole();} finally {PERF_CONSOLE_CACHE=old;ctx=oldCtx;}
    var y=Math.round((viewH-consoleHeight())*dpr);
    var pixels=scratch.getContext('2d').getImageData(0,y,canvas.width,canvas.height-y).data;
    var hash=0,maxDiff=0,changed=0,large=0;
    for(var i=0;i<pixels.length;i++) {
      hash=(hash*31+pixels[i])|0;
      if(this.pixels) {var d=Math.abs(pixels[i]-this.pixels[i]);maxDiff=Math.max(maxDiff,d);if(d)changed++;if(d>4)large++;}
    }
    this.pixels=pixels;
    return {hash:hash,maxDiff:maxDiff,changed:changed,large:large,total:pixels.length};
  },
  toggleCargo: function () { return cargoManifestToggle(); },
  seedCargo: function (kind) {
    player.x = nearestTownStationCol() * TILE - 9 * TILE;
    player.y = DECK_ROW * TILE - PLAYER_H; player.vx = player.vy = 0;
    player.fuel=maxFuel; player.hull=getMaxHull();
    cargo=[]; paydirt.held={}; forgeStock.coal=0;
    if(kind === 'all') PAYDIRT_TYPES.forEach(function(type,i){paydirt.held[type.id]=i+1;});
    if(kind === 'mixed') cargo=[{type:'coal'},{type:'coal'}, {type:'gold'},{type:'gold'},{type:'gold'},
      {type:'gold',shiny:true},{type:'gold',shiny:true},{type:'unobtanium',shiny:true}];
    if(kind === 'all') ledgerOreList().forEach(function(type) {cargo.push({type:type,shiny:false},{type:type,shiny:true});});
    cam.snap=true; updateCamera();
  },
  manifest: function () { return {open:cargoManifestOpen,rows:cargoManifestRows(),summary:cargoManifestSummary(),
    fuel:player.fuel,hull:player.hull,tele:teleporters,bombs:bombsSmall,items:cargo.length,clock:timeOfDay}; },
  holdRect: function (selector) {
    var r=document.querySelector(selector).getBoundingClientRect(), c=canvas.getBoundingClientRect();
    return {x:r.x-c.x, y:r.y-c.y, w:r.width, h:r.height};
  },
  caseFits: function () {
    var shell=cargoView.case, w=shell.width, h=shell.height;
    var bounds=shell.getBoundingClientRect();
    var scale=document.querySelector('.hold-inspect').getBoundingClientRect();
    if (bounds.right-scale.right<24 || bounds.bottom-scale.bottom<20) return false;
    if (!cargoView.creek.paint || !cargoView.creek.clientWidth) return false;
    // A continuous steel edge on both sides, with the same shoulder
    // profile left and right. No transparent cuts inside the four bends.
    var pixels=shell.getContext('2d').getImageData(0,0,w,h).data;
    for(var y=0;y<h;y++) {
      var first=-1;
      for(var x=0;x<w;x++) {
        var opaque=pixels[(y*w+x)*4+3]>0;
        if(opaque && first===-1) first=x;
        if(first!==-1 && opaque!==(x<w-first)) return false;
      }
      if(first<0 || first>10) return false;
    }
    return true;
  },
  holdFits: function () {
    var panel=document.getElementById('hc-hold'), r=panel.getBoundingClientRect();
    if(r.left<0 || r.top<0 || r.right>innerWidth || r.bottom>innerHeight) return false;
    var buttons=panel.querySelectorAll('button');
    for(var i=0; i<buttons.length; i++) {
      var b=buttons[i];
      if(b.offsetHeight<44 || b.offsetWidth<44 || b.scrollWidth>b.clientWidth+1) return false;
    }
    var info=panel.querySelector('.hold-detail');
    for(var j=0;j<cargoView.rows.length;j++) {
      cargoManifestSelect(j,false);
      if(info.scrollHeight>info.clientHeight+1 || info.scrollWidth>info.clientWidth+1 ||
          !info.textContent.includes(cargoView.rows[j].label)) return false;
    }
    return true;
  },
  seedLedger: function () { ledgerOreList().forEach(function (ore) { ledgerRecordOre(ore, false); }); },
  parkAtShop: function () { player.x = nearestTownStationCol() * TILE + TILE / 2 - PLAYER_W / 2; player.y = DECK_ROW * TILE - PLAYER_H; player.vx = player.vy = 0; player.onGround = true; },
  ledger: function () { return { page: ledgerPage, layout: ledgerLayout(), count: ledgerOreList().length }; },
  catalog: function () { return { hit: UK_HIT, layout: ukLayoutC, depth: ukStackDepth(), tab: ukState.tab, selected: ukCurSel() }; },
  stockWheel: function () { teleporters=2; bombsSmall=5; bombsLarge=1; balloons=3; }
};
`;
const types = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.woff2':'font/woff2', '.woff':'font/woff', '.png':'image/png', '.webp':'image/webp', '.jpg':'image/jpeg', '.m4a':'audio/mp4', '.svg':'image/svg+xml' };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
  let data = fs.readFileSync(file);
  if (pathname === '/js/sluice.js') {
    const source = data.toString(), end = source.lastIndexOf('})();');
    data = Buffer.from(source.slice(0, end) + probe + source.slice(end));
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store' }); res.end(data);
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 20000);
    pending.set(id, { resolve: result => { clearTimeout(timer); resolve(result); }, reject: error => { clearTimeout(timer); reject(error); } });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function ev(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
async function check(name, expression) {
  assert.ok(await ev(expression), name); checks++; console.log('PASS ' + name);
}
async function key(key, code = key) {
  await send('Input.dispatchKeyEvent', { type:'keyDown', key, code });
  await sleep(90);
  await send('Input.dispatchKeyEvent', { type:'keyUp', key, code });
  await sleep(80);
}
async function click(id) {
  const p = await ev(`(() => { const e=document.getElementById(${JSON.stringify(id)}); e.scrollIntoView({block:'nearest'}); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
  await send('Input.dispatchMouseEvent', { type:'mousePressed', button:'left', clickCount:1, ...p });
  await send('Input.dispatchMouseEvent', { type:'mouseReleased', button:'left', clickCount:1, ...p });
  await sleep(50);
}
async function canvasClick(expression, touch = false) {
  const p=await ev(`(() => {const r=(${expression}), c=document.getElementById('game-canvas').getBoundingClientRect();return {x:c.x+r.x+r.w/2,y:c.y+r.y+r.h/2};})()`);
  if(touch) {
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  }
  await sleep(250);
}
async function size(width, height, mobile = false, deviceScaleFactor = 1) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled:mobile });
  await sleep(120);
}
async function shot(name, clip) {
  if (!dump) return;
  const result = await send('Page.captureScreenshot', { format:'png', ...(clip ? {clip} : {}) });
  fs.writeFileSync(path.join(dump, name + '.png'), Buffer.from(result.data, 'base64'));
}
async function boot() {
  await send('Page.navigate', { url:`http://127.0.0.1:${port}/grand-motherload.html` + (cargoOnly ? '?nosave=1' : '') });
  let ready = false;
  for (let i=0; i<150; i++) { if (await ev('!!window.__menuSmoke')) { ready=true; break; } await sleep(100); }
  assert.ok(ready, 'game booted');
  await send('Page.bringToFront');
  if (await ev('__menuSmoke.state().paused')) await click('gm-resume-btn');
  await ev('document.fonts.ready');
  for (let i=0; i<600; i++) { if (await ev('__menuSmoke.state().intro === "done"')) break; await sleep(100); }
  assert.ok(await ev('__menuSmoke.state().intro === "done"'), 'game completed loading');
  if (await ev('__menuSmoke.state().paused')) await click('gm-resume-btn');
}
async function cargoChecks() {
  // The HUD is mounted on the first gameplay frame after the intro finishes.
  // Wait until its hatch can receive a real pointer event through the cover.
  const hatchReady = `(() => {
    const hatch = document.getElementById('hc-cargo');
    if (!hatch || !hatch.offsetWidth) return false;
    const r = hatch.getBoundingClientRect();
    return hatch.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
  })()`;
  for (let i=0; i<100; i++) {
    if (await ev(hatchReady)) break;
    if (await ev('__menuSmoke.state().paused')) await click('gm-resume-btn');
    await sleep(100);
  }
  assert.ok(await ev(hatchReady), 'cargo hatch ready for a click');
  await ev('__menuSmoke.seedCargo("mixed")');
  await click('hc-cargo');
  await check('cargo hatch opens inspector', '__menuSmoke.manifest().open');
  await check('cargo prices group regular and shiny correctly', `(() => {const m=__menuSmoke.manifest(),g=m.rows.find(r=>r.type==='gold'&&!r.shiny),s=m.rows.find(r=>r.type==='gold'&&r.shiny);return m.rows.length===4 && m.summary.quantity===8 && m.summary.slots===20 && m.summary.total===62610 && m.summary.sale===62600 && g.quantity===3 && g.unitValue===200 && g.total===600 && s.quantity===2 && s.unitValue===1000 && s.total===2000;})()`);
  await check('trays show samples, counts and the net pump price', `document.querySelector('.hold-value').textContent==='$62,600' &&
    [...document.querySelectorAll('[data-stack]')].every(b=>b.querySelector('canvas') && !/[a-z]/i.test(b.textContent))`);
  await key('ArrowRight');
  await check('selected shiny premium', `document.querySelector('.hold-detail h3').textContent==='Shiny Gold' && document.querySelector('.hold-detail').title.includes('Shiny ×5') && document.querySelector('.hold-detail').textContent.includes('$2,000')`);
  const beforeCargo=await ev('JSON.stringify({game:__menuSmoke.state(),hold:__menuSmoke.manifest()})');
  await key('ArrowUp'); await key('t','KeyT'); await key('1','Digit1'); await key('Enter'); await key('c','KeyC');
  await check('cargo browsing freezes rig and prevents other actions', `JSON.stringify({game:__menuSmoke.state(),hold:__menuSmoke.manifest()}) === ${JSON.stringify(beforeCargo)}`);
  await shot('cargo-desktop');
  await key('Escape');
  await check('cargo Escape returns to game without pause', '!__menuSmoke.manifest().open && !__menuSmoke.state().paused');
  await key('i','KeyI'); await click('hold-exit');
  await check('I opens and cargo X closes', '!__menuSmoke.manifest().open && __menuSmoke.manifest().summary.total===62610');
  await ev('__menuSmoke.seedCargo("all"); __menuSmoke.toggleCargo()');
  for(const [width,height,mobile] of [[1440,900,false],[844,390,true],[667,375,true],[568,320,true]]) {
    await size(width,height,mobile);await key('Home');
    await check(`all cargo stacks and controls fit ${width}x${height}`, '__menuSmoke.holdFits()');
    await check(`cargo rim and corners clear at ${width}x${height}`, '__menuSmoke.caseFits()');
    await shot(`cargo-last-${width}x${height}`);
  }
  await check('all 64 ore variants and 12 bulk types remain reachable', `document.querySelectorAll('[data-stack]').length===76 && !document.querySelector('.hold-detail').textContent.includes('$')`);
  await size(844,390,true); await key('Home');
  await canvasClick(`__menuSmoke.holdRect('[data-stack="1"]')`,true);
  await check('touch inspects second specimen', `document.querySelector('[aria-pressed=true][data-stack]').dataset.stack==='1'`);
  await canvasClick(`__menuSmoke.holdRect('#hold-exit')`,true);
  await ev('__menuSmoke.seedCargo("empty")');await canvasClick(`__menuSmoke.holdRect('#hc-cargo')`,true);
  await check('empty cargo remains inspectable', `__menuSmoke.manifest().open && __menuSmoke.manifest().summary.total===0 && document.querySelector('.hold-detail').textContent==='Empty' && !document.querySelector('[data-stack]')`);
  await shot('cargo-empty-phone');await key('i','KeyI');
}
try {
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  chrome = spawn(process.env.CHROME || `${process.env.HOME}/.local/bin/agent-chrome-for-testing`, [
    '--headless=new', '--enable-unsafe-webgpu', '--use-angle=metal', '--no-first-run', '--disable-gpu-sandbox',
    `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`, 'about:blank'
  ], { stdio:'ignore' });
  let target;
  for (let i=0; i<80; i++) { try { target=(await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t=>t.type==='page'); if(target) break; } catch {} await sleep(100); }
  assert.ok(target, 'Chrome for Testing started');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(resolve => { ws.onopen=resolve; });
  ws.onmessage = event => {
    const message=JSON.parse(event.data);
    if (message.id) { const item=pending.get(message.id); pending.delete(message.id); if(item) message.error ? item.reject(Error(JSON.stringify(message.error))) : item.resolve(message.result); }
    if (message.method==='Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    if (message.method==='Runtime.consoleAPICalled' && message.params.type==='error') errors.push(message.params.args);
  };
  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Network.setBlockedURLs', { urls:['*googletagmanager.com*','*google-analytics.com*'] });
  await size(1440,900); await boot();
  if (cargoOnly) await cargoChecks();
  else await remainingMenus();
  assert.deepEqual(errors, [], 'browser console and runtime errors');
  console.log(`PASS ${checks} menu checks, no browser errors`);
} finally {
  if(ws) ws.close();
  if (chrome?.pid && chrome.exitCode === null && chrome.signalCode === null) {
    await new Promise(resolve => {
      const timer = setTimeout(() => chrome.kill('SIGKILL'), 5000);
      chrome.once('exit', () => { clearTimeout(timer); resolve(); });
      chrome.kill();
    });
  }
  server.closeAllConnections(); await new Promise(resolve=>server.close(resolve));
  fs.rmSync(profile, { recursive:true, force:true, maxRetries:6, retryDelay:150 });
}
async function remainingMenus() {
  for (const [width,height] of [[844,390],[667,375]]) {
    await size(width,height);
    for (const zoom of ['out','in']) {
      const desktop=await ev(`__menuSmoke.deviceLayout(false,${JSON.stringify(zoom)})`);
      const mobile=await ev(`__menuSmoke.deviceLayout(true,${JSON.stringify(zoom)})`);
      assert.deepEqual(mobile,desktop,`same viewport uses the desktop console, scoop and zoom ${width}x${height} ${zoom}`);
      assert.equal(mobile.console.h,88);assert.equal(mobile.console.stacked,false);
      assert.equal(mobile.scoop.w,302);assert.equal(mobile.scoop.h,126);
      checks++;console.log(`PASS desktop/mobile layout parity ${width}x${height} ${zoom}`);
    }
  }
  for (const [width,height,mobile] of [[1440,900,false],[844,390,true],[667,375,true],[568,320,true],[1024,768,true],[1920,1080,false]]) {
    await size(width,height,mobile);
    for (const scenario of ['working','critical']) {
      await ev(`__menuSmoke.seedConsole('${scenario}')`); await sleep(100);
      await check(`console text fits ${scenario} ${width}x${height}`, `__menuSmoke.consoleScan().every(t=>t.size>=11 && t.left>=t.bay.bx-1 && t.right<=t.bay.bx+t.bay.bw+1 && t.bottom<=t.bay.by+t.bay.bh)`);
      await check(`console stays inside ${width}x${height}`, `(() => {const c=__menuSmoke.consoleInfo(),r=c.rect;return c.layout.length===6 && c.layout.every(b=>b.bx*r.scale>=0 && (b.bx+b.bw)*r.scale<=__menuSmoke.state().width && b.by>=r.y && b.by+b.bh<=r.viewH) && Math.abs(r.h*r.scale-c.height)<1;})()`);
      await shot(`console-${scenario}-${width}x${height}`);
    }
  }
  await check('oversized ore counts weighted slots', '__menuSmoke.consoleInfo().used === 8 && __menuSmoke.consoleInfo().capacity === 5');
  await check('return shortfall and expired save failure remain clear', '__menuSmoke.consoleInfo().fuel.shortfall && __menuSmoke.consoleInfo().fuel.homePercent === 113 && __menuSmoke.consoleInfo().save === "failed"');
  const oldCargo = await ev('__menuSmoke.consoleInfo().signatures[2]');
  const oldPixels = await ev('__menuSmoke.consolePaint(true)');
  await ev('__menuSmoke.upgradeCargo()');
  await check('capacity upgrades invalidate cargo reading', `__menuSmoke.consoleInfo().signatures[2] !== ${JSON.stringify(oldCargo)}`);
  const newPixels = await ev('__menuSmoke.consolePaint(true)');
  assert.notEqual(oldPixels.hash,newPixels.hash,'capacity upgrade repaints cached pixels');
  const parity=await ev('__menuSmoke.consolePaint(false)');console.log('Console cache comparison',JSON.stringify(parity));
  assert.ok(parity.maxDiff <= 1,'cached and direct console agree within compositing rounding');
  await ev('__menuSmoke.resetConsole()');
  await size(1440,900); await boot();
  await sleep(600); await shot('console-live-desktop');
  await shot('console-detail',await ev('(() => {const r=document.getElementById("game-canvas").getBoundingClientRect(),h=__menuSmoke.consoleInfo().height;return {x:r.x,y:r.bottom-h,width:r.width,height:h,scale:2};})()'));
  await click('gm-pause-btn');
  await check('pause dialog and focus', '__menuSmoke.state().paused && document.activeElement.id === "gm-resume-btn"');
  await shot('pause-desktop');
  await click('gm-options-btn'); await shot('options-desktop');
  await check('Back and close occupy header corners', `(() => {const c=document.getElementById('gm-pause-card').getBoundingClientRect(),b=document.getElementById('gm-opt-back').getBoundingClientRect(),x=document.getElementById('gm-menu-close').getBoundingClientRect(),t=document.getElementById('gm-menu-title').getBoundingClientRect();return b.x<c.x+c.width/2 && x.x>c.x+c.width/2 && b.bottom<=t.top && x.y<t.top && b.height>=44 && x.width>=44 && x.height>=44;})()`);
  await ev('document.getElementById("gm-vol").focus()'); await key('ArrowRight');
  await check('native slider arrows apply and persist', 'document.getElementById("gm-vol-value").value === "61%" && localStorage.getItem("sluice.volume") === "0.61"');
  // Apply ordinary live options before graphics, whose scene-loading overlay
  // intentionally blocks further clicks until the preset finishes.
  await click('gm-dmgflash-off'); await click('gm-lowflash-on'); await click('gm-gfx-bal');
  await check('selected settings apply', 'SluiceOptions.damageFlash === false && SluiceOptions.lowFlash === true && gm.get("weather.lightning") === 0 && document.getElementById("gm-gfx-bal").getAttribute("aria-pressed") === "true"');
  for (let i=0; i<200 && await ev('window.SluiceLoading && window.SluiceLoading.active()'); i++) await sleep(50);
  await key('Escape');
  await check('Escape backs out and restores focus', '__menuSmoke.state().paused && __menuSmoke.state().page === "main" && document.activeElement.id === "gm-options-btn"');
  await click('gm-controls-btn'); await shot('controls-desktop'); await key('Escape');
  await ev('document.getElementById("gm-new-game-btn").focus()'); await key('Tab');
  await check('Tab stays in menu', 'document.activeElement.id === "gm-menu-close"');
  await key('Tab'); await check('Tab reaches Resume after close', 'document.activeElement.id === "gm-resume-btn"');
  await ev('__sluiceSave._test.addMoney(12345); __sluiceSave.now()');
  const savedMoney = await ev('__menuSmoke.state().money');
  await click('gm-new-game-btn'); await shot('new-game-confirmation');
  await check('new game starts with safe focus', 'document.activeElement.id === "gm-cancel-restart"');
  await key('Escape');
  await check('cancel preserves progress', `__menuSmoke.state().money === ${savedMoney}`);
  await key('Escape'); await check('resume gives gameplay keyboard focus', "document.activeElement.id === 'game-canvas'"); await boot(); await click('gm-pause-btn'); await click('gm-options-btn');
  await check('save and settings survive reload', `__menuSmoke.state().money === ${savedMoney} && document.getElementById('gm-vol').value === '61' && document.getElementById('gm-gfx-bal').getAttribute('aria-pressed') === 'true' && !SluiceOptions.damageFlash && SluiceOptions.lowFlash`);
  await click('gm-opt-back');
  await check('header Back restores pause and focus', '__menuSmoke.state().page === "main" && document.activeElement.id === "gm-options-btn"');
  for(const button of [null,'gm-options-btn','gm-controls-btn','gm-new-game-btn']) {
    if(button) await click(button);
    await click('gm-menu-close');
    await check('X resumes safely from ' + (button || 'main'), `!__menuSmoke.state().paused && __menuSmoke.state().money === ${savedMoney}`);
    await click('gm-pause-btn');
  }
  await click('gm-options-btn');
  for (const [width,height,mobile] of [[844,390,true],[667,375,true],[568,320,true],[1024,768,true],[1920,1080,false]]) {
    await size(width,height,mobile);
    await check(`menu fits ${width}x${height}`, `(() => {const a=document.getElementById('game-pause').getBoundingClientRect(),c=document.getElementById('gm-pause-card').getBoundingClientRect(),b=document.getElementById('gm-opt-back').getBoundingClientRect();return c.left>=a.left && c.right<=a.right && c.top>=a.top && c.bottom<=a.bottom && b.bottom<=a.bottom && document.querySelector('.pause-body').scrollWidth<=document.querySelector('.pause-body').clientWidth;})()`);
    await shot(`options-${width}x${height}`);
  }
  await size(568,320,true);
  await ev('document.querySelector(".pause-body").scrollTop=0');
  const scrollArea=await ev('document.querySelector(".pause-body").getBoundingClientRect().toJSON()');
  const scrollX=scrollArea.x+8, scrollStart=scrollArea.bottom-20;
  const scrollSwipes=await ev('(() => {const b=document.querySelector(".pause-body");return Math.ceil((b.scrollHeight-b.clientHeight)/Math.max(1,b.clientHeight-40))+6;})()');
  for(let swipe=0;swipe<scrollSwipes;swipe++){
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:scrollX,y:scrollStart}]});
    await sleep(100);
    for(let y=scrollStart-12;y>=scrollArea.y+15;y-=12){await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:scrollX,y}]});await sleep(40);}
    await sleep(100);
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(500);
    if(await ev('(() => {const b=document.querySelector(".pause-body");return b.scrollTop>=b.scrollHeight-b.clientHeight-2;})()'))break;
  }
  console.log('Touch scroll',await ev('(() => {const b=document.querySelector(".pause-body");return {top:b.scrollTop,height:b.clientHeight,total:b.scrollHeight};})()'));
  await check('touch scroll reaches lower settings', `(() => {const b=document.querySelector('.pause-body'); return b.scrollTop > 0 && b.scrollTop >= b.scrollHeight-b.clientHeight-2;})()`);
  await key('Escape'); await click('gm-new-game-btn'); await click('gm-restart-btn');
  await check('explicit confirmation resets run only', `!__menuSmoke.state().paused && __menuSmoke.state().money < ${savedMoney} && localStorage.getItem('sluice.opt.gfx') === 'balanced'`);
  await size(1440,900); await sleep(1500);
  await key('c','KeyC'); await shot('ledger-desktop');
  await check('ledger opens', '__menuSmoke.state().ledger');
  await key('Escape'); await check('ledger Escape closes without pause', '!__menuSmoke.state().ledger && !__menuSmoke.state().paused');
  await ev('__menuSmoke.parkAtShop()'); await key('Enter'); await sleep(500); await shot('shop-desktop');
  await check('shop opens', '__menuSmoke.state().shop !== "closed"');
  await size(844,390,true); await sleep(200); await shot('shop-mobile');
  await canvasClick("__menuSmoke.catalog().hit.find(r=>r.id==='uk:child')",true);
  await check('touch opens drill tiers', '__menuSmoke.catalog().depth === 1');await shot('shop-tiers-mobile');
  await canvasClick("__menuSmoke.catalog().hit.find(r=>r.id==='uk:back')",true);
  await check('touch returns to shop root', '__menuSmoke.catalog().depth === 0');
  await canvasClick("__menuSmoke.catalog().hit.find(r=>r.id==='uk:tab:shelf')",true);
  await check('touch switches shop tabs', '__menuSmoke.catalog().tab === "shelf"');await shot('shop-supplies-mobile');
  await ev('__sluiceSave._test.addMoney(100000)');await sleep(100);
  const beforeBuy=await ev('__menuSmoke.state().money');
  await canvasClick("__menuSmoke.catalog().hit.find(r=>r.id==='uk:act')",true);
  await check('shop purchase still applies', `__menuSmoke.state().money < ${beforeBuy}`);
  await size(568,320,true);await sleep(150);await shot('shop-short-landscape');
  await check('short landscape keeps actions inside panel', `(() => {const c=__menuSmoke.catalog(),a=c.hit.find(r=>r.id==='uk:act'),L=c.layout;return a.h>=44 && a.y>=L.y && a.y+a.h<=L.y+L.h;})()`);

  await size(844,390,true); await sleep(200); await shot('shop-landscape');
  await key('Escape'); await sleep(400);
  await size(844,390,true); await ev('__menuSmoke.seedLedger()'); await key('c','KeyC'); await shot('ledger-mobile');
  const position=await ev('__menuSmoke.state()');
  await canvasClick('__menuSmoke.ledger().layout.next',true);
  await check('ledger touch pages forward', '__menuSmoke.ledger().page === 1');
  await key('End');await shot('ledger-last-page-mobile');
  await check('ledger reaches final specimens', '__menuSmoke.ledger().page === __menuSmoke.ledger().layout.pages-1');
  await key('Home');
  await check('ledger blocks movement', `__menuSmoke.state().x === ${position.x} && __menuSmoke.state().y === ${position.y}`);
  await size(844,390,true);await shot('ledger-landscape');
  await canvasClick('__menuSmoke.ledger().layout.close',true);
  await check('ledger touch closes', '!__menuSmoke.state().ledger');
  await key('c','KeyC');

  await key('Escape'); await size(1440,900); await key('q','KeyQ');
  // Q is hold-to-use, so capture during its keydown rather than after release.
  await ev('__menuSmoke.stockWheel()');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'q',code:'KeyQ'});await sleep(200);await shot('item-wheel');
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'q',code:'KeyQ'});
  await cargoChecks();
  await ev('__menuSmoke.resetConsole()');
  await send('Emulation.setUserAgentOverride', { userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  await size(844,390,true,3); await boot();
  await check('mobile controls boot', '__menuSmoke.consoleInfo().mobile');
  await shot('console-live-phone');
  const pad=await ev('(() => {const p=__menuSmoke.consoleInfo().dpad,c=document.getElementById("game-canvas").getBoundingClientRect();return {x:c.x+p.x,y:c.y+p.y-p.r*.65};})()');
  const beforeFlight=await ev('__menuSmoke.state().y');
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pad]});await sleep(450);
  await check('touch d-pad flies the rig', `__menuSmoke.controls().dpad.up && !__menuSmoke.controls().dpad.left && !__menuSmoke.controls().dpad.right && __menuSmoke.state().y < ${beforeFlight}`);
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await sleep(100);
  await check('touch release clears rig controls', 'Object.values(__menuSmoke.controls().dpad).every(value=>!value)');
  await canvasClick('__menuSmoke.controls().buttons.find(b=>b.action==="equip")',true);
  await check('touch equips scoop', '__menuSmoke.controls().equipped');
  await ev('__siphon.state.tank=[100,0,100,0,0,0];__siphon.state.selected=0');
  const beforeChamber=await ev('__menuSmoke.controls().selected');
  await canvasClick('__menuSmoke.controls().buttons.find(b=>b.action==="cycle")',true);
  await check('touch switches scoop chambers', `__menuSmoke.controls().selected !== ${beforeChamber}`);
  await shot('scoop-expanded-phone');
  await canvasClick('__menuSmoke.controls().buttons.find(b=>b.action==="equip")',true);
  await check('touch stows scoop', '!__menuSmoke.controls().equipped');
  for (const [width,height] of [[844,390],[667,375],[568,320],[1024,768]]) {
    await size(width,height,true,2);
    for(const scenario of ['empty','critical']) {
      await ev(`__menuSmoke.seedConsole('${scenario}')`); await sleep(100);
      await check(`mobile console fits ${scenario} ${width}x${height}`, `(() => {const c=document.getElementById('game-canvas').getBoundingClientRect();const ui=__menuSmoke.consoleInfo();return c.bottom<=innerHeight && ui.dpad.y-ui.dpad.r>=0 && ui.dpad.y+ui.dpad.r<=ui.rect.y*ui.rect.scale && __menuSmoke.consoleScan().every(t=>t.size>=11 && t.left>=t.bay.bx-1 && t.right<=t.bay.bx+t.bay.bw+1 && t.bottom<=t.bay.by+t.bay.bh);})()`);
      await shot(`console-touch-${scenario}-${width}x${height}`);
    }
  }
  await click('gm-fullscreen-btn'); await sleep(400);
  await check('iPhone fullscreen leaves the mine running', '!__menuSmoke.state().paused && document.body.classList.contains("gm-fs") && document.getElementById("game-canvas").getBoundingClientRect().bottom<=innerHeight');
  await shot('console-fullscreen-phone');
  await click('gm-fullscreen-btn'); await sleep(400);
  await check('iPhone returns to the tab without pausing', '!__menuSmoke.state().paused && !document.body.classList.contains("gm-fs")');
}
