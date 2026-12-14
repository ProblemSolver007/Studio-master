// Controlerul USB / MIDI (1.31, varianta C aleasă de proprietar: modul „Învață” pe ecran). Aici: citirea mesajelor
// MIDI, ce înseamnă un buton fizic („cheia” lui), modul automat pentru controlerele obișnuite (Mackie Control și MMC)
// și transformarea valorilor (fader absolut, buton rotativ relativ). Funcții pure (testate în v131); legarea de
// program e în ui/midilearn.js.

import { rateByCode, tcToSeconds } from './mtc.js';

const MMC_CMDS = { 1: 'stop', 2: 'play', 3: 'play', 4: 'ff', 5: 'rew', 6: 'rec', 7: 'recexit', 9: 'pause' };
const tcOf = (hh, mm, ss, ff) => ({ h: hh & 0x1f, m: mm & 0x3f, s: ss & 0x3f, f: ff & 0x1f });

/**
 * Un mesaj MIDI ca obiect: {type: 'note' | 'noteoff' | 'cc' | 'pb' | 'pc' | 'mmc' | 'sysex', ch (0…15), num, val};
 * la MMC {cmd: 'play' | 'stop' | 'rec' | 'ff' | 'rew' | 'pause' | 'locate', time (la „locate”, secunde)}; la MTC
 * (1.33) {type: 'mtc', time, rate} (timpul întreg) sau {type: 'mtcqf', piece, val} (o bucată). null = mesaj care nu
 * ne interesează (ceasul MIDI, active sensing…).
 */
export function parseMidi(d) {
  if (!d || !d.length) return null;
  const s = d[0];
  if (s === 0xf1 && d.length >= 2) return { type: 'mtcqf', piece: (d[1] >> 4) & 7, val: d[1] & 15 };
  if (s === 0xf0) {
    if (d[1] === 0x7f && d[3] === 0x01 && d[4] === 0x01 && d.length >= 9) {
      const rate = rateByCode(d[5] >> 5);
      return { type: 'mtc', time: tcToSeconds(tcOf(d[5], d[6], d[7], d[8]), rate), rate };
    }
    if (d[1] === 0x7f && d[3] === 0x06 && d.length >= 6) {
      const c = d[4];
      if (c === 0x44 && d[5] === 0x06 && d[6] === 0x01 && d.length >= 12) {
        const rate = rateByCode(d[7] >> 5);
        return { type: 'mmc', cmd: 'locate', time: tcToSeconds(tcOf(d[7], d[8], d[9], d[10]), rate) + (d[11] & 0x7f) / (100 * rate.real) };
      }
      return { type: 'mmc', cmd: MMC_CMDS[c] || `mmc${c}` };
    }
    return { type: 'sysex' };
  }
  if (s < 0x80 || s >= 0xf0) return null;
  const t = s & 0xf0;
  const ch = s & 0x0f;
  if (t === 0x90) return d[2] > 0 ? { type: 'note', ch, num: d[1], val: d[2] } : { type: 'noteoff', ch, num: d[1], val: 0 };
  if (t === 0x80) return { type: 'noteoff', ch, num: d[1], val: 0 };
  if (t === 0xb0) return { type: 'cc', ch, num: d[1], val: d[2] };
  if (t === 0xe0) return { type: 'pb', ch, val: ((d[2] & 0x7f) << 7) | (d[1] & 0x7f) };
  if (t === 0xc0) return { type: 'pc', ch, num: d[1] };
  return null;
}

/** „Cheia” butonului fizic care a trimis mesajul (aceeași la apăsare și la eliberare); null = nu se poate lega. */
export function keyOf(m) {
  if (!m) return null;
  if (m.type === 'note' || m.type === 'noteoff') return `note:${m.ch}:${m.num}`;
  if (m.type === 'cc') return `cc:${m.ch}:${m.num}`;
  if (m.type === 'pb') return `pb:${m.ch}`;
  if (m.type === 'pc') return `pc:${m.ch}:${m.num}`;
  if (m.type === 'mmc' && m.cmd !== 'locate') return `mmc:${m.cmd}`;
  return null;
}

/** Se poate învăța din mesajul ăsta? (eliberarea unei note sau un CC la 0 nu, ca să nu se lege la ridicarea degetului) */
export const learnable = (m) => !!m && (m.type === 'note' || m.type === 'pb' || m.type === 'pc' || (m.type === 'mmc' && m.cmd !== 'locate') || (m.type === 'cc' && m.val > 0));

const MMC_NAMES = { play: 'Play', stop: 'Stop', rec: 'Rec', ff: 'FF', rew: 'Rew', pause: 'Pause', recexit: 'Rec off' };

/** Numele cheii, pentru oameni: „CC 16”, „Nota 94 · canal 2”, „Pitch Bend · canal 9”, „MMC Play”. */
export function keyLabel(key, tr = (s, ...a) => a.reduce((x, v, i) => x.replace(`{${i}}`, v), s)) {
  const [t, a, b] = String(key || '').split(':');
  const ch = (c) => (Number(c) ? tr(' · canal {0}', Number(c) + 1) : '');
  if (t === 'note') return tr('Nota {0}', b) + ch(a);
  if (t === 'cc') return `CC ${b}${ch(a)}`;
  if (t === 'pb') return tr('Pitch Bend · canal {0}', Number(a) + 1);
  if (t === 'pc') return tr('Program {0}', Number(b) + 1) + ch(a);
  if (t === 'mmc') return `MMC ${MMC_NAMES[a] || a}`;
  return String(key || '?');
}

// Mackie Control (butoanele de pe canalul 1, ca la controlerele DAW obișnuite)
export const MACKIE_BUTTONS = { 91: 'rew', 92: 'ff', 93: 'stop', 94: 'play', 95: 'rec', 86: 'loop', 84: 'marker', 81: 'undo' };
export const MACKIE_LEDS = { play: 94, stop: 93, rec: 95, loop: 86 };
export const MACKIE_JOG_CC = 60;

/**
 * Modul automat: ce face un mesaj pe un controler Mackie Control / MMC. Ținta: {kind: 'transport', id} (play, stop,
 * rec, rew, ff, loop, home, end), {kind: 'cmd', id: 'marker' | 'undo'}, {kind: 'track', index, ctl: 'vol' | 'pan' |
 * 'mute' | 'solo' | 'arm', relative}, {kind: 'master'}, {kind: 'jog'}, {kind: 'locate', time}; null = nimic.
 */
export function autoTarget(m) {
  if (!m) return null;
  if (m.type === 'mmc') {
    if (m.cmd === 'locate') return { kind: 'locate', time: m.time };
    if (m.cmd === 'pause') return { kind: 'transport', id: 'play' };
    if (['play', 'stop', 'rec', 'ff', 'rew'].includes(m.cmd)) return { kind: 'transport', id: m.cmd };
    return null;
  }
  if ((m.type === 'note' || m.type === 'noteoff') && m.ch === 0) {
    const b = MACKIE_BUTTONS[m.num];
    if (b === 'marker' || b === 'undo') return { kind: 'cmd', id: b };
    if (b) return { kind: 'transport', id: b };
    if (m.num <= 7) return { kind: 'track', index: m.num, ctl: 'arm' };
    if (m.num >= 8 && m.num <= 15) return { kind: 'track', index: m.num - 8, ctl: 'solo' };
    if (m.num >= 16 && m.num <= 23) return { kind: 'track', index: m.num - 16, ctl: 'mute' };
    return null;
  }
  if (m.type === 'pb') {
    if (m.ch <= 7) return { kind: 'track', index: m.ch, ctl: 'vol' };
    if (m.ch === 8) return { kind: 'master' };
    return null;
  }
  if (m.type === 'cc' && m.ch === 0) {
    if (m.num >= 16 && m.num <= 23) return { kind: 'track', index: m.num - 16, ctl: 'pan', relative: true };
    if (m.num === MACKIE_JOG_CC) return { kind: 'jog' };
  }
  return null;
}

/** Ținte care se mișcă pe o scară (fader, buton rotativ); restul sunt butoane (se apasă). */
export const isContinuous = (t) => !!t && (t.kind === 'master' || t.kind === 'jog' || (t.kind === 'track' && (t.ctl === 'vol' || t.ctl === 'pan')));

/** Valoarea unui fader / buton rotativ absolut, între 0 și 1 (null la mesajele fără valoare de scară). */
export function absValue(m) {
  if (!m) return null;
  if (m.type === 'pb') return m.val / 16383;
  if (m.type === 'cc') return m.val / 127;
  return null;
}

/**
 * Pasul unui buton rotativ fără capăt (rotița „jog”, V-Pot-urile Mackie): + spre dreapta, − spre stânga. Merge cu
 * felurile obișnuite: 1…63 = +, 65…95 = − (semn și mărime, ca la Mackie), 96…127 = − (complement față de 2, 127 = −1).
 */
export function relDelta(val) {
  if (val === 0 || val === 64) return 0;
  if (val < 64) return val;
  if (val >= 96) return -(128 - val);
  return -(val - 64);
}

/**
 * Apăsarea unui buton: nota (viteza > 0), MMC, Program Change, sau un CC care trece de jumătate (de jos în sus) —
 * `prev` = valoarea de dinainte a aceluiași CC.
 */
export function isPress(m, prev = 0) {
  if (!m) return false;
  if (m.type === 'note' || m.type === 'mmc' || m.type === 'pc') return true;
  if (m.type === 'cc') return m.val >= 64 && (prev == null || prev < 64);
  return false;
}

/** Luminile Mackie de trimis când se schimbă starea: [[0x90, nota, 127 | 0], …]. */
export function ledMessages(state, prev = {}) {
  const out = [];
  for (const [k, note] of Object.entries(MACKIE_LEDS)) {
    if (!!state[k] !== !!prev[k] || prev[k] === undefined) out.push([0x90, note, state[k] ? 127 : 0]);
  }
  return out;
}
