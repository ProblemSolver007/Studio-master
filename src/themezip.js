// Temele dintr-o arhivă .zip (1.51.2): oricine are temele lui strânse într-un .zip le poate importa direct, din
// Atelierul de teme → „Importă…”. Fără bibliotecă în plus: citim cuprinsul arhivei (central directory) și
// despachetăm doar fișierele .smtheme / .json, cu DecompressionStream („deflate-raw”, din Chromium și din Node).
// Arhivele stricate, criptate, ZIP64, prea mari sau „bombele” (care se umflă enorm la despachetare) sunt refuzate.
import { sanitizeCustomTheme } from './ui/theme.js';

/** Cât de mare poate fi un fișier de temă (după despachetare) și câte teme se iau dintr-o arhivă. */
export const THEME_MAX_BYTES = 256 * 1024;
export const ZIP_MAX_BYTES = 20 * 1024 * 1024;
export const ZIP_MAX_THEMES = 100;
const MAX_ENTRIES = 5000;

/** Începe ca o arhivă .zip („PK\x03\x04”, sau „PK\x05\x06” la una goală)? */
export function isZip(u8) {
  return !!u8 && u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && ((u8[2] === 3 && u8[3] === 4) || (u8[2] === 5 && u8[3] === 6));
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/** Despachetează „deflate” fără să lase rezultatul să treacă de `max` octeți (altfel: eroare). */
async function inflateRaw(data, max) {
  const ds = new DecompressionStream('deflate-raw');
  const w = ds.writable.getWriter();
  w.write(data).catch(() => {});
  w.close().catch(() => {});
  const r = ds.readable.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      r.cancel().catch(() => {});
      throw new Error('prea mare');
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Fișierele care pot fi teme: .smtheme și .json, fără folderele / fișierele ascunse ale altor sisteme. */
function looksLikeTheme(name) {
  const n = name.toLowerCase();
  if (n.endsWith('/') || n.startsWith('__macosx/') || n.includes('/__macosx/')) return false;
  const base = n.split('/').pop();
  if (base.startsWith('._')) return false;
  return base.endsWith('.smtheme') || base.endsWith('.json');
}

/**
 * Textele fișierelor-temă dintr-o arhivă .zip: [{name, text}], în ordinea din arhivă.
 * Aruncă o eroare dacă arhiva nu se poate citi deloc; intrările care nu merg (criptate, alt fel de comprimare,
 * prea mari) sunt sărite.
 */
export async function zipThemeTexts(buf) {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (b.length > ZIP_MAX_BYTES) throw new Error('arhivă prea mare');
  // sfârșitul cuprinsului: semnătura 0x06054b50, în ultimii 22 + 65535 de octeți
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (u32(b, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('nu e o arhivă zip');
  const count = u16(b, eocd + 10);
  const cdSize = u32(b, eocd + 12);
  const cdOff = u32(b, eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff || cdOff + cdSize > b.length || count > MAX_ENTRIES) throw new Error('arhivă nesuportată');
  const out = [];
  let p = cdOff;
  for (let i = 0; i < count && out.length < ZIP_MAX_THEMES; i++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new Error('arhivă stricată');
    const flags = u16(b, p + 8);
    const method = u16(b, p + 10);
    const csize = u32(b, p + 20);
    const usize = u32(b, p + 24);
    const nlen = u16(b, p + 28);
    const xlen = u16(b, p + 30);
    const clen = u16(b, p + 32);
    const lho = u32(b, p + 42);
    const nameBytes = b.subarray(p + 46, p + 46 + nlen);
    p += 46 + nlen + xlen + clen;
    let name;
    try {
      name = new TextDecoder('utf-8', { fatal: true }).decode(nameBytes);
    } catch {
      name = new TextDecoder('latin1').decode(nameBytes);
    }
    if (!looksLikeTheme(name)) continue;
    if (flags & 1) continue; // criptată
    if (usize > THEME_MAX_BYTES || csize > THEME_MAX_BYTES || csize === 0xffffffff) continue;
    if (lho + 30 > b.length || u32(b, lho) !== 0x04034b50) continue;
    const start = lho + 30 + u16(b, lho + 26) + u16(b, lho + 28);
    if (start + csize > b.length) continue;
    const data = b.subarray(start, start + csize);
    let raw;
    try {
      if (method === 0) raw = data;
      else if (method === 8) raw = await inflateRaw(data, THEME_MAX_BYTES);
      else continue;
    } catch {
      continue;
    }
    let text = new TextDecoder('utf-8').decode(raw);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    out.push({ name, text });
  }
  return out;
}

/**
 * Temele din fișierele alese la „Importă…” (.smtheme, .json sau .zip, unul sau mai multe): {themes, zip}.
 * `files` = [{name, bytes: Uint8Array}]. Fiecare temă trece prin sanitizeCustomTheme (doar culori și setări
 * cunoscute); aceeași temă (același nume și aceleași părți) se ia o singură dată. `zip` = a fost măcar o arhivă.
 */
export async function themesFromFiles(files) {
  const themes = [];
  const seen = new Set();
  let zip = false;
  const add = (text) => {
    let x = null;
    try {
      x = sanitizeCustomTheme(JSON.parse(text));
    } catch {
      x = null;
    }
    if (!x) return;
    const key = JSON.stringify([x.name, x.parts]);
    if (seen.has(key) || themes.length >= ZIP_MAX_THEMES) return;
    seen.add(key);
    themes.push({ name: x.name, parts: x.parts });
  };
  for (const f of files || []) {
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes || 0);
    if (isZip(bytes) || /\.zip$/i.test(f.name || '')) {
      zip = true;
      let list = [];
      try {
        list = await zipThemeTexts(bytes);
      } catch {
        list = [];
      }
      for (const e of list) add(e.text);
    } else if (bytes.length <= THEME_MAX_BYTES) {
      add(new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''));
    }
  }
  return { themes, zip };
}
