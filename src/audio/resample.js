// Schimbarea ratei de eșantionare (de ex. 48 000 → 44 100 Hz), pe bucăți, fără să țină tot fișierul în memorie.
// Filtru sinc cu fereastră Kaiser: păstrează tot ce se aude până aproape de jumătatea ratei mai mici și taie
// ce ar deveni zgomot („aliasing”) la coborârea ratei.

const PHASES = 512; // pozițiile fracționare precalculate (între ele, interpolare liniară)
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

function besselI0(x) {
  let s = 1;
  let t = 1;
  for (let k = 1; k < 60; k++) {
    t *= (x / (2 * k)) * (x / (2 * k));
    s += t;
    if (t < 1e-14 * s) break;
  }
  return s;
}

export class Resampler {
  /**
   * from, to: ratele (Hz); nch: canale; totalIn: câte cadre vin în total (ca ieșirea să aibă exact
   * round(totalIn · to / from) cadre). zeros = câte treceri prin zero ale nucleului de fiecare parte.
   */
  constructor(from, to, nch, totalIn, { zeros = 24, beta = 10, cut = 0.95 } = {}) {
    this.ratio = from / to; // câte cadre de intrare pentru un cadru de ieșire
    this.from = from;
    this.to = to;
    this.nch = nch;
    this.totalIn = totalIn;
    this.outTotal = Math.round((totalIn * to) / from);
    const fc = Math.min(1, to / from) * cut; // tăierea, ca fracțiune din jumătatea ratei de intrare
    const T = Math.ceil(zeros / fc);
    this.T = T;
    const W = 2 * T;
    // raport rațional cu numitor mic (48 000 ↔ 44 100: 147 sau 160 de poziții): pozițiile exacte, fără interpolare
    const g = gcd(from, to);
    this.exact = to / g <= 2048 ? to / g : 0;
    const phases = this.exact || PHASES;
    this.table = new Float32Array((phases + 1) * W);
    const i0b = besselI0(beta);
    for (let p = 0; p <= phases; p++) {
      const frac = p / phases;
      for (let k = 0; k < W; k++) {
        const x = k - T + 1 - frac; // distanța de la punctul de ieșire la eșantionul de intrare
        const r = x / T;
        const w = Math.abs(r) >= 1 ? 0 : besselI0(beta * Math.sqrt(1 - r * r)) / i0b;
        const s = x === 0 ? 1 : Math.sin(Math.PI * fc * x) / (Math.PI * fc * x);
        this.table[p * W + k] = fc * s * w;
      }
    }
    this.kern = new Float32Array(W);
    // intrarea primită și încă necesară; buf[0] e cadrul `base` (la început, T cadre de liniște înainte)
    this.buf = Array.from({ length: nch }, () => new Float32Array(T));
    this.len = T;
    this.base = -T;
    this.recv = 0;
    this.j = 0; // următorul cadru de ieșire
  }

  /** Adaugă `n` cadre (de la `start` în fiecare canal) și întoarce ce se poate calcula deja. */
  push(chs, n, start = 0) {
    if (this.len + n > this.buf[0].length) {
      const cap = Math.max(this.len + n, this.buf[0].length * 2);
      this.buf = this.buf.map((b) => {
        const nb = new Float32Array(cap);
        nb.set(b.subarray(0, this.len));
        return nb;
      });
    }
    for (let c = 0; c < this.nch; c++) this.buf[c].set(chs[Math.min(c, chs.length - 1)].subarray(start, start + n), this.len);
    this.len += n;
    this.recv += n;
    return this.produce(false);
  }

  /** La final: restul ieșirii (după ultimul cadru de intrare se consideră liniște). */
  flush() {
    return this.produce(true);
  }

  produce(final) {
    const { T, ratio } = this;
    const W = 2 * T;
    let end = this.j;
    if (final) end = this.outTotal;
    else while (end < this.outTotal && Math.floor(end * ratio) + T < this.recv) end++;
    const count = end - this.j;
    const out = Array.from({ length: this.nch }, () => new Float32Array(count));
    const tab = this.table;
    const kern = this.kern;
    const exact = this.exact;
    const g = exact ? this.from / (this.to / exact) : 0; // cât avansează faza la fiecare cadru (în pași de 1/exact)
    for (let o = 0; o < count; o++) {
      const jj = this.j + o;
      let i0;
      let k0; // de unde citesc nucleul
      let K = kern;
      if (exact) {
        // c = jj · from / to = i0 + ph / exact, calculat exact cu numere întregi
        const num = jj * g;
        i0 = Math.floor(num / exact);
        const ph = num - i0 * exact;
        K = tab;
        k0 = ph * W;
      } else {
        const c = jj * ratio;
        i0 = Math.floor(c);
        const pf = (c - i0) * PHASES;
        const p0 = Math.floor(pf);
        const t = pf - p0;
        const a0 = p0 * W;
        const a1 = a0 + W;
        for (let k = 0; k < W; k++) kern[k] = tab[a0 + k] + (tab[a1 + k] - tab[a0 + k]) * t;
        k0 = 0;
      }
      const first = i0 - T + 1 - this.base; // indicele în buf al primului eșantion folosit
      const kMax = Math.min(W, this.len - first); // la final, după capăt e liniște
      for (let ch = 0; ch < this.nch; ch++) {
        const b = this.buf[ch];
        let s = 0;
        for (let k = Math.max(0, -first); k < kMax; k++) s += b[first + k] * K[k0 + k];
        out[ch][o] = s;
      }
    }
    this.j = end;
    // păstrez doar ce mai trebuie pentru ieșirile următoare
    const keepFrom = Math.floor(this.j * ratio) - T + 1 - this.base;
    if (keepFrom > 0 && keepFrom < this.len) {
      for (const b of this.buf) b.copyWithin(0, keepFrom, this.len);
      this.len -= keepFrom;
      this.base += keepFrom;
    }
    return out;
  }
}

/** Tot bufferul dintr-o dată (de ex. la deschiderea unui fișier cu altă rată). */
export function resampleAll(chs, from, to) {
  if (from === to) return chs;
  const r = new Resampler(from, to, chs.length, chs[0].length);
  const a = r.push(chs, chs[0].length);
  const b = r.flush();
  return a.map((x, c) => {
    const y = new Float32Array(x.length + b[c].length);
    y.set(x);
    y.set(b[c], x.length);
    return y;
  });
}
