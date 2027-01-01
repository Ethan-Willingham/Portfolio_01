// Run after build-sluice.sh with Playwright Core. Only the disposable test
// origin can seed a regular (non-dev) rig and inspect its save.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');
const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:30711';
const bundle = fs.readFileSync(path.join(root, 'js/sluice.js'), 'utf8');
const end = bundle.lastIndexOf('})();');
assert(end > 0);
const body = bundle.slice(0,end) + 'window.__counter = code => eval(code);\n' + bundle.slice(end);
const park = `player.x=player.renderX=(nearestTownStationCol()+.5)*TILE-PLAYER_W/2;
  player.y=player.renderY=DECK_ROW*TILE-PLAYER_H;
  player.onGround=true;player.vx=player.vy=0;cam.snap=true;`;

async function check(browser, mobile) {
  const page = await browser.newPage(mobile ? {
    viewport:{width:568,height:320}, isMobile:true, hasTouch:true,
    userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'
  } : {viewport:{width:1280,height:800}});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if (url.origin!==origin) return route.fulfill({status:204});
    if (url.pathname==='/js/sluice.js') return route.fulfill({contentType:'text/javascript',body});
    const file = path.resolve(root,'.'+decodeURIComponent(url.pathname));
    if (!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()) return route.fulfill({status:404});
    return route.fulfill({path:file});
  });
  const game = code => page.evaluate(code=>window.__counter(code),code);
  const ready = async () => {
    await page.waitForFunction(()=>window.__bootErr||document.querySelector('#game-intro')?.dataset.state==='ready',null,{timeout:90000});
    assert.equal(await page.evaluate(()=>window.__bootErr||''),'');
    await page.waitForFunction(()=>window.__counter && window.__counter('p3UI && siphonAvailable()'),null,{timeout:60000});
    assert.equal(await game('isMobile'),mobile);
  };
  const action = key => page.locator('[data-hc="'+key+'"]').first();
  const part = id => page.locator('.store-rack button:has([data-part="'+id+'"])');
  const use = button => mobile ? button.tap() : button.click();
  const levels = '[money,upgrades.drillLevel,upgrades.cargoLevel,upgrades.fuelLevel,maxCargo,maxFuel]';
  await page.goto(origin+'/grand-motherload.html');
  await ready();
  // Open in the same tick as parking so the fixture never relies on a
  // physics frame to land the tracks or begin a new transaction.
  await game(park+"player.hull=56;money=50;cargo=['gold','copper','coal'];storeVisit()");
  assert.equal(await game('p3Pane'),'counter');
  const repair=action('store-repair');
  assert.equal(await repair.locator('strong').textContent(),'Buy $11');
  assert.ok((await repair.boundingBox()).height>=44);
  await use(action('store-keep-coal:regular'));
  assert.equal(await action('store-sell').textContent(),'Sell for $212');
  assert(await part('drill').isDisabled());
  assert(await part('cargo').isDisabled());
  assert.equal(await part('fuel').locator('strong').textContent(),'Buy $50');
  await game("window.slip=p3El.desk.querySelector('.store-sheet')");
  assert(await page.locator('.store-rack button').evaluateAll(buttons=>{
    const pane = document.querySelector('.store-counter').getBoundingClientRect();
    return buttons.length===3 && buttons.every(b=>{
      const r = b.getBoundingClientRect();
      return r.top>=pane.top && r.bottom<=pane.bottom && r.height>=44 && r.right<=pane.right;
    });
  }), 'all offers fit before buying');
  await use(part('fuel'));
  assert.deepEqual(await game(levels),[0,1,1,2,5,90]);
  assert(await repair.isDisabled());
  await game("p3Action('store-repair')");
  assert.deepEqual(await game('[player.hull,money]'),[56,0],'an upgrade does not heal the rig');
  assert(await game("p3Pane==='counter'&&slip.isConnected&&storeKeep.has('coal:regular')"));
  assert.equal(await action('store-sell').textContent(),'Sell for $212');
  assert.equal(await page.locator('.store-rack button:enabled').count(),0);

  await use(action('store-sell'));
  assert(await repair.isEnabled(),'selling makes the repair affordable');
  await game("window.paid=p3El.desk.querySelector('.store-paid')");
  assert.equal(await page.locator('.store-paid strong').textContent(),'+$212');
  assert.equal(await part('drill').locator('strong').textContent(),'Buy $85');
  if (mobile) await use(part('drill'));
  else { await part('drill').focus(); await page.keyboard.press('Enter'); }
  assert(await game("p3Pane==='counter'&&paid.isConnected&&storeTicket.total===212"));
  assert.match(await page.locator('.store-note').textContent(),/Workshop Wheel installed for \$85/);
  assert.equal(await page.locator('[data-store-cash]').textContent(),'$127');
  assert(await part('drill').isDisabled());
  await use(part('cargo'));
  assert.deepEqual(await game(levels),[32,2,2,2,9,90]);
  assert.deepEqual(await game('[p3Pane,p3.oreSales,cargo,paid.isConnected]'),['counter',212,['coal'],true]);
  assert.equal(await page.locator('[data-store-cash]').textContent(),'$32');
  assert.equal(await game('player.hull'),56);
  if(mobile) await use(repair);
  else {await repair.focus();await page.keyboard.press('Enter');}
  await game("p3Action('store-repair')");
  assert.deepEqual(await game('[player.hull,money,cargo,paid.isConnected]'),[100,21,['coal'],true]);
  assert.equal(await page.locator('[data-store-cash]').textContent(),'$21');
  assert.equal(await page.locator('.store-hull').textContent(),'Hull 100%');
  assert.match(await page.locator('.store-note').innerText(),/Hull repaired for \$11/);
  await page.waitForFunction(()=>window.__counter('!saveJob&&!saveAgain&&saveLastMoney===21'));
  await page.reload();
  await ready();
  assert.deepEqual(await game(levels),[21,2,2,2,9,90]);
  assert.equal(await game('player.hull'),100);
  assert.deepEqual(await game('[p3.oreSales,cargo]'),[212,['coal']]);

  // A Workshop preview is only a preview. A counter order is only valid
  // for the offered level, while parked, and for a part on the rack.
  await game(park+'money=50000;storeVisit()');
  assert(await game("storeSealed('scoop')"),'counter purchases left the delivery sealed');
  await use(action('store-rig'));
  assert(await game("!storeSealed('scoop') && !upgrades.scoopLevel && money===50000"),'opening the crate stays free');
  await use(action('part-drill'));
  await use(action('drill-5'));
  assert(await action('order').isDisabled());
  await game("p3Action('order')");
  await use(action('store-counter'));
  const old = await part('drill').getAttribute('data-hc');
  await use(part('drill'));
  await game("p3Action('"+old+"');p3Action('store-fit-scoop-1');player.onGround=false;player._groundWas=false;p3Action('store-fit-drill-4')");
  assert.deepEqual(await game('[money,upgrades.drillLevel,upgrades.scoopLevel,p3Pane]'),[49725,3,0,'counter']);
  await game(park+'upgrades.drillLevel=shop.drill.length-1;storeVisit()');
  await use(part('drill'));
  assert(await part('drill').isDisabled());
  assert.equal(await part('drill').locator('strong').textContent(),'Fitted');
  // The Workshop still fits the selected part on its own tab.
  await use(action('store-rig'));
  await use(action('part-fuel'));
  await use(action('order'));
  assert.deepEqual(await game('[p3Pane,upgrades.fuelLevel,maxFuel]'),['rig',3,135]);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS',mobile?'landscape touch':'mouse and keyboard','counter purchases, receipt, saved rig and tier guards');
}

(async()=>{
  const executablePath = process.env.CHROME || path.join(require('node:os').homedir(),'.local/bin/agent-chrome-for-testing');
  const browser = await chromium.launch({executablePath,args:['--enable-unsafe-webgpu','--use-angle=metal','--disable-gpu-sandbox','--mute-audio']});
  try { await check(browser,false); await check(browser,true); }
  finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
