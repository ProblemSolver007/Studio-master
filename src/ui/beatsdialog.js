// „Găsește bătăile” (1.24, ca „Find Beats” din Cool Edit Pro): găsește loviturile de ritm din bucată (sau din tot
// fișierul), pune câte un marker pe fiecare bătaie sau selectează de la o bătaie la următoarea, și estimează tempo-ul,
// pe care îl poți pune în proiectul din Multitrack (pentru metronom, rigla în bare și prinderea de bătăi).
import { h, modal, toast } from './dom.js';
import { slider } from './fxdialog.js';
import { getSettings, setSettings } from '../settings.js';
import { findBeats } from '../audio/stereoviews.js';
import { plural } from '../audio/silence.js';
import { markerId, sortMarkers } from '../audio/markers.js';
import { _t, dec } from '../i18n.js';
import { formatTime } from '../audio/util.js';

const DEF = { sensitivity: 5, minGap: 250, mode: 'markers', replace: true, useTempo: false };
/** numele bătăilor marcate („Bătaia 3”, în limba programului); o căutare nouă le poate înlocui pe cele vechi */
export const beatRe = () => new RegExp(`^${_t('Bătaia {0}').replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace('{0}', '\\d+')}$`);

export async function findBeatsDialog(editor) {
  const buf = editor.buf;
  if (!buf) return;
  const sr = buf.sampleRate;
  const [a, b] = editor.rangeOrAll();
  const chs = buf.channels.map((c) => c.subarray(a, b));
  const p = { ...DEF, ...(getSettings().findBeats || {}) };
  const re = beatRe();
  let res = { beats: [], bpm: null };
  const summary = h('div', { class: 'fx-summary', 'data-role': 'fx-summary', 'aria-live': 'polite' }, _t('Analizez…'));
  const tempoText = h('span', {}, '');
  const recompute = () => {
    res = findBeats(chs, sr, { sensitivity: p.sensitivity, minGap: p.minGap });
    const bpm = res.bpm ? String(res.bpm).replace('.', dec()) : null;
    summary.textContent = res.beats.length ? `${plural(res.beats.length, _t('bătaie găsită'), _t('bătăi găsite'))}${bpm ? _t(" · tempo ≈ {0} BPM", bpm) : ''}` : _t('Nicio bătaie găsită: mărește sensibilitatea.');
    tempoText.textContent = bpm ? _t("Pune tempo-ul găsit ({0} BPM) în proiectul din Multitrack (metronom, bare)", bpm) : _t('Pune tempo-ul găsit în proiectul din Multitrack (nu s-a putut estima încă)');
    useTempo.disabled = !res.bpm;
  };
  let timer = 0;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(recompute, 120);
  };
  const sl = (def) => slider(def, p[def.id], (v) => ((p[def.id] = v), changed())).row;
  const mode = h(
    'select',
    { class: 'input', 'data-param': 'mode' },
    h('option', { value: 'markers', selected: p.mode === 'markers' || null }, _t('Un marker pe fiecare bătaie')),
    h('option', { value: 'select', selected: p.mode === 'select' || null }, _t('Selectează de la prima bătaie după cursor la următoarea')),
  );
  mode.addEventListener('change', () => (p.mode = mode.value));
  const useTempo = h('input', { type: 'checkbox', checked: p.useTempo || null, 'data-param': 'useTempo' });
  useTempo.addEventListener('change', () => (p.useTempo = useTempo.checked));
  const oldCount = editor.markers.filter((m) => re.test(m.name || '')).length;
  const replace = h('input', { type: 'checkbox', checked: p.replace || null, 'data-param': 'replace' });
  replace.addEventListener('change', () => (p.replace = replace.checked));
  const body = h(
    'div',
    { class: 'form fx-form', 'data-fx': 'findbeats' },
    h('p', { class: 'muted' }, _t('Găsește loviturile de ritm (tobă, chitară, pian) și pune pe fiecare un marker „Bătaia 1”, „Bătaia 2”… sau selectează o bătaie întreagă, ca s-o copiezi sau s-o repeți. Estimează și tempo-ul.')),
    sl({ id: 'sensitivity', label: _t('Sensibilitatea (mai mare = mai multe bătăi)'), min: 1, max: 10, step: 1, def: DEF.sensitivity }),
    sl({ id: 'minGap', label: _t('Cel puțin între bătăi'), min: 80, max: 1500, step: 10, def: DEF.minGap, unit: ' ms' }),
    h('label', { class: 'fx-row' }, h('span', { class: 'fx-label' }, _t('Ce fac cu ele')), mode),
    oldCount ? h('label', { class: 'check' }, replace, h('span', {}, _t("Înlocuiește bătăile marcate înainte ({0})", oldCount))) : null,
    h('label', { class: 'check' }, useTempo, tempoText),
    summary,
    h('p', { class: 'fx-what' }, editor.hasSel ? _t("Se caută în selecție ({0} – {1}).", formatTime(a / sr), formatTime(b / sr)) : _t('Se caută în tot fișierul.')),
  );
  setTimeout(recompute, 0);
  const ok = await modal({
    title: _t('Găsește bătăile'),
    body,
    className: 'fx-modal',
    buttons: [
      { label: _t('Renunță'), value: false },
      { label: _t('Gata'), value: true, primary: true, role: 'apply' },
    ],
  });
  clearTimeout(timer);
  if (!ok) return;
  setSettings({ findBeats: { ...p } });
  recompute();
  if (!res.beats.length) return toast(_t('N-am găsit nicio bătaie: mărește sensibilitatea sau micșorează distanța dintre bătăi.'), 'error', 6000);
  if (p.useTempo && res.bpm && editor.app.multitrack) editor.app.multitrack.setTempoBpm(res.bpm);
  if (p.mode === 'select') {
    const at = editor.cursor;
    const abs = res.beats.map((f) => a + f);
    const i = abs.findIndex((f) => f >= at - 1);
    if (i < 0 || i + 1 >= abs.length) return toast(_t('După cursor nu mai sunt două bătăi: mută cursorul mai devreme.'), 'error', 5000);
    editor.setSelection(abs[i], abs[i + 1]);
    return toast(_t("Am selectat o bătaie ({0} s).", ((abs[i + 1] - abs[i]) / sr).toFixed(3).replace('.', dec())), 'ok', 4000);
  }
  const keep = p.replace && oldCount ? editor.markers.filter((m) => !re.test(m.name || '')) : editor.markers.slice();
  const added = res.beats.map((f, i) => ({ id: markerId(), pos: a + f, end: null, name: _t("Bătaia {0}", i + 1) }));
  editor.setMarkers(sortMarkers([...keep, ...added]), _t("Am marcat {0}{1}.", plural(added.length, _t('bătaie'), _t('bătăi')), res.bpm ? _t(" (tempo ≈ {0} BPM)", String(res.bpm).replace('.', dec())) : ''));
}
