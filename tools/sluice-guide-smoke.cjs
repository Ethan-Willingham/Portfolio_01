// Run after ./build-sluice.sh with Node and playwright-core.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright-core');

// Observe the actual arrow draw calls and lower the tank in the test tab.
// Leave the game files, movement, refueling and save mechanism untouched.
const root = path.resolve(__dirname, '..');
const bundle = fs.readFileSync(path.join(root, 'js/sluice.js'), 'utf8');
const end = bundle.lastIndexOf('})();');
assert.ok(end > 0);
const probe = `
  var guideTest = window.__guideTest = {
    get mode() { return p3Guide; },
    get learned() { return p3.pumpLearned; },
    arrows:0,
    get skipped() { return tutorialDone && p3.hints; },
    get saved() { return saveLastWallMs; },
    // Release on the first frame over the stripes. Waiting for a round
    // trip to the Node process can carry the rig across the entire bay.
    park(atStore) {
      if (atStore ? !atStoreCounter() : !playerOnPumpPad()) return false;
      keys.ArrowLeft = dpad.left = keys.ArrowRight = dpad.right = false;
      return true;
    },
    low() { player.fuel = maxFuel * .20; },
    nextTrip() {
      player.x = player.renderX = sluiceOutletX() - PLAYER_W/2;
      player.y = player.renderY = DECK_ROW*TILE - PLAYER_H;
      player.vx = player.vy = 0;
      cam.snap = true;
      this.low();
    },
    damage() { player.hull = 18; money = 25; },
    get rig() { return [player.hull,money]; },
    get time() { return p3.played; },
    steer(direction) {
      var box = canvas.getBoundingClientRect();
      return {x:box.left + DPAD_CX + direction * DPAD_SIZE * .55, y:box.top + DPAD_CY};
    }
  };
  var drawOriginal = drawFuelArrow;
  drawFuelArrow = function(x, y, angle) {
    drawOriginal(x, y, angle);
    if (introPhase !== 'done' || p3Guide !== 'fuel') return;
    guideTest.arrows++;
    if (x >= 0 && x < viewW && y >= 0 && y < viewH && isFinite(angle)) {
      if (Math.abs(angle) < .1) guideTest.rightward = true;
      if (Math.abs(angle - Math.PI/2) < .1) guideTest.downward = true;
    }
  };
`;
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.woff2':'font/woff2', '.woff':'font/woff', '.png':'image/png', '.jpg':'image/jpeg',
  '.webp':'image/webp', '.m4a':'audio/mp4', '.wav':'audio/wav'};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  const type = types[path.extname(file)];
  if (!file.startsWith(root + path.sep) || !type) return res.writeHead(404).end();
  res.setHeader('Content-Type', type);
  if (url.pathname === '/js/sluice.js') return res.end(bundle.slice(0, end) + probe + bundle.slice(end));
  fs.createReadStream(file).on('error', () => res.writeHead(404).end()).pipe(res);
});

async function check(browser, touch) {
  const viewport = touch ? {width:844, height:390} : {width:1280, height:800};
  const page = await browser.newPage({viewport, isMobile:touch, hasTouch:touch});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**', route => route.fulfill({status:204}));
  const ready = () => page.locator('#hc-minimap').waitFor({timeout:90000});
  const skip = page.locator('#hc-cue #hc-skip');
  const cue = pattern => page.locator('#hc-instruction').filter({hasText:pattern}).waitFor();
  await page.goto('http://127.0.0.1:' + server.address().port + '/grand-motherload.html',
    {waitUntil:'domcontentloaded'});
  await ready();
  page.setDefaultTimeout(30000);
  await page.waitForFunction(() => __guideTest.mode === 'dig');
  assert.equal(await skip.innerText(), 'I’ve played before');
  if (touch) assert.ok((await skip.boundingBox()).height >= 44, 'touch target');
  const before = await page.evaluate(() => __guideTest.saved);
  if (touch) await skip.tap();
  else await skip.click();
  await skip.waitFor({state:'hidden'});
  await page.waitForFunction(t => __guideTest.saved > t, before);
  await page.reload({waitUntil:'domcontentloaded'});
  await ready();
  assert.ok(await page.evaluate(() => __guideTest.skipped && !__guideTest.mode), 'skip survives reload with hints enabled');
  assert.ok(await skip.isHidden());

  await page.evaluate(() => {
    const hint = document.getElementById('hc-instruction');
    new MutationObserver(() => {
      if (/Refueling.*%/.test(hint.innerText) && !__guideTest.mode) __guideTest.filling = true;
    }).observe(hint, {childList:true});
    __guideTest.low();
  });
  await page.waitForFunction(() => __guideTest.mode === 'fuel' && (__guideTest.rightward || __guideTest.downward));
  if (touch) assert.ok(await page.evaluate(() => __guideTest.rightward), 'off-screen pumps are to the right');
  await cue(/Park on the stripes for free fuel/);
  const priorSave = await page.evaluate(() => __guideTest.saved);
  const session = touch && await page.context().newCDPSession(page);
  async function drive(atStore) {
    const key = atStore ? 'ArrowLeft' : 'ArrowRight';
    if (touch) await session.send('Input.dispatchTouchEvent',
      {type:'touchStart', touchPoints:[await page.evaluate(d => __guideTest.steer(d), atStore ? -1 : 1)]});
    else await page.keyboard.down(key);
    await page.waitForFunction(store => __guideTest.park(store), atStore);
    if (touch) await session.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
    else await page.keyboard.up(key);
  }
  await drive(false);
  await cue(/Tank full/);
  assert.ok(await page.evaluate(() => __guideTest.filling), 'hose connects and replaces the arrow with progress');
  assert.ok(await page.evaluate(() => __guideTest.downward), 'points down into the bay');
  assert.equal(await page.evaluate(() => __guideTest.mode), '');
  assert.equal(await page.locator('#hc-fuel').innerText(), '100%');
  await page.evaluate(() => __guideTest.damage());
  if (touch) await page.setViewportSize({width:568,height:320});
  await drive(true);
  await page.locator('#hc-rig').waitFor();
  const stop=await page.evaluate(() => __guideTest.time);
  await page.waitForFunction(t => __guideTest.time > t+3,stop);
  assert.deepEqual(await page.evaluate(() => __guideTest.rig),[18,25],'waiting by the store does nothing');
  assert.doesNotMatch(await page.locator('#hc-instruction').textContent(), /repair/i);
  if(touch) await page.locator('#hc-rig').tap();
  else await page.keyboard.press('e');
  const repair=page.locator('[data-hc="store-repair"]');
  await repair.waitFor();
  assert.deepEqual(await page.evaluate(() => __guideTest.rig),[18,25],'opening the counter is free and leaves damage');
  assert.match(await repair.innerText(),/Buy \$21/);
  if(touch) await repair.tap();
  else await repair.click();
  assert.deepEqual(await page.evaluate(() => __guideTest.rig),[100,4]);
  await page.waitForFunction(t => __guideTest.learned && __guideTest.saved > t, priorSave);
  await page.reload({waitUntil:'domcontentloaded'});
  await ready();
  assert.ok(await page.evaluate(() => __guideTest.learned), 'pump lesson survives reload');
  assert.deepEqual(await page.evaluate(() => __guideTest.rig),[100,4],'payment and repair survive reload');
  await page.evaluate(() => __guideTest.nextTrip());
  await page.locator('#hc-fuel.lit').filter({hasText:'20%'}).waitFor();
  assert.equal(await page.evaluate(() => __guideTest.mode), '');
  assert.equal(await page.evaluate(() => __guideTest.arrows), 0, 'second low tank only lights the gauge in town');
  assert.doesNotMatch(await page.locator('#hc-instruction').textContent(), /stripes|free fuel/i);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', touch ? 'landscape touch' : 'desktop', 'skip, first fuel arrow, refill, reload later low tank and purchased hull repair');
}

(async () => {
  const executablePath = process.platform === 'darwin'
    ? path.join(require('node:os').homedir(), '.local/bin/agent-chrome-for-testing')
    : process.env.CHROME || chromium.executablePath();
  const browser = await chromium.launch({executablePath, args:['--enable-unsafe-webgpu', '--use-angle=metal', '--mute-audio']});
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await check(browser, false);
    await check(browser, true);
  } finally {
    server.close();
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
