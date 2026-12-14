// Formate și cronometre: timp (SMPTE, CD, bare), MTC/MIDI, RAW, MD5, MIDI standard, schimbarea ratei, cuantizare.
import { group, test, eq, ok, near, SR, sine, rms, zeroCrossFreq } from './h.mjs';
import crypto from 'node:crypto';
import { fmtTime, parseTimeFmt, TIME_FORMATS } from '../src/audio/timefmt.js';
import { rateOf, framesToTc, tcToFrames, secondsToTc, tcToSeconds, fmtTc, parseTc, fullFrameMsg, qfEvents, mmcMsg, sppMsg, SYNC_RATE_IDS } from '../src/audio/mtc.js';
import { decodeRaw, rawFrames, isRawName } from '../src/audio/raw.js';
import { Md5 } from '../src/audio/md5.js';
import { parseSmf, isMidiName } from '../src/audio/smf.js';
import { Resampler, resampleAll } from '../src/audio/resample.js';
import { tempoOf, beatDur, barDur, beatsAt, timeOfBeat, snapToBeat, tapTempo } from '../src/audio/tempo.js';

group('timp');
test('SMPTE, CD și eșantioane: scriere și citire se întorc', () => {
  for (const f of ['smpte24', 'smpte25', 'smpte30', 'cd']) {
    for (const sec of [0, 1, 59.96, 61.5, 3599.92, 3661.24]) {
      const t = fmtTime(sec, f); const back = parseTimeFmt(t, f);
      ok(Math.abs(back - sec) <= 1 / TIME_FORMATS[f].fps + 1e-6, `${f} ${sec} → ${t} → ${back}`);
    }
  }
  eq(fmtTime(2, 'smpte25'), '00:00:02:00'); eq(fmtTime(1.04, 'smpte25'), '00:00:01:01'); eq(fmtTime(1, 'cd'), '00:01:00');
  eq(fmtTime(1, 'samples', 48000), '48000'); near(parseTimeFmt('48000', 'samples', 48000), 1);
});
test('parseTimeFmt: acceptă „83,5”, „1:23.5” și refuză gunoiul', () => {
  near(parseTimeFmt('83,5'), 83.5); near(parseTimeFmt('1:23.5'), 83.5); ok(Number.isNaN(parseTimeFmt('abc'))); ok(Number.isNaN(parseTimeFmt('')));
});
test('timp negativ sau infinit se scrie ca 0', () => { eq(fmtTime(-3, 'smpte30'), '00:00:00:00'); eq(fmtTime(Infinity, 'cd'), '00:00:00'); });

group('MTC / MIDI Machine Control');
test('cadre ↔ timecode, pe fiecare fel de cadre', () => {
  for (const id of SYNC_RATE_IDS) {
    const r = rateOf(id);
    for (const n of [0, 1, 29, 30, 1799, 1800, 1801, 17981, 17982, 107892, 300000]) {
      const tc = framesToTc(n, r); eq(tcToFrames(tc, r), n, `${id} cadrul ${n} → ${fmtTc(tc)}`);
    }
  }
  eq(fmtTc(framesToTc(1800, rateOf('30'))), '00:01:00:00');
  eq(fmtTc(framesToTc(1800, rateOf('2997'))), '00:01:00:02', 'drop-frame sare peste 00 și 01');
  eq(fmtTc(framesToTc(17982, rateOf('2997'))), '00:10:00:00', 'la 10 minute nu se sare');
});
test('secunde ↔ timecode și parseTc', () => {
  near(tcToSeconds(secondsToTc(3.5, '25'), '25'), 3.48, 0.05);
  near(parseTc('01:00:00:00', '25'), 3600); ok(Number.isNaN(parseTc('01:00:00:30', '25')), 'cadru peste 25'); ok(Number.isNaN(parseTc('nu e', '25')));
  near(parseTc('00:01:00;00', '2997'), parseTc('00:01:00;02', '2997'), 1e-9, 'cadrul inexistent trece la primul bun');
});
test('mesaje MIDI: cadrul întreg, MMC, pointer de poziție', () => {
  const m = fullFrameMsg(3661, '25');
  eq(m[0], 0xf0); eq(m[m.length - 1], 0xf7); eq(m.slice(0, 5), [0xf0, 0x7f, 0x7f, 0x01, 0x01]); eq(m[5] & 0x1f, 1); eq(m[6], 1); eq(m[7], 1);
  eq(mmcMsg('play')[0], 0xf0); eq(mmcMsg('play').at(-1), 0xf7); ok(mmcMsg('play')[4] !== mmcMsg('stop')[4]);
  eq(sppMsg(16), [0xf2, 16, 0]);
  const ev = qfEvents(0, 1, rateOf('25')); ok(ev.length >= 100 && ev.length <= 110, 'sfert de cadru la 25 fps: ~100/s, sunt ' + ev.length);
});

group('RAW');
test('decodeRaw: s16, u8, s24, f32, big-endian, decalaj', () => {
  const b16 = new ArrayBuffer(8); const v = new DataView(b16); [16384, -16384, 0, 32767].forEach((x, i) => v.setInt16(i * 2, x, true));
  const r = decodeRaw(b16, { kind: 's16', channels: 2 }); eq(r.channels.length, 2); eq(r.channels[0].length, 2);
  near(r.channels[0][0], 0.5); near(r.channels[1][0], -0.5); near(r.channels[1][1], 32767 / 32768);
  const be = new ArrayBuffer(2); new DataView(be).setInt16(0, 16384, false);
  near(decodeRaw(be, { kind: 's16', channels: 1, big: true }).channels[0][0], 0.5);
  const u = new Uint8Array([128, 255, 0]).buffer; const ur = decodeRaw(u, { kind: 'u8', channels: 1 }).channels[0];
  near(ur[0], 0); near(ur[1], 127 / 128); near(ur[2], -1);
  const s24 = new Uint8Array([0, 0, 0x40, 0, 0, 0xc0]).buffer; const sr24 = decodeRaw(s24, { kind: 's24', channels: 1 }).channels[0];
  near(sr24[0], 0.5); near(sr24[1], -0.5);
  const f = new Float32Array([0.25, -2, NaN]).buffer; const fr = decodeRaw(f, { kind: 'f32', channels: 1 }).channels[0];
  near(fr[0], 0.25); near(fr[1], -2); eq(fr[2], 0, 'NaN → 0');
  eq(rawFrames(1001, { kind: 's16', channels: 2, offset: 1 }), 250); eq(decodeRaw(b16, { kind: 's16', channels: 1, offset: 2 }).channels[0].length, 3);
  ok(isRawName('a.RAW') && isRawName('x.pcm') && !isRawName('x.wav'));
});

group('MD5');
test('Md5 dă același rezultat ca node:crypto, pe orice felie', () => {
  for (const n of [0, 1, 55, 56, 63, 64, 65, 1000, 100000]) {
    const x = new Uint8Array(n); for (let i = 0; i < n; i++) x[i] = (i * 31 + 7) & 255;
    const want = crypto.createHash('md5').update(x).digest('hex');
    const m = new Md5(); const cut = Math.floor(n / 3); m.update(x.subarray(0, cut)); m.update(x.subarray(cut));
    eq(Buffer.from(m.digest()).toString('hex'), want, 'lungime ' + n);
  }
});

group('MIDI standard');
test('parseSmf: un fișier făcut pe loc (două note, tempo 120)', () => {
  const trk = [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20,         // tempo 500000 µs = 120 BPM
    0x00, 0xc0, 0x05,                                  // program 5 pe canalul 0
    0x00, 0x90, 60, 100, 0x83, 0x60, 0x80, 60, 0,       // do (60) 480 de ticks = 0,5 s... 0x83 0x60 = 480
    0x00, 0x90, 64, 90, 0x83, 0x60, 0x80, 64, 0,
    0x00, 0xff, 0x2f, 0x00];
  const head = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0x01, 0xe0]; // format 0, 1 pistă, 480 ticks/sfert
  const bytes = new Uint8Array([...head, 0x4d, 0x54, 0x72, 0x6b, 0, 0, 0, trk.length, ...trk]);
  const m = parseSmf(bytes.buffer);
  eq(m.notes.length, 2); eq(m.notes.map((n) => n.p), [60, 64]); near(m.notes[0].d, 0.5, 1e-6); near(m.notes[1].t, 0.5, 1e-6);
  near(m.bpm, 120, 1e-6); near(m.duration, 1, 1e-6); eq(m.channels[0].program, 5);
  ok(isMidiName('a.MID') && isMidiName('x.kar') && !isMidiName('x.wav'));
  let bad = false; try { parseSmf(new Uint8Array(50).buffer); } catch { bad = true; } ok(bad, 'nu e MIDI');
});

group('rata de eșantionare');
test('48000 → 44100: lungime exactă, ton păstrat, fără zgomot mare', () => {
  const x = sine(1000, 1, { sr: 48000, amp: 0.5 });
  const [y] = resampleAll([x], 48000, 44100);
  eq(y.length, 44100);
  const mid = y.subarray(2000, 42000); near(zeroCrossFreq(mid, 44100), 1000, 5);
  near(rms(mid), 0.5 / Math.SQRT2, 0.01);
});
test('22050 → 44100 și înapoi păstrează sinusul', () => {
  const x = sine(500, 1, { sr: 22050, amp: 0.4 });
  const [up] = resampleAll([x], 22050, 44100); eq(up.length, 44100);
  const [dn] = resampleAll([up], 44100, 22050); eq(dn.length, 22050);
  let e = 0; for (let i = 2000; i < 20000; i++) e = Math.max(e, Math.abs(dn[i] - x[i])); ok(e < 0.01, 'eroare ' + e);
});
test('aceeași rată: nimic nu se schimbă', () => { const x = [sine(300, 0.1)]; eq(resampleAll(x, 44100, 44100), x); });

group('tempo');
test('bare și bătăi: conversii și apropiere de bătaie', () => {
  const tp = { bpm: 120, num: 4, offset: 0 };
  near(beatDur(tp), 0.5); near(barDur(tp), 2); near(beatsAt(tp, 3), 6); near(timeOfBeat(tp, 6), 3);
  near(snapToBeat(tp, 0.76), 1, 1e-9); near(snapToBeat(tp, 0.74), 0.5, 1e-9); near(snapToBeat(tp, 0.3, 2), 0.25, 1e-9);
  near(tapTempo([0, 500, 1000, 1500, 2000]), 120, 0.5); eq(tapTempo([100]), null, 'o singură apăsare nu ajunge');
});
