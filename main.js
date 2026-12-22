// Procesul principal Electron: fereastra, dialogurile de fișiere și scrierea pe disc.

const { app, BrowserWindow, ipcMain, dialog, Menu, session, nativeImage, net } = require('electron');
const { setupAsr } = require('./asr.js');
const { setupLv2 } = require('./lv2.js');
const { setupUpdate } = require('./update.js');
const { isPortalPath, finalSavePath } = require('./savepath.js');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');

app.setName('Studio Master');
// Pentru teste: un profil separat (setări, copii de siguranță), ca să nu se amestece cu cel real.
if (process.env.STUDIO_MASTER_PROFILE) {
  app.setPath('userData', process.env.STUDIO_MASTER_PROFILE);
  app.setPath('music', path.join(process.env.STUDIO_MASTER_PROFILE, 'Muzica'));
}
// Wayland nativ când e disponibil (imagine clară la scalare 125%/150%); doar pe Linux.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
  app.commandLine.appendSwitch('enable-features', 'WaylandWindowDecorations');
}
// Sunetul pornește direct, fără să aștepte un click.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// Limba (1.14): interfața îi spune procesului principal ce limbă e aleasă (app:lang); implicit engleza.
let uiLang = process.env.STUDIO_MASTER_LANG === 'ro' ? 'ro' : 'en';
const MAIN_EN = {
  'Alege fișiere audio': 'Choose audio files',
  'Alege un fișier audio': 'Choose an audio file',
  'Fișiere audio': 'Audio files',
  'Toate fișierele': 'All files',
  'Deschide proiect': 'Open project',
  'Proiect Studio Master': 'Studio Master project',
  'Salvează proiectul': 'Save project',
  'Temă Studio Master': 'Studio Master theme',
  'Exportă tema': 'Export theme',
  'depozitul Flatpak nu are încă versiunea nouă': 'the Flatpak repository does not have the new version yet',
  'depozitul Flatpak a dat versiunea {0}': 'the Flatpak repository gave version {0}',
  'Exportă WAV': 'Export WAV',
  'Exportă MP3': 'Export MP3',
  'Exportă FLAC': 'Export FLAC',
  'Exportă AIFF': 'Export AIFF',
  'Exportă Opus': 'Export Opus',
  'Exportă PCM brut': 'Export raw PCM',
  'PCM brut': 'Raw PCM',
  'Formatul acesta nu se poate salva direct.': 'This format cannot be saved directly.',
  'Fișierul nu mai există.': 'The file no longer exists.',
  'Alege folderul': 'Choose the folder',
  'Folderul nu a fost ales din dialog.': 'The folder was not chosen in the dialog.',
  'Fișierul de export nu mai e deschis.': 'The export file is no longer open.',
  'Poziție greșită în fișier.': 'Wrong position in the file.',
  'Folder de înregistrări nepermis.': 'Recordings folder not allowed.',
  'Alege un film': 'Choose a video',
  Filme: 'Videos',
  'Film MP4': 'MP4 video',
  'Film WebM': 'WebM video',
  'Exportă filmul cu mixul': 'Export the video with the mix',
  'Se lucrează deja la recunoașterea vorbirii.': 'Speech recognition is already running.',
  'Descărcarea nu a mers (răspunsul serverului: {0}).': 'The download failed (server response: {0}).',
  'Fișierul descărcat nu e cel bun (amprenta nu se potrivește). Încearcă din nou.': 'The downloaded file is not the right one (the checksum does not match). Try again.',
  "Adresa actualizării nu e permisă.": "The update address is not allowed.",
  "GitHub nu a răspuns (răspunsul serverului: {0}).": "GitHub did not answer (server response: {0}).",
  "Se descarcă deja o actualizare.": "An update is already downloading.",
  "Fișierul actualizării nu e cel așteptat.": "The update file is not the expected one.",
  "Amprenta actualizării lipsește.": "The update checksum is missing.",
  "Actualizarea nu e descărcată.": "The update is not downloaded.",
  "Nu pot scrie în folderul programului ({0}). Mută programul într-un folder al tău și încearcă din nou.": "I can't write to the program's folder ({0}). Move the program to one of your folders and try again.",
  'Sunetul de recunoscut lipsește.': 'The audio to recognize is missing.',
  'Modelul de recunoaștere a vorbirii nu e descărcat.': 'The speech recognition model is not downloaded.',
  'Recunoașterea vorbirii nu a mers: {0}': 'Speech recognition failed: {0}',
  'Gazda pluginurilor a răspuns ceva ce nu înțeleg.': 'The plugin host gave an answer I do not understand.',
  'Gazda pluginurilor LV2 lipsește din program.': 'The LV2 plugin host is missing from the program.',
  'Procesarea cu pluginul s-a oprit.': 'Processing with the plugin has stopped.',
  'pluginul s-a oprit singur ({0})': 'the plugin stopped by itself ({0})',
  'codul {0}': 'code {0}',
  'Pluginul n-a putut procesa sunetul: {0}': 'The plugin could not process the audio: {0}',
};
const tm = (s) => (uiLang === 'en' && MAIN_EN[s]) || s;
const REC_DIRS = ['Inregistrari', 'Recordings']; // folderul de înregistrări: în română sau în engleză
ipcMain.on('app:lang', (_e, l) => {
  uiLang = l === 'ro' ? 'ro' : 'en';
});

const AUDIO_EXT = ['wav', 'mp3', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'aif', 'aiff', 'webm', 'raw', 'pcm', 'sam', 'mid', 'midi', 'kar']; // 1.32: și fișierele MIDI
const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv']; // filmele din Multitrack (1.30)

let win = null;
let forceClose = false;
const sinks = new Map();
let nextSink = 1;
// recunoașterea vorbirii (1.34): whisper.cpp și modelul lui (asr.js)
setupAsr({ ipcMain, app, net, getWin: () => win, tm, dev: !app.isPackaged });
// pluginurile LV2 (1.36): gazda studio-lv2 (lv2.js)
setupLv2({ ipcMain, tm, dev: !app.isPackaged });
// actualizarea programului de pe GitHub (1.45)
setupUpdate({
  getWindow: () => win,
  tm,
  onBeforeExit: () => {
    forceClose = true;
  },
});

// ---------- ultimul folder folosit (păstrat între porniri) ----------
const stateFile = () => path.join(app.getPath('userData'), 'state.json');
let state = {};
function loadState() {
  try {
    state = JSON.parse(fs.readFileSync(stateFile(), 'utf8')) || {};
  } catch {
    state = {};
  }
}
function saveState() {
  try {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify(state));
  } catch {
    /* nu e grav */
  }
}
function lastDir(kind, fallback) {
  const d = state[`dir_${kind}`];
  // folderul ascuns al portalului nu e un loc bun de deschis data viitoare (fișierul ar ajunge acolo, nu unde vrei)
  if (d && !isPortalPath(d) && fs.existsSync(d)) return d;
  try {
    return app.getPath(fallback);
  } catch {
    return app.getPath('home');
  }
}
function rememberDir(kind, filePath) {
  if (isPortalPath(filePath)) return;
  state[`dir_${kind}`] = path.dirname(filePath);
  saveState();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 600,
    backgroundColor: '#0a0d0f', // la fel ca fundalul temei închise (fără „flash” la pornire)
    title: 'Studio Master',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false, // sincronizarea MTC (1.33) și pistele MIDI merg la timp și cu fereastra în spate
    },
  });
  // pe macOS meniul de sus al programului (Studio Master: Despre, Ascunde, Ieși cu Cmd+Q; Fereastră); fără meniul Edit,
  // ca tastele Cmd+Z / Cmd+C / Cmd+V să ajungă la program (anulare, copiere audio), nu la meniul sistemului
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'windowMenu' }]) : null);
  win.once('ready-to-show', () => win.show());
  // la testele automate ghidul cu poze nu se deschide singur (ar acoperi fereastra)
  // teste: STUDIO_MASTER_NO_TUTORIAL (ghidul nu se deschide singur), STUDIO_MASTER_LANG (limba interfeței)
  const q = {};
  if (process.env.STUDIO_MASTER_NO_TUTORIAL) q.notutorial = '1';
  if (process.env.STUDIO_MASTER_LANG) q.lang = process.env.STUDIO_MASTER_LANG;
  const query = Object.keys(q).length ? { query: q } : undefined;
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), query);

  // Nu deschidem pagini web și nu navigăm nicăieri: programul e complet offline.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.on('close', (e) => {
    if (forceClose) return;
    e.preventDefault();
    win.webContents.send('app:closeRequested');
  });
  win.on('closed', () => {
    win = null;
  });
}

// ---------- dialoguri ----------
// Exemplele din program (1.37): doar fișierele din renderer/examples, după nume
ipcMain.handle('examples:read', async (_e, name) => {
  const base = String(name || '');
  if (!/^exemplu-[a-z0-9-]+\.ogg$/.test(base)) throw new Error('exemplu necunoscut');
  return fsp.readFile(path.join(__dirname, 'renderer', 'examples', base));
});

ipcMain.handle('dialog:openAudio', async (_e, multiple) => {
  const r = await dialog.showOpenDialog(win, {
    title: tm(multiple ? 'Alege fișiere audio' : 'Alege un fișier audio'),
    defaultPath: lastDir('audio', 'music'),
    properties: multiple ? ['openFile', 'multiSelections'] : ['openFile'],
    filters: [
      { name: tm('Fișiere audio'), extensions: AUDIO_EXT },
      { name: tm('Toate fișierele'), extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return [];
  rememberDir('audio', r.filePaths[0]);
  return r.filePaths;
});

ipcMain.handle('dialog:openVideo', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tm('Alege un film'),
    defaultPath: lastDir('video', 'videos'),
    properties: ['openFile'],
    filters: [
      { name: tm('Filme'), extensions: VIDEO_EXT },
      { name: tm('Toate fișierele'), extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths.length) return null;
  rememberDir('video', r.filePaths[0]);
  return r.filePaths[0];
});

ipcMain.handle('dialog:openProject', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: tm('Deschide proiect'),
    defaultPath: lastDir('project', 'documents'),
    properties: ['openFile'],
    filters: [{ name: tm('Proiect Studio Master'), extensions: ['smproj'] }],
  });
  if (r.canceled || !r.filePaths.length) return null;
  const p = r.filePaths[0];
  rememberDir('project', p);
  return { path: p, text: await fsp.readFile(p, 'utf8') };
});

const KINDS = {
  project: { ext: 'smproj', name: 'Proiect Studio Master', dir: 'project', fallback: 'documents', title: 'Salvează proiectul' },
  wav: { ext: 'wav', name: 'Audio WAV', dir: 'export', fallback: 'music', title: 'Exportă WAV' },
  mp3: { ext: 'mp3', name: 'Audio MP3', dir: 'export', fallback: 'music', title: 'Exportă MP3' },
  flac: { ext: 'flac', name: 'Audio FLAC', dir: 'export', fallback: 'music', title: 'Exportă FLAC' },
  aiff: { ext: 'aiff', alt: ['aif'], name: 'Audio AIFF', dir: 'export', fallback: 'music', title: 'Exportă AIFF' },
  opus: { ext: 'opus', alt: ['ogg'], name: 'Audio Opus', dir: 'export', fallback: 'music', title: 'Exportă Opus' },
  raw: { ext: 'raw', alt: ['pcm'], name: 'PCM brut', dir: 'export', fallback: 'music', title: 'Exportă PCM brut' },
  mp4: { ext: 'mp4', name: 'Film MP4', dir: 'videoExport', fallback: 'videos', title: 'Exportă filmul cu mixul' },
  webm: { ext: 'webm', name: 'Film WebM', dir: 'videoExport', fallback: 'videos', title: 'Exportă filmul cu mixul' },
  theme: { ext: 'smtheme', name: 'Temă Studio Master', dir: 'theme', fallback: 'documents', title: 'Exportă tema' }, // 1.46: Atelierul de teme
};

async function chooseSavePath({ defaultName, kind }) {
  const k = KINDS[kind] || KINDS.wav;
  const r = await dialog.showSaveDialog(win, {
    title: tm(k.title),
    defaultPath: path.join(lastDir(k.dir, k.fallback), String(defaultName || `fisier.${k.ext}`)),
    filters: [{ name: tm(k.name), extensions: [k.ext, ...(k.alt || [])] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  });
  if (r.canceled || !r.filePath) return null;
  // fără terminația potrivită o adăugăm, dar nu printr-un portal Flatpak: acolo alt nume nu ajunge niciodată pe disc
  const p = finalSavePath(r.filePath, [k.ext, ...(k.alt || [])]);
  rememberDir(k.dir, p);
  return p;
}

ipcMain.handle('dialog:savePath', (_e, opts) => chooseSavePath(opts || {}));

// ---------- fișiere ----------
ipcMain.handle('fs:read', async (_e, p) => {
  const buf = await fsp.readFile(String(p));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

ipcMain.handle('fs:exists', (_e, p) => {
  try {
    return fs.statSync(String(p)).isFile();
  } catch {
    return false;
  }
});

ipcMain.handle('fs:writeText', async (_e, p, text) => {
  const target = String(p);
  const tmp = `${target}.tmp-${process.pid}`;
  await fsp.writeFile(tmp, String(text), 'utf8');
  await fsp.rename(tmp, target);
  return true;
});

// Export pe bucăți: fișierul se scrie pe măsură ce e gata.
ipcMain.handle('sink:open', async (_e, opts) => {
  const p = await chooseSavePath(opts || {});
  if (!p) return null;
  const fh = await fsp.open(p, 'w');
  const id = nextSink++;
  sinks.set(id, { fh, path: p, pos: 0 });
  return { id, path: p };
});

// „Salvează” (1.13.1): rescrie fișierul audio deschis, fără dialog. Se scrie întâi alături, într-un fișier
// temporar, care îl înlocuiește pe cel vechi abia la final (dacă ceva nu merge, originalul rămâne neatins).
ipcMain.handle('sink:openReplace', async (_e, p) => {
  const target = path.resolve(String(p));
  const ext = path.extname(target).slice(1).toLowerCase();
  const ok = Object.values(KINDS)
    .filter((k) => k.dir === 'export')
    .flatMap((k) => [k.ext, ...(k.alt || [])]);
  if (!ok.includes(ext)) throw new Error(tm('Formatul acesta nu se poate salva direct.'));
  if (!fs.existsSync(target)) throw new Error(tm('Fișierul nu mai există.'));
  const tmp = `${target}.salvare-${process.pid}.tmp`;
  const fh = await fsp.open(tmp, 'w');
  const id = nextSink++;
  sinks.set(id, { fh, path: tmp, finalPath: target, pos: 0 });
  return { id, path: target };
});

// Procesare în serie: folderul de ieșire se alege din dialogul sistemului; doar în el se poate scrie.
const batchDirs = new Set();
ipcMain.handle('dialog:folder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, {
    title: String(title || tm('Alege folderul')),
    defaultPath: lastDir('batch', 'music'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths || !r.filePaths[0]) return null;
  const dir = r.filePaths[0];
  rememberDir('batch', path.join(dir, 'x'));
  batchDirs.add(path.resolve(dir));
  return dir;
});

ipcMain.handle('sink:openIn', async (_e, { dir, name }) => {
  const d = path.resolve(String(dir || ''));
  if (!batchDirs.has(d)) throw new Error(tm('Folderul nu a fost ales din dialog.'));
  // doar numele fișierului (fără foldere); dacă există deja, se adaugă „ (2)”, „ (3)”…
  const base = path.basename(String(name || 'fisier.wav')).replace(/[\\/:*?"<>|]/g, '_');
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let p = path.join(d, base);
  for (let i = 2; fs.existsSync(p); i++) p = path.join(d, `${stem} (${i})${ext}`);
  const fh = await fsp.open(p, 'wx');
  const id = nextSink++;
  sinks.set(id, { fh, path: p, pos: 0 });
  return { id, path: p };
});

ipcMain.handle('sink:write', async (_e, id, data) => {
  const s = sinks.get(id);
  if (!s) throw new Error(tm('Fișierul de export nu mai e deschis.'));
  // poziție explicită: după antetul scris la început, datele continuă exact de unde au rămas
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const at = s.pos;
  s.pos += b.length; // rezervat înainte de scriere, ca două scrieri grăbite să nu se suprapună
  await s.fh.write(b, 0, b.length, at);
  return true;
});

// rescrie octeți deja scriși (antetul FLAC: amprenta MD5 și mărimile cadrelor, aflate abia la final)
ipcMain.handle('sink:patch', async (_e, id, offset, data) => {
  const s = sinks.get(id);
  if (!s) throw new Error(tm('Fișierul de export nu mai e deschis.'));
  const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const at = Number(offset);
  if (!Number.isInteger(at) || at < 0 || at + b.length > s.pos) throw new Error(tm('Poziție greșită în fișier.'));
  await s.fh.write(b, 0, b.length, at);
  return true;
});

ipcMain.handle('sink:close', async (_e, id) => {
  const s = sinks.get(id);
  if (!s) return false;
  sinks.delete(id);
  if (s.patchWav) {
    // înregistrare: abia acum știm lungimea, așa că se completează antetul WAV
    const dataLen = Math.max(0, s.pos - 44);
    let end = s.pos;
    if (dataLen % 2) await s.fh.write(Buffer.alloc(1), 0, 1, end++); // octet de umplere (regula RIFF)
    const b = Buffer.alloc(4);
    b.writeUInt32LE(end - 8, 0);
    await s.fh.write(b, 0, 4, 4);
    b.writeUInt32LE(dataLen, 0);
    await s.fh.write(b, 0, 4, 40);
  }
  await s.fh.close();
  if (s.finalPath) await fsp.rename(s.path, s.finalPath); // copia de siguranță devine validă doar când e completă
  return true;
});

// ---------- înregistrări de la microfon
ipcMain.handle('rec:defaultDir', () => path.join(app.getPath('music'), 'Studio Master', uiLang === 'ro' ? 'Inregistrari' : 'Recordings'));

/** Deschide un fișier WAV nou pentru înregistrare, doar într-un folder numit „Inregistrari”. */
ipcMain.handle('rec:open', async (_e, { dir, base, channels, sampleRate, bits }) => {
  const d = path.resolve(String(dir));
  if (!REC_DIRS.includes(path.basename(d))) throw new Error(tm('Folder de înregistrări nepermis.'));
  await fsp.mkdir(d, { recursive: true });
  let file = path.join(d, `${base}.wav`);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(d, `${base}-${i}.wav`);
  const fh = await fsp.open(file, 'w');
  // antetul WAV (lungimile se completează la final)
  const nch = Math.max(1, channels | 0);
  const bps = (bits | 0) / 8;
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(bits === 32 ? 3 : 1, 20);
  h.writeUInt16LE(nch, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * nch * bps, 28);
  h.writeUInt16LE(nch * bps, 32);
  h.writeUInt16LE(bits, 34);
  h.write('data', 36, 'ascii');
  await fh.write(h, 0, 44, 0);
  const id = nextSink++;
  sinks.set(id, { fh, path: file, patchWav: true, pos: 44 });
  return { id, path: file };
});

// ---------- copiile de siguranță ale Editorului (salvare automată), câte una pentru fiecare fișier deschis
const recoveryDir = () => path.join(app.getPath('userData'), 'recuperare');
// locul 0 păstrează numele vechi (editor-recuperare.wav), celelalte: editor-recuperare-2.wav etc.
const slotOf = (slot) => Math.max(0, Math.min(99, parseInt(slot, 10) || 0));
const recoveryBase = (slot) => path.join(recoveryDir(), slotOf(slot) ? `editor-recuperare-${slotOf(slot) + 1}` : 'editor-recuperare');
const recoveryWav = (slot) => `${recoveryBase(slot)}.wav`;
const recoveryMeta = (slot) => `${recoveryBase(slot)}.json`;

ipcMain.handle('recovery:sinkOpen', async (_e, slot) => {
  await fsp.mkdir(recoveryDir(), { recursive: true });
  const tmp = `${recoveryWav(slot)}.partial`;
  const fh = await fsp.open(tmp, 'w');
  const id = nextSink++;
  sinks.set(id, { fh, path: tmp, finalPath: recoveryWav(slot), pos: 0 });
  return { id, path: recoveryWav(slot) };
});

ipcMain.handle('recovery:writeMeta', async (_e, slot, meta) => {
  await fsp.mkdir(recoveryDir(), { recursive: true });
  await fsp.writeFile(recoveryMeta(slot), JSON.stringify({ ...(meta || {}), slot: slotOf(slot) }), 'utf8');
  return true;
});

/** Toate copiile complete găsite (fiecare are .json și .wav). */
ipcMain.handle('recovery:check', async () => {
  const out = [];
  let names = [];
  try {
    names = await fsp.readdir(recoveryDir());
  } catch {
    return out;
  }
  for (const n of names) {
    const m = /^editor-recuperare(?:-(\d+))?\.json$/.exec(n);
    if (!m) continue;
    const slot = m[1] ? parseInt(m[1], 10) - 1 : 0;
    try {
      const meta = JSON.parse(await fsp.readFile(recoveryMeta(slot), 'utf8'));
      if (fs.statSync(recoveryWav(slot)).isFile()) out.push({ ...meta, slot });
    } catch {
      /* copie incompletă */
    }
  }
  return out.sort((a, b) => a.slot - b.slot);
});

ipcMain.handle('recovery:read', async (_e, slot) => {
  const buf = await fsp.readFile(recoveryWav(slot));
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
});

ipcMain.handle('recovery:clear', async (_e, slot) => {
  let files;
  if (slot == null) {
    // toate (închidere normală)
    try {
      files = (await fsp.readdir(recoveryDir())).filter((n) => n.startsWith('editor-recuperare')).map((n) => path.join(recoveryDir(), n));
    } catch {
      files = [];
    }
  } else files = [recoveryWav(slot), recoveryMeta(slot), `${recoveryWav(slot)}.partial`];
  for (const f of files) {
    try {
      await fsp.unlink(f);
    } catch {
      /* nu exista */
    }
  }
  return true;
});

ipcMain.handle('sink:abort', async (_e, id) => {
  const s = sinks.get(id);
  if (!s) return false;
  sinks.delete(id);
  try {
    await s.fh.close();
  } catch {
    /* ignorat */
  }
  try {
    await fsp.unlink(s.path);
  } catch {
    /* ignorat */
  }
  return true;
});

// ---------- fereastră ----------
// ---------- iconița din bara de activități (1.14.2, de probă) ----------
// Cât cântă ceva, pagina trimite cadre cu gura siglei mișcată (setIcon: merge pe Windows și pe X11; pe Wayland
// doar dacă sistemul primește iconița ferestrei) și progresul redării: setProgressBar (Windows) și, pe Linux,
// semnalul „Unity LauncherEntry” prin gdbus, pe care bara de activități KDE îl arată peste iconiță.
const WIN_ICON = path.join(__dirname, 'renderer', 'icon.png');
ipcMain.on('taskbar:icon', (_e, url) => {
  if (!win || win.isDestroyed()) return;
  try {
    win.setIcon(url ? nativeImage.createFromDataURL(url) : WIN_ICON);
  } catch {}
});
let unityIds = null;
/** Numele scurtăturilor (.desktop) ale programului: cel din AppImage, cele care pornesc acest AppImage sau cel din Flatpak. */
function desktopIds() {
  if (unityIds) return unityIds;
  // în Flatpak scurtătura se numește ca programul (ro.oni.StudioMaster.desktop) și nu se caută în folderele sistemului
  if (process.env.FLATPAK_ID) return (unityIds = [`${process.env.FLATPAK_ID}.desktop`]);
  const ids = new Set(['studio-master.desktop']);
  const dir = path.join(app.getPath('home'), '.local', 'share', 'applications');
  let list = [];
  try {
    list = fs.readdirSync(dir).filter((f) => f.endsWith('.desktop'));
  } catch {}
  for (const f of list) {
    try {
      const t = fs.readFileSync(path.join(dir, f), 'utf8');
      if ((process.env.APPIMAGE && t.includes(process.env.APPIMAGE)) || /^Name=Studio Master\s*$/m.test(t)) ids.add(f);
    } catch {}
  }
  return (unityIds = [...ids]);
}
function unityProgress(v) {
  const { execFile } = require('node:child_process');
  const props = `{'progress': <${v < 0 ? '0.0' : v.toFixed(3)}>, 'progress-visible': <${v >= 0}>}`;
  for (const id of desktopIds()) execFile('gdbus', ['emit', '--session', '--object-path', '/com/canonical/unity/launcherentry/studiomaster', '--signal', 'com.canonical.Unity.LauncherEntry.Update', `application://${id}`, props], () => {});
}
ipcMain.on('taskbar:progress', (_e, f) => {
  if (!win || win.isDestroyed()) return;
  const v = typeof f === 'number' && f >= 0 ? Math.min(1, f) : -1;
  try {
    win.setProgressBar(v);
  } catch {}
  if (process.platform === 'linux') unityProgress(v);
});

ipcMain.on('app:setTitle', (_e, t) => {
  if (win) win.setTitle(String(t));
});

ipcMain.handle('app:closeNow', () => {
  forceClose = true;
  if (win) win.close();
});

// O singură fereastră a programului.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    // doar microfonul (pentru înregistrare) și alegerea ieșirii de sunet (căști / boxe, 1.17); restul e refuzat
    session.defaultSession.setPermissionRequestHandler((_wc, permission, cb, details) => {
      if (permission === 'speaker-selection') return cb(true);
      if (permission === 'midi' || permission === 'midiSysex') return cb(true); // controlerul USB / MIDI (1.31)
      cb(permission === 'media' && (!details.mediaTypes || details.mediaTypes.every((t) => t === 'audio')));
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission) => ['media', 'speaker-selection', 'midi', 'midiSysex'].includes(permission));
    loadState();
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
