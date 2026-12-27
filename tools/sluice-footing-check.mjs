// Run with node tools/sluice-footing-check.mjs. Exercise the actual deck
// layout on a fresh site and when upgrading an excavated valley.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const game = vm.createContext({
  TILE: 32, DECK_ROW: 4, DECK_CENTER_COL: 159, DECK_LEFT_COL: 155,
  world: [], stationCenterCol: () => game.DECK_CENTER_COL - 2,
  DIRT_PROTO: Object.freeze({type:'dirt', hp:1}),
  ORES: {dirt:{hp:1}, stone:{hp:3}, foundation:{hp:999999}}
});
for (const file of ['030-worldgen', '172-sluice']) {
  vm.runInContext(readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8'), game);
}

const row = game.world[game.DECK_ROW] = Array(320).fill(game.DIRT_PROTO);
const bank = row[143] = {type:'stone', hp:3};
game.surfacePonds.push({cL:132, cR:142});
game.laySluiceFooting(false);
assert.equal(row[143], bank);
assert.equal(row[153], game.DIRT_PROTO, 'The first downward drill must still work at spawn');
for (let col = 144; col <= 154; col++) {
  if (col !== 153) assert.equal(row[col].type, 'foundation');
}

const legacy = [null, {type:'stone', hp:2}, {type:'coal', hp:3}, {type:'stone', hp:3, shiny:true}];
row.fill(game.DIRT_PROTO, 144, 155);
row.splice(145, legacy.length, ...legacy);
row[153] = null;
game.laySluiceFooting(true);
assert.equal(row[153], null, 'A drilled spillway must stay open');
assert.deepEqual(row.slice(145,149), legacy);
assert.equal(row[144].type, 'foundation');
assert.equal(row[154].type, 'foundation');
assert.equal(row[143], bank);
const once = row.slice();
game.laySluiceFooting(true);
assert.deepEqual(row, once);
console.log('Sluice footing OK: tower, hatch, bank, worked terrain, repeat loads.');
