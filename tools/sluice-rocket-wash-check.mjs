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
    TILE, DECK_ROW:4, PLAYER_W:22, PLAYER_H:26, player,
    window:{}, combatReduceMotion:false, PERF_DISABLE_ROCKET:false,
    gameOver:false, gameWon:false, shopOpen:false, shopState:'closed',
    ledgerOpen:false, cargoManifestOpen:false, roverMode:false, drilling:null,
    jelloBodies:[], skySlimes:[], resetLandingFeedback(){},
    tileAt:r=>r>=row?dirt:null,
    getLayerAt:()=>({name:'topsoil'}), cacheLayerName:layer=>layer.name,
    TILE_MATERIALS:{dirt:{}}, materialPalette:()=>({mid:'#6c4126',top:'#94613c',bot:'#352116',warm:'#bd8151'}),
    p4AirAt(){}, p4AirX:0, p4AirY:0, p4Fan:{power:0},
    worldSnowEnabled:true, snowBedContact:()=>false,
    worldRainEnabled:true, PERF_DISABLE_WEATHER:false, weatherTune:{enabled:true},
    rainCell:(x,y)=>Math.floor(y/4), rainContactCount:()=>0,
    liquidCount:0, liquidSampleCircle:()=>({wet:0})
  });
  plume.runInContext(g);
  return g;
}

function step(g, frames=1, hz=60) {
  for (let i=0;i<frames;i++) {
    g.updateRocketPlume(1/hz);
    assert.ok(g.rocketWash.length<=240,'bounded wash pool');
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
  distance(g) { g.player.y=g.player.renderY=floor-26-g.rocketTune.wash_distance-1; },
  gel(g) { g.rocketInJello=(x,y)=>y>floor-24 && y<floor-10; },
  guest(g) { g.skySlimes.push({x:centre,y:floor-18,r:13}); },
  snow(g) { g.snowBedContact=()=>true; },
  water(g) { g.rainContactCount=key=>key===floor/4-5?10:0; },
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

// Average the 90th percentile of outward travel over half a second so
// a single fast chip cannot determine the width of the whole fan.
const widths = [30,60,120].map(hz=>{
  const g = fixture();
  step(g,hz/2,hz);
  const kinds = new Set();
  let radius = 0;
  for (let frame=0;frame<hz/2;frame++) {
    step(g,1,hz);
    const distances = [];
    for (const p of g.rocketWash) {
      kinds.add(p.kind);
      distances.push(Math.abs(p.x-centre));
    }
    distances.sort((a,b)=>a-b);
    radius+=distances[Math.floor(distances.length*.9)];
  }
  assert.deepEqual(kinds,new Set(['dust','grit','chip']));
  return 2*radius/(hz/2);
});
assert.ok(Math.min(...widths)>TILE && Math.max(...widths)<1.25*Math.min(...widths),
  'comparable outward travel at 30/60/120 Hz: '+widths);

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
Object.assign(hot.player.fx,{landN:1,landVy:520,landSurface:'tile',landX:centre,landY:floor});
step(hot);
assert.equal(hot.rocketWash.length,0,'clearing adopts the previous landing without replay');
for (const [surface,cushion] of [['jello',0],['tile',.5],['tile',0]]) {
  hot.player.fx.landN++;
  Object.assign(hot.player.fx,{landSurface:surface,landCushion:cushion});
  step(hot);
  inactive(hot);
  if (surface==='jello' || cushion) assert.equal(hot.rocketWash.length,0);
  else assert.ok(hot.rocketWash.length>0 && hot.rocketWash.length<=6 && hot.rocketWash.every(p=>p.landing));
  step(hot,45);
  assert.equal(hot.rocketWash.length,0);
}
console.log('Booster wash OK at 30/60/120 Hz. Fan width in world pixels:', widths.map(Math.round));
