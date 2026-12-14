// Verificări pentru pachetul Flatpak (1.41). Rulează: node scripts/test-flatpak.mjs
// Nu are nevoie de Flatpak instalat: verifică fișierele din flatpak/, scripturile și adaptările din program.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let fails = 0, total = 0;
function t(name, fn) {
  total++;
  try { fn(); console.log('ok   ' + name); } catch (e) { fails++; console.log('FAIL ' + name + ' -> ' + e.message); }
}
function eq(a, b, m) { if (a !== b) throw new Error((m || 'diferit') + ': ' + JSON.stringify(a) + ' != ' + JSON.stringify(b)); }
function ok(c, m) { if (!c) throw new Error(m || 'fals'); }

const pkg = JSON.parse(read('package.json'));
const ID = 'ro.oni.StudioMaster';
const yml = read('flatpak/ro.oni.StudioMaster.yml');
const desktop = read('flatpak/ro.oni.StudioMaster.desktop');
const meta = read('flatpak/ro.oni.StudioMaster.metainfo.xml.in');
const run = read('flatpak/studio-master-run');
const lv2 = require(path.join(root, 'lv2.js'));

t('versiunea din package.json = VERSION din src/app.js', () => {
  const m = read('src/app.js').match(/const VERSION = '([^']+)'/);
  ok(m, 'nu găsesc VERSION');
  eq(m[1], pkg.version);
});

t('flatpakLv2Path: în afara Flatpak nu schimbă nimic (null)', () => {
  eq(lv2.flatpakLv2Path({}), null);
  eq(lv2.flatpakLv2Path({ HOME: '/home/x' }), null);
});

t('flatpakLv2Path: în Flatpak pune extensiile primele, apoi ~/.lv2', () => {
  const p = lv2.flatpakLv2Path({ FLATPAK_ID: ID, HOME: '/home/x' }).split(':');
  eq(p[0], '/app/extensions/Plugins/lv2');
  eq(p[1], '/home/x/.lv2');
  ok(p.includes('/usr/lib/lv2'), 'lipsește /usr/lib/lv2');
});

t('flatpakLv2Path: fără HOME nu pune „undefined/.lv2”', () => {
  const p = lv2.flatpakLv2Path({ FLATPAK_ID: ID });
  ok(!/undefined/.test(p), p);
  ok(p.startsWith('/app/extensions/Plugins/lv2'));
});

t('main.js: scurtătura Unity folosește FLATPAK_ID', () => {
  ok(/process\.env\.FLATPAK_ID[\s\S]{0,200}\.desktop/.test(read('main.js')), 'nu găsesc ramura Flatpak în desktopIds');
});

t('manifest: app-id, runtime și comanda se potrivesc cu restul fișierelor', () => {
  ok(yml.includes('app-id: ' + ID));
  ok(/runtime-version: '26\.08'/.test(yml) && /base-version: '26\.08'/.test(yml));
  ok(yml.includes('command: studio-master-run'));
  ok(desktop.includes('Exec=studio-master-run'));
  ok(desktop.includes('Icon=' + ID));
  ok(meta.includes('<id>' + ID + '</id>'));
  ok(meta.includes('<launchable type="desktop-id">' + ID + '.desktop</launchable>'));
});

t('manifest: extensia pentru pluginuri LV2 e declarată', () => {
  ok(yml.includes('org.freedesktop.LinuxAudio.Plugins:'));
  ok(/merge-dirs: lv2/.test(yml) && /subdirectories: true/.test(yml));
});

t('manifest: permisiuni înguste (fără home, host sau acces total la fișiere)', () => {
  ok(!/--filesystem=(home|host|host-os|host-etc)\b/.test(yml), 'permisiune prea largă');
  ok(!/--socket=(x11|ssh-auth|system-bus|session-bus)\b/.test(yml), 'socket neașteptat');
  ok(/--socket=pulseaudio/.test(yml), 'fără sunet');
  ok(/--device=dri/.test(yml), 'fără placă video');
});

t('manifest: nu rămâne nicio marcă de înlocuit în fișierele statice, în afară de cele două căi', () => {
  const left = [...new Set(yml.match(/__[A-Z]+__/g) || [])].sort();
  eq(left.join(','), '__EXTRA__,__PAYLOAD__');
  ok(!/__[A-Z]+__/.test(desktop + run));
});

t('metainfo: are @VERSION@ și @DATE@ pentru înlocuire', () => {
  ok(meta.includes('@VERSION@') && meta.includes('@DATE@'));
});

t('textele noi nu conțin cuvântul „emisiune”', () => {
  for (const f of ['flatpak/ro.oni.StudioMaster.desktop', 'flatpak/ro.oni.StudioMaster.metainfo.xml.in', 'flatpak/ro.oni.StudioMaster.yml', 'scripts/build-flatpak.sh']) {
    ok(!/emisiun/i.test(read(f)), f);
  }
});

t('scriptul de pornire e executabil, folosește zypak și nu cere --no-sandbox', () => {
  ok((fs.statSync(path.join(root, 'flatpak/studio-master-run')).mode & 0o111) !== 0, 'nu e executabil');
  ok(/zypak-wrapper/.test(run));
  ok(!/--no-sandbox/.test(run));
});

t('scriptul de construire: sintaxă bash corectă și executabil', () => {
  execFileSync('bash', ['-n', path.join(root, 'scripts/build-flatpak.sh')]);
  ok((fs.statSync(path.join(root, 'scripts/build-flatpak.sh')).mode & 0o111) !== 0);
});

t('package.json: întreg (scripturi, devDependencies, build), nu trunchiat', () => {
  // în 1.41 un package.json a rămas o dată doar cu câmpurile de bază (373 de octeți) după o construire; verificarea o prinde
  ok(pkg.scripts && pkg.scripts['build:renderer'] && pkg.scripts.dist, 'lipsesc scripturile');
  ok(pkg.devDependencies && pkg.devDependencies.electron && pkg.devDependencies['electron-builder'], 'lipsesc devDependencies');
  ok(pkg.build && pkg.build.appId && pkg.build.linux && pkg.build.extraResources, 'lipsește configurația build');
  ok(fs.statSync(path.join(root, 'package.json')).size > 2000, 'package.json prea mic');
});

t('package.json: scripturile dist:dir și dist:flatpak există', () => {
  ok(/electron-builder --linux dir/.test(pkg.scripts['dist:dir']));
  ok(/build-flatpak\.sh/.test(pkg.scripts['dist:flatpak']));
});

t('pictogramele necesare există (16–512)', () => {
  for (const s of [16, 24, 32, 48, 64, 128, 256, 512]) ok(fs.existsSync(path.join(root, `build/icons/${s}x${s}.png`)), s + 'x' + s);
});

console.log(`\n${total - fails}/${total} ok` + (fails ? `, ${fails} eșuate` : ''));
process.exit(fails ? 1 : 0);
