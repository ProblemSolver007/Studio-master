// Efectele „de culoare” din programele noi (1.26), făcute de la zero: saturație (bandă / lampă), exciter, modelarea
// atacului (transient shaper), bas mono, tremolo, vibrato, modulator în inel, bitcrusher, wah-wah, vocoder,
// armonizator, corectarea tonului (ca „auto-tune”), întinderea extremă (Paulstretch) și masteringul dintr-un pas.
// Funcții pure pe canale Float32Array (testate în v126).

import { biquad, applyChain } from './filters.js';
import { fft } from './denoise.js';
import { timeStretch, pitchShift } from './timepitch.js';
import { varResample } from './drawn.js';
import { filtfilt, hannPeriodic, multibandCompressor, limitInPlace, truePeak, cachedLoudness } from './voice.js';
import { integratedLoudness } from '../stats.js';
import { dbToGain, subTick } from './common.js';

const noop = async () => {};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const TAU = 2 * Math.PI;
const spanOf = (p, n) => ({ off: p.span && p.span.offset ? p.span.offset : 0, total: Math.max(1, p.span && p.span.total ? p.span.total : n) });
const rmsOf = (chs) => {
  let s = 0;
  let k = 0;
  for (const x of chs) for (let i = 0; i < x.length; i++) (s += x[i] * x[i]), k++;
  return Math.sqrt(s / Math.max(1, k));
};
const scaleTo = (chs, target) => {
  const r = rmsOf(chs);
  if (r > 1e-9 && target > 1e-9) {
    const k = target / r;
    for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= k;
  }
  return chs;
};
/** Numere „la întâmplare”, dar aceleași la fiecare aplicare (mulberry32): ascultarea = rezultatul. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- supra-eșantionare 2× (mai puține „ecouri” metalice)
const OS_L = 31;
const OS_M = (OS_L - 1) / 2;
const OS_H = (() => {
  const h = new Float64Array(OS_L);
  const fc = 0.22; // față de rata dublă (0,25 = Nyquist-ul inițial)
  let s = 0;
  for (let k = 0; k < OS_L; k++) {
    const t = k - OS_M;
    const v = t === 0 ? 2 * fc : Math.sin(TAU * fc * t) / (Math.PI * t);
    const w = 0.42 - 0.5 * Math.cos((TAU * k) / (OS_L - 1)) + 0.08 * Math.cos((4 * Math.PI * k) / (OS_L - 1));
    h[k] = v * w;
    s += h[k];
  }
  for (let k = 0; k < OS_L; k++) h[k] /= s;
  return h;
})();

/**
 * Trece canalul printr-o funcție neliniară `shape` la rată dublă: sunetul se dublează (cu filtru), se deformează, se
 * filtrează și se ia din două în două. Așa armonicile de peste jumătatea ratei nu se mai întorc ca zgomot. Pe bucăți
 * (memorie mică); întârzierea filtrelor e compensată (ieșirea e aliniată cu intrarea).
 */
export function oversampled(x, shape) {
  const n = x.length;
  const y = new Float32Array(n);
  const CH = 65536;
  for (let i0 = 0; i0 < n; i0 += CH) {
    const i1 = Math.min(n, i0 + CH);
    const q0 = 2 * i0 + 2 * OS_M - (OS_L - 1);
    const q1 = 2 * (i1 - 1) + 2 * OS_M;
    const v = new Float64Array(q1 - q0 + 1);
    for (let q = q0; q <= q1; q++) {
      // u[q] = 2·Σ h[k]·z[q − k], z = x cu zerouri între eșantioane
      let u = 0;
      for (let k = (q & 1) === 0 ? 0 : 1; k < OS_L; k += 2) {
        const j = (q - k) >> 1;
        if (j >= 0 && j < n) u += OS_H[k] * x[j];
      }
      v[q - q0] = shape(2 * u);
    }
    for (let i = i0; i < i1; i++) {
      const m = 2 * i + 2 * OS_M;
      let s = 0;
      for (let k = 0; k < OS_L; k++) s += OS_H[k] * v[m - k - q0];
      y[i] = s;
    }
  }
  return y;
}

// ---------------------------------------------------------------- saturație
export const SAT_SHAPES = {
  tape: (u) => Math.tanh(u), // simetrică: armonici impare, vârfuri rotunjite (ca banda împinsă)
  tube: (u) => Math.tanh(u + 0.35) - Math.tanh(0.35), // asimetrică: și armonici pare („caldă”)
  soft: (u) => (u > 1 ? 2 / 3 : u < -1 ? -2 / 3 : u - (u * u * u) / 3) * 1.5, // tăiere moale, cea mai curată
};

/**
 * Saturație de bandă, de lampă sau moale: sunetul se împinge (`drive` dB) printr-o curbă care rotunjește vârfurile și
 * adaugă armonici; „căldura” (`warmth`) coboară puțin înaltele, `mix` amestecă cu originalul, iar cu `keepLevel`
 * nivelul (RMS) rămâne cel de la intrare.
 */
export async function saturation(chs, sr, p = {}, tick = noop) {
  const { mode = 'tape', drive = 6, warmth = 30, mix = 100, output = 0, keepLevel = true } = p;
  const shape = SAT_SHAPES[mode] || SAT_SHAPES.tape;
  const g = dbToGain(clamp(drive, 0, 36));
  const m = clamp(mix, 0, 100) / 100;
  const before = rmsOf(chs);
  const lpF = 20000 - clamp(warmth, 0, 100) * 140; // 0% = 20 kHz … 100% = 6 kHz
  const lp = lpF < sr * 0.45 ? biquad('lowpass', lpF, sr, Math.SQRT1_2) : null;
  const R = 1 - (TAU * 10) / sr; // DC (lampa e asimetrică)
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const w = oversampled(x, (u) => shape(u * g) / g);
    let x1 = 0;
    let y1 = 0;
    let z1 = 0;
    let z2 = 0;
    for (let i = 0; i < w.length; i++) {
      let v = w[i];
      if (mode === 'tube') {
        const d = v - x1 + R * y1;
        x1 = v;
        y1 = d;
        v = d;
      }
      if (lp) {
        const o = lp.b0 * v + z1;
        z1 = lp.b1 * v - lp.a1 * o + z2;
        z2 = lp.b2 * v - lp.a2 * o;
        v = o;
      }
      w[i] = x[i] * (1 - m) + v * m;
    }
    out.push(w);
    await tick((c + 1) / chs.length);
  }
  if (keepLevel) scaleTo(out, before);
  const og = dbToGain(output);
  if (og !== 1) for (const y of out) for (let i = 0; i < y.length; i++) y[i] *= og;
  return out;
}

// ---------------------------------------------------------------- exciter
/**
 * Exciter („aer”, strălucire): din înaltele de peste `freq` se fac armonici noi (pare = „cald”, impare = „strălucitor”),
 * care se adaugă peste sunet (`amount`). Sunetul de sub `freq` nu se atinge. Bun pe o voce înfundată sau pe un MP3 vechi.
 */
export async function exciter(chs, sr, p = {}, tick = noop) {
  const { freq = 3000, amount = 40, mode = 'warm' } = p;
  const f = clamp(freq, 500, sr * 0.4);
  const hp = [biquad('highpass', f, sr, Math.SQRT1_2)];
  const k = (clamp(amount, 0, 100) / 100) * 1.5;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    // înaltele fără defazare (înainte + înapoi): armonicile noi cad în pas cu sunetul
    const h = filtfilt(x, hp);
    for (let i = 0; i < h.length; i++) {
      const v = h[i];
      h[i] = mode === 'bright' ? Math.tanh(6 * v * v * v) : Math.tanh(4 * v * v);
    }
    // armonicile, fără partea de sub `freq` (unde ar „murdări” sunetul)
    const r = filtfilt(h, hp);
    for (let i = 0; i < r.length; i++) r[i] = x[i] + r[i] * k;
    out.push(r);
    await tick((c + 1) / chs.length);
  }
  return out;
}

// ---------------------------------------------------------------- modelarea atacului (transient shaper)
/**
 * Transient shaper: întărește sau înmoaie **atacul** (prima lovitură a unei tobe, consoanele) și, separat, **coada**
 * (ce rămâne după lovitură, ecoul camerei). Două perechi de urmăritoare de nivel (rapid / lent) spun unde e atac și
 * unde e coadă; ±100% ≈ ±9 dB acolo. Un sunet constant nu se schimbă.
 */
export async function transientShaper(chs, sr, p = {}, tick = noop) {
  const { attack = 0, sustain = 0, output = 0 } = p;
  const n = chs[0].length;
  const co = (ms) => Math.exp(-1 / ((ms / 1000) * sr));
  const sm = co(5); // puterea netezită pe ~5 ms (fără „ondulațiile” undei)
  const fA = co(1);
  const sA = co(25);
  const fR = co(60);
  const sR = co(400);
  let pw = 0;
  let e1 = 0; // atac rapid
  let e2 = 0; // atac lent
  let e3 = 0; // revenire lentă
  let e4 = 0; // revenire rapidă
  const ka = (clamp(attack, -100, 100) / 100) * 0.6;
  const ks = (clamp(sustain, -100, 100) / 100) * 0.6;
  const og = dbToGain(output);
  const out = chs.map(() => new Float32Array(n));
  const fol = (e, v, a, r) => (v > e ? a * e + (1 - a) * v : r * e + (1 - r) * v);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (const x of chs) s = Math.max(s, x[i] * x[i]);
    pw = sm * pw + (1 - sm) * s;
    const v = Math.sqrt(pw);
    e1 = fol(e1, v, fA, fR);
    e2 = fol(e2, v, sA, fR);
    e3 = fol(e3, v, fA, sR);
    e4 = fol(e4, v, fA, fR);
    const dbA = e1 > 1e-7 ? Math.max(0, 20 * Math.log10(e1 / Math.max(e2, 1e-9))) : 0;
    const dbS = e3 > 1e-7 ? Math.max(0, 20 * Math.log10(e3 / Math.max(e4, 1e-9))) : 0;
    const gdb = clamp(ka * dbA + ks * dbS, -24, 18);
    const g = Math.pow(10, gdb / 20) * og;
    for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * g;
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return out;
}

// ---------------------------------------------------------------- bas mono
/**
 * Basul (sub `freq`) adus în mono: diferența dintre stânga și dreapta se scoate doar acolo (fără defazare), restul
 * imaginii stereo rămâne neatins. La vinil, la radio și la boxele cu un singur subwoofer, basul stereo face probleme.
 */
export async function bassMono(chs, sr, { freq = 120 } = {}, tick = noop) {
  if (chs.length < 2) return chs.map((c) => c.slice());
  const [L, R] = chs;
  const n = L.length;
  const side = new Float32Array(n);
  for (let i = 0; i < n; i++) side[i] = (L[i] - R[i]) / 2;
  const low = filtfilt(side, [biquad('lowpass', clamp(freq, 20, 1000), sr, Math.SQRT1_2)]);
  await tick(0.7);
  const oL = new Float32Array(n);
  const oR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    oL[i] = L[i] - low[i];
    oR[i] = R[i] + low[i];
  }
  return [oL, oR, ...chs.slice(2).map((c) => c.slice())];
}

// ---------------------------------------------------------------- LFO
const LFO = {
  sine: (ph) => Math.sin(TAU * ph),
  triangle: (ph) => {
    const t = ph - Math.floor(ph);
    return t < 0.25 ? 4 * t : t < 0.75 ? 2 - 4 * t : 4 * t - 4;
  },
  square: (ph) => Math.tanh(5 * Math.sin(TAU * ph)), // pătrat cu margini rotunjite (fără clicuri)
};

/** Tremolo: volumul urcă și coboară regulat (`rate` Hz, `depth` %); cu `stereo` 180°, stânga și dreapta pe rând (panoramare). */
export async function tremolo(chs, sr, p = {}, tick = noop) {
  const { rate = 5, depth = 50, shape = 'sine', stereo = 0 } = p;
  const n = chs[0].length;
  const { off } = spanOf(p, n);
  const d = clamp(depth, 0, 100) / 100;
  const f = LFO[shape] || LFO.sine;
  const out = chs.map(() => new Float32Array(n));
  for (let c = 0; c < chs.length; c++) {
    const ph0 = c === 1 ? clamp(stereo, 0, 360) / 360 : 0;
    const x = chs[c];
    const y = out[c];
    for (let i = 0; i < n; i++) {
      const w = f(((off + i) * rate) / sr + ph0);
      y[i] = x[i] * (1 - d * (0.5 - 0.5 * w));
    }
    await tick((c + 1) / chs.length);
  }
  return out;
}

/** Valoarea la poziția fracționară `pos` (interpolare cubică Hermite; la margini se repetă capetele). */
function hermite(x, pos) {
  const n = x.length;
  const i = Math.floor(pos);
  const t = pos - i;
  const at = (k) => x[k < 0 ? 0 : k >= n ? n - 1 : k];
  const xm1 = at(i - 1);
  const x0 = at(i);
  const x1 = at(i + 1);
  const x2 = at(i + 2);
  const c1 = 0.5 * (x1 - xm1);
  const c2 = xm1 - 2.5 * x0 + 2 * x1 - 0.5 * x2;
  const c3 = 0.5 * (x2 - xm1) + 1.5 * (x0 - x1);
  return ((c3 * t + c2) * t + c1) * t + x0;
}

/**
 * Vibrato: tonul urcă și coboară regulat (`rate` Hz, cu cel mult `depth` cenți), ca la un cântăreț sau la o bandă
 * care „plânge”. Se face cu o întârziere care se mișcă (fără să schimbe durata).
 */
export async function vibrato(chs, sr, p = {}, tick = noop) {
  const { rate = 5.5, depth = 30, stereo = 0 } = p;
  const n = chs[0].length;
  const { off } = spanOf(p, n);
  const f = clamp(rate, 0.1, 20);
  // întârzierea D(t) = A·sin(2πft) dă tonul × (1 − 2πfA·cos): A din abaterea cerută
  const A = ((Math.pow(2, clamp(depth, 0, 600) / 1200) - 1) / (TAU * f)) * sr;
  const out = chs.map(() => new Float32Array(n));
  for (let c = 0; c < chs.length; c++) {
    const ph0 = c === 1 ? clamp(stereo, 0, 360) / 360 : 0;
    const x = chs[c];
    const y = out[c];
    for (let i = 0; i < n; i++) y[i] = hermite(x, i - A * Math.sin(TAU * (((off + i) * f) / sr + ph0)));
    await tick((c + 1) / chs.length);
  }
  return out;
}

/** Modulator în inel: sunetul înmulțit cu un ton (`freq` Hz): voce de robot (30–60 Hz), clopot, sunet metalic. */
export async function ringMod(chs, sr, p = {}, tick = noop) {
  const { freq = 440, mix = 100, shape = 'sine' } = p;
  const n = chs[0].length;
  const { off } = spanOf(p, n);
  const m = clamp(mix, 0, 100) / 100;
  const f = LFO[shape] || LFO.sine;
  return chs.map((x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] * (1 - m + m * f(((off + i) * freq) / sr));
    return y;
  });
}

/**
 * Bitcrusher (lo-fi): mai puțini biți (zgomot „granulat”) și o rată mai mică (sunet „de jucărie”, de joc vechi pe 8
 * biți), fără filtru, ca la aparatele vechi. `mix` amestecă cu originalul.
 */
export async function bitcrusher(chs, sr, p = {}, tick = noop) {
  const { bits = 8, rate = 11025, mix = 100 } = p;
  const n = chs[0].length;
  const q = Math.pow(2, clamp(Math.round(bits), 1, 24) - 1);
  const step = Math.max(1, sr / clamp(rate, 200, sr));
  const m = clamp(mix, 0, 100) / 100;
  return chs.map((x) => {
    const y = new Float32Array(n);
    let held = 0;
    let next = 0;
    for (let i = 0; i < n; i++) {
      if (i >= next) {
        held = Math.round(x[i] * q) / q;
        next += step;
      }
      y[i] = x[i] * (1 - m) + held * m;
    }
    return y;
  });
}

// ---------------------------------------------------------------- wah-wah
/**
 * Wah-wah: un filtru îngust (rezonant) care se plimbă între `low` și `high` Hz, fie singur, regulat (`mode` 'lfo',
 * `rate` Hz), fie după cât de tare e sunetul (`mode` 'auto': o notă tare îl deschide, ca un auto-wah de chitară).
 */
export async function wah(chs, sr, p = {}, tick = noop) {
  const { mode = 'lfo', rate = 1.5, low = 400, high = 2200, q = 5, sensitivity = 5, mix = 100, output = 0 } = p;
  const n = chs[0].length;
  const { off } = spanOf(p, n);
  const lo = clamp(Math.min(low, high), 50, sr * 0.4);
  const hi = clamp(Math.max(low, high), 60, sr * 0.45);
  const k = 1 / clamp(q, 0.5, 20);
  const m = clamp(mix, 0, 100) / 100;
  const og = dbToGain(output);
  const aA = Math.exp(-1 / (0.005 * sr));
  const aR = Math.exp(-1 / (0.15 * sr));
  const floor = -50 + (10 - clamp(sensitivity, 1, 10)) * 3;
  const st = chs.map(() => ({ s1: 0, s2: 0 }));
  const out = chs.map(() => new Float32Array(n));
  let env = 0;
  let a1 = 0;
  let a2 = 0;
  let a3 = 0;
  for (let i = 0; i < n; i++) {
    if (mode === 'auto') {
      let pk = 0;
      for (const x of chs) pk = Math.max(pk, Math.abs(x[i]));
      env = pk > env ? aA * env + (1 - aA) * pk : aR * env + (1 - aR) * pk;
    }
    if ((i & 15) === 0) {
      const pos = mode === 'auto' ? clamp((20 * Math.log10(env + 1e-9) - floor) / 30, 0, 1) : 0.5 - 0.5 * Math.cos(TAU * (((off + i) * rate) / sr));
      const fc = lo * Math.pow(hi / lo, pos);
      const g = Math.tan((Math.PI * fc) / sr);
      a1 = 1 / (1 + g * (g + k));
      a2 = g * a1;
      a3 = g * a2;
    }
    for (let c = 0; c < chs.length; c++) {
      const s = st[c];
      const v0 = chs[c][i];
      // filtrul cu variabile de stare (formă „topologică”, stabil și când frecvența se mișcă)
      const v3 = v0 - s.s2;
      const v1 = a1 * s.s1 + a2 * v3;
      const v2 = s.s2 + a2 * s.s1 + a3 * v3;
      s.s1 = 2 * v1 - s.s1;
      s.s2 = 2 * v2 - s.s2;
      const bp = 2 * k * v1; // banda, cu vârful la ~×2 (ca pedala)
      out[c][i] = (v0 * (1 - m) + bp * m) * og;
    }
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return out;
}

// ---------------------------------------------------------------- vocoder
const NOTE_HZ = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
const CHORDS = { single: [0], fifth: [0, 7], major: [0, 4, 7], minor: [0, 3, 7], octave: [0, 12] };
const bandpass = (f0, sr, q) => {
  const w0 = (TAU * f0) / sr;
  const al = Math.sin(w0) / (2 * q);
  const a0 = 1 + al;
  return { b0: al / a0, b1: 0, b2: -al / a0, a1: (-2 * Math.cos(w0)) / a0, a2: (1 - al) / a0 };
};
const polyBlep = (t, dt) => {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
};

/**
 * Vocoder („voce de robot” cântată): vocea (modulatorul) e împărțită în `bands` benzi; cât de tare e vocea în fiecare
 * bandă hotărăște cât de tare se aude acolo purtătorul — un sintetizator (dinte de fierăstrău pe nota / acordul ales),
 * zgomot (șoaptă) sau, pe stereo, canalul drept (stânga = vocea, dreapta = instrumentul). „Claritatea” lasă să treacă
 * și consoanele („s”, „t”) ale vocii, ca să se înțeleagă cuvintele.
 */
export async function vocoder(chs, sr, p = {}, tick = noop) {
  const { carrier = 'saw', note = 48, chord = 'single', bands = 16, release = 40, clarity = 30, mix = 100 } = p;
  const n = chs[0].length;
  const useRight = carrier === 'right' && chs.length >= 2;
  const mod = new Float32Array(n);
  if (useRight) mod.set(chs[0]);
  else for (const x of chs) for (let i = 0; i < n; i++) mod[i] += x[i] / chs.length;
  // purtătorul
  let car;
  if (useRight) car = chs[1];
  else {
    car = new Float32Array(n);
    if (carrier === 'noise') {
      const r = seeded(7);
      for (let i = 0; i < n; i++) car[i] = r() * 2 - 1;
    } else {
      const notes = (CHORDS[chord] || CHORDS.single).map((iv) => NOTE_HZ(clamp(Number(note), 24, 96) + iv));
      const ph = notes.map(() => 0);
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (let k = 0; k < notes.length; k++) {
          const dt = notes[k] / sr;
          v += 2 * ph[k] - 1 - polyBlep(ph[k], dt);
          ph[k] += dt;
          if (ph[k] >= 1) ph[k] -= 1;
        }
        car[i] = v / notes.length;
      }
    }
  }
  await tick(0.1);
  const B = clamp(Math.round(bands), 4, 40);
  const fLo = 120;
  const fHi = Math.min(8000, sr * 0.45);
  const edges = Array.from({ length: B + 1 }, (_, j) => fLo * Math.pow(fHi / fLo, j / B));
  const filt = Array.from({ length: B }, (_, j) => {
    const f0 = Math.sqrt(edges[j] * edges[j + 1]);
    return bandpass(f0, sr, f0 / (edges[j + 1] - edges[j]));
  });
  const S = new Float64Array(B * 8); // starea: 2 filtre pe modulator, 2 pe purtător
  const run = (b, o, c, v) => {
    const y = c.b0 * v + S[o];
    S[o] = c.b1 * v - c.a1 * y + S[o + 1];
    S[o + 1] = c.b2 * v - c.a2 * y;
    return y;
  };
  const co = (ms) => Math.exp(-1 / ((ms / 1000) * sr));
  const mA = co(3);
  const mR = co(clamp(release, 5, 500));
  const cA = co(10);
  const cR = co(120);
  const em = new Float64Array(B);
  const ec = new Float64Array(B);
  const hp = [biquad('highpass', Math.min(5000, sr * 0.4), sr, Math.SQRT1_2), biquad('highpass', Math.min(5000, sr * 0.4), sr, Math.SQRT1_2)];
  const [air] = await applyChain([mod], hp, noop);
  const kc = (clamp(clarity, 0, 100) / 100) * 0.8;
  const voc = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let b = 0; b < B; b++) {
      const c = filt[b];
      const mv = run(b, b * 8 + 2, c, run(b, b * 8, c, mod[i]));
      const cv = run(b, b * 8 + 6, c, run(b, b * 8 + 4, c, car[i]));
      const am = Math.abs(mv);
      em[b] = am > em[b] ? mA * em[b] + (1 - mA) * am : mR * em[b] + (1 - mR) * am;
      const ac = Math.abs(cv);
      ec[b] = ac > ec[b] ? cA * ec[b] + (1 - cA) * ac : cR * ec[b] + (1 - cR) * ac;
      // purtătorul „albit” în fiecare bandă (toate benzile la fel de tari), apoi cât cere vocea
      s += (cv / (ec[b] + 1e-4)) * em[b];
    }
    voc[i] = s + air[i] * kc;
    if ((i & 0xffff) === 0) await tick(0.1 + (0.85 * i) / n);
  }
  scaleTo([voc], rmsOf([mod]));
  const m = clamp(mix, 0, 100) / 100;
  return chs.map((x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] * (1 - m) + voc[i] * m;
    return y;
  });
}

// ---------------------------------------------------------------- armonizatorul
/**
 * Armonizator: încă una sau două voci, aceeași melodie mai sus sau mai jos cu intervalul ales (`v1`, `v2` semitonuri;
 * 'off' = fără, 0 = aceeași notă), cu volumul lor, puțin dezacordate (`detune` cenți) și întârziate (`delay` ms) ca să sune ca oameni
 * diferiți, așezate în stereo stânga / dreapta (`spread`).
 */
export async function harmonizer(chs, sr, p = {}, tick = noop) {
  const { v1 = 4, l1 = 70, v2 = 7, l2 = 60, detune = 6, delay = 15, spread = 60, dry = 100 } = p;
  const n = chs[0].length;
  // 'off' = vocea nu se folosește; 0 = aceeași notă (dublare, cu dezacordul)
  const voices = [
    { iv: v1, lvl: clamp(l1, 0, 100) / 100, side: -1, cents: -detune, dly: delay },
    { iv: v2, lvl: clamp(l2, 0, 100) / 100, side: 1, cents: detune, dly: delay * 1.6 },
  ]
    .filter((v) => v.iv !== 'off' && v.iv !== null && v.lvl > 0)
    .map((v) => ({ ...v, iv: Number(v.iv) }));
  const dg = clamp(dry, 0, 100) / 100;
  const out = chs.map((x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] * dg;
    return y;
  });
  const sp = clamp(spread, 0, 100) / 100;
  for (let k = 0; k < voices.length; k++) {
    const v = voices[k];
    const sh = await pitchShift(chs, sr, { semitones: v.iv, cents: v.cents }, subTick(tick, k / voices.length, (k + 1) / voices.length));
    const d = Math.round((clamp(v.dly, 0, 100) / 1000) * sr);
    for (let c = 0; c < out.length; c++) {
      // stânga / dreapta: vocea 1 spre stânga, vocea 2 spre dreapta (legea liniară)
      const pan = out.length >= 2 ? (c === 0 ? 1 - Math.max(0, v.side * sp) : c === 1 ? 1 + Math.min(0, v.side * sp) : 1) : 1;
      const g = v.lvl * pan;
      const y = out[c];
      const s = sh[c];
      for (let i = d; i < n; i++) y[i] += s[i - d] * g;
    }
  }
  return out;
}

// ---------------------------------------------------------------- tonul (detecție și corectare)
/**
 * Tonul cântat / vorbit, la fiecare `hop` eșantioane (YIN, pe sunetul redus la ~8 kHz): `f0[k]` în Hz, 0 = fără ton
 * (consoane, liniște, zgomot). Întoarce {hop, f0, conf}.
 */
export function detectPitch(chs, sr, { fmin = 70, fmax = 1000, hopMs = 5, threshold = 0.15 } = {}) {
  const n = chs[0].length;
  const D = Math.max(1, Math.floor(sr / 8000));
  const srd = sr / D;
  const mono = new Float32Array(n);
  for (const x of chs) for (let i = 0; i < n; i++) mono[i] += x[i] / chs.length;
  // trece-jos înainte de luat din D în D
  const lp = biquad('lowpass', Math.min(3000, srd * 0.4), sr, Math.SQRT1_2);
  let z1 = 0;
  let z2 = 0;
  let z3 = 0;
  let z4 = 0;
  const nd = Math.floor(n / D);
  const xd = new Float32Array(nd);
  for (let i = 0, j = 0; i < n; i++) {
    const v = mono[i];
    const y = lp.b0 * v + z1;
    z1 = lp.b1 * v - lp.a1 * y + z2;
    z2 = lp.b2 * v - lp.a2 * y;
    const w = lp.b0 * y + z3;
    z3 = lp.b1 * y - lp.a1 * w + z4;
    z4 = lp.b2 * y - lp.a2 * w;
    if (i % D === 0 && j < nd) xd[j++] = w;
  }
  const tMin = Math.max(2, Math.floor(srd / fmax));
  const tMax = Math.ceil(srd / fmin);
  const W = Math.max(tMax, Math.round(0.02 * srd));
  const hop = Math.max(1, Math.round((hopMs / 1000) * sr));
  const frames = Math.max(0, Math.floor(n / hop));
  const f0 = new Float32Array(frames);
  const conf = new Float32Array(frames);
  const d = new Float64Array(tMax + 2);
  for (let k = 0; k < frames; k++) {
    const c = Math.round((k * hop) / D) - ((W + tMax) >> 1); // fereastra centrată pe cadru
    if (c < 0 || c + W + tMax + 1 >= nd) continue;
    let e = 0;
    for (let j = 0; j < W; j++) e += xd[c + j] * xd[c + j];
    if (e / W < 1e-6) continue; // sub ~−60 dB: liniște
    d[0] = 1;
    let run = 0;
    let found = -1;
    for (let t = 1; t <= tMax; t++) {
      let s = 0;
      for (let j = 0; j < W; j++) {
        const q = xd[c + j] - xd[c + j + t];
        s += q * q;
      }
      run += s;
      d[t] = run > 0 ? (s * t) / run : 1;
      if (found < 0 && t >= tMin && t > 2 && d[t - 1] < threshold && d[t - 1] <= d[t] && d[t - 1] <= d[t - 2]) found = t - 1;
    }
    if (found < 0) continue;
    // poziția exactă a minimului (parabolă)
    const a = d[found - 1];
    const b = d[found];
    const g = d[found + 1];
    const den = a - 2 * b + g;
    const tt = found + (Math.abs(den) > 1e-12 ? clamp((0.5 * (a - g)) / den, -0.5, 0.5) : 0);
    // perioada exactă, la rata întreagă: corelația în jurul perioadei găsite (± un pas de decimare), cu parabolă
    const T = tt * D;
    const s0 = Math.round(k * hop - (W * D) / 2);
    const Wf = W * D;
    let per = T;
    if (D > 1 && s0 >= 0 && s0 + Wf + T + D + 2 < n) {
      const t0 = Math.max(2, Math.floor(T) - D - 1);
      const t1 = Math.ceil(T) + D + 1;
      let e0 = 0;
      for (let j = 0; j < Wf; j++) e0 += mono[s0 + j] * mono[s0 + j];
      const rc = new Float64Array(t1 - t0 + 1);
      let bi = -1;
      for (let t = t0; t <= t1; t++) {
        let xy = 0;
        let e1 = 0;
        for (let j = 0; j < Wf; j++) {
          const v = mono[s0 + j + t];
          xy += mono[s0 + j] * v;
          e1 += v * v;
        }
        rc[t - t0] = xy / Math.sqrt(e0 * e1 + 1e-30);
        if (bi < 0 || rc[t - t0] > rc[bi]) bi = t - t0;
      }
      if (bi > 0 && bi < rc.length - 1) {
        const ya = rc[bi - 1];
        const yb = rc[bi];
        const yc = rc[bi + 1];
        const dd = ya - 2 * yb + yc;
        per = t0 + bi + (Math.abs(dd) > 1e-12 ? clamp((0.5 * (ya - yc)) / dd, -0.5, 0.5) : 0);
      }
    }
    f0[k] = sr / per;
    conf[k] = 1 - b;
  }
  return { hop, f0, conf };
}

export const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  pentaMajor: [0, 2, 4, 7, 9],
  pentaMinor: [0, 3, 5, 7, 10],
};

/** Nota (în semitonuri MIDI, fracționar) cea mai apropiată de `midi` din gama (`key` 0 = Do, `scale`). */
export function nearestNote(midi, key = 0, scale = 'chromatic') {
  const deg = SCALES[scale] || SCALES.chromatic;
  let best = Math.round(midi);
  let bd = Infinity;
  const base = Math.floor(midi) - 13;
  for (let m = base; m <= base + 26; m++) {
    const pc = (((m - key) % 12) + 12) % 12;
    if (!deg.includes(pc)) continue;
    const dd = Math.abs(m - midi);
    if (dd < bd) {
      bd = dd;
      best = m;
    }
  }
  return best;
}

/** Schimbă tonul cu un raport care variază (`ratioAt(pos)`, pos = eșantionul din intrare); durata rămâne aceeași. */
export async function pitchByCurve(chs, sr, ratioAt, tick = noop) {
  const n = chs[0].length;
  const st = await timeStretch(chs, sr, (x) => ratioAt(x * n), subTick(tick, 0, 0.6));
  const P = st.frameStarts;
  const hop = st.hop;
  const origAt = (s) => {
    if (!P) return s;
    const k = s / hop;
    const i = Math.min(P.length - 2, Math.max(0, Math.floor(k)));
    return P[i] + (P[i + 1] - P[i]) * (k - i);
  };
  const res = await varResample(st, (s) => ratioAt(Math.min(n - 1, origAt(s))), subTick(tick, 0.6, 1));
  return res.map((c) => {
    if (c.length === n) return c;
    const o = new Float32Array(n);
    o.set(c.subarray(0, Math.min(n, c.length)));
    return o;
  });
}

/**
 * Corectarea tonului (ca „auto-tune”): tonul vocii se află la fiecare 5 ms și se trage spre cea mai apropiată notă din
 * gama aleasă (`key`, `scale`), cu viteza `speed` ms (0 = sare imediat pe notă, efectul „robotic” cunoscut; 50–100 ms
 * = natural) și cât de mult (`amount` %). Consoanele și liniștea nu se ating.
 */
export async function pitchCorrect(chs, sr, p = {}, tick = noop) {
  const { key = 0, scale = 'chromatic', speed = 40, amount = 100 } = p;
  const n = chs[0].length;
  const { hop, f0 } = detectPitch(chs, sr, {});
  await tick(0.2);
  const K = f0.length;
  if (!K) return chs.map((c) => c.slice());
  // corecția dorită (cenți) pe fiecare cadru, apoi netezită cu viteza aleasă
  const want = new Float64Array(K);
  const voiced = new Uint8Array(K);
  for (let k = 0; k < K; k++) {
    if (f0[k] > 0) {
      const midi = 69 + 12 * Math.log2(f0[k] / 440);
      want[k] = (nearestNote(midi, Number(key), scale) - midi) * 100 * (clamp(amount, 0, 100) / 100);
      voiced[k] = 1;
    }
  }
  // găurile scurte (≤ 30 ms) dintr-o notă țin corecția de dinainte; în rest, fără ton = fără corecție
  const gap = Math.round((0.03 * sr) / hop);
  for (let k = 0; k < K; k++) {
    if (voiced[k]) continue;
    let e = k;
    while (e < K && !voiced[e]) e++;
    if (k > 0 && e < K && e - k <= gap) for (let j = k; j < e; j++) want[j] = want[k - 1];
    k = e - 1;
  }
  const a = speed > 0 ? Math.exp(-hop / ((speed / 1000) * sr)) : 0;
  const cents = new Float64Array(K);
  let v = want[0];
  for (let k = 0; k < K; k++) {
    v = a * v + (1 - a) * want[k];
    cents[k] = v;
  }
  if (cents.every((c) => Math.abs(c) < 0.5)) return chs.map((c) => c.slice());
  const ratioAt = (pos) => {
    const u = pos / hop;
    const i = Math.min(K - 1, Math.max(0, Math.floor(u)));
    const j = Math.min(K - 1, i + 1);
    const c = cents[i] + (cents[j] - cents[i]) * clamp(u - i, 0, 1);
    return Math.pow(2, c / 1200);
  };
  return pitchByCurve(chs, sr, ratioAt, subTick(tick, 0.2, 1));
}

// ---------------------------------------------------------------- Paulstretch
/**
 * Întinderea extremă (după ideea lui „Paulstretch”): bucata devine de `stretch` ori mai lungă, fără să-și schimbe
 * tonul, transformată într-un nor de sunet lin, ca un fundal ambiental. Pe ferestre mari (`window` s), fiecare cu
 * frecvențele păstrate și fazele amestecate (aceleași pe toate canalele, ca imaginea stereo să rămână).
 */
export async function paulstretch(chs, sr, p = {}, tick = noop) {
  const { stretch = 8, window = 0.25 } = p;
  const n = chs[0].length;
  const S = clamp(stretch, 1, 100);
  const N = Math.max(256, 1 << Math.round(Math.log2(clamp(window, 0.02, 2) * sr)));
  const H = N >> 2;
  const w = hannPeriodic(N);
  const outLen = Math.max(1, Math.round(n * S));
  const frames = Math.ceil(outLen / H) + 4;
  const out = chs.map(() => new Float32Array(outLen + N));
  const rnd = seeded(12345);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const ph = new Float64Array(N >> 1);
  for (let k = 0; k < frames; k++) {
    const o = k * H - (N >> 1);
    const pos = Math.round(o / S); // de unde din bucată (centrul ferestrei urmează ieșirea)
    for (let b = 1; b < N >> 1; b++) ph[b] = TAU * rnd();
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      for (let i = 0; i < N; i++) {
        const j = pos + i;
        re[i] = j >= 0 && j < n ? x[j] * w[i] : 0;
        im[i] = 0;
      }
      fft(re, im);
      // aceleași frecvențe, faze la întâmplare (simetric, ca ieșirea să fie reală)
      re[0] = Math.abs(re[0]);
      im[0] = 0;
      re[N >> 1] = 0;
      im[N >> 1] = 0;
      for (let b = 1; b < N >> 1; b++) {
        const mag = Math.hypot(re[b], im[b]);
        re[b] = mag * Math.cos(ph[b]);
        im[b] = mag * Math.sin(ph[b]);
        re[N - b] = re[b];
        im[N - b] = -im[b];
      }
      fft(re, im, true);
      const y = out[c];
      for (let i = 0; i < N; i++) {
        const t = o + i;
        // fazele la întâmplare: ferestrele se adună „în putere”, nu în amplitudine (de aici 0,75, nu 1,5)
        if (t >= 0 && t < y.length) y[t] += (re[i] * w[i]) / 0.75;
      }
    }
    if ((k & 63) === 0) await tick(k / frames);
  }
  return out.map((y) => y.slice(0, outLen));
}

// ---------------------------------------------------------------- mastering dintr-un pas
export const MASTER_STYLES = {
  balanced: { eq: [['lowshelf', 100, 0.7, 1], ['peaking', 300, 0.8, -1], ['highshelf', 10000, 0.7, 1.5]], mb: [[-24, 1.8], [-22, 1.5], [-22, 1.5], [-24, 1.8]] },
  warm: { eq: [['lowshelf', 120, 0.7, 2], ['peaking', 3000, 0.8, -0.8], ['highshelf', 8000, 0.7, -1]], mb: [[-24, 2], [-22, 1.5], [-22, 1.4], [-24, 1.6]] },
  bright: { eq: [['peaking', 250, 0.8, -1.5], ['highshelf', 8000, 0.7, 3]], mb: [[-24, 1.8], [-22, 1.5], [-22, 1.5], [-26, 2]] },
  loud: { eq: [['lowshelf', 80, 0.7, 1.5], ['peaking', 400, 0.8, -1.5], ['highshelf', 10000, 0.7, 2]], mb: [[-26, 3], [-24, 2.5], [-24, 2.5], [-26, 3]] },
  voice: { eq: [['highpass', 80, 0.7, 0], ['peaking', 250, 1, -2], ['peaking', 3500, 0.9, 2]], mb: [[-28, 2.5], [-24, 2], [-22, 2], [-26, 2.5]] },
};

/**
 * Mastering dintr-un pas, pentru o piesă sau o emisiune terminată: curățenie sub 25 Hz, egalizare după stilul ales,
 * compresor pe 4 benzi (după ce bucata e adusă la un nivel de lucru), basul în mono, lățimea stereo, apoi loudness-ul
 * țintă (LUFS) cu vârful real sub −1 dBTP. `intensity` (%) = cât de mult din egalizare și compresie.
 * `p.whole` (la ascultarea de probă) = toată bucata: nivelul se potrivește după tot. `out.info` ca la loudness.
 */
export async function mastering(chs, sr, p = {}, tick = noop) {
  const { style = 'balanced', target = -14, intensity = 60, width = 100, truePeak: tpDb = -1 } = p;
  const st = MASTER_STYLES[style] || MASTER_STYLES.balanced;
  const a = clamp(intensity, 0, 100) / 100;
  const n = chs[0].length;
  const whole = p.whole && p.whole[0] && p.whole[0].length > n ? p.whole : null;
  const Lin = await cachedLoudness(whole || chs, sr);
  if (Lin == null) {
    const same = chs.map((c) => c.slice());
    same.info = { before: null };
    return same;
  }
  // 1) nivelul de lucru (−20 LUFS), ca pragurile compresorului să însemne același lucru pentru orice bucată
  const pre = dbToGain(clamp(-20 - Lin, -24, 24));
  let y = chs.map((x) => {
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = x[i] * pre;
    return o;
  });
  // 2) curățenie + egalizare
  const eq = [biquad('highpass', 25, sr, Math.SQRT1_2)];
  for (const [type, f, q, g] of st.eq) if (f < sr * 0.45) eq.push(biquad(type, f, sr, q, g * a));
  y = await applyChain(y, eq, subTick(tick, 0, 0.15));
  // 3) compresorul pe benzi
  const mb = { f1: 120, f2: 1000, f3: 6000, attack: 15, release: 180, output: 0, limit: false };
  st.mb.forEach(([t, r], k) => {
    mb[`t${k + 1}`] = t;
    mb[`r${k + 1}`] = 1 + (r - 1) * a;
    mb[`g${k + 1}`] = 0;
  });
  y = await multibandCompressor(y, sr, mb, subTick(tick, 0.15, 0.6));
  // 4) basul în mono și lățimea stereo
  if (y.length >= 2) {
    y = await bassMono(y, sr, { freq: 120 }, noop);
    const k = clamp(width, 0, 200) / 100;
    if (Math.abs(k - 1) > 1e-3) {
      const [L, R] = y;
      for (let i = 0; i < n; i++) {
        const m = (L[i] + R[i]) / 2;
        const s = ((L[i] - R[i]) / 2) * k;
        L[i] = m + s;
        R[i] = m - s;
      }
    }
  }
  await tick(0.7);
  // 5) loudness-ul țintă: măsurat pe ce a ieșit (la ascultare: estimat pentru toată bucata, din cât a schimbat lanțul)
  const Lout = await integratedLoudness(y, sr);
  let est = Lout;
  if (whole) {
    const Lhead = await integratedLoudness(chs, sr);
    // cât a schimbat lanțul (cu tot cu nivelul de lucru) pe început, adăugat la loudness-ul întregii bucăți
    est = Lhead != null && Lout != null ? Lin + (Lout - Lhead) : Lout;
  }
  if (est == null) est = -20;
  const g = dbToGain(target - est);
  for (const x of y) for (let i = 0; i < n; i++) x[i] *= g;
  await limitInPlace(y, sr, tpDb - 0.05, { release: 80, lookahead: 1.5, truePeak: true }, subTick(tick, 0.75, 1));
  y.info = { before: Lin, after: whole ? null : await integratedLoudness(y, sr), peak: truePeak(y) };
  return y;
}
