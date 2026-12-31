#!/usr/bin/env node
// Charge physics regression against the built game, with an owned testing browser.
// Run: node tools/sluice-blast-check.mjs. No save or personal browser is touched.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-blast-check-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], pending = new Map();
let chrome, ws, seq = 0;
const server = createServer((req, res) => {
  try {
    const file = path.resolve(root, '.' + new URL(req.url, 'http://localhost').pathname);
    if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
    let data = fs.readFileSync(file);
    if (file === path.join(root, 'grand-motherload.html')) {
      data = Buffer.from(data.toString().replace('<body>', '<body class="gm-fs">'));
    }
    if (file === path.join(root, 'js/sluice.js')) {
      const source = data.toString(), end = source.lastIndexOf('})();');
      assert.ok(end > 0, 'game IIFE exists');
      data = Buffer.from(source.slice(0, end) +
        'window.__testBlast = function(source) { return eval(source); };\n' + source.slice(end));
    }
    const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html',
      '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png' };
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch { res.writeHead(404).end(); }
});
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(Error('CDP timeout: ' + method)); }, 60000);
    pending.set(id, {
      resolve: value => { clearTimeout(timer); resolve(value); },
      reject: error => { clearTimeout(timer); reject(error); }
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
const game = source => evaluate(`__testBlast(${JSON.stringify(source)})`);
function check(label, condition, detail) {
  assert.ok(condition, label + (detail === undefined ? '' : ': ' + JSON.stringify(detail)));
  console.log('PASS ' + label);
}

try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  chrome = spawn(path.join(os.homedir(), '.local/bin/agent-chrome-for-testing'), [
    '--headless=new', '--enable-unsafe-webgpu', '--use-angle=' + (process.platform === 'darwin' ? 'metal' : 'vulkan'),
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: 'ignore' });
  let launchError;
  chrome.on('error', error => { launchError = error; });
  const portFile = path.join(profile, 'DevToolsActivePort');
  for (let i = 0; !fs.existsSync(portFile) && i < 200; i++) {
    if (launchError) throw launchError;
    assert.equal(chrome.exitCode, null, 'testing browser remains running');
    await sleep(100);
  }
  assert.ok(fs.existsSync(portFile), 'testing browser opened debugging endpoint');
  const debug = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]);
  const pages = await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json();
  ws = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const task = pending.get(message.id); pending.delete(message.id);
      message.error ? task?.reject(message.error) : task?.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails);
    else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value || arg.description));
    }
  });
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await send('Page.navigate', {url: `http://127.0.0.1:${port}/grand-motherload.html?blasts=1`});
  for (let i = 0; i < 750; i++) {
    if (await evaluate(`typeof __testBlast === 'function' && __testBlast("introPhase === 'done'")`)) break;
    await sleep(100);
  }
  check('practice lake has a frozen bank and leaves the save slots alone',
    await game("introPhase === 'done' && SAVE_DISABLED && worldSnowEnabled && bombsSmall===30 && bombsLarge===30"), errors);
  await send('Input.dispatchKeyEvent', {type:'keyDown', key:'2', code:'Digit2'});
  await send('Input.dispatchKeyEvent', {type:'keyUp', key:'2', code:'Digit2'});
  for (let i = 0; i < 100; i++) {
    if (await game('liveBombs[0]?.resting')) break;
    await sleep(20);
  }
  const button = await game(`(function(){
    var b=liveBombs[0], rect=canvas.getBoundingClientRect();
    return b && {x:rect.left+(b.x-cam.x)*worldScale,y:rect.top+(b.y-cam.y)*worldScale,
      t:b.fuseT, stock:bombsLarge, wet:liquidSampleCircle(b.x,b.y,9).wet};
  })()`);
  check('one key edge spends one bundle and it settles underwater', button && button.stock===29 && button.t>.5 && button.wet>.25, button);
  for(const type of ['mousePressed','mouseReleased']) {
    await send('Input.dispatchMouseEvent',{type,x:button.x,y:button.y,button:'left',clickCount:1});
  }
  await sleep(140);
  const wet = await game('explosions.map(e=>({wet:e.wet, cleared:e.cleared, sparks:e.sparks.length}))');
  check('click fires early and opens the pond', wet.length===1 && wet[0].wet>.25 && wet[0].cleared>0, wet);

  // The peaceful valley used to accumulate the shake without ever
  // updating its clock, shifting the ground below the particle canvases.
  const alignment = await game(`(function(){
    gamePaused=true;
    var cx=cam.x,cy=cam.y;
    addTrauma(1);
    var kick=combatShakeOffset();
    render();
    var params=liquidWGPU.renderParamsHost;
    var aligned=Math.abs(params[0]-cx+kick.x)<.002 && Math.abs(params[1]-cy+kick.y)<.002;
    for(var frame=0;frame<60;frame++)updateCombat(1/60);
    return {aligned:aligned,restored:cam.x===cx && cam.y===cy,
      combat:ENABLE_COMBAT,shake:combatTrauma};
  })()`);
  check('rock and the liquid canvas share one camera during a blast', alignment.aligned && alignment.restored, alignment);
  check('shake returns to zero in the peaceful valley', !alignment.combat && alignment.shake===0, alignment);

  const arcs = await game(`(function(){
    var samples=[],saved=player;
    var x=84.5*TILE, floor=SKY_ROWS*TILE;
    for(var c=73;c<97;c++)world[SKY_ROWS][c]=STONE_PROTO;
    for(var size of ['small','large'])for(var dir of [-1,1])for(var hz of [30,60,144]){
      player={x:x-PLAYER_W/2,y:floor-PLAYER_H,dir:dir,vx:0,vy:0,onGround:true};
      bombSpawn(size);
      var b=liveBombs.pop(),rise=0,bounces=0,first=0;
      b.preview=true;
      for(var f=0;f<hz*2;f++){
        var vy=b.vy;
        bombStep(b,1/hz);
        rise=Math.max(rise,player.y-b.y);
        if(vy>=0 && b.vy<0){if(!first)first=(b.x-x)*dir;bounces++;}
      }
      samples.push({size:size,dir:dir,hz:hz,above:rise,bounces:bounces,first:first,
        end:(b.x-x)*dir,rest:b.resting});
    }
    player.onGround=false;player.vy=140;
    bombSpawn('large');
    var airborne=liveBombs.pop();
    player=saved;
    return {samples:samples,upward:airborne.vy<0 && airborne.vx>0};
  })()`);
  check('standing throws clear the cab, bounce, and rest outside the danger zone',
    arcs.samples.every(b=>b.above>26 && b.bounces>=2 && b.first>96 && b.end>128 && b.rest),arcs);
  for(const size of ['small','large']){
    const distances=arcs.samples.filter(b=>b.size===size).map(b=>b.end);
    check(size+' throws land consistently in both directions at 30, 60 and 144 Hz',
      Math.max(...distances)-Math.min(...distances)<.1, distances);
  }
  check('a falling rig still throws forward and up',arcs.upward);

  const results = await game(`(function(){
    gamePaused=true;
    var r=SKY_ROWS+26,c=77;
    for(var i=r-4;i<=r+4;i++)for(var j=c-4;j<=c+4;j++)world[i][j]=STONE_PROTO;
    world[r][c]={type:'gold',hp:ORES.gold.hp,shiny:true};
    world[r-1][c-1]={type:'foundation',hp:999999};
    world[r+1][c]={type:'barrier',hp:999999};
    cargo=[];paydirtReset();
    detonateBomb({size:'large',r:r,c:c});
    var rim=world[r+2][c], cut=rim.bore;
    var loot=cargo.length===1 && cargo[0].type==='gold' && cargo[0].shiny && paydirtUsed()===6;
    var opened=world[r][c]===null && !world[r+1][c] && world[r-1][c-1].type==='foundation';
    var decoded=saveDecodeWorld(JSON.parse(JSON.stringify(saveSerializeWorld()))).grid;
    var saved=validDrillBore(cut) && cut.progress===decoded[r+2][c].bore.progress &&
      !STONE_PROTO.bore && drillTarget(r+2,c,'d',rim).timer<drillHitTime(r+2,'stone');
    detonateBomb({size:'small',r:r+2,c:c});
    var precision=!world[r+2][c] && world[r+2][c-1] && world[r+2][c+1] && paydirtUsed()===7;
    var y=SKY_ROWS*TILE-82,x=94*TILE;
    var stick={x:x+50,y:y,vx:0,vy:0,rad:5,angVel:0,fuseT:2,resting:true};
    var twin=Object.assign({},stick), hidden=Object.assign({},stick,{x:x-68});
    world[1][93]={type:'bedrock',hp:999999};
    var wave=buildExplosion(x,y,TILE*2.4,true,0);
    liveBombs=[stick,twin,hidden];
    bombAdvance(wave,.035);
    var early=stick.fuseT===2;
    bombAdvance(wave,.05);
    var vx=stick.vx;
    bombAdvance(wave,.05);
    var chain=early && !stick.resting && vx>0 && vx===stick.vx && stick.fuseT<twin.fuseT &&
      twin.fuseT<.5 && hidden.resting && hidden.fuseT===2;
    var a=stick.fuseT;
    gamePaused=false;
    var px=(stick.x-cam.x)*worldScale,py=(stick.y-cam.y)*worldScale;
    bombAimStart(px,py,17);bombAimMove(px+60,py-50,17);bombAimEnd(17,true);
    var cancel=!bombAim && !stick.boomNow && stick.vx===vx;
    bombAimStart(px,py,17);bombAimMove(px+60,py-50,17);bombAimEnd(17,false);
    var fling=stick.vy<-140 && stick.fuseT===a;
    gamePaused=true;
    return {loot,opened,saved,precision:!!precision,chain,cancel,fling};
  })()`);
  for(const [label,ok] of Object.entries(results))check(label,ok,results);
  const native = await game(`(async function(){
    var b=washBed=washCreate();
    await washBoot(b);
    if (!b.ready) throw Error(b.error);
    washAdd(b,150,43,0,0,null,0);
    washAdd(b,172,43,0,0,{item:-1},0);
    washAdd(b,190,43,0,0,{item:0},3);
    b.gpu.update(.015);
    var rect={x:0,y:0,width:WASH_W,height:WASH_H};
    var snap=function(){return WSSSluiceTransfer.capture(b.gpu,rect);};
    var before=await snap();
    var wave=buildExplosion(sluiceAnchorX()+135,sluiceTop()+42,75,true,0);
    bombWashPulse(wave,40); bombWashPulse(wave,80);
    var after=await snap();
    var moved=after.flags.length===3 && after.flags.every(function(flag,i){
      return flag===before.flags[i] &&
        Math.abs(after.positions[i*4+2]-before.positions[i*4+2]-80)<.001;
    });
    washRetire(b);washBed=null;
    return {moved:moved,head:b.head,water:WASH_RESERVE-1,grains:b.grains};
  })()`);
  check('one jolt moves tray water, sand and gold without changing their identities',
    native.moved && native.head===native.water && native.grains===2,native);
  check('no runtime or shader errors', errors.length===0, errors);
} finally {
  try { ws?.close(); } catch {}
  for (const task of pending.values()) task.reject(Error('Harness closed'));
  pending.clear();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([new Promise(resolve => chrome.once('exit', resolve)), sleep(2000)]);
  }
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(profile, { recursive: true, force: true });
}
