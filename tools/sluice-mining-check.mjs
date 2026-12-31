// Run with node tools/sluice-mining-check.mjs. Exercise the same item values,
// earth bin, flint rolls and reading clock that drive the in-game readout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../js/sluice/' + name + '.js', import.meta.url), 'utf8');
const game = vm.createContext({
  SKY_ROWS: 4, ENABLE_BATH: true, p3El: {}, SEAM_REWARD: 25000,
  sfxPlay() {}, saveNow() {}, p3:{oreSales:0},
  document:{documentElement:{hasAttribute(){return false;}}}, location:{search:''}
});
const ore = source('010-constants'), effects = source('130-render-mine-break');
vm.runInContext(ore.slice(ore.indexOf('  var ORES ='), ore.indexOf('  var ORE_SLOT_BREAKS =')), game);
vm.runInContext(effects.slice(effects.indexOf('  function mineTier('), effects.indexOf('  function spawnMineBreak(')), game);
for (const file of ['061-store', '171-pay-dirt', '171-wash-flow', '079-forge-resources', '314-mining-finds']) {
  vm.runInContext(source(file), game);
}

for (const hz of [30, 60, 144]) {
  game.miningReset();
  game.miningOre('coal');
  let frames = 0;
  while (game.miningFind && frames < hz * 5) {
    game.miningAge(1 / hz);
    frames++;
  }
  assert.ok(Math.abs(frames / hz - 1.65) <= 1.01 / hz, 'consistent lifetime at ' + hz + ' Hz');
}

const shiny = {type:'copper', shiny:true};
game.miningOre('copper');
game.miningAge(0.6);
game.miningOre('copper');
assert.equal(game.miningFind.count, 2, 'same vein updates one line');
assert.equal(game.miningFind.value, game.cargoUnitValue('copper') * 2);
game.miningOre(shiny);
assert.equal(game.miningFind.count, 1, 'different grades never inflate the count');
assert.equal(game.miningFind.value, game.cargoUnitValue(shiny));
const charge = ['copper', shiny, 'coal', 'copper', shiny, 'gold', 'iron', 'coal', 'gold'];
game.miningBlast(charge);
assert.equal(game.miningFind.art, 'copper');
assert.equal(game.miningFind.shiny, true, 'shiny find leads a mixed blast');
assert.equal(game.miningFind.count, 2);
assert.equal(game.miningFind.more, 7);
assert.equal(game.miningFind.value, charge.reduce((sum,u) => sum + game.cargoUnitValue(u),0));
game.miningAge(3);
assert.equal(game.miningFind, null, 'no follow-up queue after a blast');
game.miningBlast(['gold','gold','gold']);
assert.equal(game.miningFind.count, 3);
assert.equal(game.miningFind.more, 0);
game.miningReset();

game.paydirtReset();
game.p3.oreSales = game.MILL_TRADE - 1;
for (let i=0; i<game.paydirtCapacity()+1; i++) {
  assert.equal(game.paydirtCollect('dirt',game.SKY_ROWS,0),0);
  assert.equal(game.paydirtCollect('stone',game.SKY_ROWS,0),0);
}
assert.equal(game.paydirtUsed()+game.paydirtStored(),0);
assert.equal(game.paydirt.revision,0);
assert.equal(game.miningWarning,null);
assert.equal(game.miningFind,null);
assert.equal(game.forgeReserveNeeded('coal'),0);
game.p3.oreSales = game.MILL_TRADE;
assert.equal(game.paydirtCollect('dirt', game.SKY_ROWS, 0),1);
assert.ok(game.miningFind.detail, 'The first eligible scoop introduces washing');
game.miningAge(3);
const quietLoad = game.paydirtCapacity() - 3;
for (let i = 1; i < quietLoad; i++) game.paydirtCollect('dirt', game.SKY_ROWS, 0);
assert.equal(game.paydirtUsed(), quietLoad);
assert.equal(game.miningFind, null, 'ordinary earth only updates the Sluice counter');
game.paydirtCollect('stone', game.SKY_ROWS, 0);
assert.ok(game.miningFind.detail, 'new material keeps its washing hint');
game.miningAge(3);
game.paydirtCollect('stone', game.SKY_ROWS, 0);
assert.equal(game.miningFind, null, 'known gravel stays quiet');
game.paydirt.held.topsoil = game.paydirtCapacity() - 2;
assert.equal(game.paydirtCollect('stone', game.SKY_ROWS, 0), 0);
assert.equal(game.miningWarning.key, 'bin');
assert.equal(game.miningFind, null, 'no pickup for a rejected scoop');
game.miningNotice('Cargo full');
game.miningAge(1);
const left = game.miningWarning.left;
game.miningNotice('Cargo full');
assert.equal(game.miningWarning.left, left, 'holding a direction cannot pin a warning');
game.p3.oreSales = game.BATH_TRADE - 1;
game.forgeStoneSinceFlint = game.FORGE_FLINT_GUARANTEE - 1;
assert.equal(game.forgeStoneDrop('stone'),false);
assert.equal(game.miningFind,null);
assert.equal(game.forgeStoneSinceFlint,game.FORGE_FLINT_GUARANTEE - 1);
game.p3.oreSales = game.BATH_TRADE;
assert.ok(game.forgeStoneDrop('stone'));
assert.equal(game.miningFind.count, 1);
assert.equal(game.miningFind.art, 'flint');
game.miningCore();
assert.equal(game.miningWarning, null);
assert.equal(game.miningFind.value, game.SEAM_REWARD);
console.log('Mining checks passed for quiet earth, single-line finds, timing, blasts, capacity, flint and the core.');
