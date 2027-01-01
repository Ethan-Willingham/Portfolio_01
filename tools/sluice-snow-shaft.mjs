// node tools/sluice-snow-shaft.mjs [--mobile | --cpu]
// Exercise the practice start without replacing the rig, terrain or grain solver.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const cpu = process.argv.includes('--cpu'), mobile = cpu || process.argv.includes('--mobile');
let playwright;
try { playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); }
catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || process.env.PLAYWRIGHT_MODULE) throw error;
  playwright = require(join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
}

// Observe the first landing before applying input. Count real grains only
// in the cut, since the weather outside can still add snow to the valley.
async function trial(touch) {
  const col = DECK_CENTER_COL - 69, row = SKY_ROWS + 14, floor = row * TILE;
  const next = () => new Promise(requestAnimationFrame);
  const read = () => {
    const feet = player.y + PLAYER_H;
    let above = 0, count = 0, up = 0;
    for (let i = 0; i < liquidCount; i++) {
      if (liquidType[i] !== 5 || isSandGrain(i) || Math.floor(liquidX[i] / TILE) !== col ||
          liquidY[i] < floor - 5 * TILE) continue;
      count++;
      if (liquidY[i] < player.y) above++;
      if (liquidVY[i] < -20) up++;
    }
    return { time:snow.time, h:floor - feet, load:player.softLoad, down:!!drilling, above, count, up };
  };
  const frames = [];
  let landing, start, cut;
  while (true) {
    await next();
    if (introPhase !== 'done') continue;
    const f = read();
    frames.push(f);
    if (!Number.isFinite(f.h) || gameOver || solidAt(player.x, player.y, PLAYER_W, PLAYER_H))
      throw Error('Rig inside rock or invalid pose ' + JSON.stringify(f));
    if (f.load && !landing) landing = f;
    if (!start && landing && f.time - landing.time > .36) {
      start = f;
      if (touch) dpad.down = true;
      else keys.ArrowDown = true;
    }
    if (f.down && !cut) cut = f;
    if (f.time > 8 || (!world[row][col] && f.h < -10)) break;
  }
  if (touch) dpad.down = false;
  else keys.ArrowDown = false;
  const middle = start ? frames.filter(f => f.time > start.time && f.h < start.h - 5 && f.h > 3) : [];
  return { version:GAME_VERSION, unsaved:SAVE_DISABLED, gpu:!!liquidWGPU?.simActive,
    landing, start, cut, end:frames.at(-1), middle:middle.length, catches:middle.filter(f => f.load).length,
    lift:Math.max(...middle.map(f => f.up)), dug:!world[row][col] };
}

const browser = await playwright.chromium.launch({
  executablePath: join(homedir(), '.local/bin/agent-chrome-for-testing'),
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--disable-gpu-sandbox']
});
try {
  const page = await browser.newPage({ isMobile:mobile, hasTouch:mobile,
    viewport:mobile ? { width:844, height:390 } : { width:1280, height:720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const bundle = join(root, 'js/sluice.js'), src = readFileSync(bundle, 'utf8'), at = src.lastIndexOf('})();');
  assert(at > 0);
  const probe = 'window.shaftTrial=(' + trial + ')(' + mobile + ');';
  await page.route('**/*', route => {
    const url = new URL(route.request().url()), file = resolve(root, '.' + url.pathname);
    if (url.hostname !== 'localhost' || !file.startsWith(root) || !existsSync(file)) return route.abort();
    return file === bundle ? route.fulfill({ body:src.slice(0, at) + probe + src.slice(at), contentType:'text/javascript' })
      : route.fulfill({ path:file });
  });
  await page.goto('http://localhost/grand-motherload.html?drifts=3&nopause=1' + (cpu ? '&cpuwater=1&cpufire=1' : ''),
    { timeout:90000 });
  const result = await page.evaluate(() => Promise.race([window.shaftTrial,
    new Promise((_, reject) => setTimeout(() => reject(Error(window.__bootErr || 'Shaft stalled')), 120000))]));
  console.log(result);
  assert.deepEqual(errors, []);
  assert(result.unsaved && result.gpu === !cpu);
  assert(result.landing?.h > 25 && result.start?.h > 18, 'land on the powder');
  assert(result.middle && result.catches === 0, 'no extra landings inside the pile');
  assert(result.cut && Math.abs(result.cut.h) < 3, 'reach the floor to drill');
  assert(result.cut.above > 80 && result.start.count > 1000, 'powder closes behind the cab');
  assert(result.end.count >= result.start.count, 'no loss through walls or floor');
  assert(result.dug && result.end.h < -10, 'continue down through the cut');
} finally {
  await browser.close();
}
