// Run with node tools/sluice-cutter-check.mjs. Exercise the game pose and timing
// directly, with the collision solver and cuttings renderer out of the loop.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = file => readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8');
let contacts, impacts;
const g = vm.createContext({
  world:[], drillBoresDirty:false, upgrades:{hullLevel:1}, gameOver:false, gameWon:false, combatReduceMotion:false,
  tileAt:()=>null, solidAt:()=>false, updateRigLamp(){}, makeCutFaults(s){ s.soil=s.soft; s.grain=Array.from({length:17},(_,i)=>g.tileHash01(s.drill.r,s.drill.c,863+i)*2-1); }, getLayerAt(){}, cacheLayerName(){},
  materialPalette:()=>({mid:'#836',hi:'#fff',bot:'#000'}), mineShade:c=>c,
  shedDrillChips(){}, drillBoreChanged(){},
  throwCuttings(s,dt,hit) { contacts++; if (hit) impacts++; }
});
const constants = source('010-constants');
vm.runInContext(constants.slice(constants.indexOf('var TILE ='), constants.indexOf('var FUEL_DRAIN =')),g);
vm.runInContext(constants.match(/var ORES = \{[\s\S]*?\n  \};/)[0],g);
vm.runInContext(source('020-state').match(/var drillAnim = \{[\s\S]*?\n  \};/)[0],g);
const idle = {...g.drillAnim};
for (const [file,name] of [['040-init-resize-resolution','terrainDepthHardness'],
  ['040-init-resize-resolution','drillHitTime'],['160-render-mountains','mtnEase'],
  ['100-render-terrain','tileHash01'],['180-smoke-cpu','playerLocalToWorld']]) {
  const text=source(file), start=text.indexOf('  function '+name+'(');
  assert.ok(start>=0,name);
  vm.runInContext(text.slice(start,text.indexOf('\n  }',start)+4),g);
}
for (const file of ['019-drill-profiles','069-rig-hull','127-drill-soil','128-drill-imprints','206-miner-frame','207-drill-hardware','208-drill-motion','210-player']) vm.runInContext(source(file),g);
const axes = {r:[1,0],l:[-1,0],u:[0,-1],d:[0,1]};

// The miner grows from its feet. One world unit of travel still moves
// the belt one world unit, independent of the size of the painted links.
g.player={x:0,y:0,dir:1,renderX:0,renderY:0,onGround:true,vy:0};
g.drilling=null;
const body=g.playerBodyScale();
assert.ok(body.x>1 && body.x===body.y && g.PLAYER_H*body.y<=g.TILE);
assert.equal(g.cabWorldPoint(11,26).y,g.PLAYER_H);
g.updatePlayerTracks(1/60);
g.player.x=2;
g.updatePlayerTracks(1/60);
assert.ok(Math.abs(g.playerTrackAnim.travel*body.x-2)<1e-9);
assert.equal(g.drillToothRadius(1),6.2);
assert.equal(g.drillModel(1).name,'Rusty Wheel');
const starter=g.drillModel(1);
assert.deepEqual([starter.spin,starter.load,starter.travel,starter.pause,starter.fuel],[15.8,1,.240,.030,.58]);
assert.equal(g.drillModel(2).name,'Workshop Wheel');
assert.equal(g.drillModel(3).name,'Carbide Tooth');
assert.equal(g.DRUM_TIER,4);
assert.equal(g.drillModel(g.DRUM_TIER).name,'Tungsten Drum');

// Follow both pin pairs in shield coordinates, including a tilted arm
// pressing into a straight bore. A single pivot cannot brace the drum.
for (let level=1;level<g.DRILL_SPEED.length;level++) {
  if (g.drillModel(level).wheel) continue;
  const radius=g.drillToothRadius(level);
  const bench=g.drillRamMounts(18,0,0,radius).rods;
  const left=g.drillRamMounts(18,Math.PI,Math.PI,radius).rods;
  assert.ok(bench.every((a,i)=>Math.hypot(a.ax-left[i].ax,a.ay+left[i].ay)<1e-6),'mirrored preview pins');
  for (const [dx,dy] of Object.values(axes)) {
    const axis=Math.atan2(dy,dx);
    g.player={dir:dx||dy,renderX:40,renderY:72,squash:.2,bodyTiltRender:.12};
    g.drillAnim={...idle,pitch:-.04,dip:.5,shift:-.6};
    const pivot=g.cabWorldPoint(17.8,15.2);
    const pose=(x,y)=>{
      const angle=axis+Math.atan2(y,x);
      const {length,rods}=g.drillRamMounts(Math.hypot(x,y),angle,axis,radius,pivot);
      assert.equal(length,g.drillRamMounts(44,axis,axis,radius,pivot).length,'the rigid jacket never shortens');
      assert.equal(rods.length,2);
      const [a,b]=rods;
      assert.ok(Math.hypot(a.ax-b.ax,a.ay-b.ay)>2,'two distinct pins on the miner');
      assert.ok((a.by-y)*(b.by-y)<0 && Math.abs(a.by-b.by)>2,'pins straddle the shield centre');
      return rods.map(({ax,ay,bx,by},i)=>{
        assert.ok([ax,ay,bx,by].every(Number.isFinite));
        const pin=g.cabWorldPoint(17.8+bench[i].ax/g.RIG_BODY_SCALE,15.2+bench[i].ay/g.RIG_BODY_SCALE);
        assert.ok(Math.hypot(pivot.x+dx*ax-dy*ay-pin.x,pivot.y+dy*ax+dx*ay-pin.y)<1e-6,
          'both mounts stay bolted to the cab under suspension and recoil');
        assert.ok(Math.abs(by-y)<radius && Math.abs(bx-(x-length))<radius/2,'pin follows the back of the shield');
        return Math.hypot(bx-ax,by-ay);
      });
    };
    // Sweep from floor to ceiling. Each pin follows its own arc around
    // the backplate without jumping across the ring or meeting its mate.
    if (dx) {
      let prev;
      for (let deg=-90;deg<=90;deg++) {
        const theta=axis+deg*Math.PI/180;
        const pins=g.drillRamMounts(16,theta,theta,radius,pivot).rods;
        assert.ok(Math.hypot(pins[0].bx-pins[1].bx,pins[0].by-pins[1].by)>2);
        if(prev) pins.forEach((p,i)=>assert.ok(Math.hypot(p.bx-prev[i].bx,p.by-prev[i].by)<0.5,'continuous lug travel'));
        prev=pins;
      }
    }
    for (const y of [0,-7,7]) {
      const rest=pose(g.DRILL_STANDOFF,y);
      assert.ok(pose(39,y).every((span,i)=>span>rest[i]),'both hydraulic arms extend');
    }
  }
}
console.log('Hydraulics OK: two mounts at each end, neutral and extended on all axes and drum tiers.');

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
  let stroke, progress=-1, front;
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
    assert.ok(Math.abs(s.v)<=1,'a new cut stays centered even on an offset approach');
    assert.equal(s.radius,g.drillToothRadius(level));
    if (g.combatReduceMotion) assert.equal(Math.abs(a.pitch)+Math.abs(a.shift)+Math.abs(a.dip),0);
    // Overhead swings cross the angle wrap near a quarter-tile offset.
    if (hz===120 && dy<0) assert.ok(Math.abs(g.drillAngleDelta(angle,a.angle))<Math.PI/2,
      'overhead reversal on tier '+level+' at offset '+offset);
    if (a.extension===1) {
      const hx=pivot.x+Math.cos(a.angle)*a.reach, hy=pivot.y+Math.sin(a.angle)*a.reach;
      const gap=(x-pivot.x)*dx+(y-pivot.y)*dy;
      // A wheel's arm ends at its axle. The drum's reach includes its teeth.
      const u=s.model.wheel?s.feed:Math.max(s.feed+s.radius,g.DRILL_STANDOFF-gap);
      if(!s.model.wheel) assert.ok(a.reach>=g.DRILL_STANDOFF-1e-6,'no drum collapse at a flush wall');
      assert.ok(Math.hypot(hx-(x+dx*u-dy*s.v),hy-(y+dy*u+dx*s.v))<1e-6,'tool follows cut');
      assert.equal(s.v,s.axis,'straight bore stays coaxial with the first contact');
    }
    if (s.mark) {
      assert.ok(g.validDrillBore(tile.bore),'a cut can be saved from first contact to the last hit');
      const next=g.drillFront(s,s.mark,0);
      assert.ok(next.every((n,i)=>Number.isFinite(n) && n<32 && (!front || n>=front[i]-1e-8)),
        'the cut only grows and leaves a back wall until the strike');
      front=next;
      if (s.progress<.4) assert.ok(next[0]<=0 && next[16]<=0,'banks remain before the shoulders shear');
      assert.equal(!!s.mark.wheel,s.model.wheel,'saved socket matches the cutting geometry');
      const depth=(s.mark.feed+s.mark.radius)*s.mark.bite*(s.model.wheel?1:g.mtnEase(0,s.soil ? .19 : .095,s.mark.progress));
      if (s.progress>.92 && s.bite>.99) {
        if(s.model.wheel) {
          const centre=Math.round((s.axis+16)/2);
          assert.ok(depth>20 && depth<28,'the wheel leaves a web for breakthrough');
          assert.ok(Math.abs(next[centre]-depth)<2,'the leading teeth reach the bottom of the socket');
          for (const side of [-1,1]) {
            const edge=centre+side*2;
            const d=Math.abs(edge*2-16-s.axis);
            const rim=s.mark.feed+Math.sqrt(s.radius*s.radius-d*d);
            assert.ok(next[edge]>=rim-2,'the socket clears the round wheel on both shoulders');
          }
        } else assert.ok(depth>25 && depth<31,'the drum cuts deep but leaves a back wall for the break');
      }
      if (!s.model.wheel && depth>6 && s.bite>.99) {
        // Each sample spans two world units. Allow the corner teeth
        // to round over, but the middle half must cut as one flat face.
        for (let i=0;i<next.length;i++) {
          const distance=Math.abs(2*i-16-s.axis);
          if (distance<=s.radius/2) assert.ok(Math.abs(next[i]-depth)<2.5,'flat across the drum face');
        }
        const width=2*next.filter(u=>u>=depth/2).length;
        assert.ok(width>=2*s.radius-3 && width<=32,'opening follows the rim and flares behind the teeth');
        if(s.progress>.94)assert.ok(width>=2*s.radius+1,'shoulders yield before the block disappears');
      }
    }
    if (cancel && s.progress>.55) break;
    d.timer-=dt;
    if (d.timer<=0) { tile.hp--; d.timer+=hitTime; }
  }
  assert.ok(contacts>0 && stroke.bite>.99,'even a short hit seats the bit');
  assert.equal(impacts,hp-tile.hp-(cancel?0:1),'each intermediate hit sheds grit once');
  const count=contacts;
  g.drilling=null;
  if (!cancel) {
    g.world[r][c]=null;
    rig.drillGlideDir=dir;
    rig.drillGlideDur=rig.drillGlideT=g.drillModel(level).travel;
    const loaded=a.reach;
    if (stroke.soil) {
      for (let n=0;n<=30;n++) {
        const next=g.drillFront(stroke,stroke.mark,n/30);
        assert.ok(next.every((u,i)=>u>=front[i]-1e-8),'no soil returns as the rig advances');
        if (!n) assert.deepEqual(next,front,'glide starts on the exact saved edge');
        front=next;
      }
      assert.ok(front.every(u=>u>=g.TILE),'the bank clears the full width of the tunnel');
    }
    for (let n=0;n<Math.ceil(.03/dt);n++) g.updateDrillAnim(dt);
    if (!g.combatReduceMotion) assert.ok(a.reach>loaded,'unload during hit pause');
    while ((rig.drillGlideT-=dt)>0) {
      g.updateDrillAnim(dt);
      assert.ok(a.stroke===stroke && a.omega>0,'keep spinning through glide');
      if (stroke.model.wheel) {
        const pivot=g.cabWorldPoint(17.8,15.2);
        const u=(pivot.x+Math.cos(a.angle)*a.reach-x)*dx+(pivot.y+Math.sin(a.angle)*a.reach-y)*dy;
        assert.ok(Math.abs(stroke.frontU-u)<1e-6,'the contact effect follows the axle through the glide');
      }
    }
    assert.ok(a.reach < loaded);
    if (stroke.soil) assert.ok(a.extension>.8 && a.omega>15, 'keep cutting through soft ground');
    else assert.ok(Math.abs(g.drillAngleDelta(a.angle,Math.atan2(dy,dx)))<.01);
  }
  const speed=a.omega, spin=a.coneSpin;
  g.updateDrillAnim(dt);
  assert.equal(a.stroke,null);
  assert.ok(a.omega>0 && a.omega<speed && a.coneSpin>spin,'coast on release');
  if (cancel) assert.equal(stroke.released,0,'cancel has no break kick');
  for (let n=0;n<hz;n++) g.updateDrillAnim(dt);
  assert.ok(a.omega===0 && Math.abs(a.shift)+Math.abs(a.pitch)+Math.abs(a.dip)<1e-6);
  if (cancel || !stroke.soil) assert.equal(contacts,count,'no cuttings after release');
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
  cut(hz,1,'d','dirt',0,true);
  cut(hz,7,'r','unobtanium',0,true);
  g.combatReduceMotion=true;
  cut(hz,1,'d','dirt');
  cut(hz,4,'d','diamond');
  g.combatReduceMotion=false;
}
console.log('Cutter OK: four axes, edge starts, tiers, HP, cancel and glide at 30/60/120 Hz.');

// The real world encoder stores imprints independently of whole-hit damage.
const save=source('047-save');
Object.assign(g,{atob,btoa,TOTAL_ROWS:12,WORLD_COLS:8,terrainClearedKinds:{}});
vm.runInContext(save.slice(save.indexOf('  function saveClearedRowFlags()'),save.indexOf('  // ---- Envelope build')),g);
const val=x=>JSON.parse(JSON.stringify(x));
for (const type of ['dirt','stone','diamond']) {
  const r=8,c=4,hp=g.ORES[type].hp;
  const sample=Object.freeze({type,hp,shiny:false});
  const row=[]; row[c]=row[c+1]=sample;
  g.world=[];g.world[r]=row;
  g.drillAnim={...idle};
  g.upgrades.drillLevel=1;
  const x=c*32+3, y=r*32-g.PLAYER_H;
  g.player={x,y,renderX:x,renderY:y,vx:0,vy:0,dir:1,onGround:true};
  g.drillBoresDirty=false;
  const d=g.drilling=g.drillTarget(r,c,'d',sample);
  g.updateDrillAnim(1/120);
  assert.equal(row[c],sample,'no work during swing');
  d.timer=d.hitTime*.47;
  g.updateDrillAnim(.12);
  assert.ok(g.drillBoresDirty && !sample.bore && row[c+1]===sample,'only one frozen cell was copied');
  assert.equal(row[c].hp,hp);
  let b=val(row[c].bore);
  assert.equal(b.progress,.53/hp);
  assert.ok(g.validDrillBore(b));
  assert.equal(b.faces.d.radius,g.drillToothRadius(1));
  assert.equal(b.faces.d.wheel,1);
  const workingFront=val(g.drillFront(g.drillAnim.stroke,b.faces.d,0));
  g.drilling=null;
  for(let i=0;i<20;i++)g.updateDrillAnim(1/60);
  assert.deepEqual(val(row[c].bore),b,'tool withdrawal cannot alter the face');
  let packed=val(g.saveSerializeWorld());
  assert.equal(packed.hpx.length,0);
  assert.deepEqual(packed.bores,[r*g.WORLD_COLS+c,b]);
  // A new drum must leave the rounded cut alone while reseating, then
  // widen it when the player actually advances.
  g.world=g.saveDecodeWorld(val(packed)).grid;
  g.upgrades.drillLevel=4;
  const block=g.world[r][c], wider=g.drillTarget(r,c,'d',block);
  const drum=g.newDrillStroke(wider,block);
  g.drillPress(drum,block,.12);
  assert.deepEqual(val(block.bore),b,'changing to a drum does not replace a parked wheel socket');
  let previous=workingFront;
  for (const fraction of [.46,.25]) {
    wider.timer=wider.hitTime*fraction;
    g.drillPress(drum,block,.12);
    assert.equal(block.bore.faces.d.radius,g.drillToothRadius(4));
    assert.deepEqual(val(block.bore.faces.d.previousFront),workingFront,'preserve the exact original opening');
    const enlarged=g.drillFront(drum,block.bore.faces.d,0);
    assert.ok(enlarged.every((u,i)=>u>=previous[i]-1e-8),'a larger drum never refills the wheel socket in '+type);
    previous=enlarged;
  }
  const mixed=g.saveDecodeWorld(val(g.saveSerializeWorld())).grid[r][c];
  assert.deepEqual(val(mixed.bore),val(block.bore),'a wheel socket enlarged by a drum survives reload');
  for (const invalid of [workingFront.slice(1),Array(17).fill(Infinity),Array(17).fill(40)]) {
    const damaged=val(mixed.bore);
    damaged.faces.d.previousFront=invalid;
    assert.equal(g.validDrillBore(damaged),false,'reject invalid saved samples');
  }
  // Unmarked sockets can be narrow augers or wide drums. In particular
  // the old starter auger and the new wheel share the same radius.
  for (const [radius,level] of [[10.4,1],[10.6,2],[10.8,3],[10.4,2],[6.2,1],[6.35,2],[6.55,3]]) {
    const legacy=val(packed);
    delete legacy.bores[1].faces.d.wheel;
    Object.assign(legacy.bores[1].faces.d,{v:0,radius,feed:7,bite:1});
    g.world=g.saveDecodeWorld(legacy).grid;
    const old=g.world[r][c], mark=old.bore.faces.d;
    g.upgrades.drillLevel=level;
    const d=g.drillTarget(r,c,'d',old), s=g.newDrillStroke(d,old);
    const before=g.drillFront(s,mark,0);
    assert.ok(Math.abs(d.timer/d.hitTime-.47)<1e-8,'preserve the partial hit on a tool change');
    if (radius<7) assert.ok(before[8]-before[11]>3,'old auger saves retain the pointed socket');
    else assert.ok(Math.abs(before[8]-before[10])<3,'a saved drum contour stays broad');
    g.drillPress(s,old,.12);
    assert.ok(Math.abs(s.feed+s.radius-7-radius)<1e-6,'the new head reseats at the old depth');
    assert.deepEqual(val(old.bore),legacy.bores[1]);
    d.timer=d.hitTime*.25;
    g.drillPress(s,old,.12);
    assert.equal(mark.radius,Math.max(radius,s.radius));
    if (radius<7) assert.equal(mark.wheel,1,'the wheel widens a pilot hole only after cutting resumes');
    assert.ok(g.drillFront(s,mark,0).every((n,i)=>n>=before[i]-1e-8),'resuming never refills an old cut');
    assert.ok(g.validDrillBore(old.bore));
    const restored=g.saveDecodeWorld(val(g.saveSerializeWorld())).grid[r][c];
    assert.deepEqual(val(restored.bore),val(old.bore),'a resumed cut survives another save and reload');
  }
  // Old saves include off-center wheel and auger sockets. The earliest
  // saves omit the radius. Keep their progress when loading a larger head.
  g.upgrades.drillLevel=7;
  for (const radius of [undefined,5,6.2,8]) {
    const legacy=val(packed);
    const mark=legacy.bores[1].faces.d;
    delete mark.wheel;
    mark.v=radius===5?-8:8;
    if (radius==null) delete mark.radius;
    else mark.radius=radius;
    mark.feed=2;
    const oldDepth=(mark.feed+(radius??(type==='dirt'?6.3:6.4)))*mark.bite;
    const oldTile=g.saveDecodeWorld(legacy).grid[r][c];
    assert.deepEqual(oldTile.bore,legacy.bores[1],'legacy socket survives reload');
    const oldCut=g.newDrillStroke(g.drillTarget(r,c,'d',oldTile),oldTile);
    assert.ok(Math.abs(oldCut.axis)+oldCut.radius<=g.TILE/2,'a wider drum clears the adjacent tile');
    g.drillPress(oldCut,oldTile,.12);
    assert.ok(Math.abs(oldCut.feed+oldCut.radius-oldDepth)<1e-6,'resume at the old cutting depth');
  }
  for (const radius of [4,16,Infinity]) {
    const invalid=val(b);
    invalid.faces.d.radius=radius;
    assert.equal(g.validDrillBore(invalid),false);
  }
  const wrongTool=val(b);
  wrongTool.faces.d.wheel=2;
  assert.equal(g.validDrillBore(wrongTool),false,'reject unknown wheel flags');
  packed.bores.push(r*g.WORLD_COLS+c+1,{progress:.2,faces:{d:{...b.faces.d,feed:Infinity}}});
  g.world=g.saveDecodeWorld(packed).grid;
  const tile=g.world[r][c];
  assert.deepEqual(val(tile.bore),b);
  assert.equal(g.world[r][c+1].bore,undefined,'ignore malformed marks');
  g.player.dir=-1;
  const parked=g.drillFaceShape({r,c,dirVec:'d'},tile,b.faces.d.v,true);
  assert.deepEqual(val(g.drillFront(parked,tile.bore.faces.d,0)),workingFront,
    'switching heads cannot widen an idle bore');
  const resumed=g.drilling=g.drillTarget(r,c,'d',tile);
  assert.ok(Math.abs(resumed.timer/resumed.hitTime-.47)<1e-8,'remaining work follows the new drill speed');
  g.updateDrillAnim(.12);
  assert.equal(resumed.reseating,false);
  assert.equal(g.drillAnim.stroke.axis,b.faces.d.v);
  assert.equal(g.drillAnim.stroke.v,b.faces.d.v);
  assert.ok(Math.abs(g.drillAnim.stroke.feed+g.drillAnim.stroke.radius-
    (b.faces.d.feed+b.faces.d.radius)*b.faces.d.bite)<1e-6,'a wider drum reseats at the saved depth');
  assert.deepEqual(val(tile.bore),b);
  const side=g.drilling=g.drillTarget(r,c,'l',tile);
  g.updateDrillAnim(.1);
  side.timer=side.hitTime*.21;
  g.updateDrillAnim(1/60);
  assert.deepEqual(val(tile.bore.faces.d),b.faces.d,'side cut leaves the first opening unchanged');
  assert.equal(tile.bore.faces.l.radius,g.drillToothRadius(7),'new side takes the new head width');
  assert.ok(Math.abs(tile.bore.faces.l.progress-.26/hp)<1e-8);
  if(hp>1) {
    tile.hp--;side.timer=side.hitTime*.81;
    g.updateDrillAnim(.1);
    const reload=g.saveDecodeWorld(val(g.saveSerializeWorld())).grid[r][c];
    const next=g.drillTarget(r,c,'l',reload);
    assert.equal(reload.hp,hp-1);
    assert.ok(Math.abs(next.timer/next.hitTime-.81)<1e-8,'do not double-credit completed hits');
  }
  g.world[r][c]=null;
  assert.equal(g.saveSerializeWorld().bores,undefined,'no orphan marks after break or blast');
}
console.log('Bores OK: copy-on-write, fractional hits, reseating, second face, upgraded drill, reload and removal.');

// Bench numbers, carry position and the return path must agree on both
// facings. The old shortest-angle turn swept an overhead drill through the cab.
for (let level=1; level<=7; level++) {
  const head=g.drillModel(level), prior=g.drillModel(level-1);
  assert.equal(head.wheel,level<g.DRUM_TIER);
  assert.equal(head.radius,[0,6.2,6.35,6.55,11,11.2,11.4,11.6][level]);
  assert.equal(head.speed,g.DRILL_SPEED[level]);
  if(level>1) assert.ok(head.travel<prior.travel && head.speed>prior.speed && head.radius>prior.radius);
  assert.ok(head.fuel>0 && head.fuel<=1);
  if (level===7) assert.equal(head.fuel,.5);
  if (level>1) {
    assert.ok(head.fuel/head.speed < prior.fuel/prior.speed, 'faster bores use less fuel per metre');
  } else {
    const bite=g.DRILL_TIME/head.speed;
    assert.ok(bite+head.travel > 1.8 && bite+head.travel < 2.1,'starter dirt is a deliberate single bite');
    assert.ok(2*bite+head.travel > 3.4 && 2*bite+head.travel < 3.8,'copper and coal take two long bites');
  }
  for(const dir of [-1,1]) {
    g.drilling=null;
    g.upgrades.drillLevel=level;
    const p=g.player={x:dir>0?10:0,y:6,renderX:dir>0?10:0,renderY:6,dir,vx:0,vy:0,onGround:true};
    g.tileAt=(r,c)=>c===(dir>0?1:-1)?{type:'stone'}:null;
    const a=g.drillAnim={...idle,angle:dir>0?-1.86:Math.PI+1.86,reach:34,extension:1};
    let last=a.angle;
    for(let n=0;n<120;n++){
      g.updateDrillAnim(1/120);
      assert.ok((a.angle-last)*dir>=-1e-8,'return past the nose');
      last=a.angle;
    }
    const pivot=g.cabWorldPoint(17.8,15.2);
    const faceX=pivot.x+Math.cos(a.angle)*a.reach;
    const faceY=pivot.y+Math.sin(a.angle)*a.reach;
    if (head.wheel) {
      const radius=.9*head.radius;
      const tucked=(faceX-pivot.x)*dir;
      assert.ok((dir>0?32-faceX:faceX)>=radius && faceY+radius<32,'the whole wheel clears floor and wall');
      g.tileAt=()=>null;
      for(let n=0;n<30;n++)g.updateDrillAnim(1/60);
      const open=Math.cos(a.angle)*a.reach*dir;
      assert.ok(open>tucked && open>0 && pivot.y+Math.sin(a.angle)*a.reach+radius<32,
        'the wheel unfolds clear of the ground in open space');
      continue;
    }
    assert.ok((dir>0?faceX-32:-faceX)>10,'wall overlap preserves the whole shield');
    assert.ok(faceY+Math.abs(Math.cos(a.angle))*head.radius<32,'rim clears floor');
    const parked=a.reach;
    assert.ok(Math.abs(parked-g.DRILL_STANDOFF)<.001);
    g.tileAt=()=>null;
    for(let n=0;n<30;n++)g.updateDrillAnim(1/60);
    assert.equal(a.reach,parked,'approaching a wall never changes the idle reach');
  }
}
console.log('Progression OK: speed, fuel, width, overhead return and wall overlap across seven tiers.');

// The guard should stay down between bites for either head, then retract.
for (const level of [1,4]) for (const fps of [30,60,120]) {
  g.drillAnim={...idle,guardHold:0,guardSlide:0};
  g.upgrades.drillLevel=level;
  g.upgrades.hullLevel=5;
  const dt=1/fps;
  for(let n=0;n<fps*.3;n++) g.spinDrill(16,dt);
  assert.equal(g.drillAnim.guardSlide,1);
  for(let n=0;n<fps*.2;n++) g.spinDrill(0,dt);
  assert.equal(g.drillAnim.guardSlide,1,'guard stays down across short pauses');
  for(let n=0;n<fps;n++) g.spinDrill(0,dt);
  assert.equal(g.drillAnim.guardSlide,0,'guard opens for travel');
}
g.upgrades.hullLevel=1;

// Use one canvas for every combination to catch stale cab gradients when
// upgrading in place. A preview must leave both installed levels alone.
// Record the copies stamped into each wheel die without rasterizing them.
g.Path2D=class {
  copies=[];
  addPath(path,transform){this.copies.push({path,transform});}
  arc(){}
};
vm.runInContext(source('209-work-lamp'),g);
vm.runInContext(source('240-shop-sub-pages').split('  // The small inventory')[0],g);
vm.runInContext(source('330-legacy-shop').match(/  function roundRect\([\s\S]*?\n  }/)[0],g);
const names=new Set(), frames=new Set(), paints=[], geometry=[];
const gradient=()=>({stops:[],addColorStop(at,color){this.stops.push(color);}});
const canvas=new Proxy({
  globalAlpha:1,createLinearGradient:gradient,createRadialGradient:gradient,
  fill(){paints.push(this.fillStyle);},
  fillRect(...args){paints.push(this.fillStyle); geometry.push(['fillRect',...args]);}
},{get:(target,key)=>target[key]??((...args)=>geometry.push([key,...args]))});
g.upgrades.hullLevel=1;
g.upgrades.drillLevel=1;
// The old wheel designs have seven, eight and five teeth. Each carries
// one differently colored index to make the spinning face legible.
const wheelIndex=[null,'#ffe1a2','#ffe3a8','#eb7640'];
for(let level=1;level<g.DRUM_TIER;level++){
  const teeth=[0,7,8,5][level];
  geometry.length=0;
  g.drawWheel(canvas,level,7,3,g.drillToothRadius(level),.47,-.32);
  const die=g.drillHeadDies[level];
  const ring=die.layers.find(layer=>layer.shape.copies.length===teeth);
  assert.ok(ring,'the wheel retains its original tooth count');
  ring.shape.copies.forEach(({transform},i)=>{
    const angle=i*Math.PI*2/teeth;
    assert.ok(Math.hypot(transform.a-Math.cos(angle),transform.b-Math.sin(angle))<1e-8,
      'each tooth is spaced evenly around the axle');
  });
  assert.equal(die.layers.filter(layer=>layer.colour===wheelIndex[level]).length,1);
  assert.ok(geometry.some(([op,angle])=>op==='rotate' && angle===.47),'the wheel turns at full speed');
  g.drawWheel(canvas,level,7,3,g.drillToothRadius(level),.89,-.32);
  assert.equal(g.drillHeadDies[level],die,'reuse the stamped layers as the wheel turns');
}
for(let hull=1;hull<=7;hull++){
  const finish=g.hullFinish(hull);
  assert.equal(finish.tier,hull);
  assert.equal(finish.paint,g.hullFinish(1).paint,'the orange cab stays recognizable');
  names.add(finish.name);
  for(let drill=1;drill<=7;drill++){
    const wheel=g.drillModel(drill).wheel;
    const metal=wheel?wheelIndex[drill]:g.drumMetals[drill][4];
    const ram=wheel?g.drillRamColours[drill]:g.tungstenFinish.ram;
    paints.length=geometry.length=0;
    g.drawShopDrill(canvas,drill,230,140,460,280,-.2,hull);
    assert.equal(g.playerGradientCache.get(canvas).finish,finish,'the displayed cab uses the preview hull');
    assert.equal(paints.filter(p=>p.stops?.includes(finish.paint)).length,1,'the cab keeps its enamel');
    assert.equal(paints.filter(p=>p.stops?.includes(g.tungstenFinish.paint)).length,wheel?0:1,
      'only the drum carries a stationary jacket');
    assert.ok(paints.includes(ram[2]),'matching ram trim');
    assert.ok(paints.includes(metal),'the mounted cutter keeps its identifying metal');
    assert.ok(!geometry.flat().some(n=>typeof n==='number' && !Number.isFinite(n)),'finite geometry');
    if(drill===1) frames.add(JSON.stringify(geometry));
    paints.length=geometry.length=0;
    g.drawDrillHead(canvas,drill,45,45,41,-.2);
    assert.ok(paints.includes(metal),'rack and mounted head match');
    if (wheel) {
      const start=JSON.stringify(geometry);
      geometry.length=0;
      g.drawDrillHead(canvas,drill,45,45,41,.47);
      assert.notEqual(JSON.stringify(geometry),start,'the wheel teeth turn during the spin test');
    }
    assert.equal(g.upgrades.hullLevel,1);
    assert.equal(g.upgrades.drillLevel,1);
  }
}
assert.equal(names.size,7,'each hull upgrade has its own name');
assert.equal(frames.size,7,'each hull changes the physical frame with the starter fitted');
// Compare the bodies alone so a spinning or recolored head cannot stand
// in for the changes to the chassis from the starter through the refit.
const bodies=new Set();
for (const level of [1,2,3,4]) {
  geometry.length=0;
  g.drawPlayerRigBody(canvas,0,0,g.shopDrillMount,g.shopTracks,1,g.shopLamp,g.hullFinish(1),level);
  bodies.add(JSON.stringify(geometry));
}
assert.equal(bodies.size,4,'each early drill changes the body even on the original hull');
for (const hull of [1,2,4]) {
  const grad=g.ensurePlayerGrads(canvas,g.hullFinish(hull));
  const tracks=(travel,dir)=>{
    paints.length=geometry.length=0;
    g.drawPlayerTracks(canvas,{travel,frameTravel:.5,snow:.2,sand:.3},dir,grad);
    assert.ok(paints.includes(grad.snow) && paints.includes(grad.sand),'all belts pick up snow and sand');
    return JSON.stringify(geometry);
  };
  assert.equal(tracks(1,1),tracks(-1,-1),'belt motion mirrors the moving cab');
  assert.notEqual(tracks(0,1),tracks(1,1),'shoes move as the rig advances');
}
g.upgrades.hullLevel=4;
g.drawShopDrill(canvas,1,230,140,460,280,-.2);
assert.equal(g.playerGradientCache.get(canvas).finish,g.hullFinish(4),'installed finish after preview');
console.log('Plating OK: seven distinct frames across seven drills, independent previews and live repaint.');
