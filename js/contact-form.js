// The contact form that closes the homepage, /training/ and /et/: a fish, or learn to fish.
// Answers go to the Google Form "plepic.com contact form"; a scheduled job turns each into a Pipedrive lead.
(() => {
  const FORM = 'https://docs.google.com/forms/d/e/1FAIpQLScWBJvbri8qSSTvpQRkiu5K-cBz51PAhMbyhXcifAehBTPWsA/formResponse';
  const FIELD = { Page: 730324747, Choice: 833030980, Need: 2078138219, Engineers: 131418433, Cohort: 174816413, Company: 1736895021, Email: 1022834826 };
  const CAL = 'https://calendar.app.google/h5sq5y19e8a11GRQ7';
  const T = {
    en: {
      ask: 'How should your software team get more out of AI?', or: 'or', fish: ['A fish,', 'Somebody does it for you'], rod: ['learn to fish?', 'Your team learns to do it, and the state helps pay'], fishCrumb: 'Fish', rodCrumb: 'Learn to fish',
      q: 'What holds you back the most?',
      people: ['People', 'Our software engineers get too little out of AI'], process: ['Process', 'Work gets stuck between teams'], data: ['Data', 'Our data is scattered or wrong'],
      peopleR: ['Then learn to fish', 'Six Fridays in your own codebase, taught by engineers who ship production code every week. ~90% state-refunded.'],
      processR: ['We can help with part of that', 'Training alone will not fix your processes. But many teams have used our course to agree on new ways of working and try them out together.'], more: 'Tell me more',
      dataR: ['A course will not fix that', 'Scattered or wrong data needs a data engineer.'],
      fishR: ['We teach fishing', 'If you still want somebody to do it for you, leave your email. Kaido will tell you honestly whether we can.'],
      toPeople: 'Our engineers need new skills too', toRod: 'Then teach us to fish', rods: 'How many software engineers?', sizes: ['1–3', '4–19', '20 or more'],
      email: 'Your email', send: 'Ask Kaido to write', company: 'Company', seatP: (p) => `Six training days, 9:00–15:30 Estonian time. €${Number(p).toLocaleString('en')} + VAT per engineer. ~90% state-refunded for most Estonian employers.`, team: ['A cohort for your team', 'Your company alone: about 20 engineers, six Fridays, each in their own repo.'], askTeam: 'Ask for your own cohort', sending: 'Sending…', fail: 'That did not go through. Please write to', website: 'Leave this empty', reserve: 'Reserve seats',
      done: 'Kaido has your message', doneP: (e) => `We reply to ${e} by the end of the next working day. If you would rather talk, pick a time now.`, book: 'Book a 20-minute call', doneSeat: 'Your seats are with Kaido', doneSeatP: (c, n, e) => `${c}, software engineers: ${n}. We confirm at ${e} by the end of the next working day. If you have a question, pick a time to talk.`, restart: 'Start again',
      direct: 'Or straight to Kaido:', back: 'Change answer: ',
    },
    et: {
      ask: 'Kuidas saaks teie tarkvaratiim tehisarust rohkem kasu?', or: 'või', fish: ['Kala', 'Keegi teeb teie eest ära'], rod: ['õng', 'Teie tiim õpib ise, Töötukassa toetab'], fishCrumb: 'Kala', rodCrumb: 'Õng',
      q: 'Mis teid praegu kõige rohkem pidurdab?',
      people: ['Inimesed', 'Tarkvarainsenerid saavad tehisarust liiga vähe kasu'], process: ['Protsess', 'Töö jääb tiimide vahel toppama'], data: ['Andmed', 'Andmed on killustunud või vigased'],
      peopleR: ['Siis on teil vaja õnge', 'Kuus reedet teie enda koodibaasis. Õpetavad insenerid, kes ise iga nädal tarkvara arendavad. Enamik Eesti tööandjaid saab umbes 99% hinnast tagasi.'],
      processR: ['Siin saame aidata osaliselt', 'Koolitus üksi protsesse korda ei tee. Aga paljud tiimid on kasutanud koolitust selleks, et uutes tööviisides kokku leppida ja need kohe koos järele proovida.'], more: 'Räägi lähemalt',
      dataR: ['Selles koolitusest abi ei ole', 'Killustunud või vigased andmed saab korda teha andmeinsener.'],
      fishR: ['Meie õpetame kala püüdma', 'Kui soovite siiski, et keegi selle teie eest ära teeks, jätke oma e-posti aadress. Kaido ütleb ausalt, kas saame aidata.'],
      toPeople: 'Ka meie insenerid vajavad uusi oskusi', toRod: 'Vaatan hoopis õnge', rods: 'Mitmele tarkvarainsenerile?', sizes: ['1–3', '4–19', '20 või rohkem'],
      email: 'Teie e-posti aadress', send: 'Saada Kaidole', company: 'Ettevõte', seatP: (p) => `Kuus koolituspäeva, kell 9.00–15.30. ${p} € + km inseneri kohta. Enamik Eesti tööandjaid saab umbes 99% hinnast tagasi.`, team: ['Koolitus teie oma tiimile', 'Ainult teie ettevõte: umbes 20 tarkvarainseneri, kuus reedet, igaüks oma koodibaasis.'], askTeam: 'Küsi koolitust oma tiimile', sending: 'Saadan…', fail: 'Saatmine ei õnnestunud. Palun kirjutage aadressil', website: 'Jätke see tühjaks', reserve: 'Broneeri kohad',
      done: 'Kaido sai teie sõnumi', doneP: (e) => `Vastame aadressile ${e} hiljemalt järgmise tööpäeva lõpuks. Kui soovite pigem rääkida, valige kohe aeg.`, book: 'Broneeri 20-minutiline kõne', doneSeat: 'Kaido sai teie broneeringu', doneSeatP: (c, n, e) => `${c}, tarkvarainsenere: ${n}. Kinnitame kohad aadressile ${e} hiljemalt järgmise tööpäeva lõpuks. Kui teil on küsimusi, valige kõne aeg.`, restart: 'Alusta uuesti',
      direct: 'Või otse Kaidole:', back: 'Muuda vastust: ',
    },
  };
  const root = document.querySelector('.pond');
  const stage = root.querySelector('.stage');
  const crumbs = root.querySelector('.tackle ol');
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const t = T[document.documentElement.lang === 'et' ? 'et' : 'en'];
  let step = 'start', mail = '', size = '', company = '', cohort = document.querySelector('[data-cohort]');
  const cohortName = () => cohort.querySelector('b').textContent;

  const row = (k) => `<button type="button" data-go="${k}"><b>${t[k][0]}</b><span>${t[k][1]}</span></button>`;
  const head = (r) => `<h3 tabindex="-1">${r[0]}</h3><p>${r[1]}</p>`;
  const rods = (must) => `<fieldset><legend>${t.rods}</legend><div class="chips">${t.sizes.map((s, i) => `<label><input type="radio" name="rods" value="${i}"${must ? " required" : ""}${size === String(i) ? " checked" : ""}>${s}</label>`).join('')}</div></fieldset>`;
  const send = (label) => `<label class="f" for="pond-mail">${t.email}</label><div class="send"><input class="t" id="pond-mail" type="email" autocomplete="email" pattern="[^@\\s]+@[^@\\s]+\\.[^@\\s]+" required value="${esc(mail)}"><button class="btn btn-primary btn-lg">${label}</button></div><label class="trap" aria-hidden="true">${t.website}<input name="website" tabindex="-1" autocomplete="off"></label><p class="fail" role="alert"></p>`;
  const turn = (label, go) => `<button type="button" class="btn btn-outline btn-lg" data-go="${go}">${label}</button>`;

  const after = () => `<p><a class="btn btn-primary btn-lg" href="${CAL}" target="_blank" rel="noopener noreferrer">${t.book}</a> <button type="button" class="btn btn-ghost btn-lg" data-go="start">${t.restart}</button></p>`;

  // depth: how far the line is down. trail: the answers hanging on it.
  const steps = {
    start: { depth: .12, trail: [], html: () => `<p class="ask">${t.ask}</p><h3 class="choice" tabindex="-1"><button type="button" data-go="fish"><span class="word">${t.fish[0]}</span><span class="cap">${t.fish[1]}</span></button> <span class="or">${t.or}</span> <button type="button" data-go="where"><span class="word">${t.rod[0]}</span><span class="cap">${t.rod[1]}</span></button></h3>` },
    where: { depth: .45, trail: [['rodCrumb', 'start']], html: () => `<h3 tabindex="-1">${t.q}</h3><div class="rows">${row('people')}${row('process')}${row('data')}</div>` },
    people: { depth: .8, trail: [['rodCrumb', 'start'], ['people', 'where']], html: () => `${head(t.peopleR)}<form>${rods()}${send(t.send)}</form>` },
    processMore: { depth: .8, trail: [['rodCrumb', 'start'], ['process', 'where']], html: () => `${head(t.peopleR)}<form>${rods()}${send(t.send)}</form>` },
    process: { depth: .52, trail: [['rodCrumb', 'start'], ['process', 'where']], html: () => head(t.processR) + turn(t.more, 'processMore') },
    data: { depth: .52, trail: [['rodCrumb', 'start'], ['data', 'where']], html: () => head(t.dataR) + turn(t.toPeople, 'people') },
    fish: { depth: .45, trail: [['fishCrumb', 'start']], html: () => `${head(t.fishR)}<form>${send(t.send)}</form><p class="turn">${turn(t.toRod, 'where')}</p>` },
    seat: { depth: .8, trail: [], html: () => `${head([`${cohortName()}, ${cohort.querySelector('span').textContent}`, t.seatP(cohort.dataset.price)])}<form>${rods(true)}<label class="f" for="pond-co">${t.company}</label><input class="t" id="pond-co" autocomplete="organization" required value="${esc(company)}">${send(t.reserve)}</form>` },
    team: { depth: .8, trail: [], html: () => `${head(t.team)}<form>${rods()}<label class="f" for="pond-co">${t.company}</label><input class="t" id="pond-co" autocomplete="organization" required value="${esc(company)}">${send(t.askTeam)}</form>` },
    doneSeat: { depth: 1, trail: [], html: () => `${head([t.doneSeat, t.doneSeatP(cohortName(), t.sizes[size], esc(mail))])}${after()}` },
    done: { depth: 1, trail: [], html: () => `${head([t.done, t.doneP(esc(mail))])}${after()}` },
  };
  const show = (name, focus) => {
    step = name;
    const s = steps[name];
    root.style.setProperty('--line-depth', s.depth);
    crumbs.innerHTML = s.trail.map(([k, go]) => { const w = Array.isArray(t[k]) ? t[k][0] : t[k]; return `<li><button type="button" data-go="${go}" aria-label="${t.back}${w}">${w}</button></li>`; }).join('');
    stage.innerHTML = s.html();
    if (focus) stage.querySelector('h3').focus({ preventScroll: true });
  };
  // scripts/tracking.js counts these; it alone knows whether the visitor allows counting.
  const tell = (detail) => document.dispatchEvent(new CustomEvent('contact-form', { detail }));
  const go = (name) => { history.pushState({ pond: name }, ''); show(name, true); tell({ step: name }); };
  root.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) go(b.dataset.go); });
  root.addEventListener('input', (e) => { const f = e.target; if (f.name === 'rods') size = f.value; else if (f.type === 'email') mail = f.value; else if (f.id === 'pond-co') company = f.value; });
  addEventListener('popstate', (e) => { const name = e.state?.pond || 'start'; if (name !== step) show(name, true); });
  root.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = e.target.querySelector('.send button'), label = button.textContent, from = step;
    const choice = { people: 'learn', processMore: 'learn' }[from] || from;
    const answers = {
      Page: location.pathname, Choice: choice, Need: { people: 'people', processMore: 'process' }[from] || '',
      Engineers: size && t.sizes[size], Cohort: from === 'seat' ? cohortName() : '', Company: ['seat', 'team'].includes(from) ? company : '', Email: mail,
    };
    if (!e.target.elements.website.value) {
      button.disabled = true;
      button.textContent = t.sending;
      const body = new URLSearchParams(Object.entries(answers).map(([k, v]) => [`entry.${FIELD[k]}`, v]));
      try {
        // Google sends no CORS headers here: a lost connection rejects, any answer resolves.
        await fetch(FORM, { method: 'POST', mode: 'no-cors', body });
      } catch {
        button.disabled = false;
        button.textContent = label;
        const text = encodeURIComponent(Object.entries(answers).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n'));
        e.target.querySelector('.fail').innerHTML = `${t.fail} <a href="mailto:kaido@plepic.com?subject=plepic.com&body=${text}">kaido@plepic.com</a>`;
        return;
      }
      tell({ sent: choice });
    }
    go(from === 'seat' ? 'doneSeat' : 'done');
  });
  document.querySelectorAll('[data-pond]').forEach((link) => link.addEventListener('click', (e) => {
    e.preventDefault();
    if (link.dataset.pond === 'seat') cohort = link.closest('[data-cohort]') || document.querySelector('[data-cohort]');
    if (link.dataset.pond === 'team') size = '2';
    go(link.dataset.pond);
    root.scrollIntoView();
  }));
  root.classList.add('js-pond');
  show('start');
})();
