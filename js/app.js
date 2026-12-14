import { config } from './config.js';
import { DEFAULT_TAXONOMY, LEVELS, TYPES, SERIES, slug, detectFromFilename } from './taxonomy.js';
import { buildPath, titleCase, FULL } from './paths.js';
import { loadPapers, setSource, fileUrl, hasRepo, githubUploadUrl, githubTreeUrl, githubBlobUrl } from './source.js';
import { createAuth } from './auth.js';

// ── helpers ──────────────────────────────────────────────────
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const fmtSize = b => (b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB');
const debounce = (fn, ms = 150) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const S = { auth: null, tax: null, papers: [], user: null, queue: [], source: 'none' };
const view = $('#view');

// ── sections = defaults + every folder found in the repo ─────
function buildTaxonomy(papers) {
  const tax = structuredClone(DEFAULT_TAXONOMY);
  for (const p of papers) {
    let b = tax.boards.find(x => x.id === p.board);
    if (!b) { b = { id: p.board, name: p.board.length <= 4 ? p.board.toUpperCase() : titleCase(p.board), aliases: [p.board] }; tax.boards.push(b); }
    let s = tax.subjects.find(x => x.id === p.subject);
    if (!s) {
      const name = titleCase(p.subject);
      s = { id: p.subject, name, icon: name[0], hue: [...name].reduce((a, c) => a + c.charCodeAt(0) * 7, 0) % 360, aliases: [name.toLowerCase()], boards: [], topics: [] };
      tax.subjects.push(s);
    }
    if (!s.boards.includes(b.id)) s.boards.push(b.id);
    if (p.topic && !s.topics.some(t => t.id === p.topic)) s.topics.push({ id: p.topic, name: titleCase(p.topic) });
  }
  return tax;
}

// ── taxonomy lookups ─────────────────────────────────────────
const B = id => S.tax.boards.find(b => b.id === id);
const Sub = id => S.tax.subjects.find(s => s.id === id);
const Top = (sid, tid) => Sub(sid)?.topics.find(t => t.id === tid);
const typeOf = id => TYPES.find(t => t.id === id) || TYPES[4];
const subjectsForBoard = bid => S.tax.subjects.filter(s => s.boards.includes(bid));
const where = f => S.papers.filter(p => Object.entries(f).every(([k, v]) => v == null || p[k] === v));
const mono = b => b.short || b.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
const hueStyle = s => `style="--h:${s?.hue ?? 250}"`;

// ── rows: pair question papers with their mark schemes ──────
const TYPE_ORDER = { qp: 0, ms: 1, tq: 2, notes: 3, other: 4 };
function rowKey(p) {
  if ((p.type === 'qp' || p.type === 'ms') && (p.year || p.paper || p.series))
    return ['pair', p.board, p.subject, p.level, p.topic, p.year, p.series, p.paper].join('|');
  return p.id;
}
function toRows(papers) {
  const map = new Map();
  for (const p of papers) {
    let k = rowKey(p);
    if (map.has(k) && map.get(k).items.some(i => i.type === p.type)) k += '|' + p.id;
    if (!map.has(k)) map.set(k, { key: k, items: [] });
    map.get(k).items.push(p);
  }
  const rows = [...map.values()];
  rows.forEach(r => {
    r.items.sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type]);
    r.first = r.items[0];
  });
  const seriesIdx = s => SERIES.indexOf(s);
  return rows.sort((a, b) =>
    (b.first.year || '0').localeCompare(a.first.year || '0') ||
    seriesIdx(b.first.series) - seriesIdx(a.first.series) ||
    (a.first.paper || '').localeCompare(b.first.paper || '', undefined, { numeric: true }) ||
    (a.first.label || '').localeCompare(b.first.label || ''));
}

function rowHTML(r, ctx = {}) {
  const p = r.first;
  const chips = [];
  if (ctx.board !== false) chips.push(B(p.board)?.name);
  if (ctx.subject !== false) chips.push(Sub(p.subject)?.name);
  if (p.level) chips.push(p.level);
  if (p.topic && ctx.topic !== false) chips.push(Top(p.subject, p.topic)?.name);
  return `<div class="row">
    <div class="row-main">
      <div class="row-title">${esc(p.label)}</div>
      <div class="row-meta">${chips.filter(Boolean).map(c => `<span>${esc(c)}</span>`).join('')}</div>
    </div>
    <div class="row-docs">${r.items.map(i => `<button class="doc t-${i.type}" data-open="${esc(i.id)}"><span class="doc-ic">${typeOf(i.type).short}</span>${esc(typeOf(i.type).name)}</button>`).join('')}</div>
  </div>`;
}

function rowsHTML(papers, ctx = {}, { byYear = false } = {}) {
  if (!papers.length) return emptyHTML(ctx.emptyText);
  const rows = toRows(papers);
  if (!byYear) return `<div class="rows">${rows.map(r => rowHTML(r, ctx)).join('')}</div>`;
  const groups = new Map();
  rows.forEach(r => { const y = r.first.year || 'Other resources'; if (!groups.has(y)) groups.set(y, []); groups.get(y).push(r); });
  return [...groups].map(([y, rs]) => `<section class="year-group"><h3 class="year-h">${esc(y)}</h3><div class="rows">${rs.map(r => rowHTML(r, ctx)).join('')}</div></section>`).join('');
}

function emptyHTML(text = 'No papers here yet.') {
  return `<div class="empty">
    <div class="empty-ic">📄</div>
    <p>${esc(text)}</p>
    ${S.user ? `<a class="btn" href="#/admin">Add papers</a>` : `<p class="muted small">Check back soon — new papers are added regularly.</p>`}
  </div>`;
}

const crumbs = list => `<nav class="crumbs">${list.map(([label, href], i) => i === list.length - 1 ? `<span>${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a><i>›</i>`).join('')}</nav>`;

// ── router ───────────────────────────────────────────────────
function parseHash() {
  const h = location.hash.slice(1) || '/';
  const [path, qs = ''] = h.split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(qs) };
}

async function route() {
  const { parts, q } = parseHash();
  const [a, b, c, d, e, f] = parts;
  $$('.nav a').forEach(x => x.classList.toggle('active', x.dataset.nav === (a || 'home') || (x.dataset.nav === 'home' && ['board', 'subject'].includes(a))));
  closeModal();
  if (!a) home();
  else if (a === 'board' && b && c === 'subject' && d) subjectPage(b, d, e === 'topic' ? f : null, q);
  else if (a === 'board' && b) boardPage(b);
  else if (a === 'subject' && b) pickBoard(b);
  else if (a === 'search') searchPage(q);
  else if (a === 'paper' && b) paperRoute(b);
  else if (a === 'admin') adminPage(b || 'add');
  else home();
  if (!(a === 'search' && S._stay)) window.scrollTo(0, 0);
}

// ── pages ────────────────────────────────────────────────────
function home() {
  const recent = [...S.papers].sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, 8);
  view.innerHTML = `
  <section class="hero">
    <div class="hero-badge">Free · No sign-up · ${plural(S.papers.length, 'resource')}</div>
    <h1>Every past paper,<br><span class="grad">sorted.</span></h1>
    <p class="hero-sub">Question papers, mark schemes and topic questions — organised by exam board, subject and topic.</p>
    <form class="hero-search" data-form="search">
      <svg viewBox="0 0 24 24" width="20" height="20"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <input name="q" placeholder="Try “edexcel maths 2023” or “electricity”" autocomplete="off" />
      <button class="btn">Search</button>
    </form>
  </section>

  <section class="block">
    <div class="block-h"><span class="step">1</span><h2>Choose your exam board</h2></div>
    <div class="grid boards">
      ${S.tax.boards.map(b => {
        const n = where({ board: b.id }).length;
        return `<a class="card board-card" href="#/board/${b.id}">
          <div class="board-mono">${esc(mono(b))}</div>
          <div><div class="card-title">${esc(b.name)}</div><div class="muted small">${plural(subjectsForBoard(b.id).length, 'subject')} · ${plural(n, 'paper')}</div></div>
          <span class="arrow">→</span></a>`;
      }).join('')}
    </div>
  </section>

  <section class="block">
    <div class="block-h"><span class="step alt">or</span><h2>Start from a subject</h2></div>
    <div class="grid subjects">
      ${S.tax.subjects.map(s => `<a class="card subject-card" ${hueStyle(s)} href="#/subject/${s.id}">
        <span class="subj-ic">${esc(s.icon)}</span>
        <div class="card-title">${esc(s.name)}</div>
        <div class="muted small">${plural(where({ subject: s.id }).length, 'paper')}</div></a>`).join('')}
    </div>
  </section>

  ${recent.length ? `<section class="block">
    <div class="block-h"><h2>Recently added</h2><a class="link" href="#/search">See all →</a></div>
    ${rowsHTML(recent)}
  </section>` : ''}`;
}

function boardPage(bid) {
  const b = B(bid);
  if (!b) return notFound();
  const subs = subjectsForBoard(bid);
  view.innerHTML = `
  ${crumbs([['Home', '#/'], [b.name]])}
  <div class="page-h"><div class="board-mono lg">${esc(mono(b))}</div>
    <div><h1>${esc(b.name)}</h1><p class="muted">Pick a subject</p></div></div>
  <div class="grid subjects">
    ${subs.map(s => {
      const n = where({ board: bid, subject: s.id }).length;
      return `<a class="card subject-card" ${hueStyle(s)} href="#/board/${bid}/subject/${s.id}">
        <span class="subj-ic">${esc(s.icon)}</span>
        <div class="card-title">${esc(s.name)}</div>
        <div class="muted small">${plural(s.topics.length, 'topic')} · ${plural(n, 'paper')}</div></a>`;
    }).join('') || emptyHTML('No subjects for this board yet.')}
  </div>`;
}

function pickBoard(sid) {
  const s = Sub(sid);
  if (!s) return notFound();
  view.innerHTML = `
  ${crumbs([['Home', '#/'], [s.name]])}
  <div class="page-h"><span class="subj-ic lg" ${hueStyle(s)}>${esc(s.icon)}</span>
    <div><h1>${esc(s.name)}</h1><p class="muted">Which exam board are you studying?</p></div></div>
  <div class="grid boards">
    ${s.boards.map(B).filter(Boolean).map(b => `<a class="card board-card" href="#/board/${b.id}/subject/${sid}">
      <div class="board-mono">${esc(mono(b))}</div>
      <div><div class="card-title">${esc(b.name)}</div><div class="muted small">${plural(where({ board: b.id, subject: sid }).length, 'paper')}</div></div>
      <span class="arrow">→</span></a>`).join('')}
  </div>`;
}

const KINDS = [
  { id: '', name: 'Everything', types: null },
  { id: 'papers', name: 'Past papers', types: ['qp', 'ms'] },
  { id: 'tq', name: 'Topic questions', types: ['tq'] },
  { id: 'notes', name: 'Notes', types: ['notes', 'other'] },
];

function subjectPage(bid, sid, tid, q) {
  const b = B(bid), s = Sub(sid);
  if (!b || !s) return notFound();
  const kind = q.get('kind') || '';
  const level = q.get('level') || '';
  const base = `#/board/${bid}/subject/${sid}`;
  const here = tid ? `${base}/topic/${tid}` : base;
  const all = where({ board: bid, subject: sid });
  const topic = tid && tid !== '_full' ? Top(sid, tid) : null;

  let list = tid === '_full' ? all.filter(p => !p.topic) : tid ? all.filter(p => p.topic === tid) : all;
  const levels = [...new Set(list.map(p => p.level).filter(Boolean))].sort((x, y) => LEVELS.indexOf(x) - LEVELS.indexOf(y));
  if (level) list = list.filter(p => p.level === level);
  const k = KINDS.find(x => x.id === kind);
  if (k?.types) list = list.filter(p => k.types.includes(p.type));

  const qs = (patch) => { const n = new URLSearchParams(q); Object.entries(patch).forEach(([kk, v]) => v ? n.set(kk, v) : n.delete(kk)); const str = n.toString(); return here + (str ? '?' + str : ''); };
  const topicLink = (id, name, n) => `<a class="side-item ${(tid || '') === id ? 'on' : ''} ${n ? '' : 'dim'}" href="${id ? `${base}/topic/${id}` : base}"><span>${esc(name)}</span><em>${n}</em></a>`;

  view.innerHTML = `
  ${crumbs([['Home', '#/'], [b.name, `#/board/${bid}`], [s.name, base], ...(tid ? [[topic?.name || 'Full past papers']] : [])])}
  <div class="page-h"><span class="subj-ic lg" ${hueStyle(s)}>${esc(s.icon)}</span>
    <div><h1>${esc(topic ? topic.name : s.name)}</h1>
    <p class="muted">${esc(b.name)} · ${esc(s.name)}${topic ? ' · topic' : ''}</p></div></div>
  <div class="subject-layout">
    <aside class="side">
      <div class="side-label">Browse</div>
      ${topicLink('', 'All resources', all.length)}
      ${topicLink('_full', 'Full past papers', all.filter(p => !p.topic).length)}
      <div class="side-label">Topics</div>
      ${s.topics.map(t => topicLink(t.id, t.name, all.filter(p => p.topic === t.id).length)).join('')}
    </aside>
    <section class="main-col">
      <div class="filterbar">
        <div class="pills">${KINDS.map(x => `<a class="pill ${kind === x.id ? 'on' : ''}" href="${qs({ kind: x.id })}">${x.name}</a>`).join('')}</div>
        ${levels.length > 1 || level ? `<div class="pills">${['', ...levels].map(l => `<a class="pill sm ${level === l ? 'on' : ''}" href="${qs({ level: l })}">${l || 'All levels'}</a>`).join('')}</div>` : ''}
      </div>
      ${rowsHTML(list, { board: false, subject: false, topic: !tid, emptyText: 'Nothing here yet for this selection.' }, { byYear: true })}
    </section>
  </div>`;
}

// ── search ───────────────────────────────────────────────────
function haystack(p) {
  const b = B(p.board), s = Sub(p.subject), t = Top(p.subject, p.topic), ty = typeOf(p.type);
  return [p.label, p.fileName, b?.name, ...(b?.aliases || []), s?.name, ...(s?.aliases || []), t?.name, p.level, p.year, p.series, p.paper, ty.name, ty.short]
    .filter(Boolean).join(' ').toLowerCase();
}
function filterPapers(f) {
  const tokens = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  return S.papers.filter(p =>
    (!f.board || p.board === f.board) && (!f.subject || p.subject === f.subject) &&
    (!f.topic || p.topic === f.topic) && (!f.type || p.type === f.type) && (!f.level || p.level === f.level) &&
    tokens.every(tk => haystack(p).includes(tk)));
}
const readFilters = q => ({ q: q.get('q') || '', board: q.get('board') || '', subject: q.get('subject') || '', topic: q.get('topic') || '', type: q.get('type') || '', level: q.get('level') || '' });

function searchPage(q) {
  const f = readFilters(q);
  view.innerHTML = `
  ${crumbs([['Home', '#/'], ['Search']])}
  <div class="search-head">
    <h1>Find a paper</h1>
    <div class="search-box"><svg viewBox="0 0 24 24" width="20" height="20"><circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.5-3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    <input id="sq" value="${esc(f.q)}" placeholder="Type anything — board, subject, topic, year…" autocomplete="off" /></div>
  </div>
  <div class="search-layout">
    <aside class="filters" id="filters"></aside>
    <section id="results"></section>
  </div>`;
  renderFilters(f);
  renderResults(f);
  const sq = $('#sq');
  if (!matchMedia('(pointer: coarse)').matches) { sq.focus(); sq.setSelectionRange(sq.value.length, sq.value.length); }
  sq.addEventListener('input', debounce(() => { const nf = { ...currentFilters(), q: sq.value }; syncSearchUrl(nf); renderResults(nf); }));
}

function renderFilters(f) {
  const subs = f.board ? subjectsForBoard(f.board) : S.tax.subjects;
  const topics = f.subject ? Sub(f.subject)?.topics || [] : [];
  const sel = (name, label, opts, val, disabled = false) => `<label class="field"><span>${label}</span>
    <select name="${name}" ${disabled ? 'disabled' : ''}><option value="">${disabled ? 'Pick a subject first' : 'Any'}</option>
    ${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === val ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
  $('#filters').innerHTML = `
    <div class="filters-h"><b>Filters</b>${Object.entries(f).some(([k, v]) => k !== 'q' && v) ? '<a class="link small" href="#/search">Clear</a>' : ''}</div>
    <div class="cascade">
      ${sel('board', '1 · Exam board', S.tax.boards.map(b => [b.id, b.name]), f.board)}
      ${sel('subject', '2 · Subject', subs.map(s => [s.id, s.name]), f.subject)}
      ${sel('topic', '3 · Topic', topics.map(t => [t.id, t.name]), f.topic, !f.subject)}
    </div>
    ${sel('type', 'Resource type', TYPES.map(t => [t.id, t.name]), f.type)}
    ${sel('level', 'Level', LEVELS.map(l => [l, l]), f.level)}`;
  $('#filters').onchange = e => {
    const nf = currentFilters();
    if (e.target.name === 'board' && nf.subject && !Sub(nf.subject)?.boards.includes(nf.board) && nf.board) { nf.subject = ''; nf.topic = ''; }
    if (e.target.name === 'subject') nf.topic = '';
    syncSearchUrl(nf); renderFilters(nf); renderResults(nf);
  };
}
function currentFilters() {
  const f = { q: $('#sq')?.value || '' };
  $$('#filters select').forEach(s => { f[s.name] = s.value; });
  return { board: '', subject: '', topic: '', type: '', level: '', ...f };
}
function syncSearchUrl(f) {
  const n = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  history.replaceState(null, '', '#/search' + (n.toString() ? '?' + n : ''));
}
function renderResults(f) {
  const res = filterPapers(f);
  const nothing = !f.q && !f.board && !f.subject && !f.type && !f.level;
  const shortcut = f.board && f.subject ? `<a class="link small" href="#/board/${f.board}/subject/${f.subject}${f.topic ? '/topic/' + f.topic : ''}">Open this as a page →</a>` : '';
  $('#results').innerHTML = `<div class="results-h"><span class="muted">${nothing ? 'All resources' : plural(res.length, 'result')}</span>${shortcut}</div>
    ${rowsHTML(res, {}, {}).replace('No papers here yet.', 'No matches — try fewer words or clear a filter.')}`;
}

// ── viewer ───────────────────────────────────────────────────
const modal = $('#modal');
async function openPaper(id) {
  const p = S.papers.find(x => x.id === id);
  if (!p) return toast('That paper no longer exists', 'err');
  const row = toRows(S.papers.filter(x => rowKey(x) === rowKey(p))).find(r => r.items.some(i => i.id === id)) || { items: [p] };
  modal.hidden = false;
  document.body.classList.add('no-scroll');
  modal.innerHTML = `<div class="modal-backdrop" data-close></div>
  <div class="viewer">
    <div class="viewer-h">
      <div class="viewer-title"><b>${esc(p.label)}</b><span class="muted small">${esc([B(p.board)?.name, p.level, Sub(p.subject)?.name, Top(p.subject, p.topic)?.name].filter(Boolean).join(' · '))}</span></div>
      <div class="viewer-tabs">${row.items.map(i => `<button class="doc t-${i.type} ${i.id === id ? 'on' : ''}" data-open="${esc(i.id)}"><span class="doc-ic">${typeOf(i.type).short}</span>${typeOf(i.type).name}</button>`).join('')}</div>
      <div class="viewer-actions">
        <a class="btn ghost sm" id="v-dl" download="${esc(p.fileName)}" target="_blank" rel="noopener">Download</a>
        <button class="btn ghost sm" data-copy="${esc(p.id)}">Copy link</button>
        ${S.user && hasRepo() ? `<a class="btn ghost sm" href="${githubBlobUrl(p.path)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
        <a class="btn ghost sm" id="v-new" target="_blank" rel="noopener">Open in new tab</a>
        <button class="icon-btn" data-close aria-label="Close">✕</button>
      </div>
    </div>
    <div class="viewer-body" id="v-body"><div class="loading"><div class="spinner"></div></div></div>
  </div>`;
  try {
    const url = fileUrl(p.path);
    $('#v-dl').href = url; $('#v-new').href = url;
    const isPdf = /pdf/.test(p.mime || '') || /\.pdf$/i.test(p.fileName || '');
    const isImg = /^image\//.test(p.mime || '');
    $('#v-body').innerHTML = isPdf ? `<iframe src="${url}#view=FitH" title="${esc(p.label)}"></iframe>`
      : isImg ? `<img src="${url}" alt="${esc(p.label)}">`
      : `<div class="empty"><p>Preview isn't available for this file type.</p><a class="btn" href="${url}" download="${esc(p.fileName)}">Download ${esc(p.fileName)}</a></div>`;
  } catch (e) {
    $('#v-body').innerHTML = `<div class="empty"><p>Couldn't load this file.</p><p class="muted small">${esc(e.message)}</p></div>`;
  }
}
function closeModal() { modal.hidden = true; modal.innerHTML = ''; document.body.classList.remove('no-scroll'); }

function paperRoute(id) {
  const p = S.papers.find(x => x.id === id);
  if (!p) return notFound('That paper was removed or the link is wrong.');
  subjectPage(p.board, p.subject, p.topic || null, new URLSearchParams());
  openPaper(id);
}

// ── admin ────────────────────────────────────────────────────
function adminPage(tab) {
  if (!S.user) return loginPage();
  const tabs = [['add', 'Add papers'], ['folders', 'Folder map'], ['library', `Library (${S.papers.length})`]];
  const hashNote = !S.auth.hashInConfig() && localStorage.getItem('pv-admin-hash')
    ? `<div class="note warn"><b>One-time step:</b> paste this into <code>js/config.js</code> → <code>adminPasswordHash</code> so your password works on every device (right now it only works in this browser).
       <div class="copyline"><code>${localStorage.getItem('pv-admin-hash')}</code><button class="btn ghost sm" data-action="copy-text" data-text="${localStorage.getItem('pv-admin-hash')}">Copy</button></div></div>` : '';
  const repoNote = !hasRepo()
    ? `<div class="note">Set <code>github.owner</code> and <code>github.repo</code> in <code>js/config.js</code> to get one-click “Open on GitHub” upload links.</div>` : '';
  view.innerHTML = `
  <div class="admin-h">
    <div><h1>Admin</h1><p class="muted small">Signed in as ${esc(S.user.email)}</p></div>
    <button class="btn ghost sm" data-action="signout">Sign out</button>
  </div>
  ${hashNote}${repoNote}
  <div class="tabs">${tabs.map(([id, l]) => `<a href="#/admin/${id}" class="${tab === id ? 'on' : ''}">${l}</a>`).join('')}</div>
  <div id="admin-body"></div>`;
  ({ add: addTab, folders: foldersTab, library: libraryTab }[tab] || addTab)();
}

function loginPage() {
  const fb = S.auth.mode === 'firebase';
  const setup = S.auth.needsSetup();
  view.innerHTML = `
  <div class="auth-card card">
    <div class="auth-ic">🔐</div>
    <h1>${setup ? 'Create your admin password' : 'Admin sign in'}</h1>
    <p class="muted small">${setup ? 'You only do this once. Afterwards you\'ll get a code to paste into the config so it works on every device.' : 'Teachers only — this is where you add new papers.'}</p>
    <form data-form="${setup ? 'setup' : 'login'}" class="stack">
      ${fb ? `<label class="field"><span>Email</span><input name="email" type="email" required autocomplete="username"></label>` : ''}
      <label class="field"><span>Password</span><input name="password" type="password" required minlength="6" autocomplete="${setup ? 'new-password' : 'current-password'}"></label>
      ${setup ? `<label class="field"><span>Confirm password</span><input name="confirm" type="password" required minlength="6" autocomplete="new-password"></label>` : ''}
      <button class="btn full">${setup ? 'Create & continue' : 'Sign in'}</button>
      <p class="form-err" id="auth-err"></p>
    </form>
  </div>`;
  $('input', view)?.focus();
}

// ── Add papers: work out where each file goes ────────────────
function addTab() {
  $('#admin-body').innerHTML = `
  <div class="howto">
    <div class="how"><span>1</span><p><b>Describe the paper</b> — pick the board, subject, level and topic. Drop files to auto-fill from their names.</p></div>
    <div class="how"><span>2</span><p><b>Get the folder</b> — we show the exact path. <em class="seg new">new</em> folders don't exist yet; GitHub creates them on upload.</p></div>
    <div class="how"><span>3</span><p><b>Upload on GitHub</b> — open the folder link, drag in the renamed files, commit. The site updates in ~1 minute.</p></div>
  </div>
  <label class="drop" id="drop">
    <input type="file" id="file-in" multiple accept=".pdf,application/pdf,image/*,.doc,.docx" hidden>
    <div class="drop-ic">⬆</div>
    <div><b>Drop PDFs here</b> to auto-fill, or <span class="link">browse</span></div>
    <div class="muted small">Nothing is uploaded from here — files stay on your computer until you add them to GitHub.</div>
  </label>
  <div class="center"><button class="btn ghost" data-action="add-blank">+ Add a paper without a file</button></div>
  <div id="queue-wrap"></div>
  ${dataLists()}`;
  const drop = $('#drop');
  $('#file-in').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
  renderQueue();
}

function dataLists() {
  return `<datalist id="dl-boards">${S.tax.boards.map(b => `<option value="${esc(b.name)}">`).join('')}</datalist>
  <datalist id="dl-subjects">${S.tax.subjects.map(s => `<option value="${esc(s.name)}">`).join('')}</datalist>`;
}

const norm = s => (s || '').trim().toLowerCase();
const findBoard = n => S.tax.boards.find(b => norm(b.name) === norm(n) || b.id === slug(n) || (b.aliases || []).includes(norm(n)));
const findSubject = n => S.tax.subjects.find(s => norm(s.name) === norm(n) || s.id === slug(n) || (s.aliases || []).includes(norm(n)));
const findTopic = (s, n) => s?.topics.find(t => norm(t.name) === norm(n) || t.id === slug(n));

function newItem(extra = {}) {
  const last = S.queue[S.queue.length - 1];
  return {
    key: crypto.randomUUID().slice(0, 8), file: null, ext: 'pdf',
    board: last?.board || '', subject: last?.subject || '', level: last?.level || '', topic: last?.topic || '',
    type: 'qp', year: '', series: '', paper: '', label: '', ...extra,
  };
}

function addFiles(fileList) {
  for (const file of fileList) {
    const d = detectFromFilename(file.name, S.tax);
    const isPaper = d.type === 'qp' || d.type === 'ms';
    const it = newItem({
      file, ext: (file.name.match(/\.([a-z0-9]+)$/i)?.[1] || 'pdf').toLowerCase(),
      type: d.type, year: d.year || '', series: d.series || '', paper: d.paper || '',
      label: isPaper && (d.year || d.paper) ? '' : d.cleanName,
    });
    if (d.board) it.board = B(d.board).name;
    if (d.subject) it.subject = Sub(d.subject).name;
    if (d.level) it.level = d.level;
    S.queue.push(it);
  }
  renderQueue();
}

/** Resolve an item to slugs + path. Missing required fields → incomplete. */
function resolve(it) {
  const b = findBoard(it.board), s = findSubject(it.subject), t = it.topic ? findTopic(s, it.topic) : null;
  const r = {
    board: it.board ? (b?.id || slug(it.board)) : '',
    subject: it.subject ? (s?.id || slug(it.subject)) : '',
    level: it.level,
    topic: it.topic ? (t?.id || slug(it.topic)) : '',
  };
  r.complete = !!(r.board && r.subject && r.level);
  const built = buildPath({ ...r, type: it.type, year: it.year, series: it.series, paper: it.paper, label: it.label }, it.ext);
  return { ...r, ...built };
}
const dirExists = dir => S.papers.some(p => p.path.startsWith(dir + '/'));

function pathHTML(it) {
  const r = resolve(it);
  const names = [config.papersDir, r.board, r.subject, r.segs[3], r.segs[4]];
  const ph = ['', '‹exam board›', '‹subject›', '‹level›', ''];
  const segs = names.map((n, i) => {
    if (!n) return `<span class="seg missing">${ph[i]}</span>`;
    const prefix = names.slice(0, i + 1).join('/');
    const ok = dirExists(prefix);
    return `<span class="seg ${ok ? 'ok' : 'new'}" title="${ok ? 'Folder already exists' : 'New folder — will be created when you upload'}">${esc(n)}${ok ? '' : '<em>new</em>'}</span>`;
  }).join('<i>/</i>');
  const clash = r.complete && S.papers.some(p => p.path === r.path);
  return `<div class="path">${segs}<i>/</i><span class="file">${esc(r.file)}</span></div>
    ${clash ? `<p class="warn-text small">⚠ A file with this name already exists — uploading will replace it. Add a title or paper number to keep both.</p>` : ''}
    ${r.complete ? `<div class="path-actions">
      <button class="btn ghost xs" data-action="copy-text" data-text="${esc(r.dir)}">Copy folder</button>
      <button class="btn ghost xs" data-action="copy-text" data-text="${esc(r.file)}">Copy file name</button>
      ${it.file ? `<button class="btn ghost xs" data-action="dl-one" data-key="${it.key}">Download renamed file</button>` : ''}
    </div>` : `<p class="muted small">Fill in exam board, subject and level to get the folder.</p>`}`;
}

function renderQueue() {
  const wrap = $('#queue-wrap');
  if (!wrap) return;
  if (!S.queue.length) { wrap.innerHTML = ''; return; }
  const opt = (arr, v) => arr.map(([val, l]) => `<option value="${esc(val)}" ${val === v ? 'selected' : ''}>${esc(l)}</option>`).join('');
  wrap.innerHTML = `
  ${S.queue.length > 1 ? `<div class="bulk card">
    <b class="small">Set for all</b>
    <input list="dl-boards" placeholder="Exam board" data-bulk="board">
    <input list="dl-subjects" placeholder="Subject" data-bulk="subject">
    <select data-bulk="level"><option value="">Level</option>${opt(LEVELS.map(l => [l, l]), '')}</select>
    <input placeholder="Topic" data-bulk="topic">
    <button class="btn ghost sm" data-action="clear-q">Clear all</button>
  </div>` : ''}
  <div class="queue">
    ${S.queue.map(it => {
      const s = findSubject(it.subject);
      return `<div class="qitem" data-key="${it.key}">
      <div class="q-top">
        <span class="doc-ic t-${it.type}">${typeOf(it.type).short}</span>
        <div class="q-name"><b>${esc(it.file ? it.file.name : 'New paper')}</b>${it.file ? `<span class="muted small">${fmtSize(it.file.size)}</span>` : ''}</div>
        <button class="icon-btn sm" data-action="remove-q" data-key="${it.key}" aria-label="Remove">✕</button>
      </div>
      <div class="q-fields">
        ${qField('Exam board', `<input list="dl-boards" data-f="board" value="${esc(it.board)}" placeholder="e.g. AQA">`)}
        ${qField('Subject', `<input list="dl-subjects" data-f="subject" value="${esc(it.subject)}" placeholder="e.g. Physics">`)}
        ${qField('Level', `<select data-f="level"><option value="">Choose…</option>${opt(LEVELS.map(l => [l, l]), it.level)}</select>`)}
        ${qField('Topic <i>blank = full paper</i>', `<input list="dl-t-${it.key}" data-f="topic" value="${esc(it.topic)}" placeholder="Full past paper"><datalist id="dl-t-${it.key}">${topicOptions(s)}</datalist>`)}
        ${qField('Type', `<select data-f="type">${opt(TYPES.map(t => [t.id, t.name]), it.type)}</select>`)}
        ${qField('Year', `<input data-f="year" value="${esc(it.year)}" inputmode="numeric" maxlength="4" placeholder="2024">`)}
        ${qField('Series', `<select data-f="series"><option value="">—</option>${opt(SERIES.map(x => [x, x]), it.series)}</select>`)}
        ${qField('Paper', `<input data-f="paper" value="${esc(it.paper)}" placeholder="Paper 1">`)}
        ${qField('Extra title <i>optional</i>', `<input data-f="label" value="${esc(it.label)}" placeholder="e.g. Set 2, Higher tier">`, 'wide')}
      </div>
      <div class="q-path" id="qp-${it.key}">${pathHTML(it)}</div>
    </div>`;
    }).join('')}
  </div>
  <div id="plan">${planHTML()}</div>`;
}
const qField = (label, input, cls = '') => `<label class="field q ${cls}"><span>${label}</span>${input}</label>`;
const topicOptions = s => (s?.topics || []).map(t => `<option value="${esc(t.name)}">`).join('');

function planHTML() {
  const groups = new Map();
  S.queue.forEach(it => {
    const r = resolve(it);
    if (!r.complete) return;
    if (!groups.has(r.dir)) groups.set(r.dir, []);
    groups.get(r.dir).push({ it, r });
  });
  if (!groups.size) return '';
  const cmds = [...groups.keys()].map(d => `mkdir -p "${d}"`).join('\n');
  return `<div class="plan card">
    <div class="plan-h"><h3>Upload plan</h3><span class="muted small">${plural(groups.size, 'folder')} · ${plural([...groups.values()].flat().length, 'file')}</span></div>
    ${[...groups].map(([dir, list]) => {
      const exists = dirExists(dir);
      const withFiles = list.filter(x => x.it.file);
      return `<div class="plan-item">
        <div class="plan-dir"><span class="badge ${exists ? 'ok' : 'new'}">${exists ? 'Folder exists' : 'New folder'}</span><code>${esc(dir)}/</code></div>
        <ul>${list.map(({ r, it }) => `<li><span class="doc-ic t-${it.type}">${typeOf(it.type).short}</span><code>${esc(r.file)}</code>${it.file && it.file.name !== r.file ? `<span class="muted small">← rename from ${esc(it.file.name)}</span>` : ''}</li>`).join('')}</ul>
        <div class="path-actions">
          ${hasRepo() ? `<a class="btn sm" href="${githubUploadUrl(dir)}" target="_blank" rel="noopener">Open this folder on GitHub ↗</a>` : ''}
          ${withFiles.length ? `<button class="btn ghost sm" data-action="dl-dir" data-dir="${esc(dir)}">Download ${withFiles.length > 1 ? withFiles.length + ' renamed files' : 'renamed file'}</button>` : ''}
          <button class="btn ghost sm" data-action="copy-text" data-text="${esc(dir)}">Copy folder path</button>
        </div>
      </div>`;
    }).join('')}
    <details class="cmds"><summary>Using git on your computer instead?</summary>
      <pre>${esc(cmds)}</pre>
      <button class="btn ghost xs" data-action="copy-text" data-text="${esc(cmds)}">Copy commands</button>
      <p class="muted small">Run these in your repo folder, save the files with the names above, then commit &amp; push.</p>
    </details>
  </div>`;
}

function refreshItem(it, field) {
  const box = $(`#qp-${it.key}`);
  if (box) box.innerHTML = pathHTML(it);
  if (field === 'subject') { const dl = $(`#dl-t-${it.key}`); if (dl) dl.innerHTML = topicOptions(findSubject(it.subject)); }
  if (field === 'type') { const ic = $(`.qitem[data-key="${it.key}"] .q-top .doc-ic`); if (ic) { ic.className = `doc-ic t-${it.type}`; ic.textContent = typeOf(it.type).short; } }
  const plan = $('#plan'); if (plan) plan.innerHTML = planHTML();
}

function onQueueInput(e) {
  const el = e.target;
  if (el.dataset.bulk) {
    if (e.type !== 'change' || !el.value) return;
    S.queue.forEach(it => { it[el.dataset.bulk] = el.value; });
    renderQueue();
    return toast(`${el.dataset.bulk[0].toUpperCase() + el.dataset.bulk.slice(1)} set to “${el.value}” for all`);
  }
  const row = el.closest('.qitem');
  if (!row || !el.dataset.f) return;
  const it = S.queue.find(x => x.key === row.dataset.key);
  it[el.dataset.f] = el.value.trim();
  refreshItem(it, el.dataset.f);
}

function downloadRenamed(items) {
  items.forEach(({ it, r }, i) => setTimeout(() => {
    const url = URL.createObjectURL(new File([it.file], r.file, { type: it.file.type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: r.file });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, i * 350));
  toast(`Downloading ${plural(items.length, 'renamed file')}`);
}

// ── Folder map ───────────────────────────────────────────────
function foldersTab() {
  const tree = {};
  for (const p of S.papers) {
    const [, ...segs] = p.path.split('/');
    segs.pop();
    let node = tree;
    segs.forEach(sg => { node[sg] ??= { _n: 0 }; node = node[sg]; node._n++; });
  }
  const label = (depth, key, parents) => {
    if (depth === 0) return B(key)?.name || key;
    if (depth === 1) return Sub(key)?.name || key;
    if (depth === 2) return key;
    return key === FULL ? 'Full past papers' : Top(parents[1], key)?.name || key;
  };
  const draw = (node, depth, parents) => Object.keys(node).filter(k => k !== '_n').sort().map(k => {
    const dir = [config.papersDir, ...parents, k].join('/');
    const kids = draw(node[k], depth + 1, [...parents, k]);
    return `<li><details ${depth < 2 ? 'open' : ''}><summary>
      <span class="tree-name">📁 ${esc(k)}</span><span class="muted small">${esc(label(depth, k, parents))} · ${plural(node[k]._n, 'file')}</span>
      ${hasRepo() ? `<a class="link small" href="${githubTreeUrl(dir)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
    </summary>${kids ? `<ul>${kids}</ul>` : ''}</details></li>`;
  }).join('');

  $('#admin-body').innerHTML = `
  <div class="card sec">
    <h3>How folders are organised</h3>
    <pre class="struct">${esc(config.papersDir)}/
└─ &lt;board&gt;/            aqa, edexcel, ocr, cie …
   └─ &lt;subject&gt;/        physics, maths, chemistry …
      └─ &lt;level&gt;/       gcse, igcse, a-level, ib
         └─ &lt;topic&gt;/   energy, algebra …  or  full-papers
            └─ 2023-june-paper-1-qp.pdf
               2023-june-paper-1-ms.pdf
               energy-set-1-tq.pdf</pre>
    <p class="muted small">File names end in <code>-qp</code> (question paper), <code>-ms</code> (mark scheme), <code>-tq</code> (topic questions), <code>-notes</code> or <code>-other</code>. A question paper and mark scheme with the same year/series/paper are shown side-by-side. Any new folder becomes a new section on the site automatically.</p>
  </div>
  <div class="card sec">
    <h3>Your folders</h3>
    ${S.papers.length ? `<ul class="tree">${draw(tree, 0, [])}</ul>` : `<p class="muted">No papers in the repo yet. Use <a class="link" href="#/admin/add">Add papers</a> to get your first folder path.</p>`}
  </div>`;
}

// ── Library ──────────────────────────────────────────────────
function libraryTab() {
  $('#admin-body').innerHTML = `
  <div class="lib-tools"><input id="lib-q" placeholder="Filter your library…" class="input"><span class="muted small">To rename or delete a paper, edit it on GitHub.</span></div>
  <div id="lib-list"></div>`;
  const draw = () => {
    const v = $('#lib-q').value.toLowerCase().split(/\s+/).filter(Boolean);
    const list = S.papers.filter(p => v.every(t => haystack(p).includes(t))).sort((a, b) => a.path.localeCompare(b.path));
    $('#lib-list').innerHTML = list.length ? `<div class="table">
      ${list.map(p => `<div class="trow">
        <span class="doc-ic t-${p.type}">${typeOf(p.type).short}</span>
        <div class="grow"><b>${esc(p.label)}</b><div class="muted small mono">${esc(p.path)}</div></div>
        <button class="btn ghost sm" data-open="${esc(p.id)}">Open</button>
        <button class="btn ghost sm" data-copy="${esc(p.id)}">Link</button>
        ${hasRepo() ? `<a class="btn ghost sm" href="${githubBlobUrl(p.path)}" target="_blank" rel="noopener">GitHub ↗</a>` : ''}
      </div>`).join('')}</div>` : emptyHTML('No papers found.');
  };
  $('#lib-q').oninput = debounce(draw, 100);
  draw();
}

// ── misc UI ──────────────────────────────────────────────────
function notFound(msg = 'Page not found.') {
  view.innerHTML = `<div class="empty"><div class="empty-ic">🧭</div><p>${esc(msg)}</p><a class="btn" href="#/">Back to browse</a></div>`;
}

function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.classList.add('out'), 3000);
  setTimeout(() => el.remove(), 3400);
}

async function copyText(text, msg = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { prompt('Copy this:', text); }
}
const copyLink = id => copyText(`${location.origin}${location.pathname}#/paper/${encodeURIComponent(id)}`, 'Link copied — share it with your students');

// ── global events ────────────────────────────────────────────
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-open],[data-close],[data-copy],[data-action]');
  if (!t) return;
  if (t.dataset.open) { e.preventDefault(); return openPaper(t.dataset.open); }
  if ('close' in t.dataset) return closeModal();
  if (t.dataset.copy) return copyLink(t.dataset.copy);
  const a = t.dataset.action;
  if (a === 'theme') {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next; localStorage.setItem('pv-theme', next);
  }
  if (a === 'signout') { await S.auth.signOut(); toast('Signed out'); location.hash = '#/'; }
  if (a === 'copy-text') copyText(t.dataset.text);
  if (a === 'add-blank') { S.queue.push(newItem()); renderQueue(); $(`.qitem:last-child input`)?.focus(); }
  if (a === 'remove-q') { S.queue = S.queue.filter(x => x.key !== t.dataset.key); renderQueue(); }
  if (a === 'clear-q') { S.queue = []; renderQueue(); }
  if (a === 'dl-one') { const it = S.queue.find(x => x.key === t.dataset.key); downloadRenamed([{ it, r: resolve(it) }]); }
  if (a === 'dl-dir') downloadRenamed(S.queue.filter(it => it.file).map(it => ({ it, r: resolve(it) })).filter(x => x.r.complete && x.r.dir === t.dataset.dir));
});

document.addEventListener('input', e => { if (e.target.closest('#queue-wrap')) onQueueInput(e); });
document.addEventListener('change', e => { if (e.target.closest('#queue-wrap')) onQueueInput(e); });

document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(form));
  const kind = form.dataset.form;
  if (kind === 'search') {
    const q = (fd.q || '').trim();
    form.reset();
    location.hash = '#/search' + (q ? '?q=' + encodeURIComponent(q) : '');
  }
  if (kind === 'setup' || kind === 'login') {
    try {
      if (kind === 'setup') {
        if (fd.password !== fd.confirm) throw new Error("Passwords don't match");
        await S.auth.setup(fd.password);
      } else await S.auth.signIn(fd.email, fd.password);
      toast('Welcome 👋');
    } catch (ex) { $('#auth-err').textContent = ex.message.replace('Firebase: ', ''); }
  }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !modal.hidden) closeModal();
  if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('.top-search input').focus(); }
});

window.addEventListener('hashchange', route);

// ── boot ─────────────────────────────────────────────────────
(async function boot() {
  try {
    const [auth, data] = await Promise.all([createAuth(), loadPapers()]);
    S.auth = auth;
    S.papers = data.papers;
    S.source = data.source;
    setSource(data.source);
    S.tax = buildTaxonomy(S.papers);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="empty"><div class="empty-ic">⚠️</div><p>Couldn't load the paper library.</p><p class="muted small">${esc(e.message)}</p></div>`;
    return;
  }
  if (S.source === 'none') {
    const bn = $('#mode-banner');
    bn.hidden = false;
    bn.innerHTML = `<b>No papers found yet.</b> Build <code>papers.json</code> (see README) or set your GitHub repo in <code>js/config.js</code>.`;
  }
  let first = true;
  S.auth.onAuth(u => {
    const changed = !!u !== !!S.user;
    S.user = u;
    $('#nav-admin').textContent = u ? 'Add papers' : 'Admin';
    if (first || changed) route();
    first = false;
  });
})();
