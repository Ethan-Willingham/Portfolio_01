// Check both banks of the new approach and the old site on save reload.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const game = vm.createContext({
  SINGLE_TOWN: true, millOpenForTrade: () => true,
  TILE: 32, DECK_ROW: 4, SKY_ROWS: 4, COLS: 320, DECK_CENTER_COL: 159, DECK_LEFT_COL: 155,
  world: [], DIRT_PROTO: Object.freeze({type:'dirt', hp:1}), STONE_PROTO: Object.freeze({type:'stone', hp:3}),
  ORES: {dirt:{hp:1}, stone:{hp:3}, foundation:{hp:999999}}
});
for (const file of ['030-worldgen', '081-creek', '114-watershed', '158-rain-lakes', '171-wash-flow', '172-sluice']) {
  vm.runInContext(readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8'), game);
}
game.paydirt={trays:3};
for (let r = 4; r <= 9; r++) game.world[r] = Array(game.COLS).fill(game.DIRT_PROTO);
const row = game.world[game.DECK_ROW];
game.rainGenerateLakes();
game.laySluiceFooting(false);
const lake = game.surfacePonds[1];
assert.equal(lake.cR + 2, game.sluiceFootingLeft());
assert.equal(row[lake.cR + 1], game.STONE_PROTO);
game.watershedFeed(2700);
assert.equal(game.watershedSpring.lake, lake);
for (let col = 134; col <= 147; col++) assert.equal(row[col].type, 'foundation');
for (let col = 148; col <= 151; col++) assert.equal(row[col], game.DIRT_PROTO);
assert.equal(row[152].type, 'foundation');
assert.equal(row[153], game.DIRT_PROTO, 'The first downward drill must still work at spawn');
assert.equal(row[154].type, 'foundation');
assert.equal(game.sluiceOutletX(), 4912);
assert.ok(game.WASH_SLOPE > 0 && game.WASH_SLOPE < 0.2);
for (let trays=3;trays<=5;trays++) {
  game.paydirt.trays=trays;
  const deck=game.sluicePlatform();
  assert.ok(deck.x>=game.sluiceFootingLeft()*game.TILE && deck.x+deck.w<game.sluiceOutletX());
  assert.equal(deck.y + game.washScreenY(trays) + 26, game.DECK_ROW*game.TILE);
  const lipY=game.washGeometry(trays-1).y + game.WASH_RUN*game.WASH_SLOPE;
  assert.ok(game.washScreenY(trays)>lipY+6,'The screen clears the last tray.');
  assert.ok(game.washScreenY(trays)+6<game.washGeometry(trays).y,'The next tray fits below all live water.');
  for(let i=1;i<trays;i++) {
    const top=game.washGeometry(i-1), bottom=game.washGeometry(i);
    assert.equal(top.dir,-bottom.dir);
    assert.ok(bottom.y>top.y+game.WASH_RUN*game.WASH_SLOPE);
    const lip=top.x+game.WASH_RUN*top.dir;
    assert.ok((lip-bottom.x)*bottom.dir>0 && (lip-bottom.x)*bottom.dir<game.WASH_RUN);
  }
}
game.player = {x:game.sluiceAnchorX(),y:102};
game.PLAYER_W = 22;
assert(game.p3AtGate());
game.player.x = 4901;
assert(game.p3AtGate());

const oldLake = {cL:132, cR:142, beds:lake.beds};
game.surfacePonds.splice(1,1,oldLake);
game.watershedFeed(2700);
assert.equal(game.watershedSpring.lake, oldLake);
row.fill(null, 132, 143);
row[143] = game.STONE_PROTO;
const legacy = [null, {type:'stone', hp:2}, {type:'coal', hp:3}, {type:'stone', hp:3, shiny:true}];
row.fill(game.DIRT_PROTO, 144, 155);
row.splice(145, legacy.length, ...legacy);
row[153] = null;
game.laySluiceFooting(true);
assert.equal(row[153], null, 'A drilled spillway must stay open');
assert.deepEqual(row.slice(145,149), legacy);
assert.equal(row[144].type, 'foundation');
assert.equal(row[154].type, 'foundation');
assert.equal(row[143], game.STONE_PROTO);
assert(row.slice(132,143).every(tile => tile === null));
const once = row.slice();
game.laySluiceFooting(true);
assert.deepEqual(row, once);
console.log('Sluice footing OK: two pads, banks, spring, gate, old pond, worked terrain and repeat loads.');
