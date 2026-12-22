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
test('124 de stiluri în 8 grupe (1.48: +66 pe negru; 1.51: +Studio clasic, deschis și închis), fiecare cu grupa lui', () => {
  eq(KEYS.length, 124);
  for (const k of ['s98', 'sme', 's2000', 'sxp', 'svista', 's7', 's8', 's81', 's10', 's11', 'sios', 'sfilm', 'saud', 'sprem', 'sres', 'saudy', 'sfl', 'sabl', 'scap', 'sspot']) ok(STYLE_THEMES[k], `lipsește ${k}`);
  const count = {};
  for (const [k, d] of Object.entries(STYLE_THEMES)) {
    ok(STYLE_GROUPS[d.group], `${k}: grupa „${d.group}” nu există`);
    count[d.group] = (count[d.group] || 0) + 1;
  }
  eq(Object.keys(count).sort(), Object.keys(STYLE_GROUPS).sort());
  eq([count.os, count.audio, count.video, count.apps, count.more, count.bcode, count.bapps, count.bstyle], [18, 14, 10, 8, 8, 40, 17, 9]);
});
test('numele sunt ale noastre (fără nume de mărci); de ce stil amintesc scrie doar în descriere', () => {
  const brands = /\b(windows|microsoft|apple|ios|filmora|wondershare|adobe|audition|premiere|davinci|resolve|audacity|fl studio|ableton|capcut|spotify|macos|android|ubuntu|kde|gnome|linux|chrome|pro tools|logic|reaper|cubase|studio one|garageband|sound forge|bitwig|final cut|vegas|avid|kdenlive|shotcut|obs|winamp|vlc|itunes|discord|visual studio|photoshop|steam|dracula|nord|gruvbox|catppuccin|solarized|monokai|tokyo night|ros[eé] pine|everforest|kanagawa|ayu|night owl|cobalt2|palenight|github|oceanic|zenburn|poimandres|oxocarbon|snazzy|andromeda|panda|flexoki|nightfox|vesper|melange|sonokai|gotham|jellybeans|darcula|jetbrains|xcode|twilight|fleet|blender|figma|slack|obsidian|youtube|twitch|telegram|whatsapp|tiktok|soundcloud|netflix|xbox|playstation|notion|deezer|apple music)\b/i;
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

group('întoarcerea la versiunea de dinainte (1.47)');
const rel = (v, { draft = false, prerelease = false, files = ['AppImage', 'flatpak', 'zip'], sha = true } = {}) => {
  const names = { AppImage: `Studio-Master-${v}-x86_64.AppImage`, flatpak: `Studio-Master-${v}-x86_64.flatpak`, zip: `Studio-Master-${v}-Windows-x64.zip` };
  const assets = [];
  for (const f of files) {
    assets.push(A(names[f]).name ? { ...A(names[f]) } : null);
    if (sha) assets.push({ ...A(names[f] + '.sha256') });
  }
  return { tag_name: 'v' + v, draft, prerelease, html_url: `https://github.com/ProblemSolver007/Studio-master/releases/tag/v${v}`, published_at: '2026-12-14T10:00:00Z', assets };
};
test('versiunea de dinainte: cea mai nouă dintre cele mai vechi decât a ta, publicată, cu fișierul potrivit, de la 1.45 încolo', () => {
  const list = [rel('1.48.0'), rel('1.47.0'), rel('1.46.9', { draft: true }), rel('1.46.5', { prerelease: true }), rel('1.45.0'), rel('1.46.1'), rel('1.44.0')];
  let p = core.readPrevious(list, '1.47.0', 'appimage');
  eq([p.ok, p.version, p.current, p.kind], [true, '1.46.1', '1.47.0', 'appimage']);
  eq(p.asset.file.name, 'Studio-Master-1.46.1-x86_64.AppImage');
  eq(p.asset.sha.name, 'Studio-Master-1.46.1-x86_64.AppImage.sha256');
  eq(core.readPrevious(list, '1.48.0', 'windows').version, '1.47.0');
  eq(core.readPrevious(list, '1.46.1', 'appimage').version, '1.45.0');
  eq(core.readPrevious(list, '1.45.0', 'appimage').ok, false, 'sub 1.45 nu (fără butonul de actualizare nu te-ai mai putea întoarce)');
  // fără fișierul potrivit (sau fără amprentă) se sare la cea de dinainte
  const l2 = [rel('1.46.1', { files: ['flatpak'] }), rel('1.46.0', { sha: false }), rel('1.45.0')];
  eq(core.readPrevious(l2, '1.47.0', 'appimage').version, '1.45.0');
  // Flatpak: ajunge și fără fișier (poate fi în depozit)
  eq(core.readPrevious([rel('1.46.1', { files: [] })], '1.47.0', 'flatpak').version, '1.46.1');
  eq(core.readPrevious([rel('1.46.1')], '1.47.0', 'none').ok, false, 'pornit din sursă: nimic');
  eq(core.readPrevious(null, '1.47.0', 'appimage').ok, false);
});
test('versions.json din depozitul Flatpak: doar versiuni și commit-uri curate', () => {
  const c = 'f'.repeat(64);
  eq(core.readVersions({ '1.47.0': c, 'v1.46.1': c, '1.46': c, '1.45.0': 'abc', '1.44.0': c.toUpperCase(), x: c }), { '1.47.0': c, '1.46.1': c });
  eq(core.readVersions(null), {});
  eq(core.readVersions('text'), {});
});
test('comenzile Flatpak: înapoi la commit (și oprirea actualizărilor), înapoi la pachetul vechi, pornirea lor din nou', () => {
  const c = '0123456789abcdef'.repeat(4);
  eq(core.flatpakCommands.back(c), `flatpak update --user -y --commit=${c} ro.oni.StudioMaster && flatpak mask --user ro.oni.StudioMaster`);
  eq(core.flatpakCommands.backBundle('/home/u/Descărcări/Studio-Master-1.46.1-x86_64.flatpak'), 'flatpak uninstall --user -y ro.oni.StudioMaster && flatpak install --user -y "/home/u/Descărcări/Studio-Master-1.46.1-x86_64.flatpak"');
  eq(core.flatpakCommands.resume(), 'flatpak mask --user --remove ro.oni.StudioMaster && flatpak update --user -y ro.oni.StudioMaster');
  for (const bad of ['abc', 'g'.repeat(64), c + ';rm -rf ~']) {
    let threw = false;
    try { core.flatpakCommands.back(bad); } catch { threw = true; }
    ok(threw, bad);
  }
  for (const bad of ['/tmp/a"; rm -rf ~; echo "', '/tmp/$(rau)', '/tmp/`rau`', '/tmp/a\\b', '/tmp/a\nb']) {
    let threw = false;
    try { core.flatpakCommands.backBundle(bad); } catch { threw = true; }
    ok(threw, bad);
  }
});
test('adresele: depozitul Flatpak de pe GitHub Pages e permis, alte site-uri github.io nu', () => {
  ok(core.allowedUrl('https://problemsolver007.github.io/Studio-master/versions.json'));
  ok(core.allowedUrl(core.VERSIONS_URL));
  ok(!core.allowedUrl('https://altcineva.github.io/Studio-master/versions.json'));
  ok(!core.allowedUrl('http://problemsolver007.github.io/Studio-master/versions.json'), 'doar HTTPS');
});
