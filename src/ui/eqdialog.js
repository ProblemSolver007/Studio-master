// Fereastra „Egalizator” a unei piste din Multitrack (3 benzi), cu curba desenată și ascultare pe loc.

import { h, modal, fitCanvas, css } from './dom.js';
import { slider } from './fxdialog.js';
import { EQ_DEFAULTS, EQ_LIMITS, EQ_PRESETS, eqSettings, eqResponseDb } from '../audio/trackeq.js';
import { _t, dec } from '../i18n.js';

const W = 560;
const H = 170;
const FMIN = 20;
const FMAX = 20000;

/**
 * Întoarce setările noi ale egalizatorului sau null (Renunță).
 * onChange(eq) se cheamă la fiecare mișcare, ca pista să se audă imediat cu noile setări.
 */
export async function eqDialog({ track, sampleRate, onChange }) {
  const e = eqSettings({ ...EQ_DEFAULTS, ...(track.eq || {}), on: true });
  const canvas = h('canvas', { class: 'eq-canvas', 'data-role': 'eq-canvas', 'aria-label': _t('Curba egalizatorului') });
  const X = (f) => (Math.log(f / FMIN) / Math.log(FMAX / FMIN)) * W;
  const Y = (db) => H / 2 - (db / 18) * (H / 2 - 8);
  const paint = () => {
    const ctx = fitCanvas(canvas, W, H);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, W, H);
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000]) {
      const x = Math.round(X(f)) + 0.5;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(x, 0, 1, H);
      ctx.fillStyle = css('--text-muted');
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 3, H - 13);
    }
    for (const d of [-12, -6, 0, 6, 12]) {
      const y = Math.round(Y(d)) + 0.5;
      ctx.fillStyle = d === 0 ? css('--line-strong') : css('--grid');
      ctx.fillRect(0, y, W, 1);
      ctx.fillStyle = css('--text-muted');
      ctx.fillText(`${d > 0 ? '+' : ''}${d}`.replace('-', '−'), 4, y + 2);
    }
    ctx.beginPath();
    for (let x = 0; x <= W; x += 2) {
      const f = FMIN * Math.pow(FMAX / FMIN, x / W);
      const y = Y(e.on ? eqResponseDb(e, sampleRate, f) : 0);
      if (x) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    }
    ctx.strokeStyle = track.color || css('--accent');
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.lineTo(W, Y(0));
    ctx.lineTo(0, Y(0));
    ctx.closePath();
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = track.color || css('--accent');
    ctx.fill();
    ctx.globalAlpha = 1;
  };
  const changed = () => {
    paint();
    onChange({ ...e });
  };
  const dbFmt = (v) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', dec())} dB`.replace('-', '−');
  const hzFmt = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 1 : 2).replace('.', dec())} kHz` : `${Math.round(v)} Hz`);
  const defs = [
    { id: 'low', label: _t('Joase (bas)'), step: 0.5, def: 0, fmt: dbFmt },
    { id: 'lowHz', label: _t('… sub frecvența'), step: 5, def: EQ_DEFAULTS.lowHz, fmt: hzFmt, log: true },
    { id: 'mid', label: _t('Medii'), step: 0.5, def: 0, fmt: dbFmt },
    { id: 'midHz', label: _t('… în jurul a'), step: 10, def: EQ_DEFAULTS.midHz, fmt: hzFmt, log: true },
    { id: 'high', label: _t('Înalte'), step: 0.5, def: 0, fmt: dbFmt },
    { id: 'highHz', label: _t('… peste frecvența'), step: 50, def: EQ_DEFAULTS.highHz, fmt: hzFmt, log: true },
  ].map((d) => ({ ...d, min: EQ_LIMITS[d.id][0], max: EQ_LIMITS[d.id][1] }));
  const controls = {};
  const rows = defs.map((d) => {
    const c = slider(d, e[d.id], (v) => {
      e[d.id] = v;
      changed();
    });
    controls[d.id] = c;
    return c.row;
  });
  const onBox = h('input', { type: 'checkbox', checked: true, 'data-role': 'eq-on' });
  onBox.addEventListener('change', () => {
    e.on = onBox.checked;
    changed();
  });
  const preset = h('select', { class: 'input', 'data-role': 'eq-preset' }, h('option', { value: '' }, _t('— alege —')), ...EQ_PRESETS.map(([name], i) => h('option', { value: String(i) }, name)));
  preset.addEventListener('change', () => {
    const p = EQ_PRESETS[Number(preset.value)];
    if (!p) return;
    for (const [k, v] of Object.entries(p[1])) {
      e[k] = v;
      controls[k].set(v);
    }
    changed();
  });
  setTimeout(paint, 0);
  const v = await modal({
    title: _t("Egalizator — {0}", track.name),
    wide: true,
    className: 'fx-modal eq-modal',
    body: h(
      'div',
      { class: 'form fx-form' },
      h('p', { class: 'muted' }, _t('Trei benzi pentru toată pista: joase, medii și înalte. Fișierele nu se modifică. Dacă pista se redă, auzi schimbările imediat.')),
      canvas,
      h('label', { class: 'check' }, onBox, h('span', {}, _t('Egalizator pornit (debifează ca să compari cu sunetul original)'))),
      h('label', { class: 'fx-row fx-preset' }, h('span', { class: 'fx-label' }, _t('Presetări')), preset),
      ...rows,
    ),
    buttons: [
      { label: _t('Plat'), left: true, role: 'eq-flat', action: () => {
        for (const k of ['low', 'mid', 'high']) {
          e[k] = 0;
          controls[k].set(0);
        }
        changed();
      } },
      { label: _t('Renunță'), value: null },
      { label: _t('Aplică'), value: 'ok', primary: true, role: 'eq-apply' },
    ],
  });
  return v === 'ok' ? eqSettings(e) : null;
}
