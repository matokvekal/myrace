SCREENS.cards = (() => {
// Original placeholder artwork: one landscape per discipline, drawn here. No photographs, logos or people.
const SCENES = {
  MTB:    { sky: ['#8fd0f5', '#eaf7ff'], far: '#4f86a8', mid: '#2c7a55', near: '#17573a', path: '#e7a75a', trees: true },
  Road:   { sky: ['#ffc98a', '#fff1d9'], far: '#8d7fb0', mid: '#5f9a63', near: '#3d7d46', path: '#4b5568', line: true },
  Gravel: { sky: ['#a9dcf0', '#fdf6e3'], far: '#7f9bb5', mid: '#d9b24c', near: '#b98a2e', path: '#efe3c6', trees: false },
  none:   { sky: ['#cfdcf5', '#eef3fd'], far: '#8ea4d0', mid: '#5f7cb8', near: '#3f5c99', path: '#dbe4f8' }
};
let photo = null, uid = 0;
function art(kind, label) {
  if (photo && kind !== 'none') return `<img class="art" src="${photo}" alt="">`;
  const s = SCENES[kind] || SCENES.none, id = 'g' + (++uid);
  const tree = (x, y, h) => `<path d="M${x} ${y - h}l${h * .28} ${h * .62}h${-h * .14}l${h * .26} ${h * .38}h${-h * .8}l${h * .26} ${-h * .38}h${-h * .14}z" fill="${s.near}"/>`;
  return `<svg class="art" viewBox="0 0 800 450" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.sky[0]}"/><stop offset="1" stop-color="${s.sky[1]}"/></linearGradient></defs>
    <rect width="800" height="450" fill="url(#${id})"/><circle cx="640" cy="96" r="44" fill="#fff" opacity=".85"/>
    <path d="M0 260L120 150l90 78 130-128 120 132 96-70 120 108 124-92v272H0z" fill="${s.far}"/>
    <path d="M300 232l40-40 42 46-24-6-18 14-16-18z" fill="#fff" opacity=".8"/>
    <path d="M0 292c140-60 250 10 380-12s240-70 420-6v176H0z" fill="${s.mid}"/>
    <path d="M0 360c160-52 300 26 470 2s250-28 330-8v96H0z" fill="${s.near}"/>
    <path d="M250 450C330 390 520 372 470 332s-70-46-20-70c-70 14-92 42-44 72s-190 54-356 116z" fill="${s.path}"/>
    ${s.line ? '<path d="M150 446C270 392 478 372 440 336s-52-48 8-72" fill="none" stroke="#fff" stroke-width="3" stroke-dasharray="16 14"/>' : ''}
    ${s.trees ? [[60, 372, 120], [118, 390, 92], [690, 352, 116], [740, 374, 140], [640, 392, 80], [190, 350, 60]].map((t) => tree(...t)).join('') : ''}
  </svg>`;
}

const RACES = [
  { id: 1, name: 'Judean Hills XCO Cup', disc: 'XCO', scene: 'MTB', date: '29/12/2026', d: '29', m: 'Dec', time: '08:00', place: 'Ben Shemen forest', riders: 140, s: 'running', label: 'Running' },
  { id: 2, name: 'Arava Gravel 120', disc: 'Gravel', scene: 'Gravel', date: '09/01/2027', d: '09', m: 'Jan', time: '07:00', place: 'Sapir, Central Arava', riders: 312, s: 'upcoming', label: 'Not started' },
  { id: 3, name: 'אליפות הכביש של הצפון', disc: 'Road', scene: 'Road', date: '23/01/2027', d: '23', m: 'Jan', time: '06:30', place: 'עמק החולה', riders: 96, s: 'upcoming', label: 'Not started' },
  { id: 4, name: 'Carmel MTB Marathon', disc: 'MTB', scene: 'MTB', date: '12/12/2026', d: '12', m: 'Dec', time: '07:30', place: 'Carmel park', riders: 208, s: 'final', label: 'Final', locked: true },
  { id: 5, name: 'Club Time Trial', disc: 'Road', scene: 'none', date: '05/12/2026', d: '05', m: 'Dec', time: '09:00', place: 'Latrun', riders: 41, s: 'unfinished', label: 'Not finished', viewOnly: true }
];
const fav = new Set([1]);
let confirming = 0;
const status = (r) => `<span class="status" data-s="${r.s}">${r.s === 'running' ? icon('live') : r.locked ? icon('lock') : r.s === 'unfinished' ? icon('warn') : r.s === 'finished' ? icon('check') : icon('clock')}${r.label}</span>`;
const action = (r) => r.viewOnly
  ? `<div class="acts"><button type="button" class="fav ${confirming === r.id ? 'confirm' : ''}" data-del="${r.id}" aria-label="Remove downloaded race">${confirming === r.id ? 'Remove?' : icon('trash')}</button></div>`
  : `<div class="acts"><button type="button" class="fav" data-fav="${r.id}" aria-pressed="${fav.has(r.id)}" aria-label="Favourite">${icon('heart')}</button></div>`;
const title = (r) => `<h4 class="name"><button type="button" data-open="${r.id}"><bdi>${r.name}</bdi></button></h4>`;
const fact = (i, v) => `<span class="fact">${icon(i)}<bdi>${v}</bdi></span>`;
const riders = (r) => `<span class="fact">${icon('users')}<b>${r.riders}</b> riders</span>`;
const pic = (r) => `<div class="pic">${art(r.scene, r.disc + ' course')}</div>`;

const DESIGNS = {
  a: () => `<div class="a-grid">${RACES.map((r) => `<article class="card a-card" data-open="${r.id}">
    <div class="pic">${art(r.scene, r.disc + ' course')}${action(r)}${view.theme === 'outdoor' ? '' : status(r)}</div>
    ${view.theme === 'outdoor' ? status(r) : ''}${title(r)}
    <div class="line">${fact('pin', r.place)}</div>
    <div class="foot"><div class="line">${fact('cal', r.date)}${fact('clock', r.time)}${riders(r)}</div><span class="disc">${r.disc}</span></div></article>`).join('')}</div>`,
  b: () => `<div class="b-grid">${RACES.map((r) => `<article class="card b-card" data-open="${r.id}">${pic(r)}
    <div class="main"><div class="plate"><b>${r.d}</b><span>${r.m}</span></div>
      <div class="head">${title(r)}${status(r)}</div>
      <div class="facts"><span class="where">${fact('pin', r.place)}</span>${fact('clock', r.time)}${riders(r)}${action(r)}<span class="disc">${r.disc}</span></div></div></article>`).join('')}</div>`,
  c: () => {
    const [hero, ...rest] = RACES;
    const row = (r) => `<article class="card c-row" data-open="${r.id}">${pic(r)}<div>${title(r)}${fact('cal', r.date)}${fact('users', r.riders)}<br>${fact('pin', r.place)}<br>${status(r)}</div>${action(r)}</article>`;
    return `<div class="c-grid"><article class="card c-hero" data-open="${hero.id}">${pic(hero)}<div class="main"><div>${status(hero)}</div>${title(hero)}
      <div class="row">${fact('cal', hero.date)}${fact('clock', hero.time)}${riders(hero)}</div><div class="row">${fact('pin', hero.place)}<span class="disc">${hero.disc}</span></div>
      <div class="open"><button type="button" data-open="${hero.id}">Open race</button>${action(hero)}</div></div></article>
      <h4 class="c-sub">Coming up</h4>${rest.filter((r) => r.s === 'upcoming').map(row).join('')}<h4 class="c-sub">Past races</h4>${rest.filter((r) => r.s !== 'upcoming').map(row).join('')}</div>`;
  }
};
function render() {
  uid = 0;
  const t = view.theme === 'outdoor' ? '-contrast' : view.theme === 'dark' ? '-dark' : '';
  const desk = view.device === 'desktop' && !narrow();
  body('current').innerHTML = `<img class="shot" alt="Current My Races, ${view.look}" src="${SHOTS[view.look + (desk ? '-list-desktop' : '-list' + t)]}" style="max-width:${desk ? '100%' : '390px'}">${desk ? '<p>Desktop captures are light theme only.</p>' : ''}`;
  for (const [id, draw] of Object.entries(DESIGNS)) {
    body(id).innerHTML = `<div class="screen" data-theme="${view.theme}"><div class="app"><div class="top"><h3>My races</h3><button type="button" data-new>${icon('plus')}Add</button></div>${draw()}</div></div>`;
  }
  if (SCREENS.cards.drawR) {
    body('r').innerHTML = `<div class="screen" data-theme="${view.theme}"><div class="app">${SCREENS.cards.drawR()}</div></div>`;
  }
}
document.addEventListener('click', (e) => {
  const del = e.target.closest('[data-del]'), f = e.target.closest('[data-fav]');
  if (f) { const id = Number(f.dataset.fav); fav.has(id) ? fav.delete(id) : fav.add(id); rerender(); return; }
  if (del) { confirming = confirming === Number(del.dataset.del) ? 0 : Number(del.dataset.del); rerender(); if (confirming) setTimeout(() => { confirming = 0; rerender(); }, 3000); return; }
  const open = e.target.closest('.screen [data-open]');
  if (open) { const r = RACES.find((x) => x.id === Number(open.dataset.open)); say(`Opens "${r.name}"`); }
});
return {
  render,
  races: RACES, fav, action, status, nameOf: title, fact, riders, pic,
  setPhoto(file) { const reader = new FileReader(); reader.onload = () => { photo = reader.result; rerender(); }; reader.readAsDataURL(file); },
  title: 'Race cards',
  currentWhy: 'A screenshot of the app today (English). Classic shows each race as a tile about 140 px wide with light grey details; Modern is large but sits on dark navy.',
  designs: [
    { id: 'a', short: 'A', name: 'A. Open air', why: 'For browsing. The picture leads, text sits straight on the page with no box around it, and one thin line separates when and how many. The calmest and brightest option.' },
    { id: 'b', short: 'B', name: 'B. Start list', why: 'For finding a race by date. The date is a race plate across the picture’s edge, readable from arm’s length. Facts are aligned in fixed places, so you can compare cards.' },
    { id: 'c', short: 'C', name: 'C. Race day', why: 'For officiating. The race happening now gets a large card with one Open button; everything else is a compact row, grouped into coming up and past. Shows the most races per screen.' }
  ],
  parts: ['Card layout', 'Date treatment', 'Status style', 'Desktop grid']
};
})();
document.getElementById('photo').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) SCREENS.cards.setPhoto(file);
});
