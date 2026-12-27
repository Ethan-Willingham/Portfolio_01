// Run with node tools/sluice-lamp-check.mjs. Test the actual lamp fragment
// with a small terrain grid and a recording canvas, without a GPU.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = file => readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8');
const walls = new Set();
let uploads = 0, draws = 0;
const patch = {
  createImageData(w,h) { return {data:new Uint8ClampedArray(w*h*4)}; },
  putImageData() { uploads++; }
};
const rig = {renderX:101, renderY:102, vx:0, vy:0, dir:1, onGround:true};
const game = vm.createContext({
  TILE:32, SKY_ROWS:4, PLAYER_W:22, PLAYER_H:26, player:rig, drilling:null,
  bathMode:false, deathSceneCapture:false, gameWon:false, gameOver:false,
  timeOfDay:.5, weather:{dark:0,pcp:0}, weatherTune:{enabled:true}, hollowsSites:[],
  tileAt:(r,c)=>walls.has(r*100+c)?'rock':null,
  playerBodyScale:()=>({x:1,y:1}), playerFxLandOffset:()=>0,
  ensurePlayerGrads:()=>({}), computeSunElevation:t=>(t-.25)*2*Math.PI,
  document:{createElement:()=>({getContext:()=>patch})},
  ctx:{save(){},restore(){},translate(){},transform(){},drawImage(){draws++;},fillRect(){}}
});
for (const [file, fn] of [['160-render-mountains','mtnEase'],['150-render-nightsky','scatDayWeight'],
  ['180-smoke-cpu','playerLocalToWorld']]) {
  const code=source(file), start=code.indexOf('  function '+fn+'(');
  assert.ok(start>=0,fn);
  vm.runInContext(code.slice(start,code.indexOf('\n  }',start)+4),game);
}
vm.runInContext(source('209-work-lamp'),game);
const l=game.rigLamp;
function step(dt=1/60) { game.updateRigLamp(dt); game.drawRigLamp(); return l.power; }
const noon=step();
assert.equal(l.x,120);
assert.ok(noon<.09);
const first=uploads;
step();
assert.equal(uploads,first,'parked rig reuses its projection');
game.weather.dark=.72;game.weather.pcp=1;
const storm=step();
game.timeOfDay=0;
assert.ok(storm>noon && step()>storm);
game.weather.dark=game.weather.pcp=0;
game.timeOfDay=.5;
let prev=noon;
for (rig.renderY=102;rig.renderY<=201;rig.renderY++) {
  const power=step();
  assert.ok(power>=prev && power-prev<.022,'no pop at the shaft mouth');
  prev=power;
}
assert.equal(prev,1);
game.timeOfDay=0;
assert.equal(step(),prev,'deep exposure independent of sky');
rig.dir=-1;step();
assert.equal(l.x,104);assert.ok(l.dx<0);
rig.dir=1;rig.bodyTiltRender=.28;step();
assert.ok(Math.abs(l.dy-Math.sin(l.aim+.28))<1e-8);
rig.bodyTiltRender=0;
walls.add(604);
assert.equal(game.rigLampStop(120,210,1,0),8);
assert.equal(Math.abs(game.rigLampStop(160,210,-1,0)),0);
assert.equal(game.rigLampStop(120,200,1,-1),8,'diagonal corner');
step();
assert.ok(l.stops[31]<14);
const blocked=uploads;
walls.clear();step();
assert.ok(l.stops[31]>l.reach && uploads>blocked,'a cut opens immediately');
walls.add(703);
assert.equal(game.rigLampStop(120,210,0,1),14);
walls.clear();
game.drilling={dirVec:'d'};
for(let n=0;n<40;n++)step();
assert.ok(l.dy>.99);
game.drilling=null;
rig.drillGlideDir='d';rig.drillGlideT=.2;
step();
assert.ok(l.dy>.99,'glide holds the drilling aim');
rig.drillGlideT=0;
game.drilling={dirVec:'u'};
for(let n=0;n<45;n++)step();
assert.ok(l.dy<-.98);
game.drilling=null;
const dry=l.reach;
rig.waterFrac=.09;step();
assert.equal(l.reach,dry);
rig.waterFrac=.8;
for(let n=0;n<60;n++)step();
assert.ok(l.reach<dry*.6 && l.power>.7);
for (const gate of ['bathMode','gameOver','deathSceneCapture']) {
  const count=draws;
  game[gate]=true;assert.equal(step(),0);assert.equal(draws,count);game[gate]=false;
}
rig.renderY=102;rig.waterFrac=0;
assert.ok(step()>.8 && l.wet===0,'no underwater trail after recall');
console.log('Lamp OK: sky, depth, motion, cuts, water, scene gates and stationary reuse.');
