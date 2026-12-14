// Ferestrele cu formatul (1.29, varianta A aleasă de proprietar, ca în Cool Edit Pro):
//  - „Înregistrare nouă” (ca „New Waveform”): rata, canalele și rezoluția fișierului în care înregistrezi — de la 1.29.1
//    la fiecare înregistrare: în Editor (și cu un fișier deschis: în el sau într-unul nou) și în Multitrack (rata proiectului);
//  - „Fișierul are alt format” (ca „Convert Sample Type”), în Multitrack: un fișier cu altă rată decât proiectul,
//    cu calitatea conversiei și, la un fișier mono, unde se pune.

import { h, modal } from './dom.js';
import { getSettings } from '../settings.js';
import { _t } from '../i18n.js';

export const REC_RATES = [8000, 11025, 16000, 22050, 32000, 44100, 48000, 88200, 96000];
export const REC_BITS = [16, 24, 32];
/** Formatul ales pentru înregistrările noi (implicit: rata proiectului, stereo, 24 de biți — ca până acum). */
export function recFormat(projectRate = 48000) {
  const f = getSettings().recFormat || {};
  return {
    rate: REC_RATES.includes(f.rate) ? f.rate : projectRate,
    channels: f.channels === 1 ? 1 : 2,
    bits: REC_BITS.includes(f.bits) ? f.bits : 24,
  };
}
export const bitsText = (b) => (b === 32 ? _t('32 biți (virgulă mobilă)') : b === 24 ? _t('24 de biți') : _t('{0} biți', b));
export const formatText = (rate, channels, bits) => [rate ? `${rate} Hz` : null, channels ? (channels === 1 ? 'mono' : channels === 2 ? 'stereo' : _t('{0} canale', channels)) : null, bits ? bitsText(bits) : null].filter(Boolean).join(' · ');

/** Rata `r` pusă și ea în listă, dacă nu e printre cele obișnuite (de exemplu un fișier la 192000 Hz). */
const ratesWith = (...rs) => [...new Set([...REC_RATES, ...rs.filter((r) => Number.isFinite(r) && r > 0)])].sort((a, b) => a - b);

/**
 * O listă în care alegi un rând (ca listele din Cool Edit Pro); tastele ↑ / ↓ mută alegerea. `box.lock(valori, arătată)`
 * lasă de ales doar valorile date (celelalte se văd stinse) și arată una fără s-o schimbe pe cea aleasă de tine;
 * `box.lock(null, v)` le deschide din nou.
 */
function pickList(role, items, value, onPick) {
  const box = h('div', { class: 'fmt-list', role: 'listbox', tabindex: '0', 'data-role': role });
  let allowed = null;
  const ok = (v) => !allowed || allowed.includes(v);
  const els = items.map(([v, label]) => {
    const el = h('div', { class: 'fmt-item', role: 'option', 'data-value': String(v) }, label);
    el.addEventListener('click', () => ok(v) && set(v));
    box.append(el);
    return el;
  });
  const show = (v) => els.forEach((el, i) => el.classList.toggle('on', items[i][0] === v));
  const set = (v) => {
    value = v;
    show(v);
    onPick(v);
  };
  box.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    const d = e.key === 'ArrowDown' ? 1 : -1;
    for (let i = items.findIndex(([v]) => v === value) + d; i >= 0 && i < items.length; i += d) {
      if (ok(items[i][0])) return set(items[i][0]);
    }
  });
  box.lock = (vals, shown) => {
    allowed = vals;
    els.forEach((el, i) => {
      el.classList.toggle('off', !ok(items[i][0]));
      el.setAttribute('aria-disabled', ok(items[i][0]) ? 'false' : 'true');
    });
    value = shown;
    show(shown);
  };
  set(value);
  return box;
}

/**
 * Fereastra cu formatul, la fiecare înregistrare (1.29 „Înregistrare nouă”, ca „New Waveform”; 1.29.1 la toate).
 * `opts`:
 *  - `title`, `okLabel` — din Setări doar alegi formatul, fără să înregistrezi;
 *  - `lockRate` — rata fixă (în Multitrack, a proiectului): se alege doar canalele și rezoluția;
 *  - `context` — un rând deasupra listelor (pe ce pistă, punch-in-ul);
 *  - `open` = {name, rate, channels, bits, where} — Editorul cu un fișier deschis: alegi „În fișierul deschis” (formatul
 *    lui, fix) sau „Într-un fișier nou” (formatul tău).
 * Întoarce {rate, channels, bits, ask, target ('open' | 'new')} sau null (Renunță).
 */
export async function newRecordingDialog(projectRate, { title = null, okLabel = _t('● Înregistrează'), lockRate = null, context = null, open = null } = {}) {
  const f = recFormat(projectRate);
  if (lockRate) f.rate = lockRate;
  let target = open ? (getSettings().recTarget === 'new' ? 'new' : 'open') : 'new';
  const rateList = pickList('fmt-rate', ratesWith(lockRate, open && open.rate).map((r) => [r, String(r)]), f.rate, (v) => target === 'new' && (f.rate = v));
  const chList = pickList('fmt-channels', [[1, 'Mono'], [2, 'Stereo']], f.channels, (v) => target === 'new' && (f.channels = v));
  const bitsList = pickList('fmt-bits', REC_BITS.map((b) => [b, bitsText(b)]), f.bits, (v) => target === 'new' && (f.bits = v));
  const lists = h(
    'div',
    { class: 'fmt-cols' },
    h('div', {}, h('div', { class: 'fmt-sec' }, _t('Rată (Hz)')), rateList),
    h('div', {}, h('div', { class: 'fmt-sec' }, _t('Canale')), chList),
    h('div', {}, h('div', { class: 'fmt-sec' }, _t('Rezoluție')), bitsList),
  );
  const lead = h('p', { class: 'muted fmt-lead', 'data-role': 'fmt-lead' });
  const tOpen = open ? h('button', { type: 'button', class: 'fmt-target', 'data-role': 'fmt-target-open' }, h('b', {}, _t('În fișierul deschis')), h('span', {}, `„${open.name}” · ${open.where}`)) : null;
  const tNew = open ? h('button', { type: 'button', class: 'fmt-target', 'data-role': 'fmt-target-new' }, h('b', {}, _t('Într-un fișier nou')), h('span', {}, _t('în formatul ales mai jos'))) : null;
  const render = () => {
    if (open) {
      tOpen.classList.toggle('on', target === 'open');
      tNew.classList.toggle('on', target === 'new');
      tOpen.setAttribute('aria-pressed', String(target === 'open'));
      tNew.setAttribute('aria-pressed', String(target === 'new'));
    }
    if (target === 'open') {
      rateList.lock([open.rate], open.rate);
      chList.lock([open.channels], open.channels);
      bitsList.lock(REC_BITS.includes(open.bits) ? [open.bits] : [], open.bits);
      lead.textContent = _t('Înregistrarea intră în fișierul deschis, în formatul lui ({0}). Pentru alt format, alege „Într-un fișier nou”.', formatText(open.rate, open.channels, open.bits));
      return;
    }
    rateList.lock(lockRate ? [lockRate] : null, f.rate);
    chList.lock(null, f.channels);
    bitsList.lock(null, f.bits);
    lead.textContent = lockRate
      ? _t('Alege canalele și rezoluția fișierului în care înregistrezi. Rata e cea a proiectului ({0} Hz).', lockRate)
      : _t('Alege formatul fișierului în care înregistrezi. Proiectul lucrează la {0} Hz; o rată diferită se face la oprire, din înregistrare.', projectRate);
  };
  if (open) {
    tOpen.addEventListener('click', () => ((target = 'open'), render()));
    tNew.addEventListener('click', () => ((target = 'new'), render()));
  }
  render();
  const never = h('input', { type: 'checkbox', checked: getSettings().recFormatAsk === false, 'data-role': 'fmt-never' });
  const v = await modal({
    title: title || (open ? _t('Înregistrare') : _t('Înregistrare nouă')),
    className: 'fmt-modal',
    body: h(
      'div',
      {},
      context ? h('p', { class: 'fmt-context', 'data-role': 'fmt-context' }, context) : null,
      open ? h('div', { class: 'fmt-targets', role: 'group', 'aria-label': _t('Unde înregistrez') }, tOpen, tNew) : null,
      lead,
      lists,
      h('label', { class: 'check fmt-never' }, never, h('span', {}, _t('Nu mai întreba (folosește mereu așa; se schimbă din Setări)'))),
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: okLabel, value: 'ok', primary: true, role: 'fmt-ok' },
    ],
  });
  if (v !== 'ok') return null;
  if (target === 'open') return { rate: open.rate, channels: open.channels, bits: open.bits, ask: !never.checked, target };
  return { rate: lockRate || f.rate, channels: f.channels, bits: f.bits, ask: !never.checked, target };
}

/**
 * „Fișierul are alt format” (Multitrack). `info` = {name, rate, channels, bits}; întoarce {quality ('best' | 'fast'),
 * mono ('center' | 'left' | 'right'), all (la fel pentru restul fișierelor de acum)} sau null (fișierul nu se pune).
 */
export async function convertDialog(info, projectRate) {
  const s = getSettings().mtConvert || {};
  const quality = h(
    'select',
    { class: 'input', 'data-role': 'cv-quality' },
    h('option', { value: 'best', selected: s.quality !== 'fast' }, _t('Foarte bună (mai lentă)')),
    h('option', { value: 'fast', selected: s.quality === 'fast' }, _t('Bună (rapidă)')),
  );
  const mono = h(
    'select',
    { class: 'input', 'data-role': 'cv-mono' },
    h('option', { value: 'center', selected: !s.mono || s.mono === 'center' }, _t('La fel în stânga și în dreapta')),
    h('option', { value: 'left', selected: s.mono === 'left' }, _t('Doar în stânga')),
    h('option', { value: 'right', selected: s.mono === 'right' }, _t('Doar în dreapta')),
  );
  const all = h('input', { type: 'checkbox', 'data-role': 'cv-all' });
  const v = await modal({
    title: _t('Fișierul are alt format'),
    className: 'fmt-modal',
    body: h(
      'div',
      {},
      h('p', { class: 'muted fmt-lead' }, _t('„{0}” nu e la fel ca proiectul. Îl convertesc ca să se potrivească:', info.name)),
      h(
        'div',
        { class: 'fmt-cmp' },
        h('div', { class: 'fmt-box' }, h('b', {}, _t('Fișierul')), h('span', { 'data-role': 'cv-from' }, formatText(info.rate, info.channels, info.bits))),
        h('div', { class: 'fmt-arrow' }, '→'),
        h('div', { class: 'fmt-box to' }, h('b', {}, _t('Proiectul')), h('span', { 'data-role': 'cv-to' }, formatText(projectRate, 2, null))),
      ),
      h('label', { class: 'field' }, h('span', {}, _t('Calitatea conversiei')), quality),
      info.channels === 1 ? h('label', { class: 'field' }, h('span', {}, _t('Mono → stereo')), mono) : null,
      h('label', { class: 'check' }, all, h('span', {}, _t('La fel pentru toate fișierele de acum'))),
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Convertește și pune pe pistă'), value: 'ok', primary: true, role: 'cv-ok' },
    ],
  });
  if (v !== 'ok') return null;
  return { quality: quality.value, mono: info.channels === 1 ? mono.value : 'center', all: all.checked };
}
