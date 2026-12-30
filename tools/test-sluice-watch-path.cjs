// node tools/test-sluice-watch-path.cjs
// Exercise the actual field and collision queries with hand-dug cross sections.
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const assert = require('node:assert/strict');
const read = name => fs.readFileSync(path.resolve(__dirname, '../js/sluice', name+'.js'), 'utf8');
const collision = read('070-collision-liquids');
const TILE=32, SKY_ROWS=4, COLS=45, TOTAL_ROWS=48;
const math=Object.create(Math);
let seed=105;
math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const s=vm.createContext({TILE, SKY_ROWS, COLS, TOTAL_ROWS, Math:math});
vm.runInContext(collision.slice(0,collision.indexOf('  // ----- Surface fireplace')),s);
vm.runInContext(read('086-watch-path'),s);
const rock={type:'stone'};
const mid=c=>(c+.5)*TILE;
const cut=(c,r)=>s.world[r][c]=null;
function reset() {
  s.world=Array.from({length:TOTAL_ROWS},(_,r)=>Array(COLS).fill(r<SKY_ROWS?null:rock));
  s.watchPathReset();
}
function make(x,y,vx=0,sky=false) {
  return {kind:'roach',x,y,vx,vy:sky?130:0,sky,fromSky:sky,dir:1,stride:0,angle:0};
}
function tick(e,x,y,hz=60,speed=102) {
  s.watchPathTick(1/hz,x,y);
  s.watchMoveFoe(e,1/hz,speed);
  const h=s.watchFoeRadius(e);
  for(const X of [e.x-h+.001,e.x+h-.001])for(const Y of [e.y-h+.001,e.y+h-.001])
    assert.equal(s.tileAt(Math.floor(Y/TILE),Math.floor(X/TILE)),null,
      e.kind+' clipped rock at '+e.x+','+e.y);
}
function reaches(e,x,y,hz=60,speed=102) {
  for(let k=0;k<hz*16;k++){
    tick(e,x,y,hz,speed);
    if(Math.hypot(e.x-x,e.y-y)<5)return;
  }
  assert.fail(e.kind+' stuck at '+e.x+','+e.y+' pursuing '+x+','+y);
}
for(const hz of [20,60,144]) {
  reset();
  // One-tile shaft with a dogleg. The blind shaft closer to the target's
  // horizontal position is not a way into this tunnel.
  for(let r=4;r<=19;r++)cut(20,r);
  for(let c=21;c<=28;c++)cut(c,19);
  for(let r=20;r<=31;r++)cut(28,r);
  for(let r=4;r<=13;r++)cut(29,r);
  s.watchPathTick(1/hz,mid(28),mid(31));
  assert.equal(s.watchShaftX(),mid(20));
  let spot=s.watchCrawlPoint(15,15);
  assert.deepEqual([spot.x,spot.y],[mid(25),mid(19)]);
  assert.equal(s.watchCrawlPoint(37,50),null);
  // A local roach must descend at walking pace even in a clear shaft.
  const local=make(mid(20),mid(6)), pace=24;
  for(let n=0;n<2*hz;n++){
    tick(local,mid(28),mid(31),hz,pace);
    assert(local.vy<=pace+.001,'local roach fell off the shaft wall');
  }
  assert(Math.abs(local.y-mid(6)-2*pace)<.01,'steady crawl down the shaft');
  assert(Math.abs(local.x-20*TILE-s.watchFoeRadius(local))<.01,'feet on shaft wall');
  reaches(local,mid(28),mid(31),hz);
  reaches(local,mid(13),mid(3),hz,180);
  for(const side of [-1,1]){
    const e=make(mid(20+side*7),SKY_ROWS*TILE-390,-side*30,true);
    let fastest=0;
    for(let n=0;n<6*hz && e.y<mid(13);n++){
      tick(e,mid(28),mid(31),hz);
      if(e.y>mid(6))fastest=Math.max(fastest,e.vy);
    }
    assert.equal(e.sky,false);
    assert(fastest>360,'a clear drop accelerates under gravity');
    reaches(e,mid(28),mid(31),hz);
    // A fast return trip reverses the route instantly.
    reaches(e,mid(13),mid(3),hz,180);
  }
}
reset();
for(let c=3;c<=21;c++)if(c!==10)cut(c,21);
const trapped=make(mid(8),mid(21));
for(let i=0;i<90;i++)tick(trapped,mid(16),mid(21));
assert.equal(s.watchCrawlPoint(9,20),null);
assert.equal(s.watchShaftX(),null);
assert.equal(trapped.x,mid(8),'no shortcuts through rock');
cut(10,21);
reaches(trapped,mid(16),mid(21));
s.world[21][14]=rock;
const blocked=make(mid(13),mid(21));
for(let n=0;n<120;n++)tick(blocked,mid(16),mid(21),20,220);
assert(blocked.x<=14*TILE-s.watchFoeRadius(blocked),'a stale route must not cross a new wall');
reset();
for(let r=4;r<=25;r++)cut(2,r);
s.watchPathTick(1/60,mid(2),mid(22));
const falling=make(mid(2),-220,0,true);
reaches(falling,mid(2),mid(22),30);
assert.equal(falling.sky,false);
s.watchPathReset();
s.watchPathTick(1/60,mid(22),mid(3));
assert.equal(s.watchShaftX(),mid(2));
// A single destination can connect to over 32k walked cells in the deep
// caves. Only a foe on the far side of the valley needs the long search.
const valley=vm.createContext({
  TILE, SKY_ROWS, COLS:640, TOTAL_ROWS:1412, Math:math,
  tileAt:(r,c)=>r<SKY_ROWS || (r<1204 && c>=302 && c<=338)?null:rock
});
vm.runInContext(read('086-watch-path'),valley);
valley.watchPathTick(1/60,mid(320),mid(1203));
assert(valley.watchCrawlPoint(4,7));
assert(valley.watchPath.count<150,'nearby ambush should only explore the first few rings');
assert.equal(valley.watchShaftX(),mid(320));
assert(valley.watchPath.count>32768,'exercise the full depth');
const n=valley.watchPath.count;
valley.watchPathTick(1/60,mid(320)+1,mid(1203));
assert(valley.watchCrawlPoint(4,7));
assert.equal(valley.watchPath.count,n,'reuse the field for a nearby second creature');
console.log('PASS watch routes, both approaches, shaft crawling, sky falls, bends, climbs, wall contact, fresh cuts and target jumps at 20/60/144 Hz');
