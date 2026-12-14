// „Găsește frazele” (Auto-Cue din Cool Edit): pune câte un marker (sau o zonă) pe fiecare frază din vorbire,
// ca să sari ușor de la una la alta (Ctrl+← / →) sau să le tai pe rând.
import { h, modal, toast } from './dom.js';
import { slider } from './fxdialog.js';
import { getSettings, setSettings } from '../settings.js';
import { levelsCached, suggestThreshold, findPauses, findPhrases, plural, dbText } from '../audio/silence.js';
import { markerId, sortMarkers } from '../audio/markers.js';
import { _t, dec } from '../i18n.js';
import { formatTime } from '../audio/util.js';

const DEF = { auto: true, threshold: -45, minPause: 0.35, minPhrase: 0.3, mode: _t('zone'), replace: true };
/** numele dat frazelor; o căutare nouă le poate înlocui pe cele vechi */
export const PHRASE_RE = /^Fraza \d+$/;

const sec = (v) => `${v.toFixed(2).replace('.', dec())} s`;

export async function autoCueDialog(editor) {
  const buf = editor.buf;
  if (!buf) return;
  const sr = buf.sampleRate;
  const [a, b] = editor.rangeOrAll();
  const chs = buf.channels.map((c) => c.subarray(a, b));
  const p = { ...DEF, ...(getSettings().autoCue || {}) };

  const summary = h('div', { class: 'fx-summary', 'data-role': 'fx-summary', 'aria-live': 'polite' }, 'Analizez…');
  let found = [];
  let seq = 0;
  const recompute = async () => {
    const my = ++seq;
    const lv = await levelsCached(chs, sr);
    if (my !== seq) return;
    const sug = suggestThreshold(lv);
    const th = p.auto ? sug.db : p.threshold;
    const pauses = findPauses(lv, sr, { thresholdDb: th, minPause: p.minPause, minSound: 0.04 });
    found = findPhrases(pauses, lv.n, sr, { minPhrase: p.minPhrase });
    const warn = p.auto && !sug.clear ? _t(' · atenție: bucata nu are pauze limpezi (muzică?)') : '';
    summary.textContent = found.length ? _t("{0} · prag {1}{2}", plural(found.length, _t('frază găsită'), _t('fraze găsite')), dbText(th), warn) : _t("Nicio frază găsită (prag {0}).{1}", dbText(th), warn);
  };
  let timer = 0;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(recompute, 120);
  };

  const check = (id, label) => {
    const cb = h('input', { type: 'checkbox', checked: !!p[id], 'data-param': id });
    cb.addEventListener('change', () => {
      p[id] = cb.checked;
      if (id === 'auto') syncTh();
      changed();
    });
    return h('label', { class: 'check' }, cb, h('span', {}, label));
  };
  const sl = (def) => slider(def, p[def.id], (v) => ((p[def.id] = v), changed())).row;
  const thRow = sl({ id: 'threshold', label: _t('Prag de liniște (când nu e automat)'), min: -80, max: -10, step: 1, def: DEF.threshold, unit: ' dB' });
  const syncTh = () => {
    thRow.classList.toggle('is-off', !!p.auto);
    thRow.querySelector('input').disabled = !!p.auto;
  };
  syncTh();
  const mode = h(
    'select',
    { class: 'input', 'data-param': 'mode' },
    h('option', { value: _t('zone'), selected: p.mode === _t('zone') }, _t('O zonă pe fiecare frază (început și sfârșit)')),
    h('option', { value: 'start', selected: p.mode === 'start' }, _t('Un marker la începutul fiecărei fraze')),
  );
  mode.addEventListener('change', () => (p.mode = mode.value));
  const oldCount = editor.markers.filter((m) => PHRASE_RE.test(m.name || '')).length;

  const body = h(
    'div',
    { class: 'form fx-form', 'data-fx': 'autocue' },
    h('p', { class: 'muted' }, _t('Găsește frazele din vorbire (sunetul dintre pauze) și pune pe fiecare un marker numit „Fraza 1”, „Fraza 2”… Apoi sari de la una la alta cu Ctrl+← și Ctrl+→, sau le vezi în Lista de markere.')),
    check('auto', _t('Prag automat (îl află din zgomotul de fond)')),
    thRow,
    sl({ id: 'minPause', label: _t('Pauza dintre fraze (cel puțin)'), min: 0.1, max: 3, step: 0.05, def: DEF.minPause, fmt: sec }),
    sl({ id: 'minPhrase', label: _t('Fraza cea mai scurtă (mai scurt = zgomot)'), min: 0.05, max: 3, step: 0.05, def: DEF.minPhrase, fmt: sec }),
    h('label', { class: 'fx-row' }, h('span', { class: 'fx-label' }, _t('Cum le marchez')), mode),
    oldCount ? check('replace', _t("Înlocuiește frazele marcate înainte ({0})", oldCount)) : null,
    summary,
    h('p', { class: 'fx-what' }, editor.hasSel ? _t("Se caută în selecție ({0} – {1}).", formatTime(a / sr), formatTime(b / sr)) : _t('Se caută în tot fișierul.')),
  );
  recompute();
  const ok = await modal({
    title: _t('Găsește frazele (Auto-Cue)'),
    body,
    className: 'fx-modal',
    buttons: [
      { label: _t('Renunță'), value: false },
      { label: _t('Pune markerele'), value: true, primary: true, role: 'apply' },
    ],
  });
  clearTimeout(timer);
  if (!ok) return;
  setSettings({ autoCue: { ...p } });
  await recompute();
  if (!found.length) return toast(_t('N-am găsit nicio frază: încearcă un prag mai mare sau pauze mai scurte.'), 'error', 6000);
  const keep = p.replace && oldCount ? editor.markers.filter((m) => !PHRASE_RE.test(m.name || '')) : editor.markers.slice();
  const added = found.map((f, i) => ({ id: markerId(), pos: a + f.a, end: p.mode === _t('zone') ? a + f.b : null, name: _t("Fraza {0}", i + 1) }));
  editor.setMarkers(sortMarkers([...keep, ...added]), _t("Am marcat {0}.", plural(added.length, _t('frază'), _t('fraze'))));
}
