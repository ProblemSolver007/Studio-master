// Efectele din Cool Edit Pro 2 care mai lipseau (1.25), făcute de la zero: Pan/Expand, Delay, Full Reverb, QuickVerb,
// Notch Filter, Quick Filter, Music. Plus două simple din programele noi: Bas și înalte, Repetă bucata.
// Funcții pure pe canale Float32Array (testate în v125).

import { biquad, applyChain } from './filters.js';
import { dbToGain } from './common.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Un filtru biquad pe un canal (forma directă II transpusă), pe loc, cu starea dată (pentru filtre care se schimbă în timp). */
function runBq(c, x, from, to, st) {
  let { z1, z2 } = st;
  for (let i = from; i < to; i++) {
    const v = x[i];
    const y = c.b0 * v + z1;
    z1 = c.b1 * v - c.a1 * y + z2;
    z2 = c.b2 * v - c.a2 * y;
    x[i] = y;
  }
  st.z1 = Math.abs(z1) < 1e-25 ? 0 : z1;
  st.z2 = Math.abs(z2) < 1e-25 ? 0 : z2;
}

// ---------------------------------------------------------------- Pan/Expand
/**
 * Ca „Pan/Expand” din Cool Edit Pro: sunetul din centru (ce e la fel în stânga și în dreapta) se mută spre stânga sau
 * dreapta (`center`, −100…100), iar diferența dintre canale (lățimea) se micșorează sau se mărește (`expand`, 0…300%).
 */
export async function panExpand(chs, sr, { center = 0, expand = 100 } = {}) {
  if (chs.length < 2) return chs.map((c) => c.slice());
  const [L, R] = chs;
  const n = L.length;
  const p = clamp(center, -100, 100) / 100;
  const gl = Math.min(1, 1 - p); // centrul spre dreapta = mai puțin în stânga
  const gr = Math.min(1, 1 + p);
  const k = Math.max(0, expand) / 100;
  const oL = new Float32Array(n);
  const oR = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const m = (L[i] + R[i]) / 2;
    const s = ((L[i] - R[i]) / 2) * k;
    oL[i] = m * gl + s;
    oR[i] = m * gr - s;
  }
  return [oL, oR];
}

// ---------------------------------------------------------------- Delay
/** Ca „Delay” din Cool Edit Pro: o singură repetare, cu întârzierea și volumul ei pe fiecare canal (și faza întoarsă, la cerere). */
export async function simpleDelay(chs, sr, { left = 200, right = 200, wetL = 50, wetR = 50, invL = false, invR = false } = {}) {
  const n = chs[0].length;
  return chs.map((x, c) => {
    const right1 = c === 1;
    const d = Math.round((Math.max(0, right1 ? right : left) / 1000) * sr);
    const g = (Math.max(0, right1 ? wetR : wetL) / 100) * ((right1 ? invR : invL) ? -1 : 1);
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i] + (i >= d ? x[i - d] * g : 0);
    return y;
  });
}

// ---------------------------------------------------------------- Full Reverb
const ER_TAPS = [
  // [întârzierea față de mărimea camerei (×), volumul, stânga / dreapta]
  [0.13, 0.84, -0.7],
  [0.21, 0.76, 0.6],
  [0.29, 0.69, -0.4],
  [0.36, 0.62, 0.8],
  [0.45, 0.55, -0.9],
  [0.53, 0.5, 0.3],
  [0.62, 0.45, -0.2],
  [0.71, 0.41, 0.7],
  [0.8, 0.37, -0.6],
  [0.88, 0.33, 0.5],
  [0.95, 0.3, -0.3],
  [1.0, 0.27, 0.9],
];
// lungimile liniilor (eșantioane la 44,1 kHz), numere prime, ca ecourile să nu se suprapună
const FDN_LEN = [1433, 1601, 1867, 2053, 2251, 2399, 2617, 2797];

/** Un biquad cu starea lui, pentru un eșantion (forma directă II transpusă). */
const bqStep = (c, st, v) => {
  const y = c.b0 * v + st[0];
  st[0] = c.b1 * v - c.a1 * y + st[1];
  st[1] = c.b2 * v - c.a2 * y;
  return y;
};

/**
 * Ca „Full Reverb” din Cool Edit Pro: reflexii timpurii (după mărimea camerei) + coada reverberației (o rețea de 8 linii
 * de întârziere cu reacție, matrice Householder), cu timpul de stingere (`decay`, s), atenuarea înaltelor în coadă
 * (`damping`, Hz), pre-întârziere, lățime și „culoare” (joase / medii / înalte, dB), apoi amestecul.
 * Totul curge eșantion cu eșantion (doar ieșirea are mărimea bucății): merge și pe o pistă de o oră.
 */
export async function fullReverb(chs, sr, p = {}, tick = async () => {}) {
  const { size = 30, decay = 1.6, preDelay = 15, early = 60, damping = 6000, lowCut = 80, width = 100, wet = 30, dry = 100, colorLow = 0, colorMid = 0, colorHigh = 0 } = p;
  const n = chs[0].length;
  const nc = chs.length;
  const stereo = nc >= 2;
  // intrarea reverberației: media canalelor, fără bas (o cameră nu „bubuie” la 30 Hz)
  const hp = biquad('highpass', clamp(lowCut, 20, 1000), sr);
  const hpSt = [0, 0];
  const pre = Math.round((clamp(preDelay, 0, 500) / 1000) * sr);
  const erMax = (2 * clamp(size, 2, 100)) / 343; // „mărimea” în m → cât durează drumul (s) până la cea mai depărtată reflexie
  const erG = clamp(early, 0, 100) / 100;
  const taps = ER_TAPS.map(([t, g, pan]) => ({ d: pre + Math.round(t * erMax * sr), gl: g * erG * Math.min(1, 1 - pan), gr: g * erG * Math.min(1, 1 + pan) }));
  // inelul cu intrarea (cât cea mai lungă întârziere)
  let R = 1;
  while (R < pre + Math.ceil(erMax * sr) + 2) R <<= 1;
  const ring = new Float32Array(R);
  const mask = R - 1;
  // coada: FDN cu 8 linii
  const scale = (sr / 44100) * (0.5 + clamp(size, 2, 100) / 60);
  const lines = FDN_LEN.map((len) => {
    const L = Math.max(16, Math.round(len * scale));
    const g = Math.pow(10, (-3 * L) / (Math.max(0.1, decay) * sr)); // −60 dB după `decay` secunde
    return { buf: new Float32Array(L), i: 0, g, lp: 0 };
  });
  const dampC = Math.exp((-2 * Math.PI * clamp(damping, 500, 20000)) / sr);
  const NL = lines.length;
  const outs = new Float64Array(NL);
  // culoarea (3 benzi) pe sunetul reverberat, cu starea pe fiecare parte
  const color = [];
  if (colorLow) color.push(biquad('lowshelf', 250, sr, 0.7, colorLow));
  if (colorMid) color.push(biquad('peaking', 1500, sr, 0.8, colorMid));
  if (colorHigh) color.push(biquad('highshelf', 5000, sr, 0.7, colorHigh));
  const stL = color.map(() => [0, 0]);
  const stR = color.map(() => [0, 0]);
  const w = clamp(width, 0, 100) / 100;
  const wg = clamp(wet, 0, 200) / 100;
  const dg = clamp(dry, 0, 100) / 100;
  const out = chs.map(() => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let c = 0; c < nc; c++) m += chs[c][i];
    const inp = bqStep(hp, hpSt, m / nc);
    ring[i & mask] = inp;
    let erL = 0;
    let erR = 0;
    for (let k = 0; k < taps.length; k++) {
      const tp = taps[k];
      if (i >= tp.d) {
        const v = ring[(i - tp.d) & mask];
        erL += v * tp.gl;
        erR += v * tp.gr;
      }
    }
    const x = (i >= pre ? ring[(i - pre) & mask] : 0) * 0.9 + (erL + erR) * 0.15;
    let sum = 0;
    for (let k = 0; k < NL; k++) {
      const ln = lines[k];
      // atenuarea înaltelor în coadă (un trece-jos de ordinul 1 în bucla fiecărei linii)
      ln.lp = ln.buf[ln.i] * (1 - dampC) + ln.lp * dampC;
      outs[k] = ln.lp;
      sum += ln.lp;
    }
    // Householder: y = x − (2/N)·suma (amestecă liniile fără să piardă energie)
    const hh = (2 / NL) * sum;
    let l = 0;
    let r = 0;
    for (let k = 0; k < NL; k++) {
      const ln = lines[k];
      ln.buf[ln.i] = (outs[k] - hh) * ln.g + x;
      if (++ln.i >= ln.buf.length) ln.i = 0;
      if (k & 1) r += outs[k];
      else l += outs[k];
    }
    let wL = erL + l * 0.5;
    let wR = erR + r * 0.5;
    for (let k = 0; k < color.length; k++) {
      wL = bqStep(color[k], stL[k], wL);
      wR = bqStep(color[k], stR[k], wR);
    }
    if (!stereo) out[0][i] = chs[0][i] * dg + (wL + wR) * 0.5 * wg;
    else {
      const mid = (wL + wR) / 2;
      for (let c = 0; c < nc; c++) {
        const a = c === 0 ? wL : c === 1 ? wR : mid;
        out[c][i] = chs[c][i] * dg + (mid + (a - mid) * w) * wg;
      }
    }
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return out;
}

// QuickVerb: un reverb mic și rapid (Schroeder): 4 filtre pieptene în paralel + 2 trece-tot, pe fiecare parte.
const QV_COMBS = [1557, 1617, 1491, 1422];
const QV_APS = [225, 556];
/**
 * Ca „QuickVerb” din Cool Edit Pro: un reverb simplu, cu doar trei reglaje — cât durează coada (`decay`, s), cât de
 * repede se sting înaltele (`damping`, %) și cât se aude (`mix`, %). Mai „metalic” și mai rapid decât Full Reverb.
 */
export async function quickVerb(chs, sr, { decay = 1.2, damping = 50, mix = 25 } = {}, tick = async () => {}) {
  const n = chs[0].length;
  const scale = sr / 44100;
  const T = Math.max(0.1, decay);
  const d = 0.05 + 0.45 * (clamp(damping, 0, 100) / 100);
  const sides = chs.length >= 2 ? 2 : 1;
  const wet = clamp(mix, 0, 100) / 100;
  const S = [];
  for (let side = 0; side < sides; side++) {
    const off = side * 23;
    S.push({
      combs: QV_COMBS.map((len) => {
        const L = Math.max(8, Math.round((len + off) * scale));
        return { buf: new Float32Array(L), i: 0, lp: 0, g: Math.pow(10, (-3 * L) / (T * sr)) };
      }),
      aps: QV_APS.map((len) => ({ buf: new Float32Array(Math.max(4, Math.round((len + off) * scale))), i: 0 })),
    });
  }
  const out = chs.map(() => new Float32Array(n));
  const ys = new Float64Array(sides);
  for (let i = 0; i < n; i++) {
    let input = 0;
    for (const c of chs) input += c[i];
    input = (input / chs.length) * 0.12;
    for (let side = 0; side < sides; side++) {
      let acc = 0;
      for (const cb of S[side].combs) {
        const o = cb.buf[cb.i];
        cb.lp = o * (1 - d) + cb.lp * d;
        cb.buf[cb.i] = input + cb.lp * cb.g;
        if (++cb.i >= cb.buf.length) cb.i = 0;
        acc += o;
      }
      for (const ap of S[side].aps) {
        const b = ap.buf[ap.i];
        const o = -0.5 * acc + b;
        ap.buf[ap.i] = acc + 0.5 * b;
        if (++ap.i >= ap.buf.length) ap.i = 0;
        acc = o;
      }
      ys[side] = acc;
    }
    for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * (1 - wet * 0.5) + ys[c % sides] * wet;
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return out;
}

// ---------------------------------------------------------------- Notch Filter
export const DTMF_FREQS = [697, 770, 852, 941, 1209, 1336, 1477, 1633];

/**
 * Ca „Notch Filter” din Cool Edit Pro: taie frecvențe anume, scrise în `freqs` („50 100 1000”, „1.5k”, despărțite prin
 * spațiu, virgulă sau punct și virgulă), cu adâncimea (dB) și lățimea date; `dtmf` taie și tonurile de telefon. Fiecare
 * tăietură e un filtru „peaking” negativ (adâncimea exactă, nu infinită). Întoarce frecvențele, sortate, fără dubluri.
 */
export function notchFrequencies(p) {
  const fs = [];
  for (const w of String(p.freqs ?? '').split(/[\s,;]+/)) {
    if (!w) continue;
    const m = /^(\d+(?:\.\d+)?)(k?)(?:hz)?$/i.exec(w);
    if (!m) throw new Error(w);
    const f = parseFloat(m[1]) * (m[2] ? 1000 : 1);
    if (f >= 10) fs.push(f);
  }
  if (p.dtmf) fs.push(...DTMF_FREQS);
  return [...new Set(fs.map((f) => Math.round(f * 10) / 10))].sort((a, b) => a - b);
}

export async function notchFilter(chs, sr, p = {}, tick = async () => {}) {
  const { depth = 30, width = 'narrow' } = p;
  const q = { wide: 4, narrow: 12, veryNarrow: 40 }[width] || 12;
  const fs = notchFrequencies(p).filter((f) => f < sr * 0.49);
  if (!fs.length) {
    const same = chs.map((c) => c.slice());
    same.count = 0;
    return same;
  }
  const coefs = fs.map((f) => biquad('peaking', f, sr, q, -Math.abs(depth)));
  const out = await applyChain(chs, coefs, tick);
  out.count = fs.length;
  return out;
}

// ---------------------------------------------------------------- Quick Filter
export const QF_BANDS = [86, 172, 345, 689, 1378, 2756, 5512, 11025];

/**
 * Ca „Quick Filter” din Cool Edit Pro: 8 benzi fixe și câștigul general; cu `sweep`, egalizarea trece lin de la setările
 * de la început (`gains`) la cele de la sfârșit (`gainsEnd`), de-a lungul bucății (filtrele se recalculează pe bucăți mici).
 */
export async function quickFilter(chs, sr, p = {}, tick = async () => {}) {
  const { gains = QF_BANDS.map(() => 0), gainsEnd = QF_BANDS.map(() => 0), master = 0, masterEnd = 0, sweep = false } = p;
  const n = chs[0].length;
  const total = Math.max(1, p.span && p.span.total ? p.span.total : n);
  const off = p.span && p.span.offset ? p.span.offset : 0;
  const bands = QF_BANDS.filter((f) => f < sr * 0.45);
  const out = chs.map((c) => c.slice());
  const BLOCK = sweep ? 1024 : n;
  for (let c = 0; c < out.length; c++) {
    const st = bands.map(() => ({ z1: 0, z2: 0 }));
    for (let a = 0; a < n; a += BLOCK) {
      const b = Math.min(n, a + BLOCK);
      const u = sweep ? Math.min(1, (off + (a + b) / 2) / total) : 0;
      const g = (k) => (sweep ? gains[k] + ((gainsEnd[k] ?? 0) - gains[k]) * u : gains[k]);
      bands.forEach((f, k) => {
        const gk = g(k) || 0;
        if (Math.abs(gk) > 1e-3 || sweep) runBq(biquad('peaking', f, sr, 1.0, gk), out[c], a, b, st[k]);
      });
      const mg = dbToGain(sweep ? master + (masterEnd - master) * u : master);
      if (mg !== 1) for (let i = a; i < b; i++) out[c][i] *= mg;
      if (((a / BLOCK) & 255) === 0) await tick((c + a / n) / out.length);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Music
const NOTE_IDX = { do: 0, re: 2, mi: 4, fa: 5, sol: 7, la: 9, si: 11, c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11, h: 11 };

/**
 * Citește notele scrise de mână: „Do Re Mi Fa Sol”, „C D E F G”, cu # sau b (diez / bemol), ' = o octavă mai sus,
 * , = mai jos, /2 = jumătate de timp, *2 = două timpi (și /4, *3, *1.5), „-” = pauză de un timp. Întoarce
 * [{semi (față de nota de bază), beats}] sau aruncă o eroare cu cuvântul neînțeles.
 */
export function parseNotes(text) {
  const out = [];
  const words = String(text || '')
    .replace(/[|]/g, ' ')
    .split(/[\s;]+/)
    .filter(Boolean);
  for (const w of words) {
    const m = /^(-|do|re|mi|fa|sol|la|si|[a-h])(#|b|♯|♭)?([',]*)(?:([/*])(\d+(?:[.,]\d+)?))?$/i.exec(w);
    if (!m) throw new Error(w);
    let beats = 1;
    if (m[4]) {
      const v = parseFloat(m[5].replace(',', '.'));
      if (!(v > 0)) throw new Error(w);
      beats = m[4] === '/' ? 1 / v : v;
    }
    if (m[1] === '-') {
      out.push({ semi: null, beats });
      continue;
    }
    const base = NOTE_IDX[m[1].toLowerCase()];
    if (base == null) throw new Error(w);
    let semi = base + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0);
    for (const ch of m[3] || '') semi += ch === "'" ? 12 : -12;
    out.push({ semi, beats });
  }
  return out;
}

/**
 * Ca „Music” din Cool Edit Pro: sunetul selectat devine un instrument — se cântă melodia scrisă, fiecare notă fiind
 * sunetul selectat redat mai sus sau mai jos (ca un sampler), la tempo-ul dat. `base` = ce notă e sunetul selectat
 * (semitonuri față de Do). Durata nouă = melodia întreagă (plus coada ultimei note).
 */
export async function music(chs, sr, { notes = 'Do Re Mi Fa Sol', tempo = 120, base = 0, legato = false } = {}, tick = async () => {}) {
  const list = parseNotes(notes);
  const beat = (60 / clamp(tempo, 20, 400)) * sr;
  const n = chs[0].length;
  if (!list.length || !n) return chs.map((c) => c.slice());
  // unde începe și cât ține fiecare notă: cât sunetul (redat mai repede / mai rar), cel mult până la nota următoare
  // (cu legato, nota sună până la capăt, peste următoarele)
  const plan = [];
  let t = 0;
  for (let k = 0; k < list.length; k++) {
    const nt = list[k];
    const start = Math.round(t);
    t += nt.beats * beat;
    if (nt.semi == null) continue;
    const ratio = Math.pow(2, (nt.semi - base) / 12);
    const own = Math.max(1, Math.floor((n - 1) / ratio));
    const last = k === list.length - 1;
    plan.push({ start, ratio, m: legato || last ? own : Math.min(own, Math.round(t) - start) });
  }
  let len = Math.round(t);
  for (const q of plan) len = Math.max(len, q.start + q.m);
  len = Math.max(1, len);
  const out = chs.map(() => new Float32Array(len));
  const fade = Math.round(0.006 * sr);
  for (let k = 0; k < plan.length; k++) {
    const { start, ratio, m } = plan[k];
    const f = Math.min(fade, m >> 1);
    for (let c = 0; c < chs.length; c++) {
      const x = chs[c];
      const y = out[c];
      for (let i = 0; i < m; i++) {
        const pos = i * ratio;
        const ip = pos | 0;
        const fr = pos - ip;
        let v = x[ip] + (x[ip + 1 < n ? ip + 1 : ip] - x[ip]) * fr;
        if (i > m - f) v *= Math.max(0, (m - i) / f); // fără clic când nota se oprește
        y[start + i] += v;
      }
    }
    await tick((k + 1) / plan.length);
  }
  return out;
}

// ---------------------------------------------------------------- Bas și înalte, Repetă
/** Ca „Bass and Treble” din programele noi: un raft pentru bas (sub ~120 Hz) și unul pentru înalte (peste ~6 kHz). */
export function bassTreble(chs, sr, { bass = 0, treble = 0, output = 0 } = {}, tick = async () => {}) {
  const coefs = [];
  if (bass) coefs.push(biquad('lowshelf', 120, sr, 0.7, bass));
  if (treble) coefs.push(biquad('highshelf', 6000, sr, 0.7, treble));
  return applyChain(chs, coefs, tick).then((out) => {
    const g = dbToGain(output);
    if (g !== 1) for (const y of out) for (let i = 0; i < y.length; i++) y[i] *= g;
    return out;
  });
}

/** Repetă bucata de `times` ori în total (2 = de două ori), cu o trecere lină (`cross`, ms) între repetări. */
export async function repeatPiece(chs, sr, { times = 2, cross = 0 } = {}) {
  const n = chs[0].length;
  const k = Math.max(1, Math.round(times));
  const x = Math.min(Math.round((cross / 1000) * sr), Math.floor(n / 2));
  const len = n * k - x * (k - 1);
  return chs.map((c) => {
    const y = new Float32Array(len);
    for (let r = 0; r < k; r++) {
      const at = r * (n - x);
      for (let i = 0; i < n; i++) {
        let g = 1;
        if (x > 0 && r > 0 && i < x) g = i / x; // intră lin peste coada repetării de dinainte
        if (x > 0 && r < k - 1 && i >= n - x) g = (n - i) / x;
        y[at + i] += c[i] * g;
      }
    }
    return y;
  });
}
