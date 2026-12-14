// Redarea mai rapidă sau mai lentă (0,5× … 3×), cu tonul vocii neschimbat: sunetul se „întinde” în timp
// (WSOLA, ca la efectul Tempo) din mers, pe bucăți de ~0,2 s programate una după alta în Web Audio.
// Fișierul nu se modifică; e doar felul în care se ascultă (de ex. o înregistrare lungă, la 1,5× sau 2×).

import { dec as decSep } from '../i18n.js';
export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** „1,5×” */
export const speedLabel = (s) => `${String(s).replace('.', decSep())}×`;

/** Viteza următoare / anterioară din listă. */
export function stepSpeed(s, dir) {
  const i = SPEEDS.indexOf(s);
  const k = i < 0 ? SPEEDS.indexOf(1) : i;
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, k + dir))];
}

function corr(x, a, b, len) {
  let s = 0;
  let e = 1e-12;
  for (let i = 0; i < len; i++) {
    const v = x[b + i];
    s += x[a + i] * v;
    e += v * v;
  }
  return s / Math.sqrt(e);
}

/**
 * Citește [start, start + n) din canale, cu liniște în afara lui [0, limit) (vederi când se poate).
 */
export function arrayReader(chs, limit) {
  return (start, n) =>
    chs.map((c) => {
      if (start >= 0 && start + n <= limit) return c.subarray(start, start + n);
      const out = new Float32Array(n);
      const a = Math.max(0, start);
      const b = Math.min(limit, start + n);
      if (b > a) out.set(c.subarray(a, b), a - start);
      return out;
    });
}

/**
 * WSOLA din mers. read(start, n) → canalele [start, start + n). from/to: cadrele de început și de sfârșit.
 * next(hops) întoarce {chs, len, srcA, srcB}: sunetul gata și ce bucată din original acoperă.
 */
export class Stretcher {
  constructor({ nch, sr, speed, read, from, to }) {
    this.nch = nch;
    this.speed = speed;
    this.read = read;
    this.from = from;
    this.to = to;
    let N = Math.round(0.04 * sr);
    N += N & 1;
    this.N = N;
    this.Hs = N / 2;
    this.Ha = this.Hs * speed;
    this.D = Math.round(0.012 * sr);
    this.dec = sr >= 32000 ? 8 : 4;
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
    this.acc = Array.from({ length: nch }, () => new Float32Array(this.Hs));
    this.k = 0;
    this.prev = from;
    this.done = to <= from;
    this.tailOut = this.done; // nimic de redat: e deja terminat
  }

  /** Alege bucata din original care se potrivește cel mai bine cu continuarea celei de dinainte. */
  search(nominal) {
    const { Hs, D, dec } = this;
    const target = this.prev + Hs;
    const a = Math.min(target, nominal - D);
    const b = Math.max(target + Hs, nominal + D + Hs);
    const span = this.read(a, b - a);
    const L = b - a;
    let mono = span[0];
    if (this.nch > 1) {
      mono = new Float32Array(L);
      for (const c of span) for (let i = 0; i < L; i++) mono[i] += c[i];
    }
    const nd = Math.floor(L / dec);
    const md = new Float32Array(nd);
    for (let i = 0; i < nd; i++) {
      let s = 0;
      for (let k = 0; k < dec; k++) s += mono[i * dec + k];
      md[i] = s;
    }
    const Ld = Math.max(4, Math.floor(Hs / dec));
    const td = Math.floor((target - a) / dec);
    let best = 0;
    let bestV = -Infinity;
    for (let d = -D; d <= D; d += dec) {
      const cd = Math.floor((nominal + d - a) / dec);
      if (cd < 0 || cd + Ld > nd || td + Ld > nd) continue;
      const v = corr(md, td, cd, Ld);
      if (v > bestV) {
        bestV = v;
        best = d;
      }
    }
    let fine = best;
    bestV = -Infinity;
    for (let d = Math.max(-D, best - dec); d <= Math.min(D, best + dec); d++) {
      const v = corr(mono, target - a, nominal + d - a, Hs);
      if (v > bestV) {
        bestV = v;
        fine = d;
      }
    }
    return nominal + fine;
  }

  /** Un cadru: Hs eșantioane noi în out, de la poziția o. Întoarce poziția din original. */
  frame(out, o) {
    const { N, Hs, D, win } = this;
    const nominal = this.from + Math.round(this.k * this.Ha);
    let pos = nominal;
    if (this.k > 0 && nominal - D >= 0 && nominal + D + N < this.to) pos = this.search(nominal);
    const fr = this.read(pos, N);
    for (let c = 0; c < this.nch; c++) {
      const x = fr[c];
      const y = out[c];
      const acc = this.acc[c];
      if (this.k === 0) for (let i = 0; i < Hs; i++) y[o + i] = x[i];
      else for (let i = 0; i < Hs; i++) y[o + i] = acc[i] + x[i] * win[i];
      for (let i = 0; i < Hs; i++) acc[i] = x[Hs + i] * win[Hs + i];
    }
    this.prev = pos;
    this.k++;
    if (Math.round(this.k * this.Ha) >= this.to - this.from) this.done = true;
    return pos;
  }

  next(hops) {
    const { Hs } = this;
    const out = Array.from({ length: this.nch }, () => new Float32Array((hops + 1) * Hs));
    let len = 0;
    let srcA = null;
    let srcB = this.prev;
    for (let h = 0; h < hops && !this.done; h++) {
      const p = this.frame(out, len);
      if (srcA == null) srcA = p;
      srcB = Math.min(this.to, p + Math.round(this.Ha));
      len += Hs;
    }
    if (this.done && !this.tailOut && this.k > 0) {
      // coada ultimului cadru (se stinge lin)
      for (let c = 0; c < this.nch; c++) out[c].set(this.acc[c], len);
      len += Hs;
      this.tailOut = true;
      if (srcA == null) srcA = this.prev;
      srcB = this.to;
    }
    return { chs: out.map((c) => c.subarray(0, len)), len, srcA: srcA ?? this.prev, srcB };
  }
}

const HOPS = 10; // ~0,2 s pe bucată
const AHEAD = 1.0; // cât sunet stă programat înainte (secunde)

/**
 * Programează bucățile una după alta. make(prima) = un Stretcher nou (prima = true la pornire; la buclă,
 * false: din nou de la începutul bucății).
 * onEnded: la capăt (fără buclă).
 */
export class SpeedPlayback {
  constructor({ ctx, dest, make, sr, nch, t0, loop = false, onEnded = null }) {
    this.ctx = ctx;
    this.dest = dest;
    this.make = make;
    this.sr = sr;
    this.nch = nch;
    this.loop = loop;
    this.onEnded = onEnded;
    this.st = make(true);
    this.from = this.st.from;
    this.to = this.st.to;
    this.next = t0;
    this.chunks = [];
    this.finished = false;
    this.stopped = false;
    this.pump();
    this.timer = setInterval(() => this.pump(), 50);
  }

  pump() {
    if (this.stopped) return;
    const ctx = this.ctx;
    if (this.next < ctx.currentTime + 0.005) this.next = ctx.currentTime + 0.03; // a rămas în urmă (fereastra ascunsă)
    let guard = 0;
    while (!this.finished && this.next - ctx.currentTime < AHEAD && guard++ < 50) {
      const r = this.st.next(HOPS);
      if (r.len) this.schedule(r);
      if (this.st.done && this.st.tailOut) {
        if (this.loop) this.st = this.make(false);
        else {
          this.finished = true;
          this.endTime = this.next;
        }
      }
    }
    if (this.finished && ctx.currentTime >= this.endTime) {
      this.stop();
      this.ended = true;
      if (this.onEnded) this.onEnded();
      return;
    }
    while (this.chunks.length > 2 && this.chunks[1].t + this.chunks[1].dur < ctx.currentTime) this.chunks.shift();
  }

  schedule(r) {
    const ctx = this.ctx;
    const ab = ctx.createBuffer(this.nch, r.len, this.sr);
    for (let c = 0; c < this.nch; c++) ab.copyToChannel(r.chs[c], c);
    const node = ctx.createBufferSource();
    node.buffer = ab;
    node.connect(this.dest);
    node.start(this.next);
    const dur = r.len / this.sr;
    this.chunks.push({ t: this.next, dur, a: r.srcA, b: r.srcB, node });
    this.next += dur;
  }

  /** Poziția din original (în cadre) care se aude acum. */
  position() {
    if (this.ended) return this.to;
    const now = this.ctx.currentTime;
    const ch = this.chunks;
    if (!ch.length || now < ch[0].t) return ch.length ? ch[0].a : this.from;
    for (const c of ch) if (now < c.t + c.dur) return c.a + ((c.b - c.a) * (now - c.t)) / c.dur;
    return this.finished ? this.to : ch[ch.length - 1].b;
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    for (const c of this.chunks) {
      try {
        c.node.stop();
      } catch {
        /* deja oprit */
      }
      try {
        c.node.disconnect();
      } catch {
        /* ignorat */
      }
    }
    this.chunks = [];
  }
}
