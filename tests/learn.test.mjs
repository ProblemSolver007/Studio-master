// Învățarea din exemple (src/audio/learn.js): praguri, pauze, fișiere gata editate (1.40).
import { group, test, eq, ok, near } from './h.mjs';
import { DEFAULT_THR, overlapWith, labelItems, bestThreshold, keptFrom, looksUnedited, keptThreshold, learnProfile, applyProfile, newProfile, addExamples, addEdited, alreadyEdited } from '../src/audio/learn.js';

group('învățare — pași mici');
test('overlapWith: cât din [a,b) e acoperit de tăieturi', () => {
  const cuts = [{ a: 10, b: 20 }, { a: 30, b: 40 }];
  eq(overlapWith(0, 100, cuts), 20); eq(overlapWith(15, 35, cuts), 10); eq(overlapWith(40, 50, cuts), 0); eq(overlapWith(0, 5, cuts), 0);
});
test('labelItems: un loc e „tăiat” dacă măcar jumătate din el lipsește din editat', () => {
  const items = [
    { cat: 'ezit', conf: 0.9, cut: [10, 11], t0: 10, t1: 11 },
    { cat: 'ezit', conf: 0.4, cut: [20, 21], t0: 20, t1: 21 },
    { cat: 'pauza', conf: 0.8, cut: [30, 33], t0: 30, t1: 34 },
  ];
  const r = labelItems(items, [{ a: 10, b: 11 }, { a: 30, b: 33, removed: 3 }]);
  eq(r.samples.map((s) => s.cut), [true, false, true]);
  eq(r.pauses.length, 1); near(r.pauses[0].len, 4); near(r.pauses[0].kept, 1);
  eq(r.stats.ezit, { n: 2, cut: 1 });
});
test('bestThreshold: cu prea puține exemple rămâne cel obișnuit; altfel desparte curat', () => {
  eq(bestThreshold([{ conf: 0.9, cut: true }]), { thr: DEFAULT_THR, acc: null });
  const s = [0.2, 0.3, 0.4].map((c) => ({ conf: c, cut: false })).concat([0.7, 0.8, 0.9].map((c) => ({ conf: c, cut: true })));
  const b = bestThreshold(s); eq(b.acc, 1); ok(b.thr > 0.4 && b.thr <= 0.7, 'prag ' + b.thr);
});

group('învățare — din fișiere gata editate (1.40)');
test('keptFrom: pauzele dau doar „cea mai lungă”; restul sunt exemple „lăsate”', () => {
  const items = [
    { cat: 'pauza', conf: 0.9, t0: 0, t1: 1.2 }, { cat: 'pauza', conf: 0.9, t0: 5, t1: 8.5 },
    { cat: 'ezit', conf: 0.5551 }, { cat: 'rep', conf: 0.61 },
  ];
  const k = keptFrom(items);
  eq(k.samples.length, 2); eq(k.longest, 3.5); eq(k.longPauses, 1); eq(k.byCat, { ezit: 1, rep: 1 });
  ok(!looksUnedited(k)); ok(looksUnedited({ longPauses: 3 }));
});
test('keptThreshold: puțin peste a noua zecime (20 de exemple: 19×0,6 + 0,95 → 0,62; 10 exemple → 0,97)', () => {
  eq(keptThreshold([]), null);
  eq(keptThreshold([...Array(19).fill(0.6), 0.95]), 0.62);
  eq(keptThreshold([...Array(9).fill(0.6), 0.95]), 0.97);
  ok(keptThreshold([1, 1, 1]) <= 0.99, 'nu depășește 0,99');
});
test('learnProfile: din editate pragul urcă, niciodată nu coboară', () => {
  const samples = [0.2, 0.3, 0.4].map((c) => ({ cat: 'ezit', conf: c, cut: false })).concat([0.7, 0.8, 0.9].map((c) => ({ cat: 'ezit', conf: c, cut: true })));
  const base = learnProfile(samples, []);
  const thr0 = base.cats.ezit.thr;
  const hi = learnProfile(samples, [], { kept: [0.8, 0.85, 0.9, 0.88].map((c) => ({ cat: 'ezit', conf: c })) });
  ok(hi.cats.ezit.thr > thr0, 'trebuia să urce'); eq(hi.cats.ezit.kept, 4);
  const lo = learnProfile(samples, [], { kept: [0.1, 0.1, 0.1].map((c) => ({ cat: 'ezit', conf: c })) });
  eq(lo.cats.ezit.thr, thr0, 'nu coboară');
  const two = learnProfile(samples, [], { kept: [0.99, 0.99].map((c) => ({ cat: 'ezit', conf: c })) });
  eq(two.cats.ezit.thr, thr0, 'sub 3 exemple nu contează');
});
test('learnProfile: cea mai lungă pauză lăsată urcă pragul de scurtare (min. 1,5 s, rotunjit la 0,5)', () => {
  const r = learnProfile([], [], { kept: [], longests: [2.2, 2.0, 2.4, 1.8, 2.1] });
  ok(r.minPause >= 2.5 && r.minPause <= 3, 'minPause ' + r.minPause); eq(r.edited.files, 5);
  eq(learnProfile([], [], { longests: [0.3] }).minPause, 1.5);
});
test('learnProfile: pauze scurtate → cât lasă și de la ce lungime scurtează', () => {
  const pauses = [{ len: 3, kept: 0.5 }, { len: 4, kept: 0.5 }, { len: 5, kept: 0.5 }, { len: 3.5, kept: 0.4 }];
  const r = learnProfile([], pauses);
  near(r.keepPause, 0.5, 0.11); ok(r.minPause >= 1 && r.minPause <= 3.5, 'minPause ' + r.minPause);
});
test('applyProfile: bifează după prag, doar cu ≥ 3 exemple', () => {
  const learned = { cats: { ezit: { n: 5, thr: 0.6 }, rep: { n: 2, thr: 0.1 }, tuse: { n: 0, kept: 4, thr: 0.8 } } };
  const items = [{ cat: 'ezit', conf: 0.7 }, { cat: 'ezit', conf: 0.5 }, { cat: 'rep', conf: 0.9, on: false }, { cat: 'tuse', conf: 0.85 }, { cat: 'alt', conf: 0.9 }];
  applyProfile(items, learned);
  eq(items.map((i) => i.on), [true, false, false, true, undefined]);
  eq(applyProfile(items, null), items);
});
test('profil: adăugare de exemple și de fișiere editate, fără dubluri', () => {
  let p = newProfile('Test'); eq(p.name, 'Test'); ok(p.id);
  p = addExamples(p, { samples: [{ cat: 'ezit', conf: 0.9, cut: true }, { cat: 'ezit', conf: 0.2, cut: false }, { cat: 'ezit', conf: 0.8, cut: true }], pauses: [{ len: 4, kept: 0.5 }] });
  eq(p.samples.length, 3); eq(p.learned.cats.ezit.n, 3);
  p = addEdited(p, { name: 'ep1.wav', dur: 600.4, samples: [{ cat: 'ezit', conf: 0.7 }], longest: 2, stats: {} });
  eq(p.edited.length, 1); eq(p.kept.length, 1); eq(p.longests, [2]);
  ok(alreadyEdited(p, 'ep1.wav', 600.9)); ok(!alreadyEdited(p, 'ep1.wav', 700)); ok(!alreadyEdited(p, 'altul.wav', 600.4)); ok(!alreadyEdited(null, 'x', 1));
  const many = addExamples(p, { samples: Array.from({ length: 4100 }, () => ({ cat: 'rep', conf: 0.5, cut: false })) });
  eq(many.samples.length, 4000, 'cel mult 4000');
});
