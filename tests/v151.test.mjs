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
