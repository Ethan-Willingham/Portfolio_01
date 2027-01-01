// Run with node tools/perf/fuel-route-equivalence.mjs.
// Compare the live HUD planner to routes of independently known length.
// No browser, save, network, generated bundle or reference commit required.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = file => fs.readFileSync(new URL('../../js/sluice/' + file, import.meta.url), 'utf8');
function piece(file, from, to) {
  const s = read(file), a = s.indexOf(from), b = to ? s.indexOf(to, a) : s.length;
  assert.ok(a >= 0 && b > a, 'missing source block in ' + file);
  return s.slice(a, b);
}
const c = vm.createContext({
  performance, player:{x:0,y:0}, upgrades:{fuelLevel:1,boosterLevel:1,drillLevel:1,heatLevel:0,vertLevel:0},
  p3:{hints:true,recall:0,hold:0}, isMobile:false, lunarAltitude:()=>0, p3Town:()=>false,
  worldRainEnabled:false, p3Guide:'',
  SKY_ROWS:4, DECK_ROW:4, reserveFuel:0, teleporters:0, ORES:{}, playerTownIndex:()=>0,
  getLayerForRegion:d=>({requiresHeat:d>=200 && d<270})
});
for (const key of ['TILE','PLAYER_W','PLAYER_H','FUEL_DRAIN','DRILL_FUEL','DRILL_TIME','DRILL_SPEED',
                   'TERRAIN_HARD_START','TERRAIN_HARD_FULL','TERRAIN_HARD_MAX','RESERVE_FUEL_REFILL']) {
  vm.runInContext(read(key==='RESERVE_FUEL_REFILL'?'020-state.js':'010-constants.js')
    .match(new RegExp('var '+key+' *=[^;]+;'))[0],c);
}
vm.runInContext([
  piece('020-state.js','var flyTune = {','\n  };')+'\n  };',
  read('019-drill-profiles.js'),
  piece('050-input.js','function pumpPadRect','function playerOnPumpPad'),
  piece('070-collision-liquids.js','function tileAt','function getTileObj'),
  piece('157-particle-rain.js','function rainDrillSpeed','function rainAddSoil'),
  piece('060-shop-logic.js','function drillBlockReason'),
  piece('040-init-resize-resolution.js','function getMaxFuel','function fallDamageForImpact'),
  piece('040-init-resize-resolution.js','var _ftsValue','/* ---- Resize ----'),
  piece('312-creek-hud.js','function p3LowTank','function p3Cue')
].join('\n'), c);
const wall = {type:'bedrock',hp:999999}, rock = {type:'stone',hp:2};
const drive = c.TILE * c.FUEL_DRAIN / 200;
const climb = () => c.TILE * (c.FUEL_DRAIN + c.DRILL_FUEL/2) / c.getUndergroundClimbSpeed();
const fly = c.TILE * (c.FUEL_DRAIN + c.DRILL_FUEL/2) / c.flyTune.speed;
const near = (actual, expected) => assert.ok(Math.abs(actual-expected)<1e-7, actual+' != '+expected);
function scene(width, height=640) {
  c.COLS=width; c.DECK_CENTER_COL=(width>>1)-1;
  c.TOTAL_ROWS=height+c.SKY_ROWS+1; c.maxFuel=c.getMaxFuel();
  c.world=Array.from({length:c.TOTAL_ROWS},(_,r)=>Array(width).fill(r<c.SKY_ROWS ? null : wall));
}
function place(col,depth,fuel=c.maxFuel) {
  c.player={x:(col+.5)*c.TILE-c.PLAYER_W/2, y:(depth+c.SKY_ROWS)*c.TILE-c.PLAYER_H, fuel};
}
function shaft(col, depth) {
  for(let d=0;d<depth;d++) c.world[c.SKY_ROWS+d][col]=null;
}
function testStraight(col, depth) {
  shaft(col,depth);place(col,depth);
  const surface=c.DECK_CENTER_COL+8-col-.5;
  // Exactly one missing surface tile (the shaft mouth).
  near(c.computeFuelToSurface(),depth*climb()+surface*drive+fly-drive);
}
let checks=0;
for(const width of [320,640]) {
  scene(width);
  const hatch=c.DECK_CENTER_COL-6;
  for(let boost=1;boost<=5;boost++) {
    c.upgrades.boosterLevel=boost;
    for(let depth=1;depth<=600;depth+=10) {testStraight(hatch,depth); checks++;}
  }
  // Crossing the stamp boundary must invalidate old search results.
  c.ftsEpoch=2147483646;testStraight(hatch,598);
  assert.equal(c.ftsEpoch,1);
  c.upgrades.boosterLevel=1;
  place(c.DECK_CENTER_COL+8,0);
  assert.equal(c.getFuelToSurface(),0);
  place(0,0);
  near(c.computeFuelToSurface(),(c.DECK_CENTER_COL+7.5)*drive+fly-drive);
  // Above-ground altitude is free to lose. Horizontal distance still matters.
  place(0,-24);near(c.computeFuelToSurface(),(c.DECK_CENTER_COL+7.5)*drive+fly-drive);
}
const hatch=c.DECK_CENTER_COL-6;
place(hatch,100,23);
const baseline=c.fuelHomeReading();
assert.ok(baseline.low && !baseline.shortfall && baseline.percent>30 && baseline.percent<40);
assert.match(c.p3FuelCue(baseline),/Head home/);
assert.equal(c.p3Guide,'fuel','a deep trip can need the arrow above a quarter tank');
const nearHome={needed:2,percent:4,low:false,unknown:false};
c.p3Guide='';
c.player.fuel-=1;
assert.match(c.p3FuelCue(nearHome),/to pumps/);
assert.equal(c.p3Guide,'fuel','the estimate falling on the way up keeps the destination');
c.p3Guide='';
c.player.fuel=c.maxFuel;
assert.equal(c.p3FuelCue(nearHome),'','a refill ends the trip');
c.player.fuel=c.maxFuel*.25;
c.p3.hints=false;
assert.equal(c.p3FuelCue(nearHome),'');
assert.equal(c.p3Guide,'','Hide tips also hides the arrow');
c.p3.hints=true;
assert.match(c.p3FuelCue(nearHome),/to pumps/);
assert.equal(c.p3Guide,'fuel','a reserve refill has not taught the pump stop');
c.p3.pumpLearned=true;
c.p3Guide='';
assert.match(c.p3FuelCue(nearHome),/to pumps/);
assert.equal(c.p3Guide,'','later low tanks keep the warning without a waypoint');
c.player.fuel=23;
assert.match(c.p3FuelCue(baseline),/Head home/);
assert.equal(c.p3Guide,'','later deep trips keep the return estimate without an arrow');
c.player.fuel=55*.23;
assert.ok(c.fuelHomeReading().shortfall);
c.p3.recall=1;assert.match(c.p3FuelCue(c.fuelHomeReading()),/winch home/);
c.p3.hold=2.2;assert.match(c.p3FuelCue(c.fuelHomeReading()),/3 s/);
c.p3.recall=0;c.teleporters=1;assert.match(c.p3FuelCue(c.fuelHomeReading()),/teleport/);
c.teleporters=0;c.reserveFuel=1;assert.equal(c.fuelHomeReading().low,false);
c.reserveFuel=0;

// A dogleg to the left, including 24 m of track and a longer surface leg.
scene(640);shaft(hatch-24,100);
for(let i=0;i<24;i++) c.world[103][hatch-i]=null;
place(hatch,100);
near(c.fuelHomeReading().needed,baseline.needed+48*drive*1.15);
assert.equal(c.fuelHomeReading().digging,false);

// A blocked shaft never promises a path through a roof without that tool.
scene(640);shaft(hatch,260);place(hatch,100);
c.world[28][hatch]=rock;
assert.ok(c.fuelHomeReading().unknown);
assert.match(c.p3FuelCue(c.fuelHomeReading()),/Route unknown/);
c.upgrades.vertLevel=1;place(hatch,100);
const roof=c.fuelHomeReading();
assert.ok(roof.digging&&roof.needed>baseline.needed&&isFinite(roof.needed));
c.world[28][hatch]=null;c.world[225][hatch]=rock;place(hatch,260);
assert.equal(c.fuelHomeReading().unknown,true);
c.upgrades.heatLevel=1;place(hatch,260);
assert.equal(c.fuelHomeReading().unknown,false);
c.world[225][hatch]={type:'foundation',hp:999999};place(hatch,260);
assert.equal(c.fuelHomeReading().unknown,true);
assert.equal(c.fuelHomeReading().percent,null);
console.log('PASS: '+checks+' climb estimates, both widths, depot legs, detours, blocked roofs, heat gates, reserves, winch, teleport, HUD and epoch rollover.');
