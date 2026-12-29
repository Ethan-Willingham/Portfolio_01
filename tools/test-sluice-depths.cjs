// Run with node tools/test-sluice-depths.cjs. No browser or saved game required.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const load = name => fs.readFileSync(path.join(__dirname, '../js/sluice', name + '.js'), 'utf8');
function routine(name, match) {
  const source = load(name);
  const start = source.indexOf('  function ' + match + '(');
  assert(start >= 0, match);
  return source.slice(start, source.indexOf('\n  }', start)+4);
}
const COLS = 640, SKY_ROWS = 4, bottom = SKY_ROWS+1200;
const bedrock = Object.freeze({type:'bedrock', hp:999999});
const minerals = {};
for (const m of load('010-constants').matchAll(/^    (\w+):\s*\{[^\n]*?hp:\s*(\d+)/gm)) minerals[m[1]] = {type:m[1],hp:Number(m[2])};
const sim = vm.createContext({
  COLS, SKY_ROWS, TOTAL_ROWS:1412, ORES:minerals, STONE_PROTO:minerals.stone, DIRT_PROTO:minerals.dirt,
  lightArr:new Uint8Array((bottom+2)*COLS),
  tileAt:(r,c)=>sim.world[r][c],
  valleyPool:(x,d,w,h)=>sim.valley.pools.push([x,d+SKY_ROWS,w,h]),
  solidAt:()=>false, TILE:32, PLAYER_W:22, PLAYER_H:26
});
vm.runInContext([
  routine('115-hollows','hollowSeed'), routine('100-render-terrain','tileHash01'),
  load('119-deeps'), load('314-valley-chart')
].join('\n'),sim);
const cell=(x,d)=>sim.world[d+SKY_ROWS][x];
function verify(seed) {
  sim.world=Array.from({length:1412},()=>Array(COLS).fill(bedrock));
  sim.hollowMapSeed=seed;
  sim.valley={pools:[],sites:[],found:{}};
  // An old mine crossing the proposed access shaft, including a damaged
  // cell, untouched ore and an already opened pocket.
  const old=[null,minerals.platinum,{type:'dirt',hp:1,bore:{progress:.4}}];
  old.forEach((t,i)=>sim.world[413][319+i]=t);
  sim.deepLayout(true,true);
  old.forEach((t,i)=>assert.equal(sim.world[413][319+i],t));
  assert(sim.world[bottom].every(t=>t===bedrock),'world has a closed floor');
  for(let y=550;y<620;y++) for(let x=8;x<=55;x++) assert.equal(cell(x,y),bedrock,'bath room stays separate');
  for(const site of sim.valley.sites){
    assert(!cell(site.x,site.d-1)&&cell(site.x,site.d),'stable landing at '+site.label);
  }
  for(const [x,r,w,h] of sim.valley.pools)for(let i=0;i<w;i++){
    for(let j=0;j<h;j++)assert.equal(sim.world[r+j][x+i],null);
    assert(sim.world[r+h][x+i],'sealed reservoir '+[x+i,r+h,seed]);
  }
  assert.equal(cell(352,875).type,'diamond');
  assert.equal(cell(352,876),null);
  for(let d=1168;d<1200;d++)assert.equal(cell(331,d),null,'fall between the ledges');
  // Traverse mineable rock with a fully equipped drill, with no explosives.
  const queue=new Int32Array((bottom+1)*COLS),seen=new Uint8Array(queue.length);
  let n=1;
  queue[0]=(SKY_ROWS+400)*COLS+319;seen[queue[0]]=1;
  for(let i=0;i<n;i++){
    const a=queue[i];
    for(const id of [a-1,a+1,a-COLS,a+COLS]){
      if(seen[id])continue;
      const t=sim.world[Math.floor(id/COLS)][id%COLS];
      if(t&&(t.type==='barrier'||t.type==='bedrock'))continue;
      seen[id]=1;queue[n++]=id;
    }
  }
  for(const site of sim.valley.sites)assert(seen[(site.d+SKY_ROWS-1)*COLS+site.x],site.label+' has a route without charges');
  assert(seen[(bottom-1)*COLS+331]);
  // Rebuild the metadata as on reload, leaving a new cut untouched.
  sim.world[bottom-1][310]=null;
  sim.valley={pools:[],sites:[],found:{}};
  sim.deepLayout(false,false);
  assert.equal(cell(310,1199),null);
}
for(let i=0;i<12;i++)verify(Math.imul(0x9e3779b1,i+1));
for(let r=300;r<321;r++){sim.world[r][212]=null;sim.lightArr[r*COLS+212]=1}
assert.equal(sim.valleyNextLanding({x:212,d:300}).d,321-SKY_ROWS);
sim.lightArr[315*COLS+212]=0;
assert.equal(sim.valleyNextLanding({x:212,d:300}),null,'do not ride into unexplored air');
console.log('12 deep layouts passed. Old cuts, basins, drill-only routes, winch recovery, crossing and the 1,200 m floor.');
