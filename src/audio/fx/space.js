// Ecou și reverb.

export async function echo(chs, sr, { delay = 300, feedback = 40, mix = 35 }, tick) {
  const n = chs[0].length;
  const D = Math.max(1, Math.round((delay / 1000) * sr));
  const fb = Math.min(0.95, Math.max(0, feedback / 100));
  const wet = Math.max(0, mix / 100);
  const dry = 1 - wet * 0.5;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const x = chs[c];
    const d = new Float32Array(n); // semnalul de ecou
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const j = i - D;
      if (j >= 0) d[i] = x[j] + fb * d[j];
      y[i] = dry * x[i] + wet * d[i];
      if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
    }
    out.push(y);
  }
  return out;
}

// Reverb după modelul clasic „Freeverb” (8 filtre pieptene + 4 trece-tot pe canal).
const COMBS = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
const ALLPASSES = [556, 441, 341, 225];
const SPREAD = 23;

export async function reverb(chs, sr, { room = 60, damping = 50, mix = 25, width = 100 }, tick) {
  const n = chs[0].length;
  const scale = sr / 44100;
  const fb = 0.7 + 0.28 * (room / 100);
  const damp = 0.4 * (damping / 100);
  const wet = (mix / 100) * 3;
  const dry = 1 - (mix / 100) * 0.6;
  const w = width / 100;
  const sides = chs.length >= 2 ? 2 : 1;
  const wetCh = [];
  for (let side = 0; side < sides; side++) {
    const off = side * SPREAD;
    const combs = COMBS.map((len) => ({ buf: new Float32Array(Math.round((len + off) * scale)), i: 0, store: 0 }));
    const aps = ALLPASSES.map((len) => ({ buf: new Float32Array(Math.round((len + off) * scale)), i: 0 }));
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let input = 0;
      for (let c = 0; c < chs.length; c++) input += chs[c][i];
      input = (input / chs.length) * 0.015 * 2;
      let acc = 0;
      for (const cb of combs) {
        const o = cb.buf[cb.i];
        cb.store = o * (1 - damp) + cb.store * damp;
        cb.buf[cb.i] = input + cb.store * fb;
        if (++cb.i >= cb.buf.length) cb.i = 0;
        acc += o;
      }
      for (const ap of aps) {
        const b = ap.buf[ap.i];
        const o = -acc + b;
        ap.buf[ap.i] = acc + b * 0.5;
        if (++ap.i >= ap.buf.length) ap.i = 0;
        acc = o;
      }
      y[i] = acc;
      if ((i & 0x3ffff) === 0) await tick((side + i / n) / sides);
    }
    wetCh.push(y);
  }
  if (chs.length === 1) {
    const x = chs[0];
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = dry * x[i] + wet * wetCh[0][i];
    return [y];
  }
  const wet1 = wet * (w / 2 + 0.5);
  const wet2 = wet * ((1 - w) / 2);
  const [L, R] = wetCh;
  return chs.map((x, c) => {
    const y = new Float32Array(n);
    const a = c === 0 ? L : R;
    const b = c === 0 ? R : L;
    for (let i = 0; i < n; i++) y[i] = dry * x[i] + wet1 * a[i] + wet2 * b[i];
    return y;
  });
}
