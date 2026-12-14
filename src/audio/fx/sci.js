// Efectele din Cool Edit Pro care lipseau (1.18), partea de filtre:
// - filtrele „științifice” (Butterworth, Cebîșev, Bessel; trece-jos / trece-sus / trece-bandă / oprește-bandă);
// - egalizatorul dinamic (o bandă care se coboară sau se ridică singură după cât de tare e ea);
// - eliminarea decalajului DC;
// - împărțirea pe benzi de frecvență (Frequency Band Splitter), cu filtre Linkwitz–Riley care adunate dau sunetul întreg.
// Formulele sunt cele clasice din manualele de filtre (prototip analogic normalizat → transformarea biliniară).

import { applyChain, biquad } from './filters.js';
import { subTick } from './common.js';

// ---------------------------------------------------------------- numere complexe (doar cât trebuie)
const C = (re, im = 0) => ({ re, im });
const cadd = (a, b) => C(a.re + b.re, a.im + b.im);
const csub = (a, b) => C(a.re - b.re, a.im - b.im);
const cmul = (a, b) => C(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => {
  const d = b.re * b.re + b.im * b.im;
  return C((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const cabs = (a) => Math.hypot(a.re, a.im);

const fact = (n) => {
  let f = 1;
  for (let i = 2; i <= n; i++) f *= i;
  return f;
};

/** Coeficienții polinomului Bessel invers θn(s) (de la s^0 la s^n). */
function besselPoly(n) {
  const a = [];
  for (let k = 0; k <= n; k++) a.push(fact(2 * n - k) / (2 ** (n - k) * fact(k) * fact(n - k)));
  return a;
}

/** Rădăcinile unui polinom (coeficienți de la s^0), metoda Durand–Kerner. */
function roots(coef) {
  const n = coef.length - 1;
  const lead = coef[n];
  const p = coef.map((c) => c / lead);
  const ev = (z) => {
    let r = C(1);
    for (let k = n - 1; k >= 0; k--) r = cadd(cmul(r, z), C(p[k]));
    return r;
  };
  let z = [];
  for (let k = 0; k < n; k++) z.push(C(Math.cos((2 * Math.PI * k) / n + 0.4) * 1.2, Math.sin((2 * Math.PI * k) / n + 0.4) * 1.2));
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let den = C(1);
      for (let j = 0; j < n; j++) if (j !== i) den = cmul(den, csub(zi, z[j]));
      const d = cdiv(ev(zi), den);
      moved = Math.max(moved, cabs(d));
      return csub(zi, d);
    });
    if (moved < 1e-14) break;
  }
  return z;
}

/**
 * Polii prototipului trece-jos (analogic, tăietura la 1 rad/s), doar cei din semiplanul stâng.
 * Întoarce { poles, gain } — gain = câștigul în banda de trecere de care se ține cont la Cebîșev cu ordin par.
 */
export function prototype(family, order, ripple = 1) {
  const n = Math.max(1, Math.min(12, Math.round(order)));
  const poles = [];
  let gain = 1;
  if (family === 'chebyshev') {
    const eps = Math.sqrt(10 ** (ripple / 10) - 1);
    const mu = Math.asinh(1 / eps) / n;
    for (let k = 1; k <= n; k++) {
      const th = (Math.PI * (2 * k - 1)) / (2 * n);
      poles.push(C(-Math.sinh(mu) * Math.sin(th), Math.cosh(mu) * Math.cos(th)));
    }
    if (n % 2 === 0) gain = 1 / Math.sqrt(1 + eps * eps);
  } else if (family === 'bessel') {
    const r = roots(besselPoly(n));
    // tăietura la −3 dB pe 1 rad/s (polinomul Bessel are întârzierea egală cu 1 s, nu tăietura)
    const mag2 = (w) => {
      let h = C(1);
      for (const p of r) h = cmul(h, cdiv(C(-p.re, -p.im), csub(C(0, w), p)));
      return cabs(h) ** 2;
    };
    let lo = 0.01;
    let hi = 100;
    for (let it = 0; it < 200; it++) {
      const mid = Math.sqrt(lo * hi);
      if (mag2(mid) > 0.5) lo = mid;
      else hi = mid;
    }
    const w3 = Math.sqrt(lo * hi);
    for (const p of r) poles.push(C(p.re / w3, p.im / w3));
  } else {
    for (let k = 1; k <= n; k++) {
      const th = (Math.PI * (2 * k + n - 1)) / (2 * n);
      poles.push(C(Math.cos(th), Math.sin(th)));
    }
  }
  return { poles, gain };
}

/** Transformarea biliniară a unei secțiuni analogice (b2 s² + b1 s + b0) / (a2 s² + a1 s + a0). */
function bilinear([b2, b1, b0], [a2, a1, a0], K) {
  const K2 = K * K;
  const A0 = a2 * K2 + a1 * K + a0;
  return {
    b0: (b2 * K2 + b1 * K + b0) / A0,
    b1: (2 * b0 - 2 * b2 * K2) / A0,
    b2: (b2 * K2 - b1 * K + b0) / A0,
    a1: (2 * a0 - 2 * a2 * K2) / A0,
    a2: (a2 * K2 - a1 * K + a0) / A0,
  };
}

/** Secțiunile (biquad) unui filtru trece-jos sau trece-sus de familia aleasă, la frecvența fc. */
export function sciSections(family, kind, order, fc, sr, ripple = 1) {
  const { poles, gain } = prototype(family, order, ripple);
  const f = Math.min(Math.max(fc, 1), sr * 0.49);
  const K = 2 * sr;
  const W = K * Math.tan((Math.PI * f) / sr); // tăietura „pre-deformată”, ca să cadă exact pe fc după biliniară
  const secs = [];
  const used = new Set();
  for (let i = 0; i < poles.length; i++) {
    if (used.has(i)) continue;
    const p = poles[i];
    used.add(i);
    if (Math.abs(p.im) < 1e-9) {
      // pol real: secțiune de ordinul 1
      const a = -p.re; // > 0
      secs.push(kind === 'highpass' ? bilinear([0, 1, 0], [0, 1, W / a], K) : bilinear([0, 0, W * a], [0, 1, W * a], K));
      continue;
    }
    // perechea conjugată
    for (let j = i + 1; j < poles.length; j++) if (!used.has(j) && Math.abs(poles[j].re - p.re) < 1e-9 && Math.abs(poles[j].im + p.im) < 1e-9) used.add(j);
    const m2 = p.re * p.re + p.im * p.im;
    const re = p.re;
    if (kind === 'highpass') {
      // s → W/s: H(s) = s² / (s² − 2 W re/m2 · s + W²/m2)
      secs.push(bilinear([1, 0, 0], [1, (-2 * W * re) / m2, (W * W) / m2], K));
    } else {
      secs.push(bilinear([0, 0, W * W * m2], [1, -2 * W * re, W * W * m2], K));
    }
  }
  if (gain !== 1 && secs.length) {
    const s = secs[0];
    s.b0 *= gain;
    s.b1 *= gain;
    s.b2 *= gain;
  }
  return secs;
}

/** Răspunsul (câștigul, ca număr) unui lanț de secțiuni la frecvența f — pentru teste și pentru fereastră. */
export function chainGain(secs, f, sr) {
  const w = (2 * Math.PI * f) / sr;
  const z1 = C(Math.cos(w), -Math.sin(w));
  const z2 = cmul(z1, z1);
  let h = C(1);
  for (const s of secs) {
    const num = cadd(cadd(C(s.b0), cmul(C(s.b1), z1)), cmul(C(s.b2), z2));
    const den = cadd(cadd(C(1), cmul(C(s.a1), z1)), cmul(C(s.a2), z2));
    h = cmul(h, cdiv(num, den));
  }
  return cabs(h);
}

/** Filtrele științifice: trece-bandă = trece-sus la f1 apoi trece-jos la f2; oprește-bandă = trece-jos la f1 + trece-sus la f2. */
export async function sciFilter(chs, sr, { family = 'butterworth', kind = 'lowpass', order = 4, f1 = 1000, f2 = 4000, ripple = 1 }, tick) {
  const lo = Math.min(f1, f2);
  const hi = Math.max(f1, f2);
  if (kind === 'lowpass' || kind === 'highpass') return applyChain(chs, sciSections(family, kind, order, f1, sr, ripple), tick);
  if (kind === 'bandpass') return applyChain(chs, [...sciSections(family, 'highpass', order, lo, sr, ripple), ...sciSections(family, 'lowpass', order, hi, sr, ripple)], tick);
  const a = await applyChain(chs, sciSections(family, 'lowpass', order, lo, sr, ripple), subTick(tick, 0, 0.5));
  const b = await applyChain(chs, sciSections(family, 'highpass', order, hi, sr, ripple), subTick(tick, 0.5, 1));
  return a.map((x, c) => {
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] + b[c][i];
    return y;
  });
}

// ---------------------------------------------------------------- egalizatorul dinamic
/**
 * O bandă (frecvență, lățime) care se coboară singură când e prea tare (de ex. „s”-urile ascuțite: de-esser)
 * sau se ridică singură când e prea încet. Nivelul se măsoară doar în banda aceea (pe toate canalele deodată).
 */
export async function dynamicEq(chs, sr, { freq = 6000, q = 2, threshold = -30, ratio = 4, range = 12, mode = 'cut', attack = 2, release = 80 }, tick) {
  const n = chs[0].length;
  // detectorul: un trece-bandă pe frecvența aleasă (doar banda aceea decide cât se coboară / ridică)
  const bp = (() => {
    const w0 = (2 * Math.PI * Math.min(freq, sr * 0.49)) / sr;
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * Math.cos(w0)) / a0, a2: (1 - alpha) / a0 };
  })();
  const aA = Math.exp(-1 / (Math.max(0.1, attack) * 0.001 * sr));
  const aR = Math.exp(-1 / (Math.max(1, release) * 0.001 * sr));
  const slope = 1 - 1 / Math.max(1, ratio);
  const BLOCK = 32;
  const out = chs.map(() => new Float32Array(n));
  const dz = chs.map(() => [0, 0]);
  const fz = chs.map(() => [0, 0]);
  let env = 0;
  let coef = biquad('peaking', freq, sr, q, 0);
  let gNow = 0;
  for (let s = 0; s < n; s += BLOCK) {
    const e = Math.min(n, s + BLOCK);
    // nivelul benzii (vârf urmărit, în dB)
    for (let i = s; i < e; i++) {
      let pk = 0;
      for (let c = 0; c < chs.length; c++) {
        const v = chs[c][i];
        const z = dz[c];
        const y = bp.b0 * v + z[0];
        z[0] = bp.b1 * v - bp.a1 * y + z[1];
        z[1] = bp.b2 * v - bp.a2 * y;
        pk = Math.max(pk, Math.abs(y));
      }
      env = pk > env ? aA * env + (1 - aA) * pk : aR * env + (1 - aR) * pk;
    }
    const lev = 20 * Math.log10(env + 1e-9);
    let g = 0;
    if (mode === 'boost') g = lev < threshold && lev > -90 ? Math.min(range, (threshold - lev) * slope) : 0;
    else g = lev > threshold ? -Math.min(range, (lev - threshold) * slope) : 0;
    if (Math.abs(g - gNow) > 0.05) {
      gNow = g;
      coef = biquad('peaking', freq, sr, q, gNow);
    }
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      const y = out[c];
      const z = fz[c];
      for (let i = s; i < e; i++) {
        const v = x[i];
        const o = coef.b0 * v + z[0];
        z[0] = coef.b1 * v - coef.a1 * o + z[1];
        z[1] = coef.b2 * v - coef.a2 * o;
        y[i] = o;
      }
    }
    if ((s & 0x3ffff) < BLOCK) await tick(s / n);
  }
  return out;
}

// ---------------------------------------------------------------- decalajul DC
/** Scoate decalajul DC: scade media (exact) sau, pentru decalaje care se schimbă în timp, un trece-sus blând la 10 Hz. */
export async function removeDc(chs, sr, { mode = 'mean' }, tick) {
  if (mode === 'filter') return applyChain(chs, sciSections('butterworth', 'highpass', 2, 10, sr), tick);
  return chs.map((x) => {
    let m = 0;
    for (let i = 0; i < x.length; i++) m += x[i];
    m /= x.length || 1;
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = x[i] - m;
    return y;
  });
}

// ---------------------------------------------------------------- împărțirea pe benzi
const lr4 = (kind, f, sr) => {
  const s = biquad(kind, f, sr, Math.SQRT1_2);
  return [s, { ...s }];
};

/**
 * Împarte sunetul în benzi de frecvență (2…5), cu filtre Linkwitz–Riley de ordinul 4. Benzile de jos trec și prin
 * filtrele „trece-tot” ale tăieturilor de deasupra, ca toate benzile adunate la loc să dea sunetul întreg (aceeași
 * tărie la toate frecvențele). Întoarce o listă de benzi, fiecare cu canalele ei.
 */
export async function splitBands(chs, sr, freqs, tick) {
  const fs = [...freqs].filter((f) => f > 10 && f < sr / 2).sort((a, b) => a - b);
  const bands = [];
  let rest = chs;
  const steps = fs.length * 2 + (fs.length * (fs.length - 1)) / 2 || 1;
  let k = 0;
  const t = () => subTick(tick, k / steps, ++k / steps);
  for (let i = 0; i < fs.length; i++) {
    bands.push(await applyChain(rest, lr4('lowpass', fs[i], sr), t()));
    rest = await applyChain(rest, lr4('highpass', fs[i], sr), t());
  }
  bands.push(rest);
  // trece-tot: banda i trece și prin tăieturile de deasupra ei (i+1 …), ca fazele să se potrivească la adunare
  for (let i = 0; i < bands.length - 1; i++) {
    for (let j = i + 1; j < fs.length; j++) {
      const lo = await applyChain(bands[i], lr4('lowpass', fs[j], sr), noop);
      const hi = await applyChain(bands[i], lr4('highpass', fs[j], sr), t());
      bands[i] = lo.map((x, c) => {
        const y = new Float32Array(x.length);
        for (let s = 0; s < x.length; s++) y[s] = x[s] + hi[c][s];
        return y;
      });
    }
  }
  return bands;
}
const noop = async () => {};
