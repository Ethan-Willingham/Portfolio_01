// Compare a moving camera with cold geometry. BASE_REF also checks the old painter.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = name => readFileSync(new URL('js/sluice/' + name, root), 'utf8');
const source = read('169-valley.js');
const reference = process.env.BASE_REF ? execFileSync('git',
  ['show', process.env.BASE_REF + ':js/sluice/169-valley.js'], {cwd:root, encoding:'utf8'}) : source;
const common = read('100-render-terrain.js').match(/  function tileHash01[\s\S]*?\n  }/)[0] +
  read('150-render-nightsky.js').match(/  function nightSkyHexRGB[\s\S]*?\n  }/)[0] +
  read('160-render-mountains.js');

// Record every ordered fill, including the combined outline used for each shadow.
function painter(code) {
  let operations, builds;
  class Path {
    points = [];
    constructor() { builds++; }
    moveTo(x, y) { this.points.push('M', x, y); }
    lineTo(x, y) { this.points.push('L', x, y); }
    closePath() { this.points.push('Z'); }
    addPath(path) { this.points.push(...path.points); }
  }
  const ctx = Object.assign(Object.create(Path.prototype), {
    save() {}, restore() {},
    translate(...xy) { operations.push(xy); },
    beginPath() { this.points = []; },
    fill(path = this) { operations.push([this.fillStyle, this.globalAlpha, path.points]); },
    createLinearGradient() { return {addColorStop(...args) { operations.push(args); }}; },
    fillRect(...args) { operations.push(args); }
  });
  const draw = new Function('Path2D', 'ctx', 'BG', common +
    code.replace('return { background: background', 'return { peaks, background: background') + `
    var weatherSunShade;
    function weatherShadePaint(g, ...args) { g.fillStyle = args; g.globalAlpha = weatherSunShade; }
    return function(shadow, ...args) { weatherSunShade = shadow; valleyArt.peaks(...args); };
  `)(Path, ctx, {});
  return (...args) => {
    operations = [];
    builds = 0;
    draw(...args);
    return {operations, builds};
  };
}

const paint = painter(source);
let frames = 0, fills = 0;
for (const [left, width, sy] of [[0, 1000, 128], [0.25, 1000, 128], [85, 1000, 128],
    [310.8, 1000, 128], [31, 412, 128], [31, 412, 192], [5600, 1480, 128], [-20, 960, 128]]) {
  for (const [day, warm, sun, shadow] of [[0, 0, -1, 0], [.4, .6, -.3, .08], [1, 0, .9, .025]]) {
    const args = [shadow, left, left + width, sy, day, warm, sun];
    const {operations, builds} = paint(...args);
    assert.deepEqual(operations, painter(reference)(...args).operations);
    if (shadow || left === 0.25) assert.equal(builds, 0, 'Stable ridge range rebuilt');
    // At x=85 only the near ridge gains a peak, plus its combined shadow path.
    if (left === 85) assert(builds <= 9, 'Rebuilt overlapping peaks while panning');
    frames++;
    fills += operations.filter(item => item.length === 3).length;
  }
}
console.log('PASS', frames, 'ridge views and', fills, 'ordered fills');
