// Actualizarea (1.45): versiunile, fișierul potrivit din versiunea de pe GitHub, amprenta, adresele permise; și temele noi
// (stilurile): fiecare are culorile complete, textul se citește pe panouri, numele sunt ale noastre.
import { createRequire } from 'node:module';
import { group, test, eq, ok } from './h.mjs';

const require = createRequire(import.meta.url);
const core = require('../updatecore.js');

group('actualizarea: versiuni și fișiere');
test('versiunile: citite cu sau fără „v”, comparate pe numere (1.10 > 1.9)', () => {
  eq(core.parseVersion('v1.45.0'), [1, 45, 0]);
  eq(core.parseVersion('1.45.2'), [1, 45, 2]);
  eq(core.parseVersion('1.45'), null);
  eq(core.parseVersion('ultima'), null);
  ok(core.isNewer('1.46.0', '1.45.0'));
  ok(core.isNewer('v1.10.0', '1.9.9'));
  ok(core.isNewer('2.0.0', '1.99.99'));
  ok(!core.isNewer('1.45.0', '1.45.0'));
  ok(!core.isNewer('1.44.9', '1.45.0'));
  ok(!core.isNewer('nimic', '1.45.0'));
});
const A = (name) => ({ name, size: 10, browser_download_url: `https://github.com/ProblemSolver007/Studio-master/releases/download/v1.46.0/${name}` });
const assets = [
  A('Studio-Master-1.46.0-x86_64.AppImage'),
  A('Studio-Master-1.46.0-x86_64.AppImage.sha256'),
  A('Studio-Master-1.46.0-x86_64.flatpak'),
  A('Studio-Master-1.46.0-x86_64.flatpak.sha256'),
  A('Studio-Master-1.46.0-Windows-x64.zip'),
  A('Studio-Master-1.46.0-Windows-x64.zip.sha256'),
  A('studio-master-1.46.0-sursa.tar.gz'),
];
test('fișierul potrivit pentru fiecare fel de instalare, cu amprenta lui', () => {
  eq(core.pickAsset(assets, 'appimage').file.name, 'Studio-Master-1.46.0-x86_64.AppImage');
  eq(core.pickAsset(assets, 'appimage').sha.name, 'Studio-Master-1.46.0-x86_64.AppImage.sha256');
  eq(core.pickAsset(assets, 'flatpak').file.name, 'Studio-Master-1.46.0-x86_64.flatpak');
  eq(core.pickAsset(assets, 'windows').file.name, 'Studio-Master-1.46.0-Windows-x64.zip');
  eq(core.pickAsset(assets, 'none'), null);
  eq(core.pickAsset(assets.filter((a) => !a.name.endsWith('AppImage.sha256')), 'appimage'), null, 'fără amprentă nu se descarcă');
  eq(core.pickAsset(null, 'appimage'), null);
});
test('amprenta din fișierul .sha256 (formatul sha256sum)', () => {
  const h = 'ab'.repeat(32);
  eq(core.parseSha(`${h}  Studio-Master-1.46.0-x86_64.AppImage\n`), h);
  eq(core.parseSha(h.toUpperCase()), h);
  eq(core.parseSha('nu e amprentă'), null);
  eq(core.parseSha('abc123'), null);
});
test('se descarcă doar prin HTTPS de pe GitHub (localul doar la teste)', () => {
  ok(core.allowedUrl('https://api.github.com/repos/x/y/releases/latest'));
  ok(core.allowedUrl('https://github.com/x/y/releases/download/v1/a.AppImage'));
  ok(core.allowedUrl('https://objects.githubusercontent.com/github-production-release-asset/1'));
  ok(!core.allowedUrl('http://github.com/x'), 'fără HTTPS');
  ok(!core.allowedUrl('https://github.com.rau.ro/x'), 'alt site');
  ok(!core.allowedUrl('https://exemplu.ro/a.AppImage'));
  ok(!core.allowedUrl('nu e adresă'));
  ok(!core.allowedUrl('http://127.0.0.1:8080/x'), 'localul nu, în program');
  ok(core.allowedUrl('http://127.0.0.1:8080/x', { local: true }), 'localul da, la teste');
});
test('răspunsul GitHub: versiunea, dacă e nouă, ce e nou (fără marcaje), fișierul', () => {
  const r = core.readRelease({ tag_name: 'v1.46.0', body: '## Ce e nou\r\n\r\n- **Teme** noi\n- `butonul`\n\n\n\nGata', html_url: 'https://github.com/x/y/releases/tag/v1.46.0', assets }, '1.45.0', 'appimage');
  eq(r.ok, true);
  eq(r.version, '1.46.0');
  eq(r.newer, true);
  eq(r.notes, 'Ce e nou\n\n- Teme noi\n- butonul\n\nGata');
  eq(r.asset.file.name, 'Studio-Master-1.46.0-x86_64.AppImage');
  eq(core.readRelease({ tag_name: 'v1.45.0', assets }, '1.45.0', 'appimage').newer, false);
  eq(core.readRelease({ name: 'fără versiune' }, '1.45.0', 'appimage').ok, false);
  ok(core.notesOf('x'.repeat(2000)).length <= 1201);
});

// ---------------------------------------------------------------- temele noi
group('temele noi (stilurile)');
const lum = (hex) => {
  const c = hex.replace('#', '').match(/../g).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const solid = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : null);
// theme.js folosește _t (i18n) și getSettings: în Node le dăm un window gol
globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const { STYLE_THEMES, STYLE_GROUPS, styleVars } = await import('../src/ui/theme.js');
const KEYS = Object.keys(STYLE_THEMES);
test('56 de stiluri în 5 grupe, fiecare cu grupa lui', () => {
  eq(KEYS.length, 56);
  for (const k of ['s98', 'sme', 's2000', 'sxp', 'svista', 's7', 's8', 's81', 's10', 's11', 'sios', 'sfilm', 'saud', 'sprem', 'sres', 'saudy', 'sfl', 'sabl', 'scap', 'sspot']) ok(STYLE_THEMES[k], `lipsește ${k}`);
  const count = {};
  for (const [k, d] of Object.entries(STYLE_THEMES)) {
    ok(STYLE_GROUPS[d.group], `${k}: grupa „${d.group}” nu există`);
    count[d.group] = (count[d.group] || 0) + 1;
  }
  eq(Object.keys(count).sort(), Object.keys(STYLE_GROUPS).sort());
  eq([count.os, count.audio, count.video, count.apps, count.more], [18, 12, 10, 8, 8]);
});
test('numele sunt ale noastre (fără nume de mărci); de ce stil amintesc scrie doar în descriere', () => {
  const brands = /\b(windows|microsoft|apple|ios|filmora|wondershare|adobe|audition|premiere|davinci|resolve|audacity|fl studio|ableton|capcut|spotify|macos|android|ubuntu|kde|gnome|linux|chrome|pro tools|logic|reaper|cubase|studio one|garageband|sound forge|bitwig|final cut|vegas|avid|kdenlive|shotcut|obs|winamp|vlc|itunes|discord|visual studio|photoshop|steam)\b/i;
  for (const [k, d] of Object.entries(STYLE_THEMES)) {
    ok(!brands.test(d.name), `${k}: numele „${d.name}” conține o marcă`);
    ok(d.like && d.like.length > 2, `${k}: lipsește descrierea`);
  }
});
test('fiecare stil are toate culorile de bază, iar textul se citește pe panouri (contrast ≥ 4,5)', () => {
  for (const k of KEYS) {
    const v = styleVars(k);
    for (const name of ['--accent', '--text', '--panel', '--wave', '--wave-bg', '--style-head', '--style-font']) ok(v[name], `${k}: lipsește ${name}`);
    const d = STYLE_THEMES[k];
    const back = d.base === 'classic' ? d.v.face : d.tone.panel;
    const c = contrast(v['--text'], back);
    ok(c >= 4.5, `${k}: textul pe panou are contrastul ${c.toFixed(2)}`);
    // textul de pe butonul principal (pe accent)
    if (solid(v['--accent']) && solid(v['--accent-ink'])) ok(contrast(v['--accent'], v['--accent-ink']) >= 3, `${k}: textul de pe butonul principal`);
  }
});
