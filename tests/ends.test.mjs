// Capetele înregistrării (1.44): frazele, înălțimea vocii, „pe o notă”, sfârșitul recitat, tăieturile de la capete,
// locurile mutate prin tăieturi. Sunetul e făcut pe loc (tests/endsfixture.cjs), nimic din fișierele proprietarului.
import { createRequire } from 'node:module';
import { group, test, eq, ok, near } from './h.mjs';
import { phrasesOf, pitchTrack, monoRatio, recitedFrom, findEnds, sideCuts, endsCuts, sideSummary, endsItems, timeThroughCuts, itemsThroughCuts, LEAD, TRAIL } from '../src/audio/ends.js';
import { analyzeShow, planApply } from '../src/audio/showclean.js';
import { levels } from '../src/audio/silence.js';

const require = createRequire(import.meta.url);
const { endsSample } = require('./endsfixture.cjs');
const R = 16000;
const tone = (f, s, { glide = 0 } = {}) => {
  const n = Math.round(s * R);
  const x = new Float32Array(n);
  let ph = 0;
  for (let k = 0; k < n; k++) {
    ph += (2 * Math.PI * f * Math.pow(2, (glide * k) / n / 12)) / R;
    for (let hh = 1; hh <= 4; hh++) x[k] += (0.1 * Math.sin(hh * ph)) / hh;
  }
  return x;
};
const cache = new Map();
async function sample(opts = {}) {
  const key = JSON.stringify(opts);
  if (!cache.has(key)) {
    const s = endsSample(opts);
    const lv = await levels([s.x], R);
    cache.set(key, { ...s, db: lv.db, ends: findEnds(s.x, s.words, { db: lv.db, quiet: -60 }) });
  }
  return cache.get(key);
}

group('frazele');
test('se despart la pauze de 0,5 s și la sfârșit de propoziție, nu la virgulă', () => {
  const w = (w, t0, t1) => ({ w, t0, t1 });
  const ph = phrasesOf([w('Bună', 0, 0.3), w('ziua,', 0.4, 0.8), w('dragi', 0.9, 1.2), w('ascultători.', 1.3, 1.9), w('Astăzi', 2.05, 2.4), w('vorbim', 2.5, 2.9), w('despre', 3.6, 3.9), w('drum', 4.0, 4.3)]);
  eq(ph.map((p) => p.text), ['Bună ziua, dragi ascultători.', 'Astăzi vorbim', 'despre drum']);
  eq([ph[1].t0, ph[1].t1], [2.05, 2.9]);
});
test('o frază foarte lungă se taie la o pauză mică', () => {
  const words = [];
  for (let i = 0; i < 40; i++) words.push({ w: `c${i}`, t0: i * 0.4, t1: i * 0.4 + (i % 10 === 9 ? 0.15 : 0.32) });
  const ph = phrasesOf(words);
  ok(ph.length >= 2, `${ph.length} fraze`);
  ok(ph.every((p) => p.t1 - p.t0 <= 8 * 1.6 + 0.5), 'o frază prea lungă');
});
test('fără cuvinte: nicio frază, niciun capăt', () => {
  eq(phrasesOf([]), []);
  eq(findEnds(new Float32Array(R), []), null);
});

group('înălțimea vocii');
test('un ton de 200 Hz e găsit la 200 Hz; liniștea n-are ton', () => {
  const x = new Float32Array(R * 2);
  x.set(tone(200, 1), 0);
  const tr = pitchTrack(x, R, 0, 2);
  const on = [...tr.f0.slice(5, 40)].filter((v) => v > 0).sort((a, b) => a - b);
  ok(on.length > 25, `doar ${on.length} cadre cu ton`);
  near(on[on.length >> 1], 200, 3, 'mediana');
  ok([...tr.f0.slice(60)].every((v) => v === 0), 'ton în liniște');
});
test('pe o notă: tonul ținut ≈ 1, tonul care alunecă mult mai puțin', () => {
  const held = monoRatio(pitchTrack(tone(165, 4), R, 0, 4), 0, 4);
  const parts = [];
  for (let i = 0; i < 16; i++) parts.push(tone(120 + ((i * 37) % 90), 0.25, { glide: i % 2 ? 3 : -3 }));
  const x = new Float32Array(parts.length * parts[0].length);
  parts.forEach((p, i) => x.set(p, i * p.length));
  const glide = monoRatio(pitchTrack(x, R, 0, 4), 0, 4);
  ok(held > 0.9, `ținut ${held}`);
  ok(glide < 0.35, `alunecat ${glide}`);
  eq(monoRatio(pitchTrack(new Float32Array(R * 3), R, 0, 3), 0, 3), null, 'liniște');
});

group('capetele');
test('începutul: frazele de la început, nimic bifat, liniștea de 1,2 s se taie până la 0,3 s', async () => {
  const s = await sample();
  const h = s.ends.head.items;
  ok(h.length >= 4 && h.length <= 12, `${h.length} fraze`);
  eq(h[0].text, 'Iubiți frați și surori,');
  ok(h.every((p) => !p.cut && p.kind === 'fraza'));
  const cuts = sideCuts(s.ends.head, 'head', s.dur, s.db);
  eq(cuts.length, 1);
  near(cuts[0].a, 0, 1e-9);
  near(cuts[0].b, s.words[0].t0 - LEAD, 0.11, 'capătul liniștii');
  const sum = sideSummary(s.ends.head, 'head', s.dur);
  eq(sum.phrases, 0);
  near(sum.quiet, s.words[0].t0 - LEAD, 0.01);
});
test('sfârșitul recitat: ultimele două fraze sunt propuse (bifate, cu semn), restul nu', async () => {
  const s = await sample();
  const t = s.ends.tail;
  const texts = t.items.map((p) => p.text);
  const k = texts.indexOf('Binecuvântarea Domnului peste voi toți');
  ok(k > 0, 'fraza binecuvântării lipsește');
  ok(t.recited && t.recited.from === k, `recitat de la ${t.recited && t.recited.from}, aștept ${k}`);
  ok(t.recited.ratio > 0.8, `pe notă ${t.recited.ratio}`);
  eq(t.items.map((p) => !!p.cut), t.items.map((_, i) => i >= k));
  // tăietura: de la fraza dinainte (+ TRAIL) până la capăt
  const cuts = sideCuts(t, 'tail', s.dur, s.db);
  eq(cuts.length, 1);
  near(cuts[0].a, t.items[k - 1].t1 + TRAIL, 0.11, 'începutul tăieturii');
  near(cuts[0].b, s.dur, 1e-9);
});
test('un sfârșit spus obișnuit nu e „recitat”: se taie doar liniștea de după ultimul cuvânt', async () => {
  const s = await sample({ recited: false });
  eq(s.ends.tail.recited, null);
  ok(s.ends.tail.items.every((p) => !p.cut));
  const cuts = sideCuts(s.ends.tail, 'tail', s.dur, s.db);
  eq(cuts.length, 1);
  near(cuts[0].a, s.words[s.words.length - 1].t1 + TRAIL, 0.11);
});
test('o muzică fără cuvinte înainte de prima frază: apare separat și rămâne; liniștea dinaintea ei se taie', async () => {
  const s = await sample({ music: true });
  const first = s.ends.head.items[0];
  eq(first.kind, 'sunet');
  eq(first.cut, false);
  ok(first.t0 > 0.4 && first.t0 < 0.7 && first.t1 > 2.5 && first.t1 < 2.8, `${first.t0}–${first.t1}`);
  const cuts = sideCuts(s.ends.head, 'head', s.dur, s.db);
  eq(cuts.length, 1);
  ok(cuts[0].b < first.t0 - 0.2, 'taie din muzică');
  // tăiată și muzica: totul până la prima frază
  first.cut = true;
  const c2 = sideCuts(s.ends.head, 'head', s.dur, s.db);
  near(c2[0].b, s.words[0].t0 - LEAD, 0.11);
  first.cut = false;
});
test('fraze tăiate la mijlocul începutului: pleacă cu pauza de după ele, rămâne pauza dinaintea lor', async () => {
  const s = await sample();
  const e = JSON.parse(JSON.stringify(s.ends));
  const H = e.head.items;
  H[1].cut = H[2].cut = H[3].cut = true; // anunțurile: „mai așteptăm…”, „cei din spate…”, „așa, mulțumesc”
  const cuts = sideCuts(e.head, 'head', s.dur, s.db);
  eq(cuts.length, 2, 'liniștea de la început + anunțurile');
  const c = cuts[1];
  ok(c.a > H[0].t1 + 0.3 && c.a <= H[1].t0, `începe la ${c.a}`);
  ok(c.b < H[4].t0 && c.b > H[4].t0 - 0.15, `se termină la ${c.b}`);
  // ce rămâne între „Iubiți frați și surori” și „Astăzi…” ≈ pauza firească dinainte (0,9 s)
  near(H[4].t0 - c.b + (c.a - H[0].t1), H[1].t0 - H[0].t1, 0.12, 'pauza rămasă');
  const sum = sideSummary(e.head, 'head', s.dur);
  eq(sum.phrases, 3);
  ok(sum.seconds > 13 && sum.seconds < 16, `${sum.seconds} s`);
});
test('toate frazele de la început tăiate: tăietura merge până la prima frază de după ele', async () => {
  const s = await sample();
  const e = JSON.parse(JSON.stringify(s.ends));
  for (const p of e.head.items) p.cut = true;
  const cuts = sideCuts(e.head, 'head', s.dur, s.db);
  eq(cuts.length, 1);
  near(cuts[0].b, e.head.next - LEAD, 0.11);
});
test('endsCuts unește capetele; endsItems doar când sunt bifate; planApply le pune lângă celelalte locuri', async () => {
  const s = await sample();
  const e = { ...s.ends, on: true };
  const cuts = endsCuts(e, s.db);
  eq(cuts.length, 2);
  ok(cuts[0].b < cuts[1].a);
  eq(endsItems({ ...e, on: false }), []);
  eq(endsItems({ ...e, done: { head: 1, tail: 1 } }), []);
  const its = endsItems(e);
  eq(its.length, 2);
  const other = { on: true, action: 'cut', cut: [20, 21] };
  const plan = planApply([other, ...its], 1000, Math.round(s.dur * 1000));
  eq(plan.cuts.length, 3);
  eq(plan.cuts[0].a, 0);
  eq(plan.cuts[2].b, Math.round(s.dur * 1000));
});
test('analiza întreagă (analyzeShow) întoarce și capetele', async () => {
  const s = endsSample();
  const out = await analyzeShow(s.x, s.words);
  ok(out.ends && out.ends.head.items.length && out.ends.tail.recited, 'capetele lipsesc');
  ok(out.ends.db && out.ends.db.length > 100, 'nivelurile lipsesc');
  eq(Object.keys(out.ends).includes('db'), false, 'nivelurile nu trebuie copiate odată cu capetele');
});

group('locurile mutate prin tăieturi');
test('timeThroughCuts: după o tăietură vine mai devreme; în tăietură = începutul ei', () => {
  const cuts = [{ a: 0, b: 2 }, { a: 10, b: 12 }];
  eq(timeThroughCuts(5, cuts), 3);
  eq(timeThroughCuts(1, cuts), 0);
  eq(timeThroughCuts(11, cuts), 8);
  eq(timeThroughCuts(15, cuts), 11);
});
test('itemsThroughCuts: locurile atinse dispar, celelalte se mută cu tot cu tăietura lor', () => {
  const it = (id, t0, t1) => ({ id, t0, t1, cut: [t0 + 0.1, t1 - 0.1], on: true });
  const out = itemsThroughCuts([it(1, 1, 1.5), it(2, 5, 6), it(3, 11.5, 12.5), it(4, 20, 21)], [{ a: 0, b: 2 }, { a: 12, b: 30 }]);
  eq(out.map((x) => x.id), [2]);
  near(out[0].t0, 3, 1e-9);
  near(out[0].cut[1], 3.9, 1e-9);
});
