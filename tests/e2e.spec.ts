import { test as base, expect, type Request } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

// Every production page as a visitor gets it, under https://plepic.com so scripts/tracking.js runs; the local server answers.

const ROOT = path.resolve(__dirname, '..');
const PRODUCTION_PAGES: string[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/production-pages.json'), 'utf8'));
const SITE = 'https://plepic.com';
const urlPath = (page: string) => '/' + page.replace(/index\.html$/, '');

const BOOKING_URL = 'https://calendar.app.google/h5sq5y19e8a11GRQ7';

// What scripts/tracking.js pushes per clicked href pattern. Google Ads bids on these: change both on purpose.
const TRACKED = [
  { pattern: 'calendar.app.google', event: 'calendar_click', sendTo: 'AW-17874572217/o9b0CIqh7vEbELmnoctC' },
  { pattern: 'mailto:kaido@plepic.com', event: 'email_click', sendTo: 'AW-17874572217/RDYVCIul7vEbELmnoctC' },
  { pattern: 'tel:+3725077333', event: 'phone_click', sendTo: 'AW-17874572217/Rl7sCI6l7vEbELmnoctC' },
  { pattern: 'linkedin.com/in/kaidokoort', event: 'linkedin_click', sendTo: 'AW-17874572217/3LOMCImm7vEbELmnoctC' },
  { pattern: 'discord.gg/', event: 'discord_click', sendTo: null },
];

const test = base.extend<{ aborted: string[] }>({
  // Safety: a request that reaches Google records a real GA4 visit or a real Ads conversion, so all but plepic.com is aborted.
  aborted: [async ({ context, baseURL }, use) => {
    const aborted: string[] = [];
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin === SITE) {
        await route.fulfill({ response: await route.fetch({ url: baseURL + url.pathname + url.search }) });
      } else {
        aborted.push(url.href);
        await route.abort();
      }
    });
    await use(aborted);
  }, { auto: true }],
});

test.describe('end to end @e2e', () => {
  test.describe('links', () => {
    test.beforeEach(async ({}, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'links and tracking are the same markup at every width');
    });

    for (const file of PRODUCTION_PAGES) {
      test(`${file}: a click on each tracked link pushes its GA4 event and Ads conversion`, async ({ page, aborted }) => {
        await page.goto(SITE + urlPath(file));
        await expect(page.locator('script[src^="/scripts/tracking.js"]'), `${file} does not load /scripts/tracking.js, so no click on it is ever counted. Add the script tag the other pages carry.`).toHaveCount(1);
        expect(aborted, 'gtag.js was requested before any interaction. It must wait for the first interaction or 5 s, or the Lighthouse performance score drops.').toEqual([]);

        await page.keyboard.press('Shift');
        await expect.poll(() => aborted.map((url) => url.split('?')[0]), {
          message: 'the first keypress did not request gtag.js and nothing else, so queued events never reach Google. Check loadTag() in scripts/tracking.js.',
          timeout: 2000,
        }).toEqual(['https://www.googletagmanager.com/gtag/js']);

        // The tracker listens on document, so it still sees a click whose navigation is cancelled here.
        await page.evaluate(() => document.addEventListener('click', (event) => event.preventDefault()));
        const hrefs = await page.locator('a[href]').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
        for (const { pattern, event, sendTo } of TRACKED.filter((tracked) => hrefs.some((href) => href.includes(tracked.pattern)))) {
          const index = hrefs.findIndex((href) => href.includes(pattern));
          const before = await page.evaluate(() => (window as any).dataLayer.length);
          await page.locator('a[href]').nth(index).dispatchEvent('click');
          const pushed = await page.evaluate(({ from, names }) => (window as any).dataLayer.slice(from)
            .filter((entry: any) => names.includes(entry[1]))
            .map((entry: any) => (entry[2].send_to ? `${entry[1]} -> ${entry[2].send_to}` : entry[1])), { from: before, names: [event, 'conversion'] });
          expect(pushed, `a click on ${hrefs[index]} on ${file} must push exactly these to dataLayer. Fix the matching branch in scripts/tracking.js, or update TRACKED here if the change is intended.`)
            .toEqual(sendTo ? [event, `conversion -> ${sendTo}`] : [event]);
        }

        const notArguments = await page.evaluate(() => (window as any).dataLayer
          .filter((entry: unknown) => Object.prototype.toString.call(entry) !== '[object Arguments]')
          .map((entry: unknown) => JSON.stringify(entry)));
        expect(notArguments, 'these dataLayer entries are not `arguments` objects, and gtag.js silently drops anything else. Push `arguments` from function gtag(){}, as scripts/tracking.js does.').toEqual([]);
      });

      test(`${file}: calls to action use the canonical URLs and every internal link resolves`, async ({ page, request }) => {
        await page.goto(SITE + urlPath(file));
        const hrefs = await page.locator('a[href]').evaluateAll((links) => links.map((link) => (link as HTMLAnchorElement).href));
        expect(hrefs.filter((href) => href.includes('forms.gle')), `${file} links to a sign-up form. The contact form (js/contact-form.js) replaced it; link to that with data-pond.`).toEqual([]);
        expect(hrefs.filter((href) => href.includes('calendar.app.google') && href !== BOOKING_URL), `${file} links to a booking page other than ${BOOKING_URL}, which every other page uses. Use that URL.`).toEqual([]);
        expect(hrefs.filter((href) => href.startsWith('mailto:') && href.split('?')[0] !== 'mailto:kaido@plepic.com'), `${file} has a mailto: link scripts/tracking.js does not count. Use mailto:kaido@plepic.com.`).toEqual([]);
        expect(hrefs.filter((href) => href.startsWith('tel:') && href !== 'tel:+3725077333'), `${file} has a tel: link scripts/tracking.js does not count. Use tel:+3725077333.`).toEqual([]);

        const broken: string[] = [];
        for (const href of new Set(hrefs.filter((href) => new URL(href).origin === SITE))) {
          const { pathname, hash } = new URL(href);
          const response = await request.get(pathname);
          if (response.status() !== 200) broken.push(`${pathname}${hash} answers ${response.status()}`);
          else if (hash && !(await response.text()).includes(`id="${hash.slice(1)}"`)) broken.push(`${pathname}${hash}: no id="${hash.slice(1)}" on ${pathname}`);
        }
        expect(broken, `${file} links to places that do not exist. Fix each href, or restore the page or id it points to.`).toEqual([]);
      });
    }

    const ANSWERS = [
      { path: '/', opener: '[data-pond=team]', choice: 'team', cohort: '', value: 504, sendTo: 'AW-17874572217/o9b0CIqh7vEbELmnoctC' },
      { path: '/training/', opener: '[data-cohort="8"] [data-pond=seat]', choice: 'seat', cohort: 'Cohort 8', value: 2500, sendTo: 'AW-17874572217/1kJMCIeh7vEbELmnoctC' },
      { path: '/et/', opener: '[data-cohort="7"] [data-pond=seat]', choice: 'seat', cohort: '7. lend', value: 2500, sendTo: 'AW-17874572217/1kJMCIeh7vEbELmnoctC' },
    ];
    for (const { path: pagePath, opener, choice, cohort, value, sendTo } of ANSWERS) {
      test(`${pagePath}: the contact form sends every answer once and counts it once`, async ({ page }) => {
        const sent: Record<string, string>[] = [];
        await page.route('**/formResponse', async (route) => {
          sent.push(Object.fromEntries(new URLSearchParams(route.request().postData()!)));
          await route.fulfill({ status: 200, body: '' });
        });
        await page.goto(SITE + pagePath);
        await expect(page.locator(`a[href="${BOOKING_URL}"]`).first(), `${pagePath} no longer links to the booking calendar. Restore it beside the form.`).toBeAttached();
        await page.mouse.move(9, 9); // js/contact-form.js loads on the visitor's first move
        await expect(page.locator('.js-pond')).toBeAttached();
        await page.locator(opener).first().click();
        await page.locator('.chips label').nth(1).click();
        await page.locator('#pond-co').fill('Test OÜ');
        await page.locator('#pond-mail').fill('test@example.com');
        await page.locator('.send button').click();
        await expect(page.locator('.stage')).toContainText('test@example.com');
        expect(sent, 'the entry ids are the Google Form\'s and scripts/weekly-curator/web-leads.py reads the choice codes; change all three together').toEqual([{
          'entry.730324747': pagePath, 'entry.833030980': choice, 'entry.2078138219': '', 'entry.131418433': '4–19',
          'entry.174816413': cohort, 'entry.1736895021': 'Test OÜ', 'entry.1022834826': 'test@example.com',
        }]);
        const counted = await page.evaluate(() => (window as any).dataLayer.map((entry: any) => Array.from(entry))
          .filter((entry: any) => ['contact_form_sent', 'conversion', 'user_data'].includes(entry[1])));
        expect(counted, 'scripts/tracking.js must keep the email from Google and count one sent answer as one event and one Ads conversion').toEqual([
          ['set', 'user_data', {}],
          ['event', 'contact_form_sent', { choice, value, currency: 'EUR' }],
          ['event', 'conversion', { send_to: sendTo, value, currency: 'EUR' }],
        ]);
      });
    }

    test('a contact form answer that cannot be sent keeps the visitor\'s words and offers mail', async ({ page }) => {
      await page.route('**/formResponse', (route) => route.abort());
      await page.goto(SITE + '/');
      await page.mouse.move(9, 9); // js/contact-form.js loads on the visitor's first move
      await expect(page.locator('.js-pond')).toBeAttached();
      await page.locator('.title-page [data-pond]').click();
      await page.locator('.stage [data-go=fish]').click();
      await page.locator('#pond-mail').fill('test@example.com');
      await page.locator('.send button').click();
      await expect(page.locator('.fail a')).toHaveAttribute('href', /^mailto:kaido@plepic\.com\?.*test%40example\.com/);
      await expect(page.locator('#pond-mail')).toHaveValue('test@example.com');
    });

    test('the language switch links the homepage and /et/ both ways', async ({ page }) => {
      await page.goto(SITE + '/');
      await expect(page.locator('a[href="/et/"][hreflang="et"]').first(), 'the homepage lost its EST switch to /et/. Restore it in the header.').toBeAttached();
      await page.goto(SITE + '/et/');
      await expect(page.locator('a[href="/"][hreflang="en"]').first(), '/et/ lost its ENG switch back to /. Restore it in the header.').toBeAttached();
    });
  });

  for (const file of PRODUCTION_PAGES) {
    test(`${file}: loads and scrolls to the end with no script error, console error or failed request`, async ({ page, aborted }) => {
      const problems: string[] = [];
      const inFlight = new Set<Request>();
      page.on('pageerror', (error) => problems.push(`uncaught: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error' && !aborted.includes(message.location().url)) problems.push(`console.error: ${message.text()}`);
      });
      page.on('request', (request) => inFlight.add(request));
      page.on('requestfinished', (request) => inFlight.delete(request));
      page.on('requestfailed', (request) => {
        inFlight.delete(request);
        if (!aborted.includes(request.url())) problems.push(`failed: ${request.url()} (${request.failure()!.errorText})`);
      });
      page.on('response', (response) => {
        if (response.status() >= 400) problems.push(`${response.status()}: ${response.url()}`);
      });

      await page.goto(SITE + urlPath(file));
      // Step a viewport at a time: lazy images and reveals load only once they near the viewport.
      await page.evaluate(async () => {
        for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) {
          scrollTo({ top: y, behavior: 'instant' });
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      });
      // networkidle fires once per page load, often before the last scroll step, so wait on the requests themselves.
      await expect.poll(() => [...inFlight].map((request) => request.url()), {
        message: `${file} has requests that never finish. A visitor's browser waits on them too; find and fix each one.`,
      }).toEqual([]);
      expect(problems, `${file} reports errors to a visitor's browser. Fix each one; do not exclude it here.`).toEqual([]);
    });
  }
});
