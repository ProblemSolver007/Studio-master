// Pista MIDI din Multitrack (1.32, varianta A aleasă de proprietar: ca în Cool Edit Pro, tot fișierul pe o pistă, cu
// notele colorate pe instrumente). Fișierul se cântă prin sintetizatorul din program (calculat dinainte, ca un fișier
// audio, deci intră în redare, mixdown, export, efecte) sau printr-un aparat MIDI (ieșire; atunci nu intră în export).
// „Canale…”: instrumentul, pornit / oprit și volumul fiecărui canal, plus transpunerea; cu Ctrl+Z.

import { h, toast, modal, delayedProgress } from './dom.js';
import { createTrack, createClip, snapshotTracks, uid, findClip } from '../state/project.js';
import { parseSmf, DRUM_CH } from '../audio/smf.js';
import { renderMidi, defaultMidiSettings, channelInstrument, INSTRUMENTS, INSTRUMENT_BY_ID, instrumentForProgram } from '../audio/synth.js';
import { PeakCache } from '../audio/peaks.js';
import { formatTime } from '../audio/util.js';
import { THROUGH_PORT } from './midilearn.js';
import * as platform from '../platform.js';
import { _t } from '../i18n.js';

export const MIDI_TRACK_H = 140;
/** Culorile canalelor (1…16), ca în machetă: mov, albastru, verde…; canalul 10 (tobe) galben. */
export const MIDI_COLORS = ['#c792ea', '#4fc3f7', '#3ddc68', '#ff8a65', '#f78fb3', '#4dd0e1', '#aed581', '#ffb74d', '#9575cd', '#ffd84a', '#81d4fa', '#e57373', '#80cbc4', '#dce775', '#ba68c8', '#90a4ae'];
export const instName = (id) => _t((INSTRUMENT_BY_ID[id] || INSTRUMENT_BY_ID.piano).name);
export const isMidiSource = (s) => !!s && s.kind === 'midi';

/** Sursele MIDI de pe o pistă (de obicei una). */
export function trackMidiSources(project, track) {
  const out = [];
  for (const c of track.clips) {
    const s = project.sources.get(c.sourceId);
    if (isMidiSource(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

/** „4 instrumente: pian, bas, coarde, tobe”. */
export function midiSummary(src) {
  if (!src || !src.midi) return '';
  const on = Object.keys(src.midi.channels).filter((ch) => !(src.settings.channels[ch] && src.settings.channels[ch].on === false));
  const names = [...new Set(on.map((ch) => instName(channelInstrument(src.midi, src.settings, ch)).toLowerCase()))];
  return on.length === 1 ? _t('1 instrument: {0}', names.join(', ')) : _t('{0} instrumente: {1}', on.length, names.join(', '));
}

/** Ieșirile MIDI (aparatele) prin care poate cânta o pistă. */
export function midiOutputs(app) {
  const a = app.midi && app.midi.access;
  if (!a) return [];
  return [...a.outputs.values()].filter((o) => o.state !== 'disconnected' && !THROUGH_PORT.test(o.name || ''));
}

/** Calculează sunetul unei surse MIDI cu setările ei, la rata proiectului. */
export async function renderSource(project, src, { title = _t('Pregătesc sunetul MIDI'), quiet = false } = {}) {
  const pb = quiet ? null : delayedProgress(title, 250);
  try {
    const out = await renderMidi(src.midi, src.settings, project.sampleRate, {
      signal: pb ? pb.signal : null,
      onProgress: async (f) => {
        if (pb) pb.set(f, _t('Cânt notele din „{0}”…', src.name));
        await new Promise((r) => setTimeout(r, 0));
      },
    });
    src.buffer = { sampleRate: out.sampleRate, length: out.length, channels: out.channels };
    src.peaks = new PeakCache(src.buffer);
    src.rendered = JSON.stringify(src.settings);
    delete src.needsRender;
    return true;
  } finally {
    if (pb) pb.close();
  }
}

/** Pune un fișier MIDI ({name, path, data}) pe o pistă nouă, la `at` (secunde). Întoarce pista sau null. */
export async function addMidiFile(mt, f, at) {
  let midi;
  try {
    midi = parseSmf(f.data);
  } catch {
    toast(_t('„{0}” nu e un fișier MIDI pe care să-l pot citi.', f.name), 'error', 7000);
    return null;
  }
  if (!midi.notes.length) {
    toast(_t('„{0}” nu are note.', f.name), 'error', 6000);
    return null;
  }
  const p = mt.project;
  const src = { id: uid('s'), name: f.name, path: f.path || null, kind: 'midi', midi, settings: defaultMidiSettings(midi), buffer: null, peaks: null };
  try {
    await renderSource(p, src, { title: _t('Adaug „{0}”', f.name) });
  } catch (e) {
    if (e && e.name === 'AbortError') toast(_t('Anulat.'));
    else toast(_t('Nu am putut cânta „{0}”: {1}', f.name, (e && e.message) || e), 'error', 8000);
    return null;
  }
  p.sources.set(src.id, src);
  const track = createTrack(p, platform.stripExt(f.name));
  track.midi = true;
  track.height = MIDI_TRACK_H;
  const clip = createClip(src, Math.max(0, at || 0));
  clip.duration = Math.min(clip.duration, midi.duration + 2.2);
  track.clips.push(clip);
  p.tracks.push(track);
  return track;
}

/** Citește din nou o sursă MIDI la deschiderea proiectului (`data` = octeții fișierului, `settings` = cele salvate). */
export async function loadMidiSource(project, s, data, settings) {
  const midi = parseSmf(data);
  const src = { id: s.id, name: s.name, path: s.path, kind: 'midi', midi, settings: mergeSettings(midi, settings), buffer: null, peaks: null };
  await renderSource(project, src, { quiet: true });
  return src;
}

function mergeSettings(midi, saved) {
  const d = defaultMidiSettings(midi);
  if (!saved || typeof saved !== 'object') return d;
  d.transpose = Math.max(-24, Math.min(24, Math.round(saved.transpose || 0)));
  for (const ch of Object.keys(d.channels)) {
    const c = saved.channels && saved.channels[ch];
    if (!c) continue;
    d.channels[ch] = { on: c.on !== false, inst: INSTRUMENT_BY_ID[c.inst] || c.inst === 'auto' ? c.inst : 'auto', vol: Math.max(0, Math.min(1.5, Number(c.vol) || 0)) };
  }
  return d;
}

/** Desenează notele unei bucăți din clip (în locul formei de undă). `r` = {x, y, w, h} al bucății. */
export function drawMidiNotes(ctx, src, src0, src1, r, pps, viewW) {
  const midi = src.midi;
  if (!midi) return;
  const st = src.settings || { channels: {}, transpose: 0 };
  if (!src.range) {
    let lo = 127;
    let hi = 0;
    let maxD = 0;
    for (const n of midi.notes) {
      if (n.ch === DRUM_CH) continue;
      lo = Math.min(lo, n.p);
      hi = Math.max(hi, n.p);
      maxD = Math.max(maxD, n.d);
    }
    if (lo > hi) {
      lo = 35;
      hi = 60;
    }
    src.range = { lo: lo - 1, hi: hi + 1, maxD: Math.max(maxD, 0.2) };
  }
  const { lo, hi, maxD } = src.range;
  const span = Math.max(12, hi - lo);
  const rowH = Math.max(1.5, Math.min(6, (r.h - 4) / span));
  const yOf = (p) => r.y + r.h - 2 - ((Math.max(lo, Math.min(hi, p)) - lo) / span) * (r.h - 4 - rowH) - rowH;
  // prima notă care poate fi văzută (căutare binară după timp, înapoi cu cea mai lungă notă)
  const notes = midi.notes;
  let a = 0;
  let b = notes.length;
  const t0 = src0 - maxD;
  while (a < b) {
    const m = (a + b) >> 1;
    if (notes[m].t < t0) a = m + 1;
    else b = m;
  }
  const x0 = Math.max(r.x, 0);
  const x1 = Math.min(r.x + r.w, viewW);
  for (let i = a; i < notes.length; i++) {
    const n = notes[i];
    if (n.t >= src1) break;
    if (n.t + n.d <= src0) continue;
    const c = st.channels[n.ch];
    const off = c && c.on === false;
    const x = r.x + (n.t - src0) * pps;
    if (x > x1) break;
    const drum = n.ch === DRUM_CH;
    const w = drum ? Math.max(2, Math.min(5, 0.06 * pps)) : Math.max(2, n.d * pps - 1);
    if (x + w < x0) continue;
    ctx.globalAlpha = off ? 0.18 : 0.92;
    ctx.fillStyle = MIDI_COLORS[n.ch % 16];
    const y = drum ? r.y + r.h - 4 - ((n.p % 12) / 12) * Math.min(18, r.h * 0.25) - 2 : yOf(n.p);
    ctx.fillRect(x, y, w, drum ? 2.5 : rowH);
  }
  ctx.globalAlpha = 1;
}

/** Fereastra „Canale…”: instrumentul, pornit / oprit și volumul fiecărui canal; transpunerea; ieșirea pistei. */
export async function channelsDialog(mt, track) {
  const p = mt.project;
  const srcs = trackMidiSources(p, track);
  const src = srcs.find((s) => mt.selectedClip && findClip(p, mt.selectedClip) && findClip(p, mt.selectedClip).clip.sourceId === s.id) || srcs[0];
  if (!src) return toast(_t('Pe pista asta nu e niciun fișier MIDI.'));
  const st = JSON.parse(JSON.stringify(src.settings));
  const rows = [];
  const chans = Object.keys(src.midi.channels).sort((x, y) => Number(x) - Number(y));
  for (const ch of chans) {
    const info = src.midi.channels[ch];
    const c = st.channels[ch];
    const on = h('input', { type: 'checkbox', checked: c.on !== false || null, 'data-role': 'mc-on' });
    const fileInst = instrumentForProgram(info.program, Number(ch));
    const sel = h(
      'select',
      { class: 'input', 'data-role': 'mc-inst' },
      h('option', { value: 'auto', selected: c.inst === 'auto' || null }, _t('Ca în fișier ({0})', instName(fileInst).toLowerCase())),
      ...INSTRUMENTS.map((i) => h('option', { value: i.id, selected: c.inst === i.id || null }, _t(i.name))),
    );
    const vol = h('input', { type: 'range', class: 'range', min: '0', max: '150', step: '1', value: String(Math.round((c.vol == null ? 1 : c.vol) * 100)), 'data-role': 'mc-vol' });
    const volVal = h('span', { class: 'mono muted mc-volv' }, `${vol.value}%`);
    vol.addEventListener('input', () => (volVal.textContent = `${vol.value}%`));
    const label = `${_t('Canalul {0}', Number(ch) + 1)}${info.name ? ` · ${info.name}` : ''}`;
    rows.push({ ch, on, sel, vol });
    rows[rows.length - 1].el = h('div', { class: 'mc-row', 'data-ch': ch }, on, h('span', { class: 'mc-sw', style: { background: MIDI_COLORS[Number(ch) % 16] } }), h('span', { class: 'mc-name' }, label, h('small', { class: 'muted' }, ` · ${_t('{0} note', info.count)}`)), sel, h('span', { class: 'mc-vol' }, vol, volVal));
  }
  const tr = h('select', { class: 'input', 'data-role': 'mc-transpose' }, ...Array.from({ length: 25 }, (_, i) => i - 12).map((k) => h('option', { value: String(k), selected: k === (st.transpose || 0) || null }, k === 0 ? _t('0 (ca în fișier)') : _t('{0} semitonuri', k > 0 ? `+${k}` : k))));
  const outs = midiOutputs(mt.app);
  const out = h(
    'select',
    { class: 'input', 'data-role': 'mc-out' },
    h('option', { value: '' }, _t('Sintetizatorul din program')),
    ...outs.map((o) => h('option', { value: o.name, selected: track.midiOut === o.name || null }, o.name)),
    track.midiOut && !outs.some((o) => o.name === track.midiOut) ? h('option', { value: track.midiOut, selected: true }, _t('{0} (neconectat)', track.midiOut)) : null,
  );
  const v = await modal({
    title: _t('Canalele din „{0}”', src.name),
    className: 'mc-modal',
    wide: true,
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t('Ce instrumente se aud și cu ce sună. Tempo-ul fișierului: {0} BPM; durata: {1}.', String(src.midi.bpm).replace('.', ','), formatTime(src.midi.duration))),
      h('div', { class: 'mc-row head' }, h('span', {}), h('span', {}), h('span', {}, _t('Ce e în fișier')), h('span', {}, _t('Cu ce sună')), h('span', {}, _t('Volum'))),
      ...rows.map((r) => r.el),
      h('div', { class: 'mc-grid' }, h('label', { class: 'field' }, h('span', {}, _t('Transpune')), tr), h('label', { class: 'field' }, h('span', {}, _t('Se aude prin')), out)),
      h('p', { class: 'muted small' }, _t('Printr-un aparat MIDI (de exemplu un pian digital) pista se aude doar la redare: nu intră în mixdown și export. Tobele nu se transpun.')),
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Aplică'), value: 'ok', primary: true, role: 'mc-ok' },
    ],
  });
  if (v !== 'ok') return null;
  for (const r of rows) st.channels[r.ch] = { on: r.on.checked, inst: r.sel.value, vol: Number(r.vol.value) / 100 };
  st.transpose = Number(tr.value) || 0;
  const before = snapshotTracks(p);
  const changed = JSON.stringify(st) !== JSON.stringify(src.settings);
  const newOut = out.value || undefined;
  if (!changed && newOut === track.midiOut) return null;
  const oldSt = src.settings;
  const oldOut = track.midiOut;
  if (newOut) track.midiOut = newOut;
  else delete track.midiOut;
  if (changed) {
    src.settings = st;
    try {
      await renderSource(p, src);
    } catch (e) {
      // sunetul vechi a rămas (se schimbă doar la sfârșit): și setările revin
      src.settings = oldSt;
      if (oldOut) track.midiOut = oldOut;
      else delete track.midiOut;
      if (e && e.name === 'AbortError') return toast(_t('Anulat.'));
      return toast(_t('Nu am putut cânta „{0}”: {1}', src.name, (e && e.message) || e), 'error', 8000);
    }
  }
  mt.commit(before);
  mt.afterMidiChange();
  return st;
}
