// Small viewport, tool controls, and release physics in the game's bath fixture.
const fs = require('node:fs'), assert = require('node:assert/strict');
const source = fs.readFileSync('tools/test-bathhouse.cjs','utf8');
const fixture = Function('require',source.slice(0,source.indexOf('function loadBoiler(s)'))+'\nreturn fixture;')(require);

function room(width, height) {
  const {s} = fixture();
  Object.assign(s.canvas,{width,height});
  s.bathMode = s.bathRoomReady = true;
  s.bathCamPin();
  return s;
}

for(const [width,height] of [[568,218],[568,320],[667,360],[800,375],[1024,768],[1366,768],[1920,1080]]){
  const s=room(width,height);
  const rect=s.hearthRoomLayout();
  const landing=(s.bathToolBounds().floor-s.cam.y)*s.worldScale;
  assert(rect.fill.y>=landing, 'the landing must stay clear at '+width+'x'+height);
  const F=s.BATH_FLOORS[0], curve=s.bathTubCurve(F,F.tubs[0]), boiler=rect.box.bowl;
  assert(boiler.x+boiler.w < (curve.x0-s.cam.x)*s.worldScale, 'boiler beside the basin');
  assert(boiler.y>landing && boiler.y+boiler.h<rect.controls.y, 'fire clears landing and controls');
  assert(rect.station.y + 44*s.worldScale < rect.controls.y, 'return flue clears tool rail');
  const check=buttons=>{
    for(const [i,b] of buttons.entries()){
      assert(b.w>=44&&b.h>=44);
      assert(b.y+b.h<=height-(height<500?52:74));
      for(const other of buttons.slice(i+1))
        assert(b.x+b.w<=other.x||other.x+other.w<=b.x||b.y+b.h<=other.y||other.y+other.h<=b.y);
    }
  };
  check([rect.fill,rect.bin,rect.action,rect.pump,rect.tools[4]]);
  s.hearthRoomAction('tools');
  const kit=s.hearthRoomLayout();
  check([...kit.tools,kit.water,kit.ash,kit.pump]);
}
console.log('PASS landing and independent 44px or larger control targets');

{
  const s=room(780,360), use=key=>s.hearthRoomAction(key);
  use('tools'); use('tool-spray');
  assert(s.bathTool.shower && s.bathTool.mode==='hose');
  use('hose');
  assert(!s.bathTool.shower && s.bathTool.mode==='hose');
  use('hose'); assert(!s.bathTool.mode);
  use('liquids');s.bathSiloReset();
  s.bathSiloPut(0,0,17500,20);
  use('silo-take');
  assert.equal(s.siphon.tank[0],16000);
  assert.equal(s.bathLiquidCount(0),17500);
  use('silo-take'); assert.match(s.bathNotice,/full/);
  use('silo-store');assert.equal(s.bathSiloTank(0).count,17500);
  use('silo-1');assert.match(s.bathNotice,/Empty/);
  use('liquid:2');assert(s.hearthHand.silos && s.bathSilos.selected===0);
  use('liquid:0');assert(!s.hearthHand.silos && s.bathTool.mode==='hose');
  use('tools');assert(!s.bathTool.mode&&!s.hearthHand.tools);
}
console.log('PASS switching spray, jet, tanks, rig capacity and back');

{
  const s=room(568,218),use=key=>s.hearthRoomAction(key);
  s.bathSiloRestore({version:1,tanks:[{type:3,count:500,temp:40},{type:4,count:1000,temp:30}]});
  s.siphon.tank=[100,0,500,100,200,0];use('liquids');use('silo-store');
  assert.match(s.bathNotice,/6 L stored.*Nectar and Lumen stayed in the rig.*iron lining/);
  assert.deepEqual(s.siphon.tank,[0,0,0,100,200,0]);
  use('reclaim:4');assert.equal(s.siphon.tank[4],1200);assert.equal(s.bathSiloRecovered(4),0);
  use('reclaim:3');assert.equal(s.siphon.tank[3],600);assert.equal(s.bathSiloRecovered(3),0);
  use('silo-store');assert.match(s.bathNotice,/cast basin/);
  use('liquid:4');assert(!s.hearthHand.silos && s.bathTool.mode==='hose' && s.bathSilos.selected===4);
}
console.log('PASS cast basin guidance, mixed unload, recovered stock and hose selection');

for(const fps of [30,60,144]){
  const s=room(568,320),dt=1/fps, b=s.bathToolBounds(), t=s.bathTool;
  assert(s.bathGuestAccept(s.skySlimeFresh(0,0)));
  const g=s.bathGuests[0],p=g.s;
  Object.assign(g,{st:'wait',hop:null});
  p.x=s.bathGuestQueueX(0); p.y=b.floor-p.r;
  s.bathToolSelect('claw');
  const destination=(b.curve.x0+b.curve.x1)/2;
  // Finger is already up when the carriage reaches the landing.
  t.pick=g;t.grab=true;t.grabT=2.4;
  t.carry={x:destination,y:b.floor-105};
  let held=false;
  for(let i=0;i<fps*5;i++){
    s.bathToolTick(dt);
    if(t.held)held=true;
    if(held&&!t.held)break;
    if(g.manual)s.bathToolGuestTick(g,dt);
  }
  assert(held && !t.held && !t.place);
  assert(Math.abs(p.x-destination)<40);
  assert(Math.abs(p.vx)<50,'claw must brake before opening');
}
console.log('PASS early swipe and braking before claw release at 30, 60 and 144 FPS');
