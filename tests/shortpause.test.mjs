// Pauzele scurte (1.43): găsirea lor în analiză, curba învățată din perechi (cât de des și cât lasă omul) și cât rămâne.
import { group, test, eq, ok, near } from './h.mjs';
import { analyzeShow, shortKeep, savedSeconds, planApply, SHORT_MIN } from '../src/audio/showclean.js';
import { labelItems, shortCurve, learnProfile, addExamples, newProfile, keptFrom } from '../src/audio/learn.js';

const R = 16000;
/**
 * „Vorbire”: cuvinte din 5 silabe tonale de 0,2 s, despărțite de golurile date (s), cu zgomot de cameră foarte slab între
 * ele. Întoarce {x, words} (cuvintele „recunoscute”, toate diferite, ca la o analiză reală).
 */
function speechWithGaps(gaps) {
  const parts = [];
  const words = [];
  let t = 0;
  const push = (p) => {
    parts.push(p);
    t += p.length / R;
  };
  let seed = 9;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const syl = () => {
    const n = Math.round(0.2 * R);
    const f0 = 130 + 100 * rnd();
    const x = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      let v = 0;
      for (let hh = 1; hh <= 5; hh++) v += Math.sin((2 * Math.PI * f0 * hh * k) / R) / hh;
      x[k] = 0.12 * Math.sin((Math.PI * k) / n) * v;
    }
    return x;
  };
  const quiet = (s) => Float32Array.from({ length: Math.round(s * R) }, (_, i) => 0.0005 * Math.sin(i * 0.37));
  const word = (i) => {
    const t0 = t;
    // un „cuvânt” = 5 silabe lipite (golurile de 0,05 s dintre ele nu sunt pauze)
    for (let k = 0; k < 5; k++) push(k ? (push(quiet(0.05)), syl()) : syl());
    words.push({ w: `cuvant${i}`, t0, t1: t });
  };
  push(quiet(0.3));
  gaps.forEach((g, i) => {
    word(i);
    push(quiet(g));
  });
  word(gaps.length);
  push(quiet(0.3));
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return { x: out, words };
}
const noop = async () => {};

group('pauze scurte — cât rămâne');
test('shortKeep fără curbă: de la 0,8 s rămân 0,4 s; mai scurte nu se ating', () => {
  eq(shortKeep(0.5), null);
  eq(shortKeep(1.2), 0.4);
  eq(shortKeep(0.45, null), null);
});
test('shortKeep cu curbă: tranșa ei; „de obicei le lași” = null; minimul ridică ce rămâne', () => {
  const curve = [
    { lo: 0.25, hi: 0.5, n: 10, rate: 0.3, keep: 0.05 },
    { lo: 0.5, hi: 0.8, n: 10, rate: 0.7, keep: 0.15 },
    { lo: 0.8, hi: 1.2, n: 2, rate: 1, keep: 0.1 }, // prea puține exemple: nu contează
    { lo: 1.2, hi: 2, n: 8, rate: 0.9, keep: 0.4 },
  ];
  eq(shortKeep(0.4, curve), null, 'tranșa pe care omul o lasă');
  eq(shortKeep(0.6, curve), 0.15);
  eq(shortKeep(0.6, curve, 0.2), 0.2, 'minimul din setări');
  eq(shortKeep(1, curve), 0.15, 'tranșa cu prea puține exemple ia cea mai apropiată tranșă bună (după mijloc)');
  eq(shortKeep(1.5, curve), 0.4);
  eq(shortKeep(0.45, [{ lo: 0.25, hi: 0.5, n: 5, rate: 1, keep: 0.4 }]), null, 'n-ar avea ce tăia (sub 0,08 s)');
});

group('pauze scurte — învățarea');
test('shortCurve: pe tranșe, cât de des le strânge omul și cât lasă (mediana, la 0,05 s)', () => {
  const ex = [
    { len: 0.3, kept: 0.3 },
    { len: 0.35, kept: 0.32 },
    { len: 0.4, kept: 0 },
    { len: 0.6, kept: 0.15 },
    { len: 0.7, kept: 0.12 },
    { len: 0.75, kept: 0.75 },
    { len: 1.5, kept: 0.4 },
  ];
  const c = shortCurve(ex);
  eq(c.map((b) => [b.lo, b.n, b.rate, b.keep]), [
    [0.25, 3, 0.33, 0],
    [0.5, 3, 0.67, 0.15],
    [1.2, 1, 1, 0.4],
  ]);
});
test('labelItems: pauzele scurte dau exemple {len, kept} (doar ce lipsește din interiorul lor) și nu intră la „alte tăieturi”', () => {
  const items = [
    { cat: 'scurt', t0: 1, t1: 1.6, cut: [1.2, 1.4], conf: 0.6 },
    { cat: 'scurt', t0: 3, t1: 3.5, cut: [3.1, 3.4], conf: 0.6 },
  ];
  const L = labelItems(items, [{ a: 0.95, b: 1.5, removed: 0.55 }]);
  eq(L.shorts, [{ len: 0.6, kept: 0.1 }, { len: 0.5, kept: 0.5 }]);
  eq(L.samples, [], 'nu sunt exemple de prag');
  eq(L.other, []);
  eq(L.stats.scurt, { n: 2, cut: 1 });
});
test('learnProfile: curba apare doar cu exemple de pauze scurte (perechi învățate de la 1.43); pauzele lungi de până la 3,5 s intră și ele', () => {
  const pauses = [{ len: 2.5, kept: 0.5 }, { len: 2.8, kept: 0.6 }, { len: 3, kept: 0.5 }, { len: 6, kept: 0.8 }];
  eq(learnProfile([], pauses).short, undefined);
  const shorts = Array.from({ length: 6 }, (_, i) => ({ len: 0.6 + i * 0.02, kept: 0.1 }));
  const P = learnProfile([], pauses, {}, shorts);
  const top = P.short.find((b) => b.lo === 2);
  eq([top.n, top.rate, top.keep], [3, 1, 0.5], 'pauza de 6 s nu e în curbă');
  ok(P.short.some((b) => b.lo === 0.5 && b.keep === 0.1));
});
test('addExamples ține pauzele scurte în profil și reînvață; un profil vechi (fără ele) merge mai departe', () => {
  const old = { ...newProfile('vechi') };
  delete old.shorts;
  const p = addExamples(old, { samples: [], pauses: [], shorts: Array.from({ length: 5 }, () => ({ len: 1, kept: 0.3 })) });
  eq(p.shorts.length, 5);
  eq(p.learned.short[0].keep, 0.3);
});
test('keptFrom (fișiere gata editate) nu se uită la pauzele scurte', () => {
  const k = keptFrom([{ cat: 'scurt', t0: 1, t1: 1.5, conf: 0.6 }, { cat: 'ezit', t0: 2, t1: 2.3, conf: 0.9 }]);
  eq(k.samples, [{ cat: 'ezit', conf: 0.9 }]);
});

group('pauze scurte — în analiză');
test('analyzeShow: găsește pauzele de la 0,25 s până la pragul celor lungi; cele lungi rămân „pauză lungă”', async () => {
  const { x, words } = speechWithGaps([0.15, 0.4, 0.7, 1.0, 1.6, 4]);
  const { items } = await analyzeShow(x, words, { minPause: 3, keepPause: 0.8, short: { all: true } }, noop);
  const sh = items.filter((i) => i.cat === 'scurt').map((i) => Math.round((i.t1 - i.t0) * 10) / 10);
  eq(sh, [0.4, 0.7, 1, 1.6], 'golul de 0,15 s nu e pauză; cel de 4 s e pauză lungă');
  eq(items.filter((i) => i.cat === 'pauza').length, 1);
  ok(SHORT_MIN === 0.25);
});
test('analyzeShow cu curba omului: bifate și scurtate cum le scurtează el; minimul din setări e respectat', async () => {
  const { x, words } = speechWithGaps([0.4, 0.7, 1.0, 1.6]);
  const curve = [
    { lo: 0.25, hi: 0.5, n: 10, rate: 0.2, keep: 0 },
    { lo: 0.5, hi: 0.8, n: 10, rate: 0.8, keep: 0.1 },
    { lo: 0.8, hi: 1.2, n: 10, rate: 0.9, keep: 0.3 },
    { lo: 1.2, hi: 2, n: 10, rate: 1, keep: 0.4 },
  ];
  const { items } = await analyzeShow(x, words, { minPause: 3, short: { curve } }, noop);
  const sh = items.filter((i) => i.cat === 'scurt');
  eq(sh.map((i) => i.keep), [0.1, 0.3, 0.4], 'pauza de 0,4 s nu se propune (omul o lasă de obicei)');
  ok(sh.every((i) => i.on));
  // ce rămâne după tăiere = keep, la mijloc
  for (const i of sh) near(i.t1 - i.t0 - (i.cut[1] - i.cut[0]), i.keep, 1e-9);
  near(savedSeconds(sh), sh.reduce((s, i) => s + (i.t1 - i.t0 - i.keep), 0), 0.01);
  const { items: it2 } = await analyzeShow(x, words, { minPause: 3, short: { curve, minKeep: 0.25 } }, noop);
  eq(it2.filter((i) => i.cat === 'scurt').map((i) => i.keep), [0.25, 0.3, 0.4]);
});
test('analyzeShow: `short.off` = fără pauze scurte; o pauză scurtă cuprinsă într-o altă tăietură nu apare separat', async () => {
  const { x, words } = speechWithGaps([0.7, 1.0]);
  const { items } = await analyzeShow(x, words, { minPause: 3, short: { off: true } }, noop);
  eq(items.filter((i) => i.cat === 'scurt'), []);
  // un „ăăă” găsit din cuvinte care acoperă o pauză scurtă: pauza nu mai apare separat
  const w2 = [...words.slice(0, 1), { w: 'ăăă', t0: words[0].t1 + 0.05, t1: words[1].t0 - 0.05 }, ...words.slice(1)];
  const { items: it3 } = await analyzeShow(x, w2, { minPause: 3, short: { all: true } }, noop);
  ok(it3.some((i) => i.cat === 'ezit'), 'ezitarea e găsită');
  eq(it3.filter((i) => i.cat === 'scurt').map((i) => Math.round((i.t1 - i.t0) * 10) / 10), [1], 'rămâne doar pauza de 1 s');
  // tăieturile se unesc oricum la aplicare
  const plan = planApply([{ on: true, cut: [1, 2] }, { on: true, cut: [1.5, 1.8] }], 100, 1000);
  eq(plan.cuts, [{ a: 100, b: 200 }]);
});
