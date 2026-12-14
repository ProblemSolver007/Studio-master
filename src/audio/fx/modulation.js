// Modulație și distorsiune: chorus, flanger, distorsiune.

import { dbToGain } from './common.js';
import { biquad } from './filters.js';

/** Citește x la o poziție fracționară (interpolare liniară); înainte de început = liniște. */
const at = (x, p) => {
  if (p < 0) return 0;
  const i = Math.floor(p);
  const f = p - i;
  const a = x[i] || 0;
  return f ? a + ((x[i + 1] || 0) - a) * f : a;
};

/**
 * Chorus: câteva copii ale sunetului, fiecare întârziată puțin și cu întârzierea „legănată” lent,
 * ca mai multe voci care cântă aproape la unison.
 */
export async function chorus(chs, sr, { voices = 3, delay = 20, depth = 3, rate = 0.8, mix = 50 }, tick) {
  const n = chs[0].length;
  const V = Math.max(1, Math.round(voices));
  const m = Math.min(1, Math.max(0, mix / 100));
  const base = (delay / 1000) * sr;
  const dep = (depth / 1000) * sr;
  return Promise.all(
    chs.map(async (x, c) => {
      const y = new Float32Array(n);
      const w = [];
      for (let v = 0; v < V; v++) w.push({ k: (2 * Math.PI * rate * (1 + 0.13 * v)) / sr, ph: (2 * Math.PI * v) / V + (c * Math.PI) / 2 });
      for (let i = 0; i < n; i++) {
        let acc = 0;
        for (const o of w) acc += at(x, i - (base + dep * (0.5 + 0.5 * Math.sin(o.k * i + o.ph))));
        y[i] = (1 - m / 2) * x[i] + ((m / 2) * acc) / V; // originalul rămâne în prim-plan
        if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
      }
      return y;
    }),
  );
}

/**
 * Flanger: o singură copie, foarte puțin întârziată (câteva ms), cu întârzierea care urcă și coboară
 * și cu reacție (feedback): sunetul „de avion” din anii ’70.
 */
export async function flanger(chs, sr, { delay = 1, depth = 2, rate = 0.25, feedback = 50, mix = 50 }, tick) {
  const n = chs[0].length;
  const m = Math.min(1, Math.max(0, mix / 100));
  const fb = Math.max(-0.95, Math.min(0.95, feedback / 100));
  const base = Math.max(1, (delay / 1000) * sr);
  const dep = (depth / 1000) * sr;
  const k = (2 * Math.PI * rate) / sr;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const wet = new Float32Array(n);
    const y = new Float32Array(n);
    const ph = (c * Math.PI) / 2;
    for (let i = 0; i < n; i++) {
      const d = base + dep * (0.5 - 0.5 * Math.cos(k * i + ph));
      wet[i] = at(x, i - d) + fb * at(wet, i - d);
      y[i] = (1 - m) * x[i] + m * wet[i];
      if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
    }
    out.push(y);
  }
  return out;
}

const SHAPES = {
  soft: (v) => Math.tanh(v), // rotunjește vârfurile (ca un amplificator împins)
  hard: (v) => (v > 1 ? 1 : v < -1 ? -1 : v), // taie brusc
  tube: (v) => (v >= 0 ? 1 - Math.exp(-v) : -(1 - Math.exp(1.6 * v)) / 1.6), // asimetric, „cald” (armonici pare)
};

/** Distorsiune: amplific (drive), deformez vârfurile, apoi un filtru pentru culoare (ton). */
export async function distortion(chs, sr, { drive = 12, kind = 'soft', tone = 8000, mix = 100, output = -6 }, tick) {
  const n = chs[0].length;
  const g = dbToGain(drive);
  const outG = dbToGain(output);
  const m = Math.min(1, Math.max(0, mix / 100));
  const shape = SHAPES[kind] || SHAPES.soft;
  const lp = tone < sr * 0.45 ? biquad('lowpass', tone, sr) : null;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const y = new Float32Array(n);
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < n; i++) {
      let w = shape(x[i] * g);
      if (lp) {
        const v = lp.b0 * w + z1;
        z1 = lp.b1 * w - lp.a1 * v + z2;
        z2 = lp.b2 * w - lp.a2 * v;
        w = v;
      }
      y[i] = ((1 - m) * x[i] + m * w) * outG;
      if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
    }
    out.push(y);
  }
  return out;
}
