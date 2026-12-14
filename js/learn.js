// Accounts, classes, homework, mark-scheme locks and quizzes.
// app.js hands over shared helpers through initLearn(ctx) so this file has no circular imports.
import * as DB from './db.js';
import { parseQuizText, TEMPLATE, quizToText, parseBulk, BULK_TEMPLATE } from './quizparse.js';
import * as QP from './quizplay.js';
import * as P from './progress.js';
import * as T from './teach.js';
import * as M from './maths.js';
import { setCtx, sameSet, shuffle } from './ui.js';

let X; // { S, $, $$, esc, plural, toast, view, modal, closeModal, route, B, Sub, Top, typeOf, subjectsForBoard, rowsHTML, crumbs, emptyHTML, LEVELS, titleCase, debounce }
const S = () => X.S;
const DAY = 864e5;

export function initLearn(ctx) {
  X = ctx; setCtx(ctx); bindEvents();
  QP.bindPlayEvents(); P.bindProgressEvents(playMix); T.bindTeachEvents();
  M.initMathKeyboard(); M.watchMath(ctx.view, ctx.modal);
}
export { progressPage, mistakesPage, dueBanner, trackHTML, subjectProgressHTML } from './progress.js';

// ── account lifecycle ────────────────────────────────────────
let seq = 0;
export async function startAccounts(onChange) {
  await DB.initFirebase();
  DB.onUser(user => refresh(user).then(onChange));
}
async function refresh(user = DB.currentUser()) {
  const my = ++seq;
  const st = { acct: user || null, profile: null, isOwner: false, classes: [], homework: [], locks: [], quizzes: [], subs: {} };
  if (user) {
    const [profile, owner] = await Promise.all([DB.getProfile(user.uid).catch(e => (console.error(e), null)), DB.isAdmin(user.uid)]);
    st.profile = profile; st.isOwner = owner;
  }
  if (my !== seq) return; // a newer refresh won
  Object.assign(S(), st, { acctReady: true });
  if (st.profile) await loadMyData();
}
export async function loadMyData() {
  const s = S(), p = s.profile;
  try {
    const [classes, quizzes] = await Promise.all([
      p.role === 'teacher' ? DB.teacherClasses(p.uid) : DB.studentClasses(p.uid),
      DB.listQuizzes().catch(() => []),
    ]);
    s.classes = classes.sort((a, b) => a.name.localeCompare(b.name));
    s.quizzes = quizzes.filter(q => !q.ownerId && (q.published || s.isOwner)).sort((a, b) => a.title.localeCompare(b.title));
    s.myQuizzes = quizzes.filter(q => q.ownerId && q.ownerId === p.uid).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const prog = P.loadProgress();
    if (p.role === 'student') {
      const lists = await Promise.all(s.classes.map(c => DB.listAssignments(c.id).then(as => as.map(a => ({ ...a, classId: c.id, className: c.name })))));
      s.homework = lists.flat().sort((a, b) => a.dueAt - b.dueAt);
      s.locks = s.homework.filter(a => a.lockMarkSchemes && a.dueAt > Date.now());
      // hand-in status of upcoming homework (for the due-soon banner)
      await Promise.all(s.homework.filter(a => a.dueAt > Date.now()).map(async a => {
        const k = a.classId + '/' + a.id;
        if (!(k in s.subs)) s.subs[k] = await DB.getSubmission(a.classId, a.id, p.uid).catch(() => null);
      }));
    }
    await prog;
  } catch (e) { console.error(e); X.toast('Couldn\'t load your classes: ' + DB.authMessage(e), 'err'); }
}

const isTeacher = () => S().profile?.role === 'teacher';
const isStudent = () => S().profile?.role === 'student';

// ── mark-scheme locks ────────────────────────────────────────
const courseMatch = (p, c) => p.board === c.board && p.subject === c.subject && (!c.level || p.level === c.level);
const topicMatch = (p, t) => (t === '_all' ? true : t === '_full' ? !p.topic : p.topic === t);
/** The lock that hides this paper's mark scheme for the signed-in student, if any. */
export function lockFor(p) {
  if (!isStudent() || p.type !== 'ms') return null;
  const now = Date.now();
  return S().locks.find(a => a.type === 'topic' && a.dueAt > now && courseMatch(p, a.course) && topicMatch(p, a.topic)) || null;
}

// ── formatting ───────────────────────────────────────────────
const fmtDate = ms => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
function dueText(ms) {
  const diff = ms - Date.now();
  if (diff < 0) return `Was due ${fmtDate(ms)}`;
  if (diff < 36e5) return `Due in ${Math.max(1, Math.round(diff / 6e4))} min`;
  if (diff < DAY) return `Due in ${Math.round(diff / 36e5)} h`;
  if (diff < 7 * DAY) return `Due ${new Date(ms).toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `Due ${fmtDate(ms)}`;
}
const courseName = c => [X.B(c.board)?.name || c.board, X.Sub(c.subject)?.name || c.subject, c.level].filter(Boolean).join(' · ');
const topicName = (c, t) => (t === '_full' ? 'Full past papers' : t === '_all' ? 'All papers' : X.Top(c.subject, t)?.name || X.titleCase(t || ''));
const initials = n => (n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
const esc = s => X.esc(s);

// ── header ───────────────────────────────────────────────────
export function renderAccountSlot() {
  const s = S(), slot = X.$('#acct-slot');
  if (!slot) return;
  document.body.classList.toggle('signed-out', !s.acct);
  slot.innerHTML = s.acct && s.profile
    ? `<a class="acct-chip" href="#/account" title="Your account"><span class="avatar">${esc(initials(s.profile.name))}</span><span class="acct-name">${esc(s.profile.name.split(' ')[0])}</span></a>`
    : s.acct ? '' : `<a class="btn sm" href="#/login">Log in</a>`;
}

// ── sign in / sign up ────────────────────────────────────────
const G_ICON = `<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;
const roleCards = (sel = '') => `<div class="role-pick">
  <label class="role-card"><input type="radio" name="role" value="student" ${sel === 'student' ? 'checked' : ''} required><span class="role-ic">🎓</span><b>I'm a student</b><small>Join classes, do homework and quizzes</small></label>
  <label class="role-card"><input type="radio" name="role" value="teacher" ${sel === 'teacher' ? 'checked' : ''}><span class="role-ic">🧑‍🏫</span><b>I'm a teacher</b><small>Create classes and set homework</small></label>
</div>`;

export function authPage(mode = 'signin') {
  const up = mode === 'signup';
  X.view.innerHTML = `
  <div class="auth-split">
    <section class="auth-pitch">
      <h1>Revise smarter with <span class="grad">ReviseHQ</span></h1>
      <ul class="pitch-list">
        <li><span>📄</span><div><b>Every past paper, sorted</b><p>Question papers and mark schemes by exam board, subject and topic.</p></div></li>
        <li><span>✅</span><div><b>Interactive quizzes</b><p>Multiple-choice practice that marks itself instantly.</p></div></li>
        <li><span>🏫</span><div><b>Classes & homework</b><p>Join your teacher's class and see what's due.</p></div></li>
      </ul>
    </section>
    <section class="auth-card card">
      <div class="seg-tabs"><a href="#/login" class="${up ? '' : 'on'}">Log in</a><a href="#/signup" class="${up ? 'on' : ''}">Create account</a></div>
      <button class="btn ghost full g-btn" data-l="google">${G_ICON} Continue with Google</button>
      <div class="or"><span>or with email</span></div>
      <form data-form="l-${up ? 'signup' : 'signin'}" class="stack">
        ${up ? `<label class="field"><span>Your name</span><input name="name" required autocomplete="name" placeholder="First and last name"></label>` : ''}
        <label class="field"><span>Email</span><input name="email" type="email" required autocomplete="email"></label>
        <label class="field"><span>Password</span><input name="password" type="password" required minlength="6" autocomplete="${up ? 'new-password' : 'current-password'}"></label>
        ${up ? roleCards() : `<button type="button" class="link small left" data-l="forgot">Forgot password?</button>`}
        <button class="btn full">${up ? 'Create account' : 'Log in'}</button>
        <p class="form-err" id="l-err"></p>
      </form>
    </section>
  </div>`;
}

export function welcomePage() {
  const u = S().acct;
  X.view.innerHTML = `
  <div class="auth-card card narrow">
    <div class="auth-ic">👋</div>
    <h1>Welcome to ReviseHQ</h1>
    <p class="muted small">Just one more step — tell us who you are. You can't change this later.</p>
    <form data-form="l-welcome" class="stack">
      <label class="field"><span>Your name</span><input name="name" required value="${esc(u?.displayName || '')}"></label>
      ${roleCards()}
      <button class="btn full">Continue</button>
      <p class="form-err" id="l-err"></p>
      <button type="button" class="link small" data-l="signout">Use a different account</button>
    </form>
  </div>`;
}

export function accountPage() {
  const p = S().profile;
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Account']])}
  <div class="card sec narrow-card">
    <div class="acct-head"><span class="avatar lg">${esc(initials(p.name))}</span>
      <div><h1>${esc(p.name)}</h1><p class="muted">${esc(p.email)}</p><span class="badge ${p.role === 'teacher' ? 'ok' : 'new'}">${p.role === 'teacher' ? 'Teacher' : 'Student'}</span>${S().isOwner ? ' <span class="badge ok">Site owner</span>' : ''}</div></div>
    <div class="path-actions">
      <a class="btn ghost sm" href="#/classes">${p.role === 'teacher' ? 'My classes' : 'My classes & homework'}</a>
      <a class="btn ghost sm" href="#/progress">📈 Progress & badges</a>
      ${DB.currentUser()?.providerData.some(x => x.providerId === 'password') ? `<button class="btn ghost sm" data-l="reset-me">Change password</button>` : ''}
      <button class="btn danger sm" data-l="signout">Log out</button>
    </div>
  </div>`;
}

// ── home strip ───────────────────────────────────────────────
export function homeStripHTML() {
  const s = S();
  if (!s.profile) return '';
  if (isTeacher()) {
    return `<section class="strip card"><div class="strip-h"><b>Your classes</b><span class="strip-r"><a class="link small" href="#/quizzes">My quizzes</a><a class="link small" href="#/classes">Manage →</a></span></div>
      <div class="strip-items">${s.classes.length ? s.classes.slice(0, 6).map(c => `<a class="strip-item" href="#/class/${c.id}"><b>${esc(c.name)}</b><span class="muted small">${X.plural(c.studentIds.length, 'student')}</span></a>`).join('') : `<a class="strip-item" href="#/classes"><b>+ Create your first class</b><span class="muted small">Then share its code with students</span></a>`}</div></section>`;
  }
  const due = s.homework.filter(a => a.dueAt > Date.now()).slice(0, 4);
  const nMist = Object.keys(s.progress?.mistakes || {}).length;
  return `<section class="strip card"><div class="strip-h"><b>Homework due</b><span class="strip-r">${P.streakChipHTML()}${nMist ? `<a class="streak-chip" href="#/mistakes">🔁 ${nMist} to retry</a>` : ''}<a class="link small" href="#/classes">All homework →</a></span></div>
    <div class="strip-items">${due.length ? due.map(a => `<a class="strip-item" href="#/class/${a.classId}/a/${a.id}"><b>${esc(a.title)}</b><span class="muted small">${esc(a.className)} · ${dueText(a.dueAt)}</span></a>`).join('')
      : `<a class="strip-item" href="#/classes"><b>${s.classes.length ? 'Nothing due 🎉' : 'Join a class'}</b><span class="muted small">${s.classes.length ? 'Practise with a quiz meanwhile' : 'Ask your teacher for the class code'}</span></a>`}</div></section>`;
}

// ── classes list ─────────────────────────────────────────────
export async function classesPage() {
  const s = S();
  await loadMyData();
  if (isTeacher()) {
    X.view.innerHTML = `
    ${X.crumbs([['Home', '#/'], ['Classes']])}
    <div class="page-top"><div><h1>Your classes</h1><p class="muted">Create a class, add courses, then set homework.</p></div></div>
    <form data-form="l-newclass" class="card inline-card"><input name="name" required class="input" placeholder="New class name, e.g. Year 11 Physics – Set 2" maxlength="80"><button class="btn">Create class</button></form>
    <div class="grid classes">${s.classes.map(classCard).join('') || X.emptyHTML('No classes yet — create one above.')}</div>`;
    return;
  }
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Classes']])}
  <div class="page-top"><div><h1>Your classes</h1><p class="muted">Join with the code your teacher gives you.</p></div>
    <form data-form="l-join" class="join-form"><input name="code" required class="input code-input" placeholder="CLASS CODE" maxlength="8" autocomplete="off"><button class="btn">Join</button></form></div>
  <h2 class="sec-title">Homework</h2>
  <div id="hw-list">${homeworkListHTML(s.homework)}</div>
  <h2 class="sec-title">Classes</h2>
  <div class="grid classes">${s.classes.map(classCard).join('') || '<p class="muted">You haven\'t joined a class yet.</p>'}</div>`;
  loadSubmissionStatus(s.homework);
}
function classCard(c) {
  return `<a class="card class-card" href="#/class/${c.id}">
    <div class="card-title">${esc(c.name)}</div>
    <div class="muted small">${isTeacher() ? `Code <b class="mono">${esc(c.code)}</b> · ${X.plural(c.studentIds.length, 'student')}` : `Teacher: ${esc(c.teacherName)}`}</div>
    <div class="chips">${(c.courses || []).map(co => `<span class="chip">${esc(courseName(co))}</span>`).join('') || '<span class="muted small">No courses yet</span>'}</div>
  </a>`;
}
function homeworkListHTML(list, { showClass = true } = {}) {
  if (!list.length) return `<p class="muted">No homework set.</p>`;
  const now = Date.now();
  const up = list.filter(a => a.dueAt > now), past = list.filter(a => a.dueAt <= now).reverse();
  const item = a => `<a class="hw ${a.dueAt <= now ? 'past' : ''}" href="#/class/${a.classId}/a/${a.id}" data-hw="${a.id}">
    <span class="hw-ic">${a.type === 'quiz' ? '✅' : '📄'}</span>
    <div class="grow"><b>${esc(a.title)}</b><div class="muted small">${showClass ? esc(a.className) + ' · ' : ''}${esc(courseName(a.course))}${a.type === 'topic' ? ' · ' + esc(topicName(a.course, a.topic)) : ''}</div></div>
    ${a.lockMarkSchemes && a.dueAt > now ? '<span class="pill-lock" title="Mark schemes are locked until the due date">🔒</span>' : ''}
    <span class="hw-status" data-status="${a.id}"></span>
    <span class="hw-due ${a.dueAt - now < DAY && a.dueAt > now ? 'soon' : ''}">${dueText(a.dueAt)}</span>
  </a>`;
  return `<div class="hw-list">${up.map(item).join('')}${past.length ? `<details class="past-hw"><summary>${X.plural(past.length, 'past assignment')}</summary>${past.map(item).join('')}</details>` : ''}</div>`;
}
async function loadSubmissionStatus(list) {
  const uid = S().profile.uid;
  await Promise.all(list.map(async a => {
    const key = a.classId + '/' + a.id;
    if (!(key in S().subs)) S().subs[key] = await DB.getSubmission(a.classId, a.id, uid).catch(() => null);
    const el = X.$(`[data-status="${a.id}"]`);
    const sub = S().subs[key];
    if (el) el.innerHTML = sub ? `<span class="badge ok">${a.type === 'quiz' ? `${sub.score}/${sub.total}` : 'Done ✓'}</span>` : a.dueAt < Date.now() ? '<span class="badge err">Missing</span>' : '';
  }));
}

// ── one class ────────────────────────────────────────────────
export async function classPage(cid, tab) {
  X.view.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let cls, assignments;
  try { [cls, assignments] = await Promise.all([DB.getClass(cid), DB.listAssignments(cid)]); }
  catch (e) { return notAllowed(e); }
  if (!cls) return notAllowed();
  S().cls = cls;
  const owner = cls.teacherId === S().profile.uid;
  tab ||= 'homework';
  const tabs = owner
    ? [['homework', `Homework (${assignments.length})`], ['progress', '📈 Progress'], ['students', `Students (${cls.studentIds.length})`], ['courses', `Courses (${cls.courses.length})`], ['settings', 'Settings']]
    : [['homework', 'Homework'], ['courses', 'Courses']];
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Classes', '#/classes'], [cls.name]])}
  <div class="class-head">
    <div><h1>${esc(cls.name)}</h1><p class="muted">${owner ? X.plural(cls.studentIds.length, 'student') : 'Teacher: ' + esc(cls.teacherName)}</p></div>
    ${owner ? `<div class="code-box"><span class="muted small">Join code</span><b class="mono">${esc(cls.code)}</b><button class="btn ghost xs" data-action="copy-text" data-text="${esc(cls.code)}">Copy</button></div>` : ''}
  </div>
  <div class="tabs">${tabs.map(([id, l]) => `<a href="#/class/${cid}/${id}" class="${tab === id ? 'on' : ''}">${l}</a>`).join('')}</div>
  <div id="class-body"></div>`;
  const body = X.$('#class-body');
  const list = assignments.map(a => ({ ...a, classId: cid, className: cls.name }));

  if (tab === 'homework') {
    body.innerHTML = owner
      ? `${cls.courses.length ? `<button class="btn" data-l="new-hw">+ Set homework</button>` : `<div class="note">Add a course first (e.g. AQA Physics) in the <a class="link" href="#/class/${cid}/courses">Courses</a> tab — then you can set homework from it.</div>`}
         <div id="hw-form"></div>
         <div class="t-hw">${list.length ? list.slice().sort((a, b) => b.dueAt - a.dueAt).map(a => teacherHwRow(a, cls)).join('') : '<p class="muted">No homework set yet.</p>'}</div>`
      : homeworkListHTML(list, { showClass: false });
    if (!owner) loadSubmissionStatus(list);
    if (owner) loadSubmitCounts(cid, list);
  }
  if (tab === 'progress' && owner) T.classProgressTab(body, cls, assignments);
  if (tab === 'students' && owner) {
    const roster = Object.entries(cls.roster || {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
    body.innerHTML = `
    <div class="card sec"><h3>Add students</h3>
      <p class="muted small">Students join with the code <b class="mono">${esc(cls.code)}</b> (Classes → Join), or add them by the email they signed up with.</p>
      <form data-form="l-addstudent" class="inline"><input name="email" type="email" required class="input" placeholder="student@email.com"><button class="btn">Add student</button></form>
    </div>
    <div class="table">${roster.length ? roster.map(([uid, r]) => `<div class="trow"><span class="avatar">${esc(initials(r.name))}</span><div class="grow"><b>${esc(r.name)}</b><div class="muted small">${esc(r.email)}</div></div><button class="btn danger xs" data-l="rm-student" data-uid="${uid}">Remove</button></div>`).join('') : '<p class="muted pad">No students yet.</p>'}</div>`;
  }
  if (tab === 'courses') {
    body.innerHTML = `
    <div class="course-list">${cls.courses.map((c, i) => `<div class="course card">
      <span class="subj-ic" style="--h:${X.Sub(c.subject)?.hue ?? 250}">${esc(X.Sub(c.subject)?.icon || '📘')}</span>
      <div class="grow"><b>${esc(courseName(c))}</b><div class="muted small"><a class="link" href="#/board/${c.board}/subject/${c.subject}">Open papers →</a></div></div>
      ${owner ? `<button class="btn danger xs" data-l="rm-course" data-i="${i}">Remove</button>` : ''}</div>`).join('') || '<p class="muted">No courses yet.</p>'}</div>
    ${owner ? `<form data-form="l-addcourse" class="card sec course-form"><h3>Add a course</h3>
      <div class="row3">
        <label class="field"><span>Exam board</span><select name="board" required data-l-board><option value="">Choose…</option>${S().tax.boards.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Subject</span><select name="subject" required id="course-subj"><option value="">Pick a board first</option></select></label>
        <label class="field"><span>Level</span><select name="level"><option value="">Any</option>${X.LEVELS.map(l => `<option>${l}</option>`).join('')}</select></label>
      </div><button class="btn">Add course</button></form>` : ''}`;
  }
  if (tab === 'settings' && owner) {
    body.innerHTML = `
    <form data-form="l-renameclass" class="card sec"><h3>Class name</h3><div class="inline"><input name="name" class="input" value="${esc(cls.name)}" required maxlength="80"><button class="btn">Save</button></div></form>
    <div class="card sec"><h3>Join code</h3><p class="muted small">Make a new code if the old one has been shared too widely. Students already in the class stay in it.</p><button class="btn ghost" data-l="new-code">Make a new code</button></div>
    <div class="card sec danger-zone"><h3>Delete class</h3><p class="muted small">Removes the class, its homework and all hand-ins. Students' accounts are not affected.</p><button class="btn danger" data-l="del-class">Delete this class</button></div>`;
  }
  if (!owner && tab === 'homework') body.insertAdjacentHTML('beforeend', `<div class="center"><button class="btn danger sm" data-l="leave-class">Leave this class</button></div>`);
}
function notAllowed(e) {
  if (e) console.error(e);
  X.view.innerHTML = `<div class="empty"><div class="empty-ic">🔒</div><p>You can't open this class — you may not be a member.</p><a class="btn" href="#/classes">Back to classes</a></div>`;
}
function teacherHwRow(a, cls) {
  const now = Date.now();
  return `<a class="hw ${a.dueAt <= now ? 'past' : ''}" href="#/class/${cls.id}/a/${a.id}">
    <span class="hw-ic">${a.type === 'quiz' ? '✅' : '📄'}</span>
    <div class="grow"><b>${esc(a.title)}</b><div class="muted small">${esc(courseName(a.course))}${a.type === 'topic' ? ' · ' + esc(topicName(a.course, a.topic)) : ''}</div></div>
    ${a.lockMarkSchemes && a.dueAt > now ? '<span class="pill-lock" title="Mark schemes locked until due">🔒</span>' : ''}
    <span class="hw-status" data-count="${a.id}"></span>
    <span class="hw-due">${dueText(a.dueAt)}</span></a>`;
}
async function loadSubmitCounts(cid, list) {
  const total = S().cls.studentIds.length;
  await Promise.all(list.map(async a => {
    const subs = await DB.listSubmissions(cid, a.id).catch(() => []);
    const el = X.$(`[data-count="${a.id}"]`);
    if (el) el.innerHTML = `<span class="badge ${subs.length >= total && total ? 'ok' : ''}">${subs.length}/${total} done</span>`;
  }));
}

function hwForm(type = 'topic') {
  const cls = S().cls;
  const due = new Date(Date.now() + 7 * DAY); due.setHours(9, 0, 0, 0);
  const local = new Date(due.getTime() - due.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  X.$('#hw-form').innerHTML = `
  <form data-form="l-newhw" class="card sec hw-form">
    <div class="sec-h"><h3>Set homework</h3><button type="button" class="icon-btn" data-l="close-hw">✕</button></div>
    <div class="seg-tabs small-tabs">
      <label><input type="radio" name="type" value="topic" ${type === 'topic' ? 'checked' : ''} data-l-type> 📄 Topic questions</label>
      <label><input type="radio" name="type" value="quiz" ${type === 'quiz' ? 'checked' : ''} data-l-type> ✅ Quiz</label>
    </div>
    <div class="row3">
      <label class="field"><span>Course</span><select name="course" required data-l-course>${cls.courses.map((c, i) => `<option value="${i}">${esc(courseName(c))}</option>`).join('')}</select></label>
      <label class="field wide2" id="hw-target"></label>
    </div>
    <div class="row3">
      <label class="field wide2"><span>Title</span><input name="title" id="hw-title" placeholder="" maxlength="120"></label>
      <label class="field"><span>Due</span><input name="due" type="datetime-local" required value="${local}"></label>
    </div>
    <label class="field"><span>Instructions <i>optional</i></span><textarea name="notes" rows="2" maxlength="1000" placeholder="e.g. Do Q1–5, show your working"></textarea></label>
    <label class="check"><input type="checkbox" name="lock" checked> <span><b>Lock mark schemes until the due date</b> <span class="muted small">— ${type === 'quiz' ? 'students see their score but not the answers until then' : 'students in this class can\'t open these mark schemes anywhere on the site until it\'s due'}</span></span></label>
    <div class="dialog-f"><button type="button" class="btn ghost" data-l="close-hw">Cancel</button><button class="btn">Set homework</button></div>
  </form>`;
  hwTarget();
}
function hwTarget() {
  const form = X.$('form[data-form="l-newhw"]');
  if (!form) return;
  const c = S().cls.courses[+form.course.value];
  const type = form.type.value;
  const papers = S().papers.filter(p => courseMatch(p, c));
  if (type === 'topic') {
    const s = X.Sub(c.subject);
    const topics = [...(s?.topics || [])];
    papers.forEach(p => { if (p.topic && !topics.some(t => t.id === p.topic)) topics.push({ id: p.topic, name: X.titleCase(p.topic) }); });
    const n = t => papers.filter(p => topicMatch(p, t)).length;
    X.$('#hw-target').innerHTML = `<span>Topic</span><select name="topic" required data-l-topic>
      ${topics.map(t => `<option value="${t.id}">${esc(t.name)} (${n(t.id)})</option>`).join('')}
      <option value="_full">Full past papers (${n('_full')})</option><option value="_all">Everything in this course (${papers.length})</option></select>`;
  } else {
    const mine = S().myQuizzes || [];
    const qs = S().quizzes.filter(q => q.published).concat(mine);
    const match = qs.filter(q => !mine.includes(q) && (!q.board || q.board === c.board) && (!q.subject || q.subject === c.subject));
    const rest = qs.filter(q => !mine.includes(q) && !match.includes(q));
    X.$('#hw-target').innerHTML = `<span>Quiz</span><select name="quiz" required data-l-topic>
      ${!qs.length ? '<option value="">No quizzes yet</option>' : ''}
      ${mine.length ? `<optgroup label="My quizzes">${mine.map(q => `<option value="${q.id}">${esc(q.title)} (${q.count} Qs)</option>`).join('')}</optgroup>` : ''}
      ${match.length ? `<optgroup label="${esc(courseName(c))}">${match.map(q => `<option value="${q.id}">${esc(q.title)} (${q.count} Qs)</option>`).join('')}</optgroup>` : ''}
      ${rest.length ? `<optgroup label="Other quizzes">${rest.map(q => `<option value="${q.id}">${esc(q.title)} (${q.count} Qs)</option>`).join('')}</optgroup>` : ''}</select>`;
  }
  hwTitle();
}
function hwTitle() {
  const form = X.$('form[data-form="l-newhw"]');
  if (!form) return;
  const c = S().cls.courses[+form.course.value];
  const t = form.type.value === 'topic' ? topicName(c, form.topic?.value) : S().quizzes.concat(S().myQuizzes || []).find(q => q.id === form.quiz?.value)?.title || 'Quiz';
  X.$('#hw-title').placeholder = form.type.value === 'topic' ? `${t} – questions` : t;
}

// ── one assignment ───────────────────────────────────────────
export async function assignmentPage(cid, aid) {
  X.view.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  let cls, a;
  try { [cls, a] = await Promise.all([DB.getClass(cid), DB.getAssignment(cid, aid)]); } catch (e) { return notAllowed(e); }
  if (!cls || !a) return notAllowed();
  const owner = cls.teacherId === S().profile.uid;
  const now = Date.now();
  const locked = a.lockMarkSchemes && a.dueAt > now;
  let mySub = null;
  if (!owner) mySub = await DB.getSubmission(cid, aid, S().profile.uid).catch(() => null);
  const papers = a.type === 'topic' ? S().papers.filter(p => courseMatch(p, a.course) && topicMatch(p, a.topic)) : [];
  const quiz = a.type === 'quiz' ? S().quizzes.concat(S().myQuizzes || []).find(q => q.id === a.quizId) || await DB.getQuiz(a.quizId).catch(() => null) : null;
  S().curA = a; S().cls = cls;

  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Classes', '#/classes'], [cls.name, `#/class/${cid}`], [a.title]])}
  <div class="hw-head card">
    <span class="hw-ic lg">${a.type === 'quiz' ? '✅' : '📄'}</span>
    <div class="grow"><h1>${esc(a.title)}</h1>
      <p class="muted">${esc(courseName(a.course))}${a.type === 'topic' ? ' · ' + esc(topicName(a.course, a.topic)) : ''} · ${esc(cls.name)}</p>
      <div class="hw-meta"><span class="hw-due ${a.dueAt - now < DAY && a.dueAt > now ? 'soon' : ''}">${dueText(a.dueAt)}</span>
      ${a.lockMarkSchemes ? `<span class="badge ${locked ? 'new' : 'ok'}">${locked ? `🔒 ${a.type === 'quiz' ? 'Answers' : 'Mark schemes'} locked until ${fmtDate(a.dueAt)}` : '🔓 Unlocked'}</span>` : ''}</div>
      ${a.notes ? `<p class="hw-notes">${esc(a.notes)}</p>` : ''}
    </div>
    ${!owner ? (mySub ? `<span class="badge ok big">${a.type === 'quiz' ? `Scored ${mySub.score}/${mySub.total}` : 'Done ✓'}</span>` : a.type === 'topic' ? `<button class="btn" data-l="mark-done" data-c="${cid}" data-a="${aid}">Mark as done</button>` : '') : ''}
  </div>
  ${a.type === 'topic' ? X.rowsHTML(papers, { board: false, subject: false, emptyText: 'No papers in this topic yet.' }, { byYear: true })
    : quiz ? `<a class="card quiz-launch" href="#/quiz/${quiz.id}?c=${cid}&a=${aid}"><div><b>${esc(quiz.title)}</b><div class="muted small">${X.plural(quiz.count, 'question')}${quiz.description ? ' · ' + esc(quiz.description) : ''}</div></div><span class="btn">${owner ? 'Preview quiz' : mySub ? 'See my result' : 'Start quiz'} →</span></a>`
      : `<div class="empty"><p>This quiz has been removed.</p></div>`}
  ${owner ? `<div class="hw-actions"><button class="btn ghost sm" data-l="copy-hw">⧉ Copy to another class</button><button class="btn ghost sm" data-l="csv-hw">⬇ Export CSV</button>${a.type === 'quiz' && quiz ? `<button class="btn ghost sm" data-l="reteach">🔁 Set follow-up quiz</button>` : ''}</div><div id="hw-extra"></div>` : ''}
  ${owner && a.type === 'quiz' && quiz ? `<div id="quiz-stats"></div>` : ''}
  ${owner ? `<div class="card sec"><div class="sec-h"><h3>Students</h3><span class="muted small" id="sub-count"></span></div><div id="subs" class="table"><div class="loading"><div class="spinner"></div></div></div></div>
    <form data-form="l-edithw" data-c="${cid}" data-a="${aid}" class="card sec inline-card wrap">
      <label class="field"><span>Due</span><input type="datetime-local" name="due" value="${new Date(a.dueAt - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16)}"></label>
      <label class="check"><input type="checkbox" name="lock" ${a.lockMarkSchemes ? 'checked' : ''}> Lock ${a.type === 'quiz' ? 'answers' : 'mark schemes'} until due</label>
      <button class="btn ghost">Save changes</button>
      <button type="button" class="btn danger" data-l="del-hw" data-c="${cid}" data-a="${aid}">Delete homework</button>
    </form>` : ''}`;
  if (owner) {
    const subs = await DB.listSubmissions(cid, aid).catch(() => []);
    const byUid = Object.fromEntries(subs.map(s => [s.uid, s]));
    const roster = Object.entries(cls.roster || {}).sort((x, y) => x[1].name.localeCompare(y[1].name));
    X.$('#sub-count').textContent = `${subs.length} of ${roster.length} handed in`;
    X.$('#subs').innerHTML = roster.map(([uid, r]) => {
      const s = byUid[uid];
      return `<div class="trow"><span class="avatar">${esc(initials(r.name))}</span><div class="grow"><b>${esc(r.name)}</b><div class="muted small">${s ? 'Handed in ' + fmtDate(s.submittedAt) + (s.submittedAt > a.dueAt ? ' · <b class="late">late</b>' : '') : 'Not handed in'}</div></div>
        ${s ? `<span class="badge ok">${a.type === 'quiz' ? `${s.score}/${s.total} · ${Math.round(100 * s.score / (s.total || 1))}%` : 'Done ✓'}</span><button class="btn ghost xs" data-l="reset-sub" data-c="${cid}" data-a="${aid}" data-uid="${uid}" title="Let them do it again">Reset</button>` : a.dueAt < now ? '<span class="badge err">Missing</span>' : ''}</div>`;
    }).join('') || '<p class="muted pad">No students in this class yet.</p>';
    S().curSubs = subs; S().curQuiz = quiz; S().curKey = null;
    if (a.type === 'quiz' && quiz) {
      const keyDoc = await DB.getQuizKey(quiz.id).catch(() => null);
      const key = DB.keyToArray(keyDoc, quiz.questions.length);
      S().curKey = key;
      S().qstats = { quiz, key, keyDoc, subs, roster, sort: 'order', a, cls };
      drawQuizStats();
    }
  }
}

// ── class quiz analytics (teacher) ───────────────────────────
const ansArr = (answers, n) => Array.isArray(answers) ? answers : Array.from({ length: n }, (_, i) => answers?.[String(i)] || []);
const pctOf = (n, d) => (d ? Math.round(100 * n / d) : 0);
const level = p => (p >= 75 ? ['Easy', 'easy'] : p >= 40 ? ['Medium', 'mid'] : ['Hard', 'hard']);

function quizStats({ quiz, key, subs }) {
  const n = quiz.questions.length;
  const rows = subs.map(s => ({ ...s, ans: ansArr(s.answers, n) }));
  const questions = quiz.questions.map((q, i) => {
    const counts = q.options.map(() => 0);
    let right = 0, skipped = 0, partial = 0;
    const wrongPicks = {};
    rows.forEach(r => {
      const pick = r.ans[i] || [];
      if (!pick.length) skipped++;
      pick.forEach(j => { if (counts[j] != null) counts[j]++; });
      if (sameSet(pick, key[i])) right++;
      else if (key[i].length > 1 && pick.length && pick.every(j => key[i].includes(j))) partial++;
      else pick.filter(j => !key[i].includes(j)).forEach(j => { wrongPicks[j] = (wrongPicks[j] || 0) + 1; });
    });
    const topWrong = Object.entries(wrongPicks).sort((x, y) => y[1] - x[1])[0];
    return { i, q, counts, right, skipped, partial, pct: pctOf(right, rows.length), topWrong: topWrong ? { j: +topWrong[0], n: topWrong[1] } : null };
  });
  const scores = rows.map(r => pctOf(r.score, r.total || n)).sort((x, y) => x - y);
  const mid = scores.length >> 1;
  return {
    rows, questions,
    avg: scores.length ? Math.round(scores.reduce((x, y) => x + y, 0) / scores.length) : 0,
    median: scores.length ? (scores.length % 2 ? scores[mid] : Math.round((scores[mid - 1] + scores[mid]) / 2)) : 0,
    hi: scores.length ? scores[scores.length - 1] : 0, lo: scores.length ? scores[0] : 0,
  };
}

function drawQuizStats() {
  const el = X.$('#quiz-stats'), qs = S().qstats;
  if (!el || !qs) return;
  const { quiz, key, roster, sort } = qs;
  const st = quizStats(qs);
  qs.perQ = st.questions.map(x => ({ i: x.i, pct: x.pct }));
  const L = String.fromCharCode;
  if (!st.rows.length) {
    el.innerHTML = `<div class="card sec"><h3>Class results</h3><p class="muted">No one has handed in yet. Results per question will show here as students finish.</p></div>`;
    return;
  }
  const ordered = sort === 'hard' ? [...st.questions].sort((x, y) => x.pct - y.pct || x.i - y.i) : st.questions;
  const hardest = [...st.questions].sort((x, y) => x.pct - y.pct).slice(0, 3).filter(x => x.pct < 75);
  const easiest = [...st.questions].sort((x, y) => y.pct - x.pct).slice(0, 3).filter(x => x.pct >= 75);
  const chip = x => `<a class="qchip ${level(x.pct)[1]}" href="#qs-${x.i}" data-l="qs-jump" data-i="${x.i}"><b>Q${x.i + 1}</b> ${x.pct}%</a>`;
  const byUid = Object.fromEntries(st.rows.map(r => [r.uid, r]));
  const names = Object.fromEntries(roster.map(([uid, r]) => [uid, r.name]));
  const students = st.rows.slice().sort((x, y) => (y.score - x.score) || String(names[x.uid] || x.name).localeCompare(names[y.uid] || y.name));

  el.innerHTML = `
  <div class="card sec">
    <div class="sec-h"><h3>Class results</h3><span class="muted small">${st.rows.length} of ${roster.length} handed in</span></div>
    <div class="stat-tiles">
      <div class="tile"><span>Class average</span><b>${st.avg}%</b></div>
      <div class="tile"><span>Median</span><b>${st.median}%</b></div>
      <div class="tile"><span>Highest</span><b>${st.hi}%</b></div>
      <div class="tile"><span>Lowest</span><b>${st.lo}%</b></div>
    </div>
    <div class="qs-split">
      <div><h4>😬 Found hardest</h4><div class="qchips">${hardest.map(chip).join('') || '<span class="muted small">Nothing below 75% — nice!</span>'}</div></div>
      <div><h4>😀 Found easiest</h4><div class="qchips">${easiest.map(chip).join('') || '<span class="muted small">No question above 75% yet</span>'}</div></div>
    </div>
  </div>

  <div class="card sec">
    <div class="sec-h"><h3>Who got what</h3><span class="muted small">✓ correct · ✗ wrong · – skipped</span></div>
    <div class="matrix-wrap"><table class="matrix">
      <thead><tr><th class="m-name">Student</th><th>Score</th>${st.questions.map(x => `<th class="m-q ${level(x.pct)[1]}" title="${x.pct}% correct"><a href="#qs-${x.i}" data-l="qs-jump" data-i="${x.i}">Q${x.i + 1}</a></th>`).join('')}</tr></thead>
      <tbody>${students.map(r => `<tr><td class="m-name">${esc(names[r.uid] || r.name)}</td><td class="m-score">${pctOf(r.score, r.total || quiz.questions.length)}%</td>${
        r.ans.map((pick, i) => !pick.length ? '<td class="m-c skip">–</td>' : sameSet(pick, key[i]) ? '<td class="m-c ok">✓</td>' : `<td class="m-c bad" title="Picked ${pick.map(j => L(65 + j)).join(', ')}">✗</td>`).join('')}</tr>`).join('')}
      </tbody>
      <tfoot><tr><td class="m-name">% correct</td><td class="m-score">${st.avg}%</td>${st.questions.map(x => `<td class="m-pct ${level(x.pct)[1]}">${x.pct}</td>`).join('')}</tr></tfoot>
    </table></div>
    ${roster.length > st.rows.length ? `<p class="muted small">Not handed in yet: ${roster.filter(([uid]) => !byUid[uid]).map(([, r]) => esc(r.name)).join(', ')}</p>` : ''}
  </div>

  <div class="sec-h qs-head"><h3>Question by question</h3>
    <div class="seg-tabs small-tabs"><a href="javascript:void 0" class="${sort === 'order' ? 'on' : ''}" data-l="qs-sort" data-v="order">Quiz order</a><a href="javascript:void 0" class="${sort === 'hard' ? 'on' : ''}" data-l="qs-sort" data-v="hard">Hardest first</a></div></div>
  <div class="qs-list">${ordered.map(x => {
    const [lv, cls] = level(x.pct);
    return `<div class="card qstat" id="qs-${x.i}">
      <div class="qstat-h"><span class="qnum">${x.i + 1}</span><b class="grow">${esc(x.q.text)}</b><span class="diff ${cls}">${lv}</span></div>
      <div class="qstat-bar"><div class="bar"><i class="${cls}" style="width:${x.pct}%"></i></div><span><b>${x.pct}%</b> correct · ${x.right}/${st.rows.length}${x.skipped ? ` · ${x.skipped} skipped` : ''}</span></div>
      <div class="dist">${x.q.options.map((o, j) => {
        const correct = key[x.i].includes(j);
        return `<div class="dist-row ${correct ? 'correct' : ''}"><span class="opt-letter">${L(65 + j)}</span><span class="dist-t">${esc(o)}${correct ? ' <em>✓ correct</em>' : ''}</span>
          <div class="bar sm"><i style="width:${pctOf(x.counts[j], st.rows.length)}%"></i></div><span class="dist-n">${x.counts[j]} · ${pctOf(x.counts[j], st.rows.length)}%</span></div>`;
      }).join('')}</div>
      ${x.partial ? `<p class="qstat-tip">🧩 ${X.plural(x.partial, 'student')} only picked some of the ${key[x.i].length} correct answers.</p>` : ''}
      ${x.topWrong && x.pct < 75 ? `<p class="qstat-tip">💡 Most common wrong answer: <b>${L(65 + x.topWrong.j)}</b> (${esc(x.q.options[x.topWrong.j])}) — picked by ${X.plural(x.topWrong.n, 'student')}.</p>` : ''}
    </div>`;
  }).join('')}</div>`;
}

// ── quizzes (students & teachers) ────────────────────────────
const siteQuiz = z => !z.ownerId;
export function quizzesPage(q) {
  const s = S();
  const board = q.get('board') || '', subject = q.get('subject') || '';
  const list = s.quizzes.filter(z => (z.published || s.isOwner) && (!board || z.board === board) && (!subject || z.subject === subject));
  const boards = [...new Set(s.quizzes.map(z => z.board).filter(Boolean))];
  const subjects = [...new Set(s.quizzes.filter(z => !board || z.board === board).map(z => z.subject).filter(Boolean))];
  const pill = (k, v, label, cur) => { const n = new URLSearchParams(q); v ? n.set(k, v) : n.delete(k); if (k === 'board') n.delete('subject'); return `<a class="pill sm ${cur === v ? 'on' : ''}" href="#/quizzes${n.toString() ? '?' + n : ''}">${esc(label)}</a>`; };
  const nMist = Object.keys(s.progress?.mistakes || {}).length;
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Quizzes']])}
  <div class="page-top"><div><h1>Quizzes</h1><p class="muted">Multiple-choice practice — marked instantly.</p></div></div>
  <div class="quiz-tools">
    <a class="card tool" href="#/bank${board || subject ? `?board=${board}&subject=${subject}` : ''}"><span class="hw-ic">🎲</span><div><b>Random practice</b><div class="muted small">Pick a topic, get a fresh mix of questions</div></div></a>
    <a class="card tool" href="#/mistakes"><span class="hw-ic">🔁</span><div><b>Mistakes review</b><div class="muted small">${nMist ? X.plural(nMist, 'question') + ' to retry' : 'Questions you got wrong land here'}</div></div></a>
    <a class="card tool" href="#/progress"><span class="hw-ic">📈</span><div><b>Your progress</b><div class="muted small">Streak, badges and papers done</div></div></a>
  </div>
  ${isTeacher() ? T.myQuizzesHTML() : ''}
  <div class="filterbar"><div class="pills">${pill('board', '', 'All boards', board)}${boards.map(b => pill('board', b, X.B(b)?.name || b, board)).join('')}</div>
    ${subjects.length ? `<div class="pills">${pill('subject', '', 'All subjects', subject)}${subjects.map(x => pill('subject', x, X.Sub(x)?.name || x, subject)).join('')}</div>` : ''}</div>
  <div class="grid quizzes">${list.map(quizCard).join('') || X.emptyHTML('No quizzes here yet.').replace(/<a class="btn"[^>]*>.*?<\/a>/, '')}</div>`;
}
const quizCard = z => `<a class="card quiz-card" href="#/quiz/${z.id}">
  <span class="subj-ic" style="--h:${X.Sub(z.subject)?.hue ?? 250}">${esc(X.Sub(z.subject)?.icon || '✅')}</span>
  <div class="card-title">${esc(z.title)}</div>
  <div class="muted small">${esc([X.B(z.board)?.name, X.Sub(z.subject)?.name, z.level, z.topic ? X.Top(z.subject, z.topic)?.name || X.titleCase(z.topic) : ''].filter(Boolean).join(' · '))}</div>
  <div class="quiz-foot"><span class="badge">${X.plural(z.count, 'question')}</span>${z.published ? '' : '<span class="badge new">Draft</span>'}</div></a>`;

export function relatedQuizzesHTML(board, subject, topic) {
  const list = (S().quizzes || []).filter(z => z.published && z.subject === subject && (!z.board || z.board === board) && (!topic || topic === '_full' || !z.topic || z.topic === topic));
  const pool = bankPool(board, subject, topic && topic !== '_full' ? topic : '').length;
  if (!list.length && !pool) return '';
  return `<section class="related-quizzes"><div class="block-h"><h3>Practice quizzes</h3>
      ${pool >= 3 ? `<a class="btn ghost sm" href="#/bank?board=${board}&subject=${subject}${topic && topic !== '_full' ? '&topic=' + topic : ''}&n=10&go=1">🎲 Random ${Math.min(10, pool)} questions</a>` : ''}
      <a class="link small" href="#/quizzes?board=${board}&subject=${subject}">All →</a></div>
    <div class="grid quizzes">${list.slice(0, 4).map(quizCard).join('')}</div></section>`;
}

const itemsOf = (quiz, id) => quiz.questions.map((x, i) => ({ quizId: id, i, ...x }));
export async function quizPage(qid, q) {
  X.view.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
  const cid = q.get('c'), aid = q.get('a');
  const [quiz, a, cls] = await Promise.all([
    DB.getQuiz(qid).catch(() => null),
    cid && aid ? DB.getAssignment(cid, aid).catch(() => null) : null,
    cid ? DB.getClass(cid).catch(() => null) : null,
  ]);
  if (!quiz) { X.view.innerHTML = `<div class="empty"><p>Quiz not found.</p><a class="btn" href="#/quizzes">All quizzes</a></div>`; return; }
  const sub = a && isStudent() ? await DB.getSubmission(cid, aid, S().profile.uid).catch(() => null) : null;
  QP.play({
    title: quiz.title, description: quiz.description,
    sub: [X.B(quiz.board)?.name, X.Sub(quiz.subject)?.name, quiz.level].filter(Boolean).join(' · '),
    crumbs: a ? [[cls?.name || 'Class', `#/class/${cid}/a/${aid}`]] : [['Quizzes', '#/quizzes']],
    items: itemsOf(quiz, qid), quizId: qid, hw: a ? { cid, aid, a } : null, sub,
  });
}

/** Mixed questions (mistakes review, random practice). Goes through #/practice so links and Back behave. */
export function playMix(cfg) { S().pendingMix = cfg; if (location.hash === '#/practice') X.route(); else location.hash = '#/practice'; }
export function practiceRoute() {
  const cfg = S().pendingMix;
  if (!cfg) { location.replace('#/quizzes'); return; }
  QP.play({ crumbs: [cfg.back || ['Quizzes', '#/quizzes']], sub: cfg.sub || '', ...cfg, onSave: isTeacher() ? saveItemsAsMine : null });
}
async function saveItemsAsMine(items) {
  const title = prompt('Name for your new quiz:', S().pendingMix?.title || 'My quiz');
  if (!title) return;
  const keys = await DB.getKeys(items.map(x => x.quizId));
  const src = S().quizzes.concat(S().myQuizzes || []).find(z => z.id === items[0].quizId) || {};
  const quiz = { title, description: '', board: src.board || '', subject: src.subject || '', level: src.level || '', topic: '', published: true,
    ownerId: S().profile.uid, ownerName: S().profile.name,
    questions: items.map(it => { const k = keys[it.quizId]; const ans = k?.answers?.[String(it.i)] || []; return { text: it.text, topic: it.topic || '', why: k?.why?.[String(it.i)] || '', options: it.options.map((o, j) => ({ text: o, correct: ans.includes(j) })) }; }) };
  const id = await DB.saveQuiz(null, quiz);
  await T.refreshMine();
  X.toast('Saved to My quizzes ✓ — you can now set it as homework');
  location.hash = '#/myquiz/' + id;
}

// ── question bank (random practice) ──────────────────────────
function bankSources() { return S().quizzes.filter(z => z.published).concat(S().myQuizzes || []); }
function bankPool(board, subject, topic) {
  if (!subject) return [];
  return bankSources().filter(z => z.subject === subject && (!board || !z.board || z.board === board))
    .flatMap(z => z.questions.map((x, i) => ({ quizId: z.id, i, ...x, topic: x.topic || z.topic || '' })))
    .filter(x => !topic || x.topic === topic);
}
export function bankPage(q) {
  const s = S(), src = bankSources();
  const board = q.get('board') || '', subject = q.get('subject') || '', topic = q.get('topic') || '', n = q.get('n') || '10';
  const subjects = [...new Set(src.filter(z => !board || !z.board || z.board === board).map(z => z.subject).filter(Boolean))];
  const pool = bankPool(board, subject, topic);
  const topicCounts = {};
  bankPool(board, subject, '').forEach(x => { topicCounts[x.topic] = (topicCounts[x.topic] || 0) + 1; });
  if (q.get('go') && pool.length) return startBank(board, subject, topic, n, pool);
  X.view.innerHTML = `
  ${X.crumbs([['Home', '#/'], ['Quizzes', '#/quizzes'], ['Random practice']])}
  <div class="page-top"><div><h1>🎲 Random practice</h1><p class="muted">A fresh mix of questions from every quiz on the site, by topic.</p></div></div>
  <form data-form="l-bank" class="card sec bank-form">
    <div class="row4">
      <label class="field"><span>Exam board</span><select name="board" data-bank><option value="">Any</option>${s.tax.boards.filter(b => src.some(z => z.board === b.id)).map(b => `<option value="${b.id}" ${b.id === board ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Subject</span><select name="subject" data-bank required><option value="">Choose…</option>${subjects.map(x => `<option value="${x}" ${x === subject ? 'selected' : ''}>${esc(X.Sub(x)?.name || x)}</option>`).join('')}</select></label>
      <label class="field"><span>Topic</span><select name="topic" data-bank><option value="">All topics (${Object.values(topicCounts).reduce((a, b) => a + b, 0)})</option>${Object.entries(topicCounts).filter(([t]) => t).map(([t, c]) => `<option value="${t}" ${t === topic ? 'selected' : ''}>${esc(X.Top(subject, t)?.name || X.titleCase(t))} (${c})</option>`).join('')}</select></label>
      <label class="field"><span>Questions</span><select name="n" data-bank>${['5', '10', '20', 'all'].map(v => `<option ${v === n ? 'selected' : ''} value="${v}">${v === 'all' ? 'All' : v}</option>`).join('')}</select></label>
    </div>
    <div class="bank-foot"><span class="muted">${subject ? `${X.plural(pool.length, 'question')} available` : 'Choose a subject to start'}</span><button class="btn" ${pool.length ? '' : 'disabled'}>Start →</button></div>
  </form>`;
}
function startBank(board, subject, topic, n, pool = bankPool(board, subject, topic)) {
  const items = shuffle(pool).slice(0, n === 'all' ? pool.length : +n);
  playMix({ title: `Random practice: ${topic ? X.Top(subject, topic)?.name || X.titleCase(topic) : X.Sub(subject)?.name || subject}`,
    sub: [X.B(board)?.name, X.Sub(subject)?.name].filter(Boolean).join(' · '), back: ['Random practice', `#/bank?board=${board}&subject=${subject}&topic=${topic}&n=${n}`], items });
}

// ── quiz builder (site owner + teachers) ─────────────────────
function ownerGate(mode) {
  const s = S();
  if (mode === 'teacher' || (s.acct && s.isOwner)) return '';
  return `<div class="note warn"><b>To save quizzes, your ReviseHQ account must be marked as the site owner.</b><br>
    ${s.acct ? `1. In the Firebase console open <b>Firestore Database</b> → <b>Start collection</b> → ID <code>admins</code>.<br>2. Document ID: <code>${esc(s.acct.uid)}</code> <button class="btn ghost xs" data-action="copy-text" data-text="${esc(s.acct.uid)}">Copy</button> — add any field (e.g. <code>name</code> = your name) → Save.<br>3. Reload this page.`
      : 'Log in with your ReviseHQ account first (top right), then come back here.'}</div>`;
}

export async function adminQuizzesTab(body) {
  body.innerHTML = `${ownerGate()}<div class="loading"><div class="spinner"></div></div>`;
  const quizzes = S().acct ? await DB.listQuizzes().catch(() => []) : [];
  const site = quizzes.filter(siteQuiz), teacher = quizzes.filter(z => !siteQuiz(z));
  const row = z => `<div class="trow">
    <span class="subj-ic sm" style="--h:${X.Sub(z.subject)?.hue ?? 250}">${esc(X.Sub(z.subject)?.icon || '✅')}</span>
    <div class="grow"><b>${esc(z.title)}</b><div class="muted small">${esc([X.B(z.board)?.name, X.Sub(z.subject)?.name, z.level, z.topic ? X.Top(z.subject, z.topic)?.name || X.titleCase(z.topic) : ''].filter(Boolean).join(' · ') || 'No subject')} · ${X.plural(z.count, 'question')}${z.ownerName ? ' · by ' + esc(z.ownerName) : ''}</div></div>
    ${siteQuiz(z) ? `<span class="badge ${z.published ? 'ok' : 'new'}">${z.published ? 'Published' : 'Draft'}</span>` : '<span class="badge">Teacher</span>'}
    <a class="btn ghost xs" href="#/quiz/${z.id}">Preview</a>
    <a class="btn ghost xs" href="#/admin/quiz/${z.id}">Edit</a>
    <button class="btn danger xs" data-l="del-quiz" data-id="${z.id}">Delete</button>
  </div>`;
  body.innerHTML = `${ownerGate()}
  <div class="page-top"><div><h2>Quizzes</h2><p class="muted small">Multiple-choice question sets, stored in your Firebase database. Teachers can set them as homework.</p></div>
    <a class="btn" href="#/admin/quiz/new">+ New quiz</a></div>
  <details class="card sec import">
    <summary><b>Bulk import</b> <span class="muted small">— several quizzes from one file</span></summary>
    <p class="muted small">Start each quiz with a header line <code>## title | board | subject | level | topic</code> (only the title is required), then one question per line as usual.</p>
    <textarea id="bulk-text" rows="9" class="mono" placeholder="## Forces basics | aqa | physics | GCSE | forces&#10;What is the unit of force? | 4 | Newton | Joule | Watt | Pascal | A"></textarea>
    <div class="path-actions">
      <button class="btn sm" data-l="bulk-preview">Check</button>
      <label class="btn ghost sm">Upload file<input type="file" id="bulk-file" accept=".txt,.csv,text/plain" hidden></label>
      <button class="btn ghost sm" data-l="bulk-template">Download template</button>
    </div>
    <div id="bulk-result"></div>
  </details>
  <div class="table">${site.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map(row).join('') || '<p class="muted pad">No quizzes yet — make your first one.</p>'}</div>
  ${teacher.length ? `<h3 class="sec-title">Teachers' own quizzes <span class="muted small">(${teacher.length})</span></h3><div class="table">${teacher.map(row).join('')}</div>` : ''}`;
}

const blankQ = () => ({ text: '', why: '', topic: '', options: [{ text: '', correct: true }, { text: '', correct: false }, { text: '', correct: false }, { text: '', correct: false }] });

export async function adminQuizEditor(body, id) { return quizEditor(body, id, 'admin'); }
export function myQuizEditorPage(id) {
  X.view.innerHTML = `<div id="admin-body"></div>`;
  return quizEditor(X.$('#admin-body'), id, 'teacher');
}
async function quizEditor(body, id, mode) {
  const s = S();
  if (!s.qe || s.qe._for !== id || s.qe._mode !== mode) {
    if (id === 'new') s.qe = { _for: id, _mode: mode, id: null, title: '', description: '', board: '', subject: '', level: '', topic: '', published: true, ownerId: mode === 'teacher' ? s.profile.uid : '', questions: [blankQ()] };
    else {
      body.innerHTML = `<div class="loading"><div class="spinner"></div></div>`;
      const [z, key] = await Promise.all([DB.getQuiz(id), DB.getQuizKey(id)]);
      if (!z) { body.innerHTML = '<p>Quiz not found.</p>'; return; }
      const k = DB.keyToArray(key, z.questions.length);
      s.qe = { _for: id, _mode: mode, id, title: z.title, description: z.description || '', board: z.board, subject: z.subject, level: z.level, topic: z.topic, published: z.published,
        ownerId: z.ownerId || '', ownerName: z.ownerName || '',
        questions: z.questions.map((q, i) => ({ text: q.text, topic: q.topic || '', why: key?.why?.[String(i)] || '', options: q.options.map((o, j) => ({ text: o, correct: k[i].includes(j) })) })) };
    }
  }
  const e = s.qe;
  const subs = e.board ? X.subjectsForBoard(e.board) : s.tax.subjects;
  const topics = X.Sub(e.subject)?.topics || [];
  const back = mode === 'teacher' ? ['Quizzes', '#/quizzes'] : ['Quizzes', '#/admin/quizzes'];
  body.innerHTML = `${ownerGate(mode)}
  ${X.crumbs([back, [e.id ? 'Edit quiz' : 'New quiz']])}
  ${mode === 'teacher' ? `<h1 class="qe-title">${e.id ? 'Edit quiz' : 'New quiz'}</h1><p class="muted">Only you and your classes can see your own quizzes.</p>` : ''}
  <div class="card sec qe-meta">
    <div class="row3">
      <label class="field wide2"><span>Quiz title</span><input data-qm="title" data-math-target value="${esc(e.title)}" placeholder="e.g. Forces – quick check" maxlength="120"></label>
      ${mode === 'admin' && !e.ownerId ? `<label class="check"><input type="checkbox" data-qm="published" ${e.published ? 'checked' : ''}> Published (visible to everyone)</label>` : '<span></span>'}
    </div>
    <div class="row4">
      <label class="field"><span>Exam board</span><select data-qm="board"><option value="">Any</option>${s.tax.boards.map(b => `<option value="${b.id}" ${b.id === e.board ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Subject</span><select data-qm="subject"><option value="">Choose…</option>${subs.map(x => `<option value="${x.id}" ${x.id === e.subject ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Level</span><select data-qm="level"><option value="">Any</option>${X.LEVELS.map(l => `<option ${l === e.level ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><span>Topic <i>optional</i></span><select data-qm="topic"><option value="">Whole subject</option>${topics.map(t => `<option value="${t.id}" ${t.id === e.topic ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Description <i>optional</i></span><input data-qm="description" value="${esc(e.description)}" maxlength="300"></label>
  </div>

  <details class="card sec import" ${e.questions.length <= 1 && !e.questions[0]?.text ? 'open' : ''}>
    <summary><b>Import questions from text</b> <span class="muted small">— paste a block of text or upload a .txt / .csv file</span></summary>
    <p class="muted small">One question per line: <code>question | number of options | option 1 | … | correct answer(s)</code>. Correct answers can be a letter (A–F), a number or the option text — list several if more than one is right. Optional extras: <code>why: explanation</code> and <code>topic: energy</code>. Maths goes between dollar signs: <code>$\frac{1}{2}mv^2$</code>.</p>
    <textarea id="imp-text" rows="7" class="mono" data-math-target placeholder="${esc(TEMPLATE.split('\n').slice(2, 4).join('\n'))}"></textarea>
    <div class="path-actions">
      <button class="btn sm" data-l="imp-add">Add these questions</button>
      <label class="btn ghost sm">Upload file<input type="file" id="imp-file" accept=".txt,.csv,text/plain" hidden></label>
      <button class="btn ghost sm" data-l="imp-template">Download template</button>
      ${e.questions.some(q => q.text) ? `<button class="btn ghost sm" data-l="imp-export">Export these questions as text</button>` : ''}
    </div>
    <div id="imp-result"></div>
  </details>

  <div class="qe-list-h"><h3>${X.plural(e.questions.length, 'question')}</h3><button class="btn ghost sm" data-l="mkb">∑ Maths keyboard</button></div>
  <div id="qe-list">${e.questions.map(qeCard).join('')}</div>
  <div class="center"><button class="btn ghost" data-l="q-add">+ Add question</button></div>
  <div class="qe-save"><div id="qe-errs" class="form-err"></div><a class="btn ghost" href="${back[1]}" data-l="qe-cancel">Cancel</a><button class="btn" data-l="qe-save">${e.id ? 'Save changes' : 'Save quiz'}</button></div>`;
}
function qPreviewHTML(q) {
  const all = [q.text, q.why, ...q.options.map(o => o.text)].join(' ');
  if (!/\$|\\\(/.test(all)) return '';
  return `<div class="qprev"><span class="muted small">Preview</span><div><b>${esc(q.text)}</b></div><ol type="A">${q.options.map(o => `<li class="${o.correct ? 'ok-text' : ''}">${esc(o.text)}</li>`).join('')}</ol>${q.why ? `<div class="why">💡 ${esc(q.why)}</div>` : ''}</div>`;
}
function qeCard(q, i) {
  const n = q.options.length, nc = q.options.filter(o => o.correct).length, e = S().qe;
  const topics = X.Sub(e.subject)?.topics || [];
  return `<div class="qcard card" data-qi="${i}">
    <div class="qcard-h"><span class="qnum">${i + 1}</span><span class="muted small">${nc > 1 ? `${nc} correct answers` : nc ? 'One correct answer' : '<b class="late">Tick the correct answer</b>'}</span>
      <div class="qcard-act"><button class="icon-btn sm" data-l="q-up" data-qi="${i}" title="Move up" ${i ? '' : 'disabled'}>↑</button><button class="icon-btn sm" data-l="q-down" data-qi="${i}" title="Move down">↓</button><button class="icon-btn sm" data-l="q-del" data-qi="${i}" title="Delete question">✕</button></div></div>
    <textarea data-qe="text" data-qi="${i}" data-math-target rows="2" placeholder="Type the question…">${esc(q.text)}</textarea>
    <div class="qopts">${q.options.map((o, j) => `<div class="qopt ${o.correct ? 'on' : ''}">
      <label class="qopt-correct" title="Correct answer"><input type="checkbox" data-qe="correct" data-qi="${i}" data-oj="${j}" ${o.correct ? 'checked' : ''}><span>${String.fromCharCode(65 + j)}</span></label>
      <input data-qe="opt" data-qi="${i}" data-oj="${j}" data-math-target value="${esc(o.text)}" placeholder="Option ${String.fromCharCode(65 + j)}">
      <button class="icon-btn sm" data-l="o-del" data-qi="${i}" data-oj="${j}" ${n <= 2 ? 'disabled' : ''} title="Remove option">✕</button></div>`).join('')}</div>
    ${n < 6 ? `<button class="link small" data-l="o-add" data-qi="${i}">+ Add option</button>` : '<span class="muted small">Maximum 6 options</span>'}
    <div class="qextra">
      <label class="field"><span>Explanation <i>optional — shown after answering</i></span><textarea data-qe="why" data-qi="${i}" data-math-target rows="1" placeholder="Why is this the answer?">${esc(q.why || '')}</textarea></label>
      <label class="field"><span>Topic</span><select data-qe="topic" data-qi="${i}"><option value="">${e.topic ? 'Same as quiz' : 'No topic'}</option>${topics.map(t => `<option value="${t.id}" ${t.id === q.topic ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}${q.topic && !topics.some(t => t.id === q.topic) ? `<option value="${esc(q.topic)}" selected>${esc(X.titleCase(q.topic))}</option>` : ''}</select></label>
    </div>
    <div class="qprev-host" data-prev="${i}">${qPreviewHTML(q)}</div>
  </div>`;
}
const redrawEditor = () => { const b = X.$('#admin-body'); if (b && S().qe) quizEditor(b, S().qe._for, S().qe._mode); };

function validateQuiz(e) {
  const errs = [];
  if (!e.title.trim()) errs.push('Give the quiz a title.');
  if (!e.subject) errs.push('Choose a subject.');
  if (!e.questions.length) errs.push('Add at least one question.');
  e.questions.forEach((q, i) => {
    if (!q.text.trim()) errs.push(`Question ${i + 1} is empty.`);
    if (q.options.length < 2 || q.options.length > 6) errs.push(`Question ${i + 1} needs 2–6 options.`);
    if (q.options.some(o => !o.text.trim())) errs.push(`Question ${i + 1} has an empty option.`);
    if (!q.options.some(o => o.correct)) errs.push(`Question ${i + 1} has no correct answer ticked.`);
  });
  return errs;
}

// ── bulk import (site owner) ─────────────────────────────────
const findBoard = v => { v = (v || '').toLowerCase().trim(); return v ? S().tax.boards.find(b => b.id === v || b.name.toLowerCase() === v || (b.short || '').toLowerCase() === v || (b.aliases || []).includes(v)) : null; };
const findSubject = v => { v = (v || '').toLowerCase().trim(); return v ? S().tax.subjects.find(x => x.id === v || x.name.toLowerCase() === v || (x.aliases || []).includes(v)) : null; };
const quizzesWord = n => `${n} ${n === 1 ? 'quiz' : 'quizzes'}`;
const findLevel = v => X.LEVELS.find(l => l.toLowerCase() === (v || '').toLowerCase().trim()) || '';
function bulkPreview(text) {
  const found = parseBulk(text || '');
  const qs = found.map(z => {
    const b = findBoard(z.board), sub = findSubject(z.subject);
    const warn = [];
    if (z.board && !b) warn.push(`Board “${z.board}” not recognised`);
    if (!sub) warn.push(z.subject ? `Subject “${z.subject}” not recognised` : 'No subject — set it after import');
    return { title: z.title, board: b?.id || '', subject: sub?.id || '', level: findLevel(z.level), topic: slugish(z.topic || '').replace(/^quiz$/, ''), questions: z.questions, errors: z.errors, warn };
  });
  S().bulk = qs.filter(z => z.questions.length);
  X.$('#bulk-result').innerHTML = !found.length ? `<p class="form-err">No quizzes found — each quiz needs a line starting with <code>##</code>.</p>`
    : `<div class="table bulk-list">${qs.map(z => `<div class="trow"><div class="grow"><b>${esc(z.title || 'Untitled')}</b><div class="muted small">${esc([X.B(z.board)?.name, X.Sub(z.subject)?.name, z.level, z.topic].filter(Boolean).join(' · ') || 'No subject')} · ${X.plural(z.questions.length, 'question')}</div>
        ${z.warn.map(w => `<div class="small late">⚠ ${esc(w)}</div>`).join('')}${z.errors.map(er => `<div class="small late">Line ${er.line}: ${esc(er.message)}</div>`).join('')}</div>
        <span class="badge ${z.questions.length && !z.errors.length && !z.warn.length ? 'ok' : 'err'}">${!z.questions.length ? 'Nothing to import' : z.errors.length ? 'Some lines skipped' : z.warn.length ? 'Check warnings' : 'Ready'}</span></div>`).join('')}</div>
      ${S().bulk.length ? `<div class="path-actions"><label class="check"><input type="checkbox" id="bulk-pub" checked> Publish straight away</label><button class="btn" data-l="bulk-create">Create ${quizzesWord(S().bulk.length)}</button></div>` : ''}`;
}

// ── site stats (site owner) ──────────────────────────────────
export function bumpPaper(p) { if (S().acct) DB.bump('papers', p.path); }
export async function statsTab(body) {
  body.innerHTML = `${ownerGate()}<div class="loading"><div class="spinner"></div></div>`;
  if (!S().isOwner) { body.innerHTML = ownerGate(); return; }
  try {
    const [users, classes, quizzes, counters] = await Promise.all([DB.listUsers(), DB.listAllClasses(), DB.listQuizzes(), DB.getCounters()]);
    const hwCounts = await Promise.all(classes.map(c => DB.listAssignments(c.id).then(x => x.length).catch(() => 0)));
    const now = Date.now(), week = 7 * DAY;
    const students = users.filter(u => u.role === 'student').length, teachers = users.length - students;
    const weeks = Array.from({ length: 8 }, (_, i) => { const end = now - i * week; return { end, n: users.filter(u => u.createdAt > end - week && u.createdAt <= end).length }; }).reverse();
    const maxW = Math.max(1, ...weeks.map(w => w.n));
    const opens = Object.entries(counters.papers || {}).sort((a, b) => b[1] - a[1]);
    const runs = Object.entries(counters.quizzes || {}).sort((a, b) => b[1] - a[1]);
    const label = path => { const p = S().all.find(x => x.path === path); return p ? `${p.label} · ${[X.B(p.board)?.name, X.Sub(p.subject)?.name].filter(Boolean).join(' ')} · ${X.typeOf(p.type).short}` : path.split('/').pop(); };
    const qTitle = id => quizzes.find(z => z.id === id)?.title || 'Deleted quiz';
    const sum = o => Object.values(o || {}).reduce((a, b) => a + b, 0);
    const top = (list, name, unit) => { const m = Math.max(1, ...list.map(x => x[1])); return list.slice(0, 10).map(([k, n]) => `<div class="top-row"><span class="grow">${esc(name(k))}</span><div class="bar sm"><i style="width:${100 * n / m}%"></i></div><b>${n}</b><span class="muted small">${unit}</span></div>`).join('') || '<p class="muted small">Nothing yet — counts start from now.</p>'; };
    body.innerHTML = `
    <div class="page-top"><div><h2>Site stats</h2><p class="muted small">Live from your Firebase database.</p></div></div>
    <div class="stat-tiles">
      <div class="tile"><span>Accounts</span><b>${users.length}</b><small>${students} students · ${teachers} teachers</small></div>
      <div class="tile"><span>New this week</span><b>${weeks.at(-1).n}</b></div>
      <div class="tile"><span>Classes</span><b>${classes.length}</b><small>${classes.reduce((n, c) => n + c.studentIds.length, 0)} student places</small></div>
      <div class="tile"><span>Homework set</span><b>${hwCounts.reduce((a, b) => a + b, 0)}</b></div>
      <div class="tile"><span>Quizzes</span><b>${quizzes.length}</b><small>${quizzes.filter(siteQuiz).length} site · ${quizzes.filter(z => !siteQuiz(z)).length} by teachers</small></div>
      <div class="tile"><span>Quizzes finished</span><b>${sum(counters.quizzes)}</b></div>
      <div class="tile"><span>Papers opened</span><b>${sum(counters.papers)}</b></div>
      <div class="tile"><span>Papers on site</span><b>${S().papers.length}</b></div>
    </div>
    <div class="card sec"><div class="sec-h"><h3>Sign-ups per week</h3></div>
      <div class="trend">${weeks.map(w => `<div class="trend-col" title="${w.n} sign-ups"><span class="tv">${w.n}</span><div class="tb"><i style="height:${100 * w.n / maxW}%"></i></div><span class="tl">${fmtDay(w.end)}</span></div>`).join('')}</div></div>
    <div class="two-col">
      <div class="card sec"><h3>Most-opened papers</h3>${top(opens, label, 'opens')}</div>
      <div class="card sec"><h3>Most-used quizzes</h3>${top(runs, qTitle, 'finishes')}</div>
    </div>
    <div class="card sec"><h3>Classes</h3><div class="table">${classes.map((c, i) => ({ c, hw: hwCounts[i] })).sort((a, b) => b.c.studentIds.length - a.c.studentIds.length).slice(0, 15).map(({ c, hw }) => `<div class="trow"><div class="grow"><b>${esc(c.name)}</b><div class="muted small">${esc(c.teacherName)}</div></div><span class="badge">${X.plural(c.studentIds.length, 'student')}</span><span class="badge">${hw} homework</span></div>`).join('') || '<p class="muted pad">No classes yet.</p>'}</div></div>`;
  } catch (e) { console.error(e); body.innerHTML = `<div class="note warn">Couldn't load stats: ${esc(DB.authMessage(e))}. Make sure you've pasted the latest <code>firestore.rules</code>.</div>`; }
}
const fmtDay = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

// ── events ───────────────────────────────────────────────────
function bindEvents() {
  document.addEventListener('click', async ev => {
    const t = ev.target.closest('[data-l]');
    if (!t) return;
    const a = t.dataset.l, s = S();
    const err = e => X.toast(DB.authMessage(e), 'err');
    try {
      if (a === 'google') { t.disabled = true; await DB.signInGoogle().catch(e => { X.$('#l-err') && (X.$('#l-err').textContent = DB.authMessage(e)); }); t.disabled = false; }
      if (a === 'forgot') {
        const email = X.$('input[name=email]')?.value || prompt('Your account email:');
        if (email) { await DB.resetPassword(email); X.toast('Password reset email sent — check your inbox'); }
      }
      if (a === 'reset-me') { await DB.resetPassword(s.profile.email); X.toast('Password reset email sent to ' + s.profile.email); }
      if (a === 'signout') { await DB.signOutUser(); location.hash = '#/login'; }
      if (a === 'new-hw') hwForm();
      if (a === 'close-hw') X.$('#hw-form').innerHTML = '';
      if (a === 'rm-student' && confirm('Remove this student from the class?')) { await DB.removeStudent(s.cls.id, t.dataset.uid); X.toast('Student removed'); X.route(); }
      if (a === 'rm-course' && confirm('Remove this course? Homework already set stays.')) { const courses = s.cls.courses.filter((_, i) => i !== +t.dataset.i); await DB.updateClass(s.cls.id, { courses }); X.route(); }
      if (a === 'new-code' && confirm('Make a new join code? The old one will stop working.')) { const code = await DB.newClassCode(s.cls); X.toast('New code: ' + code); X.route(); }
      if (a === 'del-class' && prompt(`Type the class name to delete it:\n${s.cls.name}`) === s.cls.name) { await DB.deleteClass(s.cls); X.toast('Class deleted'); location.hash = '#/classes'; }
      if (a === 'leave-class' && confirm('Leave this class? You can rejoin with the code.')) {
        await DB.removeStudent(s.cls.id, s.profile.uid); await loadMyData(); X.toast('You left the class'); location.hash = '#/classes';
      }
      if (a === 'mark-done') {
        await DB.submit(t.dataset.c, t.dataset.a, { uid: s.profile.uid, name: s.profile.name, type: 'topic', done: true });
        s.subs[t.dataset.c + '/' + t.dataset.a] = { done: true };
        X.toast('Marked as done ✓'); X.route();
      }
      if (a === 'reset-sub' && confirm('Clear this hand-in so the student can do it again?')) { await DB.resetSubmission(t.dataset.c, t.dataset.a, t.dataset.uid); X.toast('Reset'); X.route(); }
      if (a === 'del-hw' && confirm('Delete this homework and all hand-ins?')) { await DB.deleteAssignment(t.dataset.c, t.dataset.a); X.toast('Homework deleted'); location.hash = `#/class/${t.dataset.c}`; }
      if (a === 'copy-hw') T.copyForm(s.curA, s.cls);
      if (a === 'csv-hw') T.assignmentCSV(s.curA, s.cls, s.curQuiz, s.curKey, s.curSubs || []);
      if (a === 'reteach') { if (!s.qstats?.subs.length) X.toast('Wait until some students have handed in', 'err'); else T.reteachForm(); }
      if (a === 'mkb') M.toggleKeyboard();
      if (a === 'bulk-template') download('revisehq-bulk-quizzes.txt', BULK_TEMPLATE);
      if (a === 'bulk-preview') bulkPreview(X.$('#bulk-text').value);
      if (a === 'bulk-create') {
        const pub = X.$('#bulk-pub')?.checked; t.disabled = true;
        let n = 0;
        for (const z of s.bulk || []) { t.textContent = `Saving ${++n} of ${s.bulk.length}…`; await DB.saveQuiz(null, { ...z, description: '', published: pub }); }
        await loadMyData(); X.toast(`Created ${quizzesWord(n)} ✓`); X.route();
      }
      if (a === 'qs-sort') { ev.preventDefault(); s.qstats.sort = t.dataset.v; drawQuizStats(); X.$('.qs-head')?.scrollIntoView({ block: 'start' }); }
      if (a === 'qs-jump') { ev.preventDefault(); const c = X.$('#qs-' + t.dataset.i); c?.scrollIntoView({ behavior: 'smooth', block: 'center' }); c?.classList.add('flash'); setTimeout(() => c?.classList.remove('flash'), 1200); }
      // quiz builder
      const e = s.qe, qi = +t.dataset.qi, oj = +t.dataset.oj;
      if (a === 'q-add') { e.questions.push(blankQ()); redrawEditor(); setTimeout(() => X.$$('#qe-list textarea').pop()?.focus(), 30); }
      if (a === 'q-del' && (e.questions.length === 1 || confirm('Delete this question?'))) { e.questions.splice(qi, 1); if (!e.questions.length) e.questions.push(blankQ()); redrawEditor(); }
      if (a === 'q-up' && qi > 0) { [e.questions[qi - 1], e.questions[qi]] = [e.questions[qi], e.questions[qi - 1]]; redrawEditor(); }
      if (a === 'q-down' && qi < e.questions.length - 1) { [e.questions[qi + 1], e.questions[qi]] = [e.questions[qi], e.questions[qi + 1]]; redrawEditor(); }
      if (a === 'o-add' && e.questions[qi].options.length < 6) { e.questions[qi].options.push({ text: '', correct: false }); redrawEditor(); }
      if (a === 'o-del' && e.questions[qi].options.length > 2) { e.questions[qi].options.splice(oj, 1); redrawEditor(); }
      if (a === 'imp-template') download('revisehq-quiz-template.txt', TEMPLATE);
      if (a === 'imp-export') download(slugish(e.title || 'quiz') + '.txt', '# ' + (e.title || 'Quiz') + '\n' + quizToText(e.questions));
      if (a === 'imp-add') importText(X.$('#imp-text').value);
      if (a === 'qe-cancel') s.qe = null;
      if (a === 'qe-save') {
        const errs = validateQuiz(e);
        X.$('#qe-errs').innerHTML = errs.slice(0, 4).map(esc).join('<br>') + (errs.length > 4 ? `<br>…and ${errs.length - 4} more` : '');
        if (errs.length) return;
        t.disabled = true; t.textContent = 'Saving…';
        try {
          if (e._mode === 'teacher') { e.ownerId = s.profile.uid; e.ownerName = s.profile.name; e.published = true; }
          await DB.saveQuiz(e.id, e); const mode = e._mode; s.qe = null; await loadMyData(); X.toast('Quiz saved ✓');
          location.hash = mode === 'teacher' ? '#/quizzes' : '#/admin/quizzes';
        }
        catch (ex) { t.disabled = false; t.textContent = 'Save quiz'; X.$('#qe-errs').textContent = DB.authMessage(ex) + (ex.code === 'permission-denied' ? ' — is your account in the admins collection?' : ''); }
      }
      if (a === 'del-quiz' && confirm('Delete this quiz? Homework that uses it will show it as removed.')) { await DB.deleteQuiz(t.dataset.id); await loadMyData(); X.toast('Quiz deleted'); X.route(); }
    } catch (e) { console.error(e); err(e); }
  });

  document.addEventListener('input', ev => {
    const el = ev.target, e = S().qe;
    if (el.dataset.qe && e) {
      const q = e.questions[+el.dataset.qi];
      if (el.dataset.qe === 'text') q.text = el.value;
      if (el.dataset.qe === 'opt') q.options[+el.dataset.oj].text = el.value;
      if (el.dataset.qe === 'why') q.why = el.value;
      const host = X.$(`[data-prev="${el.dataset.qi}"]`);
      if (host) { clearTimeout(host._t); host._t = setTimeout(() => { host.innerHTML = qPreviewHTML(q); }, 250); }
    }
    if (el.dataset.qm && e && el.type !== 'checkbox' && el.tagName !== 'SELECT') e[el.dataset.qm] = el.value;
    if (el.classList.contains('code-input')) el.value = el.value.toUpperCase();
  });

  document.addEventListener('change', ev => {
    const el = ev.target, e = S().qe;
    if (el.dataset.qe === 'correct' && e) {
      e.questions[+el.dataset.qi].options[+el.dataset.oj].correct = el.checked;
      const card = el.closest('.qcard'); const q = e.questions[+el.dataset.qi];
      card.outerHTML = qeCard(q, +el.dataset.qi);
    }
    if (el.dataset.qm && e) {
      e[el.dataset.qm] = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.qm === 'board' || el.dataset.qm === 'subject') { if (el.dataset.qm === 'board' && e.subject && !X.Sub(e.subject)?.boards.includes(e.board) && e.board) e.subject = ''; e.topic = ''; redrawEditor(); }
    }
    if (el.dataset.qe === 'topic' && e) e.questions[+el.dataset.qi].topic = el.value;
    if (el.id === 'bulk-file' && el.files[0]) el.files[0].text().then(txt => { X.$('#bulk-text').value = txt; bulkPreview(txt); el.value = ''; });
    if ('bank' in el.dataset) {
      const f = el.form, n = new URLSearchParams({ board: f.board.value, subject: f.subject.value, topic: el.name === 'topic' || el.name === 'n' ? f.topic.value : '', n: f.n.value });
      if (el.name === 'board' && !bankSources().some(z => z.subject === f.subject.value && (!f.board.value || !z.board || z.board === f.board.value))) n.set('subject', '');
      location.replace('#/bank?' + n);
    }
    if (el.id === 'imp-file' && el.files[0]) el.files[0].text().then(txt => { X.$('#imp-text').value = txt; importText(txt); el.value = ''; });
    if ('lBoard' in el.dataset) {
      const subs = X.subjectsForBoard(el.value);
      X.$('#course-subj').innerHTML = `<option value="">Choose…</option>` + subs.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('');
    }
    if ('lType' in el.dataset || 'lCourse' in el.dataset) { if ('lType' in el.dataset) hwForm(el.value); else hwTarget(); }
    if ('lTopic' in el.dataset) hwTitle();
  });

  document.addEventListener('submit', async ev => {
    const form = ev.target.closest('form[data-form^="l-"]');
    if (!form) return;
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const kind = form.dataset.form, s = S();
    const btn = form.querySelector('button:not([type=button])');
    const errEl = form.querySelector('#l-err');
    const busy = on => { if (btn) btn.disabled = on; };
    busy(true);
    try {
      if (kind === 'l-signin') { await DB.signInEmail(fd.email, fd.password); }
      if (kind === 'l-signup') {
        if (!fd.role) throw new Error('Choose student or teacher');
        await DB.signUpEmail(fd.name, fd.email, fd.password, fd.role);
        await refresh(); X.route();
      }
      if (kind === 'l-welcome') {
        if (!fd.role) throw new Error('Choose student or teacher');
        await DB.createProfile({ name: fd.name, role: fd.role });
        await refresh(); X.toast('Welcome, ' + fd.name.split(' ')[0] + '!'); location.hash = '#/'; X.route();
      }
      if (kind === 'l-newclass') { const id = await DB.createClass(fd.name, s.profile); X.toast('Class created'); location.hash = `#/class/${id}/courses`; }
      if (kind === 'l-join') { const id = await DB.joinByCode(fd.code, s.profile); await loadMyData(); X.toast('Joined! 🎉'); location.hash = `#/class/${id}`; }
      if (kind === 'l-addstudent') {
        const u = await DB.findUserByEmail(fd.email);
        if (!u) throw new Error('No ReviseHQ account uses that email. Ask the student to sign up first, or give them the class code.');
        if (u.role !== 'student') throw new Error('That account is a teacher account.');
        if (s.cls.studentIds.includes(u.uid)) throw new Error(`${u.name} is already in this class.`);
        await DB.addStudent(s.cls.id, { ...u, email: fd.email.trim().toLowerCase() });
        X.toast(`${u.name} added ✓`); X.route();
      }
      if (kind === 'l-addcourse') {
        const c = { board: fd.board, subject: fd.subject, level: fd.level || '' };
        if (s.cls.courses.some(x => x.board === c.board && x.subject === c.subject && x.level === c.level)) throw new Error('This class already has that course.');
        await DB.updateClass(s.cls.id, { courses: [...s.cls.courses, c] }); X.toast('Course added'); X.route();
      }
      if (kind === 'l-renameclass') { await DB.updateClass(s.cls.id, { name: fd.name.trim() }); X.toast('Saved'); X.route(); }
      if (kind === 'l-newhw') {
        const course = s.cls.courses[+fd.course];
        const dueAt = new Date(fd.due).getTime();
        if (!(dueAt > Date.now())) throw new Error('Pick a due date in the future.');
        const a = { type: fd.type, course, dueAt, lockMarkSchemes: !!fd.lock, notes: (fd.notes || '').trim(), setBy: s.profile.uid };
        if (fd.type === 'topic') a.topic = fd.topic; else { if (!fd.quiz) throw new Error('Choose a quiz'); a.quizId = fd.quiz; }
        a.title = (fd.title || '').trim() || X.$('#hw-title').placeholder;
        await DB.createAssignment(s.cls.id, a);
        X.toast('Homework set ✓'); X.route();
      }
      if (kind === 'l-edithw') {
        const dueAt = new Date(fd.due).getTime();
        await DB.updateAssignment(form.dataset.c, form.dataset.a, { dueAt, lockMarkSchemes: !!fd.lock });
        X.toast('Saved'); X.route();
      }
      if (kind === 'l-bank') startBank(fd.board, fd.subject, fd.topic, fd.n);
    } catch (e) {
      console.error(e);
      const m = DB.authMessage(e);
      if (errEl) errEl.textContent = m; else X.toast(m, 'err');
    } finally { busy(false); }
  });
}

function importText(text) {
  const { questions, errors } = parseQuizText(text || '');
  const e = S().qe;
  if (questions.length) {
    if (e.questions.length === 1 && !e.questions[0].text.trim()) e.questions = [];
    e.questions.push(...questions);
  }
  redrawEditor();
  X.$('#admin-body details.import').open = true;
  X.$('#imp-result').innerHTML = `${questions.length ? `<p class="ok-text">✓ Added ${X.plural(questions.length, 'question')}.</p>` : ''}
    ${errors.length ? `<div class="imp-errs"><b>${X.plural(errors.length, 'line')} couldn't be read:</b>${errors.map(er => `<div><b>Line ${er.line}:</b> ${esc(er.message)}<code>${esc(er.source)}</code></div>`).join('')}</div>` : ''}`;
  if (questions.length && !errors.length) X.$('#imp-text').value = '';
}
function download(name, text) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'text/plain' })), download: name });
  document.body.appendChild(a); a.click(); a.remove();
}
const slugish = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'quiz';
