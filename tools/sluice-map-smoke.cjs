// Run after ./build-sluice.sh with Node and playwright-core.
// Exercise the shipped bundle, including real touch pointers, in a fresh mine.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {chromium} = require('playwright-core');

const root = path.resolve(__dirname, '..');
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css',
  '.woff2':'font/woff2', '.png':'image/png', '.jpg':'image/jpeg', '.webp':'image/webp',
  '.m4a':'audio/mp4', '.wav':'audio/wav'};
const server = http.createServer((req, res) => {
  const file = path.resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  const type = types[path.extname(file)];
  if (!file.startsWith(root + path.sep) || !type) return res.writeHead(404).end();
  res.setHeader('Content-Type', type);
  fs.createReadStream(file).on('error', () => res.writeHead(404).end()).pipe(res);
});

async function check(browser, touch) {
  const viewport = touch ? {width:844, height:390} : {width:1280, height:800};
  const page = await browser.newPage({viewport, isMobile:touch, hasTouch:touch});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**', route => route.fulfill({status:204}));
  await page.goto('http://127.0.0.1:' + server.address().port + '/grand-motherload.html?nosave=1',
    {waitUntil:'domcontentloaded'});
  await page.waitForFunction(() => window.__bootErr || document.querySelector('#game-intro')?.dataset.state === 'ready',
    null, {timeout:90000});
  assert.equal(await page.evaluate(() => window.__bootErr || ''), '');
  page.setDefaultTimeout(6000);
  const mini = page.locator('#hc-minimap');
  const map = page.locator('.hc-window.valley #valley-paper');
  const notes = page.locator('.hc-window.valley article');
  const press = key => page.keyboard.press(key);
  const act = button => touch ? button.tap() : button.click();
  const tool = id => act(page.locator('[data-hc="map-' + id + '"]'));
  const rig = () => page.evaluate(() => window.__sluiceSave._test.playerPos());
  const hidden = {state:'hidden'};
  await mini.waitFor();
  if (!touch) {
    await press('h');
    await mini.waitFor(hidden);
    await press('h');
  }
  await act(mini);
  await map.waitFor();
  const start = await rig();
  await mini.waitFor(hidden);

  // Compare the painted survey, independent of the map camera implementation.
  async function survey() {
    return map.evaluate(async canvas => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const thumb = document.createElement('canvas');
      thumb.width = 96;
      thumb.height = 54;
      thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
      return thumb.toDataURL();
    });
  }
  await tool('rig');
  const near = await survey();
  await tool('fit');
  const whole = await survey();

  assert.notEqual(whole, near, 'whole valley and rig are distinct views');
  await act(map);
  const detail = await survey();
  assert.ok(detail !== whole && detail !== near, 'select a distant spot from the overview');
  await tool('rig');
  assert.equal(await survey(), near, 'recenter after inspecting a distant spot');
  const box = await map.boundingBox();
  const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
  let before = await survey();
  assert.ok(whole !== before, 'return to rig leaves overview');
  if (touch) {
    const session = await page.context().newCDPSession(page);
    const send = (type, ...xs) => session.send('Input.dispatchTouchEvent',
      {type, touchPoints:xs.map((x, id) => ({x, y, id}))});
    await send('touchStart', x - 36, x + 36);
    await send('touchMove', x - 80, x + 80);
    await send('touchEnd');
    assert.ok(await survey() !== before, 'pinch zoom');
    before = await survey();
    await send('touchStart', x);
    await send('touchMove', x + 90);
    await send('touchEnd');
    assert.ok(await survey() !== before, 'touch pan');
    await page.setViewportSize({width:390, height:844});
    await page.locator('#gm-rotate-screen').waitFor();
    await page.setViewportSize(viewport);
    await page.locator('#gm-rotate-screen').waitFor(hidden);
    await map.waitFor();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -260);
    assert.ok(await survey() !== before, 'wheel zoom');
    before = await survey();
    await page.mouse.down();
    await page.mouse.move(x + 150, y - 36, {steps:5});
    await page.mouse.up();
    assert.ok(await survey() !== before, 'mouse pan');
    before = await survey();
    await press('ArrowRight');
    assert.notEqual(await survey(), before, 'pan with arrow keys');
    await press('Home');
    assert.equal(await survey(), near, 'Home returns to the rig');
    await press('=');
    assert.notEqual(await survey(), near, 'zoom by keyboard');
  }
  await tool('notes');
  await notes.waitFor();
  await tool('notes');
  await notes.waitFor(hidden);
  assert.deepEqual(await rig(), start, 'viewing the map preserves position, hull and fuel');
  if (touch) await act(page.locator('.hc-window.valley [data-hc="close"]'));
  else {
    await press('Escape');
    await mini.waitFor();
    await press('m');
    await map.waitFor();
    await press('m');
  }
  await mini.waitFor();
  const image = () => mini.locator('canvas').evaluate(canvas => canvas.toDataURL());
  const parked = await image();
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(x => window.__sluiceSave._test.playerPos().x > x + 1, start.x);
  await page.waitForFunction(before => document.querySelector('#hc-minimap canvas').toDataURL() !== before, parked);
  await page.keyboard.up('ArrowRight');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS', touch ? 'touch landscape and rotation' : 'mouse and keyboard', 'valley map');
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
