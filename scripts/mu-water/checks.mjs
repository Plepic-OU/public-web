#!/usr/bin/env node
// The measurable checks for /mu/water/. Serve the site root first: npx serve -l 8080 .
//
//   node scripts/mu-water/checks.mjs http://localhost:8080 <outDir> [--tour]
//
// --tour also plays the full tour in real time and reports frame times (72 s).
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [base, outDir] = process.argv.slice(2);
const origin = new URL(base).origin;
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const report = {};
const fail = [];
const expect = (ok, what) => { if (!ok) fail.push(what); return ok ? 'pass' : 'FAIL'; };

async function open(width, height, options = {}, init) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, ...options });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const log = { errors: [], external: [], failed: [], bytes: {} };
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('pageerror', (e) => log.errors.push(String(e)));
  page.on('requestfailed', (r) => log.failed.push(r.url()));
  page.on('request', (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) log.external.push(r.url()); });
  page.on('response', async (r) => { if (r.url().startsWith(origin)) log.bytes[new URL(r.url()).pathname] = (await r.body().catch(() => Buffer.alloc(0))).length; });
  await page.goto(base + '/mu/water/', { waitUntil: 'load' });
  return { page, log, context };
}
const ready = (page) => page.waitForFunction(() => window.__tour, null, { timeout: 60000 });
const stageShot = async (page, name) => {
  const clip = await page.evaluate(() => { const r = document.getElementById('mw-stage').getBoundingClientRect(); return { x: r.x, y: r.y + scrollY, width: r.width, height: r.height }; });
  const png = await page.screenshot({ clip, fullPage: true });
  if (name) writeFileSync(join(outDir, name), png);
  return png.toString('base64');
};
// Pixel statistics, computed in the page from a PNG.
const pixels = (page, b64, paper) => page.evaluate(async ([data, bg]) => {
  const img = new Image(); img.src = 'data:image/png;base64,' + data; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  const lum = [], out = { n: 0, cold: 0, blue: 0 };
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], max = Math.max(r, gg, b), min = Math.min(r, gg, b);
    if (max - min > 14) {
      const h = max === r ? ((gg - b) / (max - min) + 6) % 6 : max === gg ? (b - r) / (max - min) + 2 : (r - gg) / (max - min) + 4;
      if (h * 60 > 165 && h * 60 < 285) out.blue++;
    }
    if (r === bg[0] && gg === bg[1] && b === bg[2]) continue;
    out.n++; lum.push((r + gg + b) / 3);
    if (!(r >= gg && gg >= b && r >= b * 1.03)) out.cold++;
  }
  lum.sort((a, b) => a - b);
  const paper = (bg[0] + bg[1] + bg[2]) / 3;
  out.p01 = lum[Math.floor(lum.length * 0.01)] / paper; out.p99 = lum[Math.floor(lum.length * 0.99)] / paper;
  return out;
}, [b64, paper]);

// ---- 7, 9, 11: it runs, at both widths
for (const [name, w, h] of [['1440', 1440, 900], ['390', 390, 844]]) {
  const { page, log, context } = await open(w, h);
  await ready(page);
  await page.waitForTimeout(1500);
  const scroll = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const live = await page.evaluate(() => document.getElementById('mw-stage').classList.contains('is-live'));
  await page.screenshot({ path: join(outDir, `page-${name}.png`) });
  const analytics = log.external.filter((u) => /googletagmanager|google-analytics|doubleclick|google\.com/.test(u));
  report['run ' + name] = {
    sceneLive: expect(live, `scene live at ${name}`), consoleErrors: log.errors, horizontalScrollPx: scroll,
    externalRequests: log.external.length - analytics.length, analyticsRequests: analytics.length, failedRequests: log.failed,
    result: expect(log.errors.length === 0 && scroll <= 0 && log.external.length === analytics.length, `run ${name}`),
  };
  if (name === '1440') {
    const mine = Object.entries(log.bytes).filter(([p]) => p.startsWith('/mu/water/') || p.startsWith('/vendor/') || p.startsWith('/fonts/') || p.startsWith('/css/'));
    const total = mine.reduce((a, [, n]) => a + n, 0);
    report.sizes = { files: Object.fromEntries(mine.sort((a, b) => b[1] - a[1])), totalMB: +(total / 1048576).toFixed(2), result: expect(total < 10 * 1048576, 'size under 10 MB') };
  }
  await context.close();
}

const { page } = await open(1440, 900);
await ready(page);
const paper = await page.evaluate(() => { const c = document.createElement('canvas').getContext('2d'); c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(); const n = parseInt(c.fillStyle.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; });

// ---- 3, 4: reservoirs and buildings
const model = await page.evaluate(async () => {
  const meta = await (await fetch('/mu/water/data/meta.json')).json();
  const rows = [...document.querySelectorAll('#mw-reservoirs tr[data-res]')].map((tr) => ({ id: tr.dataset.res, level: tr.dataset.level, date: tr.dataset.date }));
  const labels = [...document.querySelectorAll('.mw-lb-res')].map((el) => el.textContent);
  return { counts: window.__mw.counts(), meta: meta.counts, rows, labels, res: meta.res.map((r) => ({ id: r.id, name: r.name, osm_id: r.osm_id })) };
});
report.reservoirs = {
  rows: model.rows.map((r) => { const m = model.res.find((q) => q.id === r.id); const label = model.labels.find((t) => t.startsWith(m.name)); return { ...r, osm_id: m.osm_id, label, shown: r.level ? label.includes(r.level + '% on ' + r.date) : label.includes('level not published') }; }),
};
report.reservoirs.result = expect(report.reservoirs.rows.length === 7 && report.reservoirs.rows.every((r) => r.shown), 'reservoir levels');
report.buildings = { inScene: model.counts.buildings, downloaded: model.meta.buildings_downloaded, result: expect(Math.abs(model.counts.buildings / model.meta.buildings_downloaded - 1) < 0.02, 'building count') };

// ---- 14: tone of the terrain alone, arrival and plateau
report.tone = {};
for (const [name, t] of [['arrival', 0], ['plateau', 14]]) {
  await page.evaluate((tt) => { window.__tour.seek(tt); window.__mw.terrainOnly(true); }, t);
  const s = await pixels(page, await stageShot(page, `terrain-${name}.png`), paper);
  await page.evaluate(() => window.__mw.terrainOnly(false));
  report.tone[name] = { terrainPixels: s.n, darkest1pct: +s.p01.toFixed(3), brightest1pct: +s.p99.toFixed(3), notWarm: s.cold, result: expect(s.p01 < 0.5 && s.p99 > 0.95 && s.cold === 0, `tone ${name}`) };
}

// ---- 16: no blue hue in any tour frame (every 2 s)
let blue = 0;
for (let t = 0; t <= 70; t += 2) { await page.evaluate((tt) => window.__tour.seek(tt), t); blue += (await pixels(page, await stageShot(page, t % 10 === 0 ? `tour-${t}.png` : null), paper)).blue; }
report.hue = { bluePixelsIn36Frames: blue, result: expect(blue === 0, 'no blue pixel') };

// ---- 6: the pipes beat
const pipes = [];
for (const t of [43, 45, 47, 49, 51]) pipes.push(await page.evaluate((tt) => { const s = window.__tour.seek(tt); return { ...s, inHouse: document.querySelector('.mw-dial-big').classList.contains('is-on') ? document.querySelector('.mw-dial-big').textContent : null }; }, t));
report.pipes = { beats: pipes };
report.pipes.result = expect(pipes.map((p) => p.counter).join() === '60%,61%,60%,60%,60%' && pipes.map((p) => parseFloat(p.note)).join() === '14.8,13.1,0,5.3,23.3' && pipes[3].inHouse.includes('385') && pipes[4].inHouse.includes('385') && !pipes[2].inHouse, 'pipes beat');

// ---- 5: the mass balance, 120 simulated seconds at today's rates
const water = await page.evaluate(() => {
  window.__tour.seek(0);
  const before = window.__water.stats(), after = window.__water.run(120);
  const zones = [...document.querySelectorAll('#mw-zones tr[data-zone]')].map((tr) => ({ id: tr.dataset.zone, loss: +tr.dataset.loss, production: +tr.dataset.production }));
  return { before, after, zones, slots: window.__water.slots };
});
const prod = water.zones.reduce((a, z) => a + z.production, 0);
const emitted = water.zones.reduce((a, z) => a + water.after[z.id].emitted - water.before[z.id].emitted, 0);
report.water = { slots: water.slots, zones: water.zones.map((z) => {
  const a = water.after[z.id], b = water.before[z.id], e = a.emitted - b.emitted, l = a.leaked - b.leaked, ar = a.arrived - b.arrived;
  return { zone: z.id, emitted: e, arrived: ar, leaked: l, leakedPct: +(100 * l / (l + ar)).toFixed(2), auditPct: z.loss, emissionPct: +(100 * e / emitted).toFixed(2), productionPct: +(100 * z.production / prod).toFixed(2) };
}) };
report.water.result = expect(report.water.zones.every((z) => Math.abs(z.leakedPct - z.auditPct) <= 1 && Math.abs(z.emissionPct - z.productionPct) <= 1), 'mass balance');

// ---- 8: frame time over the whole tour, live
if (process.argv.includes('--tour')) {
  await page.evaluate(() => window.__tour.play());
  await page.waitForTimeout(72000);
  const ft = await page.evaluate(() => ({ t: [...window.__mw.frameTimes].sort((a, b) => a - b), gl: window.__mw.gl, quality: window.__mw.quality() }));
  report.frames = { n: ft.t.length, medianMs: +ft.t[ft.t.length >> 1].toFixed(2), p95Ms: +ft.t[Math.floor(ft.t.length * 0.95)].toFixed(2), maxMs: +ft.t[ft.t.length - 1].toFixed(2), gpu: ft.gl, qualityAtEnd: ft.quality };
  report.frames.result = expect(report.frames.medianMs < 16.7, 'frame time');
}
await page.context().close();

// ---- 10: reduced motion and no WebGL land on a complete still
{
  const { page: p, log, context } = await open(1440, 900, { reducedMotion: 'reduce' });
  await ready(p); await p.waitForTimeout(1200);
  await p.screenshot({ path: join(outDir, 'reduced-motion.png') });
  const state = await p.evaluate(() => ({ counter: document.querySelector('.mw-readout-num').textContent, readoutOn: document.querySelector('.mw-readout').classList.contains('is-on'), zoneRows: document.querySelectorAll('#mw-zones tr[data-zone]').length }));
  report.reducedMotion = { ...state, errors: log.errors, result: expect(state.counter === '60%' && state.readoutOn && log.errors.length === 0, 'reduced motion') };
  await context.close();
}
{
  const { page: p, log, context } = await open(1440, 900, {}, () => { const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (type, ...a) { return type === 'webgl2' ? null : get.call(this, type, ...a); }; });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: join(outDir, 'no-webgl.png') });
  const state = await p.evaluate(() => ({ isStatic: document.getElementById('mw-stage').classList.contains('is-static'), still: getComputedStyle(document.querySelector('.mw-still')).opacity, stillLoaded: document.querySelector('.mw-still img').naturalWidth > 0, zoneRows: document.querySelectorAll('#mw-zones tr[data-zone]').length }));
  report.noWebGL = { ...state, errors: log.errors, result: expect(state.isStatic && state.stillLoaded && state.zoneRows === 6 && log.errors.length === 0, 'no WebGL') };
  await context.close();
}

await browser.close();
writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1));
console.log(fail.length ? 'FAILED: ' + fail.join(', ') : 'all checks passed');
process.exitCode = fail.length ? 1 : 0;
