// Run with node tools/sluice-cutter-check.mjs. Exercise the game pose and timing
// directly, with the collision solver and cuttings renderer out of the loop.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = file => readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8');
let contacts, impacts;
const g = vm.createContext({
  world:[], upgrades:{}, gameOver:false, gameWon:false, combatReduceMotion:false,
  updateRigLamp(){}, makeCutFaults(){}, getLayerAt(){}, cacheLayerName(){},
  materialPalette:()=>({mid:'#836',hi:'#fff',bot:'#000'}), mineShade:c=>c,
  throwCuttings(s,dt,hit) { contacts++; if (hit) impacts++; }
});
const constants = source('010-constants');
vm.runInContext(constants.slice(constants.indexOf('var TILE ='), constants.indexOf('var FUEL_DRAIN =')),g);
vm.runInContext(constants.match(/var ORES = \{[\s\S]*?\n  \};/)[0],g);
vm.runInContext(source('020-state').match(/var drillAnim = \{[\s\S]*?\n  \};/)[0],g);
const idle = {...g.drillAnim};
for (const [file,name] of [['040-init-resize-resolution','terrainDepthHardness'],
  ['040-init-resize-resolution','drillHitTime'],['160-render-mountains','mtnEase'],
  ['180-smoke-cpu','playerLocalToWorld']]) {
  const text=source(file), start=text.indexOf('  function '+name+'(');
  assert.ok(start>=0,name);
  vm.runInContext(text.slice(start,text.indexOf('\n  }',start)+4),g);
}
for (const file of ['208-drill-motion','210-player']) vm.runInContext(source(file),g);
const axes = {r:[1,0],l:[-1,0],u:[0,-1],d:[0,1]};
function cut(hz,level,dir,type,offset=0,cancel=false) {
  const dt=1/hz, r=type==='stone'?385:8, c=6, [dx,dy]=axes[dir];
  const x=(c+.5-dx*.5)*g.TILE, y=(r+.5-dy*.5)*g.TILE;
  const px=x-g.PLAYER_W*(1+dx)/2+offset, py=y+(dx?g.TILE/2-g.PLAYER_H:dy>0?-g.PLAYER_H:0);
  const rig=g.player={x:px,y:py,renderX:px,renderY:py,vx:0,vy:0,dir:dx||Math.sign(offset)||1,onGround:dy>=0};
  g.upgrades.drillLevel=level;
  const hitTime=g.drillHitTime(r,type), hp=g.ORES[type].hp;
  const d=g.drilling={r,c,dirVec:dir,hitTime,timer:hitTime};
  const a=g.drillAnim={...idle,angle:Math.PI*(rig.dir>0 ? .45 : .55)};
  const tile={type,hp};
  g.world[r]={[c]:tile};
  contacts=impacts=0;
  let stroke, progress=-1;
  // As in update(), only a completed hit removes HP and restarts the clock.
  while (tile.hp>0) {
    const timer=d.timer, health=tile.hp, angle=a.angle;
    g.updateDrillAnim(dt);
    const s=a.stroke, pivot=g.cabWorldPoint(17.8,15.2);
    stroke ??= s;
    assert.equal(s,stroke,'one stroke spans all hits');
    assert.ok(tile.hp===health && d.timer===timer && rig.x===px && rig.y===py);
    assert.ok(s.progress>progress && Math.abs(s.progress-(hp-health+1-timer/hitTime)/hp)<1e-8);
    progress=s.progress;
    assert.ok(Number.isFinite(a.angle+a.reach+a.omega+a.pitch+a.shift+a.dip) && a.reach>0);
    assert.ok(Math.abs(s.v)<=g.TILE/2-7,'both cutter shoulders inside chosen face');
    if (g.combatReduceMotion) assert.equal(Math.abs(a.pitch)+Math.abs(a.shift)+Math.abs(a.dip),0);
    // Overhead swings cross the angle wrap near a quarter-tile offset.
    if (hz===120 && dy<0) assert.ok(Math.abs(g.drillAngleDelta(angle,a.angle))<Math.PI/2,
      'overhead reversal on tier '+level+' at offset '+offset);
    if (a.extension===1) {
      const hx=pivot.x+Math.cos(a.angle)*a.reach, hy=pivot.y+Math.sin(a.angle)*a.reach;
      assert.ok(Math.hypot(hx-(x+dx*s.feed-dy*s.v),hy-(y+dy*s.feed+dx*s.v))<1e-6,'hub follows cut');
    }
    if (cancel && s.progress>.55) break;
    d.timer-=dt;
    if (d.timer<=0) { tile.hp--; d.timer=hitTime; }
  }
  assert.ok(contacts>0 && stroke.bite>.99,'even a short hit seats the bit');
  assert.equal(impacts,hp-tile.hp-(cancel?0:1),'each intermediate hit sheds grit once');
  const count=contacts;
  g.drilling=null;
  if (!cancel) {
    g.world[r][c]=null;
    rig.drillGlideDir=dir;
    rig.drillGlideDur=rig.drillGlideT=.24;
    const loaded=a.reach;
    for (let n=0;n<Math.ceil(.03/dt);n++) g.updateDrillAnim(dt);
    if (!g.combatReduceMotion) assert.ok(a.reach>loaded,'unload during hit pause');
    while ((rig.drillGlideT-=dt)>0) {
      g.updateDrillAnim(dt);
      assert.ok(a.stroke===stroke && a.omega>0,'keep spinning through glide');
    }
    assert.ok(a.reach<loaded && Math.abs(g.drillAngleDelta(a.angle,Math.atan2(dy,dx)))<.01);
  }
  const speed=a.omega, spin=a.coneSpin;
  g.updateDrillAnim(dt);
  assert.equal(a.stroke,null);
  assert.ok(a.omega>0 && a.omega<speed && a.coneSpin>spin,'coast on release');
  if (cancel) assert.equal(stroke.released,0,'cancel has no break kick');
  for (let n=0;n<hz;n++) g.updateDrillAnim(dt);
  assert.ok(a.omega===0 && Math.abs(a.shift)+Math.abs(a.pitch)+Math.abs(a.dip)<1e-6);
  assert.equal(contacts,count,'no cuttings after release');
}
for (const hz of [30,60,120]) {
  for (let level=1;level<g.DRILL_SPEED.length;level++) {
    for (const dir of Object.keys(axes)) cut(hz,level,dir,'dirt');
    cut(hz,level,'l','stone');
    for (const offset of [-15.9,-7,7,15.9]) {
      cut(hz,level,'u','copper',offset);
      cut(hz,level,'d','dirt',offset);
    }
  }
  cut(hz,7,'r','unobtanium',0,true);
  g.combatReduceMotion=true;
  cut(hz,4,'d','diamond');
  g.combatReduceMotion=false;
}
console.log('Cutter OK: four axes, edge starts, tiers, HP, cancel and glide at 30/60/120 Hz.');
