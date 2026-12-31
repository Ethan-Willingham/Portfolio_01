// node tools/test-sluice-watch.cjs
// Use real combat, collision, pathfinding, crew and shop gates. The carved
// shaft is only a fixture. No browser, sound, rendering or save slots needed.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = n => fs.readFileSync(path.resolve(__dirname, '../js/sluice', n+'.js'), 'utf8');
const tile=32, sky=4, col=32, x=(col+.5)*tile, rock={type:'stone'};
const math=Object.create(Math);
let seed=52;
math.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
const s=vm.createContext({
  Math:math, window:{},combatReduceMotion:false, TILE:tile, SKY_ROWS:sky, COLS:70, TOTAL_ROWS:200, PLAYER_W:22, PLAYER_H:26,
  document:{documentElement:{hasAttribute:()=>false}},location:{search:''},
  ENABLE_BATH:true, ENABLE_COMBAT:false, isMobile:false, gamePaused:false, gameWon:false,
  bathMode:false,bathFading:false,lunarActive:false,softPlayEnabled:false,shopState:'closed',
  ledgerOpen:false,cargoManifestOpen:false,p3Pane:'',sluiceStationOpen:false,
  roverMode:false,drilling:null,p4Fan:{power:0},dpad:{},damageFlashT:0,
  skySlimes:[],jelloBodies:[],siphon:{},bathGuests:[],bathResident:()=>null,
  p3Name:id=>'Guest '+id, sfxPlay(){},sfxPanAt:()=>0,
  saveNow(reason){ s.saves.push(reason); },endGame(info){ s.gameOver=true; s.death=info; }
});
const collision=read('070-collision-liquids');
vm.runInContext(collision.slice(0,collision.indexOf('  var chimneyCapDropT')),s);
for(const file of ['061-store','075-liquid-tool','086-watch-break','086-watch-crew','086-watch-path','086-watch-pool','086-watch'])
  vm.runInContext(read(file),s,{filename:file});
const air=(c,r)=>s.world[r][c]=null;
const place=depth=>{s.player.y=(sky+depth)*tile-s.PLAYER_H;};
const tick=(frames=1)=>{for(let n=0;n<frames;n++)s.watchTick(1/60);};
const y=(sky+s.WATCH_FIRST)*tile-13, row=Math.floor(y/tile);
function setup(){
  s.saves=[];s.gameOver=false;s.keys={};s.dpad={};
  s.world=Array.from({length:s.TOTAL_ROWS},(_,r)=>Array(s.COLS).fill(r>=sky?rock:null));
  for(let r=sky;r<=sky+s.WATCH_FALL;r++)air(col,r);
  for(let c=col-10;c<=col+10;c++)air(c,row);
  s.p3={oreSales:0,archive:[]};s.upgrades={drillLevel:1};
  s.player={x:x-11,y:y-13,fuel:55,hull:100,dir:1};
  s.watchReset();
  return s.watch;
}
function foe(dx,hp){
  const e=s.watchSpawn(x+dx,y,false,-1);
  if(hp)e.hp=e.maxHp=hp;
  e.spawn=0;
  return e;
}

// Opening is quiet. The first encounter must actually close the distance.
let w=setup();
place(0);tick(120);
place(s.WATCH_FIRST-1);tick(120);
assert.equal(s.watchSave(),null);
assert.equal(w.foes.length,0);
place(s.WATCH_FIRST);tick();
assert.equal(w.foes.length,1);
assert.equal(w.foes[0].kind,'roach');
assert(s.saves.includes('watch'),'first encounter should checkpoint');s.saves=[];
assert(w.foes[0].spawn>0);
assert(s.watchRun.near<4.5*tile,'first entrance stays near the rig');
assert.equal(s.watchRun.noticeT,0,'the animation plays before the drill hint');
const atSpawn=JSON.stringify(s.watchSave());
s.gamePaused=true;tick(100);s.gamePaused=false;
s.bathMode=true;tick(100);s.bathMode=false;
s.p3Pane='counter';tick(100);s.p3Pane='';
assert.equal(JSON.stringify(s.watchSave()),atSpawn,'menus must freeze the approach');
s.watchRestore(JSON.parse(atSpawn));w=s.watch;
tick(90);
assert.equal(s.watchRun.noticeT,0,'no hint over the burrow on resume');
tick(12);
assert.match(s.watchRun.notice,/Hold E/);
for(let n=0;n<600 && !w.foes[0].wind;n++)tick();
assert(w.foes[0].wind>0,'wind up before biting');
assert.equal(s.player.hull,100);
tick(37);
assert(s.player.hull<100 && s.player.hull>0);
s.keys.e=true;tick(30);
assert.equal(w.kills,1);assert.equal(w.plates,1);
assert(s.player.fuel<55 && s.saves.includes('watch'));
console.log('PASS quiet start, opening ambush, pause, bite warning, hull damage and drill kill');

// A tunnel hatch starts against a real tile, and saves retain the same
// face and moment of the animation. The burrow never mines that tile.
w=setup();w.seen=true;w.next=99;
const beats=[];
s.watchEarthBurst=(site,i)=>beats.push(i);
const hatch=s.watchBurrow(x+5*tile,y);
assert(hatch.site.ny===-1&&hatch.site.tx===-1);
const lip=hatch.site;
tick(37);
assert.deepEqual(beats,[0]);
assert.equal(s.watchNearest(x,y,300),null,'towers wait for the roach to emerge');
const mid=JSON.parse(JSON.stringify(s.watchSave()));
s.watchRestore(mid);
assert.equal(s.watch.foes[0].site.face,lip.face);
assert.equal(s.watch.foes[0].spawn,mid.foes[0].spawn);
tick(67);
assert.deepEqual(beats,[0,1,2]);
assert(s.watchNearest(x,y,300));
assert.equal(s.tileAt(lip.r,lip.c),rock);
const side=s.watchBurrow(x,y-5*tile);
assert(side.site.nx&&side.site.ty===1);
air(side.site.c,side.site.r);
tick();
assert(!side.spawn&&!side.site,'drilling the bank releases the crawler');
delete s.watchEarthBurst;
console.log('PASS emergence, debris timing, save resume, wall contact and early release');

// The first threat can approach from overhead. Gravity must not turn a
// crawler into a projectile or let it bite before it is in range.
w=setup();w.seen=true;w.next=99;w.deep=34;
const young=s.watchSpawn(x,y-5*tile,false,1);
const deep=s.watchSpawn(x,(sky+82)*tile,false,-1);
assert.equal(s.watchFoeRadius(young),s.watchFoeRadius(deep));
young.spawn=0;young.vy=400;
tick(60);
assert(Math.abs(young.y-(y-5*tile)-23)<.01,'controlled descent');
young.x=x+25;young.y=y;s.watchBite(young,x,y,.016);
assert.equal(young.wind,0);
young.x=x+19;s.watchBite(young,x,y,.016);assert(young.wind>0);
young.y=(sky+85)*tile;deep.y=y;
const legacy=JSON.parse(JSON.stringify(s.watchSave()));
legacy.foes[0].nymph=true;
legacy.foes[1].kind='brute';legacy.foes[1].hp=legacy.foes[1].maxHp=12;
s.watchRestore(legacy);
assert(s.watch.foes.every(f=>f.kind==='roach'&&f.hp===2));
assert(!s.watch.foes[0].fromSky&&s.watch.foes[1].fromSky);
console.log('PASS one roach silhouette, controlled descent, short bite and old save conversion');

// A directional ram is also an attack. A retreat or empty tank is not.
w=setup();w.seen=true;
let e=foe(24);
s.keys.a=true;s.watchCutter(.1,x,y);assert.equal(e.hp,e.maxHp);
s.keys={};s.dpad.right=true;s.player.fuel=0;
s.watchCutter(.1,x,y);assert.equal(e.hp,e.maxHp);
s.player.fuel=10;s.watchCutter(.02,x,y);assert(s.watchRun.impact>0);
s.siphon.equipped=true;s.watchCutter(.5,x,y);
assert.equal(e.hp,e.maxHp,'switching to the Scoop cancels the strike');
s.watchCutter(.1,x,y);assert.equal(e.hp,e.maxHp,'the intake cannot ram a target');
s.siphon.equipped=false;s.watchCutter(.1,x,y);assert.equal(e.hp,0);
s.watchHit(e,12,x,y,'blast');assert.equal(w.plates,1,'no double credit');
s.dpad.right=false;s.watchRun.grace=0;s.player.hull=1;foe(18);tick(38);
assert(s.gameOver);assert.equal(s.death.type,'swarm');assert.equal(s.death.foe,'roach');

// A drill finish is paid immediately, even if interrupted by a reload.
// The departing wing covers are visual, collide with real rock, and do
// not keep a dead enemy alive, block the cutter or pay a second time.
for(const quiet of [false,true]){
  w=setup();w.seen=true;w.next=100;s.combatReduceMotion=quiet;
  const target=foe(38);
  s.watchHit(target,2,x,y,'drill');
  const f=s.watchRun.fx.find(p=>p.kind==='break');
  assert(f&&f.drill&&!f.paid);
  assert.equal(f.parts.length,quiet?3:23);
  assert.equal(f.parts.some(p=>p.hot),!quiet);
  assert.equal(s.watchNearest(x,y,300),null);
  assert.equal(s.watchSave().foes.length,0);
  assert.equal(s.watchSave().plates,1);
  tick(3);assert(f.age<f.split);
  s.gamePaused=true;tick(90);s.gamePaused=false;
  assert(f.age<f.split,'pause holds the strike');
  for(let i=0;i<56;i++){
    tick();
    for(const p of f.parts){
      assert(Number.isFinite(p.x+p.y+p.a));
      assert(!s.tileAt(Math.floor(p.y/tile),Math.floor(p.x/tile)),'chips cannot pass through walls');
    }
  }
  assert(f.paid&&s.watchRun.fx.some(f=>f.word==='+1 plate'));
  assert.equal(w.plates,1);
  tick(75);
  assert.equal(s.watchRun.fx.length,0);
}
s.combatReduceMotion=false;
console.log('PASS drill impact, debris collisions, quiet mode, one plate and effect cleanup');

// Blockers include a wall touched only at a diagonal corner.
w=setup();w.seen=true;
e=foe(70,10);
s.world[row][col+1]=rock;
air(col+1,row+1);
assert(!s.watchClear(x,(row+.5)*tile,x+tile,(row+1.5)*tile));
assert(!s.watchClear(x+tile,(row+1.5)*tile,x,(row+.5)*tile));
s.watchBlast(x,y,true);assert.equal(e.hp,e.maxHp);
air(col+1,row);
s.watchBlast(x,y,false);assert.equal(e.hp,e.maxHp,'short blast out of range');
s.watchBlast(x,y,true);assert.equal(e.hp,0);assert.equal(w.plates,1);
console.log('PASS directional drill, fuel gate, fatal bite, blast radius, occlusion and salvage');

// The guard reacts only to exposed threats within its own range.
w=setup();w.seen=true;
const a=foe(82,10), b=foe(133,10);
const fire=()=>s.watchFire(1/60,x,y);
fire();assert.equal(a.hp,a.maxHp);
w.guard=1;
s.world[row][col+1]=rock;fire();assert.equal(s.watchRun.lock,null);
air(col+1,row);
a.spawn=.5;fire();assert.equal(s.watchRun.lock,null);
a.spawn=0;fire();assert.equal(a.hp,a.maxHp-2);assert.equal(b.hp,b.maxHp);
fire();assert.equal(a.hp,a.maxHp-2,'weapon is cooling down');
w.guard=2;s.watchRun.auto=0;fire();assert.equal(b.hp,b.maxHp-2,'second arc');
w.guard=3;s.watchRun.auto=0;fire();assert(a.slow>0);
w.foes=[];fire();assert.equal(s.watchRun.lock,null);

// Only a staffed tower can fire. The bell affects exposed enemies in a radius.
w=setup();w.seen=true;
const t={x,y,id:w.serial++,kind:'coil',crew:null,down:0};
w.towers.push(t);e=foe(74,4);fire();assert.equal(e.hp,e.maxHp);
s.watchCrewRemember({id:41,hue:171,seed:.4,r:23});
assert(s.watchCrewAssign(t,41));
s.world[row][col+1]=rock;fire();assert.equal(e.hp,e.maxHp);
air(col+1,row);fire();
assert.equal(e.hp,0);assert.equal(w.defended,1);assert.equal(t.down,1);
t.kind='bell';t.cd=0;
const near=foe(35,10), other=foe(-35,10), far=foe(160);
fire();
assert(near.slow>0 && other.slow>0 && near.hp<near.maxHp && other.hp<other.maxHp);
assert.equal(far.hp,far.maxHp);
console.log('PASS proximity lock, upgrade tiers, arc, crew gate, coil and bell');

// Unlocking the baths alone cannot summon a sky pair. A deep shaft alone
// cannot either. Once both gates open, the warning precedes both arrivals.
w=setup();s.p3.oreSales=s.BATH_TRADE;place(s.WATCH_FIRST);tick();
assert(!w.sky);
s.p3.oreSales=0;place(s.WATCH_FALL);tick();assert(!w.sky);
s.p3.oreSales=s.BATH_TRADE;tick();
assert(w.sky && w.warn>0);assert(w.foes.every(f=>f.kind==='roach'));
const sides=[];
for(let i=0;i<600 && sides.length<2;i++){
  tick();
  assert(w.foes.every(f=>f.kind==='roach'));
  const visitors=w.foes.filter(f=>f.fromSky);
  if(visitors.length>sides.length){
    const visitor=visitors[sides.length];
    assert(visitor.sky && visitor.y<0);
    sides.push(Math.sign(visitor.x-x));
  }
}
assert.equal(sides.length,2);assert.equal(sides[0],-sides[1]);
console.log('PASS depth and bath gates, warning and opposite sky approaches');

// Save an active, staffed tower, a cold reload and a damaged enemy in flight.
// Repeat the load to catch serial drift and duplicate payments.
w.plates=4;w.guard=2;w.deployed=1;
const tower={x,y,id:w.serial++,kind:'coil',crew:null,down:3};
w.towers.push(tower);
s.watchCrewRemember({id:61,hue:50,seed:.2,r:25});
assert(s.watchCrewAssign(tower,61));
w.foes.at(-1).hp--;
const pack=()=>JSON.parse(JSON.stringify(s.watchSave()));
const record=pack();
for(let i=0;i<2;i++){
  s.watchRun.held=true;
  s.watchRestore(pack());
  assert.deepEqual(pack(),record,'enemy IDs, next serial, hull, payment and roster survive reload');
  assert.equal(s.watchRun.held,false);
  assert.equal(s.watchRun.fx.length,0);
  assert(s.watchRun.grace>0);
}
record.towers.push({...record.towers[0],id:record.serial++});
record.foes.push({x:0,y:0,kind:'roach',hp:1});
record.guard=99;
s.watchRestore(record);
assert.equal(s.watch.towers.filter(a=>a.crew).length,1,'one guest cannot power two towers');
assert.equal(s.watch.foes.length,record.foes.length-1,'reject off-map enemies');
assert.equal(s.watch.guard,3);
s.watchStandDown();
assert.equal(s.watch.foes.length,0);
assert.equal(s.watch.towers[0].crew.id,61);
assert.equal(s.watch.plates,4);
place(0);tick(60*61);
assert.equal(s.watch.foes.length,0,'do not spawn another pair while the miner is in town');
s.watchRestore(null);
assert.equal(s.watchSave(),null,'a pre-combat save starts quiet');
console.log('PASS save round trips, bounded upgrades, single crew assignment, death cleanup and town respite');

// Dry practice must be repeatable even if a random crack straddles
// the drill lane. The pool is available only in disposable practice.
Object.assign(s,{watchPractice:true,SAVE_DISABLED:true,terrainClearedKinds:{},
  cam:{},lightingInit(){},skySlimeSerial:0,DIRT_PROTO:{type:'dirt'},STONE_PROTO:rock,
  LIQUID_CELL:3,LIQUID_PDELTA:.4,addLiquidParticle(){}});
for(const mobile of [false,true]){
  s.isMobile=mobile;s.location.search='?patrol=1';w=setup();
  for(let i=0;i<5;i++)air(col+i,sky+6);
  s.watchPreparePractice();
  s.keys.e=true;tick(60*10);
  assert.equal(w.kills,1);
  assert.equal(w.plates,15);
  s.location.search='?patrol=1&pool=1';w=setup();
  s.watchPreparePractice();tick(60);
  assert.equal(w.foes.length,2);
  assert.equal(w.foes[1].site.ny,1,'overhead patrol');
  assert.equal(s.tileAt(s.watchPool.r+1,s.watchPool.lip-1),null);
  s.SAVE_DISABLED=false;
  w=setup();
  const uncut=s.world[sky+3][col+1];
  s.watchPreparePractice();s.watchStartPractice();
  assert.equal(w.foes.length,0);
  assert.equal(s.world[sky+3][col+1],uncut);
  assert.equal(w.plates,0);
  s.SAVE_DISABLED=true;
}
console.log('PASS drill demonstration over a crevice and flooded practice on both layouts');
