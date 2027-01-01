// Exercise the actual street entrance and older shoreline layouts without a GPU.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

function valley(shore) {
  const row = Array(320).fill({type: 'dirt', hp: 1});
  const surfacePonds = shore ? [{cL: shore, cR: shore + 8}] : [];
  if (shore) {
    row.fill(null, shore, shore + 9);
    row[shore - 1] = row[shore + 9] = {type: 'stone', hp: 2};
  }
  const s = vm.createContext({
    TILE: 32, SKY_ROWS: 4, COLS: 320, DECK_CENTER_COL: 159, DECK_LEFT_COL: 155, DECK_RIGHT_COL: 170,
    document: {documentElement: {hasAttribute: () => false}}, location: {search: ''}, p3: {oreSales: 0},
    ENABLE_BATH: true, window: {}, world: {length: 5, 4: row}, surfacePonds,
    ORES: {dirt: {hp: 1}, stone: {hp: 2}}, terrainClearedKinds: {}, invalidateTerrainAround() {},
    PLAYER_W: 22, PLAYER_H: 26, player: {x: 0, y: 102, onGround: true}, keys: {}, liquidCatalog: [{}]
  });
  for (const file of ['061-store', '072-bath', '074-bath-silos']) {
    vm.runInContext(readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8'), s);
  }
  return s;
}

for (const shore of [190, 186, 185]) {
  const s = valley(shore), row = s.world[4], bank = row[shore - 1];
  const col = Math.min(178, shore - 8);
  assert(s.bathPickSite());
  assert.equal(s.banyaX, col * s.TILE);
  assert.equal(row[shore - 1], bank);
  assert.equal(row[shore], null);
  assert.equal(s.bathSilosExteriorRect().x, (shore + 10) * s.TILE);
  const door = s.banyaX + 122;
  assert(s.isPointOnBanya(door, 85));
  s.player.x = door - s.PLAYER_W / 2;
  let entries = 0;
  s.bathEnter = () => entries++;
  s.bathFrame(0.5);
  assert.equal(s.bathDoorT, 0, 'shutters stay closed before the opening sale');
  s.p3.oreSales = s.BATH_TRADE;
  s.bathFrame(0.5);
  assert.equal(s.bathDoorT, 1);
  assert.equal(entries, 0);
  s.keys.e = true;
  s.bathFrame(0.1);
  assert.equal(entries, 1);
}

const previous = valley(186);
const row = previous.world[4];
row.fill({type: 'foundation', hp: 999999}, 171, 181);
row[183] = null;
assert(previous.bathPickSite());
assert.equal(previous.banyaX, 176 * 32, 'retreat only as far as the old shaft demands');
assert.equal(row[183], null);
assert.equal(row[171].type, 'foundation', 'original paving survives');

const dry = valley();
dry.bathSiloRestore({version: 1, siteX: 180 * 32, tanks: [{type: 0, count: 1430, temp: 38}]}, 0);
const site = dry.bathSilosExteriorRect().x;
assert(site >= dry.banyaX + dry.BANYA_W / 2 + 244 + 22, 'full line and brace clear the tanks');
assert.equal(dry.bathSilos.tanks[0].count, 1430);
assert.equal(dry.bathSilos.tanks[0].temp, 38);
console.log('Bath site OK: dry approach, entrance, old banks, worked ground and stored water.');
