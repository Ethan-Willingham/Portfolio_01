// Run: node tools/test-sluice-paydirt.cjs
// Exercise the production economy, save migration and one-time pan ownership.
var assert = require('node:assert/strict');
var fs = require('node:fs');
var path = require('node:path');
var vm = require('node:vm');
var root = path.resolve(__dirname, '..');
function read(name) { return fs.readFileSync(path.join(root, 'js/sluice', name), 'utf8'); }
var ores = read('010-constants.js').match(/var ORES = \{[\s\S]*?\n  \};/);
assert(ores, 'Read actual ore values from the game');
var notices = [], saves = [], ledger = [];
var c = {
  window:{location:{search:''}}, introPhase:'done', mobileLandscapeBlocked:false, lunarActive:false,
  p3Pane:false, bathFading:false, seamCreditsOn:false, seamExtractTiles:false, bathMode:false,
  siphon:{tank:[0,0,0,0]}, siphonAvailable:function(){return true;},
  player:{x:77,y:0}, PLAYER_W:26, PLAYER_H:32, TILE:32, DECK_ROW:8,
  playerOnSluicePlatform:function(){return true;}, sluiceAnchorX:function(){return 0;},
  sluiceTop:function(){return 0;}, sluicePlatform:function(){return {y:0};}, sfxPlay:function(){},
  millOpenForTrade: function() { return true; },
  Math: Math, Number: Number, JSON: JSON, SKY_ROWS: 4,
  upgrades: { cargoLevel: 1 }, money: 0,
  showMsg: function(message) { notices.push(message); },
  saveNow: function(reason) { saves.push(reason); return true; },
  ledgerRecordOre: function(ore) { ledger.push(ore); }
};
vm.createContext(c);
vm.runInContext(`(function(Math) {
  ${ores[0]}
  ${read('171-pay-dirt.js')}
  ${read('171-wash-flow.js')}
  ${read('171-wash-hatch.js')}
  ${read('171-wash-turn.js')}
  ${read('174-sluice-station.js')}
  Object.assign(this, { PAYDIRT_DEPTHS, PAYDIRT_TYPES, WASH_CAPACITY, WASH_RESERVE, WASH_MAX,
    paydirtAdvance, paydirtCapacity, paydirtClaim, paydirtCollect, paydirtDeposit, paydirtForTile,
    paydirtLoseHeld, paydirtRawCount, paydirtReset, paydirtRestore, paydirtRetry, paydirtSave,
    paydirtStart, paydirtStored, paydirtType, paydirtUsed, sluiceAddTray, sluiceStationAction, sluiceRelease, sluiceTransferStep, sluiceToggleWater,
    washAdd, washCount, washEmpty, washFinish, washLots, washPrice, washResolve, washScreen, washSum,
    washFeed, washMatCell, washTurnBegin, washTurnStep, washHatchStep, washHatchRelease,
    installBedFixture: function(model) {
      washBed=washCreate();
      washBed.model=model;
      washBed.ready=true;
    } });
  Object.defineProperties(this, {
    paydirt:{ get:()=>paydirt }, washBed:{ get:()=>washBed }
  });
})(Math);`,c);
function plain(value) { return JSON.parse(JSON.stringify(value)); }
// Inject explicit catch and exit records. The browser suite exercises
// the WebGPU bed, water circulation and on-screen cleanout controls.
function finishPan(caught) {
  var p=c.paydirt.pending, b=c.washBed;
  assert.equal(p.status,'washing');
  var byTray=b.trays.map(function(){return 0;});
  var lots=c.washLots(p), expected=lots.map(function(lot){return plain(lot.pan);});
  b.queue.forEach(function(g,i) {
    var tier=i%b.trays.length, keep=caught(g,i);
    if (keep) {
      byTray[tier]+=g.n;
      expected[g.lot][g.item]+=g.n;
    }
    c.washResolve(b,p,g,keep,tier);
  });
  assert.equal(b.done,b.queue.length,'Every packet has a destination');
  assert.deepEqual(plain(b.caught),plain(byTray),'Tray records count minerals, including grouped packets');
  assert.equal(c.paydirtClaim(),null,'A completed feed does not claim the unfinished pan');
  c.washFinish(b,p);
  assert.equal(p.status,'ready');
  var quote=0;
  lots.forEach(function(lot,k) {
    assert.deepEqual(plain(lot.pan),expected[k],'Every catch stays with its original material');
    var missed=lot.missed || c.washEmpty();
    assert.deepEqual(lot.pan.map(function(n,j){return n+missed[j];}),lot.load);
    expected[k].forEach(function(n,j){quote+=n*c.washPrice(lot,j);});
  });
  assert.equal(p.value,quote,'The pan includes every recovered lot at its reserved price');
}
function catchAll() { return true; }
function catchAlternate(g,i) { return i%2===0; }
function charge(seed) {
  c.paydirtReset(); c.paydirt.water=3000; c.paydirt.seed=seed;
}
c.paydirtReset();
assert.equal(c.paydirtStored(), 0, 'A fresh game has no free stock');
assert.equal(c.paydirt.water,0);
assert.equal(c.paydirt.trays,3);
assert.equal(c.WASH_CAPACITY,3000);
assert.equal(c.WASH_RESERVE,18000);
assert.deepEqual(plain(c.paydirt.discovered), {});
assert.deepEqual(plain(c.PAYDIRT_DEPTHS), [0,60,130,200,270,340,550,760,990,1200]);
assert.equal(c.PAYDIRT_TYPES.length, 18);
assert.equal(c.paydirtCapacity(), 36);
assert.deepEqual([1,2,3,4,5,6,7].map(c.paydirtCapacity), [36,54,80,112,164,240,360]);
var previous = {dirt:0,stone:0};
c.PAYDIRT_TYPES.forEach(function(type) {
  assert.equal(c.paydirtForTile(type.kind, c.SKY_ROWS + type.minDepth, 12).id, type.id);
  assert.equal(c.paydirtForTile(type.kind, c.SKY_ROWS + type.maxDepth - 1, 12).id, type.id);
  assert.equal(type.loot.filter(function(row) { return row.rarity === 'rare'; }).length, 1);
  assert.equal(type.loot.filter(function(row) { return row.rarity === 'exceptional'; }).length, 1);
  assert.equal(type.loot.reduce(function(sum, row) { return sum + row.weight; }, 0), 10000);
  var expected = type.loot.reduce(function(sum,row){return sum+row.value*row.chance;},0);
  assert(expected>previous[type.kind] && expected<80, type.name+' recovery stays within its price band');
  previous[type.kind]=expected;
});
// A previous build's reserved pan retains its quote even across retries.
c.paydirtRestore({pending:{typeId:'crystal-grit',count:3,load:[2,0,0,0,1],pan:[1,0,0,0,1],status:'ready'}});
assert.equal(c.paydirt.pending.value,12072);
c.paydirtRestore(c.paydirtSave());
assert.equal(c.paydirt.pending.value,12072);
c.paydirt.water=3000;
c.paydirtRetry();
assert.equal(c.washBed.queue.length,1);
finishPan(catchAll);
assert.equal(c.paydirt.pending.value,12144);
assert.equal(c.paydirtClaim().value,12144);
assert.equal(c.money,12144);
assert.equal(c.paydirtClaim(),null);
// Even the largest fitted bin keeps one payable grain per scoop.
// Grouping a larger legacy pile must preserve every mineral and its price.
[1,8,99,100,101,199,200,201,359,360,361,600,1800,20000].forEach(function(count){
  charge(1729); c.paydirt.stored['impact-glass']=count;
  var batch=c.paydirtStart();
  var totals=[0,0,0,0,0], inFlight=c.washBed.queue;
  assert(inFlight.length<=380);
  if (count<=360) assert.equal(inFlight.length,count);
  assert(c.washBed.feedList.length<=c.WASH_MAX-c.WASH_RESERVE);
  assert.deepEqual(c.washBed.feedList.filter(function(g){return g.item>=0;}),inFlight);
  inFlight.forEach(function(g){assert(g.n>=1);totals[g.item]+=g.n;});
  assert.deepEqual(totals,plain(batch.load));
  assert.equal(c.washPrice(batch,0),c.paydirtType('impact-glass').loot[0].value);
  finishPan(catchAll);
  assert.equal(c.washCount(batch,true),count);
});

// A fully missed load can be rewashed without changing its contents.
charge(1729); c.paydirt.stored.shale=32;
var missedBatch=c.paydirtStart(), reserved=plain(missedBatch.load);
finishPan(function(){return false;});
assert.equal(missedBatch.value,0);
assert.deepEqual(plain(missedBatch.missed),reserved);
c.paydirtRetry();
assert.equal(c.washBed.queue.length,32);
finishPan(catchAll);
assert.deepEqual(plain(missedBatch.pan),reserved);
assert.equal(c.paydirt.rollCounts.shale,32);
c.paydirtRetry();
assert.equal(missedBatch.status,'ready','No fresh feed after full recovery');

// A synthetic readback puts a water parcel, sand and one mineral at
// the screen. Swap-removing them must preserve the surviving identities.
charge(1729); c.paydirt.stored.shale=2;
var screenBatch=c.paydirtStart(), screen=c.washBed;
var missedGrain=screen.queue[0], keptGrain=screen.queue[1];
screen.gpu={readbackApplyGen:1};
'type origin x y vx vy g00 g01 g10 g11 density aeration sleeping frozen restFrames'.split(' ').forEach(function(field){
  screen.a[field]=new Float32Array(5);
});
screen.fields=Object.values(screen.a);
c.washAdd(screen,100,screen.sump,0,0,null,0);
c.washAdd(screen,100,screen.sump,0,0,missedGrain,3);
c.washAdd(screen,100,screen.sump,0,0,{item:-1},0);
c.washAdd(screen,100,20,0,0,null,0);
c.washAdd(screen,101,20,0,0,keptGrain,2);
assert.equal(screen.head,c.WASH_RESERVE-2);
c.washScreen(screen,screenBatch);
assert.equal(screen.returned,1);
assert.equal(screen.count,2);
assert.equal(screen.grains,1);
assert.equal(screen.head,c.WASH_RESERVE-1);
assert.equal(screen.done,1);
assert.equal(screenBatch.missed[missedGrain.item],1);
var survivor=screen.slots.indexOf(keptGrain);
assert.equal(screen.a.origin[survivor],2);
assert.equal(screen.a.x[survivor],101);
assert.deepEqual(plain(screen.ops.slice(-6)),[2,2,2,1,2,0]);
c.washFinish(screen,screenBatch);
assert.equal(screenBatch.status,'washing','A partial readback cannot settle a pan');
screen.a.y[screen.slots.indexOf(null)]=screen.sump;
c.washScreen(screen,screenBatch);
assert.equal(screen.returned,1,'Do not process a second time until the readback advances');
screen.gpu.readbackApplyGen++;
c.washScreen(screen,screenBatch);
assert.equal(screen.head,c.WASH_RESERVE);
assert.equal(screen.returned,2);
assert.equal(screen.slots[0],keptGrain);

// Check every pocket from both directions and at different frame rates.
// During transfer the native bed owns the loose grain and the water.
function exerciseTurn(trays,fps) {
  charge(1729); c.paydirt.trays=trays; c.paydirt.stored.shale=trays*15+1;
  var p=c.paydirtStart(), b=c.washBed, heights=[], positions=[];
  b.gpu={prepareMaterialState(){},dispose(){}};
  b.model={setCascadeMats(height){heights.push(+height);}};
  b.fields=[];
  function place(grain,x,y) {
    positions.push(x,y,0,0);
    b.slots.push(grain);b.count++;
    if (grain) b.grains++; else b.head--;
  }
  b.trays.forEach(function(t,tier) {
    for (var j=0;j<3;j++) {
      var bar=77+82*j;
      function probe(offset,height) {
        var u=bar+offset;
        return [t.x+t.dir*u,t.y+.128*u-height];
      }
      for (var offset of [-19,-11,-3,10,19]) {
        var at=probe(offset,1.25);
        assert.equal(c.washMatCell(b,...at).tier,tier);
        assert.equal(c.washMatCell(b,...probe(offset,3.2)),null);
        place(b.queue[b.count],...at);
      }
      for (offset of [-26,-23,-15,-7,3,15,23,26]) {
        assert.equal(c.washMatCell(b,...probe(offset,1.25)),null);
      }
    }
  });
  place(b.queue.at(-1),100,20);
  place({item:-1},111,60+.128*58-1);
  place(null,100,20);
  var money=c.money;
  c.washTurnBegin(b,p,{positions});
  var n=b.clean.grains.length;
  assert.equal(n,trays*15+1);
  assert.equal(b.count,2);
  assert.equal(heights[0],0);
  var pile=b.clean.grains,depth=pile.map(q=>q.d),fall=false;
  for (var frame=0;b.clean && frame<fps*9;frame++) {
    c.washTurnStep(b,p,1/fps);
    if (frame===fps) assert.deepEqual(pile.map(q=>q.d),depth,'static friction holds the tilted load');
    fall=fall || pile.some(q=>q.stage===1);
    assert.equal(c.washCount(p,true),pile.filter(q=>q.stage===2 && q.g.item>=0).length);
    assert.equal(c.money,money);
  }
  assert(fall && pile.every(q=>q.stage===2 && q.rest));
  assert.equal(b.count,1);
  assert.equal(b.head+1,c.WASH_RESERVE);
  assert.equal(heights.at(-1),1);
  assert.equal(p.status,'ready');
  assert.equal(c.washCount(p,true),n-1);
  assert.equal(c.washSum(p.missed),1);
  // Device recovery between final impact and the end of the return stroke.
  var value=p.value;
  assert(value>0);
  p.value=0;p.status='washing';
  c.washFeed(p);
  assert.equal(p.status,'ready');
  assert.equal(p.value,value);
}
for (var tiers of [3,4,5]) for (var fps of [15,30,60,144]) exerciseTurn(tiers,fps);

// Exercise the same fill, dump, collect and upgrade actions as the landing.
c.paydirtReset(); c.paydirt.seed=1729;
c.paydirt.held.topsoil=25; c.paydirt.held['river-gravel']=11;
c.siphon.tank[0]=2999;
c.siphon.tank[1]=105;
c.sluiceStationAction('key');
c.paydirtAdvance(.2);
assert.equal(c.paydirt.water,720);
assert.equal(c.siphon.tank[0],2279);
c.sluiceRelease('pad');
c.paydirtAdvance(.1);
assert.equal(c.paydirt.water,1080,'Unrelated input does not interrupt the fill');
c.sluiceRelease('key');
c.paydirtAdvance(.2);
assert.equal(c.paydirt.water,1080,'Release stops a partial transfer');
c.sluiceStationAction('key');
c.paydirtAdvance(1);
assert.equal(c.siphon.tank[1],105,'Only pond water moves');
assert.equal(c.paydirt.water,2999);
assert.equal(c.siphon.tank[0],0);
assert.equal(c.paydirtAdvance(1),false);
assert.equal(c.paydirtUsed(),36);
assert.equal(c.washBed,null);
c.siphon.tank[0]=101;
c.sluiceStationAction('pad');
c.sluiceTransferStep(.016);
c.sluiceRelease('pad');
assert.equal(c.siphon.tank[0],100);
assert.equal(c.paydirt.water,3000);
assert.equal(c.paydirt.running,false,'The last drop does not open the valve');
c.paydirt.valve=80;
c.paydirtRestore(c.paydirtSave());
assert.equal(c.paydirt.running,false,'A filled but stopped sluice stays stopped');
assert.equal(c.paydirt.valve,80);
c.sluiceStationAction('key');
assert.equal(c.paydirt.running,true);
c.sluiceToggleWater();
assert.equal(c.paydirt.running,false);
assert.equal(c.paydirt.valve,80,'Stopping the pump keeps the setting');
c.sluiceStationAction('key');
assert.equal(c.paydirt.pending,null,'The bin stays on board during water initialization');
assert.equal(c.paydirtUsed(),36);
var trayUpdates=[];
c.installBedFixture({setCascadeCount:function(n){trayUpdates.push(n);}});
var live=c.washBed;
live.grainRate=120;
'type origin x y vx vy g00 g01 g10 g11 density aeration sleeping frozen restFrames'.split(' ').forEach(function(field){
  live.a[field]=new Float32Array(1024);
});
function holdFrames(n) {
  for (var i=0;i<n;i++) c.washHatchStep(live,1/60,1.55/60);
}
c.sluiceStationAction('key');
assert.equal(c.paydirtUsed(),36,'A key edge alone cannot reserve the whole load');
holdFrames(35);
assert(live.feeding && live.hatch===1 && c.paydirtUsed()>0 && c.paydirtUsed()<36);
assert.equal(c.washCount(c.paydirt.pending,false)+c.paydirtUsed(),36);
c.washHatchRelease('pad');
assert.equal(live.feeding,'key','Only the input that opened the hatch can close it');
c.washHatchRelease('key');
var released=live.fed;
holdFrames(70);
assert.equal(live.hatch,0);
assert.equal(live.fed,released,'No delayed emission after release');
c.sluiceStationAction('pad');
holdFrames(240);
assert.equal(live.hatch,0,'Hatch closes when the last scoop is released');
assert.equal(live.feeding,null);
assert.equal(live.head,c.WASH_RESERVE);
assert(live.fed>360 && live.fed<550);
for (var grain=0;grain<live.fed;grain++) {
  assert(Math.abs(live.a.x[grain]-live.inlet)<=7);
  assert.equal(live.a.y[grain],3);
  assert.equal(live.a.vy[grain],65);
}
assert.equal(c.paydirtUsed()+c.paydirtStored(),0);
assert.equal(c.p3Pane,false,'Operating the sluice leaves the world active');
var mixed=c.paydirt.pending;
assert.deepEqual(plain(c.washLots(mixed).map(function(l){return [l.typeId,l.count];})),[['topsoil',25],['river-gravel',11]]);
assert.equal(live.queue.length,36);
assert.equal(live.rinse,0,'Emptying the bin alone cannot start cleanout');
c.money=1650;
c.sluiceAddTray();
assert.equal(c.paydirt.trays,3,'No rebuilding mid-load');
finishPan(catchAlternate);
c.sluiceStationAction();
assert.equal(c.money,1650+mixed.value);
assert.equal(c.paydirt.pending,null);
c.washLots(mixed).forEach(function(lot) {
  assert.equal(c.paydirt.washed[lot.typeId]+c.paydirt.stored[lot.typeId],lot.count);
  assert.equal(c.paydirtRawCount(lot.typeId),0);
});
c.money=449;
c.sluiceAddTray();
assert.equal(c.paydirt.trays,3,'Unaffordable hardware cannot be fitted');
assert.equal(c.money,449);
c.money=1650;
c.sluiceAddTray();
assert.equal(c.paydirt.trays,4);
assert.equal(c.money,1200);
c.sluiceAddTray();
assert.equal(c.paydirt.trays,5);
assert.equal(c.money,0);
c.money=1200;
c.sluiceAddTray();
assert.equal(c.paydirt.trays,5);
assert.equal(c.money,1200,'The final tray cannot be bought twice');
assert.equal(c.paydirt.water,3000);
assert.equal(live.trays.length,5);
assert.deepEqual(trayUpdates,[4,5]);
c.paydirtRestore(c.paydirtSave());
assert.equal(c.paydirt.trays,5);
assert.equal(c.paydirt.water,3000);
assert.equal(c.paydirt.running,true);
c.paydirtRestore({water:3000,valve:55});
assert.equal(c.paydirt.running,true,'An older active loop resumes');
c.paydirtRestore({water:3000,valve:0});
assert.equal(c.paydirt.running,false,'A closed legacy valve stays shut');
c.paydirtRestore({water:2900,running:true});
assert.equal(c.paydirt.running,false,'An incomplete tank cannot auto-start');

c.paydirtReset(); c.paydirt.stored.topsoil=0;
assert.equal(c.paydirtCollect('gold', 20, 12), 0, 'Ore uses the existing cargo path');
assert.equal(c.paydirtCollect('foundation', 4, 12), 0);
for (var i = 0; i < 36; i++) assert.equal(c.paydirtCollect('dirt', 4, 12), 1);
assert.equal(c.paydirtUsed(), 36);
for (i = 0; i < 10; i++) assert.equal(c.paydirtCollect('stone', 4, 12), 0);
assert.equal(c.paydirtUsed(), 36, 'A full bin cannot overcollect');
assert.equal(notices.filter(function(message) { return /Earth bin full/.test(message); }).length, 1, 'Full notice does not spam every discarded tile');
c.upgrades.cargoLevel = 2;
assert.equal(c.paydirtCapacity(), 54);
assert.equal(c.paydirtCollect('stone', 4, 12), 1, 'Cargo upgrades extend only the separate bulk capacity');
assert.equal(c.paydirtDeposit(), 37);
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 37);
assert.equal(c.paydirtDeposit(), 0, 'Repeated docking never duplicates stock');
assert.equal(c.paydirtStart(),null,'An unfilled tank cannot reserve stock');
assert.equal(c.paydirtStored(),37);
c.paydirt.water=3000;
assert.equal(c.paydirtStart('unknown'), null);
assert.equal(c.paydirtStart('topsoil', -1), null);
assert.equal(c.paydirtStart('topsoil', NaN), null);
assert.equal(c.paydirtStart('topsoil', Infinity), null);

// A legacy save may hold more than the fitted bin. Preserve it and
// process the entire pile with no loss or per-batch limit.
var legacyStock=c.paydirtSave();
legacyStock.held.topsoil=564;
c.paydirtRestore(legacyStock);
assert.equal(c.paydirtDeposit(),564);
assert.equal(c.paydirtStored(),601);
c.paydirt.seed = 987654;
var before = c.paydirtSave();
var whole = plain(c.paydirtStart('topsoil'));
assert.equal(whole.count, 600, 'A full stored material stack washes in one action');
assert.equal(c.washBed.done,0);
assert.equal(c.washSum(whole.load), 600);
assert.equal(c.paydirt.stored.topsoil, 0);
assert.equal(c.paydirtStart('river-gravel'), null, 'The occupied pan prevents a second batch');
assert.equal(c.paydirtClaim(), null, 'Unfinished material has no payout');
var moneyBefore = c.money;
assert.equal(c.paydirtAdvance(Infinity), false);
assert.equal(c.paydirtAdvance(-1), false);
c.washResolve(c.washBed,c.paydirt.pending,c.washBed.queue[0],true,1);
c.washResolve(c.washBed,c.paydirt.pending,c.washBed.queue[1],false,2);
var mid = c.paydirtSave();
c.paydirtRestore(mid);
assert(c.washSum(mid.pending.pan)>0);
assert(c.washSum(mid.pending.missed)>0);
assert.deepEqual(plain(c.paydirt.pending.load), whole.load, 'Reload cannot reroll a reserved batch');
assert.deepEqual(plain(c.paydirt.pending.pan), mid.pending.pan, 'Reload preserves captured minerals');
finishPan(catchAlternate);
var finished = plain(c.paydirt.pending), claimed = c.paydirtClaim();
assert.equal(c.money - moneyBefore, finished.value);
assert.deepEqual(plain(claimed.results), finished.results);
assert.equal(c.paydirtClaim(), null, 'Repeated input cannot claim the same pan twice');
assert.equal(c.paydirt.washed.topsoil, c.washSum(claimed.pan));
assert.equal(c.paydirt.washed.topsoil + c.paydirt.stored.topsoil, 600, 'Uncaught minerals return to storage');
assert.equal(c.paydirtRawCount('topsoil'), 0, 'Washed tailings cannot be sold');

c.paydirtRestore(before);
c.paydirtStart('topsoil', 217);
finishPan(catchAlternate);
var first = plain(c.paydirtClaim());
var second = plain(c.paydirtStart('topsoil'));
// The second load includes anything that escaped from the first pan.
assert.deepEqual(first.pan.map(function(n,i){ return n+second.load[i]; }), whole.load,
  'Splitting batches cannot fish for a different sequence');
assert.equal(c.paydirt.rollCounts.topsoil, 600);

var stationBefore = c.paydirtStored();
c.paydirtCollect('dirt', 4, 12);
c.paydirtLoseHeld();
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), stationBefore, 'Death preserves station stock');
assert(c.paydirt.pending, 'Death preserves a running or finished pan');
finishPan(catchAlternate);
c.paydirtClaim();

// A repeatable large sample demonstrates rare retention and the table budget.
charge(1729);
c.paydirt.stored['crystal-grit'] = 20000;
var jackpot = c.paydirtStart('crystal-grit');
assert(jackpot.load[3] && jackpot.load[4], 'Large load includes both specimen tiers');
// Secure only the rare specimens. A retry must contain the rest
// and must leave those original catches in the pan exactly once.
finishPan(function(g){return g.item===3;});
assert.equal(jackpot.pan[3],jackpot.load[3]);
assert.equal(jackpot.pan[4],0);
c.paydirtRetry();
assert(c.washBed.queue.every(function(g){return g.item!==3;}));
finishPan(catchAll);
assert.deepEqual(plain(jackpot.pan),plain(jackpot.load));
assert.equal(c.paydirt.rollCounts['crystal-grit'],20000);
assert(jackpot.results.some(function(row) { return row.rarity === 'rare'; }), 'Recovered rare');
assert(jackpot.results.some(function(row) { return row.rarity === 'exceptional'; }));
var value = jackpot.results.reduce(function(sum, row) { return sum + row.value * row.count; }, 0);
assert.equal(value, jackpot.value);
var priorOre=ledger.length;
c.paydirtClaim();
assert.equal(ledger.length-priorOre,jackpot.load[1]+jackpot.load[2],'Ores reach the mineral ledger once');
assert.equal(c.paydirt.finds['crystal-grit-rare'].count,jackpot.load[3]);
assert.equal(c.paydirt.finds['crystal-grit-exceptional'].count,jackpot.load[4]);
var saved = c.paydirtSave();
c.paydirtRestore(saved);
assert.deepEqual(plain(c.paydirt.finds), saved.finds, 'Permanent specimens survive reload');
c.paydirtLoseHeld();
assert.deepEqual(plain(c.paydirt.finds), saved.finds, 'Permanent specimens survive recovery');

c.paydirtRestore({ held: { topsoil: -20, shale: NaN }, stored: { topsoil: Infinity, shale: 3.7 } });
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 3);
for (var setting of [0,1,33,68,149,150]) {
  c.paydirtRestore({valve:setting});
  assert.equal(c.paydirt.valve,setting);
}
for (var invalid of [null,'50',151,54.5,-2]) {
  c.paydirtRestore({valve:invalid});
  assert.equal(c.paydirt.valve,50);
}
c.paydirtRestore(null);
assert.equal(c.paydirtUsed(), 0);
assert.equal(c.paydirtStored(), 0, 'Missing stock is never a free wash');
assert.equal(c.paydirt.pending, null);
assert.deepEqual(plain(c.paydirt.finds), {});

var mining = read('080-update-camera.js'), explosions = read('060-shop-logic.js'), save = read('047-save.js');
assert(mining.includes('paydirtCollect(oreType, drilling.r, drilling.c)'));
assert(explosions.includes('paydirtCollect(oreType, cell.r, cell.c)'));
assert(!mining.includes('paydirtDeposit()'), 'Driving over the pumps never transfers earth');
assert(save.includes('paydirt: paydirtSave()') && save.includes('paydirtRestore(env.paydirt)'));
assert.equal((save.match(/paydirtLoseHeld\(\)/g) || []).length, 2, 'Death and bailout both lose only carried earth');
assert(saves.includes('sluice-start') && saves.includes('sluice-claim') && saves.includes('sluice-deposit'));
console.log('Sluice paydirt checks passed: collection, capacity, all 18 materials, fills, trays, mixed batches, pan accounting, retries, persistence, rare finds, death and mining hooks.');
console.log(JSON.stringify(c.PAYDIRT_TYPES.map(function(type) {
  return { material: type.name, fullRecoveryDollarsPerScoop: Math.round(type.loot.reduce(function(sum, row) { return sum + row.value * row.chance; }, 0) * 100) / 100 };
}), null, 2));
