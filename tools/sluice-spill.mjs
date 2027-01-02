// Real tray simulation with controlled air. The valley step stays still so
// every parcel that leaves the rack can be counted before the dirt absorbs it.
// Run with Playwright Core, node tools/sluice-spill.mjs [--mobile]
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
const mobile = process.argv.includes('--mobile'), dump=process.env.DUMP;
const browser = await chromium.launch({executablePath:join(homedir(), '.local/bin/agent-chrome-for-testing'),
  args:['--enable-unsafe-webgpu','--use-angle=metal','--disable-gpu-sandbox','--mute-audio']});
try {
  const page = await browser.newPage({hasTouch:mobile, isMobile:mobile,
    viewport:mobile ? {width:844,height:390} : {width:1280,height:720}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type()==='error') errors.push(m.text().slice(0,1200)); });
  const src=readFileSync(join(root,'js/sluice.js'),'utf8'), at=src.lastIndexOf('})();');
  const hook='window.__spill = function(source){return eval(source);};';
  const game=source=>page.evaluate(s=>__spill(s),source);
  await page.route('**/*', route=>{
    const u=new URL(route.request().url()), path=resolve(root,'.'+u.pathname);
    if (u.hostname!=='localhost' || !path.startsWith(root) || !existsSync(path)) return route.abort();
    if (path===join(root,'js/sluice.js')) return route.fulfill({body:src.slice(0,at)+hook+src.slice(at),contentType:'text/javascript'});
    return route.fulfill({path});
  });
  await page.goto('http://localhost/grand-motherload.html?cascade=1&nopause=1');
  await page.waitForFunction(()=>window.__bootErr || window.__spill?.('introPhase==="done" && sluiceStationCanOpen()'),null,{timeout:90000});
  assert.equal(await page.evaluate(()=>window.__bootErr||''),'');
  console.log('Starting',await game(`
    demoActivity.cancelFrame(gameRafId); gameRafId=0;
    sluiceStationAction('key');paydirtAdvance(1);sluiceRelease('key');
    window.deckX=player.x;window.deckY=player.y;
    window.park=()=>{player.x=player.renderX=deckX;player.y=player.renderY=deckY;
      player.onGround=true;player.lastMoveU=player.thrusting=false;rocketIntensity=0};
    window.outside=()=>liquidCount + Object.values(mineralLiquidParked).reduce((n,a)=>n+a.length/3,0);
    window.initialWater=outside();
    window.pour=async (seconds,wind,height,x,hz)=>{
      park();
      surfaceWind.current=wind;
      rain.climate.phase=wind ? 2 : 0;rain.climate.storm=!!wind;
      if (height!==null) {
        player.y=player.renderY=deckY-height; player.x=player.renderX=sluiceAnchorX()+x-PLAYER_W*.5;
        player.thrusting=player.lastMoveU=true;player.onGround=false;rocketIntensity=1;
      }
      var b=washBed, start=b.spilled, clock=b.gpu.simulationClock;
      for(var i=0;i<Math.round(hz*seconds);i++){
        surfaceWind.age+=1/hz;surfaceWind.distance+=p4WindSpeed()/hz;
        paydirtAdvance(1/hz);
        if(b.error || !b.gpu.simActive)throw Error(b.error||'GPU failed');
        if(b.head+b.count-b.grains!==paydirt.water*WASH_UNIT || b.head<0)throw Error('Circuit imbalance');
        if(outside()-initialWater!==b.spilled)throw Error('Valley imbalance');
        if(i%3===2)await b.gpu.queue.onSubmittedWorkDone();
      }
      var foam=0,fast=0;
      for (var i=0;i<b.count;i++){
        if(b.a.aeration[i]>0)foam++;
        fast=Math.max(fast,Math.abs(b.a.vx[i]));
      }
      return {water:paydirt.water,loss:b.spilled-start,live:b.count-b.grains,head:b.head,
        returned:b.returned,foam,fast:Math.round(fast),seconds:+((b.gpu.simulationClock-clock)/WASH_SPEED).toFixed(2)};
    };
    [GAME_VERSION,paydirt.water,siphon.tank[0],!!washBed]`));
  await page.waitForFunction(()=>__spill('washBed && (washBed.ready||washBed.error)'),null,{timeout:75000});
  assert.equal(await game('washBed.error'),null);
  async function run(name,sec,wind,height=null,x=104,hz=60) {
    const r=await game('pour('+[sec,wind,String(height),x,hz].join(',')+')');
    console.log(name,JSON.stringify(r));
    if(dump) {
      mkdirSync(dump,{recursive:true});
      await game('p3Refresh(); render()');
      await page.screenshot({path:join(dump,name+'.png')});
    }
    return r;
  }
  const tank=await run('full',.5,1,0);
  assert.equal(tank.water,3000);
  await game('park();sluiceToggleWater()');
  const calm=await run('calm',9,0);
  const mild=await run('mild',2,.29);
  const high=await run('high',1,0,205);
  const side=await run('side',1,0,0,570);
  assert(calm.returned>0 && calm.live>0);
  for (const sample of [calm,mild,high,side]) assert.equal(sample.water,3000,'Sheltered and calm circulation');
  const near=await run('near',1.5,0,7);
  const nozzle=await run('inlet',1.5,0,8,67);
  assert(near.loss>0 && nozzle.loss>0,'Both a low pass and exhaust on the inlet cost real water');
  const east=await run('east',4,.9,null,104,30);
  const west=await run('west',4,-.9);
  assert(east.loss>50 && west.loss>50 && west.water>1500,'Both wind directions spill without emptying the charge');
  assert.equal(await game('siphon.tank[0]'),500,'The miner keeps its spare water');
  const inFlight=await game('paydirtSave()');
  assert(inFlight.spilled && inFlight.running);
  await game('park();sluiceToggleWater()');
  const drain=await run('drain',7,0);
  const rest=await run('rest',3,.94);
  assert(drain.head>west.head && rest.loss<east.loss/3,'Stopping the pump reduces exposure');
  const saved=await game('paydirtSave()');
  console.log('saved',saved.water,saved.running,saved.spilled);
  const filled=await game(`
    park();
    var supply=WASH_CAPACITY-paydirt.water;
    siphon.tank[0]=supply;
    sluiceStationAction('key');paydirtAdvance(1/30);sluiceRelease('key');
    var stage=[paydirt.water,siphon.tank[0],washBed.head+washBed.count-washBed.grains];
    sluiceStationAction('key');sluiceTransferStep(1);sluiceRelease('key');
    [stage,paydirt.water,siphon.tank[0],washBed.head+washBed.count-washBed.grains,paydirt.running]`);
  console.log('refill',filled);
  assert.equal(filled[0][0]+filled[0][1],3000);
  assert.equal(filled[0][2],filled[0][0]*6);
  assert.deepEqual(filled.slice(1),[3000,0,18000,false]);
  // Reload the loop after the storm with only a little water left above
  // the low-water cutout. It should stop itself and retain the shortfall.
  await game('paydirtRestore('+JSON.stringify({...inFlight,water:1020})+');initialWater=outside();paydirtAdvance(1/60)');
  await page.waitForFunction(()=>__spill('washBed && (washBed.ready||washBed.error)'),null,{timeout:75000});
  assert.equal(await game('washBed.head'),6120);
  const low=await run('cutout',6,1);
  assert(low.water<=1000 && low.water>0);
  assert.deepEqual(await game('var save=paydirtSave(); paydirtRestore(save);[paydirt.water,paydirt.running]'),[low.water,false]);
  assert.equal(await game('park();sluiceToggleWater();paydirt.running'),false);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
