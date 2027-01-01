// Run with node tools/test-sluice-sand.cjs. Exercise the production grain
// store, column index, particle mutators, tank and save codec in memory.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const noop = () => {};
const s = vm.createContext({
  window: {}, isMobile: false, TILE: 32, SKY_ROWS: 4, TOTAL_ROWS: 32, COLS: 160,
  PLAYER_W: 22, DECK_CENTER_COL: 79, DECK_RIGHT_COL: 90, SINGLE_TOWN: true,
  world: Array.from({length:32}, (_,r) => Array(160).fill(r < 4 ? null : {type:'dirt'})),
  STONE_PROTO: {type:'stone'}, surfacePondBasins: [], liquidSurfacePools: {oil:{}},
  cam: {x:3100,y:-30}, screenW: 600, screenH: 300, PERF_SNOW_ONLY: false,
  LIQUID_MAX_CELLS: 1000, LIQUID_MAX_PARTICLES: 16000, LIQUID_OPS_MAX: 500000,
  LIQUID_DENSITY: 4, LIQUID_CELL: 2.5, LIQUID_SNOW_DENSITY: 3.2, LIQUID_SURFACE_OIL_TARGET: 0,
  liquidCount: 0, liquidMutationSeq: 0, liquidOps: [], liquidWGPU: null,
  SNOW_MASS_CAP: 120000, SNOW_ACTIVE_CAP: 36000, SNOW_FLAKE_CAP: 5400,
  snowAirReset: noop, weatherSetMood: noop, weatherForce: 0, weather: {}, wHash: () => .5
});
for (const lane of 'X Y VX VY G00 G01 G10 G11 Density Aeration PrevX PrevY LX LY PVX PVY GX GY DX DY'.split(' '))
  s['liquid'+lane] = new Float32Array(s.LIQUID_MAX_PARTICLES);
for (const lane of ['Type','Origin','Frozen','Sleeping','RestFrames'])
  s['liquid'+lane] = new Uint8Array(s.LIQUID_MAX_PARTICLES);
for (const file of ['030-worldgen','048-creek-storage','070-collision-liquids','071-liquid-catalog',
  '156-particle-weather','157-particle-rain','158-rain-lakes','159-sand','159-snow-physics']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/sluice',file+'.js'),'utf8'),s,{filename:file});
}
const center = (s.DECK_CENTER_COL + 28.5) * s.TILE;
const load = () => s.snowScan(0,0,false,true);
function snapshot() {
  const data = s.snowSave();
  return Array.from(data.sandRows, k => Array.from(data.particles.slice(k*4,k*4+4), Math.fround).join(',')).sort();
}
function roundTrip() {
  const packed = s.creekParticles({rain:s.rainSave()},s.creekPack);
  s.rainRestore(s.creekParticles(JSON.parse(JSON.stringify(packed)),s.creekUnpack).rain);
}

s.rainReset(false,false);
s.snowSeedWorld();
assert.equal(s.snow.mass,0,'disabled weather remains dry');
s.rainGenerateLakes();
for (const snowFirst of [false,true]) {
  s.rainReset(true,snowFirst);
  s.snowSeedWorld();
  assert.equal(s.snow.parkedSand.size,0,'normal starts have no sandbank');
  assert.ok(s.snow.mass>0,'weather still seeds snow');
  assert.ok(s.snow.parked.some((v,i) => i%4===0 && Math.abs(v-center)<76),
    'the former bank uses normal ground cover');
}

// Practice runs and existing saves still support sand.
s.rainReset(true,true);
const bank = s.sandSeedBank(center,152,23);
assert(bank > 600 && bank < 1200,'practice sandbank');

// A camera jump can leave an arbitrary mixture of parked and active grains.
for (let i=0;i<25;i++) s.snowStore(center+i,78,0,0);
s.addLiquidParticle(1,center,80,0,0,2);
load();
assert(s.snow.parkedSand.size>0 && s.snow.parkedSand.size<bank);
assert.equal(s.liquidCountSurfaceParticles('oil'),1);
s.liquidSyncSurfacePool('oil');
assert.equal(s.liquidCountSurfaceParticles('oil'),0);
const index = s.liquidOrigin.indexOf(s.SAND_ORIGIN);
assert(index>=0 && index<s.liquidCount && s.isSandGrain(index));
s.liquidVX[index] = -53.75;
s.liquidVY[index] = 22;
const before = snapshot();
assert.equal(before.length,bank);
roundTrip();
assert.equal(s.liquidCount,0,'a restore cannot duplicate live grains');
assert.deepEqual(snapshot(),before);
load(); load();
assert.equal(s.snow.parked.length,0);
assert.equal(s.snow.active,bank+25);
assert(s.snowBedContact(center,106),'the sand crest supports falling snow');
assert.equal(s.liquidToolExtract(center,95,100,2048)[5],25,'only snow enters the tank');
assert.deepEqual(snapshot(),before);
assert.equal(s.snowMeltParticle(0),false);

// Heat in flight, followed by repeated travel and thaw in storage.
s.snow.temperature = 10;
for (let cycle=0;cycle<3;cycle++) {
  s.snowParticle(center,74,0,0);
  s.snowScan(0,1000);
  s.snowParticle(center,72,0,0);
  s.cam.x = 0;
  s.snowScan(0,1000); s.snowScan(0,1000);
  assert.equal(s.snow.parkedSand.size,bank);
  assert.deepEqual(snapshot(),before);
  s.cam.x = 3100;
  load(); load();
  assert.deepEqual(snapshot(),before);
}
assert.equal(s.snow.melted,6);
assert.equal(s.rain.parked.length/2+s.rain.waterCount,6);
s.rainRestore({enabled:true,snow:{version:2,particles:[center,100,1,2]}});
load();
assert.equal(s.liquidCount,1);
assert.equal(s.liquidOrigin[0],s.RAIN_ORIGIN,'old grain saves remain snow');
s.rainRestore({enabled:true,snow:{particles:[-1,0,0,0,center,100,1,2],sandRows:[1,1,-3,4.5]}});
load();
assert.equal(s.liquidCount,1);
assert(s.isSandGrain(0),'invalid records cannot shift later material tags');
s.SNOW_MASS_CAP = s.SNOW_FLAKE_CAP + s.snow.mass + 2;
assert.equal(s.sandSeedBank(center,152,23),2,'the shared budget includes sand');
console.log('PASS sand bank, shared support, streaming, scoop, oil, melt, save and restore ('+bank+' sand grains)');
