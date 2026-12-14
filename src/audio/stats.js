// Statistici despre un fișier sau o selecție (ca „Analyze → Statistics” din Cool Edit),
// plus loudness-ul integrat în LUFS (EBU R128 / ITU-R BS.1770), folosit azi la radio și podcast.

const CLIP_LEVEL = 0.9999; // eșantioane practic la limita de 100% (posibil distorsionate)
const RMS_WINDOW = 0.05; // secunde, ca în Cool Edit

/** Filtrul „K” din BS.1770 (raft înalt + trece-sus), calculat pentru orice rată de eșantionare. */
export function kWeighting(sr) {
  // etapa 1: raft înalt (~ +4 dB peste 1,7 kHz)
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  // etapa 2: trece-sus (~38 Hz)
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const hp = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

const CHUNK = 1 << 16;

/**
 * Loudness integrat (LUFS), cu porțile din BS.1770-4: blocuri de 400 ms suprapuse 75%,
 * prag absolut −70 LUFS și prag relativ −10 LU. Întoarce null dacă bucata e prea scurtă sau e liniște.
 * Filtrarea se face pe bucăți, fără copii mari în memorie (merge și pe emisiuni lungi).
 */
export async function integratedLoudness(channels, sr, tick = null) {
  const n = channels[0] ? channels[0].length : 0;
  const hop = Math.round(0.1 * sr);
  const block = 4 * hop;
  if (n < block) return null;
  const parts = Math.floor(n / hop);
  const nb = parts - 3;
  const ps = new Float64Array(parts); // suma pătratelor (filtrate, toate canalele) pe bucăți de 100 ms
  const [f1, f2] = kWeighting(sr);
  const total = channels.length * n;
  let done = 0;
  for (const x of channels) {
    let a1 = 0, a2 = 0, a3 = 0, a4 = 0; // starea filtrului 1 (x1, x2, y1, y2)
    let b1 = 0, b2 = 0, b3 = 0, b4 = 0; // starea filtrului 2
    const end = parts * hop;
    for (let c0 = 0; c0 < end; c0 += CHUNK) {
      const c1 = Math.min(end, c0 + CHUNK);
      for (let i = c0; i < c1; i++) {
        const v = x[i];
        const y = f1.b0 * v + f1.b1 * a1 + f1.b2 * a2 - f1.a1 * a3 - f1.a2 * a4;
        a2 = a1;
        a1 = v;
        a4 = a3;
        a3 = y;
        const z = y - 2 * b1 + b2 - f2.a1 * b3 - f2.a2 * b4;
        b2 = b1;
        b1 = y;
        b4 = b3;
        b3 = z;
        ps[(i / hop) | 0] += z * z;
      }
      done += c1 - c0;
      if (tick) await tick(done / total);
    }
  }
  const power = new Float64Array(nb);
  for (let j = 0; j < nb; j++) power[j] = (ps[j] + ps[j + 1] + ps[j + 2] + ps[j + 3]) / block;
  const lk = (z) => -0.691 + 10 * Math.log10(z);
  const gate = (thr) => {
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < nb; j++) {
      if (power[j] > 0 && lk(power[j]) > thr) {
        sum += power[j];
        cnt++;
      }
    }
    return cnt ? sum / cnt : 0;
  };
  const abs = gate(-70);
  if (!abs) return null;
  const rel = gate(lk(abs) - 10);
  return rel ? lk(rel) : null;
}

/**
 * Statistici pe canale pentru [a, b): vârf, valori minime/maxime, eșantioane la limită,
 * decalaj DC, RMS mediu/minim/maxim (ferestre de 50 ms) și loudness-ul integrat.
 */
export async function computeStats(buf, a = 0, b = buf.length, tick = null) {
  const sr = buf.sampleRate;
  const s = Math.max(0, Math.min(a, b));
  const e = Math.min(buf.length, Math.max(a, b));
  const n = e - s;
  const win = Math.max(1, Math.round(RMS_WINDOW * sr));
  const chans = [];
  for (let c = 0; c < buf.channels.length; c++) {
    const x = buf.channels[c];
    let mn = 0;
    let mx = 0;
    let sum = 0;
    let sq = 0;
    let clipped = 0;
    let wMin = Infinity;
    let wMax = 0;
    for (let w0 = s; w0 < e; w0 += win) {
      const w1 = Math.min(e, w0 + win);
      let wq = 0;
      for (let i = w0; i < w1; i++) {
        const v = x[i];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
        if (v >= CLIP_LEVEL || v <= -CLIP_LEVEL) clipped++;
        sum += v;
        wq += v * v;
      }
      sq += wq;
      if (w1 - w0 === win || w0 === s) {
        const r = Math.sqrt(wq / (w1 - w0));
        if (r < wMin) wMin = r;
        if (r > wMax) wMax = r;
      }
    }
    chans.push({
      min: mn,
      max: mx,
      peak: Math.max(-mn, mx),
      clipped,
      dc: n ? sum / n : 0,
      rms: n ? Math.sqrt(sq / n) : 0,
      rmsMin: isFinite(wMin) ? wMin : 0,
      rmsMax: wMax,
    });
    if (tick) await tick(((c + 1) / buf.channels.length) * 0.3);
  }
  const part = buf.channels.map((ch) => ch.subarray(s, e));
  const lufs = await integratedLoudness(part, sr, tick ? (f) => tick(0.3 + 0.7 * f) : null);
  return { frames: n, sampleRate: sr, channels: chans, lufs };
}

export const toDb = (v) => (v > 0 ? 20 * Math.log10(v) : -Infinity);
