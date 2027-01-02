// End-to-end bulk earth and sluice checks. Uses an isolated Chrome profile.
// Run: node tools/sluice-paydirt-smoke.mjs
// Optional SOURCE=1 (live fragments), CHROME (outside macOS), PORT, DUMP,
// BOOT_TIMEOUT, FLOW_TIMEOUT. CPU_DIAGNOSTIC=1 affects the valley only.
// Every sluice run must use the native WebGPU material companion.
// PAD_ONLY=1 runs focused browser Gamepad API polling checks instead.
// LAYOUT_ONLY=1 verifies the running sluice on short landscape views.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 8837);
const dump = path.resolve(process.env.DUMP || fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-paydirt-shots-')));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-paydirt-chrome-'));
const diagnostic = process.env.CPU_DIAGNOSTIC === '1';
const bootTimeout = Number(process.env.BOOT_TIMEOUT || 180000);
const flowTimeout = Number(process.env.FLOW_TIMEOUT || 120000);
fs.mkdirSync(dump, { recursive:true });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const errors = [], pending = new Map();
let browser, ws, sequence = 0, checks = 0;

// Fixture access is added only by this local test server. It creates known
// terrain but uses the real drilling, bomb, docking, rendering and save paths.
const probe = `
window.__paydirtSmoke = {
  // This suite measures the closed circuit in light air. The spill
  // suite runs the same rack under gusts and direct exhaust.
  breeze:function(){p4WindRestore({current:.1,mean:.1,shiftT:9999,gust:0,gustGoal:0,gustT:9999,noise:0,pulse:0});},
  state:function(){
    var b=washBed,g=b&&b.gpu,c=b&&b.clean,action=document.getElementById('gm-sluice-action');
    var clean=document.getElementById('gm-sluice-clean');
    return {version:GAME_VERSION,dev:devMode,intro:introPhase,
    paused:gamePaused,open:typeof sluiceStationOpen!=='undefined'&&sluiceStationOpen,
    mobile:isMobile,portrait:mobileLandscapeBlocked,ground:player.onGround,
    active:demoActivity.active(),money:money,x:player.x,y:player.y,played:p3&&p3.played,
    onDeck:!!player&&!!p3&&playerOnSluicePlatform(),tank:siphon.tank.slice(),
    nativeReady:!!(b&&b.ready&&g&&g.simActive&&g.renderActive&&g.materialSlip&&g.materialSlip.ready),
    nativeSeconds:g&&g.simulationClock,
    washError:b&&(b.error||g&&g.materialStateError||null),
    physics:g&&g.materialSlip&&g.materialSlip.ready?g.materialSlip.stats():null,
    hits:b?Array.from(b.hits):[],returned:b?b.returned:0,
    water:b?b.count-b.grains:0,sand:b?b.grains:0,rate:b?b.litresPerSec:0,
    circuit:b?b.head+b.count-b.grains:0,reserve:WASH_RESERVE,
    catches:b?b.caught.reduce((sum,n)=>sum+n,0):0,
    cleaning:c?{time:c.time,count:c.grains.length,landed:c.landed,same:c===this.clean}:null,
    fed:b?b.fed:0,feedCount:b&&b.feedList?b.feedList.length:0,
    feeding:!!(b&&b.feeding),hatch:b?b.hatch:0,
    reserved:paydirt&&paydirt.pending?washCount(paydirt.pending,false):0,
    canClean:!!(clean&&!clean.disabled&&clean.getClientRects().length),
    action:action&&action.textContent,enabled:!!(action&&!action.disabled),
    mill:millOpenForTrade(),fuel:player.fuel,maxFuel:getMaxFuel(),hull:player.hull,
    used:paydirtUsed(),stored:paydirtStored(),capacity:paydirtCapacity(),cargo:cargo.length,
    model:paydirt,saveOk:saveLastOk,waterGPU:!!liquidWGPU,
    bootError:window.__bootErr||null};},
  // Hold the exact set transferred from the GPU, even after the game
  // releases the mats. Counts in the live riffles can change before pickup.
  watchClean:function(){
    var b=washBed,c=this.clean=b.clean;
    var retained=b.lots.map(function(){return washEmpty();});
    var starts=c.grains.map(function(q){
      var g=q.g;
      if(g.item>=0)retained[g.lot][g.item]+=g.n;
      return [q.x,q.y,q.z];
    });
    var log=this.tip={count:starts.length,retained:retained,moved:0,falling:0,finite:true};
    function sample(){
      var moved=0,falling=0;
      for(var i=0;i<starts.length;i++){
        var q=c.grains[i],p=starts[i];
        if(!q || !Number.isFinite(q.x+q.y+q.z)){log.finite=false;continue;}
        if(Math.hypot(q.x-p[0],q.y-p[1],q.z-p[2])>1)moved++;
        if(q.stage===1)falling++;
      }
      log.moved=Math.max(log.moved,moved);
      log.falling=Math.max(log.falling,falling);
      if(b.clean===c && paydirt.pending?.status==='washing')requestAnimationFrame(sample);
    }
    sample();
    return log;
  },
  cleanResult:function(){
    return {motion:this.tip,landed:this.clean.landed,
      inPan:this.clean.grains.filter(function(q){return q.stage===2;}).length};
  },
  // Record particle positions as well as the simulation clocks. The same
  // snapshot must survive focus loss, a portrait rotation or manual pause.
  motion:function(){
    var b=washBed,a=b.a,liquid=[],sand=[];
    for(var i=0;i<b.count&&(liquid.length<10||sand.length<10);i++){
      var sample=a.type[i]===5?sand:liquid;
      if(sample.length<10)sample.push([a.x[i],a.y[i],a.vx[i],a.vy[i]]);
    }
    return JSON.stringify([p3.played,b.returned,b.hits,b.fed,b.hatch,b.gpu.simulationClock,liquid,sand]);
  },
  matchesDemo:function(){
    var g=washBed.gpu,phase=g.materialSlip.stats();
    var demo=window.WSSMachines['gold-sluice-box'].make({w:1440,h:584,tile:8},{initialCharge:false});
    return g!==liquidWGPU && g.getSimParam('TIMESCALE')===1.55 && phase.commonGravity===250 &&
      phase.mixedGrainContacts && washBed.grainRate===demo.sluice.feedRate &&
      JSON.stringify(phase.densities)===JSON.stringify(demo.materialSlip.density) &&
      JSON.stringify(phase.dragRates)===JSON.stringify(demo.materialSlip.drag);
  },
  // Read particles from the native mirror. Counter changes alone could
  // conceal a missing solver, a corrupt position or a bad material flag.
  particles:function(){
    var b=washBed,a=b.a,water=0,sand=0;
    for(var i=0;i<b.count;i++){
      if(!Number.isFinite(a.x[i]+a.y[i]+a.vx[i]+a.vy[i]))return false;
      if(a.type[i]===5)sand++;else if(a.type[i]===0)water++;else return false;
    }
    return sand>0&&water>0&&sand===b.grains&&water+b.head===WASH_RESERVE;
  },
  nativeGold:function(){
    var b=washBed,gold=0;
    for(var i=0;i<b.count;i++){
      var g=b.slots[i];
      if(g && g.item===0){
        if(b.a.type[i]!==5 || b.a.origin[i]!==3)return false;
        gold+=g.n;
      }
    }
    return gold>0;
  },
  drillFixture:function(kind,full){
    cargoManifestClearInput();
    var r=SKY_ROWS+10,c=stationCenterCol()+35;
    for(var rr=r-3;rr<=r+2;rr++)for(var cc=c-2;cc<=c+2;cc++)world[rr][cc]={type:'dirt',hp:1};
    for(rr=r-3;rr<r;rr++)for(cc=c-1;cc<=c+1;cc++)world[rr][cc]=null;
    world[r][c]={type:kind,hp:1};
    player.x=c*TILE+(TILE-PLAYER_W)/2;player.y=r*TILE-PLAYER_H;
    player.vx=player.vy=0;player.onGround=true;player.fuel=getMaxFuel();player.hull=getMaxHull();
    player.drillGlideT=0;hitPauseT=0;drilling=null;
    if(full){paydirt.held={topsoil:paydirtCapacity()};paydirt.revision++;}
    this.cell={r:r,c:c};return {r:r,c:c,before:paydirtUsed()};
  },
  cellCleared:function(){return !world[this.cell.r][this.cell.c];},
  blastFixture:function(){
    var r=SKY_ROWS+18,c=stationCenterCol()+35;
    for(var rr=r-1;rr<=r+1;rr++)for(var cc=c-1;cc<=c+1;cc++)world[rr][cc]={type:'stone',hp:3};
    var before=paydirtUsed();detonateBomb({r:r,c:c,size:'large'});
    var cleared=0;for(rr=r-1;rr<=r+1;rr++)for(cc=c-1;cc<=c+1;cc++)if(!world[rr][cc])cleared++;
    return {before:before,after:paydirtUsed(),cleared:cleared};
  },
  openMill:function(){ p3.oreSales=MILL_TRADE; },
  saleFixture:function(){
    this.dock();player.fuel=getMaxFuel();player.hull=getMaxHull();
    player.x=player.renderX=(nearestTownStationCol()+.5)*TILE-PLAYER_W/2;
    player.y=player.renderY=DECK_ROW*TILE-PLAYER_H;cam.snap=true;
    cargo=[{type:'gold',shiny:false}];
    return cargoUnitValue(cargo[0]);
  },
  dock:function(){
    cargoManifestClearInput();var pad=pumpPadRect();
    player.x=pad.x+pad.w/2-PLAYER_W/2;player.y=DECK_ROW*TILE-PLAYER_H;
    player.vx=player.vy=0;player.onGround=true;player.drillGlideT=0;drilling=null;hitPauseT=0;
    player.fuel=0;player.hull=51;
  },
  // Drop the rig above the deck. Only the normal collision path can land it.
  approach:function(){
    var deck=sluicePlatform();
    player.x=player.renderX=deck.x+(deck.w-PLAYER_W)/2;
    player.y=player.renderY=deck.y-PLAYER_H-18;
    player.vx=player.vy=player.thrustSpool=0;player.onGround=false;player.fuel=getMaxFuel();
    player.drillGlideT=0;drilling=null;hitPauseT=0;cam.snap=true;
  },
  supplies:function(water,cash){
    siphon.tank[0]=water;siphon.tank[1]=100;
    if(cash!=null)money=cash;
  },
  seedStack:function(count,id){
    id=id||'topsoil';paydirt.seed=30;paydirt.stored[id]=count;paydirt.discovered[id]=true;paydirt.revision++;
  },
  save:function(){return saveNow('paydirt-smoke');},
  claimAgain:function(){ return paydirtClaim(); },
  worldCounts:function(){
    var bands=PAYDIRT_DEPTHS.length-1;
    var counts=[];for(var band=0;band<bands;band++)counts.push({min:PAYDIRT_DEPTHS[band],max:PAYDIRT_DEPTHS[band+1],dirt:0,stone:0});
    for(var r=SKY_ROWS;r<Math.min(TOTAL_ROWS,SKY_ROWS+PAYDIRT_DEPTHS[bands]);r++)for(var c=0;c<COLS;c++){
      var tile=world[r]&&world[r][c];if(!tile || tile.type!=='dirt'&&tile.type!=='stone')continue;
      var at=0;for(var b=1;b<bands;b++)if(r-SKY_ROWS>=PAYDIRT_DEPTHS[b])at=b;counts[at][tile.type]++;
    }return counts;
  },
  layout:function(){
    var rect=document.getElementById('game-canvas').getBoundingClientRect();
    return {dx:(player.x+PLAYER_W/2-cam.x)*worldScale-viewW/2,
      dy:(player.y+PLAYER_H/2-cam.y)*worldScale-viewH*CAMERA_SURFACE_FRAC,
      normalZoom:worldScale===computeTargetWorldScale() && targetWorldScale===worldScale,
      top:rect.top+(player.y-cam.y)*worldScale,feet:rect.top+(player.y+PLAYER_H-cam.y)*worldScale,
      controls:document.getElementById('gm-sluice-panel').getBoundingClientRect().top,
      buttons:Array.from(document.querySelectorAll('#gm-sluice-panel :is(button,input)')).filter(b=>b.getClientRects().length)
        .map(b=>b.id)};
  }
};
`;
const types = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2',
  '.woff':'font/woff','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.m4a':'audio/mp4','.svg':'image/svg+xml'};
const server = http.createServer((req,res) => {
  const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file = path.resolve(root, '.'+pathname);
  if(!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404);res.end();return;}
  let data=fs.readFileSync(file);
  if(pathname==='/js/sluice.js') {
    const folder=path.join(root,'js/sluice');
    const source=process.env.SOURCE==='1' ? fs.readdirSync(folder).filter(name=>/^\d{3}-.*\.js$/.test(name)).sort()
      .map(name=>fs.readFileSync(path.join(folder,name),'utf8')).join('') : data.toString();
    const end=source.lastIndexOf('})();');
    assert.ok(end>0,'bundle wrapper exists');data=Buffer.from(source.slice(0,end)+probe+source.slice(end));
  }
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(data);
});
function send(method,params={}) {
  return new Promise((resolve,reject)=>{
    const id=++sequence;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},30000);
    pending.set(id,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});
    ws.send(JSON.stringify({id,method,params}));
  });
}
async function ev(expression) {
  const result=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
  if(result.exceptionDetails)throw Error(JSON.stringify(result.exceptionDetails));
  return result.result?.value;
}
async function until(expression,name,timeout=15000) {
  const start=Date.now();
  while(Date.now()-start<timeout) {if(await ev(expression))return;await sleep(100);}
  throw Error(name+' timed out. '+JSON.stringify(await ev('window.__paydirtSmoke ? __paydirtSmoke.state() : {error:window.__bootErr,loading:window.SluiceLoading && SluiceLoading.report()}')));
}
async function check(name,expression) {assert.ok(await ev(expression),name);checks++;console.log('PASS '+name);}
const state = () => ev('__paydirtSmoke.state()');
const waitFor = (name,condition,timeout) => until(`(s=>{if(s.washError)throw Error(String(s.washError));return ${condition};})(__paydirtSmoke.state())`,name,timeout);
const expect = (name,condition) => check(name,`(s=>${condition})(__paydirtSmoke.state())`);
function passed(name){checks++;console.log('PASS '+name);}
async function frozen(name) {
  const motion=await ev('__paydirtSmoke.motion()');
  await sleep(350);
  assert.equal(await ev('__paydirtSmoke.motion()'),motion,name);
  passed(name);
  return motion;
}
async function resumed(motion) {
  await until(`__paydirtSmoke.motion()!==${JSON.stringify(motion)}`,'world and sluice resume');
}
async function land() {
  await ev('__paydirtSmoke.approach()');
  await waitFor('landing on deck','s.ground && s.onDeck');
  await until('document.getElementById("gm-sluice-panel")?.getClientRects().length','live controls');
  await check('platform gauges replace the field readings',
    '!document.querySelector("#hc-supplies").getClientRects().length && !document.querySelector("#hc-wash").getClientRects().length');
  await expect('landing keeps the mine active','!s.open && !s.paused && s.active && !document.getElementById("game-canvas").inert');
}
async function nativeReady() {
  await waitFor('native water and material shaders ready','s.nativeReady && s.nativeSeconds>0',bootTimeout);
  await expect('independent solver matches demo timing, gravity, contacts, feed, density and drag',
    '__paydirtSmoke.matchesDemo() && s.reserve>0 && s.circuit===s.reserve');
}
async function circulating(trays,previous=0) {
  await waitFor(`water reaches all ${trays} runs and returns from the sump`,
    `s.hits.length>=${trays} && s.hits.slice(0,${trays}).every(n=>n>0) && s.returned>${previous}`,flowTimeout);
  await expect(`all water accounted for with ${trays} trays`,'s.nativeReady && s.circuit===s.reserve && s.water>0');
  const s=await state();
  console.log('Observed return', {trays,nativeSeconds:s.nativeSeconds,peakWater:s.hits,returned:s.returned});
}
async function fed() {
  await waitFor('all sediment released',
    's.model.pending?.status==="washing" && !s.used && !s.stored && !s.feeding && s.feedCount>0 && s.fed===s.feedCount',flowTimeout);
}
async function cleanOut(press,device,partial=false) {
  if(partial) {
    await waitFor('partial cleanout available','s.canClean && !s.feeding && s.fed===s.feedCount && s.used+s.stored>0');
  }else{
    await fed();
    await waitFor('manual cleanout available','s.enabled && /clean out/i.test(s.action)');
  }
  const before=await state();
  if(device==='desktop')await check('placer gold is present in the native gold phase','__paydirtSmoke.nativeGold()');
  await press();
  await waitFor('cleanout takes a native mineral snapshot','s.cleaning && !s.enabled && s.model.pending?.status==="washing"',flowTimeout);
  const tipped=await ev('__paydirtSmoke.watchClean()');
  const started=await state();
  assert.ok(tipped.count+started.sand<=before.sand,'transferred grains leave the native particle list exactly once');
  await expect('the cleanout keeps the full water charge and holds payment',
    `s.money===${before.money} && s.circuit===s.reserve && !__paydirtSmoke.claimAgain()`);
  if(device==='desktop') {
    await key('p','KeyP');
    await expect('repeated P cannot interrupt, restart or collect a tipping mat',
      `s.cleaning?.same && s.cleaning.time>=${started.cleaning.time} && s.cleaning.count===${tipped.count} &&
       s.model.pending?.status==="washing" && !s.enabled && s.money===${before.money}`);
  }
  // A screenshot can outlast the turn. Follow the same turn captured by
  // watchClean even after the machine releases it for collection.
  await until('__paydirtSmoke.clean.time>=1.55','mats roll over');
  await shot('sluice-'+device+'-rotation');
  await until('__paydirtSmoke.clean.time>=2.34','concentrate falls');
  await shot('sluice-'+device+'-fall');
  await waitFor('cleanout finishes before opening collection','s.model.pending?.status==="ready" && s.enabled && /collect/i.test(s.action)',flowTimeout);
  const after=await state(),{motion,landed,inPan}=await ev('__paydirtSmoke.cleanResult()');
  assert.deepEqual([after.model.held,after.model.stored],[before.model.held,before.model.stored],
    'cleanout does not consume any unpoured scoops');
  assert.equal(landed,tipped.count,'all grains lifted, including quartz, land in the pan');
  assert.equal(inPan,tipped.count,'each transferred grain actually finishes its fall');
  assert.ok(motion.finite,'finite grain positions throughout cleanout');
  if(tipped.count)assert.ok(motion.moved>0 && motion.falling>0,'grains move through free fall');
  const lots=p=>[p,...(p.more||[])];
  let gold=0;
  for(const [i,lot] of lots(after.model.pending).entries()){
    const old=lots(before.model.pending)[i],kept=tipped.retained[i];
    assert.deepEqual(lot.pan,old.pan.map((n,j)=>n+kept[j]),lot.typeId+' credits the actual grains on the mats');
    assert.deepEqual(lot.load,lot.pan.map((n,j)=>n+(lot.missed?.[j]||0)),lot.typeId+' accounts for every mineral');
    gold+=kept[0];
  }
  if(device==='desktop')assert.ok(gold>0,'mixed sample carries real placer gold into the pan');
  console.log('Observed cleanout',{device,original:before.sand,transferred:tipped.count,falling:motion.falling,landed,gold,remaining:after.sand});
  passed('tipped grains, gold and misses match the native snapshot');
  await expect('cleanout quotes the pan and keeps the water setting without paying',
    `s.money===${before.money} && s.circuit===s.reserve && s.model.running && s.model.valve===${before.model.valve}`);
}
async function key(key,code=key) {
  await send('Input.dispatchKeyEvent',{type:'keyDown',key,code});await sleep(70);
  await send('Input.dispatchKeyEvent',{type:'keyUp',key,code});await sleep(70);
}
async function controlPoint(selector) {
  return ev(`(()=>{
    const e=document.querySelector(${JSON.stringify(selector)});
    e.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'});
    const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
    if(!e.contains(document.elementFromPoint(x,y)))throw Error('Unreachable '+e.id);
    return {x,y};
  })()`);
}
async function click(selector,touch=false) {
  const p=await controlPoint(selector);
  if(touch) {
    await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[p]});
    await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
    await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  }
  await sleep(90);
}
const holdP=on=>send('Input.dispatchKeyEvent',{type:on?'keyDown':'keyUp',key:'p',code:'KeyP'});
async function holdTouch(on,selector='#gm-sluice-action') {
  const touchPoints=on?[await controlPoint(selector)]:[];
  await send('Input.dispatchTouchEvent',{type:on?'touchStart':'touchEnd',touchPoints});
}
async function transfer(hold,device) {
  const before=await state(),total=before.model.water+before.tank[0];
  await until('document.querySelector("#gm-sluice-transfer:enabled")?.getClientRects().length','transfer control');
  await hold(true);
  try {
    await waitFor('water leaves the rig',`s.model.water>${before.model.water}`);
  } finally {await hold(false);}
  const partial=await state();
  assert.ok(partial.model.water>before.model.water && partial.model.water<3000,'water transfers progressively');
  assert.equal(partial.tank[0]+partial.model.water,total,'rig loss matches tank gain');
  await waitFor('time passes after transfer release',`s.played>${partial.played+.35}`);
  await expect(device+' shows both tank levels and the next dirt source',
    `+document.getElementById("gm-sluice-miner").getAttribute("aria-valuenow")===s.tank[0]/100 &&
     +document.getElementById("gm-sluice-tank").getAttribute("aria-valuenow")===s.model.water/100 &&
     +document.getElementById("gm-sluice-dirt").getAttribute("aria-valuenow")===(s.used||s.stored) &&
     document.getElementById("gm-sluice-action").disabled && document.getElementById("gm-sluice-run").disabled`);
  await expect(device+' release leaves both tanks alone and the pump off',
    `s.tank[0]===${partial.tank[0]} && s.model.water===${partial.model.water} && !s.water && s.model.running===false`);
  await hold(true);
  try {
    await waitFor('tank reaches its 30 L capacity','s.model.water===3000');
    const full=await state();
    await waitFor('hold beyond filling',`s.played>${full.played+.35}`);
    await expect(device+' transfer stops at 30 L without starting the pump or feeding',
      `s.model.water===3000 && s.tank[0]===${total-3000} && s.tank[1]===100 && s.model.running===false &&
       !s.water && !s.returned && !s.feeding && !s.hatch && !s.model.pending && s.used+s.stored===${before.used+before.stored}`);
  } finally {await hold(false);}
}
async function dragValve(touch=false,target=50) {
  await until('document.querySelector("#gm-sluice-valve:enabled")?.getClientRects().length','live water valve');
  const rect=await ev(`(()=>{
    const v=document.getElementById('gm-sluice-valve');
    if(v.type!=='range'||Number(v.min)!==0||Number(v.max)!==150||Number(v.step)!==1||v.disabled)
      throw Error('Expected an enabled valve from 0 to 150 in single steps');
    v.scrollIntoView({behavior:'instant',block:'nearest',inline:'nearest'});
    const r=v.getBoundingClientRect(),track=v.parentElement.querySelector('.gm-flow-track').getBoundingClientRect();
    window.__valveDrag=[];
    v.addEventListener('pointermove',e=>{if(e.isTrusted&&e.buttons)__valveDrag.push(v.valueAsNumber);});
    return {x:track.x,y:r.y+r.height/2,w:track.width};
  })()`);
  async function point(kind,f) {
    const p={x:rect.x+f*rect.w,y:rect.y};
    if(touch)await send('Input.dispatchTouchEvent',{type:'touch'+kind,touchPoints:kind==='End'?[]:[p]});
    else await send('Input.dispatchMouseEvent',{type:{Start:'mousePressed',Move:'mouseMoved',End:'mouseReleased'}[kind],
      button:'left',buttons:kind==='End'?0:1,clickCount:kind==='Move'?0:1,...p});
    await sleep(45);
  }
  await point('Start',.81);
  try {
    for(const x of [.7,.6,.51,.44,.38,target/150])await point('Move',x);
  } finally {await point('End',target/150);}
  const values=await ev('__valveDrag');
  assert.ok(new Set(values).size>=3 && values.some(n=>n%25!==0), 'continuous valve drag '+JSON.stringify(values));
  await expect('trusted '+(touch?'touch':'mouse')+' drag changes valve between the old presets',
    `s.model.valve===document.getElementById("gm-sluice-valve").valueAsNumber && Math.abs(s.model.valve-${target})<=3 && !s.feeding`);
  // One physical pixel can span several percentage points.
  const diff=target-(await state()).model.valve;
  if(diff){
    await ev('document.getElementById("gm-sluice-valve").focus()');
    for(let i=0;i<Math.abs(diff);i++) {
      const code=diff>0?'ArrowRight':'ArrowLeft';
      for(const type of ['keyDown','keyUp'])await send('Input.dispatchKeyEvent',
        {type,key:code,code,windowsVirtualKeyCode:diff>0?39:37});
    }
    await ev('document.getElementById("gm-sluice-valve").blur()');
  }
  await expect('setting the valve keeps all scoops on board',`s.model.valve===${target} && !s.model.pending && !s.feeding`);
}
async function runWater(start,touch=false) {
  const before=await state(),valve=before.model.valve;
  assert.ok(valve>0 && valve!==50,'a non-default valve setting is selected');
  await expect('setting flow on a full tank does not start water',
    's.model.running===false && !s.water && !s.returned && !s.model.pending');
  const button=label=>until(`document.querySelector("#gm-sluice-run:enabled")?.getClientRects().length &&
    /${label} water/i.test(document.querySelector("#gm-sluice-run").textContent)`,label+' water',bootTimeout);
  await button('Start');
  await start();
  await nativeReady();
  await waitFor('inlet sends water onto the rack','s.model.running && s.water>0 && s.rate>0',flowTimeout);
  await button('Stop');
  await click('#gm-sluice-run',touch);
  await waitFor('inlet closes','s.model.running===false && s.rate===0');
  const off=await state();
  // Water already in the trays can return to the sump. Only new inlet
  // parcels increase the sum of water in flight and cumulative returns.
  await waitFor('time passes with inlet shut',`s.played>${off.played+.4}`);
  await expect('stopping water halts new parcels and retains the valve setting',
    `s.water+s.returned===${off.water+off.returned} && s.circuit===s.reserve &&
     s.model.water===3000 && s.model.valve===${valve} && !s.model.running && !s.feeding && !s.model.pending`);
  await button('Start');
  await start();
  await waitFor('water restarts at the preset flow without feeding',
    `s.model.running && s.model.valve===${valve} && s.rate>0 && s.water+s.returned>${off.water+off.returned} &&
     !s.feeding && !s.model.pending && s.used+s.stored===${before.used+before.stored}`,flowTimeout);
}
async function pouring(hold,fn) {
  await waitFor('hold-to-dump is available','s.enabled && /hold to dump/i.test(s.action)');
  const before=await state();
  await hold(true);
  try {
    await waitFor('held control opens the hatch and meters fresh scoops',
      `s.feeding && s.hatch>0 && s.hatch<=1 && /dumping/i.test(s.action) &&
       s.reserved>=${before.reserved+3} && s.used+s.stored>0 && s.fed>0 && s.sand>0`,flowTimeout);
    if(fn)await fn(before);
  } finally {await hold(false);}
}
async function stopped(name,total) {
  await waitFor(name+' releases the feed','!s.feeding');
  const stopped=await state();
  assert.ok(stopped.used+stopped.stored>0 && stopped.reserved>0);
  assert.equal(stopped.used+stopped.stored+stopped.reserved,total,'each scoop is either charged or still available');
  await waitFor('closed hatch after '+name,'s.hatch<=.01 && s.canClean && /hold to dump/i.test(s.action)');
  await sleep(420);
  const later=await state();
  assert.deepEqual([later.used,later.stored,later.reserved,later.feedCount,later.fed,later.feeding],
    [stopped.used,stopped.stored,stopped.reserved,stopped.feedCount,stopped.fed,false],name+' cannot continue dispensing');
  assert.ok(later.nativeSeconds>stopped.nativeSeconds && later.circuit===later.reserve);
  passed(name+' stops the dump, leaving both running water and the unused scoops intact');
  return later;
}
async function dumpAll(hold) {
  await pouring(hold,async before=>{
    await waitFor('held control empties remaining stock','!s.used && !s.stored && s.fed===s.feedCount',flowTimeout);
    await expect('emptying the bin cannot also start cleanout',
      `s.reserved===${before.reserved+before.used+before.stored} && !s.cleaning && s.model.pending?.status==="washing"`);
  });
  await fed();
}
async function size(width,height,mobile=false) {
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
  await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});await sleep(150);
}
async function phone() {
  await send('Emulation.setUserAgentOverride',{userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'});
  await size(844,390,true);
}
async function shot(name) {
  const result=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(path.join(dump,name+'.png'),Buffer.from(result.data,'base64'));
}
async function boot() {
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/grand-motherload.html${diagnostic?'?cpuwater=1&cpufire=1':''}`});
  await send('Page.bringToFront');
  await until('!!window.__paydirtSmoke','game script',bootTimeout);
  await ev('document.getElementById("game-canvas").scrollIntoView({block:"center"})');
  await until('__paydirtSmoke.state().intro === "done"','production loading',bootTimeout);
  await ev('document.fonts.ready');await sleep(200);
  if(await ev('__paydirtSmoke.state().paused'))await click('#gm-resume-btn');
  await until('__paydirtSmoke.state().active && !__paydirtSmoke.state().paused','active game');
  await ev('__paydirtSmoke.breeze()');
}
async function controlsReachable() {
  return ev(`(()=>{
    const controls=[...document.querySelectorAll('#gm-sluice-panel :is(button,input)')].filter(e=>e.getClientRects().length);
    const failures=[];
    if(!controls.some(e=>e.id==='gm-sluice-action'))failures.push('Main action missing');
    for(const e of controls){const r=e.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      if(r.width<44||r.height<44||r.x<0||r.right>innerWidth+1||r.y<0||r.bottom>innerHeight+1||!(e===hit||e.contains(hit))) failures.push({text:e.textContent,w:r.width,h:r.height,x:r.x,y:r.y,hit:hit&&hit.id});}
    return failures;
  })()`);
}
async function padChecks() {
  await ev(`__paydirtSmoke.openMill();__paydirtSmoke.supplies(3800);__paydirtSmoke.seedStack(80);
    window.__mockSluicePad={connected:true,mapping:'standard',id:'Sluice test standard pad',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({pressed:false,value:0}))};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.__mockSluicePad]});`);
  await land();
  await until('window.__gamepad && __gamepad.connected','mock pad connected through production poll');
  async function down(index,on){await ev(`__mockSluicePad.buttons[${index}]={pressed:${on},value:${on?1:0}}`);await sleep(180);}
  async function press(index){await down(index,true);await down(index,false);}
  const hold=on=>down(10,on);
  await transfer(hold,'left stick');
  await ev('__mockSluicePad.axes[2]=.65');
  try {
    await waitFor('right stick sets flow before pumping','s.model.valve>55');
  } finally {await ev('__mockSluicePad.axes[2]=0');}
  await runWater(()=>press(10));
  await pouring(hold);
  await stopped('stick release',80);
  await dumpAll(hold);
  await expect('second stick hold finishes the original load','!s.open && s.model.pending?.status==="washing" && s.model.rollCounts.topsoil===80');
  await circulating(3);
  await cleanOut(()=>press(10),'gamepad');
  const before=await state();
  await press(10);
  await expect('pad collects the pan',`!s.model.pending && s.money===${before.money+before.model.pending.value}`);
  await shot('sluice-gamepad-collection');
}
async function layouts(mobile,reference) {
  assert.equal((await state()).mobile,mobile,'device mode selected before loading');
  const geometry=[];
  for(const [width,height] of [[568,320],[844,390]]) {
    const label=`${mobile?'phone':'desktop'}-${width}x${height}`;
    await size(width,height,mobile);
    await ev('document.getElementById("game-canvas").scrollIntoView({block:"center"})');
    await until('((v)=>v.normalZoom && Math.abs(v.dx)<1 && Math.abs(v.dy)<1)(__paydirtSmoke.layout())',
      'normal rig framing after resize on '+label);
    await shot('sluice-'+label);
    assert.deepEqual(await controlsReachable(),[],`reachable 44px controls ${label}`);
    const layout=await ev('__paydirtSmoke.layout()');
    assert.ok(layout.top>=0 && layout.feet<layout.controls,JSON.stringify(layout));
    geometry.push(layout.buttons);
    passed('controls clear the miner at normal zoom on '+label);
  }
  if(reference)assert.deepEqual(geometry,reference,'desktop and mobile present the same set of controls');
  return geometry;
}
async function layoutChecks() {
  await ev('__paydirtSmoke.openMill();__paydirtSmoke.supplies(3000,2000);__paydirtSmoke.seedStack(120,"froststone")');
  await until('document.querySelector("#hc-miner").getAttribute("aria-valuenow")==="31"','filled miner');
  await size(568,320,true);
  await check('short landscape keeps four bars and an accessible sluice button',
    `[...document.querySelectorAll('#hc-meters i')].filter(i=>i.offsetWidth>20 && i.offsetHeight>4).length===4 &&
     document.querySelector('#hc-wash').offsetHeight>=44 && document.querySelector('#hc-dirt b').textContent==='0/36'`);
  await size(844,390,true);
  await land();
  await transfer(on=>holdTouch(on,'#gm-sluice-transfer'),'finger');
  await dragValve(true,70);
  await runWater(()=>click('#gm-sluice-run',true),true);
  await dragValve(true);
  await circulating(3);
  await pouring(holdTouch,()=>check('touch feeds native sand into the circulating water','__paydirtSmoke.particles()'));
  const partial=await stopped('finger release',120);
  await layouts(true);
  await cleanOut(()=>click('#gm-sluice-clean',true),'phone-partial',true);
  await click('#gm-sluice-action',true);
  await expect('partial cleanout preserves unpoured stock and reserves only the released scoops',
    `!s.model.pending && s.model.rollCounts.froststone===${partial.reserved} &&
     s.stored>=${partial.stored} && s.stored+s.model.washed.froststone===120`);
  await dumpAll(holdTouch);
  await expect('fresh touch finishes all remaining scoops without rerolling tailings','s.model.rollCounts.froststone===120');
  await cleanOut(()=>click('#gm-sluice-action',true),'phone');
  await click('#gm-sluice-action',true);
  await expect('touch collects the pan after cleanout','!s.model.pending && s.circuit===s.reserve');
  await shot('sluice-phone-collection');
}
try {
  console.log(diagnostic?'CPU DIAGNOSTIC: explicit CPU comparison, not production GPU validation.':'PRODUCTION: ordinary non-dev WebGPU boot.');
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  const chromePath=process.platform==='darwin'?path.join(os.homedir(),'.local/bin/agent-chrome-for-testing'):
    process.env.CHROME || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':'chromium');
  browser=spawn(chromePath,['--headless=new','--enable-unsafe-webgpu',
    '--use-angle='+(process.platform==='win32'?'d3d11':process.platform==='darwin'?'metal':'vulkan'),
    '--no-first-run','--disable-gpu-sandbox',`--user-data-dir=${profile}`,'--remote-debugging-port=0','about:blank'],
    {stdio:'ignore',windowsHide:true});
  let target;
  // Connect only to the browser launched with this run's disposable profile.
  for(let i=0;i<100;i++){
    try{
      const debugPort=parseInt(fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8'),10);
      target=(await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t=>t.type==='page');
      if(target)break;
    }catch{}
    await sleep(100);
  }
  assert.ok(target,'disposable Chrome started');
  ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise(resolve=>{ws.onopen=resolve;});
  ws.onmessage=event=>{
    const message=JSON.parse(event.data);
    if(message.id){const item=pending.get(message.id);pending.delete(message.id);if(item)message.error?item.reject(Error(JSON.stringify(message.error))):item.resolve(message.result);}
    if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails);
    if(message.method==='Runtime.consoleAPICalled' && message.params.type==='error')errors.push(message.params.args);
  };
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
  await send('Network.setBlockedURLs',{urls:['*googletagmanager.com*','*google-analytics.com*']});
  if(process.env.LAYOUT_ONLY==='1')await phone();
  else await size(1280,800);
  await boot();
  if(process.env.LAYOUT_ONLY==='1') {
    await layoutChecks();
  } else if(process.env.PAD_ONLY==='1') {
    await padChecks();
  } else {
  await check('fresh ordinary game has empty bulk inventory','!__paydirtSmoke.state().dev && __paydirtSmoke.state().used===0 && __paydirtSmoke.state().stored===0');
  await check('starter rig has no locked instruments on the rail','document.querySelector("#hc-supplies").hidden && document.querySelector("#hc-wash").hidden');
  console.log('World material counts '+JSON.stringify(await ev('__paydirtSmoke.worldCounts()')));
  if(!diagnostic)await check('production water GPU is active','__paydirtSmoke.state().waterGPU');
  await key('p','KeyP');
  await check('the closed mill cannot be opened by key','!__paydirtSmoke.state().open && !__paydirtSmoke.state().mill');
  await ev('__paydirtSmoke.drillFixture("dirt",false)');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
  await until('__paydirtSmoke.cellCleared()','drilling before the mill opens');
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown'});
  const closedBlast=await ev('__paydirtSmoke.blastFixture()');
  assert.equal(closedBlast.cleared,9);
  await check('dig and blast produce no bulk or discoveries before trading','__paydirtSmoke.state().used===0 && Object.keys(__paydirtSmoke.state().model.discovered).length===0');
  const oreValue=await ev('__paydirtSmoke.saleFixture()');
  // Enter remains a store key while the E key can also fend off a roach.
  await until('document.getElementById("hc-rig")?.getClientRects().length','arrive at the store');
  await key('Enter');await until('!!document.querySelector("[data-hc=store-sell]:enabled")','store purchase offer');
  await check('the store quote keeps ore in the hold','!__paydirtSmoke.state().mill && __paydirtSmoke.state().cargo===1');
  await click('[data-hc=store-sell]');
  await check('confirming a sale at the store opens the mill',`__paydirtSmoke.state().mill && __paydirtSmoke.state().money===${oreValue} && __paydirtSmoke.state().cargo===0`);
  await key('Escape','Escape');
  await ev('__paydirtSmoke.drillFixture("dirt",false)');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
  await until('__paydirtSmoke.cellCleared()','real drill clears dirt');
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown'});
  await check('actual drilling collects dirt outside ore cargo','__paydirtSmoke.state().used>=1 && __paydirtSmoke.state().model.held.topsoil>=1 && __paydirtSmoke.state().cargo===0');
  const blast=await ev('__paydirtSmoke.blastFixture()');
  assert.equal(blast.cleared,9);assert.equal(blast.after-blast.before,9);passed('real blast collects each cleared stone tile once');
  await ev('__paydirtSmoke.drillFixture("stone",true)');
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowDown',code:'ArrowDown'});
  await until('__paydirtSmoke.cellCleared()','full bulk bin still drills stone');
  await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowDown',code:'ArrowDown'});
  await check('full bin discards excess without blocking digging','__paydirtSmoke.state().used===__paydirtSmoke.state().capacity && __paydirtSmoke.state().cargo===0');
  await ev('__paydirtSmoke.dock()');
  await until('__paydirtSmoke.state().fuel===__paydirtSmoke.state().maxFuel','free fuel on the pad');
  await check('pump leaves dirt and hull alone','__paydirtSmoke.state().used===__paydirtSmoke.state().capacity && !__paydirtSmoke.state().stored && __paydirtSmoke.state().hull===51');
  await ev('__paydirtSmoke.supplies(3400);__paydirtSmoke.seedStack(44);__paydirtSmoke.seedStack(20,"froststone")');
  await key('p','KeyP');
  await expect('the fuel pad cannot unload or fill the sluice','!s.open && !s.onDeck && !s.model.pending && s.model.water===0 && s.used===36 && s.stored===64 && s.tank[0]===3400');
  await until('document.querySelector("#hc-miner").getAttribute("aria-valuenow")==="35"','mixed tank reading');
  await check('dirt excludes storage and uses its own full warning',
    `document.querySelector('#hc-dirt.full b')?.textContent==='36/36' &&
     document.querySelector('#hc-dbar').style.width==='100%' && !document.querySelector('#hc-cargo.lit')`);
  await check('the miner separates water and oil, with a mark for the 30 L sluice',
    `document.querySelector('#hc-chambers u').style.width==='21.25%' &&
     document.querySelector('#hc-chambers u:nth-child(2)').style.width==='0.625%' &&
     document.querySelector('#hc-waterMark:not([hidden])')?.style.left==='18.75%' &&
     document.querySelector('#hc-water').textContent==='0/30 L'`);
  await land();
  await expect('the three trays start dry with the pump off',
    's.model.trays===3 && s.water===0 && s.model.running===false && !s.model.pending && !s.open');
  await shot('sluice-desktop-dry');
  await ev('__paydirtSmoke.supplies(0)');
  await key('p','KeyP');
  await expect('non-water chambers cannot prime the circuit','s.model.water===0 && !s.model.pending && s.tank[1]===100 && s.used+s.stored===100');
  await ev('__paydirtSmoke.supplies(1200)');
  await holdP(true);
  try {
    await waitFor('all 12 L leave the rig','s.tank[0]===0');
  } finally {await holdP(false);}
  await expect('a partial fill stays in the tank and does not start the wash','s.tank[0]===0 && s.model.water===1200 && !s.water && !s.model.pending');
  await ev('__paydirtSmoke.supplies(2200)');
  await transfer(holdP,'P');
  await dragValve(false,70);
  await shot('sluice-desktop-charged');
  await runWater(()=>key('p','KeyP'));
  await dragValve();
  await circulating(3);
  const flowing=await state();
  await waitFor('the pump recirculates water without more supplies',`s.returned>${flowing.returned} && s.water>0 && s.tank[0]===400`,flowTimeout);
  await expect('the circulating parcel count stays constant through the return',`s.model.water===3000 && s.circuit===${flowing.circuit}`);
  await shot('sluice-desktop-circulating');
  await pouring(holdP,()=>check('native water and sand have finite positions and velocities','__paydirtSmoke.particles()'));
  const start=await stopped('first P release',100);
  const lots=p=>[p,...(p.more||[])];
  const loads=p=>lots(p).map(lot=>[lot.typeId,lot.count,lot.load]);
  await pouring(holdP,async()=>{
    await expect('a pending wash cannot be claimed during feed','!__paydirtSmoke.claimAgain() && s.model.pending?.status==="washing"');
    await ev('window.dispatchEvent(new Event("blur"))');
    await expect('focus loss stops the scheduler and drops the active P hold','!s.active && !s.feeding');
    const inactive=await frozen('focus loss freezes water, sand and world');
    await ev('window.dispatchEvent(new Event("focus"))');
    await resumed(inactive);
    await expect('focus alone never reopens the hopper','!s.feeding');
  });
  const second=await stopped('second burst and focus loss',100);
  assert.ok(second.reserved>start.reserved,'the second burst continued the partial wash');
  await pouring(holdP,async()=>{
    await key('Escape');
    await waitFor('pause clears the held hopper control','s.paused && !s.feeding');
    await frozen('manual pause stops dispensing with P held');
  });
  await click('#gm-resume-btn');
  await waitFor('resume requires a fresh input','s.active && !s.paused && !s.feeding');
  const partial=await stopped('manual pause',100);
  assert.ok(partial.used>0 && partial.stored>0,'save fixture still has both held and stored scoops');
  await shot('sluice-desktop-washing');
  // Leave during a real dump. No station, modal or alternate scene owns
  // steering, and the particle loop keeps running when the deck is behind us.
  await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowUp',code:'ArrowUp'});
  try {
    await waitFor('thrust lifts the rig during the wash',`!s.onDeck && !s.ground && s.y<${start.y-6} && s.model.pending?.status==="washing"`);
  } finally {
    await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowUp',code:'ArrowUp'});
  }
  await expect('the world clock advances while the sluice runs',`!s.open && s.played>${start.played}`);
  const returnedAtDock=await ev('__paydirtSmoke.dock();__paydirtSmoke.state().returned');
  await waitFor('the sluice keeps flowing while the rig is away',`s.returned>${returnedAtDock} && !s.onDeck`,flowTimeout);
  await waitFor('the rail follows the running sluice and the remaining load',
    `document.querySelector('#hc-washLabel').textContent==='Washing' &&
     document.querySelector('#hc-waterMark').hidden && parseFloat(document.querySelector('#hc-wbar').style.width)>0 &&
     document.querySelector('#hc-miner b').textContent==='5/160 L' &&
     +document.querySelector('#hc-dirt').getAttribute('aria-valuenow')===s.used`);
  const inFlight=await state();
  assert.equal(inFlight.model.pending.status,'washing');
  assert.equal(inFlight.reserved,partial.reserved,'no auto-feed while away');
  assert.ok(await ev('__paydirtSmoke.save()'),'save mid-wash');
  await boot();
  const resumedBatch=await state();
  assert.deepEqual(loads(resumedBatch.model.pending),loads(inFlight.model.pending),'every reserved mineral survives an in-flight save');
  const nonzero=map=>Object.fromEntries(Object.entries(map).filter(([,n])=>n));
  for(const field of ['rollCounts','held','stored']){
    assert.deepEqual(nonzero(resumedBatch.model[field]),nonzero(inFlight.model[field]),field+' survives partial reload');
  }
  assert.equal(resumedBatch.model.valve,50);
  assert.equal(resumedBatch.model.running,true,'the running pump survives an in-flight save');
  assert.equal(resumedBatch.feeding,false,'an old hold cannot resume on reload');
  const afterReload=lots(resumedBatch.model.pending);
  for(const [i,lot] of lots(inFlight.model.pending).entries()) {
    const after=afterReload[i];
    assert.ok(lot.pan.every((n,j)=>after.pan[j]>=n),lot.typeId+' already caught stays caught');
  }
  passed('in-flight reload preserves held, stored and released material without rerolling');
  await ev('__paydirtSmoke.dock()');
  await nativeReady();
  await circulating(3);
  await key('p','KeyP');
  await expect('off-deck input cannot dispense or clean out',
    `s.model.pending?.status==="washing" && !s.onDeck && !s.cleaning && !s.feeding && s.reserved===${partial.reserved}`);
  await land();
  await dumpAll(holdP);
  await expect('repeated holds empty both stocks and reserve each mineral once',
    '!s.used && !s.stored && s.reserved===100 && s.model.rollCounts.topsoil===80 && s.model.rollCounts.froststone===20');
  const locked=loads((await state()).model.pending);
  assert.equal(locked.find(row=>row[0]==='topsoil')[2][4],1,'one seeded Sunwheel nugget in the topsoil');
  for(const [id,,load] of loads(inFlight.model.pending)) {
    const current=locked.find(row=>row[0]===id);
    assert.ok(current&&load.every((n,i)=>current[2][i]>=n),id+' already released minerals survive subsequent holds');
  }
  await waitFor('a mineral reaches a mat in the mixed load','s.catches>0',flowTimeout);
  await shot('sluice-desktop-mats');
  await cleanOut(()=>key('p','KeyP'),'desktop');
  const pan=await state();
  assert.deepEqual(loads(pan.model.pending),locked,'mineral identities survive the wash');
  assert.ok(pan.model.pending.value>0,'physical traps caught some of the mixed load');
  assert.equal(pan.money,start.money,'the sluice cannot credit cash before collection');
  await ev('__paydirtSmoke.dock()');
  await key('p','KeyP');
  await expect('collection requires a return to the deck','!!s.model.pending && !s.onDeck');
  await land();
  await shot('sluice-desktop-pan');
  assert.ok(await ev('__paydirtSmoke.save()'),'save succeeds');
  await boot();
  await land();
  await nativeReady();
  const restored=await state();
  assert.equal(restored.model.pending?.status,'ready');
  assert.deepEqual(loads(restored.model.pending),locked);
  assert.deepEqual(restored.model.pending.results,pan.model.pending.results);
  assert.equal(restored.model.pending.value,pan.model.pending.value);
  assert.equal(restored.model.water,3000);
  assert.equal(restored.model.running,true,'the pump stays on through cleanout and reload');
  passed('reload retains the charged loop, mixed pan and quote');
  await click('#gm-sluice-finds');
  await expect('Finds lists the recovered materials in the field','!s.open && !s.paused && !document.getElementById("gm-sluice-log").hidden && s.model.pending.results.every(r=>document.getElementById("gm-sluice-log").textContent.includes(r.label))');
  await key('Escape');
  await expect('closing Finds keeps the world running','!s.paused && document.getElementById("gm-sluice-log").hidden');
  await click('#gm-sluice-action');
  const claimed=await state();
  assert.equal(claimed.model.pending,null);
  assert.equal(claimed.money,pan.money+pan.model.pending.value);
  for(const lot of lots(pan.model.pending)) {
    const id=lot.typeId,tail=claimed.model.tailings[id]||[0,0,0,0,0];
    assert.equal(claimed.model.washed[id]+claimed.model.stored[id],lot.count,id+' conserves every scoop');
    assert.deepEqual(tail,lot.load.map((n,i)=>n-lot.pan[i]),id+' preserves exact missed minerals');
  }
  assert.equal((claimed.model.finds['topsoil-exceptional']?.count||0)+(claimed.model.tailings.topsoil?.[4]||0),1);
  passed('collect pays once and retains every mineral in the pan or tailings');
  if(claimed.model.finds['topsoil-exceptional']) {
    await click('#gm-sluice-finds');
    await check('retained Sunwheel nugget is named in Finds','document.getElementById("gm-sluice-log").textContent.includes("Sunwheel nugget")');
    await click('#gm-sluice-finds');
  }
  await check('repeat collection cannot pay twice',`!__paydirtSmoke.claimAgain() && __paydirtSmoke.state().money===${claimed.money}`);
  await shot('sluice-desktop-collection');
  await ev('__paydirtSmoke.supplies(400,2000)');
  for(const [trays,balance] of [[4,1550],[5,350]]) {
    await until('document.getElementById("gm-sluice-add")?.getClientRects().length && !document.getElementById("gm-sluice-add").disabled','upgrade available');
    const beforeUpgrade=await state();
    await click('#gm-sluice-add');
    await expect(`tray ${trays} costs the quoted price`,`s.model.trays===${trays} && s.money===${balance} && s.model.water===3000 && s.tank[0]===400`);
    await circulating(trays,beforeUpgrade.returned);
  }
  await shot('sluice-desktop-five-trays');
  const desktop=await layouts(false);
  await phone();await boot();await land();
  await expect('mobile reload keeps all five trays and the water','s.mobile && s.model.trays===5 && s.model.water===3000 && s.money===350');
  await nativeReady();
  await layouts(true,desktop);
  await ev('__paydirtSmoke.seedStack(120,"crystal-grit")');
  await until('!document.getElementById("gm-sluice-action").disabled','touch action enabled');
  await pouring(holdTouch,async()=>{
    await waitFor('touch starts a real wash','s.model.pending?.status==="washing" && s.water>0 && s.sand>0');
    await size(390,844,true);
    await expect('portrait gate covers the field and stops the held feed',
      's.portrait && !s.feeding && !document.getElementById("gm-rotate-screen").hidden');
  });
  const portrait=await frozen('portrait freezes the world, water and sand');
  await shot('sluice-portrait-gate');
  await size(844,390,true);await resumed(portrait);
  await stopped('rotation with touch held',120+claimed.stored);
  await ev('document.querySelector(".game-wrapper").scrollIntoView({behavior:"instant",block:"center"})');
  await click('#gm-pause-btn',true);
  await waitFor('manual pause by touch','s.paused');
  const paused=await frozen('manual pause freezes processing');
  await size(390,844,true);await size(844,390,true);
  await expect('rotation preserves deliberate manual pause','s.paused');
  assert.equal(await ev('__paydirtSmoke.motion()'),paused);
  }
  assert.deepEqual(errors,[],'no runtime or console errors');
  console.log(`PASS ${checks} sluice checks. Screenshots: ${dump}`);
} catch(error) {
  if(ws)try{await shot('failure');fs.writeFileSync(path.join(dump,'failure.json'),JSON.stringify({error:String(error),errors,state:await ev('window.__paydirtSmoke && __paydirtSmoke.state()')},null,2));}catch{}
  throw error;
} finally {
  if(ws)ws.close();
  if(browser){browser.kill();await new Promise(resolve=>{if(browser.exitCode!==null)resolve();else{browser.once('exit',resolve);setTimeout(resolve,2000);}});}
  server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  // This exact temporary directory was allocated above; no workspace paths are
  // enumerated or passed to another shell for cleanup.
  const resolvedProfile=fs.realpathSync(profile),resolvedTemp=fs.realpathSync(os.tmpdir());
  assert.equal(path.dirname(resolvedProfile),resolvedTemp,'cleanup stays directly in the system temporary directory');
  assert.ok(path.basename(resolvedProfile).startsWith('sluice-paydirt-chrome-'),'cleanup owns this exact test profile');
  fs.rmSync(resolvedProfile,{recursive:true,force:true,maxRetries:8,retryDelay:150});
}
