// Cache pentru desenarea rapidă a formei de undă, chiar și la fișiere de o oră.
// Păstrează minimul și maximul pe blocuri de 256, 2048 și 16384 de eșantioane.

const BASE = 256;
const FACTOR = 8;
const LEVELS = 3;

export class PeakCache {
  /** channel = null -> toate canalele combinate; altfel doar canalul dat. */
  constructor(buffer, channel = null) {
    this.buffer = buffer;
    this.chans = channel === null ? buffer.channels : [buffer.channels[channel]];
    this.levels = [];
    this.build();
  }

  build() {
    const len = this.buffer.length;
    let bs = BASE;
    const n0 = Math.ceil(len / bs);
    const min0 = new Float32Array(n0);
    const max0 = new Float32Array(n0);
    for (let b = 0; b < n0; b++) {
      const s = b * bs;
      const e = Math.min(len, s + bs);
      let mn = 0;
      let mx = 0;
      for (const ch of this.chans) {
        for (let i = s; i < e; i++) {
          const v = ch[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      min0[b] = mn;
      max0[b] = mx;
    }
    this.levels.push({ bs, min: min0, max: max0 });
    for (let l = 1; l < LEVELS; l++) {
      const prev = this.levels[l - 1];
      bs *= FACTOR;
      const n = Math.ceil(len / bs);
      const min = new Float32Array(n);
      const max = new Float32Array(n);
      for (let b = 0; b < n; b++) {
        let mn = 0;
        let mx = 0;
        const s = b * FACTOR;
        const e = Math.min(prev.min.length, s + FACTOR);
        for (let i = s; i < e; i++) {
          if (prev.min[i] < mn) mn = prev.min[i];
          if (prev.max[i] > mx) mx = prev.max[i];
        }
        min[b] = mn;
        max[b] = mx;
      }
      this.levels.push({ bs, min, max });
    }
  }

  /** [min, max] pe intervalul de cadre [f0, f1). */
  minmax(f0, f1) {
    const len = this.buffer.length;
    f0 = Math.max(0, Math.floor(f0));
    f1 = Math.min(len, Math.ceil(f1));
    if (f1 <= f0) return null;
    const span = f1 - f0;
    if (span < BASE) {
      let mn = 0;
      let mx = 0;
      for (const ch of this.chans) {
        for (let i = f0; i < f1; i++) {
          const v = ch[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
      return [mn, mx];
    }
    let lvl = this.levels[0];
    for (const l of this.levels) if (l.bs <= span) lvl = l;
    const b0 = Math.floor(f0 / lvl.bs);
    const b1 = Math.min(lvl.min.length, Math.ceil(f1 / lvl.bs));
    let mn = 0;
    let mx = 0;
    for (let b = b0; b < b1; b++) {
      if (lvl.min[b] < mn) mn = lvl.min[b];
      if (lvl.max[b] > mx) mx = lvl.max[b];
    }
    return [mn, mx];
  }
}

/**
 * Desenează forma de undă.
 * o = {x, y, w, h, startFrame, framesPerPx, color, gain}
 * Pixelii din afara sursei rămân goi.
 */
// De aici în sus sunetul nu mai încape în WAV/MP3 și se taie (clipping).
export const CLIP_MARK = 0.999;

/**
 * Desenează unda. Opțional, `o.clipColor` + `o.audioGain` (câștigul real al sunetului, fără zoom-ul
 * vertical) colorează coloanele în care sunetul ajunge la limită (tăiat), ca indicatorul din Audition.
 */
export function drawWaveform(ctx, cache, o) {
  const mid = o.y + o.h / 2;
  const half = (o.h / 2) * 0.92;
  const g = o.gain == null ? 1 : o.gain;
  const ag = o.audioGain == null ? 1 : o.audioGain;
  const marks = o.clipColor ? [] : null;
  ctx.fillStyle = o.color;
  const x0 = Math.max(0, Math.floor(o.clipLeft != null ? o.clipLeft - o.x : 0));
  const x1 = Math.min(o.w, Math.ceil(o.clipRight != null ? o.clipRight - o.x : o.w));
  for (let px = x0; px < x1; px++) {
    const f0 = o.startFrame + px * o.framesPerPx;
    const mm = cache.minmax(f0, f0 + Math.max(1, o.framesPerPx));
    if (!mm) continue;
    let top = mid - Math.min(1, mm[1] * g) * half;
    let bot = mid - Math.max(-1, mm[0] * g) * half;
    if (bot - top < 1) {
      top = mid - 0.5;
      bot = mid + 0.5;
    }
    ctx.fillRect(o.x + px, top, 1, bot - top);
    if (marks && Math.max(mm[1], -mm[0]) * ag >= CLIP_MARK) marks.push(px, top, bot);
  }
  if (marks && marks.length) {
    // coloana tăiată devine roșie, cu câte un semn la marginile de sus și de jos
    ctx.fillStyle = o.clipColor;
    for (let i = 0; i < marks.length; i += 3) {
      const px = o.x + marks[i];
      ctx.fillRect(px, marks[i + 1], 1, marks[i + 2] - marks[i + 1]);
      ctx.fillRect(px, o.y, 1, 3);
      ctx.fillRect(px, o.y + o.h - 3, 1, 3);
    }
  }
}
