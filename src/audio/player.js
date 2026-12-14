// Redarea: multitrack (toate pistele împreună) și editorul (un singur fișier).

import { getAudioContext, resumeAudio, toAudioBuffer, getOutputBus, notifyPlay } from './engine.js';
import { dbToGain } from './util.js';
import { projectDuration, loopLenOf, clipSegments, isBus, busAudible, trackOutBus, trackSends, midiOutClip } from '../state/project.js';
import { hasEnvelope, scheduleTrackEnvelope } from './automation.js';
import { hasClipVol, hasClipPan, effectiveEnv, scheduleClipEnv } from './clipenv.js';
import { curveValues } from './curves.js';
import { duckCurveFor } from './ducking.js';
import { hasEq, eqStages } from './trackeq.js';
import { Stretcher, SpeedPlayback, arrayReader } from './speedplay.js';
import { mixBlock } from './mixer.js';
import { prepareTrackFx, trackFxCache } from './trackfx.js';
import { Metronome } from './metronome.js';

const LEAD = 0.06; // secunde de pregătire înainte de pornire
export const PLAY_LEAD = LEAD;

export class MultitrackPlayer {
  constructor(getProject) {
    this.getProject = getProject;
    this.playing = false;
    this.from = 0;
    this.ctxStart = 0;
    this.nodes = [];
    this.trackNodes = new Map();
    this.master = null;
    this.masterDb = 0;
    this.endAt = 0;
    this.speed = 1; // viteza de redare (1,5× etc.); la înregistrare e mereu 1×
    this.sp = null;
  }

  get position() {
    if (!this.playing) return this.from;
    if (this.sp) return this.sp.ended ? this.endAt : this.sp.position() / this.getProject().sampleRate;
    const ctx = getAudioContext();
    return this.from + Math.max(0, ctx.currentTime - this.ctxStart);
  }

  /**
   * Redă de la `from`; dacă `to` e dat, se oprește acolo (redarea unei selecții). `countIn` (1.22) = câte secunde de
   * metronom se aud înainte (numărătoarea dinaintea înregistrării; `atTime` trebuie să le lase loc).
   */
  async play(from, to = null, atTime = null, { countIn = 0 } = {}) {
    const ctx = await resumeAudio();
    this.stopNodes();
    const project = this.getProject();
    await prepareTrackFx(project); // efectele pe piste (1.20): doar ce s-a schimbat de la ultima redare
    // atTime: momentul exact de start (folosit la înregistrare, ca să fie aliniată cu pistele)
    const t0 = atTime != null && atTime > ctx.currentTime ? atTime : ctx.currentTime + LEAD;
    this.ctxStart = t0;
    this.from = from;
    this.endAt = to != null ? Math.min(to, projectDuration(project)) : projectDuration(project);
    if (this.speed !== 1 && atTime == null) {
      // altă viteză: mixul se calculează din mers (ca la export) și se întinde în timp, cu tonul neschimbat.
      // Volumul, Mute și Solo schimbate în timpul redării se aud după cel mult o secundă.
      const sr = project.sampleRate;
      const f1 = Math.round(this.endAt * sr);
      const cache = new MixCache(this.getProject, () => this.masterDb, Math.round(from * sr), f1);
      this.sp = new SpeedPlayback({
        ctx,
        dest: getOutputBus(),
        sr,
        nch: 2,
        t0,
        make: () => new Stretcher({ nch: 2, sr, speed: this.speed, read: (a, n) => cache.read(a, n), from: Math.round(from * sr), to: f1 }),
      });
      notifyPlay();
      this.playing = true;
      this.startMetronome(from, t0, this.speed);
      if (this.onStart) this.onStart(from, t0, this.speed); // pistele MIDI spre un aparat (1.32)
      return;
    }
    const g = buildGraph(ctx, getOutputBus(), project, from, t0, this.masterDb, this.endAt);
    notifyPlay();
    this.master = g.master;
    this.nodes = g.nodes;
    this.trackNodes = g.trackNodes;
    this.playing = true;
    this.startMetronome(from, t0, 1, countIn);
    if (this.onStart) this.onStart(from, t0, 1); // pistele MIDI spre un aparat (1.32)
  }

  /**
   * Metronomul (1.22): `this.metronome()` (dat de Multitrack) întoarce {tempo, volume, sound, onBeat} sau null (oprit).
   * Clicurile merg direct la ieșire, deci nu intră în export.
   */
  startMetronome(from, t0, speed = 1, pre = 0) {
    const m = this.metronome && this.metronome();
    if (this.metro) this.metro.stop();
    if (!m) return;
    if (!this.metro) this.metro = new Metronome(getAudioContext(), getOutputBus());
    this.metro.start({ ...m, from: from - pre * speed, t0: t0 - pre, speed, until: this.endAt });
  }

  /** Metronomul pornit / oprit sau cu alt tempo în timpul redării: continuă din locul în care e redarea. */
  refreshMetronome() {
    if (!this.playing) return;
    const sp = this.sp ? this.speed : 1;
    this.startMetronome(this.position + 0.03 * sp, getAudioContext().currentTime + 0.03, sp);
  }

  /** Aplică imediat volumul/panoramarea/mute/solo schimbate în timpul redării. */
  refreshMix() {
    if (!this.playing) return;
    const ctx = getAudioContext();
    const project = this.getProject();
    const anySolo = project.tracks.some((t) => t.solo && !isBus(t));
    for (const track of project.tracks) {
      const n = this.trackNodes.get(track.id);
      if (!n) continue;
      n.tg.gain.setTargetAtTime(trackGainValue(track, anySolo), ctx.currentTime, 0.015);
      n.pan.pan.setTargetAtTime(track.pan, ctx.currentTime, 0.015);
      // trimiterile spre bus-uri (1.21): nivelul se schimbă pe loc; „pre” tace și când pista nu se aude
      for (const sn of n.sends || []) {
        const s = (track.sends || []).find((x) => x.id === sn.id);
        const v = s ? sendGainValue(track, s, anySolo) : 0;
        sn.g.gain.setTargetAtTime(v, ctx.currentTime, 0.015);
      }
    }
    if (this.master) this.master.gain.setTargetAtTime(dbToGain(this.masterDb), ctx.currentTime, 0.015);
  }

  stop() {
    const pos = this.position;
    this.stopNodes();
    this.playing = false;
    this.from = pos;
    return pos;
  }

  stopNodes() {
    if (this.onStop) this.onStop();
    if (this.metro) this.metro.stop();
    if (this.sp) {
      this.sp.stop();
      this.sp = null;
    }
    for (const n of this.nodes) {
      try {
        if (n.stop) n.stop();
      } catch {
        /* deja oprit */
      }
      try {
        n.disconnect();
      } catch {
        /* ignorat */
      }
    }
    this.nodes = [];
    this.trackNodes.clear();
    if (this.master) {
      try {
        this.master.disconnect();
      } catch {
        /* ignorat */
      }
      this.master = null;
    }
  }
}

/**
 * Construiește lanțul de redare: clip (fade-uri, câștig) → pistă (volum) → panoramare → general.
 * Același cod servește la redare și la verificarea automată (OfflineAudioContext).
 */
function buildGraph(ctx, destination, project, from, t0, masterDb, until = Infinity) {
  const nodes = [];
  const trackNodes = new Map();
  const master = ctx.createGain();
  master.gain.value = dbToGain(masterDb);
  master.connect(destination);
  const anySolo = project.tracks.some((t) => t.solo && !isBus(t));

  // bus-urile (1.21): intrare → (efectele, pregătite) → volum → EQ → panoramare → Master
  const busIn = new Map();
  for (const bus of project.tracks) {
    if (!isBus(bus)) continue;
    const bin = stereoGain(ctx);
    const bg = stereoGain(ctx);
    bg.gain.value = trackGainValue(bus, anySolo);
    const pan = ctx.createStereoPanner();
    pan.pan.value = bus.pan;
    let last = bg;
    if (hasEq(bus)) last = eqChain(ctx, bus, last, nodes);
    last.connect(pan);
    pan.connect(master);
    nodes.push(bin, bg, pan);
    trackNodes.set(bus.id, { tg: bg, pan, sends: [] });
    busIn.set(bus.id, bin);
    const fxc = trackFxCache(project, bus);
    if (fxc) playCache(ctx, fxc, bg, from, t0, until, nodes);
    else bin.connect(bg);
  }

  for (const track of project.tracks) {
    if (isBus(track)) continue;
    const sends = trackSends(project, track);
    const tg = ctx.createGain();
    // Totul devine stereo înainte de panoramare: un fișier mono se aude egal în ambele părți
    // (la fel ca în mixerul de export), chiar dacă pe pistă sunt și clipuri stereo.
    tg.channelCount = 2;
    tg.channelCountMode = 'explicit';
    tg.channelInterpretation = 'speakers';
    tg.gain.value = trackGainValue(track, anySolo);
    const pan = ctx.createStereoPanner();
    pan.pan.value = track.pan;
    // automatizarea volumului și ducking-ul automat: câte un nod de câștig în plus,
    // între volumul pistei și panoramare (aceleași puncte ca în mixerul de export)
    let last = tg;
    if (hasEnvelope(track)) {
      const eg = ctx.createGain();
      scheduleTrackEnvelope(eg.gain, track.envelope, from, t0, until);
      last.connect(eg);
      last = eg;
      nodes.push(eg);
    }
    const duck = duckCurveFor(project, track);
    if (duck && duck.length) {
      const dg = ctx.createGain();
      scheduleTrackEnvelope(dg.gain, duck, from, t0, until);
      last.connect(dg);
      last = dg;
      nodes.push(dg);
    }
    // egalizatorul pistei: aceleași filtre ca în mixerul de export, după câștiguri, înainte de panoramare
    if (hasEq(track)) last = eqChain(ctx, track, last, nodes);
    last.connect(pan);
    // ieșirea pistei (1.21): în Master sau într-un bus
    const ob = trackOutBus(project, track);
    pan.connect(ob ? busIn.get(ob.id) : master);
    nodes.push(tg, pan);
    // trimiterile: „post” = după panoramare, „pre” = sunetul pistei înainte de volum (nodul `tin`)
    let tin = tg;
    if (sends.some((x) => x.pre)) {
      tin = stereoGain(ctx);
      tin.connect(tg);
      nodes.push(tin);
    }
    const sendNodes = [];
    for (const x of sends) {
      const g = ctx.createGain();
      g.gain.value = sendGainValue(track, x, anySolo);
      (x.pre ? tin : pan).connect(g);
      g.connect(busIn.get(x.bus));
      nodes.push(g);
      sendNodes.push({ id: x.id, g });
    }
    trackNodes.set(track.id, { tg, pan, sends: sendNodes });

    // pista cu efecte (1.20): sunetul ei pregătit (același ca la export) în locul clipurilor
    const fxc = trackFxCache(project, track);
    if (fxc) {
      playCache(ctx, fxc, tin, from, t0, until, nodes);
      continue;
    }

    for (const clip of track.clips) {
      if (clip.muted) continue; // clipul fără sunet (1.18, ca „Mute Block” din Cool Edit Pro)
      const src = project.sources.get(clip.sourceId);
      if (!src || !src.buffer || midiOutClip(track, src)) continue; // MIDI spre un aparat (1.32): cântă aparatul
      const end = clip.start + clip.duration;
      if (end <= from || clip.start >= until) continue;
      const delay = Math.max(0, clip.start - from);
      const local = Math.max(0, from - clip.start);
      const dur = Math.min(clip.duration - local, until - (clip.start + local));
      if (dur <= 0) continue;
      const when = t0 + delay;
      if (loopLenOf(clip)) {
        scheduleLoopClip(ctx, clip, src, tin, nodes, local, when, from, until, t0);
        continue;
      }
      const node = ctx.createBufferSource();
      node.buffer = toAudioBuffer(src.buffer);
      // după fade-uri: linia verde (volum) și linia albastră (panoramare) desenate pe clip (1.16), în timpul sursei
      let out = tin;
      const srcFrom = clip.offset + local;
      if (hasClipPan(clip)) {
        const cp = ctx.createStereoPanner();
        scheduleClipEnv(cp.pan, effectiveEnv(clip, 'pan'), 0, srcFrom, when, srcFrom + dur);
        cp.connect(out);
        out = cp;
        nodes.push(cp);
      }
      if (hasClipVol(clip) || hasClipPan(clip)) {
        // și un clip mono devine stereo (stânga = dreapta) înainte de panoramare, ca în mixerul de export
        const cv = ctx.createGain();
        cv.channelCount = 2;
        cv.channelCountMode = 'explicit';
        cv.channelInterpretation = 'speakers';
        if (hasClipVol(clip)) scheduleClipEnv(cv.gain, effectiveEnv(clip, 'vol'), 1, srcFrom, when, srcFrom + dur);
        cv.connect(out);
        out = cv;
        nodes.push(cv);
      }
      if ((clip.fadeInCurve || 'lin') === 'lin' && (clip.fadeOutCurve || 'lin') === 'lin') {
        const cg = ctx.createGain();
        scheduleEnvelope(cg.gain, clip, local, when);
        node.connect(cg);
        cg.connect(out);
        nodes.push(cg);
      } else {
        // fade-uri cu curbă: un nod pentru fade in (cu câștigul clipului), altul pentru fade out
        const f = curveFades(ctx, clip, local, when);
        node.connect(f.input);
        f.output.connect(out);
        nodes.push(...f.nodes);
      }
      node.start(when, clip.offset + local, dur);
      nodes.push(node);
    }
  }
  return { master, nodes, trackNodes };
}

/**
 * Clipul în buclă (1.19): câte o sursă pentru fiecare repetare, cu liniile clipului pe fiecare (sunt în timpul
 * sursei), toate printr-un singur nod cu fade-urile și câștigul clipului — aceleași valori ca în mixerul de export.
 */
function scheduleLoopClip(ctx, clip, src, tg, nodes, local, when, from, until, t0) {
  let input;
  if ((clip.fadeInCurve || 'lin') === 'lin' && (clip.fadeOutCurve || 'lin') === 'lin') {
    const cg = ctx.createGain();
    scheduleEnvelope(cg.gain, clip, local, when);
    cg.connect(tg);
    nodes.push(cg);
    input = cg;
  } else {
    const f = curveFades(ctx, clip, local, when);
    f.output.connect(tg);
    nodes.push(...f.nodes);
    input = f.input;
  }
  const ab = toAudioBuffer(src.buffer);
  for (const seg of clipSegments(clip)) {
    const segStart = clip.start + seg.t0;
    const segEnd = clip.start + seg.t1;
    if (segEnd <= from || segStart >= until) continue;
    const lo = Math.max(0, from - segStart); // cât din bucată a trecut deja
    const dur = Math.min(segEnd, until) - (segStart + lo);
    if (dur <= 0) continue;
    const w = t0 + Math.max(0, segStart - from);
    const srcFrom = seg.src0 + lo;
    const node = ctx.createBufferSource();
    node.buffer = ab;
    let out = input;
    if (hasClipPan(clip)) {
      const cp = ctx.createStereoPanner();
      scheduleClipEnv(cp.pan, effectiveEnv(clip, 'pan'), 0, srcFrom, w, srcFrom + dur);
      cp.connect(out);
      out = cp;
      nodes.push(cp);
    }
    if (hasClipVol(clip) || hasClipPan(clip)) {
      const cv = ctx.createGain();
      cv.channelCount = 2;
      cv.channelCountMode = 'explicit';
      cv.channelInterpretation = 'speakers';
      if (hasClipVol(clip)) scheduleClipEnv(cv.gain, effectiveEnv(clip, 'vol'), 1, srcFrom, w, srcFrom + dur);
      cv.connect(out);
      out = cv;
      nodes.push(cv);
    }
    node.connect(out);
    node.start(w, srcFrom, dur);
    nodes.push(node);
  }
}

function trackGainValue(track, anySolo) {
  // bus-urile (1.21) nu țin cont de Solo-ul pistelor (altfel o pistă cu Solo trimisă într-un bus n-ar mai suna)
  const audible = isBus(track) ? busAudible(track) : anySolo ? track.solo : !track.mute;
  return audible ? dbToGain(track.volumeDb) : 0;
}

/** Nivelul unei trimiteri (1.21): „pre” nu trece prin volumul pistei, deci tace singură când pista nu se aude. */
function sendGainValue(track, send, anySolo) {
  if (send.pre && !(anySolo ? track.solo : !track.mute)) return 0;
  return Math.max(0, send.level) / 100;
}

/** Un nod de câștig care face totul stereo (mono = același semnal în stânga și în dreapta), ca mixerul de export. */
function stereoGain(ctx) {
  const g = ctx.createGain();
  g.channelCount = 2;
  g.channelCountMode = 'explicit';
  g.channelInterpretation = 'speakers';
  return g;
}

/** Egalizatorul unei piste / al unui bus (aceleași filtre ca în mixerul de export); întoarce ultimul nod. */
function eqChain(ctx, track, last, nodes) {
  for (const c of eqStages(track.eq, ctx.sampleRate)) {
    const f = ctx.createIIRFilter([c.b0, c.b1, c.b2], [1, c.a1, c.a2]);
    f.channelCount = 2;
    f.channelCountMode = 'explicit';
    last.connect(f);
    last = f;
    nodes.push(f);
  }
  return last;
}

/** Sunetul pregătit (efectele pistei sau ale bus-ului) ca un singur AudioBufferSource. */
function playCache(ctx, fxc, dest, from, t0, until, nodes) {
  const lenSec = fxc.length / fxc.sampleRate;
  if (from >= lenSec) return;
  const dur = Math.min(lenSec, until) - from;
  if (dur <= 0) return;
  const node = ctx.createBufferSource();
  node.buffer = toAudioBuffer(fxc.buf || (fxc.buf = { sampleRate: fxc.sampleRate, length: fxc.length, channels: [fxc.L, fxc.R] }));
  node.connect(dest);
  node.start(t0, from, dur);
  nodes.push(node);
}

/** Randează proiectul exact cum se aude la redare, pornind de la secunda `from` (folosit la teste). */
export async function renderPlayback(project, seconds, masterDb = 0, from = 0) {
  await prepareTrackFx(project);
  const frames = Math.ceil(seconds * project.sampleRate);
  const ctx = new OfflineAudioContext(2, frames, project.sampleRate);
  buildGraph(ctx, ctx.destination, project, from, 0, masterDb);
  const ab = await ctx.startRendering();
  return [ab.getChannelData(0), ab.getChannelData(1)];
}

/** Fade-uri liniare + câștigul clipului, exact ca în mixerul de export. */
function scheduleEnvelope(param, clip, local, when) {
  const base = dbToGain(clip.gainDb);
  const fi = clip.fadeIn;
  const fo = clip.fadeOut;
  const dur = clip.duration;
  const envAt = (t) => {
    let g = base;
    if (fi > 0 && t < fi) g *= t / fi;
    if (fo > 0 && t > dur - fo) g *= Math.max(0, (dur - t) / fo);
    return g;
  };
  param.setValueAtTime(envAt(local), when);
  if (fi > 0 && local < fi) param.linearRampToValueAtTime(envAt(fi), when + (fi - local));
  if (fo > 0) {
    const foStart = dur - fo;
    if (local < foStart) param.setValueAtTime(envAt(foStart), when + (foStart - local));
    param.linearRampToValueAtTime(0, when + (dur - local));
  }
}

/** Fade-uri cu curbă (exp, log, sinus): aceleași formule ca în mixerul de export (curves.js). */
function curveFades(ctx, clip, local, when) {
  const base = dbToGain(clip.gainDb);
  const fi = clip.fadeIn;
  const fo = clip.fadeOut;
  const dur = clip.duration;
  const gIn = ctx.createGain();
  const gOut = ctx.createGain();
  gIn.connect(gOut);
  if (fi > 0 && local < fi) gIn.gain.setValueCurveAtTime(curveValues(clip.fadeInCurve || 'lin', local / fi, 1, base), when, fi - local);
  else gIn.gain.setValueAtTime(base, when);
  if (fo > 0) {
    const ts = Math.max(local, dur - fo); // de unde începe (sau continuă) fade out-ul
    gOut.gain.setValueCurveAtTime(curveValues(clip.fadeOutCurve || 'lin', (dur - ts) / fo, 0), when + (ts - local), dur - ts);
  }
  return { input: gIn, output: gOut, nodes: [gIn, gOut] };
}

export class BufferPlayer {
  constructor() {
    this.node = null;
    this.playing = false;
    this.fromFrame = 0;
    this.toFrame = 0;
    this.ctxStart = 0;
    this.sampleRate = 44100;
    this.onEnded = null;
    this.sp = null;
  }

  /**
   * loop = true: repetă bucata până la Stop. speed ≠ 1: mai repede/mai încet, cu tonul neschimbat.
   * startAt: de unde pornește (în buclă, prima trecere începe de acolo; următoarele de la fromFrame).
   */
  async play(buf, fromFrame, toFrame, loop = false, speed = 1, startAt = fromFrame) {
    const ctx = await resumeAudio();
    this.stop();
    if (toFrame <= fromFrame) return;
    startAt = Math.max(fromFrame, Math.min(toFrame - 1, Math.round(startAt)));
    if (!loop) fromFrame = startAt;
    this.startAt = startAt;
    if (speed !== 1) {
      const sr = buf.sampleRate;
      const nch = buf.channels.length;
      const read = arrayReader(buf.channels, toFrame);
      const sp = new SpeedPlayback({
        ctx,
        dest: getOutputBus(),
        sr,
        nch,
        t0: ctx.currentTime + LEAD,
        loop,
        make: (first) => new Stretcher({ nch, sr, speed, read, from: first ? startAt : fromFrame, to: toFrame }),
        onEnded: () => {
          if (this.sp !== sp) return;
          this.sp = null;
          this.playing = false;
          if (this.onEnded) this.onEnded();
        },
      });
      notifyPlay();
      this.sp = sp;
      this.playing = true;
      this.loop = loop;
      this.fromFrame = fromFrame;
      this.toFrame = toFrame;
      this.sampleRate = sr;
      return;
    }
    const node = ctx.createBufferSource();
    node.buffer = toAudioBuffer(buf);
    node.connect(getOutputBus());
    const t0 = ctx.currentTime + LEAD;
    const sr = buf.sampleRate;
    this.loop = loop;
    if (loop) {
      node.loop = true;
      node.loopStart = fromFrame / sr;
      node.loopEnd = toFrame / sr;
      node.start(t0, startAt / sr);
    } else node.start(t0, fromFrame / sr, (toFrame - fromFrame) / sr);
    notifyPlay();
    node.onended = () => {
      if (this.node === node) {
        this.playing = false;
        this.node = null;
        if (this.onEnded) this.onEnded();
      }
    };
    this.node = node;
    this.playing = true;
    this.fromFrame = fromFrame;
    this.toFrame = toFrame;
    this.ctxStart = t0;
    this.sampleRate = sr;
  }

  get positionFrame() {
    if (!this.playing) return this.fromFrame;
    if (this.sp) return this.sp.position();
    const ctx = getAudioContext();
    const el = Math.max(0, ctx.currentTime - this.ctxStart) * this.sampleRate;
    if (this.loop) return this.fromFrame + ((this.startAt - this.fromFrame + el) % Math.max(1, this.toFrame - this.fromFrame));
    return Math.min(this.fromFrame + el, this.toFrame);
  }

  stop() {
    if (this.sp) {
      this.sp.stop();
      this.sp = null;
    }
    if (this.node) {
      const n = this.node;
      this.node = null;
      try {
        n.stop();
      } catch {
        /* deja oprit */
      }
      try {
        n.disconnect();
      } catch {
        /* ignorat */
      }
    }
    this.playing = false;
  }
}

/**
 * Mixul calculat din mers, pentru redarea la altă viteză: blocurile se calculează în ordine (egalizatoarele
 * pistelor își păstrează starea) și se țin cât mai e nevoie de ele.
 */
class MixCache {
  constructor(getProject, getMasterDb, start, limit) {
    this.getProject = getProject;
    this.getMasterDb = getMasterDb;
    this.base = start;
    this.len = 0;
    this.limit = limit;
    this.L = new Float32Array(1 << 17);
    this.R = new Float32Array(1 << 17);
    this.session = new Map();
  }

  /** [start, start + n); liniște în afara proiectului (sau a selecției). */
  read(start, n) {
    const p = this.getProject();
    const sr = p.sampleRate;
    if (start < this.base) {
      // n-ar trebui să se întâmple (căutarea se uită înapoi doar câteva zeci de milisecunde)
      const L = new Float32Array(n);
      const R = new Float32Array(n);
      if (start + n > 0) mixBlock(p, Math.max(0, start), n - Math.max(0, -start), [L.subarray(Math.max(0, -start)), R.subarray(Math.max(0, -start))], this.getMasterDb());
      return [L, R];
    }
    // ce e mai vechi de 0,5 s față de `start` nu mai trebuie
    const drop = start - Math.round(0.5 * sr) - this.base;
    if (drop > 1 << 15) {
      this.L.copyWithin(0, drop, this.len);
      this.R.copyWithin(0, drop, this.len);
      this.len -= drop;
      this.base += drop;
    }
    const end = Math.min(start + n, this.limit);
    while (this.base + this.len < end) {
      const k = Math.min(4096, this.limit - (this.base + this.len));
      if (this.len + k > this.L.length) {
        const L = new Float32Array(this.L.length * 2);
        const R = new Float32Array(this.R.length * 2);
        L.set(this.L.subarray(0, this.len));
        R.set(this.R.subarray(0, this.len));
        this.L = L;
        this.R = R;
      }
      mixBlock(p, this.base + this.len, k, [this.L.subarray(this.len), this.R.subarray(this.len)], this.getMasterDb(), this.session);
      this.len += k;
    }
    const o = start - this.base;
    if (start + n <= this.limit) return [this.L.subarray(o, o + n), this.R.subarray(o, o + n)];
    const L = new Float32Array(n);
    const R = new Float32Array(n);
    const have = Math.max(0, this.limit - start);
    L.set(this.L.subarray(o, o + have));
    R.set(this.R.subarray(o, o + have));
    return [L, R];
  }
}

