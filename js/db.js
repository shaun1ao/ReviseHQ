// Every Firebase call lives here. Views in app.js never touch the SDK directly.
//
// Firestore layout
//   users/{uid}                         name, email, role ('teacher' | 'student')
//   userLookup/{email}                  uid, name, role  → lets teachers add a student by exact email
//   admins/{uid}                        created by hand in the Firebase console (site owner)
//   classes/{cid}                       name, teacherId, code, courses[], studentIds[], roster{uid:{name,email}}
//   classCodes/{code}                   classId           → join by code
//   classes/{cid}/assignments/{aid}     type 'topic'|'quiz', course, topic, quizId, title, dueAt, lockMarkSchemes
//   …/assignments/{aid}/submissions/{uid}   one per student (done flag or quiz answers + score)
//   quizzes/{qid}                       title, board, subject, level, topic, ownerId ('' = site quiz, else a teacher's own),
//                                       questions[{text, options[], multi, topic}]
//   quizKeys/{qid}                      answers{"i":[…]}, why{"i": explanation}  (kept apart from the questions)
//   users/{uid}/progress/main           papers{rowKey:{at,score,max}}, mistakes{"qid~i":{…}}, days{date:n}, answered, correct, quizzes, perfect
//   siteStats/counters                  papers{path:n}, quizzes{qid:n}  (opens / completions, for the admin Stats tab)
import { firebaseConfig } from './firebase-config.js';

const V = 'https://www.gstatic.com/firebasejs/10.12.2';
let A, F, auth, db;

export async function initFirebase() {
  const [{ initializeApp }, a, f] = await Promise.all([
    import(`${V}/firebase-app.js`), import(`${V}/firebase-auth.js`), import(`${V}/firebase-firestore.js`),
  ]);
  A = a; F = f;
  const app = initializeApp(firebaseConfig);
  auth = A.getAuth(app);
  db = F.getFirestore(app);
}

const d = (...p) => F.doc(db, ...p);
const c = (...p) => F.collection(db, ...p);
const data = s => (s.exists() ? { id: s.id, ...s.data() } : null);
const all = s => s.docs.map(x => ({ id: x.id, ...x.data() }));
const now = () => Date.now();

// ── Auth ─────────────────────────────────────────────────────
export const currentUser = () => auth.currentUser;
export const onUser = cb => A.onAuthStateChanged(auth, cb);
export const signOutUser = () => A.signOut(auth);
export const resetPassword = email => A.sendPasswordResetEmail(auth, email);
export const signInEmail = (email, pw) => A.signInWithEmailAndPassword(auth, email, pw);
export async function signInGoogle() {
  const provider = new A.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return A.signInWithPopup(auth, provider);
}
export async function signUpEmail(name, email, pw, role) {
  const { user } = await A.createUserWithEmailAndPassword(auth, email, pw);
  await A.updateProfile(user, { displayName: name });
  return createProfile({ name, role });
}

/** Friendly messages for Firebase error codes. */
export function authMessage(e) {
  const m = {
    'auth/invalid-credential': 'Email or password is wrong.',
    'auth/wrong-password': 'Email or password is wrong.',
    'auth/user-not-found': 'No account with that email.',
    'auth/email-already-in-use': 'An account with that email already exists — sign in instead.',
    'auth/weak-password': 'Password needs at least 6 characters.',
    'auth/invalid-email': 'That email address doesn\'t look right.',
    'auth/popup-closed-by-user': 'Google sign-in was closed.',
    'auth/unauthorized-domain': 'This website isn\'t allowed to use Google sign-in yet — add it under Firebase → Authentication → Settings → Authorised domains.',
    'auth/operation-not-allowed': 'This sign-in method is switched off — enable it in Firebase → Authentication → Sign-in method.',
    'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
    'permission-denied': 'You don\'t have permission to do that.',
  };
  return m[e?.code] || (e?.message || String(e)).replace('Firebase: ', '');
}

// ── Profiles ─────────────────────────────────────────────────
export const getProfile = async uid => data(await F.getDoc(d('users', uid)));
export async function createProfile({ name, role }) {
  const u = auth.currentUser;
  const email = (u.email || '').toLowerCase();
  const profile = { uid: u.uid, name: name.trim(), email, role, createdAt: now() };
  const b = F.writeBatch(db);
  b.set(d('users', u.uid), profile);
  if (email) b.set(d('userLookup', email), { uid: u.uid, name: profile.name, role });
  await b.commit();
  return profile;
}
export async function isAdmin(uid) {
  try { return (await F.getDoc(d('admins', uid))).exists(); } catch { return false; }
}

// ── Classes ──────────────────────────────────────────────────
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => CODE_CHARS[b % CODE_CHARS.length]).join('');
async function freeCode() {
  for (let i = 0; i < 8; i++) { const code = makeCode(); if (!(await F.getDoc(d('classCodes', code))).exists()) return code; }
  throw new Error('Could not make a class code — try again');
}

export async function createClass(name, teacher) {
  const ref = F.doc(c('classes'));
  const code = await freeCode();
  const b = F.writeBatch(db);
  b.set(ref, { name: name.trim(), teacherId: teacher.uid, teacherName: teacher.name, code, courses: [], studentIds: [], roster: {}, createdAt: now() });
  b.set(d('classCodes', code), { classId: ref.id });
  await b.commit();
  return ref.id;
}
export const getClass = async id => data(await F.getDoc(d('classes', id)));
export async function teacherClasses(uid) { return all(await F.getDocs(F.query(c('classes'), F.where('teacherId', '==', uid)))); }
export async function studentClasses(uid) { return all(await F.getDocs(F.query(c('classes'), F.where('studentIds', 'array-contains', uid)))); }
export const updateClass = (id, patch) => F.updateDoc(d('classes', id), patch);

export async function deleteClass(cls) {
  for (const a of await listAssignments(cls.id)) await deleteAssignment(cls.id, a.id);
  const b = F.writeBatch(db);
  b.delete(d('classCodes', cls.code));
  b.delete(d('classes', cls.id));
  await b.commit();
}

export async function newClassCode(cls) {
  const code = await freeCode();
  const b = F.writeBatch(db);
  b.delete(d('classCodes', cls.code));
  b.set(d('classCodes', code), { classId: cls.id });
  b.update(d('classes', cls.id), { code });
  await b.commit();
  return code;
}

export async function joinByCode(rawCode, me) {
  const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const s = await F.getDoc(d('classCodes', code));
  if (!s.exists()) throw new Error('No class has that code. Check it with your teacher.');
  const classId = s.data().classId;
  try { if (await getClass(classId)) return classId; } catch { /* not a member yet — expected */ }
  await F.updateDoc(d('classes', classId), {
    studentIds: F.arrayUnion(me.uid),
    [`roster.${me.uid}`]: { name: me.name, email: me.email || '' },
  });
  return classId;
}

export async function findUserByEmail(email) {
  return data(await F.getDoc(d('userLookup', email.trim().toLowerCase())));
}
export async function addStudent(classId, student) {
  await F.updateDoc(d('classes', classId), {
    studentIds: F.arrayUnion(student.uid),
    [`roster.${student.uid}`]: { name: student.name, email: student.email || '' },
  });
}
export async function removeStudent(classId, uid) {
  await F.updateDoc(d('classes', classId), { studentIds: F.arrayRemove(uid), [`roster.${uid}`]: F.deleteField() });
}

// ── Assignments ──────────────────────────────────────────────
export async function listAssignments(classId) {
  return all(await F.getDocs(c('classes', classId, 'assignments'))).sort((a, b) => a.dueAt - b.dueAt);
}
export const getAssignment = async (cid, aid) => data(await F.getDoc(d('classes', cid, 'assignments', aid)));
export async function createAssignment(classId, a) {
  const ref = await F.addDoc(c('classes', classId, 'assignments'), { ...a, createdAt: now() });
  return ref.id;
}
export const updateAssignment = (cid, aid, patch) => F.updateDoc(d('classes', cid, 'assignments', aid), patch);
export async function deleteAssignment(cid, aid) {
  const subs = await F.getDocs(c('classes', cid, 'assignments', aid, 'submissions'));
  await Promise.all(subs.docs.map(x => F.deleteDoc(x.ref)));
  await F.deleteDoc(d('classes', cid, 'assignments', aid));
}
/** Teacher: clear a student's hand-in so they can do it again. */
export const resetSubmission = (cid, aid, uid) => F.deleteDoc(d('classes', cid, 'assignments', aid, 'submissions', uid));

export const getSubmission = async (cid, aid, uid) => data(await F.getDoc(d('classes', cid, 'assignments', aid, 'submissions', uid)));
export const listSubmissions = async (cid, aid) => all(await F.getDocs(c('classes', cid, 'assignments', aid, 'submissions')));
export async function submit(cid, aid, sub) {
  const ref = d('classes', cid, 'assignments', aid, 'submissions', sub.uid);
  if ((await F.getDoc(ref)).exists()) throw new Error('You have already handed this in.');
  await F.setDoc(ref, { ...sub, submittedAt: now() });
}

// ── Quizzes ──────────────────────────────────────────────────
export async function listQuizzes() { return all(await F.getDocs(c('quizzes'))); }
export const getQuiz = async id => data(await F.getDoc(d('quizzes', id)));
export const getQuizKey = async id => data(await F.getDoc(d('quizKeys', id)));
/** quiz = {title, …, questions:[{text, options:[{text, correct}]}]} → split into public questions + key. */
export async function saveQuiz(id, quiz) {
  const ref = id ? d('quizzes', id) : F.doc(c('quizzes'));
  const questions = quiz.questions.map(q => ({
    text: q.text.trim(),
    options: q.options.map(o => o.text.trim()),
    multi: q.options.filter(o => o.correct).length > 1,
    topic: q.topic || '',
  }));
  const why = Object.fromEntries(quiz.questions.map((q, i) => [String(i), (q.why || '').trim()]).filter(([, w]) => w));
  const answers = quiz.questions.map(q => q.options.map((o, i) => (o.correct ? i : -1)).filter(i => i >= 0));
  const meta = {
    title: quiz.title.trim(), description: (quiz.description || '').trim(),
    board: quiz.board || '', subject: quiz.subject || '', level: quiz.level || '', topic: quiz.topic || '',
    published: !!quiz.published, count: questions.length, updatedAt: now(),
    ownerId: quiz.ownerId || '', ownerName: quiz.ownerName || '',
  };
  const b = F.writeBatch(db);
  b.set(ref, { ...meta, questions, ...(id ? {} : { createdAt: now() }) }, { merge: true });
  // Firestore can't store nested arrays → answers as a map of strings
  b.set(d('quizKeys', ref.id), { answers: Object.fromEntries(answers.map((a, i) => [String(i), a])), why });
  await b.commit();
  return ref.id;
}
export async function deleteQuiz(id) {
  const b = F.writeBatch(db);
  b.delete(d('quizzes', id));
  b.delete(d('quizKeys', id));
  await b.commit();
}
/** answers map → array of arrays */
export const keyToArray = (key, n) => Array.from({ length: n }, (_, i) => key?.answers?.[String(i)] || []);

/** All quizzes a set of questions came from → {qid: keyDoc} */
export async function getKeys(ids) {
  const out = {};
  await Promise.all([...new Set(ids)].map(async id => { out[id] = await getQuizKey(id).catch(() => null); }));
  return out;
}

// ── Personal progress (papers done, mistakes, streak days) ───
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
export const todayKey = today;
const prog = uid => d('users', uid, 'progress', 'main');
export const getProgress = async uid => data(await F.getDoc(prog(uid))) || {};

export async function setPaper(uid, key, val) {
  if (val) await F.setDoc(prog(uid), { papers: { [key]: val }, days: { [today()]: F.increment(1) } }, { merge: true });
  else await F.updateDoc(prog(uid), new F.FieldPath('papers', key), F.deleteField());
}
/** results: [{quizId, i, correct}] — counts towards totals/streak and keeps the mistakes list up to date. */
export async function recordAnswers(uid, results, { count = true, mistakes = true } = {}) {
  const right = results.filter(r => r.correct).length;
  await F.setDoc(prog(uid), count ? {
    answered: F.increment(results.length), correct: F.increment(right), quizzes: F.increment(1),
    perfect: F.increment(results.length && right === results.length ? 1 : 0), days: { [today()]: F.increment(1) },
  } : { days: { [today()]: F.increment(1) } }, { merge: true });
  if (!mistakes) return;
  const args = results.flatMap(r => [new F.FieldPath('mistakes', `${r.quizId}~${r.i}`), r.correct ? F.deleteField() : { quizId: r.quizId, i: r.i, at: now() }]);
  if (args.length) await F.updateDoc(prog(uid), ...args);
}
export const clearMistake = (uid, k) => F.updateDoc(prog(uid), new F.FieldPath('mistakes', k), F.deleteField());

// ── Site stats (admin) ───────────────────────────────────────
export const bump = (kind, key) => F.setDoc(d('siteStats', 'counters'), { [kind]: { [key]: F.increment(1) } }, { merge: true }).catch(() => {});
export const getCounters = async () => data(await F.getDoc(d('siteStats', 'counters'))) || {};
export const listUsers = async () => all(await F.getDocs(c('users')));
export const listAllClasses = async () => all(await F.getDocs(c('classes')));
