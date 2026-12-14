// Pistele MIDI care cântă printr-un aparat (1.32): la redare notele pleacă spre ieșirea MIDI aleasă (un pian digital,
// un sintetizator), la timp cu restul pistelor. Se programează puțin înainte (cât se vede în `LOOKAHEAD`), cu momentul
// exact al fiecărui mesaj; la oprire, la o săritură sau la sfârșit toate notele pornite se opresc.

import { getAudioContext } from '../audio/engine.js';
import { clipSegments, audibleTracks } from '../state/project.js';
import { DRUM_CH } from '../audio/smf.js';
import { channelInstrument, INSTRUMENT_BY_ID } from '../audio/synth.js';
import { dbToGain } from '../audio/util.js';
import { midiOutputs } from './miditrack.js';

const LOOKAHEAD = 0.3; // secunde programate înainte
const TICK = 40; // ms între programări

/** Evenimentele unei piste: [{time (pe linia timpului), msg, note: [ch, p] la pornire}], sortate. */
export function trackEvents(project, track) {
  const out = [];
  for (const clip of track.clips) {
    if (clip.muted) continue;
    const src = project.sources.get(clip.sourceId);
    if (!src || src.kind !== 'midi' || !src.midi) continue;
    const st = src.settings || { channels: {}, transpose: 0 };
    for (const seg of clipSegments(clip)) {
      const a = seg.src0;
      const b = seg.src0 + (seg.t1 - seg.t0);
      const base = clip.start + seg.t0 - a;
      for (const n of src.midi.notes) {
        if (n.t >= b) break;
        if (n.t < a) continue;
        const c = st.channels[n.ch];
        if (c && c.on === false) continue;
        const p = n.ch === DRUM_CH ? n.p : n.p + (st.transpose || 0);
        if (p < 0 || p > 127) continue;
        const vol = c && c.vol != null ? c.vol : 1;
        const v = Math.max(1, Math.min(127, Math.round(n.v * Math.min(1.27, vol))));
        out.push({ time: base + n.t, msg: [0x90 | n.ch, p, v], note: [n.ch, p] });
        out.push({ time: base + Math.min(n.t + n.d, b), msg: [0x80 | n.ch, p, 0] });
      }
    }
  }
  out.sort((x, y) => x.time - y.time || (x.msg[0] & 0xf0) - (y.msg[0] & 0xf0)); // la același moment: întâi oprirea
  return out;
}

/** Mesajele de început pe canalele folosite: instrumentul (Program Change) și volumul (CC 7). */
export function setupMessages(project, track) {
  const msgs = [];
  for (const clip of track.clips) {
    const src = project.sources.get(clip.sourceId);
    if (!src || src.kind !== 'midi' || !src.midi) continue;
    for (const ch of Object.keys(src.midi.channels)) {
      const n = Number(ch);
      if (n === DRUM_CH) continue;
      const c = src.settings.channels[ch] || {};
      const info = src.midi.channels[ch];
      const prog = c.inst && c.inst !== 'auto' ? INSTRUMENT_BY_ID[channelInstrument(src.midi, src.settings, ch)].gm : info.program || 0;
      msgs.push([0xc0 | n, prog & 127]);
      msgs.push([0xb0 | n, 7, Math.round(Math.min(1, info.volume == null ? 1 : info.volume) * 127)]);
    }
  }
  return msgs;
}

export class MidiOutPlayer {
  constructor(mt) {
    this.mt = mt;
    this.timer = 0;
    this.jobs = [];
    this.active = new Map(); // port -> Set('ch:p')
  }

  /** Pornește odată cu redarea: de la `from` (s, pe linia timpului), la momentul `t0` al contextului audio. */
  start(from, t0, speed = 1) {
    this.stop();
    const project = this.mt.project;
    const tracks = project.tracks.filter((t) => t.midiOut);
    if (!tracks.length) return;
    const outs = midiOutputs(this.mt.app);
    this.jobs = [];
    for (const track of tracks) {
      const port = outs.find((o) => o.name === track.midiOut);
      if (!port) continue;
      const evs = trackEvents(project, track);
      let i = 0;
      while (i < evs.length && evs[i].time < from) i++;
      for (const m of setupMessages(project, track)) this.send(port, m);
      this.jobs.push({ track, port, evs, i });
    }
    if (!this.jobs.length) return;
    const ctx = getAudioContext();
    this.from = from;
    this.t0 = t0;
    this.speed = speed || 1;
    // momentul în ceasul `performance.now()` al unui moment din contextul audio (cu întârzierea ieșirii)
    this.perf = (ctxT) => performance.now() + (ctxT - ctx.currentTime + (ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
    this.tick();
    this.timer = setInterval(() => this.tick(), TICK);
  }

  tick() {
    const ctx = getAudioContext();
    const project = this.mt.project;
    const audible = new Set(audibleTracks(project).map((t) => t.id));
    const now = this.from + Math.max(0, ctx.currentTime - this.t0) * this.speed;
    const until = now + LOOKAHEAD * this.speed;
    for (const j of this.jobs) {
      const on = audible.has(j.track.id);
      const g = Math.min(1, dbToGain(j.track.volumeDb));
      while (j.i < j.evs.length && j.evs[j.i].time < until) {
        const e = j.evs[j.i++];
        const isOn = (e.msg[0] & 0xf0) === 0x90;
        if (isOn && !on) continue; // pista fără sunet (M / Solo pe altă pistă): notele noi nu pleacă
        const at = this.perf(this.t0 + (e.time - this.from) / this.speed);
        const msg = isOn ? [e.msg[0], e.msg[1], Math.max(1, Math.round(e.msg[2] * g))] : e.msg;
        this.send(j.port, msg, at);
        // ce note sună (sau vor suna): la oprire primesc „note off”, chiar dacă oprirea programată se pierde
        const key = `${e.msg[0] & 15}:${e.msg[1]}`;
        if (!this.active.has(j.port)) this.active.set(j.port, new Map());
        this.active.get(j.port).set(key, isOn ? Infinity : e.time);
      }
    }
  }

  send(port, msg, at) {
    try {
      if (at != null) port.send(msg, at);
      else port.send(msg);
    } catch {
      /* aparatul s-a deconectat */
    }
  }

  /** Oprește tot: notele pornite se opresc, iar pe canalele folosite merge și „All Notes Off” (CC 123). */
  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    const ctx = getAudioContext();
    const now = this.jobs.length ? this.from + Math.max(0, ctx.currentTime - this.t0) * this.speed : -Infinity;
    for (const [port, map] of this.active) {
      // întâi coada cu mesajele programate pentru mai târziu (unde se poate), apoi oprirea notelor care încă sună
      if (typeof port.clear === 'function') port.clear();
      const chans = new Set();
      for (const [k, off] of map) {
        const [ch, p] = k.split(':').map(Number);
        chans.add(ch);
        if (off > now - 0.02) this.send(port, [0x80 | ch, p, 0]);
      }
      for (const ch of chans) {
        this.send(port, [0xb0 | ch, 64, 0]);
        this.send(port, [0xb0 | ch, 123, 0]);
      }
    }
    this.active.clear();
    this.jobs = [];
  }
}
