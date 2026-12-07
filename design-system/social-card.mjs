// Render the social cards (og:image) as the homepage's title page in small:
// the Plepic.com lockup over a hairline, the page's own title, and the printer's
// device as its still poster with the code line. Every element is copied from
// the page under the site's stylesheet and fonts, so nothing is redrawn.
// Run it when a title, the lockup or the code line changes.
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import url from 'node:url';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const INDEX = read('index.html');

// The header lockup, tagline included, with the domain wordmark.
const LOCKUP = INDEX.match(/<a href="\/" class="logo-lockup"[\s\S]*?<\/a>/)[0]
  .replace(/^<a [^>]*>/, '<span class="logo-lockup">')
  .replace(/<\/a>$/, '</span>')
  .replace('<span class="logo-wordmark">Plepic</span>',
    '<span class="logo-wordmark">Plepic<span style="color: var(--text-2)">.com</span></span>');
// The locked mark from the lockup; the hero poster's classes carry its animation.
const MARK = LOCKUP.match(/<svg class="logo-butterfly"[\s\S]*?<\/svg>/)[0]
  .replace(/<svg class="logo-butterfly"[^>]*>/, '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 280" shape-rendering="geometricPrecision">');
const CODE = INDEX.match(/<span class="meta-code-line has-cursor"><span class="t">([^<]+)<\/span>/)[1];

const CARDS = {
  'images/plepic-og.png': { lang: 'en', title: INDEX.match(/<h1 class="tp-title[^"]*">([\s\S]*?)<\/h1>/)[1] },
  'images/plepic-og-et.png': { lang: 'et', title: read('et/index.html').match(/<h1 class="hero-entrance[^"]*">([\s\S]*?)<\/h1>/)[1] },
};

const css = url.pathToFileURL(path.join(ROOT, 'css/styles.css')).href;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'plepic-og-'));
const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
for (const [out, card] of Object.entries(CARDS)) {
  const doc = path.join(tmp, card.lang + '.html');
  fs.writeFileSync(doc, `<!doctype html><html lang="${card.lang}"><head><meta charset="utf-8"><link rel="stylesheet" href="${css}">
<style>
  html, body { margin: 0; min-height: 0; background: var(--bg); }
  .card { box-sizing: border-box; width: 1200px; height: 630px; padding: 52px 80px 60px;
    display: grid; grid-template-rows: auto 1fr; }
  .card-head { padding-bottom: 26px; border-bottom: 1px solid var(--border); }
  .card-head .logo-lockup { zoom: 1.5; }
  .card-body { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; column-gap: 48px; }
  .card-title { margin: 0; font-size: 124px; line-height: 0.92; letter-spacing: -0.03em; }
  .card-title > span { display: block; }
  .card-device { display: flex; flex-direction: column; align-items: center; }
  .card-device svg { display: block; width: 300px; height: 280px; }
  .card-code { margin: 4px 0 0; font-family: var(--font-mono); font-size: 18px; color: var(--green-dark);
    white-space: nowrap; transform: translateX(0.5rem); }
</style>
</head><body><div class="card">
  <div class="card-head">${LOCKUP}</div>
  <div class="card-body">
    <h1 class="card-title">${card.title}</h1>
    <div class="card-device">${MARK}<p class="card-code">${CODE}</p></div>
  </div>
</div></body></html>`);
  await page.goto(url.pathToFileURL(doc).href);
  await page.evaluate(() => document.fonts.ready);
  // A title wraps at its spaces; one whose longest word overflows its column steps down.
  const size = await page.evaluate(() => {
    const title = document.querySelector('.card-title');
    let px = 124;
    while (title.scrollWidth > title.clientWidth) title.style.fontSize = --px + 'px';
    return px;
  });
  await page.screenshot({ path: path.join(ROOT, out) });
  console.log(out, size + 'px');
}
await browser.close();
