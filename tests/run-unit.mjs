// Rulează testele unitare: node tests/run-unit.mjs [parte-din-nume ...]
// Fără argumente rulează toate fișierele tests/*.test.mjs. Cu argumente, doar fișierele al căror nume conține textul dat.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registry } from './h.mjs';

process.removeAllListeners('warning');
const dir = path.dirname(fileURLToPath(import.meta.url));
const want = process.argv.slice(2);
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.mjs') && (!want.length || want.some((w) => f.includes(w)))).sort();
let pass = 0, fail = 0;
const failed = [];
const t0 = Date.now();
for (const f of files) {
  registry.length = 0;
  try {
    await import(pathToFileURL(path.join(dir, f)).href);
  } catch (e) { // un fișier care nu se poate încărca (greșeală de sintaxă într-un modul) e o eșuare, nu o oprire
    fail++; failed.push(`${f} › nu s-a putut încărca\n      ${String(e.message || e).split('\n')[0]}`); console.log(`FAIL ${f.padEnd(28)} nu s-a încărcat`); continue;
  }
  const list = registry.slice();
  let p = 0, bad = 0;
  for (const t of list) {
    try { await t.fn(); p++; } catch (e) { bad++; failed.push(`${f} › ${t.group ? t.group + ' › ' : ''}${t.name}\n      ${String(e.message || e).split('\n')[0]}`); }
  }
  pass += p; fail += bad;
  console.log(`${bad ? 'FAIL' : 'ok  '} ${f.padEnd(28)} ${p}/${list.length}`);
}
for (const m of failed) console.log('  ✗ ' + m);
console.log(`\n${pass} trec, ${fail} eșuate, ${files.length} fișiere, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fail || !files.length ? 1 : 0);
