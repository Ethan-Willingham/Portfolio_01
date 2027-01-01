// node tools/sluice-moon-check.mjs. No browser, remote dependencies or save writes.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const noop = () => {};
const game = vm.createContext({
  TILE:32, PLAYER_W:22, PLAYER_H:26, DECK_CENTER_COL:159, DECK_ROW:4, SKY_ROWS:4,
  atob, btoa, keys:{}, dpad:{}, window:{}, cam:{x:0,y:0}, viewW:1280, viewH:720, worldScale:1,
  performance, isMobile:false, combatReduceMotion:false, PERF_DISABLE_ROCKET:false, devMode:false,
  p3Watch:false, p3:{hints:false},
  maxFuel:135, reserveFuel:2, player:{fuel:120,hull:72,renderX:629,renderY:347,fx:{igniteN:0}}, upgrades:{drillLevel:1,boosterLevel:1},
  p3Jet:{}, siphon:{}, p4Fan:{}, p3UI:null, gamePaused:false, mobileLandscapeBlocked:false, canvas:{style:{}},
  recordLandingImpact:noop, cargoManifestClearInput:noop, resetFlightBank:noop, resetLandingFeedback:noop, devWaterStop:noop,
  surfaceSlimeGrabEnd:noop, siphonStop:noop, saveNow:noop, drillSfx:noop, sfxPlay:noop, showMsg:noop, p3Burst:noop
});
const read = file => readFileSync(new URL('../js/sluice/'+file+'.js',import.meta.url),'utf8');
vm.runInContext(read('020-state').match(/var shop = \{[^]*?\n  \};/)[0],game);
vm.runInContext(read('020-state').match(/var flyTune = \{[^]*?\n  \};/)[0],game);
vm.runInContext(read('040-init-resize-resolution').match(/var BOOST_THRUST_MULT = [^]*?function getUndergroundClimbSpeed\([^]*?\n  \}/)[0],game);
const flight=read('080-update-camera');
vm.runInContext(`function coastStep(dt,held){
  var thinAir=lunarThinAir(),moveU=lunarLiftAllowed(held),nmzShear=null;
  player.edgeMoveU=moveU && !player.lastMoveU;
  player.lastMoveU=moveU;
  ${flight.slice(flight.indexOf('var THRUST_SPOOL_RISE'),flight.indexOf('var undergroundNow'))}
  ${flight.slice(flight.indexOf('// 1. Tap impulse:'),flight.indexOf('// 5. Visual bank'))}
  lunarLimitClimb(dt);
  player.y+=player.vy*dt;
}`,game);
vm.runInContext(read('312-creek-hud').match(/function p3Cue\([^]*?\n  \}/)[0],game);
for (const key of ['DRILL_SPEED','FUEL_DRAIN','DRILL_FUEL'])
  vm.runInContext(read('010-constants').match(new RegExp('var '+key+' = .+?;'))[0],game);
vm.runInContext(read('010-constants').match(/var ORES = \{[^]*?\n  \};/)[0],game);
vm.runInContext(read('019-drill-profiles'),game);
vm.runInContext(read('100-render-terrain').match(/function tileHash01\([^]*?\n  \}/)[0],game);
for (const name of ['082-lunar-world','083-lunar-flight','084-lunar-return','151-lunar-sky','153-lunar-rock','154-lunar-orbit','185-lighting',
  '199-rocket-wash','200-rocket-plume']) vm.runInContext(read(name),game);

const step = n => {
  for(let i=0;i<n;i++){
    game.lunarTick(1/60);
    const p=game.lunar.rig;
    assert.equal(game.lunarSolid(p.x,p.y),0,'the rig crossed a solid face');
  }
};
assert.equal(game.lunarSave(),undefined);
assert.equal(game.lunarLog(),'');
// A sky save, a launch kick or holding Up through a stall cannot skip
// the last engine upgrade. The warning remains visible with hints off.
const height = metres => game.player.y=(game.SKY_ROWS-metres)*game.TILE-game.PLAYER_H;
const lastTier=game.shop.booster.length;
let lastPeak=0;
for (let level=1;level<lastTier;level++) {
  game.upgrades.boosterLevel=level;
  game.player.coastPeak=0;
  const limit=game.lunarCeiling();
  assert.equal(limit,48+16*level);
  height(limit-4);
  assert.equal(game.lunarLiftAllowed(true),true);
  assert.match(game.p3Cue(),/Tier 5.*escape the atmosphere/);
  height(limit);
  game.player.lastMoveU=true;
  assert.equal(game.lunarLiftAllowed(true),false);
  game.player.lastMoveU=false;
  height(limit-.25);
  game.lunarLiftAllowed(false);
  assert.equal(game.lunarLiftAllowed(true),false,'tapping cannot bypass the return distance');
  height(limit-1);
  assert.equal(game.lunarLiftAllowed(true),true,'held lift catches on reentry');
  // The launch speed, not a timer, determines the high point. Compare
  // the actual unpowered integrator to v²/2g and the round trip to 2v/g.
  const speed=game.getUndergroundClimbSpeed(),g=game.flyTune.gravity*game.LUNAR_COAST_GRAVITY;
  for (const hz of [20,60,120]) {
    for (const launch of [speed/2,speed]) {
      height(limit);
      Object.assign(game.player,{vy:-launch,thrustSpool:0,coastPeak:0});
      let ticks=0;
      while (game.lunarAltitude()>=limit && ticks<10*hz) {
        assert.equal(game.lunarLiftAllowed(true),false,'no lift in the coast');
        game.coastStep(1/hz);
        ticks++;
      }
      const rise=game.player.coastPeak-limit;
      assert.ok(Math.abs(rise-launch*launch/(2*g*game.TILE))<.24);
      assert.ok(Math.abs(ticks/hz-2*launch/g)<.06 && game.player.vy>0);
      if (hz===60 && launch===speed) {
        assert.ok(rise>lastPeak && ticks/hz<1.6 && game.player.coastPeak<game.LUNAR_CROSSING);
        lastPeak=rise;
      }
    }
    // Use the same starting speed and input for all but the depth at
    // which the pilot catches the fall. Track the actual second apex.
    function bounce(drop) {
      height(limit);
      const rig=game.player;
      Object.assign(rig,{vy:-speed,thrustSpool:0,coastPeak:0,lastMoveU:true,_thrustWas:true,fuel:120});
      let catches=0, previous=false, peak=0, held=drop===0;
      for (let i=0;i<10*hz;i++) {
        const depth=limit-game.lunarAltitude(), fuel=rig.fuel;
        if (depth>=drop) held=true;
        game.coastStep(1/hz,held);
        if (depth<=0) {
          assert.equal(rig.thrusting,false);
          assert.equal(rig.fuel,fuel,'coasting is free');
        }
        if (!previous && rig.thrusting) {
          assert.ok(depth>=game.LUNAR_RELIGHT);
          catches++;
        }
        previous=rig.thrusting;
        if (catches===1) peak=Math.max(peak,game.lunarAltitude()-limit);
        if (drop && catches===2) break;
        assert.ok(game.lunarAltitude()<game.LUNAR_CROSSING);
      }
      assert.ok(catches>=2 && catches<=10,'distinct bounces without rapid restarts');
      return peak;
    }
    const held=bounce(0), deeper=bounce(4);
    assert.ok(held>.25 && deeper>held*1.5 && deeper>speed*speed/(2*g*game.TILE),
      'a deliberate drop must beat both a held bounce and the original ascent');
    height(limit);
    for (let n=0;n<12*hz;n++) {
      game.player.vy=-840;
      game.coastStep(1/hz);
      assert.ok(game.lunarAltitude()<game.LUNAR_CROSSING,'repeated impulses cannot reach orbit');
    }
  }
  height(game.LUNAR_CROSSING+1);
  game.lunarBegin();
  assert.equal(game.lunar,null);
  assert.equal(game.lunarActive,false);
  game.player.vy=180;
  game.lunarLimitClimb(.05);
  assert.equal(game.player.vy,180,'leave returning rigs alone');
}
game.upgrades.boosterLevel=lastTier;
game.player.fuel=120;
game.player.thrustSpool=0;
game.lunarLiftAllowed(false);
game.p3.hints=true;
height(game.LUNAR_CROSSING-4);
assert.equal(game.lunarThinAir(),0);
assert.match(game.p3Cue(),/4 m to orbit/);
assert.equal(game.lunarLiftAllowed(true),true);
height(game.LUNAR_CROSSING);
// The globe should be fully framed and leave the rig a clear lane.
for (const [w,h] of [[1280,720],[844,390],[640,280],[760,880],[2560,1080]]) {
  const r=game.lunarArrivalRadius(w,h), x=game.lunarArrivalX(w,h);
  assert.ok(game.lunarArrivalX(w,h,1)>r,'right bank keeps the Moon in view');
  assert.ok(x>r && x+r<w/2 && .35*h>r,'unclipped arrival at '+w+'x'+h);
}
game.player.vy=-165;
game.player.thrustSpool=1;
game.lunarBegin();
assert.equal(game.lunar.rig.vy,-165,'entry preserves the climbing pose');
const camera=game.lunarArrivalCamera(1280,720,game.lunar.entry,1,450);
assert.deepEqual([camera.x,camera.y-13*camera.scale,camera.scale],[640,360,1]);
const probe={entry:{...game.lunar.entry},rig:{}};
for (let t=0;t<=game.LUNAR_LAND_TIME;t+=1/120) {
  const prev=probe.rig.vy;
  game.lunarSetApproach(probe,t);
  if(t>0) assert.ok(Math.abs(prev-probe.rig.vy)<13,'smooth banking and braking');
}
game.keys.w=true;
for (let i=0; i<60 && !game.lunar.dig; i++) step(1);
const mid=game.lunarSave();
assert.deepEqual([...mid.pos],[3077,294,1],'mid-flight saves resume at the pad');
assert.ok(game.lunar.intro>0 && game.lunar.rig.y<0,'approach tracks above terrain');
step(240);
const p=game.lunar.rig;
assert.equal(p.y,294,'an unbroken launch hold must not trigger another launch');
assert.equal(game.player.fuel,120,'approach and locked launch hold are free');
game.keys={};
step(2);
const nearFuel = expected => assert.ok(Math.abs(game.player.fuel-expected)<1e-8,
  'expected fuel '+expected+', got '+game.player.fuel);
const flightRate = game.FUEL_DRAIN+game.DRILL_FUEL*.5;
game.keys={w:true};
step(14);
nearFuel(120-flightRate*14/60);
assert.ok(p.wash.grains.length>0 && p.wash.grains.every(g=>g.kind!=='dust' && !game.lunarWashSolid(g.x,g.y)));
const speck=p.wash.grains.find(g=>g.vy<-10 && g.age<.04), vx=speck.vx, vy=speck.vy;
step(1);
assert.equal(speck.vx,vx,'no air drag on the Moon');
assert.ok(Math.abs(speck.vy-vy-760/360)<1e-6,'one sixth gravity');
step(65);
assert.ok(p.vy < -100 && p.y<80);
game.keys={ArrowDown:true};
const rising=p.vy;
const coasting=game.player.fuel;
step(6);
assert.equal(game.player.fuel,coasting,'gravity alone burns nothing');
assert.equal(p.divePower,0,'a stock lunar rig cannot fire the reverse jets');
assert.ok(Math.abs(p.vy-rising-760/60)<1e-6,'holding Down leaves lunar gravity unchanged');
game.upgrades.diveLevel=1;
step(16);
nearFuel(coasting-flightRate*16/60);
assert.ok(p.divePower>.95 && p.vy>370,'down reverses a rising rig into a powered dive');
for (let i=0; i<60 && !game.lunar.dig; i++) step(1);
assert.ok(p.onGround && game.lunar.dig && p.divePower===0,'down hands over to drilling on contact');
game.keys={};
step(3);
game.upgrades.diveLevel=0;
game.dpad={down:true};
const beforeCut=game.player.fuel;
step(1);
nearFuel(beforeCut-(game.FUEL_DRAIN+game.DRILL_FUEL)*game.drillModel(1).fuel/60);
assert.equal(game.lunar.dig.dirVec,'d','the touch pad still drills without thrusters');
game.dpad={};
step(1);
// Keep the traversal budget in cutting time as the Rusty Auger is tuned.
const cuttingFrames=frames=>Math.ceil(frames/game.DRILL_SPEED[game.upgrades.drillLevel]);
for (const pod of game.LUNAR_PODS) {
  const m=game.lunar;
  p.x=(pod.c+.5)*32-11;
  p.y=m.top[pod.c]*32-26; p.vx=p.vy=0;
  game.keys={s:true};
  step(cuttingFrames(60*27));
  assert.ok(m.crew.includes(pod),'the beacon must lead to a recoverable pod');
  assert.equal(game.lunarAt(pod.c,pod.r),0);
  assert.equal(p.y,game.LUNAR_FLOOR*32-26);
  const left=pod.kind===4;
  game.keys=left?{a:true}:{d:true};
  step(cuttingFrames(120));
  assert.ok(left ? p.x<(pod.c-2)*32 : p.x>(pod.c+2)*32,'can cut sideways at the floor');
  game.keys={w:true};
  step(cuttingFrames(150));
  assert.ok(p.y<game.LUNAR_FLOOR*32-150,'can drill a new shaft out');
}
assert.equal(game.lunar.crew.length,3);
assert.ok(game.lunar.samples.slice(3).every(v=>v>0));
assert.ok(game.player.fuel>0 && game.player.fuel<beforeCut);
assert.equal(game.reserveFuel,2);
assert.equal(game.player.hull,72);
const snapshot=game.lunarSave(), sampleList=game.lunar.samples.join();
const afterCuts=game.player.fuel;
assert.ok(JSON.stringify(snapshot).length<2300);
game.upgrades.boosterLevel=1; // A landing saved before the new launch requirement.
game.lunarRestore(JSON.parse(JSON.stringify(snapshot)));
assert.equal(game.player.fuel,afterCuts,'loading lunar cuts leaves the saved tank alone');
assert.equal(game.lunarActive,true);
assert.equal(game.lunar.samples.join(),sampleList);
assert.equal(game.lunar.crew.length,3);
assert.equal(game.lunar.light.pending.size,0);
assert.ok(game.LUNAR_PODS.every(pod=>game.lunar.light.lit[pod.r*game.LUNAR_COLS+pod.c]));
assert.equal(game.lunar.rig.x,p.x);
assert.equal(game.lunar.rig.y,p.y);
// The only way out of this synthetic cut goes west across the world seam.
const tunnel={rig:{x:5,y:15*32+3},top:Array(game.LUNAR_COLS).fill(10),
  rock:new Uint8Array(game.LUNAR_COLS*64).fill(1)};
tunnel.rock[15*game.LUNAR_COLS]=0;
for (let r=9;r<=15;r++) tunnel.rock[(r+1)*game.LUNAR_COLS-1]=0;
const route=game.lunarEscapeRoute(tunnel);
assert.equal(route.at(-1).y,9.5*32);
assert.equal(route.at(-1).x,-16,'seam crossings keep their local direction');
assert.ok(route.slice(1).every((point,i)=>Math.abs(point.x-route[i].x)+Math.abs(point.y-route[i].y)<=32));

game.lunar.rig.wash={jets:[{power:1,dist:2},{power:1,dist:4}],grains:[]};
game.lunarRequestReturn();
assert.equal(game.lunar.rig.wash,null,'a near-ground burn cannot clip the orbital departure');
assert.equal(game.lunarSave().pos,null,'return saves resume in town');
const parked=[game.player.x,game.player.y,game.player.hull,game.player.fuel];
step(105);
assert.ok(game.lunarActive,'the return flies through the atmosphere');
let heated=false,braked=false,contact=false;
for(let i=0;game.lunarActive && i<540;i++){
  step(1);
  const f=game.lunar.flight;
  if(f){
    if(f.heat>.98) heated=true;
    if(heated&&f.height<310&&f.power>.55) braked=true;
    if(braked&&f.landed&&f.height===0&&f.speed===0) contact=true;
  }
  assert.deepEqual([game.player.x,game.player.y,game.player.hull,game.player.fuel],parked);
}
assert.equal(game.lunarActive,false);
assert.ok(contact,'reentry, retrofire and soft contact all occur in order');
const home=game.lunarSave();
assert.equal(home.pos,null);
game.lunarRestore(home);
assert.equal(game.lunarActive,false);
assert.ok(game.lunarLog().includes('Opal'));
game.lunarBegin();
assert.equal(game.lunarActive,false,'an old landing cannot unlock another launch');
game.upgrades.boosterLevel=lastTier;
game.keys={};
game.lunarBegin();step(180);
assert.equal(game.player.fuel,afterCuts,'revisiting the Moon never refills the tank');
assert.equal(game.lunar.rig.y,294,'a repeat landing avoids the old borehole');
assert.equal(game.lunar.trips,2);
const m=game.lunar, c=game.LUNAR_COLS;
// A cut on the last column must connect to the first, with no false
// shortcut through the rock at the other end of the same row.
m.rock[63*c]=0; m.rock[63*c+1]=0;
game.lightingInit(m);
assert.equal(m.light.lit[63*c],0);
for(let r=0;r<64;r++) game.lunarRemove(m,r*c+c-1);
assert.equal(m.light.lit[63*c+1],1);
assert.ok(m.light.pending.get(63*c+1).age<m.light.pending.get(63*c).age);
assert.equal(game.lightArr,null, 'lunar excavation leaves the valley alone');
game.lunarRemove(m,63*c);
assert.equal(game.lunarAt(-c,63),0);
assert.equal(game.lunarAt(c,63),0);
assert.equal(game.lunarAt(0,64),6);
for (let i=0;i<m.rock.length;i++) game.lunarRemove(m,i);
assert.equal(game.lunarPrism(),true);
assert.equal(game.lunarAt(92,10),6,'the lander retains its footing');
assert.equal(game.lunar.crew.length,3);
game.lunarRestore({...snapshot,pos:[Infinity,-1,0]});
assert.ok(Number.isFinite(game.lunar.rig.x));
for(const bad of [undefined,null,{}, {v:1,cuts:'!'.repeat(snapshot.cuts.length)}]) {
  game.lunarRestore(bad);
  assert.equal(game.lunarActive,false);
  assert.equal(game.lunarSave(),undefined);
}
// Interrupt a cut after travelling one full revolution. A reload at the
// original meridian should find the exact same socket and remaining work.
for (const file of ['069-rig-hull','128-drill-imprints','154-lunar-scene','208-drill-motion','210-player'])
  vm.runInContext(read(file),game);
vm.runInContext(read('020-state').match(/var drillAnim = \{[^]*?\n  \};/)[0],game);
vm.runInContext(read('160-render-mountains').match(/function mtnEase\([^]*?\n  \}/)[0],game);
vm.runInContext(read('180-smoke-cpu').match(/function playerLocalToWorld\([^]*?\n  \}/)[0],game);
game.lunarBegin();step(235);
const pad=game.LUNAR_PAD,row=game.LUNAR_SURFACE,id=row*c+pad;
const seen=[], shadowClips=[];
let offset;
Object.assign(game,{
  rocketIntensity:0,gameOver:false,gameWon:false,combatReduceMotion:false,
  ctx:{save:noop,restore:noop,translate:x=>offset=x,fillRect:noop,beginPath:noop,scale:noop,
    rect:(x,y,w)=>shadowClips.push([x,y,w]),clip:noop,createRadialGradient:()=>({addColorStop:noop})},
  drawPlayer:noop, lunarRescueFlare:noop,playerFxTick:noop,makeCutFaults:noop,
  updateRigLamp:noop,drawToothContact:noop,drawDrillFace:(s,f)=>seen.push([s.drill.r,s.x+offset,{...f}])
});
const rig=game.lunar.rig;
rig.x=rig.renderX=rig.x+c*32; rig.y=rig.renderY=row*32-26;
for (let level=1;level<=7;level++) {
  game.upgrades.drillLevel=level;
  game.lunarBite(rig,0,1,0);
  assert.ok(Math.abs(game.lunar.dig.seconds*game.DRILL_SPEED[level]-.23)<1e-10);
}
game.upgrades.drillLevel=1;
const halfCut=.23/game.DRILL_SPEED[1]/2;
game.lunarBite(rig,0,1,halfCut);
assert.equal(game.lunar.dig.progress,.5);
game.lunarDrawRig(.115,rig.x-50,rig.x+50,rig.y-50,rig.y+60);
assert.deepEqual(shadowClips, [[(pad+c)*32,row*32,64]], 'continuous lunar shadow after a full orbit');
assert.equal(game.lunar.dirty,true);
const bore=JSON.parse(JSON.stringify(game.lunar.bores[id]));
assert.equal(bore.progress,.5);
assert.equal(bore.faces.d.bite,1);
assert.deepEqual(seen,[[row,(pad+c+.5)*32,bore.faces.d]]);
const partial=JSON.parse(JSON.stringify(game.lunarSave()));
partial.pos[0]-=c*32;
partial.bores[id+1]={progress:4};
partial.bores[row*c+92]=bore;
partial.bores[0]=bore;
game.lunarRestore(partial);
assert.deepEqual({...game.lunar.bores},{[id]:bore});
game.lunarDrawBores(0,100,0,900);
assert.equal(seen.length,1,'offscreen scars are culled');
game.lunarDrawBores(0,c*32,0,900);
assert.deepEqual(seen[1],[row,(pad+.5)*32,bore.faces.d]);
game.lunarBite(game.lunar.rig,0,1,.02);
const resumed=game.lunar.dig;
assert.equal(resumed.progress,.5,'no damage before contact');
assert.equal(game.lunarCutTile(resumed).bore,game.lunar.bores[id]);
game.lunarDrawRig(.115,0,c*32,0,900);
assert.equal(resumed.reseating,false);
game.lunarBite(game.lunar.rig,0,1,halfCut+.001);
assert.equal(game.lunar.total,1);
assert.equal(game.lunarSave().bores,undefined);
// Run the real powered-dive controller against an open shaft with a
// firm floor. Approach braking cancels only the speed added by Down.
const diveGame=vm.createContext({
  TILE:32, PLAYER_W:22, PLAYER_H:26, chimneyCapDropT:1, flyTune:{maxFall:740},
  tileAt:r=>r<0?null:'rock', FUEL_DRAIN:.45, DRILL_FUEL:.76, upgrades:{boosterLevel:5}
});
vm.runInContext(read('080-update-camera').match(/function poweredDive\([^]*?\n  \}/)[0],diveGame);
const stock={x:5,y:-2026,vy:-155,divePower:0,fuel:55};
for (const level of [undefined,0]) {
  diveGame.player={...stock};
  diveGame.upgrades.diveLevel=level;
  diveGame.poweredDive(1/60,0,stock.vy,false,null);
  assert.deepEqual(diveGame.player,stock,'even max lift engines cannot power a dive or burn fuel without the kit');
}
diveGame.upgrades.diveLevel=1;
for (const hz of [20,60,120]) for (const start of [-155,740]) {
  const rig=diveGame.player={x:5,y:-2026,vy:start,divePower:0,fuel:55};
  let peak=0;
  for (let frame=0;frame<6*hz && rig.y<-26;frame++) {
    const previous=rig.divePower, vy=rig.vy+760/hz;
    rig.divePower=0; rig.vy=Math.min(740,vy);
    diveGame.poweredDive(1/hz,previous,vy,false,null);
    rig.y+=rig.vy/hz;peak=Math.max(peak,rig.vy);
  }
  assert.equal(peak,1080);
  assert.ok(rig.fuel<55);
  assert.equal(rig.vy,Math.max(190,start),'hold to brake without negating an existing fall');
}
// Test real held inputs across the boundary, a mid-pass reversal, fine
// steering around the lander and avoiding shafts on the next visit.
function flyCourse(axis,turn,trim,expected,hz=60) {
  game.player.dir=axis||1;
  game.cam.x=game.player.renderX+11-(.5+.18*axis)*1280;
  game.cam.y=game.player.renderY+13-360;
  game.keys={' ':true};
  game.dpad={};
  game.lunarSteer(axis,1);
  game.lunarBegin();
  const m=game.lunar, p=m.rig;
  for(let i=0;m.intro && i<hz*4;i++) {
    const dir=m.entry.elapsed<1.5?turn:trim;
    game.keys.ArrowLeft=dir===-1;
    game.dpad.right=dir===1;
    game.lunarTick(1/hz);
    assert.equal(game.lunarSolid(p.x,p.y),0,'clear approach');
    const shot=game.lunarArrivalCamera(1280,720,m.entry,1,450);
    assert.ok(shot.x>120 && shot.x<1160,'cab remains in shot');
    if (Math.abs(m.entry.elapsed-1.4)<.51/hz && turn)
      assert.ok(turn*(shot.x/1280-.5)>.055,'bank follows the new heading');
  }
  const col=Math.floor((p.x+11)/32);
  assert.equal(col,expected);
  assert.ok(p.onGround && p.y===m.top[col]*32-26);
  assert.ok(game.lunarAt(col,m.top[col])>0 && game.lunarAt(col,m.top[col])<6,'can mine down');
  assert.equal(game.lunarSave().pos[0],p.x);
  game.lunarRequestReturn();
  while(game.lunarActive) game.lunarTick(1/30);
  assert.equal(game.lunarCourse,0);
  assert.equal(game.lunarSave().pos,null);
}
game.lunarReset();
flyCourse(-1,-1,0,55,30);
game.lunarRemove(game.lunar,game.lunar.top[55]*192+55);
flyCourse(-1,-1,0,54);
flyCourse(-1,1,0,161,120);
flyCourse(0,0,1,99);
flyCourse(0,0,-1,94);
flyCourse(0,0,0,96);

// A sustained climb starts the return during a drive step. On this
// frame the real renderer already hands flight.power to the drill rig.
// An invalid power poisons its pose until the very next dig crashes.
game.keys={};
game.lunarBegin();
step(240);
game.keys={w:true};
for (let n=0; n<600 && !game.lunar.depart; n++) step(1);
const escape=game.lunar.flight;
assert.ok(escape && game.lunar.rig.thrusting && escape.launch>.9);
assert.equal(escape.power,escape.launch);
assert.equal(escape.heat,0);
assert.equal(escape.angle,0);
game.keys={};
while(game.lunarActive) game.lunarTick(1/30);

// Pods always come first. With the pilots safe, the same receiver
// follows the nearest needed sample across the seam and drops finished
// lenses, even if the last sample also held a pilot.
game.lunarReset();
game.lunarBegin();
step(240);
const lenses=game.lunar;
assert.equal(game.lunarBearing().kind,3);
assert.match(game.lunarLog(),/Cinder Sea.*Glass Basin/);
for (const pod of game.LUNAR_PODS)
  game.lunarFracture({c:pod.c,r:pod.r,k:pod.kind});
assert.match(game.lunarLog(),/receiver/);
const depth=35;
lenses.rig.x=5;
lenses.rig.y=(depth+.5)*32-13;
lenses.rock[depth*c]=0;
lenses.rock[(depth-1)*c]=lenses.rock[depth*c+1]=lenses.rock[(depth+1)*c]=2;
lenses.rock[(depth+1)*c-1]=4;
lenses.samples[4]=4;
const next=game.lunarBearing();
assert.deepEqual([next.ore,next.x,next.y,next.kind],[true,-1,0,4]);
game.lunarFracture({c:-1,r:depth,k:4});
assert.notEqual(game.lunarBearing().kind,4,'cutting a sample refreshes the bearing while stationary');
lenses.samples[3]=lenses.samples[5]=5;
assert.equal(game.lunarBearing(),undefined);
game.lunarReset();
game.lunarBegin();
game.lunar.samples.splice(3,3,4,5,5);
game.lunarFracture({c:96,r:18,k:3});
assert.match(game.lunar.notice,/Mica.*lights/);
game.lunarRequestReturn();
while(game.lunarActive) game.lunarTick(1/30);

// A stock tank and drill have enough for any one pilot. Travel alone
// also counts as a change, even when the drill never touches the ground.
game.maxFuel=55;
for (const [i,pod] of game.LUNAR_PODS.entries()) {
  game.lunarReset();
  game.keys={};
  game.player.fuel=33;
  game.lunarSteer([0,-1,1][i],1);
  game.lunarBegin();
  step(240);
  assert.equal(game.player.fuel,33);
  game.keys={s:true};
  for (let n=0;n<60*50 && !game.lunar.crew.length && !game.lunar.depart;n++) step(1);
  assert.equal(game.lunar.crew[0],pod);
  assert.ok(game.player.fuel>0 && game.player.fuel<33);
  game.keys={};
  if (i<2) {
    game.lunarRequestReturn();
    while (game.lunarActive) game.lunarTick(1/30);
  }
}
// Run dry in Opal's shaft. Keep steering through the warning and reload
// with an empty tank. Neither action should grant another cut or a refill.
game.player.fuel=.05;
game.lunar.hidden=true;
game.keys={d:true};
step(30);
assert.equal(game.player.fuel,0);
assert.equal(game.lunar.hidden,false);
assert.equal(game.lunar.depart,0);
const dry=game.lunarSave(), haul=game.lunar.samples.join();
game.lunarRestore(dry);
game.keys={w:true,d:true};
step(90);
assert.equal(game.lunar.rig.thrustSpool,0);
assert.equal(game.lunar.dig,null);
assert.equal(game.player.fuel,0);
step(65);
assert.ok(game.lunar.depart && game.lunar.flight.path.length>1,'dry recall takes the open shaft home');
assert.equal(game.lunarSave().pos,null);
game.keys={};
while (game.lunarActive) game.lunarTick(1/30);
assert.equal(game.player.fuel,0,'the rig still needs the Earth pump');
assert.equal(game.reserveFuel,2);
assert.equal(game.player.hull,72);
assert.equal(game.lunar.samples.join(),haul);
assert.equal(game.lunar.crew[0],game.LUNAR_PODS[2]);
for (const hz of [20,60,120]) {
  game.lunarReset();
  game.player.fuel=33;
  game.lunarBegin();
  step(240);
  game.dpad={right:true};
  for (let n=0;n<hz/2;n++) game.lunarTick(1/hz);
  nearFuel(33-game.FUEL_DRAIN*.5);
  assert.equal(game.lunar.total,0);
  assert.ok(game.lunar.dirty,'movement without a cut triggers autosave');
  game.dpad={};
  game.lunarRequestReturn();
  while (game.lunarActive) game.lunarTick(1/30);
  nearFuel(33-game.FUEL_DRAIN*.5);
}

// A frozen valley is encoded once for all lunar saves and the landing.
// The very next town save must see any new excavations.
vm.runInContext(read('047-save').match(/function saveValleyGrid\([^]*?\n  \}/)[0],game);
let scans=0;
game.world=[];
game.saveSerializeWorld=()=>({revision:++scans});
game.lunarBegin();
assert.equal(game.saveValleyGrid().revision,1);
game.lunarRequestReturn();
game.saveNow=()=>{assert.equal(game.saveValleyGrid().revision,1);assert.equal(game.lunarSave().pos,null);return true;};
while(game.lunarActive) game.lunarTick(1/30);
assert.equal(game.lunar.parkedGrid,null);
assert.equal(game.saveValleyGrid().revision,2);
console.log('Moon checks passed for lift limits, orbital steering, fuel use, dry recall, dive, braking, landing, three rescues, four-way mining, wrap, partial cuts, saves and repeat visits.');
