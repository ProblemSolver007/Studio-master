// Ajutoare comune pentru efecte: progres, anulare, conversii.

import { _t } from '../../i18n.js';
export const dbToGain = (db) => Math.pow(10, db / 20);

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * Întoarce o funcție `tick(frac)` care raportează progresul și lasă interfața să respire
 * (cel mult o dată la ~40 ms), ca fereastra să nu înghețe la fișiere lungi.
 */
export function makeTicker(onProgress, signal) {
  let last = now();
  return async (frac) => {
    if (signal && signal.aborted) throw new DOMException(_t('Anulat'), 'AbortError');
    const t = now();
    if (t - last > 40) {
      last = t;
      if (onProgress) onProgress(Math.max(0, Math.min(1, frac)));
      await new Promise((r) => setTimeout(r, 0));
    }
  };
}

/** Un ticker care nu face nimic (pentru teste și bucăți scurte). */
export const noTick = async () => {};

/** Ticker pentru o parte dintr-o lucrare: frac local [0,1] -> [from, to]. */
export const subTick = (tick, from, to) => (f) => tick(from + (to - from) * f);
