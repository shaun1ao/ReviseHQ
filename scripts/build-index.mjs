// Scans the papers/ folder and writes papers.json (the list the website reads).
// Runs automatically in the GitHub Action on every push.
// Run it yourself with:  node scripts/build-index.mjs
import { readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const papersDir = join(root, 'papers');
const EXT = /\.(pdf|png|jpe?g|webp|docx?|pptx?)$/i;

const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (EXT.test(name)) files.push({ path: relative(root, full).split(sep).join('/'), size: st.size });
  }
}
if (existsSync(papersDir)) walk(papersDir);
files.sort((a, b) => a.path.localeCompare(b.path));

writeFileSync(join(root, 'papers.json'), JSON.stringify({ generatedAt: new Date().toISOString(), files }, null, 1));
console.log(`papers.json: ${files.length} files`);
