// Run: node tools/test-sluice-paydirt-save.cjs
// Production rotating save envelopes, including the real world serializer.
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var root = path.resolve(__dirname, '..');
function read(name) { return fs.readFileSync(path.join(root, 'js/sluice', name), 'utf8'); }
var storage = new Map();
var events = {};
var c = {
  Math: Math, Number: Number, JSON: JSON, Date: Date,
  btoa: function(value) { return Buffer.from(value, 'latin1').toString('base64'); },
  atob: function(value) { return Buffer.from(value, 'base64').toString('latin1'); },
  console: { log: function() {}, warn: function() {} },
  window: { location: { search: '' }, addEventListener: function(name, fn) { events[name] = fn; } },
  document: { hidden: false, addEventListener: function(name, fn) { events[name] = fn; } },
  localStorage: {
    getItem: function(key) { return storage.get(key) || null; },
    setItem: function(key, value) { storage.set(key, value); },
    removeItem: function(key) { storage.delete(key); }
  },
  SKY_ROWS: 1, TOTAL_ROWS: 3, WORLD_COLS: 2,
  TILE:32, DECK_ROW:1, PLAYER_W:22, PLAYER_H:26, PLAYER_FOOT_OFFSETS:[4,11,18],
  GRAVITY:600, LUNAR_CROSSING:128, screenW:128, screenH:128,
  townStationCol:()=>-4, playerOverChimneyCap:()=>false, chimneyCapTopY:()=>-68, sluiceDeckUnder:()=>null,
  siphonMounted:()=>false, hullFinishes:[null,{},{}], drillArtTier:level=>level||1,
  deathFragmentSolid:(x,y)=>x<0 || x>=64 || y>=96 || !!c.world[Math.floor(y/32)]?.[Math.floor(x/32)],
  liquidCount:0, LIQUID_CELL:2.5, LIQUID_PDELTA:.5, LIQUID_TIMESCALE:1.38, combatReduceMotion:false,
  world: [[null, null], [{type:'dirt',hp:1},{type:'stone',hp:2}], [{type:'gold',hp:4},null]],
  terrainClearedKinds: { '2:1': 'stone' },
  upgrades: {cargoLevel:3}, money: 1000,
  teleporters:0, balloons:0, bombsSmall:0, bombsLarge:0, reserveFuel:0, oilGallons:0,
  depthRecord:2, timeOfDay:0.5, moonPhase:0.25, ledgerData:{}, seamComplete:false, tutorialDone:true,
  player: {x:32,y:32,fuel:10,hull:80}, cargo:[{type:'gold',shiny:false}],
  maxFuel:30, maxCargo:13, surfacePonds:[], worldPondStyle:'regular', POND_STYLES:{regular:{}},
  skySlimes:[], SKY_SLIME_MAX:2, siphon:{tank:[0,0,0,0],passenger:null}, bathGuests:[], bathServed:0,
  castRig:{charge:0},castMelt:{revision:0},castLost:0,
  forgeStock:{coal:0,iron:0,flint:0,steel:1}, hearthJob:{stage:'idle',hits:0},
  hearthBeds:{boiler:{fuelSeconds:0},forge:{fuelSeconds:0}}, cam:{snap:false},
  millOpenForTrade:function(){return true;},
  sluiceStationOpen:false, gameOver:false, gameWon:false, lunarActive:false, gamePhysicsBlocked:false,
  setTimeout:()=>1, introPhase:'warmup', // not in play: saves are written on the spot
  getMaxCargo:function(){return 5+(c.upgrades.cargoLevel-1)*4;},
  getMaxFuel:function(){return 30;}, getMaxHull:function(){return 100;},
  rigExhaustSave:function(){return{};}, showMsg:function(){},
  ledgerRecordOre:function(type){ c.ledgerData[type]={n:(c.ledgerData[type]&&c.ledgerData[type].n||0)+1,shiny:0}; }
};
['rainSave','bathServiceSave','skySlimeSave','surfaceSlimeSave','siphonSave','castSave','mineralLiquidSave','p4WindSave','lunarSave'].forEach(function(name) {
  c[name] = function() { return null; };
});
['rigExhaustLoad','rigExhaustReset','castRestore','mineralLiquidRestore','rainRestore','skySlimeRestore','siphonRestore',
  'bathServiceRestore','bathRecoverLegacyWater','bathRetireGarden','lightingInit','resetJello','surfaceSlimeRestore',
  'p4WindRestore','lunarRestore','lunarReset','laySluiceFooting','resetLandingFeedback',
  'resetFlightBank','miningReset','prepareRecoveryScene'].forEach(function(name) {
  c[name] = function() {};
});
vm.createContext(c);
vm.runInContext(read('010-constants.js').match(/var ORES = \{[\s\S]*?\n  \};/)[0] +
  read('047-save.js') + read('048-creek-storage.js') + read('049-save-job.js') + read('211-miner-wrecks.js') + `
  (function(Math) {
    ${read('171-pay-dirt.js')}
    ${read('171-wash-flow.js')}
    Object.assign(this, { WASH_RESERVE, paydirtClaim, paydirtCollect, paydirtDeposit,
      paydirtLoseHeld, paydirtReset, paydirtRestore, paydirtSave, paydirtStart, paydirtStored,
      paydirtUsed, washCount, washEmpty, washFinish, washLots, washResolve, washSum, washTotals });
    Object.defineProperties(this, { paydirt:{get:()=>paydirt}, washBed:{get:()=>washBed} });
  })(Math);`, c);
function plain(value) { return JSON.parse(JSON.stringify(value)); }
function restore(env, startup) {
  c.money = -1; c.cargo = []; c.paydirtReset();
  var initialized = 0;
  c.init = function(grid) {
    initialized++;
    assert.equal(grid.length,c.TOTAL_ROWS);
    assert.equal(grid[1][1].type,'stone');
    c.world = grid;
  };
  c.saveApply(plain(env), startup);
  assert.equal(initialized, startup ? 1 : 0);
}
// The browser suite owns physics. Hand a known set of outcomes to
// production pan accounting and persist through the real save path.
function finishPan() {
  var b=c.washBed, p=c.paydirt.pending;
  assert.equal(p.status,'washing');
  b.queue.forEach(function(g,i){c.washResolve(b,p,g,i%3!==2,i%b.trays.length);});
  assert.equal(b.done,b.queue.length);
  c.washFinish(b,p);
  assert.equal(p.status,'ready');
}
c.paydirtReset(); c.paydirt.seed=12345;
function checkStarterStock() {
  assert.equal(c.paydirtUsed(),0);
  assert.deepEqual(plain(c.paydirt.stored),{});
  assert.deepEqual(plain(c.paydirt.discovered),{});
  assert.equal(c.paydirt.water,0);
  assert.equal(c.paydirt.trays,3);
  assert.equal(c.washBed,null);
}
checkStarterStock();
// An actual stockpile saved by the old opening still belongs to that player.
c.paydirtRestore({stored:{topsoil:8},discovered:{topsoil:true}});
assert.equal(c.paydirtStored(),8);
assert.equal(c.paydirt.discovered.topsoil,true);
assert.equal(c.paydirt.water,0, 'An idle old save has no free water');
// An active legacy wash already had water and keeps its quoted value.
c.paydirtRestore({pending:{typeId:'topsoil',status:'washing',count:7,load:[6,0,0,1,0],pan:[0,0,0,1,0]}});
assert.equal(c.paydirt.water,3000);
assert.equal(c.paydirt.pending.value,450);
assert.equal(c.washBed.queue.length,6);
assert.equal(c.paydirt.pending.status,'washing');
// An already running circuit can be below 30 L after losing spray.
// A reload must never re-prime it with the missing water or reroll dirt.
c.paydirt.water=2467; c.paydirt.spilled=true;
c.saveNow('test-spray');
restore(c.saveLoadEnvelope(),true);
assert.equal(c.paydirt.running,true);
assert.equal(c.washBed.head,2467*6);
assert.equal(c.washBed.queue.length,6);
c.paydirt.running=false;
c.saveNow('test-stopped-after-spray');
restore(c.saveLoadEnvelope(),true);
assert.equal(c.paydirt.running,false);
assert.equal(c.paydirt.water,2467);
assert.equal(c.washBed.head,2467*6);
assert.equal(c.washBed.queue.length,6);
c.paydirtReset(); c.paydirt.seed=12345;
for (var i=0;i<40;i++) c.paydirtCollect('dirt',1,0);
for (i=0;i<20;i++) c.paydirtCollect('stone',1,1);
assert.equal(c.paydirtDeposit(),60);
var docked = c.saveLoadEnvelope();
assert.equal(docked.paydirt.stored.topsoil,40);
assert.equal(docked.paydirt.held.topsoil,undefined);
assert.equal(docked.profile.money,1000);
assert.equal(docked.cargo.length,1, 'Docking unwashed material does not sell ore in the bulk model');
restore(docked,true);
assert.equal(c.upgrades.diveLevel,0,'Older rigs start without downward thrusters');
assert.equal(c.upgrades.scoopLevel,0,'Older rigs start without a fitted Scoop');
assert.equal(c.upgrades.cargoLevel,3,'Existing gear survives the upgrade migration');
c.upgrades.diveLevel=1;
c.upgrades.scoopLevel=1;
assert.equal(c.world[1][1].type,'stone');
assert.equal(c.terrainClearedKinds['2:1'],'stone');

c.paydirt.water=1299;
c.saveNow('test-partial-fill');
restore(c.saveLoadEnvelope(),true);
assert.equal(c.paydirt.water,1299);
assert.equal(c.paydirtStart(),null);
assert.equal(c.paydirtStored(),60);
c.paydirt.water=3000;
c.paydirt.trays=4;
var p=c.paydirtStart();
// Each material has one catch, one known miss and unresolved grains.
// Only the unresolved grains may be requeued after loading.
c.washLots(p).forEach(function(lot,k) {
  var packets=c.washBed.queue.filter(function(g){return g.lot===k;});
  c.washResolve(c.washBed,p,packets[0],true,k);
  c.washResolve(c.washBed,p,packets[1],false,k);
  assert.equal(c.washSum(lot.pan),1);
  assert.equal(c.washSum(lot.missed),1);
});
assert.equal(p.status,'washing');
// Model an older saved partial pan with a visible quote. The live
// machine normally computes its total during the final cleanout.
c.washTotals(p);
c.saveNow('test-mid-wash');
var mid=c.saveLoadEnvelope();
assert.equal(c.washCount(mid.paydirt.pending,true),2);
assert.equal(mid.paydirt.pending.status,'washing');
assert.equal(mid.paydirt.stored.topsoil,0);
assert.equal(mid.paydirt.stored['river-gravel'],0);
assert.equal(mid.paydirt.pending.more.length,1);
restore(mid,true);
assert.equal(c.upgrades.diveLevel,1,'Fitted thrusters survive a reload');
assert.equal(c.upgrades.scoopLevel,1,'A fitted Scoop survives a reload');
assert.equal(c.paydirt.water,3000);
assert.equal(c.paydirt.trays,4);
assert.equal(c.washBed.trays.length,4);
assert.equal(c.washBed.head,c.WASH_RESERVE);
assert.equal(c.washBed.queue.length,56);
var resumed=c.paydirt.pending;
assert.equal(resumed.elapsed,0);
assert.equal(resumed.progress,0);
assert.equal(resumed.status,'washing');
assert.equal(resumed.value,mid.paydirt.pending.value);
assert.equal(c.washCount(resumed,false),60);
var prior=c.washLots(mid.paydirt.pending);
c.washLots(resumed).forEach(function(lot,k) {
  ['typeId','load','pan','priceVersion','value','results'].forEach(function(field) {
    assert.deepEqual(plain(lot[field]),prior[k][field]);
  });
  var missed=lot.missed || c.washEmpty();
  assert.deepEqual(plain(missed),prior[k].missed || [0,0,0,0,0]);
  var queue=[0,0,0,0,0];
  c.washBed.queue.forEach(function(g){if(g.lot===k) queue[g.item]+=g.n;});
  assert.deepEqual(queue,plain(lot.load.map(function(n,j){return n-lot.pan[j]-missed[j];})));
});
assert.equal(c.paydirtClaim(),null);
assert.equal(c.money,1000);
finishPan();
var unclaimed=c.saveLoadEnvelope(), payout=c.paydirt.pending.value;
assert.equal(unclaimed.paydirt.pending.status,'ready');
restore(unclaimed);
assert.equal(c.money,1000, 'An unclaimed pan does not credit money during load');
assert.equal(c.paydirtClaim().value,payout);
var collected=c.saveLoadEnvelope();
assert.equal(collected.profile.money,1000+payout);
assert.equal(collected.paydirt.pending,null);
c.washLots(unclaimed.paydirt.pending).forEach(function(lot){
  var id=lot.typeId;
  assert.equal(collected.paydirt.washed[id],c.washSum(lot.pan));
  assert.equal(collected.paydirt.stored[id],lot.count-c.washSum(lot.pan));
});
restore(collected);
assert.equal(c.paydirtClaim(),null);
assert.equal(c.money,1000+payout, 'Post-claim reload cannot duplicate the payout');

// A failed save does not mix money from one envelope with a pan from another.
c.paydirtCollect('stone',1,1); c.paydirtDeposit();
c.paydirtStart('river-gravel'); finishPan();
var preClaim=c.saveLoadEnvelope(), secondPayout=c.paydirt.pending.value;
var write=c.localStorage.setItem;
c.localStorage.setItem=function(){throw Error('quota');};
c.paydirtClaim();
assert.equal(c.saveLastOk,false);
assert.equal(c.money,preClaim.profile.money+secondPayout);
var diskStill=c.saveLoadEnvelope();
assert.equal(diskStill.profile.money,preClaim.profile.money);
assert.equal(diskStill.paydirt.pending.status,'ready');
c.localStorage.setItem=write;
restore(diskStill);
c.paydirtClaim();
assert.equal(c.money,preClaim.profile.money+secondPayout, 'Recovering an unpersisted claim does not mint a second payout');

c.paydirt.stored.topsoil+=12;
c.paydirtStart('topsoil',12);
c.paydirt.stored.shale=5;
c.paydirtCollect('dirt',1,0);
c.paydirtCollect('stone',1,1);
// Previously washed material may have left reusable tailings in storage.
var beforeDeathMoney=c.money, beforeDeathStored=c.paydirtStored();
c.player.x=37; c.player.y=6.9; c.player.hull=0; c.player.dir=-1;
c.upgrades.hullLevel=2; c.upgrades.drillLevel=4;
c.leaveMinerWreck();
c.gameOver=true; c.applyDeathPenalty._done=false;
c.saveNow('test-dead-unload');
var dead=c.saveLoadEnvelope();
assert.equal(dead.paidRecovery,true);
const at=c.minerWrecks[0].parts.map(p=>p.x);
assert.equal(new Set(at).size,4,'Four scattered parts fit on a two-tile floor');
assert.deepEqual(dead.wrecks,[{x:48,y:32,dir:-1,hull:2,tool:4,at:plain(at)}],'Only position and appearance survive on a wreck');
assert.equal(dead.profile.money,beforeDeathMoney-Math.min(250, Math.floor(beforeDeathMoney*.1)));
assert.equal(c.salvageFee(129),12,'Small balances cost 10% rounded down');
assert.equal(c.salvageFee(24000),250,'Late-game savings have a fixed maximum exposure');
assert.equal(Object.keys(dead.paydirt.held).length,0);
assert.equal(dead.paydirt.stored.shale,5);
assert.equal(dead.paydirt.pending.count,12);
assert.equal(dead.paydirt.water,3000);
assert.equal(dead.paydirt.trays,4);
assert.equal(dead.cargo.length,0);
c.saveNow('test-second-dead-save');
assert.equal(c.money,dead.profile.money,'Repeated death saves cannot charge twice');
c.gameOver=false;
restore(dead);
assert.equal(c.money,dead.profile.money,'Loading the death screen cannot charge again');
assert.equal(c.player.hull,c.getMaxHull());
assert.equal(c.player.x,5,'The paid recovery resumes in town');
assert.equal(c.minerWrecks.length,1);
assert.equal(c.saveBuild().paidRecovery,undefined);
assert.equal(c.upgrades.diveLevel,1,'Death preserves fitted thrusters');
assert.equal(c.upgrades.scoopLevel,1,'Death preserves the Scoop');
assert.equal(c.paydirtUsed(),0);
assert.equal(c.paydirtStored(),beforeDeathStored);
assert.equal(c.paydirt.stored.shale,5);
assert.equal(c.paydirt.pending.count,12);
assert.equal(c.cargo.length,0);

// Only the pieces over the dug tile fall. They stay visible while dropping,
// fade on landing and cannot come back from a save taken during the fall.
c.cam.x=c.cam.y=0;
c.world[1][1]=null;
const cab=c.minerWrecks[0].parts[0];
for (i=0;i<6;i++) c.tickMinerWrecks(1/30);
assert(cab.y>32 && cab.y<96);
assert.equal(cab.fade,0);
c.saveNow('test-during-fall');
const falling=c.saveLoadEnvelope();
assert.equal(falling.wrecks[0].at[0],null);
assert.equal(falling.wrecks[0].at[2],at[2]);
for (i=0;i<16;i++) c.tickMinerWrecks(1/30);
assert.equal(cab.y,96);
assert(cab.fade>0 && cab.fade<1);
for (i=0;i<30;i++) c.tickMinerWrecks(1/30);
assert.deepEqual(plain(c.minerWrecks[0].parts.map(p=>p.id)),[2]);
restore(falling);
assert.deepEqual(plain(c.minerWrecks[0].parts.map(p=>p.id)),[2]);
assert.equal(c.cargo.length,0);
assert.equal(c.paydirtUsed(),0);
c.bailoutToTown();
assert.equal(c.minerWrecks.length,1,'A tow does not strand another rig');
c.restoreMinerWrecks([null,{x:-1,y:32},{x:16,y:NaN},{x:16,y:32,dir:1,hull:1,tool:0}]);
assert.equal(c.minerWrecks.length,1,'Skip malformed records independently');
assert.equal(c.minerWrecks[0].parts.length,4,'Legacy wrecks scatter too');

// A shallow current can take a loose piece without removing the rest.
// Neither airborne spray nor non-water particles should clear a wreck.
for (const dir of [-1,1]) {
  c.restoreMinerWrecks([{x:16,y:32,dir:1,hull:1,tool:1,at:[16,null,25]}]);
  const bit=c.minerWrecks[0].parts[1];
  c.liquidCount=30;
  c.liquidX=Array.from({length:30},(_,i)=>23+i%6);
  c.liquidY=Array.from({length:30},(_,i)=>24+Math.floor(i/6));
  c.liquidVX=Array(30).fill(dir*65); c.liquidVY=Array(30).fill(0);
  c.liquidType=Array(30).fill(5); c.liquidType[0]=0;
  c.liquidFrozen=Array(30).fill(0);
  for(i=0;i<10;i++) c.tickMinerWrecks(1/30);
  assert.equal(bit.age,0);
  c.liquidType.fill(0);
  for(i=0;i<3;i++) c.tickMinerWrecks(1/30);
  assert(bit.wet && dir*(bit.x-25)>1 && bit.y<32,'The current lifts and carries the tool');
  assert.deepEqual(plain(c.saveBuild().wrecks[0].at),[16],'Only the dry cab is saved');
  c.liquidCount=0;
  for(i=0;i<60;i++) c.tickMinerWrecks(1/30);
  assert.equal(c.minerWrecks[0].parts.length,1);
  assert.equal(c.cargo.length+c.paydirtUsed(),0);
}

var legacy=plain(docked);
delete legacy.paydirt;
delete legacy.wrecks;
restore(legacy,true);
assert.equal(c.minerWrecks.length,0,'Older mines load without wrecks');
assert.equal(c.money,1000);
assert.equal(c.cargo.length,1);
checkStarterStock();
assert.equal(c.paydirt.pending,null);

// A damaged newest slot falls back to the previous complete envelope.
c.saveNow('test-valid-slot');
var valid=c.saveLoadEnvelope();
var nextKey=(c.saveCounter+1)%2===0 ? c.SAVE_KEY_B : c.SAVE_KEY_A;
storage.set(nextKey,'{broken');
assert.equal(c.saveLoadEnvelope().n,valid.n);
c.leaveMinerWreck();
c.saveWipe();
assert.equal(c.minerWrecks.length,0,'New Game clears old wrecks');
assert.deepEqual(Array.from(storage.entries()),[['sluice.valley.started','1']],
  'New Game clears both save slots without reimporting the previous valley');
checkStarterStock();
assert.equal(c.paydirt.pending,null);
// Mobile browsers may deliver visibilitychange and pagehide in either order.
c.introPhase='done';
c.document.hidden=true;
events.visibilitychange();
events.pagehide();
assert.equal(c.saveLoadEnvelope().n,1,'one save per hide');
c.document.hidden=false;
events.pageshow();
events.visibilitychange();
c.money+=123;
events.pagehide();
c.document.hidden=true;
events.visibilitychange();
assert.equal(c.saveLoadEnvelope().n,2,'a second life cycle may write once again');
assert.equal(c.saveLoadEnvelope().profile.money,c.money);
Object.defineProperty(c,'localStorage',{ get:function(){
  var err=new Error('blocked');
  err.name='SecurityError';
  throw err;
}});
assert.equal(c.saveLoadEnvelope(),null);
assert.equal(c.saveNow('dock'),false);
assert.match(c.saveStatusLine(),/Storage blocked/);

console.log('Sluice paydirt save checks passed: real rotating envelopes, tank and tray state, mixed mid-wash restore, unclaimed pan, post-claim reload, quota failure, death, legacy saves, corrupt-slot fallback and New Game.');
