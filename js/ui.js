// Small helpers shared by the account features. app.js hands over its context once (setCtx).
export let X = null;
export const setCtx = ctx => { X = ctx; };
export const S = () => X.S;
export const DAY = 864e5;
export const esc = s => X.esc(s);
export const L = n => String.fromCharCode(65 + n);
export const pct = (n, d) => (d ? Math.round(100 * n / d) : 0);
export const sameSet = (a = [], b = []) => a.length === b.length && a.every(x => b.includes(x));
export const level = p => (p >= 75 ? ['Easy', 'easy'] : p >= 40 ? ['Medium', 'mid'] : ['Hard', 'hard']);
export const strength = p => (p >= 75 ? ['Strong', 'easy'] : p >= 50 ? ['OK', 'mid'] : ['Needs work', 'hard']);
export const fmtDate = ms => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const fmtDay = ms => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
export function dueText(ms) {
  const diff = ms - Date.now();
  if (diff < 0) return `Was due ${fmtDate(ms)}`;
  if (diff < 36e5) return `Due in ${Math.max(1, Math.round(diff / 6e4))} min`;
  if (diff < DAY) return `Due in ${Math.round(diff / 36e5)} h`;
  if (diff < 7 * DAY) return `Due ${new Date(ms).toLocaleDateString(undefined, { weekday: 'long' })}`;
  return `Due ${fmtDate(ms)}`;
}
export const courseName = c => [X.B(c.board)?.name || c.board, X.Sub(c.subject)?.name || c.subject, c.level].filter(Boolean).join(' · ');
export const topicLabel = (subject, t) => (t === '_full' ? 'Full past papers' : t === '_all' ? 'All papers' : !t ? 'General' : X.Top(subject, t)?.name || X.titleCase(t));
export const initials = n => (n || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
export const toLocalInput = ms => new Date(ms - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
export function nextWeek9am() { const d = new Date(Date.now() + 7 * DAY); d.setHours(9, 0, 0, 0); return d.getTime(); }

export function download(name, text, type = 'text/plain') {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.appendChild(a); a.click(); a.remove();
}
/** rows: array of arrays → CSV text (Excel-friendly, with BOM) */
export function toCSV(rows) {
  const cell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + rows.map(r => r.map(cell).join(',')).join('\r\n');
}
export const slugish = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'file';
export const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
