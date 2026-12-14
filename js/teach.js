// Teacher tools: class progress over time, CSV export, copy homework, re-teach follow-ups, own quizzes.
import * as DB from './db.js';
import { X, S, esc, pct, sameSet, strength, fmtDay, courseName, topicLabel, initials, download, toCSV, slugish, toLocalInput, nextWeek9am } from './ui.js';

const answersArr = (m, n) => (Array.isArray(m) ? m : Array.from({ length: n }, (_, i) => m?.[String(i)] || []));
const qTopic = (quiz, q) => q.topic || quiz.topic || '';

/** Everything needed for the progress tab / CSV: assignments in date order with their submissions (+ quiz & key). */
async function loadClassData(cls, assignments) {
  const list = assignments.slice().sort((a, b) => a.dueAt - b.dueAt);
  await Promise.all(list.map(async a => {
    a.subs = await DB.listSubmissions(cls.id, a.id).catch(() => []);
    if (a.type === 'quiz') {
      a.quiz = S().quizzes.find(q => q.id === a.quizId) || S().myQuizzes?.find(q => q.id === a.quizId) || await DB.getQuiz(a.quizId).catch(() => null);
      a.key = a.quiz ? DB.keyToArray(await DB.getQuizKey(a.quizId).catch(() => null), a.quiz.questions.length) : null;
    }
  }));
  return list;
}
const cellFor = (a, uid) => {
  const s = a.subs.find(x => x.uid === uid);
  if (s) return a.type === 'quiz' ? { kind: 'score', v: pct(s.score, s.total), s } : { kind: 'done', s };
  return a.dueAt < Date.now() ? { kind: 'missing' } : { kind: 'open' };
};

export async function classProgressTab(body, cls, assignments) {
  body.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  const list = await loadClassData(cls, assignments);
  const roster = Object.entries(cls.roster || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
  S().classData = { cls, list, roster };
  if (!list.length) { body.innerHTML = `<div class="empty"><p>Set some homework first — results build up here over time.</p></div>`; return; }
  const quizzes = list.filter(a => a.type === 'quiz' && a.quiz);

  // per-topic strength from every quiz answer (+ topic homework completion)
  const topics = {};
  const T = (subject, t) => (topics[subject + '|' + t] ||= { subject, t, right: 0, total: 0, done: 0, set: 0, per: {} });
  quizzes.forEach(a => a.subs.forEach(s => {
    const ans = answersArr(s.answers, a.quiz.questions.length);
    a.quiz.questions.forEach((q, i) => {
      const x = T(a.course.subject, qTopic(a.quiz, q)), ok = sameSet(ans[i], a.key[i]);
      x.total++; if (ok) x.right++;
      const p = (x.per[s.uid] ||= { r: 0, n: 0 }); p.n++; if (ok) p.r++;
    });
  }));
  list.filter(a => a.type === 'topic').forEach(a => { const x = T(a.course.subject, a.topic); x.set += roster.length; x.done += a.subs.length; });
  const topicRows = Object.values(topics).map(x => ({ ...x, p: x.total ? pct(x.right, x.total) : null })).sort((a, b) => (a.p ?? 101) - (b.p ?? 101));

  // per student
  const students = roster.map(([uid, r]) => {
    const scores = quizzes.map(a => cellFor(a, uid)).filter(c => c.kind === 'score').map(c => c.v);
    const due = list.filter(a => a.dueAt < Date.now());
    const handed = due.filter(a => a.subs.some(s => s.uid === uid)).length;
    const weak = Object.values(topics).filter(x => x.per[uid]?.n >= 2).map(x => ({ x, p: pct(x.per[uid].r, x.per[uid].n) })).sort((a, b) => a.p - b.p)[0];
    return { uid, name: r.name, avg: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null, handed, due: due.length, weak: weak && weak.p < 75 ? weak : null };
  });
  const classAvg = a => { const v = a.subs.map(s => pct(s.score, s.total)); return v.length ? Math.round(v.reduce((x, y) => x + y, 0) / v.length) : null; };
  const allScores = students.map(s => s.avg).filter(v => v != null);
  const dueAll = list.filter(a => a.dueAt < Date.now());
  const handIn = dueAll.length && roster.length ? pct(dueAll.reduce((n, a) => n + a.subs.length, 0), dueAll.length * roster.length) : null;
  const cls_ = v => (v == null ? '' : strength(v)[1]);

  body.innerHTML = `
  <div class="stat-tiles">
    <div class="tile"><span>Homework set</span><b>${list.length}</b></div>
    <div class="tile"><span>Quiz average</span><b>${allScores.length ? Math.round(allScores.reduce((a, b) => a + b, 0) / allScores.length) + '%' : '–'}</b></div>
    <div class="tile"><span>Hand-in rate</span><b>${handIn == null ? '–' : handIn + '%'}</b><small>of homework already due</small></div>
    <div class="tile"><span>Students</span><b>${roster.length}</b></div>
  </div>

  ${quizzes.length ? `<div class="card sec"><div class="sec-h"><h3>Quiz scores over time</h3><span class="muted small">class average per quiz</span></div>
    <div class="trend">${quizzes.map(a => { const v = classAvg(a); return `<a class="trend-col" href="#/class/${cls.id}/a/${a.id}" title="${esc(a.title)} · ${v ?? '–'}%"><span class="tv">${v ?? '–'}${v != null ? '%' : ''}</span><div class="tb"><i class="${cls_(v)}" style="height:${v ?? 0}%"></i></div><span class="tl">${fmtDay(a.dueAt)}</span></a>`; }).join('')}</div></div>` : ''}

  <div class="card sec"><div class="sec-h"><h3>Topics</h3><span class="muted small">weakest first · from every quiz answer</span></div>
    ${topicRows.length ? `<div class="topic-rows">${topicRows.map(x => { const [lab, c] = x.p == null ? ['No quiz yet', ''] : strength(x.p); return `<div class="topic-row">
      <b>${esc(topicLabel(x.subject, x.t))}</b>
      <div class="bar"><i class="${c}" style="width:${x.p ?? 0}%"></i></div>
      <span class="tp">${x.p == null ? '–' : x.p + '%'}</span>
      <span class="diff ${c}">${lab}</span>
      <span class="muted small">${x.total ? `${x.total} answers` : ''}${x.set ? `${x.total ? ' · ' : ''}${pct(x.done, x.set)}% of topic homework done` : ''}</span></div>`; }).join('')}</div>` : '<p class="muted">No quiz answers yet.</p>'}
  </div>

  <div class="card sec"><div class="sec-h"><h3>All homework</h3><button class="btn ghost sm" data-t="csv-class">⬇ Export CSV</button></div>
    <div class="matrix-wrap"><table class="matrix prog">
      <thead><tr><th class="m-name">Student</th><th title="Average quiz score">Avg</th><th title="Homework handed in, of those already due">Done</th>${list.map(a => `<th class="m-a"><a href="#/class/${cls.id}/a/${a.id}" title="${esc(a.title)}">${a.type === 'quiz' ? '✅' : '📄'}<span>${esc(a.title.length > 14 ? a.title.slice(0, 13) + '…' : a.title)}</span><small>${fmtDay(a.dueAt)}</small></a></th>`).join('')}<th>Weakest topic</th></tr></thead>
      <tbody>${students.map(st => `<tr><td class="m-name"><span class="avatar xs">${esc(initials(st.name))}</span>${esc(st.name)}</td>
        <td class="m-score ${cls_(st.avg)}">${st.avg == null ? '–' : st.avg + '%'}</td><td class="m-score">${st.due ? `${st.handed}/${st.due}` : '–'}</td>
        ${list.map(a => { const c = cellFor(a, st.uid); return c.kind === 'score' ? `<td class="m-c sc ${cls_(c.v)}">${c.v}</td>` : c.kind === 'done' ? '<td class="m-c ok">✓</td>' : c.kind === 'missing' ? '<td class="m-c bad" title="Missing">✗</td>' : '<td class="m-c skip">·</td>'; }).join('')}
        <td class="m-weak">${st.weak ? `${esc(topicLabel(st.weak.x.subject, st.weak.x.t))} <span class="muted">${st.weak.p}%</span>` : '<span class="muted">–</span>'}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td class="m-name">Class</td><td></td><td></td>${list.map(a => { const v = a.type === 'quiz' ? classAvg(a) : null; return `<td class="m-pct ${cls_(v)}">${a.type === 'quiz' ? (v ?? '–') : `${a.subs.length}/${roster.length}`}</td>`; }).join('')}<td></td></tr></tfoot>
    </table></div>
    <p class="muted small">Numbers are quiz scores (%). ✓ done · ✗ missing (past due) · · not due yet.</p>
  </div>`;
}

function classCSV() {
  const { cls, list, roster } = S().classData;
  const rows = [['Student', 'Email', ...list.map(a => `${a.title} (${new Date(a.dueAt).toLocaleDateString()})`), 'Average quiz %', 'Handed in']];
  roster.forEach(([uid, r]) => {
    const cells = list.map(a => { const c = cellFor(a, uid); return c.kind === 'score' ? c.v + '%' : c.kind === 'done' ? 'Done' : c.kind === 'missing' ? 'Missing' : ''; });
    const sc = list.map(a => cellFor(a, uid)).filter(c => c.kind === 'score').map(c => c.v);
    rows.push([r.name, r.email, ...cells, sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : '', list.filter(a => a.subs.some(s => s.uid === uid)).length]);
  });
  download(`${slugish(cls.name)}-results.csv`, toCSV(rows), 'text/csv');
}
/** One assignment: every student, hand-in time, score and each question right/wrong. */
export function assignmentCSV(a, cls, quiz, key, subs) {
  const roster = Object.entries(cls.roster || {}).sort((x, y) => x[1].name.localeCompare(y[1].name));
  const n = quiz?.questions.length || 0;
  const rows = [['Student', 'Email', 'Handed in', 'Late', ...(quiz ? ['Score', 'Out of', '%', ...quiz.questions.map((_, i) => `Q${i + 1}`)] : [])]];
  roster.forEach(([uid, r]) => {
    const s = subs.find(x => x.uid === uid);
    const base = [r.name, r.email, s ? new Date(s.submittedAt).toLocaleString() : 'No', s && s.submittedAt > a.dueAt ? 'Yes' : ''];
    if (!quiz) return rows.push(base);
    const ans = s ? answersArr(s.answers, n) : [];
    rows.push([...base, s?.score ?? '', s?.total ?? '', s ? pct(s.score, s.total) : '', ...quiz.questions.map((_, i) => (!s ? '' : !ans[i]?.length ? 'Skipped' : sameSet(ans[i], key[i]) ? 'Correct' : 'Wrong ' + ans[i].map(j => String.fromCharCode(65 + j)).join('')))]);
  });
  download(`${slugish(cls.name)}-${slugish(a.title)}.csv`, toCSV(rows), 'text/csv');
}

// ── copy homework ────────────────────────────────────────────
export function copyForm(a, cls) {
  const host = X.$('#hw-extra');
  host.innerHTML = `<form data-t-form="copy" class="card sec hw-form">
    <div class="sec-h"><h3>Copy this homework</h3><button type="button" class="icon-btn" data-t="close-extra">✕</button></div>
    <p class="muted small">Set the same homework for another class (or this class again, e.g. next year) with a new due date.</p>
    <div class="row3">
      <label class="field"><span>Class</span><select name="cid">${S().classes.map(c => `<option value="${c.id}" ${c.id === cls.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Due</span><input type="datetime-local" name="due" required value="${toLocalInput(nextWeek9am())}"></label>
      <label class="check"><input type="checkbox" name="lock" ${a.lockMarkSchemes ? 'checked' : ''}> Lock ${a.type === 'quiz' ? 'answers' : 'mark schemes'} until due</label>
    </div>
    <div class="dialog-f"><button type="button" class="btn ghost" data-t="close-extra">Cancel</button><button class="btn">Copy homework</button></div></form>`;
  S().copySrc = a;
}
async function doCopy(fd) {
  const src = S().copySrc, target = S().classes.find(c => c.id === fd.cid);
  const dueAt = new Date(fd.due).getTime();
  if (!(dueAt > Date.now())) throw new Error('Pick a due date in the future.');
  const { id, subs, quiz, key, createdAt, ...rest } = src; void id; void subs; void quiz; void key; void createdAt;
  if (!target.courses.some(c => c.board === src.course.board && c.subject === src.course.subject && c.level === src.course.level)) {
    await DB.updateClass(target.id, { courses: [...target.courses, src.course] });
    target.courses.push(src.course);
  }
  const aid = await DB.createAssignment(target.id, { ...rest, dueAt, lockMarkSchemes: !!fd.lock, setBy: S().profile.uid });
  X.toast(`Copied to ${target.name} ✓`);
  location.hash = `#/class/${target.id}/a/${aid}`;
}

// ── re-teach: follow-up quiz from the hardest questions ──────
export function reteachForm() {
  const qs = S().qstats, host = X.$('#hw-extra');
  const stats = qs.perQ; // [{i, pct}]
  const pre = new Set(stats.filter(x => x.pct < 60).map(x => x.i));
  if (!pre.size) stats.slice().sort((a, b) => a.pct - b.pct).slice(0, Math.min(3, stats.length)).forEach(x => pre.add(x.i));
  host.innerHTML = `<form data-t-form="reteach" class="card sec hw-form">
    <div class="sec-h"><h3>🔁 Set a follow-up quiz</h3><button type="button" class="icon-btn" data-t="close-extra">✕</button></div>
    <p class="muted small">Makes a new quiz (saved under <b>My quizzes</b>) from the questions you tick — the ones the class found hardest are already ticked — and sets it as homework.</p>
    <div class="rt-list">${qs.quiz.questions.map((q, i) => { const p = stats.find(x => x.i === i)?.pct ?? 0; return `<label class="check rt"><input type="checkbox" name="q" value="${i}" ${pre.has(i) ? 'checked' : ''}><span class="qnum">${i + 1}</span><span class="grow">${esc(q.text)}</span><span class="diff ${strength(p)[1]}">${p}%</span></label>`; }).join('')}</div>
    <div class="row3">
      <label class="field wide2"><span>Title</span><input name="title" value="Follow-up: ${esc(qs.quiz.title)}" maxlength="120"></label>
      <label class="field"><span>Due</span><input type="datetime-local" name="due" required value="${toLocalInput(nextWeek9am())}"></label>
    </div>
    <label class="check"><input type="checkbox" name="shuffle" checked> Shuffle the answer options</label>
    <label class="check"><input type="checkbox" name="lock" checked> Lock answers until due</label>
    <div class="dialog-f"><button type="button" class="btn ghost" data-t="close-extra">Cancel</button><button class="btn">Create quiz & set homework</button></div></form>`;
  host.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function doReteach(form) {
  const qs = S().qstats, a = qs.a, cls = qs.cls;
  const chosen = [...form.querySelectorAll('[name=q]:checked')].map(x => +x.value);
  if (!chosen.length) throw new Error('Tick at least one question.');
  const fd = Object.fromEntries(new FormData(form));
  const dueAt = new Date(fd.due).getTime();
  if (!(dueAt > Date.now())) throw new Error('Pick a due date in the future.');
  const why = qs.keyDoc?.why || {};
  const questions = chosen.map(i => {
    const q = qs.quiz.questions[i];
    let opts = q.options.map((t, j) => ({ text: t, correct: qs.key[i].includes(j) }));
    if (fd.shuffle) opts = opts.map(o => [Math.random(), o]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
    return { text: q.text, options: opts, why: why[String(i)] || '', topic: q.topic || qs.quiz.topic || '' };
  });
  const quiz = { title: fd.title.trim() || 'Follow-up quiz', description: `Follow-up to “${qs.quiz.title}”`, board: qs.quiz.board, subject: qs.quiz.subject, level: qs.quiz.level, topic: qs.quiz.topic,
    published: true, ownerId: S().profile.uid, ownerName: S().profile.name, questions };
  const qid = await DB.saveQuiz(null, quiz);
  const aid = await DB.createAssignment(cls.id, { type: 'quiz', quizId: qid, title: quiz.title, course: a.course, dueAt, lockMarkSchemes: !!fd.lock, notes: '', setBy: S().profile.uid });
  await refreshMine();
  X.toast('Follow-up quiz set ✓');
  location.hash = `#/class/${cls.id}/a/${aid}`;
}

// ── teacher's own quizzes ────────────────────────────────────
export async function refreshMine() {
  const s = S();
  if (s.profile?.role !== 'teacher') return;
  const all = await DB.listQuizzes().catch(() => []);
  s.myQuizzes = all.filter(q => q.ownerId === s.profile.uid).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export function myQuizzesHTML() {
  const mine = S().myQuizzes || [];
  return `<section class="card sec my-quizzes"><div class="sec-h"><h3>My quizzes <span class="muted small">— only you and your classes see these</span></h3><a class="btn sm" href="#/myquiz/new">+ New quiz</a></div>
    ${mine.length ? `<div class="table">${mine.map(z => `<div class="trow">
      <span class="subj-ic sm" style="--h:${X.Sub(z.subject)?.hue ?? 250}">${esc(X.Sub(z.subject)?.icon || '✅')}</span>
      <div class="grow"><b>${esc(z.title)}</b><div class="muted small">${esc([X.B(z.board)?.name, X.Sub(z.subject)?.name, z.level].filter(Boolean).join(' · ') || 'No subject')} · ${X.plural(z.count, 'question')}</div></div>
      <a class="btn ghost xs" href="#/quiz/${z.id}">Preview</a><a class="btn ghost xs" href="#/myquiz/${z.id}">Edit</a>
      <button class="btn danger xs" data-t="del-myquiz" data-id="${z.id}">Delete</button></div>`).join('')}</div>`
      : '<p class="muted small">Write your own questions, import them from text, or pick random questions from the bank and save them.</p>'}</section>`;
}

export function bindTeachEvents() {
  document.addEventListener('click', async e => {
    const t = e.target.closest('[data-t]');
    if (!t) return;
    const a = t.dataset.t;
    try {
      if (a === 'csv-class') classCSV();
      if (a === 'close-extra') X.$('#hw-extra').innerHTML = '';
      if (a === 'del-myquiz' && confirm('Delete this quiz? Homework that uses it will show it as removed.')) { await DB.deleteQuiz(t.dataset.id); await refreshMine(); X.toast('Quiz deleted'); X.route(); }
    } catch (err) { console.error(err); X.toast(DB.authMessage(err), 'err'); }
  });
  document.addEventListener('submit', async e => {
    const f = e.target.closest('[data-t-form]');
    if (!f) return;
    e.preventDefault();
    const btn = f.querySelector('button:not([type=button])'); btn.disabled = true;
    try {
      if (f.dataset.tForm === 'copy') await doCopy(Object.fromEntries(new FormData(f)));
      if (f.dataset.tForm === 'reteach') await doReteach(f);
    } catch (err) { console.error(err); X.toast(DB.authMessage(err), 'err'); } finally { btn.disabled = false; }
  });
}
export { courseName };
