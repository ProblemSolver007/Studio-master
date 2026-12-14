// Textele _t('…') din src/ care n-au încă traducere în src/i18n/en.js (1.14).
// Rulează: node scripts/i18n-missing.cjs   → listă „fișier: text”; adaugă-le în en.js.
// (Același control îl face și testul tests/v114.test.mjs.)
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'src');
const walk = (d) => fs.readdirSync(d).flatMap((f) => (fs.statSync(path.join(d, f)).isDirectory() ? walk(path.join(d, f)) : f.endsWith('.js') ? [path.join(d, f)] : []));
const enSrc = fs.readFileSync(path.join(root, 'i18n', 'en.js'), 'utf8').replace(/^export default /m, 'return ');
const EN = Function(enSrc.replace(/^\/\/.*$/gm, ''))();
const SAME = new Set(['TOTAL', 'clip-num doc-num', 'Language / Limba', 'Mix Paste', '{0}{1} st']);
let n = 0;
for (const f of walk(root)) {
  if (f.endsWith(path.join('i18n', 'en.js')) || f.endsWith(path.join('src', 'i18n.js'))) continue;
  const src = fs.readFileSync(f, 'utf8');
  const re = /\b_t\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g;
  let m;
  while ((m = re.exec(src))) {
    const key = Function(`return ${m[1]}`)();
    if (typeof EN[key] !== 'string' && !SAME.has(key)) {
      console.log(`${path.relative(root, f)}: ${key}`);
      n++;
    }
  }
}
console.log(n ? `\n${n} texte fără traducere` : 'Toate textele au traducere.');
process.exit(n ? 1 : 0);
