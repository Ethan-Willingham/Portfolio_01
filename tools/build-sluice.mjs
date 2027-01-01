// Portable implementation of build-sluice.sh, also runnable directly on Windows.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'js/sluice');
const fragments = fs.readdirSync(source).filter(name => /^[0-9]{3}-.*\.js$/.test(name)).sort();
if (!fragments.length) throw new Error('build-sluice: no fragments found in js/sluice/');
// Leave blank lines in place of standalone line comments. Keep the original
// code, line numbers, section banners and names used by the cloud worker.
// Pass through any fragment that could contain a multiline string.
function readFragment(name) {
  const text = fs.readFileSync(path.join(source, name), 'utf8');
  const code = text.replace(/^[ \t]*\/\/(?![!#@]|.*(?:\*\/|copyright|@license|@preserve|SPDX)).*$/gim, '');
  return /`|\\$/m.test(code) ? text : code;
}
const bundle = Buffer.from(fragments.map(readFragment).join(''));
const version = fs.readFileSync(path.join(source, '000-head.js'), 'utf8').match(/GAME_VERSION = '([^']+)'/);
if (!version) throw new Error('build-sluice: GAME_VERSION missing');
const pagePath = path.join(root, 'grand-motherload.html');
const redirectPath = path.join(root, 'sluice/index.html');
function stampTitle(file) {
  return fs.readFileSync(file, 'utf8')
    .replace(/<title>Sluice · v[0-9.]+<\/title>/, `<title>Sluice · ${version[1]}</title>`);
}
// Reuse unchanged helpers across game releases. Give both the preload and
// the consuming tag exactly the same request URL.
function stampAsset(_, attr, file) {
  const key = file === 'js/sluice.js' ? version[1] :
    createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex').slice(0, 16);
  return `${attr}="${file}?v=${key}"`;
}
const page = stampTitle(pagePath)
  .replace(/<span class="loading-build">[^<]*<\/span>/, `<span class="loading-build">${version[1]}</span>`)
  .replace(/(src|href)="(js\/(?!demo-activity\.js)[\w/-]+\.js|style\.css|hollow\.css|sluice-menu\.css)(?:\?v=[^"]*)?"/g, stampAsset);
fs.writeFileSync(path.join(root, 'js/sluice.js'), bundle);
fs.writeFileSync(pagePath, page);
fs.writeFileSync(redirectPath, stampTitle(redirectPath));
console.log(`build-sluice: wrote js/sluice.js from ${fragments.length} fragments (${bundle.length} bytes)`);
console.log(`build-sluice: stamped game assets by content and js/sluice.js with ?v=${version[1]}`);
