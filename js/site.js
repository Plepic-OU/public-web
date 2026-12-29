// What every page shares: the phone menu, the scroll reveals, the sticky call
// to action, the running head, and the curriculum's days and glossary tooltips.
(() => {
  const header = document.getElementById('header');
  const menuToggle = header.querySelector('.menu-toggle');
  const nav = header.querySelector('.nav');
  const setMenu = (open) => {
    nav.classList.toggle('active', open);
    menuToggle.setAttribute('aria-expanded', open);
    menuToggle.textContent = open ? '✕' : '☰';
  };
  menuToggle.addEventListener('click', () => setMenu(!nav.classList.contains('active')));
  nav.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => setMenu(false)));

  // Escape closes the menu first, otherwise it dismisses a shown tooltip. WCAG
  // 2.1 SC 1.4.13 forbids moving focus on dismissal, so the tooltip branch only
  // flags the trigger; styles.css hides the panel while data-tip-open="false".
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (nav.classList.contains('active')) {
      setMenu(false);
      menuToggle.focus();
      return;
    }
    const shownTip = document.querySelector('.tooltip-trigger:hover, .tooltip-trigger:focus, .tooltip-trigger:focus-within');
    if (shownTip) shownTip.setAttribute('data-tip-open', 'false');
  });
  document.querySelectorAll('.tooltip-trigger').forEach((trigger) => {
    const restore = () => trigger.removeAttribute('data-tip-open');
    trigger.addEventListener('mouseleave', restore);
    trigger.addEventListener('blur', restore);
  });

  // The head script hides the reveals before the first paint. Threshold 0: on a
  // phone a chapter can run taller than any share of it a viewport shows.
  const reveals = document.querySelectorAll('.reveal');
  if (reveals.length) {
    const revealObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        revealObserver.unobserve(entry.target);
      }
    }), { threshold: 0 });
    reveals.forEach((el) => revealObserver.observe(el));
  }

  // The sticky call to action yields while the title page or another primary CTA is on screen: one accent per viewport.
  const stickyCta = document.getElementById('stickyCta');
  if (stickyCta) {
    const onScreen = new Set();
    const ctaObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? onScreen.add(entry.target) : onScreen.delete(entry.target)));
      stickyCta.classList.toggle('visible', onScreen.size === 0);
      document.body.classList.toggle('has-sticky-cta', onScreen.size === 0);
    }, { threshold: 0 });
    [document.querySelector('.title-page'), ...document.querySelectorAll('.btn-primary, .pond')]
      .filter((el) => !stickyCta.contains(el))
      .forEach((el) => ctaObserver.observe(el));
  }

  // The running head names the chapter being read, as a book's does.
  const head = header.querySelector('.running-head');
  if (head) {
    const num = head.querySelector('.rh-num');
    const title = head.querySelector('.rh-title');
    const chapters = [...document.querySelectorAll('[data-chapter]')];
    let queued = false;
    const update = () => {
      queued = false;
      const line = header.offsetHeight + 1;
      let current = null;
      for (const chapter of chapters) if (chapter.getBoundingClientRect().top <= line) current = chapter;
      head.classList.toggle('is-on', current !== null);
      if (current && num.textContent !== current.dataset.chapter) {
        num.textContent = current.dataset.chapter;
        title.textContent = (current.querySelector('h2') || current.querySelector('.chapter-num .label')).textContent;
      }
    };
    addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
    update();
  }

  // The curriculum: one day open at a time. The markup ships every day open,
  // so a reader without the script still sees the whole syllabus.
  const cpathSteps = [...document.querySelectorAll('.cpath-step')];
  if (cpathSteps.length) {
    // Glossary tooltips are 320px wide; near a screen edge, slide the panel
    // back inside the viewport. --tip-dx moves the panel and counter-moves its arrow.
    const fitTip = (trigger) => {
      const tip = trigger.querySelector('.tooltip');
      trigger.style.setProperty('--tip-dx', '0px');
      const box = tip.getBoundingClientRect();
      const dx = Math.max(12 - box.left, 0) - Math.max(box.right - (document.documentElement.clientWidth - 12), 0);
      trigger.style.setProperty('--tip-dx', `${dx}px`);
    };
    const showDay = (step) => {
      cpathSteps.forEach((s) => {
        const open = s === step;
        s.setAttribute('aria-expanded', open);
        s.toggleAttribute('data-expanded', open);
        document.getElementById(s.getAttribute('aria-controls')).hidden = !open;
      });
      // An open panel's tooltips count toward page width even while invisible.
      document.querySelectorAll('.cpath-desc:not([hidden]) .tooltip-trigger').forEach(fitTip);
    };
    cpathSteps.forEach((step) => step.addEventListener('click', () => {
      showDay(step.getAttribute('aria-expanded') === 'true' ? null : step);
    }));
    showDay(cpathSteps[0]);
    document.querySelectorAll('.cpath-next').forEach((btn) => btn.addEventListener('click', () => {
      const step = document.getElementById(btn.dataset.next);
      showDay(step);
      step.focus({ preventScroll: true });
      step.scrollIntoView({ block: 'nearest' });
    }));
    document.querySelectorAll('.cpath .tooltip-trigger').forEach((trigger) => {
      trigger.addEventListener('mouseenter', () => fitTip(trigger));
      trigger.addEventListener('focus', () => fitTip(trigger));
      fitTip(trigger);
    });
  }
})();
