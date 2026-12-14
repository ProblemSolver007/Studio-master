// Trecerea din virgulă mobilă (−1…1) în numere întregi pe 16 sau 24 de biți, cu dither opțional.
// Dither = un zgomot foarte mic (TPDF, ±1 pas) adăugat înainte de rotunjire: transformă distorsiunea
// rotunjirii (care se aude în stingerile lungi și în pasajele foarte încete) într-un fâșâit uniform, inaudibil.

export class Quantizer {
  constructor(bits, dither = false, seed = 0x2545f491) {
    this.bits = bits;
    this.dither = !!dither && bits < 32;
    this.max = bits === 16 ? 32767 : 8388607;
    this.min = -this.max - 1;
    this.scale = this.max + 1;
    this.s = seed >>> 0 || 1;
  }

  /** Un număr aleator în [0, 1) (xorshift32, același șir la fiecare export). */
  rnd() {
    let x = this.s;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.s = x >>> 0;
    return this.s / 4294967296;
  }

  /**
   * Un eșantion: float → întreg (scara ×32768, ca la deschidere, deci un fișier de 16 biți nemodificat iese
   * identic). Eșantioanele care cad exact pe un pas (liniștea digitală, sunetul neatins) nu primesc dither.
   */
  q(v) {
    const x = v * this.scale;
    let r = Math.round(x);
    if (this.dither && r !== x) r = Math.round(x + (this.rnd() - this.rnd()));
    return r > this.max ? this.max : r < this.min ? this.min : r;
  }

  /** Canale float → canale de întregi (Int32Array), cu `gain`. */
  ints(chs, n, start = 0, gain = 1) {
    return chs.map((ch) => {
      const out = new Int32Array(n);
      for (let i = 0; i < n; i++) out[i] = this.q(ch[start + i] * gain);
      return out;
    });
  }
}

/**
 * PCM intercalat: 16, 24 sau 32 de biți (32 = virgulă mobilă, fără rotunjire). `big` = cel mai semnificativ
 * octet primul (AIFF); altfel cel mai puțin semnificativ (WAV).
 */
export function toPcm(chs, n, bits, { start = 0, gain = 1, quant = null, big = false } = {}) {
  const nch = chs.length;
  const bps = bits / 8;
  const out = new Uint8Array(n * nch * bps);
  const v = new DataView(out.buffer);
  const q = quant || new Quantizer(bits, false);
  let o = 0;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < nch; c++) {
      const s = chs[c][start + i] * gain;
      if (bits === 32) {
        v.setFloat32(o, s, !big);
        o += 4;
      } else if (bits === 16) {
        v.setInt16(o, q.q(s), !big);
        o += 2;
      } else {
        let x = q.q(s);
        if (x < 0) x += 0x1000000;
        if (big) {
          out[o] = (x >> 16) & 0xff;
          out[o + 1] = (x >> 8) & 0xff;
          out[o + 2] = x & 0xff;
        } else {
          out[o] = x & 0xff;
          out[o + 1] = (x >> 8) & 0xff;
          out[o + 2] = (x >> 16) & 0xff;
        }
        o += 3;
      }
    }
  }
  return out;
}
