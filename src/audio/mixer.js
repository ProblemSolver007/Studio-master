// Mixerul folosit la export. Calculează exact ce se aude la redare:
// câștigul clipului, fade-urile (cu curbe), volumul și panoramarea pistei, volumul general.
// E scris fără Web Audio, ca să poată fi testat și în Node.

import { dbToGain, panWeights } from './util.js';
import { audibleTracks, clipSegments, isBus, trackOutBus, trackSends, busAudible, midiOutClip } from '../state/project.js';
import { hasEnvelope, envBlock } from './automation.js';
import { fadeGain } from './curves.js';
import { duckCurveFor } from './ducking.js';
import { hasEq, eqStages, eqState, processEq } from './trackeq.js';
import { hasClipVol, hasClipPan, effectiveEnv, clipEnvBlock } from './clipenv.js';
import { _t } from '../i18n.js';

// pregătirea efectelor pe piste (trackfx.js o înregistrează; aici nu importăm efectele, ca mixerul să rămână mic)
let prepareHook = null;
export const setPrepareHook = (fn) => (prepareHook = fn);

let egBuf = new Float32Array(0);
let dkBuf = new Float32Array(0);
let tL = new Float32Array(0); // pista înainte de panoramare
let tR = new Float32Array(0);
let cvBuf = new Float32Array(0); // linia de volum a clipului (1.16)
let cpBuf = new Float32Array(0); // linia de panoramare a clipului (1.16)

/**
 * Mixează `frames` cadre începând cu `startFrame` în out[0] (stânga) și out[1] (dreapta).
 * Rata de eșantionare a tuturor surselor trebuie să fie project.sampleRate.
 * `session` (opțional): o hartă în care egalizatoarele pistelor își păstrează starea de la un bloc la
 * următorul (la export); fără ea, fiecare apel pornește de la zero, ca redarea pornită din acel punct.
 * `busInput` (1.21, intern): în loc de mix, scrie în `out` ce intră în bus-ul cu acest id (pentru efectele bus-ului).
 */
export function mixBlock(project, startFrame, frames, out, masterDb = 0, session = null, busInput = null) {
  const L = out[0];
  const R = out[1];
  L.fill(0, 0, frames);
  R.fill(0, 0, frames);
  const sr = project.sampleRate;
  const master = dbToGain(masterDb);

  // bus-urile (1.21): câte un loc în care se adună pistele trimise acolo
  const buses = new Map();
  let bi = 0;
  for (const b of project.tracks) {
    if (!isBus(b)) continue;
    if (busPool.length <= bi) busPool.push([new Float32Array(0), new Float32Array(0)]);
    if (busPool[bi][0].length < frames) busPool[bi] = [new Float32Array(frames), new Float32Array(frames)];
    const acc = busPool[bi++];
    acc[0].fill(0, 0, frames);
    acc[1].fill(0, 0, frames);
    buses.set(b.id, acc);
  }

  for (const track of audibleTracks(project)) {
    const tv = dbToGain(track.volumeDb);
    const outBus = buses.size ? trackOutBus(project, track) : null;
    const sends = buses.size ? trackSends(project, track) : [];
    if (tv === 0 && !sends.some((s) => s.pre)) continue;
    const pw = panWeights(track.pan);
    // automatizarea volumului pistei și ducking-ul automat, calculate o dată pentru tot blocul
    let eg = null;
    if (hasEnvelope(track)) {
      if (egBuf.length < frames) egBuf = new Float32Array(frames);
      eg = envBlock(track.envelope, startFrame, frames, sr, egBuf);
    }
    const duck = duckCurveFor(project, track);
    if (duck && duck.length) {
      if (dkBuf.length < frames) dkBuf = new Float32Array(frames);
      const dk = envBlock(duck, startFrame, frames, sr, dkBuf);
      if (eg) for (let i = 0; i < frames; i++) eg[i] *= dk[i];
      else eg = dk;
    }

    // clipurile se adună întâi pe pistă (stereo, înainte de panoramarea pistei); cu efecte pe pistă (1.20) se ia sunetul
    // pistei deja trecut prin ele (`trackfx.js`); apoi egalizatorul și panoramarea — exact ordinea de la redare
    // (clip: câștiguri → panoramarea clipului; pistă: efecte → [trimiteri „pre”] → volum → egalizator → panoramare)
    const eq = hasEq(track) ? eqStages(track.eq, sr) : null;
    if (tL.length < frames) {
      tL = new Float32Array(frames);
      tR = new Float32Array(frames);
    }
    const fxc = fxCacheFor(project, track);
    // trimiterile „pre” (înainte de volum, 1.21): sunetul pistei după efecte, fără volum / linii / EQ / panoramare
    const pre = sends.filter((s) => s.pre);
    if (pre.length) {
      tL.fill(0, 0, frames);
      tR.fill(0, 0, frames);
      if (fxc) copyCache(fxc, startFrame, frames, tL, tR, 1, null);
      else addTrackClips(project, track, startFrame, frames, tL, tR, 1, null);
      for (const s of pre) {
        const acc = buses.get(s.bus);
        const g = s.level / 100;
        for (let o = 0; o < frames; o++) {
          acc[0][o] += tL[o] * g;
          acc[1][o] += tR[o] * g;
        }
      }
      if (tv === 0) continue;
    }
    tL.fill(0, 0, frames);
    tR.fill(0, 0, frames);
    if (fxc) copyCache(fxc, startFrame, frames, tL, tR, tv, eg);
    else addTrackClips(project, track, startFrame, frames, tL, tR, tv, eg);

    if (eq) runEq(session, track.id, eq, startFrame, tL, tR, frames);
    // panoramarea pistei, în Master sau în bus-ul ales; trimiterile „post” iau același sunet (după panoramare)
    const post = sends.filter((s) => !s.pre);
    const dest = outBus ? buses.get(outBus.id) : [L, R];
    if (post.length) {
      if (pL.length < frames) {
        pL = new Float32Array(frames);
        pR = new Float32Array(frames);
      }
      panInto(tL, tR, pw, frames, pL, pR, true);
      addInto(pL, pR, 1, frames, dest[0], dest[1]);
      for (const s of post) {
        const acc = buses.get(s.bus);
        addInto(pL, pR, s.level / 100, frames, acc[0], acc[1]);
      }
    } else panInto(tL, tR, pw, frames, dest[0], dest[1], false);
  }

  if (busInput) {
    const acc = buses.get(busInput);
    if (acc) {
      L.set(acc[0].subarray(0, frames));
      R.set(acc[1].subarray(0, frames));
    }
    return;
  }

  // bus-urile: (efectele lor, pregătite) → volum → egalizator → panoramare → Master
  for (const bus of project.tracks) {
    if (!isBus(bus) || !busAudible(bus)) continue;
    const bv = dbToGain(bus.volumeDb);
    if (bv === 0) continue;
    if (tL.length < frames) {
      tL = new Float32Array(frames);
      tR = new Float32Array(frames);
    }
    tL.fill(0, 0, frames);
    tR.fill(0, 0, frames);
    const fxc = fxCacheFor(project, bus);
    if (fxc) copyCache(fxc, startFrame, frames, tL, tR, bv, null);
    else {
      const acc = buses.get(bus.id);
      addInto(acc[0], acc[1], bv, frames, tL, tR);
    }
    if (hasEq(bus)) runEq(session, bus.id, eqStages(bus.eq, sr), startFrame, tL, tR, frames);
    panInto(tL, tR, panWeights(bus.pan), frames, L, R, false);
  }

  if (master !== 1) {
    for (let o = 0; o < frames; o++) {
      L[o] *= master;
      R[o] *= master;
    }
  }
}

const busPool = [];
let pL = new Float32Array(0); // pista după panoramare (când are trimiteri „post”)
let pR = new Float32Array(0);

/** Sunetul pregătit (cu efecte) × câștig × automatizare, adunat în OL / OR. */
function copyCache(fxc, startFrame, frames, OL, OR, gain, eg) {
  for (let o = 0; o < frames; o++) {
    const f = startFrame + o;
    if (f >= fxc.length) break;
    const g = eg ? gain * eg[o] : gain;
    OL[o] += fxc.L[f] * g;
    OR[o] += fxc.R[f] * g;
  }
}

function addInto(aL, aR, g, frames, OL, OR) {
  for (let o = 0; o < frames; o++) {
    OL[o] += aL[o] * g;
    OR[o] += aR[o] * g;
  }
}

/** Panoramarea stereo (aceleași formule ca StereoPannerNode); `set` = scrie, altfel adună. */
function panInto(tL, tR, pw, frames, OL, OR, set) {
  for (let o = 0; o < frames; o++) {
    const l = tL[o];
    const r = tR[o];
    let a;
    let b;
    if (pw.p <= 0) {
      a = l + r * pw.cosL;
      b = r * pw.sinR;
    } else {
      a = l * pw.cosL;
      b = r + l * pw.sinR;
    }
    if (set) {
      OL[o] = a;
      OR[o] = b;
    } else {
      OL[o] += a;
      OR[o] += b;
    }
  }
}

/** Egalizatorul unei piste / al unui bus; starea filtrelor continuă doar dacă blocul urmează exact după cel de dinainte. */
function runEq(session, id, eq, startFrame, tL, tR, frames) {
  let st = session && session.get(id);
  const sig = JSON.stringify(eq);
  if (!st || st.next !== startFrame || st.sig !== sig) st = { state: eqState(eq), next: startFrame, sig };
  processEq(eq, st.state, tL, tR, frames);
  st.next = startFrame + frames;
  if (session) session.set(id, st);
}

/**
 * Adună clipurile unei piste (fade-uri, câștig, liniile clipului, panoramarea clipului) în OL / OR, înainte de
 * panoramarea pistei. `gain` = volumul pistei (1 pentru sunetul „înainte de volum”, la efectele pe pistă), `eg` =
 * automatizarea / ducking-ul pe bloc (sau null).
 */
export function addTrackClips(project, track, startFrame, frames, OL, OR, gain = 1, eg = null) {
  const sr = project.sampleRate;
  const blockEnd = startFrame + frames;
  for (const clip of track.clips) {
    if (clip.muted) continue; // clipul fără sunet (1.18): la fel ca la redare
    const src = project.sources.get(clip.sourceId);
    if (!src || !src.buffer || midiOutClip(track, src)) continue; // MIDI spre un aparat (1.32): nu se aude în program
    const cs = Math.round(clip.start * sr);
    const len = Math.round(clip.duration * sr);
    const ce = cs + len;
    const s0 = Math.max(startFrame, cs);
    const s1 = Math.min(blockEnd, ce);
    if (s1 <= s0) continue;

    const chs = src.buffer.channels;
    const srcLen = src.buffer.length;
    const cg = dbToGain(clip.gainDb) * gain;
    const fi = clip.fadeIn * sr;
    const fo = clip.fadeOut * sr;
    const foStart = len - fo;
    const ci = clip.fadeInCurve || 'lin';
    const co = clip.fadeOutCurve || 'lin';
    const mono = chs.length === 1;
    const a = chs[0];
    const b = mono ? null : chs[1];
    // bucățile continue de sunet: una la un clip obișnuit, câte una pentru fiecare repetare la unul în buclă (1.19)
    for (const seg of clipSegments(clip)) {
      const ga = cs + Math.round(seg.t0 * sr);
      const gb = Math.min(ce, cs + Math.round(seg.t1 * sr));
      const g0 = Math.max(s0, ga);
      const g1 = Math.min(s1, gb);
      if (g1 <= g0) continue;
      const off = Math.round(seg.src0 * sr); // cadrul din fișier la începutul bucății
      // liniile desenate pe clip (1.16), în timpul sursei
      const srcStart = (off + (g0 - ga)) / sr;
      let cv = null;
      let cp = null;
      if (hasClipVol(clip)) {
        if (cvBuf.length < g1 - g0) cvBuf = new Float32Array(g1 - g0);
        cv = clipEnvBlock(effectiveEnv(clip, 'vol'), 1, srcStart, g1 - g0, sr, cvBuf);
      }
      if (hasClipPan(clip)) {
        if (cpBuf.length < g1 - g0) cpBuf = new Float32Array(g1 - g0);
        cp = clipEnvBlock(effectiveEnv(clip, 'pan'), 0, srcStart, g1 - g0, sr, cpBuf);
      }

      for (let f = g0; f < g1; f++) {
        const local = f - cs;
        const idx = off + (f - ga);
        if (idx >= srcLen) break;
        const o = f - startFrame;
        let env = eg ? cg * eg[o] : cg;
        if (cv) env *= cv[f - g0];
        if (fi > 0 && local < fi) env *= ci === 'lin' ? local / fi : fadeGain(ci, local / fi);
        if (fo > 0 && local > foStart) env *= co === 'lin' ? (len - local) / fo : fadeGain(co, (len - local) / fo);
        // Mono = același semnal în stânga și în dreapta (apoi panoramare stereo, ca StereoPannerNode).
        let l = a[idx] * env;
        let r = mono ? l : b[idx] * env;
        if (cp) {
          // panoramarea clipului, cu aceleași formule ca StereoPannerNode (intrare stereo)
          const p = cp[f - g0];
          if (p <= 0) {
            const x = ((p + 1) * Math.PI) / 2;
            const l2 = l + r * Math.cos(x);
            r *= Math.sin(x);
            l = l2;
          } else {
            const x = (p * Math.PI) / 2;
            const r2 = r + l * Math.sin(x);
            l *= Math.cos(x);
            r = r2;
          }
        }
        OL[o] += l;
        OR[o] += r;
      }
    }
  }
}

/** Sunetul pistei trecut prin efectele ei (pregătit de `prepareTrackFx`), sau null dacă pista n-are efecte pornite. */
function fxCacheFor(project, track) {
  if (!project.fxCache || !Array.isArray(track.fx) || !track.fx.some((s) => s.on)) return null;
  const c = project.fxCache.get(track.id);
  return c && c.ready ? c : null;
}

/** Parcurge tot proiectul în blocuri; `onBlock(L, R, frames, startFrame)` primește fiecare bloc. */
export async function forEachMixBlock(project, totalFrames, blockSize, onBlock, opts = {}) {
  // efectele pe piste (1.20) se pregătesc întâi (doar ce s-a schimbat), ca exportul să sune exact ca redarea
  if (prepareHook) await prepareHook(opts.project || project, { signal: opts.signal });
  const L = new Float32Array(blockSize);
  const R = new Float32Array(blockSize);
  const first = opts.startFrame || 0; // pentru exportul unei selecții
  const session = new Map(); // egalizatoarele pistelor continuă de la un bloc la altul
  for (let start = 0; start < totalFrames; start += blockSize) {
    if (opts.signal && opts.signal.aborted) throw new DOMException(_t('Anulat'), 'AbortError');
    const n = Math.min(blockSize, totalFrames - start);
    mixBlock(opts.project || project, first + start, n, [L, R], opts.masterDb || 0, session);
    await onBlock(L, R, n, start);
  }
}

/** Vârful (amplitudinea maximă) al întregului mix. */
export async function measureMixPeak(project, totalFrames, opts = {}) {
  let peak = 0;
  await forEachMixBlock(
    project,
    totalFrames,
    opts.blockSize || 65536,
    async (L, R, n, start) => {
      for (let i = 0; i < n; i++) {
        const a = Math.abs(L[i]);
        const b = Math.abs(R[i]);
        if (a > peak) peak = a;
        if (b > peak) peak = b;
      }
      if (opts.onProgress) await opts.onProgress((start + n) / totalFrames);
    },
    opts,
  );
  return peak;
}
