// 1.51: salvarea prin portalul Flatpak (fișierul ajunge unde l-ai ales, nu într-o copie care dispare).
import { group, test, eq, ok } from './h.mjs';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { isPortalPath, finalSavePath } = require('../savepath.js');

group('salvarea prin portalul Flatpak (1.51)');
test('căile portalului se recunosc (și doar ele)', () => {
  ok(isPortalPath('/run/user/1000/doc/3a1b2c/Predica.wav'));
  ok(isPortalPath('/run/flatpak/doc/3a1b2c/Predica.wav'));
  ok(!isPortalPath('/home/ion/Desktop/Predica.wav'));
  ok(!isPortalPath('/run/media/ion/STICK/Predica.wav'));
  ok(!isPortalPath('/run/user/1000/Predica.wav'));
  ok(!isPortalPath(''));
  ok(!isPortalPath(null));
});
test('terminația lipsă se adaugă doar în afara portalului; prin portal calea rămâne exact cea aleasă', () => {
  eq(finalSavePath('/home/ion/Desktop/Predica', ['wav']), '/home/ion/Desktop/Predica.wav');
  eq(finalSavePath('/home/ion/Desktop/Predica.WAV', ['wav']), '/home/ion/Desktop/Predica.WAV');
  eq(finalSavePath('/home/ion/Muzica/x.aif', ['aiff', 'aif']), '/home/ion/Muzica/x.aif');
  // prin portal, „Predica.wav” ar fi fost o copie de lucru care dispare: nu se schimbă nimic
  eq(finalSavePath('/run/user/1000/doc/3a1b2c/Predica', ['wav']), '/run/user/1000/doc/3a1b2c/Predica');
  eq(finalSavePath('/run/user/1000/doc/3a1b2c/Predica.wav', ['wav']), '/run/user/1000/doc/3a1b2c/Predica.wav');
});
test('programul nu ține minte folderul ascuns al portalului și nu adaugă singur terminația acolo', () => {
  const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
  ok(/function lastDir[\s\S]{0,300}!isPortalPath\(d\)/.test(main), 'lastDir sare peste portal');
  ok(/function rememberDir[\s\S]{0,120}if \(isPortalPath\(filePath\)\) return;/.test(main), 'rememberDir nu ține minte portalul');
  ok(/finalSavePath\(r\.filePath/.test(main), 'dialogul folosește finalSavePath');
});
test('Flatpak: acces direct la Desktop (acolo salvai și nu ajungea fișierul)', () => {
  const yml = readFileSync(new URL('../flatpak/ro.oni.StudioMaster.yml', import.meta.url), 'utf8');
  ok(/- --filesystem=xdg-desktop\n/.test(yml));
  ok(!/--filesystem=(home|host)\b/.test(yml), 'fără acces la tot folderul personal');
});

// ---------------------------------------------------------------- 1.51.2: temele dintr-o arhivă .zip
const { makeZip, themeText } = require('./zipmake.cjs');
globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const { isZip, zipThemeTexts, themesFromFiles, THEME_MAX_BYTES } = await import('../src/themezip.js');
const file = (name, buf) => ({ name, bytes: new Uint8Array(buf) });

group('temele dintr-o arhivă .zip (1.51.2)');
test('o arhivă cu teme (comprimate și necomprimate, în foldere, nume cu diacritice): toate, în ordine; restul e lăsat deoparte', async () => {
  const zip = makeZip([
    { name: 'teme/', data: '', method: 0 },
    { name: 'teme/Albastră.smtheme', data: themeText('Albastră', '#3366ff') },
    { name: 'teme/verde.json', data: themeText('Verde', '#33ff66'), method: 0 },
    { name: 'package.json', data: '{"name":"altceva","version":"1.0.0"}' },
    { name: 'citește.txt', data: 'nu e temă' },
    { name: '__MACOSX/teme/._Albastră.smtheme', data: themeText('Ascunsă', '#000000') },
    { name: 'teme/._roșie.smtheme', data: themeText('Ascunsă 2', '#000000') },
    { name: 'Roșie.SMTHEME', data: '\uFEFF' + themeText('Roșie', '#ff3333') },
  ]);
  ok(isZip(zip));
  const texts = await zipThemeTexts(zip);
  eq(texts.map((x) => x.name), ['teme/Albastră.smtheme', 'teme/verde.json', 'package.json', 'Roșie.SMTHEME']);
  const r = await themesFromFiles([file('teme.zip', zip)]);
  eq(r.zip, true);
  eq(r.themes.map((x) => x.name), ['Albastră', 'Verde', 'Roșie']);
  eq(r.themes.map((x) => x.parts.wave), ['#3366ff', '#33ff66', '#ff3333']);
});
test('mai multe fișiere odată (o temă, o arhivă), aceeași temă o singură dată; fișierele care nu sunt teme, fără nimic', async () => {
  const a = Buffer.from(themeText('Una', '#123456'));
  const zip = makeZip([{ name: 'Una.smtheme', data: themeText('Una', '#123456') }, { name: 'Doua.smtheme', data: themeText('Doua', '#654321') }]);
  const r = await themesFromFiles([file('Una.smtheme', a), file('pachet.zip', zip), file('x.json', Buffer.from('{"a":1}'))]);
  eq(r.themes.map((x) => x.name), ['Una', 'Doua']);
  const none = await themesFromFiles([file('x.json', Buffer.from('nu e json'))]);
  eq(none.themes.length, 0);
  eq(none.zip, false);
});
test('o temă cu ceva periculos în ea: doar culorile corecte trec, nimic din rest', async () => {
  const bad = JSON.stringify({ kind: 'theme', name: 'Rea<script>', parts: { bg: 'url(https://evil.example/x.png)', wave: '#33ff66', font: 'x; background:url(evil)' } });
  const r = await themesFromFiles([file('rea.zip', makeZip([{ name: 'rea.smtheme', data: bad }]))]);
  ok(!JSON.stringify(r).includes('evil'), 'nimic din adresa periculoasă');
  ok(!JSON.stringify(r).includes('<script>'), 'nici din nume');
});
test('arhivele rele: „bombă” (se umflă enorm), mărime declarată prea mare, criptată, alt fel de comprimare — sărite; arhiva stricată sau goală — nimic', async () => {
  // o temă bună urmată de 5 MB de spații (JSON corect!): comprimată are câțiva KB, despachetată ar umple memoria
  const huge = Buffer.from(themeText('Bombă', '#555555') + ' '.repeat(5 * 1024 * 1024));
  const zip = makeZip([
    { name: 'bomba.smtheme', data: huge, usize: 100 },
    { name: 'mare.smtheme', data: themeText('Mare', '#111111'), usize: THEME_MAX_BYTES + 1 },
    { name: 'criptata.smtheme', data: themeText('Criptată', '#222222'), flags: 1 },
    { name: 'bzip.smtheme', data: themeText('Bzip', '#333333'), method: 12 },
    { name: 'buna.smtheme', data: themeText('Bună', '#444444') },
  ]);
  const r = await themesFromFiles([file('rele.zip', zip)]);
  eq(r.themes.map((x) => x.name), ['Bună']);
  // stricată: doar începutul arhivei; goală: doar sfârșitul cuprinsului
  const cut = zip.subarray(0, 60);
  let threw = false;
  try {
    await zipThemeTexts(cut);
  } catch {
    threw = true;
  }
  ok(threw, 'arhiva tăiată e refuzată');
  eq((await themesFromFiles([file('t.zip', cut)])).themes.length, 0);
  const empty = makeZip([]);
  ok(isZip(empty));
  eq(await zipThemeTexts(empty), []);
});

// ---------------------------------------------------------------- 1.52: ceasuri noi, fonturi libere, „Fontul cifrelor”
const { CLOCK_TYPES, CLOCK_FONTS, clockFontKey, drawClock } = await import('../src/ui/clocks.js');
const { readdirSync } = await import('node:fs');

group('ceasurile noi și fonturile lor (1.52)');
test('24 de ceasuri noi; fiecare font din listă are fișierul, licența OFL și @font-face; fiecare vine de la un ceas care există', () => {
  const NEW = ['dash', 'crt', 'score', 'lab', 'retro', 'stencil', 'hand', 'typewriter', 'future', 'chalk', 'synth', 'lux', 'shop', 'comic', 'western', 'gothic', 'arcade', 'script', 'news', 'tubes', 'glitch', 'kids', 'graffiti', 'barcode'];
  for (const k of NEW) ok(CLOCK_TYPES[k] && CLOCK_TYPES[k].name && CLOCK_TYPES[k].sub && CLOCK_TYPES[k].fam, k);
  const css = readFileSync(new URL('../renderer/styles.css', import.meta.url), 'utf8');
  const files = readdirSync(new URL('../renderer/fonts/', import.meta.url));
  let n = 0;
  for (const [k, F] of Object.entries(CLOCK_FONTS)) {
    if (!F.from) continue;
    n++;
    ok(CLOCK_TYPES[F.from], `${k}: ceasul ${F.from}`);
    const fam = F.css.match(/^'([^']+)'/)[1];
    const face = css.match(new RegExp(`font-family: '${fam}';[\\s\\S]*?src: url\\(fonts/([^)]+)\\)`));
    ok(face, `@font-face pentru ${fam}`);
    ok(files.includes(face[1]), `fișierul ${face[1]}`);
    const lic = files.find((f) => f.endsWith('-OFL.txt') && face[1].startsWith(f.replace('-OFL.txt', '')));
    ok(lic, `licența pentru ${face[1]}`);
    ok(/SIL Open Font License/.test(readFileSync(new URL(`../renderer/fonts/${lic}`, import.meta.url), 'utf8')), `${lic} e OFL`);
  }
  eq(n, 24);
  eq(Object.keys(CLOCK_FONTS).length, 27);
});
test('„Fontul cifrelor”: se pune doar pe ceasurile cu litere, cu felul lor (contur, înclinare); necunoscut → al ceasului', () => {
  eq(clockFontKey('bebas'), 'bebas');
  eq(clockFontKey('nu-exista'), '');
  eq(clockFontKey(null), '');
  // un context fals care ține minte fonturile folosite
  const fonts = [];
  const ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: 10 * String(s).length }) : () => {}), set: (t, k, v) => { if (k === 'font') fonts.push(v); t[k] = v; return true; } });
  const o = { W: 300, H: 60, main: '00:01.000', probe: '00:00.000', total: '00:02.000', sec: 1, on: '#ffffff', bg: '#000000', line: '#333333', glow: false, own: true };
  drawClock('stopwatch', ctx, { ...o, font: 'bebas' });
  ok(fonts.some((f) => /italic 400 \d+px 'SM Bebas Neue'/.test(f)), 'Cronometru, cu Bebas Neue, rămâne înclinat');
  fonts.length = 0;
  drawClock('regular', ctx, { ...o, font: 'inter' });
  ok(fonts.some((f) => /^400 \d+px Inter/.test(f)), 'Inter: grosimea ceasului');
  fonts.length = 0;
  drawClock('lcd', ctx, { ...o, font: 'bebas' });
  ok(!fonts.some((f) => /Bebas/.test(f)), 'LCD (desenat) rămâne cum e');
  fonts.length = 0;
  drawClock('comic', ctx, { ...o, font: '' });
  ok(fonts.some((f) => /'SM Bangers'/.test(f)), 'fără alegere: fontul ceasului');
});

// ---------------------------------------------------------------- 1.53: pachetele de butoane
const { BTN_PACKS, btnPackKey } = await import('../src/ui/btnpacks.js');
group('pachetele de butoane (1.53)');
test('17 pachete, cu nume și descriere; fiecare (în afară de „Implicit”) are reguli pentru bara de sus, butoanele de redare și miniaturi', () => {
  const keys = Object.keys(BTN_PACKS);
  eq(keys.length, 17);
  eq(keys[0], 'default');
  for (const k of keys) ok(BTN_PACKS[k].name && BTN_PACKS[k].sub, k);
  eq(btnPackKey('bevel'), 'bevel');
  eq(btnPackKey('nu-exista'), 'default');
  eq(btnPackKey(null), 'default');
  const css = readFileSync(new URL('../renderer/styles.css', import.meta.url), 'utf8');
  for (const k of keys.slice(1)) {
    ok(css.includes(`:root[data-btnpack='${k}'] .toolbar`), `${k}: bara de sus`);
    ok(css.includes(`:root[data-btnpacktp='${k}'] .tp-group`), `${k}: butoanele de redare`);
    ok(css.includes(`.bp-prev[data-btnpack='${k}']`), `${k}: miniatura`);
  }
  // filtrele pentru „Schiță” și „Pixeli” sunt în pagină
  const html = readFileSync(new URL('../renderer/index.html', import.meta.url), 'utf8');
  ok(html.includes('id="sm-sketch"') && html.includes('id="sm-pixel"'));
});
