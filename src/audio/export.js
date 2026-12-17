// Exportul (WAV, AIFF, FLAC, MP3, Opus), pentru proiectul multitrack și pentru editorul pe un fișier.
// Datele se scriu pe bucăți într-un „sink” (fișierul ales de utilizator), fără să țină toată emisiunea
// în memorie. Drumul fiecărei bucăți: volum → altă rată de eșantionare (dacă s-a cerut) → biți (cu dither) → format.

import { forEachMixBlock, measureMixPeak } from './mixer.js';
import { wavHeader } from './wav.js';
import { Mp3Encoder, MP3_RATES, MP3_BITRATES } from './mp3.js';
import { projectDuration } from '../state/project.js';
import { makeYield } from './util.js';
import { bufferedSink } from './sink.js';

export { bufferedSink };
import { wavMarkerChunks } from './markers.js';
import { Resampler } from './resample.js';
import { Quantizer, toPcm } from './quantize.js';
import { FlacEncoder } from './encoders/flac.js';
import { aiffHeader, aiffTail } from './encoders/aiff.js';
import { OpusOggEncoder, OPUS_RATE, OPUS_BITRATES, opusAvailable } from './encoders/opus.js';
import { _t } from '../i18n.js';

const BLOCK = 65536;

export const NORMALIZE_TARGET = Math.pow(10, -1 / 20); // -1 dBFS

/** Formatele de salvare: extensia, biții sau debitele posibile, ratele acceptate. */
export const FORMATS = {
  wav: { label: 'WAV', ext: 'wav', bits: [16, 24, 32], lossless: true, markers: true },
  aiff: { label: 'AIFF', ext: 'aiff', bits: [16, 24], lossless: true },
  flac: { label: 'FLAC', ext: 'flac', bits: [16, 24], lossless: true },
  mp3: { label: 'MP3', ext: 'mp3', kbps: MP3_BITRATES, rates: MP3_RATES },
  opus: { label: 'Opus', ext: 'opus', kbps: OPUS_BITRATES, rates: [OPUS_RATE] },
  // 1.28: eșantioanele goale, fără antet (little-endian; 32 de biți = virgulă mobilă)
  raw: { label: 'PCM', ext: 'raw', bits: [16, 24, 32], lossless: true },
};

/** Ratele din care se poate alege la salvare. */
export const RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000];

export function formatAvailable(format) {
  return format === 'opus' ? opusAvailable() : !!FORMATS[format];
}

/** Rata la care se scrie: cea cerută (sau a sursei), mutată pe cea mai apropiată acceptată de format. */
export function outputRate(format, srcRate, rate = 0) {
  const want = rate || srcRate;
  const ok = (FORMATS[format] && FORMATS[format].rates) || null;
  if (!ok || ok.includes(want)) return want;
  return ok.reduce((b, r) => (Math.abs(r - want) < Math.abs(b - want) || (Math.abs(r - want) === Math.abs(b - want) && r > b) ? r : b), ok[0]);
}

export function projectFrames(project) {
  return Math.ceil(projectDuration(project) * project.sampleRate);
}

/** [primul cadru, câte cadre] pentru tot proiectul sau doar pentru o selecție [a, b] în secunde. */
export function frameRange(project, range) {
  const sr = project.sampleRate;
  if (!range) return [0, projectFrames(project)];
  const a = Math.max(0, Math.round(range[0] * sr));
  const b = Math.max(a, Math.round(range[1] * sr));
  return [a, b - a];
}

/** Pasul 1: vârful mixului (pentru normalizare și pentru avertizarea de distorsiune). */
export function analyzeProject(project, { masterDb = 0, onProgress, signal, range = null } = {}) {
  const [first, n] = frameRange(project, range);
  return measureMixPeak(project, n, { masterDb, onProgress, signal, blockSize: BLOCK, startFrame: first });
}

/**
 * Mixdown: tot mixul (sau doar `range`) într-un buffer stereo în memorie, pentru Editor.
 * Întoarce {channels: [L, R], peak}. Sună exact ca exportul (același mixer, fără normalizare).
 */
export async function mixdownProject(project, { masterDb = 0, range = null, onProgress, signal } = {}) {
  const [first, total] = frameRange(project, range);
  const L = new Float32Array(total);
  const R = new Float32Array(total);
  let peak = 0;
  const breathe = makeYield();
  await forEachMixBlock(
    project,
    total,
    BLOCK,
    async (l, r, n, start) => {
      L.set(l.subarray(0, n), start);
      R.set(r.subarray(0, n), start);
      for (let i = 0; i < n; i++) {
        const a = Math.abs(l[i]);
        const b = Math.abs(r[i]);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
      }
      if (onProgress) onProgress((start + n) / total);
      await breathe();
    },
    { masterDb, signal, startFrame: first },
  );
  breathe.close();
  return { channels: [L, R], peak };
}

/**
 * Un „scriitor” pentru formatul ales. push(canale, n, start) primește sunetul la rata sursei;
 * finish() scrie coada (și completează antetul unde e nevoie). Markerele (în cadre) se păstrează doar în WAV.
 */
export async function openWriter({ format, bits = 16, kbps = 192, rate = 0, dither = false, gain = 1, srcRate, channels, totalFrames, sink, markers = null, playlist = null }) {
  sink = bufferedSink(sink);
  const info = FORMATS[format];
  if (!info) throw new Error(_t("Format necunoscut: {0}", format));
  const nch = format === 'mp3' || format === 'opus' ? Math.min(2, channels) : channels;
  const outRate = outputRate(format, srcRate, rate);
  const rs = outRate !== srcRate ? new Resampler(srcRate, outRate, nch, totalFrames) : null;
  const outTotal = rs ? rs.outTotal : totalFrames;
  if (info.bits && !info.bits.includes(bits)) bits = info.bits.includes(24) && bits > 24 ? 24 : 16;
  const quant = bits < 32 ? new Quantizer(bits, dither) : null;
  let enc = null;
  let tail = null; // ce se scrie după date (WAV: markerele; AIFF: octetul de umplere)
  const ratio = outRate / srcRate;

  if (format === 'wav') {
    const ms = markers && markers.length ? (rs ? markers.map((m) => ({ ...m, pos: Math.round(m.pos * ratio), end: m.end == null ? m.end : Math.round(m.end * ratio) })) : markers) : null;
    const extra = ms ? wavMarkerChunks(ms, playlist) : new Uint8Array(0);
    const dataSize = outTotal * nch * (bits / 8);
    // un bloc RIFF cu lungime impară primește un octet de umplere (1.29.1: și fără markere după el, cum cere standardul
    // și cum face scrierea înregistrărilor; înainte doar când urmau markerele) — apare la 24 de biți mono cu cadre impare
    const pad = dataSize % 2 ? 1 : 0;
    await sink.write(wavHeader(outTotal, nch, outRate, bits, pad + extra.length));
    if (pad || extra.length) tail = pad ? concat(new Uint8Array(1), extra) : extra;
  } else if (format === 'aiff') {
    await sink.write(aiffHeader(outTotal, nch, outRate, bits));
    tail = aiffTail(outTotal, nch, bits);
  } else if (format === 'flac') {
    enc = new FlacEncoder({ channels: nch, sampleRate: outRate, bits, totalFrames: outTotal });
    await sink.write(enc.header());
  } else if (format === 'mp3') {
    enc = new Mp3Encoder({ channels: nch, sampleRate: outRate, kbps });
    await enc.init();
  } else if (format === 'opus') {
    enc = new OpusOggEncoder({ channels: nch, kbps, totalFrames: outTotal, inputRate: srcRate });
    await enc.init();
  }
  const mp3q = format === 'mp3' ? new Quantizer(16, false) : null;

  const scaled = (chs, n, start) => {
    if (gain === 1 && chs.length === nch) return chs.map((c) => c.subarray(start, start + n));
    return Array.from({ length: nch }, (_, c) => {
      const src = chs[Math.min(c, chs.length - 1)];
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = src[start + i] * gain;
      return out;
    });
  };

  const emit = async (chs) => {
    const n = chs[0].length;
    if (!n) return;
    let data = null;
    if (format === 'wav' || format === 'raw') data = toPcm(chs, n, bits, { quant });
    else if (format === 'aiff') data = toPcm(chs, n, bits, { quant, big: true });
    else if (format === 'flac') data = enc.encode(quant.ints(chs, n), n);
    else if (format === 'mp3') {
      const ints = mp3q.ints(chs, n).map((a) => Int16Array.from(a));
      data = await enc.encode(ints[0], nch === 2 ? ints[1] : null);
    } else if (format === 'opus') data = await enc.encode(chs, n);
    if (data && data.length) await sink.write(data);
  };

  return {
    outRate,
    outTotal,
    bits,
    async push(chs, n, start = 0) {
      const piece = scaled(chs, n, start);
      await emit(rs ? rs.push(piece, n) : piece);
    },
    async finish() {
      if (rs) await emit(rs.flush());
      if (format === 'flac') {
        const last = enc.finish();
        if (last.length) await sink.write(last);
        if (sink.patch) for (const p of enc.patches()) await sink.patch(p.offset, p.bytes);
      } else if (format === 'mp3' || format === 'opus') {
        const last = format === 'mp3' ? await enc.flush() : await enc.finish();
        if (last && last.length) await sink.write(last);
      }
      if (tail && tail.length) await sink.write(tail);
      this.close();
      await sink.close();
    },
    close() {
      if (enc && enc.terminate) enc.terminate();
    },
  };
}

/** Pasul 2: scrie mixul. range: [a, b] în secunde (opțional). */
export async function writeProject(project, { format, bits = 16, kbps = 192, rate = 0, dither = false, gain = 1, masterDb = 0, range = null, sink, onProgress, signal }) {
  const [first, total] = frameRange(project, range);
  const w = await openWriter({ format, bits, kbps, rate, dither, gain, srcRate: project.sampleRate, channels: 2, totalFrames: total, sink });
  const breathe = makeYield();
  try {
    await forEachMixBlock(
      project,
      total,
      BLOCK,
      async (L, R, n, start) => {
        await w.push([L, R], n, 0);
        if (onProgress) onProgress((start + n) / total);
        await breathe();
      },
      { masterDb, signal, startFrame: first },
    );
    await w.finish();
  } finally {
    w.close();
    breathe.close();
  }
}

/** Salvează un singur buffer (Editorul). În WAV se păstrează și markerele (în cadre). */
export async function writeBuffer(buf, { format, bits = 16, kbps = 192, rate = 0, dither = false, gain = 1, sink, onProgress, signal, markers = null, playlist = null }) {
  const total = buf.length;
  const w = await openWriter({ format, bits, kbps, rate, dither, gain, srcRate: buf.sampleRate, channels: buf.channels.length, totalFrames: total, sink, markers, playlist });
  const breathe = makeYield();
  try {
    for (let s = 0; s < total; s += BLOCK) {
      if (signal && signal.aborted) throw new DOMException(_t('Anulat'), 'AbortError');
      const n = Math.min(BLOCK, total - s);
      await w.push(buf.channels, n, s);
      if (onProgress) onProgress((s + n) / total);
      await breathe();
    }
    await w.finish();
  } finally {
    w.close();
    breathe.close();
  }
}

/** Ce primește fișierul, în cuvinte (pentru mesaje): „FLAC 24 de biți, 44 100 Hz”. */
export function describeFormat({ format, bits, kbps, rate }) {
  const info = FORMATS[format];
  if (!info) return format;
  const hz = rate ? `, ${String(rate).replace(/\B(?=(\d{3})+$)/g, ' ')} Hz` : '';
  if (info.kbps) return `${info.label} ${kbps} kbps${hz}`;
  return `${info.label} ${bits === 32 ? _t('32 de biți virgulă mobilă') : _t("{0} de biți", bits)}${hz}`;
}

function concat(a, b) {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
