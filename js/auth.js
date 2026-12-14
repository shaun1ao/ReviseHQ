// Admin login. Password (hash in config.js) by default, Firebase Auth if configured.
// Note: the admin area only *plans* uploads — the real write-protection is your
// GitHub account, since only you can push to the repo.
import { config } from './config.js';

const SESSION = 'pv-admin-session';
const LOCAL_HASH = 'pv-admin-hash';

export async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('revisehq:' + text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

export async function createAuth() {
  if (config.firebase?.apiKey) return firebaseAuth();

  const listeners = new Set();
  const hash = () => config.adminPasswordHash || localStorage.getItem(LOCAL_HASH);
  const user = () => (sessionStorage.getItem(SESSION) ? { email: 'Admin' } : null);
  const emit = () => listeners.forEach(cb => cb(user()));
  return {
    mode: 'password',
    needsSetup: () => !hash(),
    hashInConfig: () => !!config.adminPasswordHash,
    async setup(password) {
      const h = await sha256(password);
      localStorage.setItem(LOCAL_HASH, h);
      sessionStorage.setItem(SESSION, '1');
      emit();
      return h;
    },
    async signIn(_email, password) {
      if ((await sha256(password)) !== hash()) throw new Error('Wrong password');
      sessionStorage.setItem(SESSION, '1');
      emit();
    },
    async signOut() { sessionStorage.removeItem(SESSION); emit(); },
    onAuth(cb) { listeners.add(cb); cb(user()); },
  };
}

async function firebaseAuth() {
  const FB = 'https://www.gstatic.com/firebasejs/10.12.2';
  const [{ initializeApp }, A] = await Promise.all([import(`${FB}/firebase-app.js`), import(`${FB}/firebase-auth.js`)]);
  const auth = A.getAuth(initializeApp(config.firebase));
  const allowed = u => !!u && (!config.adminEmails.length || config.adminEmails.map(e => e.toLowerCase()).includes((u.email || '').toLowerCase()));
  return {
    mode: 'firebase',
    needsSetup: () => false,
    hashInConfig: () => true,
    async signIn(email, password) {
      const { user } = await A.signInWithEmailAndPassword(auth, email, password);
      if (!allowed(user)) { await A.signOut(auth); throw new Error('This account is not an admin.'); }
    },
    signOut: () => A.signOut(auth),
    onAuth(cb) { A.onAuthStateChanged(auth, u => cb(allowed(u) ? { email: u.email } : null)); },
  };
}
