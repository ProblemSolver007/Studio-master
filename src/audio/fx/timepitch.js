// Timp și pitch:
//  - tempo: schimbă viteza fără să schimbe tonul (WSOLA, potrivit pentru voce);
//  - pitch: schimbă tonul fără să schimbe durata (tempo + reeșantionare);
//  - viteză: ca la casetofon, se schimbă și durata și tonul (reeșantionare).

import { subTick } from './common.js';

// ---------------------------------------------------------------- reeșantionare (sinc cu fereastră)
const ZC = 16; // treceri prin zero de fiecare parte
const RES = 256; // pași pe unitate în tabel

function kernelTable(cutoff) {
  const width = Math.ceil(ZC / cutoff);
  const table = new Float32Array(width * RES + 2);
  for (let i = 0; i < table.length; i++) {
    const t = i / RES; // distanța în eșantioane de intrare
    const x = t * cutoff;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const u = t / width;
    const win = u >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u); // Blackman
    table[i] = cutoff * sinc * win;
  }
  return { table, width };
}

/**
 * Reeșantionează un canal: `ratio` eșantioane de intrare pentru fiecare eșantion de ieșire.
 * ratio > 1 = mai rapid / mai scurt, ratio < 1 = mai lent / mai lung.
 */
export async function resampleChannel(x, ratio, outLen, tick) {
  const cutoff = Math.min(1, 1 / ratio) * 0.95;
  const { table, width } = kernelTable(cutoff);
  const y = new Float32Array(outLen);
  const n = x.length;
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const ip = Math.floor(pos);
    const frac = pos - ip;
    let sum = 0;
    const k0 = Math.max(-width + 1, -ip);
    const k1 = Math.min(width, n - 1 - ip);
    for (let k = k0; k <= k1; k++) {
      const t = Math.abs(k - frac) * RES;
      const ti = t | 0;
      if (ti >= table.length - 1) continue;
      const kv = table[ti] + (table[ti + 1] - table[ti]) * (t - ti);
      sum += x[ip + k] * kv;
    }
    y[i] = sum;
    if ((i & 0xffff) === 0) await tick(i / outLen);
  }
  return y;
}

export async function resample(chs, ratio, outLen, tick) {
  const out = [];
  for (let c = 0; c < chs.length; c++) out.push(await resampleChannel(chs[c], ratio, outLen, subTick(tick, c / chs.length, (c + 1) / chs.length)));
  return out;
}

// ---------------------------------------------------------------- WSOLA (întindere în timp)
function decimate(x, f) {
  const n = Math.floor(x.length / f);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * f;
    for (let k = 0; k < f; k++) s += x[o + k];
    y[i] = s / f;
  }
  return y;
}

function corr(x, a, b, len) {
  // similaritate între x[a..a+len) și x[b..b+len), normalizată după energia candidatului
  let s = 0;
  let e = 1e-12;
  for (let i = 0; i < len; i++) {
    const v = x[b + i];
    s += x[a + i] * v;
    e += v * v;
  }
  return s / Math.sqrt(e);
}

/**
 * Întinde sau comprimă sunetul în timp, fără să-i schimbe tonul.
 * alpha = durata nouă / durata veche (2 = de două ori mai lung). Poate fi și o funcție `alpha(u)` (u = 0…1, locul
 * din sunetul inițial): stretch care se schimbă pe parcurs (1.23, „Stretch cu glisare”); atunci rezultatul are și
 * `frameStarts` (unde începe fiecare cadru în sunetul inițial) și `hop` (pasul cadrelor la ieșire).
 */
export async function timeStretch(chs, sr, alpha, tick = async () => {}) {
  const len = chs[0].length;
  const variable = typeof alpha === 'function';
  if ((!variable && Math.abs(alpha - 1) < 1e-6) || len < 16) return chs.map((c) => c.slice());
  let N = Math.round(0.04 * sr);
  N += N & 1;
  const Hs = N / 2;
  const D = Math.round(0.012 * sr);
  const dec = sr >= 32000 ? 8 : 4;
  let outLen;
  let nominalAt;
  let starts = null;
  if (variable) {
    // pozițiile cadrelor în sunetul inițial: fiecare pas la ieșire (Hs) citește Hs / alpha din intrare
    starts = [0];
    let p = 0;
    while (p < len && starts.length < 5e7) {
      p += Hs / Math.max(0.05, alpha(p / len));
      starts.push(p);
    }
    const K = starts.length - 1;
    outLen = Math.max(1, Math.round((K - 1) * Hs + (len - starts[K - 1]) * Math.max(0.05, alpha(starts[K - 1] / len))));
    nominalAt = (k) => Math.round(starts[Math.min(k, starts.length - 1)]);
  } else {
    const Ha = Hs / alpha;
    outLen = Math.round(len * alpha);
    nominalAt = (k) => Math.round(k * Ha);
  }

  const win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);

  // semnalul mono (pentru căutarea potrivirii) + varianta decimată pentru căutarea rapidă
  const mono = new Float32Array(len);
  for (const c of chs) for (let i = 0; i < len; i++) mono[i] += c[i] / chs.length;
  const md = decimate(mono, dec);
  const Ld = Math.max(4, Math.floor(Hs / dec));

  const out = chs.map(() => new Float32Array(outLen + N));
  const wsum = new Float32Array(outLen + N);
  let prev = 0;
  const frames = Math.ceil(outLen / Hs);
  for (let k = 0; k < frames; k++) {
    const o = k * Hs;
    let pos = 0;
    if (k > 0) {
      const nominal = nominalAt(k);
      const target = prev + Hs; // continuarea naturală a cadrului anterior
      if (target + N >= len || nominal + D + N >= len || nominal - D < 0) {
        pos = Math.max(0, Math.min(len - 1, nominal));
      } else {
        // 1) căutare grosieră pe semnalul decimat
        const td = Math.floor(target / dec);
        let best = 0;
        let bestV = -Infinity;
        for (let d = -D; d <= D; d += dec) {
          const cd = Math.floor((nominal + d) / dec);
          if (cd < 0 || cd + Ld >= md.length || td + Ld >= md.length) continue;
          const v = corr(md, td, cd, Ld);
          if (v > bestV) {
            bestV = v;
            best = d;
          }
        }
        // 2) rafinare la rezoluție completă
        let fine = best;
        bestV = -Infinity;
        for (let d = best - dec; d <= best + dec; d++) {
          if (d < -D || d > D) continue;
          const v = corr(mono, target, nominal + d, Hs);
          if (v > bestV) {
            bestV = v;
            fine = d;
          }
        }
        pos = nominal + fine;
      }
    }
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      const y = out[c];
      for (let i = 0; i < N; i++) {
        const idx = pos + i;
        if (idx >= len) break;
        const w = k === 0 && i < Hs ? 1 : win[i];
        y[o + i] += w * x[idx];
      }
    }
    for (let i = 0; i < N; i++) wsum[o + i] += k === 0 && i < Hs ? 1 : win[i];
    prev = pos;
    if ((k & 63) === 0) await tick(k / frames);
  }
  const res = out.map((y) => {
    const r = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) r[i] = wsum[i] > 1e-3 ? y[i] / wsum[i] : 0;
    return r;
  });
  if (starts) {
    res.frameStarts = starts;
    res.hop = Hs;
  }
  return res;
}

// ---------------------------------------------------------------- efectele propriu-zise
export function tempo(chs, sr, { tempo = 100 }, tick) {
  return timeStretch(chs, sr, 100 / Math.max(10, tempo), tick);
}

export async function pitchShift(chs, sr, { semitones = 0, cents = 0 }, tick) {
  const r = Math.pow(2, (semitones + cents / 100) / 12);
  const len = chs[0].length;
  if (Math.abs(r - 1) < 1e-6) return chs.map((c) => c.slice());
  const stretched = await timeStretch(chs, sr, r, subTick(tick, 0, 0.6));
  return resample(stretched, stretched[0].length / len, len, subTick(tick, 0.6, 1));
}

export function speed(chs, sr, { speed = 100 }, tick) {
  const ratio = Math.max(10, speed) / 100;
  const outLen = Math.max(1, Math.round(chs[0].length / ratio));
  return resample(chs, ratio, outLen, tick);
}
