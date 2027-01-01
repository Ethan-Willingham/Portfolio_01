// Run: DUMP=/tmp/sluice-loading-smoke node tools/sluice-loading-smoke.mjs
// Local-server probes and resource faults never enter the production bundle.
// Owns a disposable Chrome for Testing profile and closes its exact process.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const port=Number(process.env.PORT || 8802),debugPort=port+1000;
const dump=process.env.DUMP && path.resolve(process.env.DUMP);
if(dump){assert.ok(dump!==root && !dump.startsWith(root+path.sep),'DUMP must be outside the repository');fs.mkdirSync(dump,{recursive:true});}
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'sluice-loading-profile-'));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const pending=new Map(),faults=new Map(),faultHits=[],held=[],errors=[],reports=[];
let chrome,ws,sequence=0,checks=0,scenario='startup';
const probe=`
if(location.search.indexOf('shader-failure')>=0)shaderWarmRig=function(){throw Error('Intentional drawing warm-up failure');};
window.__loadingSmoke=(function(){
  var realLoop=loop,realInit=init,initEvents=[],revealEvents=[],lastBeginFrame=-1,loadingTicks=0,hiddenMotion=0;
  var realResize=resize,resizeCalls=0,atReveal;
  var realGenerate=generateWorld, generated=0, realPrime=weatherPrimeClouds, queuedClouds=0;
  generateWorld=function(){generated++;return realGenerate.apply(this,arguments);};
  weatherPrimeClouds=function(){
    realPrime();
    queuedClouds=weatherBakeJobs.length;
  };
  resize=function(){if(!resolutionBatchDepth)resizeCalls++;return realResize.apply(this,arguments);};
  loop=function(t){
    if(window.__loadingTestHold && introPhase!=='done') {lastTime=t;gameRafId=requestAnimationFrame(loop);return;}
    var active=SluiceLoading.active(),before={x:player.x,y:player.y,fuel:player.fuel};
    var result=realLoop(t);
    if(active && SluiceLoading.active()){
      loadingTicks++;
      if(player.x!==before.x || player.y!==before.y || player.fuel!==before.fuel)hiddenMotion++;
    }
    return result;
  };
  init=function(){
    initEvents.push({active:!!(window.SluiceLoading && SluiceLoading.active()),savedGrid:Array.isArray(arguments[0]),queuedClouds:queuedClouds,
      state:document.getElementById('game-intro').dataset.state,
      framesSinceBegin:lastBeginFrame<0 ? null : window.__loadingFrames-lastBeginFrame,preset:window.gm&&gm.activePreset});
    return realInit.apply(this,arguments);
  };
  var realBegin=SluiceLoading.begin;
  SluiceLoading.begin=function(){lastBeginFrame=window.__loadingFrames;return realBegin.apply(this,arguments);};
  new MutationObserver(function(){
    if(document.getElementById('game-intro').dataset.state!=='revealing')return;
    atReveal={cells:world.reduce(function(n,row){return n+row.length;},0),
      water:liquidType.subarray(0,liquidCount).reduce(function(n,type){return n+(type===0?1:0);},0),
      limit:LIQUID_MAX_PARTICLES};
    var before={x:player.x,y:player.y,fuel:player.fuel};
    window.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',code:'ArrowRight',bubbles:true,cancelable:true}));
    requestAnimationFrame(function(){
      revealEvents.push({active:SluiceLoading.active(),stationary:player.x===before.x && player.y===before.y && player.fuel===before.fuel,
        blocked:!keys.ArrowRight});
      window.dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowRight',code:'ArrowRight',bubbles:true}));
    });
  }).observe(document.getElementById('game-intro'),{attributes:true,attributeFilter:['data-state']});
  return {
    state:function(){return {version:GAME_VERSION,intro:introPhase,paused:gamePaused,atReveal:atReveal,generated:generated,
      x:player.x,y:player.y,fuel:player.fuel,money:money,topsoil:paydirt && paydirt.stored.topsoil,keys:Object.keys(keys).filter(function(k){return keys[k];}),
      touch:!!touch.active,initEvents:initEvents,revealEvents:revealEvents,loadingTicks:loadingTicks,hiddenMotion:hiddenMotion,bootError:window.__bootErr || null,
      loaderActive:SluiceLoading.active(),worldReady:!!world.length,gpuWater:!!liquidWGPU,gpuJello:!!jelloWGPU,gpuSmoke:!!smokeWGPU,
      jelloCheck:!!(jelloWGPU && jelloWGPU.selfTestOk),cpuSlimes:jelloBodies.length,residentsSeeded:surfaceSlimesSeeded,starters:SURFACE_SLIME_STARTERS,
      settled:introSettledFrames,preset:gm.activePreset,workerFailed:weatherBakeWorkerFailed,
      planetReady:!!planetSurface && planetSurface.lightKey !== '',moonReady:!!moonPhaseDisc,moonImageReady:moonImageReady,
      resizeCalls:resizeCalls,canvas:[canvas.width,canvas.height],cssPixels:viewW*viewH,pixelBudget:RES_PIXEL_BUDGET,choice:SluiceOptions.graphicsChoice};},
    addResident:function(){return !!surfaceSlimeBuild(player.x + 120, SKY_ROWS * TILE - 38);},
    saveMarker:function(){money=12345;paydirt.stored.topsoil=42;saveNow('loading smoke');return money;},
    hold:function(on){window.__loadingTestHold=on;},
    recover:function(cold){
      if(cold){terrainChunkCache={};terrainChunkCount=0;}
      window.__loadingTestHold=true;
      bailoutToTown();
    }
  };
})();
`;
const atlasProbe=`
(function(){
  var realLoop=loop,calls=0;
  loop=function(t){calls++;return realLoop(t);};
  window.__loadingAtlasState=function(){return {worldRows:world.length,playerReady:Number.isFinite(player.x)&&Number.isFinite(player.y),paused:gamePaused,loopCalls:calls};};
})();
`;
const gpuDelayProbe=`
(function(){
  var create=LiquidWGPU.create;
  LiquidWGPU.create=function(options){
    var water=create(options),originalReady=water.readyPromise,dispose=water.dispose;
    var stats=window.__gpuLoadingProbe={createdAt:performance.now(),disposeTimes:[],currentCanvasRemoved:false,lateCreated:false,lateDestroyed:0,settled:false};
    water.dispose=function(){
      stats.disposeTimes.push(performance.now());
      var canvas=water.renderCanvas;
      var result=dispose.apply(water,arguments);
      if(!stats.lateCreated)stats.currentCanvasRemoved=!canvas||!canvas.isConnected;
      return result;
    };
    water.readyPromise=new Promise(function(resolve,reject){
      setTimeout(function(){
        Promise.resolve(originalReady).then(function(result){
          // Reproduce resources appearing after the 8s timeout but before the
          // delayed initialization promise settles. Use the real disposer.
          var late=document.createElement('canvas');late.dataset.loadingGpuProbe='late';
          document.getElementById('game-canvas').parentElement.appendChild(late);
          water.renderCanvas=late;water.renderCtx=null;
          water.buf=water.buf||{};water.buf.loadingLateProbe={destroy:function(){stats.lateDestroyed++;}};
          stats.lateCreated=true;stats.settled=true;stats.settledAt=performance.now();resolve(result);
        },reject);
      },10000);
    });
    return water;
  };
})();
`;
const earlyProbe=`
// Hold one real compiler result while the other water programs finish.
if (location.search.includes('cold-delayed-bundle') && window.GPUDevice) {
  const compile = GPUDevice.prototype.createComputePipelineAsync;
  GPUDevice.prototype.createComputePipelineAsync = function (descriptor) {
    const result = compile.call(this, descriptor);
    if (descriptor.label !== 'liquid.collideMove') return result;
    return Promise.all([result, new Promise(resolve => window.__releaseCollision = resolve)]).then(pair => pair[0]);
  };
}
if(location.search.indexOf('worker-blocked')>=0)window.Worker=function(){throw Error('Intentional worker denial');};
if(location.search.indexOf('worker-hung')>=0)window.Worker=function(){this.postMessage=function(){};this.terminate=function(){};};
if(location.search.indexOf('large-canvas-budget')>=0)addEventListener('DOMContentLoaded',function(){document.body.classList.add('gm-fs');document.body.appendChild(document.querySelector('.game-wrapper'));var css=document.createElement('style');css.textContent='.game-wrapper{width:100vw!important;max-width:none!important}.game-canvas-area{width:100%!important;height:100%!important}';document.head.appendChild(css);dispatchEvent(new Event('resize'));});
window.__loadingFrames=0;window.__loadingHistory=[];window.__loadingProgress=[];
window.addEventListener('DOMContentLoaded',function(){if(window.__loadingAtlasState)window.__loadingAtlasAtDOMContentLoaded=__loadingAtlasState();});
(function tick(){window.__loadingFrames++;requestAnimationFrame(tick);})();
(function(){
  var previous='';
  new MutationObserver(function(){
    var root=document.getElementById('game-intro'),status=document.getElementById('gm-loading-status');
    if(!root)return;
    var entry={state:root.dataset.state || '',text:status ? status.textContent.trim() : '',frame:window.__loadingFrames};
    entry.plain=document.getElementById('gm-loading-meaning')?.textContent;
    entry.work=document.getElementById('gm-loading-work')?.textContent;
    entry.cells=document.getElementById('gm-loading-cells')?.textContent;
    entry.water=document.getElementById('gm-loading-particles')?.textContent;
    var key=entry.state+'|'+entry.text+'|'+entry.work+'|'+entry.cells+'|'+entry.water;
    if(key!==previous){previous=key;window.__loadingHistory.push(entry);}
    if(window.SluiceLoading && SluiceLoading.report){
      var report=SluiceLoading.report(),warm=report.tasks.find(function(t){return t.id==='shaders';});
      var reading={completed:report.completed,total:report.total,percent:report.percent,state:report.state,
        draws:warm&&warm.counts?warm.counts.done:0,kind:report.kind};
      if(JSON.stringify(window.__loadingProgress[window.__loadingProgress.length-1])!==JSON.stringify(reading))window.__loadingProgress.push(reading);
    }
  }).observe(document,{subtree:true,attributes:true,childList:true,characterData:true});
})();
`;
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.m4a':'audio/mp4','.svg':'image/svg+xml'};
function deliver(res,file,pathname){
  if(res.destroyed)return;
  let data=fs.readFileSync(file);
  if(pathname==='/js/sluice.js'){
    // Compress only the fixture's 60s deadline so the 10s delayed device is late.
    const source=scenario==='gpu-timeout' ? data.toString().replace('var PHYSICS_GPU_STARTUP_MS = 60000;', 'var PHYSICS_GPU_STARTUP_MS = 8000;') : data.toString();
    const end=source.lastIndexOf('})();');assert.ok(end>0,'IIFE end found');
    data=Buffer.from(source.slice(0,end)+(scenario==='art-atlas' ? atlasProbe : probe)+source.slice(end));
  }
  if(pathname==='/js/liquid-wgpu.js' && scenario==='gpu-timeout')data=Buffer.from(data.toString()+gpuDelayProbe);
  res.writeHead(200,{'Content-Type':types[path.extname(file)] || 'application/octet-stream','Cache-Control':'no-store'});res.end(data);
}
const server=http.createServer((req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname),file=path.resolve(root,'.'+pathname);
    if(!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
    const fault=faults.get(pathname) || (pathname.startsWith('/assets/fonts/') ? faults.get('fonts') : null);
    if(fault)faultHits.push({scenario,pathname,fault});
    if(fault==='hold'){held.push({res,file,pathname});return;}
    if(fault==='fail'){res.writeHead(503,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.end('Intentional loading smoke resource failure');return;}
    deliver(res,file,pathname);
  }catch(error){res.writeHead(500);res.end(String(error));}
});
function release(pathname){faults.delete(pathname);for(let n=held.length-1;n>=0;n--){const h=held[n];if(h.pathname===pathname || pathname==='fonts' && h.pathname.startsWith('/assets/fonts/')){held.splice(n,1);deliver(h.res,h.file,h.pathname);}}}
function send(method,params={}){
  return new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method));},30000);
    pending.set(id,{resolve:v=>{clearTimeout(timer);resolve(v);},reject:e=>{clearTimeout(timer);reject(e);}});
    ws.send(JSON.stringify({id,method,params}));
  });
}
async function checkWater(moving){
  await until('!!document.querySelector(".loading-title.is-running")','loading canvas did not draw');
  const picture = 'document.getElementById("gm-loading-water").toDataURL()';
  const a = await ev(picture);
  await sleep(230);
  check(moving?'water moves before the game code arrives':'water stays still with reduced motion', (a!==await ev(picture))===moving);
  if(moving){
    await until('!!document.querySelector(".loading-title canvas + #gm-loading-water")','worker canvas did not arrive');
    check('the wordmark survives a late worker frame',await ev(`(()=>{
      const live=document.getElementById('gm-loading-water'),base=live.previousElementSibling;
      const pixels=base.getContext('2d');
      return base.width===live.width && base.height===live.height &&
        pixels.getImageData(94,69,1,1).data[3]===255 && pixels.getImageData(135,82,1,1).data[3]===0;
    })()`));
  }
}
async function ev(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result?.value;}
async function until(expression,message,timeout=30000){const begin=Date.now();while(Date.now()-begin<timeout){if(await ev(expression))return;await sleep(70);}throw Error(message);}
function check(name,value){assert.ok(value,name);checks++;console.log('PASS '+name);}
async function status(){return ev(`(()=>{const e=document.getElementById('game-intro'),s=document.getElementById('gm-loading-status');if(!e)return null;const r=e.getBoundingClientRect(),c=getComputedStyle(e),ancestors=[];for(let p=e.parentElement;p;p=p.parentElement){const a=getComputedStyle(p);ancestors.push({tag:p.tagName,id:p.id,classes:p.className,opacity:Number(a.opacity),display:a.display,visibility:a.visibility});}const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {state:e.dataset.state,text:s?s.textContent.trim():'',active:window.SluiceLoading?SluiceLoading.active():null,opacity:Number(c.opacity),display:c.display,visibility:c.visibility,pointer:c.pointerEvents,inert:e.inert,ariaHidden:e.getAttribute('aria-hidden'),busy:e.getAttribute('aria-busy'),ancestors,ownsCenter:!!hit&&e.contains(hit),rect:{x:r.x,y:r.y,width:r.width,height:r.height},live:!!(s&&(s.getAttribute('role')==='status'||s.closest('[aria-live]')))};})()`);}
async function shot(name){if(!dump)return;const r=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(dump,name+'.png'),Buffer.from(r.data,'base64'));}
async function click(id){const p=await ev(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});}
async function key(key,code,type='keyDown'){
  const event={type,key,code};
  const virtual={Enter:13,Escape:27,ArrowLeft:37,ArrowUp:38,ArrowRight:39,ArrowDown:40};
  if(virtual[key])event.windowsVirtualKeyCode=virtual[key];
  if(key==='Enter' && type==='keyDown')event.text='\r';
  await send('Input.dispatchKeyEvent',event);
}
async function tap(keyName,code){await key(keyName,code);await sleep(100);await key(keyName,code,'keyUp');}
async function size(width,height,mobile=false){await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});await send('Emulation.setTouchEmulationEnabled',{enabled:mobile});await sleep(100);}
async function navigate(name,query=''){
  scenario=name;
  const url=`http://127.0.0.1:${port}/grand-motherload.html${query || '?'}${query ? '&' : ''}loading-smoke=${encodeURIComponent(name)}`;
  await send('Page.navigate',{url});
  await until(`location.href===${JSON.stringify(url)} && !!document.getElementById("game-intro")`,'initial loading markup was not parsed');
  // The loading markup precedes its small controller script. CDP can observe
  // that parsing gap on a fast navigation; the game bundle is still held by
  // these fixtures, so wait for the controller without waiting for the game.
  await until('!!window.SluiceLoading','early loading controller is missing');
}
async function ready(name,timeout=40000,paused=false){
  await until('!!window.__loadingSmoke && document.getElementById("game-intro").dataset.state === "ready" && !SluiceLoading.active()',name+' did not reveal',timeout);
  const state=await ev('__loadingSmoke.state()'),loader=await status();
  if (!state.worldReady || state.intro !== 'done' || state.bootError) console.log('FAILED STATE '+JSON.stringify({state,loader,report:await ev('SluiceLoading.report()')}));
  check(name+' reveals a complete world',state.worldReady && state.intro==='done' && !state.bootError);
  check(name+' restores the expected pause state',state.paused===paused && !loader.active);
  const report=await ev('SluiceLoading.report()');
  check(name+' report settles every real gate',report.completed===report.total && report.state==='ready' && report.tasks.every(t=>['done','fallback','skipped'].includes(t.state)));
  check(name+' reaches 100% only after preparation',report.percent===100 && await ev('document.getElementById("gm-loading-percent").textContent==="100%" && document.getElementById("gm-loading-progress").getAttribute("aria-valuenow")==="100"'));
  reports.push({name,state,loader,report,history:await ev('__loadingHistory')});
  if(report.kind==='boot' || report.tasks.some(t=>t.caption==='Seeding ore veins')){
    const actual=state.atReveal, reading=reports.at(-1).history.at(-1);
    check(name+' counts the loaded grid and water separately from other particles',
      reading.cells===actual.cells.toLocaleString('en-US') && reading.water===actual.water.toLocaleString('en-US') &&
      report.tasks.find(t=>t.id==='scene').counts.waterParticles===actual.water && report.environment.particleLimit===actual.limit);
  }
  return state;
}
async function visible(name){const s=await status();const valid=s && s.state==='loading' && s.active && s.opacity>0.95 && s.display!=='none' && s.visibility!=='hidden' && s.ancestors.every(a=>a.opacity>0.95 && a.display!=='none' && a.visibility!=='hidden') && s.ownsCenter && s.text.length>3 && s.rect.width>200 && s.rect.height>200 && !s.inert;if(!valid)console.log('LOADER '+JSON.stringify(s));check(name,valid);return s;}
async function heldInput(){
  const before=await ev('__loadingSmoke.state()');
  await key('ArrowRight','ArrowRight');await key('ArrowUp','ArrowUp');await key('Escape','Escape');
  const p=await ev(`(()=>{const e=document.getElementById('game-canvas'),r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);
  await send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});
  await sleep(180);
  const after=await ev('__loadingSmoke.state()');
  check('loading blocks keys, pause, and pointer gameplay',after.x===before.x && after.y===before.y && after.fuel===before.fuel && after.paused===before.paused && after.keys.length===0 && !after.touch);
  await key('ArrowRight','ArrowRight','keyUp');await key('ArrowUp','ArrowUp','keyUp');await key('Escape','Escape','keyUp');
}
try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});
  const executable=process.env.CHROME || (process.platform==='win32'?'C:/Program Files/Google/Chrome/Application/chrome.exe':path.join(os.homedir(),'.local/bin/agent-chrome-for-testing'));
  const angle=process.platform==='win32'?'d3d11':process.platform==='darwin'?'metal':'vulkan';
  chrome=spawn(executable,['--headless=new','--mute-audio','--enable-unsafe-webgpu','--use-angle='+angle,'--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${debugPort}`,'about:blank'],{stdio:'ignore',windowsHide:true});
  let spawnError;chrome.once('error',e=>{spawnError=e;});let target;
  for(let n=0;n<100;n++){if(spawnError)throw spawnError;try{target=(await(await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(t=>t.type==='page');if(target)break;}catch{}await sleep(100);}
  assert.ok(target,'Chrome for Testing started');ws=new WebSocket(target.webSocketDebuggerUrl);await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(p)m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}if(m.method==='Runtime.exceptionThrown')errors.push({scenario,error:m.params.exceptionDetails});if(m.method==='Runtime.consoleAPICalled' && m.params.type==='error')errors.push({scenario,error:m.params.args});};
  await send('Page.enable');await send('Runtime.enable');await send('Network.enable');await send('Network.setCacheDisabled',{cacheDisabled:true});
  // DemoActivity correctly suspends loading work if the test tab loses focus.
  await send('Emulation.setFocusEmulationEnabled',{enabled:true});
  await send('Network.setBlockedURLs',{urls:['*googletagmanager.com*','*google-analytics.com*']});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:earlyProbe});
  await size(1440,900);

  faults.set('/js/sluice.js','hold');
  await navigate('cold-delayed-bundle');
  await until('!!window.SluiceLoading','early loading controller is missing');
  const early=await visible('cold load has visible status before game bundle');
  check('loading status is announced accessibly',early.live);
  check('game bundle is still unavailable',!await ev('!!window.__loadingSmoke'));
  await until('SluiceLoading.report().tasks.filter(t=>t.group===0&&t.id!=="script-sluice").every(t=>t.state==="done")','support scripts did not execute');
  const stalled=await ev('SluiceLoading.report()');await sleep(350);const stalledLater=await ev('SluiceLoading.report()');
  check('file stage shows executed scripts and a plain explanation',(await status()).text==='JavaScript' &&
    await ev('document.getElementById("gm-loading-work").textContent==="6/7 files" && document.getElementById("gm-loading-meaning").textContent.includes("runs Sluice")'));
  check('elapsed time never manufactures download progress',stalled.completed===stalledLater.completed && stalled.percent===stalledLater.percent && stalled.percent<100 && stalledLater.elapsedMs>stalled.elapsedMs+200 && stalledLater.tasks.find(t=>t.id==='script-sluice').state==='running');
  check('default loading view hides technical details',await ev('!document.getElementById("gm-loading-details").open && !document.getElementById("gm-loading-steps").checkVisibility() && !document.getElementById("gm-loading-elapsed").checkVisibility()'));
  await checkWater(true);
  // Tap the space above S, well away from the automatic drops above U.
  await send('Emulation.setTouchEmulationEnabled',{enabled:true});
  const orePoint=await ev(`(()=>{
    const c=document.getElementById('gm-loading-water'),r=c.getBoundingClientRect();
    // Sample composited frames in the page. Polling over CDP can miss a brief drop.
    const ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const end=performance.now()+3000;
    function watch(){
      ctx.clearRect(0,0,24,32);
      ctx.drawImage(c,-60,-30);
      const pixels=ctx.getImageData(0,0,24,32).data;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]===246&&pixels[i+1]===170&&pixels[i+2]===54){window.__loadingGold=true;return;}
      }
      if(performance.now()<end)requestAnimationFrame(watch);
    }
    requestAnimationFrame(watch);
    return {x:r.left+r.width*.25,y:r.top+r.height*.28};
  })()`);
  await send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[orePoint]});
  await send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await until('window.__loadingGold','tap did not drop gold',3000);
  await send('Emulation.setTouchEmulationEnabled',{enabled:false});
  check('dropping ore leaves preparation alone',(await ev('SluiceLoading.report().percent'))===stalled.percent);
  check('percentage and accessible progress agree',await ev('document.getElementById("gm-loading-percent").textContent===document.getElementById("gm-loading-progress").getAttribute("aria-valuenow")+"%" && document.getElementById("gm-loading-progress").getAttribute("aria-valuemax")==="100"'));
  await ev('document.querySelector("#gm-loading-details summary").focus()');await tap('Enter','Enter');
  check('loading details opens with the keyboard',await ev('document.getElementById("gm-loading-details").open && document.getElementById("gm-loading-log").textContent.includes("js/sluice.js")'));
  await tap('Escape','Escape');
  check('Escape closes the report and returns focus to Details',await ev('!document.getElementById("gm-loading-details").open && document.activeElement===document.querySelector("#gm-loading-details summary")'));
  await ev('document.activeElement.blur()');
  await shot('cold-loading');
  await ev('window.__loadingTestHold=true');release('/js/sluice.js');
  await until('!!window.__loadingSmoke && __loadingSmoke.state().worldReady','game initialization did not reach warmup');
  await visible('loader stays present during world warmup');await heldInput();await shot('world-warmup');
  await until(`(() => {
    const count = SluiceLoading.report().tasks.find(t => t.id === 'water').counts?.programs;
    return !!window.__releaseCollision && count && count.done === count.total - 1;
  })()`, 'water progress did not reach the held collision program', 55000);
  const sample = `({
    frame: __loadingFrames, percent: SluiceLoading.report().percent,
    clock: document.getElementById('gm-loading-time').textContent,
    work: document.getElementById('gm-loading-work').textContent,
    detail: document.getElementById('gm-loading-meaning').textContent,
    picture: document.getElementById('gm-loading-water').toDataURL()
  })`;
  await sleep(250);
  const waiting = await ev(sample);
  await sleep(500);
  const later = await ev(sample);
  check('waiting for a water program keeps the animation and clock moving',
    later.frame > waiting.frame && waiting.picture !== later.picture && later.clock && later.clock !== waiting.clock);
  check('the loader identifies the pending collision program without inventing progress',
    later.detail.includes('collisions') && later.work.endsWith(' programs') && later.percent === waiting.percent && later.percent < 100);
  await shot('collision-compile');
  await ev('__releaseCollision()');
  await ev('__loadingSmoke.hold(false)');const first=await ready('fresh boot');await shot('fresh-ready');
  const initial = reports.at(-1).report;
  check('boot time includes navigation and the protected fade',initial.readyMs > initial.end && initial.start >= 0);
  const lastProgram = initial.tasks.find(t=>t.id==='water').detail.match(/liquid\.collideMove for (\d+) ms/);
  check('the report measures the held collision program separately',lastProgram && Number(lastProgram[1]) >= 500);
  const firstLines=reports.at(-1).history.map(h=>h.text);
  check('a fresh boot generates one mine',first.generated===1 && !first.initEvents[0].savedGrid);
  check('the initial cloud set was queued before terrain generation',
    first.initEvents[0].queuedClouds===reports.at(-1).report.tasks.find(t=>t.id==='scene').counts.clouds.total && first.initEvents[0].queuedClouds>0);
  check('fresh boot names ore placement and drawing work',firstLines.includes('World generation') && firstLines.includes('Shader warm-up') && !firstLines.includes('Save restoration'));
  check('Rig ready appears only on a finished boot',reports.at(-1).history.some(h=>h.state==='revealing' && h.text==='Rig ready') && !reports.at(-1).history.some(h=>h.state==='loading' && h.text==='Rig ready'));
  check('real loading frames do not simulate hidden gameplay',first.loadingTicks>0 && first.hiddenMotion===0);
  check('arrival follows complete cache frames',first.settled>=6);
  check('orbital planet is prepared before first takeoff',first.planetReady);
  check('moon phase is prepared before first takeoff',first.moonImageReady && first.moonReady);
  // The first tick runs the resident seeder even for a world with zero starters.
  await until('__loadingSmoke.state().residentsSeeded','ordinary boot did not run the resident seeder');
  check('ordinary boot skips dormant GPU diagnostics and starts the configured residents',!first.gpuJello && await ev('__loadingSmoke.state().cpuSlimes>=__loadingSmoke.state().starters'));
  check('reveal fade blocks gameplay until it completes',first.revealEvents.some(e=>e.active) && first.revealEvents.every(e=>e.stationary && e.blocked));
  const warmReadings=await ev('__loadingProgress.filter(p=>p.kind==="boot")');
  const draws=await ev('SluiceLoading.report().tasks.find(t=>t.id==="shaders").counts.total');
  const drawing=reports.at(-1).report.tasks.find(t=>t.id==='shaders');
  check('all test draws completed successfully: '+drawing.detail.split(' Pass times')[0],
    drawing.state==='done' && drawing.detail.startsWith(draws+'/'+draws+' draws succeeded.'));
  const warmLines=reports.at(-1).history.filter(h=>h.text==='Shader warm-up');
  check('shader meter names the offscreen work and tracks real passes',warmLines.some(h=>parseInt(h.work)>0 && parseInt(h.work)<draws && h.work.endsWith('/'+draws+' draws') && h.plain.includes('offscreen') && h.plain.includes('stutter')));
  check('map size and water count stay visible during test draws',warmLines.some(h=>h.cells===first.atReveal.cells.toLocaleString('en-US') && h.water===first.atReveal.water.toLocaleString('en-US')));
  check('world generation gives grid size before placing ore',reports.at(-1).history.some(h=>h.text==='World generation' && h.work===first.atReveal.cells.toLocaleString('en-US')+' cells' && h.plain.includes('ore veins') && !h.water));
  const frames=reports.at(-1).report.tasks.find(t=>t.id==='scene').counts.frames;
  // The last complete frame can start the GPU fence in the same browser paint.
  check('frame counter uses complete frames only',frames.done===frames.total && reports.at(-1).history.some(h=>
    h.text==='Frame check' && parseInt(h.work)>0 && parseInt(h.work)<frames.total && h.work.endsWith('/'+frames.total+' frames')));
  const partial=warmReadings.filter(p=>p.draws>0 && p.draws<draws);
  check('drawing progress is observable between actual passes',partial.length>0);
  check('settled step counts never move backwards during boot',warmReadings.every((p,i)=>i===0||p.completed>=warmReadings[i-1].completed));
  check('percentage follows actual work without going backwards',warmReadings.every((p,i)=>Number.isInteger(p.percent) && p.percent>=0 && p.percent<=100 && (i===0||p.percent>=warmReadings[i-1].percent)));
  check('100% is reserved for a ready scene',warmReadings.every(p=>p.percent<100 || p.state==='ready'));
  check('partial drawing work moves the percentage',new Set(partial.map(p=>p.percent)).size>1);
  const finalTime=await ev('SluiceLoading.report().elapsedMs');await sleep(200);
  check('completed report freezes its measured duration',await ev('SluiceLoading.report().elapsedMs')===finalTime);
  await click('gm-pause-btn');await click('gm-loading-report-btn');
  check('pause retains the detailed loading report',await ev(`document.getElementById("gm-pause-card").dataset.page==="loading" && document.getElementById("gm-loading-saved-log").textContent.includes("${draws}/${draws} draws succeeded")`));
  await ev('window.__copiedLoadingReport="";Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>{window.__copiedLoadingReport=text;}}})');
  await ev('document.querySelector("[data-pause-page=loading] [data-loading-copy]").click()');
  check('copy includes actual timings and backend',await ev('__copiedLoadingReport.includes("WebGPU") && __copiedLoadingReport.includes("ms") && __copiedLoadingReport.includes(SluiceLoading.report().total+"/"+SluiceLoading.report().total)'));
  await shot('pause-loading-report');await tap('Escape','Escape');await tap('Escape','Escape');
  await ev('__loadingSmoke.saveMarker()');

  faults.set('/js/sluice.js','hold');await navigate('returning-save');
  await visible('returning save has an immediate loader');release('/js/sluice.js');
  const restored=await ready('returning save');check('returning load preserves the saved run',restored.money===12345);
  check('restoring the mine preserves deposited paydirt',restored.topsoil===42);
  check('restoring a save skips fresh map generation',restored.generated===0 && restored.initEvents.length===1 && restored.initEvents[0].savedGrid);
  const returnLines=reports.at(-1).history.map(h=>h.text);
  check('returning boot explains restored progress',reports.at(-1).history.some(h=>h.text==='Save restoration' && h.plain.includes('tunnels')));
  check('returning boot names save restoration',returnLines.includes('Save restoration') && !returnLines.includes('World generation'));

  await click('gm-pause-btn');await click('gm-new-game-btn');
  const initializations=await ev('__loadingSmoke.state().initEvents.length');
  await ev('__loadingSmoke.hold(true)');await click('gm-restart-btn');
  await until('SluiceLoading.active()','new game did not start loader');
  check('new game clears the old water reading before refilling',await ev('!document.getElementById("gm-loading-particles").textContent'));
  await visible('new game uses the loading screen');
  await until('__loadingSmoke.state().initEvents.length>'+initializations,'new game did not initialize');
  const reset=await ev('__loadingSmoke.state()');
  const init=reset.initEvents.at(-1);
  check('new game paints loading before heavy initialization',init.active && init.state==='loading' && init.framesSinceBegin>=2);
  await heldInput();await shot('new-game-loading');
  await ev('__loadingSmoke.hold(false)');const fresh=await ready('new game');check('confirmed new game resets progress',fresh.money<12345);
  check('new game generates exactly one replacement mine',fresh.generated===1 && !init.savedGrid);
  check('confirmed restart names fresh generation',reports.at(-1).report.tasks.find(t=>t.id==='world').caption==='Seeding ore veins');
  check('new scene report retains original boot and reports cached effects',await ev('SluiceLoading.reports()[0].kind==="boot" && SluiceLoading.report().total===4 && SluiceLoading.report().tasks.find(t=>t.id==="shaders").state==="skipped"'));
  await ev('__loadingSmoke.saveMarker()');

  faults.set('/js/sluice.js','fail');await navigate('critical-resource-failure');
  await until('document.getElementById("game-intro").dataset.state === "error"','failed critical bundle did not show recovery');
  const failed=await status();
  check('critical failure provides a visible retry',failed.active && failed.opacity>0.95 && await ev('document.getElementById("gm-loading-retry").getClientRects().length>0'));
  check('failure clears the previous counter and caption',await ev('!document.getElementById("gm-loading-work").textContent && !document.getElementById("gm-loading-meaning").textContent'));
  const failureReport=await ev('SluiceLoading.report()');
  check('fatal report names the failed file without counting it as ready',failureReport.completed<failureReport.total && failureReport.error.includes('js/sluice.js') && failureReport.tasks.find(t=>t.id==='script-sluice').state==='error');
  await shot('critical-failure');faults.delete('/js/sluice.js');
  scenario='retry-recovery';await ev('document.getElementById("gm-loading-retry").focus()');await tap('Enter','Enter');
  const retry=await ready('retry recovery');check('keyboard retry preserves the existing save',retry.money===12345);

  // R selects the tank. Exercise the tow action itself.
  scenario='cold-town-recovery';await ev('__loadingSmoke.recover(true)');
  await until('SluiceLoading.active()','uncached town recovery did not start loader');
  await visible('uncached town recovery covers its rebuild');await heldInput();await shot('town-recovery-loading');
  await ev('__loadingSmoke.hold(false)');const recovered=await ready('town recovery');
  check('town recovery respects the salvage fee cap',recovered.money===retry.money-250);
  scenario='cached-town-recovery';await ev('__loadingSmoke.recover(false)');
  await visible('cached terrain still covers water and snow preparation');
  await ev('__loadingSmoke.hold(false)');await ready('cached town recovery');

  faults.set('fonts','fail');faults.set('/assets/images/moon.jpg','fail');
  faults.set('/js/sluice-arrival.js','fail');
  await navigate('optional-assets-failure');await ready('optional resource fallback',50000);await shot('optional-fallback-ready');
  check('optional fallback exercised failed font and moon requests',faultHits.some(f=>f.scenario==='optional-assets-failure' && f.pathname.startsWith('/assets/fonts/')) && faultHits.some(f=>f.scenario==='optional-assets-failure' && f.pathname==='/assets/images/moon.jpg'));
  const assetReport=await ev('SluiceLoading.report()');
  check('missing water animation does not block play',faultHits.some(f=>f.scenario==='optional-assets-failure' && f.pathname.endsWith('sluice-arrival.js')) && !await ev('SluiceLoading.active()'));
  faults.delete('/js/sluice-arrival.js');
  check('optional resource report records actual fallbacks', ['font-regular','font-bold','moon'].every(id=>assetReport.tasks.find(t=>t.id===id).state==='fallback') && assetReport.tasks.find(t=>t.id==='moon').detail.includes('procedural'));
  faults.delete('fonts');faults.delete('/assets/images/moon.jpg');

  faults.set('/assets/images/moon.jpg','hold');await navigate('delayed-moon','?nosave=1&tod=.8');
  await ready('delayed moon');
  check('a pending moon download never blocks play',held.some(h=>h.pathname==='/assets/images/moon.jpg') &&
    await ev('!__loadingSmoke.state().moonImageReady && SluiceLoading.report().tasks.find(t=>t.id==="moon").state==="fallback"'));
  release('/assets/images/moon.jpg');
  await until('__loadingSmoke.state().moonImageReady && __loadingSmoke.state().moonReady','late moon texture did not replace the procedural disc');
  check('late moon texture preserves the recorded loading result',await ev('!SluiceLoading.active() && SluiceLoading.report().tasks.find(t=>t.id==="moon").state==="fallback"'));

  const regular='/assets/fonts/commit_mono_regular.woff2',bold='/assets/fonts/commit_mono_bold.woff2';
  faults.set(regular,'fail');faults.set(bold,'hold');await navigate('independent-font-readiness');
  await until('!!window.__loadingSmoke && __loadingSmoke.state().worldReady','font test did not initialize');
  await sleep(1500);
  await visible('failed regular font does not bypass pending bold font');
  await until('document.getElementById("gm-loading-status").textContent==="HUD font · Bold"','pending font was mislabeled as physics',2400);
  check('independent font test exercised both network paths',faultHits.some(f=>f.scenario==='independent-font-readiness'&&f.pathname===regular&&f.fault==='fail')&&held.some(h=>h.pathname===bold));
  await shot('bold-font-pending');release(bold);faults.delete(regular);await ready('independent font readiness');

  await navigate('gpu-timeout');
  await until('!!window.__gpuLoadingProbe','GPU timeout instrumentation was not exercised');
  await until('document.getElementById("game-intro").dataset.state==="error"','GPU timeout did not show recovery',25000);
  const blocked=await ev('__loadingSmoke.state()');
  const gpuFirst=await ev('__gpuLoadingProbe');
  check('required GPU timeout blocks play and disposes current resources',blocked.loaderActive && !blocked.gpuWater&&!blocked.gpuJello&&!blocked.gpuSmoke&&gpuFirst.disposeTimes.length>=1&&gpuFirst.currentCanvasRemoved&&gpuFirst.disposeTimes[0]-gpuFirst.createdAt>=7800);
  const gpuReport=await ev('SluiceLoading.report()');
  check('GPU timeout reports the deadline and offers recovery',gpuReport.tasks.find(t=>t.id==='water').state==='error' && gpuReport.error.includes('8 s') && await ev('document.getElementById("gm-loading-retry").checkVisibility()'));
  await shot('gpu-timeout-error');
  await until('__gpuLoadingProbe.settled && __gpuLoadingProbe.disposeTimes.length>=2','late GPU initialization did not receive disposal',10000);
  check('late GPU resources are removed without orphan canvases',await ev('__gpuLoadingProbe.lateDestroyed>=1 && !document.querySelector("[data-loading-gpu-probe]") && !__loadingSmoke.state().gpuWater'));
  check('late GPU completion does not rewrite timeout history',await ev('SluiceLoading.report().tasks.find(t=>t.id==="water").state==="error"'));
  reports.push({name:'GPU disposal',gpu:await ev('__gpuLoadingProbe')});

  faults.set('/js/audio.js','fail');await navigate('optional-code-failure');await ready('optional code fallback');
  check('failed audio code remains a named fallback',await ev('SluiceLoading.report().tasks.find(t=>t.id==="script-audio").state==="fallback" && SluiceLoading.report().tasks.find(t=>t.id==="script-audio").detail.includes("Sound unavailable")'));
  faults.delete('/js/audio.js');
  await navigate('shader-failure');await ready('shader warm-up fallback');
  check('failed drawing passes stay visible in the report',await ev(`SluiceLoading.report().tasks.find(t=>t.id==="shaders").state==="fallback" && SluiceLoading.report().tasks.find(t=>t.id==="shaders").detail.includes("${draws-2}/${draws} draws succeeded")`));

  await ev("localStorage.setItem('sluice.opt.gfx','balanced')");
  await navigate('saved-graphics');const balanced=await ready('saved graphics');
  check('saved Balanced is selected before world initialization',balanced.preset==='high' && balanced.initEvents.every(e=>e.preset==='high') && balanced.choice==='balanced');
  await navigate('url-graphics','?gmpreset=extreme');const extreme=await ready('URL graphics override');
  await sleep(250);
  check('URL device choice wins without a delayed saved-preset resize',extreme.preset==='extreme' && extreme.initEvents.every(e=>e.preset==='extreme') && await ev('gm.activePreset==="extreme"'));
  await click('gm-pause-btn');await click('gm-options-btn');
  for(const choice of ['performance','balanced','extreme']){
    const before=await ev('__loadingSmoke.state()');
    await ev('__loadingSmoke.hold(true);SluiceOptions.set("gfx",'+JSON.stringify(choice)+')');
    await until('SluiceLoading.active()','graphics change did not cover the scene');
    await visible(choice+' graphics change stays covered');
    await sleep(100);await heldInput();await ev('__loadingSmoke.hold(false)');
    const after=await ready(choice+' graphics change',40000,true);
    const setup=reports.at(-1).report.tasks.find(t=>t.id==='world');
    check(choice+' graphics setup never claims to generate terrain',setup.caption==='Applying graphics' && !setup.detail.includes('Generating terrain'));
    check(choice+' applies one resize and preserves the rig',after.resizeCalls===before.resizeCalls+1 && after.x===before.x && after.y===before.y && after.fuel===before.fuel);
    check(choice+' selection matches the actual tier',after.preset===({performance:'low',balanced:'high',extreme:'extreme'})[choice]);
  }
  await ev("localStorage.removeItem('sluice.opt.gfx')");
  await size(3840,2160);await navigate('large-canvas-budget');const large=await ready('large canvas');
  console.log('LARGE '+JSON.stringify({canvas:large.canvas,cssPixels:large.cssPixels,budget:large.pixelBudget}));
  check('large canvas respects the chosen pixel budget',large.cssPixels>large.pixelBudget && large.canvas[0]*large.canvas[1]<=large.pixelBudget+large.canvas[0]+large.canvas[1]);
  await size(1440,900);
  for(const name of ['worker-blocked','worker-hung']){
    await navigate(name,'?wmood=3');const fallback=await ready(name,50000);
    check(name+' uses complete synchronous cloud fallback',fallback.workerFailed && fallback.settled>=6);
  }

  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await size(390,844,true);faults.set('/js/sluice.js','hold');await navigate('mobile-reduced-motion');
  await until('!!window.SluiceLoading','mobile loading controller is missing');
  check('portrait shows rotation guidance and loading status',await ev(`(()=>{
    const cover=document.getElementById('gm-rotate-screen');
    return cover.contains(document.elementFromPoint(innerWidth/2,innerHeight/2)) &&
      document.getElementById('gm-rotate-status').checkVisibility() && SluiceLoading.active();
  })()`));
  await shot('portrait-reduced-loading');await size(844,390,true);
  await until('document.getElementById("gm-rotate-screen").hidden','rotation did not uncover mobile loading');
  await visible('mobile loading remains visible');
  check('mobile loading fits its stage',await ev(`(()=>{const a=document.getElementById('game-intro').getBoundingClientRect(),s=document.getElementById('gm-loading-status').getBoundingClientRect();return s.left>=a.left && s.right<=a.right && s.top>=a.top && s.bottom<=a.bottom && a.width<=innerWidth;})()`));
  await checkWater(false);
  check('reduced motion removes loading animation',await ev(`(()=>{const e=document.getElementById('game-intro');return [e,...e.querySelectorAll('*')].every(n=>[null,'::before','::after'].every(p=>{const c=getComputedStyle(n,p);return c.animationName==='none'||parseFloat(c.animationDuration)<=0.01;}));})()`));
  await shot('mobile-reduced-loading');release('/js/sluice.js');await ready('mobile reduced motion');await shot('mobile-ready');

  await size(844,390,true);faults.set('/js/sluice.js','hold');await navigate('compact-landscape');
  await visible('short landscape keeps the loading screen visible');
  check('short landscape fits the complete compact loading view',await ev(`(()=>{const a=document.getElementById('game-intro').getBoundingClientRect(),c=document.querySelector('.loading-content').getBoundingClientRect();return c.left>=a.left && c.right<=a.right && c.top>=a.top && c.bottom<=a.bottom && c.height<280;})()`));
  await shot('landscape-loading');release('/js/sluice.js');await ready('compact landscape');

  await size(1440,900);await navigate('explicit-jello-diagnostic','?nosave=1&jellogpucheck=1');await ready('explicit GPU-jello diagnostic');
  await until('__loadingSmoke.state().jelloCheck','explicit GPU-jello diagnostic did not finish successfully');
  check('diagnostic boot supports live residents',await ev('__loadingSmoke.addResident()'));
  check('explicit hardware diagnostic remains available',await ev('__loadingSmoke.state().gpuJello && __loadingSmoke.state().cpuSlimes>0'));

  scenario='art-atlas';await size(1440,900);
  await send('Page.navigate',{url:`http://127.0.0.1:${port}/art-lab.html?loading-smoke=atlas`});
  await until('!!window.__loadingAtlasAtDOMContentLoaded && !!document.getElementById("counts").textContent','art atlas did not build',40000);
  const atlasAtReady=await ev('__loadingAtlasAtDOMContentLoaded');
  check('art atlas receives initialized state at DOMContentLoaded',atlasAtReady.worldRows>0&&atlasAtReady.playerReady);
  const atlasBefore=await ev('__loadingAtlasState()');await sleep(250);const atlasAfter=await ev('__loadingAtlasState()');
  check('art atlas stop keeps the game loop stopped',atlasBefore.paused&&atlasAfter.paused&&atlasAfter.loopCalls===atlasBefore.loopCalls);
  reports.push({name:'art atlas',atDOMContentLoaded:atlasAtReady,stopped:atlasAfter});await shot('art-atlas');

  check('no unexpected browser errors',errors.length===0);
  if(dump)fs.writeFileSync(path.join(dump,'report.json'),JSON.stringify({checks,reports,errors,faultHits},null,2));
  console.log(`PASS ${checks} loading checks`);
}finally{
  for(const h of held)h.res.destroy();
  if(ws){try{await send('Browser.close');}catch{}ws.close();}
  if(chrome && chrome.exitCode===null){chrome.kill('SIGTERM');await Promise.race([new Promise(r=>chrome.once('exit',r)),sleep(2000)]);if(chrome.exitCode===null)chrome.kill('SIGKILL');}
  server.closeAllConnections();await new Promise(r=>server.close(r));
  assert.equal(path.dirname(path.resolve(profile)),path.resolve(os.tmpdir()));
  assert(path.basename(profile).startsWith('sluice-loading-profile-'));
  fs.rmSync(profile,{recursive:true,force:true,maxRetries:6,retryDelay:200});
}
