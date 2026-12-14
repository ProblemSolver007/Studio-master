// Metronomul (1.22): clicuri pe bătăile tempo-ului proiectului, doar în căști / boxe, la redare și la înregistrare
// în Multitrack. Nu intră în export, Mixdown sau Bounce (merge direct la ieșire, nu prin mixer).
// Sunetele sunt făcute aici, din formule (sinusuri care se sting repede), deci sunt ale noastre.

import { beatsBetween, beatDur } from './tempo.js';

export const METRO_SOUNDS = ['wood', 'click', 'beep'];

/** Un clic ca Float32Array: `accent` = prima bătaie din bară (mai sus și puțin mai tare). Funcție pură (testată). */
export function clickSamples(sound, accent, sr) {
  const spec = {
    wood: { f: accent ? 1550 : 1100, f2: 2.71, dur: 0.06, tau: 0.012, tau2: 0.004 },
    click: { f: accent ? 3200 : 2400, f2: 1.5, dur: 0.02, tau: 0.003, tau2: 0.002 },
    beep: { f: accent ? 1320 : 880, f2: 0, dur: 0.07, tau: 1, tau2: 1 },
  }[METRO_SOUNDS.includes(sound) ? sound : 'wood'];
  const n = Math.round(spec.dur * sr);
  const x = new Float32Array(n);
  const amp = accent ? 0.9 : 0.62;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v;
    if (spec.f2) v = Math.sin(2 * Math.PI * spec.f * t) * Math.exp(-t / spec.tau) + 0.35 * Math.sin(2 * Math.PI * spec.f * spec.f2 * t) * Math.exp(-t / spec.tau2);
    else {
      // bip: ton curat, cu 4 ms de intrare / ieșire lină (fără clic)
      const e = Math.min(1, t / 0.004, (spec.dur - t) / 0.004);
      v = Math.sin(2 * Math.PI * spec.f * t) * Math.max(0, e) * 0.7;
    }
    // atacul de 0,5 ms, ca să nu pocnească
    x[i] = v * Math.min(1, t / 0.0005);
  }
  // vârful exact la `amp` (accentul 90%, celelalte 62%)
  let pk = 0;
  for (const v of x) pk = Math.max(pk, Math.abs(v));
  if (pk > 0) for (let i = 0; i < n; i++) x[i] *= amp / pk;
  return x;
}

/**
 * Metronomul care cântă: programează clicurile cu puțin înainte (la fiecare 25 ms, pentru următoarele 150 ms), ca să
 * se audă la timp chiar dacă pagina e ocupată. `from` = secunda din proiect care se aude la `t0` (timpul AudioContext),
 * `speed` = viteza de redare. `onBeat(beat, bar)` se cheamă (aproximativ) în clipa fiecărui clic, pentru butonul care clipește.
 */
export class Metronome {
  constructor(ctx, dest) {
    this.ctx = ctx;
    this.dest = dest;
    this.bufs = new Map();
    this.timer = null;
    this.nodes = new Set();
    this.timeouts = new Set();
  }

  buffer(sound, accent) {
    const k = `${sound}:${accent}`;
    if (!this.bufs.has(k)) {
      const sr = this.ctx.sampleRate;
      const x = clickSamples(sound, accent, sr);
      const b = this.ctx.createBuffer(1, x.length, sr);
      b.copyToChannel(x, 0);
      this.bufs.set(k, b);
    }
    return this.bufs.get(k);
  }

  start({ tempo, from, t0, speed = 1, until = Infinity, volume = 70, sound = 'wood', onBeat = null }) {
    this.stop();
    this.cfg = { tempo, from, t0, speed, until, volume, sound, onBeat };
    this.gain = this.ctx.createGain();
    this.gain.gain.value = Math.max(0, Math.min(100, volume)) / 100;
    this.gain.connect(this.dest);
    this.next = from - 1e-6; // ce s-a programat deja (în secundele proiectului)
    const tick = () => this.schedule();
    tick();
    this.timer = setInterval(tick, 25);
  }

  /** Volumul, schimbat în timp ce cântă. */
  setVolume(v) {
    if (this.gain) this.gain.gain.setTargetAtTime(Math.max(0, Math.min(100, v)) / 100, this.ctx.currentTime, 0.02);
  }

  schedule() {
    const c = this.cfg;
    if (!c) return;
    const now = this.ctx.currentTime;
    // până unde (în secundele proiectului) programăm acum
    const horizon = c.from + (now + 0.15 - c.t0) * c.speed;
    const to = Math.min(horizon, c.until);
    if (to <= this.next) return;
    for (const b of beatsBetween(c.tempo, this.next, to, 64)) {
      if (b.t < c.from - 1e-6) continue;
      const when = c.t0 + (b.t - c.from) / c.speed;
      if (when < now - 0.01) continue; // prea târziu (pagina a fost ocupată): îl sărim
      const node = this.ctx.createBufferSource();
      node.buffer = this.buffer(c.sound, b.beat === 0);
      node.connect(this.gain);
      node.start(Math.max(now, when));
      node.onended = () => this.nodes.delete(node);
      this.nodes.add(node);
      if (c.onBeat) {
        const id = setTimeout(() => {
          this.timeouts.delete(id);
          c.onBeat(b.beat, b.bar);
        }, Math.max(0, (when - now) * 1000));
        this.timeouts.add(id);
      }
    }
    this.next = to;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const id of this.timeouts) clearTimeout(id);
    this.timeouts.clear();
    for (const n of this.nodes) {
      try {
        n.stop();
        n.disconnect();
      } catch {
        /* deja oprit */
      }
    }
    this.nodes.clear();
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        /* ignorat */
      }
      this.gain = null;
    }
    this.cfg = null;
  }

  get running() {
    return !!this.cfg;
  }
}

/** Câte secunde durează numărătoarea de `bars` bare (înainte de înregistrare). */
export const countInSeconds = (tempo, bars) => Math.max(0, bars | 0) * beatDur(tempo) * tempo.num;
