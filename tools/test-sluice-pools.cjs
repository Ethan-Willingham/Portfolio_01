// node tools/test-sluice-pools.cjs
// Check the real placement and save routines before parked particles stream in.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '../js/sluice', name + '.js'), 'utf8');
const g = vm.createContext({
  TILE:32, LIQUID_CELL:2.5, LIQUID_PDELTA:0.5, SKY_ROWS:4, DECK_CENTER_COL:160,
  COLS:320, TOTAL_ROWS:300, STONE_PROTO:{type:'stone'}, ORES:{}, rain:{parked:[]},
  world:Array.from({length:300}, () => Array(320).fill({type:'dirt'})),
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
const bed = g.world[rose.base+1], stone = bed[rose.c];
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
