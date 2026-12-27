// Run with node tools/sluice-mining-check.mjs. Exercise the same item values,
// earth bin, flint rolls and reading clock that drive the in-game readout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = name => readFileSync(new URL('../js/sluice/' + name + '.js', import.meta.url), 'utf8');
const game = vm.createContext({
  SKY_ROWS: 4, ENABLE_BATH: true, p3El: {}, SEAM_REWARD: 25000,
  sfxPlay() {}, saveNow() {}
});
const ore = source('010-constants'), effects = source('130-render-mine-break');
vm.runInContext(ore.slice(ore.indexOf('  var ORES ='), ore.indexOf('  var ORE_SLOT_BREAKS =')), game);
vm.runInContext(effects.slice(effects.indexOf('  function mineTier('), effects.indexOf('  function spawnMineBreak(')), game);
for (const file of ['171-pay-dirt', '079-forge-resources', '314-mining-finds']) {
  vm.runInContext(source(file), game);
}
const rows = game.miningRows;
for (const hz of [30, 60, 144]) {
  game.miningReset();
  game.miningOre('coal');
  let frames = 0;
  while (rows.length && frames < hz * 5) {
    game.miningAge(1 / hz, 4);
    frames++;
  }
  assert.ok(Math.abs(frames / hz - 2.6) <= 1.01 / hz, 'consistent lifetime at ' + hz + ' Hz');
}

const shiny = {type: 'copper', shiny: true};
for (const ore of ['copper', shiny, 'coal', 'copper', shiny, 'gold', 'iron', 'coal', 'gold']) game.miningOre(ore);
assert.equal(rows.length, 5);
assert.equal(rows[0].key, 'copper:shiny');
assert.equal(rows[0].count, 2);
assert.equal(rows[0].value, game.cargoUnitValue(shiny) * 2);
assert.equal(rows.find(r => r.key === 'copper').value, game.cargoUnitValue('copper') * 2);
const unread = rows[1];
game.miningAge(1, 1);
assert.equal(unread.left, unread.seconds, 'queued finds keep their reading time');
const shown = new Set();
for (let f = 0; rows.length && f < 160; f++) {
  shown.add(rows[0].key);
  game.miningAge(0.1, 1);
}
assert.equal(shown.size, 5, 'a one-row display still shows each find');
assert.equal(rows.length, 0);

game.paydirtReset();
game.paydirtCollect('stone', game.SKY_ROWS, 0);
game.miningAge(0.5, 2);
game.paydirtCollect('stone', game.SKY_ROWS, 0);
assert.ok(rows[0].detail, 'first discovery keeps its washing hint');
assert.equal(rows[0].count, 2);
assert.equal(rows[0].value, 0, 'bulk material has no sale price yet');
assert.equal(rows[0].left, rows[0].seconds);
game.paydirt.held.topsoil = game.paydirtCapacity() - 2;
assert.equal(game.paydirtCollect('stone', game.SKY_ROWS, 0), 0);
assert.equal(rows[0].key, 'bin');
assert.equal(rows[1].count, 2, 'rejected scoop never increments the readout');
game.miningNotice('Cargo full');
game.miningAge(1, 4);
const warning = rows.find(r => r.key === 'block'), left = warning.left;
game.miningNotice('Cargo full');
assert.equal(rows.filter(r => r.key === 'block').length, 1);
assert.equal(warning.left, left, 'holding a direction cannot pin the warning');
game.forgeStoneSinceFlint = game.FORGE_FLINT_GUARANTEE - 1;
assert.ok(game.forgeStoneDrop('stone'));
assert.equal(rows.find(r => r.key === 'flint').count, 1);
game.miningCore();
assert.equal(rows.length, 1);
assert.equal(rows[0].value, game.SEAM_REWARD);
console.log('Mining checks passed for grouped finds, grades, timing, overflow, flint and the core reward.');
