// Tot ce ține de fișiere și de fereastră.
// În program (Electron) folosește dialogurile sistemului și scrie direct pe disc.
// În browser (folosit doar la teste) folosește <input type=file> și descărcări.

import { _t } from './i18n.js';
const studio = typeof window !== 'undefined' ? window.studio : undefined;
export const isDesktop = !!studio;

const AUDIO_EXT = ['wav', 'mp3', 'flac', 'ogg', 'oga', 'opus', 'm4a', 'aac', 'aif', 'aiff', 'webm', 'raw', 'pcm', 'sam', 'mid', 'midi', 'kar']; // 1.32: și fișierele MIDI
const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv']; // filmele din Multitrack (1.30)

// ---------- căi (Linux și Windows) ----------
// Pe Linux despărțitorul e „/”; pe Windows „\\” (dar și „/” e acceptat), cu literă de disc („C:\\”)
// sau cale de rețea („\\\\server\\folder”). În proiecte, căile relative se scriu mereu cu „/”, ca un
// proiect făcut pe Linux să se deschidă și pe Windows (și invers).

/** {root, parts, win}: rădăcina („/”, „C:\\”, „\\\\server\\folder\\” sau „” la o cale relativă) și bucățile. */
function parsePath(p) {
  p = String(p || '');
  let m = /^([a-zA-Z]:)(?:[\\/]|$)/.exec(p);
  if (m) return { root: `${m[1]}\\`, parts: p.slice(m[0].length).split(/[\\/]/), win: true };
  m = /^[\\/]{2}([^\\/]+)[\\/]+([^\\/]+)[\\/]?/.exec(p);
  if (m && p.startsWith('\\\\')) return { root: `\\\\${m[1]}\\${m[2]}\\`, parts: p.slice(m[0].length).split(/[\\/]/), win: true };
  if (p.startsWith('/')) return { root: '/', parts: p.split('/'), win: false };
  // relativă: dacă are „\\” și nu are „/”, e scrisă în stil Windows
  const win = p.includes('\\') && !p.includes('/');
  return { root: '', parts: p.split(win ? '\\' : /[\\/]/), win };
}

function normalizeParts(parts) {
  const out = [];
  for (const s of parts) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return out;
}

const build = (root, parts, win) => root + parts.join(win ? '\\' : '/');

export const dirname = (p) => {
  const { root, parts, win } = parsePath(p);
  const n = normalizeParts(parts);
  if (!n.length) return root || '.';
  if (n.length === 1) return root || '.';
  return build(root, n.slice(0, -1), win);
};
export const basename = (p) => {
  const n = normalizeParts(parsePath(p).parts);
  return n.length ? n[n.length - 1] : '';
};
export const stripExt = (name) => name.replace(/\.[^./\\]+$/, '');
/**
 * Unde a ajuns un fișier salvat (1.51), pentru mesajul „Salvat”: „Salvat: x.wav (în folderul Desktop)”.
 * Prin portalul Flatpak calea e ascunsă (/run/user/…/doc/…): atunci nu spunem nimic despre folder.
 */
export const savedText = (p) => {
  const name = basename(p);
  if (!p || /^\/run\/(user\/\d+|flatpak)\/doc\//.test(p)) return name;
  const dir = basename(dirname(p));
  return dir ? _t('{0} (în folderul {1})', name, dir) : name;
};
/** dir + nume, cu despărțitorul potrivit sistemului. */
export const joinPath = (dir, name) => {
  const { root, parts, win } = parsePath(dir);
  return build(root, [...normalizeParts(parts), name], win);
};

/** Calea lui `to` față de folderul `fromDir`, cu „/”; null dacă sunt pe discuri diferite (Windows). */
export function relativePath(fromDir, to) {
  const A = parsePath(fromDir);
  const B = parsePath(to);
  const same = (x, y) => (A.win || B.win ? x.toLowerCase() === y.toLowerCase() : x === y);
  if (!same(A.root, B.root)) return null;
  const a = normalizeParts(A.parts);
  const b = normalizeParts(B.parts);
  let i = 0;
  while (i < a.length && i < b.length && same(a[i], b[i])) i++;
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/');
}

/** Calea completă din folderul `baseDir` și calea relativă `rel` (scrisă cu „/” sau „\\”). */
export function resolvePath(baseDir, rel) {
  const R = parsePath(rel);
  if (R.root) return build(R.root, normalizeParts(R.parts), R.win);
  const B = parsePath(baseDir);
  return build(B.root, normalizeParts([...B.parts, ...String(rel).split(/[\\/]/)]), B.win);
}

// ---------- alegere fișiere în browser ----------
function browserPick(accept, multiple) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    input.dataset.role = 'file-picker';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      input.remove();
      resolve(files);
    });
    input.addEventListener('cancel', () => {
      input.remove();
      resolve([]);
    });
    input.click();
  });
}

/** Întoarce [{name, path, data: ArrayBuffer}] */
export async function pickAudioFiles(multiple = true) {
  if (studio) {
    const paths = await studio.openAudioDialog(multiple);
    const out = [];
    for (const p of paths || []) out.push({ name: basename(p), path: p, data: await readFile(p) });
    return out;
  }
  const files = await browserPick(AUDIO_EXT.map((e) => '.' + e).join(',') + ',audio/*', multiple);
  return Promise.all(files.map(async (f) => ({ name: f.name, path: null, data: await f.arrayBuffer() })));
}

/** Ca pickAudioFiles, dar fișierele se citesc abia când e nevoie (procesare în serie): [{name, path, load}]. */
export async function pickAudioRefs() {
  if (studio) {
    const paths = await studio.openAudioDialog(true);
    return (paths || []).map((p) => ({ name: basename(p), path: p, load: () => readFile(p) }));
  }
  const files = await browserPick(AUDIO_EXT.map((e) => '.' + e).join(',') + ',audio/*', true);
  return files.map((f) => ({ name: f.name, path: null, load: () => f.arrayBuffer() }));
}

/** Un film pentru Multitrack (1.30): {name, path, data} sau null. */
export async function pickVideoFile() {
  if (studio) {
    const p = await studio.openVideoDialog();
    return p ? { name: basename(p), path: p, data: await readFile(p) } : null;
  }
  const [f] = await browserPick(VIDEO_EXT.map((e) => '.' + e).join(',') + ',video/*', false);
  return f ? { name: f.name, path: null, data: await f.arrayBuffer() } : null;
}

export async function readFile(path) {
  const u8 = await studio.readFile(path);
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

export async function fileExists(path) {
  return studio ? studio.exists(path) : false;
}

/** Fișiere trase cu mouse-ul în fereastră. */
export async function filesFromDrop(fileList) {
  const out = [];
  for (const f of Array.from(fileList)) {
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    if (!AUDIO_EXT.includes(ext) && !VIDEO_EXT.includes(ext) && !(f.type || '').startsWith('audio/') && !(f.type || '').startsWith('video/')) continue;
    const path = studio ? studio.getPathForFile(f) : null;
    out.push({ name: f.name, path: path || null, data: await f.arrayBuffer() });
  }
  return out;
}

// ---------- proiecte ----------
export async function openProjectFile() {
  if (studio) return studio.openProjectDialog();
  const [f] = await browserPick('.smproj,application/json', false);
  if (!f) return null;
  return { path: null, text: await f.text(), name: f.name };
}

/**
 * Salvează proiectul. `buildText(path)` primește calea finală (ca să poată scrie căi relative).
 * Întoarce calea (sau 'download' în browser), ori null dacă s-a renunțat.
 */
export async function saveProjectFile(buildText, currentPath, defaultName, saveAs) {
  const name = defaultName.endsWith('.smproj') ? defaultName : defaultName + '.smproj';
  if (studio) {
    const p = !saveAs && currentPath ? currentPath : await studio.chooseSavePath({ defaultName: name, kind: 'project' });
    if (!p) return null;
    await studio.writeText(p, buildText(p));
    return p;
  }
  downloadBlob(new Blob([buildText(null)], { type: 'application/json' }), name);
  return 'download';
}

// ---------- teme (1.46, Atelierul de teme) ----------
/** Salvează o temă ca fișier `.smtheme` (text JSON). Întoarce calea, 'download' în browser, sau null. */
export async function saveThemeFile(text, defaultName) {
  const name = /\.smtheme$/i.test(defaultName) ? defaultName : `${defaultName}.smtheme`;
  if (studio) {
    const p = await studio.chooseSavePath({ defaultName: name, kind: 'theme' });
    if (!p) return null;
    await studio.writeText(p, text);
    return p;
  }
  downloadBlob(new Blob([text], { type: 'application/json' }), name);
  return 'download';
}

/**
 * Alege fișiere de temă: .smtheme, .json sau o arhivă .zip cu teme (1.51.2), unul sau mai multe.
 * Întoarce [{name, bytes: Uint8Array}] (gol dacă ai renunțat); fișierele prea mari sunt lăsate deoparte.
 */
export async function openThemeFiles() {
  const files = await browserPick('.smtheme,.json,.zip,application/json,application/zip', true);
  const out = [];
  for (const f of files) {
    const max = /\.zip$/i.test(f.name) ? 20 * 1024 * 1024 : 256 * 1024;
    if (f.size > max) continue;
    out.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  }
  return out;
}

// ---------- scriere pe bucăți (export) ----------
const MIME = { wav: 'audio/wav', mp3: 'audio/mpeg', flac: 'audio/flac', aiff: 'audio/aiff', opus: 'audio/ogg', raw: 'application/octet-stream', mp4: 'video/mp4', webm: 'video/webm' };

export async function createSink(defaultName, kind) {
  if (studio) {
    const r = await studio.sinkOpen({ defaultName, kind });
    if (!r) return null;
    return {
      path: r.path,
      write: (u8) => studio.sinkWrite(r.id, u8),
      patch: (offset, u8) => studio.sinkPatch(r.id, offset, u8),
      close: () => studio.sinkClose(r.id),
      abort: () => studio.sinkAbort(r.id),
    };
  }
  const chunks = [];
  return {
    path: defaultName,
    write: async (u8) => {
      chunks.push(u8.slice());
    },
    /** rescrie octeți deja scriși (de ex. amprenta MD5 din antetul FLAC) */
    patch: async (offset, u8) => {
      let at = 0;
      for (const c of chunks) {
        const a = Math.max(offset, at);
        const b = Math.min(offset + u8.length, at + c.length);
        if (a < b) c.set(u8.subarray(a - offset, b - offset), a - at);
        at += c.length;
      }
    },
    close: async () => {
      downloadBlob(new Blob(chunks, { type: MIME[kind] || 'application/octet-stream' }), defaultName);
    },
    abort: async () => {
      chunks.length = 0;
    },
  };
}

/** „Salvează”: rescrie fișierul de la `path` (în program, printr-un fișier temporar; în browser, o descărcare). */
export async function createSinkReplace(path, kind) {
  if (studio) {
    const r = await studio.sinkOpenReplace(path);
    return {
      path: r.path,
      write: (u8) => studio.sinkWrite(r.id, u8),
      patch: (offset, u8) => studio.sinkPatch(r.id, offset, u8),
      close: () => studio.sinkClose(r.id),
      abort: () => studio.sinkAbort(r.id),
    };
  }
  const s = await createSink(basename(path), kind);
  return { ...s, path };
}

/** Un folder ales de tine (procesare în serie). În browser (teste) fișierele se descarcă. */
export async function pickFolder(title) {
  if (studio) return studio.pickFolder(title);
  return _t('Descărcări');
}

/** Un fișier nou în folderul ales (fără dialog; dacă numele există, se adaugă „ (2)”). */
export async function createSinkIn(dir, name, kind) {
  if (studio) {
    const r = await studio.sinkOpenIn({ dir, name });
    return {
      path: r.path,
      write: (u8) => studio.sinkWrite(r.id, u8),
      patch: (offset, u8) => studio.sinkPatch(r.id, offset, u8),
      close: () => studio.sinkClose(r.id),
      abort: () => studio.sinkAbort(r.id),
    };
  }
  const s = await createSink(name, kind);
  return { ...s, path: joinPath(dir, name) };
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// ---------- înregistrări ----------
export const recordingsDefaultDir = () => (studio ? studio.recDefaultDir() : Promise.resolve(null));

/** Un fișier WAV nou, scris în timp ce se înregistrează. În browser (teste) întoarce null. */
export async function recordingSink(dir, base, channels, sampleRate, bits = 24) {
  if (!studio || !dir) return null;
  const r = await studio.recOpen({ dir, base, channels, sampleRate, bits });
  return {
    path: r.path,
    write: (u8) => studio.sinkWrite(r.id, u8),
    close: () => studio.sinkClose(r.id),
    abort: () => studio.sinkAbort(r.id),
  };
}

// ---------- copiile de siguranță (salvare automată în Editor), câte una pentru fiecare fișier ----------
export async function recoverySink(slot = 0) {
  if (!studio) return null;
  const r = await studio.recoverySinkOpen(slot);
  return {
    path: r.path,
    write: (u8) => studio.sinkWrite(r.id, u8),
    close: () => studio.sinkClose(r.id),
    abort: () => studio.sinkAbort(r.id),
  };
}
export const recoveryWriteMeta = (slot, meta) => (studio ? studio.recoveryWriteMeta(slot, meta) : Promise.resolve(false));
/** Lista copiilor găsite: [{slot, name, path, savedAt, sampleRate, length, markers}]. */
export const recoveryCheck = () => (studio ? studio.recoveryCheck() : Promise.resolve([]));
export async function recoveryRead(slot = 0) {
  const u8 = await studio.recoveryRead(slot);
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}
/** Fără `slot` se șterg toate copiile (la închiderea normală a programului). */
export const recoveryClear = (slot) => (studio ? studio.recoveryClear(slot) : Promise.resolve(false));

/** Citește un proiect după cale (pentru lista de proiecte recente). */
export async function readProjectPath(path) {
  const u8 = await studio.readFile(path);
  return { path, text: new TextDecoder().decode(u8) };
}

/** Citește un fișier audio după cale (pentru lista de fișiere recente). */
export async function readAudioPath(path) {
  return { name: basename(path), path, data: await readFile(path) };
}

// ---------- fereastră ----------
/** Procesul principal (dialogurile sistemului, folderul de înregistrări) folosește aceeași limbă. */
export function setLanguage(l) {
  if (studio && studio.setLanguage) studio.setLanguage(l);
}

/** Iconița din bara de activități (1.14.2, de probă): există doar în programul desktop. */
export const hasTaskbar = () => !!(studio && studio.taskbarIcon);
export function taskbarIcon(dataUrl) {
  if (studio && studio.taskbarIcon) studio.taskbarIcon(dataUrl);
}
export function taskbarProgress(f) {
  if (studio && studio.taskbarProgress) studio.taskbarProgress(f);
}

export function setWindowTitle(title) {
  document.title = title;
  if (studio) studio.setTitle(title);
}

export function onCloseRequest(handler) {
  if (studio) studio.onCloseRequest(handler);
  else
    window.addEventListener('beforeunload', (e) => {
      if (handler.isDirty && handler.isDirty()) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
}

export function closeWindowNow() {
  if (studio) studio.closeNow();
}
