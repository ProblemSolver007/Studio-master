// Proiectul din Multitrack: pistă, clip, tăiere, inserare de timp, salvare/deschidere, crossfade automat, mixaj.
import { group, test, eq, ok, near, SR, sine, rms, peakOf, buf } from './h.mjs';
import { createProject, createTrack, createClip, projectDuration, splitClip, cutRange, insertTime, serializeProject, parseProjectFile, findClip, audibleTracks, createBus, isBus, MIN_CLIP, snapshotTracks, restoreTracks } from '../src/state/project.js';
import { applyAutoCrossfades, overlaps } from '../src/state/crossfade.js';
import { mixBlock } from '../src/audio/mixer.js';

/** Un proiect cu o pistă și un clip de un sinus de `sec` secunde. */
function demo(sec = 4, { start = 0, amp = 0.5 } = {}) {
  const p = createProject(SR);
  const src = { id: 'src1', name: 'ton.wav', path: null, buffer: buf([sine(440, sec, { amp })]) };
  p.sources.set(src.id, src);
  const t = createTrack(p); p.tracks.push(t);
  const c = createClip(src, start); t.clips.push(c);
  return { p, t, c, src };
}

group('proiect — clipuri');
test('createProject / createTrack / createClip: valori de pornire', () => {
  const { p, t, c } = demo(4);
  eq(p.sampleRate, SR); eq(p.tracks.length, 1); eq(t.volumeDb, 0); eq(t.pan, 0); eq(t.mute, false);
  near(c.duration, 4, 1e-9); eq(c.start, 0); eq(c.offset, 0); near(projectDuration(p), 4, 1e-9);
  eq(findClip(p, c.id).clip, c); eq(findClip(p, c.id).track, t); eq(findClip(p, 'nu-exista'), null);
  ok(createTrack(p).color !== t.color, 'culori diferite');
});
test('splitClip: două clipuri care se leagă fără pierdere', () => {
  const { p, t, c } = demo(4);
  const r = splitClip(t, c, 1.5);
  eq(t.clips.length, 2); near(c.duration, 1.5); near(r.start, 1.5); near(r.offset, 1.5); near(r.duration, 2.5); near(projectDuration(p), 4);
  eq(splitClip(t, c, 0.01), null, 'prea aproape de margine');
  eq(splitClip(t, r, 1.5 + 2.5 - 0.01), null);
});
test('cutRange: taie din mijloc → două clipuri; ripple închide golul', () => {
  const { p, t } = demo(4);
  const r = cutRange(p, 1, 2, null, { ripple: false });
  eq(r.cut, 1); eq(t.clips.length, 2); near(t.clips[0].duration, 1); near(t.clips[1].start, 2); near(t.clips[1].duration, 2);
  ok(t.clips[0].fadeOut > 0 && t.clips[1].fadeIn > 0, 'mici fade-uri la tăietură (fără clic)');
  const d = demo(4);
  cutRange(d.p, 1, 2, null, { ripple: true });
  near(d.t.clips[1].start, 1); near(projectDuration(d.p), 3);
});
test('cutRange: clipul din interior dispare; clipul blocat nu se atinge; zona goală nu face nimic', () => {
  const { p, t, c } = demo(2, { start: 5 });
  eq(cutRange(p, 0, 4).cut, 0, 'în afara clipului');
  eq(cutRange(p, 4, 9).cut, 1); eq(t.clips.length, 0, 'tot clipul era în zonă');
  const k = demo(2); k.c.locked = true; eq(cutRange(k.p, 0.5, 1).cut, 0); eq(k.t.clips.length, 1);
  eq(cutRange(demo(2).p, 1, 1).cut, 0);
});
test('cutRange doar pe pistele alese', () => {
  const { p, t } = demo(3);
  const t2 = createTrack(p); p.tracks.push(t2); t2.clips.push(createClip(p.sources.get('src1'), 0));
  cutRange(p, 1, 2, [t.id]);
  eq(t.clips.length, 2); eq(t2.clips.length, 1);
});
test('insertTime: mută ce urmează și rupe clipul de la locul inserării', () => {
  const { p, t } = demo(4);
  eq(insertTime(p, 1, 2), 1);
  eq(t.clips.length, 2); near(t.clips[0].duration, 1); near(t.clips[1].start, 3); near(projectDuration(p), 6);
  eq(insertTime(p, 0, 0), 0);
});
test('instantaneu de piste: restoreTracks readuce clipurile (pentru Undo)', () => {
  const { p, t } = demo(4);
  const snap = snapshotTracks(p);
  cutRange(p, 1, 2); eq(t.clips.length, 2);
  restoreTracks(p, snap); eq(p.tracks[0].clips.length, 1); near(p.tracks[0].clips[0].duration, 4);
});
test('piste: mute / solo / bus', () => {
  const { p, t } = demo(1);
  const t2 = createTrack(p); p.tracks.push(t2);
  eq(audibleTracks(p).length, 2);
  t.mute = true; eq(audibleTracks(p).length, 1);
  t.mute = false; t2.solo = true; eq(audibleTracks(p).map((x) => x.id), [t2.id]);
  const b = createBus(p, 'Voci'); ok(isBus(b) && !isBus(t));
});

group('proiect — salvare');
test('serializeProject → parseProjectFile: se întoarce același proiect', () => {
  const { p, t } = demo(3);
  p.name = 'Test ăîșț'; p.sources.get('src1').path = '/muzica/ton.wav'; p.markers = [{ id: 'm1', pos: 1, name: 'A' }];
  t.volumeDb = -3; t.pan = 0.25; t.clips[0].gainDb = 2; t.clips[0].fadeIn = 0.1;
  const text = serializeProject(p, (path) => 'rel/' + path.split('/').pop());
  const d = parseProjectFile(text);
  eq(d.app, 'Studio Master'); eq(d.name, 'Test ăîșț'); eq(d.sampleRate, SR);
  eq(d.sources[0].path, '/muzica/ton.wav'); eq(d.sources[0].relPath, 'rel/ton.wav');
  eq(d.tracks[0].volumeDb, -3); eq(d.tracks[0].pan, 0.25); eq(d.tracks[0].clips[0].gainDb, 2); eq(d.markers[0].name, 'A');
  ok(!('buffer' in d.sources[0]), 'sunetul nu intră în fișierul proiect');
});
test('parseProjectFile refuză ce nu e proiect', () => {
  for (const bad of ['{}', '{"app":"Alt Program","tracks":[]}', '{"app":"Studio Master"}', 'nu e json']) { let e = false; try { parseProjectFile(bad); } catch { e = true; } ok(e, bad); }
});

group('crossfade automat');
test('două clipuri suprapuse parțial primesc fade-uri care se completează; la dispariția suprapunerii se scot', () => {
  const { p, t, c, src } = demo(4);
  const c2 = createClip(src, 3); t.clips.push(c2); // se suprapun 1 s
  eq(overlaps(t).size, 2);
  ok(applyAutoCrossfades(p)); near(c.fadeOut, 1, 1e-6); near(c2.fadeIn, 1, 1e-6); eq(c.fadeOutCurve, 'sin');
  eq(applyAutoCrossfades(p), false, 'a doua trecere nu mai schimbă nimic');
  c2.start = 4.5; ok(applyAutoCrossfades(p)); eq(c.fadeOut, 0); eq(c2.fadeIn, 0);
});
test('fade pus de mână nu e atins', () => {
  const { p, t, c, src } = demo(4); c.fadeOut = 0.3;
  const c2 = createClip(src, 3); t.clips.push(c2);
  applyAutoCrossfades(p); near(c.fadeOut, 0.3); ok(!c.xfOut);
});

group('mixaj');
test('mixBlock: un clip la 0 dB, centrat, ajunge în mix cu puterea sinusului', () => {
  const { p } = demo(1, { amp: 0.5 });
  const n = SR / 2, out = [new Float32Array(n), new Float32Array(n)];
  mixBlock(p, 0, n, out, 0);
  near(rms(out[0], 100, n - 100), rms(p.sources.get('src1').buffer.channels[0], 100, n - 100), 0.01, 'la centru, sursa mono ajunge întreagă în fiecare canal');
  near(rms(out[0]), rms(out[1]), 1e-6, 'L = R la pan 0');
});
test('mixBlock: volumul pistei, mute și panoramarea se aud', () => {
  const { p, t } = demo(1, { amp: 0.4 });
  const n = 8000, mix = () => { const o = [new Float32Array(n), new Float32Array(n)]; mixBlock(p, 4000, n, o, 0); return o; };
  const base = rms(mix()[0]);
  t.volumeDb = -6.0206; near(rms(mix()[0]) / base, 0.5, 0.01);
  t.volumeDb = 0; t.pan = 1; const r = mix(); ok(rms(r[0]) < base * 0.05 && rms(r[1]) > base * 0.9, 'totul în dreapta');
  t.pan = 0; t.mute = true; eq(peakOf(mix()[0]), 0, 'mute');
});
test('mixBlock: două piste se adună; liniște unde nu e clip', () => {
  const { p, src } = demo(1, { amp: 0.2 });
  const t2 = createTrack(p); p.tracks.push(t2); t2.clips.push(createClip(src, 0));
  const n = 4000, o = [new Float32Array(n), new Float32Array(n)]; mixBlock(p, 1000, n, o, 0);
  const one = demo(1, { amp: 0.2 }); const o1 = [new Float32Array(n), new Float32Array(n)]; mixBlock(one.p, 1000, n, o1, 0);
  near(rms(o[0]) / rms(o1[0]), 2, 0.01);
  const far = [new Float32Array(n), new Float32Array(n)]; mixBlock(p, 10 * SR, n, far, 0); eq(peakOf(far[0]), 0);
});
