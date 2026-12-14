// Default sections. The admin uploader creates new boards / subjects /
// topics automatically, so this is only a starting point.

export const LEVELS = ['GCSE', 'IGCSE', 'A-Level', 'IB', 'Other'];

export const TYPES = [
  { id: 'qp', name: 'Question paper', short: 'QP' },
  { id: 'ms', name: 'Mark scheme', short: 'MS' },
  { id: 'tq', name: 'Topic questions', short: 'TQ' },
  { id: 'notes', name: 'Notes', short: 'N' },
  { id: 'other', name: 'Other', short: '•' },
];

export const SERIES = ['January', 'March', 'May', 'June', 'October', 'November'];

export const DEFAULT_TAXONOMY = {
  boards: [
    { id: 'aqa', name: 'AQA', short: 'AQA', aliases: ['aqa'] },
    { id: 'edexcel', name: 'Edexcel', short: 'EDX', aliases: ['edexcel', 'pearson'] },
    { id: 'ocr', name: 'OCR', short: 'OCR', aliases: ['ocr'] },
    { id: 'cie', name: 'Cambridge (CIE)', short: 'CIE', aliases: ['cie', 'caie', 'cambridge'] },
    { id: 'wjec', name: 'WJEC / Eduqas', short: 'WJEC', aliases: ['wjec', 'eduqas'] },
    { id: 'ib', name: 'IB', short: 'IB', aliases: ['ib'] },
  ],
  subjects: [
    {
      id: 'maths', name: 'Maths', icon: '∑', hue: 250, aliases: ['maths', 'math', 'mathematics'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'wjec'],
      topics: ['Number', 'Algebra', 'Ratio & Proportion', 'Geometry & Measures', 'Trigonometry', 'Probability', 'Statistics', 'Calculus', 'Vectors', 'Mechanics'],
    },
    {
      id: 'further-maths', name: 'Further Maths', icon: '∫', hue: 280, aliases: ['further maths', 'further mathematics', 'fm'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie'],
      topics: ['Complex Numbers', 'Matrices', 'Proof by Induction', 'Polar Coordinates', 'Hyperbolic Functions', 'Differential Equations', 'Further Mechanics', 'Further Statistics'],
    },
    {
      id: 'physics', name: 'Physics', icon: '⚛', hue: 210, aliases: ['physics', 'phys'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'wjec', 'ib'],
      topics: ['Energy', 'Electricity', 'Particle Model of Matter', 'Atomic Structure', 'Forces', 'Waves', 'Magnetism & Electromagnetism', 'Space Physics', 'Fields', 'Thermal Physics'],
    },
    {
      id: 'chemistry', name: 'Chemistry', icon: '⚗', hue: 160, aliases: ['chemistry', 'chem'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'wjec', 'ib'],
      topics: ['Atomic Structure & Periodic Table', 'Bonding & Structure', 'Quantitative Chemistry', 'Chemical Changes', 'Energy Changes', 'Rates & Equilibrium', 'Organic Chemistry', 'Chemical Analysis', 'Atmosphere', 'Using Resources'],
    },
    {
      id: 'biology', name: 'Biology', icon: '🧬', hue: 120, aliases: ['biology', 'bio'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'wjec', 'ib'],
      topics: ['Cell Biology', 'Organisation', 'Infection & Response', 'Bioenergetics', 'Homeostasis & Response', 'Inheritance & Variation', 'Evolution', 'Ecology'],
    },
    {
      id: 'computer-science', name: 'Computer Science', icon: '⌘', hue: 190, aliases: ['computer science', 'computing', 'compsci', 'cs'],
      boards: ['aqa', 'ocr', 'edexcel', 'cie'],
      topics: ['Algorithms', 'Programming', 'Data Representation', 'Computer Systems', 'Networks', 'Cyber Security', 'Databases & SQL', 'Ethics & Law'],
    },
    {
      id: 'economics', name: 'Economics', icon: '£', hue: 35, aliases: ['economics', 'econ'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'ib'],
      topics: ['Markets', 'Market Failure', 'Labour Markets', 'Macroeconomic Objectives', 'Fiscal & Monetary Policy', 'International Trade', 'Development'],
    },
    {
      id: 'geography', name: 'Geography', icon: '🌍', hue: 95, aliases: ['geography', 'geog'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie'],
      topics: ['Natural Hazards', 'Living World', 'Physical Landscapes', 'Urban Issues', 'Economic World', 'Resource Management', 'Fieldwork'],
    },
    {
      id: 'english-language', name: 'English Language', icon: '✎', hue: 0, aliases: ['english language', 'english lang', 'english'],
      boards: ['aqa', 'edexcel', 'ocr', 'cie', 'wjec'],
      topics: ['Reading – Fiction', 'Reading – Non-fiction', 'Creative Writing', 'Viewpoint Writing', 'Spoken Language'],
    },
  ].map(s => ({ ...s, topics: s.topics.map(name => ({ id: slug(name), name })) })),
};

export function slug(s) {
  return String(s).toLowerCase().trim().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'item';
}

// ── Filename auto-detection ─────────────────────────────────
// "AQA-GCSE-Physics-June-2023-Paper-1H-MS.pdf" → board, level, subject, series, year, paper, type
export function detectFromFilename(fileName, tax) {
  const base = fileName.replace(/\.[a-z0-9]+$/i, '');
  const n = ' ' + base.toLowerCase().replace(/[_\-.()[\],]+/g, ' ').replace(/\s+/g, ' ') + ' ';
  const has = a => n.includes(' ' + a + ' ');
  let rest = n; // whatever is left after removing recognised words becomes the title
  const rm = re => { rest = rest.replace(re, ' '); };
  const word = a => new RegExp(' ' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?= )', 'g');
  const out = {};

  for (const b of tax.boards) {
    const a = (b.aliases || [b.name.toLowerCase()]).find(has);
    if (a) { out.board = b.id; rm(word(a)); break; }
  }
  // longest alias first so "further maths" beats "maths"
  const subjAliases = tax.subjects.flatMap(s => (s.aliases || [s.name.toLowerCase()]).map(a => [a, s.id])).sort((a, b) => b[0].length - a[0].length);
  for (const [a, id] of subjAliases) if (has(a)) { out.subject = id; rm(word(a)); break; }

  if (has('igcse')) { out.level = 'IGCSE'; rm(/ igcse(?= )/g); }
  else if (has('gcse')) { out.level = 'GCSE'; rm(/ gcse(?= )/g); }
  else if (/ (a ?level|alevel|as level|a2) /.test(n)) { out.level = 'A-Level'; rm(/ (a ?level|alevel|as level|a2)(?= )/g); }
  else if (out.board === 'ib') out.level = 'IB';

  const y = n.match(/ (20\d\d|19\d\d) /) || n.match(/(20[0-3]\d)/);
  if (y) { out.year = y[1]; rm(new RegExp(' ' + y[1] + '(?= )', 'g')); }

  const series = [
    [/ (jun|june|summer|s\d\d)(?= )/g, 'June'], [/ (nov|november|winter|w\d\d)(?= )/g, 'November'],
    [/ (oct|october)(?= )/g, 'October'], [/ (jan|january)(?= )/g, 'January'], [/ (may)(?= )/g, 'May'], [/ (mar|march|m\d\d)(?= )/g, 'March'],
  ];
  for (const [re, s] of series) if (re.test(n)) { out.series = s; rm(re); break; }

  const pm = [/ paper ?(\d[a-z]?)(?= )/, / p(\d)(?= )/, / ([1-4][hf])(?= )/, / component ?(\d+)(?= )/];
  for (const re of pm) { const m = n.match(re); if (m) { out.paper = 'Paper ' + m[1].toUpperCase(); rm(new RegExp(re.source, 'g')); break; } }

  if (/ (ms|mark ?scheme|markscheme|marks|mark) /.test(n)) out.type = 'ms';
  else if (/ (tq|topic questions?|questions) /.test(n)) out.type = 'tq';
  else if (/ (notes|revision|summary|summaries|flashcards?) /.test(n)) out.type = 'notes';
  else if (/ (qp|question ?paper|exam|paper) /.test(n) || out.year || out.paper) out.type = 'qp';
  else out.type = 'other';
  rm(/ (qp|ms|tq|mark ?scheme|markscheme|marks|question ?paper|questions?|exam|paper|topic|notes)(?= )/g);

  // topic: any of the subject's topic names found in what's left
  const subj = tax.subjects.find(s => s.id === out.subject);
  if (subj) {
    const t = [...subj.topics].sort((a, b) => b.name.length - a.name.length)
      .find(t => rest.includes(' ' + t.name.toLowerCase().replace(/&/g, 'and') + ' ') || rest.includes(' ' + t.name.toLowerCase() + ' '));
    if (t) { out.topic = t.id; rm(word(t.name.toLowerCase())); rm(word(t.name.toLowerCase().replace(/&/g, 'and'))); }
  }

  // tidy: drop repeated words, title-case
  const seen = new Set();
  out.rest = rest.trim().split(/\s+/).filter(w => w && !seen.has(w) && seen.add(w))
    .map(w => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' ');
  out.cleanName = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return out;
}
