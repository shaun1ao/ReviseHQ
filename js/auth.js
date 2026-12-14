// Site-owner (admin) login — a password whose hash lives in config.js.
// Student / teacher accounts are separate: see db.js (Firebase).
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
