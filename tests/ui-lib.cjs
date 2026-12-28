// Unelte comune pentru testele din browser (Chromium prin Playwright): server static pentru renderer/, pagină nouă,
// colectare de erori din consolă, fișiere WAV făcute pe loc (nimic din fișierele proprietarului).
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function loadPlaywright() {
  const tries = ['playwright-core', 'playwright', '/opt/npm-tools/node_modules/playwright-core', ...(process.env.PLAYWRIGHT_PATH ? [process.env.PLAYWRIGHT_PATH] : [])];
  for (const t of tries) { try { return require(t); } catch { /* următorul */ } }
  return null;
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };
const root = path.join(__dirname, '..', 'renderer');

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((q, r) => {
      const u = decodeURIComponent(q.url.split('?')[0]);
      const f = path.join(root, u === '/' ? 'index.html' : u);
      if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(r);
    }).listen(0, '127.0.0.1', () => resolve({ srv, url: `http://127.0.0.1:${srv.address().port}/` }));
  });
}

/** WAV pe 16 biți, stereo, cu un sinus (sau, cu `fn(i, sr) → [l, r]`, orice altceva). */
function makeWav(sec, { sr = 44100, freq = 440, amp = 0.25, ch = 2, fn = null } = {}) {
  const n = Math.round(sec * sr), b = Buffer.alloc(44 + n * ch * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * ch * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(ch, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * ch * 2, 28); b.writeUInt16LE(ch * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * ch * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = fn ? fn(i, sr) : [amp * Math.sin((2 * Math.PI * freq * i) / sr), amp * Math.sin((2 * Math.PI * freq * i) / sr)];
    for (let c = 0; c < ch; c++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v[Math.min(c, v.length - 1)])) * 32767), 44 + (i * ch + c) * 2);
  }
  return b;
}

/** Citește un WAV (16/24/32 biți) din Buffer: {sr, ch, frames, chans[]}. */
function readWav(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF') throw new Error('nu e WAV');
  let p = 12, fmt = null;
  while (p + 8 <= buf.length) {
    const id = buf.toString('latin1', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { ch: buf.readUInt16LE(p + 10), sr: buf.readUInt32LE(p + 12), bits: buf.readUInt16LE(p + 22) };
    if (id === 'data') {
      const bps = fmt.bits / 8, frames = Math.floor(size / (bps * fmt.ch));
      const chans = Array.from({ length: fmt.ch }, () => new Float32Array(frames));
      let o = p + 8;
      for (let i = 0; i < frames; i++) for (let c = 0; c < fmt.ch; c++) {
        chans[c][i] = fmt.bits === 16 ? buf.readInt16LE(o) / 32768 : fmt.bits === 24 ? buf.readIntLE(o, 3) / 8388608 : buf.readFloatLE(o);
        o += bps;
      }
      return { ...fmt, frames, chans };
    }
    p += 8 + size + (size & 1);
  }
  throw new Error('WAV fără date');
}
const peakOf = (chans) => { let m = 0; for (const c of chans) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m; };

/** Un mic cadru de teste: test(nume, fn(ctx)) și run(). `ctx.open(lang)` deschide programul într-o pagină nouă. */
function harness(title) {
  const tests = [];
  const test = (name, fn, { timeout = 60000 } = {}) => tests.push({ name, fn, timeout });
  async function run() {
    const pw = loadPlaywright();
    if (!pw) { console.log('Playwright nu e instalat (npm i playwright-core, sau NODE_PATH=/opt/npm-tools/node_modules). Testele din browser n-au rulat.'); process.exit(2); }
    const only = process.argv.slice(2);
    const { srv, url } = await serve();
    // 1.50: un microfon fals (un ton) pentru testele cu înregistrare
    const browser = await pw.chromium.launch({ args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--disable-gpu', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
    let pass = 0, fail = 0;
    const t0 = Date.now();
    for (const t of tests) {
      if (only.length && !only.some((o) => t.name.includes(o))) continue;
      const pages = [];
      const ctx = {
        url,
        browser,
        /** Deschide programul; la sfârșitul testului se verifică că nu au apărut erori în consolă. */
        async open(lang = 'en', { w = 1400, h = 900 } = {}) {
          const c = await browser.newContext({ viewport: { width: w, height: h }, acceptDownloads: true });
          const page = await c.newPage();
          page.errors = [];
          page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
          page.on('pageerror', (e) => page.errors.push('pageerror: ' + e.message));
          pages.push({ page, c });
          await page.goto(`${url}?lang=${lang}`);
          await page.waitForFunction(() => window.app && window.app.editor, null, { timeout: 15000 });
          await page.waitForTimeout(400);
          return page;
        },
        async load(page, buf, name = 'ton.wav') {
          await page.evaluate(async ({ b64, name }) => {
            const u = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
            await window.app.editor.loadFile({ name, path: null, data: u.buffer });
          }, { b64: buf.toString('base64'), name });
          await page.waitForFunction(() => window.app.editor.doc.buf, null, { timeout: 10000 });
        },
        async peak(page) { return page.evaluate(() => { let m = 0; for (const c of window.app.editor.doc.buf.channels) for (let i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); return m; }); },
        async frames(page) { return page.evaluate(() => window.app.editor.doc.buf.length); },
      };
      let err = null;
      try {
        await Promise.race([t.fn(ctx), new Promise((_, rej) => setTimeout(() => rej(new Error('timp depășit (' + t.timeout / 1000 + ' s)')), t.timeout))]);
        for (const { page } of pages) if (page.errors.length) throw new Error('erori în consolă: ' + page.errors.slice(0, 3).join(' | ').slice(0, 300));
      } catch (e) { err = e; }
      for (const { c } of pages) await c.close().catch(() => {});
      if (err) { fail++; console.log(`  ✗ ${title} › ${t.name}\n      ${(process.env.UI_FULL_ERR ? String(err.stack || err) : String(err.message || err).split('\n')[0].slice(0, 400))}`); }
      else { pass++; console.log(`  ok ${t.name}`); }
    }
    await browser.close(); srv.close();
    console.log(`\n${pass} trec, ${fail} eșuate, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    process.exit(fail ? 1 : 0);
  }
  return { test, run };
}

module.exports = { harness, makeWav, readWav, peakOf, loadPlaywright };
