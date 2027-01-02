// Run from the repository root with node tools/test-sluice-watch-crew.cjs.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const read = name => fs.readFileSync('js/sluice/' + name + '.js','utf8');
const sim = vm.createContext({
  performance, document:{documentElement:{hasAttribute:()=>false}}, location:{search:''},
  TILE:32, SKY_ROWS:4, COLS:640, TOTAL_ROWS:1204, PLAYER_W:22, PLAYER_H:26, DECK_CENTER_COL:320,
  player:{x:10000,y:102,vx:0,vy:0}, tileAt:(row)=>row>=4?'stone':null,
  solidAt:(x,y,w,h)=>y+h>=128, liquidSampleCircle:()=>({wet:0}),
  playerBodyScale:()=>({x:1,y:1}), playerFxLandOffset:()=>0,
  ENABLE_BATH:true, ENABLE_JELLO:true, bathMode:false, bathFading:false,
  bathTool:{held:null}, siphon:{passenger:null}, money:0, surfaceSlimeGrip:null,
  BATH_FLOORS:[{c0:0,fr:10,tubs:[[12,26]]}], banyaDoorX0:9000,banyaDoorX1:9050,
  bathPickSite:()=>true, bathSkinInit(){}, bathThermalTemperature:()=>37, showMsg(){}, sfxPlay(){},
  jelloBodies:[], jelloCount:0, JELLO_H:1/120, jelloImpulseScale:()=>1, jelloLaunchBody(){},
  jelloTotalPoints:()=>sim.jelloBodies.length*61,
  surfaceSlimeBuild(x,y,s){
    const body={cx:x,cy:y,surfaceSlime:{id:s.id,hue:s.hue,seed:s.seed,radius:s.r}};
    sim.migrationJoin(body,s);
    sim.jelloBodies.push(body); sim.jelloCount=sim.jelloTotalPoints();
    return body;
  },
  saveNow(reason){ if(reason==='bath-payment')sim.checkpoint=JSON.stringify(sim.watchSave()); }
});
vm.runInContext(read('020-state').match(/function steadyNumbers\(o\) \{[^]*?\n  \}/)[0],sim);
for(const file of ['061-store','069-rig-hull','074-bath-service','075-bath-lodge','075-bath-desk',
  '081-creek','086-watch-crew','086-watch-path','086-watch','347-slime-migration','348-sky-slimes']) vm.runInContext(read(file),sim,{filename:file});
const ids=()=>Array.from(sim.watchCrewList(),g=>g.id);
const advance=seconds=>{ for(let n=0;n<60*seconds;n++)sim.skySlimeTick(1/60); };
sim.p3={day:1,oreSales:0,shells:0,earned:0,archive:[]};
sim.watchReset();
sim.watch.towers.push({id:1,kind:'coil',x:10000,y:98,crew:null},{id:2,kind:'bell',x:10100,y:98,crew:null});
sim.bathHouseInit(null);
for(const [seen,sale] of [[false,0],[true,sim.BATH_TRADE-1],[false,sim.BATH_TRADE]]){
  sim.watch.seen=seen; sim.p3.oreSales=sale;
  advance(10);
  assert.equal(sim.skySlimes.length,0);
  assert.equal(sim.skySlimeNext,sim.SKY_SLIME_FIRST_DELAY);
}
sim.watch.seen=true;
advance(sim.SKY_SLIME_FIRST_DELAY+.5);
assert.equal(sim.skySlimes.length,1);
const visitor=sim.skySlimes.shift(), id=visitor.id;
assert(sim.bathGuestAccept(visitor));
const guest=sim.bathGuests[0];
assert.deepEqual(ids(),[],'arrival alone does not qualify');
sim.bathSplashWater=()=>{};
sim.bathFinishGuest(guest);
assert.equal(JSON.parse(sim.checkpoint).roster[0].id,id,'payment and roster share a save');
assert.deepEqual(ids(),[id]);
const [a,b]=sim.watch.towers;
assert(sim.watchCrewAssign(a,id),'transfer a paid guest before the exit hop finishes');
assert.equal(sim.bathGuests.length,0);
assert.deepEqual(ids(),[]);
assert(!sim.watchCrewAssign(b,id));
assert.equal(sim.watchCrewList().length,0);
sim.bathDesk='guests';
assert.match(sim.bathDeskContent(),/On watch/);
assert.doesNotMatch(sim.bathDeskContent(),/Back in the sky/);
sim.watchRestore(JSON.parse(JSON.stringify(sim.watchSave())));
const tower=sim.watch.towers[0];
assert.deepEqual({...tower.crew},{id,hue:visitor.hue,seed:visitor.seed,r:visitor.r});
assert.deepEqual(ids(),[]);
assert(sim.watchCrewRelease(tower));
assert(!sim.watchCrewRelease(tower));
const resident=sim.bathResident(id);
assert.equal(sim.jelloCount,61);
assert.equal(resident.surfaceSlime.radius,visitor.r);
resident._grabbed=true; assert(!sim.watchCrewAssign(tower,id));
resident._grabbed=false;
assert(sim.watchCrewAssign(tower,id));
assert.equal(sim.jelloCount,0);
assert(!sim.bathRecall(id,false));
assert(sim.watchCrewRelease(tower));
assert(sim.bathRecall(id,false));
assert.deepEqual(ids(),[],'reserve a guest still playing in the lodge');
sim.bathFinishGuest(sim.bathGuests[0]);
sim.bathSendHome(sim.bathGuests[0]);
assert(sim.watchCrewAssign(tower,id));
assert.equal(sim.money,sim.BATH_VISIT.pay);
assert.equal(sim.p3.shells,1,'return visits cannot earn a second shell');
sim.surfaceSlimeBuild=()=>null;
assert(sim.watchCrewRelease(tower));
assert.deepEqual(ids(),[id],'a full solver leaves the identity in reserve');
sim.p3.archive=[];
assert.deepEqual(ids(),[id],'reserve survives retirement from the shorter shell ledger');
sim.watch.roster=[];
sim.p3.archive=[{id,hue:visitor.hue}];
assert.deepEqual(ids(),[id],'recover a departed visitor from a legacy save');
sim.siphon.passenger={id};assert.deepEqual(ids(),[]);sim.siphon.passenger=null;
sim.jelloBodies.push({surfaceSlime:{id:200,hue:320}});
assert.deepEqual(ids(),[id],'a wild resident has not earned a shift');
for(let i=301;i<=500;i++)sim.watchCrewRemember({id:i,hue:154,seed:.2,r:24});
assert.equal(sim.watch.roster.length,120);
assert.equal(sim.watchCrewList()[0].id,500);
console.log('PASS arrivals, bath payments, tower ownership, releases, revisits and legacy crew');
