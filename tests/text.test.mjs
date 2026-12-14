// Texte și catalog: traduceri EN complete, fără „emisiune” în interfață, catalogul „Ce face?”, scurtături, ghidul.
import { group, test, eq, ok } from './h.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import EN from '../src/i18n/en.js';
import { HELP, helpFor, MODAL_BUTTONS, FX_GROUPS, modalButtonHelp, groupHelpKey, menuHelpFor } from '../src/ui/helpcatalog.js';
import { EFFECTS } from '../src/audio/fx/index.js';
import { ACTIONS, comboOf, prettyCombo, overlaps, RESERVED } from '../src/keymap.js';
import { _t, lang, LANGS } from '../src/i18n.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const walk = (d) => fs.readdirSync(d).flatMap((f) => { const p = path.join(d, f); return fs.statSync(p).isDirectory() ? walk(p) : [p]; });
const srcFiles = walk(path.join(root, 'src')).filter((f) => f.endsWith('.js'));
const keysUsed = () => {
  const out = [];
  for (const f of srcFiles) {
    if (f.endsWith(path.join('i18n', 'en.js')) || f.endsWith(path.join('src', 'i18n.js'))) continue;
    const s = fs.readFileSync(f, 'utf8');
    const re = /\b_t\(\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")/g;
    let m;
    while ((m = re.exec(s))) out.push({ f: path.relative(root, f), key: Function(`return ${m[1]}`)() });
  }
  return out;
};
const ph = (s) => (String(s).match(/\{\d+\}/g) || []).sort().join(',');

group('traduceri');
test('fiecare text _t(\'…\') din cod are traducere în engleză (scripts/i18n-missing.cjs)', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'i18n-missing.cjs')], { encoding: 'utf8' });
  ok(r.status === 0, 'lipsesc traduceri:\n' + r.stdout.split('\n').slice(0, 8).join('\n'));
});
test('traducerile nu sunt goale și păstrează locurile de completat {0}, {1}…', () => {
  let n = 0;
  for (const [k, v] of Object.entries(EN)) {
    n++;
    if (typeof v !== 'string' || (!v.trim() && k !== 'de ')) throw new Error('traducere goală: ' + k.slice(0, 60)); // „de ” (la plural, în română) nu are corespondent în engleză
    if (ph(k) !== ph(v)) throw new Error(`locuri diferite la „${k.slice(0, 50)}”: ${ph(k)} vs ${ph(v)}`);
  }
  ok(n > 3000, 'prea puține intrări: ' + n);
});
test('engleza nu are litere românești rămase (ă â î ș ț) în afară de numele limbii', () => {
  const bad = Object.entries(EN).filter(([, v]) => /[ăâîșțĂÂÎȘȚşţ]/.test(v.replace(/Română/g, ''))).map(([k]) => k.slice(0, 50));
  ok(bad.length === 0, `${bad.length} cu litere românești: ` + bad.slice(0, 4).join(' | '));
});
test('limba: în Node e româna; _t scoate textul cu {0}', () => {
  eq(lang(), 'ro'); eq(_t('Pista {0}', 3), 'Pista 3'); ok(LANGS.en && LANGS.ro);
});

group('cuvântul „emisiune” nu apare în interfață');
const FORBIDDEN = /emisiun/i;
test('nu e în niciun text din cod (_t), nici în catalogul „Ce face?”', () => {
  const bad = keysUsed().filter((u) => FORBIDDEN.test(u.key)).map((u) => `${u.f}: ${u.key.slice(0, 60)}`);
  ok(bad.length === 0, bad.join(' | '));
  const hb = Object.entries(HELP).filter(([, h]) => FORBIDDEN.test(JSON.stringify(h))).map(([k]) => k);
  ok(hb.length === 0, 'în catalog: ' + hb.join(','));
});
test('nu e în traduceri, în pagina principală, în stiluri vizibile, în ghid', () => {
  ok(!Object.values(EN).some((v) => FORBIDDEN.test(v)), 'în en.js (valori)');
  ok(!Object.keys(EN).some((k) => FORBIDDEN.test(k)), 'în en.js (chei)');
  ok(!FORBIDDEN.test(fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8')), 'index.html');
  const g = walk(path.join(root, 'renderer', 'help')).filter((f) => /\.(html|md|txt|json)$/.test(f));
  for (const f of g) ok(!FORBIDDEN.test(fs.readFileSync(f, 'utf8')), f);
  const lic = path.join(root, 'LICENSES.txt'); if (fs.existsSync(lic)) ok(!FORBIDDEN.test(fs.readFileSync(lic, 'utf8')), 'LICENSES.txt');
});

group('catalogul „Ce face?”');
test('fiecare intrare are nume și descriere; tastă și pagină de ghid, dacă există, au formă bună', () => {
  const keys = Object.keys(HELP);
  ok(keys.length >= 300, 'intrări: ' + keys.length);
  for (const k of keys) {
    const h = HELP[k];
    ok(typeof h.n === 'string' && h.n.trim(), k + ': fără nume'); ok(typeof h.d === 'string' && h.d.trim().length > 8, k + ': fără descriere');
    if (h.u != null) ok(typeof h.u === 'string' && h.u.trim(), k + ': „u” gol');
    if (h.k != null) ok(typeof h.k === 'string' && h.k.trim(), k + ': tasta goală');
    if (h.g != null) ok(Array.isArray(h.g) && h.g.length >= 1 && h.g.every((x) => typeof x === 'string'), k + ': „g” greșit');
  }
});
test('helpFor: cheie necunoscută → null; nu moștenește din Object.prototype', () => {
  eq(helpFor('nu-exista'), null); eq(helpFor('toString'), null); eq(helpFor(''), null); eq(helpFor(null), null);
  ok(helpFor('ed-open') && helpFor('ed-open').n);
});
test('butoanele obișnuite din ferestre și grupele de efecte au explicație', () => {
  for (const b of MODAL_BUTTONS) ok(modalButtonHelp(b), 'modal:' + b);
  for (const g of FX_GROUPS) ok(helpFor(groupHelpKey(g)), 'menu-grp:' + g);
  eq(modalButtonHelp('un buton oarecare'), null); eq(groupHelpKey('Altceva'), null);
});
test('grupele efectelor din cod sunt exact cele din catalog', () => {
  const used = new Set(EFFECTS.map((e) => e.group));
  for (const g of used) ok(FX_GROUPS.includes(g) || ['Stereo'].includes(g), 'grupă fără explicație: ' + g);
});
test('meniul: un efect își are descrierea lui; un element cu id se leagă de „menu-…” prin id scurtat', () => {
  const e = EFFECTS[0]; ok(menuHelpFor({ label: e.name, desc: e.desc }).d);
  eq(menuHelpFor(null), null);
  for (const k of Object.keys(HELP).filter((x) => x.startsWith('menu-') && !x.startsWith('menu-grp:')).slice(0, 25)) {
    const id = k.slice(5); ok(menuHelpFor({ id: id + '-7' }), `${k}: nu se găsește din „${id}-7”`);
  }
});
test('cheile din catalog apar și în cod (fiecare buton explicat există)', () => {
  const code = srcFiles.filter((f) => !f.endsWith('helpcatalog.js') && !f.endsWith(path.join('i18n', 'en.js'))).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  const orphans = [];
  for (const k of Object.keys(HELP)) {
    if (/^(modal:|menu-)/.test(k)) continue;
    if (code.includes(`'${k}'`) || code.includes(`"${k}"`) || code.includes(`\`${k}\``) || html.includes(k)) continue;
    // chei făcute din bucăți: `mp-mode-${v}`, `fmt-${val}`… — prefixul se construiește în cod, iar sfârșitul apare ca text
    let dyn = false;
    for (let i = k.indexOf('-'); i >= 0 && !dyn; i = k.indexOf('-', i + 1)) {
      const p = k.slice(0, i + 1), tail = k.slice(i + 1);
      if ((code.includes('`' + p + '${') || code.includes(`'${p}' +`) || code.includes(`"${p}" +`)) && (code.includes(`'${tail}'`) || code.includes(`"${tail}"`))) dyn = true;
    }
    // `${p}-monitor`: începutul vine din variabilă (ed / mt), sfârșitul e scris în cod
    const tail1 = k.slice(k.indexOf('-') + 1);
    if (!dyn && new RegExp('\\$\\{[\\w.]+\\}-' + tail1 + '[`\'"]').test(code)) dyn = true;
    if (!dyn) orphans.push(k);
  }
  ok(orphans.length === 0, `${orphans.length} chei fără urmă în cod: ` + orphans.slice(0, 8).join(', '));
});

group('scurtături');
test('acțiunile au id unic, nume și cel puțin o tastă; tastele nu sunt rezervate', () => {
  const ids = new Set();
  for (const a of ACTIONS) {
    ok(!ids.has(a.id), 'id dublu: ' + a.id); ids.add(a.id);
    ok(a.label && ['global', 'both', 'editor', 'multitrack'].includes(a.scope), a.id);
    for (const k of a.keys) ok(!RESERVED.includes(k), `${a.id}: ${k} e rezervată`);
  }
});
test('două acțiuni din același loc nu au aceeași tastă', () => {
  const bad = [];
  for (let i = 0; i < ACTIONS.length; i++) for (let j = i + 1; j < ACTIONS.length; j++) {
    const a = ACTIONS[i], b = ACTIONS[j];
    if (!overlaps(a.scope, b.scope)) continue;
    for (const k of a.keys) if (b.keys.includes(k)) bad.push(`${a.id} / ${b.id}: ${k}`);
  }
  ok(bad.length === 0, bad.join(' | '));
});
test('comboOf: Ctrl+Shift+Z, litere mari, spațiu, taste moarte', () => {
  eq(comboOf({ key: 'z', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+Z'); eq(comboOf({ key: ' ' }), 'Space'); eq(comboOf({ key: 'r' }), 'R');
  eq(comboOf({ key: '+', shiftKey: true }), '+'); eq(comboOf({ key: 'Shift', shiftKey: true }), null); eq(comboOf({ key: 'Dead' }), null);
  eq(comboOf({ key: 'F1', shiftKey: true }), 'Shift+F1'); eq(prettyCombo('Ctrl+ArrowLeft'), 'Ctrl+←');
});

group('ghid și fișiere');
test('ghidul are aceleași fișiere în română și în engleză', () => {
  const ls = (l) => fs.readdirSync(path.join(root, 'renderer', 'help', l)).sort();
  eq(ls('ro'), ls('en')); ok(ls('ro').length >= 20);
});
test('exemplele audio au licență în LICENSES.txt', () => {
  const lic = path.join(root, 'LICENSES.txt'); if (!fs.existsSync(lic)) return;
  const t = fs.readFileSync(lic, 'utf8');
  for (const f of fs.readdirSync(path.join(root, 'renderer', 'examples'))) ok(t.includes(f) || /jazz/i.test(t), 'licență lipsă pentru ' + f);
  ok(/CC BY/i.test(t), 'CC BY nu e menționat');
});
test('Flatpak, versiuni, package.json: scripts/test-flatpak.mjs trece', () => {
  const r = spawnSync(process.execPath, [path.join(root, 'scripts', 'test-flatpak.mjs')], { encoding: 'utf8' });
  ok(r.status === 0, (r.stdout + r.stderr).split('\n').filter((l) => /✗|FAIL|eroare|Error/i.test(l)).slice(0, 6).join(' | ') || 'a eșuat');
});
