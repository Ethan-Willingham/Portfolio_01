// Cloud raster/cache regressions. Run with node tools/test-sluice-clouds.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const drawn = [];
// Canvases hold real premultiplied pixels, so the cross-fades can be checked.
function context(canvas) {
  return {
    globalAlpha: 1, globalCompositeOperation: 'source-over',
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData(image) {
      if (!canvas) return;
      const d = image.data, out = canvas.pixels = new Float32Array(d.length);
      for (let i = 0; i < d.length; i += 4) {
        const a = d[i + 3];
        out[i] = d[i] * a / 255; out[i + 1] = d[i + 1] * a / 255; out[i + 2] = d[i + 2] * a / 255; out[i + 3] = a;
      }
    },
    save() {}, restore() {}, fillRect() {},
    drawImage(source, ...args) {
      if (!canvas || !source.pixels) { drawn.push(args); return; }
      const add = this.globalCompositeOperation === 'lighter';
      assert(add || this.globalCompositeOperation === 'copy', 'A cross-fade only copies and adds');
      if (!add || !canvas.pixels) canvas.pixels = new Float32Array(source.pixels.length);
      for (let i = 0; i < canvas.pixels.length; i++) canvas.pixels[i] += source.pixels[i] * this.globalAlpha;
    },
    createPattern: () => ({ setTransform() {} }),
    createLinearGradient: () => ({ addColorStop() {} })
  };
}
const picture = s => Buffer.from(Uint8Array.from(s.color.pixels, v => Math.round(v)));
const c = {
  Math, Uint8ClampedArray, Uint32Array, Float32Array,
  // Play repaints two sprites per frame at 60 Hz and one at 120 (FRAME_HZ).
  lastFrameDt: 1 / Number(process.env.FRAME_HZ || 60),
  document: { createElement: () => { const canvas = { width: 0, height: 0 }, g = context(canvas); canvas.getContext = () => g; return canvas; } },
  ctx: context(), dpr: 1, worldScale: 1, SKY_ROWS: 4, TILE: 32,
  cam: { x: 4400, y: -155 }, timeOfDay: .5, atmosDayWeight: 1,
  computeSunElevation: () => Math.PI / 2, PERF_DISABLE_WEATHER: false,
  DOMMatrix: function () {},
  nightSkyHexRGB(hex) { const v = parseInt(hex.slice(1), 16); return { r:v>>16, g:(v>>8)&255, b:v&255 }; }
};
vm.createContext(c);
const root = path.resolve(__dirname, '..');
// Read the real palette and source; no generated-bundle dependency.
const decor = fs.readFileSync(path.join(root, 'js/sluice/170-render-station-decor.js'), 'utf8');
const weatherSource = fs.readFileSync(path.join(root, 'js/sluice/155-weather.js'), 'utf8');
const exposed = ['weatherInitSprites', 'weatherBakeSprite', 'drawWeatherClouds', 'drawWeatherPrecip', 'CLOUD_CLASSES',
  'CLOUD_VARIANTS', 'cloudSprites', 'weather', 'weatherTune', 'weatherBakeWorkerFailed',
  'cloudFrame', 'weatherBuildSprite', 'weatherBuildVeil', 'veilTile', 'weatherCloudVariant', 'CLOUD_ROWS',
  'weatherCloudBeam', 'weatherScatterSource', 'weatherCloudCover', 'weatherScatterLight',
  'weatherSunShade', 'weatherProjectShade', 'weatherShadePaint',
  'updateWeather', 'weatherForce', 'weatherBootMood'];
const accessors = exposed.map(n => `Object.defineProperty(globalThis, '${n}', {
  get: function() { return ${n}; }, set: function(v) { ${n} = v; }
});`).join('\n');
// Match the game's IIFE scope, including setters for instrumentation.
vm.runInContext('(function(){var Math = globalThis.Math, Float32Array = globalThis.Float32Array;' + decor.match(/var SKY = \{[\s\S]*?\n  \};/)[0] +
  weatherSource + accessors + '})();', c);
c.weatherInitSprites();
const bake = c.weatherBakeSprite;
const counts = new Map();
c.weatherBakeSprite = (ci, vi, job) => { const k = ci + ':' + vi; counts.set(k, (counts.get(k) || 0) + 1); bake(ci, vi, job); };
function draw() { c.drawWeatherClouds(960, 680, 283); }
for (let i = 0; i < 26; i++) draw();
for (let ci = 0; ci < c.CLOUD_CLASSES.length; ci++) {
  const C = c.CLOUD_CLASSES[ci];
  const heights = [];
  for (let vi = 0; vi < c.CLOUD_VARIANTS; vi++) {
    const S = c.cloudSprites[ci][vi];
    assert(S.ready && !S.dirty, 'Every variant finishes warming');
    assert(S.den.some(a => a > 100), 'Every variant contains visible cloud');
    if (!C.cirrus) {
      assert(S.den.some(a => a >= 250), 'Cumulus retains an opaque core');
      // Ignore the transparent gutter and the faintest fringe.
      const top = Math.floor(S.den.findIndex(a => a >= 128) / C.tw);
      const bottom = Math.floor(S.den.findLastIndex(a => a >= 128) / C.tw);
      heights.push(bottom - top + 1);
    }
    for (let y = 0; y < C.th; y++) for (let x = 0; x < C.tw; x++) {
      if (S.den[y*C.tw+x]) assert(x >= S.span[2*y] && x < S.span[2*y+1], 'Raster spans contain every visible texel');
      if (!x || !y || x === C.tw - 1 || y === C.th - 1) assert.equal(S.den[y*C.tw+x], 0, 'Transparent sprite gutter');
    }
    const before = Buffer.from(S.den);
    const calm = c.weatherBuildSprite(C, vi, 1, 1, 1.6, 0, 0);
    const gale = c.weatherBuildSprite(C, vi, 1, 1, 1.6, -.8, -.44);
    assert(!Buffer.from(calm.den).equals(before), 'Even in still air, condensation changes the outline');
    assert(!Buffer.from(gale.den).equals(Buffer.from(calm.den)), 'Wind adds shear beyond drift');
    assert(!Buffer.from(calm.lum).equals(Buffer.from(gale.lum)), 'Light follows the moving surface');
    if (!C.cirrus) assert(gale.den.some(a => a >= 250), 'An evolving bank retains its solid centre');
    for (let x=0;x<C.tw;x++) assert(!(gale.den[x] || gale.den[gale.den.length-C.tw+x]));
    for (let y=0;y<C.th;y++) assert(!(gale.den[y*C.tw] || gale.den[(y+1)*C.tw-1]));
    bake(ci, vi);
    assert.deepEqual(Buffer.from(S.den), before, 'Identical seed and controls produce identical geometry');
  }
  if (!C.cirrus) assert(Math.max(...heights) > 1.5 * Math.min(...heights),
    'Each cumulus family has both low banks and tall crowns');
}
// Adjacent rows pass one another in the wind. No amount of drift should
// put the same sprite beside itself in either direction.
let previous = new Set();
for (let j = 0; j < c.CLOUD_ROWS.length; j++) {
  const row = new Set();
  for (let k = -64; k < 64; k++) {
    const v = c.weatherCloudVariant(k, j);
    assert(Number.isInteger(v) && v >= 0 && v < c.CLOUD_VARIANTS);
    assert(!previous.has(v), 'Adjacent altitudes have distinct silhouettes');
    assert(v !== c.weatherCloudVariant(k - 1, j) && v !== c.weatherCloudVariant(k - 2, j),
      'No neighbouring repeats, even with a gap');
    row.add(v);
  }
  assert.equal(row.size, c.CLOUD_VARIANTS / 2);
  previous = row;
}
for (let i = 0; i < 26; i++) draw();
const bakesBefore = [...counts.values()].reduce((a,b) => a+b, 0);
const densityBefore = Buffer.from(c.cloudSprites[1][0].den);
for (const coverage of [.05, .3, .58, 1]) {
  c.weather.cov = coverage;
  for (const drift of [-1e8, -300, 0, 300, 1e8]) {
    c.weather.driftAccum = drift;
    draw();
  }
}
assert.equal([...counts.values()].reduce((a,b) => a+b, 0), bakesBefore, 'Coverage and drift reuse geometry');
assert(drawn.every(a => a.every(Number.isFinite)), 'All draw coordinates stay finite across long drift');
const colour = picture(c.cloudSprites[1][0]);
c.weatherTune.highlight = .4;
for (let i = 0; i < 26; i++) draw(); // one a frame, all in turn
assert.notDeepEqual(picture(c.cloudSprites[1][0]), colour, 'Live highlight updates with a frozen sun');
assert.deepEqual(Buffer.from(c.cloudSprites[1][0].den), densityBefore, 'Recolour preserves density');
counts.clear();
// Rapid geometry-control changes still give every shape a turn.
for (let i = 0; i < 24; i++) {
  c.weatherTune.softness = i % 2 ? 1 : .65;
  draw();
}
assert.equal(counts.size, 24, 'Rapid tuning changes cannot starve any variant');
for (let i = 0; i < 30; i++) draw();

// In normal play the pool is kept, only visible variants need new poses.
// Pin camera and drift to make silhouette evolution independently measurable.
Object.assign(c.weather, {cov:.58, driftAccum:0, rollWind:.6});
c.weatherTune.highlight = 1;
c.cam.x = 4432; c.cam.y = -218;
for (let i = 0; i < 8; i++) draw();
const visible = new Map();
for (const [ci,row] of c.cloudSprites.entries()) for (const [vi,S] of row.entries()) {
  if (S.seen === c.cloudFrame) visible.set(ci + ':' + vi, S);
}
assert(visible.size >= 3 && visible.size < 24, 'Test scene has scattered visible clouds');
const original = [...visible.values()].map(s => Buffer.from(s.den));
const speed = c.weatherTune.morphSpeed;
assert(speed > 0, 'Clouds evolve by default');
counts.clear();
let blends = 0;
for (let frame = 0; frame < 240; frame++) {
  c.weather.morph += speed / 60;
  draw();
  const changed = c.cloudSprites.flat().filter(s => s.recolorDirty);
  assert(changed.length <= 2, 'Each step requests at most two new blends');
  blends += changed.filter(s => s.mix > 0 && s.mix < 1).length;
}
assert(blends > 20, 'Motion uses intermediate images');
assert.deepEqual([...counts.keys()].sort(), [...visible.keys()].sort(), 'Only visible clouds receive motion jobs');
assert([...counts.values()].every(n => n > 1), 'Every visible sprite advances repeatedly');
for (const [index,S] of [...visible.values()].entries()) {
  assert(S.ready && !S.dirty && S.wind > 0 && S.travel > 0, 'A moving cloud follows the breeze and stays drawable');
  assert(!original[index].equals(Buffer.from(S.den)), 'A cloud changes silhouette without drift');
}
counts.clear();
const phases = () => c.cloudSprites.flat().map(s => [s.phase,s.mix]);
const held = phases();
for (let i = 0; i < 10; i++) draw();
assert.deepEqual(phases(),held,'Repeated paused renders do not advance clouds');
c.weatherTune.morphSpeed = 0;
for (let i = 0; i < 30; i++) { c.weather.morph += .01; draw(); }
assert.deepEqual(phases(),held,'Zero speed freezes the current pose');
c.weatherTune.morphSpeed = speed;
c.cam.y = -6000;
for (let i = 0; i < 30; i++) { c.weather.morph += .01; draw(); }
assert.deepEqual(phases(),held,'No motion jobs above the weather');
assert.equal(counts.size,0);
c.cam.y = -218;
// At equal elevation, only azimuth changes. Both sides use the same density.
const sample = [...visible.values()][0];
const density = Buffer.from(sample.den);
c.computeSunElevation = () => Math.PI / 6;
for (let i = 0; i < 8; i++) draw();
const morning = picture(sample);
c.computeSunElevation = () => 5 * Math.PI / 6;
for (let i = 0; i < 8; i++) draw();
assert(!morning.equals(picture(sample)), 'The lit side changes from dawn to dusk');
assert(density.equals(Buffer.from(sample.den)) && !counts.size, 'Relighting reuses the current volume');
c.computeSunElevation = () => Math.PI / 2;
const ray = new Float32Array(14);
assert.equal(c.weatherCloudBeam(ray, 0, 1, 13, .005), 1, 'Empty air casts no shadow on thin edges');
ray[7] = .6;
assert(c.weatherCloudBeam(ray, 0, 1, 13, .25) < .5, 'A taller fold shadows a lower surface');

// A clear path and a completely blocked path have no glow. Two half
// transparent banks transmit a quarter of the light at their intersection.
c.celestialPos = () => ({x:300, y:180, vis:1});
const source = () => c.weatherScatterSource(960, 680, 400, false, 1, 0);
const tile = {color:{width:8, height:8}, den:new Uint8ClampedArray(8*8), next:null, mix:0};
function cover(p, alpha) {
  c.weatherCloudCover(p, tile, p.x - 30, p.y - 30, p.w + 60, p.w + 60, alpha);
}
const priorDraws = drawn.length;
let patch = source();
assert.equal(patch.x + patch.w / 2, 300, 'Canvas sun projection');
cover(patch, 1);
c.weatherScatterLight(patch);
tile.den.fill(255);
patch = source();
cover(patch, 1);
c.weatherScatterLight(patch);
assert.equal(drawn.length, priorDraws);
c.skyGLSun = {x:410, y:85, vis:1};
c.skyGLLastDrew = true;
patch = source();
assert.equal(patch.x + patch.w / 2, 410, 'Use the sun position from the active sky renderer');
cover(patch, .5);
cover(patch, .5);
assert(patch.trans.every(t => Math.abs(t - .25) < 1e-6));
c.weatherScatterLight(patch);
assert.equal(drawn.length, priorDraws + 1, 'Only translucent coverage scatters light');
assert.equal(c.weatherScatterSource(960, 680, 400, true, 0, 0), null, 'No new moon glow');
assert.equal(c.weatherScatterSource(960, 680, 400, false, 1, 1), null, 'No glow in dense overcast');

// The shadow follows the actual occluder even when the solar disc is
// completely hidden. All receivers use the same field in their own space.
function cast(p, sunY = 1, veil = 0) {
  c.weatherSunShade = null;
  c.weatherProjectShade(p, 960, 680, sunY, veil);
  return c.weatherSunShade;
}
function bank(offset, opacity) {
  const p = source();
  c.weatherCloudCover(p, tile, p.x - 65 + offset, p.y - 65, p.w + 130, p.w + 130, opacity);
  return p;
}
assert.equal(cast(source()), null, 'A clear disc has no shadow');
const outside = source();
c.weatherCloudCover(outside, tile, outside.x, outside.y, outside.w * .17, outside.w, 1);
assert(outside.active && !cast(outside), 'A cloud outside the sun does not dim the valley');
const thin = cast(bank(0, .2)).strength;
const solid = cast(bank(-38, 1));
const leftTravel = solid.travel;
assert(thin < solid.strength && solid.strength <= 1);
assert.equal(solid.canvas.width, 56, 'Use a bounded light map');
const rightBank = bank(38, 1);
const through = Buffer.from(new Uint8Array(rightBank.trans.buffer));
const shadow = cast(rightBank);
assert(leftTravel < 0 && shadow.travel > 0, 'The footprint moves with the bank across a buried disc');
assert(through.equals(Buffer.from(new Uint8Array(rightBank.trans.buffer))), 'Projection preserves cloud coverage');
const g = context();
c.weatherShadePaint(g, 0, 0, 0);
const streetX = shadow.matrix.e, streetY = shadow.matrix.f, streetAlpha = g.globalAlpha;
assert(streetAlpha > 0 && streetAlpha < .08, 'Even an opaque cloud casts only a faint tint');
c.weatherShadePaint(g, 0, 76, -17);
assert.equal(shadow.matrix.e, streetX - 76);
assert.equal(shadow.matrix.f, streetY + 17);
c.weatherShadePaint(g, .74, 0, 0);
assert(g.globalAlpha < streetAlpha && shadow.matrix.f !== streetY, 'Distant ridge receives a softer projection');
assert.equal(cast(rightBank, 0), null, 'No sunlight on the valley at the horizon');
assert.equal(cast(rightBank, 1, 1), null, 'No second shadow in solid overcast');
const moonPatch = c.weatherScatterSource(960, 680, 400, true, 1, 0);
cover(moonPatch, 1);
assert.equal(cast(moonPatch), null, 'The moon can scatter light without casting a daylight shadow');
c.weatherTune.rimGlow = 0;
assert(cast(bank(0, 1)), 'A disabled silver lining does not disable occlusion');
c.weatherTune.rimGlow = 1;
delete c.celestialPos;
delete c.skyGLLastDrew;
delete c.skyGLSun;

const beforeDisable = drawn.length;
c.weatherTune.enabled = 0;
draw();
assert.equal(c.weatherSunShade, null, 'Switching off the weather clears the last shadow');
assert.equal(drawn.length, beforeDisable, 'Weather off does no cloud drawing');
console.log('Cloud raster, deterministic geometry, cache reuse, live colour, morph fairness and disable checks passed.');

// A completed worker job should dispatch its successor during loading without
// needing another render. Keep a single outstanding request, as a real worker
// does, and use the actual numeric builders for its reply.
let worker, pending = null;
c.performance = { now: () => 0 };
c.URL = { createObjectURL: () => 'blob:cloud-test', revokeObjectURL() {} };
c.Blob = function () {};
c.Worker = function () {
  worker = this;
  this.postMessage = request => { assert.equal(pending, null, 'Only one cloud bake is in flight'); pending = request; };
  this.terminate = () => { pending = null; };
};
function reply() {
  const p = pending;
  assert(p, 'A worker request is pending');
  pending = null;
  const data = p.veil ? c.weatherBuildVeil(p.w, p.h) : c.weatherBuildSprite(p.c, p.vi, p.softness, p.rim, p.morph, p.wind, p.travel);
  worker.onmessage({ data });
}
c.weatherBakeWorkerFailed = false;
c.weatherTune.enabled = 1;
c.introPhase = 'warmup';
c.weatherInitSprites();
draw();
let completed = 0;
while (pending && completed < 30) { reply(); completed++; }
assert.equal(completed, c.CLOUD_CLASSES.length * c.CLOUD_VARIANTS + 1, 'One draw starts the entire loading cast and veil');
assert.equal(pending, null, 'Worker stops after the loading cast is complete');
assert(c.cloudSprites.every(row => row.every(s => s.ready && !s.dirty)) && c.veilTile.ready && !c.veilTile.dirty);
// Test a delayed worker. Starting and finishing a job must leave the
// displayed tile alone. The next simulation tick begins the blend.
c.introPhase = 'done';
for (let i = 0; i < 8; i++) draw();
c.weather.morph += speed / 60;
draw();
assert(pending);
const target = c.cloudSprites[c.CLOUD_CLASSES.indexOf(pending.c)][pending.vi];
const fixed = picture(target);
for (let i = 0; i < 10; i++) { c.weather.morph += .016; draw(); }
assert(fixed.equals(picture(target)), 'Delayed work holds the last complete silhouette');
reply();
assert(target.next && !target.recolorDirty && !target.dirty, 'Worker stages a transition without an instant swap');
draw();
assert(fixed.equals(picture(target)), 'A reply while paused never changes the image');
c.weather.morph += .02;
draw();
assert(target.mix > 0 && target.mix < 1 && target.recolorDirty);
// Sprites take turns, so allow a thirtieth of a second.
for (let t = 0; t < 1 / 30 - 1e-9 && fixed.equals(picture(target)); t += c.lastFrameDt) draw();
assert(!fixed.equals(picture(target)), 'A motion blend reaches the displayed image');
for (let i = 0; i < target.den.length; i++) {
  const a = target.den[i], b = target.next.den[i], d = target.color.pixels[i*4+3];
  assert(d >= Math.min(a,b) - 1e-3 && d <= Math.max(a,b) + 1e-3, 'No thinning, brightening or holes between opaque frames');
}
assert(pending);
const waiting = c.cloudSprites[c.CLOUD_CLASSES.indexOf(pending.c)][pending.vi];
c.weatherTune.rimGlow = 1.5;
draw();
reply();
assert(!waiting.next && waiting.dirty, 'A stale worker result cannot override new shape controls');
c.weatherTune.rimGlow = 1;

c.weatherInitSprites();
draw();
c.introPhase = 'done';
reply();
assert.equal(pending, null, 'Revealed gameplay does not chain background jobs');
draw();
assert(pending, 'Live weather still dispatches the next bake when rendered');
console.log('Cloud loading drains the worker queue between frames and preserves live pacing.');

// Integrating the prevailing wind should give the same displacement at
// different frame rates, including immediately after a change in direction.
let wind = 68;
Object.assign(c, {worldRainEnabled:false, screenW:960, screenH:680, surfaceWind:{current:.27},
  p4WindSpeed:() => wind, weatherForce:2, weatherBootMood:2});
Object.assign(c.weather, {pcp:0, tpcp:0, mood:2, wind:.15, twind:.15, driftAccum:0, veilDrift:0, breeze:wind});
for (let i = 0; i < 600; i++) c.updateWeather(1/60);
const expected = 10 * wind * (.22 + .15 * .128);
assert(Math.abs(c.weather.driftAccum - expected) < 1e-8);
assert(Math.abs(c.weather.veilDrift - expected * .30) < 1e-8);
wind = -68;
function reverse(hz) {
  Object.assign(c.weather, {breeze:68, driftAccum:0, veilDrift:0});
  for (let i = 0; i < hz; i++) c.updateWeather(1/hz);
  assert(c.weather.driftAccum > 0, 'The cloud bank carries momentum through a gust');
  for (let i = 0; i < 11*hz; i++) c.updateWeather(1/hz);
  assert(c.weather.driftAccum < 0, 'Sustained wind eventually changes the direction of drift');
  return c.weather.driftAccum;
}
assert(Math.abs(reverse(30) - reverse(60)) < 1e-8);
console.log('Cloud self-shadow, directional light, overlapping layers and wind response passed.');

// A strike can coincide with rain following the rig into a shaft.
const flashes = [], shafts = [];
c.ctx.drawImage = (...args) => shafts.push(args);
let rainDraws = 0, scans = 0, open = true;
c.cam.x = 0;
c.liquidWorldSolidGrid = (out, x0, y0, step, w, h) => {
  scans++;
  for (let i = 0; i < out.length; i++) {
    const col = Math.floor((x0 + i % w * step) / c.TILE);
    const row = Math.floor((y0 + Math.floor(i / w) * step) / c.TILE) - c.SKY_ROWS;
    // A shaft, an elbow beneath a roof and an isolated pocket to the left.
    out[i] = (open && col === 3) || (row === 2 && (col === 1 || col === 4 || col === 5)) ? 0 : 1;
  }
};
Object.assign(c, {worldRainEnabled:true, worldSnowEnabled:false, dpr:2, worldScale:1.25,
  drawParticleRain:() => rainDraws++});
c.ctx.fillRect = (...rect) => flashes.push(rect);
c.weather.flash = 1;
const ground = c.SKY_ROWS * c.TILE;
for (const y of [ground - 400, ground - 80, ground, ground + 500]) {
  c.cam.y = y;
  c.drawWeatherPrecip(960, 680);
}
assert.deepEqual(flashes, [[0, 0, 960, 680], [0, 0, 960, 200]], 'The broad sky flash stops at the projected surface');
assert.equal(rainDraws, 4, 'Underground rain still draws independently of lightning');

assert.equal(scans, 1, 'One light map serves the strike as the surface scrolls out of view');
const [mask, left, top, width, height] = shafts.at(-1);
function spill(col, row) {
  const scale = c.TILE * c.dpr * c.worldScale;
  const x = Math.floor(((col + .5) * scale - left) * mask.width / width);
  const y = Math.floor(((row + .5) * scale - top) * mask.height / height);
  return mask.pixels[(y * mask.width + x) * 4 + 3];
}
assert(spill(3, 0) > spill(3, 2) && spill(3, 2) > spill(4, 2));
assert(spill(4, 2) > spill(5, 2) && spill(5, 2) > 0, 'A weaker flash reaches around a bend');
assert.equal(spill(1, 2) + spill(2, 2), 0, 'Rock and the sealed pocket stay dark');
const layers = shafts.length;
c.weather.strikes++;
c.drawWeatherPrecip(960, 680);
assert.equal(scans, 1, 'A deep view never samples terrain for lightning');
open = false;
c.cam.y = ground;
c.drawWeatherPrecip(960, 680);
assert.equal(scans, 2);
assert.equal(shafts.length, layers, 'A new strike respects a closed entrance');
