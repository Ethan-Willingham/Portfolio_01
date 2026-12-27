// Cloud raster/cache regressions. Run with node tools/test-sluice-clouds.cjs.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const drawn = [];
function context() {
  return {
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() {}, save() {}, restore() {}, fillRect() {},
    drawImage(...args) { drawn.push(args.slice(1)); },
    createPattern: () => ({ setTransform() {} }),
    createLinearGradient: () => ({ addColorStop() {} })
  };
}
const c = {
  Math, Uint8ClampedArray, Float32Array,
  document: { createElement: () => ({ getContext: context }) },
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
const exposed = ['weatherInitSprites', 'weatherBakeSprite', 'drawWeatherClouds', 'CLOUD_CLASSES',
  'CLOUD_VARIANTS', 'cloudSprites', 'weather', 'weatherTune', 'weatherBakeWorkerFailed',
  'weatherBuildSprite', 'weatherBuildVeil', 'veilTile', 'weatherCloudVariant', 'CLOUD_ROWS'];
const accessors = exposed.map(n => `Object.defineProperty(globalThis, '${n}', {
  get: function() { return ${n}; }, set: function(v) { ${n} = v; }
});`).join('\n');
// Match the game's IIFE scope, including setters for instrumentation.
vm.runInContext('(function(){var Math = globalThis.Math, Float32Array = globalThis.Float32Array;' + decor.match(/var SKY = \{[\s\S]*?\n  \};/)[0] +
  weatherSource + accessors + '})();', c);
c.weatherInitSprites();
const bake = c.weatherBakeSprite;
const counts = new Map();
c.weatherBakeSprite = (ci, vi) => { const k = ci + ':' + vi; counts.set(k, (counts.get(k) || 0) + 1); bake(ci, vi); };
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
      if (!x || !y || x === C.tw - 1 || y === C.th - 1) assert.equal(S.den[y*C.tw+x], 0, 'Transparent sprite gutter');
    }
    const before = Buffer.from(S.den);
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
const colour = Buffer.from(c.cloudSprites[1][0].img.data);
c.weatherTune.highlight = .4;
for (let i = 0; i < 8; i++) draw();
assert.notDeepEqual(Buffer.from(c.cloudSprites[1][0].img.data), colour, 'Live highlight updates with a frozen sun');
assert.deepEqual(Buffer.from(c.cloudSprites[1][0].den), densityBefore, 'Recolour preserves density');
counts.clear();
for (let i = 0; i < 24; i++) {
  c.weather.morph += .25; // Invalidate faster than an entire pool can bake.
  draw();
}
assert.equal(counts.size, 24, 'Rapid morph changes cannot starve any variant');
const beforeDisable = drawn.length;
c.weatherTune.enabled = 0;
draw();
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
  const data = p.veil ? c.weatherBuildVeil(p.w, p.h) : c.weatherBuildSprite(p.c, p.vi, p.softness, p.rim, p.morph);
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
c.weatherInitSprites();
draw();
c.introPhase = 'done';
reply();
assert.equal(pending, null, 'Revealed gameplay does not chain background jobs');
draw();
assert(pending, 'Live weather still dispatches the next bake when rendered');
console.log('Cloud loading drains the worker queue between frames and preserves live pacing.');
