// Browser integration test. Use --cpu for the water fallback. No personal
// browser profile or saved mine is read. Only intercepted scripts get a probe.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {chromium} = require('playwright-core');
const root = path.join(__dirname,'..'), origin = 'http://127.0.0.1:28365';
const cpu = process.argv.includes('--cpu');
const query = cpu ? 'cpuwater=1&cpufire=1&snow=0&rain=0' : '';
const script = fs.readFileSync(path.join(root,'js/sluice.js'),'utf8');
const at = script.lastIndexOf('})();');
assert(at>0);
const source = script.slice(0,at)+'window.castCheck=src=>eval(src);\n'+script.slice(at);

async function test(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:800}});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.origin!==origin || url.pathname.startsWith('/assets/music/')) return route.fulfill({status:204});
    if (url.pathname==='/js/sluice.js') return route.fulfill({contentType:'text/javascript',body:source});
    const file = path.resolve(root,'.'+url.pathname);
    if (!file.startsWith(root+path.sep)||!fs.existsSync(file)) return route.fulfill({status:404});
    return route.fulfill({path:file});
  });
  const run = code=>page.evaluate(s=>castCheck(s),code);
  const check = code=>run('(()=>{'+code+'})()');
  const wait = code=>page.waitForFunction(s=>window.castCheck && castCheck(s),code,{timeout:45000});
  const state = ()=>run(`[castMelt.particles.length,castRig.charge,castRig.scrap,castActive,
    Object.values(castParked).reduce((s,a)=>s+a.length/3,0),siphon.tank[3],
    siphon.tank[4],castLost,cargo.length,forgeStock.coal]`);
  const boot = async options=>{
    await page.goto(origin+'/grand-motherload.html?'+options,{waitUntil:'domcontentloaded'});
    await wait("introPhase==='done' && !SluiceLoading.active() && siphonAvailable()");
    assert.equal(await run('!!(liquidWGPU && liquidWGPU.simActive)'),!cpu);
  };
  await boot('casting=1&'+query);
  await wait('castRig.survey && castRig.armed');
  assert.deepEqual(await run('[SAVE_DISABLED,castRig.survey.capacity,castRig.survey.volume]'),[true,0,5242.88]);
  const gates=await check(`
    var normal=cargo, coal=forgeStock.coal;
    cargo=[{type:'iron',shiny:true}];castAction('smelt');
    var shiny=[castRig.charge,cargo.length,forgeStock.coal];cargo=normal; forgeStock.coal=0;
    castAction('smelt');var noCoal=[castRig.charge,cargo.length];forgeStock.coal=coal;
    return [shiny,noCoal];`);
  assert.deepEqual(gates,[[0,1,7],[0,4]]);
  await page.keyboard.press('e');
  assert.deepEqual(await state(),[0,600,0,0,0,1250,1850,0,3,6]);
  const point=await check(`var b=canvas.getBoundingClientRect();
    return [b.x+((DECK_CENTER_COL-6)*TILE+71-cam.x)*worldScale,b.y+((SKY_ROWS+18)*TILE+39-cam.y)*worldScale];`);
  await page.mouse.move(...point);await page.mouse.down();
  await page.waitForTimeout(120);await page.mouse.up();
  assert.equal(await run('castRig.charge'),600);
  await wait('castRig.heat===1');
  await page.keyboard.press('e');
  assert.equal(await run('forgeStock.coal'),6);
  console.log('PASS practice isolation, resource checks, smelting and cold spout');
  // Trace the same arc independent of host frame rate and input scheduling.
  const poured=await check(`
    castRig.pointer='mouse';
    for(var j=0;j<325;j++){
      var a=(83-98*Math.min(1,j/299))*Math.PI/180;
      var x=player.x+PLAYER_W/2,y=player.y+PLAYER_H/2;
      var px=x+Math.cos(a)*90,py=y+Math.sin(a)*90+.5*600*Math.pow(72/290,2);
      castAim((px-cam.x)*worldScale,(py-cam.y)*worldScale);
      castTick(1/120);
      player.vx=player.vy=0;
    }
    castRelease();
    return [castMelt.particles.length,castRig.charge];`);
  assert.equal(poured[0]+poured[1],600);
  assert(poured[0]>540);
  await wait('castMelt.particles.every(p=>p.solid) && castRig.survey.capacity>750');
  const mask=await check(`var hits=0,wrong=0;
    castTiles.forEach((t,key)=>{
      var r=Math.floor(key/65536),c=key-r*65536,rows=castLiquidRows(r,c);
      for(var j=0;j<32;j++)for(var i=0;i<32;i++){
        var x=c*32+i+.5,y=r*32+j+.5;
        if (castAt(x,y)) hits++;
        if (!!(rows[j]&(1<<i))===!!liquidWorldSolidAt(x,y)) wrong++;
      }
    });return [hits,wrong];`);
  assert(mask[0]>1200);assert.equal(mask[1],0);
  // Aim over the right wall while standing inside the mould. The floor
  // under the tracks is lower than that bank and must own the gauge.
  const inside=await check(`var oldX=player.x,oldY=player.y, rim=(SKY_ROWS+18)*TILE;
    player.x=(DECK_CENTER_COL-6)*TILE+105;player.y=rim+16;
    castRig.survey=null;castRig.aim=null;castMeasure();
    var view=castRig.survey;
    player.x=oldX;player.y=oldY;castRig.survey=null;castMeasure();
    return !!view && view.top>=rim-8 && view.volume<=5300 && view.capacity>0;`);
  assert(inside,'survey stays on the basin from inside');
  console.log('PASS stepped mould, solidification, inside survey, CPU and GPU boundary masks');
  for(const type of [4,3,4]){
    await page.keyboard.press('4');
    assert.equal(await run('castRig.type'),type);
  }
  await page.mouse.move(...point);await page.mouse.down();
  await wait('castActive>400');await page.mouse.up();
  await page.waitForTimeout(1600);
  const filled=await state();
  assert.equal(filled[3]+filled[6],1850);
  assert.equal(filled[7],0);
  const parked=await check(`
    var keep=cam.x;
    cam.x+=2200;mineralLiquidClock=0;mineralLiquidTick(0);
    var saved=[castActive,Object.values(castParked).reduce((s,q)=>s+q.length/3,0)];
    cam.x=keep;mineralLiquidClock=0;mineralLiquidTick(0);
    return [saved,castActive];`);
  assert.deepEqual(parked,[[0,filled[3]],filled[3]]);
  assert(await check("SAVE_DISABLED=false;return saveNow('manual');"));
  await boot(query);await wait('castActive>0');
  assert.deepEqual(await state(),filled);
  console.log('PASS mineral selection, storage, offscreen return, save and browser reload');
  const recovered=await check(`var c=DECK_CENTER_COL-6,r=SKY_ROWS+18;
    var counts=liquidToolExtract((c+2.5)*TILE,r*TILE+19,67,600,{ry:61,fromX:(c+2.5)*TILE,fromY:r*TILE});
    for(var i=0;i<counts.length;i++) siphon.tank[i]+=counts[i];
    return counts;`);
  assert(recovered[4]>50);
  const take=await state();assert.equal(take[3]+take[6],1850);
  const injected=await check(`var c=DECK_CENTER_COL-6,r=SKY_ROWS+18;
    var n=liquidToolEmit(3,450,(c-2)*TILE,r*TILE-25,0,75,true);
    siphon.tank[3]-=n;return n;`);
  assert(injected>0);
  await wait('castLost>0');
  const leak=await state();
  assert.equal(leak[3]+leak[5]+leak[6]+leak[7],3100);
  console.log('PASS Scoop collection and localized seepage');
  const broken=await check(`var c=DECK_CENTER_COL-4,r=SKY_ROWS+20;
    for (var j=0;j<5;j++) {
      world[r+j][c]=null; liquidWakeForDig(r+j,c); invalidateTerrainAround(r+j,c);
    }
    castTick(1/60);return castMelt.particles.filter(p=>!p.solid).length;`);
  assert(broken>0);
  await wait('castMelt.particles.some(p=>p.y>(SKY_ROWS+20)*TILE+8)');
  console.log('PASS breach and falling iron');
  assert.deepEqual(errors,[]);
}

(async()=>{
  const browser=await chromium.launch({
    executablePath:path.join(require('node:os').homedir(),'.local/bin/agent-chrome-for-testing'),
    args:['--enable-unsafe-webgpu','--use-angle=metal','--mute-audio']
  });
  try {await test(browser);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
