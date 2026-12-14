// Fereastra de export / salvare (comună pentru Multitrack și Editor): formatul, biții sau debitul,
// rata de eșantionare, dither-ul, normalizarea și „doar selecția”.
import { h, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { clamp, formatTime } from '../audio/util.js';
import { mp3Available } from '../audio/mp3.js';
import { FORMATS, RATES, outputRate, formatAvailable } from '../audio/export.js';
import { _t, dec } from '../i18n.js';

const hz = (r) => `${String(r).replace(/\B(?=(\d{3})+$)/g, ' ')} Hz`;
const num = (v) => (v >= 100 ? String(Math.round(v)) : v.toFixed(1).replace('.', dec()).replace(/,0$/, ''));
const mb = (bytes) => (bytes >= 1e6 ? `${num(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} kB`);
/** „238–370 kB”, „1,2–1,9 MB” (aceeași unitate la ambele capete) */
const mbRange = (a, b) => (b >= 1e6 ? `${num(a / 1e6)}–${num(b / 1e6)} MB` : `${Math.max(1, Math.round(a / 1e3))}–${Math.max(1, Math.round(b / 1e3))} kB`);

const CARDS = [
  ['wav', 'WAV', _t('Fără pierderi, merge oriunde')],
  ['flac', 'FLAC', _t('Fără pierderi, cam pe jumătate')],
  ['aiff', 'AIFF', _t('Fără pierderi, pentru Mac')],
  ['mp3', 'MP3', _t('Fișier mic, merge peste tot')],
  ['opus', 'Opus', _t('Cel mai mic la aceeași calitate')],
  ['raw', _t('PCM brut'), _t('Doar eșantioanele, fără antet (ține minte rata și biții)')],
];

const BITS_LABEL = { 16: _t('16 biți (CD, standard)'), 24: _t('24 de biți (studio)'), 32: _t('32 de biți virgulă mobilă (fără limită la 100%)') };
const KBPS_NOTE = {
  mp3: { 192: _t(' (recomandat)'), 320: _t(' (calitate maximă)') },
  opus: { 64: _t(' (vorbire)'), 128: _t(' (recomandat)'), 256: _t(' (calitate maximă)') },
};

/**
 * channels: 1 sau 2; markers: câte markere are fișierul (în afară de WAV nu se păstrează).
 * Întoarce {format, bits, kbps, rate, dither, normalize, normalizePercent, onlySel} sau null.
 */
export async function exportDialog({ duration, sampleRate, channels = 2, channelsLabel, title = _t('Exportă mixul'), showNormalize = true, selection = null, markers = 0 }) {
  const s = getSettings();
  const can = (f) => (f === 'mp3' ? mp3Available() : formatAvailable(f));
  let format = FORMATS[s.exportFormat] && can(s.exportFormat) ? s.exportFormat : 'wav';
  const nch = channels;
  const chLabel = channelsLabel || (nch === 1 ? 'mono' : 'stereo');

  const radio = ([val, label, sub]) => {
    const ok = can(val);
    const input = h('input', { type: 'radio', name: 'fmt', value: val, checked: format === val, disabled: !ok, 'data-format': val, 'data-role': `fmt-${val}` });
    input.addEventListener('change', () => {
      format = val;
      sync();
    });
    return h('label', { class: `choice ${ok ? '' : 'disabled'}` }, input, h('span', { class: 'choice-text' }, h('b', {}, label), h('small', {}, ok ? sub : _t('Indisponibil aici'))));
  };

  const bits = h('select', { class: 'input', 'data-role': 'bits' });
  const kbps = h('select', { class: 'input', 'data-role': 'kbps' });
  const rate = h('select', { class: 'input', 'data-role': 'rate' });
  const dither = h('input', { type: 'checkbox', checked: s.dither !== false, 'data-role': 'dither' });
  const norm = h('input', { type: 'checkbox', checked: s.normalize, 'data-role': 'normalize' });
  const normPct = h('input', { type: 'number', class: 'input mini', min: '10', max: '100', step: '1', value: String(s.normalizePercent || 95), 'data-role': 'normalize-percent' });
  const onlySel = h('input', { type: 'checkbox', checked: !!selection, 'data-role': 'only-selection' });
  const info = h('p', { class: 'muted', 'data-role': 'export-info' });
  const note = h('p', { class: 'export-note', 'data-role': 'export-note' });

  const prefBits = { lossless: s.wavBits || 16 };
  const prefKbps = { mp3: s.mp3Kbps || 192, opus: s.opusKbps || 128 };
  let prefRate = 0; // 0 = ca sursa (nu se ține minte: o rată mai mică aleasă o dată n-ar trebui să rămână pe ascuns)

  const fill = (sel, items, want) => {
    sel.textContent = '';
    for (const [value, label] of items) sel.append(h('option', { value: String(value), selected: String(value) === String(want) }, label));
    if (sel.selectedIndex < 0) sel.selectedIndex = 0;
  };

  const bitsRow = h('label', { class: 'field' }, h('span', {}, _t('Biți')), bits);
  const kbpsRow = h('label', { class: 'field' }, h('span', {}, _t('Calitate')), kbps);
  const rateRow = h('label', { class: 'field' }, h('span', {}, _t('Rată de eșantionare')), rate);
  const ditherRow = h('label', { class: 'check', 'data-role': 'dither-row' }, dither, h('span', {}, _t('Dither la rotunjirea biților '), h('small', { class: 'muted' }, _t('(recomandat: ascunde distorsiunea din stingeri; liniștea rămâne liniște)'))));

  const chosenRate = () => outputRate(format, sampleRate, parseInt(rate.value, 10) || 0);
  const lossless = () => !!FORMATS[format].bits;

  const updInfo = () => {
    const d = onlySel.checked && selection ? Math.min(selection[1], duration) - selection[0] : duration;
    const r = chosenRate();
    const frames = d * r;
    let size;
    if (lossless()) {
      const b = parseInt(bits.value, 10) || 16;
      const pcm = frames * nch * (b / 8);
      size = format === 'flac' ? _t("cam {0}", mbRange(pcm * 0.45, pcm * 0.7)) : _t("cam {0}", mb(pcm));
    } else size = _t("cam {0}", mb(((parseInt(kbps.value, 10) || 128) * 1000 * d) / 8));
    info.textContent = _t("Durată {0} · {1} · {2} · fișierul: {3}", formatTime(d, false), hz(r), chLabel, size);
    const notes = [];
    if (r !== sampleRate) notes.push(_t("Se convertește din {0} în {1}.", hz(sampleRate), hz(r)));
    if (markers && format !== 'wav') notes.push(_t("Markerele ({0}) se păstrează doar în WAV.", markers));
    note.textContent = notes.join(' ');
    note.hidden = !notes.length;
  };

  const sync = () => {
    const info2 = FORMATS[format];
    // biții
    if (info2.bits) {
      fill(
        bits,
        info2.bits.map((b) => [b, BITS_LABEL[b]]),
        info2.bits.includes(prefBits.lossless) ? prefBits.lossless : 16,
      );
    }
    // debitul
    if (info2.kbps) fill(kbps, info2.kbps.map((k) => [k, `${k} kbps${(KBPS_NOTE[format] || {})[k] || ''}`]), prefKbps[format]);
    // rata
    const rates = info2.rates || RATES;
    const items = [];
    if (rates.includes(sampleRate)) items.push([0, _t("{0} (ca acum)", hz(sampleRate))]);
    for (const r of rates) if (r !== sampleRate) items.push([r, hz(r) + (r === 44100 ? ' (CD)' : r === 48000 ? ' (video)' : '')]);
    if (format === 'opus') items.splice(0, items.length, [48000, _t("{0} (Opus lucrează doar așa)", hz(48000))]);
    const want = format === 'opus' ? 48000 : prefRate && rates.includes(prefRate) ? prefRate : rates.includes(sampleRate) ? 0 : outputRate(format, sampleRate);
    fill(rate, items, want);
    rate.disabled = format === 'opus';
    bitsRow.hidden = !info2.bits;
    kbpsRow.hidden = !info2.kbps;
    ditherRow.hidden = !info2.bits || parseInt(bits.value, 10) === 32;
    updInfo();
  };
  bits.addEventListener('change', () => {
    prefBits.lossless = parseInt(bits.value, 10);
    ditherRow.hidden = prefBits.lossless === 32;
    updInfo();
  });
  kbps.addEventListener('change', () => {
    prefKbps[format] = parseInt(kbps.value, 10);
    updInfo();
  });
  rate.addEventListener('change', () => {
    if (format !== 'opus') prefRate = parseInt(rate.value, 10) || 0;
    updInfo();
  });
  onlySel.addEventListener('change', updInfo);

  const body = h(
    'div',
    { class: 'form export-form' },
    h('div', { class: 'choices three', 'data-role': 'formats' }, ...CARDS.map(radio)),
    bitsRow,
    kbpsRow,
    rateRow,
    ditherRow,
    showNormalize ? h('div', { class: 'check norm-row' }, norm, h('span', {}, _t('Normalizează la ')), normPct, h('span', {}, '% ', h('small', { class: 'muted' }, _t('(95% e sigur și pentru MP3/Opus)')))) : null,
    selection ? h('label', { class: 'check' }, onlySel, h('span', {}, _t("Doar selecția ({0} – {1})", formatTime(selection[0]), formatTime(Math.min(selection[1], duration))))) : null,
    note,
    info,
  );
  sync();
  const res = await modal({
    title,
    body,
    wide: true,
    className: 'export-modal',
    buttons: [
      { label: _t('Renunță'), value: null },
      {
        label: showNormalize ? _t('Exportă…') : _t('Salvează…'),
        primary: true,
        value: () => ({
          format,
          bits: lossless() ? parseInt(bits.value, 10) : 16,
          kbps: lossless() ? 0 : parseInt(kbps.value, 10),
          rate: chosenRate(),
          dither: dither.checked,
          normalize: showNormalize ? norm.checked : false,
          normalizePercent: clamp(parseFloat(normPct.value) || 95, 10, 100),
          onlySel: !!selection && onlySel.checked,
        }),
      },
    ],
  });
  if (res) {
    const keep = {
      exportFormat: res.format,
      dither: res.dither,
      normalize: showNormalize ? res.normalize : s.normalize,
      normalizePercent: showNormalize ? res.normalizePercent : s.normalizePercent,
    };
    if (lossless()) keep.wavBits = res.bits;
    else keep[res.format === 'mp3' ? 'mp3Kbps' : 'opusKbps'] = res.kbps;
    setSettings(keep);
  }
  return res;
}
