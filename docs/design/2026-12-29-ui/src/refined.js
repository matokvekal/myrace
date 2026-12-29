// "Race day, refined": design C plus the calendar date badge and today's real header and navigation, per appearance.
SCREENS.cards.designs.unshift({ id: 'r', short: 'Refined', name: 'Race day, refined', why: 'Design C with your refinements: a calendar date badge on every card, the running race on top, stronger text for sunlight, and today’s header, search, filters, See All and menu, which work here.' });
(() => {
  const C = SCREENS.cards;
  const state = { list: false, search: '', saved: false, sort: 0, panel: null, filter: 'all', others: true };
  const SORTS = ['Sort: date', 'Sort: name', 'Sort: status'];
  const MENU = {
    classic: ['Home', 'My Races', 'Open Simulator', 'Broadcast Studio', 'Download start-list template', 'Contact & Support', 'Preferences', 'Install app', 'Register / Login'],
    modern: ['My Races', 'Open Simulator', 'Broadcast Studio', 'Home', 'Download start-list template', 'Contact & Support', 'Preferences', 'Install app', 'Register / Login']
  };
  const tool = (go, ic, label, extra = '', cls = 'tool') => `<button type="button" class="${cls}" data-go="${go}" aria-label="${label}" ${extra}>${icon(ic)}</button>`;
  const link = (go, label) => `<button type="button" class="link" data-go="${go}">${label}</button>`;
  const badge = (r) => `<div class="cal" role="img" aria-label="${r.date}"><span>${r.m}</span><b>${r.d}</b>${r.date.endsWith('2026') ? '' : `<small>${r.date.slice(-4)}</small>`}</div>`;
  // Favourite everywhere; the two-tap remove only in the See All list, as today.
  const act = (r) => C.action(state.list && r.viewOnly ? r : { ...r, viewOnly: false });
  const row = (r) => `<article class="card r-row" data-open="${r.id}"><div class="side">${badge(r)}${act(r)}</div>
    <div class="text">${C.nameOf(r)}${C.status(r)}<span class="meta">${C.fact('clock', r.time)}${C.riders(r)}</span>${C.fact('pin', r.place)}</div>${C.pic(r)}</article>`;
  const hero = (r) => `<article class="card c-hero r-hero" data-open="${r.id}">${C.pic(r)}<div class="main">
    <div class="headline">${badge(r)}<div>${C.status(r)}${C.nameOf(r)}</div></div>
    <div class="row">${C.fact('clock', r.time)}${C.riders(r)}<span class="disc">${r.disc}</span></div><div class="row">${C.fact('pin', r.place)}</div>
    <div class="open"><button type="button" data-open="${r.id}">Open race</button>${act(r)}</div></div></article>`;

  const header = () => view.look === 'modern'
    ? `<header class="hd">${tool('menu', 'menu', 'Open menu', '', 'round')}<div class="brand"><img src="${SHOTS.logo}" alt="Commissaire"><span>Race Portal · ${C.races.length} events</span></div>${tool('add', 'plus', 'Create new race', '', 'round')}<span class="avatar" role="img" aria-label="Account">${icon('user')}</span></header>`
    : `<header class="hd">${tool('menu', 'menu', 'Open menu', '', 'round')}<div class="brand"><img src="${SHOTS.logo}" alt="Commissaire"><span>focus the race not the paper</span></div>${tool('messages', 'msg', 'Messages', '', 'round')}<span class="avatar" role="img" aria-label="Account">${icon('user')}</span></header>`;
  const search = () => `<label class="search">${icon('search')}<input type="search" value="${state.search.replace(/"/g, '&quot;')}" placeholder="Search races" aria-label="Search races"></label>`;
  const saved = () => tool('saved', 'heart', 'Show favorites', `aria-pressed="${state.saved}"`);
  const filterBtn = () => tool('filter', 'sliders', 'Filter races', state.filter === 'all' ? '' : 'data-active="true"');

  function content() {
    const match = (r) => (state.filter === 'all' || (state.filter === 'live' ? r.s === 'running' : state.filter === 'upcoming' ? r.s === 'upcoming' : r.s === 'final' || r.s === 'unfinished'));
    const q = state.search.trim().toLowerCase();
    const modern = view.look === 'modern';
    const listView = state.list || (modern && (q !== '' || state.saved));
    if (listView) {
      const found = C.races.filter((r) => (!q || `${r.name} ${r.date} ${r.place}`.toLowerCase().includes(q)) && (!state.saved || C.fav.has(r.id)));
      if (state.sort === 1) found.sort((a, b) => a.name.localeCompare(b.name));
      if (state.sort === 2) found.sort((a, b) => a.s.localeCompare(b.s));
      const was = state.list; state.list = true;
      const rows = found.map(row).join('');
      state.list = was;
      return `<div class="tools-line">${link('back', 'My races')}${link('sort', SORTS[state.sort])}${modern ? link('download', 'Download') : link('add', '+ Add')}</div>
        ${modern ? '' : `<div class="searchrow">${search()}${saved()}${tool('download', 'download', 'Download')}</div>`}
        <div class="c-grid">${rows || '<p class="none">No races match</p>'}</div>`;
    }
    const shown = C.races.filter(match);
    const current = shown.filter((r) => r.s === 'running'), upcoming = shown.filter((r) => r.s === 'upcoming'), past = shown.filter((r) => r.s === 'final' || r.s === 'unfinished');
    const group = (label, list) => (list.length ? `<h4 class="c-sub">${label} <span>${list.length}</span></h4>${list.map(row).join('')}` : '');
    return `<div class="heading"><h3>My races <span>${C.races.length}</span></h3><div>${modern ? '' : filterBtn()}${link('all', 'See All')}${modern ? '' : `<button type="button" class="add" data-go="add">${icon('plus')}Add</button>`}</div></div>
      <div class="c-grid">${current.map(hero).join('')}${group('Coming up', upcoming)}${group('Finished', past)}${shown.length ? '' : '<p class="none">No races match the filter</p>'}</div>`;
  }

  C.drawR = () => {
    const modern = view.look === 'modern';
    const other = state.others ? `<div class="other"><button type="button" data-go="guest">${icon('eye')}<span><b>Galilee Night Race</b><small>18/01/2027</small></span></button>${tool('forget', 'x', 'Remove')}</div>` : '';
    const panel = state.panel === 'menu'
      ? `<div class="veil" data-go="close"></div><aside class="drawer" aria-label="Menu"><div class="drawer-top"><img src="${SHOTS.logo}" alt="">${tool('close', 'x', 'Close menu', '', 'round')}</div>${MENU[view.look].map((m) => `<button type="button" data-go="item">${m}</button>`).join('')}</aside>`
      : state.panel === 'filter'
        ? `<div class="veil" data-go="close"></div><div class="sheet" role="dialog" aria-label="Filter races"><b>Filter races</b>${[['all', 'All'], ['live', 'Running'], ['upcoming', 'Not started'], ['past', 'Finished']].map(([v, l]) => `<button type="button" data-go="f-${v}" aria-pressed="${state.filter === v}">${l}</button>`).join('')}<small>Year, month and name stay in this window, as today.</small></div>`
        : '';
    return `${header()}${modern ? `<div class="searchrow">${search()}${saved()}${state.list || state.search || state.saved ? '' : filterBtn()}</div>` : ''}
      ${content()}
      <div class="foot">${state.others || !modern ? '<h4 class="c-sub">Other Bike Races</h4>' : ''}${other}<button type="button" class="download" data-go="download">${icon('download')}<span><b>Download a Race</b><small>Get race data from the server</small></span></button></div>${panel}`;
  };

  const SAYS = { add: 'Opens Create race', messages: 'Messages button, as today', download: 'Opens Download a Race', guest: 'Opens the public race page', item: 'Opens this menu item' };
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-go]');
    if (!el) return;
    const go = el.dataset.go;
    if (SAYS[go]) return say(SAYS[go]);
    if (go === 'menu' || go === 'filter') state.panel = go;
    if (go === 'close') state.panel = null;
    if (go.startsWith('f-')) { state.filter = go.slice(2); state.panel = null; }
    if (go === 'all') state.list = true;
    if (go === 'back') Object.assign(state, { list: false, search: '', saved: false });
    if (go === 'sort') state.sort = (state.sort + 1) % 3;
    if (go === 'saved') state.saved = !state.saved;
    if (go === 'forget') state.others = false;
    rerender();
  });
  document.addEventListener('input', (e) => {
    if (!e.target.matches('.screen input[type="search"]')) return;
    state.search = e.target.value;
    rerender();
    const input = document.querySelector('[data-col="r"] input[type="search"]');
    input?.focus();
  });
})();
