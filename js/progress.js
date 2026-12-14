// A student's own progress: papers ticked off, quiz mistakes, streaks and badges, due-soon banner.
import * as DB from './db.js';
import { X, S, esc, pct, fmtDay, dueText, DAY } from './ui.js';

const me = () => S().profile?.uid;
const P = () => (S().progress ||= {});

export async function loadProgress() {
  S().progress = me() ? await DB.getProgress(me()).catch(e => (console.error(e), {})) : {};
}

// ── streaks & badges ─────────────────────────────────────────
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export function streak(days = P().days || {}) {
  let t = Date.now(), n = 0;
  if (!days[dayKey(t)]) t -= DAY; // today not done yet → streak still alive from yesterday
  while (days[dayKey(t)]) { n++; t -= DAY; }
  return n;
}
export function bestStreak(days = P().days || {}) {
  const ks = Object.keys(days).sort();
  let best = 0, run = 0, prev = null;
  ks.forEach(k => { const t = new Date(k + 'T12:00').getTime(); run = prev && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = t; });
  return best;
}
const papersDone = () => Object.keys(P().papers || {}).length;
export function badges(p = P()) {
  const best = bestStreak(p.days || {}), q = p.quizzes || 0, a = p.answered || 0, c = p.correct || 0, perf = p.perfect || 0, pd = Object.keys(p.papers || {}).length;
  const B = (id, icon, name, desc, have, need) => ({ id, icon, name, desc, earned: have >= need, have: Math.min(have, need), need });
  return [
    B('streak3', '🔥', 'On a roll', '3-day revision streak', best, 3),
    B('streak7', '🔥', 'Week warrior', '7-day revision streak', best, 7),
    B('streak30', '🌋', 'Unstoppable', '30-day revision streak', best, 30),
    B('quiz1', '✅', 'First quiz', 'Finish a quiz', q, 1),
    B('quiz10', '🏅', 'Quiz regular', 'Finish 10 quizzes', q, 10),
    B('quiz50', '🏆', 'Quiz master', 'Finish 50 quizzes', q, 50),
    B('perfect1', '💯', 'Perfect', 'Get full marks on a quiz', perf, 1),
    B('perfect5', '🌟', 'Flawless five', 'Full marks on 5 quizzes', perf, 5),
    B('q100', '🧠', 'Hundred club', 'Answer 100 questions', a, 100),
    B('q500', '🚀', 'Question machine', 'Answer 500 questions', a, 500),
    B('acc80', '🎯', 'Sharpshooter', '80% accuracy over 50+ questions', a >= 50 ? pct(c, a) : 0, 80),
    B('paper1', '📄', 'Paper one', 'Tick off a past paper', pd, 1),
    B('paper10', '📚', 'Paper stack', 'Tick off 10 past papers', pd, 10),
    B('paper50', '🗂️', 'Paper mountain', 'Tick off 50 past papers', pd, 50),
  ];
}
function celebrate(before) {
  const now = badges().filter(b => b.earned && !before.includes(b.id));
  now.forEach((b, i) => setTimeout(() => X.toast(`${b.icon} Badge unlocked: ${b.name}!`), 600 + i * 900));
}
const earnedIds = () => badges().filter(b => b.earned).map(b => b.id);
const bumpDay = () => { const p = P(); p.days ||= {}; const k = dayKey(Date.now()); p.days[k] = (p.days[k] || 0) + 1; };

/** results: [{quizId, i, correct}] */
export async function recordResults(results, { count = true, mistakes = true } = {}) {
  if (!me() || !results.length) return;
  const before = earnedIds(), p = P();
  await DB.recordAnswers(me(), results, { count, mistakes }).catch(e => console.error(e));
  if (count) {
    const right = results.filter(r => r.correct).length;
    p.answered = (p.answered || 0) + results.length; p.correct = (p.correct || 0) + right;
    p.quizzes = (p.quizzes || 0) + 1; if (right === results.length) p.perfect = (p.perfect || 0) + 1;
  }
  bumpDay();
  if (mistakes) {
    p.mistakes ||= {};
    results.forEach(r => { const k = `${r.quizId}~${r.i}`; if (r.correct) delete p.mistakes[k]; else p.mistakes[k] = { quizId: r.quizId, i: r.i, at: Date.now() }; });
  }
  celebrate(before);
}

// ── past papers ticked off ───────────────────────────────────
const keyOf = row => X.rowKey(row.first);
export function trackHTML(row) {
  if (!me()) return '';
  const d = (P().papers || {})[keyOf(row)];
  return d
    ? `<button class="track on" data-track="${esc(keyOf(row))}" title="Done ${fmtDay(d.at)} — click to edit">✓ ${d.max ? `${d.score}/${d.max}` : 'Done'}</button>`
    : `<button class="track" data-track="${esc(keyOf(row))}" title="Tick off when you've done this paper">Mark done</button>`;
}
export function subjectProgressHTML(papers) {
  if (!me()) return '';
  const rows = X.toRows(papers.filter(p => p.type === 'qp' || p.type === 'tq'));
  if (!rows.length) return '';
  const done = rows.filter(r => (P().papers || {})[keyOf(r)]).length;
  return `<div class="sub-progress"><span>Your progress</span><div class="bar"><i class="${done === rows.length ? 'easy' : ''}" style="width:${pct(done, rows.length)}%"></i></div><b>${done}/${rows.length}</b></div>`;
}
function trackForm(btn) {
  X.$$('.track-form').forEach(f => f.remove());
  const key = btn.dataset.track, d = (P().papers || {})[key] || {};
  btn.closest('.row').insertAdjacentHTML('afterend', `<form class="track-form" data-key="${esc(key)}">
    <span>Your mark <i class="muted">(optional)</i></span>
    <input name="score" type="number" min="0" step="any" value="${d.score ?? ''}" placeholder="54" class="input sm"> <span>out of</span>
    <input name="max" type="number" min="1" step="any" value="${d.max ?? ''}" placeholder="80" class="input sm">
    <button class="btn sm">${(P().papers || {})[key] ? 'Save' : 'Mark done'}</button>
    ${(P().papers || {})[key] ? '<button type="button" class="btn ghost sm" data-untrack>Not done</button>' : ''}
    <button type="button" class="icon-btn sm" data-track-close>✕</button></form>`);
  btn.closest('.row').nextElementSibling.querySelector('input').focus();
}
async function saveTrack(form, remove) {
  const key = form.dataset.key, fd = Object.fromEntries(new FormData(form));
  const before = earnedIds(), p = P();
  p.papers ||= {};
  try {
    if (remove) { await DB.setPaper(me(), key, null); delete p.papers[key]; X.toast('Unticked'); }
    else {
      const val = { at: Date.now() };
      if (fd.score !== '' && fd.max) { val.score = +fd.score; val.max = +fd.max; }
      await DB.setPaper(me(), key, val); p.papers[key] = val; bumpDay();
      X.toast(val.max ? `Saved — ${pct(val.score, val.max)}% 👏` : 'Marked as done ✓');
      celebrate(before);
    }
  } catch (e) { console.error(e); X.toast(DB.authMessage(e), 'err'); }
  form.remove();
  X.route();
}

// ── due-soon banner ──────────────────────────────────────────
export function dueBanner() {
  const el = X.$('#due-banner');
  if (!el) return;
  const s = S(), now = Date.now();
  const hide = JSON.parse(sessionStorage.getItem('rhq-due-hide') || '[]');
  const soon = s.profile?.role === 'student' ? (s.homework || []).filter(a => a.dueAt > now && a.dueAt - now < 2 * DAY && !s.subs[a.classId + '/' + a.id] && !hide.includes(a.id)) : [];
  el.hidden = !soon.length;
  if (!soon.length) return;
  const a = soon[0];
  el.innerHTML = `<div class="due-in"><span>⏰</span><span><b>${esc(a.title)}</b> · ${esc(a.className)} — ${dueText(a.dueAt).replace(/^Due/, 'due')}${soon.length > 1 ? ` <span class="muted">(+${soon.length - 1} more due soon)</span>` : ''}</span>
    <a class="btn sm" href="#/class/${a.classId}/a/${a.id}">Open</a><button class="icon-btn sm" data-due-hide="${soon.map(x => x.id).join(',')}" title="Hide">✕</button></div>`;
}

// ── pages ────────────────────────────────────────────────────
export function streakChipHTML() {
  const n = streak();
  return `<a class="streak-chip ${n ? 'on' : ''}" href="#/progress" title="Revision streak">🔥 ${n ? `${n}-day streak` : 'Start a streak today'}</a>`;
}
function heatmapHTML(days = {}) {
  const weeks = 15, end = new Date(); end.setHours(12, 0, 0, 0);
  const start = new Date(end.getTime() - (weeks * 7 - 1) * DAY - end.getDay() * DAY);
  const cells = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY) {
    const n = days[dayKey(t)] || 0;
    cells.push(`<i class="h${n >= 6 ? 4 : n >= 3 ? 3 : n >= 2 ? 2 : n ? 1 : 0}" title="${fmtDay(t)}: ${n || 'no'} activit${n === 1 ? 'y' : 'ies'}"></i>`);
  }
  return `<div class="heat">${cells.join('')}</div>`;
}
export async function progressPage() {
  const s = S();
  await loadProgress();
  const p = P(), acc = pct(p.correct || 0, p.answered || 0), bs = badges();
  const groups = {};
  s.papers.filter(x => x.type === 'qp' || x.type === 'tq').forEach(x => { (groups[x.board + '|' + x.subject] ||= []).push(x); });
  const subj = Object.entries(groups).map(([k, list]) => {
    const rows = X.toRows(list), done = rows.filter(r => (p.papers || {})[keyOf(r)]);
    const scored = done.map(r => p.papers[keyOf(r)]).filter(d => d.max);
    const [board, subject] = k.split('|');
    return { board, subject, total: rows.length, done: done.length, avg: scored.length ? Math.round(scored.reduce((x, d) => x + 100 * d.score / d.max, 0) / scored.length) : null };
  }).sort((a, b) => b.done - a.done || b.total - a.total);
  const nMist = Object.keys(p.mistakes || {}).length;
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Progress']])}
  <div class="page-top"><div><h1>Your progress</h1><p class="muted">Every quiz and past paper you finish counts towards your streak.</p></div></div>
  <div class="stat-tiles five">
    <div class="tile hot"><span>Streak</span><b>🔥 ${streak()}</b><small>best ${X.plural(bestStreak(), 'day')}</small></div>
    <div class="tile"><span>Questions answered</span><b>${p.answered || 0}</b></div>
    <div class="tile"><span>Accuracy</span><b>${p.answered ? acc + '%' : '–'}</b></div>
    <div class="tile"><span>Quizzes finished</span><b>${p.quizzes || 0}</b></div>
    <div class="tile"><span>Papers done</span><b>${papersDone()}</b></div>
  </div>
  <div class="card sec"><div class="sec-h"><h3>Activity</h3><span class="muted small">last 15 weeks</span></div>${heatmapHTML(p.days)}</div>
  ${nMist ? `<a class="card sec mist-cta" href="#/mistakes"><span class="hw-ic">🔁</span><div class="grow"><b>${X.plural(nMist, 'question')} to retry</b><div class="muted small">Questions you got wrong — fix them to clear the list</div></div><span class="btn">Review mistakes →</span></a>` : ''}
  <h2 class="sec-title">Badges <span class="muted small">${bs.filter(b => b.earned).length} of ${bs.length}</span></h2>
  <div class="badges">${bs.map(b => `<div class="badge-card ${b.earned ? 'on' : ''}" title="${esc(b.desc)}"><span class="b-ic">${b.icon}</span><b>${esc(b.name)}</b><small>${esc(b.desc)}</small>${b.earned ? '' : `<div class="bar sm"><i style="width:${pct(b.have, b.need)}%"></i></div>`}</div>`).join('')}</div>
  <h2 class="sec-title">Past papers</h2>
  <div class="subj-progress">${subj.map(x => `<a class="card sp" href="#/board/${x.board}/subject/${x.subject}">
    <span class="subj-ic" style="--h:${X.Sub(x.subject)?.hue ?? 250}">${esc(X.Sub(x.subject)?.icon || '📘')}</span>
    <div class="grow"><b>${esc(X.B(x.board)?.name || x.board)} · ${esc(X.Sub(x.subject)?.name || x.subject)}</b>
      <div class="bar"><i class="${x.done === x.total ? 'easy' : ''}" style="width:${pct(x.done, x.total)}%"></i></div>
      <div class="muted small">${x.done} of ${x.total} done${x.avg != null ? ` · average mark ${x.avg}%` : ''}</div></div></a>`).join('') || '<p class="muted">No papers on the site yet.</p>'}</div>`;
}

export async function mistakesPage() {
  await loadProgress();
  const items = Object.entries(P().mistakes || {}).map(([k, v]) => ({ k, ...v }));
  X.view.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  const ids = [...new Set(items.map(x => x.quizId))];
  const quizzes = {};
  await Promise.all(ids.map(async id => { quizzes[id] = S().quizzes.find(q => q.id === id) || S().myQuizzes?.find(q => q.id === id) || await DB.getQuiz(id).catch(() => null); }));
  const live = items.filter(x => quizzes[x.quizId]?.questions[x.i]);
  live.forEach(x => { x.q = quizzes[x.quizId].questions[x.i]; });
  S().mistakeItems = live;
  const byQuiz = ids.map(id => ({ quiz: quizzes[id], list: live.filter(x => x.quizId === id) })).filter(g => g.quiz && g.list.length);
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Progress', '#/progress'], ['Mistakes']])}
  <div class="page-top"><div><h1>Mistakes to retry</h1><p class="muted">Questions you got wrong. Get one right and it leaves this list.</p></div>
    ${live.length ? `<button class="btn" data-mist-retry="all">Retry all ${live.length} →</button>` : ''}</div>
  ${byQuiz.map(g => `<div class="card sec"><div class="sec-h"><h3>${esc(g.quiz.title)}</h3><button class="btn ghost sm" data-mist-retry="${g.quiz.id}">Retry these ${g.list.length}</button></div>
    <ol class="mist-list">${g.list.map(x => `<li value="${x.i + 1}">${esc(x.q.text)}</li>`).join('')}</ol></div>`).join('')
    || `<div class="empty"><div class="empty-ic">🎉</div><p>No mistakes to retry — nice work.</p><a class="btn" href="#/quizzes">Try a quiz</a></div>`}`;
}

// ── events ───────────────────────────────────────────────────
export function bindProgressEvents(playMix) {
  document.addEventListener('click', e => {
    const t = e.target.closest('[data-track],[data-track-close],[data-untrack],[data-due-hide],[data-mist-retry]');
    if (!t) return;
    if (t.dataset.track) trackForm(t);
    if ('trackClose' in t.dataset) t.closest('form').remove();
    if ('untrack' in t.dataset) saveTrack(t.closest('form'), true);
    if (t.dataset.dueHide) {
      const hide = JSON.parse(sessionStorage.getItem('rhq-due-hide') || '[]').concat(t.dataset.dueHide.split(','));
      sessionStorage.setItem('rhq-due-hide', JSON.stringify(hide)); dueBanner();
    }
    if (t.dataset.mistRetry) {
      const v = t.dataset.mistRetry, list = (S().mistakeItems || []).filter(x => v === 'all' || x.quizId === v);
      playMix({ title: 'Mistakes review', back: ['Mistakes', '#/mistakes'], items: list.map(x => ({ quizId: x.quizId, i: x.i, ...x.q })) });
    }
  });
  document.addEventListener('submit', e => {
    const f = e.target.closest('.track-form');
    if (!f) return;
    e.preventDefault(); saveTrack(f, false);
  });
}
