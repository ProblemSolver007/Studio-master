// Formatul înregistrărilor și al fișierelor convertite (1.29): canalele și rata. Funcții pure (testate în v129).

import { resampleAll } from './resample.js';

const energy = (x) => {
  let s = 0;
  for (let i = 0; i < x.length; i += 4) s += x[i] * x[i];
  return s;
};

/**
 * Aduce canalele la `n` (1 sau 2). La mono: dacă un canal e practic gol (sub 1% din energia celuilalt — un microfon
 * pe o singură intrare), se păstrează cel cu sunet; altfel media lor. La stereo dintr-un mono: același sunet în ambele.
 */
export function toChannels(chs, n) {
  if (n === 1) {
    if (chs.length === 1) return chs;
    const [L, R] = chs;
    const eL = energy(L);
    const eR = energy(R);
    if (eR < eL * 0.01) return [L];
    if (eL < eR * 0.01) return [R];
    const m = new Float32Array(L.length);
    for (let i = 0; i < m.length; i++) m[i] = (L[i] + R[i]) / 2;
    return [m];
  }
  if (chs.length === 1) return [chs[0], chs[0].slice()];
  return chs.slice(0, 2);
}

/** Un fișier mono pus în stereo: în mijloc (la fel pe ambele), doar în stânga sau doar în dreapta. */
export function placeMono(chs, where = 'center') {
  if (chs.length !== 1 || where === 'center') return chs;
  const z = new Float32Array(chs[0].length);
  return where === 'left' ? [chs[0], z] : [z, chs[0]];
}

/** Înregistrarea (la rata `sr`) adusă la formatul ales {rate, channels}: {sampleRate, length, channels}. */
export function convertRecording(chs, sr, { rate = sr, channels = 2 } = {}) {
  let out = toChannels(chs, channels);
  if (rate !== sr) out = resampleAll(out, sr, rate);
  return { sampleRate: rate, length: out[0].length, channels: out };
}
