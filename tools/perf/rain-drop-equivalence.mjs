// The batched rain loop (rainDropsFall) against the one-drop-at-a-time original: same paths, landings, order
// and random draws, to the last bit. node tools/perf/rain-drop-equivalence.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const REF=process.env.BASE_REF||'82c21e0f6',now=f=>fs.readFileSync('js/sluice/'+f,'utf8'),then=f=>execFileSync('git',['show',REF+':js/sluice/'+f],{encoding:'utf8',maxBuffer:32<<20});
function extract(text,name) {
  const start=text.indexOf('  function '+name+'('),open=text.indexOf('{',start);let depth=1,end=open+1;
  while(depth&&end<text.length){if(text[end]==='{')depth++;else if(text[end]==='}')depth--;end++;}
  assert(start>=0&&depth===0,name);return text.slice(start,end);
}
// The original loop lived inside updateParticleRain.
const old=then('157-particle-rain.js'),oldLoop=old.slice(old.indexOf('    for (var i = rain.drops.length - 1; i >= 0; i--) {\n      var p = rain.drops[i];\n      p.age += dt;'),old.indexOf('    for (var f = rain.impacts.length - 1; f >= 0; f--) {'));
function engine(loop,read) {
  const wind=read('154-wind.js'),physics=read('159-snow-physics.js'),text=read('157-particle-rain.js');
  return new Function(`
    var SKY_ROWS=4,TILE=32,COLS=320,screenW=743,screenH=343,cam={x:400,y:-150},PLAYER_W:0;`.replace('PLAYER_W:0','PLAYER_W=22,PLAYER_H=26')+`
    var LIQUID_CELL=2.5,LIQUID_SNOW_DENSITY=3.2,worldSnowEnabled=true,liquidCount=0,surfacePondBasins=[{top:4}],p4Fan={x:700,y:60,dx:.8,dy:-.6,power:0,reach:215};
    var surfaceWind={current:.31,distance:812.4,age:55.2},rain={cells:{},waterCells:{},drops:[],recycled:0};
    var seed=77,landed=[];var Math=Object.create(globalThis.Math);Math.random=function(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    var world=[];for(var r=0;r<20;r++){world[r]=[];for(var c=0;c<COLS;c++)world[r][c]=(r>=SKY_ROWS&&(c<30||c>32))||(r===2&&c>24&&c<27)?{type:'dirt'}:null;}
    function tileAt(r,c){if(c<0||c>=COLS)return 'wall';if(r<0)return null;var row=world[r];return row?row[c]:null;}
    function liquidWorldSolidAt(x,y){return tileAt(Math.floor(y/TILE),Math.floor(x/TILE))!==null;}
    ${extract(now('156-particle-weather.js'),'particleWeatherHash')}
    ${extract(text,'rainCell')}\n${text.slice(text.indexOf('  var rainContactBounds'),text.indexOf('  function rainUpdatePlow('))}
    function p4WindSpeed(){return surfaceWind.current*60;}
    ${wind.slice(wind.indexOf('  var p4AirX=0,p4AirY=0;'),wind.indexOf("  // The rig's little air line is always available."))}\n${extract(wind,'p4FanForce')}
    ${extract(physics,'snowContactRadius')}\n${extract(physics,'snowTouchesBed')}\n${extract(physics,'snowBedContact')}\n${extract(physics,'snowSupportDistance')}
    var snow={bed:new Map()};snow.bed.snowMinY=Infinity;snow.bed.snowMaxY=-Infinity;
    function liquidLineClear(x0,y0,x1,y1){for(var i=1;i<12;i++)if(liquidWorldSolidAt(x0+(x1-x0)*i/12,y0+(y1-y0)*i/12))return false;return true;}
    function rigHullContains(h,x,y){return x>=h.l&&x<=h.r&&y>=h.t&&y<=h.b&&Math.hypot((x-(h.l+h.r)/2)/(h.r-h.l),(y-(h.t+h.b)/2)/(h.b-h.t))<.5;}
    function rainLand(p,x,y,wet,hit){landed.push([x,y,p.vx,p.vy,wet,hit]);Math.random();return landed.length%19!==0;}
    ${loop?'':extract(text,'rainDropsFall')}
    return {rain,cam,landed,snow,fan:p4Fan,wind:surfaceWind,bounds:rainContactBounds,draws:function(){return seed;},
      fall:function(dt,hull){var surf=SKY_ROWS*TILE;${loop||'rainDropsFall(dt,hull,surf);'}}};
  `)();
}
let seed=5;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296),a=engine(oldLoop,then),b=engine('',now);let checks=0,hits=0;
for(let trial=0;trial<30;trial++) {
  const drops=Array.from({length:500},()=>({x:3+random()*(trial%5===4?10200:1500),y:-480+random()*760,vx:(random()-.5)*160,vy:300+random()*500,size:random(),age:random()*21}));
  const wet={};for(let n=0;n<(trial%3)*80;n++)wet[(16+Math.floor(random()*8))*1708+70+Math.floor(random()*140)]=1+Math.floor(random()*8);
  const pile=Array.from({length:trial%4*80},()=>[420+random()*500,128-random()*22]);
  for(const f of [a,b]) {
    f.rain.drops=structuredClone(drops);f.landed.length=0;f.rain.recycled=0;f.rain.cells={...wet};const keys=Object.keys(wet).map(Number);
    f.bounds.cells=f.rain.cells;f.bounds.min=keys.length?Math.min(...keys):Infinity;f.bounds.max=keys.length?Math.max(...keys):-Infinity;f.fan.power=trial%4===1?.7:0;
    f.snow.bed=new Map();f.snow.bed.snowMinY=Infinity;f.snow.bed.snowMaxY=-Infinity;for(const [x,y] of pile){const k=Math.floor(y/2.5)*4097+Math.floor(x/2.5);if(!f.snow.bed.has(k))f.snow.bed.set(k,[]);f.snow.bed.get(k).push(x,y);f.snow.bed.snowMinY=Math.min(f.snow.bed.snowMinY,y);f.snow.bed.snowMaxY=Math.max(f.snow.bed.snowMaxY,y);}
  }
  for(let frame=0;frame<40;frame++) {
    const dt=[1/30,1/60,1/144,1/20][trial%4],hull=trial%6===5?null:{l:680+frame*3,r:704+frame*3,t:70,b:98};
    for(const f of [a,b]){f.wind.distance+=.3;f.wind.age+=dt;f.cam.x=400+frame*4;f.fall(dt,hull);}
    assert.deepEqual(b.rain.drops,a.rain.drops,`${trial}/${frame} drops and order`);assert.deepEqual(b.landed,a.landed);assert.equal(b.rain.recycled,a.rain.recycled);assert.equal(b.draws(),a.draws());checks++;
  }
  hits+=a.landed.length;
}
assert(hits>3000);console.log(`PASS ${checks} rain passes are bit-identical (${hits} landings).`);
if(process.env.BENCH==='1')for(const [n,f] of [['original',a],['batched',b]]){const t=[];for(let run=0;run<9;run++){f.rain.drops=Array.from({length:500},(_,i)=>({x:420+i,y:-400+(i%300),vx:10,vy:700,size:(i%7)/7,age:0}));f.rain.cells={};f.bounds.cells=f.rain.cells;f.bounds.min=Infinity;const s=performance.now();for(let k=0;k<100;k++){f.fall(1/30,null);for(const d of f.rain.drops)d.y-=24;}t.push((performance.now()-s)/100);}console.log(n,t.sort((p,q)=>p-q)[4].toFixed(3)+' ms for 500 drops at 30 fps');}
