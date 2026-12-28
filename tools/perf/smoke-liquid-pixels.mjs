// Test the real smoke field encoder, substituting a recorder for the GL texture.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const file='js/sluice/190-smoke-webgl.js';
const ref=process.env.BASE_REF || 'dc164ba89';
function encoder(src) {
  const events=[];
  const noop=()=>{};
  const gl={activeTexture:noop,createTexture:()=>({}),bindTexture:noop,texParameteri:noop,pixelStorei:noop,
    texImage2D:()=>events.push('allocate'),texSubImage2D:()=>events.push('update')};
  const section=(from,to)=>{const a=src.indexOf(from),b=src.indexOf(to,a);assert(a>=0&&b>a);return src.slice(a,b);};
  return new Function('gl','events','var ready=true;'+section('var liquidTexture =','// --- WebGL context')+
    section('function setLiquidField (','function bindLiquidField (')+
    'return {set:setLiquidField,events,read:function(){return [liquidActive,liquidFieldW,liquidFieldH,liquidPixels];}};')(gl,events);
}
const original=encoder(execFileSync('git',['show',ref+':'+file],{encoding:'utf8'}));
const current=encoder(fs.readFileSync(file,'utf8'));
let state=12209;
const random=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
const series=(scale,base=0)=>Float32Array.from({length:12000},()=>scale*random()+base);
const x=series(540,60),y=series(120,35),u=series(2400,-1200),v=series(850,-260);
const frozen=Uint8Array.from(x,()=>random()>.85);
x[0]=NaN;u[9]=Infinity;
for(let n=0;n<80;n++) {
  const args=[x,y,u,v,n%4===0?30:x.length,n*6,-20,n<20?375:1280,n<20?266:960,.64,frozen];
  original.set(...args);current.set(...args);
  assert.deepEqual(current.read(),original.read(),'exact packed pixels, frame '+n);
}
current.events.length=0;
for(const ox of [3000,0,1])current.set(x,y,u,v,x.length,ox,20,480,300,.64,frozen);
assert.deepEqual(current.events,['allocate','update'],'resize during dry frame applies at first wet frame');
console.log('PASS 80 exact smoke textures, moving water, sparse spray and offscreen resize');
