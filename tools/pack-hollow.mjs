// Build with node tools/build-sluice.mjs, then node tools/pack-hollow.mjs <output.html>.
// --live is useful during development to test fragments without writing js/sluice.js.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import {fieldTrip} from './sluice-field-trip.mjs';
const [dest, mode] = process.argv.slice(2);
if (!dest || !/\.html$/i.test(dest) || (mode && mode !== '--live' && mode !== '--bathhouse' && mode !== '--field-trip' && mode !== '--guided')) {
  throw new Error('Usage: node tools/pack-hollow.mjs <output.html> [--live|--bathhouse|--field-trip|--guided]');
}
const output = path.resolve(dest);
if (output === path.join(root, 'grand-motherload.html')) throw new Error('Choose a separate output file');
const src = file => path.join(root, file.split('?')[0]);
const read = file => fs.readFileSync(src(file), 'utf8');
const encode = file => fs.readFileSync(src(file)).toString('base64');
const guided = mode === '--guided';
const game = guided || mode === '--field-trip' ? fieldTrip(read('js/sluice.js'), guided ? read('tools/sluice-tour.js') : null) : mode === '--live'
  ? fs.readdirSync(src('js/sluice')).filter(name => /^\d{3}-.*\.js$/.test(name)).sort()
      .map(name => read('js/sluice/' + name)).join('')
  : read('js/sluice.js');

function stylesheet(file) {
  return read(file)
    .replace(/@import\s+url\(["']([^"']+)["']\);/g, (_, ref) => stylesheet(ref))
    .replace(/url\((['"]?)([^)'"]+)\1\)/g, (match, quote, ref) => {
      if (ref.startsWith('data:') || ref.startsWith('#')) return match;
      const ext = ref.match(/\.(woff2?)(?:\?|$)/)?.[1];
      if (!ext) throw new Error('Unexpected stylesheet asset ' + ref);
      return 'url("data:font/' + ext + ';base64,' + encode(ref) + '")';
    });
}

// Store binary files as inert HTML data blocks. Decode on demand to keep the
// audio engine's queue, memory budget, playback controls and timing intact.
const images = new Set(['assets/images/moon.jpg']);
const audio = new Set();
for (const [, file] of game.matchAll(/['"](assets\/shop\/[^'"]+\.png)['"]/g)) {
  if (fs.existsSync(src(file))) images.add(file); // Optional station masks and alternate backgrounds.
}
for (const folder of ['assets/sfx', 'assets/music']) {
  for (const name of fs.readdirSync(src(folder)).sort()) {
    if (/\.(m4a|wav|ogg|mp3)$/i.test(name)) audio.add(folder + '/' + name);
  }
}
const reader = String.raw`
const HollowFiles = {
  image(path) {
    const tag = document.getElementById('hollow:' + path);
    if (!tag) return null;
    return (path.endsWith('.png') ? 'data:image/png;base64,' : 'data:image/jpeg;base64,') + tag.textContent;
  },
  async read(path) {
    // An early tap may unlock sound while the browser is still parsing the bank.
    if (document.readyState === 'loading') await new Promise(done =>
      document.addEventListener('DOMContentLoaded', done, { once: true }));
    const tag = document.getElementById('hollow:' + path.split('?')[0]);
    if (!tag) return { ok: false };
    const data = tag.textContent;
    const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(data)
      : Uint8Array.from(atob(data), c => c.charCodeAt(0));
    return { ok: true, arrayBuffer: async () => bytes.buffer };
  }
};
`;

function script(file) {
  if (file === 'js/audio.js') return read(file).replace(/\bfetch\(/g, 'HollowFiles.read(');
  if (file !== 'js/sluice.js') return read(file);
  const moon = "img.src = 'assets/images/moon.jpg';";
  const shop = /var img = new Image\(\);\s*img\.src = path;/;
  if (!game.includes(moon) || !shop.test(game)) throw new Error('Review image loaders before packing');
  return game
    .replace(/\/\* ---- Analytics helper[^\n]*\n\s*function track\(name, params\) \{\s*if \(typeof gtag[^\n]*\n\s*\}/,
      'function track() {}')
    .replace(moon, "img.src = HollowFiles.image('assets/images/moon.jpg');")
    .replace(shop, 'var uri = HollowFiles.image(path); if (!uri) return null; var img = new Image(); img.src = uri;');
}

const marker = '<!-- Bundled game media -->';
const html = read('grand-motherload.html')
  .replace('<html ', mode === '--bathhouse' ? '<html data-bathhouse ' : '<html ')
  .replace('<title>Sluice', mode === '--bathhouse' ? '<title>The Bathhouse · Sluice' : guided ? '<title>Guided Tour · Sluice' : mode === '--field-trip' ? '<title>Field Trip · Sluice' : '<title>Sluice')
  .replace('<meta charset="UTF-8">', '')
  .replace('<head>', '<head>\n  <meta charset="UTF-8">\n  <link rel="icon" href="data:,">')
  .replace(/<!-- Google tag [\s\S]*?(?=<meta name="viewport")/, '')
  .replace(/<meta (?:property="og:|name="twitter:)[^>]*>/g, '')
  .replace(/<div class="game-about"[\s\S]*?<\/nav>/, '')
  .replace(/<footer class="site-footer">[\s\S]*?<\/footer>/, '')
  .replace(/<link\b[^>]*>/g, tag => {
    if (tag.includes('href="data:,')) return tag;
    if (!tag.includes('rel="stylesheet"')) return '';
    const file = tag.match(/href="([^"]+)"/)[1].split('?')[0];
    return '<style data-source="' + file + '">\n' + stylesheet(file) + '\n</style>';
  })
  .replace('</head>',guided ? '<style>'+read('tools/sluice-tour.css')+'</style></head>' : '</head>')
  .replace(/<script\b([^>]*?)\bsrc="([^"]+)"[^>]*>\s*<\/script>/g, (_, attrs, ref) => {
    const file = ref.split('?')[0];
    const id = attrs.match(/data-loading-task="([^"]+)"/)?.[1];
    // Inline scripts do not emit the load events used by the online progress report.
    const done = id ? '\n;window.SluiceLoading.task("' + id + '", "done", "Loaded bundled ' + file + '");' : '';
    const media = file === 'js/audio.js' ? marker + '\n<script>' + reader + '</script>\n' : '';
    return media + '<script data-source="' + file + '">\n' +
      script(file).replace(/<\/script/gi, '<\\/script') + done + '\n</script>';
  });

const parts = html.split(marker);
if (parts.length !== 2 || !parts[1].includes('</body>') || /googletagmanager\.com|\bgtag\(|<script\b[^>]*\ssrc="/i.test(html)) {
  throw new Error('Unexpected script dependencies in grand-motherload.html');
}
fs.mkdirSync(path.dirname(output), { recursive: true });
const fd = fs.openSync(output, 'w');
try {
  function writeMedia(file) {
    if (!/^[\w./ -]+$/.test(file)) throw new Error('Unexpected media filename ' + file);
    fs.writeFileSync(fd, '<script type="application/octet-stream" id="hollow:' + file + '">' + encode(file) + '</script>\n');
  }
  // Images are looked up synchronously. Put the large, on-demand audio
  // blocks last so the simulation and graphics can start during parsing.
  const end = parts[1].lastIndexOf('</body>');
  fs.writeFileSync(fd, parts[0]);
  images.forEach(writeMedia);
  fs.writeFileSync(fd, parts[1].slice(0, end));
  audio.forEach(writeMedia);
  fs.writeFileSync(fd, parts[1].slice(end));
} finally {
  fs.closeSync(fd);
}
console.log('Packed ' + (images.size + audio.size) + ' media files into ' + output + ' (' + (fs.statSync(output).size / 1048576).toFixed(1) + ' MiB)');
