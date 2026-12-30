// Shared desktop bathhouse composition and real landscape touch controls.
// Run: node tools/bath-mobile-smoke.mjs. Owns its testing browser; images stay in /tmp.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8310), debug = port + 1000;
const profile = fs.mkdtempSync('/tmp/sluice-hearth-');
const out = process.env.DUMP || '/tmp/sluice-bath-mobile-qa';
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
      let src = process.env.BUNDLE_FILE ? fs.readFileSync(process.env.BUNDLE_FILE, 'utf8') : process.env.BUNDLE ? data.toString() : fs.readdirSync(path.join(root, 'js/sluice')).filter(n=>/^\d.*\.js$/.test(n)).sort().map(n=>fs.readFileSync(path.join(root,'js/sluice',n),'utf8')).join('\n');
      const end = src.lastIndexOf('})();');
      assert(end >= 0, 'bundle IIFE seam exists');
      data = Buffer.from(src.slice(0, end) + 'window.__hearthTest = function(source) { return eval(source); };\n' + src.slice(end));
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
const game = source => ev(`__hearthTest(${JSON.stringify(source)})`);
async function screenshot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const file = path.join(out, name + '.png');
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  console.log('SCREENSHOT ' + file);
}
function check(label, condition) { assert.ok(condition, label); console.log('PASS ' + label); }

const button = action => `(function(){var b=hearthButtons.find(b=>b.action===${JSON.stringify(action)});if(!b)throw Error('missing button '+${JSON.stringify(action)});return {x:b.x+b.w/2,y:b.y+b.h/2};})()`;
async function client(target){return game(`(function(){var p=${target},r=canvas.getBoundingClientRect();return{x:r.left+p.x*r.width/(canvas.width/dpr),y:r.top+p.y*r.height/(canvas.height/dpr)};})()`);}
async function press(target,touch=false){
  const p=await client(target);
  if(touch){await send('Emulation.setTouchEmulationEnabled',{enabled:true});await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
  else{await send('Input.dispatchMouseEvent',{type:'mousePressed',...p,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',...p,button:'left',clickCount:1});}
  await game('updateCamera();render()');
}

try {
  await new Promise(resolve => server.listen(port, '127.0.0.1', resolve));
  chrome = spawn(process.env.CHROME || `${process.env.HOME}/.local/bin/agent-chrome-for-testing`, [
    ...(process.env.NOVSYNC ? ['--disable-gpu-vsync','--disable-frame-rate-limit'] : []),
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
    else if (m.method === 'Runtime.consoleAPICalled' && m.params.args.some(a=>typeof a.value==='string'&&/fallback|failed|timeout/i.test(a.value))) console.log('BROWSER',m.params.args.map(a=>a.value||a.description));
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/grand-motherload.html?dev=1&nosave=1&nopause=1&tod=0.35` });
  for (let i = 0; i < 300; i++) {
    if (await ev(`typeof __hearthTest==='function' && __hearthTest("introPhase==='done'")`)) break;
    await sleep(100);
  }
  check('workshop boots with GPU water', await game("introPhase==='done' && !!liquidWGPU && liquidWGPU.available"));
  check('shader warm-up clean', await ev('window.__shaderWarm.errors.length===0'));
  await ev("document.body.classList.add('gm-fs');document.body.appendChild(document.querySelector('.game-wrapper'));window.dispatchEvent(new Event('resize'));window.scrollTo(0,0)");
  await game('p3.oreSales=BATH_TRADE;bathEnter()'); await sleep(750);
  for(let i=0;i<150 && !await game("bathMode && !bathFading && introPhase==='done'");i++) await sleep(100);
  await game('demoActivity.cancelFrame(gameRafId);gameRafId=0;gamePaused=false;bathFading=false;bathGuests=[];skySlimes=[];');
  for (const [width,height] of [[844,390],[844,340],[667,375],[568,320],[520,320],[1024,768],[1280,900]]) {
    const mobile=width!==1280;
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    await game('isMobile='+mobile+';resize();bathToolReset();bathGuests=[];hearthReset();bathWater=0;bathThermal.meanC=20;hearthHand.rack=hearthHand.silos=false;');
    await sleep(150); await game('updateCamera();render();');
    check(width+'x'+height+' uses the shared desktop composition without tabs',await game('!hearthRoomLayout().mobile && hearthRoomLayout().wide && !hearthRoomLayout().landscape && !hearthRoomLayout().dock && !hearthButtons.some(b=>b.action.indexOf(\'panel:\')===0)'));
    const parity=await game(`(function(){var was=isMobile;
      function snapshot(){var L=hearthRoomLayout();return {layout:{w:L.w,h:L.h,station:L.station,scene:L.scene,box:L.box,bin:L.bin,pump:L.pump,action:L.action,ash:L.ash,tools:L.tools,water:L.water,meter:L.meter},camera:{x:cam.x,y:cam.y,scale:worldScale}};}
      isMobile=false;updateCamera();var desktop=snapshot();isMobile=true;updateCamera();var touch=snapshot();isMobile=was;updateCamera();render();return {desktop:desktop,touch:touch};
    })()`);
    assert.deepEqual(parity.touch,parity.desktop,width+'x'+height+' viewport determines geometry regardless of device');
    console.log('PASS '+width+'x'+height+' desktop and mobile geometry match');
    check('main rail provides fuel, water, ignition and tools',await game("['fill','drop','light','fuels','tools'].every(action=>hearthButtons.some(b=>b.action===action))"));
    const fit=await game(`(function(){var L=hearthRoomLayout(),bs=hearthButtons,b=L.box.bowl;
      var overlap=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
      return bs.every((a,i)=>a.x>=0&&a.y>=0&&a.x+a.w<=L.w+.1&&a.y+a.h<=L.h+.1&&a.w>=44&&a.h>=44&&bs.slice(i+1).every(b=>!overlap(a,b))&&!overlap(a,b)) &&
        b.x>=0&&b.y>=0&&b.x+b.w<=L.w+.1&&b.y+b.h<=L.controls.y&&b.w>=100&&b.h>=44;
    })()`);
    if(!fit)console.log('LAYOUT',width,height,await game('({layout:hearthRoomLayout(),buttons:hearthButtons})'));
    check(width+'x'+height+' has separate 44px controls below the boiler',fit);
    check('boiler sits beside the basin with space for both pipes',await game(`(function(){
      var L=hearthRoomLayout(),c=bathTubCurve(BATH_FLOORS[0],BATH_FLOORS[0].tubs[0]),b=L.box.bowl;
      return b.x+b.w<(c.x0-31-cam.x)*worldScale && L.station.y+44*worldScale<L.controls.y;
    })()`));
    check('the top of the tub is level with the expanded waiting floor', await game(`(function(){var F=BATH_FLOORS[0],c=bathTubCurve(F,F.tubs[0]);return c.y0-20===F.fr*TILE && c.x0-(F.c0-1)*TILE>=14*TILE;})()`));
    check('both copper lips fit completely inside the viewport', await game(`(function(){var c=bathTubCurve(BATH_FLOORS[0],BATH_FLOORS[0].tubs[0]),L=hearthRoomLayout();return (c.x0-31-cam.x)*worldScale>=0 && (c.x1+31-cam.x)*worldScale<=L.w;})()`));
    await screenshot(width===1280?'desktop':width+'x'+height+'-shared');

    await press(button('tools'),true);await press(button('hose'),true);
    const aim=await client('(function(){var c=bathToolBounds().curve;return{x:((c.x0+c.x1)*.5-cam.x)*worldScale,y:(c.y0+20-cam.y)*worldScale};})()');
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[aim]});
    check('holding over the tub sprays water',await game("bathTool.mode==='hose' && bathTool.spraying"));
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    check('releasing closes the hose',await game('!bathTool.spraying'));
    await press(button('tool-spray'),true);
    check('the shared JET control selects shower spray',await game('bathTool.shower'));
    await press(button('tool-spray'),true);
    await press(button('liquids'),true);
    check('liquid tray owns controls and provides every liquid plus CLOSE',await game('hearthHand.silos && hearthButtons.some(b=>b.action===\'close-tray\') && [0,1,2,3,4].every(t=>hearthButtons.some(b=>b.action===\'liquid:\'+t)) && !hearthButtons.some(b=>[\'fuels\',\'pump\',\'claw\'].includes(b.action))'));
    check('liquid choices fit the viewport with 44px targets',await game('hearthButtons.every(b=>b.x>=0&&b.y>=0&&b.x+b.w<=canvas.width/dpr+.1&&b.y+b.h<=canvas.height/dpr+.1&&b.w>=44&&b.h>=44)'));
    await screenshot(width+'x'+height+'-liquids');
    await press(button('close-tray'),true);

    await game("hearthHand.tools=false;bathToolReset();bathGuests=[];bathGuestAccept(skySlimeFresh(0,0));bathGuestAccept(skySlimeFresh(0,0));bathGuests.forEach(g=>{g.hop=null;g.st='wait';g.s.x=bathGuestQueueX(g.slot);});updateCamera();render();");
    check('waiting visitors remain visible with 44px touch padding',await game(`(function(){var L=hearthRoomLayout();return bathGuests.every(g=>{var x=(g.s.x-cam.x)*worldScale,y=(g.s.y-cam.y)*worldScale,r=g.s.r*worldScale;
      return x-r>=L.scene.x && x+r<=L.scene.x+L.scene.w && y-r>=0 && y+r<=L.h && bathGuestHitRadius(g)*worldScale>=22;
    });})()`));
    const ids=await game('bathGuests.map(g=>g.s.id)');
    const visitor=id=>`(function(){var g=bathGuests.find(g=>g.s.id===${id});return{x:(g.s.x-cam.x)*worldScale,y:(g.s.y-cam.y)*worldScale};})()`;
    await press(visitor(ids[0]),mobile);
    check('selecting a visitor in a cold empty bath keeps it waiting',await game('!bathGuests[0].served && bathGuests[0].st===\'wait\''));
    await game('bathWater=BATH_MIN_WATER;bathThermal.meanC=40;bathNoticeT=0;render();');
    await screenshot(width+'x'+height+'-guests-ready');
    await press(visitor(ids[1]),mobile);
    check('selecting the second visitor admits that body even when touch padding overlaps',await game('bathGuests[1].served && !bathGuests[0].served'));
    await press(visitor(ids[0]),mobile);
    check('both visitors enter a ready bath through their own bodies',await game('bathGuests.every(g=>g.served&&g.st===\'hop\'&&g.hop.next===\'plunge\')'));
    await game('bathGuests=[];bathWater=0;bathThermal.meanC=20;render();');

    await press(button('fuels'),true);
    check('fuel tray keeps labeled tongs and CLOSE',await game('hearthButtons.some(b=>b.action===\'hand\')&&hearthButtons.some(b=>b.action===\'close-tray\')'));
    check('material tray fits the viewport with 44px targets',await game('hearthButtons.every(b=>b.x>=0&&b.y>=0&&b.x+b.w<=canvas.width/dpr+.1&&b.y+b.h<=canvas.height/dpr+.1&&b.w>=44&&b.h>=44)'));
    await press(button('fuel:coal'),true);
    const before=await game('hearthBeds.boiler.chunks.length');
    await press('(function(){var r=hearthRoomLayout().box;return{x:r.x+r.w/2,y:r.y+r.h*.3};})()',true);
    check('real touch places selected fuel in the displayed chamber',await game('hearthBeds.boiler.chunks.length')===before+1);
    await press(button('fuels'),true);await press(button('hand'),true);
    const fuelPoint=await client('(function(){var bs=hearthBeds.boiler.chunks,b=bs[bs.length-1],r=hearthRoomLayout().box;return{x:r.x+b.x*r.w/HEARTH_WIDTH,y:r.y+(b.y-HEARTH_TOP)*r.h/HEARTH_HEIGHT};})()');
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...fuelPoint,id:7}]});
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:fuelPoint.x+8,y:fuelPoint.y-8,id:7}]});
    await game('render()');
    check('tongs capture the physical fuel on touch',await game('!!hearthDrag && hearthDrag.b.held'));
    await screenshot(width+'x'+height+'-tongs');
    await send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    check('canceling a fuel drag restores its piece',await game('!hearthDrag&&hearthBeds.boiler.chunks.every(b=>!b.held)&&hearthBeds.boiler.chunks.length')===before+1);
    const striker=await client(button('light'));
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[striker]});
    await send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:striker.x,y:striker.y-30}]});
    check('striker is selectable on touch',await game('hearthHand.mode===\'striker\''));
    await send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
    await press('(function(){var b=hearthTendLayout(hearthRoomLayout()).bellows;return{x:b.x+b.w/2,y:b.y+b.h/2};})()',true);
    await press(button('tools'),true);await press(button('ash'),true);
    await press(button('tools'),true);
    check('bellows and grate still act on the real boiler',await game('hearthBeds.boiler.air>0 && !!hearthHand.rake'));
  }
  check('no browser exceptions',errors.length===0);
} finally { cleanup(); }
