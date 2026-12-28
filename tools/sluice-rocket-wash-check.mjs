// Run with node tools/sluice-rocket-wash-check.mjs. Hold the rig still so
// contact, debris travel and release can be compared at different frame rates.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = file => readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8');
const smoke = source('180-smoke-cpu');
const anchors = smoke.slice(smoke.indexOf('  function playerLocalToWorld('),
  smoke.indexOf('  function playerIsUnderground('));
const plume = new vm.Script([anchors, source('199-rocket-wash'), source('200-rocket-plume')].join('\n'));
const TILE = 32, row = 12, col = 16, floor = row*TILE, centre = (col+.5)*TILE;
const dirt = {type:'dirt'}, stone = {type:'stone'};

function fixture(gap=8, x=centre) {
  const player = {
    x:x-11, y:floor-gap-26, vx:0, vy:0, bodyTiltRender:0, fuel:100,
    lastMoveU:true, thrusting:true, thrustSpool:1, jetForce:880, fx:{landN:0,igniteN:0}
  };
  player.renderX=player.x; player.renderY=player.y;
  const g = vm.createContext({
    TILE, SKY_ROWS:4, DECK_ROW:4, PLAYER_W:22, PLAYER_H:26, player,
    window:{}, combatReduceMotion:false, PERF_DISABLE_ROCKET:false,
    gameOver:false, gameWon:false, shopOpen:false, shopState:'closed',
    ledgerOpen:false, cargoManifestOpen:false, roverMode:false, drilling:null, bathMode:false,
    jelloBodies:[], skySlimes:[], resetLandingFeedback(){},
    tileAt:r=>r>=row?dirt:null, sluiceShaftCol:()=>col,
    ORES:{dirt:{},stone:{},foundation:{},copper:{host:'stone'}},
    getLayerAt:()=>({name:'topsoil'}), cacheLayerName:layer=>layer.name,
    TILE_MATERIALS:{dirt:{},stone:{}}, materialPalette:()=>({mid:'#6c4126',top:'#94613c',bot:'#352116',warm:'#bd8151'}),
    p4AirAt(){}, p4AirX:0, p4AirY:0, p4Fan:{power:0},
    worldSnowEnabled:true, snowBedContact:()=>false,
    worldRainEnabled:true, PERF_DISABLE_WEATHER:false, PERF_DISABLE_WATER:false, weatherTune:{enabled:true},
    rainCell:(x,y)=>Math.floor(y/4), rainContactCount:()=>0,
    liquidCount:0, liquidSampleCircle:()=>({wet:0})
  });
  plume.runInContext(g);
  return g;
}

function step(g, frames=1, hz=60) {
  for (let i=0;i<frames;i++) {
    g.updateRocketPlume(1/hz);
    assert.ok(g.rocketWash.length<=150,'bounded wash pool including landing wisps');
    for (const p of g.rocketWash) {
      assert.ok(Number.isFinite(p.x+p.y+p.vx+p.vy+p.age+p.life) && p.life>0);
      assert.ok(!g.rocketInSolid(p.x,p.y),'no debris inside a solid tile');
    }
  }
}
function inactive(g, reason='inactive') {
  for (const j of g.rocketWashJets) {
    assert.equal(j.power,0,reason+' must stop the live contact');
    assert.equal(j.carry,0,reason+' must clear unspent emission');
  }
}

// Centre the chassis on a step. Each nozzle must find its own ledge.
const ledge = fixture(8,col*TILE);
ledge.tileAt = (r,c)=>r>=row+(c>=col?1:0)?dirt:null;
step(ledge,30);
const [left,right] = ledge.rocketWashJets;
assert.ok(left.power>right.power && right.power>0,'pressure weakens with distance');
assert.ok(left.x<col*TILE && right.x>col*TILE);
assert.ok(Math.abs(left.y-floor)<1 && Math.abs(right.y-floor-TILE)<1);
assert.ok(left.ny===-1 && right.ny===-1);
ledge.tileAt = (r,c)=>r>=row && c<col?dirt:null;
step(ledge);
assert.ok(left.power>0 && right.power===0 && right.carry===0,'a cut opens immediately');
assert.ok(Math.abs(left.x+left.right-col*TILE)<.001,'reflection ends at the lip');

// Both types of intact mine cover are painted with wooden slats.
for (const ground of [dirt,stone]) {
  const g=fixture();
  g.DECK_ROW=row;
  g.tileAt=r=>r>=row?ground:null;
  step(g,6);
  assert.ok(g.rocketWashJets.every(j=>j.material===g.washTimber));
  g.tileAt=r=>r>=row?{...ground,shiny:true}:null;
  step(g);
  assert.ok(g.rocketWashJets.every(j=>j.material!==g.washTimber));
}

const shaft = fixture(72);
shaft.tileAt = (r,c)=>Math.abs(c-col)===1 || r>=row?stone:null;
shaft.player.bodyTiltRender = -.4;
shaft.rocketTune.wash_speed=500;
for (let i=0;i<30;i++) {
  step(shaft,1,30);
  assert.ok(shaft.rocketWash.every(p=>Math.floor(p.x/TILE)===col),'no tunnelling through thin walls');
}
assert.ok(shaft.rocketWashJets.every(j=>j.power>0 && j.nx===-1 && Math.abs(j.x-(col+1)*TILE)<1),
  'banked nozzles strike the near shaft wall before the floor');
assert.ok(shaft.rocketWash.length>0);

const blockers = {
  void(g) { g.tileAt=()=>null; },
  boundary(g) { g.tileAt=r=>r>=row?'wall':null; },
  empty(g) { g.player.fuel=0; },
  menu(g) { g.shopOpen=true; },
  ledger(g) { g.ledgerOpen=true; },
  glide(g) { g.player.drillGlideT=.1; },
  distance(g) { g.player.y=g.player.renderY=floor-26-g.rocketTune.wash_distance-1; },
  gel(g) { g.rocketInJello=(x,y)=>y>floor-24 && y<floor-10; },
  guest(g) { g.skySlimes.push({x:centre,y:floor-18,r:13}); },
  snow(g) { g.snowBedContact=()=>true; },
  water(g) { g.liquidCount=50; g.rainContactCount=key=>key===floor/4-5?10:0; },
  wetFallback(g) { g.worldRainEnabled=false; g.liquidCount=50; g.liquidSampleCircle=()=>({wet:1}); },
  disabled(g) { g.rocketTune.wash_enabled=false; },
  drilling(g) { g.drilling={}; }
};
for (const [reason,block] of Object.entries(blockers)) {
  const g = fixture(36);
  block(g);
  step(g,18);
  inactive(g,reason);
  assert.equal(g.rocketWash.length,0,reason+' blocks dry wash');
}

const pool=fixture();
step(pool,9);
assert.ok(pool.rocketWash.length>0);
pool.liquidCount=50;
pool.rainContactCount=()=>10;
step(pool);
assert.equal(pool.rocketWash.length,0,'water catches airborne dust as well as blocking new emission');
pool.PERF_DISABLE_WATER=true;
step(pool,9);
assert.ok(pool.rocketWash.length>0,'a disabled solver cannot leave a stale contact');

// Compare the same two seconds of hovering after ignition. Count new grains,
// since the number still airborne also depends on drag and collisions.
function hover(hz, {height=.2, force=550, quiet=false}={}) {
  const g = fixture();
  g.player.y=g.player.renderY=floor-26-height*g.rocketTune.wash_distance;
  g.player.jetForce=force;
  g.combatReduceMotion=quiet;
  step(g,hz/2,hz);
  const kinds = new Set();
  const phases = [0,0,0,0], intervals = Array(10).fill(0);
  let births=0, radius=0;
  for (let frame=0;frame<2*hz;frame++) {
    const existing = new Set(g.rocketWash);
    step(g,1,hz);
    const distances = [];
    for (const p of g.rocketWash) {
      distances.push(Math.abs(p.x-centre));
      if (existing.has(p)) continue;
      kinds.add(p.kind);
      births++;
      intervals[Math.floor(frame*5/hz)]++;
      // A birth can fall anywhere within this frame, even on a slow display.
      phases[Math.min(3,Math.floor(p.age*hz*4))]++;
    }
    // The 90th percentile keeps one fast chip from setting the fan width.
    distances.sort((a,b)=>a-b);
    if (distances.length) radius+=distances[Math.floor(distances.length*.9)];
  }
  return {hz,births,kinds,phases,intervals,width:2*radius/(2*hz)};
}
const runs = [30,60,120].map(hz=>hover(hz));
for (const r of runs) {
  assert.deepEqual(r.kinds,new Set(['dust','grit','chip']));
  assert.ok(r.phases.every(n=>n>r.births*.1),r.hz+' Hz births spread across frame quarters');
  assert.ok(r.intervals.every(n=>n>0 && n<2*r.births/r.intervals.length),
    r.hz+' Hz steady hover has no empty or double-strength 200 ms pulses');
}
for (const key of ['births','width']) {
  const values=runs.map(r=>r[key]);
  assert.ok(Math.max(...values)<1.3*Math.min(...values),'comparable '+key+' at 30/60/120 Hz: '+values);
}
const ordinary=runs[1].births;
assert.ok(hover(60,{quiet:true}).births<ordinary,'reduced motion releases fewer particles');
assert.ok(hover(60,{height:.8}).births<ordinary,'distant ground sheds less debris');
assert.ok(hover(60,{force:880}).births>ordinary,'stronger jets move more material');

// Turn on the wind only after a matched release, isolating the drift of
// airborne dust from the launch speed and the moving contact patch.
function drift(wind) {
  const g=fixture();
  step(g,15);
  const live=new Set(g.rocketWash);
  g.player.lastMoveU=false;
  g.p4AirX=wind;
  for (let i=0;i<10;i++) {
    step(g);
    inactive(g);
    assert.ok(g.rocketWash.every(p=>live.has(p)),'no new particles during spool-down');
  }
  const dust=g.rocketWash.filter(p=>p.kind==='dust');
  assert.ok(dust.length,'released dust remains airborne briefly');
  return dust.reduce((sum,p)=>sum+p.x-centre,0)/dust.length;
}
const calm=drift(0);
assert.ok(drift(-100)<calm && drift(100)>calm,'dust follows the crosswind after release');

// After a brief release, the old footprint is still swept clean. Move
// one tile for the control run, keeping pressure and elapsed time equal.
function retap(offset) {
  const g=fixture();
  step(g,60);
  g.player.lastMoveU=false;
  step(g,3);
  const seen=new Set(g.rocketWash), coasting=seen.size;
  g.player.x+=offset;
  g.player.renderX=g.player.x;
  g.player.lastMoveU=true;
  for (let i=0;i<9;i++) {
    step(g);
    for (const p of g.rocketWash) seen.add(p);
  }
  return seen.size-coasting;
}
assert.ok(retap(0)<retap(TILE),'restarting over swept ground lifts less than a fresh patch');

const hot = fixture(0);
hot.rocketTune.wash_rate = 3000;
step(hot,90);
const fullPower = hot.rocketWashJets[0].power;
hot.player.jetForce = 550;
step(hot);
assert.ok(hot.rocketWashJets[0].power>0 && hot.rocketWashJets[0].power<fullPower,
  'less engine force weakens the wash at the same distance');
const live = new Set(hot.rocketWash);
hot.player.lastMoveU = false; // spool and intensity are still high
step(hot);
inactive(hot);
assert.ok(hot.rocketWash.length && hot.rocketWash.every(p=>live.has(p)),'only existing debris coasts');
step(hot,120);
assert.equal(hot.rocketWash.length,0);
hot.player.lastMoveU = true;
step(hot,10);
assert.ok(hot.rocketWash.length);
hot.clearRocketPlume();
inactive(hot);
assert.equal(hot.rocketWash.length,0);

// A real landing still owns its short, separate low wisps, once per impact.
hot.player.lastMoveU = hot.player.thrusting = false;
Object.assign(hot.player.fx,{landN:1,landVy:520,landSurface:'ground',landX:centre,landY:floor});
step(hot);
assert.equal(hot.rocketWash.length,0,'clearing adopts the previous landing without replay');
for (const [surface,cushion] of [['jello',0],['ground',.5],['ground',0]]) {
  hot.player.fx.landN++;
  Object.assign(hot.player.fx,{landSurface:surface,landCushion:cushion});
  step(hot);
  inactive(hot);
  if (surface==='jello' || cushion) assert.equal(hot.rocketWash.length,0);
  else assert.ok(hot.rocketWash.length>0 && hot.rocketWash.length<=6 && hot.rocketWash.every(p=>p.landing));
  step(hot,45);
  assert.equal(hot.rocketWash.length,0);
}

// A thin layer can cover the tracks without cushioning the fall. Trigger
// the same dry-ground event over each cover independently of hull buoyancy.
for (const [cover,setup] of Object.entries({
  snow:blockers.snow, pool(g) { g.liquidCount=50; g.rainContactCount=()=>10; },
  wetFallback:blockers.wetFallback
})) {
  const g=fixture(0);
  g.player.lastMoveU=g.player.thrusting=false;
  setup(g);
  step(g);
  Object.assign(g.player.fx,{landN:1,landVy:520,landSurface:'ground',landCushion:0,landX:centre,landY:floor});
  step(g);
  assert.equal(g.rocketWash.length,0,cover+' prevents dry landing wisps');
}
console.log('Booster wash OK at 30/60/120 Hz. Two-second particle counts:',runs.map(r=>r.births),
  'Fan widths in world pixels:',runs.map(r=>Math.round(r.width)));
