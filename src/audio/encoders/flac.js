// Codificator FLAC (fără pierderi), scris în program: predictori ficși (ordinele 0–4), codare Rice pe
// partiții și cea mai bună variantă stereo (stânga/dreapta, stânga/diferență, diferență/dreapta, mijloc/diferență).
// Fișierul decodat dă înapoi exact aceleași eșantioane (verificat bit cu bit în teste, cu ffmpeg).
import { Md5 } from '../md5.js';
import { _t } from '../../i18n.js';

const BLOCK = 4096;

// ---------------------------------------------------------------- biți și sume de control
class BitWriter {
  constructor(cap = 1 << 16) {
    this.buf = new Uint8Array(cap);
    this.reset();
  }
  reset() {
    this.pos = 0;
    this.acc = 0;
    this.n = 0;
  }
  ensure(extra) {
    if (this.pos + extra <= this.buf.length) return;
    const nb = new Uint8Array(Math.max(this.buf.length * 2, this.pos + extra + 1024));
    nb.set(this.buf.subarray(0, this.pos));
    this.buf = nb;
  }
  /** v ≥ 0, v < 2^n, n ≤ 24 */
  bits(v, n) {
    if (!n) return;
    this.acc = (this.acc << n) | v;
    this.n += n;
    if (this.n >= 8) {
      this.ensure(4);
      while (this.n >= 8) {
        this.n -= 8;
        this.buf[this.pos++] = (this.acc >>> this.n) & 0xff;
      }
      this.acc &= (1 << this.n) - 1;
    }
  }
  /** un număr fără semn pe până la 48 de biți */
  wide(v, n) {
    while (n > 24) {
      n -= 24;
      const hi = Math.floor(v / 2 ** n);
      this.bits(hi % 2 ** 24, 24);
      v -= hi * 2 ** n;
    }
    this.bits(v, n);
  }
  /** un număr cu semn pe n biți (complement față de 2) */
  signed(v, n) {
    this.wide(v < 0 ? v + 2 ** n : v, n);
  }
  /** q zerouri urmate de un 1 */
  unary(q) {
    while (q >= 24) {
      this.bits(0, 24);
      q -= 24;
    }
    this.bits(1, q + 1);
  }
  align() {
    if (this.n) this.bits(0, 8 - this.n);
  }
  bytes() {
    return this.buf.subarray(0, this.pos);
  }
}

const CRC8 = new Uint8Array(256);
const CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 0xff : (c << 1) & 0xff;
  CRC8[i] = c;
  let d = i << 8;
  for (let k = 0; k < 8; k++) d = d & 0x8000 ? ((d << 1) ^ 0x8005) & 0xffff : (d << 1) & 0xffff;
  CRC16[i] = d;
}
export function crc8(b, a = 0, e = b.length) {
  let c = 0;
  for (let i = a; i < e; i++) c = CRC8[c ^ b[i]];
  return c;
}
export function crc16(b, a = 0, e = b.length) {
  let c = 0;
  for (let i = a; i < e; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ b[i]];
  return c;
}

// ---------------------------------------------------------------- predicție și codare Rice
/** Suma |reziduu| pentru predictorii de ordinul 0–4, într-o singură trecere. */
function orderSums(x, n) {
  if (n < 5) return [0, Infinity, Infinity, Infinity, Infinity];
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let p0 = x[3];
  let p1 = x[3] - x[2];
  let p2 = x[3] - 2 * x[2] + x[1];
  let p3 = x[3] - 3 * x[2] + 3 * x[1] - x[0];
  for (let i = 4; i < n; i++) {
    const e0 = x[i];
    const e1 = e0 - p0;
    const e2 = e1 - p1;
    const e3 = e2 - p2;
    const e4 = e3 - p3;
    s0 += e0 < 0 ? -e0 : e0;
    s1 += e1 < 0 ? -e1 : e1;
    s2 += e2 < 0 ? -e2 : e2;
    s3 += e3 < 0 ? -e3 : e3;
    s4 += e4 < 0 ? -e4 : e4;
    p0 = e0;
    p1 = e1;
    p2 = e2;
    p3 = e3;
  }
  return [s0, s1, s2, s3, s4];
}

/** Costul aproximativ (biți) a m valori „zigzag” cu suma `sum`, cu parametrul Rice cel mai bun. */
function riceK(sum, m) {
  if (m <= 0) return { k: 0, bits: 0 };
  let k0 = sum > m ? Math.floor(Math.log2((sum * Math.LN2) / m)) : 0;
  if (k0 < 0) k0 = 0;
  if (k0 > 30) k0 = 30;
  let best = null;
  for (let k = k0; k <= Math.min(30, k0 + 1); k++) {
    const bits = m * (k + 1) + sum / 2 ** k;
    if (!best || bits < best.bits) best = { k, bits };
  }
  return best;
}

function residual(x, n, order) {
  const r = new Float64Array(n - order);
  for (let i = order; i < n; i++) {
    let e;
    switch (order) {
      case 0:
        e = x[i];
        break;
      case 1:
        e = x[i] - x[i - 1];
        break;
      case 2:
        e = x[i] - 2 * x[i - 1] + x[i - 2];
        break;
      case 3:
        e = x[i] - 3 * x[i - 1] + 3 * x[i - 2] - x[i - 3];
        break;
      default:
        e = x[i] - 4 * x[i - 1] + 6 * x[i - 2] - 4 * x[i - 3] + x[i - 4];
    }
    r[i - order] = e >= 0 ? 2 * e : -2 * e - 1; // zigzag: 0, −1, 1, −2… → 0, 1, 2, 3…
  }
  return r;
}

/** Câte partiții și ce parametru Rice are fiecare (de la cele mai fine, adunate două câte două). */
function planResidual(u, n, order) {
  let maxP = 0;
  while (maxP < 8 && n % (1 << (maxP + 1)) === 0 && n >> (maxP + 1) > order) maxP++;
  const size = n >> maxP;
  let sums = new Float64Array(1 << maxP);
  for (let q = 0; q < sums.length; q++) {
    const a = q === 0 ? 0 : q * size - order;
    const e = (q + 1) * size - order;
    let s = 0;
    for (let i = a; i < e; i++) s += u[i];
    sums[q] = s;
  }
  let best = null;
  for (let p = maxP; p >= 0; p--) {
    const np = 1 << p;
    const sz = n >> p;
    const ks = new Array(np);
    let bits = 6;
    let rice2 = false;
    for (let q = 0; q < np; q++) {
      const r = riceK(sums[q], q === 0 ? sz - order : sz);
      ks[q] = r.k;
      bits += r.bits;
      if (r.k > 14) rice2 = true;
    }
    bits += np * (rice2 ? 5 : 4);
    if (!best || bits < best.bits) best = { p, ks, bits, rice2 };
    if (p) {
      const ns = new Float64Array(np >> 1);
      for (let q = 0; q < ns.length; q++) ns[q] = sums[2 * q] + sums[2 * q + 1];
      sums = ns;
    }
  }
  return best;
}

/** Cel mai ieftin subcadru: constant, fix (ordinul 0–4) sau eșantioanele așa cum sunt. */
function planSubframe(x, n, bps, sums) {
  let same = true;
  for (let i = 1; i < n; i++)
    if (x[i] !== x[0]) {
      same = false;
      break;
    }
  if (same) return { type: 'constant' };
  sums = sums || orderSums(x, n);
  let order = 0;
  for (let o = 1; o <= 4 && o < n; o++) if (sums[o] < sums[order]) order = o;
  const u = residual(x, n, order);
  const res = planResidual(u, n, order);
  return 8 + order * bps + res.bits < 8 + n * bps ? { type: 'fixed', order, u, res } : { type: 'verbatim' };
}

function writeSubframe(bw, x, n, bps, plan) {
  if (plan.type === 'constant') {
    bw.bits(0x00, 8);
    bw.signed(x[0], bps);
    return;
  }
  if (plan.type === 'verbatim') {
    bw.bits(0x02, 8);
    for (let i = 0; i < n; i++) bw.signed(x[i], bps);
    return;
  }
  const { order, u, res } = plan;
  bw.bits((0x08 | order) << 1, 8);
  for (let i = 0; i < order; i++) bw.signed(x[i], bps);
  bw.bits(res.rice2 ? 1 : 0, 2);
  bw.bits(res.p, 4);
  const parts = 1 << res.p;
  const size = n >> res.p;
  for (let q = 0; q < parts; q++) {
    const k = res.ks[q];
    bw.bits(k, res.rice2 ? 5 : 4);
    const a = q === 0 ? 0 : q * size - order;
    const e = (q + 1) * size - order;
    const d = 2 ** k;
    for (let i = a; i < e; i++) {
      const v = u[i];
      const hi = Math.floor(v / d);
      bw.unary(hi);
      if (k) bw.wide(v - hi * d, k);
    }
  }
}

// ---------------------------------------------------------------- cadrele
const RATE_CODE = { 88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10, 96000: 11 };
const SIZE_CODE = { 8: 1, 12: 2, 16: 4, 20: 5, 24: 6 };

/** Numărul cadrului, codat ca în UTF-8 (cum cere FLAC). */
export function utf8Number(n) {
  if (n < 0x80) return [n];
  const out = [0x80 | (n & 0x3f)];
  n = Math.floor(n / 64);
  let lead = 0xc0;
  let room = 0x1f;
  while (n > room) {
    out.unshift(0x80 | (n & 0x3f));
    n = Math.floor(n / 64);
    lead = 0x80 | (lead >> 1);
    room >>= 1;
  }
  out.unshift(lead | n);
  return out;
}

const MD5_AT = 26; // poziția amprentei MD5 în fișier: „fLaC” (4) + antetul blocului (4) + 18 octeți

export class FlacEncoder {
  constructor({ channels, sampleRate, bits, totalFrames }) {
    if (bits !== 16 && bits !== 24) throw new Error(_t('FLAC: doar 16 sau 24 de biți.'));
    this.nch = channels;
    this.sr = sampleRate;
    this.bps = bits;
    this.total = totalFrames;
    this.frame = 0;
    this.pend = Array.from({ length: channels }, () => new Int32Array(BLOCK));
    this.fill = 0;
    this.bw = new BitWriter(1 << 16);
    this.md5 = new Md5();
    this.raw = new Uint8Array(BLOCK * channels * (bits / 8));
    this.minFrame = Infinity;
    this.maxFrame = 0;
  }

  /** „fLaC” + STREAMINFO + un comentariu cu numele programului. */
  header() {
    const bw = new BitWriter(128);
    for (const c of 'fLaC') bw.bits(c.charCodeAt(0), 8);
    bw.bits(0, 1); // nu e ultimul bloc de metadate
    bw.bits(0, 7); // STREAMINFO
    bw.bits(34, 24);
    const bs = Math.min(BLOCK, Math.max(16, this.total));
    bw.bits(bs, 16);
    bw.bits(bs, 16);
    bw.bits(0, 24); // mărimea cadrelor: completată la final
    bw.bits(0, 24);
    bw.bits(this.sr, 20);
    bw.bits(this.nch - 1, 3);
    bw.bits(this.bps - 1, 5);
    bw.wide(this.total, 36);
    for (let i = 0; i < 16; i++) bw.bits(0, 8); // MD5: completat la final
    const vendor = 'Studio Master';
    bw.bits(1, 1); // ultimul bloc de metadate
    bw.bits(4, 7); // VORBIS_COMMENT
    bw.bits(4 + vendor.length + 4, 24);
    const le32 = (v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff].forEach((b) => bw.bits(b, 8));
    le32(vendor.length);
    for (const c of vendor) bw.bits(c.charCodeAt(0), 8);
    le32(0);
    return bw.bytes().slice();
  }

  /** Adaugă `n` cadre (un Int32Array pe canal) și întoarce cadrele FLAC terminate. */
  encode(ints, n) {
    const parts = [];
    let done = 0;
    while (done < n) {
      const take = Math.min(n - done, BLOCK - this.fill);
      for (let c = 0; c < this.nch; c++) this.pend[c].set(ints[c].subarray(done, done + take), this.fill);
      this.fill += take;
      done += take;
      if (this.fill === BLOCK) {
        parts.push(this.encodeFrame(this.pend, BLOCK));
        this.fill = 0;
      }
    }
    return join(parts);
  }

  finish() {
    if (!this.fill) return new Uint8Array(0);
    const out = this.encodeFrame(
      this.pend.map((p) => p.subarray(0, this.fill)),
      this.fill,
    );
    this.fill = 0;
    return out;
  }

  /** Ce se rescrie în antet după ce s-a terminat (MD5 și mărimile cadrelor). */
  patches() {
    const mn = this.frame ? this.minFrame : 0;
    const mx = this.maxFrame;
    const sizes = new Uint8Array([(mn >> 16) & 0xff, (mn >> 8) & 0xff, mn & 0xff, (mx >> 16) & 0xff, (mx >> 8) & 0xff, mx & 0xff]);
    return [
      { offset: 12, bytes: sizes },
      { offset: MD5_AT, bytes: this.md5.digest() },
    ];
  }

  hashFrame(chs, n) {
    const three = this.bps === 24;
    const raw = this.raw;
    let o = 0;
    for (let i = 0; i < n; i++)
      for (let c = 0; c < this.nch; c++) {
        const v = chs[c][i];
        raw[o++] = v & 0xff;
        raw[o++] = (v >> 8) & 0xff;
        if (three) raw[o++] = (v >> 16) & 0xff;
      }
    this.md5.update(raw.subarray(0, o));
  }

  encodeFrame(chs, n) {
    this.hashFrame(chs, n);
    const bps = this.bps;
    const bw = this.bw;
    bw.reset();
    let assign = this.nch - 1;
    let sigs = chs;
    let widths = chs.map(() => bps);
    let sums = chs.map(() => null);
    if (this.nch === 2) {
      // varianta stereo cea mai ieftină (estimată din sumele reziduurilor)
      const [L, R] = chs;
      const S = new Int32Array(n);
      const M = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        S[i] = L[i] - R[i];
        M[i] = (L[i] + R[i]) >> 1;
      }
      const sL = orderSums(L, n);
      const sR = orderSums(R, n);
      const sS = orderSums(S, n);
      const sM = orderSums(M, n);
      const cost = (s) => Math.min(...s);
      const opts = [
        [1, cost(sL) + cost(sR), [L, R], [bps, bps], [sL, sR]],
        [8, cost(sL) + cost(sS), [L, S], [bps, bps + 1], [sL, sS]],
        [9, cost(sS) + cost(sR), [S, R], [bps + 1, bps], [sS, sR]],
        [10, cost(sM) + cost(sS), [M, S], [bps, bps + 1], [sM, sS]],
      ];
      let best = opts[0];
      for (const o of opts) if (o[1] < best[1]) best = o;
      [assign, , sigs, widths, sums] = best;
    }
    const full = n === BLOCK;
    bw.bits(0xfff8, 16); // sincronizare + mărime fixă a blocurilor
    bw.bits(full ? 12 : 7, 4); // 12 = 4096; 7 = mărimea scrisă după numărul cadrului
    bw.bits(RATE_CODE[this.sr] || 0, 4);
    bw.bits(assign, 4);
    bw.bits(SIZE_CODE[bps], 3);
    bw.bits(0, 1);
    for (const b of utf8Number(this.frame)) bw.bits(b, 8);
    if (!full) bw.bits(n - 1, 16);
    bw.bits(crc8(bw.buf, 0, bw.pos), 8);
    for (let c = 0; c < sigs.length; c++) writeSubframe(bw, sigs[c], n, widths[c], planSubframe(sigs[c], n, widths[c], sums[c]));
    bw.align();
    const crc = crc16(bw.buf, 0, bw.pos);
    bw.bits(crc >> 8, 8);
    bw.bits(crc & 0xff, 8);
    this.frame++;
    const out = bw.bytes().slice();
    if (out.length < this.minFrame) this.minFrame = out.length;
    if (out.length > this.maxFrame) this.maxFrame = out.length;
    return out;
  }
}

function join(parts) {
  if (!parts.length) return new Uint8Array(0);
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
