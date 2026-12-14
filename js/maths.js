// Maths in quizzes: LaTeX between $…$ is drawn with KaTeX (loaded only when a page has some),
// plus an on-screen maths keyboard for writing questions.
const K = 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist';
let loading;
function loadKatex() {
  if (window.renderMathInElement) return Promise.resolve();
  loading ||= new Promise((ok, fail) => {
    const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: `${K}/katex.min.css` });
    document.head.appendChild(css);
    const js = src => new Promise((r, f) => document.head.appendChild(Object.assign(document.createElement('script'), { src, onload: r, onerror: f })));
    js(`${K}/katex.min.js`).then(() => js(`${K}/contrib/auto-render.min.js`)).then(ok, fail);
  });
  return loading;
}
const OPTS = {
  delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }],
  throwOnError: false, ignoredClasses: ['no-math'],
};
const hasMath = t => /\$[^$]+\$|\\\(/.test(t || '');
export function renderMath(el) {
  if (!el || !hasMath(el.textContent)) return;
  loadKatex().then(() => window.renderMathInElement(el, OPTS)).catch(() => {});
}
/** Re-render maths whenever the page content changes. */
export function watchMath(...roots) {
  let t;
  const run = () => roots.forEach(renderMath);
  const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(run, 40); });
  roots.forEach(r => r && mo.observe(r, { childList: true, subtree: true }));
}

// ── Maths keyboard ───────────────────────────────────────────
// ▮ marks where the cursor goes after inserting.
const PADS = {
  Basic: [
    ['a/b', '\\frac{▮}{}', 'Fraction'], ['x²', '^{2}▮', 'Squared'], ['xⁿ', '^{▮}', 'Power'], ['xₙ', '_{▮}', 'Subscript'],
    ['√', '\\sqrt{▮}', 'Square root'], ['ⁿ√', '\\sqrt[▮]{}', 'nth root'], ['×', '\\times ▮'], ['÷', '\\div ▮'], ['±', '\\pm ▮'],
    ['=', '= ▮'], ['≠', '\\neq ▮'], ['≈', '\\approx ▮'], ['<', '< ▮'], ['>', '> ▮'], ['≤', '\\leq ▮'], ['≥', '\\geq ▮'],
    ['( )', '\\left(▮\\right)', 'Brackets'], ['|x|', '\\left|▮\\right|', 'Modulus'], ['°', '^{\\circ}▮', 'Degrees'], ['π', '\\pi ▮'], ['∞', '\\infty ▮'],
    ['×10ⁿ', '\\times 10^{▮}', 'Standard form'], ['%', '\\% ▮'], ['∝', '\\propto ▮', 'Proportional to'],
  ],
  Greek: ['alpha', 'beta', 'gamma', 'delta', 'Delta', 'epsilon', 'theta', 'lambda', 'mu', 'pi', 'rho', 'sigma', 'Sigma', 'tau', 'phi', 'omega', 'Omega']
    .map(g => [{ alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ', tau: 'τ', phi: 'φ', omega: 'ω', Omega: 'Ω' }[g], `\\${g} ▮`]),
  Algebra: [
    ['sin', '\\sin ▮'], ['cos', '\\cos ▮'], ['tan', '\\tan ▮'], ['sin⁻¹', '\\sin^{-1} ▮'], ['log', '\\log_{▮}'], ['ln', '\\ln ▮'], ['eˣ', 'e^{▮}'],
    ['x̄', '\\bar{▮}', 'Mean'], ['Σ', '\\sum_{▮}^{}', 'Sum'], ['∫', '\\int_{▮}^{}', 'Integral'], ['dy/dx', '\\frac{dy}{dx}▮'], ['f(x)', 'f(▮)'],
    ['→', '\\to ▮'], ['⇒', '\\Rightarrow ▮'], ['∴', '\\therefore ▮'], ['vec', '\\vec{▮}', 'Vector'], ['()ₙ', '\\binom{▮}{}', 'Choose'], ['!', '! ▮'],
  ],
  Science: [
    ['m/s', '\\text{m/s}▮'], ['m/s²', '\\text{m/s}^2▮'], ['kg', '\\text{kg}▮'], ['N', '\\text{N}▮'], ['J', '\\text{J}▮'], ['W', '\\text{W}▮'],
    ['Ω', '\\Omega ▮'], ['°C', '^{\\circ}\\text{C}▮'], ['mol', '\\text{mol}▮'], ['dm³', '\\text{dm}^3▮'], ['⇌', '\\rightleftharpoons ▮', 'Reversible'], ['→', '\\rightarrow ▮'],
    ['H₂O', '\\text{H}_2\\text{O}▮'], ['CO₂', '\\text{CO}_2▮'], ['¹⁴C', '{}^{▮}_{}\\text{C}', 'Isotope'], ['e⁻', '\\text{e}^{-}▮'], ['ΔT', '\\Delta T ▮'], ['½mv²', '\\frac{1}{2}mv^2▮'],
  ],
};
let target = null, tab = 'Basic', open = false, kb;

function insideMath(v, pos) { return ((v.slice(0, pos).match(/(?<!\\)\$/g) || []).length % 2) === 1; }
function insert(snippet) {
  const el = target;
  if (!el || !document.contains(el)) return flash('Click into a question or answer box first');
  const { selectionStart: a = el.value.length, selectionEnd: b = a, value: v } = el;
  let s = snippet;
  if (!insideMath(v, a)) s = '$' + s + '$';
  const caret = s.indexOf('▮');
  s = s.replace('▮', '');
  el.value = v.slice(0, a) + s + v.slice(b);
  el.focus();
  el.setSelectionRange(a + caret, a + caret);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function flash(msg) { const p = kb?.querySelector('.mkb-prev'); if (p) { p.textContent = msg; p.classList.add('warn'); } }
function preview() {
  const p = kb?.querySelector('.mkb-prev');
  if (!p) return;
  p.classList.remove('warn');
  const v = target && document.contains(target) ? target.value : '';
  p.textContent = v || 'Preview appears here — write maths between $ signs, or use the keys.';
  renderMath(p);
}
function draw() {
  if (!kb) return;
  kb.hidden = !open;
  document.body.classList.toggle('mkb-open', open);
  kb.innerHTML = `<div class="mkb-top"><div class="mkb-tabs">${Object.keys(PADS).map(t => `<button type="button" class="${t === tab ? 'on' : ''}" data-mkb-tab="${t}">${t}</button>`).join('')}</div>
    <span class="mkb-hint">Inserts into the box you last clicked</span><button type="button" class="icon-btn sm" data-mkb-close title="Close">✕</button></div>
    <div class="mkb-keys">${PADS[tab].map(([label, snip, title]) => `<button type="button" class="mkb-key" data-mkb="${snip.replace(/"/g, '&quot;')}" title="${title || label}">${label}</button>`).join('')}</div>
    <div class="mkb-prev no-math"></div>`;
  preview();
}
export function toggleKeyboard(force) { open = force ?? !open; draw(); }
export const keyboardOpen = () => open;
export function initMathKeyboard() {
  kb = Object.assign(document.createElement('div'), { className: 'mkb', hidden: true });
  document.body.appendChild(kb);
  // keep focus in the text box while pressing keys
  kb.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  kb.addEventListener('click', e => {
    const k = e.target.closest('[data-mkb]'), t = e.target.closest('[data-mkb-tab]');
    if (k) insert(k.dataset.mkb);
    if (t) { tab = t.dataset.mkbTab; draw(); }
    if (e.target.closest('[data-mkb-close]')) toggleKeyboard(false);
  });
  document.addEventListener('focusin', e => {
    const el = e.target;
    if (el.matches?.('[data-math-target]')) { target = el; if (open) preview(); }
  });
  document.addEventListener('input', e => { if (e.target === target && open) preview(); });
  window.addEventListener('hashchange', () => { if (!/^#\/(myquiz|admin\/quiz)\//.test(location.hash)) toggleKeyboard(false); });
}
