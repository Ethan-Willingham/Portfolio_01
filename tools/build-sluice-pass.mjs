// node tools/build-sluice-pass.mjs "/path/to/Sluice.html"
// Bundle the archived Long Cut. For the current game use tools/pack-hollow.mjs.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../sluice/', import.meta.url));
if (!process.argv[2]) throw new Error('Usage: node tools/build-sluice-pass.mjs <output.html>');
const output = resolve(process.argv[2]);
function read(file) {
  const path = resolve(root, file);
  if (path === output) throw new Error('Choose an output path separate from ' + file);
  return readFileSync(path);
}
function inlineAsset(text, file, type) {
  if (!text.includes(file)) throw new Error('Missing asset reference: ' + file);
  return text.replaceAll(file, 'data:' + type + ';base64,' + read(file).toString('base64'));
}

const source = read('long-cut.html').toString('utf8');
let html = source.replace(/<script\s+src=["'](?:\.\/)?([\w.-]+\.js)(?:\?[^"']*)?["']\s*>\s*<\/script>/gi, (_, file) => {
  const body = read(file).toString('utf8').replace(/<(?=\/?script\b|!--)/gi, '\\x3c');
  return '<script>\n' + body + '\n</script>';
});
if (/<script\b[^>]*\bsrc\s*=/i.test(html)) throw new Error('Unbundled script in sluice/long-cut.html');
html = inlineAsset(html, '../assets/fonts/commit_mono_bold.woff2', 'font/woff2');
const fontLicense = read('../assets/fonts/Commit-Mono-OFL.txt').toString('utf8');
html = html.replace('</head>', () => '<style>/*! @license\n' + fontLicense + '*/</style>\n</head>');
for (const name of ['ridge', 'slate']) {
  html = inlineAsset(html, '../assets/sluice/' + name + '.png', 'image/png');
}
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, html);
console.log('Packed ' + output + ' (' + Buffer.byteLength(html) + ' bytes)');
