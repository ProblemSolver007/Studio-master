// Vederile „Panoramă stereo” și „Fază stereo” din Editor (1.24, ca „Spectral Pan” și „Spectral Phase” din Cool Edit
// Pro): timpul pe orizontală, iar pe verticală unde se aude fiecare frecvență (stânga sus, centru la mijloc, dreapta
// jos) sau cât de defazate sunt stânga și dreapta (+180° sus, 0° la mijloc, −180° jos). Strălucirea = cât sunet e acolo.
// Plus datele de sub mouse (nivelul, frecvența, panoramarea, faza) și găsirea bătăilor. Funcții pure (testate în v124).

import { fft } from './fx/denoise.js';
import { hann } from './spectrum.js';

export const STEREO_FMIN = 30;
const work = new Map();
function scratch(n) {
  let s = work.get(n);
  if (!s) {
    const w = hann(n, 'bh');
    const sum = w.reduce((a, b) => a + b, 0);
    // lățimea de bandă echivalentă a ferestrei (în benzi): puterea unui sinus e „împrăștiată” pe atâtea benzi
    const enbw = (n * w.reduce((a, b) => a + b * b, 0)) / (sum * sum);
    s = { lr: new Float64Array(n), li: new Float64Array(n), rr: new Float64Array(n), ri: new Float64Array(n), w, sum, enbw };
    work.set(n, s);
  }
  return s;
}

/** Panoramarea unei frecvențe din amplitudinile stânga / dreapta: −1 = doar stânga, 0 = centru, +1 = doar dreapta. */
export const panOf = (l, r) => (l + r > 0 ? (r - l) / (r + l) : 0);

/**
 * O coloană a vederii (o fereastră FFT centrată pe `center`): `out[rând]` = puterea adunată a frecvențelor care cad
 * în rândul acela. `mode` = 'pan' (rândul 0 = stânga, ultimul = dreapta) sau 'phase' (rândul 0 = +180°, ultimul = −180°).
 * Frecvențele sub 30 Hz nu se socotesc. Puterea e normalizată ca la vederea spectrală (un sinus la vârf 100% = 1).
 */
export function stereoColumn(L, R, center, n, rows, mode, out, sr = 44100) {
  const s = scratch(n);
  const { lr, li, rr, ri, w } = s;
  const len = L.length;
  const start = center - (n >> 1);
  for (let i = 0; i < n; i++) {
    const j = start + i;
    const ok = j >= 0 && j < len;
    lr[i] = ok ? L[j] * w[i] : 0;
    rr[i] = ok ? R[j] * w[i] : 0;
    li[i] = 0;
    ri[i] = 0;
  }
  fft(lr, li);
  fft(rr, ri);
  out.fill(0);
  const k = 2 / s.sum;
  const half = n >> 1;
  const b0 = Math.max(1, Math.ceil((STEREO_FMIN * n) / sr));
  for (let b = b0; b < half; b++) {
    const al = Math.hypot(lr[b], li[b]) * k;
    const ar = Math.hypot(rr[b], ri[b]) * k;
    const e = (al * al + ar * ar) / 2 / s.enbw;
    if (e < 1e-14) continue;
    let y;
    if (mode === 'phase') {
      // diferența de fază stânga − dreapta: arg(L · conj(R))
      const re = lr[b] * rr[b] + li[b] * ri[b];
      const im = li[b] * rr[b] - lr[b] * ri[b];
      const d = Math.atan2(im, re); // −π…π
      y = 0.5 - d / (2 * Math.PI);
    } else y = (panOf(al, ar) + 1) / 2;
    const r = Math.min(rows - 1, Math.max(0, Math.round(y * (rows - 1))));
    out[r] += e;
  }
  return out;
}

/** Rândul (0…1 de sus) → panoramarea (−1 stânga … +1 dreapta) sau faza (+180 … −180 grade). */
export const rowToPan = (y) => y * 2 - 1;
export const rowToPhase = (y) => 180 - y * 360;

/** Textul panoramării: „centru”, „30% stânga”, „100% dreapta”. */
export function panText(p, t = (s) => s) {
  const v = Math.round(Math.abs(p) * 100);
  if (v < 3) return t('centru');
  return `${v}% ${p < 0 ? t('stânga') : t('dreapta')}`;
}

/** Nivelul unui eșantion în dBFS („−12,3 dB”), sau „−∞ dB”. */
export function sampleDb(v) {
  const a = Math.abs(v);
  return a > 1e-9 ? 20 * Math.log10(a) : -Infinity;
}

/** Frecvența de la înălțimea y (0 = sus … 1 = jos) a vederii spectrale (scara logaritmică, ca `logY`). */
export const freqAtY = (y, sr, fmin = 30, fmax = sr / 2) => fmin * Math.pow(fmax / fmin, 1 - Math.min(1, Math.max(0, y)));

// ---------------------------------------------------------------- găsirea bătăilor (ca „Find Beats” din Cool Edit Pro)
/**
 * Bătăile dintr-o bucată: locurile unde energia crește brusc (o lovitură de tobă, un acord), cu cel puțin `minGap` ms
 * între ele. `sensitivity` 1…10 (mai mare = mai multe bătăi). Întoarce {beats: [cadre], bpm (estimat) sau null}.
 */
export function findBeats(chs, sr, { sensitivity = 5, minGap = 250, from = 0, to = chs[0].length } = {}) {
  const H = Math.max(64, Math.round(sr * 0.005)); // pași de 5 ms
  const W = H * 2;
  const n = Math.max(0, to - from);
  const frames = Math.floor(n / H);
  if (frames < 4) return { beats: [], bpm: null };
  // energia pe ferestre scurte, după un filtru care scoate basul foarte jos (ca bubuitul să nu conteze)
  const env = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    const a = from + f * H;
    for (const c of chs) {
      let prev = c[a] || 0;
      for (let i = a + 1; i < Math.min(to, a + W); i++) {
        const d = c[i] - prev; // derivata: subliniază atacurile
        prev = c[i];
        e += d * d;
      }
    }
    env[f] = Math.log10(1e-12 + e);
  }
  // „noutatea”: cât crește energia față de media ultimelor ~100 ms
  const nov = new Float64Array(frames);
  const back = Math.max(2, Math.round(0.1 / (H / sr)));
  for (let f = 1; f < frames; f++) {
    let m = 0;
    let k = 0;
    for (let j = Math.max(0, f - back); j < f; j++) {
      m += env[j];
      k++;
    }
    nov[f] = Math.max(0, env[f] - m / k);
  }
  // pragul: media + câteva abateri (mai puține la sensibilitate mare)
  let mean = 0;
  for (const v of nov) mean += v;
  mean /= frames;
  let sd = 0;
  for (const v of nov) sd += (v - mean) * (v - mean);
  sd = Math.sqrt(sd / frames);
  const s = Math.min(10, Math.max(1, sensitivity));
  // cel puțin o creștere de ~2× a energiei, și nu în liniște (altfel liniștea perfectă ar avea „bătăi” peste tot)
  const thr = Math.max(0.3, mean + sd * (3.2 - s * 0.28));
  const gap = Math.max(1, Math.round((minGap / 1000) * sr / H));
  const beats = [];
  let last = -Infinity;
  for (let f = 1; f < frames - 1; f++) {
    if (nov[f] < thr || nov[f] < nov[f - 1] || nov[f] < nov[f + 1] || env[f] < -8) continue;
    if (f - last < gap) {
      // mai aproape decât pauza minimă: o păstrăm doar pe cea mai puternică
      if (beats.length && nov[f] > nov[last]) {
        beats[beats.length - 1] = from + f * H;
        last = f;
      }
      continue;
    }
    beats.push(from + f * H);
    last = f;
  }
  // locul exact: în fereastra bătăii (și puțin după), primul eșantion care ajunge la 30% din vârful de acolo
  const exact = beats.map((a) => {
    const end = Math.min(to, a + 3 * W);
    let pk = 0;
    for (const c of chs) for (let i = a; i < end; i++) pk = Math.max(pk, Math.abs(c[i]));
    for (let i = a; i < end; i++) for (const c of chs) if (Math.abs(c[i]) >= 0.3 * pk) return i;
    return a;
  });
  return { beats: exact, bpm: estimateBpm(exact, sr) };
}

/** Tempo-ul (BPM) din distanțele dintre bătăi: cea mai frecventă distanță, adusă între 70 și 180 BPM; null dacă sunt prea puține. */
export function estimateBpm(beats, sr) {
  if (beats.length < 4) return null;
  const iv = [];
  for (let i = 1; i < beats.length; i++) iv.push((beats[i] - beats[i - 1]) / sr);
  // histogramă pe tempo (după ce fiecare distanță e adusă în 70…180 BPM, prin înjumătățire / dublare)
  const votes = new Map();
  for (const d of iv) {
    if (d <= 0) continue;
    let bpm = 60 / d;
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    const key = Math.round(bpm);
    for (const k2 of [key - 1, key, key + 1]) votes.set(k2, (votes.get(k2) || 0) + (k2 === key ? 2 : 1));
  }
  let best = null;
  let bv = 0;
  for (const [k2, v] of votes)
    if (v > bv) {
      bv = v;
      best = k2;
    }
  if (best == null) return null;
  // media fină a distanțelor apropiate de tempo-ul ales
  let sum = 0;
  let cnt = 0;
  for (const d of iv) {
    let bpm = 60 / d;
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    if (Math.abs(bpm - best) <= 2) {
      sum += bpm;
      cnt++;
    }
  }
  return cnt ? Math.round((sum / cnt) * 10) / 10 : best;
}
