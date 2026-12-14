// După `electron-builder --win dir`: pune pictograma și datele programului în „Studio Master.exe”
// (cu biblioteca resedit, fără wine), apoi face arhiva zip pentru Windows, cu instrucțiunile în română.
// Rulează: node scripts/win-finish.mjs
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const unpacked = path.join(root, 'dist', 'win-unpacked');
const exe = path.join(unpacked, 'Studio Master.exe');

// ---------- pictograma și datele din „Proprietăți” ale fișierului .exe
const exeFile = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exeFile);
const kinds = (entries) => entries.map((e) => `${e.type}:${e.id}`).sort();
const before = kinds(res.entries);

const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'build', 'icon.ico')));
const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
const gid = groups.length ? groups[0].id : 1;
const glang = groups.length ? groups[0].lang : 1033;
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, gid, glang, ico.icons.map((i) => i.data));

const [ma, mi, pa] = pkg.version.split('.').map(Number);
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty();
const langs = vi.getAllLanguagesForStringValues();
const targets = langs.length ? langs : [{ lang: 1033, codepage: 1200 }];
for (const t of targets) {
  vi.setFileVersion(ma, mi, pa, 0, t.lang);
  vi.setProductVersion(ma, mi, pa, 0, t.lang);
  vi.setStringValues(t, {
    ProductName: 'Studio Master',
    FileDescription: 'Studio Master – editor audio',
    CompanyName: 'Studio Master',
    LegalCopyright: 'Studio Master',
    OriginalFilename: 'Studio Master.exe',
    InternalName: 'Studio Master',
    ProductVersion: pkg.version,
    FileVersion: pkg.version,
  });
}
vi.outputToResourceEntries(res.entries);
res.outputResource(exeFile);
fs.writeFileSync(exe, Buffer.from(exeFile.generate()));

// verificare: celelalte resurse (de ex. verificarea integrității app.asar a lui Electron) au rămas
const after = kinds(ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true })).entries);
const lost = before.filter((k) => !after.includes(k));
if (lost.length) throw new Error(`Resurse pierdute din .exe: ${lost.join(', ')}`);
console.log(`Studio Master.exe: pictogramă și versiunea ${pkg.version} puse (${after.length} resurse, niciuna pierdută)`);

// ---------- arhiva: un singur folder „Studio Master”, cu instrucțiunile
const stage = path.join(root, 'dist', 'win-zip');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.cpSync(unpacked, path.join(stage, 'Studio Master'), { recursive: true });
fs.copyFileSync(path.join(root, 'build', 'CITESTE-MA-Windows.txt'), path.join(stage, 'Studio Master', 'CITESTE-MA.txt'));
fs.copyFileSync(path.join(root, 'build', 'README-Windows.txt'), path.join(stage, 'Studio Master', 'README.txt'));
const zip = path.join(root, 'dist', `Studio-Master-${pkg.version}-Windows-x64.zip`);
fs.rmSync(zip, { force: true });
execFileSync('zip', ['-r', '-9', '-q', '-X', zip, 'Studio Master'], { cwd: stage, stdio: 'inherit' });
fs.rmSync(stage, { recursive: true, force: true });
console.log(`Arhiva: ${path.relative(root, zip)} (${(fs.statSync(zip).size / 1048576).toFixed(0)} MB)`);
