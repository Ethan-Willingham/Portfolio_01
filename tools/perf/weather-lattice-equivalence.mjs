// The numbered weather lattice against the text-keyed original: same flakes, in the same order, at the
// same moments, and the same save. Moving views, changing storms, scooped flakes, mines, saves mid-storm.
// node tools/perf/weather-lattice-equivalence.mjs
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const file='js/sluice/156-particle-weather.js',now=fs.readFileSync(file,'utf8'),then=execFileSync('git',['show',(process.env.BASE_REF||'82c21e0f6')+':'+file],{encoding:'utf8'});
function engine(text) {
  const env={cam:{x:900,y:-250},screenW:743,screenH:343,SKY_ROWS:4,TILE:32,COLS:320,introPhase:'done'};
  return new Function(...Object.keys(env),`${text}
    return {cam,state:particleWeatherState(),save:particleWeatherSave,restore:particleWeatherRestore,field:particleWeatherField,phase:function(p){introPhase=p;},
      rect:function(){return {left:Math.max(3,cam.x-160),right:Math.min(COLS*TILE-3,cam.x+screenW+160),top:Math.max(cam.y-160,-1536),bottom:Math.min(120,cam.y+screenH+160)};}};`)(...Object.values(env));
}
let seed=9;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
let refreshes=0,spawned=0;
for(let trial=0;trial<24;trial++) {
  const sims=[engine(then),engine(now)].map(e=>({e,parts:[],log:[],gone:0}));const rain=trial%3===2,speeds=rain?[480,645,810]:[38,50,62],density=rain?760/(1100*645):345/(1100*53);
  const run=(t,f)=>{for(const s of sims)f(s);};let vx=0,vy=0;
  for(const s of sims)s.e.phase('loading');
  for(let frame=0;frame<260;frame++) {
    if(frame===2)run(0,s=>s.e.phase('done'));
    if(random()<.03){vx=(random()-.5)*900;vy=(random()-.5)*700;}if(random()<.02)vx=vy=0;
    const dt=[1/60,1/30,1/20,1/120][trial%4],level=random()<.02?0:.35+.6*Math.abs(Math.sin(frame*.021+trial)),wind=30*Math.sin(frame*.03),cap=trial%5===4?300:5400,drop=random(),scoop=random();
    for(const s of sims) {
      s.e.cam.x=Math.max(0,Math.min(9400,s.e.cam.x+vx*dt));s.e.cam.y=Math.max(-1500,Math.min(400,s.e.cam.y+vy*dt));const before=s.log.length;
      s.e.field(s.e.state,s.e.rect(),s.parts,density,cap,level,wind,speeds,dt,(x,y,size,phase)=>{s.log.push([frame,x,y,size,phase]);if(s.log.length%23===0)return null;const p={x,y,size,vx:0,vy:speeds[0]};s.parts.push(p);return p;},p=>{s.gone++;});
      for(const p of s.parts){p.x+=wind*dt;p.y+=p.vy*dt;}
      if(scoop<.1&&s.parts.length)s.parts.splice(Math.floor(drop*s.parts.length),1);
      for(let i=s.parts.length-1;i>=0;i--)if(s.parts[i].y>124){s.parts[i]=s.parts[s.parts.length-1];s.parts.pop();}
      if(s===sims[1]&&s.log.length>before)refreshes++;
    }
    assert.equal(sims[1].log.length,sims[0].log.length,`${trial}/${frame} number of flakes`);assert.equal(sims[1].gone,sims[0].gone);
    if(frame%67===66) {
      const [x,y]=sims.map(s=>JSON.stringify(s.e.save(s.e.state)));assert.equal(y,x,`${trial}/${frame} save`);
      // A reload brings back the same storm. Old saves and new ones read alike.
      for(const s of sims){s.e.state=s.e.restore(JSON.parse(x));assert.equal(JSON.stringify(s.e.save(s.e.state)),x);
        s.parts=s.parts.map(p=>{const q={x:p.x,y:p.y,size:p.size,vx:0,vy:p.vy};if(p.weatherKey!==undefined){q.weatherKey=p.weatherKey;q.weatherRank=p.weatherRank;}if(p.weatherLayer!==undefined){q.weatherLayer=p.weatherLayer;q.weatherCol=p.weatherCol;q.weatherRow=p.weatherRow;q.weatherRank=p.weatherRank;}return q;});}
    }
  }
  assert.deepEqual(sims[1].log,sims[0].log,`${trial} every flake, in order`);
  assert.deepEqual(sims[1].parts.map(p=>[p.x,p.y,p.weatherRank,p.weatherLayer===undefined?undefined:p.weatherLayer+':'+p.weatherCol+':'+p.weatherRow]),sims[0].parts.map(p=>[p.x,p.y,p.weatherRank,p.weatherKey]));spawned+=sims[0].log.length;
}
assert(spawned>20000&&refreshes>1500);
console.log(`PASS ${spawned} flakes over ${refreshes} refreshes, identical order, positions and saves.`);
if(process.env.BENCH==='1')for(const [name,text] of [['text keys',then],['numbers',now]]){const e=engine(text),parts=[],t=[];for(let i=0;i<400;i++){e.cam.x+=2;const s=performance.now();e.field(e.state,e.rect(),parts,345/(1100*53),5400,.9,20,[38,50,62],.11,(x,y,size)=>{const p={x,y,size,vx:0,vy:50};parts.push(p);return p;},()=>{});t.push(performance.now()-s);for(const p of parts)p.y+=5;for(let k=parts.length-1;k>=0;k--)if(parts[k].y>124){parts[k]=parts[parts.length-1];parts.pop();}}console.log(name,t.sort((a,b)=>a-b)[200].toFixed(3)+' ms a refresh, '+parts.length+' flakes');}
