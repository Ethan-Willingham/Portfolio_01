// Moving pools use the game's real particle mutation journal and save codec.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const src=name=>fs.readFileSync(path.join(__dirname,'../js/sluice',name+'.js'),'utf8');
function fixture() {
  const s={Math,Number,Uint8Array,Float32Array,Int32Array,TILE:32,PERF_SNOW_ONLY:false,LIQUID_MAX_PARTICLES:120000,
    LIQUID_DENSITY:4,LIQUID_CELL:2.5,LIQUID_PDELTA:.5,LIQUID_TIMESCALE:1.38366702,LIQUID_GRAVITY:250,
    liquidCount:0,liquidMutationSeq:0,liquidOps:[],LIQUID_OPS_MAX:300000,liquidWGPU:null,
    rain:{parked:[]},liquidWorldSolidAt(x,y,tileOnly){return !tileOnly && s.castAt(x,y);}};
  for(const name of 'Type X Y VX VY G00 G01 G10 G11 Density Aeration Origin PrevX PrevY LX LY PVX PVY GX GY DX DY Sleeping Frozen RestFrames'.split(' '))
    s['liquid'+name]=[];
  vm.createContext(s);
  for(const [name,func] of [['030-worldgen','addLiquidParticle'],['070-collision-liquids','removeLiquidParticle']]){
    const code=src(name).match(new RegExp('  function '+func+'\\([^]*?\\n  }'))[0];vm.runInContext(code,s);
  }
  for(const file of ['048-creek-storage','071-liquid-catalog','073-liquid-deposits','076-cast-melt','076-cast-basin',
    '076-carry-body','076-carry-fluid'])vm.runInContext(src(file),s);
  return s;
}
function bucket(s,leak=false){
  // Welded frame with a lower right rim. The mouth is open.
  const local=[],links=[];
  for(let y=-24;y<24;y+=8)local.push(-40,y);
  for(let x=-40;x<40;x+=8)local.push(x,24);
  for(let y=24;y>=-16;y-=8)local.push(40,y);
  for(let i=1;i<local.length/2;i++) if(!leak || i!==11)links.push(i-1,i);
  return {x:254,y:252,angle:0,vx:0,vy:0,omega:0,local,links,radius:50,cargoCount:0};
}
function move(s,b,dx=0,dy=0,turn=0,dt=1/60){
  const prev=[b.x,b.y,b.angle]; b.x+=dx;b.y+=dy;b.angle+=turn;
  b.vx=dx/dt;b.vy=dy/dt;b.omega=turn/dt;
  s.carryFluidStep(b,dt,...prev);
}
function seed(s,b){
  for(let y=20;y>1;y-=1.25)for(let x=-36;x<36;x+=1.25){
    const type=x<0?0:y<10?3:4;
    const i=s.addLiquidParticle(type,b.x+x,b.y+y,0,0,0);if(type)s.castTag(i);
  }
}
function ledger(s,b){
  const counts=Array.from(s.carryFluidCounts(b));
  assert.equal(counts.reduce((sum,n)=>sum+n,0),b.cargoCount);
  let tagged=s.castActive;
  if(b.fluid)for(let i=0;i<b.fluid.n;i++)tagged+=+(!!(b.fluid.code[i]&8));
  for(let i=0;i<s.liquidCount;i++)counts[s.liquidType[i]]++;
  return [...counts,tagged];
}
{
  const s=fixture(),b=bucket(s);
  for(const [x,y,type] of [[0,-21,0],[0,29,0],[46,0,0],[-46,0,4],[0,1,5],[2,3,3],[5,8,0],[8,15,4]]){
    const i=s.addLiquidParticle(type,b.x+x,b.y+y,x,y,0);if(type===4)s.castTag(i);
  }
  s.castStore(244,251,4,s.castParked);s.castStore(326,244,3,s.castParked);
  s.mineralLiquidPark(2,260,267);s.mineralLiquidPark(0,254,202);
  s.rain.parked=[239,246,299,269];
  s.carryFluidLift(b);
  assert.equal(s.liquidCount,5,'the lake, water over the lower rim, and grains stay behind');
  assert.deepEqual(Array.from(s.carryFluidCounts(b)),[2,0,1,1,2]);
  assert.deepEqual(s.rain.parked,[299,269]);
  assert.equal(Object.values(s.castParked).flat().length,3);
  assert.equal(Object.values(s.mineralLiquidParked).flat().length,3);
  assert.equal(s.castActive,1,'the exterior Lumen keeps its tag');
  assert(s.carryFluidSettle(b));assert.equal(s.liquidCount,11);assert.equal(s.castActive,3);
  assert.equal(s.liquidOrigin.slice(0,11).filter(v=>v===3).length,1);
  const i=s.liquidType.indexOf(3);
  assert.equal(s.liquidX[i],256);assert.equal(s.liquidY[i],255);
  assert(Math.abs(s.liquidVX[i]-2)<1e-5 && Math.abs(s.liquidVY[i]-3)<1e-5);
  assert.equal(s.castReleased[i],0,'natural mineral retained');
  const open=bucket(s,true);s.carryFluidLift(open);assert.equal(open.cargoCount,0,'a broken weld drains to the lake');
  console.log('PASS welded shape, different lips, floor hole, exterior lake, live and parked particles');
}
{
  const s=fixture(),b=bucket(s); seed(s,b);
  const total=ledger(s,b);s.carryFluidLift(b);assert(!s.liquidCount);
  const n=b.cargoCount;
  const cx=()=>b.fluid.x.reduce((sum,x)=>sum+x,0)/n;
  const start=cx();
  for(let j=0;j<60;j++)move(s,b,.47*Math.sin(j*Math.PI/60),-.2*Math.sin(j*Math.PI/60));
  assert.equal(b.cargoCount,n,'gentle lift does not eject cargo');
  assert(Math.abs(cx()-start)>.4,'inertial wave moves independently of its vessel');
  assert.deepEqual(ledger(s,b),total);
  b.stowed=true;move(s,b);
  const packed=s.creekPack(s.carryFluidSave(b));
  const loaded={...b,fluid:null,cargoCount:0};s.carryFluidRestore(loaded,s.creekUnpack(packed));
  assert.deepEqual(ledger(s,loaded),total);
  move(s,loaded,470,-260,Math.PI/2);assert.equal(loaded.cargoCount,n);
  loaded.stowed=false;loaded.angle=0;move(s,loaded);
  assert.equal(loaded.cargoCount,n,'stowing across a tunnel does not add fictitious inertia');
  assert.deepEqual(ledger(s,loaded),total);
  s.LIQUID_MAX_PARTICLES=27;
  assert.equal(s.carryFluidSettle(loaded),false);assert.equal(loaded.cargoCount,n-27);
  s.carryFluidLift(loaded);assert.deepEqual(ledger(s,loaded),total);
  s.LIQUID_MAX_PARTICLES=120000;assert(s.carryFluidSettle(loaded));
  assert.deepEqual(ledger(s,loaded),total);assert.equal(loaded.fluid,null);
  console.log('PASS slosh, gentle transport, packed save, deployment, partial settle and immediate re-grab');
}
for(const fps of [60,120]){
  const s=fixture(),b=bucket(s);seed(s,b);
  const start=ledger(s,b);s.carryFluidLift(b);const n=b.cargoCount;
  let partial=false;
  for(let j=0;j<fps*3;j++){
    move(s,b,0,0,j<fps*1.5 ? Math.PI/(fps*1.5) : 0,1/fps);
    if(b.cargoCount>0 && s.liquidCount>0)partial=true;
    if (j%12===0) assert.deepEqual(ledger(s,b),start);
  }
  assert(partial && s.liquidCount>n*.97,'the stream leaves gradually over the lip');
  for(let i=0;i<s.liquidCount;i++)assert(Number.isFinite(s.liquidX[i]+s.liquidY[i]+s.liquidVX[i]+s.liquidVY[i]));
  s.carryFluidSettle(b);assert.deepEqual(ledger(s,b),start);
  s.carryFluidClear(b);assert(!b.cargoCount && !b.fluid);
  console.log('PASS overturned spill at '+fps+' Hz, no lost mass, type or release tag');
}

for(const fps of [60,120]) {
  const s=fixture(),dt=1/fps;
  Object.assign(s,{CARRY_YARD:true,DECK_CENTER_COL:319,SKY_ROWS:4,GRAVITY:600,PLAYER_W:22,PLAYER_H:26,
    world:Array.from({length:40},()=>[]),ORES:{stone:{hp:2},copper:{hp:2},iron:{hp:2},coal:{hp:1}},
    watershedPockets:[],player:{},upgrades:{},forgeStock:{},cam:{},viewW:1280,
    lightingInit(){},resize(){},updateCamera(){}});
  for (const name of ['076-carry-yard','076-carry-motion'])vm.runInContext(src(name),s);
  s.carryYardStart();
  const group=s.carryCluster(s.castMelt.particles[0],true),b=s.carryMake(group.parts,group.links,0);
  s.carryIndex();s.carryFluidLift(b);b.sleep=false;
  assert.equal(b.cargoCount,864,'lift every Lumen parcel including parked edge contacts');
  assert.equal(Object.values(s.castParked).flat().length,414*3,'adjacent Nectar stays in its own bowl');
  const x=b.x,y=b.y;
  function trace(dx,dy,ex,ey,count,time){
    const frames=Math.round(time*fps);
    for(let i=1;i<=frames+.18*fps;i++){
      const t=Math.min(1,Math.round(i*count/frames)/count),q=.5-.5*Math.cos(Math.PI*t);
      const previous=[b.x,b.y,b.angle];
      s.carryMotionStep(b,dt,{x:x+dx+(ex-dx)*q,y:y+dy+(ey-dy)*q,angle:0});
      s.carryProject(b);s.carryIndex();
      s.carryFluidStep(b,dt,...previous);
    }
  }
  trace(0,0,0,-70,35,.61);
  trace(0,-70,86,-75,46,.8);
  assert.equal(b.cargoCount,864,'a measured lift and traverse should keep all the liquid');
  s.carryFluidSettle(b);assert.equal(s.castActive,864);assert.equal(s.liquidCount,864);
  assert(!b.fluid);
  console.log('PASS full yard load lifts, travels and returns at '+fps+' Hz');
}
