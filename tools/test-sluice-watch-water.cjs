// node tools/test-sluice-watch-water.cjs
// Exercise water contact against real particle bins, impulses and combat saves.
const fs=require('node:fs'), vm=require('node:vm'), path=require('node:path');
const assert=require('node:assert/strict');
const sounds=[], math=Object.create(Math);
let seed=8;
math.random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
const s=vm.createContext({
  Math:math,TILE:32,COLS:6,TOTAL_ROWS:6,SKY_ROWS:1,screenW:192,screenH:192,cam:{x:0,y:0},
  PERF_DISABLE_WATER:false,PERF_DISABLE_WEATHER:false,weatherTune:{enabled:true},
  worldRainEnabled:true,rain:{waterCells:{}},RAIN_ORIGIN:3,surfacePonds:[],
  liquidWGPU:null,LIQUID_MAX_VEL:1200,LIQUID_OPS_MAX:32000,
  liquidWorldSolidAt:(x,y)=>x<=0||x>=192||y<0||y>=192,liquidLineClear:()=>true,
  watchInView:()=>true,combatReduceMotion:false,window:{},player:{x:120,y:66},
  sfxPlay:name=>sounds.push(name),sfxPanAt:()=>0
});
function load(name,from,to){
  let source=fs.readFileSync(path.join(__dirname,'../js/sluice',name+'.js'),'utf8');
  if(from) source=source.slice(source.indexOf(from),source.indexOf(to));
  vm.runInContext(source,s,{filename:name+'.js'});
}
load('157-particle-rain','  function rainGrid()', '  function rainScanStored(');
load('071-liquid-catalog');
for(const file of ['086-watch-crew','086-watch-path','086-watch-break','086-watch','131-watch-water'])load(file);

function pool(top,bottom=150,type=0,left=60,right=120){
  const X=[],Y=[];
  for(let x=left;x<right;x+=1.25) for(let y=top;y<bottom;y+=1.25){X.push(x);Y.push(y);}
  const n=s.liquidCount=X.length;
  s.liquidX=X;s.liquidY=Y;s.liquidOps=[];s.liquidMutationSeq=0;
  for (const k of ['Origin','Sleeping','Frozen','VX','VY','RestFrames','Aeration','Type'])
    s['liquid'+k]=new Float32Array(n).fill(k==='Type'?type:0);
  const grid=s.rainGrid();
  grid.w=grid.h=32;grid.all=new Uint32Array(1024);grid.water=new Uint32Array(1024);
  grid.top=new Float32Array(1024);grid.touched=new Int32Array(1024);
  s.rainWindow.set([0,0,191,191,0,1,0,0,0]);
  s.rainLakeTable();
  assert.equal(s.rainScanLive(grid,n),0);
  s.rain.waterCells={grid,counts:grid.water};
}
function start(y=93,sky=false){
  s.watchReset();s.watch.seen=true;sounds.length=0;
  const e=s.watchSpawn(93,y,sky,1);
  e.vy=0;return e;
}
function tick(e,seconds,hz=60){
  let speed;
  for(let i=0; i<Math.round(hz*seconds); i++){
    s.watchRun.time+=1/hz;
    if(e.hp>0)speed=s.watchWetTick(e,1/hz);
    s.watchWetEffects(1/hz);
  }
  return speed;
}

for(const air of [[],[92,93],[70,150,5],[70,150,2],[70,150,1],[132,149]]){
  pool(...air);
  const e=start();
  assert.equal(tick(e,5),1);
  assert(!e.submerged&&!e.soak&&e.hp===2&&!sounds.length,'only a body of water can drown');
}
// A two-pixel film under the feet, at every tile/grid alignment.
for(const floor of [64,96,128]){
  pool(floor-2,floor);
  const e=start(floor-s.watchFoeRadius());
  assert.equal(tick(e,2),1);
  assert(!sounds.length);
}
pool(45,149,0,94,98);
let e=start();
tick(e,5);
assert(e.hp===2&&!e.submerged,'narrow pour straddling two columns');
console.log('PASS dry tunnels, films, narrow streams and non-water particles');

for(const hz of [20,60,144]){
  pool(78);
  const n=s.liquidCount;
  let e=start(60);
  assert.equal(tick(e,.5,hz),1);
  e.y=74;
  const wade=tick(e,5,hz);
  assert(wade<1&&wade>.7&&!e.soak&&e.hp===2);
  assert.equal(s.liquidCount,n);
  assert(s.liquidVY.some(v=>v<0)&&s.liquidOps.length>0,'splash pushes real water');
  assert.deepEqual(sounds,['liquid-enter'],'one entry per crossing');
  e.y=98;
  tick(e,.2,hz);
  assert(s.watchRun.water.some(p=>p.kind==='air'),'bubbles');
  const slow=tick(e,1.3,hz);
  assert(slow<.5&&slow>.4&&e.submerged&&e.soak>1);
  e.y=70;
  tick(e,2,hz);
  assert(!e.submerged&&!e.soak&&!e.wet);
  assert.deepEqual(sounds,['liquid-enter','liquid-exit']);
  e.y=98;
  tick(e,2,hz);
  const save=s.watchSave();
  s.watchRestore(save);e=s.watch.foes[0];
  assert(e.soak>1.9&&e.soak<2.1);
  tick(e,1,hz);assert(e.hp>0);
  tick(e,.3,hz);assert.equal(e.hp,0);
  assert.equal(s.watch.kills,1);assert.equal(s.watch.plates,1);
  tick(e,2,hz);
  assert(!s.watchRun.water.length);
}
console.log('PASS water displacement, slow crawl, air recovery and saved drowning at 20/60/144 Hz');
for(const weather of [true,false]){
  s.worldRainEnabled=weather;
  s.combatReduceMotion=true;
  pool(48);
  e=start(116,true);
  tick(e,1);
  assert(!sounds.length,'no phantom splash below a pool');
  assert(s.watchRun.water.length<=3);
  tick(e,3);assert.equal(s.watch.plates,2);
}
console.log('PASS submerged emergence, reduced motion, sky salvage, legacy worlds without weather');
