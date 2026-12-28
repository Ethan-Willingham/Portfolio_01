// Snow stored outside the view: the column index, handing grains back, and thawing a long-played world a share at a time.
// node tools/test-snow-store.cjs
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(path.join(__dirname, '../js/sluice/159-snow-physics.js'), 'utf8');
function game(seed) {
  const c = vm.createContext({ console, performance, window: { location: { search: '' } } });
  vm.runInContext(`var Math2=Math,seed=${seed};Math=Object.create(Math2);Math.random=function(){seed=(Math2.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    var COLS=320,TILE=32,SKY_ROWS=4,TOTAL_ROWS=1412,LIQUID_CELL=2.5,LIQUID_SNOW_DENSITY=3.2,SNOW_ACTIVE_CAP=36000,SNOW_MASS_CAP=120000,SNOW_FLAKE_CAP=5400,LIQUID_MAX_PARTICLES=65536,RAIN_STORAGE_CAP=1e9,RAIN_ORIGIN=3,LIQUID_OPS_MAX=2e6;
    var liquidCount=0,liquidMutationSeq=0,liquidOps=[],liquidOpsOverflow=false,cam={x:3000,y:-180},screenW=743,screenH=343,player={vx:0,vy:0},liquidWGPU={simActive:true,readbackApplyGen:1};
    ['X','Y','VX','VY','G00','G01','G10','G11'].forEach(function(k){this['liquid'+k]=new Float64Array(65536);},this);liquidType=new Uint8Array(65536);liquidOrigin=new Uint8Array(65536);liquidSleeping=new Uint8Array(65536);liquidRestFrames=new Uint8Array(65536);
    var rain={waterCells:{},cells:{},waterCount:0,parked:[]},rainContactBounds={cells:null};function rainCell(x,y){return Math.floor(y/6)*1708+Math.floor(x/6);}function rainWaterCount(k){return rain.waterCells[k]||0;}
    function particleWeatherState(){return {time:0};}function liquidToolSync(){}function snowAirReset(){}function liquidWorldSolidAt(x,y){return y>=128;}
    function addLiquidParticle(t,x,y,vx,vy,o){if(liquidCount>=65536)return -1;var i=liquidCount++;liquidType[i]=t;liquidX[i]=x;liquidY[i]=y;liquidVX[i]=vx;liquidVY[i]=vy;liquidOrigin[i]=o;liquidMutationSeq++;return i;}
    function removeLiquidParticle(i){var n=--liquidCount;[liquidX,liquidY,liquidVX,liquidVY,liquidType,liquidOrigin].forEach(function(a){a[i]=a[n];});liquidMutationSeq++;}
    ${source}
    snowReset(true);snowSupportJobStart=function(){};`, c);
  return x => vm.runInContext(x, c);
}
const g = game(41);
g(`for(var i=0;i<60000;i++)snowStore(3+Math.random()*10230,127-Math.random()*Math.random()*30,0,0);`);
const sound = () => g(`(function(){var S=snowColumns,n=snow.parked.length/4,seen=0;if(S.count!==n)return 'count '+S.count+' '+n;for(var c=0;c<COLS;c++)for(var k=S.head[c],b=-1;k>=0;b=k,k=S.next[k]){seen++;if(S.prev[k]!==b)return 'link '+k;if(Math.floor(snow.parked[k*4]/TILE)!==c)return 'column '+k;}return seen===n?'ok':'seen '+seen+' of '+n;})()`);
assert.strictEqual(sound(), 'ok');
// Fly, stop, turn back. Everything near the view is in the solver, everything else is stored, nothing is lost.
let x = 3000, handed = 0;
for (let step = 0; step < 400; step++) {
  x = Math.max(0, Math.min(9400, x + 35 * Math.sin(step * .02) + (step % 97 === 0 ? 1500 : 0)));
  g(`cam.x=${x};liquidWGPU.readbackApplyGen++;snowScan(1/30,.12,true);`);
  if (step % 97 < 18) continue; // a long jump takes a few turns to fill in
  const r = g(`(function(){var m=snowMargin(),near=0,far=0;for(var j=0;j<snow.parked.length;j+=4){var px=snow.parked[j],py=snow.parked[j+1];if(px>cam.x-m&&px<cam.x+screenW+m&&py>cam.y-m&&py<cam.y+screenH+m)near++;}
    for(var i=0;i<liquidCount;i++)if(!snowVisible(liquidX[i],liquidY[i]))far++;return [near,far,liquidCount+snow.parked.length/4];})()`);
  assert.deepStrictEqual(Array.from(r), [0, 0, 60000], 'step ' + step); handed++;
  if (step % 40 === 0) assert.strictEqual(sound(), 'ok');
}
// A list filled behind the index's back, and a new world, both rebuild it.
g(`snow.parked.push(500,120,0,0);cam.x=9000;snowScan(1/30,.12,true);`); assert.strictEqual(sound(), 'ok');
g(`snowReset(true);liquidCount=0;for(var i=0;i<60001;i++)snowStore(3+Math.random()*10230,120,0,0);`); assert.strictEqual(sound(), 'ok');
// A mild spell melts far snow at the same pace however much there is, a share at a time.
for (const n of [500, 6000, 80000]) {
  const t = game(7 + n); t(`for(var i=0;i<${n};i++)snowStore(5000+Math.random()*5000,120,0,0);snow.temperature=4;cam.x=0;`);
  let most = 0;
  for (let s = 0; s < 250; s++) { const before = t('snow.melted'); t(`snowScan(1/30,.12,true);`); most = Math.max(most, t('snow.melted') - before); }
  const left = t('snow.parked.length/4') / n, expect = Math.exp(-4 * .007 * 250 * .12);
  assert(Math.abs(left - expect) < (n < 1000 ? .06 : .02), n + ' grains: ' + left.toFixed(3) + ' left, ' + expect.toFixed(3) + ' expected');
}
console.log('PASS stored snow: ' + handed + ' views handed back exactly, index sound, thaw pace unchanged for 500 to 80,000 grains');
