// Compare CPU fallback substeps against the per-cell rig and nozzle queries.
// BENCH=1 node tools/perf/liquid-grid-wake-equivalence.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = name => readFileSync(new URL('js/sluice/' + name, root), 'utf8');
const file = '070-collision-liquids.js';
const base = execFileSync('git', ['show', (process.env.BASE_REF || '80ac3a442') + ':js/sluice/' + file],
  {cwd: root, encoding: 'utf8'});
const current = read(file);
function extract(source, ...names) {
  return names.map(name => {
    const start = source.indexOf('  function ' + name + '(');
    const end = source.indexOf('\n  }', start);
    assert(start >= 0 && end > start, name);
    return source.slice(start, end + 4);
  }).join('\n');
}

const geometry = [
  read('069-rig-hull.js'),
  extract(read('210-player.js'), 'playerBodyScale', 'playerFxLandOffset'),
  extract(read('180-smoke-cpu.js'), 'playerLocalToWorld'),
  extract(read('200-rocket-plume.js'), 'rocketExhaustDir', 'rocketNozzles'),
  extract(read('154-wind.js'), 'p4FanForce')
].join('\n');

const size = 64, count = size * size;
function fixture(source, instrument = true) {
  const calls = {rigContactHull: 0, rocketExhaustDir: 0, rocketNozzles: 0};
  const env = {
    calls, TILE: 32, PLAYER_W: 22, PLAYER_H: 26, LIQUID_CELL: 2.5, LIQUID_PLAYER_EJECT: 720,
    LIQUID_GRAVITY: 250, LIQUID_OIL_GRAVITY: 600, LIQUID_PRESSURE_MAX_DV: 10, liquidGridViscEff: .4,
    LIQUID_WALL_BOUNCE_IN: .075, LIQUID_OIL_WALL_BOUNCE_IN: .05, LIQUID_WALL_BOUNCE_EDGE: .095,
    LIQUID_OIL_WALL_BOUNCE_EDGE: .06, LIQUID_FLOOR_FRICTION: .97, LIQUID_OIL_FLOOR_FRICTION: .89,
    LIQUID_WALL_FRICTION: .985, LIQUID_OIL_WALL_FRICTION: .94, LIQUID_LIP_FRICTION: .999,
    liquidGridCount: count, explosions: [], jelloSplashWakes: [], playerBodyScaleValue: {},
    drilling: false, _pfxLandAge: .016, _pfxLandDip: 1.2,
    p4Fan: {x: 72, y: 36, dx: .8, dy: .6},
    liquidWorldSolidAt: (x, y) => y > 152 || (x > 76 && x < 92 && y > 82 && y < 97),
    liquidPeekCell: (x, y) => x >= 0 && x < size && y >= 0 && y < size ? y * size + x : -1
  };
  for (const key of ['GX','GY','VX','VY','DVX','DVY','Mass','OilMass','SnowMass'])
    env['liquidCell' + key] = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    env.liquidCellGX[i] = i % size;
    env.liquidCellGY[i] = Math.floor(i / size);
    env.liquidCellMass[i] = i % 11 ? 4 : 0;
    env.liquidCellSnowMass[i] = i % 5;
    env.liquidCellVX[i] = Math.sin(i);
    env.liquidCellVY[i] = Math.cos(i);
  }
  let body = geometry;
  if (instrument) for (const name of Object.keys(calls))
    body = body.replace(new RegExp('function ' + name + '\\([^)]*\\) \\{'), '$& calls.' + name + '++;');
  const run = new Function(...Object.keys(env), `
    ${body}
    ${extract(source, 'liquidApplyPlayerGridWake', 'liquidApplyRocketGridWake', 'liquidApplyExplosionGridWake',
      'liquidLineClear', 'liquidGridWorldSolid', 'liquidUpdateGrid')}
    var isMobile, gameWon, LIQUID_DBG_NO_PLAYER, player, rocketIntensity;
    return function (scene) {
      isMobile = scene.mobile; gameWon = scene.won; LIQUID_DBG_NO_PLAYER = scene.ignore;
      player = scene.rig; rocketIntensity = scene.power; p4Fan.power = scene.fan;
      liquidUpdateGrid(1 / 120);
    };
  `)(...Object.values(env));
  return {run, calls, x: env.liquidCellVX, y: env.liquidCellVY};
}

const before = fixture(base), after = fixture(current);
let passes = 0, firing = 0, contact = 0;
for (const mobile of [true, false]) for (let i = 0; i < 96; i++) {
  const rig = {x: 69, y: 24, renderX: 69.5, renderY: 24.5, dir: i % 2 ? 1 : -1,
    bodyTiltRender: Math.sin(i * .18) * .42, thrusting: i % 4 !== 0, vx: [0, 8, 32, -122][i % 4],
    vy: i % 5 ? 0 : -180, squash: i % 7 ? 0 : .3, thrustSpool: .8};
  const scene = {mobile, rig: i % 23 ? rig : null, ignore: i % 11 === 0, won: i % 17 === 0,
    power: [0, .02, .021, .6, 1][i % 5], fan: i % 3 ? 0 : .8};
  if (scene.rig && !scene.ignore && !scene.won) contact++;
  if (scene.rig && rig.thrusting && scene.power > .02) firing++;
  before.run(scene);
  after.run(scene);
  for (const axis of ['x','y']) assert.deepEqual(new Uint8Array(after[axis].buffer),
    new Uint8Array(before[axis].buffer), 'velocity ' + axis + ' at pass ' + passes);
  passes++;
}
assert.deepEqual(after.calls, {rigContactHull: contact, rocketExhaustDir: firing, rocketNozzles: firing});
assert(before.calls.rigContactHull > contact && before.calls.rocketNozzles > firing);
console.log({passes, cells: count, before: before.calls, after: after.calls});

if (process.env.BENCH === '1') {
  const scene = {mobile: true, power: .8, fan: 0, rig: {x: 69, y: 24, renderX: 69, renderY: 24,
    bodyTiltRender: .25, dir: 1, vx: 160, vy: -120, thrusting: true}};
  function median(source) {
    const {run} = fixture(source, false);
    const samples = [];
    for (let trial = 0; trial < 10; trial++) {
      const start = performance.now();
      for (let i = 0; i < 100; i++) run(scene);
      if (trial) samples.push((performance.now() - start) / 100);
    }
    return samples.sort((a,b) => a-b)[4];
  }
  console.log({gridSubstepBeforeMs: median(base), gridSubstepAfterMs: median(current)});
}
