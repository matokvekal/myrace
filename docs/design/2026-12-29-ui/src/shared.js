// Prototype shell: screen / design / appearance / theme / language / device selectors, verdicts, review text. No network.
const P = {
  pin: '<path d="M12 21s-7-5.6-7-11a7 7 0 0 1 14 0c0 5.4-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5a3.5 3.5 0 0 1 0 6.6M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  heart: '<path d="M12 20s-8-4.9-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 6.1-8 11-8 11z"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  chev: '<path d="m9 5 7 7-7 7"/>', down: '<path d="m5 9 7 7 7-7"/>', up: '<path d="M12 19V5M5 12l7-7 7 7"/>', dn: '<path d="M12 5v14M5 12l7 7 7-7"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4.5 4.5a11 11 0 0 0 0 15M19.5 4.5a11 11 0 0 1 0 15"/>',
  flag: '<path d="M5 21V4h13l-3 4.5 3 4.5H5"/>', check: '<path d="m4 12 5 5L20 6"/>', warn: '<path d="M12 3 2 20h20L12 3zM12 9v5M12 17.5v.01"/>',
  pal: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2.5 1.7-2.5H18a3 3 0 0 0 3-3C21 7.5 17 3 12 3z"/><path d="M7.5 11v.01M10 7.5v.01M14.5 7.5v.01"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', msg: '<path d="M21 12a8 8 0 0 1-12 7l-5 1 1.5-4.5A8 8 0 1 1 21 12z"/>', download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/>', save: '<path d="M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7"/>'
};
const icon = (n) => `<svg class="i i-${n}" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('cm-proto-' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('cm-proto-' + k, JSON.stringify(v)); } catch { /* private view: not kept */ } }
};
const narrow = () => matchMedia('(max-width: 760px)').matches;
const view = { screen: 'cards', design: 'r', look: 'modern', theme: 'light', lang: 'en', device: 'phone' };
const SCREENS = {};
// The artifact viewer blocks alert() and confirm(), so both are drawn in the page.
let toastEl;
function say(text) {
  toastEl?.remove();
  const t = (toastEl = document.body.appendChild(Object.assign(document.createElement('div'), { textContent: text, className: 'toast' })));
  t.setAttribute('role', 'status');
  setTimeout(() => t.remove(), 1800);
}
function ask(text, yes) {
  const d = document.getElementById('ask');
  d.querySelector('p').textContent = text;
  d.onclose = () => { if (d.returnValue === 'yes') { yes(); rerender(); } };
  d.returnValue = '';
  d.showModal();
}
const body = (id) => document.querySelector(`[data-col="${id}"] .body`);

// Hebrew for the proposals: applied to the drawn text, longest phrases first.
const HE = [
  ['Judean Hills XCO Cup', 'גביע הרי יהודה XCO'], ['Arava Gravel 120', 'ערבה גראבל 120'], ['Carmel MTB Marathon', 'מרתון אופני הרים כרמל'], ['Club Time Trial', 'נגד השעון של המועדון'],
  ['Ben Shemen forest', 'יער בן שמן'], ['Sapir, Central Arava', 'ספיר, הערבה התיכונה'], ['Carmel park', 'פארק הכרמל'], ['Latrun', 'לטרון'],
  ['Masters Men', 'מאסטרס גברים'], ['Masters Women', 'מאסטרס נשים'], ['Elite Men', 'עילית גברים'], ['Elite Women', 'עילית נשים'],
  ['Opens riders of this category', 'פתיחת רוכבי הקטגוריה'], ['All categories are scheduled', 'כל הקטגוריות משובצות'], ['Add categories to keep this wave.', 'הוסיפו קטגוריות כדי לשמור את המקצה.'],
  ['Accept suggestions', 'קבלת ההצעות'], ['Finish Group', 'קבוצת סיום'], ['Finish groups', 'קבוצות סיום'], ['finish group', 'קבוצת סיום'], ['Edit schedule', 'עריכת לו״ז'], ['Edit laps', 'עריכת הקפות'],
  ['Restore wave', 'החזרת מקצה'], ['Ignore wave', 'התעלמות ממקצה'], ['Add category', 'הוספת קטגוריה'], ['Add wave', 'הוספת מקצה'], ['Not scheduled:', 'לא משובץ:'], ['Reset all', 'איפוס הכול'], ['Back to top', 'חזרה למעלה'],
  ['laps not set', 'לא הוגדרו הקפות'], ['Not started', 'טרם התחיל'], ['Not finished', 'לא הסתיים'], ['Times locked', 'השעות נעולות'], ['first start', 'זינוק ראשון'], ['s after', 'שנ׳ אחרי'],
  ['My races', 'המרוצים שלי'], ['Coming up', 'בקרוב'], ['Past races', 'מרוצים שהסתיימו'], ['Open race', 'פתיחת המרוץ'],
  ['Schedule', 'לו״ז'], ['Categories', 'קטגוריות'], ['categories', 'קטגוריות'], ['Riders', 'רוכבים'], ['riders', 'רוכבים'], ['Map', 'מפה'], ['Info', 'מידע'],
  ['Running', 'בתהליך'], ['Finished', 'הסתיים'], ['Final', 'סופי'], ['Ignored', 'בהתעלמות'], ['Editable', 'ניתן לעריכה'], ['Started', 'זונק'], ['Suggested', 'מוצע'],
  ['Wave', 'מקצה'], ['Start', 'זינוק'], ['Live', 'לייב'], ['Cancel', 'ביטול'], ['Save', 'שמירה'], ['Dismiss', 'דחייה'], ['Done', 'סיום'], ['Remove\\?', 'להסיר?'], ['Remove', 'הסרה'], ['None', 'ללא'], ['laps', 'הקפות'], ['Add', 'הוספה'],
  ['Year, month and name stay in this window, as today.', 'שנה, חודש ושם נשארים בחלון הזה, כמו היום.'], ['Download start-list template', 'הורדת תבנית רשימת זינוק'], ['focus the race not the paper', 'להתמקד במרוץ, לא בניירת'], ['Get race data from the server', 'קבלת נתוני מרוץ מהשרת'], ['Download a Race', 'הורדת מרוץ'], ['Download', 'הורדה'],
  ['Other Bike Races', 'מרוצים נוספים'], ['No races match the filter', 'אין מרוצים שמתאימים לסינון'], ['No races match', 'אין מרוצים מתאימים'], ['Broadcast Studio', 'אולפן שידור'], ['Open Simulator', 'פתיחת הסימולטור'], ['Contact & Support', 'יצירת קשר ותמיכה'], ['Register / Login', 'הרשמה / כניסה'], ['Install app', 'התקנת האפליקציה'], ['Preferences', 'העדפות'], ['My Races', 'המרוצים שלי'], ['Home', 'בית'],
  ['Filter races', 'סינון מרוצים'], ['See All', 'הצגת הכול'], ['Sort: date', 'מיון: תאריך'], ['Sort: name', 'מיון: שם'], ['Sort: status', 'מיון: סטטוס'], ['Race Portal', 'פורטל מרוצים'], ['events', 'אירועים'], ['All', 'הכול'], ['Galilee Night Race', 'מרוץ הלילה בגליל'], ['Search races', 'חיפוש מרוצים'],
  ['XCO', 'XCO'], ['Gravel', 'גראבל'], ['Road', 'כביש'], ['Dec', 'דצמ׳'], ['Jan', 'ינו׳']
].sort((a, b) => b[0].length - a[0].length).map(([en, he]) => [new RegExp(`(?<![A-Za-z])${en}(?![A-Za-z])`, 'g'), he]);
function translate(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement.closest('style,svg')) n.nodeValue = HE.reduce((s, [re, he]) => s.replace(re, he), n.nodeValue);
  root.querySelectorAll?.('[placeholder]').forEach((e) => { e.placeholder = HE.reduce((s, [re, he]) => s.replace(re, he), e.placeholder); });
}

function rerender() {
  SCREENS[view.screen].render();
  document.querySelectorAll('.stage .screen').forEach((s) => {
    s.dataset.look = view.look;
    s.dir = view.lang === 'he' ? 'rtl' : 'ltr';
    if (view.lang === 'he') translate(s);
    s.style.width = s.style.zoom = '';
    // A phone showing the desktop layout: draw it wide, then shrink it to fit.
    if (view.device === 'desktop' && narrow()) { const w = s.parentElement.clientWidth; s.style.width = '1000px'; s.style.zoom = w / 1000; }
  });
}

const CHOICES = () => [
  ['screen', 'Screen', [['cards', 'Race cards'], ['schedule', 'Setup Schedule']]],
  ['design', 'Design', [...SCREENS[view.screen].designs.map((d) => [d.id, d.name]), ['all', 'All side by side'], ['current', 'Current only']]],
  ['look', 'Appearance', [['classic', 'Classic'], ['modern', 'Modern']]],
  ['theme', 'Theme', [['light', 'Light'], ['dark', 'Dark'], ['outdoor', 'High contrast']]],
  ['lang', 'Language', [['en', 'English, LTR'], ['he', 'עברית, RTL']]],
  ['device', 'Preview', [['phone', 'Phone'], ['desktop', 'Desktop']]]
];

function initShell() {
  const fb = store.get('review', {});
  const bar = document.querySelector('.bar'), stage = document.querySelector('.stage'), box = document.querySelector('.feedback');
  bar.innerHTML = '';

  const summary = () => Object.entries(SCREENS).flatMap(([key, cfg]) => [cfg.title,
    ...cfg.designs.map((d) => `  ${d.name}: ${fb[key]?.[d.id]?.verdict || 'undecided'}${fb[key]?.[d.id]?.note ? ' — ' + fb[key][d.id].note : ''}`),
    ...Object.entries(fb[key]?.parts || {}).filter(([, v]) => v).map(([p, v]) => `  ${p}: from ${v}`)]).join('\n');
  const sync = () => {
    store.set('review', fb);
    stage.querySelectorAll('.verdict').forEach((v) => {
      const s = fb[view.screen]?.[v.dataset.v] || {};
      v.querySelectorAll('[data-verdict]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.verdict === s.verdict)));
    });
    box.querySelector('.summary').value = summary();
  };

  const build = () => {
    const cfg = SCREENS[view.screen], mine = (fb[view.screen] ||= {});
    stage.dataset.screen = view.screen;
    stage.innerHTML = [{ id: 'current', name: 'Current design', why: cfg.currentWhy }, ...cfg.designs].map((d) => `<section class="col" data-col="${d.id}"><h2>${d.name}</h2><p>${d.why}</p><div class="body"></div>${d.id === 'current' ? '' : `
      <div class="verdict" data-v="${d.id}"><div class="seg" role="group" aria-label="Your decision on ${d.name}">${['Choose', 'Change', 'Reject'].map((v) => `<button type="button" data-verdict="${v}">${v}</button>`).join('')}</div>
      <textarea placeholder="What should change, or be combined with another design?" aria-label="Notes on ${d.name}"></textarea></div>`}</section>`).join('');
    box.innerHTML = `<h2>Your review</h2><fieldset><legend>Combine: take these parts</legend>${cfg.parts.map((p) => `<label>${p} from <select data-part="${p}"><option value="">no preference</option>${cfg.designs.map((d) => `<option>${d.short}</option>`).join('')}<option>Current</option></select></label>`).join('')}</fieldset>
      <textarea class="summary" readonly aria-label="Review summary"></textarea><button type="button" class="go">Copy review to send to Claude</button>`;
    stage.querySelectorAll('.verdict').forEach((v) => {
      const id = v.dataset.v, t = v.querySelector('textarea');
      t.value = mine[id]?.note || '';
      t.addEventListener('input', () => { (mine[id] ||= {}).note = t.value; sync(); });
      v.querySelectorAll('[data-verdict]').forEach((b) => b.addEventListener('click', () => { (mine[id] ||= {}).verdict = b.dataset.verdict; sync(); }));
    });
    box.querySelectorAll('[data-part]').forEach((s) => {
      s.value = mine.parts?.[s.dataset.part] || '';
      s.addEventListener('change', () => { (mine.parts ||= {})[s.dataset.part] = s.value; sync(); });
    });
    box.querySelector('.go').addEventListener('click', (e) => {
      const out = box.querySelector('.summary');
      out.select();
      (navigator.clipboard?.writeText(out.value) ?? Promise.reject()).then(() => { e.target.textContent = 'Copied'; }, () => { e.target.textContent = 'Selected: copy it by hand'; });
    });
    document.querySelectorAll('[data-only]').forEach((el) => { el.hidden = el.dataset.only !== view.screen; });
  };

  const apply = (rebuild) => {
    bar.innerHTML = CHOICES().map(([k, label, opts]) => `<label><span>${label}</span><select data-k="${k}">${opts.map(([v, l]) => `<option value="${v}" ${view[k] === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`).join('');
    if (rebuild) build();
    stage.dataset.device = view.device;
    // A chosen proposal stands next to today's screen; a narrow screen shows one at a time.
    stage.querySelectorAll('.col').forEach((c) => { c.hidden = !(view.design === 'all' || c.dataset.col === view.design || (c.dataset.col === 'current' && !narrow())); });
    rerender();
    sync();
  };
  bar.addEventListener('change', (e) => {
    const k = e.target.dataset.k;
    view[k] = e.target.value;
    if (k === 'screen' && !['all', 'current'].includes(view.design) && !SCREENS[view.screen].designs.some((d) => d.id === view.design)) view.design = 'a';
    apply(k === 'screen');
    bar.querySelector(`[data-k="${k}"]`).focus();
  });
  apply(true);
}
