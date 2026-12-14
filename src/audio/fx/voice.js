// Uneltele din programele noi de editat și înregistrat (1.25), făcute de la zero: loudness la țintă (LUFS) cu limitator
// de vârf real, nivelator de vorbire, compresor pe benzi, eliminarea pocniturilor de „p”, a respirațiilor și a
// clicurilor din gură, reducerea ecoului camerei (dereverb), reducerea zgomotului fără profil, îmbunătățirea vocii și
// corectarea automată a fazei. Funcții pure pe canale Float32Array (testate în v125).

import { biquad, applyChain } from './filters.js';
import { compressor } from './dynamics.js';
import { dynamicEq } from './sci.js';
import { fft } from './denoise.js';
import { fillGap } from './restore.js';
import { integratedLoudness } from '../stats.js';
import { dbToGain, subTick } from './common.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const noop = async () => {};
const toDb = (v) => (v > 1e-12 ? 20 * Math.log10(v) : -240);

/** Un filtru biquad pe tot canalul, înainte și apoi înapoi (fără defazare: ce scazi se potrivește exact cu originalul). */
export function filtfilt(x, coefs) {
  const y = Float32Array.from(x);
  for (const pass of [0, 1]) {
    for (const c of coefs) {
      let z1 = 0;
      let z2 = 0;
      const n = y.length;
      for (let k = 0; k < n; k++) {
        const i = pass ? n - 1 - k : k;
        const v = y[i];
        const o = c.b0 * v + z1;
        z1 = c.b1 * v - c.a1 * o + z2;
        z2 = c.b2 * v - c.a2 * o;
        y[i] = o;
      }
    }
  }
  return y;
}

// ---------------------------------------------------------------- STFT comun
const hannP = new Map();
export function hannPeriodic(N) {
  let w = hannP.get(N);
  if (!w) {
    w = new Float64Array(N);
    for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    hannP.set(N, w);
  }
  return w;
}
/** Mărimea ferestrei FFT (putere a lui 2) cea mai apropiată de `sec` secunde. */
const fftSize = (sr, sec) => Math.max(256, Math.min(8192, 1 << Math.round(Math.log2(sec * sr))));

/**
 * Analiză și refacere pe ferestre suprapuse 75% (Hann), cu ACELAȘI câștig pe frecvență pentru toate canalele (imaginea
 * stereo nu se mișcă). `onFrame(pow, gains, f)` primește puterea pe frecvențe (media canalelor) și scrie câștigurile
 * (0…1). Cu `synth = false` doar analizează (întoarce null). Două canale se transformă deodată (L + iR).
 */
async function stft(chs, N, onFrame, tick = noop, synth = true) {
  const hop = N >> 2;
  const len = chs[0].length;
  const bins = (N >> 1) + 1;
  const w = hannPeriodic(N);
  const total = len + 2 * N;
  const outs = synth ? chs.map(() => new Float32Array(total)) : null;
  const pairs = [];
  for (let c = 0; c < chs.length; c += 2) pairs.push([c, c + 1 < chs.length ? c + 1 : -1]);
  const Z = pairs.map(() => ({ re: new Float64Array(N), im: new Float64Array(N) }));
  const pow = new Float64Array(bins);
  const g = new Float64Array(bins);
  const frames = Math.floor((total - N) / hop) + 1;
  const get = (x, j) => (j >= 0 && j < len ? x[j] : 0);
  let f = 0;
  for (let s = 0; s + N <= total; s += hop, f++) {
    pow.fill(0);
    for (let p = 0; p < pairs.length; p++) {
      const [a, b] = pairs[p];
      const { re, im } = Z[p];
      const xa = chs[a];
      const xb = b >= 0 ? chs[b] : null;
      for (let i = 0; i < N; i++) {
        const j = s + i - N;
        re[i] = get(xa, j) * w[i];
        im[i] = xb ? get(xb, j) * w[i] : 0;
      }
      fft(re, im);
      // |A|² + |B|² = (|Z[k]|² + |Z[N−k]|²) / 2 (A, B = spectrele celor două canale)
      for (let k = 0; k < bins; k++) {
        const m = (N - k) % N;
        pow[k] += xb ? (re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]) / 2 : re[k] * re[k] + im[k] * im[k];
      }
    }
    const nc = chs.length;
    for (let k = 0; k < bins; k++) pow[k] /= nc;
    g.fill(1);
    onFrame(pow, g, f);
    if (synth) {
      for (let p = 0; p < pairs.length; p++) {
        const [a, b] = pairs[p];
        const { re, im } = Z[p];
        // același câștig real pe ambele canale = același câștig pe Z
        for (let k = 0; k < N; k++) {
          const gk = g[k <= N - k ? k : N - k];
          re[k] *= gk;
          im[k] *= gk;
        }
        fft(re, im, true);
        const oa = outs[a];
        const ob = b >= 0 ? outs[b] : null;
        for (let i = 0; i < N; i++) {
          oa[s + i] += (re[i] * w[i]) / 1.5;
          if (ob) ob[s + i] += (im[i] * w[i]) / 1.5;
        }
      }
    }
    if ((f & 127) === 0) await tick(f / frames);
  }
  if (!synth) return null;
  return outs.map((o) => o.slice(N, N + len));
}

/** Netezire pe frecvență (3 benzi vecine), pe loc. */
function smoothBins(g, tmp) {
  const n = g.length;
  tmp.set(g);
  for (let k = 0; k < n; k++) g[k] = (tmp[Math.max(0, k - 1)] + 2 * tmp[k] + tmp[Math.min(n - 1, k + 1)]) / 4;
}

// ---------------------------------------------------------------- vârful real (true peak)
const TP_T = 8; // eșantioane de fiecare parte
const TP_PHASES = (() => {
  const out = [];
  for (const fr of [0.25, 0.5, 0.75]) {
    const h = new Float64Array(2 * TP_T);
    let sum = 0;
    for (let j = -TP_T + 1; j <= TP_T; j++) {
      const t = j - fr; // distanța de la eșantionul i + j la punctul i + fr
      const s = Math.abs(t) < 1e-9 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
      const win = 0.5 + 0.5 * Math.cos((Math.PI * t) / (TP_T + 0.5));
      h[j + TP_T - 1] = s * win;
      sum += s * win;
    }
    for (let i = 0; i < h.length; i++) h[i] /= sum;
    out.push(h);
  }
  return out;
})();

/** Cel mai mare vârf dintre eșantioanele i și i + 1 (inclusiv i), cu supra-eșantionare de 4× (ca la BS.1770). */
function peakAround(x, i) {
  const n = x.length;
  let pk = Math.abs(x[i]);
  for (const h of TP_PHASES) {
    let v = 0;
    for (let j = -TP_T + 1; j <= TP_T; j++) {
      const k = i + j;
      if (k >= 0 && k < n) v += x[k] * h[j + TP_T - 1];
    }
    if (Math.abs(v) > pk) pk = Math.abs(v);
  }
  return pk;
}

/** Vârful real (dBTP) al canalelor: cel mai mare vârf, socotind și ce e între eșantioane (supra-eșantionare 4×). */
export function truePeak(chs) {
  let pk = 0;
  for (const x of chs) {
    let sp = 0;
    for (let i = 0; i < x.length; i++) sp = Math.max(sp, Math.abs(x[i]));
    const thr = sp * 0.5; // între eșantioane, vârful nu trece (practic) de 2× vecinii
    for (let i = 0; i < x.length; i++) {
      if (Math.abs(x[i]) < thr && (i + 1 >= x.length || Math.abs(x[i + 1]) < thr)) continue;
      const v = peakAround(x, i);
      if (v > pk) pk = v;
    }
  }
  return toDb(pk);
}

/**
 * Limitator pe loc (scrie peste canalele primite), cu memorie mică: merge și pe o emisiune de o oră. Câștigul cerut
 * (`plafon / vârf`, cu `truePeak` și vârful dintre eșantioane i și i + 1) se ia ca minim pe `lookahead` ms înainte,
 * se mediază pe aceeași fereastră (coboară lin ÎNAINTE de vârf) și revine încet (`release` ms). Totul curge pe rând:
 * eșantionul j se scrie când s-a citit până la j + L (L > 8, ca vârful real să citească doar ce n-a fost scris).
 * Întoarce true dacă a coborât ceva.
 */
export async function limitInPlace(chs, sr, ceilingDb = -1, { release = 80, lookahead = 1.5, truePeak: tp = true } = {}, tick = noop) {
  const n = chs[0].length;
  const ceil = dbToGain(Math.min(0, ceilingDb));
  const L = Math.max(TP_T + 1, Math.round((lookahead / 1000) * sr));
  const W = L + 1;
  const thr = tp ? ceil * 0.5 : ceil;
  // minimul pe fereastră (coadă monotonă, în inel): indici și valori
  const dqI = new Int32Array(W + 1);
  const dqV = new Float32Array(W + 1);
  const Q = W + 1;
  let head = 0;
  let tail = 0;
  // media lui m pe ultimele W valori (înainte de început se repetă prima valoare, ca la limitatorul vechi)
  const mRing = new Float32Array(W);
  let sum = 0;
  let filled = false;
  const rc = Math.exp(-1 / ((release / 1000) * sr));
  let g = 1;
  let carry = 1;
  let touched = false;
  for (let t = 0; t < n + L; t++) {
    let req = 1;
    if (t < n) {
      req = carry;
      carry = 1;
      for (const x of chs) {
        if (Math.abs(x[t]) < thr && (t + 1 >= n || Math.abs(x[t + 1]) < thr)) continue;
        const v = tp ? peakAround(x, t) : Math.abs(x[t]);
        if (v > ceil) {
          const r = ceil / v;
          if (r < req) req = r;
          if (tp && r < carry) carry = r; // vârful dintre t și t + 1 coboară și eșantionul următor
        }
      }
      if (req < 1) touched = true;
    }
    while (tail !== head && dqV[(tail - 1 + Q) % Q] >= req) tail = (tail - 1 + Q) % Q;
    dqI[tail] = t;
    dqV[tail] = req;
    tail = (tail + 1) % Q;
    while (dqI[head] < t - L) head = (head + 1) % Q;
    if (t < L) continue;
    const j = t - L;
    const m = dqV[head]; // minimul cerut pe [j, j + L]
    if (!filled) {
      mRing.fill(m);
      sum = m * W;
      filled = true;
    }
    sum += m - mRing[j % W];
    mRing[j % W] = m;
    const target = Math.min(1, sum / W);
    g = target < g ? target : target + (g - target) * rc;
    if (g < 0.999999)
      for (const x of chs) {
        let v = x[j] * g;
        if (!tp) v = v > ceil ? ceil : v < -ceil ? -ceil : v;
        x[j] = v;
      }
    if ((j & 0xfffff) === 0) await tick(j / n);
  }
  return touched;
}

/** Limitatorul de vârf real, pe o copie: vârful (și între eșantioane) nu trece de `ceilingDb`. */
export async function truePeakLimit(chs, sr, ceilingDb = -1, release = 80, tick = noop) {
  const out = chs.map((c) => c.slice());
  await limitInPlace(out, sr, ceilingDb, { release, lookahead: 1.5, truePeak: true }, tick);
  return out;
}

// ---------------------------------------------------------------- loudness la țintă
const lufsCache = new WeakMap();
/** Loudness-ul integrat al canalelor, ținut minte (ascultarea de probă îl cere de mai multe ori pentru aceeași bucată). */
export async function cachedLoudness(chs, sr) {
  const key = chs[0].buffer;
  const id = `${chs[0].byteOffset}:${chs[0].length}:${chs.length}:${sr}`;
  let m = lufsCache.get(key);
  if (!m) lufsCache.set(key, (m = new Map()));
  if (!m.has(id)) m.set(id, await integratedLoudness(chs, sr));
  return m.get(id);
}

/**
 * Aduce bucata la loudness-ul ales (LUFS, ca la radio: −23 EBU R128; podcast: −16; streaming: −14), apoi limitează
 * vârful real la `truePeak` dBTP. Dacă limitatorul a coborât loudness-ul, mai încearcă de două ori, puțin mai tare.
 * `p.whole` (opțional) = toată bucata, când se ascultă doar începutul ei: câștigul se măsoară pe tot.
 * Întoarce canalele cu `.info = {before, after, gain, peak}`.
 */
export async function loudnessNormalize(chs, sr, p = {}, tick = noop) {
  const { target = -16, truePeak: tpDb = -1, limit = true } = p;
  const ref = p.whole && p.whole[0] && p.whole[0].length >= chs[0].length ? p.whole : chs;
  const before = await cachedLoudness(ref, sr);
  if (before == null) {
    const out = chs.map((c) => c.slice());
    out.info = { before: null };
    return out;
  }
  let gainDb = target - before;
  let out = null;
  for (let pass = 0; pass < 3; pass++) {
    const g = dbToGain(gainDb);
    const scaled = chs.map((x) => {
      const y = new Float32Array(x.length);
      for (let i = 0; i < x.length; i++) y[i] = x[i] * g;
      return y;
    });
    if (limit) await limitInPlace(scaled, sr, tpDb - 0.05, { release: 80, lookahead: 1.5, truePeak: true }, subTick(tick, pass / 3, (pass + 1) / 3));
    out = scaled;
    if (!limit || ref !== chs) break;
    const now = await integratedLoudness(out, sr);
    if (now == null || target - now < 0.15) break;
    gainDb += Math.min(6, target - now); // limitatorul a mâncat din tărie: mai urcăm puțin
  }
  out.info = { before, gain: gainDb, after: ref === chs ? await integratedLoudness(out, sr) : null, peak: truePeak(out) };
  return out;
}

// ---------------------------------------------------------------- nivelatorul de vorbire
/**
 * Ca „Speech Volume Leveler”: urcă frazele spuse încet și coboară frazele tari, spre același nivel (RMS `target` dB),
 * încet (fereastra `window`, s), cu cel mult `maxBoost` / `maxCut` dB. Pauzele (sub `gate` dB) nu se urcă: câștigul
 * rămâne cum era. La final, vârfurile pot fi ținute sub −1 dB.
 */
export async function speechLeveler(chs, sr, p = {}, tick = noop) {
  const { target = -20, maxBoost = 12, maxCut = 12, window = 1, gate = -50, limit = true } = p;
  const n = chs[0].length;
  const B = Math.max(1, Math.round(0.01 * sr)); // blocuri de 10 ms
  const nb = Math.ceil(n / B);
  const e = new Float64Array(nb);
  for (let b = 0; b < nb; b++) {
    let s = 0;
    const a0 = b * B;
    const a1 = Math.min(n, a0 + B);
    for (const x of chs) for (let i = a0; i < a1; i++) s += x[i] * x[i];
    e[b] = s / ((a1 - a0) * chs.length);
  }
  await tick(0.2);
  // nivelul pe fereastră (centrată), doar din blocurile cu vorbire
  const gateE = Math.pow(10, gate / 10);
  const W = Math.max(1, Math.round(clamp(window, 0.1, 10) / 0.01));
  const ps = new Float64Array(nb + 1);
  const pc = new Float64Array(nb + 1);
  for (let b = 0; b < nb; b++) {
    const on = e[b] > gateE;
    ps[b + 1] = ps[b] + (on ? e[b] : 0);
    pc[b + 1] = pc[b] + (on ? 1 : 0);
  }
  const gdb = new Float64Array(nb);
  let last = NaN;
  for (let b = 0; b < nb; b++) {
    const a0 = Math.max(0, b - (W >> 1));
    const a1 = Math.min(nb, b + (W >> 1) + 1);
    const cnt = pc[a1] - pc[a0];
    if (cnt >= Math.max(2, (a1 - a0) * 0.15)) {
      const lev = 10 * Math.log10((ps[a1] - ps[a0]) / cnt);
      last = clamp(target - lev, -maxCut, maxBoost);
    }
    gdb[b] = last;
  }
  // începutul, până la prima vorbire: câștigul primei ferestre cu vorbire (sau 0)
  const first = gdb.findIndex((v) => !Number.isNaN(v));
  const g0 = first < 0 ? 0 : gdb[first];
  for (let b = 0; b < nb && Number.isNaN(gdb[b]); b++) gdb[b] = g0;
  // netezire înainte și înapoi (fără întârziere), cu ~ un sfert din fereastră
  const a = Math.exp(-1 / Math.max(1, W / 4));
  for (let b = 1; b < nb; b++) gdb[b] = a * gdb[b - 1] + (1 - a) * gdb[b];
  for (let b = nb - 2; b >= 0; b--) gdb[b] = a * gdb[b + 1] + (1 - a) * gdb[b];
  await tick(0.4);
  const out = chs.map((x) => {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / B - 0.5;
      const b0 = Math.max(0, Math.floor(u));
      const b1 = Math.min(nb - 1, b0 + 1);
      const fr = clamp(u - b0, 0, 1);
      y[i] = x[i] * Math.pow(10, (gdb[b0] + (gdb[b1] - gdb[b0]) * fr) / 20);
    }
    return y;
  });
  if (limit) await limitInPlace(out, sr, -1, { release: 80, lookahead: 3, truePeak: false }, subTick(tick, 0.6, 1));
  return out;
}

// ---------------------------------------------------------------- compresorul pe benzi
/** Coeficienții unui filtru „trece-tot” de ordinul 2 (Q = 0,707): suma LR4 trece-jos + trece-sus la aceeași frecvență. */
function allpass2(f0, sr) {
  const w0 = (2 * Math.PI * Math.min(f0, sr * 0.49)) / sr;
  const al = Math.sin(w0) / (2 * Math.SQRT1_2);
  const a0 = 1 + al;
  return { b0: (1 - al) / a0, b1: (-2 * Math.cos(w0)) / a0, b2: 1, a1: (-2 * Math.cos(w0)) / a0, a2: (1 - al) / a0 };
}

/**
 * Compresor pe 4 benzi (ca la mastering și la radio): sunetul se împarte la `f1`, `f2`, `f3` Hz (Linkwitz–Riley de
 * ordinul 4, cu trece-tot pe benzile de jos, ca suma să fie netedă), fiecare bandă are pragul, raportul și câștigul
 * ei (`t1…t4`, `r1…r4`, `g1…g4`; detecția comună pe canale, ca la compresorul obișnuit), apoi benzile se adună la loc.
 * Cu raport 1:1 și câștig 0, sunetul iese neschimbat. Curge eșantion cu eșantion (memorie mică, merge pe ore întregi).
 */
export async function multibandCompressor(chs, sr, p = {}, tick = noop) {
  const { attack = 10, release = 150, output = 0, limit = true } = p;
  const fs = [p.f1 ?? 120, p.f2 ?? 1000, p.f3 ?? 6000].map((f) => clamp(Number(f), 20, sr * 0.45)).sort((a, b) => a - b);
  const n = chs[0].length;
  const nc = chs.length;
  // filtrele, pe canal: [LP4(f1), HP4(f1), LP4(f2), HP4(f2), LP4(f3), HP4(f3)] = câte 2 biquad-uri, + 3 trece-tot
  const lp = fs.map((f) => biquad('lowpass', f, sr, Math.SQRT1_2));
  const hp = fs.map((f) => biquad('highpass', f, sr, Math.SQRT1_2));
  const ap = fs.map((f) => allpass2(f, sr));
  // ordinea biquad-urilor (coeficienți) pentru fiecare canal; starea: z1, z2 pe fiecare
  const coefs = [lp[0], lp[0], ap[1], ap[2], hp[0], hp[0], lp[1], lp[1], ap[2], hp[1], hp[1], lp[2], lp[2], hp[2], hp[2]];
  const NB = coefs.length;
  const z = new Float64Array(nc * NB * 2);
  const run = (c, k, v) => {
    const q = coefs[k];
    const o = (c * NB + k) * 2;
    const y = q.b0 * v + z[o];
    z[o] = q.b1 * v - q.a1 * y + z[o + 1];
    z[o + 1] = q.b2 * v - q.a2 * y;
    return y;
  };
  const coef = (ms) => (ms <= 0 ? 0 : Math.exp(-1 / ((ms / 1000) * sr)));
  const aC = coef(attack);
  const rC = coef(release);
  const bands = [0, 1, 2, 3].map((b) => {
    const k = b + 1;
    const ratio = Math.max(1, p[`r${k}`] ?? 1);
    return { thr: p[`t${k}`] ?? 0, slope: 1 / ratio - 1, on: ratio > 1.001, mk: dbToGain((p[`g${k}`] ?? 0) + output), env: 0, g: 1 };
  });
  const KNEE = 6;
  const out = chs.map(() => new Float32Array(n));
  const bv = new Float64Array(nc * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nc; c++) {
      const x = chs[c][i];
      // banda 0: LP(f1) → trece-tot(f2) → trece-tot(f3)
      let v = run(c, 1, run(c, 0, x));
      v = run(c, 3, run(c, 2, v));
      bv[c * 4] = v;
      const r1 = run(c, 5, run(c, 4, x)); // restul de peste f1
      bv[c * 4 + 1] = run(c, 8, run(c, 7, run(c, 6, r1))); // banda 1: LP(f2) → trece-tot(f3)
      const r2 = run(c, 10, run(c, 9, r1)); // restul de peste f2
      bv[c * 4 + 2] = run(c, 12, run(c, 11, r2)); // banda 2: LP(f3)
      bv[c * 4 + 3] = run(c, 14, run(c, 13, r2)); // banda 3: HP(f3)
    }
    for (let b = 0; b < 4; b++) {
      const B = bands[b];
      if (B.on) {
        let pk = 0;
        for (let c = 0; c < nc; c++) {
          const a = Math.abs(bv[c * 4 + b]);
          if (a > pk) pk = a;
        }
        B.env = pk > B.env ? aC * B.env + (1 - aC) * pk : rC * B.env + (1 - rC) * pk;
        if ((i & 3) === 0) {
          const over = 20 * Math.log10(B.env + 1e-12) - B.thr;
          let gr = 0;
          if (Math.abs(over) <= KNEE / 2) gr = (B.slope * (over + KNEE / 2) * (over + KNEE / 2)) / (2 * KNEE);
          else if (over > KNEE / 2) gr = B.slope * over;
          B.g = Math.pow(10, gr / 20);
        }
      }
      const k = B.g * B.mk;
      for (let c = 0; c < nc; c++) out[c][i] += bv[c * 4 + b] * k;
    }
    if ((i & 0x3ffff) === 0) await tick((0.9 * i) / n);
  }
  if (limit) await limitInPlace(out, sr, -0.5, { release: 60, lookahead: 3, truePeak: false }, subTick(tick, 0.9, 1));
  return out;
}

// ---------------------------------------------------------------- pocniturile de „p” (de-plosive)
const envFollow = (x, sr, atMs, relMs) => {
  const aA = Math.exp(-1 / ((atMs / 1000) * sr));
  const aR = Math.exp(-1 / ((relMs / 1000) * sr));
  const e = new Float32Array(x.length);
  let v = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    v = a > v ? aA * v + (1 - aA) * a : aR * v + (1 - aR) * a;
    e[i] = v;
  }
  return e;
};

/**
 * Pocniturile de „p” / „b” (suflul în microfon): o bufnitură scurtă în bas, mult mai tare decât restul vocii. Basul
 * (sub `freq`) se coboară doar acolo, cât e nevoie (cel mult `reduction` dB); în rest sunetul rămâne neatins.
 * `sensitivity` 1…10 (mai mare = prinde și bufniturile mici).
 */
export async function deplosive(chs, sr, p = {}, tick = noop) {
  const { sensitivity = 5, reduction = 18, freq = 150 } = p;
  const n = chs[0].length;
  const fc = clamp(freq, 40, 400);
  const lpC = [biquad('lowpass', fc, sr, Math.SQRT1_2)];
  // basul fără defazare (înainte + înapoi), pe fiecare canal; restul = originalul minus bas
  const lows = chs.map((x) => filtfilt(x, lpC));
  await tick(0.3);
  const k = 4 - 0.3 * clamp(sensitivity, 1, 10); // cât de tare poate fi basul față de restul vocii
  const floor = dbToGain(-Math.abs(reduction));
  const minLev = dbToGain(-50);
  const aA = Math.exp(-1 / (0.001 * sr));
  const aR = Math.exp(-1 / (0.04 * sr));
  // câștigul cerut (anvelopele basului și ale restului, comune pe canale): un singur tablou
  const gm = new Float32Array(n);
  let eL = 0;
  let eH = 0;
  let hits = 0;
  let inHit = false;
  for (let i = 0; i < n; i++) {
    let lo = 0;
    let hi = 0;
    for (let c = 0; c < chs.length; c++) {
      const l = Math.abs(lows[c][i]);
      const h = Math.abs(chs[c][i] - lows[c][i]);
      if (l > lo) lo = l;
      if (h > hi) hi = h;
    }
    eL = lo > eL ? aA * eL + (1 - aA) * lo : aR * eL + (1 - aR) * lo;
    eH = hi > eH ? aA * eH + (1 - aA) * hi : aR * eH + (1 - aR) * hi;
    // peste prag, basul se coboară de 3 ori cât a trecut (în dB), cel mult `reduction`
    let g = 1;
    if (eL > minLev && eL > k * eH) g = Math.max(floor, Math.pow((k * eH) / eL, 3));
    gm[i] = g;
    if (g < 0.7 && !inHit) hits++;
    inHit = g < 0.7 ? true : g > 0.95 ? false : inHit;
  }
  await tick(0.6);
  // minimul pe 3 ms înainte (pe loc, de la coadă: coada monotonă ține și valorile), apoi atac 1 ms / revenire 50 ms
  const L = Math.max(1, Math.round(0.003 * sr));
  const Q = L + 2;
  const dqI = new Int32Array(Q);
  const dqV = new Float32Array(Q);
  let head = 0;
  let tail = 0;
  for (let i = n - 1; i >= 0; i--) {
    const v = gm[i];
    while (tail !== head && dqV[(tail - 1 + Q) % Q] >= v) tail = (tail - 1 + Q) % Q;
    dqI[tail] = i;
    dqV[tail] = v;
    tail = (tail + 1) % Q;
    while (dqI[head] > i + L) head = (head + 1) % Q;
    gm[i] = dqV[head];
  }
  const rc = Math.exp(-1 / (0.05 * sr));
  const ac = Math.exp(-1 / (0.001 * sr));
  let g = 1;
  for (let i = 0; i < n; i++) {
    const t = gm[i];
    g = t < g ? t + (g - t) * ac : t + (g - t) * rc;
    gm[i] = g;
  }
  const out = chs.map((x, c) => {
    const y = lows[c]; // basul se transformă pe loc în rezultat
    for (let i = 0; i < n; i++) y[i] = gm[i] > 0.99999 ? x[i] : x[i] - (1 - gm[i]) * y[i];
    return y;
  });
  out.hits = hits;
  return out;
}

// ---------------------------------------------------------------- respirațiile
/**
 * Găsește respirațiile dintre fraze (sunet ca un fâșâit, mult mai încet decât vorbirea, de cel puțin `minLen` ms) și
 * le coboară cu `reduction` dB (la 60 dB = liniște), cu treceri line. Pauzele cu liniște adevărată nu se ating.
 * Întoarce canalele cu `.breaths` (câte s-au găsit) și `.regions` ([început, sfârșit] în eșantioane).
 */
export async function breathControl(chs, sr, p = {}, tick = noop) {
  const { sensitivity = 5, reduction = 15, minLen = 120 } = p;
  const n = chs[0].length;
  const N = fftSize(sr, 0.023);
  const H = N >> 1;
  const frames = Math.max(0, Math.floor((n - N) / H) + 1);
  const rms = new Float64Array(frames);
  const flat = new Float64Array(frames);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const w = hannPeriodic(N);
  const k0 = Math.max(1, Math.round((400 * N) / sr));
  const k1 = Math.min(N >> 1, Math.round((Math.min(7000, sr * 0.45) * N) / sr));
  for (let f = 0; f < frames; f++) {
    const s = f * H;
    let e = 0;
    for (let i = 0; i < N; i++) {
      let v = 0;
      for (const x of chs) v += x[s + i];
      v /= chs.length;
      e += v * v;
      re[i] = v * w[i];
      im[i] = 0;
    }
    rms[f] = 10 * Math.log10(e / N + 1e-20);
    fft(re, im);
    let lg = 0;
    let ar = 0;
    for (let k = k0; k < k1; k++) {
      const pw = re[k] * re[k] + im[k] * im[k] + 1e-20;
      lg += Math.log(pw);
      ar += pw;
    }
    const cnt = k1 - k0;
    flat[f] = Math.exp(lg / cnt) / (ar / cnt); // 1 = zgomot alb, ~0 = vocal (armonici)
    if ((f & 511) === 0) await tick((0.6 * f) / Math.max(1, frames));
  }
  // nivelul vorbirii: percentila 95 a ferestrelor care nu sunt liniște
  const loud = [...rms].filter((v) => v > -70).sort((a, b) => a - b);
  const out = chs.map((c) => c.slice());
  out.breaths = 0;
  out.regions = [];
  if (!loud.length) return out;
  const speech = loud[Math.floor(loud.length * 0.95)];
  const s = clamp(sensitivity, 1, 10);
  const below = 24 - s * 1.2; // cu cât sub vorbire trebuie să fie (sens. 5 → 18 dB)
  const fThr = 0.42 - s * 0.03; // cât de „fâșâit” (sens. 5 → 0,27)
  const isB = (f) => rms[f] < speech - below && rms[f] > speech - 55 && flat[f] > fThr;
  const minF = Math.max(1, Math.round(((minLen / 1000) * sr) / H));
  const regions = [];
  for (let f = 0; f < frames; ) {
    if (!isB(f)) {
      f++;
      continue;
    }
    let e = f;
    // o fereastră izolată care nu se potrivește nu întrerupe respirația
    while (e + 1 < frames && (isB(e + 1) || (e + 2 < frames && isB(e + 2)))) e++;
    if (e - f + 1 >= minF) regions.push([f * H + (N >> 2), Math.min(n, e * H + N - (N >> 2))]);
    f = e + 1;
  }
  const g = dbToGain(-Math.abs(reduction));
  const fade = Math.round(0.015 * sr);
  for (const [a, b] of regions) {
    for (let i = Math.max(0, a - fade); i < Math.min(n, b + fade); i++) {
      let k = g;
      if (i < a) k = 1 + (g - 1) * ((i - (a - fade)) / fade);
      else if (i >= b) k = g + (1 - g) * ((i - b) / fade);
      for (const y of out) y[i] *= k;
    }
  }
  out.breaths = regions.length;
  out.regions = regions;
  await tick(1);
  return out;
}

// ---------------------------------------------------------------- clicurile din gură
/**
 * Clicurile mici din gură (salivă, limbă), care la voce se aud în căști: se caută în înalte (peste 3,5 kHz) salturile
 * foarte scurte (sub `maxLen` ms) față de nivelul din jur și se refac din sunetul vecin. `sensitivity` 1…10.
 */
export async function mouthDeclick(chs, sr, p = {}, tick = noop) {
  const { sensitivity = 5, maxLen = 1.5 } = p;
  const k = 12 - clamp(sensitivity, 1, 10); // pragul, în „niveluri obișnuite”
  const maxGap = Math.max(2, Math.round((maxLen / 1000) * sr));
  const pad = Math.max(2, Math.round(0.0003 * sr));
  // peste ~3,5 kHz vocea are puțină energie, iar un clic (foarte scurt) are mult: acolo ies în evidență
  const fHp = Math.min(3500, sr * 0.2);
  const hpC = [biquad('highpass', fHp, sr, Math.SQRT1_2), biquad('highpass', fHp, sr, Math.SQRT1_2)];
  const B = 512;
  const out = [];
  let repaired = 0;
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c].slice();
    const n = x.length;
    const [hp] = await applyChain([chs[c]], hpC, noop);
    const d = new Float32Array(n);
    for (let i = 0; i < n; i++) d[i] = Math.abs(hp[i]);
    const blocks = Math.ceil(n / B);
    const scale = new Float32Array(blocks);
    const tmp = new Float32Array(B);
    for (let b = 0; b < blocks; b++) {
      const part = tmp.subarray(0, Math.min(n, (b + 1) * B) - b * B);
      part.set(d.subarray(b * B, b * B + part.length));
      part.sort();
      scale[b] = 1.4826 * part[part.length >> 1] + 1e-6;
    }
    const regions = [];
    const edge = Math.round(0.003 * sr); // la margini, filtrul abia pornește: acolo nu căutăm
    for (let i = edge; i < n - edge; i++) {
      const b = (i / B) | 0;
      const sc = Math.max(scale[b], b > 0 ? scale[b - 1] : 0, b + 1 < blocks ? scale[b + 1] : 0);
      if (d[i] > k * sc) {
        const a0 = Math.max(0, i - pad);
        const b0 = Math.min(n - 1, i + pad);
        const last = regions[regions.length - 1];
        if (last && a0 <= last[1] + pad) last[1] = Math.max(last[1], b0);
        else regions.push([a0, b0]);
      }
    }
    for (const [a, b] of regions) {
      if (b - a + 1 > maxGap + 2 * pad) continue; // prea lung: o consoană, nu un clic
      fillGap(x, a, b);
      repaired++;
    }
    out.push(x);
    await tick((c + 1) / chs.length);
  }
  out.repaired = repaired;
  return out;
}

// ---------------------------------------------------------------- ecoul camerei (dereverb)
/**
 * Reduce ecoul camerei (reverberația târzie) din vorbire: pe fiecare frecvență se estimează cât din ce se aude acum e
 * coada sunetului de acum ~50 ms (după timpul de stingere `t60`, s) și se scade. `amount` 0…100 (cât de tare),
 * `floor` = cel mult cât coboară (dB), ca vocea să nu sune „sub apă”.
 */
export async function dereverb(chs, sr, p = {}, tick = noop) {
  const { amount = 60, t60 = 0.6, floor = 18 } = p;
  const N = fftSize(sr, 0.032);
  const hop = N >> 2;
  const bins = (N >> 1) + 1;
  const th = hop / sr;
  const D = Math.max(1, Math.round(0.05 / th));
  const delta = (3 * Math.LN10) / Math.max(0.1, t60);
  const decay = Math.exp(-2 * delta * D * th);
  const beta = clamp(amount, 0, 100) / 35; // supra-scădere: raportul tremură mult de la o fereastră la alta
  const gFloor = dbToGain(-Math.abs(floor));
  const hist = Array.from({ length: D + 1 }, () => new Float64Array(bins));
  const psm = new Float64Array(bins);
  const prev = new Float64Array(bins).fill(1);
  const tmp = new Float64Array(bins);
  return stft(
    chs,
    N,
    (pow, g, f) => {
      for (let k = 0; k < bins; k++) psm[k] = 0.5 * psm[k] + 0.5 * pow[k];
      const old = hist[(f + 1) % (D + 1)]; // puterea de acum D ferestre
      for (let k = 0; k < bins; k++) {
        const late = f >= D ? decay * old[k] : 0;
        const r = pow[k] > 1e-20 ? late / pow[k] : 0;
        let gk = Math.sqrt(Math.max(0, 1 - beta * r));
        if (gk < gFloor) gk = gFloor;
        // fără „bolborosiri”: câștigul nu sare brusc de la o fereastră la alta
        g[k] = 0.6 * gk + 0.4 * prev[k];
      }
      smoothBins(g, tmp);
      prev.set(g);
      hist[f % (D + 1)].set(psm);
    },
    tick,
  );
}

// ---------------------------------------------------------------- zgomotul, fără profil
/**
 * Reducerea zgomotului de fond fără profil (ca „Adaptive Noise Reduction”): zgomotul se află singur, pe fiecare
 * frecvență, din cele mai liniștite momente din jur (o fereastră de `learn` secunde), apoi se coboară ca la reducerea
 * cu profil (câștigul Wiener „decision-directed”, fără bolborosiri). `reduction` = cel mult cât coboară (dB),
 * `sensitivity` 1…10 (mai mare = scoate mai mult, dar poate atinge și vocea).
 */
export async function adaptiveNoise(chs, sr, p = {}, tick = noop) {
  const { reduction = 15, sensitivity = 5, learn = 1.5 } = p;
  const N = fftSize(sr, 0.046);
  const hop = N >> 2;
  const bins = (N >> 1) + 1;
  const V = 16; // ferestre într-o sub-fereastră
  const frames = Math.floor((chs[0].length + N) / hop) + 1;
  const subs = Math.ceil(frames / V) + 1;
  const U = Math.max(2, Math.round((clamp(learn, 0.3, 10) * sr) / hop / V));
  // trecerea 1: minimul puterii netezite, pe sub-ferestre
  const mins = Array.from({ length: subs }, () => new Float32Array(bins).fill(Infinity));
  const psm = new Float64Array(bins);
  const len = chs[0].length;
  let started = false;
  await stft(
    chs,
    N,
    (pow, g, f) => {
      // doar ferestrele întregi din bucată (nu cele cu liniștea de la margini) și fără liniște digitală
      const s = f * hop;
      if (s < N || s > len) return;
      let e = 0;
      for (let k = 0; k < bins; k++) e += pow[k];
      if (e < 1e-14) return;
      const m = mins[(f / V) | 0];
      for (let k = 0; k < bins; k++) {
        psm[k] = started ? 0.85 * psm[k] + 0.15 * pow[k] : pow[k];
        if (psm[k] < m[k]) m[k] = psm[k];
      }
      started = true;
    },
    subTick(tick, 0, 0.45),
    false,
  );
  // minimul pe fereastra centrată (U sub-ferestre) = zgomotul de acolo (cu o corecție: minimul e sub medie);
  // se calculează când trecerea 2 ajunge la sub-fereastra aceea (doar una ținută în memorie)
  const BIAS = 1.9;
  const nz = new Float32Array(bins);
  let nzFor = -1;
  const noiseAt = (j) => {
    if (j === nzFor) return nz;
    nz.fill(Infinity);
    for (let q = Math.max(0, j - (U >> 1)); q <= Math.min(subs - 1, j + (U >> 1)); q++) {
      const m = mins[q];
      for (let k = 0; k < bins; k++) if (m[k] < nz[k]) nz[k] = m[k];
    }
    for (let k = 0; k < bins; k++) nz[k] = Number.isFinite(nz[k]) ? nz[k] * BIAS : 0;
    nzFor = j;
    return nz;
  };
  const over = 0.6 + 0.2 * clamp(sensitivity, 1, 10); // supra-scădere (sens. 5 → 1,6)
  const gFloor = dbToGain(-Math.abs(reduction));
  const prevS = new Float64Array(bins); // |S|² estimat la fereastra de dinainte / zgomot
  const tmp = new Float64Array(bins);
  return stft(
    chs,
    N,
    (pow, g, f) => {
      const nz = noiseAt(Math.min(subs - 1, (f / V) | 0));
      for (let k = 0; k < bins; k++) {
        const lam = nz[k] * over + 1e-20;
        const post = pow[k] / lam;
        const prio = 0.97 * prevS[k] + 0.03 * Math.max(0, post - 1);
        let gk = prio / (1 + prio);
        if (gk < gFloor) gk = gFloor;
        g[k] = gk;
        prevS[k] = gk * gk * post;
      }
      smoothBins(g, tmp);
    },
    subTick(tick, 0.45, 1),
  );
}

// ---------------------------------------------------------------- îmbunătățirea vocii
/**
 * Ca „Vocal Enhancer”: un buton pentru voce de bărbat, de femeie sau pentru muzica de sub voce — scoate bubuitul și
 * „noroiul”, aduce vocea în față, liniștește „s”-urile și o comprimă puțin. Nivelul general rămâne cam același.
 */
export async function vocalEnhancer(chs, sr, p = {}, tick = noop) {
  const { mode = 'male', amount = 60 } = p;
  const a = clamp(amount, 0, 100) / 100;
  const ny = sr * 0.45;
  const eq = [];
  let ess = 0;
  if (mode === 'female') {
    eq.push(biquad('highpass', 100, sr, Math.SQRT1_2), biquad('peaking', 350, sr, 1, -2 * a), biquad('peaking', Math.min(ny, 5000), sr, 0.9, 3 * a));
    if (12000 < ny) eq.push(biquad('highshelf', 10000, sr, 0.7, 2 * a));
    ess = 7500;
  } else if (mode === 'music') {
    // muzica de sub o voce: îi facem loc vocii (mai puțin la 1–4 kHz), basul și înaltele rămân
    eq.push(biquad('highpass', 30, sr, Math.SQRT1_2), biquad('peaking', 2500, sr, 0.7, -4 * a), biquad('peaking', 500, sr, 0.9, -1.5 * a));
  } else {
    eq.push(biquad('highpass', 70, sr, Math.SQRT1_2), biquad('peaking', 250, sr, 1, -2.5 * a), biquad('peaking', Math.min(ny, 3500), sr, 0.9, 3.5 * a));
    ess = 6000;
  }
  const rmsOf = (cs) => {
    let s = 0;
    let k = 0;
    for (const x of cs) for (let i = 0; i < x.length; i++) (s += x[i] * x[i]), k++;
    return Math.sqrt(s / Math.max(1, k));
  };
  const before = rmsOf(chs);
  let y = await applyChain(chs, eq, subTick(tick, 0, 0.4));
  if (ess && ess < ny) y = await dynamicEq(y, sr, { freq: ess, q: 2, threshold: -28, ratio: 4, range: 4 + 6 * a, mode: 'cut', attack: 1, release: 60 }, subTick(tick, 0.4, 0.7));
  if (a > 0) y = await compressor(y, sr, { threshold: -22, ratio: 1.5 + 2 * a, attack: 8, release: 140, makeup: 0, knee: 8 }, subTick(tick, 0.7, 0.9));
  const after = rmsOf(y);
  if (after > 1e-9 && before > 1e-9) {
    const k = before / after;
    for (const x of y) for (let i = 0; i < x.length; i++) x[i] *= k;
  }
  return y;
}

// ---------------------------------------------------------------- corectarea automată a fazei
const SINC_T = 8;
/** Valoarea canalului la poziția fracționară `pos` (interpolare sinc cu fereastră Hann, 16 puncte). */
function sincAt(x, pos) {
  const i0 = Math.floor(pos);
  const fr = pos - i0;
  if (fr < 1e-9) return x[Math.max(0, Math.min(x.length - 1, i0))];
  let v = 0;
  let sw = 0;
  for (let j = -SINC_T + 1; j <= SINC_T; j++) {
    const k = Math.max(0, Math.min(x.length - 1, i0 + j));
    const t = j - fr;
    const h = (Math.sin(Math.PI * t) / (Math.PI * t)) * (0.5 + 0.5 * Math.cos((Math.PI * t) / (SINC_T + 0.5)));
    v += x[k] * h;
    sw += h;
  }
  return v / sw;
}

/**
 * Află cu cât e întârziat un canal față de celălalt (± `maxShift` ms, cu precizie sub un eșantion) și dacă are faza
 * întoarsă, din corelația dintre stânga și dreapta. Întoarce {lag (eșantioane: >0 = dreapta întârziată), invert, corr}.
 */
export async function measureAlignment(L, R, sr, maxShift = 5, tick = noop) {
  const n = L.length;
  const maxLag = Math.max(1, Math.round((maxShift / 1000) * sr));
  let B = 16384;
  while (B > 1024 && B > n) B >>= 1;
  const NF = B * 2;
  const blocks = Math.max(1, Math.floor(n / B));
  const pick = Math.min(blocks, 64);
  const cr = new Float64Array(NF);
  const ci = new Float64Array(NF);
  const re = new Float64Array(NF);
  const im = new Float64Array(NF);
  let eL = 0;
  let eR = 0;
  for (let q = 0; q < pick; q++) {
    const b = Math.floor(((q + 0.5) * blocks) / pick);
    const s = b * B;
    re.fill(0);
    im.fill(0);
    for (let i = 0; i < B && s + i < n; i++) {
      re[i] = L[s + i];
      im[i] = R[s + i];
      eL += L[s + i] * L[s + i];
      eR += R[s + i] * R[s + i];
    }
    fft(re, im);
    // spectrele L și R, apoi conj(L)·R
    for (let k = 0; k < NF; k++) {
      const m = (NF - k) % NF;
      const ar = (re[k] + re[m]) / 2;
      const ai = (im[k] - im[m]) / 2;
      const br = (im[k] + im[m]) / 2;
      const bi = -(re[k] - re[m]) / 2;
      cr[k] += ar * br + ai * bi;
      ci[k] += ar * bi - ai * br;
    }
    await tick((0.8 * (q + 1)) / pick);
  }
  fft(cr, ci, true);
  const at = (lag) => cr[((lag % NF) + NF) % NF]; // c[τ] = Σ L[i]·R[i + τ]
  let best = 0;
  let bv = 0;
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const v = Math.abs(at(lag));
    if (v > bv) {
      bv = v;
      best = lag;
    }
  }
  const norm = Math.sqrt(eL * eR) || 1;
  const cBest = at(best);
  // vârful exact, între eșantioane: corelația (o funcție „netedă”) se interpolează sinc în jurul vârfului
  const W = SINC_T + 2;
  const loc = new Float64Array(2 * W + 1);
  for (let j = -W; j <= W; j++) loc[j + W] = at(best + j);
  let frac = 0;
  let fv = Math.abs(cBest);
  for (let d = -50; d <= 50; d++) {
    const v = Math.abs(sincAt(loc, W + d / 100));
    if (v > fv) {
      fv = v;
      frac = d / 100;
    }
  }
  return { lag: best + frac, invert: cBest < 0, corr: (Math.sign(cBest) * fv) / norm };
}

/**
 * Ca „Automatic Phase Correction” din Cool Edit Pro: aliniază canalul întârziat (benzi de casetă cu capul strâmb,
 * două microfoane la distanțe diferite) și, la cerere, îi întoarce faza dacă e inversată. Canalul care venea primul
 * rămâne neatins. Dacă stânga și dreapta nu seamănă deloc, nu se schimbă nimic.
 */
export async function autoPhase(chs, sr, p = {}, tick = noop) {
  const { maxShift = 5, polarity = true } = p;
  const out = chs.map((c) => c.slice());
  if (chs.length < 2) return out;
  const [L, R] = chs;
  const n = L.length;
  const m = await measureAlignment(L, R, sr, maxShift, subTick(tick, 0, 0.6));
  out.info = { ...m, changed: false };
  if (Math.abs(m.corr) < 0.2) return out;
  const inv = polarity && m.invert ? -1 : 1;
  if (Math.abs(m.lag) < 0.05 && inv === 1) return out;
  // canalul întârziat se aduce înainte; la coadă (unde n-avem ce aduce), trecem lin înapoi la el, neschimbat
  const lateIdx = m.lag > 0 ? 1 : 0;
  const lag = Math.abs(m.lag);
  const src = chs[lateIdx];
  const y = out[lateIdx];
  const tailStart = Math.max(0, n - Math.ceil(lag) - SINC_T - 1);
  const xf = Math.min(tailStart, Math.round(0.01 * sr));
  const sign = lateIdx === 1 ? inv : 1;
  for (let i = 0; i < n; i++) {
    let v = i < tailStart ? sincAt(src, i + lag) : src[i];
    if (i >= tailStart - xf && i < tailStart && xf > 0) {
      const u = (i - (tailStart - xf)) / xf;
      v = v * (1 - u) + src[i] * u;
    }
    y[i] = v * sign;
  }
  if (lateIdx === 0 && inv === -1) for (let i = 0; i < n; i++) out[1][i] = -chs[1][i];
  out.info.changed = true;
  out.info.inverted = inv === -1;
  out.info.ms = (m.lag / sr) * 1000;
  await tick(1);
  return out;
}
