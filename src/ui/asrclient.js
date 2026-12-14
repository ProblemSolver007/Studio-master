// Legătura cu recunoașterea vorbirii (1.34): în program merge prin procesul principal (asr.js, whisper.cpp); în
// browser (doar la teste) prin `window.__asrStub`, care întoarce cuvinte pregătite dinainte.

import { ASR_RATE } from '../audio/showclean.js';
import { resampleAll } from '../audio/resample.js';

const studio = typeof window !== 'undefined' ? window.studio : undefined;
const stub = () => (typeof window !== 'undefined' ? window.__asrStub : null);
const listeners = new Set();
if (studio && studio.onAsrProgress) studio.onAsrProgress((m) => listeners.forEach((f) => f(m)));

export const asrAvailable = () => !!((studio && studio.asrStatus) || stub());

/** {model: {name, size, ready}, cpu, gpuBin, threads, busy} */
export async function asrStatus() {
  if (stub()) return stub().status();
  if (!studio || !studio.asrStatus) return null;
  return studio.asrStatus();
}

/** Descarcă modelul; `onProgress({done, total})`. Întoarce null dacă a fost oprit. */
export async function asrDownload(onProgress) {
  if (stub()) return stub().download(onProgress);
  const f = (m) => m.kind === 'download' && onProgress && onProgress(m);
  listeners.add(f);
  try {
    return await studio.asrDownload();
  } finally {
    listeners.delete(f);
  }
}

export function asrCancel() {
  if (stub()) return stub().cancel && stub().cancel();
  if (studio && studio.asrCancel) return studio.asrCancel();
  return null;
}

/** Sunetul unui fișier (canale, rată) → mono la 16 kHz (media canalelor). */
export function toAsrMono(chs, sr) {
  const n = chs[0].length;
  let mono = chs[0];
  if (chs.length > 1) {
    mono = new Float32Array(n);
    for (const c of chs) for (let i = 0; i < n; i++) mono[i] += c[i] / chs.length;
  }
  return sr === ASR_RATE ? Float32Array.from(mono) : resampleAll([mono], sr, ASR_RATE)[0];
}

/**
 * Recunoaște vorbirea din `x` (16 kHz, mono). `onProgress(f, info)` (f = 0…1; info.gpu = placa video folosită).
 * Întoarce {words, segments, gpu, seconds, model, lang} sau null dacă a fost oprită.
 */
export async function transcribe(x, { lang = 'ro', useGpu = true, onProgress } = {}) {
  if (stub()) return stub().transcribe(x, { lang, onProgress });
  const id = await studio.asrWavOpen({ sampleRate: ASR_RATE });
  const CH = 1 << 20;
  const pcm = new Int16Array(Math.min(CH, x.length));
  for (let s = 0; s < x.length; s += CH) {
    const e = Math.min(x.length, s + CH);
    const out = e - s === pcm.length ? pcm : new Int16Array(e - s);
    for (let i = s; i < e; i++) {
      const v = Math.max(-1, Math.min(1, x[i]));
      out[i - s] = v < 0 ? v * 32768 : v * 32767;
    }
    await studio.asrWavWrite(id, new Uint8Array(out.buffer, 0, out.byteLength));
    if (onProgress) onProgress(0, { stage: 'prepare', f: e / x.length });
  }
  const wav = await studio.asrWavClose(id);
  const f = (m) => m.kind === 'run' && onProgress && onProgress(m.progress, { stage: 'run', gpu: m.gpu });
  listeners.add(f);
  try {
    return await studio.asrRun({ wav, lang, useGpu });
  } finally {
    listeners.delete(f);
  }
}

export async function cacheGet(key) {
  if (stub()) return stub().cache ? stub().cache[key] || null : null;
  return studio && studio.asrCacheGet ? studio.asrCacheGet(key) : null;
}

export async function cachePut(key, data) {
  if (stub()) {
    if (stub().cache) stub().cache[key] = data;
    return true;
  }
  return studio && studio.asrCachePut ? studio.asrCachePut(key, data) : false;
}
