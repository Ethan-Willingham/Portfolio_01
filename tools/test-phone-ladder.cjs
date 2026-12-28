// What a phone gives up at a lake, and when (PHONE_WATER in js/sluice/350-gameloop-boot.js). No browser needed.
// node tools/test-phone-ladder.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(path.join(__dirname, '../js/sluice/350-gameloop-boot.js'), 'utf8');
const from = source.indexOf('  var PHONE_WATER = ['), to = source.indexOf('  /* ---- Game Loop ---- */');
assert(from > 0 && to > from, 'the ladder is where this test expects it');

// options: gpu(rung, atLake) and script are ms of one frame, cap the shortest frame the browser allows.
function phone(options) {
  const world = vm.createContext({
    isMobile: true, phoneTest: null, bathMode: false, liquidCount: 0, SNOW_NEAR: 180, WEATHER_NEAR: 160, snowAir: {},
    snow: { active: 0, plenty: 1 }, reflectionShine: 1, gpuTook: 0, gpuTookN: 0, gpuGateSkips: 0,
    simLetGo: 0, simEasy: 0, simOurs: 0, liquidWGPU: { simActive: true, failed: false }
  });
  vm.runInContext(source.slice(from, to), world);
  const self = {
    world, rung: () => world.phoneEase[world.phoneEase.place].rung,
    play(seconds, water) {
      world.liquidCount = water;
      for (let t = 0; t < seconds * 1000;) {
        const at = world.phoneEase[world.phoneEase.place || 'dry'].rung, gpu = options.gpu(at, water > 1500);
        const frame = Math.max(options.cap || 1000 / 60, gpu, options.script);
        // Busy script hears late that the GPU is done, so the GPU looks slow too.
        if (options.timed !== false) { world.gpuTook += options.script > 20 ? Math.max(gpu, options.script) : gpu; world.gpuTookN++; }
        if (gpu > frame - 1 && gpu > 17) world.gpuGateSkips++;
        const shine = world.reflectionShine;
        world.phoneEaseTick(frame, options.script);
        const W = world.liquidWGPU;
        assert(world.reflectionShine <= 0 || W.drawScale === 1, 'the picture never shrinks while reflections need it');
        assert(Math.abs(world.reflectionShine - shine) <= 0.11, 'reflections fade, never pop');
        assert(!world.bathMode || W.stepScale === 1, 'the bath keeps full steps');
        t += frame;
      }
      return self;
    }
  };
  return self;
}
const last = vm.runInNewContext(source.slice(from, source.indexOf('];', from) + 2) + 'PHONE_WATER.length - 1');
const cost = scale => (rung, lake) => (lake ? [26, 24, 17, 14, 11][rung] : 9) * scale;

let p = phone({ gpu: cost(0.2), script: 4 }).play(30, 0).play(30, 9000);
assert.strictEqual(p.rung(), 0, 'a quick phone gets every detail'); assert.strictEqual(p.world.reflectionShine, 1);

p = phone({ gpu: cost(0.3), script: 8, cap: 1000 / 30 }).play(60, 9000);
assert(p.rung() <= 1 && p.world.reflectionShine === 1, 'a battery saver at 30 fps costs nothing');

p = phone({ gpu: cost(0.3), script: 60 }).play(40, 9000);
assert(p.rung() <= 2 && p.world.reflectionShine === 1 && p.world.snow.plenty === 1, 'slow script never costs reflections or snowfall');

p = phone({ gpu: cost(3), script: 15 }).play(6, 9000);
assert.strictEqual(p.rung(), last, 'a slow GPU reaches the lightest lake within six seconds');
assert.strictEqual(p.world.reflectionShine, 0); assert(p.world.liquidWGPU.drawScale < 1);
const lake = p.rung(); p.play(3, 0); p.world.bathMode = true; p.play(3, 9000); p.world.bathMode = false;
p.play(0.05, 9000); assert.strictEqual(p.rung(), lake, 'a lake remembers its rung');

p = phone({ gpu: cost(1.6), script: 12 }).play(5, 0).play(0.05, 9000);
assert(p.rung() >= 3, 'the first lake starts from how busy town kept the GPU');

p = phone({ gpu: cost(0.2), script: 4, timed: false }).play(30, 9000);
assert.strictEqual(p.rung(), 0, 'without GPU timing a quick phone still climbs');

// Water time is never on the ladder (OWNER RULE in 010).
const keys = vm.runInNewContext(source.slice(from, source.indexOf('];', from) + 2) + 'JSON.stringify(Array.from(new Set([].concat.apply([], PHONE_WATER.map(Object.keys)))))');
assert.deepStrictEqual(JSON.parse(keys).sort(), ['flakes', 'plain', 'sharp', 'snow', 'step', 'thrifty'], 'every lever here is about detail');
console.log('PASS phone ladder: quick, battery saver, slow script, slow GPU, first lake, no timing');
