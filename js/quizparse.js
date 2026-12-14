// Turns a block of text into multiple-choice questions.
//
//   One question per line:
//   question | number of options | option 1 | … | option N | correct answer(s)
//
//   • Separate fields with  |  (recommended) or commas. With commas, put "quotes" round text that has a comma.
//   • Number of options: 2 to 6.
//   • Correct answer(s): everything after the options. Use a letter (A–F), a number (1–6) or the option's exact text.
//     Several correct answers: list them all (e.g.  | A | C   or   | A;C ).
//   • Lines starting with # are ignored, as are blank lines.

export const TEMPLATE = `# ReviseHQ quiz template — one question per line
# question | number of options | option 1 | option 2 | … | correct answer(s)
What is the unit of force? | 4 | Newton | Joule | Watt | Pascal | A
Which of these are vector quantities? | 4 | Speed | Velocity | Force | Mass | B | C
Which particle has a negative charge? | 3 | Proton | Neutron | Electron | C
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
    const f = splitLine(line).filter((x, j, a) => !(x === '' && j === a.length - 1));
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
    questions.push({ text: qText, options: opts.map((o, j) => ({ text: o, correct: correct.has(j) })) });
  });
  return { questions, errors };
}

/** Questions back to text (for "Export as text"). */
export function quizToText(questions) {
  const clean = s => s.replace(/\|/g, '/');
  return questions.map(q => [clean(q.text), q.options.length, ...q.options.map(o => clean(o.text)),
    ...q.options.map((o, i) => (o.correct ? String.fromCharCode(65 + i) : null)).filter(Boolean)].join(' | ')).join('\n') + '\n';
}
