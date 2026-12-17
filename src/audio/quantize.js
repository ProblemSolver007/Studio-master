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
      this.run(ch, start, n, 1, gain, out, 0, 1);
      return out;
    });
  }

  /**
   * 1.50: ca `q()` pe multe eșantioane deodată (același șir de numere aleatoare), dar fără o funcție chemată pentru
   * fiecare eșantion: de ~4 ori mai repede. Rotunjirea e Math.floor(x + 0,5) în loc de Math.round(x) (în V8 de 4 ori
   * mai rapidă): la eșantioanele noastre (float pe 24 de biți × 2^15) e exact același lucru; doar cu un câștig ≠ 1 ar
   * putea teoretic să difere cu un pas, la o valoare aflată la 10^-16 de o jumătate de pas. Citește `n` eșantioane din `src`, de la
   * `start`, din `step` în `step`, și scrie în `out` de la `o`, din `ostep` în `ostep`.
   */
  run(src, start, n, step, gain, out, o, ostep) {
    const scale = this.scale;
    const max = this.max;
    const min = this.min;
    if (!this.dither) {
      for (let i = 0, k = start; i < n; i++, k += step, o += ostep) {
        const x = src[k] * gain * scale;
        const r = Math.floor(x + 0.5);
        out[o] = r > max ? max : r < min ? min : r !== r ? 0 : r;
      }
      return;
    }
    let st = this.s | 0;
    for (let i = 0, k = start; i < n; i++, k += step, o += ostep) {
      const x = src[k] * gain * scale;
      let r = Math.floor(x + 0.5);
      if (r !== x) {
        // xorshift32 cu starea ținută ca întreg pe 32 de biți (fără numere „mari” în buclă)
        st ^= st << 13;
        st ^= st >>> 17;
        st ^= st << 5;
        const r1 = (st >>> 0) / 4294967296;
        st ^= st << 13;
        st ^= st >>> 17;
        st ^= st << 5;
        r = Math.floor(x + (r1 - (st >>> 0) / 4294967296) + 0.5);
      }
      out[o] = r > max ? max : r < min ? min : r !== r ? 0 : r;
    }
    this.s = st >>> 0;
  }

  /** Ca `run`, pe mai multe canale intercalate (cadru cu cadru, ca `toPcm`): `out` are n × canale valori. */
  runInterleaved(chs, start, n, gain, out) {
    const nch = chs.length;
    if (!this.dither || nch === 1) {
      for (let c = 0; c < nch; c++) this.run(chs[c], start, n, 1, gain, out, c, nch);
      return;
    }
    if (nch !== 2) {
      for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < nch; c++) out[o++] = this.q(chs[c][start + i] * gain);
      return;
    }
    // stereo cu dither: stânga, apoi dreapta, cadru cu cadru (același șir aleator ca `q`); cu L și R ținute separat,
    // nu chs[c][i] (citirea dintr-un tablou de tablouri e de 3 ori mai lentă)
    const L = chs[0];
    const R = chs[1];
    const scale = this.scale;
    const max = this.max;
    const min = this.min;
    let st = this.s | 0;
    for (let i = 0, o = 0; i < n; i++) {
      for (let c = 0; c < 2; c++, o++) {
        const x = (c === 0 ? L[start + i] : R[start + i]) * gain * scale;
        let r = Math.floor(x + 0.5);
        if (r !== x) {
          st ^= st << 13;
          st ^= st >>> 17;
          st ^= st << 5;
          const r1 = (st >>> 0) / 4294967296;
          st ^= st << 13;
          st ^= st >>> 17;
          st ^= st << 5;
          r = Math.floor(x + (r1 - (st >>> 0) / 4294967296) + 0.5);
        }
        out[o] = r > max ? max : r < min ? min : r !== r ? 0 : r;
      }
    }
    this.s = st >>> 0;
  }

}

/** true pe calculatoarele obișnuite (x86, ARM): octetul mic primul, ca în WAV. */
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * PCM intercalat: 16, 24 sau 32 de biți (32 = virgulă mobilă, fără rotunjire). `big` = cel mai semnificativ
 * octet primul (AIFF); altfel cel mai puțin semnificativ (WAV).
 * 1.50: drumuri rapide cu tablouri tipizate (de ~5 ori mai repede decât octet cu octet); rezultatul e identic.
 */
export function toPcm(chs, n, bits, { start = 0, gain = 1, quant = null, big = false } = {}) {
  const nch = chs.length;
  const bps = bits / 8;
  const out = new Uint8Array(n * nch * bps);
  const q = quant || new Quantizer(bits, false);
  if (LITTLE && !big && bits === 32) {
    const f = new Float32Array(out.buffer);
    for (let c = 0; c < nch; c++) {
      const ch = chs[c];
      for (let i = 0, o = c; i < n; i++, o += nch) f[o] = ch[start + i] * gain;
    }
    return out;
  }
  if (LITTLE && !big && bits === 16) {
    const d = new Int16Array(out.buffer);
    if (q.dither) {
      // cu dither: același șir de numere aleatoare ca înainte (eșantion cu eșantion, canal după canal)
      // în întregi pe 32 de biți, apoi copiate (o singură formă de tablou în bucla grea = mult mai repede)
      const v = new Int32Array(n * nch);
      q.runInterleaved(chs, start, n, gain, v);
      d.set(v);
      return out;
    }
    // Math.floor(x + 0,5) = Math.round(x) aici (x = float × 2^15 e exact), dar e de două ori mai rapid
    for (let c = 0; c < nch; c++) {
      const ch = chs[c];
      if (gain === 1) {
        for (let i = 0, o = c; i < n; i++, o += nch) {
          const r = Math.floor(ch[start + i] * 32768 + 0.5);
          d[o] = r > 32767 ? 32767 : r < -32768 ? -32768 : r;
        }
      } else {
        for (let i = 0, o = c; i < n; i++, o += nch) {
          const r = Math.floor(ch[start + i] * gain * 32768 + 0.5);
          d[o] = r > 32767 ? 32767 : r < -32768 ? -32768 : r;
        }
      }
    }
    return out;
  }
  if (bits === 24) {
    const v = new Int32Array(n * nch);
    q.runInterleaved(chs, start, n, gain, v);
    const m = v.length;
    if (LITTLE && !big) {
      // câte 4 eșantioane (12 octeți) în 3 cuvinte de 32 de biți: de câteva ori mai puține scrieri
      const m4 = m - (m % 4);
      const w32 = new Uint32Array(out.buffer, 0, (m4 * 3) / 4);
      for (let k = 0, w = 0; k < m4; k += 4, w += 3) {
        const a0 = v[k];
        const a1 = v[k + 1];
        const a2 = v[k + 2];
        const a3 = v[k + 3];
        w32[w] = (a0 & 0xffffff) | (a1 << 24);
        w32[w + 1] = ((a1 >> 8) & 0xffff) | (a2 << 16);
        w32[w + 2] = ((a2 >> 16) & 0xff) | (a3 << 8);
      }
      for (let k = m4, o = m4 * 3; k < m; k++, o += 3) {
        const x = v[k];
        out[o] = x & 0xff;
        out[o + 1] = (x >> 8) & 0xff;
        out[o + 2] = (x >> 16) & 0xff;
      }
      return out;
    }
    for (let k = 0, o = 0; k < m; k++, o += 3) {
      const x = v[k];
      if (big) {
        out[o] = (x >> 16) & 0xff;
        out[o + 1] = (x >> 8) & 0xff;
        out[o + 2] = x & 0xff;
      } else {
        out[o] = x & 0xff;
        out[o + 1] = (x >> 8) & 0xff;
        out[o + 2] = (x >> 16) & 0xff;
      }
    }
    return out;
  }
  const v = new DataView(out.buffer);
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
