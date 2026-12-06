import { test, expect } from '@playwright/test';

/**
 * The instructor career: one uniform HTML component per instructor.
 *
 * On a hovering pointer from 1025px, hovering or focusing an instructor opens
 * their career as the facing page across the spine, so the entry stays in
 * view. On touch and below 1025px there is no career at all: the author list
 * stands alone. The hover path is pure CSS (:has() plus a media query), so
 * nothing else fails when it breaks. These are the guards: the right career
 * for the right entry, dismissal on mouse-away and on Escape, keyboard focus,
 * a page that fits the viewport beside its entry with the timeline on one line
 * per row, and nothing on touch.
 */

const INSTRUCTORS = ['joosep', 'kaido', 'vootele', 'jevgeni', 'aivo', 'ivo', 'andres', 'neeme'];

const cv = (who: string) => `.instructor-cvs .cv[data-instructor="${who}"]`;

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
      await page.hover(`.team-card[data-instructor="${who}"] .cv-open`);
      await expect.poll(() => visibilityOf(page, who), { timeout: 2000 }).toBe('visible/1');

      for (const other of INSTRUCTORS.filter((i) => i !== who)) {
        expect(await visibilityOf(page, other), other).toBe('hidden/0');
      }
    }
  });

  test('the CV dismisses when the pointer moves away', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop', 'hover preview is desktop only');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    await page.hover('.team-card[data-instructor="kaido"] .cv-open');
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('visible/1');

    await page.hover('#team h2');
    await expect.poll(() => visibilityOf(page, 'kaido'), { timeout: 2000 }).toBe('hidden/0');
  });

  test('Escape closes the career until the reader moves to another instructor', async ({ page }, testInfo) => {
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

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 680 }, { width: 1100, height: 600 }]) {
    test(`every career fits a ${viewport.width}x${viewport.height} viewport beside its entry, its timeline one line per row`, async ({ page }, testInfo) => {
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
          const entry = document.querySelector(`.team-card[data-instructor="${el.dataset.instructor}"]`)!.getBoundingClientRect();
          // A row is one line when every logo's centre sits at the same height.
          const lines = [...el.querySelectorAll('.cv-row')].map((row) =>
            new Set([...row.children].map((li) => { const r = li.getBoundingClientRect(); return Math.round(r.top + r.height / 2); })).size);
          return {
            overlap: Math.max(0, Math.min(box.right, entry.right) - Math.max(box.left, entry.left)),
            lines,
            clipped: el.scrollHeight - el.clientHeight,
            pointerEvents: getComputedStyle(el).pointerEvents,
            top: box.top, bottom: box.bottom, left: box.left, right: box.right,
            timelineBottom: el.querySelector('.cv-timeline')!.getBoundingClientRect().bottom,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
            innerHeight: window.innerHeight,
          };
        }, cv(who));

        // pointer-events: none is what makes mouse-away dismissal reliable: the
        // panel must never own :hover, or it would keep itself open.
        expect(geometry.pointerEvents, who).toBe('none');
        // The facing page leaves its entry in view.
        expect(geometry.overlap, who).toBe(0);
        // The timeline is one continuum: one row of logos above the arrow and one below.
        expect(geometry.lines, who).toEqual([1, 1]);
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

  test('touch: the author list stands alone, with no career and no button', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'this is the touch-device guard');

    await page.goto('/');
    await page.waitForLoadState('networkidle');
    await page.locator('#team').scrollIntoViewIfNeeded();

    const shown = await page.evaluate(() => ({
      careers: getComputedStyle(document.querySelector('.instructor-cvs')!).display,
      buttons: [...document.querySelectorAll('.cv-open')].map((b) => getComputedStyle(b).display),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(shown.careers).toBe('none');
    expect(new Set(shown.buttons)).toEqual(new Set(['none']));
    expect(shown.scrollWidth).toBeLessThanOrEqual(shown.innerWidth);
  });
});
