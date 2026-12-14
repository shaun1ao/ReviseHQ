// The folder structure IS the database.
//
//   papers/<board>/<subject>/<level>/<topic | full-papers>/<file>
//
//   file = <year>-<series>-paper-<n>-<type>.pdf      e.g. 2023-june-paper-1h-ms.pdf
//        = <name>-<type>.pdf                          e.g. energy-set-1-tq.pdf
//   type = qp | ms | tq | notes | other
//
// Any new folder you create becomes a new board / subject / topic on the site.

import { config } from './config.js';
import { SERIES, TYPES, slug } from './taxonomy.js';

export const FULL = 'full-papers';
export const LEVEL_SLUG = { 'GCSE': 'gcse', 'IGCSE': 'igcse', 'A-Level': 'a-level', 'IB': 'ib', 'Other': 'other' };
const SLUG_LEVEL = Object.fromEntries(Object.entries(LEVEL_SLUG).map(([k, v]) => [v, k]));
const TYPE_IDS = TYPES.map(t => t.id);
const FILE_EXT = /\.(pdf|png|jpe?g|webp|docx?|pptx?)$/i;

export function titleCase(s) {
  const small = new Set(['and', 'of', 'the', 'in', 'on', 'for', 'to', 'a']);
  return s.split('-').filter(Boolean).map((w, i) => (i && small.has(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ').replace(/ and /g, ' & ');
}

export const levelFromSlug = s => SLUG_LEVEL[s] || titleCase(s);

/** Build the file name for a paper's details. */
export function fileNameFor(m, ext = 'pdf') {
  const parts = [m.year, m.series, m.paper, m.label].filter(Boolean).map(slug).join('-').split('-')
    .filter(t => t && !TYPE_IDS.includes(t)); // never "…-qp-qp.pdf"
  const base = parts.join('-') || 'resource';
  return `${base}-${m.type || 'other'}.${ext.toLowerCase()}`;
}

/** Full folder + file path for a set of details (slugs for board/subject/topic). */
export function buildPath(m, ext) {
  const segs = [config.papersDir, m.board, m.subject, LEVEL_SLUG[m.level] || slug(m.level || ''), m.topic || FULL];
  const dir = segs.join('/');
  const file = fileNameFor(m, ext);
  return { segs, dir, file, path: `${dir}/${file}` };
}

/** Turn a repo path back into paper details. Returns null for non-paper files. */
export function parsePath(path, size = 0) {
  if (!path.startsWith(config.papersDir + '/') || !FILE_EXT.test(path)) return null;
  const segs = path.slice(config.papersDir.length + 1).split('/');
  const fileName = segs.pop();
  if (segs.some(s => s.startsWith('.') || s.startsWith('_'))) return null;
  const [board, subject, level = 'other', topic = FULL] = segs;
  if (!board || !subject) return null;

  const ext = fileName.match(FILE_EXT)[1].toLowerCase();
  let toks = fileName.replace(FILE_EXT, '').toLowerCase().split(/[-_ ]+/).filter(Boolean);
  let type = 'other';
  if (TYPE_IDS.includes(toks[toks.length - 1])) type = toks.pop();
  else if (toks.join('-').match(/mark-?scheme/)) type = 'ms';
  // drop stray type words and repeated words ("energy-energy-higher-ms-ms")
  toks = toks.filter(t => !['qp', 'ms', 'markscheme'].includes(t)).filter((t, i, a) => t !== a[i - 1]);
  // Same folder + same name apart from the type ⇒ question paper & mark scheme pair up
  const stem = segs.join('/') + '/' + toks.join('-');

  let year = '', series = '', paper = '';
  if (/^(19|20)\d\d$/.test(toks[0])) year = toks.shift();
  const ser = SERIES.find(s => s.toLowerCase() === toks[0] || s.toLowerCase().slice(0, 3) === toks[0]);
  if (ser) { series = ser; toks.shift(); }
  if (!year && /^(19|20)\d\d$/.test(toks[0])) year = toks.shift();
  if (toks[0] === 'paper' && toks[1]) { paper = 'Paper ' + toks[1].toUpperCase(); toks.splice(0, 2); }
  const rest = toks.length ? titleCase(toks.join('-')) : '';
  const head = [series, year, paper].filter(Boolean).join(' ');
  const label = head && rest ? `${head} – ${rest}` : head || rest || fileName;

  const mime = ext === 'pdf' ? 'application/pdf' : /png|jpe?g|webp/.test(ext) ? 'image/' + ext.replace('jpg', 'jpeg') : 'application/octet-stream';
  return {
    id: path, path, fileName, size, mime,
    board, subject, level: levelFromSlug(level), levelSlug: level,
    topic: topic === FULL ? '' : topic,
    year, series, paper, type, label, stem,
  };
}
