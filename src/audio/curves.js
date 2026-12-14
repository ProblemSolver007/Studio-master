// Curbele fade-urilor (ca în Cool Edit: liniar, logaritmic, sinus).
// fadeGain(curba, x): x = cât din fade s-a parcurs, de la liniște (0) la volum întreg (1).
// La fade out se folosește aceeași funcție, cu x = cât a mai rămas până la liniște.
// Aceleași formule se folosesc la redare (player.js), la export (mixer.js) și în Editor (editops.js).

import { _t } from '../i18n.js';
export const CURVES = ['lin', 'exp', 'log', 'sin'];

// 30 dB de „pantă”: sună uniform pentru ureche (ca un fader tras cu mâna)
const K = 1.5;
const KD = Math.pow(10, K) - 1;

export function fadeGain(curve, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  switch (curve) {
    case 'exp':
      return (Math.pow(10, K * x) - 1) / KD;
    case 'log':
      return 1 - (Math.pow(10, K * (1 - x)) - 1) / KD;
    case 'sin':
      return 0.5 - 0.5 * Math.cos(Math.PI * x);
    default:
      return x;
  }
}

/** Numele curbei, după ce se aude, separat pentru fade in și fade out. */
export function curveLabel(curve, dir) {
  const inn = dir === 'in';
  switch (curve) {
    case 'exp':
      return inn ? _t('Lentă la început (sună natural)') : _t('Rapidă la început (sună natural)');
    case 'log':
      return inn ? _t('Rapidă la început') : _t('Lentă la început');
    case 'sin':
      return _t('În S (lină la ambele capete)');
    default:
      return _t('Liniară');
  }
}

export const isCurve = (c) => CURVES.includes(c);

/**
 * Valorile curbei pentru Web Audio (setValueCurveAtTime), de la x0 la x1 (parcurs liniar în timp).
 * `scale` = câștigul clipului. Între puncte, Web Audio interpolează liniar; cu 1024 de puncte diferența
 * față de formula exactă din mixer e sub 0,00002.
 */
export function curveValues(curve, x0, x1, scale = 1, n = 1024) {
  const out = new Float32Array(n);
  for (let k = 0; k < n; k++) out[k] = scale * fadeGain(curve, x0 + ((x1 - x0) * k) / (n - 1));
  return out;
}
