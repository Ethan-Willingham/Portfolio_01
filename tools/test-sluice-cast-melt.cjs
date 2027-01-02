// Run with node tools/test-sluice-cast-melt.cjs. The same fragment runs on
// both water backends. The fixture supplies rock and a tiny readback buffer.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../js/sluice/076-cast-melt.js'), 'utf8');
const fixture = vm.compileFunction(`
  'use strict';
  var GRAVITY=600, TILE=32, TOTAL_ROWS=1500, COLS=1000;
  var liquidCount=0, liquidX=[], liquidY=[], liquidType=[], liquidOrigin=[];
  var RAIN_ORIGIN=3, rain={waterCount:0}, snow={mass:0}, steam=0, sparks=0;
  function liquidToolSync(){}
  function isSandGrain(i){return liquidOrigin[i]===2;}
  function snowMeltParticle(i){liquidType[i]=0;rain.waterCount++;return true;}
  function removeLiquidParticle(i){
    liquidCount--;
    for (var a of [liquidX,liquidY,liquidType,liquidOrigin]) a[i]=a[liquidCount];
  }
  function castMeltSteam(x,y,n){steam+=n;}
  function castSpark(x,y,vx,vy,power,quench){if(!quench) sparks++;}
  ${source}
  return {
    m:castMelt, pour:castMeltPour, step:castMeltStep, save:castMeltSave, restore:castMeltRestore,
    take:castMeltTake, lined:castMeltLined, solid:castMeltSolid, dig:castMeltDig, reset:castMeltReset,
    add:castMeltAdd, cap:CAST_MELT_MAX,
    water(x,y,type,origin){
      liquidX.push(x);liquidY.push(y);liquidType.push(type);liquidOrigin.push(origin);liquidCount++;
      if (!type && origin===3) rain.waterCount++;
      if (type===5 && origin!==2) snow.mass++;
    },
    fluid(){return {types:liquidType.slice(0,liquidCount).sort(),rain:rain.waterCount,snow:snow.mass,steam};},
    sparks(){return sparks;}
  };
`, ['liquidWorldSolidAt']);
function advance(g, seconds, fps=60) {
  for (let i=0; i<seconds*fps; i++) g.step(1/fps);
}

// Ballistics and latent heat are independent of display cadence. A blocked
// nozzle never spends metal. The save holds the moving jet, including heat.
{
  const g = fixture((x,y)=>y>=600);
  assert.equal(g.pour(150,600,0,180,10),0);
  assert.equal(g.pour(150,200,28,160,1,1610),1);
  const p=g.m.particles[0], x=p.x, y=p.y;
  g.step(0);
  assert.equal(p.temp,1610);
  advance(g,.5,30);
  assert.ok(p.x>x+10 && p.y>y+140 && p.y<y+165);
  assert.equal(p.temp,1538);
  assert.ok(p.wet>0 && p.wet<1);
  const saved=g.save(), e=p.e;
  assert.equal(g.take(p.x,p.y,30,1),0,'hot metal cannot be reclaimed');
  g.reset();
  assert.equal(g.m.active.length,0);
  g.restore(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(g.save(),saved);
  assert.ok(Math.abs(g.m.particles[0].e-e)<.04);
  const b=fixture((x,y)=>y>=600);
  b.pour(150,200,28,160,1,1610);
  advance(b,.5,144);
  assert.deepEqual(b.save(),saved);
  g.restore(null);
  assert.equal(g.m.particles.length,0);
  console.log('PASS ballistic motion, latent heat, 30 and 144 Hz, save in flight and reset');
}

// A partial bore can leave a single pixel of rock between chambers.
// Check approach speeds through the terminal-velocity limit, including
// sources starting almost directly on the obstruction.
{
  const g=fixture((x,y)=>(y>=98 && y<99) || y>=220);
  for (let i=0;i<1000;i++) {
    g.reset();
    g.add(120,i%2 ? 96.2+(i%100)/60 : (i%90)+.75,0,90+i%460,2060,false,0,0);
    g.step(.15);
    assert.ok(g.m.particles[0].y<98,'one-pixel obstruction was crossed');
  }
  g.reset();
  for (let i=0;i<g.cap;i++) g.add(10+(i%1000)*3,1000+Math.floor(i/1000)*3,0,0,22,true,0,-1);
  assert.equal(g.pour(100,40,0,250,3),0,'full pool refuses extra iron');
  assert.equal(g.m.particles.length,g.cap);
  console.log('PASS 1,000 one-pixel bore approaches and full storage backpressure');
}

// Water boils away, snow first becomes water, and neither sand nor a
// high-value liquid can be boiled by the water-only contact path.
{
  const g=fixture((x,y)=>y>=100);
  g.pour(100,98,0,20,2);
  const p=g.m.particles[0], energy=p.e;
  for (const [type,origin] of [[4,0],[5,2],[0,3],[0,0],[5,3]]) g.water(p.x,p.y,type,origin);
  g.step(1/60);
  assert.deepEqual(g.fluid(),{types:[0,4,5],steam:2,snow:0,rain:1});
  assert.ok(p.e<energy-300);
  g.step(1/60);
  assert.deepEqual(g.fluid(),{types:[4,5],steam:3,snow:0,rain:0});
  assert.equal(g.m.particles.length,2);
  console.log('PASS water and snow quench, steam accounting and protected material identities');
}

const x0=1024, y0=320, width=160;
function ground(x) {
  return y0+(x<x0 || x>=x0+width ? 0 : x<x0+32 || x>=x0+128 ? 32 : 64);
}
// Rig at the left lip. Use the entire pour range at 240 particles/s.
function sweep(g, fps, amount=600) {
  let n=0;
  const frames=Math.ceil(amount*fps/240);
  for (let i=0;i<frames;i++) {
    const angle=(75-90*i/Math.max(1,frames-1))*Math.PI/180;
    const dx=Math.cos(angle),dy=Math.sin(angle);
    const want=Math.min(amount,Math.floor((i+1)*240/fps))-Math.floor(i*240/fps);
    n+=g.pour(x0-4+18*dx,y0-13+18*dy,290*dx,290*dy,want,1720);
    g.step(1/fps);
  }
  return n;
}
function coverage(g) {
  let hit=0,n=0;
  function sample(x,y){if (g.lined(x,y,7)) hit++; n++;}
  for (let x=x0;x<=x0+width;x++) {
    if (x<x0+width) sample(x,ground(x));
    const a=ground(x-1),b=ground(x);
    for (let y=Math.min(a,b); y<Math.max(a,b);y++) sample(x,y);
  }
  return hit/n;
}
for (const fps of [15,60,144]) {
  let hole=false;
  const rock=(x,y)=>y>=ground(x)+(hole && x>=x0+64 && x<x0+96 ? 32 : 0);
  const g=fixture(rock);
  const sent=sweep(g,fps);
  assert.ok(sent>540 && sent<=600);
  assert.ok(g.m.particles.some(p=>p.solid) && g.m.particles.some(p=>p.wet>.5));
  assert.ok(g.sparks()>10);
  advance(g,5,fps);
  assert.equal(g.m.particles.length,sent);
  assert.ok(g.m.particles.every(p=>p.solid && !rock(p.x,p.y) && p.wet===0 && p.temp<900));
  const coverageBefore=coverage(g);
  assert.ok(coverageBefore>.88,'sweep must coat steps as well as the bottom');
  const middle=x0+80;
  assert.ok(g.lined(middle,y0+64,6));
  const save=g.save();
  g.restore(save);
  g.step(1/60);
  assert.ok(Math.abs(coverageBefore-coverage(g))<.02);
  hole=true;
  g.dig((y0+64)/32,(x0+64)/32);
  advance(g,2);
  assert.ok(!g.lined(middle,y0+64,6),'no floating iron over a newly cut drain');
  assert.ok(g.m.particles.some(p=>p.y>y0+86));
  assert.equal(g.m.particles.length,sent,'a cut releases metal without deletion');
  console.log('PASS',fps+' Hz',sent+' particles,',Math.round(coverageBefore*100)+'% covered, stepped wall, reload and breach');
}

// Successive pours pile up until the spout is blocked. The cold casting
// should eventually leave the active list even with no camera in scope.
{
  const g=fixture((x,y)=>y>=ground(x));
  let deposited=0;
  for (let i=0;i<6;i++) {
    deposited+=sweep(g,60);
    assert.ok(g.m.particles.every(p=>p.temp>=22 && p.temp<=1721 && p.y<ground(p.x)));
  }
  assert.ok(deposited>1200 && deposited<3600);
  advance(g,20);
  assert.equal(g.m.active.length,0);
  assert.equal(g.m.particles.length,deposited);
  assert.ok(g.m.particles.every(p=>p.solid && p.temp===22));
  assert.equal(g.take(x0+80,y0+90,300,600),0,'rock shields iron from recovery');
  let recycled=g.take(x0+80,y0-150,1000,600);
  assert.equal(recycled,600);
  const melted=sweep(g,60,recycled);
  recycled-=melted;
  assert.ok(melted>0);
  assert.equal(g.m.particles.length+recycled,deposited);
  assert.equal(new Set(g.m.particles.map(p=>p.id)).size,g.m.particles.length);
  advance(g,20);
  assert.equal(g.m.active.length,0);
  g.restore(g.save());
  g.step(1/60);
  recycled+=g.take(x0+80,y0-150,1000,g.cap);
  assert.equal(recycled,deposited);
  assert.ok(!g.m.fixed.size && !g.m.active.length && !g.m.particles.length);
  console.log('PASS six successive pours, offscreen cooling, blocked outlet and',recycled,'recovered after remelt');
}
