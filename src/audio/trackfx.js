// Efectele pe pistă (1.20, ca „efectele în timp real” din Multitrack-ul Cool Edit Pro): fiecare pistă are un lanț de
// efecte (track.fx = [{id, type, params, on}]) și un amestec (track.fxMix, 0…100% „wet”). Fișierele nu se schimbă.
//
// Cum se aude la fel la redare și la export: sunetul pistei „înainte de volum” (clipurile cu fade-urile, câștigul și
// liniile lor) se trece o dată prin lanț și se ține minte (project.fxCache), cu o „semnătură” a tot ce contează; la o
// schimbare se refac doar pistele atinse. Mixerul de export și redarea citesc același sunet pregătit, apoi aplică
// volumul pistei, automatizarea / ducking-ul, egalizatorul și panoramarea, ca la orice pistă.

import { EFFECTS, EFFECT_BY_ID, defaultParams } from './fx/index.js';
import { addTrackClips, mixBlock, setPrepareHook } from './mixer.js';
import { isBus } from '../state/project.js';
import { makeTicker, subTick } from './fx/common.js';

/** Coada lăsată după ultimul clip, ca reverb-ul sau ecoul să se stingă (secunde). */
export const FX_TAIL = 4;

/** Efectele care se pot pune pe o pistă: cele care nu schimbă durata și nu cer profil / impuls / desen pe bucată. */
export const TRACK_FX = EFFECTS.filter((f) => !f.changesLength && !f.needsProfile && !f.needsImpulse && f.id !== 'envelope' && f.id !== 'deleteSilence');
export const isTrackFx = (type) => TRACK_FX.some((f) => f.id === type);

/** Pista are măcar un efect pornit. */
export const hasTrackFx = (track) => Array.isArray(track.fx) && track.fx.some((s) => s.on && isTrackFx(s.type));

const clipSig = (c) => [c.sourceId, c.start, c.offset, c.duration, c.gainDb, c.fadeIn, c.fadeOut, c.fadeInCurve, c.fadeOutCurve, c.volEnv, c.panEnv, c.envSpline, c.muted, c.loop, c.loopLen, c.loopPhase];

/** Tot ce schimbă sunetul pregătit al pistei (fără volum, pan, egalizator: acelea se aplică după). */
export function fxSignature(project, track) {
  return JSON.stringify([project.sampleRate, track.clips.map(clipSig), (track.fx || []).filter((s) => s.on).map((s) => [s.type, s.params]), track.fxMix == null ? 100 : track.fxMix]);
}

/** Cât durează pista (secunde): până la capătul ultimului clip, plus coada. */
export function trackFxLength(track) {
  let end = 0;
  for (const c of track.clips) if (!c.muted) end = Math.max(end, c.start + c.duration);
  return end > 0 ? end + FX_TAIL : 0;
}

/** Trece `chs` (stereo) prin lanțul pistei; `override` = {index, params} (pentru ascultarea din fereastra unui efect). */
export async function runChain(track, chs, sr, tick = makeTicker(), override = null) {
  const n = chs[0].length;
  let cur = chs;
  const list = (track.fx || []).map((s, i) => ({ s, i })).filter(({ s, i }) => (s.on || (override && override.index === i)) && EFFECT_BY_ID[s.type] && isTrackFx(s.type));
  for (let j = 0; j < list.length; j++) {
    const { s, i } = list[j];
    const fx = EFFECT_BY_ID[s.type];
    const params = { ...defaultParams(fx), ...(override && override.index === i ? override.params : s.params), span: { offset: 0, total: n } };
    let out = await fx.process(cur, sr, params, subTick(tick, j / list.length, (j + 1) / list.length));
    if (out.length === 1) out = [out[0], out[0].slice()];
    // aceeași lungime ca intrarea (un efect nu are voie să mute timpul pe pistă)
    cur = out.slice(0, 2).map((c) => {
      if (c.length === n) return c;
      const x = new Float32Array(n);
      x.set(c.subarray(0, Math.min(n, c.length)));
      return x;
    });
  }
  return cur;
}

/** Amestecul „dry / wet” (0…100 = cât din sunetul cu efecte). */
export function mixWet(dry, wet, mix) {
  const m = Math.max(0, Math.min(100, mix == null ? 100 : mix)) / 100;
  if (m >= 1) return wet;
  return wet.map((w, ch) => {
    const d = dry[ch];
    const o = new Float32Array(w.length);
    for (let i = 0; i < w.length; i++) o[i] = d[i] * (1 - m) + w[i] * m;
    return o;
  });
}

/** Sunetul pistei „înainte de volum” între cadrele [from, from + n). */
export function renderTrackDry(project, track, from, n) {
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const BLOCK = 65536;
  for (let a = 0; a < n; a += BLOCK) {
    const k = Math.min(BLOCK, n - a);
    addTrackClips(project, track, from + a, k, L.subarray(a, a + k), R.subarray(a, a + k), 1, null);
  }
  return [L, R];
}

/**
 * Tot ce schimbă ce intră într-un bus (1.21): toate pistele obișnuite (clipuri, efecte, volum, panoramare, M / S,
 * linii, ducking, EQ, ieșire, trimiteri), plus efectele bus-ului. Volumul, panoramarea și EQ-ul bus-ului se aplică după.
 */
export function busFxSignature(project, bus) {
  const tr = project.tracks
    .filter((t) => !isBus(t))
    .map((t) => [t.id, t.clips.map(clipSig), (t.fx || []).filter((s) => s.on).map((s) => [s.type, s.params]), t.fxMix, t.volumeDb, t.pan, !!t.mute, !!t.solo, t.envelope || null, t.eq || null, t.duck || null, t.out || null, t.sends || null]);
  return JSON.stringify([project.sampleRate, project.tracks.filter(isBus).map((b) => b.id), tr, (bus.fx || []).filter((s) => s.on).map((s) => [s.type, s.params]), bus.fxMix == null ? 100 : bus.fxMix]);
}

/** Cât durează ce intră în bus-uri (secunde): ultima pistă, cu coada efectelor ei, plus coada bus-ului. */
export function busFxLength(project) {
  let end = 0;
  for (const t of project.tracks) if (!isBus(t)) end = Math.max(end, trackFxLength(t));
  return end > 0 ? end + FX_TAIL : 0;
}

/** Ce intră într-un bus între cadrele [from, from + n) (pistele trebuie să aibă sunetul pregătit). */
export function renderBusDry(project, bus, from, n) {
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const session = new Map();
  const BLOCK = 65536;
  for (let a = 0; a < n; a += BLOCK) {
    const m = Math.min(BLOCK, n - a);
    mixBlock(project, from + a, m, [L.subarray(a, a + m), R.subarray(a, a + m)], 0, session, bus.id);
  }
  return [L, R];
}

const sigOf = (project, t) => (isBus(t) ? busFxSignature(project, t) : fxSignature(project, t));

/**
 * Pregătește sunetul tuturor pistelor cu efecte (doar ce s-a schimbat), apoi al bus-urilor cu efecte (ce intră în ele,
 * trecut prin lanțul lor). `onProgress(f, numePistă)`, `signal`. Întoarce câte piste / bus-uri a refăcut.
 */
export async function prepareTrackFx(project, { onProgress = null, signal = null } = {}) {
  if (!project.fxCache) Object.defineProperty(project, 'fxCache', { value: new Map(), enumerable: false, writable: true });
  const cache = project.fxCache;
  const live = new Set();
  const work = [];
  // întâi pistele, apoi bus-urile (ce intră într-un bus se calculează cu sunetul pregătit al pistelor)
  for (const pass of [false, true]) {
    for (const t of project.tracks) {
      if (isBus(t) !== pass || !hasTrackFx(t)) continue;
      live.add(t.id);
      const c = cache.get(t.id);
      if (!c || c.sig !== sigOf(project, t)) work.push(t);
    }
  }
  for (const id of [...cache.keys()]) if (!live.has(id)) cache.delete(id);
  const sr = project.sampleRate;
  let k = 0;
  for (const t of work) {
    const sig = sigOf(project, t);
    const tick = makeTicker((f) => onProgress && onProgress((k + f) / work.length, t.name), signal);
    let n;
    let dry;
    if (isBus(t)) {
      n = Math.round(busFxLength(project) * sr);
      dry = renderBusDry(project, t, 0, n);
    } else {
      n = Math.round(trackFxLength(t) * sr);
      dry = renderTrackDry(project, t, 0, n);
    }
    const wet = n ? await runChain(t, dry, sr, tick) : dry;
    const [L, R] = mixWet(dry, wet, t.fxMix);
    cache.set(t.id, { sig, L, R, length: n, sampleRate: sr, ready: true });
    k++;
  }
  if (onProgress && work.length) onProgress(1, '');
  return work.length;
}

/** Sunetul pregătit al unei piste sau al unui bus (pentru redare), sau null. */
export function trackFxCache(project, track) {
  if (!hasTrackFx(track) || !project.fxCache) return null;
  const c = project.fxCache.get(track.id);
  return c && c.ready && c.sig === sigOf(project, track) ? c : null;
}

/** Pista ajunge (prin ieșire sau trimitere) într-un bus cu efecte: volumul / panoramarea ei cer pregătire din nou. */
export function feedsFxBus(project, track) {
  if (isBus(track)) return false;
  const ids = new Set(project.tracks.filter((b) => isBus(b) && hasTrackFx(b)).map((b) => b.id));
  if (!ids.size) return false;
  return ids.has(track.out) || (track.sends || []).some((s) => ids.has(s.bus));
}

setPrepareHook((project, opts) => prepareTrackFx(project, opts));
