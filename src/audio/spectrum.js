// Analiza de frecvență: spectrul unei bucăți de sunet (FFT cu fereastră Hann).
// Folosită de vederea spectrală din Editor și de fereastra „Analiză de frecvență”.
// Nivelurile sunt în dBFS: un sinus la volum maxim (vârf 100%) apare la 0 dB.

import { fft } from './fx/denoise.js';
import { _t } from '../i18n.js';

const winCache = new Map();
/** Fereastra: 'hann' (analiza de frecvență) sau 'bh' (Blackman-Harris, pentru vederea spectrală: se „scurge” mult mai puțin între frecvențe). */
export function hann(n, kind = 'hann') {
  const key = `${kind}${n}`;
  let w = winCache.get(key);
  if (!w) {
    w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const x = (2 * Math.PI * i) / (n - 1);
      w[i] = kind === 'bh' ? 0.35875 - 0.48829 * Math.cos(x) + 0.14128 * Math.cos(2 * x) - 0.01168 * Math.cos(3 * x) : 0.5 - 0.5 * Math.cos(x);
    }
    winCache.set(key, w);
  }
  return w;
}

const work = new Map();
function buffers(n, kind) {
  const key = `${kind}${n}`;
  let b = work.get(key);
  if (!b) {
    b = { re: new Float64Array(n), im: new Float64Array(n), sum: hann(n, kind).reduce((s, v) => s + v, 0) };
    work.set(key, b);
  }
  return b;
}

/**
 * Puterea pe benzi (n/2 + 1 valori) pentru fereastra care începe la `start`.
 * Dacă `acc` e dat, puterea se adună în el (pentru medii); altfel se scrie în `out`.
 * Probele din afara sunetului se consideră liniște.
 */
export function framePower(channel, start, n, out, acc = false, kind = 'hann') {
  const { re, im, sum } = buffers(n, kind);
  const w = hann(n, kind);
  const len = channel.length;
  for (let i = 0; i < n; i++) {
    const j = start + i;
    re[i] = j >= 0 && j < len ? channel[j] * w[i] : 0;
    im[i] = 0;
  }
  fft(re, im);
  // amplitudinea unui sinus = 2|X| / suma ferestrei → puterea normalizată la vârf 1 = 1
  const k = 2 / sum;
  const half = n >> 1;
  for (let b = 0; b <= half; b++) {
    const m = Math.hypot(re[b], im[b]) * (b === 0 || b === half ? k / 2 : k);
    if (acc) out[b] += m * m;
    else out[b] = m * m;
  }
  return out;
}

export const powerToDb = (p) => (p > 1e-20 ? 10 * Math.log10(p) : -200);

/**
 * Spectrul mediu între cadrele a și b (toate canalele, sau doar `channel`).
 * La bucăți lungi se iau cel mult `maxFrames` ferestre, distribuite uniform (rezultatul e practic același).
 * Întoarce Float32Array cu nivelul în dBFS pe fiecare bandă (n/2 + 1 valori).
 */
export async function averageSpectrum(channels, a, b, n = 8192, { maxFrames = 800, onProgress, signal, perChannel = false } = {}) {
  const half = n >> 1;
  const hop = n >> 1;
  const span = Math.max(0, b - a);
  let count = Math.max(1, Math.ceil(Math.max(0, span - n) / hop) + 1);
  const step = count > maxFrames ? (span - n) / (maxFrames - 1) : hop;
  if (count > maxFrames) count = maxFrames;
  const sums = channels.map(() => new Float64Array(half + 1));
  for (let i = 0; i < count; i++) {
    if (signal && signal.aborted) throw new DOMException(_t('Anulat'), 'AbortError');
    const start = span <= n ? a + Math.floor((span - n) / 2) : a + Math.round(i * step);
    for (let c = 0; c < channels.length; c++) framePower(channels[c], start, n, sums[c], true);
    if (onProgress && i % 64 === 63) {
      onProgress((i + 1) / count);
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  const toDb = (s) => Float32Array.from(s, (p) => powerToDb(p / count));
  if (perChannel) return sums.map(toDb);
  const mean = new Float64Array(half + 1);
  for (const s of sums) for (let k = 0; k <= half; k++) mean[k] += s[k] / sums.length;
  return toDb(mean);
}

/** Frecvența cu nivelul cel mai mare (cu interpolare parabolică între benzi). */
export function peakFrequency(db, sampleRate, fmin = 20) {
  const n = (db.length - 1) * 2;
  const binHz = sampleRate / n;
  let best = Math.max(1, Math.ceil(fmin / binHz));
  for (let k = best; k < db.length - 1; k++) if (db[k] > db[best]) best = k;
  const y0 = db[best - 1];
  const y1 = db[best];
  const y2 = db[best + 1] != null ? db[best + 1] : y1;
  const den = y0 - 2 * y1 + y2;
  const d = den !== 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den)) : 0;
  return { hz: (best + d) * binHz, db: y1 - 0.25 * (y0 - y2) * d };
}

/** Culorile vederii spectrale (ca în Audition): negru → albastru → mov → roșu → portocaliu → galben → alb. */
export const SPECTRO_LUT = (() => {
  const stops = [
    [0, [0, 0, 0]],
    [0.18, [12, 10, 70]],
    [0.36, [90, 20, 140]],
    [0.54, [200, 30, 90]],
    [0.7, [250, 110, 20]],
    [0.86, [255, 210, 60]],
    [1, [255, 255, 235]],
  ];
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s = 0;
    while (s < stops.length - 2 && stops[s + 1][0] < t) s++;
    const [t0, c0] = stops[s];
    const [t1, c1] = stops[s + 1];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    for (let k = 0; k < 3; k++) lut[i * 3 + k] = Math.round(c0[k] + (c1[k] - c0[k]) * u);
  }
  return lut;
})();

/** Pentru fiecare rând de pixeli (de sus în jos): banda FFT corespunzătoare pe o scară logaritmică. */
export function logRows(rows, n, sampleRate, fmin = 30, fmax = sampleRate / 2) {
  const binHz = sampleRate / n;
  const half = n >> 1;
  const lo = new Int32Array(rows);
  const hi = new Int32Array(rows);
  const frac = new Float32Array(rows);
  const f = (r) => fmin * Math.pow(fmax / fmin, 1 - r / rows); // marginea de sus a rândului r
  for (let r = 0; r < rows; r++) {
    const top = f(r) / binHz;
    const bottom = f(r + 1) / binHz;
    lo[r] = Math.min(half, Math.max(0, Math.floor(bottom)));
    hi[r] = Math.min(half, Math.max(lo[r], Math.floor(top)));
    frac[r] = (bottom + top) / 2 - Math.floor((bottom + top) / 2);
  }
  return { lo, hi, frac };
}

/** Poziția (0 = sus, 1 = jos) unei frecvențe pe scara logaritmică a vederii spectrale. */
export const logY = (hz, sampleRate, fmin = 30, fmax = sampleRate / 2) => 1 - Math.log(hz / fmin) / Math.log(fmax / fmin);
