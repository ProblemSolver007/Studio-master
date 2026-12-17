// Legătura cu Web Audio: contextul audio, decodarea fișierelor, conversia bufferelor.

import { getSettings } from '../settings.js';
import { isAiff, parseAiff } from './encoders/aiff.js';
import { resampleAll } from './resample.js';
import { makeYield } from './util.js';
import { wavInfo, wavSamples } from './wav.js';

let ctx = null;

export function getAudioContext() {
  if (!ctx) {
    const sampleRate = getSettings().sampleRate;
    ctx = new AudioContext({ sampleRate, latencyHint: 'interactive' });
  }
  return ctx;
}

export async function resumeAudio() {
  const c = getAudioContext();
  if (c.state !== 'running') {
    try {
      await c.resume();
    } catch {
      /* se reia la următorul click */
    }
  }
  return c;
}

// ---------------------------------------------------------------- ieșirea comună + indicatoarele de nivel
let bus = null;
let analysers = null;
const playListeners = new Set();

/** Tot ce se redă trece prin acest nod (ca indicatoarele de nivel să vadă sunetul). */
export function getOutputBus() {
  const c = getAudioContext();
  if (!bus) {
    bus = c.createGain();
    bus.channelCount = 2;
    bus.channelCountMode = 'explicit';
    bus.channelInterpretation = 'speakers';
    bus.connect(c.destination);
    const split = c.createChannelSplitter(2);
    bus.connect(split);
    analysers = [0, 1].map((i) => {
      const a = c.createAnalyser();
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0;
      split.connect(a, i);
      return a;
    });
  }
  return bus;
}

export function getMeterAnalysers() {
  getOutputBus();
  return analysers;
}

/** Anunță indicatoarele de nivel că a pornit redarea. */
export function onPlay(fn) {
  playListeners.add(fn);
}
export function notifyPlay() {
  for (const fn of playListeners) fn();
}

export function projectSampleRate() {
  return getAudioContext().sampleRate;
}

/** Decodează orice format suportat (WAV, MP3, FLAC, OGG, M4A, AIFF...) la rata proiectului. */
export async function decodeAudio(arrayBuffer) {
  const c = getAudioContext();
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  if (isAiff(bytes)) {
    // AIFF nu e deschis de Chromium: îl citim noi și îl aducem la rata proiectului
    const a = parseAiff(bytes);
    let chs = a.channels.slice(0, 2);
    if (a.sampleRate !== c.sampleRate) chs = resampleAll(chs, a.sampleRate, c.sampleRate);
    return { sampleRate: c.sampleRate, length: chs[0].length, channels: chs };
  }
  // 1.50: WAV-ul obișnuit, la rata proiectului, îl citim noi (de câteva ori mai repede; aceleași valori)
  const wi = wavInfo(bytes);
  if (wi && wi.sampleRate === c.sampleRate && wi.frames > 0) {
    const ab = c.createBuffer(wi.channels, wi.frames, wi.sampleRate);
    const chans = Array.from({ length: wi.channels }, (_, i) => ab.getChannelData(i));
    const step = makeYield(30);
    try {
      await wavSamples(bytes, wi, chans, step);
    } finally {
      step.close();
    }
    return fromAudioBuffer(ab);
  }
  const ab = await c.decodeAudioData(arrayBuffer instanceof Uint8Array ? arrayBuffer.slice().buffer : arrayBuffer);
  const buf = fromAudioBuffer(ab);
  if (buf.channels.length > 2) {
    // Fișiere cu mai mult de 2 canale (ex. 5.1): păstrăm stânga și dreapta.
    buf.channels = buf.channels.slice(0, 2);
    buf._ab = null;
  }
  return buf;
}

/**
 * Decodează la rata fișierului (fără conversia browserului), ca s-o facem noi, mai fin (1.29, „Foarte bună”).
 * `rate` = rata din antetul fișierului. Păstrează cel mult 2 canale.
 */
export async function decodeAtRate(arrayBuffer, rate) {
  const off = new OfflineAudioContext(1, 1, rate);
  const ab = await off.decodeAudioData(arrayBuffer instanceof Uint8Array ? arrayBuffer.slice().buffer : arrayBuffer.slice(0));
  const channels = [];
  for (let i = 0; i < Math.min(2, ab.numberOfChannels); i++) channels.push(ab.getChannelData(i).slice());
  return { sampleRate: ab.sampleRate, length: ab.length, channels };
}

export function fromAudioBuffer(ab) {
  const channels = [];
  for (let i = 0; i < ab.numberOfChannels; i++) channels.push(ab.getChannelData(i));
  const buf = { sampleRate: ab.sampleRate, length: ab.length, channels };
  Object.defineProperty(buf, '_ab', { value: ab, enumerable: false, writable: true });
  return buf;
}

/** Obiectul AudioBuffer pentru redare (creat o singură dată per buffer). */
export function toAudioBuffer(buf) {
  if (buf._ab) return buf._ab;
  const c = getAudioContext();
  const ab = c.createBuffer(buf.channels.length, Math.max(1, buf.length), buf.sampleRate);
  buf.channels.forEach((ch, i) => {
    if (ch.length) ab.copyToChannel(ch, i);
  });
  Object.defineProperty(buf, '_ab', { value: ab, enumerable: false, writable: true });
  return ab;
}
