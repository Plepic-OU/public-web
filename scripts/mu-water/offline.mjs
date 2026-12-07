#!/usr/bin/env node
// Builds the offline copy of /mu/water/: one HTML file with every script, style, font,
// image and data layer inlined. It opens by double-click and makes no request.
//
// Usage: node scripts/mu-water/offline.mjs <out.html>
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = process.argv[2];
const read = (rel) => readFileSync(join(ROOT, rel));
const b64 = (rel) => read(rel).toString('base64');
const MIME = { webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', js: 'text/javascript' };
const dataUri = (rel) => `data:${MIME[rel.split('.').pop()]};base64,${b64(rel)}`;

let html = read('mu/water/index.html').toString();

// A file opened from disk has no origin, so the page's same-origin policy cannot hold. This one allows nothing from the network.
html = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">`);
html = html.replace(/\s*<script src="\/scripts\/tracking\.js"><\/script>/, '');
html = html.replace(/\s*<link rel="(?:preload|manifest|canonical|alternate)"[^>]*>/g, '');

const css = read('css/styles.css').toString().replace(/url\((['"]?)\.\.\/(fonts\/[^'")]+)\1\)/g, (_m, _q, rel) => `url(${dataUri(rel)})`);
html = html.replace(/<link rel="stylesheet" href="\/css\/styles\.css">/, () => `<style>${css}</style>`);

const three = read('vendor/three.module.min.js').toString().replaceAll('"./three.core.min.js"', '"three-core"');
const imports = {
  three: `data:text/javascript;base64,${Buffer.from(three).toString('base64')}`,
  'three-core': dataUri('vendor/three.core.min.js'),
  'mw-decode': dataUri('mu/water/decode.js'),
};
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>/, () => `<script type="importmap">${JSON.stringify({ imports })}</script>`);

const data = Object.fromEntries(readdirSync(join(ROOT, 'mu/water/data')).map((name) => [name, b64('mu/water/data/' + name)]));
const scene = read('mu/water/scene.js').toString().replace("'./decode.js'", "'mw-decode'");
html = html.replace(/<script type="module" src="\/mu\/water\/scene\.js"><\/script>/,
  () => `<script>window.__MW_DATA = ${JSON.stringify(data)};</script>\n<script type="module">${scene.replaceAll('</script', '<\\/script')}</script>`);

html = html.replace(/<script src="\/js\/site\.js" defer><\/script>/, () => `<script type="module">${read('js/site.js').toString().replaceAll('</script', '<\\/script')}</script>`);

// Images of the page and of the site chrome become data URIs; links to other pages point at the live site.
html = html.replace(/(src|srcset|href|data-rest)="(\/[^"]+\.(?:webp|png|svg))(\?[^"]*)?"/g, (_m, attr, rel) => `${attr}="${dataUri(rel.slice(1))}"`);
html = html.replace(/(src|srcset|href)="\.\.\/\.\.\/([^"]+\.(?:webp|png|svg))(\?[^"]*)?"/g, (_m, attr, rel) => `${attr}="${dataUri(rel)}"`);
html = html.replace(/href="\/(?!\/)/g, 'href="https://plepic.com/');

writeFileSync(out, html);
console.log(`${out}: ${(html.length / 1048576).toFixed(2)} MB`);
for (const [name, v] of Object.entries(data)) console.log(`  ${name}: ${(v.length / 1024).toFixed(0)} KB base64`);
