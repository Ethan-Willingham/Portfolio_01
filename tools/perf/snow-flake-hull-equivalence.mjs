// The batched flake loop (snowFlakesFall) against the one-flake-at-a-time original it replaced: same
// positions, velocities, order, landings and random draws, to the last bit. BENCH=1 times both.
// node tools/perf/snow-flake-hull-equivalence.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const REF=process.env.BASE_REF||'82c21e0f6'; // v29.13.0, the last release with the original loop
const now=f=>fs.readFileSync('js/sluice/'+f,'utf8'),then=f=>execFileSync('git',['show',REF+':js/sluice/'+f],{encoding:'utf8',maxBuffer:32<<20});
function extract(text,name) {
  const start=text.indexOf('  function '+name+'('),open=text.indexOf('{',start);let depth=1,end=open+1;
  while(depth&&end<text.length){if(text[end]==='{')depth++;else if(text[end]==='}')depth--;end++;}
  assert(start>=0&&depth===0,name);return text.slice(start,end);
}
function engine(read) {
  const wind=read('154-wind.js'),physics=read('159-snow-physics.js'),air=read('159-snow-air.js'),rainText=read('157-particle-rain.js'),dynamics=now('210-player.js');
  const env={window:{location:{search:''}},performance,perfLive:{enabled:false},playPerfActive:false,cam:{x:300,y:-180},screenW:900,screenH:343,
    SKY_ROWS:4,TILE:32,COLS:320,TOTAL_ROWS:500,PLAYER_W:22,PLAYER_H:26,LIQUID_CELL:2.5,LIQUID_SNOW_DENSITY:3.2,GRAVITY:600,SNOW_RATE:0,
    SNOW_FLAKE_CAP:5400,SNOW_MASS_CAP:120000,LIQUID_MAX_PARTICLES:65536,SNOW_ACTIVE_CAP:36000,RAIN_ORIGIN:3,liquidCount:0,
    rain:{cells:{},waterCells:{},intensity:0,parked:[],waterCount:0},liquidWGPU:{simActive:true},surfacePondBasins:[{top:4}],
    surfaceWind:{current:.31,distance:812.4,age:55.2},player:{x:550,y:80,vx:0,vy:0,squash:0,dir:1,thrustSpool:1,bodyTiltRender:0},gameWon:false};
  return new Function(...Object.keys(env),`
    var drilling=false,_pfxLandAge=0,_pfxLandDip=0,playerBodyScaleValue={x:1,y:1};
    var seed=77,Math=Object.create(globalThis.Math);Math.random=function(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    var world=[];for(var r=0;r<12;r++){world[r]=[];for(var c=0;c<COLS;c++)world[r][c]=r>=SKY_ROWS||(r===3&&c>24&&c<27)||(r===1&&c===20)?{type:'dirt'}:null;}
    function tileAt(r,c){if(c<0||c>=COLS)return 'wall';if(r<0)return null;var row=world[r];return row?row[c]:null;}
    function liquidWorldSolidAt(x,y){var t=tileAt(Math.floor(y/TILE),Math.floor(x/TILE));return t!==null;}
    ${extract(dynamics,'playerBodyScale')}\n${extract(dynamics,'playerFxLandOffset')}\n${now('069-rig-hull.js')}
    ${extract(now('156-particle-weather.js'),'particleWeatherHash')}
    function particleWeatherState(){return {strength:0};}function particleWeatherRect(){return {left:0,right:1200,top:-300,bottom:128};}
    function particleWeatherField(){}function rainCatchLakes(){}
    ${extract(rainText,'rainCell')}\n${rainText.slice(rainText.indexOf('  var rainContactBounds'),rainText.indexOf('  function rainUpdatePlow('))}
    function p4WindSpeed(){return surfaceWind.current*60;}
    ${wind.slice(wind.indexOf('  var p4AirX=0,p4AirY=0;'),wind.indexOf("  // The rig's little air line is always available."))}
    ${air.slice(air.indexOf('  var snowAir = {'),air.indexOf('  function snowAirBilerp('))}
    var snowAirSample=[0,0,0];${extract(air,'snowAirAt')}
    ${physics}
    var landed=[];updateSnowAir=function(){};snowScan=function(){};snowSupportJobStep=function(){};snowTemperature=function(){return -4;};
    snowParticle=function(x,y,vx,vy){landed.push([x,y,vx,vy]);Math.random();if(landed.length%3)snowInsertContact(snow.bed,x,y);return landed.length%17!==0;};
    var store=snowStore;snowStore=function(x,y,vx,vy){landed.push(['parked',x,y,vx,vy]);return store(x,y,vx,vy);};
    return {snow,snowAir,player,rain,landed,cam,wind:surfaceWind,bounds:rainContactBounds,update:updateSnow,draws:function(){return seed;},
      control:function(frame,won){gameWon=won;_pfxLandAge=(frame%23)*.01;_pfxLandDip=(frame%3)*2;drilling=frame%11===0;}};
  `)(...Object.values(env));
}
let seed=394;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const a=engine(then),b=engine(now);let checks=0,touched=0;
for(let trial=0;trial<28;trial++) {
  const flakes=Array.from({length:trial%7===6?1500:420},()=>({x:3+random()*(trial%5===4?10200:1300),y:-300+random()*425,vx:(random()-.5)*150,vy:(random()-.1)*120,size:random(),phase:random()*6,...(random()<.04?{physical:true}:{})}));
  const field=Array.from({length:64*64*4},()=>(random()-.5)*(trial%2?240:30)),wet={};for(let n=0;n<(trial%3)*60;n++)wet[(12+Math.floor(random()*8))*1708+60+Math.floor(random()*120)]=1+Math.floor(random()*5);
  const pile=Array.from({length:trial%4*90},()=>[320+random()*500,128-random()*26]);
  for(const f of [a,b]) {
    f.snow.grains=structuredClone(flakes);f.snow.parked.length=0;f.landed.length=0;f.snow.time=0;
    f.snow.bed=new Map();f.snow.bed.snowMinY=Infinity;f.snow.bed.snowMaxY=-Infinity;for(const [x,y] of pile){const k=Math.floor(y/2.5)*4097+Math.floor(x/2.5);if(!f.snow.bed.has(k))f.snow.bed.set(k,[]);f.snow.bed.get(k).push(x,y);f.snow.bed.snowMinY=Math.min(f.snow.bed.snowMinY,y);f.snow.bed.snowMaxY=Math.max(f.snow.bed.snowMaxY,y);}
    f.rain.cells={...wet};const keys=Object.keys(wet).map(Number);f.bounds.cells=trial%6===5?null:f.rain.cells;f.bounds.min=keys.length?Math.min(...keys):Infinity;f.bounds.max=keys.length?Math.max(...keys):-Infinity;
    f.snowAir.active=trial%3!==0;f.snowAir.x=200;f.snowAir.y=-260;f.snowAir.field.set(field);
  }
  for(let frame=0;frame<50;frame++) {
    const dt=[1/30,1/60,1/144,1/20][trial%4];
    for(const f of [a,b]) {
      Object.assign(f.player,{x:550+frame*.7,y:80-frame*.1,vy:Math.sin(frame*.1)*350,squash:frame%8===0?.3:0,dir:frame%9<4?-1:1,bodyTiltRender:Math.sin(frame*.15)*.35});
      f.wind.distance+=.3;f.wind.age+=dt;f.control(frame,trial===23);f.update(dt,0);
    }
    assert.deepEqual(b.snow.grains,a.snow.grains,`${trial}/${frame} flake states and order`);
    assert.deepEqual(b.landed,a.landed,`${trial}/${frame} contacts`);assert.deepEqual(b.snow.parked,a.snow.parked);assert.equal(b.draws(),a.draws());checks++;
  }
  touched+=a.landed.length;
}
assert(touched>2000,'enough flakes landed to mean something');
console.log(`PASS ${checks} flake passes are bit-identical through wind, jets, rig, ledges, water, snow beds and the view's edge (${touched} landings).`);
if(process.env.BENCH==='1')for(const [name,f] of [['original',a],['batched',b]]){const t=[];for(let run=0;run<9;run++){f.snow.grains=Array.from({length:750},(_,i)=>({x:320+i,y:-400+(i%300),vx:10,vy:53,size:(i%7)/7,phase:0}));f.snow.bed=new Map();const s=performance.now();for(let n=0;n<200;n++)f.update(1e-4,0);t.push((performance.now()-s)/200);}console.log(name,t.sort((p,q)=>p-q)[4].toFixed(3)+' ms for 750 flakes');}
