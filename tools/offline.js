// Adds the one file that lets the website open by double-click, without a web server, to a copy of the site.
// Usage: node offline.js <site folder>
import { build } from 'esbuild';
const site = process.argv[2];
await build({ entryPoints: [`${site}/js/site.js`], bundle: true, minify: true, format: 'iife', target: 'es2022', outfile: `${site}/js/offline/site.js`, legalComments: 'eof' });
