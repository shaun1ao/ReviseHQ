// Turns a block of text into multiple-choice questions.
//
//   One question per line:
//   question | number of options | option 1 | … | option N | correct answer(s)
//
//   • Separate fields with  |  (recommended) or commas. With commas, put "quotes" round text that has a comma.
//   • Number of options: 2 to 6.
//   • Correct answer(s): everything after the options. Use a letter (A–F), a number (1–6) or the option's exact text.
//     Several correct answers: list them all (e.g.  | A | C   or   | A;C ).
//   • Optional extras anywhere after the question:  why: explanation shown after answering   topic: energy
//   • Maths: write LaTeX between dollar signs, e.g.  $\frac{1}{2}mv^2$
//   • Lines starting with # are ignored, as are blank lines.
//   • Several quizzes in one file (bulk import): start each with a header line
//       ## Quiz title | board | subject | level | topic

export const TEMPLATE = `# ReviseHQ quiz template — one question per line
# question | number of options | option 1 | option 2 | … | correct answer(s)
What is the unit of force? | 4 | Newton | Joule | Watt | Pascal | A
Which of these are vector quantities? | 4 | Speed | Velocity | Force | Mass | B | C
Which particle has a negative charge? | 3 | Proton | Neutron | Electron | C | why: Electrons carry a charge of −1
Kinetic energy of 2 kg at 3 m/s? | 4 | 3 J | 6 J | 9 J | 18 J | C | why: $E_k = \\frac{1}{2}mv^2 = \\frac{1}{2}(2)(3^2) = 9$ J | topic: energy
"Is sound a transverse wave, a longitudinal wave, or neither?", 3, Transverse, Longitudinal, Neither, B
`;

function splitLine(line) {
  if (line.includes('|')) return line.split('|').map(s => s.trim());
  // CSV with optional "quoted, fields"
  const out = []; let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && !cur.trim()) { q = true; cur = ''; }
    else if (ch === ',') { out.push(cur.trim()); cur = ''; }
    else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** → { questions: [{text, options:[{text, correct}]}], errors: [{line, message, source}] } */
export function parseQuizText(text) {
  const questions = [], errors = [];
  text.replace(/\r/g, '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#')) return;
    const err = message => errors.push({ line: i + 1, message, source: line });
    let why = '', topic = '';
    const f = splitLine(line).filter((x, j, a) => !(x === '' && j === a.length - 1)).filter(x => {
      const m = x.match(/^(why|explanation|topic)\s*:\s*(.*)$/i);
      if (!m) return true;
      if (m[1].toLowerCase() === 'topic') topic = m[2].trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      else why = m[2].trim();
      return false;
    });
    if (f.length < 4) return err('Too few parts — need: question | number of options | options… | correct answer');
    const [qText, nRaw, ...rest] = f;
    const n = parseInt(nRaw, 10);
    if (!qText) return err('The question is empty');
    if (!(n >= 2 && n <= 6)) return err(`Number of options must be 2–6 (got “${nRaw}”)`);
    if (rest.length < n + 1) return err(`Expected ${n} options and then the correct answer — found only ${rest.length} parts after the number`);
    const opts = rest.slice(0, n);
    if (opts.some(o => !o)) return err('One of the options is empty');
    const correctTokens = rest.slice(n).flatMap(x => x.split(/\s*[;&/]\s*|\s+and\s+/i)).map(x => x.trim()).filter(Boolean);
    if (!correctTokens.length) return err('No correct answer given');
    const correct = new Set();
    for (const t of correctTokens) {
      let idx = -1;
      if (/^[A-Fa-f]$/.test(t)) idx = t.toUpperCase().charCodeAt(0) - 65;
      else if (/^[1-6]$/.test(t)) idx = +t - 1;
      else idx = opts.findIndex(o => o.toLowerCase() === t.toLowerCase());
      if (idx < 0 || idx >= n) return err(`Correct answer “${t}” doesn't match an option (use A–${String.fromCharCode(64 + n)}, 1–${n} or the option text)`);
      correct.add(idx);
    }
    questions.push({ text: qText, options: opts.map((o, j) => ({ text: o, correct: correct.has(j) })), why, topic });
  });
  return { questions, errors };
}

/** Questions back to text (for "Export as text"). */
export function quizToText(questions) {
  const clean = s => s.replace(/\|/g, '/');
  return questions.map(q => [clean(q.text), q.options.length, ...q.options.map(o => clean(o.text)),
    ...q.options.map((o, i) => (o.correct ? String.fromCharCode(65 + i) : null)).filter(Boolean),
    ...(q.why ? ['why: ' + clean(q.why)] : []), ...(q.topic ? ['topic: ' + q.topic] : [])].join(' | ')).join('\n') + '\n';
}

export const BULK_TEMPLATE = `# ReviseHQ bulk quiz import — several quizzes in one file
# Start each quiz with:  ## title | board | subject | level | topic   (only the title is required)
# then one question per line, exactly like the single-quiz format.

## Forces basics | aqa | physics | GCSE | forces
What is the unit of force? | 4 | Newton | Joule | Watt | Pascal | A | why: 1 N accelerates 1 kg at 1 m/s²
Which of these are vectors? | 4 | Speed | Velocity | Force | Mass | B | C

## Energy stores | aqa | physics | GCSE | energy
Energy in a stretched spring is… | 4 | Elastic potential | Kinetic | Thermal | Chemical | A
`;

/** Several quizzes in one text → [{title, board, subject, level, topic, questions, errors, line}] */
export function parseBulk(text) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out = [];
  let cur = null, buf = [];
  const flush = () => { if (!cur) return; const r = parseQuizText(buf.join('\n')); cur.questions = r.questions; cur.errors = r.errors.map(e => ({ ...e, line: e.line + cur.line })); out.push(cur); };
  lines.forEach((raw, i) => {
    const m = raw.trim().match(/^##\s*(.+)$/);
    if (m) {
      flush();
      const [title, board = '', subject = '', level = '', topic = ''] = m[1].split('|').map(x => x.trim());
      cur = { title, board, subject, level, topic, line: i + 1 }; buf = [];
    } else if (cur) buf.push(raw);
    else buf.push('');
  });
  flush();
  return out;
}
