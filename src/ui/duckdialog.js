// Fereastra „Ducking automat” a unei piste din Multitrack.

import { h, modal } from './dom.js';
import { slider } from './fxdialog.js';
import { DUCK_DEFAULTS, DUCK_LIMITS, duckSettings, keyLevels, duckSummary } from '../audio/ducking.js';
import { formatTime } from '../audio/util.js';
import { _t } from '../i18n.js';

const PRESETS = [
  [_t('Voce peste muzică (implicit)'), { depthDb: -12, thresholdDb: -40, attackMs: 300, releaseMs: 800, holdMs: 500 }],
  [_t('Coborâre discretă'), { depthDb: -6, thresholdDb: -40, attackMs: 400, releaseMs: 1200, holdMs: 800 }],
  [_t('Coborâre puternică (muzica abia se aude)'), { depthDb: -20, thresholdDb: -40, attackMs: 250, releaseMs: 900, holdMs: 600 }],
  [_t('Rapidă (reacționează la fiecare frază)'), { depthDb: -12, thresholdDb: -38, attackMs: 120, releaseMs: 400, holdMs: 250 }],
];

/**
 * Întoarce {action: 'apply' | 'bake' | 'off', duck} sau null (Renunță).
 * „bake” = transformă curba în puncte pe liniile verzi de volum ale clipurilor (1.16), ca să poată fi ajustată de mână.
 */
export async function duckDialog({ project, track, others }) {
  const prev = track.duck && others.some((t) => t.id === track.duck.key) ? track.duck : null;
  // pista-cheie implicită: prima care pare voce după nume, altfel prima pistă
  const guess = others.find((t) => /voce|voice|vocal|speech|narr|vorb|crainic|prezent|interviu|mic/i.test(t.name)) || others[0];
  const d = duckSettings({ ...DUCK_DEFAULTS, ...(prev || {}), on: true, key: prev ? prev.key : guess.id });

  const keySel = h('select', { class: 'input', 'data-role': 'duck-key' }, ...others.map((t) => h('option', { value: t.id, selected: t.id === d.key || null }, t.name)));
  const levelsCache = new Map();
  const levelsOf = (id) => {
    if (!levelsCache.has(id)) levelsCache.set(id, keyLevels(project, project.tracks.find((t) => t.id === id)));
    return levelsCache.get(id);
  };
  const info = h('p', { class: 'duck-info', 'data-role': 'duck-info' });
  const update = () => {
    const s = duckSummary(levelsOf(d.key), d);
    const keyName = (others.find((t) => t.id === d.key) || {}).name || '';
    if (!s.parts) {
      info.textContent = _t("Pe pista „{0}” nu se aude nimic peste prag, deci „{1}” nu coboară. Încearcă un prag mai mic.", keyName, track.name);
      info.classList.add('warn');
    } else {
      info.classList.remove('warn');
      const n = s.parts;
      info.textContent = _t("Pe „{0}” am găsit {1} {2} de vorbire, deci „{3}” coboară de {4} {5}, în total {6}.", keyName, n, n === 1 ? _t('fragment') : _t('fragmente'), track.name, n, n === 1 ? _t('dată') : _t('ori'), formatTime(s.downSeconds, false));
    }
  };
  keySel.addEventListener('change', () => {
    d.key = keySel.value;
    update();
  });

  const pct = (db) => `${db.toFixed(0).replace('-', '−')} dB (${Math.round(100 * Math.pow(10, db / 20))}%)`;
  const defs = [
    { id: 'depthDb', label: _t('Cât coboară'), step: 1, def: DUCK_DEFAULTS.depthDb, fmt: pct },
    { id: 'thresholdDb', label: _t('Prag (peste = se vorbește)'), step: 1, def: DUCK_DEFAULTS.thresholdDb, unit: ' dB' },
    { id: 'attackMs', label: _t('Coborâre în'), step: 10, def: DUCK_DEFAULTS.attackMs, unit: ' ms', log: true },
    { id: 'releaseMs', label: _t('Revenire în'), step: 10, def: DUCK_DEFAULTS.releaseMs, unit: ' ms', log: true },
    { id: 'holdMs', label: _t('Rămâne jos în pauze de'), step: 50, def: DUCK_DEFAULTS.holdMs, unit: ' ms' },
  ].map((x) => ({ ...x, min: DUCK_LIMITS[x.id][0], max: DUCK_LIMITS[x.id][1] }));
  // glisorul logaritmic nu poate porni de la 0; „hold” poate fi 0, deci e liniar
  const controls = {};
  const rows = defs.map((def) => {
    const c = slider(def, d[def.id], (v) => {
      d[def.id] = v;
      update();
    });
    controls[def.id] = c;
    return c.row;
  });

  for (const def of defs) controls[def.id].row.querySelector('input').dataset.role = `duck-${def.id}`; // pentru „Ce face?” și turul
  const preset = h('select', { class: 'input', 'data-role': 'duck-preset' }, h('option', { value: '' }, _t('— alege —')), ...PRESETS.map(([name], i) => h('option', { value: String(i) }, name)));
  preset.addEventListener('change', () => {
    const p = PRESETS[Number(preset.value)];
    if (!p) return;
    for (const [k, v] of Object.entries(p[1])) controls[k].set(v);
    update();
  });

  update();
  const body = h(
    'div',
    { class: 'form fx-form duck-form' },
    h('p', { class: 'muted' }, _t("„{0}” coboară singură cât timp se aude pista aleasă (de exemplu vocea) și revine în pauze. Fișierele nu se modifică: e ca o automatizare a volumului, calculată din voce.", track.name)),
    h('label', { class: 'fx-row' }, h('span', { class: 'fx-label' }, _t('Coboară când vorbește')), keySel),
    h('label', { class: 'fx-row fx-preset' }, h('span', { class: 'fx-label' }, _t('Presetări')), preset),
    ...rows,
    info,
    h('p', { class: 'muted small' }, _t('Contează doar sunetul de pe pista aleasă, nu Mute/Solo: poți asculta muzica singură (S) exact cum va suna. Muzica începe să coboare puțin înainte de voce, ca primul cuvânt să fie clar.')),
  );
  const buttons = [
    prev && prev.on ? { label: _t('Oprește ducking-ul'), value: 'off', left: true, danger: true, role: 'duck-off' } : null,
    { label: _t('Transformă în puncte pe clipuri'), value: 'bake', left: true, role: 'duck-bake' },
    { label: _t('Renunță'), value: null },
    { label: prev && prev.on ? _t('Aplică') : _t('Pornește ducking-ul'), value: 'apply', primary: true, role: 'duck-apply' },
  ].filter(Boolean);
  const v = await modal({ title: _t("Ducking automat — {0}", track.name), body, buttons, className: 'fx-modal duck-modal' });
  if (!v) return null;
  if (v === 'off') return { action: 'off', duck: { ...(track.duck || d), on: false } };
  return { action: v, duck: duckSettings(d) };
}
