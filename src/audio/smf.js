// Fișierele MIDI (1.32, pista MIDI ca în Cool Edit Pro; varianta A aleasă de proprietar): citirea unui Standard MIDI
// File (.mid / .midi / .kar, formatele 0 și 1) în note cu timpi în secunde. Funcții pure (testate în v132).
//  - tempo-urile din fișier (și schimbările lor) se aplică; diviziunea SMPTE merge și ea;
//  - „running status”, nota pornită cu viteza 0 = oprită, aceeași notă pornită de două ori (se închide pe rând);
//  - pedala de sustain (CC 64): notele se lungesc până se ridică pedala;
//  - pe fiecare canal: primul program (instrumentul), volumul (CC 7), panoramarea (CC 10), numele pistei.

export const MIDI_EXT = ['mid', 'midi', 'kar'];
export const isMidiName = (name) => String(name || '').includes('.') && MIDI_EXT.includes(String(name).split('.').pop().toLowerCase());
export const DRUM_CH = 9; // canalul 10 = tobe (General MIDI)

function vlq(v, pos) {
  let n = 0;
  let b;
  let k = 0;
  do {
    b = v.getUint8(pos.i++);
    n = (n << 7) | (b & 0x7f);
  } while (b & 0x80 && ++k < 4);
  return n;
}

const str = (v, at, len) => {
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(v.getUint8(at + i));
  return s;
};

/**
 * Citește fișierul. Întoarce {format, division, notes: [{t, d, p, v, ch}] (sortate după timp), channels: {ch: {program,
 * volume (0…1), pan (−1…1), name, count}}, bpm (primul tempo), duration (s, sfârșitul ultimei note), tempos: [{tick,
 * bpm}]}. Aruncă o eroare dacă nu e un fișier MIDI.
 */
export function parseSmf(arrayBuffer) {
  const buf = arrayBuffer instanceof ArrayBuffer ? arrayBuffer : arrayBuffer.buffer.slice(arrayBuffer.byteOffset, arrayBuffer.byteOffset + arrayBuffer.byteLength);
  const v = new DataView(buf);
  // RIFF RMID: MIDI-ul e în blocul „data”
  let base = 0;
  if (buf.byteLength >= 20 && str(v, 0, 4) === 'RIFF' && str(v, 8, 4) === 'RMID') {
    let p = 12;
    while (p + 8 <= buf.byteLength) {
      const id = str(v, p, 4);
      const len = v.getUint32(p + 4, true);
      if (id === 'data') {
        base = p + 8;
        break;
      }
      p += 8 + len + (len & 1);
    }
  }
  if (buf.byteLength < base + 14 || str(v, base, 4) !== 'MThd') throw new Error('not-midi');
  const hlen = v.getUint32(base + 4);
  const format = v.getUint16(base + 8);
  const ntrks = v.getUint16(base + 10);
  const div = v.getUint16(base + 12);
  const smpte = div & 0x8000;
  const tpq = smpte ? 0 : div || 480;
  const ticksPerSec = smpte ? (256 - (div >> 8)) * (div & 0xff) : 0;

  // 1. toate evenimentele din toate pistele, în ticks
  const evs = []; // {tick, ord, type, ch, a, b, tempo, trk}
  const names = [];
  let p = base + 8 + hlen;
  let ord = 0;
  for (let trk = 0; trk < ntrks && p + 8 <= buf.byteLength; trk++) {
    const id = str(v, p, 4);
    const len = v.getUint32(p + 4);
    const end = Math.min(buf.byteLength, p + 8 + len);
    if (id !== 'MTrk') {
      p = end;
      trk--;
      continue;
    }
    const pos = { i: p + 8 };
    let tick = 0;
    let status = 0;
    while (pos.i < end) {
      tick += vlq(v, pos);
      if (pos.i >= end) break;
      let b = v.getUint8(pos.i);
      if (b & 0x80) {
        pos.i++;
        if (b < 0xf0) status = b;
      } else if (status) b = status; // running status
      else break;
      if (b === 0xff) {
        const type = v.getUint8(pos.i++);
        const l = vlq(v, pos);
        if (type === 0x51 && l === 3) evs.push({ tick, ord: ord++, type: 'tempo', tempo: (v.getUint8(pos.i) << 16) | (v.getUint8(pos.i + 1) << 8) | v.getUint8(pos.i + 2), trk });
        else if (type === 0x03 && !names[trk]) names[trk] = str(v, pos.i, Math.min(l, 64)).replace(/\0/g, '').trim();
        pos.i += l;
        if (type === 0x2f) break;
        continue;
      }
      if (b === 0xf0 || b === 0xf7) {
        const l = vlq(v, pos);
        pos.i += l;
        continue;
      }
      const t = b & 0xf0;
      const ch = b & 0x0f;
      const a = v.getUint8(pos.i++);
      const two = t !== 0xc0 && t !== 0xd0;
      const c = two ? v.getUint8(pos.i++) : 0;
      if (t === 0x90 && c > 0) evs.push({ tick, ord: ord++, type: 'on', ch, a, b: c, trk });
      else if (t === 0x80 || (t === 0x90 && c === 0)) evs.push({ tick, ord: ord++, type: 'off', ch, a, trk });
      else if (t === 0xb0) evs.push({ tick, ord: ord++, type: 'cc', ch, a, b: c, trk });
      else if (t === 0xc0) evs.push({ tick, ord: ord++, type: 'pc', ch, a, trk });
    }
    p = end;
  }
  evs.sort((x, y) => x.tick - y.tick || x.ord - y.ord);

  // 2. ticks → secunde, cu tempo-urile (la SMPTE ticks-urile sunt direct în secunde)
  let us = 500000; // 120 BPM implicit
  let lastTick = 0;
  let sec = 0;
  const tempos = [];
  const toSec = (tick) => (smpte ? tick / ticksPerSec : sec + ((tick - lastTick) * us) / (tpq * 1e6));
  const channels = {};
  const chan = (ch) => (channels[ch] = channels[ch] || { program: null, volume: 1, pan: 0, name: '', count: 0 });
  const open = new Map(); // `${ch}:${p}` -> [{t, v}]
  const held = new Map(); // ch -> [{t, p, v}] notele ținute de pedală
  const pedal = new Set();
  const notes = [];
  const close = (ch, pitch, at) => {
    const k = `${ch}:${pitch}`;
    const stack = open.get(k);
    if (!stack || !stack.length) return;
    const n = stack.shift();
    if (pedal.has(ch)) {
      if (!held.has(ch)) held.set(ch, []);
      held.get(ch).push({ t: n.t, p: pitch, v: n.v });
    } else notes.push({ t: n.t, d: Math.max(0.005, at - n.t), p: pitch, v: n.v, ch });
  };
  for (const e of evs) {
    const t = toSec(e.tick);
    if (e.type === 'tempo') {
      if (!smpte) {
        sec = t;
        lastTick = e.tick;
        us = e.tempo || 500000;
      }
      tempos.push({ tick: e.tick, bpm: Math.round((60e6 / (e.tempo || 500000)) * 100) / 100 });
      continue;
    }
    const c = chan(e.ch);
    if (names[e.trk] && !c.name) c.name = names[e.trk];
    if (e.type === 'on') {
      const k = `${e.ch}:${e.a}`;
      if (!open.has(k)) open.set(k, []);
      open.get(k).push({ t, v: e.b });
      c.count++;
    } else if (e.type === 'off') close(e.ch, e.a, t);
    else if (e.type === 'pc') {
      if (c.program == null) c.program = e.a;
    } else if (e.type === 'cc') {
      if (e.a === 7 && c.count === 0) c.volume = e.b / 127;
      else if (e.a === 10 && c.count === 0) c.pan = Math.max(-1, Math.min(1, (e.b - 64) / 63));
      else if (e.a === 64) {
        if (e.b >= 64) pedal.add(e.ch);
        else if (pedal.has(e.ch)) {
          pedal.delete(e.ch);
          for (const n of held.get(e.ch) || []) notes.push({ t: n.t, d: Math.max(0.005, t - n.t), p: n.p, v: n.v, ch: e.ch });
          held.delete(e.ch);
        }
      } else if ((e.a === 123 || e.a === 120) && e.b === 0) {
        for (const [k, stack] of open) if (k.startsWith(`${e.ch}:`)) while (stack.length) close(e.ch, Number(k.split(':')[1]), t);
      }
    }
  }
  // ce a rămas deschis la sfârșit se închide la ultimul eveniment
  const tEnd = evs.length ? toSec(evs[evs.length - 1].tick) : 0;
  for (const [k, stack] of open) {
    const [ch, pitch] = k.split(':').map(Number);
    while (stack.length) {
      const n = stack.shift();
      notes.push({ t: n.t, d: Math.max(0.05, tEnd - n.t), p: pitch, v: n.v, ch });
    }
  }
  for (const [ch, list] of held) for (const n of list) notes.push({ t: n.t, d: Math.max(0.05, tEnd - n.t), p: n.p, v: n.v, ch });
  notes.sort((x, y) => x.t - y.t || x.p - y.p);
  for (const k of Object.keys(channels)) if (!channels[k].count) delete channels[k];
  const duration = notes.reduce((m, n) => Math.max(m, n.t + n.d), 0);
  return { format, division: div, notes, channels, bpm: tempos.length ? tempos[0].bpm : 120, tempos, duration };
}
