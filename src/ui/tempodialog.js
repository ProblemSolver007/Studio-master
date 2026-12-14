// Fereastra „Tempo și metronom” (1.22, ca tempo-ul din „Session Properties” al lui Cool Edit Pro): BPM (scris sau
// „bătut” cu T), măsura, unde începe prima bară; metronomul (sunet, volum, numărătoare); rigla în bare, prinderea de bătăi.

import { h, modal } from './dom.js';
import { _t } from '../i18n.js';
import { getSettings } from '../settings.js';
import { tempoOf, tapTempo, BPM_MIN, BPM_MAX, barDur } from '../audio/tempo.js';
import { METRO_SOUNDS, Metronome } from '../audio/metronome.js';
import { fmtTime, parseTimeFmt } from '../audio/timefmt.js';
import { getAudioContext, resumeAudio, getOutputBus } from '../audio/engine.js';

export const SOUND_NAMES = { wood: _t('Lemn'), click: _t('Clic scurt'), beep: _t('Bip') };

/**
 * Întoarce {tempo, settings: {metronome, metroSound, metroVolume, countIn, snapBeats}, barsView} sau null (Renunță).
 * `cursor` = secunda cursorului (pentru „Prima bară la cursor”).
 */
export async function tempoDialog({ project, cursor = 0 }) {
  const tp = tempoOf(project);
  const s = getSettings();
  const bpm = h('input', { class: 'input tempo-in', type: 'number', min: String(BPM_MIN), max: String(BPM_MAX), step: '0.1', value: String(tp.bpm), 'data-role': 'tempo-bpm', 'aria-label': 'BPM' });
  const taps = [];
  const tapBtn = h('button', { class: 'btn', type: 'button', 'data-role': 'tempo-tap', title: _t('Apasă de câteva ori în ritmul melodiei (sau tasta T): BPM-ul se calculează singur') }, _t('Bate tempo-ul (T)'));
  const tap = () => {
    const now = performance.now();
    if (taps.length && now - taps[taps.length - 1] > 2500) taps.length = 0; // pauză lungă = o iei de la capăt
    taps.push(now);
    const v = tapTempo(taps);
    if (v) bpm.value = String(v);
    tapBtn.classList.add('on');
    setTimeout(() => tapBtn.classList.remove('on'), 90);
  };
  tapBtn.addEventListener('click', tap);
  const num = h('select', { class: 'input tempo-sel', 'data-role': 'tempo-num', 'aria-label': _t('Bătăi pe bară') }, ...Array.from({ length: 16 }, (_, i) => h('option', { value: String(i + 1), selected: tp.num === i + 1 || null }, String(i + 1))));
  const den = h('select', { class: 'input tempo-sel', 'data-role': 'tempo-den', 'aria-label': _t('Nota bătăii') }, ...[2, 4, 8, 16].map((d) => h('option', { value: String(d), selected: tp.den === d || null }, String(d))));
  const off = h('input', { class: 'input tempo-in wide', value: fmtTime(tp.offset, 'dec'), 'data-role': 'tempo-offset', 'aria-label': _t('Prima bară începe la') });
  const offCur = h('button', { class: 'btn', type: 'button', 'data-role': 'tempo-offset-cursor' }, _t('La cursor'));
  offCur.addEventListener('click', () => (off.value = fmtTime(cursor, 'dec')));

  const metroOn = h('input', { type: 'checkbox', checked: s.metronome ? true : null, 'data-role': 'metro-on' });
  const count = h('select', { class: 'input tempo-sel', 'data-role': 'metro-countin' }, ...[0, 1, 2].map((n) => h('option', { value: String(n), selected: (s.countIn || 0) === n || null }, n === 0 ? _t('fără') : n === 1 ? _t('o bară') : _t('două bare'))));
  const sound = h('select', { class: 'input', 'data-role': 'metro-sound' }, ...METRO_SOUNDS.map((k) => h('option', { value: k, selected: (s.metroSound || 'wood') === k || null }, SOUND_NAMES[k])));
  const vol = h('input', { type: 'range', class: 'range', min: '0', max: '100', step: '1', value: String(s.metroVolume == null ? 70 : s.metroVolume), 'data-role': 'metro-volume', 'aria-label': _t('Volumul metronomului') });
  const volVal = h('span', { class: 'mini-val' }, `${vol.value}%`);
  vol.addEventListener('input', () => (volVal.textContent = `${vol.value}%`));
  // „Probează”: o bară de clicuri, cu tempo-ul și sunetul din fereastră
  let probe = null;
  const tryBtn = h('button', { class: 'btn', type: 'button', 'data-role': 'metro-try' }, _t('▶ Probează'));
  tryBtn.addEventListener('click', async () => {
    await resumeAudio();
    const t = read();
    if (!probe) probe = new Metronome(getAudioContext(), getOutputBus());
    const now = getAudioContext().currentTime + 0.05;
    probe.start({ tempo: t, from: t.offset, t0: now, until: t.offset + barDur(t) - 0.001, volume: +vol.value, sound: sound.value });
    setTimeout(() => probe && probe.stop(), barDur(t) * 1000 + 400);
  });

  const bars = h('input', { type: 'checkbox', checked: s.timeFormat === 'bars' ? true : null, 'data-role': 'tempo-bars-view' });
  const snap = h('input', { type: 'checkbox', checked: s.snapBeats ? true : null, 'data-role': 'tempo-snap' });
  const err = h('p', { class: 'tempo-err', 'data-role': 'tempo-err' });

  const read = () => {
    const o = parseTimeFmt(off.value, 'dec');
    return tempoOf({ tempo: { bpm: parseFloat(String(bpm.value).replace(',', '.')), num: +num.value, den: +den.value, offset: isFinite(o) ? o : tp.offset } });
  };
  const sec = (t) => h('div', { class: 'tempo-sec' }, t);
  const body = h(
    'div',
    { class: 'form tempo-form' },
    sec(_t('Tempo')),
    h('div', { class: 'field' }, h('span', {}, _t('Tempo')), h('span', { class: 'tempo-pair' }, bpm, h('span', { class: 'muted' }, 'BPM'), tapBtn)),
    h('div', { class: 'field' }, h('span', {}, _t('Măsura')), h('span', { class: 'tempo-pair' }, num, h('span', { class: 'muted' }, '/'), den)),
    h('div', { class: 'field' }, h('span', {}, _t('Prima bară începe la')), h('span', { class: 'tempo-pair' }, off, offCur)),
    sec(_t('Metronom')),
    h('label', { class: 'check' }, metroOn, h('span', {}, _t('Se aude la redare și la înregistrare (nu intră în export)'))),
    h('label', { class: 'field' }, h('span', {}, _t('Numărătoare înainte de înregistrare')), h('span', { class: 'tempo-pair' }, count)),
    h('div', { class: 'field' }, h('span', {}, _t('Sunetul')), h('span', { class: 'tempo-pair' }, sound, tryBtn)),
    h('label', { class: 'field' }, h('span', {}, _t('Volumul')), h('span', { class: 'tempo-pair grow' }, vol, volVal)),
    sec(_t('Afișare')),
    h('label', { class: 'check' }, bars, h('span', {}, _t('Rigla și ceasul în bare și bătăi'))),
    h('label', { class: 'check' }, snap, h('span', {}, _t('Clipurile se prind de bătăi când le muți'))),
    err,
  );
  const v = await modal({
    title: _t('Tempo și metronom'),
    body,
    className: 'tempo-modal',
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: 'OK', value: 'ok', primary: true, role: 'tempo-ok' },
    ],
    onKey: (e, close) => {
      if ((e.key === 't' || e.key === 'T') && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
        e.preventDefault();
        tap();
      } else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') close('ok');
    },
    onClose: () => probe && probe.stop(),
  });
  if (probe) probe.stop();
  if (v !== 'ok') return null;
  return {
    tempo: read(),
    settings: { metronome: metroOn.checked, metroSound: sound.value, metroVolume: +vol.value, countIn: +count.value, snapBeats: snap.checked },
    barsView: bars.checked,
  };
}
