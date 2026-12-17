// Scrierea fișierelor WAV (PCM 16 sau 24 de biți).

import { _t } from '../i18n.js';
/** bits = 16, 24 sau 32 (32 = virgulă mobilă, fără pierderi, păstrează și vârfurile peste 100%). */
/** extraBytes = blocuri scrise după date (de ex. markerele), incluse în lungimea RIFF. */
export function wavHeader(numFrames, numChannels, sampleRate, bits, extraBytes = 0) {
  const bytesPerSample = bits / 8;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buf = new ArrayBuffer(44);
  const v = new DataView(buf);
  const str = (o, s) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataSize + extraBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, bits === 32 ? 3 : 1, true); // 1 = PCM, 3 = virgulă mobilă
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bits, true);
  str(36, 'data');
  v.setUint32(40, dataSize, true);
  return new Uint8Array(buf);
}

/** Transformă canalele float (-1..1) în PCM intercalat. `gain` se aplică înainte de limitare. */
export function floatToPcm(channels, frames, bits, gain = 1, startIndex = 0) {
  const nch = channels.length;
  const bps = bits / 8;
  const out = new Uint8Array(frames * nch * bps);
  const v = new DataView(out.buffer);
  let o = 0;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < nch; c++) {
      let s = channels[c][startIndex + i] * gain;
      if (bits === 32) {
        v.setFloat32(o, s, true);
        o += 4;
        continue;
      }
      if (s > 1) s = 1;
      else if (s < -1) s = -1;
      if (bits === 16) {
        v.setInt16(o, s < 0 ? Math.round(s * 32768) : Math.round(s * 32767), true);
        o += 2;
      } else {
        let x = s < 0 ? Math.round(s * 8388608) : Math.round(s * 8388607);
        if (x < 0) x += 0x1000000;
        v.setUint8(o, x & 0xff);
        v.setUint8(o + 1, (x >> 8) & 0xff);
        v.setUint8(o + 2, (x >> 16) & 0xff);
        o += 3;
      }
    }
  }
  return out;
}

/** Float -> Int16 (pentru encoderul MP3). */
export function floatToInt16(src, frames, gain = 1, startIndex = 0) {
  const out = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let s = src[startIndex + i] * gain;
    if (s > 1) s = 1;
    else if (s < -1) s = -1;
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

/**
 * 1.50: citirea rapidă a unui WAV obișnuit (PCM pe 16 sau 24 de biți, sau virgulă mobilă pe 32), direct în tablourile
 * date de `alloc(canale, cadre)` — fără decodorul browserului, care pentru o oră de sunet are nevoie de câteva secunde.
 * Valorile sunt exact cele ale decodorului din Chromium (verificat pe toate cele 65 536 de valori pe 16 biți): la 16 biți
 * negativele × 1/32768 și pozitivele × fround(1/32767); la 24 de biți x / 8388608. null = alt fel de WAV
 * (8 biți, comprimat, mai mult de 2 canale…): atunci se folosește decodorul browserului, ca până acum.
 * Întoarce {sampleRate, frames, channels} sau null.
 */
export function wavInfo(bytes) {
  if (bytes.length < 44) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let p = 12;
  let fmt = null;
  while (p + 8 <= bytes.length) {
    const id = tag(p);
    const size = v.getUint32(p + 4, true);
    if (id === 'fmt ' && size >= 16) {
      let code = v.getUint16(p + 8, true);
      if (code === 0xfffe && size >= 40) code = v.getUint16(p + 32, true); // WAVE_FORMAT_EXTENSIBLE: primii 2 octeți din GUID
      fmt = { code, channels: v.getUint16(p + 10, true), sampleRate: v.getUint32(p + 12, true), bits: v.getUint16(p + 22, true), align: v.getUint16(p + 20, true) };
    } else if (id === 'data') {
      if (!fmt) return null;
      const ok = (fmt.code === 1 && (fmt.bits === 16 || fmt.bits === 24)) || (fmt.code === 3 && fmt.bits === 32);
      if (!ok || fmt.channels < 1 || fmt.channels > 2 || fmt.align !== (fmt.bits / 8) * fmt.channels) return null;
      const start = p + 8;
      const avail = bytes.length - start;
      const n = size === 0 || size === 0xffffffff || size > avail ? avail : size; // înregistrări neterminate: cât e
      return { ...fmt, dataStart: start, frames: Math.floor(n / fmt.align) };
    }
    if (size > bytes.length) return null;
    p += 8 + size + (size & 1);
  }
  return null;
}

let LUT16 = null;

/**
 * Datele unui WAV citit de `wavInfo`, în `chans` (Float32Array, câte unul pe canal, de lungime `info.frames`).
 * `step` (opțional): chemată între bucăți, ca fereastra să nu înghețe la fișierele lungi.
 */
export async function wavSamples(bytes, info, chans, step = null) {
  const nch = info.channels;
  const n = info.frames;
  const o0 = bytes.byteOffset + info.dataStart;
  const PIECE = 1 << 20; // cadre pe bucată
  if (info.bits === 16) {
    // un tabel cu toate cele 65 536 de valori (fără ramificare pe semn în buclă: de ~3 ori mai repede)
    if (!LUT16) {
      LUT16 = new Float32Array(65536);
      const kn = 1 / 32768;
      const kp = Math.fround(1 / 32767);
      for (let x = -32768; x < 32768; x++) LUT16[x + 32768] = x < 0 ? x * kn : x * kp;
    }
    const L = LUT16;
    // aliniat la 2 octeți: direct ca Int16Array; altfel o copie (antet ciudat)
    const src = o0 % 2 === 0 ? new Int16Array(bytes.buffer, o0, n * nch) : new Int16Array(bytes.slice(info.dataStart, info.dataStart + n * nch * 2).buffer);
    for (let s0 = 0; s0 < n; s0 += PIECE) {
      const s1 = Math.min(n, s0 + PIECE);
      for (let c = 0; c < nch; c++) {
        const d = chans[c];
        for (let i = s0, k = s0 * nch + c; i < s1; i++, k += nch) d[i] = L[src[k] + 32768];
      }
      if (step) await step();
    }
  } else if (info.bits === 32) {
    const src = o0 % 4 === 0 ? new Float32Array(bytes.buffer, o0, n * nch) : new Float32Array(bytes.slice(info.dataStart, info.dataStart + n * nch * 4).buffer);
    for (let s0 = 0; s0 < n; s0 += PIECE) {
      const s1 = Math.min(n, s0 + PIECE);
      for (let c = 0; c < nch; c++) {
        const d = chans[c];
        for (let i = s0, k = s0 * nch + c; i < s1; i++, k += nch) d[i] = src[k];
      }
      if (step) await step();
    }
  } else {
    for (let s0 = 0; s0 < n; s0 += PIECE) {
      const s1 = Math.min(n, s0 + PIECE);
      for (let c = 0; c < nch; c++) {
        const d = chans[c];
        for (let i = s0, o = info.dataStart + (s0 * nch + c) * 3; i < s1; i++, o += nch * 3) d[i] = (((bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16)) << 8) >> 8) / 8388608;
      }
      if (step) await step();
    }
  }
}

/** Citește un WAV PCM 16/24 biți (folosit la teste). */
export function parseWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error(_t('Nu e WAV'));
  let p = 12;
  let fmt = null;
  while (p + 8 <= v.byteLength) {
    const id = tag(p);
    const size = v.getUint32(p + 4, true);
    if (id === 'fmt ') {
      fmt = {
        channels: v.getUint16(p + 10, true),
        sampleRate: v.getUint32(p + 12, true),
        bits: v.getUint16(p + 22, true),
      };
    } else if (id === 'data') {
      const bps = fmt.bits / 8;
      const frames = Math.floor(size / (bps * fmt.channels));
      const chans = Array.from({ length: fmt.channels }, () => new Float32Array(frames));
      let o = p + 8;
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < fmt.channels; c++) {
          let s;
          if (fmt.bits === 16) {
            s = v.getInt16(o, true) / 32768;
            o += 2;
          } else if (fmt.bits === 32) {
            s = v.getFloat32(o, true);
            o += 4;
          } else {
            let x = v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
            if (x & 0x800000) x -= 0x1000000;
            s = x / 8388608;
            o += 3;
          }
          chans[c][i] = s;
        }
      }
      return { ...fmt, frames, channels: chans, numChannels: fmt.channels };
    }
    p += 8 + size + (size & 1);
  }
  throw new Error(_t('WAV fără date'));
}
