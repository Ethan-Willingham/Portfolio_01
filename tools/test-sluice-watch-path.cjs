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
vm.runInContext(collision.slice(0,collision.indexOf('  // ----- One-way landing ledges')),s);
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
  // A supported collider always touches real terrain, including frames
  // when the body is pivoting around an outside lip. Feet point into it
  // whichever direction the roach is heading on walls and ceilings.
  if(e.clinging){
    let touches=false;
    for(const X of [e.x-h-.001,e.x+h+.001])for(const Y of [e.y-h-.001,e.y+h+.001])
      if(s.tileAt(Math.floor(Y/TILE),Math.floor(X/TILE)))touches=true;
    assert(touches,'walking without support at '+e.x+','+e.y);
    assert(Math.abs(Math.sin(e.angle)*e.dir-e.nx)<.001);
    assert(Math.abs(Math.cos(e.angle)*e.dir+e.ny)<.001);
  }
}
function reaches(e,x,y,hz=60,speed=102) {
  for(let k=0;k<hz*16;k++){
    tick(e,x,y,hz,speed);
    // The target is at the rig's centre, the roach stays against rock.
    if(e.clinging&&Math.hypot(e.x-x,e.y-y)<=20)return;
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

  // Turn left on a roof, run down its wall, and follow the floor both
  // into and out of a pit. Never hop the gap, even at low frame rates.
  reset();
  const h=s.watchFoeRadius(), roof=10*TILE+h, floor=13*TILE-h;
  for(let r=10;r<=12;r++)for(let c=6;c<=22;c++)cut(c,r);
  for(let r=13;r<=16;r++)for(let c=11;c<=13;c++)cut(c,r);
  const across=make(mid(8),roof);
  let roofRun=false, leftWall=false, bottom=false, outside=false, inside=false;
  for(let i=0;i<hz*12;i++){
    const before=across.angle;
    tick(across,mid(15),13*TILE-13,hz,100);
    assert(across.clinging,'lost contact on a continuous rim');
    if(i)assert(Math.cos(before-across.angle)>.76,'sudden flip around a corner');
    if(across.ny>.999&&across.vx<0)roofRun=true;
    if(across.nx>.999&&across.vy>0&&across.x<7*TILE)leftWall=true;
    if(across.y>16*TILE)bottom=true;
    if(across.toeOffset<-.5)outside=true;
    if(across.toeOffset>3)inside=true;
    if(Math.hypot(across.x-mid(15),across.y-floor)<18)break;
  }
  assert(roofRun&&leftWall&&bottom&&outside&&inside,'must round both kinds of corner');
  assert(Math.hypot(across.x-mid(15),across.y-floor)<20);
  reaches(across,mid(8),roof,hz,105);

  // A distant U and its upside-down equivalent. Both near walls face a
  // dead end on one side, so pursuing the rig first takes us farther away.
  for(const down of [1,-1]){
    reset();
    for(let r=8;r<=38;r++){cut(6,r);cut(37,r);}
    for(let c=6;c<=37;c++)cut(c,down===1?38:8);
    const y=mid(down===1?10:36), u=make(7*TILE-h,y);
    reaches(u,mid(37),y,hz,224);
    reaches(u,mid(6),y,hz,224);
  }

  // Gravity, rather than pursuit, owns motion in open air. A stopped
  // or stunned roach drops as soon as its support is mined out.
  reset();
  for(let r=11;r<=19;r++)for(let c=5;c<17;c++)cut(c,r);
  const drop=make(mid(9),11*TILE+h);
  tick(drop,mid(14),mid(19),hz,0);
  assert(drop.clinging);
  cut(9,10);
  tick(drop,mid(14),mid(19),hz,0);
  assert(!drop.clinging&&drop.vy>0,'removed roof must release a stationary roach');
  const soaked={...drop,submerged:true};
  for(let i=0;i<hz*.4;i++){
    tick(drop,mid(14),mid(19),hz,102);
    tick(soaked,mid(14),mid(19),hz,102);
  }
  assert(!drop.clinging&&drop.x===mid(9)&&!drop.stride,'no running through air');
  assert(soaked.y<drop.y&&soaked.vy<=105.001,'water slows free fall');
  reaches(drop,mid(14),mid(19),hz);
  assert(drop.clinging&&drop.ny<-.99,'land on the floor before walking');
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
for(let i=0;i<120&&falling.y<mid(22);i++)tick(falling,mid(2),mid(22),30);
assert(falling.y>=mid(22)&&!falling.clinging,'cannot stop in midair to bite');
reaches(falling,mid(2),mid(25),30);
assert.equal(falling.sky,false);
s.watchPathReset();
s.watchPathTick(1/60,mid(22),mid(3));
assert.equal(s.watchShaftX(),mid(2));

// The opposite wall is just out of reach but the sides meet 290 m lower.
// Preserve the long detour across field updates without reversing on the
// same wall each time the path through the air happens to look shorter.
const shaft=vm.createContext({
  TILE,SKY_ROWS,COLS,TOTAL_ROWS:360,Math:math,
  tileAt:(r,c)=>c<0||c>=COLS?rock:r<SKY_ROWS||(r<300&&(c===20||c===21))?null:rock
});
vm.runInContext(read('086-watch-path'),shaft);
const detour=make(20*TILE+shaft.watchFoeRadius(),mid(10));
let lowest=0;
for(let i=0;i<2000;i++){
  shaft.watchPathTick(.05,22*TILE-13,mid(10));
  shaft.watchMoveFoe(detour,.05,214);
  lowest=Math.max(lowest,detour.y);
  assert(detour.clinging,'lost wall on distant detour');
  if(Math.hypot(detour.x-(22*TILE-13),detour.y-mid(10))<20)break;
}
assert(lowest>299*TILE&&Math.hypot(detour.x-(22*TILE-13),detour.y-mid(10))<20);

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
console.log('PASS wall and ceiling contact, corners, fall physics, water, U turns, deep routes and fresh cuts at 20/60/144 Hz');
