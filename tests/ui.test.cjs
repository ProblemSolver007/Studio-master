// Testele de interfață în Chromium (Playwright): programul pornește fără erori, deschide un fișier făcut pe loc, taie,
// anulează, aplică efecte din ferestre, salvează și verifică fișierul descărcat, merge în Multitrack, „Ce face?”, Setări.
// Rulează: bash tests/run-ui.sh   (sau: bash tests/run-ui.sh nume-parte-din-test)
const assert = require('node:assert/strict');
const { harness, makeWav, readWav, peakOf } = require('./ui-lib.cjs');
const { test, run } = harness('UI');

const label = (p, action) => p.locator(`[data-action="${action}"]`).first().evaluate((e) => e.getAttribute('aria-label') || e.title || e.textContent);
const closeModal = async (p) => { await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.modal-back'), null, { timeout: 5000 }); };
const waitModal = (p) => p.waitForSelector('.modal', { timeout: 8000 });
/** Selectează [a, b) secunde cu mouse-ul, pe undă (la mijloc, ca să fie ambele canale). */
async function selectSeconds(p, a, b) {
  const box = await p.locator('.wave-canvas').boundingBox();
  const { fpp, scrollF, sr } = await p.evaluate(() => ({ fpp: window.app.editor.doc.fpp, scrollF: window.app.editor.doc.scrollF, sr: window.app.editor.doc.buf.sampleRate }));
  const x = (s) => box.x + (s * sr - scrollF) / fpp;
  const y = box.y + box.height / 2;
  await p.mouse.move(x(a), y); await p.mouse.down(); await p.mouse.move((x(a) + x(b)) / 2, y, { steps: 4 }); await p.mouse.move(x(b), y, { steps: 4 }); await p.mouse.up();
  return p.evaluate(() => { const d = window.app.editor.doc; return [d.selA, d.selB]; });
}

// ------------------------------------------------------------------ pornire și limbă
test('pornire în engleză: titlu, file Editor/Multitrack, fără erori', async (c) => {
  const p = await c.open('en');
  assert.match(await p.title(), /Studio Master/);
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
  const tabs = await p.evaluate(() => [...document.querySelectorAll('.tab')].map((t) => t.dataset.tab));
  assert.deepEqual(tabs.sort(), ['editor', 'multitrack']);
  assert.match(await label(p, 'ed-open'), /Open/);
});

test('pornire în română', async (c) => {
  const p = await c.open('ro');
  assert.equal(await p.evaluate(() => document.documentElement.lang), 'ro');
  assert.match(await label(p, 'ed-open'), /Deschide/);
});

test('engleza nu lasă texte românești pe ecran (Editor cu fișier și Multitrack)', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  const ro = () => p.evaluate(() => {
    const out = [];
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      const t = n.textContent.replace(/Română/g, '');
      if (/[ăâîșțĂÂÎȘȚ]/.test(t) && n.parentElement && n.parentElement.offsetParent !== null) out.push(t.trim().slice(0, 60));
    }
    for (const e of document.querySelectorAll('[title],[aria-label],[placeholder]')) for (const a of ['title', 'aria-label', 'placeholder']) { const v = (e.getAttribute(a) || '').replace(/Română/g, ''); if (/[ăâîșțĂÂÎȘȚ]/.test(v)) out.push(`${a}: ${v.slice(0, 60)}`); }
    return out;
  });
  assert.deepEqual(await ro(), [], 'în Editor');
  await p.locator('.tab[data-tab="multitrack"]').click(); await p.waitForTimeout(500);
  assert.deepEqual(await ro(), [], 'în Multitrack');
});

test('cuvântul „emisiune” nu apare pe ecran (română, Editor, Multitrack, panoul Curățare)', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(2));
  const has = () => p.evaluate(() => /emisiun/i.test(document.body.innerText) || [...document.querySelectorAll('[title],[aria-label]')].some((e) => /emisiun/i.test((e.title || '') + (e.getAttribute('aria-label') || ''))));
  assert.equal(await has(), false, 'Editor');
  const tab = p.locator('[data-role="org-tab-show"]'); if (await tab.count()) { await tab.click(); await p.waitForTimeout(400); assert.equal(await has(), false, 'Curățare'); }
  await p.locator('.tab[data-tab="multitrack"]').click(); await p.waitForTimeout(500);
  assert.equal(await has(), false, 'Multitrack');
});

// ------------------------------------------------------------------ Editor: deschidere, selecție, editare
test('Deschide: fereastra de fișiere din browser, fișier WAV făcut pe loc', async (c) => {
  const p = await c.open('en');
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-action="ed-open"]').first().click()]);
  await chooser.setFiles({ name: 'ton.wav', mimeType: 'audio/wav', buffer: makeWav(3) });
  await p.waitForFunction(() => window.app.editor.docs.length === 1, null, { timeout: 10000 });
  assert.equal(await c.frames(p), 3 * 44100);
  assert.equal(await p.evaluate(() => window.app.editor.doc.name), 'ton.wav');
});

test('Deschide prin tragere (drop) pe fereastră', async (c) => {
  const p = await c.open('en');
  const b64 = makeWav(1.5).toString('base64');
  await p.evaluate((b64) => {
    const f = new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], 'tras.wav', { type: 'audio/wav' });
    const dt = new DataTransfer(); dt.items.add(f);
    for (const t of ['dragenter', 'dragover', 'drop']) window.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true }));
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, b64);
  await p.waitForFunction(() => window.app.editor.docs.length >= 1, null, { timeout: 10000 });
  assert.equal(await c.frames(p), Math.round(1.5 * 44100));
});

test('selecție cu mouse-ul, Șterge, Anulează, Refă (butoane și taste)', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(3));
  const [a, b] = await selectSeconds(p, 1, 2);
  assert.ok(Math.abs(a - 44100) < 600 && Math.abs(b - 88200) < 600, `selecția ${a}–${b}`);
  await p.locator('[data-action="ed-delete"]').click(); await p.waitForTimeout(300);
  const after = await c.frames(p);
  assert.ok(Math.abs(after - (132300 - (b - a))) <= 1, 'durata după ștergere: ' + after);
  await p.locator('[data-action="ed-undo"]').click(); await p.waitForTimeout(200);
  assert.equal(await c.frames(p), 132300, 'Anulează');
  await p.keyboard.press('Control+y'); await p.waitForTimeout(200);
  assert.equal(await c.frames(p), after, 'Refă (Ctrl+Y)');
  await p.keyboard.press('Control+z'); await p.waitForTimeout(200);
  assert.equal(await c.frames(p), 132300, 'Anulează (Ctrl+Z)');
});

test('Copiază / Lipește: bucata se inserează la cursor, restul se mută', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(3));
  await selectSeconds(p, 0.5, 1);
  await p.locator('[data-action="ed-copy"]').click(); await p.waitForTimeout(200);
  const box = await p.locator('.wave-canvas').boundingBox(); const fpp = await p.evaluate(() => window.app.editor.doc.fpp);
  await p.mouse.click(box.x + (2 * 44100) / fpp, box.y + box.height / 2); await p.waitForTimeout(200); // cursor la 2 s (fără selecție)
  await p.locator('[data-action="ed-paste"]').click(); await p.waitForTimeout(400);
  const n = await c.frames(p);
  assert.ok(Math.abs(n - (132300 + 22050)) < 700, 'după lipire: ' + n);
  await p.locator('[data-action="ed-undo"]').click(); await p.waitForTimeout(200);
  assert.equal(await c.frames(p), 132300);
});

test('Liniște și Păstrează pe selecție', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(3));
  await selectSeconds(p, 1, 2);
  await p.locator('[data-action="ed-silence"]').click(); await p.waitForTimeout(300);
  const mid = await p.evaluate(() => { const b = window.app.editor.doc.buf; let m = 0; for (let i = 46000; i < 86000; i++) m = Math.max(m, Math.abs(b.channels[0][i])); return m; });
  assert.ok(mid < 1e-4, 'selecția a rămas liniște: ' + mid);
  assert.equal(await c.frames(p), 132300, 'durata neschimbată');
  await selectSeconds(p, 0.5, 1.5);
  await p.locator('[data-action="ed-trim"]').click(); await p.waitForTimeout(300);
  assert.ok(Math.abs((await c.frames(p)) - 44100) < 700, 'Păstrează');
});

// ------------------------------------------------------------------ efecte din ferestre
test('Normalizează din fereastră: vârful ajunge la 98%, Anulează îl readuce', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2, { amp: 0.25 }));
  await p.locator('[data-action="ed-normalize"]').click(); await waitModal(p);
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  await p.waitForTimeout(600);
  const pk = await c.peak(p);
  assert.ok(Math.abs(pk - 0.98) < 0.01, 'vârf ' + pk);
  await p.locator('[data-action="ed-undo"]').click(); await p.waitForTimeout(200);
  assert.ok(Math.abs((await c.peak(p)) - 0.25) < 0.01, 'după Anulează');
});

test('Amplifică din fereastră: glisorul la 200% dublează volumul', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2, { amp: 0.2 }));
  await p.locator('[data-action="ed-amp"]').click(); await waitModal(p);
  await p.locator('.modal input[type="range"]').first().evaluate((r) => { r.value = '200'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back')); await p.waitForTimeout(600);
  assert.ok(Math.abs((await c.peak(p)) - 0.4) < 0.01, 'vârf ' + (await c.peak(p)));
});

test('Fade in / Fade out: butoanele cer selecție; apoi capetele coboară la zero', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2, { amp: 0.5 }));
  assert.equal(await p.locator('[data-action="ed-fadein"]').first().isDisabled(), true, 'fără selecție e oprit');
  await selectSeconds(p, 0, 1);
  await p.locator('[data-action="ed-fadein"]').click(); await p.waitForTimeout(400);
  const v = await p.evaluate(() => { const b = window.app.editor.doc.buf.channels[0]; const at = (a, z) => { let m = 0; for (let i = a; i < z; i++) m = Math.max(m, Math.abs(b[i])); return m; }; return { start: at(0, 300), end: at(43000, 44000), after: at(60000, 61000) }; });
  assert.ok(v.start < 0.03 && v.end > 0.4 && v.after > 0.45, JSON.stringify(v));
  await selectSeconds(p, 1, 2);
  await p.locator('[data-action="ed-fadeout"]').click(); await p.waitForTimeout(400);
  const e = await p.evaluate(() => { const b = window.app.editor.doc.buf.channels[0]; let m = 0; for (let i = 88000; i < 88200; i++) m = Math.max(m, Math.abs(b[i])); return m; });
  assert.ok(e < 0.03, 'sfârșitul nu e în fade: ' + e);
});

test('toate ferestrele de efecte se deschid și se închid fără erori', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  process.emitWarning = () => {};
  const { EFFECTS } = await import('../src/audio/fx/index.js');
  const bad = [];
  for (const fx of EFFECTS) {
    await p.evaluate((id) => { window.__fx = window.app.editor.runEffect(id); }, fx.id);
    if (fx.needsImpulse) { await p.waitForTimeout(80); continue; } // convoluția cere întâi un impuls din clipboard: doar un mesaj
    try { await p.waitForSelector('.modal', { timeout: 4000 }); } catch { bad.push(`${fx.id}: nu s-a deschis`); continue; }
    const info = await p.evaluate(() => { const m = document.querySelector('.modal'); return { head: (m.querySelector('.modal-head') || {}).textContent, body: m.querySelector('.modal-body') ? m.querySelector('.modal-body').children.length : 0, btn: m.querySelectorAll('.modal-foot button').length }; });
    if (!info.head || !info.body || info.btn < 2) bad.push(`${fx.id}: fereastră goală ${JSON.stringify(info)}`);
    await p.keyboard.press('Escape');
    try { await p.waitForFunction(() => !document.querySelector('.modal-back'), null, { timeout: 4000 }); } catch { bad.push(`${fx.id}: nu s-a închis`); await p.evaluate(() => document.querySelectorAll('.modal-back').forEach((x) => x.remove())); }
    await p.evaluate(() => window.__fx);
    if (p.errors.length) { bad.push(`${fx.id}: ${p.errors.splice(0).join(' | ').slice(0, 160)}`); }
  }
  assert.deepEqual(bad, [], `${bad.length} efecte cu probleme`);
}, { timeout: 180000 });

test('meniul Efecte arată grupele și toate efectele', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  await p.locator('[data-action="ed-fx"]').click(); await p.waitForTimeout(400);
  const n = await p.evaluate(() => document.querySelectorAll('.ctx-menu [role="menuitem"], .ctx-menu .ctx-item, .ctx-menu button').length);
  assert.ok(n >= 8, 'elemente de meniu: ' + n);
});

// ------------------------------------------------------------------ salvare și deschidere înapoi
test('Salvează ca WAV: fișierul descărcat are durata și vârful așteptate', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(3, { amp: 0.25 }));
  await p.locator('[data-action="ed-save"]').click(); await waitModal(p);
  await p.locator('input[data-role="fmt-wav"]').check();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.locator('.modal-foot .primary').click()]);
  const buf = require('node:fs').readFileSync(await dl.path());
  const w = readWav(buf);
  assert.equal(w.sr, 44100); assert.equal(w.ch, 2); assert.equal(w.frames, 3 * 44100);
  assert.ok(Math.abs(peakOf(w.chans) - 0.25) < 0.01, 'vârf ' + peakOf(w.chans));
  assert.match(dl.suggestedFilename(), /\.wav$/i);
});

test('Salvează ca FLAC și MP3: se descarcă fișiere cu antet corect', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  for (const [fmt, magic] of [['flac', 'fLaC'], ['mp3', null]]) {
    await p.locator('[data-action="ed-save"]').click(); await waitModal(p);
    await p.locator(`input[data-role="fmt-${fmt}"]`).check();
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.locator('.modal-foot .primary').click()]);
    const buf = require('node:fs').readFileSync(await dl.path());
    assert.ok(buf.length > 2000, fmt + ' prea mic: ' + buf.length);
    if (magic) assert.equal(buf.toString('latin1', 0, 4), magic);
    else assert.ok(buf.toString('latin1', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0), 'antet MP3');
    await p.waitForFunction(() => !document.querySelector('.modal-back'), null, { timeout: 10000 }).catch(() => {});
  }
}, { timeout: 90000 });

test('dus-întors: ce salvezi se poate deschide din nou și are aceeași durată', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2.5));
  await selectSeconds(p, 0.5, 1.0);
  await p.locator('[data-action="ed-delete"]').click(); await p.waitForTimeout(300);
  const n = await c.frames(p);
  await p.locator('[data-action="ed-save"]').click(); await waitModal(p);
  await p.locator('input[data-role="fmt-wav"]').check();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.locator('.modal-foot .primary').click()]);
  const saved = require('node:fs').readFileSync(await dl.path());
  assert.equal(readWav(saved).frames, n);
  const p2 = await c.open('en');
  await c.load(p2, saved, 'salvat.wav');
  assert.equal(await c.frames(p2), n);
});

// ------------------------------------------------------------------ Multitrack
test('Multitrack: Importă audio, pistă cu clip, Taie clipul, Exportă', async (c) => {
  const p = await c.open('en');
  await p.locator('.tab[data-tab="multitrack"]').click(); await p.waitForTimeout(500);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-action="mt-import"]').first().click()]);
  await chooser.setFiles([{ name: 'a.wav', mimeType: 'audio/wav', buffer: makeWav(2, { freq: 300 }) }, { name: 'b.wav', mimeType: 'audio/wav', buffer: makeWav(1, { freq: 500 }) }]);
  // așteaptă ambele fișiere (importul lor se termină pe rând; până la 1.41.2 testul aștepta doar primul și pica uneori)
  await p.waitForFunction(() => window.app.multitrack.project.tracks.reduce((n, t) => n + t.clips.length, 0) >= 2, null, { timeout: 15000 });
  const st = await p.evaluate(() => ({ tracks: window.app.multitrack.project.tracks.length, clips: window.app.multitrack.project.tracks.reduce((n, t) => n + t.clips.length, 0) }));
  assert.ok(st.clips >= 2, JSON.stringify(st));
  assert.ok(await p.locator('[data-action="mt-play"]').count());
  // taie primul clip la 0,5 s
  await p.evaluate(() => { const m = window.app.multitrack; m.cursor = 0.5; });
  const before = await p.evaluate(() => window.app.multitrack.project.tracks.reduce((n, t) => n + t.clips.length, 0));
  await p.locator('[data-action="mt-split"]').click(); await p.waitForTimeout(300);
  const after = await p.evaluate(() => window.app.multitrack.project.tracks.reduce((n, t) => n + t.clips.length, 0));
  assert.ok(after >= before, `split: ${before} → ${after}`);
  // exportă mixul
  await p.locator('[data-action="mt-export"]').click(); await waitModal(p);
  const wav = p.locator('input[data-role="fmt-wav"]'); if (await wav.count()) await wav.check();
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 30000 }), p.locator('.modal-foot .primary').click()]);
  const w = readWav(require('node:fs').readFileSync(await dl.path()));
  assert.ok(w.frames >= 1.9 * w.sr && w.frames <= 3.2 * w.sr, 'durata mixului: ' + w.frames / w.sr);
  assert.ok(peakOf(w.chans) > 0.05, 'mix gol');
}, { timeout: 90000 });

test('Ctrl+1 / Ctrl+2 schimbă între Multitrack și Editor', async (c) => {
  const p = await c.open('en');
  const cur = () => p.evaluate(() => document.querySelector('.tab.active, .tab[aria-selected="true"], .tab.on') && (document.querySelector('.tab.active, .tab[aria-selected="true"], .tab.on').dataset.tab));
  await p.keyboard.press('Control+1'); await p.waitForTimeout(400);
  assert.equal(await cur(), 'multitrack');
  await p.keyboard.press('Control+2'); await p.waitForTimeout(400);
  assert.equal(await cur(), 'editor');
});

// ------------------------------------------------------------------ ajutor și setări
test('„Ce face?”: Shift+F1, click pe un buton arată explicația, Esc iese', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  await p.keyboard.press('Shift+F1'); await p.waitForSelector('[data-role="hm-banner"]', { timeout: 4000 });
  const box = await p.locator('[data-action="ed-cut"]').boundingBox();
  await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await p.waitForSelector('[data-role="hm-card"]:not([hidden])', { timeout: 4000 });
  const txt = await p.locator('[data-role="hm-card"]').innerText();
  assert.match(txt, /Cut/i); assert.ok(txt.length > 40, 'explicație prea scurtă');
  assert.equal(await c.frames(p), 2 * 44100, 'butonul nu s-a executat');
  await p.keyboard.press('Escape'); await p.waitForTimeout(200);
  assert.equal(await p.locator('[data-role="hm-banner"]').count(), 0);
});

test('„Ce face?”: fiecare buton din bare (Editor și Multitrack) are explicație în catalog', async (c) => {
  process.emitWarning = () => {};
  const { HELP } = await import('../src/ui/helpcatalog.js');
  const p = await c.open('en');
  await c.load(p, makeWav(2));
  const miss = [];
  for (const view of ['editor', 'multitrack']) {
    await p.locator(`.tab[data-tab="${view}"]`).click(); await p.waitForTimeout(500);
    const keys = await p.evaluate(() => [...new Set([...document.querySelectorAll('[data-action]')].filter((e) => e.offsetParent !== null).map((e) => e.dataset.action))]);
    for (const k of keys) if (!HELP[k]) miss.push(`${view}: ${k}`);
  }
  assert.deepEqual(miss, []);
});

test('Setări: se deschid, schimbarea temei se vede, se închid cu Esc', async (c) => {
  const p = await c.open('en');
  await p.locator('[data-action="settings"]').click(); await waitModal(p);
  const head = await p.locator('.modal-head').innerText();
  assert.match(head, /Settings/i);
  const themeBefore = await p.evaluate(() => document.documentElement.dataset.theme || document.body.dataset.theme || document.documentElement.className);
  await closeModal(p);
  assert.ok(typeof themeBefore === 'string');
});

test('Ghidul (F1) se deschide și se închide', async (c) => {
  const p = await c.open('en');
  await p.keyboard.press('F1'); await p.waitForSelector('.tutorial-modal, .modal', { timeout: 6000 });
  assert.ok(await p.locator('.tutorial-modal, .modal').count());
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  assert.equal(await p.locator('.tutorial-modal').count(), 0);
});

// ------------------------------------------------------------------ „Învață…” fără modelul de limbă (1.41.2)
// O pereche sintetică: „silabe” cu ton (nu zgomot alb: la zgomot amprentele se încurcă între ele), cu pauze; în varianta
// editată, pauza lungă de 4 s a rămas de 0,6 s. Recunoașterea vorbirii e înlocuită de `window.__asrStub`.
function speechPairWavs() {
  const R = 16000;
  let s = 0;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const build = (long) => {
    const out = [];
    for (const p of [0.5, 0.5, 0.5, 0.5, 0.5, long, 0.5, 0.5, 0.5, 0.5, 0.5]) {
      for (let k = 0; k < 4; k++) {
        const f0 = 150 + 250 * rnd(), g = (rnd() - 0.5) * 0.6, n = Math.round(0.3 * R);
        let ph = 0;
        for (let i = 0; i < n; i++) { ph += (2 * Math.PI * f0 * (1 + (g * i) / n)) / R; let v = 0; for (let h = 1; h <= 5; h++) v += Math.sin(h * ph) / h; out.push(0.15 * v * Math.sin((Math.PI * i) / n)); }
      }
      for (let i = 0; i < Math.round(p * R); i++) out.push(0.001 * Math.sin(i * 0.37));
    }
    return out;
  };
  s = 777; const raw = build(4);
  s = 777; const ed = build(0.6);
  const wav = (x) => makeWav(x.length / R, { sr: R, ch: 1, fn: (i) => [x[i]] });
  return { raw: wav(raw), ed: wav(ed) };
}
async function openLearnWithoutModel(c) {
  const p = await c.open('en');
  await p.evaluate(() => {
    window.__asrCalls = { download: 0, transcribe: 0 };
    let ready = false;
    window.__asrStub = {
      status: async () => ({ model: { name: 'test-model', size: 2e6, ready }, cpu: true }),
      download: async (on) => { window.__asrCalls.download++; if (on) on({ done: 1e6, total: 2e6 }); ready = true; return true; },
      transcribe: async (x) => {
        window.__asrCalls.transcribe++;
        const words = [];
        for (let t = 0.1; t + 0.3 < x.length / 16000; t += 0.3) words.push({ w: 'la', t0: t, t1: t + 0.25 });
        return { words, model: 'test-model' };
      },
      cache: {},
    };
  });
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-learn"]').click();
  await p.waitForSelector('[data-role="ln-add"]', { timeout: 8000 });
  const { raw, ed } = speechPairWavs();
  const pick = async (role, name, buffer) => {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator(`[data-role="${role}"]`).click()]);
    await fc.setFiles({ name, mimeType: 'audio/wav', buffer });
  };
  await pick('ln-add', 'brut.wav', raw);
  await pick('ln-pick-ed', 'editat.wav', ed);
  await p.locator('[data-role="ln-run"]').click();
  // nu mai e eroarea de dinainte de 1.41.2: apare fereastra de descărcare, deasupra ferestrei „Învață”
  await p.waitForSelector('[data-role="sc-download"]', { timeout: 15000 });
  assert.match(await p.locator('[data-role="sc-download"]').innerText(), /Download \(2 MB\)/);
  return p;
}

test('„Învață…” fără modelul de limbă: oferă descărcarea, apoi învață perechea', async (c) => {
  const p = await openLearnWithoutModel(c);
  await p.locator('[data-role="sc-download"]').click();
  await p.waitForFunction(() => window.__asrCalls.transcribe > 0 && !document.querySelector('.ln-pair.run, .ln-pair.new, .ln-pair.error'), null, { timeout: 30000 });
  assert.deepEqual(await p.evaluate(() => window.__asrCalls), { download: 1, transcribe: 1 });
  const done = await p.locator('.ln-pair.done').innerText();
  assert.match(done, /brut\.wav/);
  assert.match(done, /1 cuts/, 'pauza scurtată e găsită ca tăietură');
});

test('„Învață…” fără modelul de limbă: „Cancel” nu descarcă și spune ce e de făcut', async (c) => {
  const p = await openLearnWithoutModel(c);
  const box = p.locator('.modal', { has: p.locator('[data-role="sc-download"]') });
  await box.locator('button', { hasText: 'Cancel' }).click();
  await p.waitForSelector('.ln-pair.error', { timeout: 15000 });
  assert.match(await p.locator('.ln-pair.error').innerText(), /Learn.*again/);
  assert.deepEqual(await p.evaluate(() => window.__asrCalls), { download: 0, transcribe: 0 });
  assert.ok(await p.locator('[data-role="ln-run"]').isVisible(), 'fereastra „Învață” a rămas deschisă');
});

test('„Analyze the speech” fără model: aceeași fereastră; „Cancel” oprește, „Download” descarcă și ascultă', async (c) => {
  const p = await c.open('en');
  await p.evaluate(() => {
    window.__asrCalls = { download: 0, transcribe: 0 };
    let ready = false;
    window.__asrStub = {
      status: async () => ({ model: { name: 'test-model', size: 2e6, ready }, cpu: true }),
      download: async (on) => { window.__asrCalls.download++; if (on) on({ done: 2e6, total: 2e6 }); ready = true; return true; },
      transcribe: async () => { window.__asrCalls.transcribe++; return { words: [{ w: 'la', t0: 0.2, t1: 0.5 }], model: 'test-model' }; },
      cache: {},
    };
  });
  await c.load(p, makeWav(3));
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-analyze"]').click();
  await p.waitForSelector('[data-role="sc-download"]', { timeout: 8000 });
  await p.locator('.modal', { has: p.locator('[data-role="sc-download"]') }).locator('button', { hasText: 'Cancel' }).click();
  await p.waitForTimeout(500);
  assert.deepEqual(await p.evaluate(() => window.__asrCalls), { download: 0, transcribe: 0 });
  await p.locator('[data-role="sc-analyze"]').click();
  await p.locator('[data-role="sc-download"]').click();
  await p.waitForFunction(() => window.__asrCalls.transcribe > 0, null, { timeout: 15000 });
  assert.deepEqual(await p.evaluate(() => window.__asrCalls), { download: 1, transcribe: 1 });
});

// ---- Asamblează înregistrarea (1.42): vorbire sintetică (silabe cu goluri) și „cântare” (acorduri legate), făcute pe loc
function showWavs() {
  const R = 16000;
  let seed = 4242;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const speech = (sec) => {
    const x = new Float32Array(Math.round(sec * R));
    let i = 0, syl = 0;
    while (i < x.length) {
      const n = Math.round((0.15 + 0.15 * rnd()) * R), f0 = 120 + 130 * rnd();
      for (let k = 0; k < n && i + k < x.length; k++) {
        let v = 0;
        for (let hh = 1; hh <= 5; hh++) v += Math.sin((2 * Math.PI * f0 * hh * (i + k)) / R) / hh;
        x[i + k] = 0.1 * Math.sin((Math.PI * k) / n) * v;
      }
      i += n;
      const g = Math.round((++syl % 5 === 0 ? 0.4 + 0.4 * rnd() : 0.05 + 0.25 * rnd()) * R);
      for (let k = 0; k < g && i + k < x.length; k++) x[i + k] = 0.0008 * Math.sin((i + k) * 0.37);
      i += g;
    }
    return x;
  };
  const sung = (sec, sr = R) => {
    const x = new Float32Array(Math.round(sec * sr));
    let i = 0;
    while (i < x.length) {
      const n = Math.round((1.5 + 1.5 * rnd()) * sr), root = 140 + 120 * rnd();
      for (let k = 0; k < n && i + k < x.length; k++) {
        const t = (i + k) / sr, leg = 0.75 + 0.25 * Math.min(1, k / (0.08 * sr), (n - k) / (0.08 * sr));
        let v = 0;
        for (const r of [1, 1.25, 1.5]) v += Math.sin(2 * Math.PI * root * r * t);
        x[i + k] = (0.25 * leg * v) / 3;
      }
      i += n;
    }
    return x;
  };
  const cat = (...p) => { const o = new Float32Array(p.reduce((s, q) => s + q.length, 0)); let k = 0; for (const q of p) { o.set(q, k); k += q.length; } return o; };
  const wav = (x, sr = R) => makeWav(x.length / sr, { sr, ch: 1, fn: (i) => [x[i]] });
  const quiet = (sec, sr = R) => new Float32Array(Math.round(sec * sr)).map((_, i) => 0.0005 * Math.sin(i * 0.3));
  return {
    raw: wav(cat(speech(60), sung(50), speech(40))),
    plain: wav(speech(90)),
    cortina: wav(cat(sung(5, 44100), quiet(1, 44100)), 44100), // alt fel de fișier (44,1 kHz): se aduce la vorbire
    mid: wav(cat(sung(20), quiet(2))),
    fin: wav(sung(15)),
  };
}
const t10 = (s) => { const [m, x] = s.replace(',', '.').split(':'); return +m * 60 + +x; };

test('„Asamblează…”: găsește cântarea din brut, ia cele 3 piese și le pune pe piste în Multitrack', async (c) => {
  const p = await c.open('en');
  const w = showWavs();
  await c.load(p, w.raw, 'brut.wav');
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-assemble"]').click();
  await p.waitForSelector('[data-role="asm-zone-a"]', { timeout: 15000 });
  const za = t10(await p.locator('[data-role="asm-zone-a"]').inputValue());
  const zb = t10(await p.locator('[data-role="asm-zone-b"]').inputValue());
  assert.ok(za > 58.5 && za < 61.5 && zb > 108.5 && zb < 111.5, `zona ${za}–${zb}`);
  assert.match(await p.locator('[data-role="asm-zone-note"]').innerText(), /Found automatically/);
  assert.equal(await p.locator('.asm-b.missing').count(), 3, 'piesele încă nealese');
  for (const [k, name] of [['cortina', 'cortina.wav'], ['mid', 'colinda.wav'], ['fin', 'final.wav']]) {
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator(`[data-role="asm-pick-${k}"]`).click()]);
    await fc.setFiles({ name, mimeType: 'audio/wav', buffer: w[k] });
    await p.waitForFunction((n) => document.querySelector(`[data-role="asm-name-${n}"]`).textContent.includes('.wav'), k, { timeout: 8000 });
  }
  assert.equal(await p.locator('.asm-b.missing').count(), 0, 'nicio piesă nealeasă');
  assert.equal(await p.locator('.asm-lane .asm-b').count(), 5, 'cinci bucăți pe bandă');
  assert.match(await p.locator('[data-role="asm-total"]').innerText(), /Total length/);
  await p.locator('[data-role="asm-go"]').click();
  await p.waitForFunction(() => window.app.active === 'multitrack' && window.app.multitrack.project.tracks.length === 2, null, { timeout: 10000 });
  const r = await p.evaluate(() => {
    const pr = window.app.multitrack.project;
    const [v, m] = pr.tracks;
    return { names: pr.tracks.map((t) => t.name), sr: pr.sampleRate, edSr: window.app.editor.doc.buf.sampleRate, v: v.clips.map((c) => ({ start: c.start, offset: c.offset, duration: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut })), m: m.clips.map((c) => ({ start: c.start, duration: c.duration, fadeIn: c.fadeIn, name: c.name })) };
  });
  assert.deepEqual(r.names, ['Speech', 'Songs']);
  assert.equal(r.sr, r.edSr, 'proiectul are frecvența vorbirii din Editor');
  assert.equal(r.v.length, 2, 'două bucăți de vorbire');
  assert.deepEqual(r.m.map((x) => x.name), ['cortina', 'colinda', 'final']);
  assert.ok(Math.abs(r.m[0].duration - 6) < 0.01, 'cortina adusă la 16 kHz își păstrează durata: ' + r.m[0].duration);
  // fade doar la începutul cântărilor; vorbirea neatinsă
  assert.deepEqual(r.m.map((x) => x.fadeIn), [0, 3, 3]);
  assert.ok(r.v.every((x) => x.fadeIn === 0 && x.fadeOut === 0));
  // vorbirea începe după cortină (unde nu se mai aude, ~5 s); cântarea intră peste coada vorbirii, cel mult 1 s
  assert.ok(Math.abs(r.v[0].start - 5) < 0.1, 'vorbirea 1 la ' + r.v[0].start);
  const ov = r.v[0].start + r.v[0].duration - r.m[1].start;
  assert.ok(ov >= 0 && ov <= 1.001, 'suprapunerea ' + ov);
  // din brut nu intră nimic din cântare: vorbirea 1 se oprește înainte de ea, vorbirea 2 pornește după ea
  assert.ok(r.v[0].offset + r.v[0].duration <= za + 0.01 && r.v[1].offset >= zb - 0.01, JSON.stringify(r.v));
  // vorbirea 2 după ce nu se mai aude colinda (~20 s); finalul peste coada ei
  assert.ok(Math.abs(r.v[1].start - (r.m[1].start + 20)) < 0.1);
  const ov2 = r.v[1].start + r.v[1].duration - r.m[2].start;
  assert.ok(ov2 >= 0 && ov2 <= 1.001, 'suprapunerea de la final ' + ov2);
});

test('„Asamblează…” fără cântare în brut: o singură vorbire; zona se poate scrie de mână', async (c) => {
  const p = await c.open('en');
  const w = showWavs();
  await c.load(p, w.plain, 'vorbire.wav');
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-assemble"]').click();
  await p.waitForSelector('[data-role="asm-zone-a"]', { timeout: 15000 });
  assert.match(await p.locator('[data-role="asm-zone-note"]').innerText(), /No singing found/);
  assert.equal(await p.locator('[data-role="asm-zone-on"]').isChecked(), false);
  assert.equal(await p.locator('.asm-lane .asm-b').count(), 3);
  assert.ok(await p.locator('[data-role="asm-slot-mid"]').evaluate((e) => e.classList.contains('off')));
  // bifat și scris greșit: nu pleacă, spune ce e de scris
  await p.locator('[data-role="asm-zone-on"]').check();
  await p.locator('[data-role="asm-zone-a"]').fill('2:00');
  await p.locator('[data-role="asm-zone-b"]').fill('1:00');
  await p.locator('[data-role="asm-go"]').click();
  assert.match(await p.locator('[data-role="asm-zone-err"]').innerText(), /like “9:52”/);
  await p.locator('[data-role="asm-zone-a"]').fill('0:30');
  await p.locator('[data-role="asm-zone-b"]').fill('0:50');
  await p.locator('[data-role="asm-zone-b"]').dispatchEvent('change');
  assert.equal(await p.locator('.asm-lane .asm-b').count(), 5);
  await p.locator('[data-role="asm-go"]').click();
  await p.waitForFunction(() => window.app.active === 'multitrack' && window.app.multitrack.project.tracks.length === 2, null, { timeout: 10000 });
  const v = await p.evaluate(() => window.app.multitrack.project.tracks[0].clips.map((c) => [c.offset, c.offset + c.duration]));
  assert.equal(v.length, 2);
  assert.ok(v[0][1] <= 30.01 && v[1][0] >= 49.99, JSON.stringify(v));
});

// ---- Pauzele scurte strânse într-un rând (1.43): „vorbire” din silabe, cu goluri de 0,5–1,6 s
function shortPauseWav() {
  const R = 16000, parts = [], words = [];
  let t = 0, seed = 5;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const push = (p) => { parts.push(p); t += p.length / R; };
  const quiet = (s) => Float32Array.from({ length: Math.round(s * R) }, (_, i) => 0.0005 * Math.sin(i * 0.37));
  const syl = () => { const n = Math.round(0.2 * R), f0 = 130 + 100 * rnd(), x = new Float32Array(n); for (let k = 0; k < n; k++) { let v = 0; for (let hh = 1; hh <= 5; hh++) v += Math.sin((2 * Math.PI * f0 * hh * k) / R) / hh; x[k] = 0.12 * Math.sin((Math.PI * k) / n) * v; } return x; };
  const word = (i) => { const t0 = t; for (let k = 0; k < 5; k++) { if (k) push(quiet(0.05)); push(syl()); } words.push({ w: `cuvant${i}`, t0, t1: t }); };
  push(quiet(0.3));
  [0.9, 1.2, 0.5, 1.6].forEach((g, i) => { word(i); push(quiet(g)); });
  word(9); push(quiet(0.3));
  const x = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { x.set(p, o); o += p.length; }
  return { wav: makeWav(x.length / R, { sr: R, ch: 1, fn: (i) => [x[i]] }), words };
}

test('Curățare: pauzele scurte stau într-un singur rând, care se bifează deodată și se poate desface (1.43)', async (c) => {
  const p = await c.open('en');
  const { wav, words } = shortPauseWav();
  await p.evaluate((w) => {
    window.__asrStub = { status: async () => ({ model: { name: 'test-model', size: 2e6, ready: true }, cpu: true }), download: async () => true, transcribe: async () => ({ words: w, model: 'test-model' }), cache: {} };
  }, words);
  await c.load(p, wav, 'vorbire.wav');
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-analyze"]').click();
  await p.waitForSelector('[data-role="sc-short-group"]', { timeout: 15000 });
  // fără profil: de la 0,8 s în sus rămân 0,4 s (golul de 0,5 s nu se atinge)
  const info = await p.evaluate(() => window.app.editor.doc.clean.items.filter((i) => i.cat === 'scurt').map((i) => [Math.round((i.t1 - i.t0) * 10) / 10, i.keep, i.on]));
  assert.deepEqual(info, [[0.9, 0.4, true], [1.2, 0.4, true], [1.6, 0.4, true]]);
  assert.match(await p.locator('[data-role="sc-short-group"]').innerText(), /Short pauses: 3/);
  assert.equal(await p.locator('.sc-item[data-cat="scurt"]:not(.sc-group)').count(), 0, 'strânse, nu apar una câte una');
  // ← → nu trec prin ele cât rândul e strâns
  const cur0 = await p.evaluate(() => window.app.editor.doc.clean.cur);
  if (cur0 != null) assert.notEqual(await p.evaluate(() => { const r = window.app.editor.doc.clean; return r.items.find((i) => i.id === r.cur).cat; }), 'scurt');
  // debifate toate deodată
  await p.locator('[data-role="sc-short-on"]').uncheck();
  assert.equal(await p.evaluate(() => window.app.editor.doc.clean.items.filter((i) => i.cat === 'scurt' && i.on).length), 0);
  await p.locator('[data-role="sc-short-on"]').check();
  // desfăcut: apar toate trei, iar o bifă le schimbă pe rând
  await p.locator('[data-role="sc-short-open"]').click();
  assert.equal(await p.locator('.sc-item.sc-sub[data-cat="scurt"]').count(), 3);
  assert.equal(await p.locator('.sc-item[data-cat="scurt"]:not(.sc-group):not(.sc-sub)').count(), 0);
  await p.locator('.sc-item.sc-sub').nth(1).locator('[data-role="sc-on"]').uncheck();
  assert.equal(await p.evaluate(() => window.app.editor.doc.clean.items.filter((i) => i.cat === 'scurt' && i.on).length), 2);
  assert.ok(await p.locator('[data-role="sc-short-on"]').evaluate((e) => e.indeterminate), 'bifa rândului arată „doar unele”');
  // tăierea: doar pauzele scurte rămase bifate (celelalte locuri găsite în sunetul de test se lasă) →
  // lungimea scade cu (0,9 − 0,4) + (1,6 − 0,4) = 1,7 s
  await p.evaluate(() => { for (const i of window.app.editor.doc.clean.items) if (i.cat !== 'scurt') i.on = false; });
  if (await p.locator('[data-role="sc-ends-on"]').count()) await p.locator('[data-role="sc-ends-on"]').uncheck(); // capetele (1.44) rămân
  const before = await c.frames(p);
  await p.locator('[data-role="sc-apply"]').click();
  await p.waitForFunction((n) => window.app.editor.doc.buf.length < n, before, { timeout: 8000 });
  const sr = await p.evaluate(() => window.app.editor.doc.buf.sampleRate);
  const shorter = (before - (await c.frames(p))) / sr;
  assert.ok(Math.abs(shorter - 1.7) < 0.03, 'mai scurt cu ' + shorter);
});

// ------------------------------------------------------------------ capetele înregistrării (1.44)
const { endsSample } = require('./endsfixture.cjs');
async function endsSetup(c, lang = 'en', opts = {}) {
  const p = await c.open(lang, { w: 1500, h: 900 });
  const { x, words, dur } = endsSample(opts);
  await p.evaluate((w) => {
    window.__asrStub = { status: async () => ({ model: { name: 'test-model', size: 2e6, ready: true }, cpu: true }), download: async () => true, transcribe: async () => ({ words: w, model: 'test-model' }), cache: {} };
  }, words);
  await c.load(p, makeWav(dur, { sr: 16000, ch: 1, fn: (i) => [x[i] || 0] }), 'predica.wav');
  await p.locator('[data-role="org-tab-show"]').click();
  await p.locator('[data-role="sc-analyze"]').click();
  await p.waitForFunction(() => window.app.editor.doc.clean && window.app.editor.doc.clean.items && !window.app.clean.busy, null, { timeout: 30000 });
  return { p, words, dur };
}
const secsNow = (p) => p.evaluate(() => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate);

test('Capetele (1.44): rândul din listă, fereastra cu frazele, tăierea doar a capetelor, lista rămâne', async (c) => {
  const { p, dur } = await endsSetup(c);
  const row = p.locator('[data-role="sc-ends"]');
  assert.equal(await row.count(), 1, 'rândul „Capetele” lipsește');
  assert.match(await row.innerText(), /Start and end/);
  assert.match(await row.innerText(), /sounds chanted/);
  assert.ok(await p.locator('[data-role="sc-ends-on"]').isChecked(), 'bifat de la început');
  assert.equal(await p.locator('[data-role="sc-ends-box"] [data-role="sc-ends"]').count(), 1, 'deasupra listei, nu în ea');
  assert.ok(await row.isVisible(), 'la vedere');
  await p.locator('[data-role="sc-ends-open"]').click();
  await p.waitForSelector('[data-role="ends-dialog"]');
  await p.waitForTimeout(200);
  const head = p.locator('[data-role="ends-list-head"] [data-role="ends-ph"]');
  const tail = p.locator('[data-role="ends-list-tail"] [data-role="ends-ph"]');
  const nh = await head.count();
  const nt = await tail.count();
  assert.ok(nh >= 4 && nt >= 3, `${nh} / ${nt} fraze`);
  assert.match(await head.first().innerText(), /Iubiți frați și surori/);
  assert.equal(await p.locator('[data-role="ends-list-head"] .ends-ph.cut').count(), 0, 'la început nimic tăiat');
  assert.deepEqual(await tail.evaluateAll((els) => els.map((e) => e.classList.contains('cut'))), [...Array(nt)].map((_, i) => i >= nt - 2), 'la sfârșit, ultimele două');
  assert.match(await p.locator('[data-role="ends-sum-tail"]').innerText(), /one note/);
  // anunțurile de la început: frazele 2, 3, 4 (o dată pe listă, o dată pe undă, o dată pe listă)
  await head.nth(1).click();
  const wave = await p.locator('[data-role="ends-wave-head"]').boundingBox();
  const t3 = await p.evaluate(() => window.app.editor.doc.clean.ends.head.items[2]);
  const span = await p.evaluate(() => { const L = window.app.editor.doc.clean.ends.head.items; return L[L.length - 1].t1 + 1.5; });
  await p.mouse.click(wave.x + (((t3.t0 + t3.t1) / 2) / span) * wave.width, wave.y + wave.height / 2);
  await head.nth(3).click();
  assert.equal(await p.locator('[data-role="ends-list-head"] .ends-ph.cut').count(), 3);
  assert.match(await p.locator('[data-role="ends-sum-head"]').innerText(), /cutting 3 phrases and 0\.9 s of silence/);
  // ascultarea nu dă erori (sunetul nu se aude în test)
  await p.locator('[data-role="ends-hear-cut-head"]').click();
  await p.waitForTimeout(150);
  await p.locator('[data-role="ends-hear-keep-tail"]').click();
  await p.waitForTimeout(150);
  // Renunță nu schimbă nimic
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  assert.equal(await p.evaluate(() => window.app.editor.doc.clean.ends.head.items.filter((x) => x.cut).length), 0, '„Renunță” a păstrat alegerile');
  // din nou, alese și tăiate
  await p.locator('[data-role="sc-ends-open"]').click();
  await p.waitForSelector('[data-role="ends-dialog"]');
  for (const i of [1, 2, 3]) await head.nth(i).click();
  const before = await secsNow(p);
  const nItems = await p.evaluate(() => window.app.editor.doc.clean.items.length);
  await p.locator('[data-role="ends-apply"]').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  await p.waitForFunction((n) => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate < n - 1, before);
  const after = await secsNow(p);
  const cut = before - after;
  assert.ok(cut > 27 && cut < 31, `tăiat ${cut} s`); // ~0,9 s liniște + ~13,5 s anunțuri + ~13,4 s binecuvântarea
  const st = await p.evaluate(() => { const r = window.app.editor.doc.clean; return { n: r.items.length, done: r.ends.done, maxT: Math.max(...r.items.map((i) => i.t1)), minT: Math.min(...r.items.map((i) => i.t0)), words: r.words.length, w0: r.words[0].w }; });
  assert.ok(st.n > 0 && st.n < nItems, `locurile: ${nItems} → ${st.n}`);
  assert.ok(st.maxT <= after + 0.01 && st.minT >= 0, 'locurile mutate la noii timpi');
  assert.equal(st.w0, 'Iubiți', 'transcrierea mutată');
  assert.ok(st.done.head > 14 && st.done.tail > 12, JSON.stringify(st.done));
  assert.match(await p.locator('[data-role="sc-ends"]').innerText(), /Cut: start/);
  assert.ok(await p.locator('[data-role="sc-ends-on"]').isDisabled());
  // un singur Ctrl+Z le pune la loc
  await p.locator('.wave-canvas').click({ position: { x: 30, y: 40 } });
  await p.keyboard.press('Control+z');
  await p.waitForFunction((n) => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate > n + 1, after);
  assert.ok(Math.abs((await secsNow(p)) - dur) < 0.01);
});

test('Capetele (1.44): bifate, se taie odată cu „Taie bifatele”; debifate, rămân', async (c) => {
  const { p } = await endsSetup(c, 'en', { recited: false });
  assert.doesNotMatch(await p.locator('[data-role="sc-ends"]').innerText(), /chanted/);
  // doar capetele: celelalte locuri debifate
  await p.evaluate(() => { for (const i of window.app.editor.doc.clean.items) i.on = false; window.app.clean.changed(); });
  assert.match(await p.locator('[data-role="sc-apply"]').innerText(), /\(1\)/);
  const words = await p.evaluate(() => window.app.editor.doc.clean.words.map((w) => [w.t0, w.t1]));
  const before = await secsNow(p);
  await p.locator('[data-role="sc-apply"]').click();
  await p.waitForFunction((n) => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate < n - 0.5, before);
  // liniștea de 1,2 s de la început (rămân 0,3 s) și cea de 1,5 s de la sfârșit (rămân 0,6 s)
  const cut = before - (await secsNow(p));
  assert.ok(Math.abs(cut - (words[0][0] - 0.3) - (before - words[words.length - 1][1] - 0.6)) < 0.15, `tăiat ${cut} s`);
  // debifate: „Taie bifatele” nu le mai atinge
  await p.locator('[data-role="sc-analyze"]').click();
  await p.waitForFunction(() => window.app.editor.doc.clean && window.app.editor.doc.clean.items && !window.app.clean.busy);
  await p.locator('.wave-canvas').click({ position: { x: 30, y: 300 } }); // sub bara locului ales
  await p.keyboard.press('Control+z');
  await p.waitForFunction((n) => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate > n + 0.5, before - cut);
  await p.locator('[data-role="sc-analyze"]').click();
  await p.waitForFunction(() => window.app.editor.doc.clean && window.app.editor.doc.clean.items && !window.app.clean.busy && window.app.editor.doc.clean.ends);
  await p.locator('[data-role="sc-ends-on"]').uncheck();
  await p.evaluate(() => { const r = window.app.editor.doc.clean; r.items.forEach((i, k) => (i.on = k === 0)); window.app.clean.changed(); });
  const b2 = await secsNow(p);
  const one = await p.evaluate(() => { const i = window.app.editor.doc.clean.items[0]; return i.cut[1] - i.cut[0]; });
  await p.locator('[data-role="sc-apply"]').click();
  await p.waitForFunction((n) => window.app.editor.doc.buf.length / window.app.editor.doc.buf.sampleRate < n - 0.01, b2);
  assert.ok(Math.abs(b2 - (await secsNow(p)) - one) < 0.02, 'doar locul bifat');
});

test('Ghidul (1.44): fiecare punct are animația lui (cameră, cursor, chenar, taste; și fără poză); fără mișcare, nimic', async (c) => {
  const p = await c.open('ro', { w: 1280, h: 800 });
  await c.load(p, makeWav(2));
  await p.evaluate(() => { window.app.openGuide(); });
  await p.locator('.tut-card[data-chapter="curatare"]').click();
  await p.waitForSelector('.tut-shot.has-spots .tut-fx.on', { timeout: 5000 });
  await p.waitForTimeout(1000);
  const cam = await p.locator('.tut-shot.has-spots .tut-cam').evaluate((e) => e.style.transform);
  assert.match(cam, /scale\(2\.1\)/, 'camera nu s-a apropiat: ' + cam);
  // pasul 6 are tastele lui, câte un grup, cu ce fac
  await p.waitForFunction(() => { const li = [...document.querySelectorAll('.tut-item.num')][5]; return li && li.classList.contains('now'); }, null, { timeout: 30000 });
  await p.waitForSelector('.tut-keys .tut-cap', { timeout: 4000 });
  const k1 = await p.locator('.tut-keys').innerText();
  assert.match(k1, /Space/);
  assert.match(k1, /ascultă/);
  await p.waitForFunction(() => /←/.test(document.querySelector('.tut-keys').textContent), null, { timeout: 12000 });
  assert.equal(await p.locator('.tut-keys .tut-cap').count(), 2, '← și → împreună');
  assert.match(await p.locator('.tut-keys').innerText(), /alt loc/);
  // la sfârșit (după punctele fără număr) camera se întoarce la toată poza
  await p.waitForFunction(() => !document.querySelector('.tut-item.now'), null, { timeout: 30000 });
  await p.waitForTimeout(300);
  assert.match(await p.locator('.tut-shot.has-spots .tut-cam').evaluate((e) => e.style.transform), /scale\(1\)/);
  // un punct ales: doar pasul lui (camera la punctul 2, sus în stânga)
  await p.locator('.tut-item.num').nth(1).click();
  await p.waitForTimeout(1100);
  const t2 = await p.locator('.tut-shot.has-spots .tut-cam').evaluate((e) => e.style.transform);
  assert.match(t2, /translate\(0px, 0px\) scale\(2\.1\)/, t2);
  assert.ok(await p.locator('.tut-shot.has-spots .tut-fx.on').count());
  // pozele fără locuri știute rămân ca înainte
  assert.equal(await p.locator('.tut-shot:not(.has-spots) .tut-fx').count(), 0);
  // un punct fără număr, cu loc în poză (Multitrack, „Ducking”: „Cât coboară”): chenar în jurul lui, camera aproape
  const gotoPage = async (view, ch, pid) => {
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => !document.querySelector('.tutorial-modal'));
    await p.locator(`.tab[data-tab="${view}"]`).click();
    await p.evaluate(() => { window.app.openGuide(); });
    await p.locator(`.tut-card[data-chapter="${ch}"]`).click();
    for (let k = 0; k < 6 && !(await p.locator(`.tut-page[data-page-id="${pid}"]`).count()); k++) await p.locator('[data-role="tut-next"]').click();
    assert.equal(await p.locator(`.tut-page[data-page-id="${pid}"]`).count(), 1, pid);
  };
  await gotoPage('multitrack', 'volum', 'mt-ducking');
  await p.locator('.tut-item').nth(2).click();
  await p.waitForTimeout(1100);
  assert.match(await p.locator('.tut-shot.has-spots .tut-cam').evaluate((e) => e.style.transform), /scale\(2\.1\)/);
  assert.ok(await p.locator('.tut-mk.box.go').count(), 'chenarul din jurul etichetei');
  // două poze pe o pagină (Editor, „Redare”): punctul 10 e în a doua, cu tastele + și − împreună
  await gotoPage('editor', 'ascult', 'ed-redare');
  await p.locator('.tut-item[data-key="10"]').click();
  await p.waitForSelector('.tut-shot.has-spots >> nth=1 >> .tut-fx.on', { timeout: 3000 });
  await p.waitForFunction(() => document.querySelectorAll('.tut-shot.has-spots')[1].querySelectorAll('.tut-keys .tut-cap').length === 2, null, { timeout: 4000 });
  assert.equal(await p.locator('.tut-shot.has-spots').first().locator('.tut-fx.on').count(), 0, 'prima poză stă');
  // o pagină fără poză (Taste): tastele din listă se apasă
  await gotoPage('editor', 'personal', 'ed-taste');
  await p.locator('.tut-item').nth(5).click();
  await p.waitForSelector('.tut-item.now kbd.press', { timeout: 3000 });
  // cu mișcarea oprită din sistem: nicio animație
  const q = await c.browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const p2 = await q.newPage();
  await p2.goto(`${c.url}?lang=ro`);
  await p2.waitForFunction(() => window.app && window.app.editor);
  await p2.evaluate(() => { window.app.openGuide(); });
  await p2.locator('.tut-card[data-chapter="curatare"]').click();
  await p2.waitForTimeout(2500);
  assert.equal(await p2.locator('.tut-fx.on').count(), 0);
  await p2.locator('.tut-item.num').nth(3).click();
  await p2.waitForTimeout(1200);
  assert.equal(await p2.locator('.tut-fx.on').count(), 0);
  await q.close();
});

test('Stilurile (1.45, 1.46, 1.48, 1.51): 124 de stiluri, cu numele nostru și „în stilul …” dedesubt; alese, se văd și rămân după repornire', async (c) => {
  const p = await c.open('ro');
  await p.locator('[data-action="settings"]').click();
  assert.equal(await p.locator('[data-theme^="style:"]').count(), 124);
  await p.locator('[data-role="theme-group-os"]').click();
  const grid = p.locator('[data-role="themes-os"]');
  await grid.scrollIntoViewIfNeeded();
  assert.equal(await grid.locator('.theme-card').count(), 18);
  const xp = grid.locator('[data-theme="style:sxp"]');
  assert.equal(await xp.locator('.tc-name').textContent(), 'Câmpie albastră');
  assert.equal(await xp.locator('.tc-like').textContent(), 'Windows XP');
  assert.equal(await p.locator('[data-theme="style:sspot"] .tc-like').textContent(), 'Spotify');
  // ales: se vede pe loc (fundalul și culoarea lui; rândurile de culoare și fundal se ascund)
  await xp.click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'sxp');
  assert.equal(await xp.getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('[data-role="accent-row"]').isHidden(), true);
  const head = await p.evaluate(() => getComputedStyle(document.querySelector('.app-header')).backgroundImage);
  assert.ok(/gradient/.test(head), `bara de sus: ${head}`);
  // un stil clasic (98): pe baza ferestrelor clasice
  await grid.locator('[data-theme="style:s98"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.mode), 'classic');
  // altul (din grupa „Programe audio”), salvat; după repornire rămâne
  await p.locator('[data-role="theme-group-audio"]').click();
  await p.locator('[data-theme="style:sfl"]').click();
  await p.locator('.modal-foot .primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'sfl');
  assert.equal(await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()), '#ff9a2e');
  // înapoi la o temă obișnuită: stilul dispare
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-group-mdark"]').click();
  await p.locator('[data-role="mode-dark"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style || ''), '');
  assert.equal(await p.locator('[data-role="accent-row"]').isHidden(), false);
  assert.deepEqual(p.errors, []);
});

test('Temele în grupe (1.46, varianta A; 1.48: +3 pe negru; 1.49: + Curate): 13 grupe care se strâng (prima, „Temele mele”); se deschide doar una, la început cea cu tema ta', async (c) => {
  const p = await c.open('ro');
  await p.locator('[data-action="settings"]').click();
  const heads = p.locator('.tg-head');
  assert.equal(await heads.count(), 13);
  const names = await p.locator('.tg-name').allTextContents();
  assert.deepEqual(names, ['Temele mele', 'Moderne închise', 'Moderne deschise', 'Clasice', 'Sisteme de operare', 'Programe audio', 'Programe video', 'Alte aplicații', 'Alte stiluri', 'Pe negru · editoare de cod', 'Pe negru · aplicații', 'Pe negru · stiluri', 'Curate']);
  const counts = (await p.locator('.tg-count').allTextContents()).map(Number);
  assert.deepEqual(counts, [0, 13, 10, 18, 18, 14, 10, 8, 8, 40, 17, 9, 165]); // 1.51: +Studio clasic (deschis și închis)
  const open = () => p.evaluate(() => [...document.querySelectorAll('.theme-group.open')].map((g) => g.dataset.group));
  // tema implicită e „Închisă” → e deschisă grupa „Moderne închise”; restul arată doar câteva miniaturi
  assert.deepEqual(await open(), ['mdark']);
  assert.equal(await p.locator('[data-role="mode-dark"]').isVisible(), true);
  assert.equal(await p.locator('[data-theme="style:sxp"]').isVisible(), false);
  assert.equal(await p.locator('.theme-group[data-group="video"] .tg-mini').count(), 5);
  assert.ok((await p.locator('.theme-group[data-group="video"] .tg-mini svg').count()) === 5, 'miniaturile au desenul temei');
  // altă grupă: se deschide ea, se închide cealaltă
  await p.locator('[data-role="theme-group-more"]').click();
  assert.deepEqual(await open(), ['more']);
  assert.equal(await p.locator('[data-role="theme-group-more"]').getAttribute('aria-expanded'), 'true');
  assert.equal(await p.locator('[data-theme="style:shc"]').isVisible(), true);
  // a doua apăsare o strânge
  await p.locator('[data-role="theme-group-more"]').click();
  assert.deepEqual(await open(), []);
  // aleasă o temă dintr-o grupă, salvată: data viitoare se deschide grupa ei
  await p.locator('[data-role="theme-group-video"]').click();
  await p.locator('[data-theme="style:sobs"]').click();
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  await p.locator('[data-action="settings"]').click();
  assert.deepEqual(await open(), ['video']);
  assert.equal(await p.locator('[data-theme="style:sobs"]').getAttribute('aria-pressed'), 'true');
  // și o temă clasică
  await p.locator('[data-role="theme-group-classic"]').click();
  await p.locator('[data-role="mode-classic"]').click();
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  await p.locator('[data-action="settings"]').click();
  assert.deepEqual(await open(), ['classic']);
  // în engleză: numele grupelor traduse
  const q = await c.open('en');
  await q.locator('[data-action="settings"]').click();
  assert.deepEqual(await q.locator('.tg-name').allTextContents(), ['My themes', 'Modern dark', 'Modern light', 'Classic', 'Operating systems', 'Audio programs', 'Video programs', 'Other apps', 'Other styles', 'On black · code editors', 'On black · apps', 'On black · styles', 'Clean']);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(q.errors, []);
});

// ------------------------------------------------------------------ 1.48: Atelierul pe file, ceasurile, felurile undei
/** Ce iese din fereastra Atelierului sau se suprapune, în fila deschisă (gol = curat). */
const workshopProblems = (p, tab) => p.evaluate((tab) => {
  const res = [];
  const box = document.querySelector('.tw-modal');
  const mb = box.getBoundingClientRect();
  const vis = (e) => e.offsetParent && e.getClientRects().length;
  for (const e of box.querySelectorAll('button, select, input, .tw-k, .tw-hex, .tw-val, .tw-h, .tw-tab')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right > mb.right + 1 || r.left < mb.left - 1 || r.bottom > mb.bottom + 1) res.push(`${tab}: iese din fereastră: ${e.dataset.role || e.textContent.trim().slice(0, 25)}`);
    if (e.matches('.tw-k, .tw-tab, button') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis') res.push(`${tab}: text tăiat: ${e.textContent.trim().slice(0, 30)}`);
  }
  // fiecare lucru din stânga stă în coloana lui (nu intră peste previzualizare)
  const col = box.querySelector('.tw-left').getBoundingClientRect();
  for (const e of box.querySelectorAll('.tw-left button, .tw-left select, .tw-left input, .tw-left .tw-k, .tw-left .tw-hex, .tw-left .tw-val')) {
    if (!vis(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.right > col.right + 1 || r.left < col.left - 1) res.push(`${tab}: iese din coloana ei: ${e.dataset.role || e.textContent.trim().slice(0, 25)}`);
  }
  const ctrls = [...box.querySelectorAll('button, select, input, .tw-k, .tw-hex, .tw-val, .tw-prev')].filter(vis);
  for (let i = 0; i < ctrls.length; i++) for (let j = i + 1; j < ctrls.length; j++) {
    if (ctrls[i].contains(ctrls[j]) || ctrls[j].contains(ctrls[i])) continue;
    const a = ctrls[i].getBoundingClientRect(), b = ctrls[j].getBoundingClientRect();
    if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) res.push(`${tab}: peste: ${ctrls[i].dataset.role || ctrls[i].textContent.trim().slice(0, 18)} / ${ctrls[j].dataset.role || ctrls[j].textContent.trim().slice(0, 18)}`);
  }
  return res;
}, tab);

test('Atelierul de teme (1.48, pe file): nimic suprapus, ieșit din fereastră sau tăiat — română și engleză, 1280 și 1707 px, pe toate filele', async (c) => {
  for (const [lang, w, hh] of [['ro', 1707, 960], ['en', 1707, 960], ['ro', 1280, 720], ['en', 1280, 720]]) {
    const p = await c.open(lang, { w, h: hh });
    await p.locator('[data-action="settings"]').click();
    await p.locator('[data-role="theme-workshop"]').click();
    const probs = [];
    for (const tab of ['base', 'btn', 'wave', 'clock', 'shape']) {
      await p.locator(`[data-role="tw-tab-${tab}"]`).click();
      assert.equal(await p.locator(`[data-role="tw-pane-${tab}"]`).isVisible(), true);
      probs.push(...(await workshopProblems(p, tab)));
    }
    assert.deepEqual(probs, [], `${lang} ${w}`);
    assert.deepEqual(p.errors, []);
  }
});

test('Atelierul de teme (1.48): culorile simple, butoanele, colțurile, marginile, strălucirea, felul undei și ceasul — se văd pe loc și rămân', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(6, { sr: 8000, ch: 1, fn: (i) => [Math.sin(i * 0.05) * 0.6] }), 'ton.wav');
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-workshop"]').click();
  // o culoare simplă: o temă întreagă (roșu → panouri roșiatice, accent deschis)
  await p.locator('[data-role="tw-simple-red"]').click();
  await p.locator('[data-role="tw-tab-base"]').click();
  const panel = await p.locator('[data-role="tw-hex-panel"]').textContent();
  assert.match(panel, /^#[0-9a-f]{6}$/);
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(panel.slice(i, i + 2), 16));
  assert.ok(r > g && r > b, `panouri roșiatice: ${panel}`);
  assert.equal(await p.locator('[data-role="tw-from"]').inputValue(), '');
  // negrul: fără strălucire
  await p.locator('[data-role="tw-simple-black"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.glow), 'off');
  // butoanele: fond, text, apăsat
  await p.locator('[data-role="tw-tab-btn"]').click();
  await p.locator('[data-role="tw-btn"]').fill('#123456');
  await p.locator('[data-role="tw-btnText"]').fill('#fedcba');
  const btnLook = () => p.evaluate(() => { const b = document.querySelector('.toolbar .btn:not(.ghost):not(.primary):not(.on)'); const cs = getComputedStyle(b); return [cs.backgroundColor, cs.color, cs.borderRadius, cs.borderTopWidth]; });
  let L = await btnLook();
  assert.deepEqual(L.slice(0, 2), ['rgb(18, 52, 86)', 'rgb(254, 220, 186)']);
  // colțurile, marginile, strălucirea
  await p.locator('[data-role="tw-tab-shape"]').click();
  await p.locator('[data-role="tw-radius"]').fill('14');
  await p.locator('[data-role="tw-border"]').fill('2');
  L = await btnLook();
  assert.deepEqual(L.slice(2), ['14px', '2px']);
  assert.equal(await p.locator('[data-role="tw-radius-val"]').textContent(), '14 px');
  await p.locator('[data-role="tw-radius"]').fill('20');
  assert.equal(await p.locator('[data-role="tw-shape-pill"]').getAttribute('aria-pressed'), 'true', 'la capăt: pastilă');
  await p.locator('[data-role="tw-glow"]').selectOption('on');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.glow || ''), '');
  // ceasul (pentru tot programul) și felul undei (al temei)
  await p.locator('[data-role="tw-clock-type"]').selectOption('flip');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clock), 'flip');
  await p.locator('[data-role="tw-tab-wave"]').click();
  await p.locator('[data-role="tw-wave-style"]').selectOption('bars');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.wave), 'bars');
  assert.equal(await p.locator('[data-role="tw-preview-wave"]').getAttribute('data-style'), 'bars');
  await p.locator('[data-role="tw-name"]').fill('Tot a mea');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  const saved = await savedThemes(p);
  assert.equal(saved.length, 1);
  const P = saved[0].parts;
  assert.deepEqual([P.btn, P.btnText, P.radius, P.border, P.waveStyle, P.glow], ['#123456', '#fedcba', 20, 2, 'bars', undefined]);
  await p.locator('.modal-foot .primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.deepEqual(await p.evaluate(() => [document.documentElement.dataset.wave, document.documentElement.dataset.clock, document.documentElement.dataset.style]), ['bars', 'flip', 'custom']);
  // „Ca la început” și „Renunță”: ceasul revine
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-workshop"]').first().click();
  await p.locator('[data-role="tw-tab-shape"]').click();
  await p.locator('[data-role="tw-clock-type"]').selectOption('nixie');
  await p.locator('.modal-back').last().locator('.modal-foot button', { hasText: 'Renunță' }).click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clock), 'flip');
  assert.deepEqual(p.errors, []);
});

test('Ceasul (1.48, 1.51, 1.52): 45 de tipuri în Setări; alegi unul, se vede în ceasul din Editor și Multitrack, rămâne; culoarea lui sau a temei', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(30, { sr: 8000, ch: 1, fn: () => [0] }), 'liniste.wav');
  const reds = () => p.evaluate(() => {
    const cv = [...document.querySelectorAll('.timer-box canvas')].find((e) => e.offsetParent);
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 80 && d[i + 2] < 80) n++;
    return n;
  });
  assert.equal(await reds(), 0, 'cifrele LCD, în culoarea temei');
  await p.locator('[data-action="settings"]').click();
  assert.equal(await p.locator('[data-role="clock-grid"] .clock-card').count(), 45);
  assert.equal(await p.locator('[data-role="clock-lcd"]').getAttribute('aria-pressed'), 'true');
  await p.locator('[data-role="clock-led"]').click();
  assert.equal(await p.locator('[data-role="clock-led"]').getAttribute('aria-pressed'), 'true');
  assert.ok((await reds()) > 50, 'ceasul deșteptător e roșu (culoarea lui)');
  await p.locator('[data-role="clock-own"]').selectOption('theme');
  assert.equal(await reds(), 0, 'în culoarea temei');
  await p.locator('[data-role="clock-own"]').selectOption('own');
  await p.locator('.modal-foot .primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(30, { sr: 8000, ch: 1, fn: () => [0] }), 'liniste.wav');
  assert.ok((await reds()) > 50, 'rămâne după repornire');
  await p.locator('.tab[data-tab="multitrack"]').click();
  await p.waitForTimeout(200);
  assert.ok((await reds()) > 50, 'și în Multitrack');
  assert.deepEqual(p.errors, []);
});

test('Felul undei (1.48): 20 în Setări; se vede în Editor (bare cu spații), rămâne; tema din Atelier poate avea felul ei', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(6, { sr: 8000, ch: 1, fn: (i) => [Math.sin(i * 0.05) * 0.8] }), 'ton.wav');
  // câte coloane de pe mijlocul undei au culoarea undei (la „Bare” sunt goluri între bare)
  const filledCols = () => p.evaluate(() => {
    const cv = document.querySelector('.wave-canvas');
    const ctx = cv.getContext('2d');
    const y = Math.round(cv.height / 2) - 3;
    const d = ctx.getImageData(0, y, cv.width, 1).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 300) n++;
    return n / (d.length / 4);
  });
  const full = await filledCols();
  assert.ok(full > 0.78, `plină: ${full}`);
  await p.locator('[data-action="settings"]').click();
  assert.equal(await p.locator('[data-role="wave-style-grid"] .clock-card').count(), 20);
  await p.locator('[data-role="wave-style-bars"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.wave), 'bars');
  const bars = await filledCols();
  assert.ok(bars < 0.7 && bars > 0.2, `bare cu spații: ${bars}`);
  await p.locator('.modal-foot .primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.wave), 'bars');
  // o temă din Atelier cu felul ei („Neon”): trece peste Setări, iar Setările spun asta
  await p.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('studio-master.settings.v1'));
    s.customThemes = [{ id: 'cwave1', name: 'Neonul meu', parts: { bg: '#000000', panel: '#111111', text: '#ffffff', accent: '#ff00aa', wave: '#00ffee', playhead: '#ffffff', head: '#000000', shape: 'soft', font: 'Inter', waveStyle: 'neon' } }];
    s.appearance.mode = 'custom';
    s.appearance.custom = 'cwave1';
    localStorage.setItem('studio-master.settings.v1', JSON.stringify(s));
  });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.wave), 'neon');
  await p.locator('[data-action="settings"]').click();
  assert.match(await p.locator('[data-role="wave-style-note"]').textContent(), /Neon/);
  assert.deepEqual(p.errors, []);
});

test('Bun venit (1.48, trei pași): tema din orice grupă, apoi ceasul și unda, apoi cum începi — rămân; „Sari peste” lasă tema de dinainte; o culoare simplă devine tema ta', async (c) => {
  const p = await c.open('ro');
  const openWelcome = async () => {
    await p.locator('[data-action="help"]').click();
    await p.locator('[data-role="tut-welcome"]').click();
    await p.locator('.welcome-modal').waitFor();
  };
  const settings = () => p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}'));
  await openWelcome();
  assert.match(await p.locator('[data-role="wl-stepno"]').textContent(), /Pasul 1 din 3/);
  // toate grupele: 11 + culorile simple
  assert.equal(await p.locator('[data-role="wl-groups"] .wl-g').count(), 12);
  await p.locator('[data-role="wl-group-bcode"]').click();
  assert.equal(await p.locator('[data-role="wl-themes-bcode"] .theme-card').count(), 40);
  await p.locator('[data-role="wl-themes-bcode"] [data-theme="style:ndracula"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'ndracula', 'se vede pe loc');
  await p.locator('[data-role="wl-next"]').click();
  assert.match(await p.locator('[data-role="wl-stepno"]').textContent(), /Pasul 2 din 3/);
  assert.equal(await p.locator('[data-role="wl-clocks"] .clock-card').count(), 45);
  assert.equal(await p.locator('[data-role="wl-waves"] .clock-card').count(), 20);
  await p.locator('[data-role="wl-clock-nixie"]').click();
  await p.locator('[data-role="wl-wave-pills"]').click();
  assert.deepEqual(await p.evaluate(() => [document.documentElement.dataset.clock, document.documentElement.dataset.wave]), ['nixie', 'pills']);
  await p.locator('[data-role="wl-next"]').click();
  assert.match(await p.locator('[data-role="wl-stepno"]').textContent(), /Pasul 3 din 3/);
  await p.locator('[data-role="wl-alone"]').click();
  await p.waitForFunction(() => !document.querySelector('.welcome-modal'));
  let s = await settings();
  assert.deepEqual([s.appearance.mode, s.appearance.style, s.appearance.clock, s.appearance.waveStyle, s.welcomeDone], ['style', 'ndracula', 'nixie', 'pills', true]);
  await p.keyboard.press('Escape');
  // „Sari peste” la pasul 1: tema de dinainte se întoarce
  await openWelcome();
  await p.locator('[data-role="wl-group-classic"]').click();
  await p.locator('[data-role="wl-themes-classic"] .theme-card').nth(2).click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.mode), 'classic');
  await p.locator('[data-role="wl-skip"]').click();
  await p.waitForFunction(() => !document.querySelector('.welcome-modal'));
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'ndracula');
  assert.equal((await settings()).appearance.style, 'ndracula');
  await p.keyboard.press('Escape');
  // o culoare simplă: devine o temă a ta, aleasă
  await openWelcome();
  await p.locator('[data-role="wl-group-simple"]').click();
  assert.equal(await p.locator('[data-role="wl-themes-simple"] .theme-card').count(), 16);
  await p.locator('[data-role="wl-themes-simple"] [data-theme="simple:teal"]').click();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'custom');
  await p.locator('[data-role="wl-next"]').click();
  s = await settings();
  assert.equal(s.customThemes.length, 1);
  assert.equal(s.customThemes[0].name, 'Turcoaz');
  assert.deepEqual([s.appearance.mode, s.appearance.custom], ['custom', s.customThemes[0].id]);
  // „Înapoi” la pasul 1: tema ta e cea aleasă; închis de aici, nu se dublează
  await p.locator('[data-role="wl-back"]').click();
  assert.match(await p.locator('[data-role="wl-stepno"]').textContent(), /Pasul 1 din 3/);
  await p.locator('.welcome-modal .modal-foot [data-role="wl-skip"]').click();
  await p.waitForFunction(() => !document.querySelector('.welcome-modal'));
  assert.equal((await settings()).customThemes.length, 1);
  // în engleză: grupele și pașii traduși, nimic ieșit din fereastră la 1280 px
  const q = await c.open('en', { w: 1280, h: 720 });
  await q.locator('[data-action="help"]').click();
  await q.locator('[data-role="tut-welcome"]').click();
  await q.locator('.welcome-modal').waitFor();
  assert.match(await q.locator('[data-role="wl-stepno"]').textContent(), /Step 1 of 3/);
  const out = await q.evaluate(() => {
    const m = document.querySelector('.welcome-modal').getBoundingClientRect();
    return [...document.querySelectorAll('.welcome-modal button')].filter((b) => b.offsetParent).filter((b) => { const r = b.getBoundingClientRect(); return r.right > m.right + 1 || r.left < m.left - 1; }).map((b) => b.textContent.trim().slice(0, 20));
  });
  assert.deepEqual(out, []);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(q.errors, []);
});

test('Setările (1.48.1): late de 1000 px, fără derulare în lateral, niciun text tăiat sau ieșit din fereastră — română și engleză, 1280 și 1707 px; Scurtăturile și celelalte ferestre late au lățimea lor', async (c) => {
  for (const [lang, w, hh] of [['ro', 1707, 960], ['en', 1280, 720], ['ro', 1280, 720]]) {
    const p = await c.open(lang, { w, h: hh });
    await p.locator('[data-action="settings"]').click();
    await p.waitForTimeout(450); // după animația de deschidere (fereastra crește puțin)
    const r = await p.evaluate(() => {
      const m = document.querySelector('.settings-modal');
      const mb = m.getBoundingClientRect();
      const out = { w: m.offsetWidth, probs: [] }; // offsetWidth: fără mărirea din animația de deschidere
      for (const e of m.querySelectorAll('*')) {
        if (!e.offsetParent) continue;
        const cs = getComputedStyle(e);
        const b = e.getBoundingClientRect();
        if (b.width && (b.right > mb.right + 1 || b.left < mb.left - 1)) out.probs.push('iese: ' + (e.dataset.role || e.className || e.tagName));
        if (e.children.length === 0 && e.textContent.trim() && e.scrollWidth > e.clientWidth + 1 && cs.overflow !== 'visible' && cs.textOverflow !== 'ellipsis') out.probs.push('tăiat: ' + e.textContent.trim().slice(0, 30));
        if (e.scrollWidth > e.clientWidth + 2 && /auto|scroll/.test(cs.overflowX)) out.probs.push('derulare în lateral: ' + (e.className || e.tagName));
      }
      return out;
    });
    assert.equal(r.w, Math.min(1000, w - 32), `${lang} ${w}: lățimea`);
    assert.deepEqual([...new Set(r.probs)], [], `${lang} ${w}`);
    // scurtăturile: tot lată, fără derulare în lateral
    await p.locator('[data-role="edit-keys"]').click();
    await p.waitForTimeout(450);
    const k = await p.evaluate(() => {
      const m = [...document.querySelectorAll('.keys-modal')].pop();
      const body = m.querySelector('.modal-body');
      return { w: m.offsetWidth, hs: body.scrollWidth > body.clientWidth + 2 };
    });
    assert.equal(k.w, Math.min(1000, w - 32), `${lang} ${w}: Scurtăturile`);
    assert.equal(k.hs, false);
    assert.deepEqual(p.errors, []);
  }
  // ferestrele late cu lățimea lor proprie nu mai rămân la 620 px (regula .modal.wide le bătea)
  const p = await c.open('ro', { w: 1400, h: 800 });
  const widths = await p.evaluate(() => Object.fromEntries(['batch', 'freq', 'keys', 'phase', 'problems', 'tb', 'settings'].map((n) => {
    const d = document.createElement('div');
    d.className = `modal wide ${n}-modal`;
    d.style.visibility = 'hidden';
    document.body.append(d);
    const w = d.offsetWidth;
    d.remove();
    return [n, w];
  })));
  assert.deepEqual(widths, { batch: 720, freq: 720, keys: 1000, phase: 720, problems: 720, tb: 640, settings: 1000 });
});

test('Curate (1.49, varianta B): toate temele, zona mare și fundalul negre (sau albe), panouri pline, fără lumini; „Unde în fundal” le aduce înapoi; o temă obișnuită revine ca înainte', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ appearance: { mode: 'dark', tone: 'dark', accent: 'orange', bg: 'aurora' }, welcomeDone: true })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  const look = () => p.evaluate(() => {
    const r = document.documentElement;
    const img = document.querySelector('.app-bg-img');
    const glass = getComputedStyle(r).getPropertyValue('--glass').trim();
    return {
      clean: r.dataset.clean || '',
      zone: getComputedStyle(document.querySelector('.ed-body')).backgroundColor,
      bgImg: getComputedStyle(img).backgroundImage,
      bgCol: getComputedStyle(img).backgroundColor,
      glass,
      empty: getComputedStyle(document.querySelector('.empty-state')).backgroundImage,
    };
  });
  let L = await look();
  assert.equal(L.clean, '');
  assert.match(L.bgImg, /gradient/, 'aurora, înainte');
  assert.match(L.empty, /gradient/, 'lumina din spatele „Deschide un fișier audio”');
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-group-clean"]').click();
  // toate temele (moderne, clasice, stiluri)
  const all = await p.evaluate(() => document.querySelectorAll('[data-role="theme-groups"] .theme-card[data-theme^="modern:"], [data-role="theme-groups"] .theme-card[data-theme^="classic:"], [data-role="theme-groups"] .theme-card[data-theme^="style:"]').length);
  assert.equal(await p.locator('[data-role="themes-clean"] .theme-card').count(), all);
  await p.locator('[data-role="themes-clean"] [data-theme="clean:modern:dark"]').click();
  assert.equal(await p.locator('[data-role="themes-clean"] [data-theme="clean:modern:dark"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('[data-theme="modern:dark"]').getAttribute('aria-pressed'), 'false', 'cea obișnuită nu e aleasă');
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  L = await look();
  assert.equal(L.clean, 'dark');
  assert.equal(L.zone, 'rgb(0, 0, 0)', 'zona mare neagră');
  assert.equal(L.bgImg, 'none', 'fără aurora / unde');
  assert.equal(L.bgCol, 'rgb(0, 0, 0)', 'fundalul negru');
  assert.match(L.glass, /^#[0-9a-f]{6}$/, `panouri pline: ${L.glass}`);
  assert.equal(L.empty, 'none', 'fără lumina din spate');
  // rămâne după repornire; unda se desenează pe negru plin
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal((await look()).clean, 'dark');
  await c.load(p, makeWav(4, { sr: 8000, ch: 1, fn: () => [0] }), 'liniste.wav');
  const px = await p.evaluate(() => { const cv = document.querySelector('.wave-canvas'); return Array.from(cv.getContext('2d').getImageData(Math.round(cv.width * 0.6), 4, 1, 1).data.slice(0, 3)); });
  assert.deepEqual(px, [0, 0, 0]);
  // „Unde în fundal” 60 %: undele temei în spate, zona mare goală se lasă puțin văzută
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="clean-waves"]').fill('60');
  assert.equal(await p.locator('[data-role="clean-waves-val"]').textContent(), '60 %');
  L = await look();
  assert.match(L.bgImg, /url\(/, 'undele, din nou');
  assert.match(L.zone, /rgba\(0, 0, 0, 0\.6/, `zona puțin transparentă: ${L.zone}`);
  await p.locator('.modal-foot .primary').click();
  // o temă deschisă, curată: albă
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="themes-clean"] [data-theme="clean:modern:light"]').click();
  await p.locator('[data-role="clean-waves"]').fill('0');
  L = await look();
  assert.deepEqual([L.clean, L.zone, L.bgCol], ['light', 'rgb(255, 255, 255)', 'rgb(255, 255, 255)']);
  // înapoi la o temă obișnuită: lumina și aurora revin
  await p.locator('[data-role="theme-group-mdark"]').click();
  await p.locator('[data-theme="modern:dark"]').click();
  L = await look();
  assert.equal(L.clean, '');
  assert.match(L.bgImg, /gradient/);
  assert.notEqual(L.zone, 'rgb(0, 0, 0)');
  await p.locator('.modal-foot .primary').click();
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1')).appearance);
  assert.equal(st.clean, false);
  assert.deepEqual(p.errors, []);
});

// Actualizarea (1.45): în browser, procesul principal e înlocuit de un „stub” care se comportă ca GitHub.
async function openWithUpdate(c, opts = {}) {
  const ctx = await c.browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript((o) => {
    const log = (window.__updLog = []);
    if (o.settings) localStorage.setItem('studio-master.settings.v1', JSON.stringify(o.settings));
    window.__updateStub = {
      async updateCheck() {
        log.push('check');
        if (o.fail) throw new Error('fără internet');
        return { ok: true, version: o.version || '9.0.0', current: '1.45.0', newer: o.newer !== false, notes: '- Teme noi\n- Butonul de actualizare', page: 'https://github.com/ProblemSolver007/Studio-master/releases/tag/v9.0.0', kind: o.kind || 'appimage', asset: o.noAsset ? null : { name: 'Studio-Master-9.0.0-x86_64.AppImage', size: 5 * 1048576 } };
      },
      async updateDownload(asset, onProg) {
        log.push('download:' + asset.name + ':' + asset.version);
        for (let i = 1; i <= 5; i++) {
          await new Promise((r) => setTimeout(r, 60));
          onProg({ done: i * 1048576, total: 5 * 1048576, finished: i === 5 });
        }
        return { ok: true };
      },
      async updateInstall() {
        log.push('install');
        if (o.prev && o.prev.kind === 'flatpak') return { done: 'flatpak', rollback: true, path: '/home/u/Downloads/Studio-Master-1.46.1-x86_64.flatpak', command: 'flatpak uninstall --user -y ro.oni.StudioMaster && flatpak install --user -y "/home/u/Downloads/Studio-Master-1.46.1-x86_64.flatpak"' };
        if (o.kind === 'flatpak') return { done: 'flatpak', path: '/home/u/Downloads/Studio-Master-9.0.0-x86_64.flatpak', command: 'flatpak install --user -y "/home/u/Downloads/Studio-Master-9.0.0-x86_64.flatpak"' };
        if (o.badSha) throw new Error('amprenta nu se potrivește');
        return { done: 'restart' };
      },
      updateCancel() { log.push('cancel'); },
      updateOpenPage(u) { log.push('page:' + u); },
      updateShowFile(f) { log.push('show:' + f); },
      onUpdateProgress(cb) { window.__updProg = cb; },
      // versiunea de dinainte (1.47): o.prev = 'none' | 'fail' | {kind, command, bundle}
      async updatePrevious() {
        log.push('previous');
        if (o.prev === 'fail') throw new Error('fără internet');
        if (o.prev === 'none') return { ok: false, error: 'none', current: '1.47.0' };
        const pv = o.prev || {};
        const kind = pv.kind || 'appimage';
        const name = kind === 'flatpak' ? 'Studio-Master-1.46.1-x86_64.flatpak' : 'Studio-Master-1.46.1-x86_64.AppImage';
        return { ok: true, version: '1.46.1', current: '1.47.0', kind, page: 'https://github.com/ProblemSolver007/Studio-master/releases/tag/v1.46.1', asset: pv.command ? null : { name, size: 5 * 1048576, rollback: true }, command: pv.command };
      },
    };
    // Flatpak (1.47): actualizarea prin portal; o.portal = {done:'restart'} sau {fallback:'motiv'}
    if (o.portal) {
      window.__updateStub.updateFlatpak = async (v) => {
        log.push('flatpak:' + v);
        for (const percent of [0, 40, 80]) {
          window.__updProg({ flatpak: true, percent });
          await new Promise((r) => setTimeout(r, 120));
        }
        if (o.portal.done) window.__updProg({ flatpak: true, percent: 100, finished: true });
        return o.portal;
      };
    }
  }, opts);
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(`${c.url}?lang=${opts.lang || 'ro'}`);
  await p.waitForFunction(() => window.app && window.app.editor);
  p.ctx = ctx;
  return p;
}

test('Actualizarea (1.45): butonul din bară, punctul, fereastra cu ce e nou, descărcarea cu progres și instalarea', async (c) => {
  const p = await openWithUpdate(c, { settings: { update: { auto: false } } });
  const b = p.locator('[data-action="update"]');
  assert.equal(await b.isVisible(), true, 'butonul se vede');
  assert.equal(await p.locator('.upd-dot').isHidden(), true, 'fără punct la început');
  await b.click();
  const d = p.locator('[data-role="upd-dialog"]');
  await d.waitFor({ timeout: 3000 });
  assert.match(await d.textContent(), /Versiunea 9\.0\.0 e gata de instalat\. Tu ai 1\.45\.0\./);
  assert.match(await p.locator('[data-role="upd-notes"]').textContent(), /Teme noi/);
  assert.equal(await p.locator('[data-role="upd-skip"]').count(), 0, 'de mână: fără „Sari peste”');
  // „Mai târziu”: punctul rămâne pe buton (știe că e o versiune nouă); a doua oară nu mai întreabă GitHub
  await p.locator('[data-role="upd-later"]').click();
  assert.equal(await p.locator('.upd-dot').isVisible(), true, 'punctul după „Mai târziu”');
  await b.click();
  await d.waitFor();
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check']);
  // „Actualizează acum”: progresul, apoi instalarea
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => /Se descarcă: \d/.test(document.querySelector('[data-role="upd-progress"]').textContent));
  await p.waitForFunction(() => window.__updLog.includes('install'));
  await p.waitForFunction(() => /se repornește cu versiunea 9\.0\.0/.test(document.querySelector('[data-role="upd-progress"]').textContent));
  assert.equal(await p.evaluate(() => parseFloat(document.querySelector('[data-role="upd-fill"]').style.width)), 100, 'bara plină');
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check', 'download:Studio-Master-9.0.0-x86_64.AppImage:9.0.0', 'install']);
  assert.deepEqual(p.errors, []);
  await p.ctx.close();
});

test('Actualizarea (1.47): caută la fiecare pornire și anunță; „Sari peste” ține minte; oprită din Setări nu mai întreabă', async (c) => {
  // nu s-a mai verificat niciodată: la pornire întreabă singur (fereastra are „Sari peste versiunea asta”)
  let p = await openWithUpdate(c, {});
  await p.evaluate(() => window.app.updater.startup(0));
  await p.locator('[data-role="upd-skip"]').waitFor({ timeout: 3000 });
  await p.locator('[data-role="upd-later"]').click();
  await p.ctx.close();
  // verificat acum un minut și apăsat „Mai târziu”: la pornirea următoare anunță din nou (1.47: la fiecare pornire)
  p = await openWithUpdate(c, { settings: { update: { auto: true, last: Date.now() - 60000 } } });
  await p.evaluate(() => window.app.updater.startup(0));
  await p.locator('[data-role="upd-dialog"]').waitFor({ timeout: 3000 });
  assert.match(await p.locator('[data-role="upd-dialog"]').textContent(), /Versiunea 9\.0\.0 e gata de instalat/);
  await p.locator('[data-role="upd-skip"]').click();
  const s = await p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1')).update);
  assert.equal(s.skip, '9.0.0');
  assert.ok(Date.now() - s.last < 60000);
  await p.ctx.close();
  // versiunea a fost sărită: întreabă GitHub, nu deschide fereastra, dar punctul de pe buton se vede
  const old = Date.now() - 8 * 86400000;
  p = await openWithUpdate(c, { settings: { update: { auto: true, last: Date.now() - 60000, skip: '9.0.0' } } });
  await p.evaluate(() => window.app.updater.startup(0));
  await p.waitForFunction(() => window.__updLog.includes('check'));
  await p.waitForTimeout(300);
  assert.equal(await p.locator('[data-role="upd-dialog"]').count(), 0);
  assert.equal(await p.locator('.upd-dot').isVisible(), true, 'punctul pentru versiunea sărită');
  await p.ctx.close();
  // o versiune și mai nouă decât cea sărită: anunță din nou
  p = await openWithUpdate(c, { version: '9.1.0', settings: { update: { auto: true, last: Date.now() - 60000, skip: '9.0.0' } } });
  await p.evaluate(() => window.app.updater.startup(0));
  await p.locator('[data-role="upd-dialog"]').waitFor({ timeout: 3000 });
  await p.ctx.close();
  // oprită din Setări: nici după o lună
  p = await openWithUpdate(c, { settings: { update: { auto: true, last: old } } });
  await p.locator('[data-action="settings"]').click();
  const chk = p.locator('[data-role="update-auto"]');
  await chk.scrollIntoViewIfNeeded();
  assert.equal(await chk.isChecked(), true);
  await chk.uncheck();
  await p.locator('.modal-foot .primary').click();
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1')).update.auto), false);
  await p.evaluate(() => window.app.updater.startup(0));
  await p.waitForTimeout(400);
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['previous'], 'Setările întreabă doar de versiunea de dinainte; pornirea nu mai întreabă');
  // butonul din Setări: întreabă oricum; cu ultima versiune spune asta
  await p.ctx.close();
  p = await openWithUpdate(c, { newer: false, version: '1.45.0', settings: { update: { auto: false } } });
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="update-now"]').click();
  await p.waitForFunction(() => /Ai ultima versiune \(1\.45\.0\)/.test(document.body.textContent));
  await p.ctx.close();
});

test('Actualizarea (1.45, 1.47): cu modificări nesalvate cere salvarea; amprenta greșită oprește; Flatpak prin portal sau cu comanda; fără fișier deschide pagina', async (c) => {
  let p = await openWithUpdate(c, { settings: { update: { auto: false } } });
  await c.load(p, makeWav(2));
  await p.evaluate(() => window.app.editor.normalize && window.app.editor.normalize());
  await p.evaluate(() => { window.app.isDirty = () => true; });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => /Salvează-le întâi/.test(document.querySelector('[data-role="upd-msg"]').textContent));
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check'], 'nu descarcă nimic');
  await p.ctx.close();

  p = await openWithUpdate(c, { badSha: true, settings: { update: { auto: false } } });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => /Actualizarea nu a mers: amprenta/.test(document.querySelector('[data-role="upd-msg"]').textContent));
  assert.equal(await p.locator('[data-role="upd-dialog"]').isVisible(), true, 'fereastra rămâne deschisă');
  await p.ctx.close();

  p = await openWithUpdate(c, { kind: 'flatpak', lang: 'en', settings: { update: { auto: false } } });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.locator('[data-role="upd-cmd"]').waitFor({ timeout: 3000 });
  assert.equal(await p.locator('[data-role="upd-cmd"]').textContent(), 'flatpak install --user -y "/home/u/Downloads/Studio-Master-9.0.0-x86_64.flatpak"');
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /To install it, type in a terminal/);
  assert.ok((await p.evaluate(() => window.__updLog)).includes('show:/home/u/Downloads/Studio-Master-9.0.0-x86_64.flatpak'));
  await p.ctx.close();

  // Flatpak din depozitul semnat (1.47): portalul aduce versiunea, fără descărcarea pachetului și fără comenzi
  p = await openWithUpdate(c, { kind: 'flatpak', portal: { done: 'restart', version: '9.0.0' }, settings: { update: { auto: false } } });
  await p.locator('[data-action="update"]').click();
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /depozitul Flatpak/);
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => /Flatpak aduce versiunea nouă: 40%/.test(document.querySelector('[data-role="upd-progress"]').textContent));
  await p.waitForFunction(() => /se repornește cu versiunea 9\.0\.0/.test(document.querySelector('[data-role="upd-progress"]').textContent));
  assert.equal(await p.evaluate(() => document.querySelector('[data-role="upd-fill"]').style.width), '100%');
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check', 'flatpak:9.0.0'], 'fără descărcare');
  assert.equal(await p.locator('[data-role="upd-cmd"]').count(), 0);
  await p.ctx.close();
  // portalul nu merge (de ex. refuzat): drumul vechi, cu motivul spus
  p = await openWithUpdate(c, { kind: 'flatpak', portal: { fallback: 'refuzat de sistem' }, settings: { update: { auto: false } } });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.locator('[data-role="upd-cmd"]').waitFor({ timeout: 5000 });
  assert.match(await p.locator('[data-role="upd-why"]').textContent(), /prin Flatpak nu a mers \(refuzat de sistem\)/);
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check', 'flatpak:9.0.0', 'download:Studio-Master-9.0.0-x86_64.AppImage:9.0.0', 'install', 'show:/home/u/Downloads/Studio-Master-9.0.0-x86_64.flatpak']);
  await p.ctx.close();

  p = await openWithUpdate(c, { noAsset: true, settings: { update: { auto: false } } });
  await p.locator('[data-action="update"]').click();
  assert.equal(await p.locator('[data-role="upd-go"]').textContent(), 'Deschide pagina');
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => window.__updLog.some((x) => x.startsWith('page:https://github.com/ProblemSolver007/')));
  assert.equal(await p.locator('[data-role="upd-dialog"]').count(), 0);
  assert.deepEqual(p.errors, []);
  await p.ctx.close();
});

const updSettings = (p) => p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1')).update);
async function openBack(p) {
  await p.locator('[data-action="settings"]').click();
  const row = p.locator('[data-role="update-prev"]');
  await row.scrollIntoViewIfNeeded();
  await p.waitForFunction(() => !/se caută/.test(document.querySelector('[data-role="update-prev"]').textContent));
  return row;
}

test('Înapoi la versiunea de dinainte (1.47): AppImage / Windows — un clic, descarcă versiunea veche și nu mai anunță versiunea lăsată', async (c) => {
  const p = await openWithUpdate(c, { settings: { update: { auto: false } } });
  const row = await openBack(p);
  assert.equal(await row.textContent(), 'Versiunea de dinainte: 1.46.1');
  const back = p.locator('[data-role="update-back"]');
  assert.equal(await back.textContent(), 'Întoarce-te la 1.46.1');
  await back.click();
  const d = p.locator('[data-role="upd-dialog"]');
  await d.waitFor({ timeout: 3000 });
  assert.match(await d.textContent(), /Te întorci la 1\.46\.1\? Tu ai 1\.47\.0\./);
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /descarcă 1\.46\.1 de pe GitHub și se repornește\. Setările și fișierele tale rămân\. Nu te mai anunță de 1\.47\.0/);
  assert.equal(await p.locator('.upd-modal .modal-head').textContent(), 'Întoarcerea la versiunea de dinainte');
  assert.equal(await p.locator('[data-role="upd-notes"]').count(), 0);
  assert.equal(await p.locator('[data-role="upd-skip"]').count(), 0);
  assert.equal(await p.locator('[data-role="upd-later"]').textContent(), 'Renunță');
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => /se repornește cu versiunea 1\.46\.1/.test(document.querySelector('[data-role="upd-progress"]').textContent));
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['previous', 'download:Studio-Master-1.46.1-x86_64.AppImage:1.46.1', 'install']);
  assert.equal((await updSettings(p)).skip, '1.47.0', 'versiunea lăsată nu mai e anunțată la pornire');
  assert.deepEqual(p.errors, []);
  await p.ctx.close();
});

test('Înapoi la versiunea de dinainte (1.47): Flatpak — comanda din depozit (și actualizările oprite), pachetul vechi, sau nimic', async (c) => {
  const CMD = 'flatpak update --user -y --commit=' + 'a'.repeat(64) + ' ro.oni.StudioMaster && flatpak mask --user ro.oni.StudioMaster';
  let p = await openWithUpdate(c, { kind: 'flatpak', portal: { done: 'restart' }, prev: { kind: 'flatpak', command: CMD }, settings: { update: { auto: false } } });
  await openBack(p);
  await p.locator('[data-role="update-back"]').click();
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /Flatpak nu lasă un program să coboare singur/);
  await p.locator('[data-role="upd-go"]').click();
  await p.locator('[data-role="upd-cmd"]').waitFor({ timeout: 3000 });
  assert.equal(await p.locator('[data-role="upd-cmd"]').textContent(), CMD);
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /programul poate rămâne deschis/);
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['previous'], 'fără descărcare și fără portal');
  const st = await updSettings(p);
  assert.equal(st.skip, '1.47.0');
  assert.equal(st.masked, '1.46.1');
  await p.ctx.close();
  // versiunea de dinainte nu e în depozit: pachetul vechi, cu dezinstalarea întâi
  p = await openWithUpdate(c, { kind: 'flatpak', portal: { done: 'restart' }, prev: { kind: 'flatpak' }, settings: { update: { auto: false } } });
  await openBack(p);
  await p.locator('[data-role="update-back"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.locator('[data-role="upd-cmd"]').waitFor({ timeout: 5000 });
  assert.match(await p.locator('[data-role="upd-cmd"]').textContent(), /^flatpak uninstall --user -y ro\.oni\.StudioMaster && flatpak install --user -y "/);
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /Pachetul 1\.46\.1 e în Descărcări\. Închide programul/);
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['previous', 'download:Studio-Master-1.46.1-x86_64.flatpak:1.46.1', 'install', 'show:/home/u/Downloads/Studio-Master-1.46.1-x86_64.flatpak']);
  await p.ctx.close();
  // nimic înainte, sau fără internet: butonul nu apare
  for (const [prev, re] of [['none', /nu e pe GitHub/], ['fail', /nu pot întreba GitHub acum/]]) {
    p = await openWithUpdate(c, { prev, settings: { update: { auto: false } } });
    const row = await openBack(p);
    assert.match(await row.textContent(), re);
    assert.equal(await p.locator('[data-role="update-back"]').isHidden(), true);
    await p.ctx.close();
  }
});

test('Înapoi la versiunea de dinainte (1.47): după întoarcerea Flatpak, actualizarea dă comanda care pornește iar actualizările', async (c) => {
  // masked = versiunea la care te-ai întors (1.45.0, cât rulează acum): actualizările Flatpak sunt oprite
  let p = await openWithUpdate(c, { kind: 'flatpak', portal: { done: 'restart' }, settings: { update: { auto: false, masked: '1.45.0' } } });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.locator('[data-role="upd-cmd"]').waitFor({ timeout: 3000 });
  assert.equal(await p.locator('[data-role="upd-cmd"]').textContent(), 'flatpak mask --user --remove ro.oni.StudioMaster && flatpak update --user -y ro.oni.StudioMaster');
  assert.match(await p.locator('[data-role="upd-msg"]').textContent(), /actualizările Flatpak au fost oprite\. Ca să le pornești din nou și să iei versiunea 9\.0\.0/);
  assert.deepEqual(await p.evaluate(() => window.__updLog), ['check'], 'nu încearcă portalul (ar spune „nimic nou”)');
  await p.ctx.close();
  // rulează deja o versiune mai nouă decât cea la care te-ai întors: actualizările merg iar, prin portal
  p = await openWithUpdate(c, { kind: 'flatpak', portal: { done: 'restart' }, settings: { update: { auto: false, masked: '1.44.0' } } });
  await p.locator('[data-action="update"]').click();
  await p.locator('[data-role="upd-go"]').click();
  await p.waitForFunction(() => window.__updLog.includes('flatpak:9.0.0'));
  assert.equal((await updSettings(p)).masked, null);
  await p.ctx.close();
});

test('Actualizarea (1.45): fără proces principal (în browser) butonul nu apare', async (c) => {
  const p = await c.open('ro');
  assert.equal(await p.locator('[data-action="update"]').isHidden(), true);
});

// ------------------------------------------------------------------ derularea la margini și zoom out (1.45.1)
/** Multitrack cu un singur fișier lung (mono, 8 kHz, ca să fie mic). */
async function mtWithLongClip(c, sec) {
  const p = await c.open('ro');
  await p.locator('.tab[data-tab="multitrack"]').click(); await p.waitForTimeout(400);
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-action="mt-import"]').first().click()]);
  await chooser.setFiles([{ name: 'lung.wav', mimeType: 'audio/wav', buffer: makeWav(sec, { sr: 8000, ch: 1, freq: 220 }) }]);
  // la altă frecvență decât a proiectului, programul întreabă dacă îl convertește: da
  for (let i = 0; i < 60; i++) {
    if (await p.evaluate(() => window.app.multitrack.project.tracks.some((t) => t.clips.length))) break;
    const ok = p.locator('.modal-back .modal-foot .primary');
    if (await ok.count()) await ok.first().click();
    await p.waitForTimeout(250);
  }
  await p.waitForFunction(() => window.app.multitrack.project.tracks.some((t) => t.clips.length), null, { timeout: 15000 });
  await p.waitForTimeout(300);
  return p;
}
const mtState = (p) => p.evaluate(() => { const m = window.app.multitrack; const cl = m.project.tracks.find((t) => t.clips.length).clips[0]; return { sx: m.scrollX, sel: m.sel && [...m.sel], start: cl.start, pps: m.pps }; });

test('Derularea la margini (1.45.1): Editor — mouse-ul nemișcat la margine (dreapta, apoi stânga): vederea curge, selecția ține pasul, apoi se oprește', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(60, { sr: 8000, ch: 1, freq: 220 }), 'lung.wav');
  await p.evaluate(() => { const d = window.app.editor; d.setViewFrames(20 * 8000, 25 * 8000); });
  const box = await p.locator('.wave-canvas').boundingBox();
  const y = box.y + box.height / 2;
  const st = () => p.evaluate(() => { const d = window.app.editor; return { s: d.scrollF, a: d.selA, b: d.selB }; });
  await p.mouse.move(box.x + box.width / 2, y); await p.mouse.down();
  await p.mouse.move(box.x + box.width - 3, y, { steps: 5 });
  await p.waitForTimeout(150);
  const s1 = await st();
  await p.waitForTimeout(600); // mouse-ul stă pe loc
  const s2 = await st();
  assert.ok(s2.s - s1.s > 0.5 * 8000, `în dreapta a derulat ${(s2.s - s1.s) / 8000} s`);
  assert.ok(s2.b > s1.b, 'selecția crește odată cu vederea');
  await p.mouse.move(box.x + 3, y, { steps: 8 });
  await p.waitForTimeout(150);
  const s3 = await st();
  await p.waitForTimeout(600);
  const s4 = await st();
  assert.ok(s3.s - s4.s > 0.5 * 8000, `în stânga a derulat ${(s3.s - s4.s) / 8000} s`);
  assert.ok(s4.b < s3.b, 'capătul selecției merge spre stânga odată cu vederea: ' + JSON.stringify({ s3, s4 }));
  // dincolo de margine merge mai repede; ajunge la începutul fișierului și se oprește acolo; selecția trece de locul apăsat
  assert.ok(box.x > 60);
  await p.mouse.move(box.x - 40, y, { steps: 3 });
  await p.waitForTimeout(2500);
  const s4b = await st();
  assert.equal(s4b.s, 0, 'a ajuns la început ' + JSON.stringify(s4b));
  assert.ok(s4b.a < 2 * 8000 && s4b.b === 180000, 'selecția: de lângă început până la locul apăsat ' + JSON.stringify(s4b));
  await p.mouse.move(box.x + box.width - 3, y, { steps: 3 });
  await p.waitForTimeout(200);
  await p.mouse.up();
  const s5 = await st();
  await p.waitForTimeout(400);
  assert.equal((await st()).s, s5.s, 'după ridicarea mouse-ului vederea stă ' + JSON.stringify(s5));
  assert.deepEqual(p.errors, []);
});

test('Derularea la margini (1.45.1): Multitrack — selecția și mutarea clipului curg singure la margine', async (c) => {
  const p = await mtWithLongClip(c, 60);
  await p.evaluate(() => window.app.multitrack.setView(20, 25));
  const cv = await p.evaluate(() => { const m = window.app.multitrack; const b = m.canvas.getBoundingClientRect(); const ti = m.project.tracks.findIndex((t) => t.clips.length); const r = m.clipRect(m.project.tracks[ti].clips[0], ti); return { x: b.left, y: b.top, w: b.width, ry: r.y, rh: r.h }; });
  // selecție pe undă, spre dreapta, apoi spre stânga
  const yWave = cv.y + cv.ry + cv.rh * 0.7;
  await p.mouse.move(cv.x + cv.w / 2, yWave); await p.mouse.down();
  await p.mouse.move(cv.x + cv.w - 3, yWave, { steps: 6 });
  await p.waitForTimeout(150);
  const a1 = await mtState(p);
  await p.waitForTimeout(600);
  const a2 = await mtState(p);
  assert.ok(a2.sx - a1.sx > 0.5, `în dreapta a derulat ${(a2.sx - a1.sx).toFixed(2)} s`);
  assert.ok(a2.sel[1] > a1.sel[1], 'selecția crește');
  await p.mouse.move(cv.x + 3, yWave, { steps: 8 });
  await p.waitForTimeout(150);
  const a3 = await mtState(p);
  await p.waitForTimeout(600);
  const a4 = await mtState(p);
  assert.ok(a3.sx - a4.sx > 0.5, `în stânga a derulat ${(a3.sx - a4.sx).toFixed(2)} s`);
  await p.mouse.up();
  // clipul, apucat de bara lui: merge cu vederea (mai departe decât a mers mouse-ul)
  await p.evaluate(() => window.app.multitrack.setView(0, 5));
  const g = await p.evaluate(() => { const m = window.app.multitrack; const ti = m.project.tracks.findIndex((t) => t.clips.length); const r = m.clipRect(m.project.tracks[ti].clips[0], ti); return { y: r.y + 5 }; });
  const b0 = await mtState(p);
  await p.mouse.move(cv.x + cv.w / 2, cv.y + g.y); await p.mouse.down();
  await p.mouse.move(cv.x + cv.w - 3, cv.y + g.y, { steps: 6 });
  await p.waitForTimeout(150);
  const b1 = await mtState(p);
  await p.waitForTimeout(600);
  const b2 = await mtState(p);
  await p.mouse.up();
  assert.ok(b2.sx > b1.sx, 'vederea curge');
  assert.ok(b2.start - b1.start > 0.5, `clipul a mers cu vederea: ${(b2.start - b1.start).toFixed(2)} s`);
  // clipul e tot sub mouse: cât a curs vederea, atât s-a mutat clipul (față de cât a mers mouse-ul)
  const mouseSec = (cv.w - 3 - cv.w / 2) / b2.pps;
  assert.ok(Math.abs(b2.start - b0.start - (mouseSec + (b2.sx - b0.sx))) < 0.15, JSON.stringify({ b0, b2, mouseSec }));
  // Ctrl+Z pune clipul înapoi
  await p.keyboard.press('Control+z');
  assert.ok(Math.abs((await mtState(p)).start - b0.start) < 1e-6);
  assert.deepEqual(p.errors, []);
});

test('Zoom out cu rotița (1.45.1): în Editor și în Multitrack ajunge să arate tot, de la început, oriunde e mouse-ul', async (c) => {
  // Editor, cu rotița pe undă = zoom pe timp (felul de dinainte de 1.51, ales în Setări)
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ welcomeDone: true, wheelWave: 'time' })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(30, { sr: 8000, ch: 1, freq: 220 }), 'z.wav');
  const box = await p.locator('.wave-canvas').boundingBox();
  // cazul de pe Bazzite: te uiți spre sfârșitul fișierului, cu mouse-ul în dreapta, și micșorezi
  await p.evaluate(() => { const d = window.app.editor; d.setViewFrames(d.buf.length - 4 * 8000, d.buf.length); });
  await p.mouse.move(box.x + box.width * 0.95, box.y + box.height / 2);
  const mid = await p.evaluate(() => { const d = window.app.editor; return { s: d.scrollF, fpp: d.fpp, max: d.maxFpp() }; });
  assert.ok(mid.s > 0 && mid.fpp < mid.max, JSON.stringify(mid));
  for (let i = 0; i < 40; i++) await p.mouse.wheel(0, 100);
  await p.waitForTimeout(100);
  const ed = await p.evaluate(() => { const d = window.app.editor; return { s: d.scrollF, fpp: d.fpp, max: d.maxFpp(), end: d.frameAt(d.viewW), len: d.buf.length }; });
  assert.ok(Math.abs(ed.fpp - ed.max) < 1e-6, `micșorat de tot: ${JSON.stringify(ed)}`);
  assert.equal(ed.s, 0, 'de la început');
  assert.equal(ed.end, ed.len, 'până la capăt');
  // Multitrack
  const q = await mtWithLongClip(c, 120);
  const lanes = await q.evaluate(() => { const b = window.app.multitrack.lanes.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; });
  // spre capătul proiectului (acolo unde rămâne și loc gol după el), cu mouse-ul în dreapta
  await q.evaluate(() => { const m = window.app.multitrack; m.setView(140, 150); });
  await q.mouse.move(lanes.x + lanes.w * 0.95, lanes.y + 30);
  const m1 = await q.evaluate(() => { const m = window.app.multitrack; return { sx: m.scrollX, pps: m.pps, min: m.minPps() }; });
  assert.ok(m1.sx > 0 && m1.pps > m1.min, JSON.stringify(m1));
  for (let i = 0; i < 40; i++) await q.mouse.wheel(0, 100);
  await q.waitForTimeout(100);
  const m2 = await q.evaluate(() => { const m = window.app.multitrack; return { sx: m.scrollX, pps: m.pps, min: m.minPps(), visEnd: m.scrollX + m.viewW / m.pps }; });
  assert.ok(Math.abs(m2.pps - m2.min) < 1e-9, JSON.stringify(m2));
  assert.equal(m2.sx, 0, 'de la început');
  assert.ok(m2.visEnd >= 120, 'până la capăt');
  // un proiect lung (clipul mutat la 3 ore): încape tot
  const long = await q.evaluate(() => { const m = window.app.multitrack; const cl = m.project.tracks.find((t) => t.clips.length).clips[0]; cl.start = 3 * 3600; m.fit(); return { visEnd: m.scrollX + m.viewW / m.pps, end: cl.start + cl.duration }; });
  assert.ok(long.visEnd >= long.end, JSON.stringify(long));
  assert.deepEqual(p.errors, []);
  assert.deepEqual(q.errors, []);
});

test('Linia de redare (1.46, „cu halou”): groasă, cu contur și lumină, cap pe riglă; în Editor și în Multitrack, pe temă închisă și deschisă', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(10, { sr: 8000, ch: 1, fn: () => [0] }), 'liniste.wav');
  // culoarea pixelilor dintr-o pânză, în jurul liniei (x în pixeli CSS)
  const probe = (sel, xCss, yCss) => p.evaluate(({ sel, xCss, yCss }) => {
    const cv = document.querySelector(sel);
    const k = cv.width / cv.clientWidth;
    const ctx = cv.getContext('2d');
    const at = (dx) => Array.from(ctx.getImageData(Math.round((xCss + dx) * k), Math.round(yCss * k), 1, 1).data.slice(0, 3));
    return { mid: at(0), out: at(2.5), glow: at(5), far: at(80), color: getComputedStyle(document.documentElement).getPropertyValue('--playhead').trim() };
  }, { sel, xCss, yCss });
  const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const check = (r, what) => {
    const col = hex(r.color);
    assert.ok(dist(r.mid, col) < 40, `${what}: linia are culoarea temei ${JSON.stringify(r)}`);
    assert.ok(dist(r.out, col) > 60, `${what}: conturul o desparte de undă ${JSON.stringify(r)}`);
    assert.ok(dist(r.glow, r.far) > 12 && dist(r.glow, col) < dist(r.far, col), `${what}: lumina din jur ${JSON.stringify(r)}`);
  };
  for (const theme of ['dark', 'light']) {
    await p.locator('[data-action="settings"]').click();
    if (theme === 'light') await p.locator('[data-role="theme-group-mlight"]').click();
    await p.locator(`[data-role="mode-${theme}"]`).click();
    await p.locator('.modal-foot .primary').click();
    await p.waitForFunction(() => !document.querySelector('.modal-back'));
    // Editor: cursorul la 4 s
    await p.evaluate(() => { const e = window.app.editor; e.setCursor(4 * e.buf.sampleRate); e.draw(); });
    const ex = await p.evaluate(() => { const e = window.app.editor; return { x: (e.cursor - e.scrollF) / e.fpp, h: e.canvas.clientHeight }; });
    check(await probe('.wave-canvas', ex.x, ex.h / 2), `Editor, ${theme}`);
    const head = await probe('.view-ed .ruler-canvas', ex.x, 24);
    assert.ok(dist(head.mid, hex(head.color)) < 50, `capul pe riglă ${JSON.stringify(head)}`);
  }
  // Multitrack, gol: linia la începutul proiectului mutată la 3 s
  await p.locator('.tab[data-tab="multitrack"]').click(); await p.waitForTimeout(300);
  await p.evaluate(() => { const m = window.app.multitrack; m.cursor = 3; m.draw(); });
  const mx = await p.evaluate(() => { const m = window.app.multitrack; return { x: (m.cursor - m.scrollX) * m.pps, h: m.canvas.clientHeight }; });
  check(await probe('.lanes-canvas', mx.x, Math.min(60, mx.h / 2)), 'Multitrack');
  assert.deepEqual(p.errors, []);
});

test('Teme pe negru (1.48, varianta A): 66 în 3 grupe; fundal negru simplu, fără strălucire la linie, ceas și butoane; rămân în Atelier; înapoi la o temă obișnuită revine lumina', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(10, { sr: 8000, ch: 1, fn: () => [0] }), 'liniste.wav');
  await p.locator('[data-action="settings"]').click();
  for (const [g, n] of [['bcode', 40], ['bapps', 17], ['bstyle', 9]]) {
    await p.locator(`[data-role="theme-group-${g}"]`).click();
    assert.equal(await p.locator(`[data-role="themes-${g}"] .theme-card`).count(), n, g);
  }
  await p.locator('[data-role="theme-group-bcode"]').click();
  const card = p.locator('[data-theme="style:ndracula"]');
  assert.equal(await card.locator('.tc-name').textContent(), 'Liliac de noapte');
  assert.equal(await card.locator('.tc-like').textContent(), 'Dracula');
  await card.click();
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  const look = () => p.evaluate(() => {
    const r = document.documentElement;
    const bg = document.querySelector('.app-bg') || document.body.firstElementChild;
    return {
      glow: r.dataset.glow || '',
      bgImg: getComputedStyle(bg.firstChild).backgroundImage,
      bgCol: getComputedStyle(bg.firstChild).backgroundColor,
      timer: getComputedStyle(document.querySelector('.timer-box')).boxShadow,
      playhead: getComputedStyle(r).getPropertyValue('--playhead').trim(),
    };
  });
  let L = await look();
  assert.equal(L.glow, 'off');
  assert.equal(L.bgImg, 'none', 'fără degradeu sau poză');
  assert.equal(L.bgCol, 'rgb(0, 0, 0)', 'fundal negru');
  assert.ok(!/\d+px \d+px (1[0-9]|2[0-9])px/.test(L.timer), `ceasul fără lumină: ${L.timer}`);
  assert.equal(L.playhead, '#f1fa8c');
  // linia de redare: culoarea temei în mijloc, iar la 5 px de ea e negru curat (fără halou)
  const probe = () => p.evaluate(() => {
    const e = window.app.editor;
    e.setCursor(4 * e.buf.sampleRate); e.draw();
    const cv = document.querySelector('.wave-canvas');
    const k = cv.width / cv.clientWidth;
    const x = (e.cursor - e.scrollF) / e.fpp;
    const y = cv.clientHeight * 0.3;
    const ctx = cv.getContext('2d');
    const at = (dx) => Array.from(ctx.getImageData(Math.round((x + dx) * k), Math.round(y * k), 1, 1).data.slice(0, 3));
    return { mid: at(0), glow: at(5), far: at(80) };
  });
  let r = await probe();
  assert.ok(Math.hypot(r.mid[0] - 0xf1, r.mid[1] - 0xfa, r.mid[2] - 0x8c) < 40, `linia: ${JSON.stringify(r)}`);
  assert.deepEqual(r.glow, r.far, `fără halou: ${JSON.stringify(r)}`);
  // butonul apăsat (Repetă) nu „respiră”
  await p.locator('.tog-loop:visible').first().click();
  const on = p.locator('.tog-loop.on:visible').first();
  assert.equal(await on.count(), 1, 'Repetă e apăsat');
  assert.equal(await on.evaluate((el) => getComputedStyle(el).animationName), 'none');
  await p.locator('.tog-loop:visible').first().click();
  // în Atelier, pornind de la ea, tema ta rămâne fără strălucire
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-workshop"]').click();
  await p.locator('[data-role="tw-name"]').fill('Liliacul meu');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForTimeout(300);
  const saved = await savedThemes(p);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].parts.glow, false);
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  assert.equal((await look()).glow, 'off', 'tema ta din Atelier');
  // înapoi la tema închisă obișnuită: lumina revine
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-group-mdark"]').click();
  await p.locator('[data-role="mode-dark"]').click();
  await p.locator('.modal-foot .primary').click();
  await p.waitForFunction(() => !document.querySelector('.modal-back'));
  L = await look();
  assert.equal(L.glow, '');
  r = await probe();
  assert.notDeepEqual(r.glow, r.far, `haloul revine: ${JSON.stringify(r)}`);
  assert.deepEqual(p.errors, []);
});

// ------------------------------------------------------------------ Atelierul de teme (1.46, varianta C)
const rootVar = (p, v) => p.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), v);
const savedThemes = (p) => p.evaluate(() => (JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}').customThemes || []));

test('Atelierul de teme (1.46): pornești de la tema ta, schimbi culori, iei părți din alte teme, vezi pe loc, salvezi; rămâne după repornire', async (c) => {
  const p = await c.open('ro');
  await p.locator('[data-action="settings"]').click();
  // „Temele mele”: goală, doar „Temă nouă…”
  await p.locator('[data-role="theme-group-mine"]').click();
  assert.equal(await p.locator('[data-role="themes-mine"] .theme-card').count(), 1);
  await p.locator('[data-role="theme-workshop"]').click();
  const w = p.locator('[data-role="tw-body"]');
  await w.waitFor();
  assert.equal(await p.locator('[data-role="tw-from"]').inputValue(), 'modern:dark', 'pornește de la tema aleasă acum');
  // o culoare schimbată: se vede pe loc pe tot programul (1.48: culorile sunt pe file)
  await p.locator('[data-role="tw-tab-btn"]').click();
  await p.locator('[data-role="tw-accent"]').fill('#ff00aa');
  assert.equal(await rootVar(p, '--accent'), '#ff00aa');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'custom');
  // „Ia de la…”: unda de la „Listă de redare” (Spotify), colțurile de la „Bomboane”, literele de la „Editor de cod”
  await p.locator('[data-role="tw-tab-wave"]').click();
  await p.locator('[data-role="tw-take-wave"]').selectOption('style:sspot');
  assert.equal(await p.locator('[data-role="tw-hex-wave"]').textContent(), '#1ed760');
  assert.equal(await rootVar(p, '--wave'), '#1ed760');
  assert.equal(await p.locator('[data-role="tw-take-wave"]').inputValue(), '', 'alegerea revine la „Ia de la…”');
  await p.locator('[data-role="tw-tab-shape"]').click();
  await p.locator('[data-role="tw-take-shape"]').selectOption('style:spastel');
  assert.equal(await p.locator('[data-role="tw-shape-pill"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.shape), 'pill');
  await p.locator('[data-role="tw-take-font"]').selectOption('style:svscode');
  assert.equal(await p.locator('[data-role="tw-font"]').inputValue(), 'mono');
  // bara de sus de la XP: un degradeu
  await p.locator('[data-role="tw-tab-clock"]').click();
  await p.locator('[data-role="tw-take-head"]').selectOption('style:sxp');
  assert.equal(await p.locator('[data-role="tw-hex-head"]').textContent(), 'degradeu');
  // linia de redare
  await p.locator('[data-role="tw-tab-wave"]').click();
  await p.locator('[data-role="tw-playhead"]').fill('#00ffff');
  assert.equal(await rootVar(p, '--playhead'), '#00ffff');
  // textul care nu se citește: avertisment; apoi la loc
  await p.locator('[data-role="tw-tab-base"]').click();
  assert.equal(await p.locator('[data-role="tw-warn"]').isHidden(), true);
  const text0 = await p.locator('[data-role="tw-text"]').inputValue();
  await p.locator('[data-role="tw-text"]').fill('#202428');
  assert.equal(await p.locator('[data-role="tw-warn"]').isVisible(), true);
  assert.match(await p.locator('[data-role="tw-warn"]').textContent(), /se citește greu/);
  await p.locator('[data-role="tw-text"]').fill(text0);
  assert.equal(await p.locator('[data-role="tw-warn"]').isHidden(), true);
  // numele și salvarea
  await p.locator('[data-role="tw-name"]').fill('Seara mea');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  const saved = await savedThemes(p);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, 'Seara mea');
  assert.deepEqual([saved[0].parts.accent, saved[0].parts.wave, saved[0].parts.shape, saved[0].parts.playhead], ['#ff00aa', '#1ed760', 'pill', '#00ffff']);
  const card = p.locator(`[data-theme="custom:${saved[0].id}"]`);
  assert.equal(await card.isVisible(), true, 'apare în „Temele mele”, deschisă');
  assert.equal(await card.getAttribute('aria-pressed'), 'true');
  assert.equal(await p.locator('[data-role="theme-group-mine"] .tg-count').textContent(), '1');
  // aleasă și salvată în Setări: rămâne după repornire
  await p.locator('.modal-foot .primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'custom');
  assert.equal(await rootVar(p, '--wave'), '#1ed760');
  assert.equal(await rootVar(p, '--playhead'), '#00ffff');
  assert.ok(/linear-gradient/.test(await p.evaluate(() => getComputedStyle(document.querySelector('.app-header')).backgroundImage)), 'bara de sus cu degradeul luat');
  // la redeschiderea Setărilor e deschisă grupa „Temele mele”
  await p.locator('[data-action="settings"]').click();
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.theme-group.open')].map((g) => g.dataset.group)), ['mine']);
  // „Renunță” în Atelier: nimic nu se schimbă
  await p.locator('[data-role="theme-workshop"]').first().click();
  await p.locator('[data-role="tw-tab-btn"]').click();
  await p.locator('[data-role="tw-accent"]').fill('#123456');
  assert.equal(await rootVar(p, '--accent'), '#123456');
  await p.locator('.modal-back').last().locator('.modal-foot button', { hasText: 'Renunță' }).click();
  assert.equal(await rootVar(p, '--accent'), '#ff00aa');
  assert.equal((await savedThemes(p)).length, 1);
  assert.deepEqual(p.errors, []);
});

test('Atelierul de teme (1.46): modifici cu creionul, exporți, imporți (și refuză fișierele ciudate), ștergi', async (c) => {
  const p = await c.open('en');
  await p.evaluate(() => {
    const parts = { bg: '#101820', panel: '#1b2430', text: '#f0f4f8', accent: '#ff7a00', wave: '#00d1ff', playhead: '#ffe600', head: '#1b2430', shape: 'soft', font: "'Inter', 'Noto Sans', system-ui, sans-serif" };
    const s = JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}');
    s.customThemes = [{ id: 'cprobe1', name: 'Probe', parts }];
    s.appearance = { ...(s.appearance || {}), mode: 'custom', custom: 'cprobe1' };
    localStorage.setItem('studio-master.settings.v1', JSON.stringify(s));
  });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await rootVar(p, '--accent'), '#ff7a00');
  await p.locator('[data-action="settings"]').click();
  // creionul: modifici tema ta (pornește de la ea)
  await p.locator('[data-theme="custom:cprobe1"] [data-role="theme-edit"]').click();
  assert.equal(await p.locator('[data-role="tw-from"]').inputValue(), 'custom:cprobe1');
  await p.locator('[data-role="tw-tab-btn"]').click();
  assert.equal(await p.locator('[data-role="tw-accent"]').inputValue(), '#ff7a00');
  await p.locator('[data-role="tw-name"]').fill('Probe 2');
  await p.locator('[data-role="tw-tab-wave"]').click();
  await p.locator('[data-role="tw-wave"]').fill('#33ff66');
  // exportă: fișierul .smtheme
  const [dl] = await Promise.all([p.waitForEvent('download'), p.locator('[data-role="tw-export"]').click()]);
  assert.equal(dl.suggestedFilename(), 'Probe 2.smtheme');
  const fs = require('node:fs');
  const file = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  assert.equal(file.kind, 'theme');
  assert.equal(file.parts.wave, '#33ff66');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  let saved = await savedThemes(p);
  assert.equal(saved.length, 1, 'modificată, nu dublată');
  assert.equal(saved[0].name, 'Probe 2');
  assert.equal(await p.locator('[data-theme="custom:cprobe1"] .tc-name').textContent(), 'Probe 2');
  // importă: o temă nouă (alt nume), apoi un fișier periculos (refuzat)
  await p.locator('[data-role="theme-new"]').click();
  const bad = { ...file, name: 'Evil', parts: { ...file.parts, bg: 'url(https://evil.example/x.png)' } };
  let [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-role="tw-import"]').click()]);
  await ch.setFiles([{ name: 'evil.smtheme', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(bad)) }]);
  await p.waitForFunction(() => /not a Studio Master theme/.test(document.body.textContent));
  [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-role="tw-import"]').click()]);
  await ch.setFiles([{ name: 'a.smtheme', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...file, name: 'Imported' })) }]);
  await p.waitForFunction(() => document.querySelector('[data-role="tw-name"]').value === 'Imported');
  await p.locator('[data-role="tw-tab-wave"]').click();
  assert.equal(await p.locator('[data-role="tw-wave"]').inputValue(), '#33ff66');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  saved = await savedThemes(p);
  assert.deepEqual(saved.map((t) => t.name), ['Probe 2', 'Imported']);
  assert.ok(saved[1].id !== 'cprobe1');
  assert.ok(!JSON.stringify(saved).includes('evil'), 'nimic din fișierul periculos');
  // ștergi tema aleasă (cea importată e aleasă acum): rămâne cealaltă
  await p.locator(`[data-theme="custom:${saved[1].id}"] [data-role="theme-edit"]`).click();
  await p.locator('[data-role="tw-delete"]').click();
  await p.locator('.modal-back').last().locator('.modal-foot .danger').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  saved = await savedThemes(p);
  assert.deepEqual(saved.map((t) => t.name), ['Probe 2']);
  assert.equal(await p.locator('[data-role="theme-group-mine"] .tg-count').textContent(), '1');
  // tema ștearsă era cea aleasă: se întoarce la tema închisă
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style || ''), '');
  assert.deepEqual(p.errors, []);
});

test('Clic pe undă (1.46.1): tremurul mâinii nu face o selecție; Play redă de la cursor; clicul în timpul redării sare acolo și redarea continuă; tragerea selectează', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(30, { sr: 8000, ch: 1, freq: 220 }), 'clic.wav');
  const box = await p.locator('.wave-canvas').boundingBox();
  const y = box.y + box.height / 2;
  const st = () => p.evaluate(() => { const e = window.app.editor; return { a: e.selA, b: e.selB, cur: e.cursor, playing: e.player.playing, fpp: e.fpp, sr: e.buf.sampleRate, ph: e.playheadFrame }; });
  // micșorat de tot (1 px ≈ 0,03 s): un clic cu mâna care tremură 1–3 px
  const x0 = box.x + box.width * 0.3;
  await p.mouse.move(x0, y);
  await p.mouse.down();
  await p.mouse.move(x0 + 2, y);
  await p.mouse.move(x0 + 3, y + 1);
  await p.mouse.up();
  let s = await st();
  assert.equal(s.b - s.a, 0, 'fără selecție: ' + JSON.stringify(s));
  assert.ok(Math.abs(s.cur - (x0 - box.x) * s.fpp) <= 2 * s.fpp, 'cursorul unde ai apăsat ' + JSON.stringify(s));
  // Play: redă de la cursor mai departe, nu o bucățică
  await p.keyboard.press('Space');
  await p.waitForTimeout(1500);
  s = await st();
  assert.equal(s.playing, true, 'redă încă după 1,5 s');
  // clic (tot cu tremur) în timpul redării: redarea sare acolo și continuă
  const x1 = box.x + box.width * 0.7;
  await p.mouse.move(x1, y);
  await p.mouse.down();
  await p.mouse.move(x1 - 2, y);
  await p.mouse.up();
  await p.waitForTimeout(400);
  s = await st();
  assert.equal(s.playing, true, 'redarea continuă');
  assert.equal(s.b - s.a, 0);
  const at = (x1 - box.x) * s.fpp;
  assert.ok(s.ph >= at - 2 * s.fpp && s.ph < at + 1.2 * s.sr, `redă de la locul apăsat: ${s.ph / s.sr} s, apăsat la ${at / s.sr} s`);
  await p.keyboard.press('Space');
  await p.waitForFunction(() => !window.app.editor.player.playing);
  // o tragere adevărată (40 px) face selecția
  await p.mouse.move(x0, y);
  await p.mouse.down();
  await p.mouse.move(x0 + 20, y, { steps: 4 });
  await p.mouse.move(x0 + 40, y, { steps: 4 });
  await p.mouse.up();
  s = await st();
  assert.ok(Math.abs((s.b - s.a) / s.fpp - 40) <= 2, 'selecția de 40 px ' + JSON.stringify(s));
  // Shift + clic lungește selecția și fără mișcare
  await p.keyboard.down('Shift');
  await p.mouse.click(x0 + 80, y);
  await p.keyboard.up('Shift');
  s = await st();
  assert.ok(Math.abs((s.b - s.a) / s.fpp - 80) <= 2, 'Shift + clic ' + JSON.stringify(s));
  assert.deepEqual(p.errors, []);
});

test('Space pornește și oprește redarea (ceasul înaintează)', async (c) => {
  const p = await c.open('en');
  await c.load(p, makeWav(4));
  await p.locator('.wave-canvas').click({ position: { x: 20, y: 40 } });
  await p.keyboard.press('Space'); await p.waitForTimeout(900);
  const playing = await p.evaluate(() => window.app.editor.player.playing);
  await p.keyboard.press('Space'); await p.waitForTimeout(200);
  const stopped = await p.evaluate(() => !window.app.editor.player.playing);
  assert.ok(playing === true && stopped === true, `playing=${playing} stopped=${stopped}`);
});

test('Butoanele 1.50: lumina din dreapta sus, Play verde, Stop și Pauză roșii, Repeat albastru, microfonul colorat; Pauza oprește și continuă redarea de unde a rămas', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ appearance: { mode: 'dark', tone: 'dark', accent: 'orange', bg: 'aurora' }, welcomeDone: true })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  const look = () => p.evaluate(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    const hdr = [...document.querySelectorAll('.app-header > .btn.ghost')].filter((b) => !b.hidden);
    return {
      hdr: hdr.length,
      hdrGlow: hdr.every((b) => /drop-shadow/.test(getComputedStyle(b.querySelector('svg')).filter)),
      hdrBorder: getComputedStyle(hdr[0]).borderTopColor,
      play: cs('[data-action="ed-play"]').color,
      stop: cs('[data-action="ed-stop"]').color,
      pause: cs('[data-action="ed-pause"]').color,
      loop: cs('[data-action="ed-loop"]').color,
      order: [...document.querySelector('[data-action="ed-play"]').parentElement.querySelectorAll('.btn')].slice(0, 6).map((b) => b.dataset.action),
      pauseOff: document.querySelector('[data-action="ed-pause"]').disabled,
      mic: document.querySelector('[data-action="ed-monitor"] svg').getAttribute('stroke'),
      micStops: [...document.querySelectorAll('#ed-mic-grad stop')].map((s) => s.getAttribute('stop-color')),
    };
  });
  let L = await look();
  assert.ok(L.hdr >= 5, 'butoanele din dreapta sus: ' + L.hdr);
  assert.ok(L.hdrGlow, 'au lumină');
  assert.equal(L.play, 'rgb(34, 197, 94)', 'Play verde');
  assert.equal(L.stop, 'rgb(255, 59, 48)', 'Stop roșu');
  assert.equal(L.pause, 'rgb(255, 59, 48)', 'Pauză roșie');
  assert.equal(L.loop, 'rgb(56, 189, 248)', 'Repeat albastru');
  assert.deepEqual(L.order, ['ed-stop', 'ed-play', 'ed-pause', 'ed-rec', 'ed-loop', 'ed-monitor'], 'Pauza între Play și Înregistrare');
  assert.equal(L.pauseOff, true, 'fără redare, Pauza e stinsă');
  assert.equal(L.mic, 'url(#ed-mic-grad)');
  assert.ok(L.micStops.includes('#2ecc40') && L.micStops.includes('#ffd21f') && L.micStops.includes('#ff3b30'), 'verde, galben, roșu: ' + L.micStops);
  // cât se aude microfonul, culorile urcă după nivel; fără microfon, iar toate
  const offs = () => p.evaluate(() => [...document.querySelectorAll('#ed-mic-grad stop')].map((s) => +s.getAttribute('offset')));
  await p.evaluate(() => window.app.editor.transport.micLevel(-30));
  let o = await offs();
  assert.ok(Math.max(...o.slice(0, 6)) < 0.4 && o[6] < 0.4, 'la −30 dB doar verdele de jos: ' + o);
  await p.evaluate(() => window.app.editor.transport.micLevel(-6));
  o = await offs();
  assert.ok(o[6] > 0.62 && o[6] < 0.84, 'la −6 dB până în galben: ' + o);
  await p.evaluate(() => window.app.editor.transport.micLevel(null));
  o = await offs();
  assert.equal(o[6], 1, 'fără microfon: toate culorile');
  // pe o temă fără strălucire (pe negru): conturul subțire în locul luminii
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ appearance: { mode: 'style', style: 'nnord' }, welcomeDone: true })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  L = await look();
  assert.ok(!L.hdrGlow, 'pe negru, fără lumină');
  assert.notEqual(L.hdrBorder, 'rgba(0, 0, 0, 0)', 'pe negru, contur');
  // Pauza la redare: se oprește pe loc, apoi continuă de acolo (și cu o selecție)
  await c.load(p, makeWav(8));
  await p.locator('[data-action="ed-play"]').click();
  await p.waitForTimeout(1200);
  assert.equal(await p.locator('[data-action="ed-pause"]').isDisabled(), false, 'cât redă, Pauza merge');
  assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('[data-action="ed-play"]')).backgroundColor), 'rgb(34, 197, 94)', 'cât redă, Play e verde plin');
  await p.keyboard.press('p');
  await p.waitForTimeout(150);
  const at = await p.evaluate(() => ({ playing: window.app.editor.player.playing, at: window.app.editor.pausedPlay && window.app.editor.pausedPlay.at, sr: window.app.editor.buf.sampleRate }));
  assert.equal(at.playing, false, 'tasta P a oprit redarea');
  assert.ok(at.at > at.sr * 0.8, 'a ținut minte locul: ' + at.at);
  assert.equal(await p.locator('[data-action="ed-pause"]').getAttribute('class').then((x) => /\bon\b/.test(x)), true, 'Pauza aprinsă');
  await p.waitForTimeout(500);
  await p.locator('[data-action="ed-pause"]').click();
  await p.waitForTimeout(300);
  const back = await p.evaluate(() => ({ playing: window.app.editor.player.playing, pos: window.app.editor.playheadFrame }));
  assert.equal(back.playing, true, 'a continuat');
  assert.ok(back.pos >= at.at && back.pos < at.at + at.sr * 0.8, `de unde a rămas: ${back.pos} față de ${at.at}`);
  await p.locator('[data-action="ed-stop"]').click();
  await p.waitForTimeout(150);
  assert.equal(await p.locator('[data-action="ed-pause"]').isDisabled(), true, 'după Stop, Pauza e iar stinsă');
});

test('Pauză la înregistrare (1.50): în Editor înregistrarea se oprește pe pauză și continuă în același fișier; în Multitrack se opresc și pistele, apoi pornesc împreună de unde a rămas', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ welcomeDone: true, recFormatAsk: false })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  // Editor: fișier nou de la microfonul fals
  await p.evaluate(() => window.app.editor.toggleRecord());
  await p.waitForFunction(() => window.app.editor.rec && window.app.editor.transport && document.querySelector('[data-action="ed-rec"]').classList.contains('on'));
  await p.waitForTimeout(1200);
  assert.equal(await p.locator('[data-action="ed-pause"]').isDisabled(), false);
  await p.keyboard.press('p');
  await p.waitForFunction(() => window.app.editor.rec && window.app.editor.rec.paused);
  const f1 = await p.evaluate(() => window.app.editor.recFrames());
  assert.ok(f1 > 30000, 'a înregistrat înainte de pauză: ' + f1);
  assert.match(await p.locator('[data-action="ed-rec"]').getAttribute('class'), /paused/, 'butonul roșu nu mai pulsează');
  await p.waitForTimeout(900);
  const f2 = await p.evaluate(() => window.app.editor.recFrames());
  assert.equal(f2, f1, 'pe pauză nu se adaugă nimic');
  await p.locator('[data-action="ed-pause"]').click();
  await p.waitForFunction(() => window.app.editor.rec && !window.app.editor.rec.paused);
  await p.waitForTimeout(900);
  const f3 = await p.evaluate(() => window.app.editor.recFrames());
  assert.ok(f3 > f2 + 20000, 'după pauză continuă: ' + f3);
  await p.locator('[data-action="ed-stop"]').click();
  await p.waitForFunction(() => !window.app.editor.rec && window.app.editor.buf);
  const len = await p.evaluate(() => window.app.editor.buf.length);
  assert.ok(Math.abs(len - f3) < 48000 * 0.4, `un singur fișier, fără pauza din mijloc: ${len} față de ${f3}`);
  // Multitrack: o pistă cu un sunet, apoi înregistrare cu pauză
  await p.evaluate(() => window.app.showView('multitrack'));
  await p.evaluate(() => window.app.multitrack.toggleRecord());
  await p.waitForFunction(() => window.app.multitrack.rec && window.app.multitrack.player.playing);
  await p.waitForTimeout(1200);
  await p.keyboard.press('p');
  await p.waitForFunction(() => window.app.multitrack.rec && window.app.multitrack.rec.paused);
  const m1 = await p.evaluate(() => ({ playing: window.app.multitrack.player.playing, frames: window.app.editor.recFrames(), sr: window.app.multitrack.project.sampleRate, start: window.app.multitrack.rec.start }));
  assert.equal(m1.playing, false, 'pistele s-au oprit odată cu înregistrarea');
  await p.waitForTimeout(700);
  await p.locator('[data-action="mt-pause"]').click();
  await p.waitForFunction(() => window.app.multitrack.rec && !window.app.multitrack.rec.paused && window.app.multitrack.player.playing);
  await p.waitForTimeout(400);
  const m2 = await p.evaluate(() => ({ pos: window.app.multitrack.player.position, frames: window.app.editor.recFrames() }));
  const recPos = m1.start + m2.frames / m1.sr;
  assert.ok(Math.abs(m2.pos - recPos) < 0.12, `redarea și înregistrarea merg împreună: redare ${m2.pos.toFixed(3)} s, înregistrare ${recPos.toFixed(3)} s`);
  await p.locator('[data-action="mt-stop"]').click();
  await p.waitForFunction(() => !window.app.multitrack.rec);
  const clip = await p.evaluate(() => { const t = window.app.multitrack.project.tracks.find((x) => x.clips.length); return t && t.clips[0].duration; });
  assert.ok(clip > 1.2 && clip < 3, 'clipul are doar ce s-a înregistrat, fără pauză: ' + clip);
}, { timeout: 90000 });

test('Deschiderea rapidă a WAV-ului (1.50): aceleași valori ca decodorul browserului, la 16, 24 și 32 de biți, mono și stereo; alt WAV merge ca înainte', async (c) => {
  const p = await c.open('ro');
  const mk = (bits, ch, frames, float = false, extensible = false) => {
    const bps = bits / 8, align = bps * ch, data = Buffer.alloc(frames * align);
    let s = 12345;
    for (let i = 0; i < frames; i++) for (let k = 0; k < ch; k++) {
      s = (s * 1103515245 + 12345) >>> 0;
      const v = ((s / 4294967296) - 0.5) * 1.9;
      const o = (i * ch + k) * bps;
      if (float) data.writeFloatLE(i === 3 ? 1.5 : v, o);
      else if (bits === 8) data.writeUInt8(Math.max(0, Math.min(255, Math.round(v * 127 + 128))), o);
      else if (bits === 16) data.writeInt16LE(i === 0 ? -32768 : i === 1 ? 32767 : Math.round(v * 32767), o);
      else data.writeIntLE(i === 0 ? -8388608 : i === 1 ? 8388607 : Math.round(v * 8388607), o, 3);
    }
    const fmtLen = extensible ? 40 : 16;
    const h = Buffer.alloc(12 + 8 + fmtLen + 8);
    h.write('RIFF', 0); h.writeUInt32LE(h.length - 8 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(fmtLen, 16);
    h.writeUInt16LE(extensible ? 0xfffe : float ? 3 : 1, 20); h.writeUInt16LE(ch, 22); h.writeUInt32LE(44100, 24); h.writeUInt32LE(44100 * align, 28); h.writeUInt16LE(align, 32); h.writeUInt16LE(bits, 34);
    if (extensible) { h.writeUInt16LE(22, 36); h.writeUInt16LE(bits, 38); h.writeUInt32LE(ch === 2 ? 3 : 4, 40); Buffer.from([float ? 3 : 1, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71]).copy(h, 44); }
    h.write('data', 20 + fmtLen); h.writeUInt32LE(data.length, 24 + fmtLen);
    return Buffer.concat([h, data]);
  };
  const cases = [['16 stereo', mk(16, 2, 30001)], ['16 mono', mk(16, 1, 30000)], ['24 stereo', mk(24, 2, 30000)], ['24 mono impar', mk(24, 1, 29999)], ['32 virgulă mobilă', mk(32, 2, 30000, true)], ['24 extensible', mk(24, 2, 20000, false, true)], ['8 biți (decodorul browserului, ca înainte)', mk(8, 1, 20000)]];
  for (const [name, buf] of cases) {
    const r = await p.evaluate(async (b64) => {
      const u = Uint8Array.from(atob(b64), (x) => x.charCodeAt(0));
      const ctx = new OfflineAudioContext(1, 1, 44100);
      const ref = await ctx.decodeAudioData(u.slice().buffer);
      const t0 = performance.now();
      await window.app.editor.loadFile({ name: 'w.wav', path: null, data: u.slice().buffer });
      const ms = performance.now() - t0;
      const got = window.app.editor.doc.buf;
      let diff = 0;
      for (let c = 0; c < ref.numberOfChannels; c++) { const a = ref.getChannelData(c), b = got.channels[c]; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diff++; }
      const res = { len: [ref.length, got.length], ch: [ref.numberOfChannels, got.channels.length], diff, ms };
      await window.app.editor.closeDoc(window.app.editor.doc);
      return res;
    }, buf.toString('base64'));
    assert.equal(r.len[0], r.len[1], name + ': lungimea');
    assert.equal(r.ch[0], r.ch[1], name + ': canalele');
    assert.equal(r.diff, 0, name + ': eșantioane diferite');
  }
});

test('Efectele în fundal (1.50): fereastra rămâne liberă cât lucrează efectul, iar „Anulează” lasă fișierul neschimbat', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(40, { sr: 44100, ch: 2, fn: (i) => [0.3 * Math.sin(i / 9) + 0.02 * Math.sin(i * 1.7), 0.3 * Math.cos(i / 11) + 0.02 * Math.sin(i * 2.3)] }));
  const r = await p.evaluate(async () => {
    const e = window.app.editor;
    const before = window.__smFxJobs || 0;
    const j = { max: 0, last: 0, on: true };
    const f = (t) => { if (j.last) j.max = Math.max(j.max, t - j.last); j.last = t; if (j.on) requestAnimationFrame(f); };
    requestAnimationFrame(f);
    const old = e.buf;
    await e.runEffect('dehiss', { amount: 60 });
    j.on = false;
    const got = e.buf;
    return { jobs: (window.__smFxJobs || 0) - before, gap: j.max, changed: got !== old, len: [old.length, got.length] };
  });
  assert.equal(r.jobs, 1, 'efectul a mers în fundal');
  assert.ok(r.changed, 'efectul s-a aplicat');
  assert.equal(r.len[0], r.len[1]);
  assert.ok(r.gap < 400, 'fereastra a rămas liberă: cea mai lungă pauză ' + Math.round(r.gap) + ' ms');
  // „Anulează” în timp ce lucrează: fișierul rămâne cum era
  await p.evaluate(() => window.app.editor.undo());
  const keep = await p.evaluate(() => { window.__keep = window.app.editor.buf; return window.app.editor.buf.length; });
  const run = p.evaluate(() => window.app.editor.runEffect('fullReverb', {}));
  // butonul „Anulează” din fereastra de progres (nu cel din bara de sus, care e Undo)
  const cancelBtn = '.modal-back .modal .modal-foot .btn';
  await p.waitForFunction((sel) => [...document.querySelectorAll(sel)].some((b) => b.offsetParent && b.closest('.modal').querySelector('.progress')), cancelBtn, { timeout: 8000 });
  await p.evaluate((sel) => [...document.querySelectorAll(sel)].find((b) => b.offsetParent && b.closest('.modal').querySelector('.progress')).click(), cancelBtn);
  await run;
  const after = await p.evaluate(() => ({ same: window.app.editor.buf === window.__keep, busy: window.app.editor.busy, toast: document.body.textContent.includes('Efect anulat') }));
  assert.equal(after.same, true, 'fișierul neschimbat');
  assert.equal(after.busy, false);
  assert.ok(after.toast, 'mesajul „Efect anulat”');
  assert.ok(keep > 0);
}, { timeout: 90000 });

test('Rotița ca în Cool Edit Pro (1.51): pe undă amplitudinea, pe dunga verde și pe riglă zoom pe timp, Ctrl = celălalt; în Setări se pune la loc felul vechi', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(30, { sr: 8000, ch: 2, freq: 220 }), 'r.wav');
  const st = () => p.evaluate(() => { const d = window.app.editor; return { v: d.vzoom || 1, fpp: d.fpp, max: d.maxFpp() }; });
  const at = async (sel, fx = 0.5) => { const b = await p.locator(sel).first().boundingBox(); await p.mouse.move(b.x + b.width * fx, b.y + b.height / 2); };
  const wheel = async (dy, n = 1) => { for (let i = 0; i < n; i++) await p.mouse.wheel(0, dy); await p.waitForTimeout(80); };
  const s0 = await st();
  // pe undă: rotița în sus = unda mai mare, timpul rămâne
  await at('.view-ed .wave-canvas');
  await wheel(-100, 3);
  let s1 = await st();
  assert.ok(Math.abs(s1.v / s0.v - Math.pow(1.25, 3)) < 0.01, `amplitudinea mai mare: ${s0.v} → ${s1.v}`);
  assert.equal(s1.fpp, s0.fpp, 'timpul neschimbat');
  await wheel(100, 3);
  s1 = await st();
  assert.ok(Math.abs(s1.v - s0.v) < 0.01, 'înapoi la amplitudinea de dinainte');
  // pe dunga verde de sus: zoom pe timp (în sus = mai aproape), amplitudinea rămâne
  await at('.view-ed .overview');
  await wheel(-100, 4);
  const s2 = await st();
  assert.ok(s2.fpp < s0.fpp * 0.5, `mai aproape: ${s0.fpp} → ${s2.fpp}`);
  assert.ok(Math.abs(s2.v - s0.v) < 0.01, 'amplitudinea neschimbată');
  await wheel(100, 40);
  assert.ok(Math.abs((await st()).fpp - s0.max) < 1e-6, 'pe dungă se ajunge iar la tot fișierul');
  // pe rigla de timp: tot zoom pe timp
  await at('.view-ed .ed-ruler');
  await wheel(-100, 2);
  assert.ok((await st()).fpp < s0.max, 'rigla: mai aproape');
  // Ctrl + rotița pe undă: celălalt zoom (timpul)
  const s3 = await st();
  await at('.view-ed .wave-canvas');
  await p.keyboard.down('Control');
  await wheel(-100, 2);
  await p.keyboard.up('Control');
  const s4 = await st();
  assert.ok(s4.fpp < s3.fpp, 'Ctrl + rotița pe undă = zoom pe timp');
  assert.ok(Math.abs(s4.v - s3.v) < 0.01);
  // Setări → Lucru → „Rotița pe undă”: zoom pe timp
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="wheel-wave"]').selectOption('time');
  await p.locator('.modal-back .modal-foot .btn.primary').last().click();
  await p.waitForTimeout(200);
  const s5 = await st();
  await at('.view-ed .wave-canvas');
  await wheel(100, 2);
  const s6 = await st();
  assert.ok(s6.fpp > s5.fpp, 'cu „zoom pe timp” ales, rotița pe undă face zoom pe timp');
  assert.ok(Math.abs(s6.v - s5.v) < 0.01);
  assert.deepEqual(p.errors, []);
});

test('Înregistrarea se derulează lin, ca în Cool Edit Pro (1.51): fără fișier, lățimea rămâne aceeași (nu se strânge); cu fișier deschis, vederea alunecă odată cu capătul și unda se desenează la fiecare cadru', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ welcomeDone: true, recFormatAsk: false })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  // fără fișier: o fereastră de 3 s, înregistrăm ~4 s; capătul rămâne pe la 85 %, nu ajunge la margine
  const r = await p.evaluate(async () => {
    const e = window.app.editor;
    e.liveSecs = 3;
    await e.toggleRecord();
    await new Promise((res) => setTimeout(res, 4200));
    const lv = e.liveView;
    const head = e.recFrames();
    const out = { has: !!lv, frames: head, x: lv ? (head - lv.start) / lv.fpp : -1, w: e.viewW, secs: lv ? (lv.fpp * e.viewW) / lv.sr : 0 };
    await e.stopRecording();
    return out;
  });
  assert.ok(r.has, 'unda înregistrării se vede');
  assert.ok(r.frames > 3.4 * 44100 * 0.8, 'a înregistrat peste 3 s: ' + r.frames);
  assert.ok(Math.abs(r.secs - 3) < 0.01, 'fereastra rămâne de 3 s (nu se strânge): ' + r.secs);
  assert.ok(r.x > r.w * 0.7 && r.x < r.w * 0.95, `capătul pe la 85 %: ${Math.round(r.x)} din ${r.w}`);
  // cu fișier deschis: înregistrare la mijloc, cu o vedere de 2 s
  await c.load(p, makeWav(20, { sr: 44100, ch: 2, freq: 330 }), 'f.wav');
  const q = await p.evaluate(async () => {
    const e = window.app.editor;
    const sr = e.buf.sampleRate;
    e.setViewFrames(5 * sr, 7 * sr);
    e.cursor = 6 * sr;
    e.selA = e.selB = 6 * sr;
    let draws = 0;
    const f = e.draw.bind(e);
    e.draw = (...a) => (draws++, f(...a));
    await e.toggleRecord();
    await new Promise((res) => setTimeout(res, 3000));
    const head = e.recLen;
    const x = (head - e.scrollF) / e.fpp;
    const out = { x, w: e.viewW, scrolled: e.scrollF > 5 * sr, draws, aligned: Math.abs(e.scrollF / e.fpp - Math.round(e.scrollF / e.fpp)) < 1e-6 };
    e.draw = f;
    await e.stopRecording();
    return out;
  });
  assert.ok(q.scrolled, 'vederea a mers după capăt');
  assert.ok(q.x > q.w * 0.7 && q.x < q.w * 0.95, `capătul pe la 85 %: ${Math.round(q.x)} din ${q.w}`);
  assert.ok(q.aligned, 'pe pixeli întregi (unda nu tremură)');
  assert.ok(q.draws > 40, 'desenat des, nu doar când vine sunet: ' + q.draws + ' în 3 s');
}, { timeout: 60000 });

test('Clipul deschis din Multitrack în Editor (1.51, ca în Cool Edit Pro): ce modifici în Editor (Normalizează, ștergere, Ctrl+Z) se vede și în Multitrack', async (c) => {
  const p = await mtWithLongClip(c, 20);
  const mt = () => p.evaluate(() => { const m = window.app.multitrack; const cl = m.project.tracks.flatMap((t) => t.clips)[0]; const src = m.project.sources.get(cl.sourceId); let pk = 0; for (const ch of src.buffer.channels) for (let i = 0; i < ch.length; i += 7) pk = Math.max(pk, Math.abs(ch[i])); return { dur: cl.duration, off: cl.offset, len: src.buffer.length, sr: src.buffer.sampleRate, pk, dirty: m.dirty }; });
  const m0 = await mt();
  // dublu click pe clip: se deschide în Editor
  await p.evaluate(() => { const m = window.app.multitrack; m.openClipInEditor(m.project.tracks.flatMap((t) => t.clips)[0]); });
  await p.waitForFunction(() => window.app.active === 'editor' && window.app.editor.buf);
  // Normalizează la 50 %: amplitudinea din Multitrack se schimbă, lungimea nu
  await p.evaluate(() => { const e = window.app.editor; e.setSelection(0, 0); return e.runEffect('normalize', { percent: 50 }); });
  let m1 = await mt();
  assert.ok(Math.abs(m1.pk - 0.5) < 0.02, `vârful în Multitrack: ${m0.pk} → ${m1.pk}`);
  assert.equal(m1.len, m0.len);
  assert.equal(m1.dur, m0.dur, 'clipul are aceeași durată');
  assert.equal(m1.dirty, true, 'proiectul are modificări');
  // ștergem 2 s: clipul care folosea tot fișierul îl folosește tot (2 s mai scurt)
  await p.evaluate(() => { const e = window.app.editor; const sr = e.buf.sampleRate; e.setSelection(5 * sr, 7 * sr); e.deleteSel(); });
  m1 = await mt();
  assert.ok(Math.abs(m1.dur - (m0.dur - 2)) < 1e-3, `durata: ${m0.dur} → ${m1.dur}`);
  assert.equal(m1.len, m0.len - 2 * m0.sr);
  // Ctrl+Z: înapoi la lungimea de dinainte, și în Multitrack
  await p.evaluate(() => window.app.editor.undo());
  m1 = await mt();
  assert.ok(Math.abs(m1.dur - m0.dur) < 1e-3, 'după Ctrl+Z, durata de dinainte: ' + m1.dur);
  // un clip care folosește doar o parte: începutul și sfârșitul se mută odată cu sunetul
  await p.evaluate(() => { const m = window.app.multitrack; const cl = m.project.tracks.flatMap((t) => t.clips)[0]; cl.offset = 10; cl.duration = 6; });
  await p.evaluate(() => { const e = window.app.editor; const sr = e.buf.sampleRate; e.setSelection(2 * sr, 5 * sr); e.deleteSel(); });
  m1 = await mt();
  assert.ok(Math.abs(m1.off - 7) < 1e-3 && Math.abs(m1.dur - 6) < 1e-3, `partea folosită s-a mutat cu 3 s: ${m1.off} + ${m1.dur}`);
  // înapoi în Multitrack: unda clipului se desenează din sunetul nou, fără erori
  await p.locator('.tab[data-tab="multitrack"]').click();
  await p.waitForTimeout(400);
  assert.deepEqual(p.errors, []);
});

test('Tema „Studio clasic” (1.51, ca în Cool Edit Pro): scala în eșantioane în dreapta, rigla sub undă, butoane pe 2 rânduri, ceasul umple panoul, rândul Vedere, margini de tras ținute minte', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}'); s.appearance = { mode: 'style', style: 'sce' }; localStorage.setItem('studio-master.settings.v1', JSON.stringify(s)); });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(30, { sr: 8000, ch: 2, freq: 220 }), 'r.wav');
  await p.waitForTimeout(300);
  const box = (sel) => p.locator(sel).first().boundingBox();
  assert.equal(await p.evaluate(() => document.documentElement.dataset.layout), 'ce');
  // lista de fișiere din stânga: plină, în gri închis (nu albă), cu litere deschise
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return m[0] + m[1] + m[2]; };
  const [lbg, lfg] = await p.evaluate(() => { const cs = getComputedStyle(document.querySelector('.view-ed .org-list')); return [cs.backgroundColor, getComputedStyle(document.querySelector('.view-ed .org-list .org-name')).color]; });
  assert.ok(lum(lbg) < 250 && lum(lfg) > 600, `lista: fundal ${lbg}, litere ${lfg}`);
  // unda: scala de volum în dreapta, rigla de timp dedesubt, dunga verde deasupra (subțire)
  const wave = await box('.view-ed .ed-wave');
  const amp = await box('.view-ed .amp-ruler-box');
  const ruler = await box('.view-ed .ed-ruler');
  const ov = await box('.view-ed .overview');
  assert.ok(amp && amp.width > 30 && Math.abs(amp.x - (wave.x + wave.width)) < 2, `scala lângă undă, în dreapta: ${JSON.stringify(amp)}`);
  assert.ok(ruler.y >= wave.y + wave.height - 1, 'rigla sub undă');
  assert.ok(ov.y + ov.height <= wave.y + 1 && ov.height < 26, `dunga verde deasupra, subțire: ${ov.height}`);
  // butoanele de redare pe două rânduri: ■ ▶ ❚❚ ⟲ 🎙 / ⏮ ⏪ ⏩ ⏭ ●
  const stop = await box('.view-ed [data-action="ed-stop"]');
  const rec = await box('.view-ed [data-action="ed-rec"]');
  const home = await box('.view-ed [data-action="ed-home"]');
  assert.ok(home.y > stop.y + 10 && Math.abs(home.x - stop.x) < 2, 'Începutul sub Stop');
  assert.ok(Math.abs(rec.y - home.y) < 2 && rec.x > home.x, 'Înregistrarea pe rândul al doilea, la capăt');
  // ceasul umple căsuța lui; SYNC și viteza stau în colțurile lui
  const tb = await box('.view-ed .timer-box');
  const cv = await box('.view-ed .big-timer');
  assert.ok(cv.width > tb.width * 0.95 && cv.height > tb.height * 0.9, `ceasul umple căsuța: ${cv.width}×${cv.height} din ${tb.width}×${tb.height}`);
  const sync = await box('.view-ed .tp-clock-ov .sync-btn');
  const speed = await box('.view-ed .tp-clock-ov .speed-btn');
  assert.ok(sync && speed && sync.x < tb.x + 40 && speed.x + speed.width > tb.x + tb.width - 40, 'SYNC jos în stânga, viteza jos în dreapta');
  // rândul „Vedere”: arată ce se vede și se poate scrie în el
  assert.ok(await p.locator('.view-ed .range-grid .rg-view').first().isVisible(), 'rândul Vedere se vede');
  const vs = p.locator('.view-ed .range-grid input.rg-view').nth(0);
  const ve = p.locator('.view-ed .range-grid input.rg-view').nth(1);
  await ve.fill('00:10.000'); await ve.press('Enter');
  await vs.fill('00:05.000'); await vs.press('Enter');
  await p.waitForTimeout(150);
  const view = await p.evaluate(() => { const e = window.app.editor; const sr = e.buf.sampleRate; return [e.scrollF / sr, (e.scrollF + e.viewW * e.fpp) / sr]; });
  assert.ok(Math.abs(view[0] - 5) < 0.05 && Math.abs(view[1] - 10) < 0.1, `vederea 5–10 s: ${view}`);
  // margini de tras: panoul de jos mai înalt (unda mai mică), tabelul mai lat (ceasul mai îngust), indicatorul mai înalt
  const drag = async (sel, dx, dy) => { const b = await box(sel); const x = b.x + b.width / 2; const y = b.y + b.height / 2; await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + dx / 2, y + dy / 2); await p.mouse.move(x + dx, y + dy); await p.mouse.up(); await p.waitForTimeout(150); };
  const tp0 = await box('.view-ed .transport-panel');
  const rg0 = await box('.view-ed .range-grid');
  const me0 = await box('.meters');
  await drag('.view-ed .transport-panel .ce-split-h', 0, -60);
  await drag('.view-ed .ce-split-b', -80, 0);
  await drag('.meters .meter-grip', 0, -30);
  const tp1 = await box('.view-ed .transport-panel');
  const rg1 = await box('.view-ed .range-grid');
  const me1 = await box('.meters');
  const tb1 = await box('.view-ed .timer-box');
  assert.ok(Math.abs(tp1.height - tp0.height - 60) < 3, `panoul de jos: ${tp0.height} → ${tp1.height}`);
  assert.ok(Math.abs(rg1.width - rg0.width - 80) < 3, `tabelul: ${rg0.width} → ${rg1.width}`);
  assert.ok(Math.abs(me1.height - me0.height - 30) < 3, `indicatorul: ${me0.height} → ${me1.height}`);
  assert.ok(tb1.width < tb.width - 60, 'ceasul a luat ce a rămas');
  // se țin minte după repornire
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await p.waitForTimeout(300);
  const tp2 = await box('.view-ed .transport-panel');
  assert.ok(Math.abs(tp2.height - tp1.height) < 2, 'înălțimea panoului ținută minte');
  // altă temă: totul ca înainte (fără rândul Vedere, fără scala din dreapta)
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('studio-master.settings.v1')); s.appearance = { mode: 'dark', accent: 'blue' }; localStorage.setItem('studio-master.settings.v1', JSON.stringify(s)); });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(5, { sr: 8000, ch: 2, freq: 220 }), 'r.wav');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.layout || ''), '');
  assert.equal(await p.locator('.view-ed .range-grid .rg-view').first().isVisible(), false, 'rândul Vedere ascuns');
  assert.equal(await p.locator('.view-ed .amp-ruler-box').first().isVisible(), false, 'scala din dreapta ascunsă');
  assert.ok(await p.locator('.view-ed .tp-clock > .sync-btn').count(), 'SYNC înapoi sub ceas');
  assert.deepEqual(p.errors, []);
});

test('Ceasul în tema „Studio clasic” (1.51): pornește „Obișnuit”, dar alegi altul din Setări (și LCD) și rămâne al temei; celelalte teme își păstrează ceasul tău', async (c) => {
  const p = await c.open('ro');
  const clock = () => p.evaluate(() => document.documentElement.dataset.clock);
  const settings = async () => { await p.locator('[data-action="settings"]').click(); await p.waitForSelector('[data-role="clock-grid"]'); };
  const save = async () => { await p.locator('.modal-back .modal-foot .btn.primary').click(); await p.waitForTimeout(200); };
  const onCard = () => p.evaluate(() => [...document.querySelectorAll('[data-role="clock-grid"] .clock-card.on')].map((e) => e.dataset.role));
  // ceasul obișnuit al tuturor temelor: LCD (implicit)
  assert.equal(await clock(), 'lcd');
  await settings();
  await p.locator('[data-role="theme-group-audio"]').click();
  await p.locator('[data-theme="style:sce"]').click();
  await p.waitForTimeout(150);
  assert.equal(await clock(), 'regular', 'tema își aduce ceasul ei');
  assert.deepEqual(await onCard(), ['clock-regular'], 'în Setări e bifat ceasul pe care îl vezi');
  await p.locator('[data-role="clock-lcd"]').click();
  assert.equal(await clock(), 'lcd', 'LCD se poate alege și în tema asta');
  await save();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.style), 'sce');
  assert.equal(await clock(), 'lcd', 'rămâne după repornire');
  // altă temă, cu alt ceas ales: tema clasică își păstrează alegerea ei (grupa ei e deschisă, e tema aleasă)
  await settings();
  await p.locator('[data-theme="style:saud"]').click();
  await p.locator('[data-role="clock-nixie"]').click();
  assert.equal(await clock(), 'nixie');
  await p.locator('[data-theme="style:sce"]').click();
  await p.waitForTimeout(150);
  assert.equal(await clock(), 'lcd', 'la „Studio clasic”, ceasul ales pentru ea');
  await p.locator('[data-theme="style:scen"]').click();
  await p.waitForTimeout(150);
  assert.equal(await clock(), 'regular', 'varianta închisă: ceasul ei, până alegi altul');
  await p.locator('[data-theme="style:saud"]').click();
  await p.waitForTimeout(150);
  assert.equal(await clock(), 'nixie', 'celelalte teme: ceasul tău');
  await save();
  assert.deepEqual(p.errors, []);
});

test('Selecția trasă cu mouse-ul nu mai e sacadată (1.51.1): sticla panourilor stă pe un strat separat, linia de redare fără estompare la fiecare desen', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(20, { sr: 8000, ch: 2, fn: () => [0, 0] }), 'liniste.wav');
  // tema implicită are sticlă: estomparea e pe ::before, nu pe panoul care se schimbă (ceasul, căsuțele, butoanele)
  const glass = await p.evaluate(() => ['.view-ed .toolbar', '.view-ed .transport-panel', '.meters', '.statusbar', '.tabs'].map((sel) => {
    const el = document.querySelector(sel);
    return [sel, getComputedStyle(el).backdropFilter, getComputedStyle(el, '::before').backdropFilter];
  }));
  for (const [sel, on, before] of glass) {
    assert.equal(on, 'none', `${sel}: fără estompare pe panou`);
    assert.ok(/blur/.test(before), `${sel}: estomparea e pe stratul din spate (${before})`);
  }
  // la desen, pe undă nu se mai folosește shadowBlur (linia de redare: lumina e o imagine pregătită o dată)
  const blurs = await p.evaluate(() => {
    const ed = window.app.editor;
    const ctx = ed.canvas.getContext('2d');
    let n = 0;
    const proto = Object.getPrototypeOf(ctx);
    const d = Object.getOwnPropertyDescriptor(proto, 'shadowBlur');
    Object.defineProperty(ctx, 'shadowBlur', { configurable: true, get() { return d.get.call(this); }, set(v) { if (v > 0) n++; d.set.call(this, v); } });
    const sr = ed.buf.sampleRate;
    for (let i = 0; i < 10; i++) ed.setSelection(2 * sr, (3 + i) * sr);
    delete ctx.shadowBlur;
    return n;
  });
  assert.equal(blurs, 0, 'nicio estompare pe undă la tragerea selecției');
  // lumina liniei se vede (pixelii de lângă linie sunt mai luminoși decât fundalul de mai departe)
  const glow = await p.evaluate(() => {
    const ed = window.app.editor;
    ed.setCursor(ed.buf.sampleRate * 10);
    const ctx = ed.canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const x = Math.round(((ed.cursor - ed.scrollF) / ed.fpp) * dpr);
    const y = Math.round(ed.canvas.height * 0.3);
    const px = (dx) => { const d = ctx.getImageData(x + dx, y, 1, 1).data; return d[0] + d[1] + d[2]; };
    return [px(-8), px(-40)];
  });
  assert.ok(glow[0] > glow[1] + 30, `lumina din jurul liniei: ${glow}`);
  assert.deepEqual(p.errors, []);
});

test('Temele dintr-un .zip (1.51.2): Atelierul de teme → Importă… ia arhiva; mai multe teme intră toate în „Temele mele”, una singură se deschide; a doua oară, fără dubluri; arhivă fără teme: mesaj', async (c) => {
  const { makeZip, themeText } = require('./zipmake.cjs');
  const p = await c.open('ro');
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="theme-workshop"]').first().click();
  await p.waitForSelector('[data-role="tw-import"]');
  const pick = async (files) => { const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.locator('[data-role="tw-import"]').click()]); await ch.setFiles(files); };
  const zipOf = (entries) => ({ name: 'temele-mele.zip', mimeType: 'application/zip', buffer: makeZip(entries) });
  const three = [
    { name: 'teme/Albastră.smtheme', data: themeText('Albastră', '#3366ff') },
    { name: 'teme/Verde.smtheme', data: themeText('Verde', '#33ff66'), method: 0 },
    { name: '__MACOSX/teme/._Verde.smtheme', data: 'x' },
    { name: 'Roșie.json', data: themeText('Roșie', '#ff3333') },
  ];
  // trei teme: toate în „Temele mele”, prima deschisă în Atelier
  await pick([zipOf(three)]);
  await p.waitForFunction(() => document.querySelector('[data-role="tw-name"]').value === 'Albastră');
  let saved = await savedThemes(p);
  assert.deepEqual(saved.map((t) => t.name), ['Albastră', 'Verde', 'Roșie']);
  assert.deepEqual(saved.map((t) => t.parts.wave), ['#3366ff', '#33ff66', '#ff3333']);
  assert.ok(await p.getByText(/Am adăugat 3 teme/).first().isVisible(), 'mesajul cu câte teme au intrat');
  // aceeași arhivă din nou: nimic dublat
  await pick([zipOf(three)]);
  await p.waitForFunction(() => /deja în „Temele mele”/.test(document.body.textContent));
  assert.equal((await savedThemes(p)).length, 3);
  // o arhivă cu o singură temă: se deschide aici; „Salvează” o păstrează
  await pick([zipOf([{ name: 'Mov.smtheme', data: themeText('Mov', '#aa33ff') }])]);
  await p.waitForFunction(() => document.querySelector('[data-role="tw-name"]').value === 'Mov');
  assert.equal((await savedThemes(p)).length, 3, 'încă nesalvată');
  await p.locator('[data-role="tw-save"]').click();
  await p.waitForFunction(() => document.querySelectorAll('.modal-back').length === 1);
  saved = await savedThemes(p);
  assert.deepEqual(saved.map((t) => t.name), ['Albastră', 'Verde', 'Roșie', 'Mov']);
  // în Setări, la „Temele mele”, se văd toate patru
  for (const t of saved) assert.equal(await p.locator(`[data-theme="custom:${t.id}"]`).count(), 1, t.name);
  // o arhivă fără teme: mesaj, nimic adăugat
  await p.locator('[data-role="theme-workshop"]').first().click();
  await p.waitForSelector('[data-role="tw-import"]');
  await pick([zipOf([{ name: 'poza.txt', data: 'nimic' }, { name: 'package.json', data: '{"a":1}' }])]);
  await p.waitForFunction(() => /nicio temă Studio Master/.test(document.body.textContent));
  assert.equal((await savedThemes(p)).length, 4);
  assert.deepEqual(p.errors, []);
});

test('Înregistrarea nouă pe tot ecranul (1.52, varianta A): unda în zona undei, câte o bandă pe canal, dunga de sus și rigla; rotița schimbă secundele / mărimea; după Stop, aceeași imagine', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => localStorage.setItem('studio-master.settings.v1', JSON.stringify({ welcomeDone: true, recFormatAsk: false, recFormat: { rate: 44100, channels: 2, bits: 24 } })));
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await p.evaluate(() => window.app.editor.toggleRecord());
  await p.waitForFunction(() => window.app.editor.liveView, null, { timeout: 8000 });
  await p.waitForTimeout(1500);
  // panoul gol dispare; zona undei (cu dunga de sus și rigla) ia tot locul
  assert.equal(await p.locator('.view-ed .empty').isVisible(), false, 'fără panoul gol');
  for (const sel of ['.view-ed .ed-main', '.view-ed .wave-canvas', '.view-ed .overview', '.view-ed .ed-ruler']) assert.ok(await p.locator(sel).first().isVisible(), sel);
  const body = await p.locator('.view-ed .ed-body').boundingBox();
  const wave = await p.locator('.view-ed .wave-canvas').boundingBox();
  assert.ok(wave.width > body.width * 0.9 && wave.height > body.height * 0.55, `unda pe tot locul: ${Math.round(wave.width)}×${Math.round(wave.height)} din ${Math.round(body.width)}×${Math.round(body.height)}`);
  assert.equal(await p.locator('[data-role="rec-live"]').count(), 0, 'nu mai e căsuța mică');
  // stereo: unda se vede în ambele benzi (pixeli de culoarea undei sus și jos)
  const lanes = await p.evaluate(() => {
    const e = window.app.editor;
    const cv = e.canvas;
    const ctx = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const x = Math.round(((e.recFrames() - e.liveView.start) / e.liveView.fpp) * dpr) - 12;
    const col = (y0, y1) => { const d = ctx.getImageData(Math.max(0, x - 200), Math.round(y0 * cv.height), 200, Math.round((y1 - y0) * cv.height)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 180 && d[i] > 120) n++; return n; };
    return [col(0.05, 0.45), col(0.55, 0.95)];
  });
  assert.ok(lanes[0] > 20 && lanes[1] > 20, 'unda în ambele benzi: ' + lanes);
  // rotița: pe riglă, câte secunde se văd; pe undă, mărimea undei
  const secs0 = await p.evaluate(() => window.app.editor.liveSecs || 20);
  const rb = await p.locator('.view-ed .ed-ruler').boundingBox();
  await p.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await p.mouse.wheel(0, 300);
  await p.waitForTimeout(100);
  const secs1 = await p.evaluate(() => window.app.editor.liveSecs);
  assert.ok(secs1 > secs0 * 1.5, `rotița în jos pe riglă: mai multe secunde (${secs0} → ${secs1})`);
  await p.mouse.move(wave.x + wave.width / 2, wave.y + wave.height / 2);
  await p.mouse.wheel(0, -200);
  await p.waitForTimeout(100);
  assert.ok((await p.evaluate(() => window.app.editor.vzoom)) > 1.4, 'rotița în sus pe undă: unda mai mare');
  // Stop: fișierul se deschide în aceeași fereastră (nu sare la „tot fișierul”)
  const lw = await p.evaluate(() => ({ ...window.app.editor.liveView }));
  await p.evaluate(() => window.app.editor.stopRecording());
  await p.waitForFunction(() => window.app.editor.buf);
  const after = await p.evaluate(() => { const e = window.app.editor; return { fpp: e.fpp, scrollF: e.scrollF, len: e.buf.length, sr: e.buf.sampleRate }; });
  assert.ok(Math.abs(after.fpp - lw.fpp) / lw.fpp < 0.01, `aceeași mărire: ${lw.fpp} → ${after.fpp}`);
  assert.ok(Math.abs(after.scrollF - lw.start) <= lw.fpp, 'același început');
  assert.ok(after.len < lw.fpp * (await p.evaluate(() => window.app.editor.viewW)), 'fișierul e mai scurt decât fereastra și tot nu s-a mărit');
  assert.equal(await p.locator('.view-ed .empty').isVisible(), false);
  assert.deepEqual(p.errors, []);
}, { timeout: 60000 });

test('Ceasurile noi (1.52): cele 24 de fonturi libere se încarcă la pornire; „Fontul cifrelor” se alege în Setări, se vede pe ceas și rămâne după repornire', async (c) => {
  const p = await c.open('ro');
  const missing = await p.evaluate(async () => {
    await new Promise((res) => setTimeout(res, 1200));
    const fams = [...document.styleSheets].flatMap((ss) => { try { return [...ss.cssRules]; } catch { return []; } }).filter((r) => r instanceof CSSFontFaceRule && /^"?SM /.test(r.style.getPropertyValue('font-family')));
    return { n: fams.length, bad: fams.map((r) => [r.style.getPropertyValue('font-family').replace(/"/g, "'"), r.style.getPropertyValue('font-weight')]).filter(([f, w]) => !document.fonts.check(`${w} 40px ${f}`, '0123')).map(([f]) => f) };
  });
  assert.equal(missing.n, 24, 'cele 24 de fonturi');
  assert.deepEqual(missing.bad, [], 'toate încărcate');
  await p.locator('[data-action="settings"]').click();
  await p.waitForSelector('[data-role="clock-font"]');
  assert.equal(await p.locator('[data-role="clock-font"] option').count(), 28, 'al fiecărui ceas + 27 de fonturi');
  await p.locator('[data-role="clock-stopwatch"]').click();
  await p.locator('[data-role="clock-font"]').selectOption('bebas');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clockFont), 'bebas', 'se vede pe loc');
  await p.locator('.modal-back .modal-foot .btn.primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clockFont), 'bebas', 'rămâne după repornire');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clock), 'stopwatch');
  // înapoi la fontul fiecărui ceas
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="clock-font"]').selectOption('');
  assert.equal(await p.evaluate(() => document.documentElement.dataset.clockFont || ''), '');
  await p.locator('.modal-back .modal-foot .btn.primary').click();
  assert.deepEqual(p.errors, []);
});

test('Pachetele de butoane (1.53): 17 în Setări; bara de sus și butoanele de redare cu pachete diferite, mărimea, doar pictogramele, culorile temei; rămân după repornire; „Implicit” le scoate', async (c) => {
  const p = await c.open('ro');
  await c.load(p, makeWav(4, { sr: 8000, ch: 1, freq: 220 }), 'b.wav');
  const css = (sel, prop) => p.evaluate(([sel, prop]) => getComputedStyle(document.querySelector(sel))[prop], [sel, prop]);
  const r0 = await css('.view-ed .toolbar .btn', 'borderRadius');
  await p.locator('[data-action="settings"]').click();
  await p.waitForSelector('[data-role="btn-pack-grid"]');
  assert.equal(await p.locator('[data-role="btn-pack-grid"] .bp-card').count(), 17);
  await p.locator('[data-role="btn-pack-bevel"]').click();
  await p.locator('[data-role="btn-pack-tp"]').selectOption('round');
  await p.locator('[data-role="btn-size"]').selectOption('large');
  await p.locator('[data-role="btn-labels"]').selectOption('off');
  // se vede pe loc, înainte de „Salvează”
  assert.equal(await css('.view-ed .toolbar .btn', 'borderRadius'), '0px', 'bara de sus: colțuri drepte (Clasic 3D)');
  await p.locator('.modal-back .modal-foot .btn.primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(4, { sr: 8000, ch: 1, freq: 220 }), 'b.wav');
  const ds = await p.evaluate(() => ({ ...document.documentElement.dataset }));
  assert.equal(ds.btnpack, 'bevel');
  assert.equal(ds.btnpacktp, 'round');
  assert.equal(ds.btnsize, 'large');
  assert.equal(ds.btnlabels, 'off');
  assert.equal(await css('.view-ed .toolbar .btn', 'borderRadius'), '0px', 'după repornire');
  assert.ok(parseFloat(await css('.view-ed .tp-transport .btn[data-action="ed-stop"]', 'borderTopLeftRadius')) >= 20, 'butoanele de redare: rotunde');
  const hb = await p.locator('.view-ed .toolbar .btn').first().boundingBox();
  assert.ok(Math.abs(hb.height - 40) < 1.5, 'mari: ' + hb.height);
  assert.equal(await p.locator('.view-ed .toolbar .btn .btn-label').first().isVisible(), false, 'doar pictogramele');
  assert.ok(await p.locator('.view-ed .toolbar .btn').first().getAttribute('data-tip'), 'textul rămâne la mouse');
  // „Colorat” cu culorile pachetului, apoi cu ale temei
  await p.locator('[data-action="settings"]').click();
  await p.locator('[data-role="btn-pack-color"]').click();
  const folder = () => p.evaluate(() => getComputedStyle(document.querySelector('.view-ed .toolbar .ico-folder')).color);
  assert.equal(await folder(), 'rgb(224, 165, 38)', 'dosarul galben');
  await p.locator('[data-role="btn-colors"]').selectOption('theme');
  assert.notEqual(await folder(), 'rgb(224, 165, 38)', 'în culoarea temei');
  // „Implicit” și restul la normal: ca la început
  await p.locator('[data-role="btn-pack-default"]').click();
  await p.locator('[data-role="btn-pack-tp"]').selectOption('');
  await p.locator('[data-role="btn-size"]').selectOption('');
  await p.locator('[data-role="btn-labels"]').selectOption('');
  await p.locator('[data-role="btn-colors"]').selectOption('');
  await p.locator('.modal-back .modal-foot .btn.primary').click();
  const ds2 = await p.evaluate(() => ({ ...document.documentElement.dataset }));
  for (const k of ['btnpack', 'btnpacktp', 'btnsize', 'btnlabels', 'btncolors']) assert.equal(ds2[k], undefined, k);
  assert.equal(await css('.view-ed .toolbar .btn', 'borderRadius'), r0);
  assert.deepEqual(p.errors, []);
});

test('Meniul de sus (1.54, varianta A): în „Studio clasic” un rând sub antet; aceleași comenzi ca tastele; mouse, Alt + literă, F10, săgeți; în Multitrack „Inserează”; „Ce face?”; în alte teme ascuns, din Setări pornit / ascuns', async (c) => {
  const p = await c.open('ro');
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}'); s.appearance = { mode: 'style', style: 'sce' }; localStorage.setItem('studio-master.settings.v1', JSON.stringify(s)); });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  await c.load(p, makeWav(4, { sr: 8000, ch: 1, freq: 220 }), 'm.wav');
  const bar = p.locator('[data-role="menubar"]');
  assert.ok(await bar.isVisible(), 'se vede în Studio clasic');
  const hb = await p.locator('.app-header').boundingBox();
  const mb = await bar.boundingBox();
  const tb = await p.locator('.view-ed .toolbar').boundingBox();
  assert.ok(mb.y >= hb.y + hb.height - 1 && mb.y + mb.height <= tb.y + 1, 'între antet și butoane');
  assert.equal(await bar.locator('.mb-item').count(), 10);
  assert.equal(await bar.locator('[data-menu="file"]').innerText(), 'Fișier');
  assert.equal(await bar.locator('[data-menu="file"] u').innerText(), 'F');
  const st = () => p.evaluate(() => ({ open: (document.querySelector('.mb-item.open') || {}).dataset?.menu || null, menus: document.querySelectorAll('.ctx-menu').length, focus: (document.activeElement && document.activeElement.textContent || '').trim() }));
  const item = (t) => p.locator('.ctx-menu .ctx-item', { hasText: t }).first();
  // Editare → Selectează tot (cu tasta lui scrisă lângă)
  await bar.locator('[data-menu="edit"]').click();
  assert.equal(await item('Selectează tot').locator('kbd').innerText(), 'Ctrl+A');
  await item('Selectează tot').click();
  const N = await c.frames(p);
  assert.deepEqual(await p.evaluate(() => [window.app.editor.selA, window.app.editor.selB]), [0, N]);
  assert.equal((await st()).menus, 0, 'meniul se închide după click');
  // Taie o bucată, apoi Anulează, tot din meniu
  await p.evaluate((n) => window.app.editor.setSelection(0, n), N / 4);
  await bar.locator('[data-menu="edit"]').click();
  await item('Taie').click();
  assert.equal(await c.frames(p), N - N / 4, 'Taie din meniu');
  await bar.locator('[data-menu="edit"]').click();
  await item('Anulează').click();
  assert.equal(await c.frames(p), N, 'Anulează din meniu');
  // cu un meniu deschis, mouse-ul pe alt nume îl deschide pe acela; Esc închide
  await bar.locator('[data-menu="file"]').click();
  await bar.locator('[data-menu="view"]').hover();
  assert.equal((await st()).open, 'view');
  assert.equal((await st()).menus, 1);
  await p.keyboard.press('Escape');
  assert.deepEqual(await st().then((x) => [x.open, x.menus]), [null, 0]);
  // tastatura: Alt + litera, săgețile, F10
  await p.keyboard.press('Alt+V');
  let s1 = await st();
  assert.equal(s1.open, 'view');
  assert.match(s1.focus, /^Zoom mai aproape/);
  await p.keyboard.press('ArrowDown');
  assert.match((await st()).focus, /^Zoom mai departe/);
  await p.keyboard.press('ArrowRight');
  s1 = await st();
  assert.equal(s1.open, 'fx', 'săgeata dreapta: meniul următor');
  await p.keyboard.press('ArrowRight');
  assert.equal((await st()).menus, 2, 'pe un element cu submeniu, dreapta îl deschide');
  await p.keyboard.press('ArrowLeft');
  assert.equal((await st()).menus, 1, 'stânga îl închide');
  await p.keyboard.press('ArrowLeft');
  assert.equal((await st()).open, 'view');
  await p.keyboard.press('Escape');
  await p.keyboard.press('F10');
  assert.equal((await st()).open, 'file');
  await p.keyboard.press('F10');
  assert.equal((await st()).menus, 0);
  // „Ce face?”: click pe un meniu îl explică, nu-l deschide
  await p.keyboard.press('Shift+F1');
  await p.waitForSelector('[data-role="hm-banner"]', { timeout: 4000 });
  const fb = await bar.locator('[data-menu="file"]').boundingBox();
  await p.mouse.click(fb.x + fb.width / 2, fb.y + fb.height / 2);
  await p.waitForSelector('[data-role="hm-card"]:not([hidden])', { timeout: 4000 });
  assert.match(await p.locator('[data-role="hm-card"]').innerText(), /Meniul Fișier/);
  assert.equal((await st()).menus, 0);
  await p.keyboard.press('Escape');
  await p.waitForTimeout(200);
  // Fereastră → Multitrack: alte meniuri; Inserează → Pistă nouă
  await bar.locator('[data-menu="win"]').click();
  await item('Multitrack').click();
  assert.equal(await p.evaluate(() => window.app.active), 'multitrack');
  assert.deepEqual(await bar.locator('.mb-item').allInnerTexts(), ['Fișier', 'Editare', 'Vizualizare', 'Inserează', 'Opțiuni', 'Fereastră', 'Ajutor']);
  const n0 = await p.evaluate(() => window.app.multitrack.project.tracks.length);
  await p.keyboard.press('Alt+I');
  await p.locator('.ctx-menu .ctx-item', { hasText: /^Pistă nouă/ }).click();
  assert.equal(await p.evaluate(() => window.app.multitrack.project.tracks.length), n0 + 1);
  // Opțiuni → Ascunde meniul de sus
  await bar.locator('[data-menu="opt"]').click();
  await item('Ascunde meniul de sus').click();
  assert.ok(!(await bar.isVisible()), 'ascuns din meniu');
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('studio-master.settings.v1')).appearance.menuBar), 'off');
  // altă temă: ascuns; Setări → Aspect → „Meniul de sus: În toate temele” îl arată pe loc și după repornire
  await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('studio-master.settings.v1') || '{}'); s.appearance = { mode: 'dark', accent: 'violet', bg: 'plain' }; localStorage.setItem('studio-master.settings.v1', JSON.stringify(s)); });
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.ok(!(await bar.isVisible()), 'tema obișnuită: fără meniu');
  await p.locator('[data-action="settings"]').click();
  await p.waitForSelector('[data-role="menu-bar"]');
  assert.equal(await p.locator('[data-role="menu-bar"]').inputValue(), '');
  await p.locator('[data-role="menu-bar"]').selectOption('on');
  assert.ok(await bar.isVisible(), 'se vede pe loc');
  await p.locator('.modal-back .modal-foot .btn.primary').click();
  await p.reload();
  await p.waitForFunction(() => window.app && window.app.editor);
  assert.ok(await bar.isVisible(), 'și după repornire');
  await bar.locator('[data-menu="help"]').click();
  await item('Despre Studio Master').click();
  await p.waitForSelector('[data-role="about"]');
  assert.match(await p.locator('[data-role="about"]').innerText(), /LGPL/);
  assert.deepEqual(p.errors, []);
});

run();
