// Cache pentru desenarea rapidă a formei de undă, chiar și la fișiere de o oră.
// Păstrează minimul și maximul pe blocuri de 256, 2048 și 16384 de eșantioane.

const BASE = 256;
const FACTOR = 8;
const LEVELS = 3;

export class PeakCache {
  /** channel = null -> toate canalele combinate; altfel doar canalul dat. */
  constructor(buffer, channel = null, { from = null } = {}) {
    this.buffer = buffer;
    this.chans = channel === null ? buffer.channels : [buffer.channels[channel]];
    this.levels = [];
    this.approx = null; // [b0, b1): blocuri de bază aproximate, de refăcut exact (refine)
    if (from) this.fromEdit(from.cache, from.edit);
    else this.build();
  }

  /** 1.50: din nivelul de bază gata calculat (de ex. de firul de fundal al efectelor): fără să mai citească sunetul. */
  static fromBase(buffer, channel, base) {
    const pc = Object.create(PeakCache.prototype);
    pc.buffer = buffer;
    pc.chans = channel === null ? buffer.channels : [buffer.channels[channel]];
    pc.approx = null;
    pc.levels = [{ bs: BASE, min: base.min, max: base.max, sq: base.sq }];
    pc.buildLevels();
    return pc;
  }

  /** Blocurile de bază [b0, b1) calculate exact din sunet, în tablourile date (1.50: un canal pe rând, bucle simple). */
  computeBase(min0, max0, sq0, b0, b1) {
    const len = this.buffer.length;
    for (let ci = 0; ci < this.chans.length; ci++) {
      const c = this.chans[ci];
      const first = ci === 0;
      for (let b = b0; b < b1; b++) {
        const s = b * BASE;
        const e = s + BASE < len ? s + BASE : len;
        let mn = first ? 0 : min0[b];
        let mx = first ? 0 : max0[b];
        let q = 0;
        for (let i = s; i < e; i++) {
          const v = c[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
          q += v * v;
        }
        min0[b] = mn;
        max0[b] = mx;
        sq0[b] = first ? q : sq0[b] + q;
      }
    }
  }

  /** Nivelurile mai mari, din cel de bază (repede: 1/256 din eșantioane). */
  buildLevels() {
    const len = this.buffer.length;
    this.levels.length = 1;
    let bs = BASE;
    for (let l = 1; l < LEVELS; l++) {
      const prev = this.levels[l - 1];
      bs *= FACTOR;
      const n = Math.ceil(len / bs);
      const min = new Float32Array(n);
      const max = new Float32Array(n);
      const sq = new Float64Array(n);
      for (let b = 0; b < n; b++) {
        let mn = 0;
        let mx = 0;
        let q = 0;
        const s = b * FACTOR;
        const e = Math.min(prev.min.length, s + FACTOR);
        for (let i = s; i < e; i++) {
          if (prev.min[i] < mn) mn = prev.min[i];
          if (prev.max[i] > mx) mx = prev.max[i];
          q += prev.sq[i];
        }
        min[b] = mn;
        max[b] = mx;
        sq[b] = q;
      }
      this.levels.push({ bs, min, max, sq });
    }
  }

  build() {
    const n0 = Math.ceil(this.buffer.length / BASE);
    const min0 = new Float32Array(n0);
    const max0 = new Float32Array(n0);
    const sq0 = new Float64Array(n0); // 1.48: suma pătratelor (pentru RMS), pe canale împreună
    this.computeBase(min0, max0, sq0, 0, n0);
    this.levels = [{ bs: BASE, min: min0, max: max0, sq: sq0 }];
    this.buildLevels();
  }

  /**
   * 1.50: după o editare cunoscută — bucata [a, b) a sunetului vechi a devenit lungă de `len` — nu se mai citește tot
   * sunetul: începutul se ia din cache-ul vechi, bucata nouă se calculează, iar coada (aceleași eșantioane, mutate cu
   * d = len − (b − a)) se ia tot din cache-ul vechi. Dacă d nu e multiplu de 256, un bloc nou cade peste două vechi:
   * se ia minimul / maximul amândurora (unda se vede la fel, cel mult un pixel mai lată) și se ține minte că acolo
   * trebuie refăcut exact (`refine`, pe bucăți, fără să blocheze fereastra).
   */
  fromEdit(old, { a, b, len }) {
    const L = this.buffer.length;
    const n0 = Math.ceil(L / BASE);
    const o0 = old.levels[0];
    const min0 = new Float32Array(n0);
    const max0 = new Float32Array(n0);
    const sq0 = new Float64Array(n0);
    const head = Math.min(n0, Math.floor(a / BASE));
    min0.set(o0.min.subarray(0, head));
    max0.set(o0.max.subarray(0, head));
    sq0.set(o0.sq.subarray(0, head));
    const d = len - (b - a);
    // blocurile cu bucata nouă (și cel început înaintea ei) — exact
    const mid = Math.min(n0, Math.ceil((a + len) / BASE) + 1);
    this.computeBase(min0, max0, sq0, head, mid);
    let approx = null;
    if (mid < n0) {
      if (d % BASE === 0) {
        // mutare cu blocuri întregi: exact
        const sh = d / BASE;
        for (let k = mid; k < n0; k++) {
          const j = k - sh;
          min0[k] = o0.min[j];
          max0[k] = o0.max[j];
          sq0[k] = o0.sq[j];
        }
        // ultimul bloc poate fi incomplet în altfel decât înainte: exact
        this.computeBase(min0, max0, sq0, n0 - 1, n0);
      } else {
        const on = o0.min.length;
        for (let k = mid; k < n0; k++) {
          const p = k * BASE - d; // primul eșantion vechi din blocul nou
          const j = Math.floor(p / BASE);
          const f = (p - j * BASE) / BASE; // cât din blocul nou cade în j + 1
          const j1 = Math.min(on - 1, j + 1);
          const ja = Math.max(0, Math.min(on - 1, j));
          min0[k] = Math.min(o0.min[ja], o0.min[j1]);
          max0[k] = Math.max(o0.max[ja], o0.max[j1]);
          sq0[k] = o0.sq[ja] * (1 - f) + o0.sq[j1] * f;
        }
        approx = [mid, n0];
      }
    }
    this.levels = [{ bs: BASE, min: min0, max: max0, sq: sq0 }];
    this.buildLevels();
    this.approx = approx;
  }

  /**
   * Reface exact blocurile aproximate, câte o bucată (`step`, o funcție care lasă fereastra să respire), apoi nivelurile
   * mai mari. `stop()` întoarce true când nu mai e nevoie (de ex. sunetul s-a schimbat iar). Întoarce true dacă a terminat.
   */
  async refine(step, stop = () => false) {
    if (!this.approx) return true;
    const [b0, b1] = this.approx;
    const lv = this.levels[0];
    // în copii, ca desenul să folosească valorile aproximate până la capăt (nu jumătate exacte, jumătate nu)
    const min0 = lv.min.slice();
    const max0 = lv.max.slice();
    const sq0 = lv.sq.slice();
    const CH = 2048; // blocuri pe bucată (~0,5 M eșantioane)
    for (let k = b0; k < b1; k += CH) {
      if (stop()) return false;
      this.computeBase(min0, max0, sq0, k, Math.min(b1, k + CH));
      await step();
    }
    if (stop()) return false;
    this.levels = [{ bs: BASE, min: min0, max: max0, sq: sq0 }];
    this.buildLevels();
    this.approx = null;
    return true;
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

  /** 1.48: cât de tare e în medie (RMS, 0…1) pe intervalul de cadre [f0, f1). */
  rms(f0, f1) {
    const len = this.buffer.length;
    f0 = Math.max(0, Math.floor(f0));
    f1 = Math.min(len, Math.ceil(f1));
    if (f1 <= f0) return 0;
    const nch = this.chans.length;
    if (f1 - f0 < BASE) {
      let q = 0;
      for (const ch of this.chans) for (let i = f0; i < f1; i++) q += ch[i] * ch[i];
      return Math.sqrt(q / ((f1 - f0) * nch));
    }
    let lvl = this.levels[0];
    for (const l of this.levels) if (l.bs <= f1 - f0) lvl = l;
    const b0 = Math.floor(f0 / lvl.bs);
    const b1 = Math.min(lvl.sq.length, Math.ceil(f1 / lvl.bs));
    let q = 0;
    for (let b = b0; b < b1; b++) q += lvl.sq[b];
    const n = Math.min(len, b1 * lvl.bs) - b0 * lvl.bs;
    return Math.sqrt(q / Math.max(1, n * nch));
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
function drawFilled(ctx, cache, o) {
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

// ------------------------------------------------------------------------------------------------ felurile undei
// 1.48: 20 de feluri de a desena unda (toate alese de proprietar). „Plină” (filled) e cea de până acum și rămâne
// implicită. Felul vine din o.style sau, dacă lipsește, din <html data-wave> (pus de temă: Setări → Aspect sau
// Atelierul de teme). Toate respectă o.clipLeft/o.clipRight (a doua trecere, cu culoarea undei selectate), câștigul
// și semnele de tăiere (vârfurile prea mari: două liniuțe roșii sus și jos).
export const WAVE_STYLES = ['filled', 'bars', 'pills', 'top', 'outline', 'soft', 'dots', 'needles', 'steps', 'gradient', 'level', 'rms', 'mirror', 'smooth', 'scope', 'neon', 'two', 'led', 'cut', 'shadow'];

/** Felul ales acum (din <html data-wave>); fără pagină sau necunoscut → „Plină”. */
export function currentWaveStyle() {
  const d = typeof document !== 'undefined' && document.documentElement ? document.documentElement.dataset.wave : null;
  return WAVE_STYLES.includes(d) ? d : 'filled';
}

// culorile de care au nevoie unele feluri (accentul, nivelurile, fundalul undei, strălucirea): citite o dată pe temă
let themeCache = null;
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('themechange', () => (themeCache = null));
function themeColors() {
  if (themeCache) return themeCache;
  const cs = typeof document !== 'undefined' && document.documentElement ? getComputedStyle(document.documentElement) : null;
  const v = (n, d) => (cs && cs.getPropertyValue(n).trim()) || d;
  const solid = (c) => {
    const m = String(c).match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
    return m ? `rgb(${m[1]}, ${m[2]}, ${m[3]})` : c;
  };
  themeCache = {
    accent: v('--accent', '#a98bff'),
    lo: v('--meter-lo', '#30e05a'),
    mid: v('--meter-mid', '#ffd60a'),
    hi: v('--meter-hi', '#ff3b30'),
    bg: solid(v('--wave-bg', '#000000')),
    glow: !(typeof document !== 'undefined' && document.documentElement && document.documentElement.dataset.glow === 'off'),
  };
  return themeCache;
}

/** O culoare CSS cu altă transparență (merge pe #rrggbb, #rgb și rgb/rgba). */
function withAlpha(c, a) {
  const t = String(c || '').trim();
  let m = t.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
  }
  m = t.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i);
  if (m) return `rgba(${parseInt(m[1] + m[1], 16)}, ${parseInt(m[2] + m[2], 16)}, ${parseInt(m[3] + m[3], 16)}, ${a})`;
  m = t.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${a})`;
  return t;
}

/** Desenează forma de undă. o = {x, y, w, h, startFrame, framesPerPx, color, gain, clipLeft, clipRight, clipColor, style}. */
export function drawWaveform(ctx, cache, o) {
  const style = WAVE_STYLES.includes(o.style) ? o.style : currentWaveStyle();
  if (style === 'filled') return drawFilled(ctx, cache, o);
  const g = o.gain == null ? 1 : o.gain;
  const ag = o.audioGain == null ? 1 : o.audioGain;
  const x0 = Math.max(0, Math.floor(o.clipLeft != null ? o.clipLeft - o.x : 0));
  const x1 = Math.min(o.w, Math.ceil(o.clipRight != null ? o.clipRight - o.x : o.w));
  if (x1 <= x0) return;
  // coloanele: min, max (cu câștigul), RMS doar unde trebuie; x = pixelul din pânză
  const n = x1 - x0;
  const mn = new Float32Array(n);
  const mx = new Float32Array(n);
  const has = new Uint8Array(n);
  const rms = style === 'rms' ? new Float32Array(n) : null;
  const marks = o.clipColor ? [] : null;
  for (let i = 0; i < n; i++) {
    const f0 = o.startFrame + (x0 + i) * o.framesPerPx;
    const f1 = f0 + Math.max(1, o.framesPerPx);
    const m = cache.minmax(f0, f1);
    if (!m) continue;
    has[i] = 1;
    mn[i] = Math.max(-1, m[0] * g);
    mx[i] = Math.min(1, m[1] * g);
    if (rms && cache.rms) rms[i] = Math.min(1, cache.rms(f0, f1) * g);
    if (marks && Math.max(m[1], -m[0]) * ag >= CLIP_MARK) marks.push(i);
  }
  if (!has.some(Boolean)) return; // nimic de desenat aici (în afara sursei)
  const W = { ctx, o, x0, n, mn, mx, has, rms, mid: o.y + o.h / 2, half: (o.h / 2) * 0.92, X: (i) => o.x + x0 + i, T: themeColors() };
  ctx.save();
  ctx.beginPath();
  ctx.rect(o.x + x0, o.y, n, o.h); // nimic nu iese din bucata de desenat (selecția, clipul)
  ctx.clip();
  (STYLE_DRAW[style] || STYLE_DRAW.bars)(W);
  ctx.restore();
  if (marks && marks.length) {
    ctx.fillStyle = o.clipColor;
    for (const i of marks) {
      ctx.fillRect(W.X(i), o.y, 1, 3);
      ctx.fillRect(W.X(i), o.y + o.h - 3, 1, 3);
    }
  }
}

/** Coloanele grupate câte `step` pixeli, aliniate la pânză (ca bara să fie la fel și în a doua trecere, pe selecție). */
function groupsOf(W, step) {
  const out = [];
  const ax = W.o.x + W.x0;
  let i = 0;
  while (i < W.n) {
    const gx = Math.floor((ax + i) / step) * step;
    const end = Math.min(W.n, gx + step - ax);
    let mn = 0;
    let mx = 0;
    let any = false;
    for (let j = i; j < end; j++) {
      if (!W.has[j]) continue;
      any = true;
      if (W.mn[j] < mn) mn = W.mn[j];
      if (W.mx[j] > mx) mx = W.mx[j];
    }
    if (any) out.push({ x: gx, mn, mx, pk: Math.max(mx, -mn) });
    i = Math.max(end, i + 1);
  }
  return out;
}
function columns(W, fn) {
  for (let i = 0; i < W.n; i++) if (W.has[i]) fn(W.X(i), W.mid - W.mx[i] * W.half, W.mid - W.mn[i] * W.half, i);
}
function edgePath(W, side, every = 1) {
  const { ctx } = W;
  ctx.beginPath();
  let first = true;
  for (let i = 0; i < W.n; i += every) {
    if (!W.has[i]) continue;
    const y = W.mid - (side > 0 ? W.mx[i] : W.mn[i]) * W.half;
    if (first) ctx.moveTo(W.X(i), y);
    else ctx.lineTo(W.X(i), y);
    first = false;
  }
}

const STYLE_DRAW = {
  bars(W) {
    W.ctx.fillStyle = W.o.color;
    for (const b of groupsOf(W, 5)) {
      const a = Math.max(0.5, b.pk * W.half);
      W.ctx.fillRect(b.x, W.mid - a, 3, 2 * a);
    }
  },
  pills(W) {
    const { ctx } = W;
    ctx.fillStyle = W.o.color;
    ctx.beginPath();
    for (const b of groupsOf(W, 6)) {
      const a = Math.max(2, b.pk * W.half);
      ctx.roundRect(b.x, W.mid - a, 4, 2 * a, 2);
    }
    ctx.fill();
  },
  top(W) {
    W.ctx.fillStyle = W.o.color;
    const base = W.o.y + W.o.h - 2;
    for (const b of groupsOf(W, 3)) {
      const a = Math.max(1, b.pk * (W.o.h - 4));
      W.ctx.fillRect(b.x, base - a, 2, a);
    }
  },
  outline(W) {
    const { ctx } = W;
    ctx.strokeStyle = W.o.color;
    ctx.lineWidth = 1.4;
    for (const side of [1, -1]) {
      edgePath(W, side);
      ctx.stroke();
    }
  },
  soft(W) {
    const { ctx } = W;
    ctx.beginPath();
    let first = true;
    for (let i = 0; i < W.n; i++) {
      if (!W.has[i]) continue;
      const y = W.mid - W.mx[i] * W.half;
      if (first) ctx.moveTo(W.X(i), y);
      else ctx.lineTo(W.X(i), y);
      first = false;
    }
    for (let i = W.n - 1; i >= 0; i--) if (W.has[i]) ctx.lineTo(W.X(i), W.mid - W.mn[i] * W.half);
    ctx.closePath();
    ctx.fillStyle = withAlpha(W.o.color, 0.3);
    ctx.fill();
    ctx.strokeStyle = W.o.color;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  },
  dots(W) {
    const { ctx } = W;
    ctx.fillStyle = W.o.color;
    ctx.beginPath();
    for (const b of groupsOf(W, 6)) {
      const a = b.pk * W.half;
      for (let y = 0; y <= a; y += 6) {
        ctx.moveTo(b.x + 3.8, W.mid - y);
        ctx.arc(b.x + 2, W.mid - y, 1.8, 0, Math.PI * 2);
        if (y) {
          ctx.moveTo(b.x + 3.8, W.mid + y);
          ctx.arc(b.x + 2, W.mid + y, 1.8, 0, Math.PI * 2);
        }
      }
    }
    ctx.fill();
  },
  needles(W) {
    W.ctx.fillStyle = W.o.color;
    for (const b of groupsOf(W, 3)) {
      const a = Math.max(0.5, b.pk * W.half);
      W.ctx.fillRect(b.x, W.mid - a, 1, 2 * a);
    }
  },
  steps(W) {
    const q = 8;
    W.ctx.fillStyle = W.o.color;
    for (const b of groupsOf(W, q)) {
      const a = Math.max(q / 2, Math.round((b.pk * W.half) / q) * q);
      W.ctx.fillRect(b.x, W.mid - a, q - 1, 2 * a);
    }
  },
  gradient(W) {
    const { ctx } = W;
    const gr = ctx.createLinearGradient(0, W.mid - W.half, 0, W.mid + W.half);
    gr.addColorStop(0, W.o.color);
    gr.addColorStop(0.5, withAlpha(W.o.color, 0.45));
    gr.addColorStop(1, W.o.color);
    ctx.fillStyle = gr;
    columns(W, (x, t, b) => ctx.fillRect(x, t, 1, Math.max(1, b - t)));
  },
  level(W) {
    const { ctx, T } = W;
    // la selecție (a doua trecere) rămâne culoarea undei selectate, ca să se vadă ce ai ales
    const sel = W.o.clipLeft != null;
    columns(W, (x, t, b, i) => {
      const pk = Math.max(W.mx[i], -W.mn[i]);
      ctx.fillStyle = sel ? W.o.color : pk > 0.7 ? T.hi : pk > 0.35 ? T.mid : T.lo;
      ctx.fillRect(x, t, 1, Math.max(1, b - t));
    });
  },
  rms(W) {
    const { ctx } = W;
    ctx.fillStyle = withAlpha(W.o.color, 0.45);
    columns(W, (x, t, b) => ctx.fillRect(x, t, 1, Math.max(1, b - t)));
    ctx.fillStyle = W.o.color;
    columns(W, (x, t, b, i) => {
      const r = Math.min(W.mx[i] - W.mn[i], W.rms[i] * 2) * W.half * 0.62;
      ctx.fillRect(x, W.mid - r, 1, Math.max(1, 2 * r));
    });
  },
  mirror(W) {
    const { ctx } = W;
    const base = W.mid + W.half * 0.3;
    const up = W.half * 1.25;
    columns(W, (x, t, b, i) => {
      const a = Math.max(W.mx[i], -W.mn[i]) * up;
      ctx.fillStyle = W.o.color;
      ctx.fillRect(x, base - a, 1, Math.max(0.5, a));
      ctx.fillStyle = withAlpha(W.o.color, 0.25);
      ctx.fillRect(x, base + 1, 1, a * 0.5);
    });
  },
  smooth(W) {
    const { ctx } = W;
    const pts = groupsOf(W, 8);
    if (!pts.length) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, W.mid);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[i + 1] || p;
      ctx.quadraticCurveTo(p.x + 4, W.mid - p.pk * W.half, (p.x + q.x) / 2 + 4, W.mid - ((p.pk + q.pk) / 2) * W.half);
    }
    for (let i = pts.length - 1; i >= 0; i--) {
      const p = pts[i];
      const q = pts[i - 1] || p;
      ctx.quadraticCurveTo(p.x + 4, W.mid + p.pk * W.half, (p.x + q.x) / 2 + 4, W.mid + ((p.pk + q.pk) / 2) * W.half);
    }
    ctx.closePath();
    ctx.fillStyle = W.o.color;
    ctx.fill();
  },
  scope(W) {
    const { ctx } = W;
    ctx.beginPath();
    let first = true;
    for (let i = 0; i < W.n; i++) {
      if (!W.has[i]) continue;
      const x = W.X(i);
      if (first) ctx.moveTo(x, W.mid - W.mx[i] * W.half);
      else ctx.lineTo(x, W.mid - W.mx[i] * W.half);
      ctx.lineTo(x + 0.5, W.mid - W.mn[i] * W.half);
      first = false;
    }
    ctx.strokeStyle = W.o.color;
    ctx.lineWidth = 1;
    ctx.stroke();
  },
  neon(W) {
    const { ctx, T } = W;
    ctx.strokeStyle = W.o.color;
    ctx.lineWidth = 1.6;
    ctx.shadowColor = W.o.color;
    ctx.shadowBlur = T.glow ? 8 : 0;
    for (const side of [1, -1]) {
      edgePath(W, side, 2);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  },
  two(W) {
    const { ctx, T } = W;
    const sel = W.o.clipLeft != null;
    columns(W, (x, t, b, i) => {
      ctx.fillStyle = W.o.color;
      ctx.fillRect(x, t, 1, Math.max(0.5, W.mid - t));
      ctx.fillStyle = sel ? W.o.color : T.accent;
      ctx.fillRect(x, W.mid, 1, Math.max(0.5, b - W.mid));
    });
  },
  led(W) {
    const { ctx, T } = W;
    const rows = Math.max(1, Math.floor(W.half / 5));
    for (const b of groupsOf(W, 6)) {
      const k = Math.round((b.pk * W.half) / 5);
      for (let r = 0; r < k; r++) {
        const f = r / rows;
        ctx.fillStyle = W.o.clipLeft != null ? W.o.color : f > 0.7 ? T.hi : f > 0.45 ? T.mid : W.o.color;
        ctx.fillRect(b.x, W.mid - 4 - r * 5, 4, 3);
        ctx.fillRect(b.x, W.mid + 1 + r * 5, 4, 3);
      }
    }
  },
  cut(W) {
    const { ctx, T } = W;
    ctx.fillStyle = withAlpha(W.o.color, 0.85);
    ctx.fillRect(W.X(0), W.mid - W.half - 3, W.n, 2 * W.half + 6);
    ctx.fillStyle = T.bg;
    columns(W, (x, t, b) => ctx.fillRect(x, t, 1, Math.max(1, b - t)));
  },
  shadow(W) {
    const { ctx } = W;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    columns(W, (x, t, b) => ctx.fillRect(x + 3, t + 4, 1, Math.max(1, b - t)));
    ctx.fillStyle = W.o.color;
    columns(W, (x, t, b) => ctx.fillRect(x, t, 1, Math.max(1, b - t)));
  },
};
