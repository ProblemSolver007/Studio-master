// Fereastra „Deschide PCM brut” (1.28): un fișier fără antet nu spune cum e făcut, așa că alegi tu rata, felul
// eșantioanelor, canalele, ordinea octeților și câți octeți de la început să sară. Durata se vede pe loc.

import { h, modal } from './dom.js';
import { formatTime } from '../audio/util.js';
import { RATES } from '../audio/export.js';
import { rawFrames } from '../audio/raw.js';
import { getSettings, setSettings } from '../settings.js';
import { _t } from '../i18n.js';

/** Întoarce {rate, kind, channels, big, offset} sau null. */
export async function rawOpenDialog(name, bytes) {
  const s = { rate: 44100, kind: 's16', channels: 2, big: false, offset: 0, ...(getSettings().rawImport || {}) };
  const sel = (role, items, want) => h('select', { class: 'input', 'data-role': role }, ...items.map(([v, l]) => h('option', { value: String(v), selected: String(v) === String(want) }, l)));
  const rate = sel('raw-rate', RATES.map((r) => [r, `${r} Hz`]), s.rate);
  const kind = sel(
    'raw-kind',
    [
      ['u8', _t('8 biți fără semn')],
      ['s8', _t('8 biți cu semn')],
      ['s16', _t('16 biți (cel mai des)')],
      ['s24', _t('24 de biți')],
      ['s32', _t('32 de biți întregi')],
      ['f32', _t('32 de biți virgulă mobilă')],
    ],
    s.kind,
  );
  const channels = sel('raw-channels', [[1, 'mono'], [2, 'stereo']], s.channels);
  const order = sel('raw-order', [['le', _t('Little-endian (Intel, cel mai des)')], ['be', _t('Big-endian (Motorola, Mac vechi)')]], s.big ? 'be' : 'le');
  const offset = h('input', { type: 'number', class: 'input', min: '0', step: '1', value: String(s.offset || 0), 'data-role': 'raw-offset' });
  const info = h('p', { class: 'muted', 'data-role': 'raw-info' });
  const read = () => ({ rate: parseInt(rate.value, 10), kind: kind.value, channels: parseInt(channels.value, 10), big: order.value === 'be', offset: Math.max(0, parseInt(offset.value, 10) || 0) });
  const upd = () => {
    const p = read();
    info.textContent = _t('Durata: {0} ({1} octeți).', formatTime(rawFrames(bytes, p) / p.rate), bytes);
  };
  for (const el of [rate, kind, channels, order, offset]) el.addEventListener('input', upd);
  upd();
  const field = (label, el) => h('label', { class: 'field' }, h('span', {}, label), el);
  const v = await modal({
    title: _t('Deschide PCM brut'),
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t('„{0}” are doar eșantioanele, fără informații despre ele. Alege cum a fost salvat (dacă sună ca un zgomot, încearcă alt fel sau altă ordine a octeților).', name)),
      field(_t('Rată de eșantionare'), rate),
      field(_t('Eșantioanele'), kind),
      field(_t('Canale'), channels),
      field(_t('Ordinea octeților'), order),
      field(_t('Sari peste primii (octeți)'), offset),
      info,
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Deschide'), value: 'open', primary: true, role: 'raw-open' },
    ],
  });
  if (v !== 'open') return null;
  const p = read();
  setSettings({ rawImport: p });
  return p;
}
