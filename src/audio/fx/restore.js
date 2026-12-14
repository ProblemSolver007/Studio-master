// Restaurare: clicuri și pocnituri, vârfuri tăiate (distorsiune de clipping), fâșâit.

import { fft, reduceNoise, NR_SIZE } from './denoise.js';

// ---------------------------------------------------------------- predicție liniară (pentru umplerea golurilor)
/**
 * Coeficienții de predicție prin metoda Burg (precisă și pe bucăți scurte, potrivită pentru sunete tonale):
 * filtrul A = [1, a1, …, ap], iar x[n] ≈ −Σ a[j]·x[n−j].
 */
function burg(x, p) {
  const N = x.length;
  const f = Float64Array.from(x);
  const b = Float64Array.from(x);
  const A = new Float64Array(p + 1);
  A[0] = 1;
  let den = 0;
  for (let i = 0; i < N; i++) den += 2 * x[i] * x[i];
  den -= x[0] * x[0] + x[N - 1] * x[N - 1];
  if (den <= 1e-20) return A;
  for (let k = 0; k < p; k++) {
    let mu = 0;
    for (let n = 0; n < N - k - 1; n++) mu += f[n + k + 1] * b[n];
    mu *= -2 / den;
    // |mu| < 1 = model stabil; la sunete foarte „curate” rotunjirile îl pot împinge peste, așa că îl ținem dedesubt
    if (mu > 0.99999) mu = 0.99999;
    else if (mu < -0.99999) mu = -0.99999;
    for (let n = 0; n <= (k + 1) >> 1; n++) {
      const t1 = A[n] + mu * A[k + 1 - n];
      const t2 = A[k + 1 - n] + mu * A[n];
      A[n] = t1;
      A[k + 1 - n] = t2;
    }
    for (let n = 0; n < N - k - 1; n++) {
      const t1 = f[n + k + 1] + mu * b[n];
      const t2 = b[n] + mu * f[n + k + 1];
      f[n + k + 1] = t1;
      b[n] = t2;
    }
    den = (1 - mu * mu) * den - f[k + 1] * f[k + 1] - b[N - k - 2] * b[N - k - 2];
    if (den <= 1e-20) break;
  }
  return A;
}

/** Continuă seria `hist` cu `count` valori prezise. */
function extrapolate(hist, A, count) {
  const p = A.length - 1;
  const buf = Array.from(hist);
  const out = new Float64Array(count);
  for (let t = 0; t < count; t++) {
    let v = 0;
    const L = buf.length;
    for (let j = 1; j <= p && L - j >= 0; j++) v -= A[j] * buf[L - j];
    buf.push(v);
    out[t] = v;
  }
  return out;
}

/** Umple x[a..b] (inclusiv) din ce e înainte și după: predicție înainte și înapoi, amestecate lin. */
export function fillGap(x, a, b, ctx = 384, order = 24) {
  const len = b - a + 1;
  const left = x.subarray(Math.max(0, a - ctx), a);
  const right = x.subarray(b + 1, Math.min(x.length, b + 1 + ctx));
  if (left.length < order * 2 || right.length < order * 2) {
    // prea aproape de margine: o linie dreaptă între capete
    const y0 = a > 0 ? x[a - 1] : 0;
    const y1 = b + 1 < x.length ? x[b + 1] : 0;
    for (let i = 0; i < len; i++) x[a + i] = y0 + ((y1 - y0) * (i + 1)) / (len + 1);
    return;
  }
  const revRight = Float64Array.from(right).reverse();
  let lim = 0;
  for (const v of left) lim = Math.max(lim, Math.abs(v));
  for (const v of right) lim = Math.max(lim, Math.abs(v));
  lim = lim * 3 + 1e-6;
  const ok = (arr) => arr.every((v) => Math.abs(v) <= lim);
  // dacă predicția „o ia razna”, încerc un model mai simplu; la nevoie, o linie dreaptă
  let fwd = null;
  let bwd = null;
  for (const p of [order, 8]) {
    const f = extrapolate(left, burg(left, p), len);
    const b = extrapolate(revRight, burg(revRight, p), len).reverse();
    if (ok(f) && ok(b)) {
      fwd = f;
      bwd = b;
      break;
    }
  }
  if (!fwd) {
    const y0 = x[a - 1];
    const y1 = x[b + 1];
    for (let i = 0; i < len; i++) x[a + i] = y0 + ((y1 - y0) * (i + 1)) / (len + 1);
    return;
  }
  for (let i = 0; i < len; i++) {
    const t = (i + 1) / (len + 1);
    const wf = 0.5 + 0.5 * Math.cos(Math.PI * t); // de la 1 (lângă stânga) la 0 (lângă dreapta)
    x[a + i] = wf * fwd[i] + (1 - wf) * bwd[i];
  }
}

// ---------------------------------------------------------------- clicuri și pocnituri
/**
 * Găsește clicurile (salturi bruște, foarte scurte) și le înlocuiește cu sunet „ghicit” din jur.
 * sensitivity: 1 (doar clicurile mari) … 10 (și cele mici). maxLen: cel mai lung clic reparat (ms).
 */
export async function declick(chs, sr, { sensitivity = 5, maxLen = 2 }, tick) {
  const k = 4 + (10 - Math.max(1, Math.min(10, sensitivity))) * 1.5; // pragul, în „abateri tipice”
  const maxGap = Math.max(2, Math.round((maxLen / 1000) * sr));
  const pad = Math.max(2, Math.round(0.0002 * sr));
  const B = 1024;
  const out = [];
  let repaired = 0;
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c].slice();
    const n = x.length;
    // a doua diferență scoate în evidență salturile bruște
    const d = new Float32Array(n);
    for (let i = 2; i < n; i++) d[i] = Math.abs(x[i] - 2 * x[i - 1] + x[i - 2]);
    // nivelul obișnuit pe fiecare bloc: mediana (nu se lasă păcălită de clicurile însele)
    const blocks = Math.ceil(n / B);
    const scale = new Float32Array(blocks);
    const tmp = new Float32Array(B);
    for (let b = 0; b < blocks; b++) {
      const s = b * B;
      const e = Math.min(n, s + B);
      const part = tmp.subarray(0, e - s);
      part.set(d.subarray(s, e));
      part.sort();
      scale[b] = 1.4826 * part[(part.length >> 1)] + 1e-7;
      if ((b & 255) === 0) await tick((c + (0.5 * b) / blocks) / chs.length);
    }
    // marchează și grupează
    const regions = [];
    for (let i = 2; i < n; i++) {
      const b = (i / B) | 0;
      const sc = Math.max(scale[b], b > 0 ? scale[b - 1] : 0, b + 1 < blocks ? scale[b + 1] : 0);
      if (d[i] > k * sc) {
        const a0 = Math.max(0, i - 1 - pad);
        const b0 = Math.min(n - 1, i + pad);
        const last = regions[regions.length - 1];
        if (last && a0 <= last[1] + pad) last[1] = Math.max(last[1], b0);
        else regions.push([a0, b0]);
      }
    }
    for (let r = 0; r < regions.length; r++) {
      const [a, b] = regions[r];
      if (b - a + 1 > maxGap) continue; // prea lung ca să fie clic (probabil o consoană, o tobă)
      fillGap(x, a, b);
      repaired++;
      if ((r & 63) === 0) await tick((c + 0.5 + (0.5 * r) / regions.length) / chs.length);
    }
    out.push(x);
  }
  out.repaired = repaired;
  return out;
}

// ---------------------------------------------------------------- vârfuri tăiate
/**
 * Reface vârfurile „tăiate” (unde unda a lovit tavanul și a rămas plată): se caută porțiunile plate de la
 * nivelul maxim și se înlocuiesc cu o curbă care continuă panta de dinainte și de după.
 * threshold: de la ce procent din vârful bucății se consideră tăiat. Dacă vârfurile refăcute trec de 100%,
 * volumul se coboară (lower = true).
 */
export async function declip(chs, sr, { threshold = 98, lower = true }, tick) {
  let pk = 0;
  for (const x of chs) for (let i = 0; i < x.length; i++) pk = Math.max(pk, Math.abs(x[i]));
  const level = pk * (threshold / 100);
  const maxRun = Math.round(0.006 * sr); // porțiuni plate de cel mult 6 ms
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c].slice();
    const n = x.length;
    let i = 1;
    while (i < n - 1) {
      if (Math.abs(x[i]) < level || pk === 0) {
        i++;
        continue;
      }
      const sign = Math.sign(x[i]);
      let j = i;
      while (j + 1 < n && Math.abs(x[j + 1]) >= level && Math.sign(x[j + 1]) === sign) j++;
      const run = j - i + 1;
      if (run >= 2 && run <= maxRun && i >= 2 && j + 2 < n) {
        // spline Hermite între x[i−1] și x[j+1], cu pantele de la margini
        const y0 = x[i - 1];
        const y1 = x[j + 1];
        const m0 = x[i - 1] - x[i - 2];
        const m1 = x[j + 2] - x[j + 1];
        const L = run + 1;
        for (let t = 1; t <= run; t++) {
          const u = t / L;
          const u2 = u * u;
          const u3 = u2 * u;
          const v = (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * L * m0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * L * m1;
          // vârful refăcut nu coboară sub nivelul tăiat
          x[i + t - 1] = sign > 0 ? Math.max(v, x[i + t - 1]) : Math.min(v, x[i + t - 1]);
        }
      }
      i = j + 1;
    }
    out.push(x);
    await tick((c + 1) / chs.length);
  }
  if (lower) {
    let np = 0;
    for (const x of out) for (let k = 0; k < x.length; k++) np = Math.max(np, Math.abs(x[k]));
    if (np > 0.99) {
      const g = 0.99 / np;
      for (const x of out) for (let k = 0; k < x.length; k++) x[k] *= g;
    }
  }
  return out;
}

// ---------------------------------------------------------------- fâșâit
/**
 * Reducere automată de fâșâit: profilul zgomotului se calculează singur, din cele mai liniștite momente
 * ale fiecărei frecvențe (percentila 10), doar peste frecvența aleasă. Apoi se aplică aceeași reducere ca la
 * „Reducere de zgomot”.
 */
export async function dehiss(chs, sr, { reduction = 12, freq = 3000, sensitivity = 2 }, tick) {
  const Nn = NR_SIZE;
  const bins = Nn / 2 + 1;
  const len = chs[0].length;
  const w = new Float64Array(Nn);
  for (let i = 0; i < Nn; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Nn);
  const maxFrames = 1500;
  const avail = Math.max(1, Math.floor((len - Nn) / (Nn / 4)) + 1);
  const step = Math.max(Nn / 4, Math.floor(Math.max(0, len - Nn) / maxFrames));
  const kFrom = Math.floor((freq / sr) * Nn);
  const re = new Float64Array(Nn);
  const im = new Float64Array(Nn);
  const mags = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const frames = [];
    for (let s = 0; s + Nn <= Math.max(len, Nn) && frames.length < Math.min(avail, maxFrames + 1); s += step) {
      for (let i = 0; i < Nn; i++) {
        re[i] = (x[s + i] || 0) * w[i];
        im[i] = 0;
      }
      fft(re, im);
      const m = new Float32Array(bins);
      for (let k = 0; k < bins; k++) m[k] = Math.hypot(re[k], im[k]);
      frames.push(m);
    }
    const prof = new Float32Array(bins);
    const col = new Float32Array(frames.length);
    for (let k = kFrom; k < bins; k++) {
      for (let f = 0; f < frames.length; f++) col[f] = frames[f][k];
      col.sort();
      // percentila 10 a unui zgomot este ~0,37 din media lui (distribuție Rayleigh): o readucem la medie
      prof[k] = col[Math.floor(frames.length * 0.1)] * 2.73;
    }
    mags.push(prof);
    await tick((0.3 * (c + 1)) / chs.length);
  }
  const profile = { size: Nn, sampleRate: sr, mags };
  return reduceNoise(chs, sr, { profile, reduction, sensitivity }, async (f) => tick(0.3 + 0.7 * f));
}
