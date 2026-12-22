// Înregistrarea de la microfon.
// Sunetul trece printr-un AudioWorklet (renderer/recorder-worklet.js), care pornește la un cadru exact.
// Bucățile primite se păstrează în memorie (pentru afișare și pentru clipul final) și, în program,
// se scriu în același timp pe disc ca WAV pe 24 de biți (ca să nu se piardă nimic la o blocare).

import { getAudioContext, resumeAudio, notifyPlay } from './engine.js';
import { floatToPcm } from './wav.js';
import { _t } from '../i18n.js';

export const PEAK_BLOCK = 256; // vârfurile pentru desenarea în timp real: câte unul la 256 de cadre
let workletReady = null;

export function micSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.AudioWorkletNode);
}

/** Lista microfoanelor. Numele apar doar după ce programul a primit voie la microfon. */
export async function listInputs() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput').map((d, i) => ({ id: d.deviceId, label: d.label || (d.deviceId === 'default' ? _t('Microfonul implicit') : _t("Microfon {0}", i + 1)) }));
}

export class Recorder {
  constructor() {
    this.stream = null;
    this.node = null;
    this.analysers = null;
    this.recording = false;
  }

  get isOpen() {
    return !!this.stream;
  }

  /** Deschide microfonul (fără să înregistreze încă): pentru nivel și pentru înregistrare. */
  async open(deviceId) {
    if (this.stream && this.deviceId === deviceId) return;
    this.close();
    const ctx = await resumeAudio();
    if (!workletReady) workletReady = ctx.audioWorklet.addModule('recorder-worklet.js');
    await workletReady;
    const audio = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (deviceId && deviceId !== 'default') audio.deviceId = { exact: deviceId };
    this.stream = await navigator.mediaDevices.getUserMedia({ audio });
    this.deviceId = deviceId;
    const track = this.stream.getAudioTracks()[0];
    this.settings = track ? track.getSettings() : {};
    this.label = track ? track.label : '';
    this.source = ctx.createMediaStreamSource(this.stream);
    // pentru indicatoarele de nivel: mono devine stânga = dreapta
    const up = ctx.createGain();
    up.channelCount = 2;
    up.channelCountMode = 'explicit';
    up.channelInterpretation = 'speakers';
    const split = ctx.createChannelSplitter(2);
    this.source.connect(up);
    up.connect(split);
    this.analysers = [0, 1].map((i) => {
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0;
      split.connect(a, i);
      return a;
    });
    this.node = new AudioWorkletNode(ctx, 'studio-master-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    this.source.connect(this.node);
    // nodul trebuie legat la ieșire ca să fie procesat; ieșirea lui e liniște (nu se aude microfonul în difuzoare)
    const mute = ctx.createGain();
    mute.gain.value = 0;
    this.node.connect(mute);
    mute.connect(ctx.destination);
    this.extra = [up, split, mute];
    this.node.port.onmessage = (e) => this.onMessage(e.data);
    notifyPlay(); // pornește indicatoarele
  }

  /** Întârzierea estimată intrare + ieșire (secunde), pentru alinierea cu celelalte piste. */
  latency(manualMs = 0) {
    const ctx = getAudioContext();
    const out = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    const inp = (this.settings && this.settings.latency) || 0;
    return Math.max(0, out + inp + manualMs / 1000);
  }

  /**
   * Pornește înregistrarea la cadrul `atFrame` al contextului audio.
   * makeSink(channels) (opțional) întoarce {write, close, abort, path}: fișierul scris în timp real.
   */
  start({ atFrame, makeSink = null, bits = 24, onData = null }) {
    this.chunks = [];
    this.frames = 0;
    this.channels = 0;
    this.peaks = { min: [], max: [] };
    this.chPeaks = []; // 1.52: și pe fiecare canal (stânga / dreapta), pentru unda de pe tot ecranul
    this.makeSink = makeSink;
    this.sinkPromise = Promise.resolve(null);
    this.bits = bits;
    this.onData = onData;
    this.writeQueue = Promise.resolve();
    this.writeError = null;
    this.recording = true;
    this.paused = false;
    this.dataAt = 0;
    this.startedAt = null;
    this.node.port.postMessage({ cmd: 'start', atFrame });
  }

  /**
   * Pauză (1.50): după ce se termină, `frames` e exact cât s-a înregistrat până la pauză.
   * false = nu s-a putut (nu înregistrează, e deja pe pauză sau n-a început încă, de ex. în numărătoare).
   */
  async pause() {
    if (!this.recording || this.paused || this.startedAt == null || this.pauseResolve) return false;
    await new Promise((r) => {
      this.pauseResolve = r;
      this.node.port.postMessage({ cmd: 'pause' });
    });
    this.paused = true;
    return true;
  }

  /**
   * Unde a ajuns înregistrarea chiar acum (1.51, pentru desen): cadrele primite plus timpul trecut de la ultima bucată
   * (cel mult o bucată), ca linia roșie și derularea să meargă lin între bucăți. `rate` = rata plăcii de sunet.
   */
  liveFrames(rate) {
    const f = this.frames || 0;
    if (!this.recording || this.paused || !this.dataAt || !rate) return f;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return f + Math.min(1024, Math.max(0, ((now - this.dataAt) / 1000) * rate));
  }

  /** Continuă la cadrul `atFrame` al contextului audio (în Multitrack, același cu pornirea redării). */
  resume(atFrame) {
    if (!this.recording || !this.paused) return false;
    this.paused = false;
    this.node.port.postMessage({ cmd: 'resume', atFrame });
    return true;
  }

  onMessage(m) {
    if (m.started != null) {
      this.startedAt = m.started;
      this.channels = m.channels;
      if (this.makeSink) this.sinkPromise = this.makeSink(m.channels).catch((err) => ((this.writeError = err), null));
      return;
    }
    if (m.chunk) {
      const ch = m.chunk;
      this.channels = ch.length;
      this.chunks.push(ch);
      const n = ch[0].length;
      // vârfuri pentru desenarea în timp real
      for (let s = 0; s < n; s += PEAK_BLOCK) {
        const e = Math.min(n, s + PEAK_BLOCK);
        let mn = 0;
        let mx = 0;
        for (let k = 0; k < ch.length; k++) {
          const c = ch[k];
          let cmn = 0;
          let cmx = 0;
          for (let i = s; i < e; i++) {
            const v = c[i];
            if (v < cmn) cmn = v;
            if (v > cmx) cmx = v;
          }
          const cp = this.chPeaks[k] || (this.chPeaks[k] = { min: [], max: [] });
          cp.min.push(cmn);
          cp.max.push(cmx);
          if (cmn < mn) mn = cmn;
          if (cmx > mx) mx = cmx;
        }
        this.peaks.min.push(mn);
        this.peaks.max.push(mx);
      }
      this.frames += n;
      this.dataAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (this.makeSink) {
        const pcm = floatToPcm(ch, n, this.bits);
        this.writeQueue = this.writeQueue
          .then(async () => {
            const sk = await this.sinkPromise;
            if (sk) await sk.write(pcm);
          })
          .catch((err) => (this.writeError = err));
      }
      if (this.onData) this.onData(this.frames);
      return;
    }
    if (m.paused && this.pauseResolve) {
      const r = this.pauseResolve;
      this.pauseResolve = null;
      r();
      return;
    }
    if (m.done && this.doneResolve) this.doneResolve();
  }

  /** Oprește și întoarce {channels: Float32Array[], frames}. */
  async stop() {
    if (!this.recording) return null;
    const done = new Promise((r) => (this.doneResolve = r));
    this.node.port.postMessage({ cmd: 'stop' });
    await done;
    this.recording = false;
    this.paused = false;
    await this.writeQueue;
    let path = null;
    const sk = await this.sinkPromise;
    if (sk) {
      try {
        await sk.close();
        path = sk.path;
      } catch (err) {
        this.writeError = err;
      }
    }
    const nch = Math.max(1, this.channels);
    const channels = Array.from({ length: nch }, () => new Float32Array(this.frames));
    let o = 0;
    for (const ch of this.chunks) {
      for (let c = 0; c < nch; c++) channels[c].set(ch[c] || ch[0], o);
      o += ch[0].length;
    }
    this.chunks = [];
    return { channels, frames: this.frames, path, writeError: this.writeError };
  }

  close() {
    if (this.recording) return;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    try {
      if (this.source) this.source.disconnect();
      if (this.node) this.node.disconnect();
      for (const n of this.extra || []) n.disconnect();
    } catch {
      /* ignorat */
    }
    this.stream = null;
    this.node = null;
    this.analysers = null;
    this.deviceId = undefined;
  }
}

export const recorder = new Recorder();
