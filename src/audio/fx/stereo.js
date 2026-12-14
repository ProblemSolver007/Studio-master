// Efecte pentru stereo: lărgimea imaginii, mixerul de canale și vocea din centru (eliminare / extragere).

import { fft } from './denoise.js';

/** Lărgime stereo (ca „Pan/Expand” din Cool Edit): 0% = mono, 100% = neschimbat, 200% = mai larg. */
export async function stereoWidth(chs, sr, { width = 100 }) {
  const [L, R] = chs;
  const n = L.length;
  const w = width / 100;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const mid = (L[i] + R[i]) / 2;
    const side = ((L[i] - R[i]) / 2) * w;
    a[i] = mid + side;
    b[i] = mid - side;
  }
  return [a, b, ...chs.slice(2).map((c) => c.slice())];
}

/** Mixer de canale: stânga nouă = ll·S + lr·D, dreapta nouă = rl·S + rr·D (în procente). */
export async function channelMixer(chs, sr, { ll = 100, lr = 0, rl = 0, rr = 100 }) {
  const [L, R] = chs;
  const n = L.length;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    a[i] = (ll * L[i] + lr * R[i]) / 100;
    b[i] = (rl * L[i] + rr * R[i]) / 100;
  }
  return [a, b, ...chs.slice(2).map((c) => c.slice())];
}

const N = 4096;
const HOP = N / 4;

/**
 * Vocea din centru (ca „Center Channel Extractor” din Cool Edit): ce sună la fel în stânga și în dreapta
 * (de obicei vocea) se elimină (karaoke) sau se păstrează singur, doar între frecvențele alese.
 * Pe ferestre FFT: pentru fiecare frecvență se măsoară cât de asemănătoare sunt stânga și dreapta.
 */
export async function centerChannel(chs, sr, { mode = 'remove', amount = 100, low = 150, high = 7000, sharpness = 4 }, tick) {
  const [L, R] = chs;
  const len = L.length;
  const a = Math.min(1, Math.max(0, amount / 100));
  const kLo = Math.max(0, Math.floor((low / sr) * N));
  const kHi = Math.min(N / 2, Math.ceil((high / sr) * N));
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const norm = 1.5; // suma ferestrelor Hann² la suprapunere de 75%
  const total = len + 2 * N;
  const yl = new Float64Array(total);
  const yr = new Float64Array(total);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const oRe = new Float64Array(N);
  const oIm = new Float64Array(N);
  const get = (x, i) => {
    const j = i - N;
    return j >= 0 && j < len ? x[j] : 0;
  };
  const frames = Math.ceil((total - N) / HOP);
  let frame = 0;
  for (let s = 0; s + N <= total; s += HOP) {
    for (let i = 0; i < N; i++) {
      re[i] = get(L, s + i) * w[i];
      im[i] = get(R, s + i) * w[i];
    }
    fft(re, im); // stânga = partea reală, dreapta = partea imaginară (o singură transformată pentru ambele)
    for (let k = 0; k <= N / 2; k++) {
      const m = (N - k) % N;
      const lr = (re[k] + re[m]) / 2;
      const li = (im[k] - im[m]) / 2;
      const rr = (im[k] + im[m]) / 2;
      const ri = -(re[k] - re[m]) / 2;
      let olr;
      let oli;
      let orr;
      let ori;
      const inBand = k >= kLo && k <= kHi;
      if (inBand) {
        const pw = lr * lr + li * li + rr * rr + ri * ri;
        const psi = pw > 1e-20 ? (2 * (lr * rr + li * ri)) / pw : 0; // 1 = identice (centru), 0 = doar într-o parte
        const mask = psi > 0 ? Math.pow(psi, sharpness) : 0;
        const cr = (mask * (lr + rr)) / 2;
        const ci = (mask * (li + ri)) / 2;
        if (mode === 'extract') {
          olr = lr * (1 - a) + cr * a;
          oli = li * (1 - a) + ci * a;
          orr = rr * (1 - a) + cr * a;
          ori = ri * (1 - a) + ci * a;
        } else {
          olr = lr - a * cr;
          oli = li - a * ci;
          orr = rr - a * cr;
          ori = ri - a * ci;
        }
      } else if (mode === 'extract') {
        olr = lr * (1 - a);
        oli = li * (1 - a);
        orr = rr * (1 - a);
        ori = ri * (1 - a);
      } else {
        olr = lr;
        oli = li;
        orr = rr;
        ori = ri;
      }
      // înapoi într-o singură transformată: Y = S + i·D
      oRe[k] = olr - ori;
      oIm[k] = oli + orr;
      if (m !== k) {
        oRe[m] = olr + ori;
        oIm[m] = -oli + orr;
      }
    }
    fft(oRe, oIm, true);
    for (let i = 0; i < N; i++) {
      yl[s + i] += (oRe[i] * w[i]) / norm;
      yr[s + i] += (oIm[i] * w[i]) / norm;
    }
    if ((++frame & 31) === 0) await tick(frame / frames);
  }
  return [Float32Array.from(yl.subarray(N, N + len)), Float32Array.from(yr.subarray(N, N + len)), ...chs.slice(2).map((c) => c.slice())];
}
