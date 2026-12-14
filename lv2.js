// Pluginurile LV2 (1.36), partea din procesul principal: programul `studio-lv2` (native/lv2host/studio-lv2.c,
// compilat cu scripts/build-lv2.sh) găsește pluginurile și trece sunetul prin ele. Electron nu poate încărca singur
// biblioteci de pluginuri, iar un plugin care se strică nu trebuie să strice programul: fiecare procesare e un proces
// separat, iar sunetul trece prin stdin / stdout (float32, canalele întrețesute).
//
// IPC: lv2:status, lv2:list ({rescan}), lv2:presets (uri), lv2:preset (uri, preset) → {simbol: valoare},
//      lv2:open ({uri, rate, channels, params, preset}) → id, lv2:push (id, ArrayBuffer) → ArrayBuffer (ce a ieșit
//      până acum), lv2:finish (id) → {data, latency, error}, lv2:cancel (id).
// Pentru teste: STUDIO_MASTER_LV2_PATH = unde caută pluginurile (în locul locurilor obișnuite).

const path = require('node:path');
const fs = require('node:fs');
const { spawn, execFile } = require('node:child_process');

/** Rândurile de pe stderr ale gazdei: latency N, layout I A B, progress N, done A B, error …, plugin: … */
function parseHostLine(line) {
  const m = /^(latency|progress|done|error|layout)\s*(.*)$/.exec(line.trim());
  if (!m) return line.startsWith('plugin:') ? { kind: 'plugin', text: line.slice(7).trim() } : null;
  const nums = m[2].split(/\s+/).map(Number);
  if (m[1] === 'latency') return { kind: 'latency', frames: nums[0] || 0 };
  if (m[1] === 'progress') return { kind: 'progress', frames: nums[0] || 0 };
  if (m[1] === 'done') return { kind: 'done', in: nums[0] || 0, out: nums[1] || 0 };
  if (m[1] === 'layout') return { kind: 'layout', instances: nums[0], ins: nums[1], outs: nums[2] };
  return { kind: 'error', text: m[2] };
}

/** Valorile parametrilor pentru linia de comandă: doar numere, doar simboluri valide. */
function paramArgs(params) {
  const out = [];
  for (const [k, v] of Object.entries(params || {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) continue;
    const n = typeof v === 'boolean' ? (v ? 1 : 0) : Number(v);
    if (Number.isFinite(n)) out.push(`${k}=${n}`);
  }
  return out;
}

/**
 * În Flatpak (1.41) programul nu vede folderele sistemului, ci doar ce îi dă Flatpak: pluginurile din extensiile
 * `org.freedesktop.LinuxAudio.Plugins.*` apar unite în /app/extensions/Plugins/lv2, iar ~/.lv2 e dat în citire.
 * Întoarce LV2_PATH pentru gazdă, sau null când programul nu rulează în Flatpak.
 */
function flatpakLv2Path(env = process.env) {
  if (!env.FLATPAK_ID) return null;
  const dirs = ['/app/extensions/Plugins/lv2'];
  if (env.HOME) dirs.push(path.join(env.HOME, '.lv2'));
  dirs.push('/app/lib/lv2', '/usr/lib/lv2', '/usr/lib/x86_64-linux-gnu/lv2');
  return dirs.join(':');
}

function setupLv2({ ipcMain, dev, tm = (s) => s }) {
  const binDir = dev ? path.join(__dirname, 'build', 'lv2', 'linux') : path.join(process.resourcesPath || '', 'lv2');
  const bin = path.join(binDir, 'studio-lv2');
  const env = () => {
    const e = { ...process.env };
    if (process.env.STUDIO_MASTER_LV2_PATH) e.LV2_PATH = process.env.STUDIO_MASTER_LV2_PATH;
    else if (flatpakLv2Path(process.env)) e.LV2_PATH = flatpakLv2Path(process.env); // în Flatpak: extensiile din sandbox
    else delete e.LV2_PATH; // gazda își alege singură locurile (și extensiile Flatpak ale sistemului)
    return e;
  };
  const available = () => process.platform === 'linux' && fs.existsSync(bin);
  let listCache = null;
  const runJson = (args) =>
    new Promise((resolve, reject) => {
      execFile(bin, args, { env: env(), maxBuffer: 64 * 1024 * 1024, timeout: 120000 }, (err, stdout, stderr) => {
        if (err) {
          const e = String(stderr || '').split('\n').map(parseHostLine).find((l) => l && l.kind === 'error');
          return reject(new Error(e ? e.text : String(err.message || err)));
        }
        try {
          resolve(JSON.parse(stdout));
        } catch (e) {
          reject(new Error(tm('Gazda pluginurilor a răspuns ceva ce nu înțeleg.')));
        }
      });
    });

  ipcMain.handle('lv2:status', () => ({ available: available(), bin: available() ? bin : null }));

  ipcMain.handle('lv2:list', async (_e, { rescan = false } = {}) => {
    if (!available()) return { available: false, plugins: [], path: '' };
    if (!listCache || rescan) listCache = runJson(['list']).catch((e) => ((listCache = null), Promise.reject(e)));
    const r = await listCache;
    return { available: true, ...r };
  });
  ipcMain.handle('lv2:presets', async (_e, uri) => (available() ? runJson(['presets', String(uri)]) : []));
  ipcMain.handle('lv2:preset', async (_e, uri, preset) => (available() ? runJson(['preset', String(uri), String(preset)]) : {}));

  // procesările în lucru
  const jobs = new Map();
  let nextId = 1;
  ipcMain.handle('lv2:open', (_e, { uri, rate, channels, params, preset } = {}) => {
    if (!available()) throw new Error(tm('Gazda pluginurilor LV2 lipsește din program.'));
    const ch = Math.max(1, Math.min(32, Math.round(Number(channels) || 1)));
    const sr = Math.max(8000, Math.min(768000, Math.round(Number(rate) || 44100)));
    const args = ['run', String(uri), String(sr), String(ch), ...paramArgs(params)];
    if (preset) args.push('--preset', String(preset));
    const child = spawn(bin, args, { env: env(), stdio: ['pipe', 'pipe', 'pipe'] });
    const id = nextId++;
    const job = { child, ch, out: [], outLen: 0, err: '', latency: 0, error: null, closed: null, plugin: [] };
    job.closed = new Promise((resolve) => {
      child.on('close', (code, signal) => resolve({ code, signal }));
      child.on('error', (e) => {
        job.error = String(e.message || e);
        resolve({ code: -1 });
      });
    });
    child.stdout.on('data', (d) => {
      job.out.push(d);
      job.outLen += d.length;
    });
    let line = '';
    child.stderr.on('data', (d) => {
      line += d.toString('utf8');
      let i;
      while ((i = line.indexOf('\n')) >= 0) {
        const l = parseHostLine(line.slice(0, i));
        line = line.slice(i + 1);
        if (!l) continue;
        if (l.kind === 'latency') job.latency = l.frames;
        else if (l.kind === 'error') job.error = l.text;
        else if (l.kind === 'plugin' && job.plugin.length < 20) job.plugin.push(l.text);
      }
    });
    child.stdin.on('error', () => {}); // pluginul s-a oprit: se vede la finish
    jobs.set(id, job);
    return id;
  });

  // ce a ieșit până acum, în bucăți de cadre întregi (toate canalele)
  const take = (job, all = false) => {
    const frame = 4 * job.ch;
    const buf = Buffer.concat(job.out, job.outLen);
    const n = all ? buf.length - (buf.length % frame) : buf.length - (buf.length % frame);
    const rest = buf.subarray(n);
    job.out = rest.length ? [Buffer.from(rest)] : [];
    job.outLen = rest.length;
    const ab = new ArrayBuffer(n);
    new Uint8Array(ab).set(buf.subarray(0, n));
    return ab;
  };

  ipcMain.handle('lv2:push', async (_e, id, data) => {
    const job = jobs.get(id);
    if (!job) throw new Error(tm('Procesarea cu pluginul s-a oprit.'));
    if (job.error) throw new Error(job.error);
    const b = Buffer.from(data);
    await new Promise((resolve) => {
      if (job.child.stdin.write(b)) resolve();
      else {
        const done = () => resolve();
        job.child.stdin.once('drain', done);
        job.closed.then(done);
      }
    });
    return take(job);
  });

  ipcMain.handle('lv2:finish', async (_e, id) => {
    const job = jobs.get(id);
    if (!job) throw new Error(tm('Procesarea cu pluginul s-a oprit.'));
    job.child.stdin.end();
    const { code, signal } = await job.closed;
    jobs.delete(id);
    const data = take(job, true);
    if (code !== 0) {
      const why = job.error || (signal ? tm('pluginul s-a oprit singur ({0})').replace('{0}', signal) : tm('codul {0}').replace('{0}', String(code)));
      throw new Error(tm('Pluginul n-a putut procesa sunetul: {0}').replace('{0}', why));
    }
    return { data, latency: job.latency, messages: job.plugin };
  });

  ipcMain.handle('lv2:cancel', (_e, id) => {
    const job = jobs.get(id);
    if (!job) return false;
    jobs.delete(id);
    job.child.kill('SIGKILL');
    return true;
  });
}

module.exports = { setupLv2, parseHostLine, paramArgs, flatpakLv2Path };
