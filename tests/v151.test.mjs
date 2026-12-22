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
