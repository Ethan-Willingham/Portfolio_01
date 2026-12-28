// Compare draw geometry and ordering to the v29.10.5 painter without a browser.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = name => readFileSync(new URL('js/sluice/' + name, root), 'utf8');
const reference = name => execFileSync('git',
  ['show', (process.env.BASE_REF || 'dc164ba89') + ':js/sluice/' + name], {cwd:root, encoding:'utf8'});

function tracks(source) {
  const draw = new Function('ctx', 'a', 'dir', 'PLAYER_W',
    read('330-legacy-shop.js').match(/  function roundRect\([\s\S]*?\n  }/)[0] +
    source + '\n drawPlayerTracks(ctx, a, dir, "track");');
  let rotations = 0;
  function frame(travel, frameTravel, dir) {
    const stack = [], ops = [];
    let path;
    const ctx = {
      x:0, y:0, flip:1, angle:0, globalAlpha:.6,
      save() { stack.push({...this}); }, restore() { Object.assign(this, stack.pop()); },
      translate(x, y) { this.x += x * this.flip; this.y += y; },
      scale(x) { this.flip *= x; }, rotate(a) { rotations++; this.angle += a; },
      beginPath() { path = []; }, closePath() { path.push('Z'); },
      moveTo(...p) { path.push('M', ...p); }, lineTo(...p) { path.push('L', ...p); },
      quadraticCurveTo(...p) { path.push('Q', ...p); }, arc(...p) { path.push('A', ...p); },
      fill() { ops.push([this.fillStyle, path]); },
      stroke() { ops.push([this.strokeStyle, this.lineWidth, path]); },
      fillRect(x, y, w, h) {
        // A solid rectangle is invariant under a half turn. Compare centers
        // and doubled angles to include the lower tread's original rotation.
        x += w / 2; y += h / 2;
        const c = Math.cos(this.angle), s = Math.sin(this.angle);
        const geometry = [this.x + this.flip * (c*x - s*y), this.y + s*x + c*y,
          Math.cos(this.angle*2), Math.sin(this.angle*2)].map(v => Math.round(v*1e8) || 0);
        ops.push([this.fillStyle, this.globalAlpha, w, h, ...geometry]);
      }
    };
    draw(ctx, {travel, frameTravel, roadAngle:travel/1.65}, dir, 22);
    assert.equal(stack.length, 0);
    return ops;
  }
  return {frame, rotations:() => rotations};
}

function walls(load) {
  const source = load('170-render-station-decor.js');
  const main = load('140-render-maindraw.js');
  let transforms = 0;
  const patterns = {}, cam = {};
  const pattern = name => patterns[name] ||= {name, setTransform(m) { transforms++; this.matrix = [m.e, m.f]; }};
  let composites = 0, ops, pixels, restore;
  const g = {
    globalCompositeOperation:'source-over',
    clearRect() { pixels = []; composites++; },
    setTransform(...m) { this.matrix = m; },
    fillRect(...rect) { pixels.push([this.globalCompositeOperation, this.fillStyle.name,
      this.fillStyle.matrix, this.matrix, rect]); }
  };
  const document = {createElement:() => ({width:300, height:150, getContext:() => g,
    addEventListener(event, fn) { if (event === 'contextrestored') restore = fn; }})};
  const ctx = {
    createPattern:pattern, getTransform:() => cam, save() {}, restore() {},
    fillRect(...rect) { ops.push([this.fillStyle.name, this.fillStyle.matrix, rect]); },
    drawImage(c, ...rect) { ops.push([pixels, rect]); }
  };
  const stack = ['topsoil','subsoil','deepcrust','permafrost'].map((name,i) =>
    ({name,minDepth:i*60,maxDepth:(i+1)*60}));
  const draw = new Function('cam','ctx','document','getBiomeWallBlendMask','camLayerStack',
    'var TILE=32, SKY_ROWS=4, SURFACE_BANK_EDGE_DEPTH=12, SURFACE_TRANSITION_DEPTH=32, PERF_DISABLE_CAVE_WALLS=false;' +
    'function DOMMatrix(m) { this.e=m?.[4] || 0; this.f=m?.[5] || 0; } function getBiomeWallPattern(n){return n;}' +
    source.slice(source.indexOf('  var BIOME_WALL_PARALLAX_X'), source.indexOf('  var biomeWallCache')) +
    source.slice(source.indexOf('  var biomeWallFillCache'), source.indexOf('  function newBiomeWallCanvas')) +
    source.slice(source.indexOf('  var BIOME_WALL_BLEND_DEPTH'), source.indexOf('  function getBiomeWallBlendMask')) +
    source.match(/  function drawRockWallTransitions[\s\S]*?\n  }/)[0] +
    main.match(/  function drawUndergroundBackground[\s\S]*?\n  }/)[0] +
    'var screenW; return function(x,y,w){screenW=w;drawUndergroundBackground(x,x+w,y,y+500,128);};'
  )(cam,ctx,document,pattern,()=>stack);
  function frame(x,y,a=1.25,shake=0,width=960,lost=false) {
    if (lost) { pixels = []; restore?.(); }
    Object.assign(cam, {x,y,a,e:-x*a + shake,f:-y*a + shake});
    ops = [];
    draw(x,y,width);
    assert(ops.length >= 3);
    return ops;
  }
  return {frame, composites:() => composites, transforms:() => transforms};
}

const before = tracks(reference('210-player.js')), after = tracks(read('210-player.js'));
for (const dir of [-1,1]) for (const travel of [0, .001, 1.53, 12.8, 12.8+Math.PI*2.65, 31.9, 42.25]) {
  for (const speed of [-3,-.75,0,.3,.6,3])
    assert.deepEqual(after.frame(travel,speed,dir), before.frame(travel,speed,dir));
}
assert(after.rotations() < before.rotations() / 2);
const old = walls(reference), next = walls(read);
for (const view of [[5643,1829], [5643.125,1829], [5643.125,1829.1], [5643.125,1829.1,1.25,.1],
    [5643,1829,1.7], [5643,1829,1.7,0,1400], [5643,1829,1.7,0,1400,true],
    [5400,1550], [5400,2100], [5400,3880], [5400,5800], [5400,1829]]) {
  for (const args of [view,view.slice(0,5)]) assert.deepEqual(next.frame(...args),old.frame(...args));
}
assert.equal(next.composites(), old.composites() / 2);
assert(next.transforms() < old.transforms() / 2);
console.log('PASS transforms', old.transforms(), '->', next.transforms(), 'rotations', before.rotations(), '->', after.rotations(),
  'wall composites', old.composites(), '->', next.composites());
