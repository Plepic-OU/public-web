#!/usr/bin/env node
// Renders the scene headless. Serve the site root first: npx serve -l 8080 .
//
//   node scripts/mu-water/capture.mjs stills http://localhost:8080
//     writes mu/water/still-1440.webp, still-390.webp, rest-1440.webp, rest-390.webp, east.webp
//   node scripts/mu-water/capture.mjs frames http://localhost:8080 <outDir>
//     writes one JPEG of the stage every half second of the tour
//
// Plain headless Chromium has no WebGL, hence channel 'chromium'.
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [mode, base, outDir] = process.argv.slice(2);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });

async function open(width, height, scale) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(base + '/mu/water/');
  await page.waitForFunction(() => window.__tour, null, { timeout: 60000 });
  return page;
}
const stageClip = (page) => page.evaluate(() => { const r = document.getElementById('mw-stage').getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; });

if (mode === 'stills') {
  // Each still is the canvas box at its real size, so the scene takes over with no jump.
  // Pixels of the paper ground become transparent: a lossy still would otherwise show as a rectangle on the page.
  const hide = (page, sel) => page.addStyleTag({ content: `${sel}, .mw-stage::after { display: none !important; } .mw-canvas { -webkit-mask-image: none !important; mask-image: none !important; }` });
  const webp = async (page, name, quality) => {
    const clip = await page.evaluate(() => { const r = document.querySelector('.mw-canvas').getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; });
    const png = await page.screenshot({ clip, fullPage: true });
    const out = await page.evaluate(async ([b64, q]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height), p = d.data, r = p[0], gg = p[1], b = p[2];
      for (let i = 0; i < p.length; i += 4) if (p[i] === r && p[i + 1] === gg && p[i + 2] === b) p[i + 3] = 0;
      g.putImageData(d, 0, 0);
      return { data: c.toDataURL('image/webp', q).split(',')[1], w: c.width, h: c.height };
    }, [png.toString('base64'), quality]);
    writeFileSync(join(ROOT, 'mu/water', name), Buffer.from(out.data, 'base64'));
    console.log(name, out.w + 'x' + out.h, Math.round(out.data.length * 0.75 / 1024) + ' KB');
  };
  for (const [tag, width, height, scale] of [['1440', 1440, 900, 1.5], ['390', 390, 844, 2]]) {
    const page = await open(width, height, scale);
    await hide(page, '.mw-controls, .mw-legend, .mw-story, .mw-total, .mw-notice, .mw-still, .header, .mw-hero-copy');
    // The dune sea stays out of the stills, so the ground keys out and the still has no edge on the stage.
    await page.evaluate(() => { document.querySelector('.mw-readout').style.visibility = 'hidden'; window.__mw.dunes(false); window.__tour.seek(0); });
    await webp(page, `still-${tag}.webp`, 0.82);
    if (tag === '1440') {
      // No lost-water particles in a still: a frozen ember dot on a road would read as a leak location.
      await page.evaluate(() => { window.__tour.seek(57.9); window.__water.particles(false); });
      await webp(page, 'east.webp', 0.84);
    }
    // The settled view, with its labels and the counter: what a browser without WebGL shows.
    await page.evaluate(() => { document.querySelector('.mw-readout').style.visibility = ''; window.__tour.rest(); });
    await webp(page, `rest-${tag}.webp`, 0.82);
    await page.close();
  }
}

if (mode === 'frames') {
  mkdirSync(outDir, { recursive: true });
  const page = await open(1440, 900, 1);
  const clip = await stageClip(page);
  const log = [];
  for (let i = 0; i <= 140; i++) {
    const state = await page.evaluate((t) => window.__tour.seek(t), i / 2);
    await page.screenshot({ path: join(outDir, `f-${String(i).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 88, clip, fullPage: true });
    log.push(state);
  }
  writeFileSync(join(outDir, 'frames.json'), JSON.stringify(log, null, 1));
  console.log('141 frames in', outDir);
}

await browser.close();
