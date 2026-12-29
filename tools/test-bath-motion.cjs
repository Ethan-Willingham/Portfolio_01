// Deterministic bath motion and water contact, independent of the rendering loop.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path');
function room() {
  const events = [], s = { window:{}, TILE:32, SKY_ROWS:4, ENABLE_BATH:true, ENABLE_JELLO:true,
    gameOver:false, gameWon:false, gamePaused:false, bathThermalTemperature:()=>40,
    showMsg(){}, saveNow(){}, sfxPlay(){}, liquidToolImpulse(...args){events.push(args);} };
  // This fixture exercises service after the lodge opens.
  s.bathsOpenForTrade = () => s.ENABLE_BATH;
  vm.createContext(s);
  for (const file of ['072-bath', '074-bath-service', '074-bath-motion',
    '074-bath-skin', '074-bath-tools', '348-sky-slimes']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'../js/sluice',file+'.js'),'utf8'),s,{filename:file});
  }
  s.bathOperationsTick = s.bathToolTick = s.bathToolCollider = () => {};
  const b = s.bathToolBounds();
  function guest(x, y, r = 25) {
    const body = s.skySlimeFresh(x, y);
    Object.assign(body, {r, spin:0, seed:0.47, angle:0});
    const g = {s:body, st:'play', manual:true, slot:s.bathGuests.length, t:0, soak:0};
    s.bathSkinInit(g);
    s.bathGuests.push(g);
    return g;
  }
  return {s, b, guest, events};
}
for (const fps of [30, 60, 144]) {
  for (const water of [4000, 9500, 45000]) {
    const {s,b,guest}=room();
    s.bathWater=water;
    for (const r of [27,22]) {
      const g=guest(s.bathGuestQueueX(s.bathGuests.length), b.floor-r, r);
      g.manual=false; g.st='wait';
    }
    let airborne=false;
    for(let i=0;i<fps*6;i++) {
      s.bathGuestTick(1/fps);
      airborne ||= s.bathGuests.some(g=>g.manual && g.s.vy < -50 && g.s.x>b.curve.x0);
    }
    assert(airborne,'automatic jumps use upward launch velocity');
    for (const g of s.bathGuests) {
      assert(g.s.wet>0.25 && g.soak>1,JSON.stringify({fps,water,slot:g.slot,wet:g.s.wet,soak:g.soak,x:g.s.x,y:g.s.y}));
      assert(Number.isFinite(g.s.spin+g.s.x+g.s.y));
    }
  }
  {
    const {s,b,guest,events} = room(), c=b.curve;
    s.bathWater=9500; s.bathMode=true;
    const g=guest(1150,b.floor-80);
    Object.assign(s.bathTool,{mode:'hand',held:g,x:1150,y:g.s.y});
    for(let i=0;i<Math.ceil(fps/5);i++) {
      s.bathTool.x+=190/fps;
      s.bathToolGuestTick(g,1/fps);
    }
    assert(Math.abs(g.s.y-s.bathTool.y)<1,'direct grab anchors the centre');
    assert(g.s.vx>140,'the moving hand imparts momentum');
    s.bathToolRelease(false);
    const x=g.s.x; s.bathToolGuestTick(g,1/fps);
    assert(g.s.x>x && g.s.vx>130,'release keeps momentum');
    // Repeated distinct entries produce bounded wakes, never an ongoing jet.
    for(let n=1;n<=2;n++) {
      Object.assign(g.s, {x:1150, y:c.y0-60, vx:0, vy:100});
      for(let i=0;i<fps*2;i++) s.bathToolGuestTick(g,1/fps);
      assert.equal(events.length,2*n);
      assert(events.at(-2)[3]<0 && events.at(-1)[3]>0 && events.at(-1)[4]<0);
    }
    assert.equal(s.bathWater,9500);
  }
}
{
  const {s,b,guest}=room();
  const a=guest(900,b.floor-60,22), z=guest(945,b.floor-60,27);
  a.s.vx=260;
  const momentum = () => a.s.r**2*a.s.vx+z.s.r**2*z.s.vx;
  const initial=momentum();
  s.bathGuestPair(a,z);
  assert(Math.abs(momentum()-initial)<1e-7);
  assert(z.s.vx>160 && a.s.vx<z.s.vx && z.s.x-a.s.x>=49);
  a.s.x=z.s.x; s.bathGuestPair(a,z);
  assert(z.s.x-a.s.x>=49,'coincident restores separate');
  a.s._impactT=0; a.s.x=600; a.s.y=b.floor-23; a.s.vx=0; a.s.vy=300;
  s.bathToolGuestTick(a,1/60);
  assert(a.s.y<=b.floor-a.s.r && a.s.vy<0,'floor bounce');
  s.skySlimeExpression(a.s,1/60);
  const shape=s.bathGuestShape(a.s);
  assert(shape.yy<1 && Math.abs(shape.xx*shape.yy-shape.xy**2-1)<1e-7,'area-preserving squash');
}
console.log('PASS physical launches, shallow and deep buoyancy, direct throws, repeated wakes, guest momentum and elastic contacts');
