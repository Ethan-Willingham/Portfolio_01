// node tools/perf/rain-lake-streaming.mjs
// Exercise pond selection, drainage, the rain ledger and scoop.
// Stub particle storage and omit snow and minerals. No GPU needed.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const read = file => readFileSync(new URL('../../js/sluice/' + file, import.meta.url), 'utf8');
const collision = read('070-collision-liquids.js');
function section(first, next) {
  const start = collision.indexOf('  function ' + first + '(');
  const end = collision.indexOf('  function ' + next + '(', start);
  assert(start >= 0 && end > start, first);
  return collision.slice(start, end);
}

const fixture = new Function('isMobile', 'liquidWGPU', `
  'use strict';
  const computeSunElevation = () => -1, timeOfDay = 0;
  const SINGLE_TOWN = true, TILE = 32, SKY_ROWS = 4, COLS = 320, TOTAL_ROWS = 16, DECK_CENTER_COL = 159;
  const LIQUID_CELL = 2.5, LIQUID_PDELTA = 0.5, LIQUID_MAX_PARTICLES = 120000;
  const LIQUID_ACTIVE_MARGIN = 0.85, LIQUID_DBG_NO_SWEEP = false;
  const screenW = isMobile ? 896 : 30 * TILE, screenH = 504, cam = {x: 0, y: -200};
  const window = {}, STONE_PROTO = {type: 'stone'}, surfacePonds = [];
  const world = Array.from({length: TOTAL_ROWS}, () => Array(COLS).fill(null));
  const liquidX = [], liquidY = [], liquidType = [], liquidOrigin = [];
  const liquidFrozen = [], liquidSleeping = [];
  let liquidCount = 0, mutations = 0;
  function addLiquidParticle(type, x, y, vx, vy, origin) {
    liquidX.push(x); liquidY.push(y); liquidType.push(type); liquidOrigin.push(origin);
    mutations++;
    return liquidCount++;
  }
  function removeLiquidParticle(i) {
    for (const list of [liquidX, liquidY, liquidType, liquidOrigin]) {
      list[i] = list[liquidCount - 1]; list.pop();
    }
    liquidCount--; mutations++;
  }
  function liquidSurfaceOriginForType() { return 1; }
  function mineralLiquidParkedSampleRect() { return []; }
  function snowScoop() { return 0; }
  function liquidWorldSolidAt(x, y) { return !!tileAt(Math.floor(y/TILE), Math.floor(x/TILE)); }
  ${section('tileAt', 'solidAt')}
  ${section('surfacePondNeed', 'liquidPointInMiner')}
  ${section('liquidLineClear', 'oilIntakeWorldPos')}
  ${read('071-liquid-catalog.js')}
  ${read('156-particle-weather.js')}
  ${read('157-particle-rain.js')}
  ${read('158-rain-lakes.js')}
  worldRainEnabled = true;
  rainGenerateLakes();
  rainSeedLakes();
  let probes = 0;
  const soak = rainSoakAt;
  rainSoakAt = (x, y) => { probes++; return soak(x, y); };
  return {
    note: rainNoteTile, // the game reports each changed tile (invalidateTerrainAround)
    lakes: surfacePonds, rain, world, liquidX, liquidOrigin,
    spawn: (DECK_CENTER_COL - 5.5) * TILE - screenW/2,
    width: screenW, tile: TILE, row: SKY_ROWS,
    get mutations() { return mutations; },
    get probes() { return probes; },
    scan(x, dt = 0, y = -200) {
      cam.x = x;
      cam.y = y;
      updateSurfacePondStreaming();
      rainScan(dt);
    },
    scoop: liquidToolExtract, pour: liquidToolEmit, rows: rainLakeRows
  };
`);

let scans = 0;
function game(mobile = false, gpu = true) {
  const g = fixture(mobile, gpu ? {simActive: true} : null);
  const [far, west, east] = g.lakes;
  const volume = g.lakes.map(lake => {
    assert(g.rows(lake).length && lake.startVolume > 0 && lake.startVolume < lake.capacity);
    return lake.startVolume;
  });
  const initial = volume.reduce((sum, n) => sum + n, 0);
  const westEdge = (west.cR + 1) * g.tile;
  const eastEdge = east.cL * g.tile;
  const farView = far.cL * g.tile - g.width / 2;
  function scan(x, expected, {held = 0, poured = 0, loose = 0} = {}) {
    g.scan(x); scans++;
    const {rain} = g;
    assert.equal(g.liquidX.length + rain.parked.length / 2 + held, initial + loose, 'water conserved');
    assert.equal(rain.waterCount, g.liquidX.length - poured, 'live rain only');
    assert.equal(rain.lakeCount, initial - held - poured, 'finite lake inventory');
    assert.deepEqual(g.lakes.map(l => l.rainCount + l.otherCount), [volume[0], volume[1] - held, volume[2]]);
    assert.equal(g.liquidX.length, expected, 'active water at camera x=' + x);
  }
  return {g, scan, volume, west, east, westEdge, eastEdge, farView};
}

const {g, scan, volume, west, east, westEdge, eastEdge, farView} = game();
const [remote, left, right] = volume;
const towardWest = gap => westEdge + gap;
const towardEast = gap => eastEdge - gap - g.width;

// Both town lakes lie in the broad solver region at spawn. Neither should
// enter the solver until its bank reaches the 160-pixel weather margin.
scan(g.spawn, 0);
assert(west.filled && east.filled && west.catchable && east.catchable);
scan(towardWest(161), 0);
scan(towardWest(159), left);
assert(g.liquidX.every(px => px >= west.cL * g.tile && px < westEdge));
const awake = g.mutations;
for (const gap of [190, 255, 170, 140, 240]) scan(towardWest(gap), left);
assert.equal(g.mutations, awake, 'turning near the bank does not reload particles');
scan(towardWest(257), 0);
scan(towardWest(190), 0);
scan(towardEast(161), 0);
scan(towardEast(159), right);
assert(g.liquidX.every(px => px >= eastEdge && px < (east.cR + 1) * g.tile));
scan(farView, remote);
scan(towardWest(-120), left);

// Carry water away and return twice. The poured packet becomes ordinary
// water and must never reappear as a second packet of lake rain.
const x = (west.cL + 5.5) * g.tile, y = (g.row + 1.5) * g.tile;
const held = g.scoop(x, y, 20, 37)[0];
assert.equal(held, 37);
scan(farView, remote, {held});
scan(towardWest(-120), left - held, {held});
const poured = g.pour(0, held, x, y, 0, 0);
assert.equal(poured, held);
// Leave before the next scan has counted the poured water. The entire
// mixed basin must stay live, including on the first scan after departure.
const mixed = g.mutations;
scan(towardWest(270), left, {poured});
scan(towardWest(270), left, {poured});
assert.equal(g.mutations, mixed, 'freshly mixed lake stays in the solver without a reload');
scan(farView, remote + poured, {poured});
scan(towardWest(-120), left, {poured});
assert.equal(west.otherCount, poured);
assert.equal(g.liquidOrigin.filter(origin => origin === 0).length, poured);

// Loose drops retain the desktop 220-pixel margin even when the intact
// lake directly underneath is asleep. A breach must wake the hidden water.
{
  const {g, scan, west} = game();
  const near = g.spawn - 219, outside = g.spawn - 221;
  g.rain.parked.push(near, 120, outside, 120);
  scan(g.spawn, 1, {loose: 2});
  assert.deepEqual(g.liquidX, [near]);
  scan(g.spawn - 2, 2, {loose: 2});
  g.world[g.row][west.cR + 1] = null; g.note(g.row, west.cR + 1);
  scan(g.spawn, left + 2, {loose: 2});
  assert.equal(west.catchable, false);
}

// Phones keep the 144-pixel window on both backends, without hysteresis.
for (const gpu of [false, true]) {
  const {g, scan} = game(true, gpu);
  scan(g.spawn, 0);
  scan(towardWest(145), 0);
  scan(towardWest(143), left);
  scan(towardWest(145), 0);
}
// Desktop CPU still streams both filled lakes, 900 particles per scan.
{
  const {g, scan} = game(false, false);
  for (let n = 0; n < left + right; n += 900) scan(g.spawn, Math.min(n + 900, left + right));
}
// Force the drain probability to one. Water inside a verified stone basin
// needs no individual soil probes, even while moving or deep underground.
for (const mobile of [false, true]) for (const gpu of [false, true]) {
  const {g, west, westEdge} = game(mobile, gpu);
  const total = g.rain.parked.length / 2;
  for (const [cx, cy] of [[g.spawn, 900], [westEdge - 60, -200], [westEdge - 95, -200], [westEdge, 900]]) {
    g.scan(cx, 10, cy);
    assert.equal(g.probes, 0, 'intact basin skips redundant drainage checks');
    assert.equal(g.rain.waterCount + g.rain.parked.length / 2, total);
    assert.equal(g.rain.lakeCount, total);
  }
  // A loose spill still soaks into dirt far from the camera.
  g.world[g.row][2] = {type: 'dirt'}; g.note(g.row, 2);
  g.rain.parked.push(2.5 * g.tile, g.row * g.tile - 2);
  g.scan(g.spawn, 10, 900);
  assert.equal(g.rain.absorbed, 1);
  assert.equal(g.probes, 1);

  // Even with intact banks a saved foundation above the water can touch
  // the upper six pixels. Then expose dirt through the actual lake wall.
  const c = west.cL;
  g.world[g.row - 1][c] = {type: 'foundation'}; g.note(g.row - 1, c);
  g.rain.parked.push((c + .5) * g.tile, g.row * g.tile + 2);
  g.scan(g.spawn, 10, 900);
  assert(west.catchable);
  assert.equal(g.rain.absorbed, 2);
  g.world[g.row - 1][c] = null; g.note(g.row - 1, c);
  g.world[g.row][c - 1] = {type: 'dirt'}; g.note(g.row, c - 1);
  g.scan(g.spawn, 10, 900);
  assert(!west.catchable);
  assert(g.rain.absorbed > 2, 'exposed dirt drains the bank on the next scan');
  assert.equal(g.rain.parked.length / 2 + g.rain.absorbed, total + 2);
}
console.log('PASS', scans, 'streaming scans and drainage on desktop and mobile, CPU and GPU modes. Seeded particles per lake', volume);
