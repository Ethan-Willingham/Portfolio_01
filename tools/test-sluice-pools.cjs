// node tools/test-sluice-pools.cjs
// Check the real placement and save routines before parked particles stream in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../js/sluice', name + '.js'), 'utf8');
const g = vm.createContext({
  TILE:32, LIQUID_CELL:2.5, LIQUID_PDELTA:0.5, SKY_ROWS:4, DECK_CENTER_COL:160,
  COLS:320, TOTAL_ROWS:300, STONE_PROTO:{type:'stone',hp:2}, ORES:{stone:{hp:2},dirt:{hp:1}}, rain:{parked:[]},
  world:Array.from({length:300}, () => Array(320).fill({type:'dirt',hp:1})),
  tileAt:(r,c) => g.world[r][c], liquidPointInMiner:() => false
});
for (const file of ['073-liquid-deposits','114-watershed','115-hollows']) vm.runInContext(read(file),g);
g.mineralLiquidTick = () => {};
g.hollowsGenerate();
function count() {
  return Object.values(g.mineralLiquidParked).reduce((n,a) => n + a.length/3, 0);
}
function checkAir(type) {
  for (const a of Object.values(g.mineralLiquidParked)) {
    for (let k=0;k<a.length;k+=3) {
      assert.equal(a[k],type);
      assert.equal(g.tileAt(Math.floor(a[k+2]/32),Math.floor(a[k+1]/32)),null);
    }
  }
}
const old = [3072,4656,0,3792,2760,0];
const volumes = g.hollowsSites.map(s => {
  g.mineralLiquidParked = {};
  g.hollowFill(s);
  const n = count();
  checkAir(s.water);
  if (s.index===3) {
    const cols = new Set();
    let deepest = 0;
    for (const a of Object.values(g.mineralLiquidParked)) {
      for (let j=0;j<a.length;j+=3) {
        cols.add(Math.floor(a[j+1]/32)-s.c);
        const depth = a[j+2]-s.base*32;
        assert(depth>0,'dry landings');
        deepest = Math.max(deepest,depth);
      }
    }
    assert.equal(cols.size,11);
    assert.equal(Math.min(...cols),-5);
    assert.equal(Math.max(...cols),5);
    assert(deepest>3.9*32 && deepest<4*32);
  }
  if (s.water<0) assert.equal(n,0);
  else assert(n>old[s.index]*2,s.name);
  g.hollowFill(s);
  assert.equal(count(),n,'re-entry');
  return n;
});
assert(volumes[3]>old[3]*4);
assert.equal(g.hollowsSave().highWater,true);
const rose = g.hollowsSites[3];
g.mineralLiquidParked = {};
g.hollowRaiseSavedPools();
assert.equal(count(),0,'empty bowls stay empty');
for (let i=0;i<old[3];i++) g.mineralLiquidPark(2,rose.entryX,rose.base*32+10);
const bed = g.world[rose.bed], stone = bed[rose.c];
bed[rose.c] = null;
g.hollowRaiseSavedPools();
assert.equal(count(),old[3],'respect a drain');
bed[rose.c] = stone;
g.hollowRaiseSavedPools();
const upgraded = count();
assert(upgraded>3*old[3]);
g.hollowRaiseSavedPools();
assert.equal(count(),upgraded,'no second layer');
checkAir(2);

// The old six-column bowl sits above the new bed. Conversion must never
// erase a vein or an interrupted bore, or run again on a fresh save.
const saved = g.hollowsSave();
assert(saved.deepGlass);
delete saved.deepGlass;
const {c,base} = rose;
for (let x=-5;x<=5;x++) {
  const depth = [1,2,1,1,2,1][x+2] || 0;
  for (let y=depth;y<=4;y++) g.world[base+y][c+x]=g.STONE_PROTO;
}
const vein = g.world[base+2][c-2]={type:'gold'};
const cut = g.world[base+1][c+3]={type:'stone',hp:2,bore:{}};
const drained = g.world[base+2][c+2]=null;
g.hollowsRestore(saved);
assert.equal(g.world[base+2][c-2],vein);
assert.equal(g.world[base+1][c+3],cut);
assert.equal(g.world[base+2][c+2],drained);
assert.equal(g.world[base+3][c],null);
assert.equal(g.world[base+4][c],g.STONE_PROTO);
assert.equal(count(),upgraded,'existing brine is conserved');
g.world[base+1][c]=g.STONE_PROTO;
g.hollowsRestore(g.hollowsSave());
assert.equal(g.world[base+1][c],g.STONE_PROTO,'convert once');

const pockets = g.watershedShapes.map((shape,i) => {
  g.mineralLiquidParked = {};
  const s = g.watershedPocket(10,10+10*i,i,true);
  g.watershedOpen(s);
  assert.equal(count(),0,'sealed');
  const b = s.seal[0];
  g.world[b.r][b.c] = null;
  g.watershedOpen(s);
  checkAir(0);
  assert(count()>0);
  return count();
});
console.log('PASS chamber volumes',volumes,'and breached seams',pockets);
