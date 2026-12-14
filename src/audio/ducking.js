// Ducking automat: o pistă (de obicei muzica) coboară singură cât timp se aude altă pistă (vocea),
// ca la un emițător radio sau în Adobe Audition („Auto-Ducking”).
//
// Cum funcționează:
//   1. Se măsoară nivelul pistei-cheie (vocea) pe ferestre de 10 ms (RMS, în dBFS).
//   2. Ferestrele peste prag devin „vorbire”. Pauzele mai scurte decât „ține jos” nu ridică muzica,
//      iar sunetele izolate foarte scurte (un clic) sunt ignorate.
//   3. Din intervale rezultă o curbă de câștig cu puncte, la fel ca automatizarea volumului:
//      muzica începe să coboare cu `attack` înainte de voce (programul vede înainte, e o editare,
//      nu un compresor în timp real), stă jos cât vorbește vocea, apoi revine în `release`.
//   4. Curba se aplică la redare (un nod de câștig în plus) și la export (mixerul), cu aceleași
//      puncte, deci se aude identic.
// Curba depinde doar de sunetul de pe pista-cheie (clipuri, câștigul lor, fade-uri), nu de Mute/Solo,
// ca să poți asculta muzica singură (Solo) exact cum va suna în mix.

import { dbToGain } from './util.js';
import { fadeGain } from './curves.js';

export const DUCK_WIN = 0.01; // secunde (10 ms)
const MIN_BURST = 0.05; // sub 50 ms de sunet izolat = clic, nu voce

export const DUCK_DEFAULTS = Object.freeze({
  on: true,
  key: null, // id-ul pistei care comandă (vocea)
  depthDb: -12, // cât coboară
  thresholdDb: -40, // peste prag = se vorbește
  attackMs: 300, // cât durează coborârea
  releaseMs: 800, // cât durează revenirea
  holdMs: 500, // pauzele mai scurte nu ridică muzica
});

export const DUCK_LIMITS = Object.freeze({
  depthDb: [-40, -1],
  thresholdDb: [-70, -6],
  attackMs: [10, 3000],
  releaseMs: [10, 6000],
  holdMs: [0, 5000],
});

/** Setările complete și în limite (din ce e salvat în proiect). */
export function duckSettings(d) {
  const out = { ...DUCK_DEFAULTS, ...(d || {}) };
  for (const [k, [lo, hi]] of Object.entries(DUCK_LIMITS)) {
    const v = Number(out[k]);
    out[k] = Math.min(hi, Math.max(lo, isFinite(v) ? v : DUCK_DEFAULTS[k]));
  }
  out.on = !!out.on;
  return out;
}

export const duckKeyTrack = (project, track) => {
  const d = track.duck;
  if (!d || !d.on || !d.key || d.key === track.id) return null;
  return project.tracks.find((t) => t.id === d.key) || null;
};

export const hasDuck = (project, track) => !!duckKeyTrack(project, track);

/**
 * Nivelul pistei-cheie pe ferestre de 10 ms, în dBFS (−Infinity = liniște).
 * Ține cont de câștigul clipurilor și de fade-uri (exact ce se aude de pe pista aceea, fără volumul pistei).
 */
export function keyLevels(project, keyTrack) {
  const sr = project.sampleRate;
  const winF = Math.max(1, Math.round(sr * DUCK_WIN));
  let endF = 0;
  for (const c of keyTrack.clips) endF = Math.max(endF, Math.round((c.start + c.duration) * sr));
  const n = Math.ceil(endF / winF);
  const sums = new Float64Array(n);
  for (const clip of keyTrack.clips) {
    const src = project.sources.get(clip.sourceId);
    if (!src || !src.buffer) continue;
    const chs = src.buffer.channels;
    const nch = chs.length;
    const srcLen = src.buffer.length;
    const cs = Math.round(clip.start * sr);
    const len = Math.round(clip.duration * sr);
    const off = Math.round(clip.offset * sr);
    const cg = dbToGain(clip.gainDb);
    const fi = clip.fadeIn * sr;
    const fo = clip.fadeOut * sr;
    const foStart = len - fo;
    const ci = clip.fadeInCurve || 'lin';
    const co = clip.fadeOutCurve || 'lin';
    const a = chs[0];
    const b = nch > 1 ? chs[1] : null;
    const stop = Math.min(len, srcLen - off);
    for (let local = 0; local < stop; local++) {
      const idx = off + local;
      let g = cg;
      if (fi > 0 && local < fi) g *= ci === 'lin' ? local / fi : fadeGain(ci, local / fi);
      if (fo > 0 && local > foStart) g *= co === 'lin' ? (len - local) / fo : fadeGain(co, (len - local) / fo);
      const p = b ? (a[idx] * a[idx] + b[idx] * b[idx]) * 0.5 : a[idx] * a[idx];
      sums[((cs + local) / winF) | 0] += p * g * g;
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = sums[i] > 0 ? 10 * Math.log10(sums[i] / winF) : -Infinity;
  return out;
}

/**
 * Intervalele [început, sfârșit] (secunde) în care pista-cheie „vorbește”, cu pauzele scurte unite.
 * Două intervale se unesc și când pauza dintre ele e prea scurtă ca muzica să apuce să coboare și să revină.
 */
export function activeIntervals(levels, opts) {
  const o = duckSettings(opts);
  const hold = o.holdMs / 1000;
  const ramps = (o.attackMs + o.releaseMs) / 1000; // coborâre + revenire
  // 1. ferestre peste prag → intervale brute
  const raw = [];
  let start = -1;
  for (let i = 0; i <= levels.length; i++) {
    const on = i < levels.length && levels[i] > o.thresholdDb;
    if (on && start < 0) start = i;
    else if (!on && start >= 0) {
      raw.push([start * DUCK_WIN, i * DUCK_WIN]);
      start = -1;
    }
  }
  // 2. pauzele mai scurte decât „ține jos” se umplu; grupurile foarte scurte (clicuri) dispar
  const groups = [];
  for (const r of raw) {
    const g = groups[groups.length - 1];
    if (g && r[0] - g.e <= hold) {
      g.e = r[1];
      g.sound += r[1] - r[0];
    } else groups.push({ s: r[0], e: r[1], sound: r[1] - r[0] });
  }
  const kept = groups.filter((g) => g.sound >= MIN_BURST);
  // 3. după ultima silabă muzica mai stă jos „hold”; pauzele prea scurte pentru coborâre + revenire se unesc
  const out = [];
  for (const g of kept) {
    const last = out[out.length - 1];
    const e = g.e + hold;
    // dacă muzica n-ar apuca să revină complet înainte să coboare iar, rămâne jos
    if (last && g.s - last[1] < ramps) last[1] = e;
    else out.push([g.s, e]);
  }
  return out;
}

/** Curba de câștig (puncte {t, g}, ca la automatizare) pentru intervalele date. */
export function duckCurve(intervals, opts) {
  const o = duckSettings(opts);
  const g = dbToGain(o.depthDb);
  const A = o.attackMs / 1000;
  const R = o.releaseMs / 1000;
  const pts = [];
  for (const [s, e] of intervals) {
    pts.push({ t: s - A, g: 1 }, { t: s, g }, { t: e, g }, { t: e + R, g: 1 });
  }
  return pts;
}

// Curba se calculează o dată și se păstrează până se schimbă ceva pe pista-cheie sau în setări.
const cache = new Map();

function signature(project, track, key) {
  const clips = key.clips.map((c) => {
    const src = project.sources.get(c.sourceId);
    return [c.sourceId, src && src.buffer ? src.buffer.length : 0, c.start, c.duration, c.offset, c.gainDb, c.fadeIn, c.fadeOut, c.fadeInCurve || '', c.fadeOutCurve || ''];
  });
  return JSON.stringify([project.sampleRate, key.id, clips, duckSettings(track.duck)]);
}

/** Curba de ducking a pistei (sau null dacă pista nu are ducking activ). */
export function duckCurveFor(project, track) {
  const key = duckKeyTrack(project, track);
  if (!key) return null;
  const sig = signature(project, track, key);
  const hit = cache.get(track.id);
  if (hit && hit.sig === sig) return hit.curve;
  const levels = keyLevels(project, key);
  const intervals = activeIntervals(levels, track.duck);
  const curve = duckCurve(intervals, track.duck);
  cache.set(track.id, { sig, curve, intervals });
  return curve;
}

/** Ce s-a găsit: câte fragmente de voce și cât din timp stă muzica jos (pentru fereastra de setări). */
export function duckSummary(levels, opts) {
  const iv = activeIntervals(levels, opts);
  const down = iv.reduce((s, [a, b]) => s + (b - a), 0);
  return { parts: iv.length, downSeconds: down, totalSeconds: levels.length * DUCK_WIN };
}

/**
 * Combină automatizarea pistei cu curba de ducking într-o singură listă de puncte
 * (pentru „Transformă în puncte de automatizare”, ca să poată fi ajustate de mână).
 */
export function mergeIntoEnvelope(env, curve, gainAt, max = 2) {
  const times = new Set();
  for (const p of env || []) times.add(p.t);
  for (const p of curve) if (p.t >= 0) times.add(p.t);
  if (curve.length && curve[0].t < 0) times.add(0);
  const sorted = [...times].sort((a, b) => a - b);
  const base = env && env.length ? env : null;
  return sorted.map((t) => ({ t, g: Math.min(max, Math.max(0, (base ? gainAt(base, t) : 1) * gainAt(curve, t))) }));
}
