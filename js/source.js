// Loads the list of files. Prefers papers.json (built by the GitHub Action
// on every push — no rate limits), falls back to the GitHub API.
import { config } from './config.js';
import { parsePath } from './paths.js';

export async function loadPapers() {
  let files = null, source = 'none', generatedAt = null;
  try {
    const r = await fetch('papers.json', { cache: 'no-cache' });
    if (r.ok) { const j = await r.json(); files = j.files; generatedAt = j.generatedAt; source = 'index'; }
  } catch { /* not built yet */ }

  const g = config.github;
  if (!files && g.owner && g.repo) {
    const r = await fetch(`https://api.github.com/repos/${g.owner}/${g.repo}/git/trees/${g.branch}?recursive=1`);
    if (!r.ok) throw new Error(`GitHub API: ${r.status} ${r.statusText}`);
    const j = await r.json();
    files = j.tree.filter(t => t.type === 'blob').map(t => ({ path: t.path, size: t.size }));
    source = 'github-api';
  }
  const papers = (files || []).map(f => parsePath(f.path, f.size)).filter(Boolean);
  const overrides = await loadOverrides(source);
  return { papers, overrides, source, generatedAt };
}

// overrides.json = your edits (display names, combined rows, hidden papers…)
async function loadOverrides(source) {
  const g = config.github;
  const urls = ['overrides.json'];
  if (source === 'github-api' && g.owner) urls.push(`https://raw.githubusercontent.com/${g.owner}/${g.repo}/${g.branch}/overrides.json`);
  for (const u of urls) {
    try { const r = await fetch(u, { cache: 'no-cache' }); if (r.ok) return (await r.json()).papers || {}; } catch { }
  }
  return {};
}

let viaApi = false;
export function setSource(src) { viaApi = src === 'github-api'; }

export function fileUrl(path) {
  const enc = path.split('/').map(encodeURIComponent).join('/');
  if (config.fileBaseUrl) return config.fileBaseUrl.replace(/\/$/, '') + '/' + enc;
  const g = config.github;
  // Site not hosted next to the files → use jsDelivr's free GitHub CDN
  if (viaApi && g.owner) return `https://cdn.jsdelivr.net/gh/${g.owner}/${g.repo}@${g.branch}/${enc}`;
  return enc;
}

const gh = () => `https://github.com/${config.github.owner}/${config.github.repo}`;
export const hasRepo = () => !!(config.github.owner && config.github.repo);
export const githubUploadUrl = dir => `${gh()}/upload/${config.github.branch}/${dir}`;
export const githubTreeUrl = dir => `${gh()}/tree/${config.github.branch}/${dir}`;
export const githubBlobUrl = path => `${gh()}/blob/${config.github.branch}/${path}`;
