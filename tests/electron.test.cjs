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

  // Actualizarea (1.45): un „GitHub” fals pe 127.0.0.1. La început nu are nicio versiune (404), ca verificarea de la
  // pornire să nu deschidă fereastra în mijlocul celorlalte teste. Programul „instalat” e un fișier temporar (APPIMAGE).
  const http = require('node:http');
  const crypto = require('node:crypto');
  const NEW = Buffer.concat([Buffer.from('#!/bin/sh\necho programul nou\n'), crypto.randomBytes(3 * 1048576)]);
  const OLD = Buffer.from('#!/bin/sh\necho programul vechi\n');
  const BACK = Buffer.concat([Buffer.from('#!/bin/sh\necho versiunea de dinainte\n'), crypto.randomBytes(1048576)]); // 1.47: întoarcerea
  const fakeApp = path.join(work, 'Studio-Master.AppImage');
  fs.writeFileSync(fakeApp, OLD, { mode: 0o755 });
  const gh = { mode: 'none', hits: [] };
  const srv = http.createServer(async (q, r) => {
    gh.hits.push(q.url);
    const base = `http://127.0.0.1:${srv.address().port}`;
    const name = 'Studio-Master-99.0.0-x86_64.AppImage';
    if (q.url === '/latest') {
      if (gh.mode === 'none') { r.writeHead(404); return r.end('{"message":"Not Found"}'); }
      const asset = (n, size) => ({ name: n, size, browser_download_url: `${base}/dl/${n}` });
      r.writeHead(200, { 'Content-Type': 'application/json' });
      return r.end(JSON.stringify({ tag_name: 'v99.0.0', html_url: 'https://github.com/ProblemSolver007/Studio-master/releases/tag/v99.0.0', body: '## Ce e nou\n- **teste**', assets: [asset(name, NEW.length), asset(name + '.sha256', 90), asset('Studio-Master-99.0.0-Windows-x64.zip', 10)] }));
    }
    // 1.47: lista versiunilor (pentru „versiunea de dinainte”)
    const bname = 'Studio-Master-1.46.9-x86_64.AppImage';
    if (q.url === '/releases') {
      const asset = (n, size) => ({ name: n, size, browser_download_url: `${base}/dl/${n}` });
      const rel = (v, assets, extra = {}) => ({ tag_name: 'v' + v, html_url: `https://github.com/ProblemSolver007/Studio-master/releases/tag/v${v}`, assets, ...extra });
      r.writeHead(200, { 'Content-Type': 'application/json' });
      return r.end(JSON.stringify([rel('99.0.0', [asset(name, NEW.length), asset(name + '.sha256', 90)]), rel(pkg.version, []), rel('1.46.95', [asset('Studio-Master-1.46.95-x86_64.AppImage', 5), asset('Studio-Master-1.46.95-x86_64.AppImage.sha256', 5)], { draft: true }), rel('1.46.9', [asset(bname, BACK.length), asset(bname + '.sha256', 90)]), rel('1.44.0', [asset('Studio-Master-1.44.0-x86_64.AppImage', 5), asset('Studio-Master-1.44.0-x86_64.AppImage.sha256', 5)])]));
    }
    if (q.url === `/dl/${bname}.sha256`) { r.writeHead(200); return r.end(`${crypto.createHash('sha256').update(BACK).digest('hex')}  ${bname}\n`); }
    if (q.url === `/dl/${bname}`) { r.writeHead(200, { 'Content-Length': BACK.length }); return r.end(BACK); }
    if (q.url === `/dl/${name}.sha256`) {
      const h = crypto.createHash('sha256').update(gh.mode === 'bad' ? OLD : NEW).digest('hex');
      r.writeHead(200); return r.end(`${h}  ${name}\n`);
    }
    if (q.url === `/dl/${name}`) {
      r.writeHead(200, { 'Content-Length': NEW.length, 'Content-Type': 'application/octet-stream' });
      const step = Math.ceil(NEW.length / 8);
      for (let i = 0; i < NEW.length; i += step) { r.write(NEW.subarray(i, i + step)); await new Promise((ok) => setTimeout(ok, 90)); }
      return r.end();
    }
    r.writeHead(404); r.end();
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const updateApi = `http://127.0.0.1:${srv.address().port}/latest`;

  const app = await pw._electron.launch({
    executablePath: exe,
    args: ['--no-sandbox', '--disable-gpu'],
    env: { ...process.env, STUDIO_MASTER_PROFILE: profile, STUDIO_MASTER_LANG: 'en', STUDIO_MASTER_NO_TUTORIAL: '1', ELECTRON_ENABLE_LOGGING: '', STUDIO_MASTER_UPDATE_API: updateApi, STUDIO_MASTER_UPDATE_NO_RELAUNCH: '1', APPIMAGE: fakeApp },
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

  await test('mărimea din Atelier (1.48): zoom-ul ferestrei 90–120 %, cu limite; înapoi la 100 %', async () => {
    const w0 = await win.evaluate(() => window.innerWidth);
    await win.evaluate(() => window.studio.setZoom(1.2));
    await win.waitForFunction((w) => window.innerWidth < w * 0.9, w0);
    const w1 = await win.evaluate(() => window.innerWidth);
    assert.ok(Math.abs(w1 * 1.2 - w0) < 4, `la 120 %: ${w0} → ${w1}`);
    await win.evaluate(() => window.studio.setZoom(5)); // peste limită: rămâne 120 %
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(Math.abs((await win.evaluate(() => window.innerWidth)) - w1) < 3, 'limita de sus');
    await win.evaluate(() => window.studio.setZoom(1));
    await win.waitForFunction((w) => Math.abs(window.innerWidth - w) < 3, w0);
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

  await test('deschide din cale, aplică Amplifică 50% (în fundal) și Salvează: fișierul de pe disc se rescrie', async () => {
    await win.evaluate(async (p) => { const u = await window.studio.readFile(p); await window.app.editor.loadFile({ name: 'proba.wav', path: p, data: u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) }); }, wavPath);
    await win.waitForFunction((p) => window.app.editor.doc.path === p, wavPath, { timeout: 10000 });
    await win.evaluate(() => window.app.editor.runEffect('amplify', { percent: 50 }));
    await win.waitForTimeout(600);
    // 1.50: efectul a mers în firul de fundal (pornit dintr-un Blob, cum permite CSP-ul programului)
    assert.ok((await win.evaluate(() => window.__smFxJobs || 0)) >= 1, 'efectul a rulat în fundal');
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

  await test('actualizarea (1.45): verificarea de la pornire întreabă GitHub și, fără versiune nouă, nu deranjează', async () => {
    const t = Date.now();
    while (!gh.hits.includes('/latest') && Date.now() - t < 15000) await win.waitForTimeout(250);
    assert.ok(gh.hits.includes('/latest'), 'n-a întrebat GitHub la pornire');
    await win.waitForTimeout(300);
    assert.equal(await win.locator('[data-role="upd-dialog"]').count(), 0);
    assert.equal(await win.locator('[data-action="update"]').isVisible(), true, 'butonul din bară se vede');
    const s = await win.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}').update || {});
    assert.ok(s.last && Date.now() - s.last < 120000, 'data verificării e ținută minte: ' + JSON.stringify(s));
    assert.deepEqual(await win.evaluate(() => window.studio.updateInfo()), { version: pkg.version, kind: 'appimage', repo: 'ProblemSolver007/Studio-master' });
  });

  await test('actualizarea (1.45): versiune nouă, dar amprenta greșită → nu se instalează nimic', async () => {
    gh.mode = 'bad';
    const info = await win.evaluate(() => window.studio.updateCheck());
    assert.equal(info.ok, true); assert.equal(info.newer, true); assert.equal(info.version, '99.0.0'); assert.equal(info.kind, 'appimage');
    assert.equal(info.asset.name, 'Studio-Master-99.0.0-x86_64.AppImage');
    assert.equal(info.notes, 'Ce e nou\n- teste');
    const r = await win.evaluate((a) => window.studio.updateDownload(a).then(() => 'instalat', (e) => String(e.message || e)), info.asset);
    assert.match(r, /checksum does not match/);
    assert.deepEqual(fs.readFileSync(fakeApp), OLD, 'programul a rămas cel vechi');
    const dir = path.join(profile, 'actualizari');
    assert.deepEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], [], 'nimic rămas pe jumătate');
    assert.match(await win.evaluate(() => window.studio.updateInstall().then(() => 'da', (e) => String(e.message || e))), /not downloaded/);
  });

  await test('actualizarea (1.45): adrese străine și fișiere cu alt nume sunt refuzate', async () => {
    const base = updateApi.replace('/latest', '');
    const tries = [
      { name: 'Studio-Master-99.0.0-x86_64.AppImage', url: 'https://exemplu.ro/a.AppImage', sha: 'https://exemplu.ro/a.sha256' },
      { name: 'Studio-Master-99.0.0-x86_64.AppImage', url: 'http://github.com/a.AppImage', sha: base + '/dl/x.sha256' },
      { name: 'program-rau.sh', url: base + '/dl/program-rau.sh', sha: base + '/dl/program-rau.sh.sha256' },
      { name: '../../.bashrc', url: base + '/dl/x', sha: base + '/dl/x.sha256' },
    ];
    for (const a of tries) {
      const r = await win.evaluate((x) => window.studio.updateDownload(x).then(() => 'descărcat', (e) => String(e.message || e)), a);
      assert.match(r, /not allowed|not the expected/, JSON.stringify(a) + ' → ' + r);
    }
    assert.equal(await win.evaluate(() => window.studio.updateOpenPage('https://exemplu.ro/')), false);
    assert.equal(await win.evaluate(() => window.studio.updateShowFile('/etc/passwd')), false);
    assert.deepEqual(fs.readFileSync(fakeApp), OLD);
  });

  await test('actualizarea (1.45): din butonul din bară — descarcă cu progres, verifică și înlocuiește programul', async () => {
    gh.mode = 'good';
    await win.locator('[data-action="update"]').click();
    await win.locator('[data-role="upd-dialog"]').waitFor({ timeout: 10000 });
    assert.match(await win.locator('[data-role="upd-dialog"]').textContent(), /Version 99\.0\.0 is ready to install\. You have /);
    assert.equal(await win.locator('.upd-dot').isVisible(), true);
    await win.locator('[data-role="upd-go"]').click();
    await win.waitForFunction(() => /Downloading: \d/.test(document.querySelector('[data-role="upd-progress"]').textContent), null, { timeout: 10000 });
    await win.waitForFunction(() => /restarts with version 99\.0\.0/.test(document.querySelector('[data-role="upd-progress"]').textContent), null, { timeout: 20000 });
    assert.equal(await win.evaluate(() => parseFloat(document.querySelector('[data-role="upd-fill"]').style.width)), 100);
    const got = fs.readFileSync(fakeApp);
    assert.ok(got.equals(NEW), 'programul a fost înlocuit cu cel nou');
    assert.ok(fs.statSync(fakeApp).mode & 0o100, 'și se poate porni (executabil)');
    assert.deepEqual(fs.readdirSync(work).filter((f) => f.startsWith('.')), [], 'fără fișiere temporare lângă program');
    assert.deepEqual(fs.readdirSync(path.join(profile, 'actualizari')), [], 'descărcarea a fost ștearsă după instalare');
    await win.keyboard.press('Escape');
  });

  await test('întoarcerea (1.47): Setări → „Go back to 1.46.9” — descarcă versiunea de dinainte, o verifică și înlocuiește programul', async () => {
    const prev = await win.evaluate(() => window.studio.updatePrevious());
    assert.equal(prev.ok, true); assert.equal(prev.version, '1.46.9'); assert.equal(prev.kind, 'appimage'); assert.equal(prev.asset.rollback, true);
    await win.locator('[data-action="settings"]').click();
    const back = win.locator('[data-role="update-back"]');
    await back.scrollIntoViewIfNeeded();
    await win.waitForFunction(() => document.querySelector('[data-role="update-back"]') && !document.querySelector('[data-role="update-back"]').disabled, null, { timeout: 10000 });
    assert.equal(await win.locator('[data-role="update-prev"]').textContent(), 'Previous version: 1.46.9');
    assert.equal(await back.textContent(), 'Go back to 1.46.9');
    await back.click();
    await win.locator('[data-role="upd-dialog"]').waitFor({ timeout: 10000 });
    assert.match(await win.locator('[data-role="upd-dialog"]').textContent(), /Go back to 1\.46\.9\? You have /);
    await win.locator('[data-role="upd-go"]').click();
    await win.waitForFunction(() => /restarts with version 1\.46\.9/.test(document.querySelector('[data-role="upd-progress"]').textContent), null, { timeout: 20000 });
    assert.ok(fs.readFileSync(fakeApp).equals(BACK), 'programul a fost înlocuit cu versiunea de dinainte');
    const s = await win.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}').update || {});
    assert.equal(s.skip, pkg.version, 'versiunea lăsată nu mai e anunțată');
    await win.keyboard.press('Escape');
    await win.keyboard.press('Escape');
  });

  await test('fără erori în consolă pe tot parcursul', async () => {
    assert.deepEqual(errors.filter((e) => !/Autofill|DevTools/i.test(e)), []);
  });

  await test('profilul s-a scris în folderul de test (setări) și fereastra se închide curat', async () => {
    await win.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
    await app.close();
    assert.ok(fs.existsSync(profile) && fs.readdirSync(profile).length > 0, 'profil gol');
  });

  srv.close();
  console.log(`\n${pass} trec, ${fail} eșuate, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  fs.rmSync(profile, { recursive: true, force: true }); fs.rmSync(work, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('Testul Electron a căzut: ' + (e && e.stack || e)); process.exit(1); });
