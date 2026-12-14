// Paginile Ogg (containerul pentru Opus): pachetele se adună în pagini, fiecare cu suma ei de control.

const CRC = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  CRC[i] = r >>> 0;
}
export function oggCrc(b) {
  let c = 0;
  for (let i = 0; i < b.length; i++) c = ((c << 8) ^ CRC[((c >>> 24) ^ b[i]) & 0xff]) >>> 0;
  return c;
}

export class OggWriter {
  constructor(serial = 0x53544d31) {
    this.serial = serial >>> 0;
    this.seq = 0;
    this.packets = [];
    this.segments = 0;
    this.first = true;
  }

  /** O pagină din pachetele date. granule = poziția (în eșantioane) la finalul ultimului pachet. */
  page(packets, granule, { bos = false, eos = false } = {}) {
    const lace = [];
    for (const p of packets) {
      let n = p.length;
      while (n >= 255) {
        lace.push(255);
        n -= 255;
      }
      lace.push(n);
    }
    const bodyLen = packets.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(27 + lace.length + bodyLen);
    const v = new DataView(out.buffer);
    out.set([0x4f, 0x67, 0x67, 0x53], 0); // „OggS”
    out[4] = 0;
    out[5] = (bos ? 2 : 0) | (eos ? 4 : 0);
    v.setUint32(6, granule % 2 ** 32, true);
    v.setUint32(10, Math.floor(granule / 2 ** 32), true);
    v.setUint32(14, this.serial, true);
    v.setUint32(18, this.seq++, true);
    out[26] = lace.length;
    out.set(lace, 27);
    let o = 27 + lace.length;
    for (const p of packets) {
      out.set(p, o);
      o += p.length;
    }
    v.setUint32(22, oggCrc(out), true);
    return out;
  }

  /** Adaugă un pachet audio; întoarce o pagină când s-a umplut (altfel null). */
  add(packet, granule) {
    const segs = Math.floor(packet.length / 255) + 1;
    let out = null;
    if (this.packets.length && (this.segments + segs > 255 || this.packets.length >= 50)) out = this.flush();
    this.packets.push(packet);
    this.segments += segs;
    this.granule = granule;
    return out;
  }

  /** Pagina cu pachetele rămase. `granule` (opțional) o înlocuiește pe cea a ultimului pachet. */
  flush({ eos = false, granule = null } = {}) {
    if (!this.packets.length && !eos) return null;
    const out = this.page(this.packets, granule ?? this.granule ?? 0, { eos });
    this.packets = [];
    this.segments = 0;
    return out;
  }
}
