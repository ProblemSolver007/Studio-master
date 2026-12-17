// Operațiile din Editorul pe un fișier.
// Lucrează pe {sampleRate, length, channels: Float32Array[]} și întorc mereu un buffer NOU
// (originalul rămâne neatins, ca să poată fi folosit la Undo).

import { clamp } from './util.js';
import { fadeGain } from './curves.js';

export function makeBuffer(sampleRate, channels) {
  return { sampleRate, length: channels[0] ? channels[0].length : 0, channels };
}

export function emptyLike(buf, length) {
  return makeBuffer(
    buf.sampleRate,
    buf.channels.map(() => new Float32Array(length)),
  );
}

const range = (buf, a, b) => {
  const s = clamp(Math.round(Math.min(a, b)), 0, buf.length);
  const e = clamp(Math.round(Math.max(a, b)), 0, buf.length);
  return [s, e];
};

/** Copie a bucății [a, b). */
export function slice(buf, a, b) {
  const [s, e] = range(buf, a, b);
  return makeBuffer(buf.sampleRate, buf.channels.map((ch) => ch.slice(s, e)));
}

/** Șterge bucata [a, b). */
export function remove(buf, a, b) {
  const [s, e] = range(buf, a, b);
  const out = emptyLike(buf, buf.length - (e - s));
  buf.channels.forEach((ch, i) => {
    out.channels[i].set(ch.subarray(0, s), 0);
    out.channels[i].set(ch.subarray(e), s);
  });
  return out;
}

/** Potrivește numărul de canale al unei bucăți (mono <-> stereo). */
export function matchChannels(clip, n) {
  if (clip.channels.length === n) return clip;
  if (n === 1) {
    const mono = new Float32Array(clip.length);
    const k = clip.channels.length;
    for (let i = 0; i < clip.length; i++) {
      let s = 0;
      for (let c = 0; c < k; c++) s += clip.channels[c][i];
      mono[i] = s / k;
    }
    return makeBuffer(clip.sampleRate, [mono]);
  }
  const chans = [];
  for (let c = 0; c < n; c++) chans.push(clip.channels[Math.min(c, clip.channels.length - 1)].slice());
  return makeBuffer(clip.sampleRate, chans);
}

/** Înlocuiește [a, b) cu `clip` (dacă a == b, doar inserează). */
export function replace(buf, a, b, clip) {
  const [s, e] = range(buf, a, b);
  const ins = matchChannels(clip, buf.channels.length);
  // 1.50: bucata nouă e tot sunetul (de ex. un efect pe tot fișierul): o folosim pe ea, fără încă o copie
  const whole = (c) => c instanceof Float32Array && c.byteOffset === 0 && c.length * 4 === c.buffer.byteLength;
  if (s === 0 && e === buf.length && ins.channels.every(whole)) return makeBuffer(buf.sampleRate, ins.channels);
  const out = emptyLike(buf, buf.length - (e - s) + ins.length);
  buf.channels.forEach((ch, i) => {
    out.channels[i].set(ch.subarray(0, s), 0);
    out.channels[i].set(ins.channels[i], s);
    out.channels[i].set(ch.subarray(e), s + ins.length);
  });
  return out;
}

/** Aplică o funcție pe fiecare eșantion din [a, b): fn(value, indexInRange, rangeLength). */
function mapRange(buf, a, b, fn) {
  const [s, e] = range(buf, a, b);
  const out = makeBuffer(buf.sampleRate, buf.channels.map((ch) => ch.slice()));
  const n = e - s;
  for (const ch of out.channels) {
    for (let i = s; i < e; i++) ch[i] = fn(ch[i], i - s, n);
  }
  return out;
}

/** 1.50: ca mapRange, dar `kernel(ch, s, e)` lucrează direct pe copie (bucle fără o funcție pe fiecare eșantion). */
function withRange(buf, a, b, kernel) {
  const [s, e] = range(buf, a, b);
  const out = makeBuffer(buf.sampleRate, buf.channels.map((ch) => ch.slice()));
  for (const ch of out.channels) kernel(ch, s, e);
  return out;
}

export const silence = (buf, a, b) => withRange(buf, a, b, (ch, s, e) => ch.fill(0, s, e));

export const gain = (buf, a, b, factor) =>
  withRange(buf, a, b, (ch, s, e) => {
    for (let i = s; i < e; i++) ch[i] *= factor;
  });

export function peak(buf, a = 0, b = buf.length) {
  const [s, e] = range(buf, a, b);
  let p = 0;
  for (const ch of buf.channels) {
    for (let i = s; i < e; i++) {
      const v = Math.abs(ch[i]);
      if (v > p) p = v;
    }
  }
  return p;
}

/** Aduce vârful zonei [a, b) la `targetDb` (implicit -1 dB). */
export function normalize(buf, a, b, targetDb = -1) {
  const p = peak(buf, a, b);
  if (p === 0) return { buffer: buf, factor: 1 };
  const factor = Math.pow(10, targetDb / 20) / p;
  return { buffer: gain(buf, a, b, factor), factor };
}

/** Fade in pe [a, b), cu curba aleasă (curves.js): 'lin', 'exp', 'log', 'sin'. */
export const fadeIn = (buf, a, b, curve = 'lin') => mapRange(buf, a, b, (v, i, n) => (n > 1 ? v * fadeGain(curve, i / (n - 1)) : v));

/** Fade out pe [a, b): curba primește cât a mai rămas până la liniște. */
export const fadeOut = (buf, a, b, curve = 'lin') => mapRange(buf, a, b, (v, i, n) => (n > 1 ? v * fadeGain(curve, 1 - i / (n - 1)) : v));

/** Păstrează doar [a, b) (restul se șterge). */
export const trimTo = (buf, a, b) => slice(buf, a, b);

export const bufferBytes = (buf) => buf.channels.reduce((s, ch) => s + ch.byteLength, 0);

/** Inversează faza (semnul) în [a, b). */
export const invert = (buf, a, b) =>
  withRange(buf, a, b, (ch, s, e) => {
    for (let i = s; i < e; i++) ch[i] = -ch[i];
  });

/** Întoarce bucata [a, b) de la coadă la cap. */
export function reverse(buf, a, b) {
  const [s, e] = range(buf, a, b);
  const out = makeBuffer(buf.sampleRate, buf.channels.map((ch) => ch.slice()));
  for (const ch of out.channels) ch.subarray(s, e).reverse();
  return out;
}

/** Schimbă stânga cu dreapta în [a, b). */
export function swapChannels(buf, a, b) {
  if (buf.channels.length < 2) return buf;
  const [s, e] = range(buf, a, b);
  const L = buf.channels[0].slice();
  const R = buf.channels[1].slice();
  L.set(buf.channels[1].subarray(s, e), s);
  R.set(buf.channels[0].subarray(s, e), s);
  return makeBuffer(buf.sampleRate, [L, R, ...buf.channels.slice(2).map((c) => c.slice())]);
}

/** Tot fișierul în mono (media canalelor) sau în stereo (același sunet în ambele părți). */
export const toMono = (buf) => matchChannels(buf, 1);
export const toStereo = (buf) => matchChannels(buf, 2);

/** Inserează `frames` cadre de liniște la poziția `at`. */
export function insertSilence(buf, at, frames) {
  const blank = makeBuffer(buf.sampleRate, buf.channels.map(() => new Float32Array(Math.max(0, Math.round(frames)))));
  return replace(buf, at, at, blank);
}

/** Generează un ton (sinus), de ex. „bip”-ul de cenzură. amp: 0..1 */
/**
 * Un ton (ca „Generate Tones” din Cool Edit Pro): forma undei ('sine' | 'triangle' | 'square' | 'saw') și, cu `freq2`,
 * glisarea frecvenței de la `freq` la `freq2` (pe scară logaritmică, cum o aude urechea). Capetele au 5 ms de fade.
 */
export function tone(sampleRate, nch, frames, freq = 1000, amp = 0.5, { shape = 'sine', freq2 = null } = {}) {
  const n = Math.max(0, Math.round(frames));
  const ch = new Float32Array(n);
  const ramp = Math.min(n / 2, Math.round(sampleRate * 0.005)); // 5 ms, ca să nu pocnească
  const f2 = freq2 && freq2 > 0 ? freq2 : freq;
  const k = n > 1 ? Math.log(f2 / freq) / (n - 1) : 0;
  let ph = 0; // faza, 0…1 (fără salturi când se schimbă frecvența)
  for (let i = 0; i < n; i++) {
    let g = amp;
    if (i < ramp) g *= i / ramp;
    else if (i > n - ramp) g *= (n - i) / ramp;
    let v;
    if (shape === 'square') v = ph < 0.5 ? 1 : -1;
    else if (shape === 'triangle') v = ph < 0.25 ? 4 * ph : ph < 0.75 ? 2 - 4 * ph : 4 * ph - 4;
    else if (shape === 'saw') v = 2 * ph - 1;
    else v = Math.sin(2 * Math.PI * ph);
    ch[i] = g * v;
    const f = f2 === freq ? freq : freq * Math.exp(k * i);
    ph += f / sampleRate;
    ph -= Math.floor(ph);
  }
  return makeBuffer(sampleRate, Array.from({ length: nch }, (_, i) => (i === 0 ? ch : ch.slice())));
}

/**
 * Mix Paste (ca în Cool Edit): pune `clip` la poziția `at`.
 *  mode: 'insert' (inserează, restul se mută mai încolo), 'overlap' (se mixează peste ce e acolo),
 *        'replace' (scrie peste ce e acolo).
 *  gain: volumul bucății lipite (1 = 100%); xfade: cadre de trecere lină la capete; repeat: de câte ori.
 * Întoarce { buffer, a, b }: bufferul nou și unde a ajuns bucata lipită.
 */
export function mixPaste(buf, at, clip, { mode = 'overlap', gain = 1, xfade = 0, repeat = 1 } = {}) {
  const nch = buf.channels.length;
  const one = matchChannels(clip, nch);
  const times = Math.max(1, Math.round(repeat));
  const len = one.length * times;
  const s = clamp(Math.round(at), 0, buf.length);
  if (!len) return { buffer: buf, a: s, b: s };
  const xf = clamp(Math.round(xfade), 0, Math.floor(len / 2));
  // bucata de lipit: repetată și cu volumul ales
  const piece = one.channels.map((ch) => {
    const out = new Float32Array(len);
    for (let r = 0; r < times; r++) out.set(ch, r * one.length);
    if (gain !== 1) for (let i = 0; i < len; i++) out[i] *= gain;
    return out;
  });
  // w(i) = cât din bucata lipită se aude la începutul/sfârșitul ei (trecerea lină)
  const w = (i) => (xf > 0 && i < xf ? i / xf : xf > 0 && i >= len - xf ? (len - 1 - i) / xf : 1);
  if (mode === 'insert') {
    if (xf > 0) for (const ch of piece) for (let i = 0; i < len; i++) ch[i] *= w(i);
    return { buffer: replace(buf, s, s, makeBuffer(buf.sampleRate, piece)), a: s, b: s + len };
  }
  const total = Math.max(buf.length, s + len);
  const out = makeBuffer(
    buf.sampleRate,
    buf.channels.map((ch) => {
      const o = new Float32Array(total);
      o.set(ch, 0);
      return o;
    }),
  );
  out.channels.forEach((o, c) => {
    const p = piece[c];
    for (let i = 0; i < len; i++) {
      const k = s + i;
      const wi = w(i);
      if (mode === 'replace') o[k] = o[k] * (1 - wi) + p[i] * wi;
      else o[k] += p[i] * wi;
    }
  });
  return { buffer: out, a: s, b: s + len };
}


// ---------------------------------------------------------------- generatoare

/** Rampă scurtă la capete (5 ms), ca sunetul generat să nu pocnească. */
function edgeRamp(ch, sr) {
  const n = ch.length;
  const r = Math.min(Math.floor(n / 2), Math.round(sr * 0.005));
  for (let i = 0; i < r; i++) {
    const g = i / r;
    ch[i] *= g;
    ch[n - 1 - i] *= g;
  }
}

/**
 * Zgomot: 'white' (alb, la fel pe toate frecvențele, ca fâșâitul unui radio între posturi),
 * 'pink' (roz, egal pe fiecare octavă: sună mai natural), 'brown' (maro, mai mult bas, ca un vuiet).
 * Fiecare canal are zgomotul lui. amp = vârful (0..1).
 */
export function noise(sampleRate, nch, frames, kind = 'pink', amp = 0.5, rnd = Math.random) {
  const n = Math.max(0, Math.round(frames));
  const chans = [];
  for (let c = 0; c < nch; c++) {
    const x = new Float32Array(n);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
    for (let i = 0; i < n; i++) {
      const w = rnd() * 2 - 1;
      if (kind === 'white') x[i] = w;
      else if (kind === 'brown') {
        br = 0.998 * br + 0.05 * w; // „mers la întâmplare” cu o mică scurgere (să nu derive)
        x[i] = br;
      } else {
        // zgomot roz, metoda lui Paul Kellet
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        x[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
        b6 = w * 0.115926;
      }
    }
    let pk = 0;
    for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(x[i]));
    if (pk > 0) for (let i = 0; i < n; i++) x[i] *= amp / pk;
    edgeRamp(x, sampleRate);
    chans.push(x);
  }
  return makeBuffer(sampleRate, chans);
}

/** Frecvențele tonurilor de telefon (DTMF): fiecare tastă = un ton jos + un ton înalt. */
export const DTMF = {
  1: [697, 1209], 2: [697, 1336], 3: [697, 1477], A: [697, 1633],
  4: [770, 1209], 5: [770, 1336], 6: [770, 1477], B: [770, 1633],
  7: [852, 1209], 8: [852, 1336], 9: [852, 1477], C: [852, 1633],
  '*': [941, 1209], 0: [941, 1336], '#': [941, 1477], D: [941, 1633],
};

/** Tonurile DTMF pentru un șir de taste (ex. „0721 123”); spațiul = o pauză în plus. */
export function dtmf(sampleRate, nch, digits, toneMs = 120, gapMs = 80, amp = 0.5) {
  const tone = Math.round((toneMs / 1000) * sampleRate);
  const gap = Math.round((gapMs / 1000) * sampleRate);
  const keys = String(digits).toUpperCase().split('').filter((k) => DTMF[k] || k === ' ');
  const n = keys.reduce((s, k) => s + (k === ' ' ? gap : tone + gap), 0);
  const x = new Float32Array(Math.max(0, n - (keys.length && keys[keys.length - 1] !== ' ' ? gap : 0)));
  let o = 0;
  for (const k of keys) {
    if (k === ' ') {
      o += gap;
      continue;
    }
    const [f1, f2] = DTMF[k];
    const seg = new Float32Array(tone);
    for (let i = 0; i < tone; i++) seg[i] = (amp / 2) * (Math.sin((2 * Math.PI * f1 * i) / sampleRate) + Math.sin((2 * Math.PI * f2 * i) / sampleRate));
    edgeRamp(seg, sampleRate);
    x.set(seg.subarray(0, Math.min(tone, x.length - o)), o);
    o += tone + gap;
  }
  return makeBuffer(sampleRate, Array.from({ length: nch }, (_, i) => (i === 0 ? x : x.slice())));
}
