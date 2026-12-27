// Compare the worker's serialized code and cloned inputs with the synchronous
// renderer. Set BASE_REF to also check against an earlier revision of the art.
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const file='js/sluice/155-weather.js';
const after=fs.readFileSync(path.join(root,file),'utf8');
function engine(source){return new Function(source+`
  cloudSprites=CLOUD_CLASSES.map(function(C){return Array.from({length:CLOUD_VARIANTS},function(){return {lum:new Uint8ClampedArray(C.tw*C.th),den:new Uint8ClampedArray(C.tw*C.th)};});});
  veilTile={lum:new Uint8ClampedArray(VEIL_TW*VEIL_TH),den:new Uint8ClampedArray(VEIL_TW*VEIL_TH)};
  return {
    pose:function(c,v,phase,wind,travel) { return weatherBuildSprite(CLOUD_CLASSES[c],v,1,1,phase,wind,travel); },
    bake:function(c,v,soft,rim,morph){weatherTune.softness=soft;weatherTune.rimGlow=rim;weather.morph=morph;weatherBakeSprite(c,v);return cloudSprites[c][v];},veil:function(){weatherBakeVeil();return veilTile;}};
`)();}
// Exercise the worker assembled by weatherQueueBake, including its actual
// message format. A missing helper must fail here rather than silently select
// the working synchronous fallback.
class BakeWorker {
  constructor(code) {
    this.dispatch = new Function('postMessage', 'var onmessage;\n' + code + '\nreturn onmessage;')(
      data => { this.onmessage({data}); }
    );
  }
  postMessage(job) { this.dispatch({data: structuredClone(job)}); }
}
const worker = new Function('Worker', 'URL', 'Blob', after + `
  cloudSprites = CLOUD_CLASSES.map(() => Array.from({length:CLOUD_VARIANTS}, () => ({})));
  veilTile = {};
  return {
    classes: CLOUD_CLASSES.length, variants: CLOUD_VARIANTS,
    advance(c,v) {
      const S = cloudSprites[c][v];
      Object.assign(S, {phase:2.125,step:.09375,wind:-.25,travel:-.731});
      weatherTune.softness=weatherTune.rimGlow=1; weather.rollWind=-.375;
      if (!weatherQueueBake(c,v,true) || weatherBakeWorkerFailed) throw Error('Motion job failed');
      return S.next;
    },
    bake(c,v,soft,rim,morph) {
      weatherTune.softness=soft; weatherTune.rimGlow=rim; weather.morph=morph;
      if (!weatherQueueBake(c,v) || weatherBakeWorkerFailed) throw Error('Worker bake failed');
      return c < 0 ? veilTile : cloudSprites[c][v];
    }
  };
`)(BakeWorker, {createObjectURL: blob => blob.code, revokeObjectURL() {}},
  class { constructor(parts) { this.code = parts.join(''); } });
const references = [engine(after)];
if (process.env.BASE_REF) references.push(engine(execFileSync('git',
  ['show', process.env.BASE_REF + ':' + file], {cwd:root,encoding:'utf8'})));
function same(x, y) {
  assert.deepEqual(y.lum,x.lum);
  assert.deepEqual(y.den,x.den);
  assert.deepEqual(y.sides,x.sides);
  assert.deepEqual(y.span,x.span);
}
let checks = 0;
for (const tune of [[1,1,0], [.6,1.7,1.23], [2.4,.12,-4.8]]) {
  for (let c=0; c<worker.classes; c++) for (let v=0; v<worker.variants; v++) {
    const result = worker.bake(c,v,...tune);
    for (const ref of references) same(ref.bake(c,v,...tune), result);
    checks++;
  }
}
// Use a non-zero wind and travel distance so an omitted worker input fails.
for (let c=0; c<worker.classes; c++) for (let v=0; v<worker.variants; v++) {
  const pose = worker.advance(c,v);
  assert.equal(pose.wind,-.25-.094); // Clamp the change in shear between poses.
  assert.equal(pose.travel,-.731+(-.25+pose.wind)*.5*.09375);
  same(references[0].pose(c,v,2.125+.09375,pose.wind,pose.travel),pose);
  checks++;
}
const veil = worker.bake(-1,0,1,1,0);
for (const ref of references) same(ref.veil(), veil);
console.log('PASS: '+checks+' cloud maps and the veil are byte-identical across the tested renderers.');
