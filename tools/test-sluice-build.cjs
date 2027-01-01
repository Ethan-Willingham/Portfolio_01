// Run with node tools/test-sluice-build.cjs. Exercise the real builder in
// a miniature checkout so this never rewrites a game under development.
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sluice-build-'));
const write = (file, text) => fs.writeFileSync(path.join(dir, file), text);
const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
function build(version) {
  write('js/sluice/000-head.js', "var GAME_VERSION = '" + version + "';\n");
  execFileSync(process.execPath, ['tools/build-sluice.mjs'], {cwd:dir});
  const html = read('grand-motherload.html');
  const urls = file => [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
    .map(m => m[1]).filter(url => url.startsWith(file + '?v='));
  assert.deepEqual(urls('js/sluice.js'), Array(2).fill('js/sluice.js?v=' + version));
  const helper = urls('js/liquid-wgpu.js');
  assert.equal(helper.length, 2);
  assert.equal(helper[0], helper[1]);
  return helper[0];
}
try {
  for (const sub of ['tools','js/sluice','sluice']) fs.mkdirSync(path.join(dir,sub), {recursive:true});
  fs.copyFileSync(path.join(__dirname,'build-sluice.mjs'),path.join(dir,'tools/build-sluice.mjs'));
  write('grand-motherload.html', ['js/sluice.js','js/liquid-wgpu.js'].map(file =>
    '<link rel="preload" href="'+file+'" as="script"><script defer src="'+file+'"></script>').join('\n'));
  write('sluice/index.html', '<title>Sluice · v1</title>');
  write('js/liquid-wgpu.js','var water = 1;');
  const ordinary = "  // a long note\nvar path = 'https://host'; // keep\n//! license\n";
  const template = "var code = `start\n// literal text\nend`;\n";
  const continued = "var more = 'start\\\n// literal text';\n";
  write('js/sluice/010-note.js',ordinary);
  write('js/sluice/020-template.js',template);
  write('js/sluice/030-continued.js',continued);
  const first = build('v1');
  assert.equal(read('js/sluice.js'),read('js/sluice/000-head.js') +
    ordinary.slice(ordinary.indexOf('\n')) + template + continued);
  assert.equal(build('v2'),first,'a game release reuses unchanged physics');
  write('js/liquid-wgpu.js','var water = 2;');
  assert.notEqual(build('v2'),first,'a change to physics invalidates its cached script');
  console.log('PASS source lines, multiline strings, matching preloads and cache invalidation');
} finally {
  fs.rmSync(dir,{recursive:true,force:true});
}
