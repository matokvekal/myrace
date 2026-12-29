SCREENS.schedule = (() => {
const COLORS = ['#e74c3c', '#9b59b6', '#2980b9', '#e91e63', '#27ae60', '#f39c12', '#00bcd4', '#795548', '#0a2c6b', '#ffd500'];
const NAMES = ['Ashworth Gareth', 'Bellandi Matteo', 'Brooks Tyler', 'Pemberton Alistair', 'Sullivan Cody', 'Callahan Brittany', 'Ferraro Giulia', 'Harper Ashley', 'Levi Noa', 'Mizrahi Dana'];
let cid = 0;
const cat = (name, color, laps, done, fg = '') => ({ id: ++cid, name, color, laps, done, fg, riders: Array.from({ length: 5 }, (_, i) => ({ bib: cid * 10 + i, name: NAMES[(cid + i) % NAMES.length], laps: Math.max(0, done - (i > 2 ? 1 : 0)), out: '' })) });
// wave.starts: [{gap seconds after the previous start, cats}]
const fresh = () => [
  { n: 1, base: 8 * 3600, color: '#27ae60', status: 'running', ignored: false, starts: [
    { gap: 0, cats: [cat('Elite Men', COLORS[0], 7, 6)] }, { gap: 900, cats: [cat('Elite Women', COLORS[1], 6, 3)] },
    { gap: 900, cats: [cat('Masters Men 19‑29', COLORS[2], 5, 2), cat('Masters Women 19‑29', COLORS[3], 4, 1)] }] },
  { n: 2, base: 9 * 3600, color: '#2980b9', status: 'upcoming', ignored: false, starts: [
    { gap: 0, cats: [cat('Masters Men 30‑49', COLORS[4], 5, 0, 'A'), cat('Masters Women 30‑49', COLORS[5], 4, 0, 'A')] },
    { gap: 900, cats: [cat('Masters Men 50+', COLORS[6], 4, 0)] }, { gap: 900, cats: [cat('Masters Women 50+', COLORS[7], 0, 0)] }] }
];
const S = {};
for (const d of ['a', 'b']) { cid = 0; S[d] = { waves: fresh(), open: new Set(), editLaps: false, edit: null, wave: 2, suggest: true }; }

const hm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
const startTime = (w, i) => w.base + w.starts.slice(0, i + 1).reduce((t, s) => t + s.gap, 0);
const catsOf = (w) => w.starts.flatMap((s) => s.cats);
const locked = (w) => w.status !== 'upcoming';
const STATUS = { running: ['running', 'live', 'Running'], upcoming: ['upcoming', 'clock', 'Not started'], finished: ['finished', 'check', 'Finished'] };
const pill = (w) => w.ignored ? `<span class="pill ignored">Ignored</span>` : `<span class="pill ${STATUS[w.status][0]}">${icon(STATUS[w.status][1])}${STATUS[w.status][2]}</span>`;
const finishers = (cats) => `<span class="stat" title="Finishers">${icon('flag')}0/${cats.reduce((n, c) => n + c.riders.length, 0)}</span>`;
const b = (act, args, inner, cls = 'btn', extra = '') => `<button type="button" class="${cls}" data-act="${act}" data-args="${args}" ${extra}>${inner}</button>`;

function category(d, w, c) {
  const st = S[d], open = st.open.has(c.id), suggested = st.suggest && !c.fg && !locked(w) && /50\+/.test(c.name);
  const showTools = d === 'b' || open || st.editLaps;
  return `<div class="cat">
    <div style="display:flex;align-items:center;padding-inline-start:12px">${b('colour', `${w.n},${c.id}`, `<span class="dot" style="background:${c.color}"></span>`, 'dotbtn', `aria-label="Edit color of ${c.name}" ${w.status === 'finished' ? 'disabled' : ''}`)}
      ${b('open', c.id, `${icon(open ? 'down' : 'chev')}<span class="cname">${c.name}<small>${c.riders.length} riders, ${c.laps ? c.laps + ' laps' : '<b style="color:var(--stop)">laps not set</b>'}${c.fg ? ', finish group ' + c.fg : ''}</small></span><span class="time">${hm(startTime(w, w.starts.findIndex((s) => s.cats.includes(c))))}</span><span class="count">${c.riders.length}</span>`, 'cline', `aria-expanded="${open}" aria-label="${c.name}, show riders and settings"`)}</div>
    ${showTools ? `<div class="ctools">
      <span class="laps ${c.laps ? '' : 'missing'}">${st.editLaps ? b('lap', `${w.n},${c.id},-1`, '−', 'btn sq', `aria-label="One lap less for ${c.name}" ${c.laps <= c.done ? 'disabled' : ''}`) : ''} ${c.laps} laps ${st.editLaps ? b('lap', `${w.n},${c.id},1`, '+', 'btn sq', `aria-label="One lap more for ${c.name}"`) : ''}</span>
      <label>Finish Group<select data-fg="${d},${w.n},${c.id}" ${locked(w) ? 'disabled' : ''}>${['', 'A', 'B', 'C'].map((v) => `<option value="${v}" ${v === (c.fg || (suggested ? 'B' : '')) ? 'selected' : ''}>${v || 'None'}</option>`).join('')}</select></label>
      ${suggested ? '<span class="pill warn">Suggested</span>' : ''}
      ${b('colour', `${w.n},${c.id}`, icon(w.status === 'finished' ? 'lock' : 'pal'), 'btn sq', `aria-label="Edit color of ${c.name}" ${w.status === 'finished' ? 'disabled' : ''}`)}
      ${b('standing', c.id, icon('users') + 'Riders', 'btn')}</div>` : ''}
    ${c.laps ? `<div class="bar-laps" aria-label="${c.done} of ${c.laps} laps ridden">${Array.from({ length: c.laps }, (_, i) => `<i class="${i < c.done ? 'done' : ''}"></i>`).join('')}</div>` : ''}
    ${open ? `<div class="riders">${c.riders.map((r, i) => `<div class="rider"><span>${r.out ? '—' : i + 1}</span><b>${r.bib}</b>${b('rider', `${c.id},${i}`, r.name + (r.out ? ` <span class="pill warn">${r.out}</span>` : ''), 'rname')}<b>${r.laps}/${c.laps}</b>
      <span class="outs">${['DNS', 'DNF', 'DSQ'].map((o) => b('out', `${w.n},${c.id},${i},${o}`, o, '', `aria-pressed="${r.out === o}"`)).join('')}</span></div>`).join('')}</div>` : ''}
  </div>`;
}

function waveView(d, w) {
  return `<article class="wave ${w.status} ${w.ignored ? 'ignored' : ''}">
    <div class="whead"><span class="sw" style="background:${w.color}"></span><span class="wname">Wave ${w.n}</span><span class="time">${hm(w.base)}</span>${pill(w)}${finishers(catsOf(w))}
      <span class="end">${b('wcolour', w.n, icon(w.status === 'finished' ? 'lock' : 'pal'), 'btn sq', `aria-label="Edit color of Wave ${w.n}" ${w.status === 'finished' ? 'disabled' : ''}`)}
      ${b('ignore', w.n, w.ignored ? 'Restore wave' : 'Ignore wave', 'btn', w.status === 'running' ? 'disabled title="A running wave can\'t be ignored"' : '')}</span></div>
    ${w.starts.map((s, i) => `<div class="start"><span>Start ${i + 1}</span><span class="time">${hm(startTime(w, i))}</span>${w.status === 'running' ? b('live', w.n, icon('live') + 'Live', 'livebtn') : ''}${finishers(s.cats)}</div>${s.cats.map((c) => category(d, w, c)).join('')}`).join('')}
  </article>`;
}

// Edit Schedule: a flat list per wave; each row starts `gap` seconds after the previous one.
function waveEdit(d, w) {
  const st = S[d], lock = locked(w);
  let t = w.base;
  return `<article class="wave ${w.status}">
    <div class="whead"><span class="wname">Wave ${w.n}</span><label>Start <input type="time" step="1" value="${hm(w.base)}:00" data-base="${d},${w.n}" ${lock ? 'disabled' : ''}></label>
      ${lock ? `<span class="pill running">${icon('lock')}Started</span>` : ''}<span class="end">${b('delwave', w.n, icon('trash'), 'btn sq danger', `aria-label="Remove wave ${w.n}" ${lock ? 'disabled' : ''}`)}</span></div>
    ${w.rows.length ? w.rows.map((r, i) => { if (i) t += r.gap; return `<div class="erow">
      <span class="cname"><span class="dot" style="background:${r.cat.color}"></span> ${r.cat.name}</span><span class="time">${hm(t)}</span>
      <span class="ectl">${i ? `<input type="number" min="0" step="5" value="${r.gap}" data-gap="${d},${w.n},${i}" aria-label="Seconds after the previous start for ${r.cat.name}" ${lock ? 'disabled' : ''}> s after` : '<span class="note">first start</span>'}
        <select data-move="${d},${w.n},${i}" aria-label="Wave for ${r.cat.name}" ${lock ? 'disabled' : ''}>${st.edit.waves.map((x) => `<option value="${x.n}" ${x.n === w.n ? 'selected' : ''}>Wave ${x.n}</option>`).join('')}<option value="">Remove</option></select>
        ${b('up', `${w.n},${i},-1`, icon('up'), 'btn sq', `aria-label="Move ${r.cat.name} up" ${lock || !i ? 'disabled' : ''}`)}${b('up', `${w.n},${i},1`, icon('dn'), 'btn sq', `aria-label="Move ${r.cat.name} down" ${lock || i === w.rows.length - 1 ? 'disabled' : ''}`)}</span></div>`; }).join('') : '<p class="note" style="padding:0 12px">Add categories to keep this wave.</p>'}
    ${lock ? '' : `<select class="wadd" data-add="${d},${w.n}" aria-label="Add a category to wave ${w.n}" ${st.edit.free.length ? '' : 'disabled'}><option value="">${st.edit.free.length ? '+ Add category' : 'All categories are scheduled'}</option>${st.edit.free.map((c) => `<option value="${c.id}">${c.name}</option>`).join('')}</select>`}
  </article>`;
}

const editTools = (d) => `<div class="tools"><b>Edit schedule</b>${b('addwave', '', icon('plus') + 'Add wave')}</div>`;
const editEnd = (d) => `${S[d].edit.free.length ? `<p class="note">Not scheduled: ${S[d].edit.free.map((c) => c.name).join(', ')}</p>` : ''}
  <div class="finishgroups"><span>Finish groups</span>${S[d].suggest ? b('accept', '', 'Accept suggestions') + b('dismiss', '', 'Dismiss') : ''}${b('reset', '', 'Reset all')}</div>
  <div class="savebar">${b('cancel', '', 'Cancel')}${b('save', '', icon('save') + 'Save', 'btn primary')}</div>`;
const viewTools = (d) => {
  const st = S[d], all = st.waves.flatMap(catsOf).every((c) => st.open.has(c.id));
  return `<div class="tools">${b('all', '', icon(all ? 'up' : 'dn'), 'btn sq', `aria-label="${all ? 'Collapse' : 'Expand'} all riders"`)}${b('editlaps', '', icon(st.editLaps ? 'check' : 'edit') + (st.editLaps ? 'Done' : 'Edit laps'), st.editLaps ? 'btn on' : 'btn')}${b('enter', '', icon('edit') + 'Edit schedule', 'btn primary')}</div>`;
};

const DRAW = {
  a: () => {
    const st = S.a, waves = st.edit ? st.edit.waves : st.waves;
    const rail = `<div class="rail">${waves.map((w) => `${!st.edit && w.n === 2 ? '<div class="now">08:47</div>' : ''}<div class="tick">${hm(w.base)}</div>${st.edit ? waveEdit('a', w) : waveView('a', w)}`).join('')}</div>`;
    return st.edit ? editTools('a') + rail + editEnd('a') : viewTools('a') + rail + b('top', '', icon('up') + 'Back to top', 'btn');
  },
  b: () => {
    const st = S.b, waves = st.edit ? st.edit.waves : st.waves;
    const w = waves.find((x) => x.n === st.wave) || waves[0];
    const strip = `<nav class="strip" aria-label="Waves of the day">${waves.map((x) => b('pick', x.n, `<span class="time">${hm(x.base)}</span><span>Wave ${x.n}, ${(st.edit ? x.rows.length : catsOf(x).length)} categories</span><span>${st.edit ? (locked(x) ? 'Times locked' : 'Editable') : pill(x)}</span>`, 'chip', `aria-pressed="${w && x.n === w.n}"`)).join('')}</nav>`;
    const main = !w ? '<div class="empty">No waves. Add one to start scheduling.</div>' : st.edit ? waveEdit('b', w) : waveView('b', w);
    return `<div class="b-layout">${st.edit ? editTools('b') : viewTools('b')}${strip}<div>${main}${st.edit ? editEnd('b') : ''}</div></div>`;
  }
};

function render() {
  const t = view.theme === 'outdoor' ? '-contrast' : view.theme === 'dark' ? '-dark' : '';
  const shot = (name, label) => `<figure style="margin:0"><img class="shot" alt="${label}" src="${SHOTS[view.look + '-' + name]}"><figcaption>${label}</figcaption></figure>`;
  body('current').innerHTML = view.device === 'desktop' && !narrow()
    ? shot('menu-schedule-desktop', 'Reference: main-menu Schedule on desktop (light)') + shot('setup-schedule' + t, 'Today: setup tab (phone capture)')
    : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">${shot('setup-schedule' + t, 'Today: setup tab')}${shot('setup-edit' + t, 'Today: editing')}${shot('menu-schedule' + t, 'Reference: main-menu Schedule, unchanged')}</div>`;
  for (const [id, draw] of Object.entries(DRAW)) {
    body(id).innerHTML = `<div class="screen" data-theme="${view.theme}" data-d="${id}"><div class="app"><div class="tabs"><span>Schedule</span><span>Categories</span><span>Riders</span><span>Map</span><span>Info</span></div>${draw()}</div></div>`;
  }
}

const dlg = document.getElementById('colour');
function pickColour(title, apply, group) {
  dlg.querySelector('h3').textContent = title;
  const whole = dlg.querySelector('.whole');
  whole.hidden = !group;
  whole.querySelector('input').checked = false;
  dlg.querySelector('.sws').innerHTML = COLORS.map((c) => `<button type="button" style="background:${c}" aria-label="${c}" data-c="${c}"></button>`).join('');
  dlg.querySelector('.sws').onclick = (e) => { const c = e.target.dataset.c; if (c) { apply(c, whole.querySelector('input').checked); dlg.close(); rerender(); } };
  dlg.showModal();
}
const toEdit = (d) => {
  const st = S[d];
  st.edit = { free: [], waves: structuredClone(st.waves).map((w) => ({ ...w, rows: w.starts.flatMap((s) => s.cats.map((c, i) => ({ cat: c, gap: i ? 0 : s.gap }))) })) };
};
const fromEdit = (d) => {
  const st = S[d];
  st.waves = st.edit.waves.filter((w) => w.rows.length).map((w) => {
    const starts = [];
    w.rows.forEach((r, i) => { if (!i || r.gap) starts.push({ gap: i ? r.gap : 0, cats: [r.cat] }); else starts[starts.length - 1].cats.push(r.cat); });
    return { ...w, rows: undefined, starts };
  });
  st.edit = null;
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const d = el.closest('.screen').dataset.d, st = S[d], a = el.dataset.args.split(','), act = el.dataset.act;
  const waves = st.edit ? st.edit.waves : st.waves, wave = (n) => waves.find((w) => w.n === Number(n));
  const catById = (w, id) => catsOf(w).find((c) => c.id === Number(id));
  if (act === 'open') { const id = Number(a[0]); st.open.has(id) ? st.open.delete(id) : st.open.add(id); }
  if (act === 'all') { const ids = st.waves.flatMap(catsOf).map((c) => c.id); st.open = ids.every((i) => st.open.has(i)) ? new Set() : new Set(ids); }
  if (act === 'editlaps') st.editLaps = !st.editLaps;
  if (act === 'lap') { const c = catById(wave(a[0]), a[1]); c.laps = Math.max(c.done, c.laps + Number(a[2])); }
  if (act === 'out') { const r = catById(wave(a[0]), a[1]).riders[a[2]]; r.out = r.out === a[3] ? '' : a[3]; }
  if (act === 'ignore') { const w = wave(a[0]); return ask(w.ignored ? `Restore Wave ${w.n}?` : `Ignore Wave ${w.n}? Its riders are kept, but left out of starts, laps and results.`, () => { w.ignored = !w.ignored; }); }
  if (act === 'wcolour') { const w = wave(a[0]); return pickColour(`Color, Wave ${w.n}`, (c) => { w.color = c; }); }
  if (act === 'colour') { const w = wave(a[0]), c = catById(w, a[1]); return pickColour(`Color, ${c.name}`, (col, whole) => { (whole ? st.waves.flatMap(catsOf).filter((x) => x.fg === c.fg) : [c]).forEach((x) => { x.color = col; }); }, c.fg); }
  if (act === 'live') return say('Opens the Live screen of this wave');
  if (act === 'standing') return say('Opens the riders of this category');
  if (act === 'rider') return say('Opens rider details');
  if (act === 'top') return el.closest('.screen').scrollIntoView({ behavior: 'smooth' });
  if (act === 'pick') st.wave = Number(a[0]);
  if (act === 'enter') toEdit(d);
  if (act === 'cancel') st.edit = null;
  if (act === 'save') fromEdit(d);
  if (act === 'addwave') { const n = Math.max(0, ...waves.map((w) => w.n)) + 1; st.edit.waves.push({ n, base: Math.max(8 * 3600 - 5400, ...st.edit.waves.map((w) => w.base)) + 5400, color: COLORS[n % 10], status: 'upcoming', ignored: false, rows: [] }); st.wave = n; }
  if (act === 'delwave') { const w = wave(a[0]); st.edit.free.push(...w.rows.map((r) => r.cat)); st.edit.waves = st.edit.waves.filter((x) => x !== w); }
  if (act === 'up') { const w = wave(a[0]), i = Number(a[1]), j = i + Number(a[2]); [w.rows[i].cat, w.rows[j].cat] = [w.rows[j].cat, w.rows[i].cat]; }
  if (act === 'accept' || act === 'dismiss') { if (act === 'accept') waves.flatMap((w) => w.rows.map((r) => r.cat)).forEach((c) => { if (!c.fg && /50\+/.test(c.name)) c.fg = 'B'; }); st.suggest = false; }
  if (act === 'reset') return ask('Clear every Finish Group?', () => { waves.filter((w) => !locked(w)).flatMap((w) => w.rows.map((r) => r.cat)).forEach((c) => { c.fg = ''; }); });
  rerender();
});
document.addEventListener('change', (e) => {
  const t = e.target, key = ['fg', 'base', 'gap', 'move', 'add'].find((k) => t.dataset[k] !== undefined);
  if (!key) return;
  const [d, n, x] = t.dataset[key].split(','), st = S[d];
  if (key === 'fg') { catsOf(st.waves.find((w) => w.n === Number(n))).find((c) => c.id === Number(x)).fg = t.value; }
  else {
    const w = st.edit.waves.find((v) => v.n === Number(n));
    if (key === 'base' && t.value) { const [h, m] = t.value.split(':').map(Number); w.base = h * 3600 + m * 60; }
    if (key === 'gap') w.rows[x].gap = Math.max(0, Number(t.value) || 0);
    if (key === 'move') { const [row] = w.rows.splice(Number(x), 1); if (t.value) { const to = st.edit.waves.find((v) => v.n === Number(t.value)); to.rows.push({ cat: row.cat, gap: to.rows.length ? 30 : 0 }); } else st.edit.free.push(row.cat); }
    if (key === 'add' && t.value) { const i = st.edit.free.findIndex((c) => c.id === Number(t.value)); const [c] = st.edit.free.splice(i, 1); w.rows.push({ cat: c, gap: w.rows.length ? 30 : 0 }); }
  }
  rerender();
});

document.querySelector('table.keep').innerHTML = '<tr><th>Today’s control</th><th>A. Timeline editor</th><th>B. Focused wave</th></tr>' + [
  ['Expand / collapse all riders, Edit laps, Edit schedule', 'Toolbar above the timeline', 'Toolbar above the day strip'],
  ['Wave colour, Ignore / Restore wave, status, time, finishers', 'Wave card header', 'Wave card header of the chosen wave'],
  ['Start label, time, Live button, finishers', 'Start row inside the wave', 'Start row inside the wave'],
  ['Category colour (also from the dot), riders, laps, progress bar', 'Category line; settings open with the row', 'Category line; settings always visible'],
  ['Finish Group and its suggestion', 'In the opened category', 'Always visible per category'],
  ['Riders page button, rider list, rider details, DNS / DNF / DSQ', 'Opened category', 'Opened category'],
  ['Start time, interval, up / down, move to wave, remove, add category', 'Edit mode on the same timeline', 'Edit mode, one wave at a time'],
  ['Add wave, remove wave, Save, Cancel, finish-group accept / dismiss / reset', 'Toolbar and fixed bottom bar', 'Toolbar and bottom bar'],
  ['Locks for started and finished waves, “not scheduled” list', 'Same rules', 'Same rules; the strip also says which waves are locked'],
  ['Empty race: “No riders added yet” with Add riders; no waves yet', 'Keeps today’s hint above the timeline (not shown here)', 'Keeps today’s hint above the strip (not shown here)']
].map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('');
return {
  title: 'Race setup Schedule', render,
  currentWhy: 'The main-menu Schedule (the reference) is a day timeline with one card per wave. The setup tab is a stack of dark blue headers with three levels of boxes.',
  designs: [
    { id: 'a', short: 'A', name: 'A. Timeline editor', why: 'The setup tab becomes the same day timeline. A category is one line until you open it, and editing the schedule happens in place, on the same rail. Closest to the main-menu screen.' },
    { id: 'b', short: 'B', name: 'B. Focused wave', why: 'A strip of the day’s waves, then one wave’s full editor with every setting visible. Fewer taps and much less scrolling in a big race; on desktop the strip becomes a side list.' }
  ],
  parts: ['Layout', 'Category line', 'Edit mode', 'Wave header']
};
})();
