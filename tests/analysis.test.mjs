// Analiza: nivele, pauze, tăieri de pauze, fraze, probleme (clipping, găuri, bâzâit), statistici, sonoritate.
import { group, test, eq, ok, near, SR, sine, whiteNoise, rms, buf, db } from './h.mjs';
import { levels, suggestThreshold, findPauses, planCuts, removeCuts, mapThroughCuts, findPhrases, secText, plural, dbText } from '../src/audio/silence.js';
import { findClipping, findGaps, findProblems, CLIP_LEVEL } from '../src/audio/problems.js';
import { computeStats, integratedLoudness } from '../src/audio/stats.js';

/** 6 secunde: sunet 0–1 s, pauză 1–2.5 s, sunet 2.5–3.5 s, pauză 3.5–6 s (mai ales zgomot slab de fond). */
function talk() {
  const n = 6 * SR, x = new Float32Array(n);
  const hiss = whiteNoise(6, { amp: 0.002, seed: 21 });
  for (let i = 0; i < n; i++) x[i] = hiss[i];
  const s = sine(250, 1, { amp: 0.3 });
  for (let i = 0; i < s.length; i++) { x[i] += s[i]; x[Math.round(2.5 * SR) + i] += s[i]; }
  return x;
}

group('pauze');
test('levels: ferestre de 10 ms, sunet tare ≫ pauză', async () => {
  const lv = await levels([talk()], SR);
  eq(lv.win, 441); eq(lv.db.length, Math.ceil(6 * SR / 441));
  ok(lv.db[50] > -15 && lv.db[150] < -45, `${lv.db[50]} / ${lv.db[150]}`);
});
test('suggestThreshold: găsește o limită între zgomot și sunet', async () => {
  const t = suggestThreshold(await levels([talk()], SR));
  ok(t.clear, 'pauze limpezi'); ok(t.db > -60 && t.db < -20, 'prag ' + t.db);
});
test('findPauses: găsește cele două pauze, ignoră clicurile scurte', async () => {
  const lv = await levels([talk()], SR);
  const p = findPauses(lv, SR, { thresholdDb: -40, minPause: 0.8, minSound: 0.04 });
  eq(p.length, 2, JSON.stringify(p));
  near(p[0].a / SR, 1, 0.05); near(p[0].b / SR, 2.5, 0.05); near(p[1].a / SR, 3.5, 0.05); eq(p[1].b, 6 * SR);
  const x = talk(); x[Math.round(1.7 * SR)] = 0.9; // o pocnitură într-o pauză nu o rupe
  eq(findPauses(await levels([x], SR), SR, { thresholdDb: -40, minPause: 0.8, minSound: 0.04 }).length, 2);
  eq(findPauses(lv, SR, { thresholdDb: -40, minPause: 2 }).length, 1, 'doar pauza de 2,5 s');
});
test('planCuts: rămâne „keep” din pauză; la capete doar jumătate', async () => {
  const p = [{ a: 1 * SR, b: 2.5 * SR }, { a: 3.5 * SR, b: 6 * SR }];
  const c = planCuts(p, 6 * SR, SR, { keep: 0.4, edges: true });
  eq(c.length, 2);
  near((c[0].b - c[0].a) / SR, 1.5 - 0.4, 0.001, 'din mijloc rămân 0,4 s');
  eq(c[1].b, 6 * SR, 'la sfârșit se taie până la capăt'); near((c[1].a - 3.5 * SR) / SR, 0.2, 0.001, 'la sfârșit rămân 0,2 s');
  eq(planCuts(p, 6 * SR, SR, { keep: 0.4, edges: false }).length, 1, 'fără „capete”: pauza de la sfârșit rămâne neatinsă');
});
test('removeCuts + mapThroughCuts: lungimea scade exact cât s-a tăiat; pozițiile se mută la fel', () => {
  const x = Float32Array.from({ length: 1000 }, (_, i) => i);
  const cuts = [{ a: 100, b: 200 }, { a: 500, b: 700 }];
  const [y] = removeCuts([x], cuts, 0);
  eq(y.length, 700); eq(y[99], 99); eq(y[100], 200); eq(y[399], 499); eq(y[400], 700);
  eq(mapThroughCuts(50, cuts), 50); eq(mapThroughCuts(250, cuts), 150); eq(mapThroughCuts(150, cuts), 100); eq(mapThroughCuts(900, cuts), 600);
  const [z] = removeCuts([new Float32Array(1000).fill(1)], cuts, 20);
  ok(z.every((v) => Math.abs(v - 1) < 1e-6), 'trecere lină între valori egale rămâne constantă');
});
test('findPhrases: fraze între pauze, cu margine, fără suprapuneri', async () => {
  const lv = await levels([talk()], SR);
  const p = findPauses(lv, SR, { thresholdDb: -40, minPause: 0.8 });
  const f = findPhrases(p, 6 * SR, SR);
  eq(f.length, 2);
  ok(f[0].a === 0 && f[0].b > 1 * SR - 10 && f[0].b <= 1.1 * SR + 10, JSON.stringify(f[0]));
  ok(f[0].b <= f[1].a, 'fără suprapunere');
});
test('texte: secunde, plural românesc, dB', () => {
  eq(secText(12.34), '12,3 s'); eq(secText(62.5), '1:02,5'); // în Node limba e româna, cu virgulă
  eq(plural(1, 'pauză', 'pauze'), '1 pauză'); eq(plural(3, 'pauză', 'pauze'), '3 pauze'); eq(plural(20, 'pauză', 'pauze'), '20 de pauze'); eq(plural(120, 'pauză', 'pauze'), '120 de pauze');
  eq(dbText(-45.2), '−45 dB');
});

group('probleme');
test('clipping: zona tăiată e găsită, sunetul curat nu', () => {
  const x = sine(300, 1, { amp: 0.5 });
  eq(findClipping([x], SR).length, 0);
  for (let i = 20000; i < 20050; i++) x[i] = 1;
  const c = findClipping([x], SR); eq(c.length, 1); ok(c[0][0] === 20000 && c[0][1] === 20050, JSON.stringify(c));
  ok(CLIP_LEVEL > 0.99 && CLIP_LEVEL <= 1);
});
test('găuri: zero digital în mijlocul sunetului', () => {
  const x = sine(300, 1, { amp: 0.4 });
  for (let i = 20000; i < 20000 + 2000; i++) x[i] = 0;
  const g = findGaps([x], SR);
  ok(g.length === 1, JSON.stringify(g));
  const g0 = Array.isArray(g[0]) ? g[0][0] : g[0].a; ok(Math.abs(g0 - 20000) < 100, 'poziție ' + g0);
});
test('findProblems: pe un sunet curat nu găsește probleme mari', async () => {
  const x = talk();
  const r = await findProblems(buf([x]));
  eq(r.clips.length, 0); eq(r.gaps.length, 0); eq(r.clicks.length, 0);
});
test('findProblems: vede clipping-ul și bâzâitul de 50 Hz', async () => {
  const x = talk();
  const h = sine(50, 6, { amp: 0.01 }); for (let i = 0; i < x.length; i++) x[i] += h[i];
  for (let i = 10000; i < 10040; i++) x[i] = 1;
  const r = await findProblems(buf([x]));
  ok(r.clips.length >= 1, 'clipping');
  ok(r.hum, 'bâzâit nedetectat'); 
});

group('statistici');
test('computeStats: vârf, RMS, DC, tăiate, LUFS pe un sinus cunoscut', async () => {
  const x = sine(1000, 4, { amp: 0.5 });
  const s = await computeStats(buf([x]));
  eq(s.frames, 4 * SR); eq(s.sampleRate, SR);
  const c = s.channels[0];
  near(c.peak, 0.5, 1e-3); near(c.rms, 0.5 / Math.SQRT2, 2e-3); near(c.dc, 0, 1e-3); eq(c.clipped, 0);
  // un sinus de 1 kHz la −9 dBFS de vârf (−12 dB RMS) → ~ −12 LUFS (K-weighting la 1 kHz ≈ +0,7 dB) pe un canal
  ok(s.lufs > -16 && s.lufs < -9, 'LUFS ' + s.lufs);
});
test('computeStats pe o zonă: se uită doar la ea', async () => {
  const x = new Float32Array(2 * SR); x.set(sine(500, 1, { amp: 0.8 }), SR);
  const a = await computeStats(buf([x]), 0, SR), b = await computeStats(buf([x]), SR, 2 * SR);
  ok(a.channels[0].peak < 1e-9 && b.channels[0].peak > 0.79);
});
test('sonoritate: dublarea amplitudinii = +6 dB LUFS; liniștea nu strică', async () => {
  const x = sine(997, 6, { amp: 0.1 }), y = x.map((v) => v * 2);
  const a = await integratedLoudness([x], SR), b = await integratedLoudness([y], SR);
  const la = a.lufs ?? a, lb = b.lufs ?? b;
  near(lb - la, 6.02, 0.1);
  const z = await integratedLoudness([new Float32Array(SR)], SR); ok(z === null || z < -60 || z === -Infinity, 'liniște: ' + JSON.stringify(z));
});
