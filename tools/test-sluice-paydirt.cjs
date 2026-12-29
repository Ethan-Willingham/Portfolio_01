// Run: node tools/test-sluice-paydirt.cjs
// Exercise the production economy, save migration and one-time pan ownership.
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var root = path.resolve(__dirname, '..');
function read(name) { return fs.readFileSync(path.join(root, 'js/sluice', name), 'utf8'); }
var ores = read('010-constants.js').match(/var ORES = \{[\s\S]*?\n  \};/);
assert(ores, 'Read actual ore values from the game');
var notices = [], saves = [], ledger = [];
// Reproducible particle trajectories, independent of the saved mineral roll seed.
var math = Object.create(Math), randomState = 42;
math.random = function() {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return randomState / 4294967296;
};
var c = {
  sluiceStationOpen: false, millOpenForTrade: function() { return true; },
  Math: math, Number: Number, JSON: JSON, SKY_ROWS: 4,
  upgrades: { cargoLevel: 1 }, money: 0,
  showMsg: function(message) { notices.push(message); },
  saveNow: function(reason) { saves.push(reason); return true; },
  ledgerRecordOre: function(ore) { ledger.push(ore); }
};
vm.createContext(c);
vm.runInContext(ores[0] + read('171-pay-dirt.js'), c);
function plain(value) { return JSON.parse(JSON.stringify(value)); }
function ready() {
  var i = 0;
  while (c.paydirt.pending && c.paydirt.pending.status === 'washing' && i++ < 1000) c.paydirtAdvance(0.05);
  assert.equal(c.paydirt.pending.status, 'ready');
}
c.paydirtReset();
assert.equal(c.paydirtStored(), 0, 'A fresh game has no free stock');
assert.deepEqual(plain(c.paydirt.discovered), {});
assert.deepEqual(plain(c.PAYDIRT_DEPTHS), [0,60,130,200,270,340,550,760,990,1200]);
assert.equal(c.PAYDIRT_TYPES.length, 18);
assert.equal(c.paydirtCapacity(), 36);
assert.deepEqual([1,2,3,4,5,6,7].map(c.paydirtCapacity), [36,54,80,112,164,240,360]);
var previous = {dirt:0,stone:0};
c.PAYDIRT_TYPES.forEach(function(type) {
  assert.equal(c.paydirtForTile(type.kind, c.SKY_ROWS + type.minDepth, 12).id, type.id);
  assert.equal(c.paydirtForTile(type.kind, c.SKY_ROWS + type.maxDepth - 1, 12).id, type.id);
  assert.equal(type.loot.filter(function(row) { return row.rarity === 'rare'; }).length, 1);
  assert.equal(type.loot.filter(function(row) { return row.rarity === 'exceptional'; }).length, 1);
  assert.equal(type.loot.reduce(function(sum, row) { return sum + row.weight; }, 0), 10000);
  var expected = type.loot.reduce(function(sum,row){return sum+row.value*row.chance;},0);
  assert(expected>previous[type.kind] && expected<80, type.name+' recovery stays within its price band');
  previous[type.kind]=expected;
});
// A previous build's reserved pan retains its quote even across retries.
c.paydirtRestore({pending:{typeId:'crystal-grit',count:3,load:[2,0,0,0,1],pan:[1,0,0,0,1],status:'ready'}});
assert.equal(c.paydirt.pending.value,12072);
c.paydirtRestore(c.paydirtSave());
assert.equal(c.paydirt.pending.value,12072);
c.paydirtRetry();
c.washResolve(c.washBed,c.paydirt.pending,{item:0,n:1},true);
assert.equal(c.paydirt.pending.value,12144);
assert.equal(c.washBed.flashes[0].v,72);
// Adding a scoop should never halve the feed time or discard a mineral.
var lastTime=0;
[1,8,99,100,101,199,200,201,600,1800,20000].forEach(function(count){
  c.paydirtReset(); c.paydirt.seed=1729; c.paydirt.stored['impact-glass']=count;
  var batch=c.paydirtStart('impact-glass');
  assert(c.washBed.active>lastTime && c.washBed.active<25);
  lastTime=c.washBed.active;
  var totals=[0,0,0,0,0], inFlight=c.washBed.queue;
  assert(inFlight.length<=120);
  inFlight.forEach(function(g){assert(g.n>=1);totals[g.item]+=g.n;});
  assert.deepEqual(totals,plain(batch.load));
  assert.equal(c.washPrice(batch,0),c.paydirtType('impact-glass').loot[0].value);
  inFlight.forEach(function(g){c.washResolve(c.washBed,batch,g,true);});
  assert.equal(c.washBed.flashes.reduce(function(sum,f){return sum+f.v;},0),batch.value);
  assert.equal(c.washBed.flashes.reduce(function(sum,f){return sum+f.n;},0),count);
});
vm.runInContext(read('174-sluice-station.js'), c);
c.sluiceStationSelect();
assert.equal(c.sluiceStationSelected,'impact-glass','Reopening a wash shows the actual reserved material');
c.paydirtReset(); c.paydirt.stored.topsoil=8; c.paydirt.stored.coquina=6;
c.sluiceStationSelect();
assert.equal(c.sluiceStationSelected,'coquina','The most valuable fresh pile comes first');
c.paydirt.tailings.coquina=[6,0,0,0,0];
c.sluiceStationSelect();
assert.equal(c.sluiceStationSelected,'topsoil','Washing a new pile takes priority over ordinary tailings');
c.paydirt.tailings.coquina=[5,0,0,0,1];
c.sluiceStationSelect();
assert.equal(c.sluiceStationSelected,'coquina','An escaped specimen takes priority');
c.paydirtReset(); c.paydirt.stored.topsoil=0;
assert.equal(c.paydirtCollect('gold', 20, 12), 0, 'Ore uses the existing cargo path');
assert.equal(c.paydirtCollect('foundation', 4, 12), 0);
for (var i = 0; i < 36; i++) assert.equal(c.paydirtCollect('dirt', 4, 12), 1);
assert.equal(c.paydirtUsed(), 36);
for (i = 0; i < 10; i++) assert.equal(c.paydirtCollect('stone', 4, 12), 0);
assert.equal(c.paydirtUsed(), 36, 'A full bin cannot overcollect');
assert.equal(notices.filter(function(message) { return /Earth bin full/.test(message); }).length, 1, 'Full notice does not spam every discarded tile');
c.upgrades.cargoLevel = 2;
assert.equal(c.paydirtCapacity(), 54);
assert.equal(c.paydirtCollect('stone', 4, 12), 1, 'Cargo upgrades extend only the separate bulk capacity');
assert.equal(c.paydirtDeposit(), 37);
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 37);
assert.equal(c.paydirtDeposit(), 0, 'Repeated docking never duplicates stock');
assert.equal(c.paydirtStart('unknown'), null);
assert.equal(c.paydirtStart('topsoil', -1), null);
assert.equal(c.paydirtStart('topsoil', NaN), null);
assert.equal(c.paydirtStart('topsoil', Infinity), null);

// A legacy save may hold more than the fitted bin. Preserve it and
// process the entire pile with no loss or per-batch limit.
var legacyStock=c.paydirtSave();
legacyStock.held.topsoil=564;
c.paydirtRestore(legacyStock);
assert.equal(c.paydirtDeposit(),564);
assert.equal(c.paydirtStored(),601);
c.paydirt.seed = 987654;
var before = c.paydirtSave();
var whole = plain(c.paydirtStart('topsoil'));
assert.equal(whole.count, 600, 'A full stored material stack washes in one action');
assert(whole.duration > 0 && whole.duration < 50);
assert.equal(c.washSum(whole.load), 600);
assert.equal(c.paydirt.stored.topsoil, 0);
assert.equal(c.paydirtStart('river-gravel'), null, 'The occupied pan prevents a second batch');
assert.equal(c.paydirtClaim(), null, 'Unfinished material has no payout');
var moneyBefore = c.money;
assert.equal(c.paydirtAdvance(Infinity), false);
assert.equal(c.paydirtAdvance(-1), false);
c.paydirtAdvance(0.05);
var mid = c.paydirtSave();
c.paydirtRestore(mid);
assert(mid.pending.elapsed > 0);
assert.deepEqual(plain(c.paydirt.pending.load), whole.load, 'Reload cannot reroll a reserved batch');
assert.deepEqual(plain(c.paydirt.pending.pan), mid.pending.pan, 'Reload preserves captured minerals');
ready();
var finished = plain(c.paydirt.pending), claimed = c.paydirtClaim();
assert.equal(c.money - moneyBefore, finished.value);
assert.deepEqual(plain(claimed.results), finished.results);
assert.equal(c.paydirtClaim(), null, 'Repeated input cannot claim the same pan twice');
assert.equal(c.paydirt.washed.topsoil, c.washSum(claimed.pan));
assert.equal(c.paydirt.washed.topsoil + c.paydirt.stored.topsoil, 600, 'Uncaught minerals return to storage');
assert.equal(c.paydirtRawCount('topsoil'), 0, 'Washed tailings cannot be sold');

c.paydirtRestore(before);
c.paydirtStart('topsoil', 217);
ready();
var first = plain(c.paydirtClaim());
var second = plain(c.paydirtStart('topsoil'));
// The second load includes anything that escaped from the first pan.
assert.deepEqual(first.pan.map(function(n,i){ return n+second.load[i]; }), whole.load,
  'Splitting batches cannot fish for a different sequence');
assert.equal(c.paydirt.rollCounts.topsoil, 600);

var stationBefore = c.paydirtStored();
c.paydirtCollect('dirt', 4, 12);
c.paydirtLoseHeld();
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), stationBefore, 'Death preserves station stock');
assert(c.paydirt.pending, 'Death preserves a running or finished pan');
ready();
c.paydirtClaim();

// A repeatable large sample demonstrates rare retention and the table budget.
c.paydirtReset(); c.paydirt.seed = 1729;
c.paydirt.stored['crystal-grit'] = 20000;
var jackpot = c.paydirtStart('crystal-grit');
assert(jackpot.load[3] && jackpot.load[4], 'Large load includes both specimen tiers');
ready();
for (var retry=0; retry<5 && (!jackpot.pan[3] || !jackpot.pan[4]); retry++) {
  var caught = c.washSum(jackpot.pan);
  c.paydirtRetry();
  ready();
  assert(c.washSum(jackpot.pan) >= caught, 'A second pass keeps recovered minerals');
}
assert(jackpot.results.some(function(row) { return row.rarity === 'rare'; }), 'Recovered rare');
assert(jackpot.results.some(function(row) { return row.rarity === 'exceptional'; }));
var value = jackpot.results.reduce(function(sum, row) { return sum + row.value * row.count; }, 0);
assert.equal(value, jackpot.value);
c.paydirtClaim();
assert(c.paydirt.finds['crystal-grit-rare'].count > 0);
assert(c.paydirt.finds['crystal-grit-exceptional'].count > 0);
var saved = c.paydirtSave();
c.paydirtRestore(saved);
assert.deepEqual(plain(c.paydirt.finds), saved.finds, 'Permanent specimens survive reload');
c.paydirtLoseHeld();
assert.deepEqual(plain(c.paydirt.finds), saved.finds, 'Permanent specimens survive recovery');

c.paydirtRestore({ held: { topsoil: -20, shale: NaN }, stored: { topsoil: Infinity, shale: 3.7 } });
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 3);
c.paydirtRestore(null);
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 0, 'Missing stock is never a free wash');
assert.equal(c.paydirt.pending, null);
assert.deepEqual(plain(c.paydirt.finds), {});

var mining = read('080-update-camera.js'), explosions = read('060-shop-logic.js'), save = read('047-save.js');
assert(mining.includes('paydirtCollect(oreType, drilling.r, drilling.c)'));
assert(explosions.includes('paydirtCollect(oreType, cell.r, cell.c)'));
assert(!mining.includes('paydirtDeposit()'), 'Driving over the pumps never transfers earth');
assert(read('174-sluice-station.js').includes('paydirtDeposit()'), 'Entering the mill deposits the carried load');
assert(save.includes('paydirt: paydirtSave()') && save.includes('paydirtRestore(env.paydirt)'));
assert.equal((save.match(/paydirtLoseHeld\(\)/g) || []).length, 2, 'Death and bailout both lose only carried earth');
assert(saves.includes('sluice-start') && saves.includes('sluice-claim') && saves.includes('sluice-deposit'));
console.log('Sluice paydirt checks passed: collection, capacity, all 18 materials, deposits, feed times, deterministic batches, persistence, rare finds, death and mining hooks.');
console.log(JSON.stringify(c.PAYDIRT_TYPES.map(function(type) {
  return { material: type.name, fullRecoveryDollarsPerScoop: Math.round(type.loot.reduce(function(sum, row) { return sum + row.value * row.chance; }, 0) * 100) / 100 };
}), null, 2));
