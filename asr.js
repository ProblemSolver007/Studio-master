// Recunoașterea vorbirii (1.34), în procesul principal: whisper.cpp (licența MIT) rulat ca program separat, cu modelul
// „large-v3-turbo” (licența MIT), descărcat o singură dată, doar când apasă omul butonul. După aceea totul merge fără
// internet; sunetul nu pleacă de pe calculator.
//  - asr:status  → ce e pregătit (programul, modelul, placa video)
//  - asr:download → descarcă modelul (cu progres, se poate opri), verifică amprenta SHA-256
//  - asr:wavOpen / asr:wavWrite / asr:wavClose → sunetul de recunoscut (16 kHz, mono, 16 biți), scris pe bucăți
//  - asr:run → rulează whisper.cpp (întâi pe placa video, dacă se poate) și întoarce cuvintele, cu timpii lor
//  - asr:cancel → oprește descărcarea sau recunoașterea

const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const MODEL = {
  id: 'large-v3-turbo-q5_0',
  name: 'Whisper large-v3-turbo (q5_0)',
  file: 'ggml-large-v3-turbo-q5_0.bin',
  url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin',
  size: 574041195,
  sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
};

// textul de pornire: îl face pe Whisper să scrie și ezitările („ăăă”) și repetările, nu doar textul „curat”
const PROMPTS = {
  ro: 'Ăăă, deci, ăă... cum să zic, îîî, da, da. Și și apoi, ăm, am zis că că...',
  en: 'Umm, so, uh... like, hmm, yeah, yeah. And and then, um, I said that that...',
};

/**
 * Cuvintele din JSON-ul lui whisper.cpp (`-ojf`). Fișierul se citește ca octeți (latin1), pentru că o literă ca „ț”
 * poate fi împărțită între două bucăți („tokens”); octeții bucăților unui cuvânt se lipesc și abia apoi se citesc
 * ca UTF-8. Un cuvânt nou începe la o bucată cu spațiu în față; semnele de punctuație rămân lipite de cuvânt.
 * Întoarce {words: [{w, t0, t1, p}], segments: [{t0, t1, text}]} (timpii în secunde).
 */
function wordsFromJson(raw) {
  const text = Buffer.isBuffer(raw) ? raw.toString('latin1') : String(raw);
  const j = JSON.parse(text);
  const words = [];
  const segments = [];
  const utf8 = (s) => Buffer.from(s, 'latin1').toString('utf8');
  for (const seg of j.transcription || []) {
    const s0 = (seg.offsets && seg.offsets.from) / 1000 || 0;
    const s1 = (seg.offsets && seg.offsets.to) / 1000 || s0;
    segments.push({ t0: s0, t1: s1, text: utf8(seg.text || '').trim() });
    let cur = null;
    const flush = () => {
      if (!cur) return;
      const w = Buffer.from(cur.bytes, 'latin1').toString('utf8').trim();
      if (w) words.push({ w, t0: cur.t0, t1: Math.max(cur.t0, cur.t1), p: cur.n ? cur.p / cur.n : 1 });
      cur = null;
    };
    for (const tk of seg.tokens || []) {
      const tt = tk.text || '';
      if (/^\[_[A-Z]+_?/.test(tt) || /^<\|.*\|>$/.test(tt)) continue; // [_BEG_], [_TT_123]: semne ale modelului
      const t0 = (tk.offsets && tk.offsets.from) / 1000;
      const t1 = (tk.offsets && tk.offsets.to) / 1000;
      if (tt.startsWith(' ') || !cur) {
        flush();
        cur = { bytes: '', t0, t1, p: 0, n: 0 };
      }
      cur.bytes += tt;
      cur.t1 = Math.max(cur.t1, t1);
      if (/[\p{L}\p{N}]/u.test(tt) || /[\x80-\xff]/.test(tt)) {
        cur.p += typeof tk.p === 'number' ? tk.p : 1;
        cur.n++;
      }
    }
    flush();
  }
  return { words, segments };
}

/** Progresul din ce scrie whisper.cpp: „progress = 45%” → 0,45; altfel null. */
function progressOf(line) {
  const m = /progress\s*=\s*(\d+)%/.exec(line);
  return m ? Math.min(1, Number(m[1]) / 100) : null;
}

/** Placa video găsită în ce scrie whisper.cpp (Vulkan), sau null. */
function gpuOf(text) {
  if (/no GPU found/.test(text)) return null;
  const m = /ggml_vulkan: \d+ = ([^|(\n]+?)\s*\(/.exec(text) || /using (Vulkan\d*) backend/.exec(text);
  return m ? m[1].trim() : null;
}

function setupAsr({ ipcMain, app, net, getWin, tm, dev }) {
  // build/whisper/linux sau build/whisper/win în dezvoltare; în pachet doar cele pentru sistemul lui, în resources/whisper
  const plat = process.platform === 'win32' ? 'win' : 'linux';
  const exe = process.platform === 'win32' ? '.exe' : '';
  const binDir = dev ? path.join(__dirname, 'build', 'whisper', plat) : path.join(process.resourcesPath, 'whisper');
  const bins = { gpu: path.join(binDir, `whisper-cli-vulkan${exe}`), cpu: path.join(binDir, `whisper-cli${exe}`) };
  const modelDir = () => path.join(app.getPath('userData'), 'modele');
  const modelPath = () => process.env.STUDIO_MASTER_ASR_MODEL || path.join(modelDir(), MODEL.file);
  const tmpDir = () => path.join(app.getPath('userData'), 'recunoastere');
  const send = (msg) => {
    const w = getWin();
    if (w && !w.isDestroyed()) w.webContents.send('asr:progress', msg);
  };
  let job = null; // {kind: 'download' | 'run', abort()}
  const wavs = new Map();
  let nextWav = 1;

  ipcMain.handle('asr:status', async () => {
    const mp = modelPath();
    let size = 0;
    try {
      size = (await fsp.stat(mp)).size;
    } catch {
      size = 0;
    }
    return {
      model: { ...MODEL, path: mp, ready: size > 0 && (size === MODEL.size || !!process.env.STUDIO_MASTER_ASR_MODEL || !!process.env.STUDIO_MASTER_ASR_SHA), size },
      cpu: fs.existsSync(bins.cpu),
      gpuBin: fs.existsSync(bins.gpu),
      threads: threads(),
      busy: job ? job.kind : null,
    };
  });

  const threads = () => Math.max(1, Math.min(12, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 2 || 1));

  ipcMain.handle('asr:download', async () => {
    if (job) throw new Error(tm('Se lucrează deja la recunoașterea vorbirii.'));
    const url = process.env.STUDIO_MASTER_ASR_URL || MODEL.url;
    const want = process.env.STUDIO_MASTER_ASR_SHA || MODEL.sha256;
    const final = path.join(modelDir(), MODEL.file);
    const part = `${final}.part`;
    await fsp.mkdir(modelDir(), { recursive: true });
    const ctrl = new AbortController();
    job = { kind: 'download', abort: () => ctrl.abort() };
    let fh = null;
    try {
      const res = await net.fetch(url, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(tm('Descărcarea nu a mers (răspunsul serverului: {0}).').replace('{0}', String(res.status)));
      const total = Number(res.headers.get('content-length')) || MODEL.size;
      fh = await fsp.open(part, 'w');
      const hash = crypto.createHash('sha256');
      const reader = res.body.getReader();
      let done = 0;
      let last = 0;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        const b = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        hash.update(b);
        await fh.write(b);
        done += b.length;
        const now = Date.now();
        if (now - last > 200) {
          last = now;
          send({ kind: 'download', done, total });
        }
      }
      await fh.close();
      fh = null;
      const got = hash.digest('hex');
      if (want !== 'skip' && got !== want) throw new Error(tm('Fișierul descărcat nu e cel bun (amprenta nu se potrivește). Încearcă din nou.'));
      await fsp.rename(part, final);
      send({ kind: 'download', done, total, finished: true });
      return { path: final, size: done };
    } catch (e) {
      if (fh) await fh.close().catch(() => {});
      await fsp.rm(part, { force: true }).catch(() => {});
      if (ctrl.signal.aborted) return null;
      throw e;
    } finally {
      job = null;
    }
  });

  ipcMain.handle('asr:wavOpen', async (_e, { sampleRate = 16000 } = {}) => {
    await fsp.mkdir(tmpDir(), { recursive: true });
    const p = path.join(tmpDir(), `sunet-${process.pid}-${nextWav}.wav`);
    const fh = await fsp.open(p, 'w');
    const h = Buffer.alloc(44);
    h.write('RIFF', 0, 'ascii');
    h.write('WAVE', 8, 'ascii');
    h.write('fmt ', 12, 'ascii');
    h.writeUInt32LE(16, 16);
    h.writeUInt16LE(1, 20);
    h.writeUInt16LE(1, 22);
    h.writeUInt32LE(sampleRate, 24);
    h.writeUInt32LE(sampleRate * 2, 28);
    h.writeUInt16LE(2, 32);
    h.writeUInt16LE(16, 34);
    h.write('data', 36, 'ascii');
    await fh.write(h, 0, 44, 0);
    const id = nextWav++;
    wavs.set(id, { fh, path: p, pos: 44 });
    return id;
  });

  ipcMain.handle('asr:wavWrite', async (_e, id, data) => {
    const s = wavs.get(id);
    if (!s) throw new Error(tm('Fișierul de export nu mai e deschis.'));
    const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const at = s.pos;
    s.pos += b.length;
    await s.fh.write(b, 0, b.length, at);
    return true;
  });

  ipcMain.handle('asr:wavClose', async (_e, id) => {
    const s = wavs.get(id);
    if (!s) return null;
    wavs.delete(id);
    const dataLen = s.pos - 44;
    const b = Buffer.alloc(4);
    b.writeUInt32LE(dataLen + 36, 0);
    await s.fh.write(b, 0, 4, 4);
    b.writeUInt32LE(dataLen, 0);
    await s.fh.write(b, 0, 4, 40);
    await s.fh.close();
    return s.path;
  });

  /** Rulează un program whisper-cli; întoarce {code, err}. */
  const runOnce = (bin, args, onLine) =>
    new Promise((resolve) => {
      let err = '';
      let child;
      try {
        child = spawn(bin, args, { stdio: ['ignore', 'ignore', 'pipe'] });
      } catch (e) {
        return resolve({ code: -1, err: String(e) });
      }
      job.child = child;
      let buf = '';
      child.stderr.on('data', (d) => {
        const s = d.toString('utf8');
        err = (err + s).slice(-20000);
        buf += s;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          onLine(buf.slice(0, i));
          buf = buf.slice(i + 1);
        }
      });
      child.on('error', (e) => resolve({ code: -1, err: err + String(e) }));
      child.on('close', (code, signal) => resolve({ code: signal ? -2 : code, err }));
    });

  ipcMain.handle('asr:run', async (_e, { wav, lang = 'ro', useGpu = true } = {}) => {
    if (job) throw new Error(tm('Se lucrează deja la recunoașterea vorbirii.'));
    const w = path.resolve(String(wav || ''));
    if (path.dirname(w) !== tmpDir() || !fs.existsSync(w)) throw new Error(tm('Sunetul de recunoscut lipsește.'));
    const mp = modelPath();
    if (!fs.existsSync(mp)) throw new Error(tm('Modelul de recunoaștere a vorbirii nu e descărcat.'));
    const out = w.replace(/\.wav$/, '');
    const lg = /^[a-z]{2}$|^auto$/.test(lang) ? lang : 'ro';
    const args = ['-m', mp, '-f', w, '-l', lg, '-t', String(threads()), '-ojf', '-of', out, '-pp', '--prompt', PROMPTS[lg] || PROMPTS.ro];
    let aborted = false;
    job = { kind: 'run', abort: () => ((aborted = true), job && job.child && job.child.kill('SIGKILL')) };
    const started = Date.now();
    try {
      let used = null;
      let r = null;
      const order = useGpu && fs.existsSync(bins.gpu) ? ['gpu', 'cpu'] : ['cpu'];
      for (const kind of order) {
        if (!fs.existsSync(bins[kind])) continue;
        let gpu = null;
        let moved = false;
        r = await runOnce(bins[kind], args, (line) => {
          const g = gpuOf(line);
          if (g) gpu = g;
          const p = progressOf(line);
          if (p != null) {
            moved = true;
            send({ kind: 'run', progress: p, gpu: kind === 'gpu' ? gpu : null });
          }
        });
        if (aborted) return null;
        if (r.code === 0) {
          used = kind === 'gpu' ? gpu : null; // programul pentru placa video merge și fără ea (atunci pe procesor)
          break;
        }
        if (moved && kind === 'cpu') break; // a pornit pe procesor și s-a oprit: nu are rost altă încercare
      }
      if (!r || r.code !== 0) throw new Error(tm('Recunoașterea vorbirii nu a mers: {0}').replace('{0}', (r && r.err ? r.err.trim().split('\n').slice(-2).join(' ') : '?').slice(0, 300)));
      const raw = await fsp.readFile(`${out}.json`);
      const res = wordsFromJson(raw);
      return { ...res, gpu: used, seconds: (Date.now() - started) / 1000, model: MODEL.id, lang: lg };
    } finally {
      job = null;
      await fsp.rm(`${out}.json`, { force: true }).catch(() => {});
      await fsp.rm(w, { force: true }).catch(() => {});
    }
  });

  ipcMain.handle('asr:cancel', () => {
    if (job) job.abort();
    return true;
  });

  // păstrarea transcrierilor: o emisiune recunoscută o dată nu se mai recunoaște a doua oară (cheia = amprenta sunetului)
  const cacheDir = () => path.join(app.getPath('userData'), 'transcrieri');
  const keyOk = (k) => /^[a-f0-9]{16,64}$/.test(String(k));
  ipcMain.handle('asr:cacheGet', async (_e, key) => {
    if (!keyOk(key)) return null;
    try {
      return JSON.parse(await fsp.readFile(path.join(cacheDir(), `${key}.json`), 'utf8'));
    } catch {
      return null;
    }
  });
  ipcMain.handle('asr:cachePut', async (_e, key, data) => {
    if (!keyOk(key)) return false;
    await fsp.mkdir(cacheDir(), { recursive: true });
    await fsp.writeFile(path.join(cacheDir(), `${key}.json`), JSON.stringify(data));
    return true;
  });

  // profilele de curățare (1.35): ce a învățat programul din perechile brut → editat și din alegerile omului
  const profFile = () => path.join(app.getPath('userData'), 'curatare-profiluri.json');
  ipcMain.handle('clean:profilesGet', async () => {
    try {
      return JSON.parse(await fsp.readFile(profFile(), 'utf8'));
    } catch {
      return null;
    }
  });
  ipcMain.handle('clean:profilesPut', async (_e, data) => {
    const text = JSON.stringify(data);
    if (text.length > 20e6) throw new Error('profiles too large');
    await fsp.mkdir(path.dirname(profFile()), { recursive: true });
    await fsp.writeFile(`${profFile()}.tmp`, text);
    await fsp.rename(`${profFile()}.tmp`, profFile());
    return true;
  });

  // la pornire: resturile unei recunoașteri întrerupte (programul închis la mijloc)
  fsp.rm(tmpDir(), { recursive: true, force: true }).catch(() => {});
}

module.exports = { setupAsr, wordsFromJson, progressOf, gpuOf, MODEL, PROMPTS };
