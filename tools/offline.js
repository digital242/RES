// Adds the files that let the website open by double-click, without a web server, to a copy of the site.
// Usage: node offline.js <site folder>
import { build } from 'esbuild';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
const site = process.argv[2], out = `${site}/js/offline`; mkdirSync(out, { recursive: true });
await build({ entryPoints: [`${site}/js/site.js`], bundle: true, minify: true, format: 'iife', target: 'es2022', outfile: `${out}/site.js`, legalComments: 'eof', alias: { three: `${site}/vendor/three/three.module.js` }, define: { 'import.meta.url': 'document.baseURI' } });
// the model and its textures, and the 360 degree rooms: all files whose contents the page has to read
const files = [...readdirSync(`${site}/assets/villa`).map((n) => ['villa', n]), ...readdirSync(`${site}/assets/lite`).filter((n) => !/^(house|floor)-/.test(n)).map((n) => ['lite', n])];
for (const [folder, n] of files) {
  const b = readFileSync(`${site}/assets/${folder}/${n}`).toString('base64');
  writeFileSync(`${out}/${n}.js`, `(window.OBE_FILES ||= {})[${JSON.stringify(n)}] = ${JSON.stringify(n.endsWith('.webp') ? `data:image/webp;base64,${b}` : b)};\n`);
}
