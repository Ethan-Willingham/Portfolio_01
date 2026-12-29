// node tools/sluice-darkness-check.mjs
// Exercise the live connectivity, overlay bytes and terrain culling without a GPU.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = file => readFileSync(new URL('../js/sluice/' + file + '.js', import.meta.url), 'utf8');
const rows = 32, cols = 41, sky = 4;
const world = Array.from({length: rows}, (_, r) => Array(cols).fill(r < sky ? null : 'stone'));
const motion = {matches:false};
let uploads = 0;
const paint = {
  createImageData(width, height) { return {width, height, data: new Uint8ClampedArray(width*height*4)}; },
  putImageData() { uploads++; }
};
const game = vm.createContext({
  TILE:32, SKY_ROWS:sky, TOTAL_ROWS:rows, COLS:cols, world,
  cam:{x:0, y:0}, screenW:800, screenH:580, introPhase:'done',
  document:{createElement:() => ({getContext:() => paint})},
  window:{matchMedia:() => motion}, ctx:{canvas:{}}
});
for (const [file, names] of [['070-collision-liquids',['tileAt']],['100-render-terrain',['_voidHash01','_voidNoise2D']]]) {
  const source = read(file);
  for (const name of names) {
    const start = source.indexOf('  function ' + name + '(');
    assert.ok(start >= 0, name);
    vm.runInContext(source.slice(start, source.indexOf('\n  }', start)+4), game);
  }
}
vm.runInContext(read('185-lighting'), game);
const lit = (r, c) => game.lightArr[r * cols + c] === 1;
function clear(r, c) { world[r][c] = null; game.lightingOnClear(r, c); }
function paintView(top=0, left=0, bottom=27, right=38) {
  assert.ok(game.prepareDarknessOverlay(top, bottom, left, right));
}
function pixel(r, c, x, y) {
  const b = game.lightFogCull, img = game.lightFogImg, n = img.width / b.w;
  const ix = (c - b.c)*n + (x ?? Math.floor(n/2));
  const iy = (r - b.r)*n + (y ?? Math.floor(n/2));
  return img.data[(iy * img.width + ix)*4 + 3];
}
function tile(r,c) {
  const n = game.lightFogImg.width / game.lightFogCull.w;
  return Array.from({length:n*n}, (_, k) => pixel(r, c, k%n, Math.floor(k/n)));
}
function settle() { for (let i=0; i<16; i++) game.lightingTick(0.05); paintView(); }

// A shaft, a chamber with a dogleg, and a second pocket touching only a corner.
for (let r=sky; r<=13; r++) world[r][12]=null;
for (let c=12; c<=22; c++) world[15][c]=null;
for (let r=16; r<=19; r++) world[r][22]=null;
world[14][13]=null;
world[19][21]=world[19][20]=world[20][19]=null;
world[sky][3]=world[sky+1][3]=null;
game.lightingInit();
paintView();
assert.ok(lit(13,12) && lit(sky+1,3) && !lit(15,12));
assert.equal(game.lightPending.size, 0);
assert.ok(tile(sky-1,3).every(a=>a===0), 'no band across the sky');
assert.ok(tile(9,12).every(a=>a===0), 'the shaft stays clear');
assert.ok(pixel(9,13) < 40 && pixel(9,14)>40 && pixel(9,14)<250, 'readable face and graded second ring');
const mouth = tile(15,12);
assert.ok(mouth[0]>80 && mouth[0]<180 && mouth[12]>mouth[0]+50,
  'light reaches the near lip through one block and fades into the chamber');
assert.ok(tile(15,15).every(a=>a===255), 'a preview cannot light the rest of the room');
assert.equal(pixel(13,12),0,'an adjacent diagonal pocket leaves the rig center lit');
assert.ok(!lit(14,13) && tile(14,13).every(a=>a>64 && a<210),
  'a diagonal opening is in half-light without being discovered');
assert.equal(game.lightFogFullyCovers(19,20,30,32),true);
assert.equal(game.lightFogFullyCovers(9,9,12,12),false);
const still = uploads;
game.lightingTick(0.03); paintView();
assert.equal(uploads,still,'settled frames reuse the prepared mask');
const old = tile(12,14);
paintView(6,6,20,25);
assert.deepEqual(tile(12,14),old,'panning does not slide the penumbra');
paintView(6,14,20,25);
assert.deepEqual(tile(12,14),old,'off-screen light still reaches the edge');

clear(14,12); paintView();
assert.ok(lit(19,20) && !lit(20,19), 'discovery is immediate and never diagonal');
assert.deepEqual(tile(15,12),mouth,'the breach starts at the existing light level');
const start = game.lightFogSig;
game.lightingTick(0); paintView();
assert.equal(game.lightFogSig,start, 'redrawing and paused time leave the wave still');
game.lightingTick(.12); paintView();
assert.ok(pixel(15,12)>0 && pixel(15,12)<mouth[10], 'the preview brightens as the breach fades in');
assert.equal(pixel(15,21),255, 'no early far-wall reveal');
assert.ok(game.lightPending.get(19*cols+20).age < game.lightPending.get(19*cols+22).age,
  'light must round the corner before returning');
const prior = tile(15,12);
clear(12,11); clear(12,10); clear(12,10);
game.lightingTick(.04); paintView();
assert.ok(tile(15,12).every((a,i)=>a<=prior[i]), 'a new dig never resets an earlier reveal');
settle();
assert.equal(game.lightPending.size,0);
assert.equal(pixel(19,20),0);
const pocket = tile(20,19);
assert.ok(!lit(20,19) && pocket.every(a=>a>0 && a<255), 'the next pocket stays dim and sealed');

// A blast may clear detached cells before the connection is processed.
clear(19,7); clear(18,7); clear(18,8); paintView();
assert.ok(!lit(19,7) && pixel(19,7)===255);
for (let c=7;c<=12;c++) clear(15,c);
clear(16,7); clear(17,7);
assert.ok(lit(19,7));
game.lightingTick(.04);
game.lightingInit(); paintView();
assert.equal(game.lightPending.size,0, 'a mid-wave save reloads fully settled');
assert.equal(pixel(19,7),0);
assert.deepEqual(tile(20,19),pocket,'reloading preserves the half-lit opening');
game.lightTune.darkAlpha = 0.5; paintView();
assert.equal(pixel(24,31),128);
assert.equal(game.lightFogFullyCovers(24,24,31,31),false);
game.lightTune.darkAlpha=1;
game.lightTune.enabled=0;
assert.equal(game.prepareDarknessOverlay(0,27,0,38),false);
assert.equal(game.lightFogCull,null);
game.lightTune.enabled=1; game.lightTune.soft=0;
clear(19,6); paintView();
assert.equal(game.lightFogImg.width,game.lightFogCull.w);
assert.equal(pixel(19,6),0);
game.lightTune.soft=1; motion.matches=true;
clear(19,5); paintView();
assert.equal(game.lightPending.size,0);
assert.equal(pixel(19,5),0);
assert.equal(game.prepareDarknessOverlay(0,1,0,38),false,'sky-only flight');
// A second, long gallery keeps a travelling front all the way to the end.
motion.matches=false;
for (let r=sky;r<25;r++) clear(r,1);
for (let c=1;c<cols;c++) world[26][c]=null;
game.lightingInit();
clear(25,1);
assert.ok(lit(26,cols-1));
const nearEnd = game.lightPending.get(26*cols+cols-2);
const end = game.lightPending.get(26*cols+cols-1);
assert.ok(nearEnd.age > end.age && end.age >= -0.521, 'no simultaneous far-end flash');
game.lightingTick(.05);
assert.equal(end.gain,0);
settle();
assert.equal(game.lightPending.size,0);
paintView(20,16,31,40);
assert.equal(pixel(26,40),0, 'the boundary tile remains readable');
console.log('Darkness OK. Checked shafts, chambers, turns, blast order, motion, reload, panning and culling.');
