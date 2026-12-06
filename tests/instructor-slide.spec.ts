import { test, expect } from '@playwright/test';

/**
 * The instructor career: one uniform HTML component per instructor, set as a
 * two-page spread whose timeline runs across both pages.
 *
 * On a fine pointer at 1024px and up, hovering or focusing an instructor opens
 * the spread over the instructor grid. While open it owns the pointer, so
 * moving from the entry onto the spread keeps it open and leaving both closes
 * it; Escape closes it from the keyboard. On touch and narrow viewports the
 * entry's button opens the same career in a native dialog. These are the
 * guards: the right career for the right entry, dismissal, keyboard focus and
 * Escape, a spread that always fits the viewport with each logo row on one
 * line, and the dialog on touch.
 *
 * The spread covers the entries, so the tests move the mouse to an entry's
 * centre instead of using hover(), whose actionability check would see the
 * open spread as an obstruction.
 */

const INSTRUCTORS = ['joosep', 'kaido', 'vootele', 'jevgeni', 'aivo', 'ivo', 'andres', 'neeme'];

const cv = (who: string) => `.instructor-cvs .cv[data-instructor="${who}"]`;

const pointAt = async (page, selector) => {
  const box = (await page.locator(selector).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
};

// The running head, which the spread never covers.
const pointAway = (page) => page.mouse.move(5, 5);

const visibilityOf = (page, who) =>
  page.evaluate(
    (selector) => {
      const style = getComputedStyle(document.querySelector(selector));
      return `${style.visibility}/${style.opacity}`;
    },
    cv(who),
  );

test.describe('instructor CV', () => {
  test('each card shows its own CV, and only its own', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    for (const who of INSTRUCTORS) {
      await page.locator(`.team-card[data-instructor="${who}"]`).scrollIntoViewIfNeeded();
      await pointAt(page, `.team-card[data-instructor="${who}"] .cv-open`);
      await expect.poll(() => visibilityOf(page, who), { timeout: 2000 }).toBe('visible/1');

      for (const other of INSTRUCTORS.filter((i) => i !== who)) {
        expect(await visibilityOf(page, other), other).toBe('hidden/0');
      }
      await pointAway(page);
      await expect.poll(() => visibilityOf(page, who), { timeout: 2000 }).toBe('hidden/0');
    }
  });

  test('the spread stays open under the pointer and closes when it leaves', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    await pointAt(page, '.team-card[data-instructor="kaido"] .cv-open');
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('visible/1');

    // Across the spread, over the entries it covers: still Kaido, nobody else.
    const spread = (await page.locator(cv('kaido')).boundingBox())!;
    for (const [fx, fy] of [[0.5, 0.5], [0.1, 0.9], [0.9, 0.1]]) {
      await page.mouse.move(spread.x + spread.width * fx, spread.y + spread.height * fy);
      expect(await visibilityOf(page, 'kaido')).toBe('visible/1');
    }

    await pointAway(page);
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('hidden/0');
  });

  test('keyboard focus on a card shows its CV', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    for (const who of INSTRUCTORS) {
      await page.focus(`.team-card[data-instructor="${who}"] .cv-open`);
      await expect.poll(() => visibilityOf(page, who), { timeout: 2000 }).toBe('visible/1');
    }
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect.poll(() => visibilityOf(page, 'neeme'), { timeout: 2000 }).toBe('hidden/0');
  });

  test('Escape closes the spread, and the next instructor opens it again', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    await page.focus('.team-card[data-instructor="kaido"] .cv-open');
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('visible/1');
    await page.keyboard.press('Escape');
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('hidden/0');
    await page.keyboard.press('Tab');
    await expect.poll(() => visibilityOf(page, 'vootele'), { timeout: 2000 }).toBe('visible/1');
  });

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 640 }, { width: 1024, height: 600 }]) {
    test(`every spread fits inside a ${viewport.width}x${viewport.height} viewport with its timeline on one line`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

      await page.setViewportSize(viewport);
      await page.goto('/');
      await page.waitForLoadState('networkidle');
      await page.locator('#team').scrollIntoViewIfNeeded();

      for (const who of INSTRUCTORS) {
        await page.focus(`.team-card[data-instructor="${who}"] .cv-open`);
        await expect.poll(() => visibilityOf(page, who), { timeout: 2000 }).toBe('visible/1');

        const geometry = await page.evaluate((selector) => {
          const el = document.querySelector(selector) as HTMLElement;
          const box = el.getBoundingClientRect();
          const timeline = el.querySelector('.cv-timeline') as HTMLElement;
          // A row is one line when every logo's centre sits at the same height.
          const lines = [...el.querySelectorAll('.cv-row')].map((row) =>
            new Set([...row.children].map((li) => { const r = li.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })).size);
          return {
            pointerEvents: getComputedStyle(el).pointerEvents,
            top: box.top, bottom: box.bottom, left: box.left, right: box.right,
            timelineBottom: timeline.getBoundingClientRect().bottom,
            clipped: el.scrollHeight - el.clientHeight,
            timelineScrolls: timeline.scrollWidth > timeline.clientWidth,
            lines,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
          };
        }, cv(who));

        // The open spread owns the pointer, which is what keeps it open while the reader is on it.
        expect(geometry.pointerEvents, who).toBe('auto');
        // The timeline is one continuum: one row of logos above the arrow and one below, nothing scrolled away.
        expect(geometry.lines, who).toEqual([1, 1]);
        expect(geometry.timelineScrolls, who).toBe(false);
        expect(geometry.clipped, who).toBeLessThanOrEqual(0);
        // The whole CV, timeline included, is inside the viewport.
        expect(geometry.top, who).toBeGreaterThanOrEqual(0);
        expect(geometry.bottom, who).toBeLessThanOrEqual(geometry.innerHeight);
        expect(geometry.timelineBottom, who).toBeLessThanOrEqual(geometry.bottom);
        expect(geometry.left, who).toBeGreaterThanOrEqual(0);
        expect(geometry.right, who).toBeLessThanOrEqual(geometry.innerWidth);
        // A wide overlay must not widen the document.
        expect(geometry.scrollWidth, who).toBeLessThanOrEqual(geometry.innerWidth);
      }
    });
  }

  test('reduced motion: the CV appears with no transition', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const transition = await page.evaluate(
      (selector) => getComputedStyle(document.querySelector(selector)!).transitionDuration,
      cv('kaido'),
    );
    expect(parseFloat(transition)).toBeLessThan(0.001);
  });

  test('touch: a tap opens the CV in a dialog, Escape closes it, and no panel is shown', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'this is the touch-device guard');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.instructor-cvs')!).display)).toBe('none');

    for (const who of INSTRUCTORS) {
      const open = page.locator(`.team-card[data-instructor="${who}"] .cv-open`);
      await open.scrollIntoViewIfNeeded();
      await open.tap();

      const dialog = page.locator('dialog.cv-dialog');
      await expect(dialog).toBeVisible();
      await expect(dialog.locator(`.cv[data-instructor="${who}"] .cv-title`)).toContainText('Instructor');
      await expect(dialog.locator('.cv-close')).toBeVisible();

      const widths = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        dialogScroll: document.querySelector('dialog')!.scrollWidth,
        dialogClient: document.querySelector('dialog')!.clientWidth,
      }));
      expect(widths.scrollWidth, who).toBeLessThanOrEqual(widths.innerWidth);
      expect(widths.dialogScroll, who).toBeLessThanOrEqual(widths.dialogClient);

      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    }

    await page.locator('.team-card[data-instructor="kaido"] .cv-open').tap();
    await page.locator('dialog.cv-dialog .cv-close').tap();
    await expect(page.locator('dialog.cv-dialog')).toBeHidden();
  });
});
