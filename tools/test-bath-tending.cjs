// Deterministic input, impulse, combustion and thermal checks on the game fragments.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const source = fs.readFileSync('tools/test-bathhouse.cjs', 'utf8');
const fixture = Function('require', source.slice(0, source.indexOf('function loadBoiler(s)')) + '\nreturn fixture;')(require);
function setup(width = 1000, height = 750) {
  const {s} = fixture();
  for (const file of ['078-hearth-casing', '078-hearth-tending']) {
    vm.runInContext(fs.readFileSync('js/sluice/'+file+'.js', 'utf8'), s);
  }
  s.canvas.width = width; s.canvas.height = height;
  s.bathMode = s.bathRoomReady = true; s.bathCamPin();
  const L = s.hearthRoomLayout(), bed = s.hearthBeds.boiler;
  const point = (x,y) => ({x:L.box.x + x * L.box.w / s.HEARTH_WIDTH,
    y:L.box.y + (y - s.HEARTH_TOP) * L.box.h / s.HEARTH_HEIGHT});
  const tick = frames => {
    for (let i=0;i<frames;i++) {
      s.hearthTendTick(1/60);
      s.hearthStepBed(bed); s.hearthStepBed(bed);
    }
  };
  return {s,L,bed,point,tick};
}
const close = (a,b,eps=1e-6) => assert(Math.abs(a-b)<eps, a+' vs '+b);

for (const size of [[568,218],[568,320],[844,390],[1280,900],[1920,1080],[375,820]]) {
  const {s,L,bed,tick} = setup(...size);
  const {door:d,bellows:r} = s.hearthTendLayout(L);
  assert(r.x >= 0 && r.y + r.h < L.controls.y && r.w >= 44 && r.h >= 44, 'clear of controls');
  const drum = L.box.drum;
  assert(drum.x >= 0 && drum.y + drum.sy*208 < L.controls.y, 'drum clears controls');
  const bowl = L.box.bowl;
  assert(d.y > bowl.y+bowl.h && d.x > bowl.x && d.x < bowl.x+bowl.w,'intake below coals');
  for(const a of [r,d.hit,L.scuttle,L.striker]){
    assert(a.w>=44 && a.h>=44 && a.x>=0 && a.x+a.w<=L.w && a.y+a.h<L.controls.y,'control fits');
    for(const b of [r,d.hit,L.scuttle,L.striker]){
      if(a!==b)assert(a.x+a.w<=b.x+.01||b.x+b.w<=a.x+.01||a.y+a.h<=b.y+.01||b.y+b.h<=a.y+.01,'separate targets');
    }
  }
  assert.equal(s.hearthTendAt({x:d.x,y:bowl.y+bowl.h-2}),'','coals stay reachable');
  assert.equal(s.hearthTendAt({x:bowl.x+bowl.w*.15,y:bowl.y+bowl.h*.88}),'','bellows leave the left side of the fire clear');
  assert.equal(s.hearthTendAt(d), 'door');
  assert.equal(s.hearthTendAt({x:d.hit.x+d.hit.w-1,y:d.hit.y+d.hit.h-1}), 'door', 'touch target');
  assert.equal(s.hearthTendAt({x:d.x+15*drum.sx,y:d.y}), 'door', 'vent handle');
  assert(s.hearthTendDown(d, 17, ''));
  assert(!s.hearthTendMove({x:1,y:1}, 18));
  assert(!s.hearthTendUp(d, 18));
  assert(s.hearthTendBusy());
  const down = {x:d.x, y:d.y+d.span};
  s.hearthTendMove(down, 17);
  tick(3);
  assert(s.hearthTending().angle > 0 && s.hearthTending().angle < 1.48, 'cast wheel follows the hand');
  s.hearthTendUp(down, 17); tick(75);
  assert(s.hearthTending().angle < .05);
  assert(s.hearthFireDamper > 0 && s.hearthFireDamper < .6);
  const closed = s.hearthTendLayout(L).door;
  assert(s.hearthTendDown(closed, 19, ''));
  assert(s.hearthTendUp(closed, 19)); tick(60);
  assert(s.hearthFireDamper > .98, 'tap to latch open');
  if (drum.sy>.48) {
    const rim=a=>({x:d.x+19*drum.sx*Math.cos(a),y:d.y+19*drum.sy*Math.sin(a)});
    assert(s.hearthTendDown(rim(-Math.PI/6),25,''));
    assert(s.hearthTendUp(rim(0),25)); tick(75);
    close(s.hearthDraftFraction(s.hearthTending().angle),.5,.015);
    close(s.hearthFireDamper,.74,.015);
  }
  const p = {x:r.x+r.w*.5, y:r.y+r.h*.5};
  assert.equal(s.hearthTendAt(p), 'bellows');
  assert(s.hearthTendDown(p, 20, ''));
  s.hearthTendUp(p,20); close(bed.air,.48); tick(40);
  assert(s.hearthTendSqueeze() < .01);
  bed.air = 0;
  const travel = Math.max(16, 27*drum.sy);
  const up = {x:p.x,y:p.y+travel*.3}, pressed = {x:p.x,y:p.y+travel};
  assert.equal(s.hearthTendAt({x:drum.x+21*drum.sx, y:drum.y+132*drum.sy}), 'bellows');
  assert(s.hearthTendDown(p, 21, 'bellows'));
  s.hearthTendMove(up, 21); const small = bed.air;
  close(s.hearthTendSqueeze(), .3); close(small, .3*.82);
  s.hearthTendMove(pressed, 21); close(bed.air,.82);
  const pressure = bed.pressure;
  s.hearthTendMove(pressed, 21); close(bed.air,.82); close(bed.pressure,pressure);
  s.hearthTendMove(p, 21); close(bed.air,.82); close(bed.pressure,pressure);
  s.hearthTendMove(up, 21); close(bed.air,1);
  assert(bed.pressure > pressure, 'a fresh compression builds pressure');
  assert(s.hearthTendCancel()); assert(!s.hearthTendUp(pressed, 21));
  assert(!s.hearthTendBusy());
  console.log('PASS rotary vent, targeting, air, tap and repeated bellows strokes at '+size.join('x'));
}
{
  const {s,bed,tick} = setup();
  const coal=s.hearthAddChunk('boiler',404,164);
  for(let i=0;i<8;i++){
    s.hearthRoomKey({key:'b',repeat:false});
    close(s.hearthTendSqueeze(),.86);
    const pressure=bed.pressure;
    s.hearthRoomKey({key:'b',repeat:true});
    close(bed.pressure,pressure);
    tick(15);
  }
  assert(bed.pressure>.8 && bed.pressure<=1);
  assert(!coal.lit && coal.fuel===1 && bed.thermalKW===0,'air alone cannot light cold coal');
  const saved=s.hearthSave(), blast=s.hearthBlast(bed);
  tick(180); assert(s.hearthBlast(bed)<blast*.02,'blast fades without more strokes');
  s.hearthRestore(saved); close(s.hearthBlast(s.hearthBeds.boiler),blast);
  delete saved.boiler.pressure;
  s.hearthRestore(saved); close(s.hearthBlast(s.hearthBeds.boiler),0);
  console.log('PASS taps at full airflow, key repeat, cold coal, pressure decay and saves');
}
{
  // No injected heat. Burn the same piece under a full starter bath.
  function firing(interval){
    const {s,bed,tick,L}=setup(), r=L.action;
    const p={x:r.x+r.w/2,y:r.y+r.h/2};
    const curve=s.bathTubCurve(s.BATH_FLOORS[0],s.BATH_FLOORS[0].tubs[0]);
    const dx=(curve.x1-curve.x0)/12;
    for(let i=0;i<7000;i++) s.addLiquidParticle(0,curve.x0+(3.5+i%6)*dx,curve.y0+curve.D*.63);
    s.bathWater=s.liquidCount; s.bathThermalSample();
    const coal=s.hearthAddChunk('boiler',404,164);
    tick(60); s.hearthLightChunk(bed,coal);
    for(let i=0;i<160;i++){
      if(interval && i%interval===0){
        assert(s.hearthTendDown(p,7,'bellows')); assert(s.hearthTendUp(p,7));
      }
      tick(3); s.bathThermalStep(.05);
    }
    return {spent:1-bed.fuelSeconds/coal.life,temp:s.bathThermal.meanC};
  }
  const idle=firing(0),steady=firing(10),rapid=firing(5);
  assert(rapid.spent>steady.spent && steady.spent>idle.spent && rapid.spent>idle.spent*2);
  assert(rapid.temp>30 && rapid.temp>steady.temp && steady.temp>idle.temp);
  console.log('PASS faster strokes burn real fuel and heat 70 L faster',{idle,steady,rapid});
}
{
  const {s,bed,point,tick} = setup();
  const piece = s.hearthAddChunk('boiler', 420, 140);
  tick(80);
  const start = piece.x;
  assert(!s.hearthTendDown({x:0, y:0}, 4, 'poker'));
  assert(s.hearthTendDown(point(start-100,piece.y), 4, 'poker'));
  for (let i=0;i<18;i++) {
    s.hearthTendMove(point(start - 100 + i*12, piece.y), 4);
    tick(1);
  }
  assert(s.hearthTendUp(point(start+120,piece.y), 4)); tick(24);
  assert(piece.x > start + 40, 'the poker actually moves coal');
  assert(!piece.held && !s.hearthTending().tip);
  assert(s.hearthChamberBodyContains(piece, .5));
  assert.equal(bed.chunks.length,1); close(piece.fuel,1);
  assert(s.hearthLightChunk(bed,piece)); bed.sparks.length = 0; bed.air = 1;
  tick(55);
  assert(bed.sparks.length>0 && bed.sparks.length<=64);
  console.log('PASS swept poker contact, intact fuel, release and combustion embers');
}
function field(upgrade) {
  const {s,bed} = setup();
  s.bathUpgrade = k => k === 'copper' && upgrade;
  const curve = s.bathTubCurve(s.BATH_FLOORS[0], s.BATH_FLOORS[0].tubs[0]);
  const dx = (curve.x1-curve.x0)/12, y = curve.y0 + curve.D*.63;
  const at = i => curve.x0 + (i+.5)*dx;
  for (let i=3;i<9;i++) for (let j=0;j<800;j++) s.addLiquidParticle(0,at(i),y);
  s.bathWater=s.liquidCount; s.bathThermalSample();
  const coal = s.hearthAddChunk('boiler',290,164); s.hearthLightChunk(bed,coal);
  coal.thermalKW = bed.thermalKW = 1.1;
  const tick = n => {for(let i=0;i<n;i++) s.bathThermalStep(.05);};
  return {s,coal,at,y,tick};
}
{
  const {s,coal,at,y,tick} = field(false);
  const t = s.bathThermal;
  tick(80);
  const upgraded=field(true); upgraded.tick(80);
  assert(upgraded.s.bathThermal.meanC>t.meanC);
  close(upgraded.s.bathThermal.inputKJ,t.inputKJ);
  assert(s.bathLocalTemp(at(4),y)>s.bathLocalTemp(at(7),y));
  assert(t.copper[4]>t.copper[7]);
  close(s.bathLocalTemp(at(4),y-90),s.bathLocalTemp(at(4),y));
  coal.x=606; tick(460);
  // Moving the coal cannot move the flue inlet across the room.
  assert(t.copper[4]>t.copper[7] && t.exhaustKJ>0);
  assert(t.vapor.length && t.evaporatedKg>0);
  close(t.inputKJ, t.energy.reduce((a,b)=>a+b,0) + (t.copperC-20)*s.BATH_COPPER_CAPACITY +
    t.flue.reduce((a,b)=>a+b,0) + t.latentKJ + t.vaporSensibleKJ + t.airLossKJ);
  close(4800-s.liquidCount, t.evaporatedKg*100);
  // The upper pool draws from the copper riser between thermal steps.
  const before = t.copperC;
  t.copperC -= 0.3;
  const saved=JSON.parse(JSON.stringify(s.bathThermalSave()));
  close(t.copper.reduce((a,b)=>a+b,0)/12, before-0.3);
  assert(t.copper[4]>t.copper[7], 'a small riser exchange preserves the gradient');
  s.bathThermalRestore(saved,0);
  for(let i=0;i<12;i++) close(s.bathThermal.copper[i],t.copper[i]);
  delete saved.copper; s.bathThermalRestore(saved,0);
  for(let i=0;i<12;i++) close(s.bathThermal.copper[i],t.copperC);
  console.log('PASS fixed flue inlet, faster copper, real vapor mass and energy, old/new thermal saves');
}
