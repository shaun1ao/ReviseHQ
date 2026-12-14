// Plays a quiz: a whole quiz, a homework quiz, or a mix of questions (mistakes review, question bank).
//   Test mode     — answer everything, then check.
//   Practice mode — check each answer as you go, with the explanation straight away.
import * as DB from './db.js';
import { X, S, esc, L, pct, sameSet, fmtDate, dueText } from './ui.js';
import { recordResults } from './progress.js';

const st = () => S().play;
const isStudent = () => S().profile?.role === 'student';

/**
 * cfg = { title, sub, crumbs:[[label, href]…], description,
 *         items:[{quizId, i, text, options[], multi}],
 *         quizId?  (whole quiz → counted in site stats)
 *         hw?:{cid, aid, a}, sub?: existing hand-in,
 *         onSave?: teacher "save these questions as my quiz" }
 */
export function play(cfg) {
  const hw = cfg.hw && isStudent() ? cfg.hw : null;
  S().play = { cfg, hw, keys: null, mode: hw ? 'test' : (localStorage.getItem('rhq-qmode') || 'test'), checked: {} };
  if (hw && cfg.sub) return showResult(answersArr(cfg.sub.answers, cfg.items.length), true);
  draw();
}
const answersArr = (m, n) => (Array.isArray(m) ? m : Array.from({ length: n }, (_, i) => m?.[String(i)] || []));
async function keys() {
  const s = st();
  if (!s.keys) s.keys = await DB.getKeys(s.cfg.items.map(x => x.quizId));
  return s.keys;
}
const keyOf = (k, it) => k[it.quizId]?.answers?.[String(it.i)] || [];
const whyOf = (k, it) => k[it.quizId]?.why?.[String(it.i)] || '';

function headHTML() {
  const { cfg, hw } = st();
  return `${X.crumbs([['Home', '#/'], ...(cfg.crumbs || []), [cfg.title]])}
  <div class="quiz-head"><h1>${esc(cfg.title)}</h1>
    <p class="muted">${esc(cfg.sub || '')}${cfg.sub ? ' · ' : ''}${X.plural(cfg.items.length, 'question')}${hw ? ` · Homework: ${dueText(hw.a.dueAt)}` : ''}</p>
    ${cfg.description ? `<p>${esc(cfg.description)}</p>` : ''}</div>`;
}

function draw() {
  const { cfg, hw, mode } = st();
  const practice = mode === 'practice';
  X.view.innerHTML = `${headHTML()}
  ${hw ? `<div class="note warn">This is homework — you can only hand it in <b>once</b>.</div>`
    : `<div class="mode-row"><div class="seg-tabs small-tabs">
        <a href="javascript:void 0" class="${practice ? '' : 'on'}" data-qp-mode="test">📝 Test mode</a>
        <a href="javascript:void 0" class="${practice ? 'on' : ''}" data-qp-mode="practice">🎯 Practice mode</a></div>
        <span class="muted small">${practice ? 'Check each answer as you go and see why.' : 'Answer everything, then check your score.'}</span>
        ${cfg.onSave ? `<button class="btn ghost sm" data-qp-save>💾 Save as my quiz</button>` : ''}</div>`}
  <form data-qp-form class="quiz-form">
    ${cfg.items.map((q, i) => `<fieldset class="qq card" data-qq="${i}">
      <legend><span class="qnum">${i + 1}</span><span>${esc(q.text)}</span></legend>
      ${q.multi ? '<p class="muted small">Select all that apply</p>' : ''}
      <div class="opts">${q.options.map((o, j) => `<label class="opt" data-opt="${j}"><input type="${q.multi ? 'checkbox' : 'radio'}" name="q${i}" value="${j}"><span class="opt-letter">${L(j)}</span><span>${esc(o)}</span></label>`).join('')}</div>
      ${practice ? `<div class="qq-foot"><button type="button" class="btn sm" data-qp-check="${i}" disabled>Check</button><div class="qq-fb" id="fb-${i}"></div></div>` : ''}
    </fieldset>`).join('')}
    <div class="quiz-submit"><span class="muted small" id="q-progress"></span>
      ${practice ? `<button type="button" class="btn" data-qp-finish disabled>Finish</button>` : `<button class="btn">${hw ? 'Hand in' : 'Check answers'}</button>`}</div>
  </form>`;
  progress();
}
function picked(form, i) { return [...form.querySelectorAll(`[name="q${i}"]:checked`)].map(x => +x.value); }
function progress() {
  const s = st(), form = X.$('[data-qp-form]');
  if (!form) return;
  const n = s.cfg.items.length;
  if (s.mode === 'practice') {
    const done = Object.keys(s.checked).length, right = Object.values(s.checked).filter(x => x.correct).length;
    X.$('#q-progress').textContent = `${done} of ${n} checked · ${right} correct`;
    X.$('[data-qp-finish]').disabled = !done;
  } else {
    const done = s.cfg.items.filter((_, i) => picked(form, i).length).length;
    X.$('#q-progress').textContent = `${done} of ${n} answered`;
  }
}

async function check(i) {
  const s = st(), form = X.$('[data-qp-form]'), it = s.cfg.items[i];
  const ans = picked(form, i);
  if (!ans.length) return;
  const k = await keys(), key = keyOf(k, it), ok = sameSet(ans, key);
  s.checked[i] = { answers: ans, correct: ok };
  const fs = form.querySelector(`[data-qq="${i}"]`);
  fs.classList.add('checked', ok ? 'right' : 'wrong');
  fs.querySelectorAll('input').forEach(x => { x.disabled = true; });
  fs.querySelectorAll('.opt').forEach(o => { const j = +o.dataset.opt; o.classList.toggle('is-correct', key.includes(j)); o.classList.toggle('is-wrong', ans.includes(j) && !key.includes(j)); });
  fs.querySelector(`[data-qp-check]`).remove();
  const why = whyOf(k, it);
  X.$('#fb-' + i).innerHTML = `<b class="${ok ? 'ok-text' : 'late'}">${ok ? '✓ Correct!' : `✗ Not quite — the answer is ${key.map(L).join(' & ')}`}</b>${why ? `<div class="why">💡 ${esc(why)}</div>` : ''}`;
  progress();
  if (Object.keys(s.checked).length === s.cfg.items.length) setTimeout(finishPractice, 700);
}
async function finishPractice() {
  const s = st();
  // finishing early: only the questions you checked count
  const idx = s.cfg.items.map((_, i) => i).filter(i => s.checked[i]);
  if (idx.length < s.cfg.items.length) s.cfg = { ...s.cfg, items: idx.map(i => s.cfg.items[i]), quizId: null };
  await finish(idx.map(i => s.checked[i].answers));
}

async function finish(answers) {
  const s = st(), { cfg, hw } = s;
  const k = await keys();
  const results = cfg.items.map((it, i) => ({ quizId: it.quizId, i: it.i, correct: sameSet(answers[i], keyOf(k, it)) }));
  const score = results.filter(r => r.correct).length, total = results.length;
  const locked = hw && hw.a.lockMarkSchemes && hw.a.dueAt > Date.now();
  if (hw) {
    await DB.submit(hw.cid, hw.aid, { uid: S().profile.uid, name: S().profile.name, type: 'quiz', answers: Object.fromEntries(answers.map((x, i) => [String(i), x])), score, total });
    S().subs[hw.cid + '/' + hw.aid] = { score, total };
  }
  // only the questions actually answered count (practice mode can finish early)
  recordResults(results, { mistakes: !locked });
  if (cfg.quizId) DB.bump('quizzes', cfg.quizId);
  s.last = { answers, score, total };
  showResult(answers, false);
}

async function showResult(answers, fromSaved) {
  const s = st(), { cfg, hw } = s;
  const locked = hw && hw.a.lockMarkSchemes && hw.a.dueAt > Date.now();
  const k = locked ? {} : await keys();
  let score = s.last?.score, total = s.last?.total ?? cfg.items.length;
  if (fromSaved) { score = cfg.sub.score; total = cfg.sub.total; }
  const p = pct(score, total);
  const wrongIdx = locked ? [] : cfg.items.map((it, i) => (sameSet(answers[i], keyOf(k, it)) ? -1 : i)).filter(i => i >= 0);
  s.wrong = wrongIdx;
  X.view.innerHTML = `${headHTML()}
  <div class="score card"><div class="score-ring" style="--p:${p}"><b>${p}%</b></div><div><h2>${score} / ${total} correct</h2>
    <p class="muted">${p >= 80 ? 'Excellent work! 🎉' : p >= 50 ? 'Good effort — check the ones you missed.' : 'Keep practising — review the answers below.'}</p>
    ${hw ? '<p class="muted small">Handed in ✓ — your teacher can see your score.</p>'
      : `<div class="path-actions"><button class="btn ghost sm" data-qp-again>Try again</button>${wrongIdx.length && wrongIdx.length < cfg.items.length ? `<button class="btn sm" data-qp-wrong>Retry the ${wrongIdx.length} I got wrong</button>` : ''}</div>`}</div></div>
  ${locked ? `<div class="note">🔒 Your teacher has locked the answers until ${fmtDate(hw.a.dueAt)}. Come back after then to see what you got right.</div>`
    : cfg.items.map((it, i) => {
      const key = keyOf(k, it), ok = sameSet(answers[i], key), why = whyOf(k, it);
      return `<div class="qq card review ${ok ? 'right' : 'wrong'}"><div class="legend"><span class="qnum">${i + 1}</span><span>${esc(it.text)}</span><span class="verdict">${ok ? '✓' : '✗'}</span></div>
        <div class="opts">${it.options.map((o, j) => {
          const pk = answers[i].includes(j), c = key.includes(j);
          return `<div class="opt ${c ? 'is-correct' : ''} ${pk && !c ? 'is-wrong' : ''}"><span class="opt-letter">${L(j)}</span><span>${esc(o)}</span>${pk ? '<em>your answer</em>' : ''}</div>`;
        }).join('')}</div>${why ? `<div class="why">💡 ${esc(why)}</div>` : ''}</div>`;
    }).join('')}`;
  window.scrollTo(0, 0);
}

export function bindPlayEvents() {
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-qp-mode],[data-qp-check],[data-qp-finish],[data-qp-again],[data-qp-wrong],[data-qp-save]');
    if (!t || !st()) return;
    e.preventDefault();
    const s = st();
    try {
      if (t.dataset.qpMode) { s.mode = t.dataset.qpMode; s.checked = {}; localStorage.setItem('rhq-qmode', s.mode); draw(); }
      if (t.dataset.qpCheck) await check(+t.dataset.qpCheck);
      if ('qpFinish' in t.dataset) await finishPractice();
      if ('qpAgain' in t.dataset) { s.checked = {}; draw(); window.scrollTo(0, 0); }
      if ('qpWrong' in t.dataset) play({ ...s.cfg, title: s.cfg.title.replace(/^(Retry: )?/, 'Retry: '), items: s.wrong.map(i => s.cfg.items[i]), quizId: null });
      if ('qpSave' in t.dataset) s.cfg.onSave(s.cfg.items);
    } catch (err) { console.error(err); X.toast(DB.authMessage(err), 'err'); }
  });
  document.addEventListener('change', e => {
    const s = st(), fs = e.target.closest('[data-qp-form] .qq');
    if (!s || !fs) return;
    fs.classList.toggle('answered', !!fs.querySelector('input:checked'));
    const btn = fs.querySelector('[data-qp-check]');
    if (btn) btn.disabled = !fs.querySelector('input:checked');
    // practice mode: single-answer questions check straight away
    if (s.mode === 'practice' && e.target.type === 'radio') check(+fs.dataset.qq);
    progress();
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-qp-form]');
    if (!f) return;
    e.preventDefault();
    const s = st(), n = s.cfg.items.length;
    const answers = s.cfg.items.map((_, i) => picked(f, i));
    const blank = answers.filter(x => !x.length).length;
    if (blank && !confirm(`${X.plural(blank, 'question')} not answered. ${s.hw ? 'Hand in anyway?' : 'Check answers anyway?'}`)) return;
    const btn = f.querySelector('.quiz-submit .btn'); btn.disabled = true; btn.textContent = 'Marking…';
    try { await finish(answers); } catch (err) { console.error(err); X.toast(DB.authMessage(err), 'err'); btn.disabled = false; btn.textContent = 'Try again'; }
    void n;
  });
}
