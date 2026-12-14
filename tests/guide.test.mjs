// Ghidul (1.44): fiecare punct numerotat din pagini are locul lui în poză (helpspots.js), în ambele limbi, și locurile
// sunt în interiorul pozelor (mărimea scrisă = mărimea adevărată a pozei).
import fs from 'node:fs';
import { group, test, ok, eq } from './h.mjs';
import { HELP_SPOTS } from '../src/ui/helpspots.js';

const src = fs.readFileSync(new URL('../src/ui/tutorial.js', import.meta.url), 'utf8');
const pages = [];
for (const m of src.matchAll(/id: '([\w-]+)',([\s\S]*?)(?=\n {6}\{\n {8}id: '|\n {4}\],)/g)) {
  const body = m[2];
  const srcs = [...body.matchAll(/src: '([^']+)'/g)].map((x) => x[1]);
  const nums = [...body.matchAll(/\bn\((\d+),/g)].map((x) => x[1]);
  pages.push({ id: m[1], srcs, nums });
}
/** Mărimea unei poze PNG sau JPEG, citită din fișier. */
function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  for (let i = 2; i < b.length; ) {
    const mk = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (mk >= 0xc0 && mk <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}

group('ghidul: locurile din poze');
test('paginile cu numere există și au poze', () => {
  const withNums = pages.filter((p) => p.nums.length);
  ok(withNums.length >= 18, `${withNums.length} pagini cu numere`);
  ok(withNums.every((p) => p.srcs.length), 'o pagină cu numere fără poză');
});
for (const lang of ['ro', 'en']) {
  test(`${lang}: fiecare număr are locul lui, în interiorul pozei`, () => {
    const miss = [];
    for (const p of pages) {
      for (const n of p.nums) {
        const where = p.srcs.find((f) => HELP_SPOTS[lang][f] && HELP_SPOTS[lang][f].s[n]);
        if (!where) miss.push(`${p.id} #${n}`);
      }
    }
    eq(miss, []);
    for (const [f, e] of Object.entries(HELP_SPOTS[lang])) {
      const real = imageSize(new URL(`../renderer/help/${lang}/${f}`, import.meta.url));
      eq(e.size, real, `${f}: mărimea`);
      for (const [k, v] of Object.entries(e.s)) {
        ok(v.length === 4 || v.length === 6, `${f} ${k}`);
        ok(v[0] >= 0 && v[0] <= e.size[0] && v[1] >= 0 && v[1] <= e.size[1], `${f} ${k}: în afara pozei`);
      }
    }
  });
}
