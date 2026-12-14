// PCM brut (1.28, ca „PCM Raw Data” din Cool Edit Pro): eșantioanele fără niciun antet. La deschidere spui tu rata,
// felul eșantioanelor, canalele, ordinea octeților și câți octeți de la început să sară. Funcții pure (testate în v128).

import { makeBuffer } from './editops.js';

/** Felurile de eșantioane: octeți pe eșantion. */
export const RAW_KINDS = { u8: 1, s8: 1, s16: 2, s24: 3, s32: 4, f32: 4 };
export const RAW_EXT = ['raw', 'pcm', 'sam'];
export const isRawName = (name) => RAW_EXT.includes(String(name || '').split('.').pop().toLowerCase());

/** Câte cadre (eșantioane pe canal) încap în `bytes` octeți. */
export function rawFrames(bytes, { kind = 's16', channels = 2, offset = 0 } = {}) {
  const bps = RAW_KINDS[kind] || 2;
  return Math.max(0, Math.floor((bytes - Math.max(0, offset)) / (bps * Math.max(1, channels))));
}

/** Citește PCM brut din `arrayBuffer`: {rate, kind, channels, big (big-endian), offset (octeți săriți)}. */
export function decodeRaw(arrayBuffer, { rate = 44100, kind = 's16', channels = 2, big = false, offset = 0 } = {}) {
  const nch = Math.max(1, Math.min(8, Math.round(channels)));
  const bps = RAW_KINDS[kind];
  if (!bps) throw new Error(kind);
  const off = Math.max(0, Math.round(offset));
  const n = rawFrames(arrayBuffer.byteLength, { kind, channels: nch, offset: off });
  const v = new DataView(arrayBuffer, off);
  const le = !big;
  const chs = Array.from({ length: nch }, () => new Float32Array(n));
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      let s;
      if (kind === 'u8') s = (v.getUint8(o) - 128) / 128;
      else if (kind === 's8') s = v.getInt8(o) / 128;
      else if (kind === 's16') s = v.getInt16(o, le) / 32768;
      else if (kind === 's24') {
        const b0 = v.getUint8(o);
        const b1 = v.getUint8(o + 1);
        const b2 = v.getUint8(o + 2);
        let x = le ? b0 | (b1 << 8) | (b2 << 16) : b2 | (b1 << 8) | (b0 << 16);
        if (x & 0x800000) x -= 0x1000000;
        s = x / 8388608;
      } else if (kind === 's32') s = v.getInt32(o, le) / 2147483648;
      else s = v.getFloat32(o, le);
      chs[c][i] = Number.isFinite(s) ? s : 0;
      o += bps;
    }
  }
  return makeBuffer(Math.max(1000, Math.min(384000, Math.round(rate))), chs);
}
