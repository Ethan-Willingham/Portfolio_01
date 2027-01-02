// Run with node tools/test-sluice-deliveries.cjs. No browser storage is used.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const read = name => fs.readFileSync(path.resolve(__dirname,'../js/sluice',name+'.js'),'utf8');
const context = vm.createContext({
  window:{}, document:{documentElement:{hasAttribute:()=>false}}, location:{search:''},
  ENABLE_BATH:true, ENABLE_OIL:false, SAVE_DISABLED:false, depthRecord:0,
  p4Fan:{}, _audio:{}, siphon:{}, forgeStock:{}, bathSiloPut(){}, worldRainEnabled:false,
  isMobile:false, devMode:false, maxCargo:5, maxFuel:55, money:0, player:{},
  getMaxFuel:()=>55, getMaxCargo:()=>5, getMaxHull:()=>80, getBoosterThrustMult:()=>1,
  paydirtCapacity:()=>20, cargoPrice:n=>'$'+n, sfxPlay(){}, saveNow(){},
  reserveFuel:0, bombsSmall:0, bombsLarge:0, balloons:0, teleporters:0,
  rigExhaustAvailable:()=>true
});
vm.runInContext(read('../smoke-presets'),context);
const state = read('020-state');
vm.runInContext(state.slice(state.indexOf('  var upgrades = {'),state.indexOf('  var explosions =')),context);
for (const file of ['061-store','081-creek','195-exhaust-catalog','275-shop-exhaust','280-shop-shelf',
  '313-counter','313-creek-outfit','313-deliveries']) vm.runInContext(read(file),context,{filename:file});
const s = context;
const parts = () => Array.from(s.p3Parts(),i=>i.id);
const shelf = page => Array.from(s.storeSundries(page),i=>i.key);
const pending = page => s.storeIncoming(page)?.key;
s.p3Reset();
assert.deepEqual(parts(),['drill','cargo','fuel']);
assert.equal(pending('rig'),undefined);
s.money=99999;
s.p3.oreSales=49;
assert(!s.storeAvailable('scoop'));
s.p3.oreSales=50;
assert.equal(pending('rig'),'scoop');
assert.match(s.storeTabs('counter'),/Workshop<em class="store-new">NEW/);
assert.deepEqual(s.p3.openedStock.length,0);
s.p3.oreSales=150;
assert(s.millOpenForTrade());
assert.deepEqual(parts(),['drill','cargo','fuel','scoop']);
assert(!s.storeHasShelf('supply')&&!s.storeHasShelf('exhaust'));
s.p3.oreSales=450;
assert(!s.bathsOpenForTrade());
assert.match(s.bathsClosedHint(),/\$550 in ore sales/);
assert.deepEqual(parts(),['drill','cargo','fuel','scoop','hull','pump']);
assert.deepEqual(shelf('supply'),['reserveFuel']);
assert(!s.storeHasShelf('exhaust'));
s.p3.oreSales=900;
assert.deepEqual(shelf('exhaust'),['exhaust:stock','exhaust:copperhead']);
assert(!s.storeAvailable('heat')&&!s.storeAvailable('shield'));
console.log('PASS starter stock, lifetime sales and staggered arrivals');

s.p3UI={};s.p3El={desk:{querySelector:()=>null}};
s.atStoreCounter=()=>true;s.siphonAvailable=()=>true;s.bathFading=false;
s.p3Open=page=>{s.p3Pane=page;};
s.p3Pane='rig';s.p3Tab='scoop';
const opened=[];
s.storeReveal=row=>opened.push(row.id||row.key);
s.p3Buy();
assert.equal(s.money,99999,'a sealed offer cannot be purchased');
s.storeBrowse('rig');
s.storeBrowse('rig','scoop');
assert.deepEqual(opened,['scoop']);
assert.equal(s.upgrades.scoopLevel,0);
assert.equal(s.money,99999);
assert.equal(pending('rig'),'hull');
const saved=s.p3Save();
s.storeBrowse('rig','pump');
assert.equal(pending('rig'),'hull','a targeted click only opens one crate');
assert.deepEqual(Array.from(saved.openedStock),['scoop'],'the save is an independent snapshot');
s.p3Reset();
s.p3Restore(saved);
s.storeBrowse('rig','scoop');
assert.equal(opened.length,2);
s.p3Buy();
assert.equal(s.money,99999-s.shop.scoop[0]);
assert.equal(s.upgrades.scoopLevel,1);
s.storeBrowse('supply');
s.storeBrowse('exhaust');
assert.deepEqual(opened,['scoop','pump','reserveFuel','exhaust:copperhead']);
assert.equal(s.reserveFuel,0);
assert.equal(s.rigExhaustState.equipped,'stock');
assert.equal(s.money,99999-s.shop.scoop[0]);
console.log('PASS independent reveals, separate purchases and save round-trip');

s.p3Reset();
s.upgrades.scoopLevel=0;
s.money=0;
s.depthRecord=65;
assert(s.storeAvailable('hull') && s.storeAvailable('bombSmall'));
assert(!s.storeAvailable('heat') && !s.storeAvailable('booster'));
s.depthRecord=165;
assert(s.storeAvailable('heat') && !s.storeAvailable('shield'));
s.depthRecord=225;
assert(s.storeAvailable('shield'));
s.p3.earned=1;
assert(s.storeAvailable('signal'));
s.p3.oreSales=72000;
assert.equal(parts().length,13);
assert.equal(shelf('supply').length,5);
assert.equal(shelf('exhaust').length,8);
const ids=parts().concat(shelf('supply'),shelf('exhaust'));
assert.deepEqual(ids.filter(k=>!s.storeSealed(k)),['drill','cargo','fuel','exhaust:stock']);
assert.equal(ids.length-4,s.STORE_DELIVERIES.length);
s.depthRecord=0;
s.p3Reset();
assert.equal(pending('rig'),undefined);
assert(!s.storeAvailable('scoop'));
s.p3Restore({oreSales:150});
assert(s.storeAvailable('dive') && s.storeAvailable('bombLarge') && s.storeAvailable('exhaust:prismatic'));
assert(!s.storeAvailable('heat'));
for(const page of ['rig','supply','exhaust'])assert.equal(pending(page),undefined);
s.p3Reset();s.p3Restore({oreSales:450});
assert(s.bathsOpenForTrade());
assert.equal(parts().length,13);
assert.equal(pending('rig'),undefined);
s.p3Reset();s.p3Restore(null);
assert.equal(parts().length,13);
assert.equal(pending('exhaust'),undefined);
console.log('PASS safety gates, full catalogue, New Game and pre-delivery saves');

function reloadValley(){
  const creek=JSON.parse(JSON.stringify(s.p3Save()));
  s.p3Reset();
  s.p3Restore(creek);
}
s.p3Reset();
for(const sales of [450,999,1000]){
  s.p3.oreSales=sales;
  reloadValley();
  assert.equal(s.bathsOpenForTrade(),sales>=1000,'current saves use the new threshold');
}
s.p3Reset();
s.p3Restore({oreSales:449,openedStock:[]});
s.p3.oreSales=450;
reloadValley();
assert(!s.bathsOpenForTrade(),'an old valley without access follows the new schedule');
s.p3Reset();
s.ENABLE_BATH=false;
s.p3Restore({oreSales:450,openedStock:['scoop']});
assert(!s.bathsOpenForTrade(),'the Banya option still controls entry');
reloadValley();
s.ENABLE_BATH=true;
assert(s.bathsOpenForTrade(),'a previously open bath stays open after reloading');
assert.equal(s.p3.oreSales,450);
assert(!s.storeAvailable('bombSmall'),'preserving the bath does not grant other stock');
s.p3Reset();
assert(!s.bathsOpenForTrade(),'New Game clears inherited bath access');
console.log('PASS bathhouse sales, reloads and existing access');

// Pearls and the pump can arrive before the baths. Keep both routes accurate.
Object.assign(s,{hollowsFound:()=>1,hollowsNext:()=>null,hollowsSites:[{found:true}],
  bathServed:0,lunarLog:()=>'',valley:null,p3Btn:()=>'',p3Icon:()=>'',p3Message:'',
  BATH_VISIT:{seconds:10,pay:35},p3Tab:'pump'});
s.p3.openedStock=['pump'];
s.p3.pump=1;
for(const mobile of [false,true]){
  s.isMobile=mobile;
  s.p3.oreSales=999;
  assert.match(s.p3Bench(),/from pearls/);
  assert.match(s.p3FieldBook(),/another \$1 in ore sales/);
  s.p3.oreSales=1000;
  assert.match(s.p3Bench(),/at the baths/);
  assert.match(s.p3FieldBook(),mobile?/Tap Baths in town/:/Press V in town/);
}
console.log('PASS Workshop and field notes before and after opening');
