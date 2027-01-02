// Run with node tools/test-bath-lodge.cjs. Only the main tub and the fire
// are held steady. The lodge, inventories, visits and surface bodies are live.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const sources = ['072-bath', '074-bath-service', '074-bath-motion', '074-bath-tools',
  '074-bath-skin', '074-bath-silos', '074-bath-thermal', '074-bath-personality',
  '075-bath-bell', '075-bath-lodge', '075-bath-pools', '075-bath-play', '075-bath-hand', '075-bath-desk', '077-hearth-materials',
  '079-forge-resources', '081-creek', '340-jello', '347-slime-locomotion', '347-surface-slimes',
  '348-sky-slimes'].map(name => new vm.Script(fs.readFileSync(
    path.join(__dirname, '../js/sluice', name + '.js'), 'utf8'), { filename:name }));

function room() {
  let seed = 29, time = 0, emitted = 0;
  const math = Object.create(Math);
  math.random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const s = {
    Math:math, window:{ location:{ search:'' } }, performance:{ now:() => time },
    TILE:32, SKY_ROWS:16, COLS:320, TOTAL_ROWS:500, GRAVITY:600, worldScale:0.76,
    PLAYER_W:22, PLAYER_H:26, player:{ x:5200, y:486, vx:0, vy:0 }, tileAt:() => null,
    ENABLE_BATH:true, ENABLE_JELLO:true, gameOver:false, gamePaused:false, gameWon:false,
    hearthView:'bath', hearthToolTime:0, hearthTendCancel(){}, hearthRoomSave:() => null, hearthRoomRestore(){},
    sfxPlay(){}, saveNow(){}, showMsg(){}, money:0, cargo:[],
    cargoType:u => u.type || u, cargoShiny:u => !!u.shiny,
    liquidCatalog:[{id:0},{id:1},{id:2}], liquidWGPU:null, liquidCount:0, mineralLiquidParked:{},
    liquidToolSync(){}, liquidToolImpulse(){}, liquidExtractRect:() => 0, limit:Infinity,
    liquidToolEmit(type,n,x,y,vx,vy) {
      assert.equal(type,0);
      assert([x,y,vx,vy].every(Number.isFinite));
      const accepted = Math.min(s.limit,n);
      emitted += accepted;
      return accepted;
    }
  };
  // This fixture exercises service after the lodge opens.
  s.bathsOpenForTrade = () => s.ENABLE_BATH;
  s.bathPreview = false;
  vm.createContext(s);
  for (const script of sources) script.runInContext(s);
  s.bathPickSite = () => true;
  s.banyaDoorX0 = 4700; s.banyaDoorX1 = 4732;
  s.p3 = {shells:0, earned:0, day:1, archive:[]};
  s.bathHouseInit(null); s.bathSiloReset();
  s.bathMode = s.bathRoomReady = true;
  s.bathOperationsTick = s.bathToolTick = () => {};
  s.bathWater = 7000;
  const t = s.bathThermal;
  t.capacity[0] = t.totalCapacity = s.bathWater * 0.0418;
  t.energy[0] = 18 * t.totalCapacity;
  t.temperature[0] = t.meanC = 38;
  function reload() {
    const water = s.bathWater; // the main tub lives in the separate liquid save
    const save = JSON.parse(JSON.stringify(s.bathServiceSave()));
    s.bathServiceRestore(save);
    s.bathWater = water;
  }
  function step(seconds) {
    for (let i = 0; i < Math.round(60 * seconds); i++) {
      time += 1000 / 60;
      s.bathGuestTick(1 / 60);
    }
  }
  function total() {
    return emitted + s.bathWaterCount() + s.bathLofts.cold.count + s.bathLofts.falls.count;
  }
  return {s, reload, step, total, emitted:() => emitted};
}

// New and returning keepers get one duck. A deliberate removal sticks.
{
  const {s,reload,step}=room();
  assert(s.bathFixture('duck').on);
  const saved=JSON.parse(JSON.stringify(s.bathHouseSave()));
  delete saved.gear.duck;
  saved.gear.bucket.on=false;
  s.bathHouseInit(saved);
  assert(s.bathFixture('duck').on && !s.bathFixture('bucket').on);
  s.bathDesk='toys';
  assert.match(s.bathDeskContent(),/Rubber ducky.*fit-duck.*Remove/);
  s.bathChangeGear('duck');reload();step(.1);
  assert(!s.bathFixture('duck').on && !s.bathPlay.duck);
  s.bathChangeGear('duck');reload();step(.1);
  assert(s.bathPlay.duck && s.bathFixture('duck').on);
  assert.equal(s.money,0);assert.equal(s.p3.shells,0);
}

// The cascade draws from both the queue and tank. Its gate can only debit
// water accepted by the particle solver, even through a blocked outlet.
{
  const {s, reload, step, total, emitted} = room();
  s.bathChangeGear('falls');
  assert(!s.bathFixture('falls').on, 'empty reserves cannot install a full pool');
  s.bathSiloQueue(0,250,36); s.bathSiloPut(0,0,1250,20);
  s.bathChangeGear('falls'); s.bathChangeGear('cold');
  const falls = s.bathLofts.falls, cold = s.bathLofts.cold;
  assert.equal(falls.count,1000); assert.equal(falls.temp,24);
  assert.equal(cold.count,500); assert.equal(s.bathWaterCount(),0);
  s.bathLoftMove('falls',1040);
  s.bathThermal.copperC = 70;
  const heat = () => falls.temp * falls.count * 0.0418 + s.bathThermal.copperC * s.BATH_COPPER_CAPACITY;
  const original = heat();
  step(1);
  assert(falls.temp > 24 && cold.temp < 20);
  assert(Math.abs(original - heat()) < 1e-7, 'heat gained in the cascade comes from the copper');
  s.limit = 0; s.bathLoftGate('falls'); step(2);
  assert(!falls.open && emitted() === 0 && falls.count === 1000, 'blocked outlet shuts without loss');
  s.limit = 3; s.bathLoftGate('falls'); step(1);
  assert(emitted() > 0 && emitted() <= 180);
  assert.equal(s.bathThermal.pendingInlets.reduce((n,v) => n + v.count,0),emitted());
  assert.equal(total(),1500);
  const before = [falls.count,falls.temp,cold.count,cold.temp];
  reload();
  const pool = s.bathLofts.falls, plunge = s.bathLofts.cold;
  assert.deepEqual([pool.count,pool.temp,plunge.count,plunge.temp],before);
  assert(pool.open && !plunge.open && s.bathFixture('falls').x === 1040);
  s.limit = Infinity; step(4);
  assert.equal(emitted(),1000); assert(!pool.count && !pool.open);
  s.bathChangeGear('cold');
  assert.equal(s.bathWaterCount(),500); assert.equal(total(),1500);
  s.bathLoftGate('falls');
  assert.equal(pool.count,500); assert.equal(pool.temp,plunge.temp);
  assert(!pool.open, 'first tap on an empty gate refills without pouring');
  s.bathChangeGear('falls'); reload();
  assert.equal(s.bathWaterCount(),500); assert.equal(total(),1500);
}

// Only warm water should advance a guest's visit. Placement and the
// submerged guest must survive a reload independently of the lower tub.
{
  const {s, reload, step} = room();
  s.bathSiloPut(0,0,2000,20);
  s.bathChangeGear('cold'); s.bathChangeGear('falls');
  s.bathThermal.copperC = s.bathLofts.falls.temp = 38;
  assert(s.bathGuestAccept(s.skySlimeFresh(0,0)));
  function place(key) {
    const g = s.bathGuests[0];
    Object.assign(g,{manual:true, st:'play', hop:null, loft:''});
    Object.assign(g.s,{x:s.bathFixture(key).x, y:s.bathLofts[key].y + 20, vx:0, vy:0});
    Object.assign(s.bathTool,{held:g, x:g.s.x, y:g.s.y});
    step(0.1); s.bathToolRelease(true); step(1);
    assert(g.loft === key && g.s.wet > 0.25);
  }
  place('cold');
  assert.equal(s.bathGuests[0].soak,0);
  s.bathWater = 0;
  place('falls');
  const progress = s.bathGuests[0].soak;
  assert(progress > 0);
  reload();
  const g = s.bathGuests[0];
  assert.equal(g.loft,'falls'); assert.equal(g.soak,progress);
  s.bathLoftGate('falls'); step(4);
  assert(!g.loft && !g.paid && Number.isFinite(g.s.y));
}

// Purchases consume one chosen currency. Switching or removing an owned
// treatment must remain free after the game has been saved.
{
  const {s, reload} = room();
  s.p3.shells = 2;
  s.bathChooseStone('quartz','shell');
  assert(!s.bathHouse.bought.quartz && s.p3.shells === 2);
  s.bathChooseStone('amethyst','shell');
  assert(s.bathMix().amethyst && s.p3.shells === 0);
  s.bathSiloPut(1,2,99,28); s.bathChooseStone('salt','ore');
  assert(!s.bathHouse.bought.salt && s.bathLiquidCount(2) === 99);
  s.bathSiloQueue(2,11,28); s.bathChooseStone('salt','ore');
  assert.equal(s.bathLiquidCount(2),10);
  assert(s.bathMix().density > 1 && !s.bathMix().amethyst);
  s.forgeGive('amber',2); s.bathChooseStone('amber','ore');
  assert.equal(s.forgeCount('amber'),1);
  assert(s.bathMix().viscosity > 1 && s.bathMix().density === 1);
  const shiny = {type:'gold', shiny:true};
  s.cargo.push(shiny); s.bathChooseStone('gold','ore');
  assert(!s.bathUpgrade('gold'));
  s.cargo.push('gold','copper');
  s.bathChooseStone('gold','ore'); s.bathChooseStone('copper','ore');
  assert.deepEqual(s.cargo,[shiny]);
  reload();
  assert(s.bathUpgrade('gold') && s.bathUpgrade('copper') && s.bathMix().viscosity > 1);
  s.bathChooseStone('gold','shell'); assert(!s.bathUpgrade('gold'));
  s.bathChooseStone('gold','ore'); assert(s.bathUpgrade('gold'));
  s.bathChooseStone('amber','ore'); assert.equal(s.bathMix().viscosity,1);
  s.bathChooseStone('salt','ore'); assert(s.bathMix().density > 1);
  s.bathChooseStone('amethyst','shell'); assert(s.bathMix().amethyst);
  assert.equal(s.forgeCount('amber'),1); assert.equal(s.bathLiquidCount(2),10);
  assert.equal(s.p3.shells,0); assert.deepEqual(s.cargo,[shiny]);
}

// Keep two guests together through a full soak, take them out to the
// surface, then call them back using the remembered friendship.
{
  const {s, reload, step} = room();
  s.bathHouse.hold = true;
  for (const x of [1150,1210]) {
    const body = s.skySlimeFresh(x,0);
    assert(s.bathGuestAccept(body));
    const g = s.bathGuests.at(-1);
    Object.assign(g,{st:'play', manual:true, hop:null});
    Object.assign(body,{x, y:s.bathWaterline() + 10, r:25, vx:0, vy:0});
  }
  const ids = Array.from(s.bathGuests,g => g.s.id);
  const rewards = () => [s.bathServed,s.money,s.p3.earned,s.p3.shells,s.p3.archive.length];
  step(23);
  const once = [2,2 * s.BATH_VISIT.pay,2,2,2];
  assert.deepEqual(rewards(),once);
  for (const g of s.bathGuests) {
    const m = s.bathMemory(g);
    assert(m.bond >= 30 && m.buddy === ids[1 - g.slot] && m.visits === 1);
    assert(g.revisit && !g.paid && g.s.bathed);
  }
  reload();
  assert(s.bathHouse.hold);
  s.bathLodgeLeave(); step(3);
  assert.equal(s.bathGuests.length,0);
  assert(ids.every(id => s.bathResident(id)));
  assert(s.bathRecall(ids[0],true));
  assert.deepEqual(Array.from(s.bathGuests,g => g.s.id),ids);
  assert.equal(s.jelloBodies.length,0); assert.equal(s.jelloCount,0);
  assert(!s.bathRecall(ids[0],true));
  step(5); reload();
  for (const g of s.bathGuests) {
    assert(g.revisit && g.s.bathed && g.s._bathMorph === 1);
    assert.equal(s.bathMemory(g).visits,2);
    assert.equal(g.person.memory,s.bathMemory(g));
  }
  step(22);
  s.bathLodgeLeave(); step(3);
  assert.equal(s.bathGuests.length,0); assert.equal(s.jelloBodies.length,2);
  assert(ids.every(id => s.bathResident(id)));
  assert.deepEqual(rewards(),once,'neither staying nor visiting again pays twice');
  // One free spot allows the requested friend but keeps their buddy outdoors.
  assert(s.bathGuestAccept(s.skySlimeFresh(0,0)));
  assert(s.bathRecall(ids[0],true));
  assert(!s.bathResident(ids[0]) && s.bathResident(ids[1]));
  assert(!s.bathRecall(ids[1],false));
  assert.equal(s.jelloCount,s.jelloTotalPoints());
}
console.log('PASS bathhouse pools, mineral purchases, bonded guests, recall and save/restore');

{
  const {s} = room();
  s.bathDesk='guests';
  s.siphon={passenger:null};
  s.bathHouse.ledger=[1,2];
  s.bathHouse.records={1:{visits:1},2:{visits:1,bond:32,buddy:1}};
  s.jelloBodies.push({surfaceSlime:{id:2,hue:197}});
  const book=s.bathDeskContent();
  assert(book.includes('Back in the sky · Pip'));
  assert(book.includes('Friends with Pip') && !book.includes('Returns with Pip'));
  assert(book.includes('data-lodge="call-2"') && !book.includes('data-lodge="call-1"'));
  s.bathHouse.records[2].bond=19;
  assert(s.bathDeskContent().includes('Met Pip'));
}

{
  const {s,step,reload}=room();
  const body=s.skySlimeFresh(0,0);
  assert(s.bathGuestAccept(body));
  const g=s.bathGuests[0],b=s.bathBell;
  Object.assign(body,{x:b.x-24,y:b.y+b.len,vx:195,vy:0});
  g.manual=true;g.st='play';
  s.bathBellContact(g,false);
  assert(b.w>0 && body.vx<195);
  assert.equal(s.bathMemory(g).rings,1);
  step(.2);
  assert(b.a>0);
  reload();
  assert.equal(s.bathHouse.records[body.id].rings,1);
  assert.equal(s.p3.shells,0);
}
console.log('PASS bell impact transfers momentum and survives a reload in the guest book');

{
  const {s,step}=room();
  s.bathSiloPut(0,0,2600,20);
  for(const k of ['cold','falls','current'])s.bathChangeGear(k);
  s.bathLoftMove('falls',1000);
  step(1);
  for(const scale of [.38,.52,.97]){
    s.worldScale=scale;
    for(const key of ['falls','cold']){
      const r=s.bathLofts[key],x=s.bathFixture(key).x;
      const sign={x:x+s.bathLoftBadgeOffset(r)/scale,y:r.y+r.depth+12/scale};
      assert.equal(s.bathLoftHit(sign),key,'the painted sign is a tap target');
      const valve={x:x+(key==='falls'?1:-1)*(r.width/2-6),y:r.y+r.depth-14};
      assert.equal(s.bathLoftHit(valve),key);
    }
    const tip=s.bathPlayTarget('board');
    assert.equal(s.bathLoftHit(tip),'','the cascade never steals a press on the striped tip');
    assert.equal(s.bathPlayDown(tip,null,true),'board');
  }
  for(const x of [1280,1370,1385,1445,1500]){
    s.bathLoftMove('cold',x);step(.05);
    const mount=s.bathFixture('bucket').x;
    assert(mount<=x-139 || mount>=x+112);
    assert(Math.abs(mount-s.bathBell.x)>60);
  }
  assert(s.bathWheelSpeed>3.5);
  s.bathHouse.reverse=true;step(1/60);
  assert(s.bathWheelSpeed>0,'the wheel coasts through a reversal');
  step(.4);assert(s.bathWheelSpeed < -3);
  s.bathWater=0;step(1);assert(Math.abs(s.bathWheelSpeed)<.01);
  assert.equal(s.bathWaterCount(),600);
}
{
  const {s,step}=room();
  s.bathSiloPut(0,0,1000,20);s.bathChangeGear('cold');
  const r=s.bathLofts.cold, x=s.bathFixture('cold').x;
  r.speed.fill(0);
  for(let i=0;i<2;i++){
    const body=s.skySlimeFresh(x,0);assert(s.bathGuestAccept(body));
    Object.assign(s.bathGuests[i],{manual:true,st:'play',hop:null,loft:'cold'});
    Object.assign(body,{x,y:r.y+15,r:25,vx:0,vy:30});
    if(!i){
      step(1/60);
      assert(r.speed[10]>0 && r.speed[6]<0 && r.speed[14]<0,'centred landings launch two waves');
    }
  }
  step(.5);
  const [a,b]=s.bathGuests.map(g=>g.s);
  assert(Math.hypot(a.x-b.x,a.y-b.y)>49,'the two bathers make room for each other');
  for(const p of [a,b])assert(Math.abs(x-p.x)+p.r<r.width*.5 && p.wet>.1);
}
console.log('PASS equipment picking, clear valves, pump inertia and two guests in one plunge');

{
  const {s,reload}=room();
  s.money=14;
  s.bathRestock('water');
  assert.equal(s.bathWaterCount(),0);assert.equal(s.money,14);
  s.money=100;
  s.bathSiloPut(0,2,400,12);s.bathSiloPut(2,0,1000,50);
  s.bathRestock('water');
  assert.equal(s.money,85);
  assert.equal(s.bathWaterCount(),6000);
  assert.equal(s.bathSiloTank(2).count,6000,'top up the existing water before assigning an empty tank');
  assert.equal(s.bathSiloTank(2).temp,25);
  assert.equal(s.bathLiquidCount(2),400);
  assert.equal(s.bathSiloTank(1).count,0);
  assert.equal(s.bathSilos.pending[0],0);
  s.bathSiloReset();s.bathSiloPut(0,2,300,12);
  s.bathRestock('water');
  assert.equal(s.bathSiloTank(1).count,5000,'use the first empty silo when no tank holds water');
  s.bathSiloReset();
  for(let i=0;i<3;i++)s.bathSiloPut(i,2,300,12);
  s.bathRestock('water');reload();
  assert.equal(s.bathSilos.pending[0],5000,'only overflow needs a queue');
  assert.equal(s.bathWaterCount(),5000);assert.equal(s.bathLiquidCount(2),900);
  assert.equal(s.bathSilos.pendingHeat[0],100000);
  s.bathSiloQueue(0,20000,20);
  const cash=s.money;s.bathRestock('water');s.bathRestock('no-such-item');
  assert.equal(s.money,cash);assert.equal(s.bathWaterCount(),25000);
}
{
  const {s}=room();
  s.money=37;s.forgeGive('coal',21);
  s.bathRestock('coal');
  assert.equal(s.forgeCount('coal'),23);
  assert.equal(s.bathDelivery('coal').price,12);
  s.bathRestock('coal');
  assert.equal(s.money,0);assert.equal(s.forgeCount('coal'),24);
  s.money=25;s.bathRestock('coal');
  assert.equal(s.money,25);assert.equal(s.forgeCount('coal'),24);
  assert.equal(s.bathDelivery('coal').quantity,0);
}
console.log('PASS stock purchases use real storage, mixed tanks, overflow and the final coal slot');

{
  const {s,step,reload}=room();
  assert(s.bathGuestAccept(s.skySlimeFresh(0,0)));
  step(8);
  const pip=s.bathGuests[0];
  assert(s.bathMemory(pip).dives && s.bathMemory(pip).skips,'visitors demonstrate their tricks');
  assert.equal(s.bathHouse.stars,0,'watching the arrival does not complete the mosaic');
  reload();
  assert.equal(s.bathHouse.stars,0,'passive history must stay separate on reload');
  step(.1);
  const guest=s.bathGuests[0], tip=s.bathPlayTarget('board');
  Object.assign(guest.s,{x:tip.x-30,y:tip.y-65,vx:0,vy:0,wet:0});
  s.bathTool.held=guest;
  s.bathToolRelease(false);
  step(4);
  assert.equal(s.bathHouse.stars,9,'a deliberate board drop can chain into a skip');
  s.bathFixture('jets').on=true;
  step(.1);
  const jets=s.bathPlay.jets;
  Object.assign(guest.s,{x:jets.x,y:s.bathWaterline(),wet:.65});
  jets.power=1;
  s.bathJetsLift(jets,guest,1/60,s.bathWaterline());
  assert.equal(s.bathHouse.stars,9,'idle bubbles cannot light the nozzle star');
  jets.power=4; jets.pulse=.5;
  s.bathJetsLift(jets,guest,1/60,s.bathWaterline());
  assert.equal(s.bathHouse.stars,13,'a burst counts even during the idle lift cooldown');
  reload();
  assert.equal(s.bathHouse.stars,13);
}

{
  const {s, reload} = room();
  // Guests with trick history predate the five stars on the tiles.
  s.bathHouseInit({ledger:[1,2], records:{1:{dives:3,skips:1},2:{cannonballs:1}}});
  assert.equal(s.bathStarsText(),'3 / 5');
  const pip = {s:{id:1}};
  s.bathPlayLearn(pip,'rings');
  s.bathPlayLearn(pip,'rings');
  assert.equal(s.bathStarsText(),'4 / 5');
  assert.equal(s.bathMemory(pip).rings,2);
  s.bathPlayLearn(pip,'bubbles');
  assert.equal(s.bathHouse.stars,31);
  // Retiring every original guest should not erase the house's artwork.
  for(let i=3;i<=125;i++)s.bathMemory({s:{id:i}});
  assert(!s.bathHouse.records[1]);
  reload();
  assert.equal(s.bathStarsText(),'5 / 5');
  assert.equal(s.money,0);
  assert.equal(s.p3.shells,0);
  s.bathHouseInit(null);
  assert.equal(s.bathHouse.stars,0);
  assert.equal(s.bathStarFlash,null);
}
{
  const {s} = room();
  const g={s:{id:1,wet:.8}, st:'soak', soak:3.5};
  assert.equal(s.bathGuestStatus(g),'15s left');
  s.bathTool.held=g;
  assert.equal(s.bathGuestStatus(g),'held');
  s.bathTool.held=null;
  s.bathThermal.meanC=29.99;
  assert.equal(s.bathGuestStatus(g),'too cold');
  s.bathThermal.meanC=48.01;
  assert.equal(s.bathGuestStatus(g),'too hot');
  s.bathThermal.meanC=40;
  s.bathWater=3999;
  assert.equal(s.bathGuestStatus(g),'too shallow');
  s.bathWater=4000;
  g.s.wet=.25;
  assert.equal(s.bathGuestStatus(g),'paused');
  g.revisit=true;
  assert.equal(s.bathGuestStatus(g),'visiting');
}
console.log('PASS trick history, one star per discovery, ledger turnover and live soak labels');
