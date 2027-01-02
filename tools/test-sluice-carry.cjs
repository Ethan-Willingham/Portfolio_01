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

async function test(browser,mobile) {
  const page = await browser.newPage(mobile?{viewport:{width:844,height:390},hasTouch:true,isMobile:true,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1'}:{viewport:{width:1280,height:800}});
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
  const wait = code=>page.waitForFunction(s=>window.castCheck && castCheck(s),code,{timeout:20000});
  async function boot(){
    await page.goto(origin+'/grand-motherload.html?carry=1&'+query,{waitUntil:'domcontentloaded'});
    await wait("introPhase==='done' && !SluiceLoading.active() && siphonAvailable() && carryBodies.length+castActive>0");
    assert.equal(await run('!!(liquidWGPU && liquidWGPU.simActive)'),!cpu);
    await page.waitForTimeout(360);
  }
  const point=(x,y)=>check(`var b=canvas.getBoundingClientRect();
    return [b.x+((DECK_CENTER_COL-5.5)*TILE+(${x})-cam.x)*worldScale,
            b.y+((SKY_ROWS+18)*TILE+(${y})-cam.y)*worldScale];`);
  const quantity=()=>run(`[castMelt.particles.length,castActive+castLost+
    Object.values(castParked).reduce((n,a)=>n+a.length/3,0)+carryBodies.reduce((n,b)=>n+b.cargoCount,0)]`);
  const position=()=>run('carryBodies.map(b=>[b.id,b.x,b.y,b.angle,b.parts.length,b.cargoCount,b.stowed])');
  const cd=await page.context().newCDPSession(page);
  async function touch(type,pt){
    await cd.send('Input.dispatchTouchEvent',{type:'touch'+type,touchPoints:pt?[{x:pt[0],y:pt[1],id:1}]:[]});
  }
  const down=async p=>mobile?touch('Start',p):(await page.mouse.move(...p),await page.mouse.down());
  const move=async p=>mobile?touch('Move',p):page.mouse.move(...p);
  const up=()=>mobile?touch('End'):page.mouse.up();
  const click=id=>mobile?page.locator('#hc-'+id).tap():page.locator('#hc-'+id).click();
  const delay=t=>page.waitForTimeout(t);
  await page.addInitScript(()=>{
    localStorage.setItem('sluice.hollow.v5.a','reserved mine');
    localStorage.setItem('sluice.hollow.v5.b','reserved backup');
  });
  await boot();
  assert.deepEqual(await quantity(),[240,1278]);
  assert(await run("SAVE_KEY_A==='sluice.carry.v1.a' && SAVE_KEY_B==='sluice.carry.v1.b'"));
  const pt=await point(-77,-3),scale=await run('worldScale');
  await down(pt);
  for(let i=1;i<=40;i++){
    const t=.5-.5*Math.cos(i/40*Math.PI);
    await move([pt[0],pt[1]-scale*61*t]);await delay(16);
  }
  await wait('carryGrip && carryGrip.body.y<(SKY_ROWS+18)*TILE-50');
  assert.equal(await run('carryGrip.body.parts.length'),130);
  assert.equal(await run('carryBodies.length'),1);
  assert((await run('carryGrip.body.cargoCount'))>=850);
  assert.deepEqual(await quantity(),[240,1278]);
  // A second finger can secure the first finger's load while still held.
  if (mobile) {
    const b=await page.locator('#hc-pack').boundingBox();
    assert(b.height>=44 && b.width>=44);
    const first={x:pt[0],y:pt[1]-61*scale,id:1};
    await cd.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[first,{id:2,x:b.x+b.width/2,y:b.y+b.height/2}]});
    await cd.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  } else {
    await page.keyboard.press('6');await up();
  }
  await wait('!!carryRack && !carryGrip');
  const packed=await position();
  assert(packed[0][6] && packed[0][5]>0);
  assert(await run("saveNow('manual')"));
  assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('sluice.hollow.v5.a'),localStorage.getItem('sluice.hollow.v5.b'),localStorage.getItem('sluice.valley.started')]),['reserved mine','reserved backup',null]);
  await boot();
  assert.deepEqual(await position(),packed);
  assert.deepEqual(await quantity(),[240,1278]);
  console.log('PASS lift, pack, reload, isolated campaign slots and particle accounting');
  await click('pack');
  const blocked=await point(-71,26);
  await down(blocked);await up();
  assert(await run('!!carryRack && !carryGhost.valid'));
  await down(await point(-68,-16));await up();
  await wait('!carryRack && !carryGhost && carryBodies[0].sleep && !carryBodies[0].cargoCount');
  const placed=await position();
  assert.notEqual(placed[0][1],packed[0][1]);
  assert.deepEqual(await quantity(),[240,1278]);
  await wait('!saveJob && !saveAgain && carrySaveDelay<=0');
  await boot();assert.deepEqual(await position(),placed);
  console.log('PASS refused rock placement, successful set-down and saved pose');
  const edge=await point(-68,-3);
  await down(edge);
  for(let i=1;i<=24;i++){await move([edge[0],edge[1]-i*2.4*scale]);await delay(18);}
  await wait('!!carryGrip && carryGrip.body.cargoCount>0');
  for(let i=0;i<5;i++)await page.keyboard.press(']');
  await wait('carryGrip.body.angle>.9 && carryGrip.body.cargoCount<600');
  await page.keyboard.press('0');await delay(500);await up();
  await wait('!carryGrip && carryBodies[0].sleep');
  assert.deepEqual(await quantity(),[240,1278]);
  console.log('PASS tilt, spill, level and release with conserved mass');
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const browser=await chromium.launch({
    executablePath:path.join(require('node:os').homedir(),'.local/bin/agent-chrome-for-testing'),
    args:['--enable-unsafe-webgpu','--use-angle=metal','--mute-audio']
  });
  try {await test(browser,false);if(!cpu)await test(browser,true);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
