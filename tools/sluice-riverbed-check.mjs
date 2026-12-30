// Run with node tools/sluice-riverbed-check.mjs. Use the real generator
// and artist's face selection. Count repaints without a graphics device.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const rock = Object.freeze({type:'stone'}), dirt = Object.freeze({type:'dirt'});
const world = Array.from({length:32},(_,r)=>Array(640).fill(r < 4 ? null : dirt));
const game = vm.createContext({
  world, TILE:32, SKY_ROWS:4, COLS:640, DECK_CENTER_COL:319, STONE_PROTO:rock, surfacePonds:[],
  SINGLE_TOWN:true, TOTAL_ROWS:world.length, hollowsSites:[], mineralDeposits:[], rain:{absorbed:0},
  tileAt:(r,c)=>world[r][c], getTileObj:(r,c)=>world[r][c],
  document:{createElement:()=>({})}, ctx:{drawImage(){}}
});
for (const file of ['100-render-terrain','114-watershed','114-riverbed','115-hollows',
                    '130-render-mine-break','158-rain-lakes','172-render-surface-transition']) {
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

// The shallow six-column aquifer and both larger stepped chambers.
// Keep the camera below the lakes so the paint count only includes pockets.
Object.assign(game, {cam:{x:290*T,y:12*T},screenW:70*T,screenH:18*T});
const pockets = [[3,18],[-25,11],[26,9]].map(([dc,dr],kind)=>
  game.watershedPocket(game.DECK_CENTER_COL+dc, sky+dr, kind, true));
assert.ok(pockets.every(Boolean));
const initial = paints;
let walls = 0;
game.watershedWall = () => { walls++; return {width:640,height:384}; };
game.watershedBackdrop();
assert.equal(walls,0,'Sealed chambers do not allocate backgrounds');
game.drawRiverBeds();
assert.equal(paints,initial,'Sealed pockets stay hidden');
for (const s of pockets) {
  // Enter through the right shoulder, leaving the raised roof intact.
  s.nozzle = s.seal.find(b=>b.dy < 0 && b.c === s.c+s.w-1);
  world[s.nozzle.r][s.nozzle.c] = world[s.nozzle.r][s.nozzle.c+1] = null;
  s.open = true;
  s.head = s.kind ? 400 : 0;
}
const snapshot = () => JSON.stringify({
  world, watershed:game.watershedSave(), seals:game.watershedPockets.map(s=>s.seal)
});
const opened = snapshot();
game.drawRiverBeds();
assert.equal(paints,initial+3,'A drained pocket keeps its bed');
for (const s of pockets) {
  const {bed} = game.watershedShapes[s.kind];
  assert.equal(face(s,s.nozzle.r,s.nozzle.c),0,'The breach has no rim');
  for (const b of s.faces) {
    if (b.dy<0 && world[b.r][b.c]) assert.equal(face(s,b.r,b.c),game.RIVER_STONE,'No ceiling gravel');
  }
  for (let i=0;i<bed.length;i++) {
    const mask = face(s,s.r+bed[i],s.c+i);
    assert.ok(mask & game.RIVER_TOP);
    if (bed[i]<bed[i+1]) assert.ok(mask & game.RIVER_RIGHT);
    if (bed[i]<bed[i-1]) assert.ok(mask & game.RIVER_LEFT);
  }
}
for (let i=0;i<100;i++) {
  game.watershedBackdrop();
  game.drawRiverBeds();
}
assert.equal(walls,3,'One background per opened cavern');
assert.equal(paints,initial+3,'Stationary pockets reuse their paintings');
assert.equal(snapshot(),opened,'Rendering must not change terrain, seals or reserves');

// Cut the first tile of each deep run. Its neighbour gains a wet side,
// and the other pockets should not be repainted.
for (const s of pockets) {
  const bed = game.watershedShapes[s.kind].bed;
  const row = s.r+s.h, col = s.c+bed.indexOf(s.h);
  assert.equal(face(s,row,col+1) & game.RIVER_LEFT,0);
  world[row][col] = null;
  const count = paints;
  game.drawRiverBeds();
  assert.equal(paints,count+1);
  assert.equal(face(s,row,col),0);
  assert.ok(face(s,row,col+1) & game.RIVER_LEFT);
}
const cut = snapshot();
game.watershedBackdrop();
assert.equal(walls,3,'Mining the foreground leaves the distant wall in place');
game.watershedRestore(JSON.parse(cut).watershed);
game.drawRiverBeds();
assert.equal(snapshot(),cut,'Reload preserves the cut and does not recharge drained rock');
for (const s of game.watershedPockets) {
  assert.deepEqual(s._riverBed.faces,pockets[s.kind]._riverBed.faces);
}
assert.equal(paints,initial+9,'Each restored bed is painted once');
game.drawRiverBeds();
assert.equal(paints,initial+9);
// Trimming a shelf can change the group at the cut, never the next
// stretch of shoreline. Record the actual placements before rasterizing.
function gravel(left) {
  const stones = [];
  game.riverStone = (_,x,y,w,h,seed,tone) => stones.push({x,y,w,h,seed,tone});
  game.riverGravel({},left,25*T,330*T);
  return stones;
}
const shelf = gravel(322*T);
assert.deepEqual(shelf,gravel(322*T),'Repainting preserves every stone');
const beyondCut = s => s.x >= 324*T;
assert.deepEqual(shelf.filter(beyondCut),gravel(323*T).filter(beyondCut));
assert.ok(shelf.some(s=>s.w<3) && shelf.some(s=>s.w>10),'Mix grit and cobbles');
assert.ok(shelf.every(s=>s.w>0 && s.h>0 && game.riverStoneTones[s.tone]));
console.log('Riverbed checks passed for lakes, aquifers, cuts, drainage, reload, cache reuse and stable gravel.');
