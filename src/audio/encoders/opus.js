// Opus în container Ogg (.opus). Codarea o face Chromium (WebCodecs AudioEncoder, adică libopus);
// aici doar pregătim sunetul la 48 kHz și scriem paginile Ogg cu antetele OpusHead și OpusTags.
import { OggWriter } from './ogg.js';
import { _t } from '../../i18n.js';

export const OPUS_RATE = 48000; // Opus lucrează intern mereu la 48 kHz
export const OPUS_BITRATES = [64, 96, 128, 160, 192, 256];
const FRAME = 960; // 20 ms

export function opusAvailable() {
  return typeof AudioEncoder !== 'undefined' && typeof AudioData !== 'undefined';
}

const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));

function opusHead(channels, preSkip, inputRate) {
  const b = new Uint8Array(19);
  const v = new DataView(b.buffer);
  b.set(ascii('OpusHead'), 0);
  b[8] = 1;
  b[9] = channels;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, inputRate, true);
  v.setInt16(16, 0, true);
  b[18] = 0; // mono sau stereo
  return b;
}

function opusTags(vendor) {
  const vb = new TextEncoder().encode(vendor);
  const b = new Uint8Array(8 + 4 + vb.length + 4);
  const v = new DataView(b.buffer);
  b.set(ascii('OpusTags'), 0);
  v.setUint32(8, vb.length, true);
  b.set(vb, 12);
  v.setUint32(12 + vb.length, 0, true);
  return b;
}

export class OpusOggEncoder {
  /** channels: 1 sau 2; totalFrames: câte cadre (la 48 kHz) vor veni; inputRate: rata originală (informativ). */
  constructor({ channels, kbps = 128, totalFrames, inputRate = OPUS_RATE }) {
    if (!opusAvailable()) throw new Error(_t('Codarea Opus nu e disponibilă aici.'));
    this.nch = Math.min(2, channels);
    this.kbps = kbps;
    this.total = totalFrames;
    this.inputRate = inputRate;
    this.fed = 0;
    this.out = [];
    this.preSkip = 312;
    this.headDone = false;
    this.granule = 0;
    this.ogg = new OggWriter();
    this.error = null;
    this.waiters = [];
  }

  async init() {
    const config = { codec: 'opus', sampleRate: OPUS_RATE, numberOfChannels: this.nch, bitrate: this.kbps * 1000, opus: { frameDuration: 20000, complexity: 10, application: 'audio' } };
    const sup = await AudioEncoder.isConfigSupported(config);
    if (!sup.supported) throw new Error(_t('Setările Opus nu sunt acceptate.'));
    this.enc = new AudioEncoder({
      output: (chunk, meta) => this.onChunk(chunk, meta),
      error: (e) => {
        this.error = e;
        this.wake();
      },
    });
    this.enc.addEventListener('dequeue', () => this.wake());
    this.enc.configure(config);
  }

  wake() {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  onChunk(chunk, meta) {
    if (!this.headDone) {
      const d = meta && meta.decoderConfig && meta.decoderConfig.description;
      if (d) {
        const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
        if (u.length >= 12 && String.fromCharCode(...u.subarray(0, 8)) === 'OpusHead') this.preSkip = u[10] | (u[11] << 8);
      }
      this.out.push(this.ogg.page([opusHead(this.nch, this.preSkip, this.inputRate)], 0, { bos: true }));
      this.out.push(this.ogg.page([opusTags('Studio Master (libopus)')], 0));
      this.headDone = true;
    }
    const data = new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    this.granule += Math.round(((chunk.duration || 20000) * OPUS_RATE) / 1e6);
    // ultimul pachet adăugat rămâne mereu în pagina neterminată: la final ea primește poziția exactă
    const page = this.ogg.add(data, this.granule);
    if (page) this.out.push(page);
  }

  take() {
    if (this.error) throw this.error;
    const parts = this.out;
    this.out = [];
    return join(parts);
  }

  header() {
    return new Uint8Array(0); // antetele vin odată cu primul pachet (atunci aflăm pre-skip-ul exact)
  }

  /** chs: canale float la 48 kHz; n cadre de la `start`. */
  async encode(chs, n, start = 0) {
    if (this.error) throw this.error;
    if (n > 0) this.feed(chs, n, start);
    while (this.enc.encodeQueueSize > 2 && !this.error) await new Promise((r) => this.waiters.push(r));
    return this.take();
  }

  feed(chs, n, start) {
    const data = new Float32Array(n * this.nch);
    for (let c = 0; c < this.nch; c++) data.set(chs[Math.min(c, chs.length - 1)].subarray(start, start + n), c * n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: OPUS_RATE, numberOfFrames: n, numberOfChannels: this.nch, timestamp: Math.round((this.fed * 1e6) / OPUS_RATE), data });
    this.enc.encode(ad);
    ad.close();
    this.fed += n;
  }

  async finish() {
    // liniște la final cât întârzierea codecului (pre-skip), până la un cadru întreg: nu se pierde nimic din coadă
    const want = Math.ceil((this.fed + this.preSkip) / FRAME) * FRAME;
    if (want > this.fed) {
      const pad = want - this.fed;
      this.feed(
        Array.from({ length: this.nch }, () => new Float32Array(pad)),
        pad,
        0,
      );
    }
    await this.enc.flush();
    if (this.error) throw this.error;
    // poziția finală = pre-skip + lungimea reală: playerele taie exact liniștea adăugată
    const end = Math.min(this.granule, this.preSkip + this.total);
    const last = this.ogg.flush({ eos: true, granule: end });
    if (last) this.out.push(last);
    return this.take();
  }

  terminate() {
    try {
      if (this.enc && this.enc.state !== 'closed') this.enc.close();
    } catch {
      /* deja închis */
    }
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
