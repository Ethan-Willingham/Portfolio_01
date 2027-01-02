// Banya toys against the live guest, storage and curved liner fragments.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const assert = require('node:assert/strict');
function room(fps = 60, litres = 70) {
  const impulses = [], emit = [], notes = [], saves = [];
  const s = { TILE:32, SKY_ROWS:4, worldScale:0.76, liquidCatalog:[{id:0}], hearthView:'bath', window:{}, ENABLE_BATH:true, ENABLE_JELLO:true,
    gameOver:false, gamePaused:false, gameWon:false, bathThermalTemperature:()=>38,
    hearthDevSupplies:()=>false, sfxPlay(){}, saveNow(k){saves.push(k);}, showMsg(){},
    liquidToolImpulse(...args){impulses.push(args);},
    liquidToolEmit(type,n,x,y,vx,vy){
      if(s.blocked)return 0;
      emit.push({type,n,x,y,vx,vy});return n;
    }
  };
  // This fixture exercises service after the lodge opens.
  s.bathsOpenForTrade = () => s.ENABLE_BATH;
  s.bathPreview = false;
  vm.createContext(s);
  for(const name of ['072-bath','074-bath-service','074-bath-motion','074-bath-tools','074-bath-skin',
    '074-bath-silos','074-bath-personality','075-bath-lodge','075-bath-play','348-sky-slimes']){
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/sluice',name+'.js'),'utf8'),s,{filename:name});
  }
  s.bathHouseInit(null);s.bathSiloReset();s.bathSiloPut(0,0,9500,20);
  s.bathMode = s.bathRoomReady = true;
  s.bathWater = litres * 100;
  s.bathSetNotice = n => notes.push(n);
  s.bathOperationsTick = s.bathLodgeTick = s.bathToolTick = () => {};
  const dt = 1/fps, b = s.bathToolBounds(), c = b.curve;
  function step(n = dt) {
    for(let k = 0;k<Math.round(n*fps);k++) {
      s.bathGuestTick(dt);
      for(const h of s.bathGuestColliders) assert(h.pts.every(Number.isFinite),'all liquid velocities are finite');
    }
  }
  function guest(x, y, id=1){
    const body = s.skySlimeFresh(x,y);
    Object.assign(body,{id,r:25,seed:0.44,spin:0,angle:0});
    const g={s:body,st:'play',manual:true,slot:s.bathGuests.length,t:0,soak:0};
    s.bathSkinInit(g);s.bathGuests.push(g);
    return g;
  }
  function tap(key){
    const p=s.bathPlayTarget(key);
    assert(s.bathPlayDown(p,15));assert(s.bathPlayUp(p,15));
  }
  step();
  return {s,b,c,step,guest,tap,impulses,emit,notes,saves};
}

for (const fps of [30,60,144]) {
  const {s,b,step,guest} = room(fps);
  assert(!s.bathPlayTarget('jets') && !s.bathPlayTarget('raft'));
  const tip=s.bathPlayTarget('board');
  assert(tip && s.bathPlayDown(tip,7));
  assert(!s.bathPlayMove(tip,8));
  s.bathPlayMove({x:tip.x,y:tip.y+25},7);step(0.3);
  assert(s.bathPlayTarget('board').y>tip.y+25,'board bends under the finger');
  assert(s.bathPlayUp(tip,7));step(0.18);
  assert(s.bathPlayTarget('board').y<tip.y,'spring stores then returns energy');
  step(1.8);
  const a=guest(545,b.floor-25),z=guest(630,b.floor-25,2);
  for(const g of [a,z]){g.st='wait';g.manual=false;}
  let maxQ=0;
  for(let frame=0;frame<fps*9;frame++){step();maxQ=Math.max(maxQ,s.bathPlay.board.q);}
  assert(s.bathMemory(a).dives===1 && maxQ>2,'the first diver loads the board');
  for(const g of [a,z])assert(g.soak>2 && g.s.wet>0.25,'warm guests still enter and soak');
  assert(s.bathGuestColliders.length===3,'two real guests plus the board');
}
console.log('PASS springboard rebound, automatic guest dives and warm service at 30, 60 and 144 Hz');

for (const fps of [30,60,144]) {
  const {s,c,step,impulses,emit}=room(fps,0);
  s.bathFixture('board').on=s.bathFixture('bucket').on=false;
  step();
  const duck=s.bathPlay.duck, floor=()=>c.y0+c.depthAt(duck.x);
  assert(!duck.wet && Math.abs(duck.y+9-floor())<0.1,'dry duck sits on the liner');
  const y=duck.y;
  s.bathWater=7000;
  const line=s.bathWaterline();
  s.liquidSampleBall=()=>({surface:line-6,bottom:Infinity,vx:-70});
  step(.6);
  assert(duck.wet && duck.y<y-15 && Math.abs(duck.y-line+6)<2,'floats on the local wave');
  assert(duck.x<duck.mount-5,'drifts with current');
  assert(!s.bathPlayDown(duck,8),'decoration cannot take the pointer');
  assert(!s.bathGuestColliders.length && !impulses.length && !emit.length);
  assert.equal(s.bathWater,7000);
  assert.equal(s.bathWaterCount(),9500);
  const held={...duck};
  s.gamePaused=true;step(.5);s.gamePaused=false;
  assert.deepEqual({...duck},held);
  s.liquidSampleBall=()=>({surface:line-22,bottom:line-18,vx:70});
  step(.2);
  assert(!duck.wet,'a thin band of spray does not support the duck');
  s.liquidSampleBall=()=>({surface:Infinity,bottom:Infinity,vx:0});
  step(.8);
  assert(!duck.wet && Math.abs(duck.y+9-floor())<0.5,'a dry patch has no buoyancy');
  s.bathWater=0;step(1);
  assert(!duck.wet && Math.abs(duck.y+9-floor())<0.1);
}
console.log('PASS cosmetic duck, local flow, dry liner, pause and no physical or supply effects');

{
  const {s,b,step,tap,emit,saves,notes} = room();
  assert.equal(s.bathWaterCount(),9500);
  const p=s.bathPlayTarget('bucket');
  assert(s.bathPlayDown(p,3));
  s.bathPlayMove({x:p.x-145,y:p.y},3);s.bathPlayUp({x:p.x-145,y:p.y},3);
  step(1);
  assert.equal(s.bathFixture('bucket').x,p.x-145);
  assert.equal(s.bathWaterCount(),9500,'moving the rail cannot spill');
  const t=s.bathPlayTarget('bucket'), pull={x:t.x+38,y:t.y+47};
  assert(s.bathPlayDown(pull,9));
  assert(s.bathPlayMove({x:pull.x,y:pull.y+31},9));
  s.bathPlayUp(pull,9);step(0.10);
  assert(!emit.length,'water waits for the lip to tip');
  step(1.5);
  assert.equal(emit.reduce((sum,e)=>sum+e.n,0),800);
  assert(emit.every(e=>!e.type && e.y>t.y && e.vy>0 && e.y<b.floor+20));
  assert.equal(s.bathWaterCount(),8700);assert(saves.includes('bath-bucket'));
  s.blocked=true;tap('bucket');step(1.6);
  assert.equal(s.bathWaterCount(),8700,'obstruction leaves supply intact');
  s.blocked=false;s.bathSiloReset();s.bathSiloPut(0,0,135,20);tap('bucket');step(1.7);
  assert.equal(s.bathWaterCount(),0);assert.equal(emit.reduce((sum,e)=>sum+e.n,0),935);
  tap('bucket');assert(notes.length,'empty bucket tells the player where to get water');
}
console.log('PASS sliding pail, pull rope and conservation through partial, blocked and dry pours');

{
  const {s,step,guest,impulses,tap}=room();
  s.bathFixture('jets').on=true;step();
  const p=s.bathPlayTarget('jets');
  assert(s.bathPlayDown(p,4));assert(s.bathPlayUp({x:p.x+64,y:p.y},4));step();
  assert.equal(s.bathFixture('jets').x,p.x+64);tap('jets');
  const g=guest(p.x+64,s.bathWaterline()+4,5),y=g.s.y;
  step(0.2);
  assert(g.s.y<y-6 && g.s.vy<0,'air lifts a swimmer');
  assert(s.bathMemory(g).bubbles>0 && g.person.gas>0,'a guest learns the bubbles');
  assert(impulses.some(a=>a[4]<-100));assert(s.bathPlay.jets.foam.length);
  assert.equal(s.bathWaterCount(),9500,'air has no water cost');
  assert(!s.bathPlayDown({x:g.s.x,y:g.s.y},15),'a guest under the finger always wins');
  g.manual=false;s.bathWater=0;
  const n=impulses.length;step(1);
  assert(!s.bathPlay.jets.foam.length && impulses.length===n,'exposed jets turn off');
}
console.log('PASS movable jets lift actual guests, push liquid, and cut out when dry');

{
  const {s,c,step,guest,impulses} = room(60,225);
  s.bathFixture('raft').on=true;s.bathFixture('raft').x=1184;step(1);
  const t=s.bathPlay.raft;
  assert(Math.abs(t.y-s.bathWaterline())<5);
  const start=t.y;
  s.liquidSampleBall=x=>({surface:s.bathWaterline()+(x<1184?-12:7),vx:46,vy:-5});
  step(0.4);delete s.liquidSampleBall;
  assert(t.x>1185 && t.a>0.055,'wave and current push separate pontoons');
  const w=t.w; s.bathPlayPaddle(t.x-45,t.y,0,450,0.05);assert(t.w<w-3);
  step(1);
  const q=s.bathPlayTarget('raft');assert(s.bathPlayDown(q,16));
  s.bathPlayMove({x:q.x,y:q.y-94},16);step(0.36);
  assert(t.y<start-62);s.bathPlayUp({x:q.x,y:q.y-94},16);step(1.6);
  assert(impulses.some(i=>i[4]<-30),'re-entry raises a wake');
  const g=guest(t.x+38,t.y-33,2);g.s.vy=325;
  const before=t.w;step();
  assert(t.w>before+0.5 && g.s.vy<325,'off-centre mass tips the raft');
  assert(t.y<=c.y0+c.depthAt(t.x));
  s.bathPlayReset();assert(!s.bathPlay.pick && !s.bathPlay.raft);
}
console.log('PASS raft buoyancy, wave response, paddle torque, re-entry and guest contact');

{
  const {s,guest}=room();
  const p=s.bathPlayTarget('board'),g=guest(p.x-19,p.y-20);
  g.loft='falls';g.s.vy=138;
  for(let k=0;k<40;k++) {
    s.bathGuestColliders.length=0;
    s.bathPlayTick(1/60);
  }
  assert.equal(g.s.vy,138);
  assert.equal(s.bathPlay.board.q,0);
  assert.equal(s.bathSoftSupport(g.s),null);
  assert.equal(s.bathMemory(g).dives,0);
}
{
  const {s,step}=room();
  s.bathFixture('raft').on=true;s.bathFixture('raft').x=1184;
  s.bathFixture('jets').on=true;step(0.5);
  const t=s.bathPlay.raft;
  let roll=0;
  for(let i=0;i<110;i++){
    if(i<6)s.bathPlayPaddle(t.x-52,t.y,0,-1000,1/60);
    step();roll=Math.max(roll,Math.abs(t.a));
  }
  assert(roll>Math.PI/2,'an upward stroke can overturn the raft');
  assert(s.bathPlayDown(s.bathPlayTarget('bucket'),12));
  s.bathPlayCancel();
  assert(!s.bathPlayUp(s.bathPlayTarget('bucket'),12));
  assert.equal(s.bathWaterCount(),9500);
}
console.log('PASS upper pool isolation, capsize in 70 L and pointer cancellation');

{
  const {s,step,impulses,tap} = room();
  s.bathFixture('jets').on = s.bathFixture('raft').on = true;
  s.liquidSampleBall = () => ({surface:Infinity,bottom:Infinity,vx:0,vy:0});
  step(.5);tap('jets');step(.3);
  assert.equal(s.bathPlay.jets.power,0,'a dry nozzle stays idle while waves gather elsewhere');
  assert.equal(s.bathPlay.jets.foam.length,0);
  assert(!impulses.length && s.bathPlay.raft.probes.every(p=>p.surface===Infinity));
  s.liquidSampleBall = () => ({surface:s.bathWaterline(),bottom:Infinity,vx:0,vy:0});
  step(.15);
  assert(s.bathPlay.jets.power>0 && s.bathPlay.jets.foam.length);
  assert(s.bathPlay.raft.probes.every(p=>Number.isFinite(p.surface)));
}
{
  const {s,step,emit}=room();
  s.worldScale=.48;
  const b=s.bathPlay.bucket, ring={x:b.x+38,y:b.y+47};
  assert(s.bathPlayDown(ring,22));
  assert(s.bathPlayUp({x:ring.x+14,y:ring.y+30},22));
  step(1.5);
  assert.equal(emit.reduce((sum,e)=>sum+e.n,0),800,'a diagonal pull on the ring trips the latch');
  assert.equal(s.bathFixture('bucket').x,1410);
}
console.log('PASS wave troughs cut off buoyancy and jets, diagonal pull tips the bucket');
