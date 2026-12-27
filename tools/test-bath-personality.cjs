// Headless guest mechanics with a fixed-temperature bath. This deliberately
// uses the volume waterline so it covers guests while the player is mining.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

const files = ['072-bath', '074-bath-service', '074-bath-skin', '074-bath-motion',
  '074-bath-tools', '074-bath-personality', '075-bath-lodge', '075-bath-play', '348-sky-slimes'];
const sources = files.map(name => new vm.Script(fs.readFileSync(path.resolve(__dirname,
  '../js/sluice/' + name + '.js'), 'utf8'), { filename:name }));
function room(water = 7000, blend = '') {
  const s = { window:{}, TILE:32, SKY_ROWS:4, ENABLE_BATH:true, ENABLE_JELLO:true,
    gameOver:false, gameWon:false, gamePaused:false, bathThermalTemperature:()=>38,
    money:0, shells:0, p3GrantShell(n) { s.shells+=n; },
    showMsg(){}, saveNow(){}, sfxPlay(){}, liquidToolImpulse(){},
    inventory:water, liquidExtractRect(x,y,x1,y1,type,count) {
      const n=Math.min(count,s.inventory); s.inventory-=n; return n;
    }, addLiquidParticle() { return s.inventory++; }, mineralLiquidPark(){ s.inventory++; } };
  vm.createContext(s);
  for (const source of sources) source.runInContext(s);
  s.bathOperationsTick = s.bathLodgeTick = s.bathToolTick = s.bathToolCollider = () => {};
  s.bathSplashWater = (_, n) => { s.inventory -= n; s.bathWater -= n; };
  s.bathReleaseGuest = () => true;
  s.bathWater = water; s.bathMode = true; s.bathHouseInit(null);
  s.bathHouse.blend = blend;
  const b = s.bathToolBounds();
  function guest(id,x=1184,y=s.bathWaterline(),r=25) {
    const body=s.skySlimeFresh(x,y);
    Object.assign(body,{id,r,seed:0.49,spin:0,angle:0});
    const g={s:body,slot:s.bathGuests.length,st:'play',manual:true,t:0,soak:0,paid:false};
    s.bathSkinInit(g); s.bathGuests.push(g); s.bathPersonState(g);
    return g;
  }
  return {s,guest,b};
}
{
  const {s,guest}=room(), pip=guest(1), mochi=guest(2);
  assert.equal(s.bathTrait(pip),s.bathTrait({s:{id:7}}));
  assert.equal(new Set([1,2,3,4,5,6].map(id=>s.bathTrait({s:{id}}))).size,6);
  assert(pip.s._bathMass < mochi.s._bathMass);
  Object.assign(pip.s,{y:s.bathWaterline()-19,vx:245,vy:95});
  s.bathToolGuestTick(pip,1/60);
  assert(pip.s.vy<0 && s.bathMemory(pip).skips===1,'Pip skips on an oblique impact');
  s.bathSoftSupport=()=>({x0:1100,x1:1196,y:mochi.s.y+25});
  for(let i=0;i<40;i++)s.bathPersonTick(1/60);
  const shape=s.bathGuestContour(mochi.s,true);
  assert(shape.some(pt=>pt.y>mochi.s.y+25 && pt.x>1196),'Mochi droops off a supported edge');
}
{
  const {s,guest,b}=room(), g=guest(1,s.bathGuestQueueX(0),b.floor-25,25);
  g.st='wait'; g.manual=false;
  for(let i=0;i<420;i++)s.bathGuestTick(1/60);
  assert.equal(s.bathMemory(g).dives,1);
  assert.equal(s.bathMemory(g).skips,2,'a solo springboard launch produces two skips');
  assert(g.soak>0 && g.st==='soak');
  // Simulate a short trough in the particle field. Status stays stable
  // through the wave, but a dry guest does not earn any payment.
  const before=g.soak;
  s.liquidSampleBall=()=>({surface:g.s.y+17,bottom:Infinity,vx:0,vy:0});
  for(let i=0;i<8;i++){s.bathToolGuestTick(g,1/60);s.bathGuestSoakTick(g,1/60);}
  assert(g.s.wet<0.25 && g.st==='soak');
  assert.equal(g.soak,before);
  s.liquidSampleBall=()=>({surface:Infinity,bottom:Infinity,vx:0,vy:0});
  s.bathToolGuestTick(g,1/60);
  assert.equal(g.st,'play');
}
{
  const {s,guest}=room(), g=guest(2,1120), other=guest(5,1180);
  Object.assign(g.s,{y:s.bathWaterline()-19,vy:338}); other.s.wet=0.7;
  s.bathToolGuestTick(g,1/60);
  assert(other.s.vy < -150 && other.s.vx > 0 && g.s.vy < 330);
  assert.equal(s.bathMemory(g).cannonballs,1);
  s.bathLocalTemp=x=>x<1180?50:40;
  other.s.vx=0; s.bathPersonTick(1/60);
  assert(other.s.vx>0,'Orbit seeks its preferred temperature');
}
{
  const {s,guest}=room(), g=guest(3);
  s.bathGuestHit(g.s,0,-1,370);
  assert(g.skin.some(p=>p.peel===1) && g.skin.some(p=>p.peel===0) && s.bathSkinFlakes.length);
  assert(g.soak===0,'cracking a shell is not payment');
}
{
  const {s,guest}=room(9500), g=guest(4);
  Object.assign(g.s,{wet:0.7}); g.soak=9;
  for(let i=0;i<330;i++)s.bathPersonTick(1/60);
  assert(g.s.r>43 && g.person.dose===400,'Fig swells and absorbs a measured reserve');
  assert.equal(s.inventory+g.person.dose,9500);
  const copy=JSON.parse(JSON.stringify(s.bathPersonSave(g)));
  const reloaded=room(s.inventory), restored=reloaded.guest(4);
  reloaded.s.bathPersonRestore(restored,copy);
  assert.equal(restored.s.r,g.s.r);
  reloaded.s.bathPersonLeave(restored); reloaded.s.bathPersonLeave(restored);
  assert.equal(restored.s.r,25);
  assert.equal(reloaded.s.inventory,9500,'the reserve is returned exactly once');
}
{
  const {s,guest}=room(), g=guest(5);
  g.s.wet=0.6;
  s.bathJetLift(g,4,0.5);
  s.bathPersonTick(1/60);
  assert(g.s.vy < -180 && s.bathMotes.some(m=>m.type==='bubble'),'Orbit ejects trapped gas');
}
{
  const {s,guest}=room(), g=guest(6,1120), other=guest(2,1171);
  s.bathPersonTick(1/60);
  other.s.x+=92;
  s.bathPersonTick(1/60);
  assert(g.s.vx>0 && other.s.vx<0 && g.person.sticky>0,'tension pulls on both guests');
  assert(Math.abs(g.s.vx*g.s._bathMass+other.s.vx*other.s._bathMass)<1e-5);
  other.s.x+=155;
  s.bathPersonTick(1/60);
  assert.equal(g.person.sticky,0,'overstretched strand snaps');
}
{
  const {s,guest}=room(), g=guest(2), buddy=guest(6,1270);
  g.s.wet=buddy.s.wet=0.56;
  assert(!s.bathBrushStroke(0,0,300,0,1/60));
  assert(g.skin.every(p=>p.wet===0),'the brush is local');
  for(let i=0;i<180;i++){
    s.bathBrushStroke(g.s.x+15*Math.sin(i*0.28),g.s.y-12,240*Math.cos(i*0.28),0,1/60);
    s.bathPersonTick(1/60);
  }
  assert(s.bathBristles.some(b=>Math.abs(b.x)>2));
  assert(g.skin.some(p=>p.peel===1) && g.skin.some(p=>p.peel===0),'scrubbing removes touched patches');
  assert(g.person.flex.some(x=>x<-0.02));
  assert(s.bathMotes.length>0 && s.bathMotes.length<=150);
  assert.equal(s.bathMemory(g).buddy,buddy.s.id);
  assert(s.bathMemory(g).bond>0 && s.bathMemory(g).brushTrust>0);
  const saved=JSON.parse(JSON.stringify(s.bathHouse));
  const next=room();
  next.s.bathHouseInit(saved);
  const returning=next.guest(2);returning.revisit=true;
  assert.equal(next.s.bathMemory(returning).brushTrust,s.bathMemory(g).brushTrust);
  assert.equal(next.s.bathMemory(returning).buddy,buddy.s.id);
  next.s.bathGuestTick(1/60);
  assert.equal(next.s.money,0);
}
{
  const {s,guest}=room(), g=guest(2);
  g.s.wet=0.56;
  let wakes=0;
  s.liquidToolImpulse=(x,y,r,vx,vy)=>{if(r===27 && Math.abs(vx)>0)wakes++;};
  for(let i=0;i<60*18 && g.soak<18;i++){
    s.bathBrushStroke(g.s.x+14*Math.sin(i*0.27),g.s.y+14,260*Math.cos(i*0.27),0,1/60);
    s.bathPersonTick(1/60);s.bathGuestSoakTick(g,1/60);
  }
  assert(wakes>0,'the brush stirs the water');
  assert(g.paid && g.s._bathMorph>=0.999,'no stall at full progress after underside scrubbing');
}
function drift(blend) {
  const {s,guest}=room(45000,blend), g=guest(6);
  g.s.vx=155; g.s.vy=30;
  s.bathToolGuestTick(g,1/30);
  return g.s;
}
assert(drift('amber').vx < drift('').vx,'amber resists horizontal movement');
assert(drift('salt').vy < drift('').vy,'salt increases lift');

for (const [fps,water,blend] of [[30,4000,''],[60,7000,''],[144,9500,'salt'],[30,45000,'amber']]) {
  for (let first=1;first<=5;first+=2) {
    const {s,guest,b}=room(water,blend);
    const visitors=[guest(first,s.bathGuestQueueX(0),b.floor-27,27),
      guest(first+1,s.bathGuestQueueX(1),b.floor-22,22)];
    for(const g of visitors){ g.st='wait'; g.manual=false; }
    // Complete the full physical entry, soak and payment, then depart.
    for(let i=0;i<fps*34 && s.bathGuests.length;i++)s.bathGuestTick(1/fps);
    const report=JSON.stringify({fps,water,first,guests:visitors.map(g=>({
      id:g.s.id,x:g.s.x,y:g.s.y,st:g.st,wet:g.s.wet,soak:g.soak,morph:g.s._bathMorph}))});
    assert.equal(s.bathServed,2,report);
    assert.equal(s.shells,2,report); assert.equal(s.money,150,report);
    assert.equal(s.bathGuests.length,0,report);
    if(first===1) assert(s.bathMemory(visitors[0]).dives>=1,'Pip tries the springboard');
  }
  console.log('PASS automatic visits at',fps,'FPS,',water/100,'L',blend);
}
console.log('PASS six personalities, flexible brush, skin, memory, mass, adhesion and mineral responses');
