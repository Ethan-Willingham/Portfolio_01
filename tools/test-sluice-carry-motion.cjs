// node tools/test-sluice-carry-motion.cjs
// Use the production transforms, bead index and rigid-body step. Only the
// underlying rock is synthetic. No browser, game clock or storage required.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname,'../js/sluice/076-'+file+'.js'),'utf8');
const source = ['cast-melt','carry-body','carry-motion'].map(read).join('\n');
const fixture = vm.compileFunction(`
  'use strict';
  var GRAVITY=600, TILE=32, COLS=2000, TOTAL_ROWS=1500;
  function castRebuildTiles(){}
  ${source}
  function shape(coords,links) {
    var parts=[];
    for(var i=0;i<coords.length;i+=2){
      castMeltAdd(coords[i],coords[i+1],0,0,22,true,0,0);
      parts.push(castMelt.particles[castMelt.particles.length-1]);
    }
    var b=carryMake(parts,links||[],0);
    b.sleep=false;
    return b;
  }
  function block(x,y,w,h){
    var coords=[];
    for(var dx=-w;dx<=w;dx+=2) for(var dy=-h;dy<=h;dy+=2) {
      if (Math.abs(dx)===w || Math.abs(dy)===h) coords.push(x+dx,y+dy);
    }
    return shape(coords);
  }
  function tick(dt,b,target) {
    carryMotionStep(b,dt,target);
    carryProject(b);
    carryIndex();
  }
  function scoop() {
    var g=carryCluster(castMelt.particles[100],false);
    return carryMake(g.parts,g.links,0);
  }
  return {tick,block,shape,scoop,bodies:carryBodies,fits:carryFits,pour:castMeltPour,melt:castMeltStep};
`, ['liquidWorldSolidAt']);
function run(g,frames,target=null,fps=60){
  for(let i=0;i<frames;i++){
    for(const b of g.bodies) {
      g.tick(1/fps,b,b===g.bodies[0]?target:null);
      assert.ok(Number.isFinite(b.x+b.y+b.vx+b.vy+b.angle+b.omega));
      assert.ok(g.fits(b,b.x,b.y,b.angle),'all poses stay clear of solids');
    }
  }
}
function pose(b){return [b.x,b.y,b.angle,b.vx,b.vy,b.omega];}
function rigid(b){
  for(let i=0;i<b.parts.length;i++){
    const a=Math.hypot(b.parts[i].x-b.x,b.parts[i].y-b.y);
    assert.ok(Math.abs(a-Math.hypot(b.local[2*i],b.local[2*i+1]))<1e-7);
  }
}

// Reproduce the 5 x 2 stepped mould with real molten iron. The bumpy skin
// and the short gaps bridged by the cold casting are part of the test.
{
  const left=1024, top=320;
  const g=fixture((x,y,raw)=>{
    assert.equal(raw,true);
    return y>=top+(x<left||x>=left+160?0:x<left+32||x>=left+128?32:64);
  });
  for(let i=0;i<300;i++){
    const angle=(75-90*i/299)*Math.PI/180, dx=Math.cos(angle), dy=Math.sin(angle);
    g.pour(left-4+18*dx,top-13+18*dy,290*dx,290*dy,2,1720);
    g.melt(1/120);
  }
  g.melt(10);
  const b=g.scoop(), x=b.x,y=b.y,n=b.parts.length;
  assert.ok(n>300 && g.fits(b,x,y,0));
  b.cargoCount=1800;
  const target={x:x+90,y:y-86,angle:0};
  run(g,1,target);
  assert.ok(b.y<y && b.y>y-3,'accelerated lift');
  run(g,89,target);
  assert.ok(Math.abs(b.x-target.x)<.1 && Math.abs(b.y-target.y)<.1);
  assert.ok(Math.abs(b.angle)<1e-5);
  assert.ok(!g.fits(b,b.x,top+20,0));
  run(g,120);
  assert.ok(b.sleep && b.y<top);
  rigid(b);
  assert.equal(b.parts.length,n);
  console.log('PASS lifted',n,'cooled beads as a loaded casting, cleared both steps and settled on the lip');
}

// Speed, load and angular motion. Releasing a moving grip must preserve the
// throw. A loaded casting takes longer to accelerate than an empty one.
{
  const v=[];
  for(const load of [0,1800]){
    const g=fixture((x,y)=>y>=200);
    const b=g.block(80,60,20,6);
    b.cargoCount=load;
    run(g,6,{x:280,y:30,angle:.65});
    v.push(b.vx);
    const x=b.x,y=b.y;
    run(g,3);
    assert.ok(b.x>x+3 && b.y<y+4 && b.angle>.03);
    run(g,240);
    assert.ok(b.sleep && b.y<200);
    rigid(b);
  }
  assert.ok(v[0]>v[1]);
  console.log('PASS mass, tilt, throw velocity and rigid landing');
}

// A narrow support directly under the centre can hold a whole body.
// Moving that same body outside its support creates a torque.
{
  const g=fixture((x,y)=>y>=100&&x>=79&&x<81||y>=200);
  const b=g.block(80,50,20,6);
  run(g,120);
  assert.ok(b.sleep && b.y<100);
  const atRest=pose(b);
  run(g,600);
  assert.deepEqual(pose(b),atRest);
  const h=fixture((x,y)=>y>=100&&x<80||y>=200);
  const c=h.block(85,70,20,6);
  run(h,30);
  assert.ok(c.angle>.1);
  run(h,180);
  assert.ok(c.sleep && c.y>170);
  console.log('PASS balanced on a two-pixel ledge without drift, tipped and fell on an overhang');
}

// Probe the whole welded interval, including open space between its beads.
{
  const g=fixture((x,y)=>x>=99 && x<100 && y>=45 && y<55);
  const b=g.shape([81,50,93,50],[0,1]);
  assert.equal(g.fits(b,99.5,50,0),false);
  assert.equal(g.fits(b,99.5,39,0),true);
  const h=fixture((x,y)=>y>=100&&y<101);
  const c=h.block(80,85,20,6);
  c.vy=550;
  run(h,120);
  assert.ok(c.sleep && c.parts.every(p=>p.y<100));
  const slope=fixture((x,y)=>y>=100+.65*(x-80)||y>=250);
  const d=slope.block(80,70,20,6);
  run(slope,90);
  assert.ok(d.x>110 && d.vx>0 && d.angle>.4);
  run(slope,240);
  assert.ok(d.sleep);
  console.log('PASS welded span placement, fast one-pixel contact, sliding and friction');
}

// An incoming piece must wake a sleeping neighbor and give it momentum.
{
  const g=fixture((x,y)=>y>=100);
  const a=g.block(80,93,20,6), b=g.block(130,93,20,6);
  b.sleep=true;
  assert.equal(g.fits(a,130,93,0),false);
  a.vx=330;
  run(g,5);
  assert.ok(!b.sleep && b.vx>0 && b.x>130);
  run(g,180);
  assert.ok(a.sleep && b.sleep && b.x-a.x>40);
  const h=fixture((x,y)=>y>=100);
  const bottom=h.block(80,93,20,6), top=h.block(80,50,20,6);
  bottom.sleep=true;
  run(h,180);
  assert.ok(bottom.sleep && top.sleep && top.y<bottom.y-13);
  console.log('PASS two-body momentum transfer, wake and stable stacking');
}
