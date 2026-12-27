// Run with node tools/sluice-riverbed-check.mjs. Use the real generator
// and artist's face selection. Count repaints without a graphics device.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const rock = Object.freeze({type:'stone'}), dirt = Object.freeze({type:'dirt'});
const world = Array.from({length:24},(_,r)=>Array(320).fill(r < 4 ? null : dirt));
const game = vm.createContext({
  world, TILE:32, SKY_ROWS:4, COLS:320, DECK_CENTER_COL:159, STONE_PROTO:rock, surfacePonds:[],
  tileAt:(r,c)=>world[r][c], getTileObj:(r,c)=>world[r][c],
  document:{createElement:()=>({})}, ctx:{drawImage(){}}
});
for (const file of ['100-render-terrain','114-watershed','114-riverbed','130-render-mine-break','158-rain-lakes']) {
  vm.runInContext(readFileSync(new URL('../js/sluice/'+file+'.js',import.meta.url),'utf8'),game);
}
let paints = 0;
game.paintRiverBed = ()=>paints++;
game.rainGenerateLakes();
const lake = game.surfacePonds[1], first = lake.cL, sky = game.SKY_ROWS;
const face = (site,r,c) => {
  const b = site._riverBed;
  return b.faces[(r-b.top)*b.w+c-b.left];
};
const before = JSON.stringify(world);
for (const pond of game.surfacePonds) {
  game.drawRiverBed(pond);
  assert.equal(game.rainLakeLined(pond),true);
  for (let c=pond.cL;c<=pond.cR;c++) {
    assert.ok(face(pond,sky+game.rainLakeDepth(pond,c),c) & game.RIVER_TOP);
  }
}
assert.equal(JSON.stringify(world),before);
assert.equal(paints,3);
for (let frame=0;frame<100;frame++) game.drawRiverBed(lake);
assert.equal(paints,3,'An unchanged bed should only blit');

const step = first+3;
assert.equal(face(lake,sky+1,step),game.RIVER_STONE|game.RIVER_TOP|game.RIVER_RIGHT);
assert.equal(face(lake,sky+2,step),game.RIVER_STONE);
world[sky+1][step] = null;
game.drawRiverBed(lake);
assert.equal(paints,4);
assert.equal(face(lake,sky+1,step),0);
assert.ok(face(lake,sky+1,step-1) & game.RIVER_RIGHT);
assert.ok(face(lake,sky+2,step) & game.RIVER_TOP);
assert.equal(game.rainLakeLined(lake),false);

const beforeCave = lake._riverBed.faces.slice();
world[sky+3][first+8] = null;
game.drawRiverBed(lake);
assert.equal(paints,5,'An undercut changes the rock outline');
assert.deepEqual(lake._riverBed.faces,beforeCave,'A separate cave should have no gravel');
game.drawRiverBed(lake);
assert.equal(paints,5,'An unchanged undercut should only blit');
const loaded = {rainFed:true,cL:first,cR:lake.cR,d:lake.d,beds:lake.beds.slice()};
game.drawRiverBed(loaded);
assert.deepEqual(loaded._riverBed.faces,lake._riverBed.faces);
world[sky+2][step] = dirt;
game.drawRiverBed(loaded);
assert.equal(face(loaded,sky+2,step),0,'Do not paint over different material');

// A lone ledge with air above and to the right. Its wash must reach the
// outermost contour, but the corner between two soil cells stays rounded.
const r = sky+3, c = first+4, T = game.TILE;
world[r-1][c] = world[r][c+1] = null;
const covers = (dx,dy) => {
  let hit = false;
  game.addOpenStoneFaces({rect(x,y,w,h) {
    const px = c*T+dx, py = r*T+dy;
    if (x<=px && px<=x+w && y<=py && py<=y+h) hit = true;
  }},r,c);
  return hit;
};
const wobble = game.WOBBLE_AMP_LOW + game.WOBBLE_AMP_HIGH;
assert.ok(covers(T/2,-wobble) && covers(T+wobble,T/2) && covers(T-1,1));
assert.ok(!covers(1,T-1) && !covers(-1,T/2) && !covers(T/2,T+1));
world[r+1][c] = world[r][c-1] = null;
assert.ok(covers(-wobble,T/2) && covers(T/2,T+wobble) && covers(1,T-1));
world[r-1][c] = world[r][c+1] = dirt;
assert.ok(!covers(T-1,1),'A sealed corner no longer needs an exposed face');

// Older flat lake with three vertically exposed wall tiles.
const flat = {rainFed:true,cL:90,cR:96,d:3};
for (let r=sky;r<=sky+flat.d;r++) {
  for (let c=flat.cL-1;c<=flat.cR+1;c++)
    world[r][c] = r===sky+flat.d || c<flat.cL || c>flat.cR ? rock : null;
}
game.drawRiverBed(flat);
for (let d=0;d<flat.d;d++) assert.ok(face(flat,sky+d,89) & game.RIVER_RIGHT);
assert.ok(face(flat,sky+3,93) & game.RIVER_TOP);
console.log('Riverbed checks passed for three lakes, exposed stone, undercuts, mining, adjacent caves, reload, old saves and cache reuse.');
