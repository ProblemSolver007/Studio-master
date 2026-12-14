// Efectele din Cool Edit Pro care lipseau (1.18), partea de spațiu și mișcare:
// phaser (Sweeping Phaser), rotirea câmpului stereo, panoramarea automată (binaurală), sincronizatorul de unde
// cerebrale (Brainwave Synchronizer), efectul Doppler, camera de ecou (Echo Chamber) și convoluția.
// Doar felul de lucru e luat din Cool Edit; formulele sunt cele clasice (filtre trece-tot, surse-imagine, FFT).

import { fft } from './denoise.js';
import { _t } from '../../i18n.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Citește x la o poziție fracționară (interpolare liniară); în afara sunetului = liniște. */
const at = (x, p) => {
  if (p < 0 || p > x.length - 1) return 0;
  const i = Math.floor(p);
  const f = p - i;
  const a = x[i];
  return f ? a + (x[i + 1] - a) * f : a;
};

// ---------------------------------------------------------------- phaser
/**
 * Phaser: semnalul trece printr-un lanț de filtre trece-tot a căror frecvență urcă și coboară; adunat cu originalul
 * dă „găuri” în spectru care se plimbă (sunetul „rotitor” din anii ’70). Pe stereo, cele două canale sunt decalate.
 */
export async function phaser(chs, sr, { stages = 6, freq = 700, depth = 2, rate = 0.4, feedback = 40, mix = 100 }, tick) {
  const n = chs[0].length;
  const S = clamp(Math.round(stages / 2) * 2, 2, 12);
  const m = clamp(mix / 100, 0, 1) * 0.5;
  const fb = clamp(feedback / 100, -0.9, 0.9);
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const y = new Float32Array(n);
    const z = new Float64Array(S);
    let last = 0;
    let a = 0;
    const ph0 = (c * Math.PI) / 2;
    for (let i = 0; i < n; i++) {
      if ((i & 15) === 0) {
        const f = Math.min(sr * 0.45, freq * 2 ** (depth * Math.sin((2 * Math.PI * rate * i) / sr + ph0)));
        const t = Math.tan((Math.PI * f) / sr);
        a = (t - 1) / (t + 1);
      }
      let v = x[i] + fb * last;
      for (let k = 0; k < S; k++) {
        const o = a * v + z[k];
        z[k] = v - a * o;
        v = o;
      }
      last = v;
      y[i] = (1 - m) * x[i] + m * v;
      if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
    }
    out.push(y);
  }
  return out;
}

// ---------------------------------------------------------------- rotirea câmpului stereo
/**
 * Rotește imaginea stereo cu un unghi (ca pe un goniometru): la +45° ce era la mijloc ajunge în dreapta, la −45° în
 * stânga; cu „viteză”, imaginea se rotește continuu. Energia totală rămâne aceeași (rotație).
 */
export async function stereoRotate(chs, sr, { angle = 30, speed = 0 }, tick) {
  if (chs.length < 2) return chs.map((c) => c.slice());
  const [L, R] = chs;
  const n = L.length;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const a0 = (angle * Math.PI) / 180;
  const w = (speed * Math.PI) / 180 / sr; // grade pe secundă
  for (let i = 0; i < n; i++) {
    const th = a0 + w * i;
    const co = Math.cos(th);
    const si = Math.sin(th);
    l[i] = L[i] * co - R[i] * si;
    r[i] = L[i] * si + R[i] * co;
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return [l, r, ...chs.slice(2).map((c) => c.slice())];
}

// ---------------------------------------------------------------- panoramarea automată
const shapes = {
  sine: (p) => Math.sin(2 * Math.PI * p),
  triangle: (p) => {
    const u = p - Math.floor(p);
    return u < 0.25 ? 4 * u : u < 0.75 ? 2 - 4 * u : 4 * u - 4;
  },
  square: (p) => (p - Math.floor(p) < 0.5 ? 1 : -1),
};

/**
 * Sunetul se plimbă între stânga și dreapta (panoramare automată). „Binaural” adaugă și întârzierea dintre urechi
 * (până la 0,6 ms), ca în căști sunetul să pară că vine cu adevărat dintr-o parte.
 */
export async function autoPan(chs, sr, { rate = 0.5, depth = 80, shape = 'sine', binaural = true }, tick) {
  if (chs.length < 2) return chs.map((c) => c.slice());
  const [L, R] = chs;
  const n = L.length;
  const l = new Float32Array(n);
  const r = new Float32Array(n);
  const d = clamp(depth / 100, 0, 1);
  const fn = shapes[shape] || shapes.sine;
  const itd = binaural ? 0.0006 * sr : 0;
  // forma „pătrată” sare brusc: o netezesc puțin (5 ms), ca să nu facă clic
  const sm = shape === 'square' ? Math.exp(-1 / (0.005 * sr)) : 0;
  let pos = 0;
  for (let i = 0; i < n; i++) {
    const target = d * fn((rate * i) / sr);
    pos = sm ? sm * pos + (1 - sm) * target : target;
    const ang = ((pos + 1) * Math.PI) / 4; // 0 = stânga, π/2 = dreapta
    const gl = Math.cos(ang) * Math.SQRT2;
    const gr = Math.sin(ang) * Math.SQRT2;
    // urechea mai îndepărtată aude puțin mai târziu
    const dl = pos > 0 ? itd * pos : 0;
    const dr = pos < 0 ? -itd * pos : 0;
    l[i] = gl * (dl ? at(L, i - dl) : L[i]);
    r[i] = gr * (dr ? at(R, i - dr) : R[i]);
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return [l, r, ...chs.slice(2).map((c) => c.slice())];
}

// ---------------------------------------------------------------- efectul Doppler
/**
 * O sursă care trece pe lângă tine (o mașină, un avion): sunetul se apropie, trece (cel mai aproape la mijlocul
 * bucății) și se depărtează. Tonul urcă la apropiere și coboară la depărtare, tăria urmează distanța, iar pe stereo
 * sunetul trece dintr-o parte în cealaltă.
 */
export async function doppler(chs, sr, { speed = 80, distance = 10, direction = 'lr', loudness = true }, tick) {
  const n = chs[0].length;
  const v = Math.max(1, speed) / 3.6; // m/s
  const d = Math.max(0.5, distance);
  const cS = 343; // viteza sunetului, m/s
  const tMid = n / 2 / sr;
  const sign = direction === 'rl' ? -1 : 1;
  const stereo = chs.length >= 2;
  const mono = stereo ? null : chs[0];
  const mid = stereo
    ? (() => {
        const m = new Float32Array(n);
        for (let i = 0; i < n; i++) m[i] = 0.5 * (chs[0][i] + chs[1][i]);
        return m;
      })()
    : mono;
  const out = chs.map(() => new Float32Array(n));
  // timpul emiterii τ pentru fiecare clipă t: t = τ + r(τ)/c (rezolvat cu Newton, pornind de la valoarea de dinainte)
  let tau = -d / cS;
  const base = d / cS; // la cel mai apropiat punct sunetul ajunge după d/c; îl scad, ca trecerea să fie la mijloc
  for (let i = 0; i < n; i++) {
    const t = i / sr + base;
    for (let it = 0; it < (i ? 4 : 40); it++) {
      const x = v * (tau - tMid);
      const r = Math.hypot(x, d);
      const f = tau + r / cS - t;
      const df = 1 + (v * x) / (r * cS);
      tau -= f / df;
    }
    const x = v * (tau - tMid);
    const r = Math.hypot(x, d);
    const s = at(mid, tau * sr);
    const g = loudness ? d / r : 1;
    if (stereo) {
      const pan = clamp((sign * x) / r, -1, 1);
      const ang = ((pan + 1) * Math.PI) / 4;
      out[0][i] = s * g * Math.cos(ang) * Math.SQRT2;
      out[1][i] = s * g * Math.sin(ang) * Math.SQRT2;
      for (let c = 2; c < chs.length; c++) out[c][i] = at(chs[c], tau * sr) * g;
    } else out[0][i] = s * g;
    if ((i & 0x3ffff) === 0) await tick(i / n);
  }
  return out;
}

// ---------------------------------------------------------------- convoluția (FFT, suprapune și adună)
const nextPow2 = (v) => 2 ** Math.ceil(Math.log2(Math.max(2, v)));

/** y = x * h (doar cât e x de lung: coada de după capăt se taie, ca la celelalte efecte). */
export async function convolve(x, h, tick) {
  const n = x.length;
  const m = h.length;
  const y = new Float32Array(n);
  if (!m || !n) return y;
  const N = nextPow2(Math.max(4096, 2 * m));
  const L = N - m + 1;
  const Hr = new Float64Array(N);
  const Hi = new Float64Array(N);
  Hr.set(h);
  fft(Hr, Hi);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let s = 0; s < n; s += L) {
    re.fill(0);
    im.fill(0);
    const e = Math.min(n, s + L);
    for (let i = s; i < e; i++) re[i - s] = x[i];
    fft(re, im);
    for (let k = 0; k < N; k++) {
      const a = re[k];
      const b = im[k];
      re[k] = a * Hr[k] - b * Hi[k];
      im[k] = a * Hi[k] + b * Hr[k];
    }
    fft(re, im, true);
    const lim = Math.min(N, n - s);
    for (let i = 0; i < lim; i++) y[s + i] += re[i];
    await tick(e / n);
  }
  return y;
}

/**
 * Convoluția: sunetul capătă „locul” dintr-o înregistrare de impuls (o pocnitură, un clap înregistrat într-o sală,
 * o biserică, un difuzor de telefon). Impulsul vine din clipboard (îl copiezi întâi cu Ctrl+C).
 */
export async function convolution(chs, sr, { impulse = null, mix = 60, gain = 0 }, tick) {
  if (!impulse || !impulse.channels || !impulse.length) throw new Error(_t('Copiază întâi impulsul în clipboard (Ctrl+C): o pocnitură sau un clap înregistrat în locul dorit.'));
  const ir = impulse.channels.map((c) => (impulse.sampleRate === sr ? c : resampleLinear(c, impulse.sampleRate, sr)));
  // impulsul e adus la energie 1, ca sunetul să rămână cam la fel de tare; „Volum” îl potrivește
  let en = 0;
  for (const c of ir) for (let i = 0; i < c.length; i++) en += c[i] * c[i];
  const k = (1 / Math.sqrt(en / ir.length || 1)) * 10 ** (gain / 20);
  const w = clamp(mix / 100, 0, 1);
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const h = ir[Math.min(c, ir.length - 1)];
    const wet = await convolve(chs[c], h, (f) => tick((c + f) / chs.length));
    const x = chs[c];
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = (1 - w) * x[i] + w * k * wet[i];
    out.push(y);
  }
  return out;
}

function resampleLinear(x, from, to) {
  const n = Math.max(1, Math.round((x.length * to) / from));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = at(x, (i * from) / to);
  return y;
}

// ---------------------------------------------------------------- camera de ecou (surse-imagine)
/**
 * Impulsul unei camere dreptunghiulare (metoda surselor-imagine): fiecare perete „oglindește” sursa, iar fiecare
 * imagine ajunge la microfon cu întârzierea și tăria ei. Pe stereo sunt două microfoane, la 20 cm unul de altul.
 */
export function roomImpulse(sr, { width = 8, length = 10, height = 3, reflect = 70, srcX = 30, srcY = 40, micX = 60, micY = 60, order = 8 }, channels = 2) {
  const W = clamp(width, 1, 100);
  const Lg = clamp(length, 1, 100);
  const H = clamp(height, 1, 30);
  const beta = clamp(reflect / 100, 0, 0.98);
  const N = clamp(Math.round(order), 1, 20);
  const src = [(W * srcX) / 100, (Lg * srcY) / 100, 1.5 < H ? 1.5 : H / 2];
  const mics = channels >= 2
    ? [[(W * micX) / 100 - 0.1, (Lg * micY) / 100, Math.min(1.6, H / 2)], [(W * micX) / 100 + 0.1, (Lg * micY) / 100, Math.min(1.6, H / 2)]]
    : [[(W * micX) / 100, (Lg * micY) / 100, Math.min(1.6, H / 2)]];
  const cS = 343;
  const maxDist = cS * 2.5; // cel mult 2,5 s
  const irs = mics.map(() => null);
  const pts = mics.map(() => []);
  let maxDelay = 0;
  const dims = [W, Lg, H];
  for (let nx = -N; nx <= N; nx++)
    for (let ny = -N + Math.abs(nx); ny <= N - Math.abs(nx); ny++)
      for (let nz = -N + Math.abs(nx) + Math.abs(ny); nz <= N - Math.abs(nx) - Math.abs(ny); nz++) {
        const idx = [nx, ny, nz];
        const img = idx.map((k, a) => (k % 2 === 0 ? k * dims[a] + src[a] : (k + 1) * dims[a] - src[a]));
        const refl = Math.abs(nx) + Math.abs(ny) + Math.abs(nz);
        const amp0 = beta ** refl;
        mics.forEach((mic, mi) => {
          const dist = Math.hypot(img[0] - mic[0], img[1] - mic[1], img[2] - mic[2]);
          if (dist > maxDist) return;
          const delay = (dist / cS) * sr;
          maxDelay = Math.max(maxDelay, delay);
          pts[mi].push([delay, amp0 / Math.max(0.3, dist)]);
        });
      }
  const len = Math.ceil(maxDelay) + 2;
  mics.forEach((_, mi) => {
    const h = new Float32Array(len);
    for (const [dl, a] of pts[mi]) {
      const i = Math.floor(dl);
      const f = dl - i;
      h[i] += a * (1 - f);
      h[i + 1] += a * f;
    }
    // pereții „înghit” mai mult din înalte la fiecare reflexie: un trece-jos blând pe tot impulsul
    let z = 0;
    const k = 0.35;
    for (let i = 0; i < len; i++) {
      z += k * (h[i] - z);
      h[i] = z;
    }
    irs[mi] = h;
  });
  return irs;
}

export async function echoChamber(chs, sr, p, tick) {
  const irs = roomImpulse(sr, p, chs.length);
  const w = clamp((p.mix == null ? 40 : p.mix) / 100, 0, 1);
  let en = 0;
  for (const h of irs) for (let i = 0; i < h.length; i++) en += h[i] * h[i];
  const k = 1 / Math.sqrt(en / irs.length || 1);
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const wet = await convolve(chs[c], irs[Math.min(c, irs.length - 1)], (f) => tick((c + f) / chs.length));
    const x = chs[c];
    const y = new Float32Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = (1 - w) * x[i] + w * k * wet[i];
    out.push(y);
  }
  return out;
}
