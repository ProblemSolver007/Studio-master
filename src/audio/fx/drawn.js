// Efectele „desenate” și cele amânate din 1.5 (ca în Cool Edit):
//  - Pitch Bender: tonul (și viteza, ca la o bandă) urmează o curbă desenată în timp;
//  - Filtru FFT: o curbă desenată pe frecvențe spune cât rămâne din fiecare frecvență;
//  - Ecou multiplu (multitap): până la 4 repetări, fiecare cu întârzierea, volumul și poziția ei.

import { fft } from './denoise.js';

// ---------------------------------------------------------------- curbe
/** Valoarea curbei (puncte {x, y} în ordine) la x; între puncte, linie dreaptă (pe x logaritmic dacă `log`). */
export function curveAt(points, x, log = false) {
  if (!points || !points.length) return 0;
  if (x <= points[0].x) return points[0].y;
  const last = points[points.length - 1];
  if (x >= last.x) return last.y;
  let i = 1;
  while (i < points.length && points[i].x < x) i++;
  const a = points[i - 1];
  const b = points[i];
  const u = log ? Math.log(x / a.x) / Math.log(b.x / a.x) : (x - a.x) / (b.x - a.x || 1);
  return a.y + (b.y - a.y) * (isFinite(u) ? u : 0);
}

export function sortPoints(points) {
  return points
    .filter((p) => p && isFinite(p.x) && isFinite(p.y))
    .map((p) => ({ x: +p.x, y: +p.y }))
    .sort((a, b) => a.x - b.x);
}

/**
 * O funcție x → y pentru o curbă desenată, rapidă când x crește (ține minte segmentul curent).
 * `smooth` = curbă lină (cubică monotonă Fritsch–Carlson): trece prin puncte, fără să „sară” peste ele,
 * deci nu iese niciodată din intervalul vecinilor (un volum nu devine negativ).
 */
export function curveEval(points, smooth = false) {
  const p = sortPoints(points || []);
  const n = p.length;
  if (!n) return () => 0;
  if (n === 1) return () => p[0].y;
  let m = null;
  if (smooth && n > 2) {
    const d = [];
    for (let i = 0; i < n - 1; i++) {
      const hh = p[i + 1].x - p[i].x;
      d[i] = hh > 0 ? (p[i + 1].y - p[i].y) / hh : 0;
    }
    m = new Array(n);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) {
        m[i] = 0;
        m[i + 1] = 0;
        continue;
      }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const t = 3 / Math.sqrt(s);
        m[i] = t * a * d[i];
        m[i + 1] = t * b * d[i];
      }
    }
  }
  let k = 1;
  return (x) => {
    if (x <= p[0].x) return p[0].y;
    if (x >= p[n - 1].x) return p[n - 1].y;
    if (x < p[k - 1].x) k = 1;
    while (k < n - 1 && p[k].x < x) k++;
    const a = p[k - 1];
    const b = p[k];
    const hh = b.x - a.x;
    if (hh <= 0) return b.y;
    const t = (x - a.x) / hh;
    if (!m) return a.y + (b.y - a.y) * t;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * a.y + (t3 - 2 * t2 + t) * hh * m[k - 1] + (-2 * t3 + 3 * t2) * b.y + (t3 - t2) * hh * m[k];
  };
}

// ---------------------------------------------------------------- Volum desenat (Envelope)
/**
 * Câștigul urmează o curbă în procente (100% = neschimbat), de la începutul (x = 0) la sfârșitul (x = 1)
 * bucății. `p.span = {offset, total}` (în eșantioane) spune unde e bucata primită în selecția întreagă:
 * la „Ascultă” se procesează doar începutul selecției, dar cu partea potrivită din curbă.
 */
export async function envelope(chs, sr, p, tick) {
  const n = chs[0] ? chs[0].length : 0;
  const total = Math.max(1, p.span && p.span.total ? p.span.total : n);
  const off = p.span && p.span.offset ? p.span.offset : 0;
  const den = total > 1 ? total - 1 : 1;
  const at = curveEval(p.curve, !!p.smooth);
  const out = chs.map(() => new Float32Array(n));
  const BLOCK = 1 << 16;
  for (let s = 0; s < n; s += BLOCK) {
    const e = Math.min(n, s + BLOCK);
    for (let i = s; i < e; i++) {
      const g = at((off + i) / den) / 100;
      for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * g;
    }
    await tick(e / n);
  }
  return out;
}

// ---------------------------------------------------------------- Pitch Bender
// Filtru sinc cu fereastră Blackman, cu frecvența de tăiere aleasă după cât de repede se citește
// (la urcare, ca să nu apară zgomote metalice).
const ZC = 12;
const RES = 128;
const kernels = new Map();
function kernel(cutoff) {
  const key = Math.round(cutoff * 64);
  let k = kernels.get(key);
  if (k) return k;
  const c = Math.max(1, key) / 64;
  const width = Math.ceil(ZC / c);
  const table = new Float32Array(width * RES + 2);
  for (let i = 0; i < table.length; i++) {
    const t = i / RES;
    const x = t * c;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const u = t / width;
    const win = u >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u);
    table[i] = c * sinc * win;
  }
  k = { table, width };
  kernels.set(key, k);
  return k;
}

/**
 * Pitch Bender ca la o bandă: unde curba e la +12 semitonuri sunetul merge de două ori mai repede
 * (și e cu o octavă mai sus), la −12 de două ori mai încet. `curve`: [{x: 0…1 din bucată, y: semitonuri}].
 */
export async function pitchBend(chs, sr, { curve = [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, tick) {
  const pts = sortPoints(curve);
  const n = chs[0].length;
  if (!n) return chs.map((c) => c.slice());
  const minSemi = Math.min(...pts.map((p) => p.y), 0);
  const maxLen = Math.ceil(n / Math.pow(2, minSemi / 12)) + 4;
  const outs = chs.map(() => new Float32Array(maxLen));
  let pos = 0;
  let i = 0;
  while (pos < n - 1 && i < maxLen) {
    const ratio = Math.pow(2, curveAt(pts, pos / n) / 12);
    const { table, width } = kernel(Math.min(1, 1 / ratio) * 0.95);
    const ip = Math.floor(pos);
    const frac = pos - ip;
    const k0 = Math.max(-width + 1, -ip);
    const k1 = Math.min(width, n - 1 - ip);
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      let sum = 0;
      for (let k = k0; k <= k1; k++) {
        const t = Math.abs(k - frac) * RES;
        const ti = t | 0;
        if (ti >= table.length - 1) continue;
        sum += x[ip + k] * (table[ti] + (table[ti + 1] - table[ti]) * (t - ti));
      }
      outs[c][i] = sum;
    }
    pos += ratio;
    i++;
    if ((i & 0x7fff) === 0) await tick(pos / n);
  }
  return outs.map((o) => o.slice(0, i));
}

/**
 * Reeșantionare cu raport variabil (1.23): `ratioAt(pos)` = câte eșantioane de intrare pentru unul de ieșire, la
 * poziția `pos` din intrare (> 1 = mai repede și mai sus, < 1 = mai rar și mai jos). Durata iese din raport.
 */
export async function varResample(chs, ratioAt, tick = async () => {}) {
  const n = chs[0].length;
  if (!n) return chs.map((c) => c.slice());
  const LIMIT = 4e8;
  let cnt = 0;
  for (let pos = 0; pos < n - 1 && cnt < LIMIT; pos += Math.max(1e-3, ratioAt(pos))) cnt++;
  const outs = chs.map(() => new Float32Array(cnt));
  let pos = 0;
  for (let i = 0; i < cnt; i++) {
    const ratio = Math.max(1e-3, ratioAt(pos));
    const { table, width } = kernel(Math.min(1, 1 / ratio) * 0.95);
    const ip = Math.floor(pos);
    const frac = pos - ip;
    const k0 = Math.max(-width + 1, -ip);
    const k1 = Math.min(width, n - 1 - ip);
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      let sum = 0;
      for (let k = k0; k <= k1; k++) {
        const t = Math.abs(k - frac) * RES;
        const ti = t | 0;
        if (ti >= table.length - 1) continue;
        sum += x[ip + k] * (table[ti] + (table[ti + 1] - table[ti]) * (t - ti));
      }
      outs[c][i] = sum;
    }
    pos += ratio;
    if ((i & 0x7fff) === 0) await tick(pos / n);
  }
  return outs;
}

// ---------------------------------------------------------------- Filtru FFT
/**
 * Filtru FFT desenat: `curve` = [{x: Hz, y: dB}] (între puncte, linie dreaptă pe scara logaritmică).
 * Fereastră sinus, 50% suprapunere (analiză + sinteză dau exact sunetul inițial când curba e plată);
 * se schimbă doar volumul fiecărei frecvențe, faza rămâne aceeași (nu „mânjește” sunetul în timp).
 */
export async function fftFilter(chs, sr, { curve = [{ x: 20, y: 0 }, { x: 20000, y: 0 }], size = 4096 }, tick) {
  const pts = sortPoints(curve);
  const N = [1024, 2048, 4096, 8192, 16384].includes(Number(size)) ? Number(size) : 4096;
  const hop = N >> 1;
  const half = N >> 1;
  const gain = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    const hz = Math.max(1, (k * sr) / N);
    gain[k] = Math.pow(10, curveAt(pts, hz, true) / 20);
  }
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sin((Math.PI * (i + 0.5)) / N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const n = chs[0].length;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const y = new Float64Array(n + 2 * N);
    // ferestre de la −N/2 ca începutul și sfârșitul să fie acoperite de două ferestre, ca mijlocul
    for (let start = -hop; start < n; start += hop) {
      for (let i = 0; i < N; i++) {
        const j = start + i;
        re[i] = j >= 0 && j < n ? x[j] * win[i] : 0;
        im[i] = 0;
      }
      fft(re, im);
      for (let k = 0; k <= half; k++) {
        re[k] *= gain[k];
        im[k] *= gain[k];
        if (k > 0 && k < half) {
          re[N - k] *= gain[k];
          im[N - k] *= gain[k];
        }
      }
      fft(re, im, true);
      for (let i = 0; i < N; i++) y[start + i + N] += re[i] * win[i];
      if (((start / hop) & 63) === 0) await tick((c + Math.max(0, start) / n) / chs.length);
    }
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = y[i + N];
    out.push(o);
  }
  return out;
}

/** Răspunsul filtrului (dB) la o frecvență, pentru desen. */
export const fftFilterDb = (curve, hz) => curveAt(sortPoints(curve), hz, true);

// ---------------------------------------------------------------- Ecou multiplu
/**
 * Până la 4 repetări („taps”): fiecare cu întârziere (ms), volum (%) și poziție stânga–dreapta.
 * Repetarea (feedback) reia tot modelul după ultima întârziere, din ce în ce mai încet.
 */
export async function multitap(chs, sr, p, tick) {
  const taps = [1, 2, 3, 4]
    .map((k) => ({ d: Math.round(((p[`delay${k}`] || 0) / 1000) * sr), g: (p[`level${k}`] || 0) / 100, pan: (p[`pan${k}`] || 0) / 100 }))
    .filter((t) => t.g > 0 && t.d > 0);
  const n = chs[0].length;
  const dry = (p.dry == null ? 100 : p.dry) / 100;
  const fb = Math.min(0.9, Math.max(0, (p.feedback || 0) / 100));
  const D = taps.length ? Math.max(...taps.map((t) => t.d)) : 0;
  const stereo = chs.length === 2;
  const out = chs.map((c) => new Float32Array(n));
  // semnalul care se repetă: intrarea plus repetarea lui (la fiecare D eșantioane), comun pentru stânga și dreapta
  const w = chs.map((c) => new Float32Array(n));
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const wc = w[c];
    for (let i = 0; i < n; i++) wc[i] = x[i] + (fb && D && i >= D ? fb * wc[i - D] : 0);
  }
  await tick(0.3);
  for (let c = 0; c < chs.length; c++) {
    const o = out[c];
    const x = chs[c];
    for (let i = 0; i < n; i++) o[i] = dry * x[i];
    for (const t of taps) {
      // poziția: în stereo, o repetare spre stânga se aude mai încet în dreapta și invers
      const pg = stereo ? (c === 0 ? Math.min(1, 1 - t.pan) : Math.min(1, 1 + t.pan)) : 1;
      const g = t.g * pg;
      if (!g) continue;
      const src = w[c];
      for (let i = t.d; i < n; i++) o[i] += g * src[i - t.d];
    }
    await tick(0.3 + (0.7 * (c + 1)) / chs.length);
  }
  return out;
}
