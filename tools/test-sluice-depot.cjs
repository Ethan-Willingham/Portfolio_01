// Run: node tools/test-sluice-depot.cjs. No browser or live save is involved.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '../js/sluice', name + '.js'), 'utf8');
const constants = read('010-constants');
const ores = constants.match(/var ORES = \{[\s\S]*?\n  \};/)[0];
const prices = constants.match(/var SHINY_VALUE_MULT = [\s\S]*?function cargoUsed[\s\S]*?\n  \}/)[0];
const saves = [];
const s = vm.createContext({
  SKY_ROWS:4, TILE:32, DECK_ROW:4, DECK_CENTER_COL:60, SHOP_HALF_W:66, cam:{},
  upgrades:{cargoLevel:1}, ENABLE_BATH:true, cargo:[], money:0, oilGallons:0, devMode:false,
  gameOver:false, gameWon:false, shopOpen:false, bathMode:false, bathFading:false, lunarActive:false,
  sluiceStationOpen:false, maxFuel:55, PLAYER_W:22, PLAYER_H:26, p3:{oreSales:0}, p3Pane:'',
  document:{documentElement:{hasAttribute:()=>false}}, location:{search:''},
  p3Town:()=>true, nearestTownStationCol:()=>58, siphonAvailable:()=>true,
  ledgerOreList:()=>Object.keys(s.ORES), p3Open:page=>{s.p3Pane=page;},
  saveNow(reason) { saves.push({reason,money:s.money,dirt:s.paydirtSave()}); },
  showMsg(){}, sfxPlay(){}, sfxLoop(){}, miningReset(){},
  resetLandingFeedback(){}, prepareRecoveryScene(){}, surfaceSlimeGrabEnd(){}
});
vm.runInContext(ores + prices + constants.match(/var LIQUID_OIL_VALUE = [^;]+;/)[0], s);
for (const name of ['060-shop-logic','061-store','077-hearth-materials','079-forge-resources',
    '171-pay-dirt','171-wash-flow','297-cargo-manifest','313-counter']) {
  vm.runInContext(read(name), s, {filename:name});
}
s.cargoManifestClearInput=()=>{};
const inputs=read('050-input');
vm.runInContext(inputs.match(/function playerInShopEntryArea[\s\S]*?\n  \}/)[0],s);
vm.runInContext(inputs.match(/function pumpPadRect[\s\S]*?function playerOnPumpPad[\s\S]*?\n  \}/)[0],s);
vm.runInContext(read('080-update-camera').match(/function pumpTick[\s\S]*?function pumpCue[\s\S]*?\n  \}/)[0],s);
function park(cx) {
  s.player={x:cx-s.PLAYER_W/2,y:s.DECK_ROW*s.TILE-s.PLAYER_H,hull:41,fuel:0,onGround:true};
}
function shop() { park((s.nearestTownStationCol()+.5)*s.TILE); }
function pump() { const pad=s.pumpPadRect();park(pad.x+pad.w/2); }
// Remote attempts leave the current view and driving input alone.
for(const [name,move] of [
  ['at the pumps',pump],
  ['beside the store',()=>{s.player.x+=s.SHOP_HALF_W+1;}],
  ['in flight',()=>{s.player.onGround=false;}],
  ['lifting off',()=>{Object.assign(s.player,{onGround:false,_groundWas:true,vy:-2,thrusting:true});}],
  ['still landing',()=>{Object.assign(s.player,{onGround:false,_groundWas:false,vy:60});}],
  ['under the store',()=>{s.player.y+=s.TILE;}]
]){
  shop();
  move();
  s.player.vx=10;
  s.storeVisit();
  assert.equal(s.p3Pane,'','no store '+name);
  assert.equal(s.player.vx,10,'no braking '+name);
}
shop();
s.playerHasFootSupport=()=>true;
Object.assign(s.player,{onGround:false,_groundWas:true,vy:2,y:s.player.y+.99});
assert(s.atStoreCounter(),'the tracks stay on the deck as the menu closes');
shop();
s.paydirtReset();
assert.equal(s.paydirtRawCount(),0,'no starter scoops');
assert.equal(s.paydirtCollect('dirt',4,0),0);
assert.equal(s.paydirtCollect('stone',553,0),0);
assert(!s.millOpenForTrade()&&!s.bathsOpenForTrade());
assert.deepEqual(Object.keys(s.paydirt.discovered),[],'no hidden discovery backlog');

// A quote reserves nothing. Only the confirmed stacks are transferred.
s.cargo=['coal','coal','copper','copper'];
s.forgeGive('coal',4);
s.storeVisit();
assert.equal(s.p3Pane,'counter','parked at the store');
assert.equal(s.money,0);
assert.equal(s.cargo.length,4);
s.storeKeep.add('coal:regular');
s.storeSale();
assert.equal(s.money,2*s.ORES.copper.value);
assert.deepEqual(Array.from(s.cargo),['coal','coal']);
s.storeSale();
assert.equal(s.money,2*s.ORES.copper.value,'the receipt cannot pay twice');
s.storeVisit();
s.storeSale();
assert.equal(s.money,2*(s.ORES.copper.value+s.ORES.coal.value));
assert.equal(s.forgeStock.coal,4,'the store pays for every coal the player sells');
assert.equal(s.p3.oreSales,s.money);
assert.equal(s.cargo.length,0);

for(const [threshold,building] of [[s.MILL_TRADE,'mill'],[s.BATH_TRADE,'bath']]) {
  s.p3.oreSales=threshold-s.ORES.coal.value;
  s.oilGallons=3;
  s.storeVisit();s.storeSale();
  assert.equal(s.p3.oreSales,threshold-s.ORES.coal.value,'oil does not count toward ore trade');
  assert.equal(s.oilGallons,0);
  assert.equal(building==='mill'?s.millOpenForTrade():s.bathsOpenForTrade(),false);
  s.cargo=['coal'];s.storeVisit();s.storeSale();
  assert.equal(s.storeTicket.opened,building);
  assert.equal(s.p3.oreSales,threshold);
  s.money=0;
  assert(building==='mill'?s.millOpenForTrade():s.bathsOpenForTrade(),'spending does not close buildings');
}

// Start an actual batch, then sell some of the unwashed material.
for(let i=0;i<8;i++)assert.equal(s.paydirtCollect('dirt',4,i),1);
s.paydirtDeposit();
s.paydirt.water=s.WASH_CAPACITY;
s.paydirtStart('topsoil', 3);
const load = Array.from(s.paydirt.pending.load);
assert.equal(s.paydirtRawCount(), 5, 'the pan is separate from yard stock');
s.paydirt.tailings.topsoil = [1, 0, 0, 0, 1];
s.paydirtCollect('dirt', 4, 0);
s.paydirtCollect('stone', 4, 0);
s.paydirtCollect('stone', 553, 0);
assert.equal(s.paydirtRawCount('topsoil'), 4);
assert.equal(s.paydirtRawCount(), 6);
assert.equal(s.paydirtRawCount('crystal-grit'), 1);
const before = JSON.stringify(s.paydirtSave());
const saveCount = saves.length;
for (const bad of [0, 1.2, -1, '1', Infinity, NaN, 5]) {
  assert.equal(s.paydirtSellRaw('topsoil', bad), 0);
}
assert.equal(s.paydirtSellRaw('unknown', 1), 0);
pump();
assert.equal(s.paydirtSellRaw('', 1), 0);
shop();
assert.equal(JSON.stringify(s.paydirtSave()), before);
assert.equal(saves.length, saveCount);
assert.equal(s.money, 0);

const revision = s.paydirt.revision;
assert.equal(s.paydirtSellRaw('topsoil', 2), 4);
assert.equal(s.paydirt.revision, revision + 1);
assert.equal(s.paydirt.held.topsoil, 0, 'clear the rig first');
assert.equal(s.paydirt.stored.topsoil, 4);
assert.equal(s.paydirtDeposit(), 2);
assert.equal(s.paydirtDeposit(), 0);
assert.equal(s.paydirtSellRaw('', 3), 6);
assert.equal(s.paydirtRawCount(), 1);
assert.equal(s.paydirtRawCount('crystal-grit'), 1, 'mixed sale takes shallow first');
const saved = saves.at(-1);
assert.equal(saved.reason, 'earth-sale');
assert.equal(saved.money, 10);
s.paydirtRestore(saved.dirt);
assert.equal(s.paydirtSellRaw('crystal-grit', 1), 2);
assert.equal(s.paydirtSellRaw('', 1), 0, 'cannot spend the same scoop twice');
assert.equal(s.paydirtStored(), 2);
assert.deepEqual(Array.from(s.paydirt.tailings.topsoil), [1, 0, 0, 0, 1]);
assert.deepEqual(Array.from(s.paydirt.pending.load), load);
assert.equal(s.paydirt.rollCounts.topsoil, 3, 'selling does not consume wash rolls');

// A return charge lands on the pump without an instant refill or sale.
Object.assign(s,{
  teleporters:2, money:0, cargo:['coal',{type:'coal',shiny:true},'copper'],
  player:{x:10,y:500,hull:2,fuel:0,drillGlideT:1}
});
s.paydirtCollect('dirt',4,0);
s.activateTeleporter();
s.activateTeleporter();
assert(s.playerOnPumpPad());
assert.equal(s.teleporters,1);
assert.equal(s.player.drillGlideT,0);
s.pumpTick(.05,true);
assert.equal(s.player.fuel,0,'rolling through the station never fills the tank');
assert(!s.p3.pumpLearned,'passing the pumps does not finish the lesson');
s.pumpTick(.05,false);
assert(s.player.refueling && s.player.fuel>0 && s.player.fuel<s.maxFuel);
assert(s.p3.pumpLearned,'even a partial fill teaches the stop');
assert.equal(saves.at(-1).reason,'first-refuel');
const partial=s.player.fuel;
s.pumpTick(.05,true);
assert.equal(s.player.fuel,partial,'disconnect keeps the partial fill');
for(let i=0;i<40;i++)s.pumpTick(.05,false);
assert.equal(s.player.fuel,s.maxFuel);
assert.equal(s.player.refueling,false);
assert.equal(saves.filter(save=>save.reason==='first-refuel').length,1,'learn once per valley');
assert.equal(s.player.hull,2,'the gas station only fills the tank');
s.sellCargo(true);
s.storeVisit();s.storeSale();
assert.equal(s.money,0,'no sale at the pump');
assert.equal(s.cargo.length,3);
assert.equal(s.paydirtUsed(),1);
assert.equal(s.forgeStock.coal,4);
shop();
s.storeVisit();s.storeSale();
const total=s.ORES.coal.value*(1+s.SHINY_VALUE_MULT)+s.ORES.copper.value;
assert.equal(s.money,total);
assert.equal(s.forgeStock.coal,4,'ordinary and shiny coal both pay after the bath opens');
assert.equal(saves.at(-1).reason,'ore-sale');
s.storeSale();
assert.equal(s.money,total,'a receipt cannot duplicate a sale');

// Exercise the real menu dispatcher too. The Hydrojet can request the
// workshop directly, without first visiting the ore counter.
s.window={};
vm.runInContext(read('312-creek-hud')+read('313-creek-outfit'),s);
Object.assign(s,{p3UI:{},p3Pane:'book',p3EarthOrder:{},p3Jet:{},p4Fan:{},siphon:{},
  lunarAltitude:()=>0,onTownRoad:()=>false,hollowsSites:[],drilling:null,p3Town:()=>false});
pump();
for(const page of ['counter','rig','supply','exhaust','earth']){
  s.p3Open(page);
  assert.equal(s.p3Pane,'book',page+' must leave the journal open away from the store');
}
s.p3Pane='';
s.player.y+=12*s.TILE;
s.p3.hints=true;
s.maxCargo=5;
s.cargo=Array(s.maxCargo).fill('coal');
s.upgrades.drillLevel=1;
for(const sales of [0,45,s.BATH_TRADE]){
  s.p3.oreSales=sales;
  for(const mobile of [true,false]){
    s.isMobile=mobile;
    assert.equal(s.p3Cue(),'','a full hold stays quiet underground');
  }
}

// The workshop has no purchase or progression gate. The same footprint
// drives the directions, parking lights and repairs on every hull tier.
Object.assign(s, {getMaxHull:()=>220, p3Town:()=>true, onTownRoad:()=>true});
s.p3.played=20;
s.p3.oreSales=0;
const serviceCue=()=>s.p3HullCue(s.hullPercent(),s.atStoreCounter());
const serviceSaves=saves.length;
const cash=s.money, haul=s.cargo.slice();
shop();
Object.assign(s.player,{fuel:55,hull:22,vx:0});
s.player.y+=20*s.TILE;
s.p3Town=()=>false;
s.hullRepairTick(.1);
assert.match(serviceCue(),/red store/);
s.p3.played+=6;
assert.match(serviceCue(),/red store/,'critical hull keeps the return direction');
s.player.hull=110;
assert.equal(serviceCue(),'','a noncritical underground reminder clears');
s.player.hull=22;
s.p3Town=()=>true;
s.player.y-=20*s.TILE;
const center=s.player.x;
for(const side of [-1,1]){
  s.player.x=center+side*(s.SHOP_HALF_W+1);
  s.hullRepairTick(.25);
  assert.equal(s.player.hull,22,'no repairs outside the store');
  assert(serviceCue().includes(side<0?'→':'←'),'point toward the store');
}
s.p3.hints=false;
assert.equal(serviceCue(),'');
s.p3.hints=true;
s.player.x=center;
s.player.y-=10;
s.hullRepairTick(.25);
assert.match(serviceCue(),/Land/);
s.player.y+=10;
s.player.vx=20;
s.hullRepairTick(.25);
assert.match(serviceCue(),/Stop/);
assert.equal(s.player.hull,22,'flying or driving through gives no repair');
s.player.vx=0;
s.hullRepairTick(.5);
assert.equal(s.player.hull,66);
assert.match(serviceCue(),/Repairing hull.*30%/);
s.player.vx=-30;
s.hullRepairTick(1);
assert.equal(s.player.hull,66,'leaving keeps the partial repair');
s.player.vx=0;
s.hullRepairTick(1.745);
assert.equal(s.hullPercent(),99,'only a finished repair reads 100%');
s.hullRepairTick(.1);
s.hullRepairTick(.1);
assert.equal(s.player.hull,220);
assert.match(serviceCue(),/repaired.*100%/);
assert.equal(saves.length,serviceSaves+1,'completion saves once');
assert.equal(saves.at(-1).reason,'hull-repair');
assert.equal(s.money,cash);
assert.deepEqual(s.cargo,haul);
s.p3.played+=3;
assert.equal(serviceCue(),'');
pump();
Object.assign(s.player,{fuel:55,vx:0});
s.hullRepairTick(1);
assert.equal(s.player.hull,41);
assert.match(serviceCue(),/red store/i);
console.log('Depot checks passed for hull repair, fuel, store sales, building access, wash inventory, saves and teleporting.');
