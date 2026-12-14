// AIFF (formatul Apple, PCM cu octetul cel mai semnificativ primul): scriere 16/24 biți și citire
// (AIFF și AIFC necomprimat: 8/16/24/32 biți întregi, 32/64 biți virgulă mobilă), fiindcă Chromium nu le deschide.

import { _t } from '../../i18n.js';
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Rata de eșantionare în formatul „extended” pe 80 de biți cerut de AIFF. */
export function ext80(rate) {
  const b = new Uint8Array(10);
  if (!(rate > 0)) return b;
  const e = Math.floor(Math.log2(rate));
  const exp = 16383 + e;
  b[0] = (exp >> 8) & 0x7f;
  b[1] = exp & 0xff;
  const m = rate / 2 ** e; // [1, 2)
  const hi = Math.floor(m * 2 ** 31);
  const lo = Math.floor((m * 2 ** 31 - hi) * 2 ** 32);
  const v = new DataView(b.buffer);
  v.setUint32(2, hi);
  v.setUint32(6, lo);
  return b;
}

export function readExt80(v, o) {
  const exp = v.getUint16(o) & 0x7fff;
  const neg = v.getUint8(o) & 0x80;
  const hi = v.getUint32(o + 2);
  const lo = v.getUint32(o + 6);
  if (!exp && !hi && !lo) return 0;
  const x = (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
  return neg ? -x : x;
}

/** Antetul: FORM/AIFF + COMM + începutul blocului SSND (datele urmează imediat). */
export function aiffHeader(frames, channels, sampleRate, bits) {
  const dataSize = frames * channels * (bits / 8);
  const pad = dataSize & 1;
  const b = new Uint8Array(54);
  const v = new DataView(b.buffer);
  b.set(ascii('FORM'), 0);
  v.setUint32(4, 46 + dataSize + pad);
  b.set(ascii('AIFF'), 8);
  b.set(ascii('COMM'), 12);
  v.setUint32(16, 18);
  v.setInt16(20, channels);
  v.setUint32(22, frames);
  v.setInt16(26, bits);
  b.set(ext80(sampleRate), 28);
  b.set(ascii('SSND'), 38);
  v.setUint32(42, 8 + dataSize);
  v.setUint32(46, 0); // offset
  v.setUint32(50, 0); // block size
  return b;
}

/** Un octet de umplere dacă datele au lungime impară (regula blocurilor IFF). */
export function aiffTail(frames, channels, bits) {
  return (frames * channels * (bits / 8)) & 1 ? new Uint8Array(1) : new Uint8Array(0);
}

export function isAiff(bytes) {
  if (bytes.length < 12) return false;
  const t = String.fromCharCode(...bytes.subarray(0, 4));
  const k = String.fromCharCode(...bytes.subarray(8, 12));
  return t === 'FORM' && (k === 'AIFF' || k === 'AIFC');
}

/** Citește un AIFF/AIFC necomprimat → {sampleRate, frames, channels: Float32Array[]}. */
export function parseAiff(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (!isAiff(bytes)) throw new Error(_t('Nu e un fișier AIFF.'));
  const aifc = tag(8) === 'AIFC';
  let comm = null;
  let ssnd = null;
  let p = 12;
  while (p + 8 <= bytes.length) {
    const id = tag(p);
    const size = v.getUint32(p + 4);
    const body = p + 8;
    if (id === 'COMM') {
      comm = {
        channels: v.getInt16(body),
        frames: v.getUint32(body + 2),
        bits: v.getInt16(body + 6),
        sampleRate: readExt80(v, body + 8),
        kind: aifc && size >= 22 ? tag(body + 18) : 'NONE',
      };
    } else if (id === 'SSND') {
      ssnd = { start: body + 8 + v.getUint32(body), end: Math.min(bytes.length, body + size) };
    }
    p = body + size + (size & 1);
  }
  if (!comm || !ssnd) throw new Error(_t('Fișierul AIFF e incomplet.'));
  const kind = comm.kind;
  let fmt;
  if (kind === 'NONE' || kind === 'twos' || kind === 'in24' || kind === 'in32') fmt = { int: true, little: false };
  else if (kind === 'sowt') fmt = { int: true, little: true };
  else if (kind === 'fl32' || kind === 'FL32') fmt = { float: 32 };
  else if (kind === 'fl64' || kind === 'FL64') fmt = { float: 64 };
  else throw new Error(_t("AIFF comprimat („{0}”) nu poate fi deschis.", kind.trim()));
  const nch = comm.channels;
  const bits = fmt.float || comm.bits;
  const bps = Math.ceil(bits / 8);
  if (!nch || nch < 1 || ![1, 2, 3, 4].includes(bps)) throw new Error(_t('Format AIFF necunoscut.'));
  const frames = Math.min(comm.frames, Math.floor((ssnd.end - ssnd.start) / (bps * nch)));
  const chs = Array.from({ length: nch }, () => new Float32Array(frames));
  let o = ssnd.start;
  const scale = 1 / 2 ** (bps * 8 - 1);
  for (let i = 0; i < frames; i++)
    for (let c = 0; c < nch; c++) {
      let s;
      if (fmt.float === 32) s = v.getFloat32(o, false);
      else if (fmt.float === 64) s = v.getFloat64(o, false);
      else {
        let x = 0;
        if (fmt.little) for (let k = bps - 1; k >= 0; k--) x = x * 256 + bytes[o + k];
        else for (let k = 0; k < bps; k++) x = x * 256 + bytes[o + k];
        const top = 2 ** (bps * 8);
        if (x >= top / 2) x -= top;
        s = x * scale;
      }
      chs[c][i] = s;
      o += bps;
    }
  return { sampleRate: Math.round(comm.sampleRate), frames, channels: chs, bits };
}
