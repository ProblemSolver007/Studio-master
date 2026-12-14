// Ferestrele „Mix Paste” și „Statistici” din Editor (ca în Cool Edit).

import { h, modal, toast, delayedProgress } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { formatTime } from '../audio/util.js';
import { computeStats, toDb } from '../audio/stats.js';
import { makeTicker } from '../audio/fx/common.js';
import { EFFECT_BY_ID } from '../audio/fx/index.js';
import { _t, dec } from '../i18n.js';

const num = (v) => parseFloat(String(v).replace(',', '.'));

/**
 * Mix Paste: de unde vine bucata (ce ai copiat sau un fișier), cum se pune (suprapune / inserează / înlocuiește),
 * volumul, trecerea lină la capete și de câte ori se repetă.
 * Întoarce { piece, mode, gain, xfadeMs, repeat } sau null.
 */
export async function mixPasteDialog({ clipboard, sampleRate, where, pickFile }) {
  const s = getSettings();
  let file = null;
  const hasClip = !!(clipboard && clipboard.length);
  const srcClip = h('input', { type: 'radio', name: 'mp-src', value: 'clip', checked: hasClip || null, disabled: !hasClip || null, 'data-role': 'mp-src-clip' });
  const srcFile = h('input', { type: 'radio', name: 'mp-src', value: 'file', checked: !hasClip || null, 'data-role': 'mp-src-file' });
  const fileName = h('span', { class: 'muted' }, _t('niciun fișier ales'));
  const pick = h('button', { class: 'btn small', 'data-role': 'mp-pick' }, _t('Alege fișierul…'));
  pick.addEventListener('click', async () => {
    try {
      const f = await pickFile();
      if (!f) return;
      file = f;
      fileName.textContent = `${f.name} (${formatTime(f.buffer.length / f.buffer.sampleRate)})`;
      srcFile.checked = true;
    } catch {
      toast(_t('Nu pot deschide fișierul ales.'), 'error', 5000);
    }
  });
  const modes = [
    ['overlap', _t('Suprapune'), _t('se mixează peste ce e deja acolo (de ex. muzică sub voce)')],
    ['insert', _t('Inserează'), _t('restul fișierului se mută mai încolo')],
    ['replace', _t('Înlocuiește'), _t('scrie peste ce e acolo, pe lungimea bucății')],
  ];
  const modeInputs = modes.map(([v]) => h('input', { type: 'radio', name: 'mp-mode', value: v, checked: s.mixPasteMode === v || null, 'data-role': `mp-mode-${v}` }));
  const vol = h('input', { type: 'number', class: 'input mini', min: '0', max: '400', step: '1', value: String(s.mixPastePercent), 'data-role': 'mp-volume' });
  const xf = h('input', { type: 'number', class: 'input mini', min: '0', max: '10000', step: '1', value: String(s.mixPasteXfadeMs), 'data-role': 'mp-xfade' });
  const rep = h('input', { type: 'number', class: 'input mini', min: '1', max: '100', step: '1', value: '1', 'data-role': 'mp-repeat' });
  const body = h(
    'div',
    { class: 'form mixpaste' },
    h('h3', {}, _t('Ce lipesc')),
    h('label', { class: 'radio' }, srcClip, h('span', {}, hasClip ? _t("Ce am copiat ({0})", formatTime(clipboard.length / clipboard.sampleRate)) : _t('Ce am copiat (nimic încă: Ctrl+C pe o selecție)'))),
    h('div', { class: 'radio wrap' }, srcFile, h('span', {}, _t('Un fișier de pe disc: ')), pick, fileName),
    h('h3', {}, _t('Cum')),
    ...modes.map(([, label, hint], i) => h('label', { class: 'radio' }, modeInputs[i], h('span', {}, h('b', {}, label), ` — ${hint}`))),
    h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, _t('Volumul bucății (%)')), vol), h('label', { class: 'field' }, h('span', {}, _t('Trecere lină la capete (ms)')), xf), h('label', { class: 'field' }, h('span', {}, _t('De câte ori')), rep)),
    h('p', { class: 'muted' }, _t("Se lipește la cursor ({0}) sau la începutul selecției. Totul se poate anula cu Ctrl+Z.", where)),
  );
  const read = () => ({
    src: srcFile.checked ? 'file' : 'clip',
    mode: (modeInputs.find((x) => x.checked) || modeInputs[0]).value,
    percent: num(vol.value),
    xfadeMs: num(xf.value),
    repeat: Math.round(num(rep.value)),
  });
  const v = await modal({
    title: 'Mix Paste',
    body,
    buttons: [
      { label: _t('Renunță'), value: null },
      {
        label: _t('Lipește'),
        primary: true,
        value: read,
        validate: () => {
          const r = read();
          if (r.src === 'file' && !file) {
            toast(_t('Alege întâi fișierul.'), 'error');
            return false;
          }
          if (r.src === 'clip' && !hasClip) {
            toast(_t('Nu ai copiat nimic încă.'), 'error');
            return false;
          }
          return isFinite(r.percent) && isFinite(r.xfadeMs) && r.repeat >= 1;
        },
      },
    ],
  });
  if (!v) return null;
  setSettings({ mixPasteMode: v.mode, mixPastePercent: Math.max(0, v.percent), mixPasteXfadeMs: Math.max(0, v.xfadeMs) });
  const piece = v.src === 'file' ? file.buffer : clipboard;
  if (piece.sampleRate !== sampleRate) {
    toast(_t('Bucata are altă rată de eșantionare decât fișierul.'), 'error');
    return null;
  }
  return { piece, mode: v.mode, gain: Math.max(0, v.percent) / 100, xfadeMs: Math.max(0, v.xfadeMs), repeat: Math.min(100, Math.max(1, v.repeat)) };
}

const dbText = (v) => {
  const d = toDb(v);
  return isFinite(d) ? `${d.toFixed(2).replace('.', dec())} dB` : '−∞ dB';
};
const pctText = (v, digits = 1) => `${(v * 100).toFixed(digits).replace('.', dec())}%`;

/** Statistici pentru selecție sau pentru tot fișierul. */
export async function statsDialog(buf, a, b, what) {
  const pb = delayedProgress(_t('Statistici'), 250);
  let st;
  try {
    st = await computeStats(buf, a, b, makeTicker((f) => pb.set(f, 'Analizez…'), pb.signal));
  } catch (e) {
    pb.close();
    if (!(e && e.name === 'AbortError')) toast(_t("Analiza a eșuat: {0}", (e && e.message) || e), 'error', 6000);
    return;
  }
  pb.close();
  const names = st.channels.length === 1 ? ['Mono'] : st.channels.length === 2 ? [_t('Stânga'), _t('Dreapta')] : st.channels.map((_, i) => _t("Canal {0}", i + 1));
  const rows = [
    [_t('Vârf'), (c) => `${dbText(c.peak)}  (${pctText(c.peak)})`],
    [_t('Valoarea minimă'), (c) => pctText(c.min, 2)],
    [_t('Valoarea maximă'), (c) => pctText(c.max, 2)],
    [_t('Eșantioane la limită (posibil distorsionate)'), (c) => String(c.clipped)],
    [_t('Decalaj DC'), (c) => pctText(c.dc, 3)],
    [_t('RMS mediu'), (c) => dbText(c.rms)],
    [_t('RMS minim (50 ms)'), (c) => dbText(c.rmsMin)],
    [_t('RMS maxim (50 ms)'), (c) => dbText(c.rmsMax)],
  ];
  const table = h(
    'div',
    { class: 'stats-table', style: `grid-template-columns: minmax(180px, 1.4fr) repeat(${names.length}, minmax(120px, 1fr))` },
    h('span', { class: 'st-head' }, ''),
    ...names.map((n) => h('span', { class: 'st-head' }, n)),
    ...rows.flatMap(([label, fn]) => [h('span', { class: 'st-label' }, label), ...st.channels.map((c) => h('span', { class: 'mono' }, fn(c)))]),
  );
  const lufs = st.lufs == null ? _t('prea scurt sau prea încet ca să se poată măsura') : `${st.lufs.toFixed(1).replace('.', dec())} LUFS`;
  const anyClip = st.channels.some((c) => c.clipped > 0);
  const anyDc = st.channels.some((c) => Math.abs(c.dc) > 0.005);
  await modal({
    title: _t('Statistici'),
    wide: true,
    className: 'stats-modal',
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t("Analiza {0}: {1} · {2} Hz", what, formatTime(st.frames / st.sampleRate), st.sampleRate)),
      table,
      h('div', { class: 'stats-lufs' }, h('span', {}, _t('Loudness integrat (EBU R128)')), h('b', { class: 'mono', 'data-role': 'lufs' }, lufs)),
      h('p', { class: 'muted small' }, _t('Pentru comparație: standardul EBU R128 cere −23 LUFS; serviciile de streaming folosesc de obicei −14…−16 LUFS.')),
      anyClip ? h('p', { class: 'warn-text' }, _t('Unele eșantioane sunt la limita de 100%: sunetul poate fi distorsionat acolo. Ascultă locul respectiv.')) : null,
      anyDc ? h('p', { class: 'warn-text' }, _t('Există un decalaj DC (unda nu e centrată pe zero). Filtrul trece-sus (Efecte → Filtre și egalizare) îl elimină.')) : null,
    ),
    buttons: [{ label: _t('Închide'), value: null, primary: true }],
  });
}

// ---------------------------------------------------------------- favorite
/** Lista favoritelor: redenumire și ștergere. */
export async function favoritesDialog() {
  const rows = (getSettings().favorites || []).map((f) => ({ ...f }));
  const body = h('div', { class: 'fav-list' });
  const render = () => {
    body.textContent = '';
    if (!rows.length) {
      body.append(h('p', { class: 'muted' }, _t('Nu mai ai favorite. În fereastra oricărui efect, butonul „Favorit” salvează setările de acolo.')));
      return;
    }
    for (const f of rows) {
      const name = h('input', { class: 'input', value: f.name, maxlength: '60', 'data-role': 'fav-rename' });
      name.addEventListener('input', () => (f.name = name.value));
      const del = h('button', { class: 'btn small danger', title: _t('Șterge favoritul'), 'data-role': 'fav-del' }, '×');
      del.addEventListener('click', () => {
        rows.splice(rows.indexOf(f), 1);
        render();
      });
      const fx = EFFECT_BY_ID[f.fx];
      body.append(h('div', { class: 'fav-item' }, name, h('span', { class: 'muted' }, fx ? fx.name.replace('…', '') : _t('efect necunoscut')), del));
    }
  };
  render();
  const v = await modal({
    title: _t('Favorite'),
    wide: true,
    body: h('div', { class: 'form' }, h('p', { class: 'muted' }, _t('Un favorit aplică un efect cu setările salvate, dintr-un singur click (Efecte → Favorite).')), body),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Salvează'), value: 'save', primary: true },
    ],
  });
  if (v !== 'save') return;
  setSettings({ favorites: rows.map((f) => ({ ...f, name: (f.name || '').trim() || _t('Favorit') })) });
  toast(_t('Favoritele au fost salvate.'), 'ok', 2000);
}

// ---------------------------------------------------------------- generatoare
const NOISE = [
  ['white', _t('alb'), _t('Alb: la fel pe toate frecvențele (fâșâit puternic)')],
  ['pink', _t('roz'), _t('Roz: egal pe fiecare octavă (sună natural, ca o cascadă)')],
  ['brown', _t('maro'), _t('Maro: mai mult bas (vuiet, vânt, motor departe)')],
];

export async function noiseDialog({ hasSel, selSeconds }) {
  const s = getSettings();
  const kind = h('select', { class: 'input', 'data-role': 'noise-kind' }, ...NOISE.map(([v, , label]) => h('option', { value: v, selected: s.noiseKind === v || null }, label)));
  const vol = h('input', { type: 'number', class: 'input mini', min: '1', max: '100', step: '1', value: String(s.noisePercent), 'data-role': 'noise-volume' });
  const secs = h('input', { type: 'number', class: 'input mini', min: '0.01', max: '3600', step: '0.1', value: String(hasSel ? +selSeconds.toFixed(3) : s.noiseSeconds), disabled: hasSel || null, 'data-role': 'noise-seconds' });
  const read = () => ({ kind: kind.value, percent: num(vol.value), seconds: num(secs.value) });
  const v = await modal({
    title: _t('Generează zgomot'),
    body: h(
      'div',
      { class: 'form' },
      h('label', { class: 'field' }, h('span', {}, _t('Fel')), kind),
      h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, _t('Volum (vârf, %)')), vol), h('label', { class: 'field' }, h('span', {}, _t('Durata (secunde)')), secs)),
      h('p', { class: 'muted' }, hasSel ? _t('Înlocuiește selecția.') : _t('Se inserează la cursor.')),
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Generează'), value: read, primary: true, validate: () => isFinite(read().percent) && (hasSel || read().seconds > 0) },
    ],
  });
  if (!v) return null;
  setSettings({ noiseKind: v.kind, noisePercent: Math.min(100, Math.max(1, v.percent)), noiseSeconds: hasSel ? s.noiseSeconds : v.seconds });
  return { ...v, percent: Math.min(100, Math.max(1, v.percent)), label: (NOISE.find((n) => n[0] === v.kind) || NOISE[1])[1] };
}

export async function dtmfDialog() {
  const s = getSettings();
  const digits = h('input', { class: 'input', value: s.dtmfDigits, autofocus: true, 'data-role': 'dtmf-digits' });
  const tone = h('input', { type: 'number', class: 'input mini', min: '30', max: '2000', step: '10', value: String(s.dtmfToneMs), 'data-role': 'dtmf-tone' });
  const gap = h('input', { type: 'number', class: 'input mini', min: '20', max: '2000', step: '10', value: String(s.dtmfGapMs), 'data-role': 'dtmf-gap' });
  const vol = h('input', { type: 'number', class: 'input mini', min: '1', max: '100', step: '1', value: String(s.dtmfPercent), 'data-role': 'dtmf-volume' });
  const read = () => ({ digits: digits.value, toneMs: num(tone.value), gapMs: num(gap.value), percent: num(vol.value) });
  const v = await modal({
    title: _t('Tonuri de telefon (DTMF)'),
    body: h(
      'div',
      { class: 'form' },
      h('label', { class: 'field' }, h('span', {}, _t('Taste')), digits),
      h('div', { class: 'field-row' }, h('label', { class: 'field' }, h('span', {}, _t('Ton (ms)')), tone), h('label', { class: 'field' }, h('span', {}, _t('Pauză (ms)')), gap), h('label', { class: 'field' }, h('span', {}, _t('Volum (%)')), vol)),
      h('p', { class: 'muted' }, _t('Sunetele tastelor de telefon: 0–9, *, #, A–D. Un spațiu = o pauză în plus. Se inserează la cursor (sau în locul selecției).')),
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Generează'), value: read, primary: true },
    ],
    onKey: (e, close) => {
      if (e.key === 'Enter') close(read());
    },
  });
  if (!v) return null;
  setSettings({ dtmfDigits: v.digits, dtmfToneMs: v.toneMs || 120, dtmfGapMs: v.gapMs || 80, dtmfPercent: v.percent || 50 });
  return { digits: v.digits, toneMs: Math.max(30, v.toneMs || 120), gapMs: Math.max(20, v.gapMs || 80), percent: Math.min(100, Math.max(1, v.percent || 50)) };
}
