// Filtre (formulele clasice „RBJ Audio EQ Cookbook”): egalizator grafic și parametric, trece-sus, trece-jos, notch.

import { subTick } from './common.js';
import { _t } from '../../i18n.js';

export function biquad(type, f0, sr, q = Math.SQRT1_2, gainDb = 0) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * Math.min(f0, sr * 0.49)) / sr;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  switch (type) {
    case 'lowpass':
      b0 = (1 - cos) / 2;
      b1 = 1 - cos;
      b2 = (1 - cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cos) / 2;
      b1 = -(1 + cos);
      b2 = (1 + cos) / 2;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
      break;
    case 'peaking':
      b0 = 1 + alpha * A;
      b1 = -2 * cos;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cos;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 - (A - 1) * cos + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cos);
      b2 = A * (A + 1 - (A - 1) * cos - s);
      a0 = A + 1 + (A - 1) * cos + s;
      a1 = -2 * (A - 1 + (A + 1) * cos);
      a2 = A + 1 + (A - 1) * cos - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alpha;
      b0 = A * (A + 1 + (A - 1) * cos + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cos);
      b2 = A * (A + 1 + (A - 1) * cos - s);
      a0 = A + 1 - (A - 1) * cos + s;
      a1 = 2 * (A - 1 - (A + 1) * cos);
      a2 = A + 1 - (A - 1) * cos - s;
      break;
    }
    case 'notch':
      b0 = 1;
      b1 = -2 * cos;
      b2 = 1;
      a0 = 1 + alpha;
      a1 = -2 * cos;
      a2 = 1 - alpha;
      break;
    default:
      throw new Error(_t("Filtru necunoscut: {0}", type));
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

/** Aplică un filtru pe un canal, pe loc (forma directă II transpusă). */
async function runBiquad(c, x, tick) {
  const { b0, b1, b2, a1, a2 } = c;
  let z1 = 0;
  let z2 = 0;
  const n = x.length;
  const STEP = 1 << 18;
  for (let s = 0; s < n; s += STEP) {
    const e = Math.min(n, s + STEP);
    for (let i = s; i < e; i++) {
      const v = x[i];
      const y = b0 * v + z1;
      z1 = b1 * v - a1 * y + z2;
      z2 = b2 * v - a2 * y;
      x[i] = y;
    }
    // previne valorile „denormale” (foarte mici) care încetinesc procesorul
    if (Math.abs(z1) < 1e-25) z1 = 0;
    if (Math.abs(z2) < 1e-25) z2 = 0;
    await tick(e / n);
  }
}

/** Trece un set de canale printr-un lanț de filtre. Întoarce canale noi. */
export async function applyChain(chs, coefs, tick) {
  const out = chs.map((c) => c.slice());
  const total = out.length * coefs.length || 1;
  let k = 0;
  for (const ch of out) {
    for (const c of coefs) {
      await runBiquad(c, ch, subTick(tick, k / total, (k + 1) / total));
      k++;
    }
  }
  return out;
}

export const EQ_BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
// 20 de benzi (câte o jumătate de octavă) și 30 de benzi (câte o treime de octavă, frecvențele standard ISO)
export const EQ_BANDS_20 = [31, 44, 63, 88, 125, 180, 250, 355, 500, 710, 1000, 1400, 2000, 2800, 4000, 5600, 8000, 11200, 16000, 20000];
export const EQ_BANDS_30 = [25, 31, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
// lățimea fiecărei benzi (Q): o octavă 1,41; o jumătate 2,87; o treime 4,32
export const EQ_Q = { 10: 1.41, 20: 2.87, 30: 4.32 };

/** Egalizator grafic (10, 20 sau 30 de benzi). gains: dB pentru fiecare bandă. */
export function graphicEq(chs, sr, { gains = [], output = 0 }, tick, bands = EQ_BANDS, q = EQ_Q[bands.length] || 1.41) {
  const coefs = [];
  bands.forEach((f, i) => {
    const g = gains[i] || 0;
    if (Math.abs(g) < 0.05 || f > sr * 0.45) return;
    coefs.push(biquad('peaking', f, sr, q, g));
  });
  return applyChain(chs, coefs, tick).then((out) => {
    if (output) {
      const k = Math.pow(10, output / 20);
      for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] *= k;
    }
    return out;
  });
}

/** Trece-sus / trece-jos Butterworth, 12 sau 24 dB pe octavă. */
export function passFilter(chs, sr, { kind = 'highpass', freq = 80, slope = 24 }, tick) {
  const qs = slope >= 24 ? [0.5412, 1.3066] : [Math.SQRT1_2];
  const coefs = qs.map((q) => biquad(kind, freq, sr, q));
  return applyChain(chs, coefs, tick);
}

const scaleOut = (out, db) => {
  if (db) {
    const k = Math.pow(10, db / 20);
    for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] *= k;
  }
  return out;
};

/**
 * Egalizator parametric: raft jos, trei benzi (frecvență, câștig, lățime Q), raft sus.
 * Benzile cu câștig 0 nu se aplică deloc.
 */
export async function parametricEq(chs, sr, p, tick) {
  const coefs = [];
  const add = (type, f, g, q) => {
    if (Math.abs(g) >= 0.05 && f < sr * 0.45) coefs.push(biquad(type, f, sr, q, g));
  };
  add('lowshelf', p.lowFreq, p.lowGain, Math.SQRT1_2);
  for (const b of [1, 2, 3]) add('peaking', p[`f${b}`], p[`g${b}`], p[`q${b}`]);
  add('highshelf', p.highFreq, p.highGain, Math.SQRT1_2);
  return scaleOut(await applyChain(chs, coefs, tick), p.output || 0);
}

/**
 * Bâzâitul rețelei electrice: filtre „notch” foarte înguste pe frecvența de bază (50 Hz în Europa)
 * și pe armonicele ei (100, 150, 200 Hz…). Restul sunetului rămâne neatins.
 */
export function humFilter(chs, sr, { freq = 50, harmonics = 5, q = 30 }, tick) {
  const coefs = [];
  for (let h = 1; h <= Math.max(1, Math.round(harmonics)); h++) {
    const f = freq * h;
    if (f < sr * 0.45) coefs.push(biquad('notch', f, sr, q));
  }
  return applyChain(chs, coefs, tick);
}

