// Run with Node and playwright-core. Use an isolated browser and a disposable
// origin. Only this test response can inspect the private game state.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:28493';
const pageURL = origin + '/grand-motherload.html';
const executablePath = process.env.CHROME || path.join(require('node:os').homedir(), '.local/bin/agent-chrome-for-testing');
const bundle = fs.readFileSync(path.join(root, 'js/sluice.js'), 'utf8');
const end = bundle.lastIndexOf('})();');
assert.ok(end > 0);
const instrumented = bundle.slice(0, end) + 'window.__testDev = code => eval(code);\n' + bundle.slice(end);

async function test(browser) {
  const page = await browser.newPage({viewport:{width:1366,height:820}});
  const errors = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  page.on('console', msg => { if(msg.type()==='error') console.error(msg.text().slice(0,300)); });
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.fulfill({status:204});
    if (url.pathname === '/js/sluice.js') return route.fulfill({contentType:'text/javascript',body:instrumented});
    const file = path.resolve(root, '.' + url.pathname);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
    return route.fulfill({path:file});
  });
  const game = code => page.evaluate(c => window.__testDev(c), code);
  const wait = code => page.waitForFunction(c => window.__testDev && window.__testDev(c), code,{timeout:30000});
  const press = key => page.keyboard.press(key);
  const ready = async () => {
    await page.waitForFunction(() => window.__bootErr || document.querySelector('#game-intro')?.dataset.state==='ready',null,{timeout:90000});
    assert.equal(await page.evaluate(()=>window.__bootErr || ''),'');
    await wait("introPhase==='done' && !gamePaused");
  };
  const full = async label => {
    const state = await game(`({devMode,money,maxCargo,maxFuel,bulk:paydirtCapacity(),capacity:siphon.capacity,
      fitted:p3Parts().filter(r=>r.level!==r.top).map(r=>r.id),count:p3Parts().length,
      stocks:[teleporters,balloons,bombsSmall,bombsLarge,reserveFuel,p3.shells,watch.plates],
      floors:[99,99,99,99,RESERVE_FUEL_MAX,99,99],coil:watch.guard,rig:upgrades.drillLevel,
      complete:player.hull===getMaxHull()&&player.fuel>maxFuel-1&&p3.pump===3&&p3.recall&&p3.signal&&
        millOpenForTrade()&&bathsOpenForTrade()&&paydirt.trays===5&&
        RIG_EXHAUST_CATALOG.every(d=>rigExhaustIsOwned(d.id))&&Object.keys(bathStones).every(k=>bathHouse.bought[k])&&
        ['echo','root','sight','mend','turbine','crossed'].every(k=>valley.found[k])})`);
    assert.ok(state.devMode && state.complete && state.money>=999999,JSON.stringify(state));
    assert.deepEqual(state.fitted,[]);
    assert.ok(state.count>=13 && state.stocks.every((n,i)=>n>=state.floors[i]));
    assert.deepEqual([state.rig,state.coil,state.maxCargo,state.maxFuel,state.bulk,state.capacity],[7,3,29,330,360,38000]);
    console.log('PASS',label,state.count,'parts fitted');
  };
  const normal = async () => {
    assert.deepEqual(await game('[devMode,upgrades.drillLevel,upgrades.scoopLevel,maxCargo,p3.pump,p3.shells,p3.recall,p3.signal,paydirt.trays,watch.guard,!!valley.found.sight,money,bombsSmall,!!bathHouse.bought.rare,rigExhaustSave().owned.length,siphon.tank[2],cargo.length]'),
      [false,2,0,5,0,7,0,0,3,0,false,321,2,false,1,123,1]);
  };
  await page.goto(pageURL);
  await ready();
  assert.ok(await game('!devMode && upgrades.drillLevel===1 && !upgrades.scoopLevel && !millOpenForTrade() && !bombsSmall'));
  await game("upgrades.drillLevel=2;money=321;bombsSmall=2;p3.shells=7;siphon.tank[2]=123;cargo=[{type:'gold',shiny:true}];saveNow('manual')");
  await normal();
  await press('Backquote');
  await full('backtick');
  assert.deepEqual(await game('[siphon.tank[2],cargo.length,p3.oreSales,seamComplete]'),[123,1,0,false]);
  await press('f');assert.ok(await game('siphon.equipped'));
  await press('x');assert.ok(await game('!siphon.equipped&&p3Jet.armed'));
  await press('c');assert.ok(await game('p3Jet.cooling'));
  await press('x');
  await press('k');await wait("p3Pane==='defense'");
  assert.ok(await game('watchCrewList().length && !watchIssue("coil",watchRecipe("coil"),watchCrewList()[0])'));
  await press('Escape');
  await game('bombsSmall=0;teleporters=0;player.hull=1;player.fuel=2');
  await wait('bombsSmall>=99&&teleporters>=99&&player.hull===getMaxHull()&&player.fuel>329');
  console.log('PASS Scoop, jet, chiller, defense and supplies');
  await press('Backquote');await normal();
  await press('Backquote');
  await game('player.x=player.renderX=(nearestTownStationCol()+.5)*TILE-PLAYER_W/2;player.y=player.renderY=DECK_ROW*TILE-PLAYER_H;player.onGround=true;player.vx=player.vy=0;cam.snap=true;storeVisit();');
  assert.equal(await game('p3Pane'),'counter');
  await page.locator('[data-hc="store-rig"]').click();
  await wait("p3Pane==='rig'");
  assert.ok((await page.locator('#hc-desk').innerText()).match(/Fully upgraded/i));
  await page.locator('[data-hc="part-cargo"]').click();
  await press('Escape');
  console.log('PASS Workshop opens with completed drill and cargo racks');
  await press('Shift+y');
  assert.ok(await game('cargoUsed()<=maxCargo&&cargo.length>1'));
  assert.ok(await game("saveNow('manual')"));
  const saved = await game(`(function(){
    var s=saveLoadEnvelope();
    return [s.profile.upgrades.drillLevel,s.profile.money,s.profile.bombsSmall,s.creek.pump,s.paydirt.trays,
      s.creek.shells,s.profile.rigExhaust.owned.length,!!s.valley.found.sight,s.cargo.length];
  })()`);
  assert.deepEqual(saved,[2,321,2,0,3,7,1,false,1]);
  await page.reload();await ready();
  await full('persisted preference and loaded save');
  await press('Backquote');await normal();
  console.log('PASS saved equipment restored on exit');
  await page.goto(pageURL+'?dev=1&nosave=1');await ready();
  await full('URL start');
  assert.ok(await game('!cargo.length && siphon.tank[0]>0 && siphonTotal()<siphon.capacity && !upgrades.pumpLevel'));
  assert.equal(await game("localStorage.getItem('sluice_devmode')"),'0');
  await press('x');await press('c');
  assert.ok(await game(`(function(){
    var water=siphon.tank[0];
    p3Jet.pointer=1;p3JetTick(.02);p3Jet.pointer=null;
    return siphon.flow>0 && siphon.tank[0]===water;
  })()`));
  await press('x');
  await press('v');await wait("bathMode && !bathFading && introPhase==='done'");
  await press('Backquote');assert.ok(await game('!devMode&&!upgrades.scoopLevel'));
  await press('Backquote');await full('bathhouse toggle');
  await press('v');await wait("!bathMode && !bathFading && introPhase==='done'");
  await press('Escape');
  await page.locator('#gm-new-game-btn').click();
  await page.locator('#gm-restart-btn').click();
  await ready();
  await full('new game');
  // Switch during a wash. A superseded GPU bed must release its resources
  // and any late callback must leave the new tray count and pan alone.
  await game('paydirt.stored.topsoil=31; paydirt.water=WASH_CAPACITY; paydirtStart();');
  await wait('washBed && (washBed.ready || washBed.error)');
  assert.deepEqual(await game(`(function(){
    var bed=washBed, pan=paydirt.pending, rolls=JSON.stringify(paydirt.rollCounts);
    setDevMode(false);
    var lower=paydirt.trays;
    setDevMode(true);
    paydirtAdvance(.016);
    return [bed.retired, bed.ready, lower, washBed.trays.length, pan===paydirt.pending, rolls===JSON.stringify(paydirt.rollCounts)];
  })()`),[true,false,3,5,true,true]);
  console.log('PASS switching trays retires the old wash and preserves the pan');
  await page.setViewportSize({width:844,height:390});
  await page.locator('#hc-scoop').click();
  assert.ok(await game('siphon.equipped'));
  await page.locator('#gmDevPanelsBtn').click();
  await page.locator('#gmDevOffBtn').click();
  assert.ok(await game('!devMode&&!money&&!reserveFuel&&!p3.pump&&!upgrades.scoopLevel&&!millOpenForTrade()'));
  assert.deepEqual(errors,[]);
  console.log('PASS clean starter, no page exceptions');
}
(async()=>{
  const browser=await chromium.launch({executablePath, headless:true,args:['--enable-unsafe-webgpu','--use-angle=metal','--disable-gpu-sandbox']});
  try {await test(browser);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
