// Talks to your repo through the GitHub API using a fine-grained access token
// that YOU paste into the admin page. It is stored only in this browser.
// Used to: save edits (overrides.json), upload papers, delete papers.
import { config } from './config.js';

const KEY = 'rhq-gh-token';
export const OVERRIDES_FILE = 'overrides.json';

export const getToken = () => localStorage.getItem(KEY) || '';
export const setToken = t => localStorage.setItem(KEY, t.trim());
export const clearToken = () => localStorage.removeItem(KEY);
export const connected = () => !!getToken();

async function api(path, opts = {}) {
  const { owner, repo } = config.github;
  if (!owner || !repo) throw new Error('Set github.owner and github.repo in js/config.js first');
  const r = await fetch(`https://api.github.com/repos/${owner}/${repo}${path}`, {
    ...opts,
    headers: { Authorization: `Bearer ${getToken()}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
  });
  if (r.status === 404 && opts.allow404) return null;
  if (!r.ok) {
    let msg = `${r.status} ${r.statusText}`;
    try { msg = (await r.json()).message || msg; } catch { }
    if (r.status === 401) msg = 'Token not accepted — it may have expired. Reconnect GitHub.';
    if (r.status === 403 || r.status === 404) msg += ' — check the token has Contents: Read & write on this repo.';
    throw new Error(msg);
  }
  return r.status === 204 ? null : r.json();
}

const enc = p => p.split('/').map(encodeURIComponent).join('/');
const ref = () => `?ref=${encodeURIComponent(config.github.branch)}`;

function bytesToB64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
const textToB64 = s => bytesToB64(new TextEncoder().encode(s));
const b64ToText = b => new TextDecoder().decode(Uint8Array.from(atob(b.replace(/\n/g, '')), c => c.charCodeAt(0)));

/** Checks the token can write to the repo. */
export async function testConnection() {
  const repo = await api('');
  if (!repo.permissions?.push) throw new Error('This token can read but not write. Give it Contents: Read & write.');
  return repo.full_name;
}

async function getSha(path) {
  const f = await api(`/contents/${enc(path)}${ref()}`, { allow404: true });
  return f?.sha;
}

async function put(path, b64, message, sha) {
  return api(`/contents/${enc(path)}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content: b64, branch: config.github.branch, ...(sha ? { sha } : {}) }),
  });
}

/** Upload (or replace) a file. */
export async function uploadFile(path, file) {
  const b64 = bytesToB64(new Uint8Array(await file.arrayBuffer()));
  const sha = await getSha(path);
  return put(path, b64, `${sha ? 'Replace' : 'Add'} ${path}`, sha);
}

export async function deleteFile(path) {
  const sha = await getSha(path);
  if (!sha) return;
  await api(`/contents/${enc(path)}`, { method: 'DELETE', body: JSON.stringify({ message: `Delete ${path}`, sha, branch: config.github.branch }) });
}

/**
 * Apply edits to overrides.json. Reads the latest copy first so nothing is lost.
 * patch: { [paperPath]: {fields…} | null }   (null = remove all edits for that paper)
 */
export async function saveOverrides(patch) {
  const f = await api(`/contents/${OVERRIDES_FILE}${ref()}`, { allow404: true });
  const data = f ? JSON.parse(b64ToText(f.content)) : { papers: {} };
  data.papers ||= {};
  for (const [path, p] of Object.entries(patch)) {
    if (p === null) { delete data.papers[path]; continue; }
    const merged = { ...(data.papers[path] || {}), ...p };
    for (const k of Object.keys(merged)) if (merged[k] === undefined || merged[k] === null) delete merged[k];
    if (Object.keys(merged).length) data.papers[path] = merged; else delete data.papers[path];
  }
  data.updatedAt = new Date().toISOString();
  await put(OVERRIDES_FILE, textToB64(JSON.stringify(data, null, 1) + '\n'), `Update paper details (${Object.keys(patch).length})`, f?.sha);
  return data;
}
