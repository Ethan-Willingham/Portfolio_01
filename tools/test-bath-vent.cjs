// Run from the game root. Exercise real outdoor cooling against parked water.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function bath(open, { temp = 54, type = 0, guests = false } = {}) {
  const parked = [];
  for (let i = 0; i < 7200; i++) parked.push(type, 5 + (i % 12) * 10, 52);
  const s = vm.createContext({
    p4Fan: {}, _audio: {}, siphon: {}, worldRainEnabled: false, ENABLE_BATH: false,
    bathMode: false, bathRoomReady: true, bathGuests: guests ? [{ paid: false }] : [],
    hearthBeds: {boiler: {thermalKW: 0}}, bathWater: type ? 0 : 7200, bathHeat: 0,
    BATH_FLOORS: [{tubs: [[]]}], liquidCount: 0, liquidWGPU: null, liquidToolSync() {},
    mineralLiquidParked: {'0:0': parked},
    bathTubCurve: () => ({ x0: 0, x1: 120, y0: 0, D: 60, depthAt: () => 60 })
  });
  for (const file of ['074-bath-thermal.js', '081-creek.js'])
    vm.runInContext(fs.readFileSync('js/sluice/' + file, 'utf8'), s, {filename: file});
  s.p3Reset();
  // Use a complete valley and vary only the legacy switch or slide.
  s.p3Restore({...s.p3Save(), vent: open});
  const t = s.bathThermal;
  t.copperC = t.meanC = t.migrationC = temp;
  t.copper.fill(temp);
  s.bathThermalSample();
  const initial = (temp - 20) * (t.totalCapacity + s.BATH_COPPER_CAPACITY);
  s.advance = seconds => {
    for (let i = 0; i < seconds * 20; i++) s.bathThermalTick(.05);
    const sum = a => a.reduce((x,y) => x + y, 0);
    const stored = sum(t.energy) + sum(t.flue) + (t.copperC - 20) * s.BATH_COPPER_CAPACITY;
    const lost = t.airLossKJ + t.latentKJ + t.vaporSensibleKJ + t.outflowKJ;
    assert(Math.abs(stored + lost - initial) < .00001, 'vented heat belongs in the energy ledger');
    assert.equal(parked.length / 3, 7200 - Math.round(t.evaporatedKg * 100));
    assert(s.bathVentFlow() >= 0 && s.bathVentFlow() <= 1);
    return t.meanC;
  };
  return s;
}

for (const [legacy, expected] of [[true, 1], [false, 0], [undefined, 0], [.37, .37], [-1, 0], [2, 1], [NaN, 0]]) {
  const s = bath(legacy);
  assert.equal(s.p3.vent, expected);
  const saved = JSON.parse(JSON.stringify(s.p3Save()));
  s.p3Reset();
  assert.equal(s.p3.vent, 0);
  s.p3Restore(saved);
  assert.equal(s.p3.vent, expected);
}
for (const guests of [false, true]) {
  const baths = [0, .25, .5, 1].map(open => bath(open, {guests}));
  const temps = baths.map(s => s.advance(2));
  for (let i = 1; i < temps.length; i++)
    assert(temps[i] < temps[i-1], 'wider openings must cool faster, even during a visit');
  if (!guests) {
    const flows = baths.map(s => s.bathVentFlow());
    assert.equal(flows[0], 0);
    assert(flows[1] > 0 && flows[3] > flows[1], 'the outdoor plume responds to opening');
  }
}
const warm = bath(.75, {temp: 39});
assert(warm.advance(4) < 38);
assert.equal(warm.p3.vent, .75, 'the slide stays where the player left it');
assert(warm.bathVentFlow() > 0);
warm.p3.vent = 0;
warm.advance(10);
assert(warm.bathVentFlow() < .01, 'residual steam fades after closing');
for (const s of [bath(1, {temp: 20}), bath(1, {type: 1})]) {
  s.advance(3);
  assert.equal(s.bathVentFlow(), 0, 'cold water and hot oil produce no steam');
}
console.log('PASS bath vent saves, graduated cooling, guest damper, parked heat and water, and outdoor steam');
