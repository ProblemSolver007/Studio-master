// Egalizatorul cu 3 benzi de pe fiecare pistă din Multitrack: joase (raft), medii (clopot), înalte (raft).
// Aceleași filtre (formulele RBJ, ca în efectul „Egalizator parametric”) sunt folosite la redare
// (IIRFilterNode, cu exact acești coeficienți) și la export (mixer.js), deci se aude identic.

import { biquad } from './fx/filters.js';
import { _t } from '../i18n.js';

export const EQ_DEFAULTS = Object.freeze({ on: true, low: 0, mid: 0, high: 0, lowHz: 120, midHz: 1500, highHz: 8000, midQ: 0.8 });
export const EQ_LIMITS = Object.freeze({ low: [-15, 15], mid: [-15, 15], high: [-15, 15], lowHz: [40, 400], midHz: [200, 6000], highHz: [2000, 16000] });

export const EQ_PRESETS = [
  [_t('Plat (fără schimbări)'), { low: 0, mid: 0, high: 0, lowHz: 120, midHz: 1500, highHz: 8000 }],
  [_t('Voce mai clară'), { low: -4, mid: 2, high: 3, lowHz: 120, midHz: 3000, highHz: 9000 }],
  [_t('Voce mai caldă'), { low: 3, mid: -1, high: -1, lowHz: 180, midHz: 1500, highHz: 8000 }],
  [_t('Fără huruit (scoate basul de jos)'), { low: -12, mid: 0, high: 0, lowHz: 90, midHz: 1500, highHz: 8000 }],
  [_t('Muzică sub voce (face loc vocii)'), { low: 0, mid: -5, high: -1, lowHz: 120, midHz: 2000, highHz: 8000 }],
  [_t('Telefon / sunet îngust'), { low: -15, mid: 6, high: -15, lowHz: 300, midHz: 1500, highHz: 3500 }],
];

export function eqSettings(eq) {
  const out = { ...EQ_DEFAULTS, ...(eq || {}) };
  for (const [k, [lo, hi]] of Object.entries(EQ_LIMITS)) {
    const v = Number(out[k]);
    out[k] = Math.min(hi, Math.max(lo, isFinite(v) ? v : EQ_DEFAULTS[k]));
  }
  out.on = !!out.on;
  return out;
}

/** Pista are egalizator pornit și cel puțin o bandă schimbată. */
export const hasEq = (track) => !!(track && track.eq && track.eq.on && (track.eq.low || track.eq.mid || track.eq.high));

/** Filtrele active (doar benzile schimbate), cu coeficienții normalizați {b0, b1, b2, a1, a2}. */
export function eqStages(eq, sr) {
  const e = eqSettings(eq);
  const st = [];
  if (e.low) st.push(biquad('lowshelf', e.lowHz, sr, Math.SQRT1_2, e.low));
  if (e.mid) st.push(biquad('peaking', e.midHz, sr, e.midQ, e.mid));
  if (e.high) st.push(biquad('highshelf', e.highHz, sr, Math.SQRT1_2, e.high));
  return st;
}

/** Starea filtrelor pentru stânga și dreapta (continuă de la un bloc la următorul la export). */
export function eqState(stages) {
  return stages.map(() => [new Float64Array(2), new Float64Array(2)]);
}

/** Aplică filtrele pe loc pe L și R (forma directă II transpusă, în precizie dublă). */
export function processEq(stages, state, L, R, n) {
  for (let s = 0; s < stages.length; s++) {
    const { b0, b1, b2, a1, a2 } = stages[s];
    for (let c = 0; c < 2; c++) {
      const x = c ? R : L;
      const z = state[s][c];
      let z1 = z[0];
      let z2 = z[1];
      for (let i = 0; i < n; i++) {
        const xi = x[i];
        const y = b0 * xi + z1;
        z1 = b1 * xi - a1 * y + z2;
        z2 = b2 * xi - a2 * y;
        x[i] = y;
      }
      z[0] = z1;
      z[1] = z2;
    }
  }
}

/** Răspunsul în frecvență (dB) al egalizatorului, pentru desenul din fereastra lui. */
export function eqResponseDb(eq, sr, hz) {
  let mag = 1;
  const w = (2 * Math.PI * hz) / sr;
  const c1 = Math.cos(w);
  const s1 = Math.sin(w);
  const c2 = Math.cos(2 * w);
  const s2 = Math.sin(2 * w);
  for (const { b0, b1, b2, a1, a2 } of eqStages(eq, sr)) {
    const nr = b0 + b1 * c1 + b2 * c2;
    const ni = -(b1 * s1 + b2 * s2);
    const dr = 1 + a1 * c1 + a2 * c2;
    const di = -(a1 * s1 + a2 * s2);
    mag *= Math.hypot(nr, ni) / Math.hypot(dr, di);
  }
  return 20 * Math.log10(mag);
}
