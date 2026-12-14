// „Caută probleme”: găsește în fișier zonele tăiate (clipping), clicurile, găurile (întreruperi),
// zgomotul de fond prea mare și bâzâitul de rețea, ca să poată fi marcate și reparate.
// Totul se calculează pe sunet, fără să-l modifice.

import { averageSpectrum } from './spectrum.js';

export const CLIP_LEVEL = 0.999; // de aici în sus, WAV-ul/MP3-ul nu mai poate ține vârful
const WIN = 0.05; // ferestre de 50 ms pentru nivel

const toDb = (x) => (x > 1e-10 ? 20 * Math.log10(x) : -200);

/** Unește intervalele [a, b] mai apropiate de `gap` cadre. */
function mergeRuns(runs, gap) {
  runs.sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && r[0] - last[1] <= gap) last[1] = Math.max(last[1], r[1]);
    else out.push([r[0], r[1]]);
  }
  return out;
}

/** Zonele tăiate: cel puțin 2 eșantioane la rând la limită (sau unul peste 100%, din efecte/MP3). */
export function findClipping(chs, sr) {
  const runs = [];
  for (const x of chs) {
    let start = -1;
    for (let i = 0; i <= x.length; i++) {
      const v = i < x.length ? Math.abs(x[i]) : 0;
      if (v >= CLIP_LEVEL) {
        if (start < 0) start = i;
      } else if (start >= 0) {
        if (i - start >= 2 || Math.abs(x[start]) > 1.0001) runs.push([start, i]);
        start = -1;
      }
    }
  }
  return mergeRuns(runs, Math.round(sr * 0.05));
}

// Clicurile: src/audio/clicks.js (refăcut în 1.13.1, fără alarmele false de pe consoane și tobe).
export { findClicks } from './clicks.js';
import { findClicks } from './clicks.js';

/** Găurile: liniște digitală (exact zero) în mijlocul sunetului, de cel puțin 20 ms. */
export function findGaps(chs, sr) {
  const n = chs[0].length;
  const minLen = Math.round(sr * 0.02);
  const look = Math.round(sr * 0.05);
  const loudAround = (a, b) => {
    let s = 0;
    let k = 0;
    for (const x of chs)
      for (let i = Math.max(0, a); i < Math.min(n, b); i++) {
        s += x[i] * x[i];
        k++;
      }
    return k ? toDb(Math.sqrt(s / k)) > -45 : false;
  };
  const out = [];
  let start = -1;
  for (let i = 0; i <= n; i++) {
    let silent = i < n;
    if (silent) for (const x of chs) if (Math.abs(x[i]) > 1e-5) silent = false;
    if (silent) {
      if (start < 0) start = i;
    } else if (start >= 0) {
      if (i - start >= minLen && start > 0 && i < n && loudAround(start - look, start) && loudAround(i, i + look)) out.push([start, i]);
      start = -1;
    }
  }
  return out;
}

/** Nivelul pe ferestre de 50 ms (mono), în dBFS; liniștea digitală dă −200. */
export function windowLevels(chs, sr) {
  const w = Math.max(1, Math.round(sr * WIN));
  const n = chs[0].length;
  const out = new Float32Array(Math.ceil(n / w));
  for (let k = 0; k < out.length; k++) {
    let s = 0;
    const a = k * w;
    const b = Math.min(n, a + w);
    for (const x of chs) for (let i = a; i < b; i++) s += x[i] * x[i];
    out[k] = toDb(Math.sqrt(s / Math.max(1, (b - a) * chs.length)));
  }
  return { levels: out, win: w };
}

/**
 * Zgomotul de fond: nivelul celor mai liniștite 5% din ferestre (fără liniștea digitală).
 * Întoarce și zona de ~1,5 s cea mai liniștită (bună pentru „profilul zgomotului”).
 */
export function noiseFloor(chs, sr) {
  const { levels, win } = windowLevels(chs, sr);
  const real = Array.from(levels).filter((v) => v > -150).sort((a, b) => a - b);
  if (real.length < 10) return null;
  const db = real[Math.floor(real.length * 0.05)];
  // fără pauze (muzică continuă, un ton) „cel mai liniștit loc” e tot sunet, nu zgomot: nu se poate măsura
  const loud = real[Math.floor(real.length * 0.75)]; // nivelul obișnuit al sunetului
  if (loud - db < 12) return { db, at: null, noPauses: true };
  // zona cea mai liniștită: cea mai lungă pauză (ferestre la cel mult 6 dB peste zgomotul de fond),
  // de cel puțin 0,3 s și cel mult 2 s; dacă nu există, cele mai liniștite 10 ferestre la rând
  const thr = db + 6;
  let best = null;
  let start = -1;
  for (let k = 0; k <= levels.length; k++) {
    const quiet = k < levels.length && levels[k] > -150 && levels[k] <= thr;
    if (quiet && start < 0) start = k;
    else if (!quiet && start >= 0) {
      if (!best || k - start > best[1] - best[0]) best = [start, k];
      start = -1;
    }
  }
  if (!best || best[1] - best[0] < 6) {
    const span = Math.min(10, levels.length);
    let bestSum = Infinity;
    for (let k = 0; k + span <= levels.length; k++) {
      let sum = 0;
      let ok = true;
      for (let j = k; j < k + span; j++) {
        if (levels[j] <= -150) ok = false;
        sum += levels[j];
      }
      if (ok && sum < bestSum) {
        bestSum = sum;
        best = [k, k + span];
      }
    }
  }
  if (best && best[1] - best[0] > 40) {
    const mid = (best[0] + best[1]) >> 1;
    best = [mid - 20, mid + 20];
  }
  const at = best ? [best[0] * win, Math.min(chs[0].length, best[1] * win)] : null;
  return { db, at };
}

/**
 * Cât de „zgomot” e sunetul din zona `at` (planeitatea spectrului între 150 Hz și 8 kHz: 1 = zgomot alb,
 * aproape 0 = tonuri). Pauzele de vorbire dau 0,05–0,6; pasajele încete de muzică sub 0,01.
 */
export async function noiseLikeness(chs, sr, at) {
  const n = 4096;
  const db = await averageSpectrum(chs, at[0], at[1], n);
  const bin = sr / n;
  let lg = 0;
  let ar = 0;
  let k = 0;
  for (let j = Math.round(150 / bin); j <= Math.min(db.length - 1, Math.round(8000 / bin)); j++) {
    const p = 10 ** (db[j] / 10);
    lg += Math.log(p + 1e-30);
    ar += p;
    k++;
  }
  return k ? Math.exp(lg / k) / (ar / k + 1e-30) : 0;
}

/** Bâzâitul de rețea: un vârf îngust și fix la 50 Hz (sau 60 Hz), măsurat în zona cea mai liniștită. */
export async function findHum(chs, sr, at) {
  if (!at || at[1] - at[0] < sr * 0.5) return null;
  const n = 16384;
  const db = await averageSpectrum(chs, at[0], at[1], n);
  const binHz = sr / n;
  const prominence = (hz) => {
    const k = Math.round(hz / binHz);
    let peak = -Infinity;
    for (let j = k - 2; j <= k + 2; j++) peak = Math.max(peak, db[j]);
    const around = [];
    for (let j = Math.round((hz - 25) / binHz); j <= Math.round((hz + 25) / binHz); j++) if (Math.abs(j - k) > 4) around.push(db[j]);
    around.sort((a, b) => a - b);
    return { peak, over: peak - around[Math.floor(around.length / 2)] };
  };
  let best = null;
  for (const base of [50, 60]) {
    const p1 = prominence(base);
    const p2 = prominence(base * 2);
    const p3 = prominence(base * 3);
    const score = Math.max(p1.over, Math.min(p2.over, p3.over));
    if (p1.peak > -90 && (p1.over >= 15 || (p2.over >= 12 && p3.over >= 12)) && (!best || score > best.score)) best = { hz: base, db: Math.max(p1.peak, p2.peak), score };
  }
  return best;
}

/** Toată verificarea. Întoarce {clips, clicks, gaps, noise, hum} (pozițiile în cadre). */
export async function findProblems(buf, tick = async () => {}) {
  const sr = buf.sampleRate;
  const chs = buf.channels;
  const clips = findClipping(chs, sr);
  await tick(0.1);
  const clicks = await findClicks(chs, sr, clips, (f) => tick(0.1 + 0.6 * f));
  await tick(0.7);
  const gaps = findGaps(chs, sr);
  await tick(0.8);
  let nf = noiseFloor(chs, sr);
  // locul cel mai liniștit trebuie să fie zgomot (pauză), nu un pasaj încet de muzică (1.13.1: înainte,
  // muzica fără pauze adevărate ieșea „zgomot de fond mare”)
  if (nf && nf.at && !nf.noPauses && (await noiseLikeness(chs, sr, nf.at)) < 0.02) nf = { db: nf.db, at: null, noPauses: true };
  const hum = nf && nf.at ? await findHum(chs, sr, nf.at) : null;
  await tick(1);
  return { clips, clicks, gaps, noise: nf && !nf.noPauses && nf.db > -50 ? nf : null, quiet: nf, hum };
}
