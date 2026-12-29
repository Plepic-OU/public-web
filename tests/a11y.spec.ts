import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import * as fs from 'fs';
import * as path from 'path';

const PRODUCTION_PAGES: string[] = JSON.parse(fs.readFileSync(path.join(__dirname, 'production-pages.json'), 'utf8'));
const pages = PRODUCTION_PAGES.map((file) => ({ name: file, path: '/' + file.replace(/index\.html$/, '') }));

for (const page of pages) {
  test(`accessibility - ${page.name} @a11y`, async ({ page: browserPage }) => {
    // Reduced motion shows every scroll reveal, so axe scans the whole page and not only the first screen.
    await browserPage.emulateMedia({ reducedMotion: 'reduce' });
    await browserPage.goto(page.path);
    await browserPage.mouse.move(9, 9); // loads the contact form
    await browserPage.waitForLoadState('networkidle');

    const accessibilityScanResults = await new AxeBuilder({ page: browserPage })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .options({ rules: { 'label-content-name-mismatch': { enabled: true } } }) // WCAG 2.5.3; axe ships it disabled as experimental
      .exclude('iframe') // Third-party embed internals (YouTube player DOM) are not ours to fix
      .exclude('.company-logo--word') // Client names set as logotypes: WCAG 1.4.3 sets no contrast minimum for logos
      .analyze();

    // Filter for serious and critical violations only
    const seriousViolations = accessibilityScanResults.violations.filter(
      (violation) => violation.impact === 'serious' || violation.impact === 'critical'
    );

    // Log all violations for debugging
    if (seriousViolations.length > 0) {
      console.log(`\nSerious/Critical violations on ${page.name}:`);
      for (const violation of seriousViolations) {
        console.log(`  - ${violation.id}: ${violation.description}`);
        console.log(`    Impact: ${violation.impact}`);
        console.log(`    Affected elements: ${violation.nodes.length}`);
      }
    }

    expect(seriousViolations).toEqual([]);
  });
}
