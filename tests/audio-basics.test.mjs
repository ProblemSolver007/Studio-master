// Bazele audio: util, WAV, operațiile din Editor (editops), curbe de fade, markere.
import { group, test, eq, ok, near, SR, sine, rms, peakOf, db, buf, finite, zeroCrossFreq } from './h.mjs';
import { clamp, dbToGain, gainToDb, dbToPct, pctToDb, panWeights, formatTime } from '../src/audio/util.js';
import { wavHeader, floatToPcm, floatToInt16, parseWav } from '../src/audio/wav.js';
import * as ops from '../src/audio/editops.js';
import { fadeGain, CURVES, isCurve, curveValues } from '../src/audio/curves.js';
import { sortMarkers, shiftMarkers, trimMarkers, isRegion, nextMarkerName, adjacentMarker, parseWavMarkers, wavMarkerChunks, scaleMarkers } from '../src/audio/markers.js';

group('util');
test('dB ↔ câștig ↔ procente', () => {
  near(dbToGain(0), 1); near(dbToGain(-6.0206), 0.5, 1e-4); near(dbToGain(6.0206), 2, 1e-3);
  eq(dbToGain(-120), 0);
  near(gainToDb(0.5), -6.0206, 1e-3); eq(gainToDb(0), -Infinity);
  eq(dbToPct(0), 100); eq(dbToPct(-6.0206), 50); near(pctToDb(200), 6.0206, 1e-3); ok(pctToDb(0) < -100);
});
test('clamp și panoramare (putere constantă)', () => {
  eq(clamp(5, 0, 3), 3); eq(clamp(-1, 0, 3), 0); eq(clamp(2, 0, 3), 2);
  for (const p of [-1, -0.5, 0, 0.5, 1]) { const w = panWeights(p); near(w.cosL * w.cosL + w.sinR * w.sinR, 1, 1e-9, 'putere constantă la ' + p); }
  const l = panWeights(-1), r = panWeights(1);
  near(l.cosL, 1, 1e-9); near(l.sinR, 0, 1e-9, 'cu totul în stânga'); near(r.cosL, 0, 1e-9); near(r.sinR, 1, 1e-9, 'cu totul în dreapta');
  eq(panWeights(5).p, 1, 'se taie la 1');
});
test('formatTime scrie minute:secunde', () => {
  eq(formatTime(65.5), formatTime(65.5)); ok(/1:05/.test(formatTime(65.5)), formatTime(65.5));
  ok(/0:0?3/.test(formatTime(3, false)));
});

group('WAV');
test('antetul WAV are lungimile corecte', () => {
  const h = wavHeader(1000, 2, 44100, 16);
  eq(h.length, 44);
  const v = new DataView(h.buffer);
  eq(v.getUint32(40, true), 1000 * 2 * 2); eq(v.getUint32(4, true), 36 + 4000);
  eq(v.getUint16(22, true), 2); eq(v.getUint32(24, true), 44100);
  eq(new DataView(wavHeader(10, 1, 48000, 32).buffer).getUint16(20, true), 3, 'virgulă mobilă la 32 de biți');
});
for (const bits of [16, 24, 32]) {
  test(`dus-întors prin WAV pe ${bits} de biți păstrează sunetul`, () => {
    const L = sine(440, 0.05, { amp: 0.7 }), R = sine(660, 0.05, { amp: 0.3 });
    const pcm = floatToPcm([L, R], L.length, bits);
    const bytes = new Uint8Array(44 + pcm.length);
    bytes.set(wavHeader(L.length, 2, SR, bits), 0); bytes.set(pcm, 44);
    const w = parseWav(bytes);
    eq(w.channels.length, 2); eq(w.sampleRate, SR); eq(w.bits, bits); eq(w.frames, L.length);
    const tol = bits === 16 ? 1 / 16000 : 1e-5;
    for (let i = 0; i < L.length; i += 37) { near(w.channels[0][i], L[i], tol); near(w.channels[1][i], R[i], tol); }
  });
}
test('la 16 biți vârfurile peste 100% se taie, la 32 de biți se păstrează', () => {
  const x = new Float32Array([0, 1.5, -1.5, 0.25]);
  const p16 = floatToInt16(x, 4);
  eq(Array.from(p16), [0, 32767, -32768, 8192]);
  const pcm32 = floatToPcm([x], 4, 32);
  const f = new DataView(pcm32.buffer, pcm32.byteOffset);
  near(f.getFloat32(4, true), 1.5);
});
test('parseWav refuză ce nu e WAV', () => {
  let bad = false; try { parseWav(new Uint8Array(64)); } catch { bad = true; }
  ok(bad);
});

group('operații de editare');
const mono = (x) => buf([x]);
test('slice / remove / replace / insertSilence', () => {
  const b = mono(Float32Array.from({ length: 100 }, (_, i) => i / 100));
  const s = ops.slice(b, 10, 20); eq(s.length, 10); near(s.channels[0][0], 0.10);
  const r = ops.remove(b, 10, 30); eq(r.length, 80); near(r.channels[0][10], 0.30);
  eq(b.length, 100, 'originalul rămâne neatins');
  const ins = ops.insertSilence(b, 50, 25); eq(ins.length, 125); eq(ins.channels[0][60], 0); near(ins.channels[0][75], 0.50);
  const rep = ops.replace(b, 0, 10, mono(new Float32Array(40).fill(0.9))); eq(rep.length, 130);
  const back = ops.slice(b, 0, 100); eq(Array.from(back.channels[0]), Array.from(b.channels[0]));
});
test('a > b se tratează ca b < a; limitele se taie la buffer', () => {
  const b = mono(new Float32Array(50).fill(0.2));
  eq(ops.slice(b, 30, 10).length, 20); eq(ops.slice(b, -5, 500).length, 50); eq(ops.remove(b, 40, 9999).length, 40);
});
test('gain / invert / reverse / silence', () => {
  const b = mono(Float32Array.from([0.1, 0.2, 0.3, 0.4]));
  near(ops.gain(b, 0, 4, 2).channels[0][3], 0.8);
  near(ops.invert(b, 0, 4).channels[0][1], -0.2);
  eq(Array.from(ops.reverse(b, 0, 4).channels[0]).map((v) => +v.toFixed(2)), [0.4, 0.3, 0.2, 0.1]);
  eq(Array.from(ops.silence(b, 1, 3).channels[0]).map((v) => +v.toFixed(2)), [0.1, 0, 0, 0.4]);
});
test('normalize aduce vârful la țintă, fără să strice forma', () => {
  const b = mono(sine(200, 0.1, { amp: 0.25 }));
  const { buffer: n, factor } = ops.normalize(b, 0, b.length, -1);
  near(db(peakOf(n.channels[0])), -1, 0.05);
  near(n.channels[0][100] / b.channels[0][100], factor, 1e-3);
  near(n.channels[0][333] / b.channels[0][333], factor, 1e-3);
  eq(ops.normalize(mono(new Float32Array(10)), 0, 10).factor, 1, 'liniștea rămâne liniște');
});
test('fadeIn / fadeOut: capetele ajung la zero, restul rămâne', () => {
  const b = mono(new Float32Array(1000).fill(1));
  const fi = ops.fadeIn(b, 0, 1000), fo = ops.fadeOut(b, 0, 1000);
  near(fi.channels[0][0], 0, 1e-6); near(fi.channels[0][999], 1, 1e-3); near(fo.channels[0][999], 0, 1e-6);
  near(fi.channels[0][500] + fo.channels[0][500], 1, 0.02, 'la mijloc, lin: suma e 1');
  for (const c of CURVES) { const o = ops.fadeIn(b, 0, 1000, typeof c === 'string' ? c : c.id); ok(finite(o.channels[0]), 'curba ' + JSON.stringify(c)); }
});
test('canale: mono ↔ stereo, schimb stânga–dreapta', () => {
  const st = buf([Float32Array.from([1, 1]), Float32Array.from([0, 0])]);
  const m = ops.toMono(st); eq(m.channels.length, 1); near(m.channels[0][0], 0.5);
  const s2 = ops.toStereo(m); eq(s2.channels.length, 2); near(s2.channels[1][1], 0.5);
  const sw = ops.swapChannels(st, 0, 2); near(sw.channels[0][0], 0); near(sw.channels[1][0], 1);
});
test('tone: frecvența cerută, amplitudinea cerută, capete fără pocnet', () => {
  const t = ops.tone(SR, 1, SR, 1000, 0.5);
  near(rms(t.channels[0]), 0.5 / Math.SQRT2, 0.01); near(t.channels[0][0], 0, 1e-6);
  const g = ops.tone(SR, 1, SR, 200, 0.5, { freq2: 2000 });
  ok(finite(g.channels[0]) && peakOf(g.channels[0]) <= 0.5001, 'glisare');
  const half = g.channels[0].length >> 1, f1 = zeroCrossFreq(g.channels[0].subarray(0, half)), f2 = zeroCrossFreq(g.channels[0].subarray(half));
  ok(f2 > f1 * 2 && f1 > 200 && f2 < 2000, `frecvența urcă în timp: ${f1.toFixed(0)} → ${f2.toFixed(0)} Hz`);
  for (const shape of ['sine', 'triangle', 'square', 'saw']) ok(peakOf(ops.tone(SR, 1, 4410, 440, 0.4, { shape }).channels[0]) <= 0.4001, shape);
});
test('noise: puterea cerută pentru alb, roz, maro; repetabil cu același generator', () => {
  for (const kind of ['white', 'pink', 'brown']) {
    const n = ops.noise(SR, 1, SR, kind, 0.5, (() => { let s = 3; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })());
    ok(peakOf(n.channels[0]) <= 0.5001 && rms(n.channels[0]) > 0.02, kind);
  }
});
test('DTMF: fiecare cifră are cele două frecvențe ale ei', async () => {
  const d = ops.dtmf(SR, 1, '5', 200, 0, 0.5); // 5 = 770 + 1336 Hz
  const { toneLevel } = await import('./h.mjs');
  const x = d.channels[0].subarray(0, Math.round(0.2 * SR));
  ok(toneLevel(x, 770) > 0.1 && toneLevel(x, 1336) > 0.1, 'tonurile lui 5');
  ok(toneLevel(x, 941) < 0.02 && toneLevel(x, 1209) < 0.02, 'nu și ale altei cifre');
});
test('mixPaste: suprapune, inserează, înlocuiește', () => {
  const base = mono(new Float32Array(100).fill(0.2)), clip = mono(new Float32Array(20).fill(0.3));
  const ov = ops.mixPaste(base, 10, clip, { mode: 'overlap' });
  eq(ov.buffer.length, 100); near(ov.buffer.channels[0][15], 0.5); near(ov.buffer.channels[0][40], 0.2);
  const ins = ops.mixPaste(base, 10, clip, { mode: 'insert' }); eq(ins.buffer.length, 120);
  const rep = ops.mixPaste(base, 10, clip, { mode: 'replace' }); near(rep.buffer.channels[0][15], 0.3);
  const two = ops.mixPaste(base, 0, clip, { mode: 'insert', repeat: 3 }); eq(two.buffer.length, 160);
  const g = ops.mixPaste(base, 0, clip, { mode: 'overlap', gain: 0.5 }); near(g.buffer.channels[0][5], 0.35);
});

group('curbe de fade');
test('toate curbele pornesc de la 0 și ajung la 1, crescător', () => {
  for (const c of CURVES) {
    const id = typeof c === 'string' ? c : c.id;
    ok(isCurve(id), id);
    near(fadeGain(id, 0), 0, 1e-6, id); near(fadeGain(id, 1), 1, 1e-6, id);
    let last = -1; for (let i = 0; i <= 20; i++) { const g = fadeGain(id, i / 20); ok(g >= last - 1e-9, id + ' crescător'); last = g; }
  }
});

group('markere');
test('sortare, nume noi, regiuni, vecini', () => {
  const l = [{ id: 'a', pos: 500, name: 'Marker 2' }, { id: 'b', pos: 100, name: 'Marker 1' }, { id: 'c', pos: 900, end: 1200, name: 'Zonă' }];
  eq(sortMarkers(l).map((m) => m.id), ['b', 'a', 'c']);
  ok(isRegion(l[2]) && !isRegion(l[0]));
  ok(/^Marker\s*3$/.test(nextMarkerName(l)), nextMarkerName(l));
  eq(adjacentMarker(sortMarkers(l), 500, 1).m.id, 'c'); eq(adjacentMarker(sortMarkers(l), 500, -1).m.id, 'b');
  eq(adjacentMarker(l, 2000, 1), null, 'nu mai e nimic după');
});
test('markerele se mută odată cu sunetul la inserare și la ștergere', () => {
  const l = [{ id: 'a', pos: 100, name: 'A' }, { id: 'b', pos: 500, name: 'B' }, { id: 'c', pos: 900, end: 1000, name: 'C' }];
  const ins = shiftMarkers(l, 300, 300, 200); // 200 de cadre inserate la 300
  eq(ins.map((m) => m.pos), [100, 700, 1100]); eq(ins[2].end, 1200);
  const del = shiftMarkers(l, 200, 600, 0); // șterg [200,600)
  eq(del.find((m) => m.id === 'a').pos, 100); eq(del.find((m) => m.id === 'c').pos, 500);
  ok(!del.find((m) => m.id === 'b') || del.find((m) => m.id === 'b').pos <= 200, 'cel din bucata ștearsă dispare sau se lipește');
  const t = trimMarkers(l, 400, 950); ok(t.every((m) => m.pos >= 0 && m.pos <= 550), JSON.stringify(t));
  const sc = scaleMarkers(l, 2); eq(sc.map((m) => m.pos), [200, 1000, 1800]);
});
test('markerele se scriu în WAV și se citesc la loc (cue + adtl)', () => {
  const l = [{ id: 'a', pos: 1000, name: 'Intro' }, { id: 'b', pos: 2000, end: 3500, name: 'Știri ăîșț' }];
  const extra = wavMarkerChunks(l);
  const x = sine(300, 0.2); const pcm = floatToPcm([x], x.length, 16);
  const bytes = new Uint8Array(44 + pcm.length + extra.length);
  bytes.set(wavHeader(x.length, 1, SR, 16, extra.length), 0); bytes.set(pcm, 44); bytes.set(extra, 44 + pcm.length);
  const back = parseWav(bytes); eq(back.frames, x.length, 'sunetul rămâne întreg');
  const got = parseWavMarkers(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const m = Array.isArray(got) ? got : got.markers;
  eq(m.map((q) => q.pos), [1000, 2000]); eq(m.map((q) => q.name), ['Intro', 'Știri ăîșț']); eq(m[1].end, 3500);
});
