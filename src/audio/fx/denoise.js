// Reducerea zgomotului, ca în Cool Edit:
//  1) iei „profilul zgomotului” dintr-o bucată în care se aude doar zgomot (pauză, fâșâit);
//  2) aplici reducerea pe tot fișierul: frecvențele care seamănă cu zgomotul sunt coborâte.
// Metoda: scădere spectrală pe ferestre suprapuse (STFT), cu netezire ca să nu apară „bolborosiri”.

import { dbToGain, subTick } from './common.js';
import { _t } from '../../i18n.js';

export const NR_SIZE = 2048;
const HOP = NR_SIZE / 4;
const tmpRe = new Float64Array(NR_SIZE);
const tmpIm = new Float64Array(NR_SIZE);

// ---------------------------------------------------------------- FFT radix-2
const fftCache = new Map();
function fftTables(n) {
  let t = fftCache.get(n);
  if (t) return t;
  const levels = Math.log2(n);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / n);
    sin[i] = Math.sin((2 * Math.PI * i) / n);
  }
  t = { rev, cos, sin };
  fftCache.set(n, t);
  return t;
}

/** FFT pe loc (re, im). inverse = true face transformata inversă (cu împărțire la n). */
export function fft(re, im, inverse = false) {
  const n = re.length;
  const { rev, cos, sin } = fftTables(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  const sgn = inverse ? 1 : -1;
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = n / size;
    for (let s = 0; s < n; s += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step];
        const wi = sgn * sin[k * step];
        const a = s + k;
        const b = a + half;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

function hann(n) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

// ---------------------------------------------------------------- profilul zgomotului
/** Media amplitudinii pe fiecare frecvență, pentru fiecare canal. */
export async function noiseProfile(chs, sr, tick = async () => {}) {
  const N = NR_SIZE;
  const w = hann(N);
  const len = chs[0].length;
  const mags = chs.map(() => new Float64Array(N / 2 + 1));
  let frames = 0;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let c = 0; c < chs.length; c++) {
    frames = 0;
    for (let s = 0; s + N <= Math.max(len, N); s += HOP) {
      const x = chs[c];
      for (let i = 0; i < N; i++) {
        re[i] = (x[s + i] || 0) * w[i];
        im[i] = 0;
      }
      fft(re, im);
      const m = mags[c];
      for (let k = 0; k <= N / 2; k++) m[k] += Math.hypot(re[k], im[k]);
      frames++;
      if ((frames & 63) === 0) await tick((c + s / len) / chs.length);
    }
    for (let k = 0; k <= N / 2; k++) mags[c][k] /= Math.max(1, frames);
  }
  return { size: N, sampleRate: sr, frames, seconds: len / sr, mags: mags.map((m) => Float32Array.from(m)) };
}

// ---------------------------------------------------------------- reducerea
/**
 * reduction: cu câți dB coboară zgomotul (6–40)
 * sensitivity: cât de agresiv recunoaște zgomotul (1 = puțin, 4 = mult)
 */
export async function reduceNoise(chs, sr, { profile, reduction = 18, sensitivity = 2 }, tick) {
  if (!profile) throw new Error(_t('Lipsește profilul zgomotului.'));
  const N = NR_SIZE;
  const bins = N / 2 + 1;
  const w = hann(N);
  const norm = 1.5; // suma pătratelor ferestrei Hann la suprapunere de 75%
  const floor = dbToGain(-Math.abs(reduction));
  const len = chs[0].length;
  const out = [];
  const pairs = [];
  for (let c = 0; c < chs.length; c += 2) pairs.push([c, c + 1 < chs.length ? c + 1 : -1]);

  for (let p = 0; p < pairs.length; p++) {
    const [ca, cb] = pairs[p];
    const xa = chs[ca];
    const xb = cb >= 0 ? chs[cb] : null;
    const pa = profile.mags[Math.min(ca, profile.mags.length - 1)];
    const pb = cb >= 0 ? profile.mags[Math.min(cb, profile.mags.length - 1)] : null;
    // semnalul e completat cu N eșantioane de liniște la capete, ca marginile să fie tratate corect
    const total = len + 2 * N;
    const ya = new Float64Array(total);
    const yb = xb ? new Float64Array(total) : null;
    const ga = new Float64Array(bins).fill(1);
    const gb = new Float64Array(bins).fill(1);
    const ta = new Float64Array(bins);
    const tb = new Float64Array(bins);
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    const get = (x, i) => {
      const j = i - N;
      return j >= 0 && j < len ? x[j] : 0;
    };
    const release = 0.6; // cât de încet „se închide” o frecvență (anti-bolborosire)
    let frame = 0;
    const frames = Math.ceil((total - N) / HOP);
    for (let s = 0; s + N <= total; s += HOP) {
      for (let i = 0; i < N; i++) {
        re[i] = get(xa, s + i) * w[i];
        im[i] = xb ? get(xb, s + i) * w[i] : 0;
      }
      fft(re, im);
      // câștigul pe fiecare frecvență
      for (let k = 0; k < bins; k++) {
        const m = (N - k) % N;
        let ar, ai, br, bi;
        if (xb) {
          ar = (re[k] + re[m]) / 2;
          ai = (im[k] - im[m]) / 2;
          br = (im[k] + im[m]) / 2;
          bi = -(re[k] - re[m]) / 2;
        } else {
          ar = re[k];
          ai = im[k];
          br = bi = 0;
        }
        const magA = Math.hypot(ar, ai);
        let g = magA > 1e-12 ? 1 - (sensitivity * pa[k]) / magA : 0;
        if (g < floor) g = floor;
        ta[k] = g > ga[k] ? g : ga[k] * release + g * (1 - release);
        if (xb) {
          const magB = Math.hypot(br, bi);
          let h = magB > 1e-12 ? 1 - (sensitivity * pb[k]) / magB : 0;
          if (h < floor) h = floor;
          tb[k] = h > gb[k] ? h : gb[k] * release + h * (1 - release);
        }
      }
      // netezire pe frecvență (3 benzi vecine)
      for (let k = 0; k < bins; k++) {
        const a0 = ta[Math.max(0, k - 1)];
        const a2 = ta[Math.min(bins - 1, k + 1)];
        ga[k] = Math.max(floor, (a0 + 2 * ta[k] + a2) / 4);
        if (xb) {
          const b0 = tb[Math.max(0, k - 1)];
          const b2 = tb[Math.min(bins - 1, k + 1)];
          gb[k] = Math.max(floor, (b0 + 2 * tb[k] + b2) / 4);
        }
      }
      // aplic câștigurile și refac semnalul
      for (let k = 0; k < N; k++) {
        const m = (N - k) % N;
        const bin = Math.min(k, m);
        if (xb) {
          const ar = (re[k] + re[m]) / 2;
          const ai = (im[k] - im[m]) / 2;
          const br = (im[k] + im[m]) / 2;
          const bi = -(re[k] - re[m]) / 2;
          const gl = ga[bin];
          const gr = gb[bin];
          // Y = gl*A + i*gr*B (ambele canale refăcute dintr-o singură transformată inversă)
          const yr = gl * ar - gr * bi;
          const yi = gl * ai + gr * br;
          tmpRe[k] = yr;
          tmpIm[k] = yi;
        } else {
          tmpRe[k] = re[k] * ga[bin];
          tmpIm[k] = im[k] * ga[bin];
        }
      }
      fft(tmpRe, tmpIm, true);
      for (let i = 0; i < N; i++) {
        ya[s + i] += (tmpRe[i] * w[i]) / norm;
        if (yb) yb[s + i] += (tmpIm[i] * w[i]) / norm;
      }
      frame++;
      if ((frame & 31) === 0) await tick((p + frame / frames) / pairs.length);
    }
    out[ca] = Float32Array.from(ya.subarray(N, N + len));
    if (yb) out[cb] = Float32Array.from(yb.subarray(N, N + len));
  }
  return out;
}
