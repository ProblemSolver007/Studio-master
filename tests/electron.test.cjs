// Testul Electron: pornește programul ÎMPACHETAT (AppImage extras, sau dist/linux-unpacked) și verifică ce nu se vede în
// browser: versiunea, puntea de la fereastră la program (preload), citirea și rescrierea fișierelor, exemplele, profilul.
// Rulează: bash tests/run-electron.sh [calea spre executabil]   (fără argument: dist/linux-unpacked/studio-master)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { makeWav, readWav, peakOf, loadPlaywright } = require('./ui-lib.cjs');

const root = path.join(__dirname, '..');
const exe = path.resolve(process.argv[2] || path.join(root, 'dist', 'linux-unpacked', 'studio-master'));
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

(async () => {
  const pw = loadPlaywright();
  if (!pw || !pw._electron) { console.log('Playwright (cu _electron) nu e instalat. Testul Electron n-a rulat.'); process.exit(2); }
  if (!fs.existsSync(exe)) { console.log('Nu găsesc executabilul: ' + exe); process.exit(2); }
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-profile-'));
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-work-'));
  let pass = 0, fail = 0;
  const t0 = Date.now();
  const test = async (name, fn) => {
    try { await fn(); pass++; console.log('  ok ' + name); } catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.message || e).split('\n')[0].slice(0, 400)}`); }
  };

  const app = await pw._electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--disable-gpu'],
    env: { ...process.env, STUDIO_MASTER_PROFILE: profile, STUDIO_MASTER_LANG: 'en', STUDIO_MASTER_NO_TUTORIAL: '1', ELECTRON_ENABLE_LOGGING: '' },
    timeout: 60000,
  });
  const win = await app.firstWindow();
  const errors = [];
  win.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  win.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await win.waitForFunction(() => window.app && window.app.editor && window.studio, null, { timeout: 30000 });
  await win.waitForTimeout(800);

  await test('versiunea programului = package.json, nume și profil', async () => {
    const v = await app.evaluate(({ app }) => ({ version: app.getVersion(), name: app.getName(), user: app.getPath('userData') }));
    assert.equal(v.version, pkg.version);
    assert.equal(v.name, 'Studio Master');
    assert.equal(v.user, profile, 'profilul de test e folosit');
  });

  await test('fereastra: titlu, o singură fereastră, interfața în engleză', async () => {
    assert.match(await win.title(), /Studio Master/);
    assert.equal((await app.windows()).length, 1);
    assert.equal(await win.evaluate(() => document.documentElement.lang), 'en');
    assert.ok(await win.locator('[data-action="ed-open"]').count());
  });

  await test('puntea „studio” (preload): fiecare funcție din preload.js există în pagină', async () => {
    const src = fs.readFileSync(path.join(root, 'preload.js'), 'utf8');
    const block = src.slice(src.indexOf("exposeInMainWorld('studio', {"));
    const names = [...block.matchAll(/^  ([a-zA-Z0-9]+):/gm)].map((m) => m[1]);
    assert.ok(names.length > 40, 'funcții în preload: ' + names.length);
    const missing = await win.evaluate((ns) => ns.filter((n) => typeof window.studio[n] !== 'function'), names);
    assert.deepEqual(missing, []);
    assert.equal(await win.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined', 'pagina nu are Node');
  });

  await test('exemple: se citesc din pachet (OggS); un nume străin e refuzat', async () => {
    const r = await win.evaluate(async () => { const u = await window.studio.readExample('exemplu-jazz-fragment.ogg'); return { n: u.length, magic: String.fromCharCode(...u.slice(0, 4)) }; });
    assert.ok(r.n > 100000, 'exemplu prea mic: ' + r.n); assert.equal(r.magic, 'OggS');
    for (const bad of ['../main.js', 'exemplu-x.wav', '/etc/passwd']) assert.equal(await win.evaluate(async (b) => window.studio.readExample(b).then(() => 'citit', () => 'refuzat'), bad), 'refuzat', bad);
  });

  await test('Deschide exemplul din ghid (decodare OGG în Electron)', async () => {
    await win.evaluate(() => window.app.openExample('fragment'));
    await win.waitForFunction(() => window.app.editor.doc.buf, null, { timeout: 30000 });
    const n = await win.evaluate(() => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate);
    assert.ok(n > 30 && n < 50, 'durată ' + n);
    await win.evaluate(() => window.app.editor.closeDoc && window.app.editor.closeDoc(window.app.editor.doc, true));
  });

  const wavPath = path.join(work, 'proba.wav');
  fs.writeFileSync(wavPath, makeWav(2, { amp: 0.4 }));

  await test('fs: citire și „există” pe un fișier făcut pe loc; nu există → fals', async () => {
    const r = await win.evaluate(async (p) => ({ n: (await window.studio.readFile(p)).length, e: await window.studio.exists(p), no: await window.studio.exists(p + '.nu') }), wavPath);
    assert.equal(r.n, fs.statSync(wavPath).size); assert.equal(r.e, true); assert.equal(r.no, false);
  });

  await test('deschide din cale, aplică Amplifică 50% și Salvează: fișierul de pe disc se rescrie', async () => {
    await win.evaluate(async (p) => { const u = await window.studio.readFile(p); await window.app.editor.loadFile({ name: 'proba.wav', path: p, data: u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) }); }, wavPath);
    await win.waitForFunction((p) => window.app.editor.doc.path === p, wavPath, { timeout: 10000 });
    await win.evaluate(() => window.app.editor.runEffect('amplify', { percent: 50 }));
    await win.waitForTimeout(600);
    const pk = await win.evaluate(() => { let m = 0; for (const c of window.app.editor.doc.buf.channels) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m; });
    assert.ok(Math.abs(pk - 0.2) < 0.01, 'în program: ' + pk);
    await win.locator('[data-action="ed-quicksave"]').click();
    await win.waitForFunction((p) => !window.app.editor.doc.dirty, wavPath, { timeout: 20000 });
    const w = readWav(fs.readFileSync(wavPath));
    assert.equal(w.frames, 2 * 44100); assert.equal(w.ch, 2);
    assert.ok(Math.abs(peakOf(w.chans) - 0.2) < 0.01, 'pe disc: ' + peakOf(w.chans));
    assert.deepEqual(fs.readdirSync(work).filter((f) => f.endsWith('.tmp')), [], 'fără fișiere temporare rămase');
  });

  await test('sink: rescrierea refuză formate nepotrivite și fișiere care nu există', async () => {
    const r = await win.evaluate(async (d) => ({
      ext: await window.studio.sinkOpenReplace(d + '/x.exe').then(() => 'ok', () => 'refuzat'),
      gone: await window.studio.sinkOpenReplace(d + '/nu-exista.wav').then(() => 'ok', () => 'refuzat'),
    }), work);
    assert.deepEqual(r, { ext: 'refuzat', gone: 'refuzat' });
  });

  await test('folderul de înregistrări are numele în engleză, sub profilul de test', async () => {
    const d = await win.evaluate(() => window.studio.recDefaultDir());
    assert.ok(d.startsWith(profile), d); assert.match(d, /Studio Master[\\/]Recordings$/);
  });

  await test('LV2 și recunoașterea vorbirii răspund (chiar dacă nu sunt pluginuri / model)', async () => {
    const r = await win.evaluate(async () => {
      const lv = window.studio.lv2List ? await window.studio.lv2List({ rescan: false }).catch((e) => ({ err: String(e) })) : null;
      const asr = await window.studio.asrStatus().catch((e) => ({ err: String(e) }));
      return { lv: Array.isArray(lv) ? 'lista' : lv && lv.plugins ? 'lista' : JSON.stringify(lv).slice(0, 80), asr: typeof asr === 'object' && asr && !asr.err ? Object.keys(asr).sort().join(',') : JSON.stringify(asr).slice(0, 80) };
    });
    assert.equal(r.lv, 'lista', 'lv2: ' + r.lv); assert.ok(r.asr && !r.asr.includes('err'), 'asr: ' + r.asr);
  });

  await test('fără erori în consolă pe tot parcursul', async () => {
    assert.deepEqual(errors.filter((e) => !/Autofill|DevTools/i.test(e)), []);
  });

  await test('profilul s-a scris în folderul de test (setări) și fereastra se închide curat', async () => {
    await win.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
    await app.close();
    assert.ok(fs.existsSync(profile) && fs.readdirSync(profile).length > 0, 'profil gol');
  });

  console.log(`\n${pass} trec, ${fail} eșuate, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  fs.rmSync(profile, { recursive: true, force: true }); fs.rmSync(work, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('Testul Electron a căzut: ' + (e && e.stack || e)); process.exit(1); });
