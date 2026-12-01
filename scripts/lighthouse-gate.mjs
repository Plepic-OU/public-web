// The Lighthouse gate: every production page scores 100 in performance,
// accessibility, best practices and SEO, on mobile and on desktop.
//
// Usage: node scripts/lighthouse-gate.mjs [baseUrl]   (default http://localhost:8080)
//
// Serve the built site (npm run build:site), never the raw source: production
// minifies the CSS, and a gate on unminified CSS measures a page nobody gets.
// A first run at 100 passes. Otherwise two more runs decide by median, because
// one simulated-throttling run can dip a point on a busy runner.
import fs from 'node:fs';
import lighthouse from 'lighthouse';
import desktopConfig from 'lighthouse/core/config/desktop-config.js';
import * as chromeLauncher from 'chrome-launcher';
import playwright from '@playwright/test';

const base = (process.argv[2] || 'http://localhost:8080').replace(/\/$/, '');
const pages = JSON.parse(fs.readFileSync(new URL('../tests/production-pages.json', import.meta.url), 'utf8'));
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];
// scripts/tracking.js reports only on plepic.com. There the tags load and are
// measured, but GA4 hits are blocked so the gate records no visitor sessions.
const blockedUrlPatterns = /plepic\.com$/.test(new URL(base).hostname) ? ['*/g/collect*'] : [];
const chromePath = playwright.chromium.executablePath();

const urlFor = (page) => base + '/' + page.replace(/index\.html$/, '');
const score = (lhr, id) => Math.round(lhr.categories[id].score * 100);
const perfect = (lhr) => CATEGORIES.every((id) => score(lhr, id) === 100);

async function audit(url, formFactor) {
  const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: ['--headless=new', '--no-sandbox'] });
  const flags = { port: chrome.port, logLevel: 'error', onlyCategories: CATEGORIES, blockedUrlPatterns };
  const result = await lighthouse(url, flags, formFactor === 'desktop' ? desktopConfig : undefined);
  await chrome.kill();
  return result.lhr;
}

function failingAudits(lhr, id) {
  return lhr.categories[id].auditRefs
    .filter((ref) => ref.weight > 0 && lhr.audits[ref.id].score !== null && lhr.audits[ref.id].score < 1)
    .map((ref) => ref.id);
}

const failures = [];
for (const page of pages) {
  for (const formFactor of ['mobile', 'desktop']) {
    const url = urlFor(page);
    const runs = [await audit(url, formFactor)];
    if (!perfect(runs[0])) runs.push(await audit(url, formFactor), await audit(url, formFactor));
    const median = Object.fromEntries(CATEGORIES.map((id) => {
      const sorted = runs.map((lhr) => score(lhr, id)).sort((a, b) => a - b);
      return [id, sorted[Math.floor(sorted.length / 2)]];
    }));
    const ok = CATEGORIES.every((id) => median[id] === 100);
    const line = CATEGORIES.map((id) => `${id} ${median[id]}`).join(', ');
    console.log(`${ok ? 'PASS' : 'FAIL'} ${formFactor.padEnd(7)} ${url}  ${line}  (${runs.length} run${runs.length > 1 ? 's' : ''})`);
    if (!ok) {
      for (const id of CATEGORIES.filter((c) => median[c] < 100)) {
        failures.push(`${formFactor} ${url} ${id} ${median[id]}: ${failingAudits(runs[0], id).join(', ')}`);
      }
    }
  }
}

if (failures.length) {
  console.error('\nLighthouse gate failed. Every category must be 100:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('\nLighthouse gate passed: every page is 100 in all four categories, mobile and desktop.');
