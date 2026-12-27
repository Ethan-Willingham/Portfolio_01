// node tools/sluice-moon-check.mjs. No browser, remote dependencies or save writes.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const noop = () => {};
const game = vm.createContext({
  TILE:32, PLAYER_W:22, PLAYER_H:26, DECK_CENTER_COL:159, DECK_ROW:4, SKY_ROWS:4,
  atob, btoa, keys:{}, dpad:{}, window:{}, cam:{}, player:{fuel:29,hull:72}, upgrades:{drillLevel:1},
  p3Jet:{}, siphon:{}, p4Fan:{}, p3UI:null, gamePaused:false, mobileLandscapeBlocked:false, canvas:{style:{}},
  cargoManifestClearInput:noop, resetFlightBank:noop, resetLandingFeedback:noop, devWaterStop:noop,
  surfaceSlimeGrabEnd:noop, siphonStop:noop, saveNow:noop, drillSfx:noop, sfxPlay:noop, showMsg:noop, p3Burst:noop
});
const read = file => readFileSync(new URL('../js/sluice/'+file+'.js',import.meta.url),'utf8');
vm.runInContext(read('100-render-terrain').match(/function tileHash01\([^]*?\n  \}/)[0],game);
for (const name of ['082-lunar-world','083-lunar-flight','185-lighting']) vm.runInContext(read(name),game);

const step = n => {
  for(let i=0;i<n;i++){
    game.lunarTick(1/60);
    const p=game.lunar.rig;
    assert.equal(game.lunarSolid(p.x,p.y),0,'the rig crossed a solid face');
  }
};
assert.equal(game.lunarSave(),undefined);
assert.equal(game.lunarLog(),'');
game.lunarBegin();
game.keys.w=true;
step(180);
const p=game.lunar.rig;
assert.equal(p.y,294,'an unbroken launch hold must not trigger another launch');
game.keys={};
step(2);
for (const pod of game.LUNAR_PODS) {
  const m=game.lunar;
  p.x=(pod.c+.5)*32-11;
  p.y=m.top[pod.c]*32-26; p.vx=p.vy=0;
  game.keys={s:true};
  step(60*27);
  assert.ok(m.crew.includes(pod),'the beacon must lead to a recoverable pod');
  assert.equal(game.lunarAt(pod.c,pod.r),0);
  assert.equal(p.y,game.LUNAR_FLOOR*32-26);
  const left=pod.kind===4;
  game.keys=left?{a:true}:{d:true};
  step(120);
  assert.ok(left ? p.x<(pod.c-2)*32 : p.x>(pod.c+2)*32,'can cut sideways at the floor');
  game.keys={w:true};
  step(150);
  assert.ok(p.y<game.LUNAR_FLOOR*32-150,'can drill a new shaft out');
}
assert.equal(game.lunar.crew.length,3);
assert.ok(game.lunar.samples.slice(3).every(v=>v>0));
assert.equal(game.player.fuel,29);
assert.equal(game.player.hull,72);
const snapshot=game.lunarSave(), sampleList=game.lunar.samples.join();
assert.ok(JSON.stringify(snapshot).length<2300);
game.lunarRestore(JSON.parse(JSON.stringify(snapshot)));
assert.equal(game.lunarActive,true);
assert.equal(game.lunar.samples.join(),sampleList);
assert.equal(game.lunar.crew.length,3);
assert.equal(game.lunar.light.pending.size,0);
assert.ok(game.LUNAR_PODS.every(pod=>game.lunar.light.lit[pod.r*game.LUNAR_COLS+pod.c]));
assert.equal(game.lunar.rig.x,p.x);
assert.equal(game.lunar.rig.y,p.y);
game.lunarRequestReturn();
step(105);
assert.equal(game.lunarActive,false);
const home=game.lunarSave();
assert.equal(home.pos,null);
game.lunarRestore(home);
assert.equal(game.lunarActive,false);
assert.ok(game.lunarLog().includes('Opal'));
game.keys={};
game.lunarBegin();step(150);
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
for (const file of ['128-drill-imprints','153-lunar-rock','154-lunar-scene','208-drill-motion','210-player'])
  vm.runInContext(read(file),game);
vm.runInContext(read('020-state').match(/var drillAnim = \{[^]*?\n  \};/)[0],game);
vm.runInContext(read('160-render-mountains').match(/function mtnEase\([^]*?\n  \}/)[0],game);
vm.runInContext(read('180-smoke-cpu').match(/function playerLocalToWorld\([^]*?\n  \}/)[0],game);
game.lunarBegin();
const pad=game.LUNAR_PAD,row=game.LUNAR_SURFACE,id=row*c+pad;
const seen=[];
let offset;
Object.assign(game,{
  ORES:{dirt:{hp:1},stone:{hp:2}}, rocketIntensity:0,gameOver:false,gameWon:false,combatReduceMotion:false,
  ctx:{save:noop,restore:noop,translate:x=>offset=x,fillRect:noop,beginPath:noop,ellipse:noop,fill:noop},
  drawPlayer:noop, lunarRescueFlare:noop,playerFxTick:noop,makeCutFaults:noop,
  updateRigLamp:noop,drawToothContact:noop,drawDrillFace:(s,f)=>seen.push([s.drill.r,s.x+offset,{...f}])
});
const rig=game.lunar.rig;
rig.x=rig.renderX=rig.x+c*32; rig.y=rig.renderY=row*32-26;
game.lunarBite(rig,0,1,.115);
assert.equal(game.lunar.dig.progress,.5);
game.lunarDrawRig(.115,rig.x-50,rig.x+50,rig.y-50,rig.y+60);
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
game.lunarBite(game.lunar.rig,0,1,.116);
assert.equal(game.lunar.total,1);
assert.equal(game.lunarSave().bores,undefined);
console.log('Moon checks passed for landing, three rescues, four-way mining, wrap, partial cuts, save, home and repeat visits.');
