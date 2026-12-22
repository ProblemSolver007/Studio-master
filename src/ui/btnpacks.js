// Pachetele de butoane (1.53): cum arată butoanele din bara de sus și cele de redare. Toate sunt desenate de noi
// (aceleași iconițe ale programului, altfel desenate și încadrate); „în stilul …” e doar o amintire, scrisă mic.
// Aspectul e în CSS (renderer/styles.css, „pachetele de butoane”); aici: lista, setările și miniaturile din Setări.
import { _t } from '../i18n.js';
import { h, btn } from './dom.js';

export const BTN_PACKS = {
  default: { name: _t('Implicit'), sub: _t('ca până acum') },
  thin: { name: _t('Contur subțire'), sub: _t('linii fine') },
  bold: { name: _t('Gros'), sub: _t('linii groase, se văd de departe') },
  filled: { name: _t('Plin'), sub: _t('iconițe umplute') },
  duo: { name: _t('Două tonuri'), sub: _t('contur și umplere în culoarea temei') },
  color: { name: _t('Colorat'), sub: _t('fiecare iconiță în culoarea ei') },
  bevel: { name: _t('Clasic 3D'), sub: _t('în stilul programelor de birou din anii ’90') },
  gloss: { name: _t('Lucios'), sub: _t('în stilul anilor 2000') },
  tiles: { name: _t('Plăcuțe colorate'), sub: _t('butoane pline, în culori') },
  neon: { name: _t('Neon'), sub: _t('contur care luminează') },
  round: { name: _t('Rotunde'), sub: _t('în stilul aparatelor hi-fi') },
  metal: { name: _t('Metal'), sub: _t('în stilul aparatelor de studio') },
  sketch: { name: _t('Schiță'), sub: _t('desenat de mână') },
  pixel: { name: _t('Pixeli'), sub: _t('în stilul jocurilor vechi') },
  pastel: { name: _t('Pastel'), sub: _t('culori blânde') },
  contrast: { name: _t('Contrast mare'), sub: _t('se văd ușor') },
  wood: { name: _t('Lemn'), sub: _t('în stilul aparatelor de epocă') },
};

/** Cheia unui pachet (necunoscut → implicit). */
export const btnPackKey = (k) => (k && BTN_PACKS[k] ? k : 'default');

/**
 * Pune aspectul butoanelor pe <html>, din setările de aspect `s`:
 * btnPack (bara de sus), btnPackTp (butoanele de redare; gol = ca bara de sus), btnSize (small | normal | large),
 * btnColors (pack | theme), btnLabels (on | off).
 */
export function applyBtnLook(s = {}) {
  const root = document.documentElement;
  const set = (k, v) => (v ? (root.dataset[k] = v) : delete root.dataset[k]);
  const top = btnPackKey(s.btnPack);
  const tp = s.btnPackTp ? btnPackKey(s.btnPackTp) : top;
  set('btnpack', top === 'default' ? '' : top);
  set('btnpacktp', tp === 'default' ? '' : tp);
  set('btnsize', s.btnSize === 'small' || s.btnSize === 'large' ? s.btnSize : '');
  set('btncolors', s.btnColors === 'theme' ? 'theme' : '');
  set('btnlabels', s.btnLabels === 'off' ? 'off' : '');
}

/** Miniatura unui pachet: câteva butoane adevărate (cu text și fără), în aspectul lui. */
export function btnPackPreview(key) {
  const noop = () => {};
  return h(
    'div',
    { class: 'bp-prev', 'data-btnpack': key === 'default' ? null : key, 'aria-hidden': 'true' },
    btn('folder', _t('Deschide'), noop),
    btn('save', null, noop),
    btn('cut', null, noop),
    btn('amp', null, noop),
    btn('zoomin', null, noop),
    btn('stop', null, noop, { class: 'transport-stop' }),
    btn('play', null, noop, { class: 'transport-play' }),
    btn('rec', null, noop, { class: 'rec-btn' }),
  );
}
