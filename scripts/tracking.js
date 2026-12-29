// GA4 + Google Ads init
(function() {

// The privacy policy commits us to honouring Do Not Track, so the tag is injected
// here rather than in the page head: when the signal is set we make no request to
// Google at all, set no cookies, and bind no listeners.
var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
if (dnt === '1' || dnt === 'yes') return;

// Only the live site reports. CI and local Playwright runs load these pages on
// localhost from US servers, and were most of GA4's sessions.
if (!/(^|\.)plepic\.com$/.test(location.hostname)) return;

// The tag (~350 KB with the Ads tag it pulls in) loads at the visitor's first
// interaction, or 5 s after load, whichever comes first. Parsed during page load
// it blocks the main thread for 100-450 ms on a slow phone and costs the
// Lighthouse 100 gate its performance score. gtag() calls below queue in
// dataLayer meanwhile and send when it arrives; a visitor who leaves within
// those seconds without touching the page goes unrecorded.
var tagRequested = false;
function loadTag() {
  if (tagRequested) return;
  tagRequested = true;
  var tag = document.createElement('script');
  tag.async = true;
  tag.src = 'https://www.googletagmanager.com/gtag/js?id=G-65CCEV6RS9';
  document.head.appendChild(tag);
}
['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach(function(type) {
  window.addEventListener(type, loadTag, { once: true, passive: true });
});
function afterLoad() { setTimeout(loadTag, 5000); }
if (document.readyState === 'complete') afterLoad();
else window.addEventListener('load', afterLoad, { once: true });

window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
// Google's tag otherwise reads the email typed into the contact form and sends a
// hash of it with every hit. An empty user_data stops that; conversions still count.
gtag('set', 'user_data', {});
gtag('js', new Date());
gtag('config', 'G-65CCEV6RS9');
// No Ads page view on load: it sets a third-party doubleclick cookie, which
// fails Lighthouse Best Practices, and no campaign targets a remarketing list.
// The config still stores the gclid, so the click conversions below keep
// their attribution.
gtag('config', 'AW-17874572217', { send_page_view: false });

// Conversion tracking (GA4 events + Google Ads conversions).
// Values are modeled intent.
document.addEventListener('click', function(e) {
  var link = e.target.closest('a');
  if (!link) return;
  var href = link.href || '';

  if (href.indexOf('calendar.app.google') !== -1) {
    gtag('event', 'calendar_click', { value: 504, currency: 'EUR' });
    gtag('event', 'conversion', {
      'send_to': 'AW-17874572217/o9b0CIqh7vEbELmnoctC',
      'value': 504, 'currency': 'EUR'
    });
  } else if (href.indexOf('mailto:kaido@plepic.com') !== -1) {
    gtag('event', 'email_click', { value: 5, currency: 'EUR' });
    gtag('event', 'conversion', {
      'send_to': 'AW-17874572217/RDYVCIul7vEbELmnoctC',
      'value': 5, 'currency': 'EUR'
    });
  } else if (href.indexOf('tel:+3725077333') !== -1) {
    gtag('event', 'phone_click', { value: 5, currency: 'EUR' });
    gtag('event', 'conversion', {
      'send_to': 'AW-17874572217/Rl7sCI6l7vEbELmnoctC',
      'value': 5, 'currency': 'EUR'
    });
  } else if (href.indexOf('linkedin.com/in/kaidokoort') !== -1) {
    gtag('event', 'linkedin_click', { value: 1, currency: 'EUR' });
    gtag('event', 'conversion', {
      'send_to': 'AW-17874572217/3LOMCImm7vEbELmnoctC',
      'value': 1, 'currency': 'EUR'
    });
  } else if (href.indexOf('discord.gg/') !== -1) {
    gtag('event', 'discord_click', { value: 2, currency: 'EUR' });
  }
});

// The contact form (js/contact-form.js): one event per step, one when it is sent.
// A reservation is the Ads action "Training Registration Click" at the seat price,
// EUR 2,500 (Kaido, 2026-12-29). A training enquiry counts as a booked call.
// Asking for a fish is no training lead, so Ads skips it.
document.addEventListener('contact-form', function(e) {
  if (e.detail.step) {
    gtag('event', 'contact_form_step', { step: e.detail.step });
    return;
  }
  var seat = e.detail.sent === 'seat';
  var value = seat ? 2500 : e.detail.sent === 'fish' ? 0 : 504;
  gtag('event', 'contact_form_sent', { choice: e.detail.sent, value: value, currency: 'EUR' });
  if (value) {
    gtag('event', 'conversion', {
      'send_to': 'AW-17874572217/' + (seat ? '1kJMCIeh7vEbELmnoctC' : 'o9b0CIqh7vEbELmnoctC'),
      'value': value, 'currency': 'EUR'
    });
  }
});

// Homepage scroll depth tracking (25/50/75/100%)
(function() {
  var scrollThresholds = [25, 50, 75, 100];
  var firedThresholds = {};
  window.addEventListener('scroll', function() {
    var scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    var docHeight = document.documentElement.scrollHeight - document.documentElement.clientHeight;
    if (docHeight <= 0) return;
    var scrollPercent = Math.round((scrollTop / docHeight) * 100);
    for (var i = 0; i < scrollThresholds.length; i++) {
      var threshold = scrollThresholds[i];
      if (scrollPercent >= threshold && !firedThresholds[threshold]) {
        firedThresholds[threshold] = true;
        gtag('event', 'scroll_depth', { percent: threshold, page_path: window.location.pathname });
      }
    }
  }, { passive: true });
})();

// Training page #pricing section visibility
(function() {
  if (typeof IntersectionObserver === 'undefined') return;
  var pricingSection = document.getElementById('pricing');
  if (!pricingSection) return;
  var fired = false;
  var observer = new IntersectionObserver(function(entries) {
    entries.forEach(function(entry) {
      if (entry.isIntersecting && !fired) {
        fired = true;
        gtag('event', 'pricing_section_view', { page_path: window.location.pathname });
        observer.disconnect();
      }
    });
  }, { threshold: 0.5 });
  observer.observe(pricingSection);
})();

})();
