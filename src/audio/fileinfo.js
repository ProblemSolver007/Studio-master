// Ce fel de fișier am deschis (formatul, biții, rata), citit din antet: ca „Salvează” să-l rescrie la fel.
import { isAiff, readExt80 } from './encoders/aiff.js';

const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';

/** Formatul în care „Salvează” poate rescrie fișierul (după extensie), sau null. */
export function savableFormat(name) {
  const e = extOf(name);
  if (e === 'wav' || e === 'wave') return 'wav';
  if (e === 'aif' || e === 'aiff' || e === 'aifc') return 'aiff';
  if (e === 'flac') return 'flac';
  if (e === 'mp3') return 'mp3';
  if (e === 'opus') return 'opus';
  return null;
}

/**
 * {format, bits, rate, float} din primii octeți ai fișierului (WAV, AIFF, FLAC); pentru celelalte doar formatul.
 * bytes: Uint8Array sau ArrayBuffer (nu se modifică).
 */
export function audioFileInfo(bytes, name) {
  const u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(u.buffer, u.byteOffset, u.byteLength);
  const tag = (o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  const info = { format: savableFormat(name), bits: null, rate: null, float: false };
  try {
    if (u.length >= 12 && tag(0) === 'RIFF' && tag(8) === 'WAVE') {
      for (let p = 12; p + 8 <= u.length; ) {
        const id = tag(p);
        const size = v.getUint32(p + 4, true);
        if (id === 'fmt ') {
          let fmt = v.getUint16(p + 8, true);
          info.channels = v.getUint16(p + 10, true);
          info.rate = v.getUint32(p + 12, true);
          info.bits = v.getUint16(p + 22, true);
          if (fmt === 0xfffe && size >= 26) fmt = v.getUint16(p + 32, true); // WAVE_FORMAT_EXTENSIBLE
          info.float = fmt === 3;
          break;
        }
        p += 8 + size + (size & 1);
      }
    } else if (isAiff(u)) {
      for (let p = 12; p + 8 <= u.length; ) {
        const id = tag(p);
        const size = v.getUint32(p + 4);
        if (id === 'COMM') {
          info.channels = v.getInt16(p + 8);
          info.bits = v.getInt16(p + 14);
          info.rate = Math.round(readExt80(v, p + 16));
          break;
        }
        p += 8 + size + (size & 1);
      }
    } else if (u.length >= 26 && tag(0) === 'fLaC') {
      // STREAMINFO: rata pe 20 de biți de la octetul 18, apoi canalele (3 biți) și biții (5 biți)
      const w = v.getUint32(18);
      info.rate = w >>> 12;
      info.channels = ((w >>> 9) & 7) + 1;
      info.bits = ((w >>> 4) & 31) + 1;
    }
  } catch {
    /* antet ciudat: rămâne doar formatul */
  }
  return info;
}

/**
 * Opțiunile pentru `writeBuffer` cu care „Salvează” rescrie fișierul în formatul lui: biții și rata originale
 * (dacă se pot scrie), restul din setările ultimei salvări.
 */
export function saveOptions(info, settings, srcRate) {
  const f = info && info.format;
  if (!f) return null;
  const rate = info.rate && info.rate >= 8000 && info.rate <= 192000 ? info.rate : srcRate;
  const dither = settings.dither !== false;
  if (f === 'wav') {
    const bits = info.float || info.bits === 32 ? 32 : info.bits === 24 ? 24 : info.bits === 16 ? 16 : info.bits > 16 ? 24 : 16;
    return { format: 'wav', bits, rate, dither };
  }
  if (f === 'aiff' || f === 'flac') return { format: f, bits: info.bits > 16 ? 24 : 16, rate, dither };
  if (f === 'mp3') return { format: 'mp3', kbps: settings.mp3Kbps || 192, rate: 0 };
  if (f === 'opus') return { format: 'opus', kbps: settings.opusKbps || 128, rate: 48000 };
  return null;
}
