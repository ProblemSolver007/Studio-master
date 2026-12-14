// Asamblarea înregistrării (src/audio/assemble.js, 1.42): zona cântată din brut, marginile vorbirii, planul pe piste.
// Sunete făcute pe loc: „vorbire” = silabe tonale cu goluri între ele; „cântare” = acorduri legate, fără goluri.
import { group, test, eq, ok, near, rng } from './h.mjs';
import { envDb, fadesOut, findSung, pickZones, soundSpan, soundThreshold, audibleEnd, planAssembly, speechMarks } from '../src/audio/assemble.js';

const R = 16000;
function speech(sec, rnd, amp = 0.2) {
  const x = new Float32Array(Math.round(sec * R));
  let i = 0;
  let syl = 0;
  while (i < x.length) {
    const n = Math.round((0.15 + 0.15 * rnd()) * R);
    const f0 = 120 + 130 * rnd();
    for (let k = 0; k < n && i + k < x.length; k++) {
      const env = Math.sin((Math.PI * k) / n);
      let v = 0;
      for (let hh = 1; hh <= 5; hh++) v += Math.sin((2 * Math.PI * f0 * hh * (i + k)) / R) / hh;
      x[i + k] = amp * env * v * 0.5;
    }
    i += n;
    const gap = ++syl % 5 === 0 ? 0.4 + 0.4 * rnd() : 0.05 + 0.25 * rnd();
    const g = Math.round(gap * R);
    for (let k = 0; k < g && i + k < x.length; k++) x[i + k] = 0.0008 * Math.sin((i + k) * 0.37);
    i += g;
  }
  return x;
}
function sung(sec, rnd, amp = 0.25) {
  const x = new Float32Array(Math.round(sec * R));
  let i = 0;
  while (i < x.length) {
    const n = Math.round((1.5 + 1.5 * rnd()) * R);
    const root = 140 + 120 * rnd();
    for (let k = 0; k < n && i + k < x.length; k++) {
      const t = (i + k) / R;
      const legato = 0.75 + 0.25 * Math.min(1, k / (0.08 * R), (n - k) / (0.08 * R)); // mici scăderi între note, nu goluri
      let v = 0;
      for (const r of [1, 1.25, 1.5]) v += Math.sin(2 * Math.PI * root * r * t * (1 + 0.004 * Math.sin(2 * Math.PI * 5 * t)));
      x[i + k] = amp * legato * v / 3;
    }
    i += n;
  }
  return x;
}
const quiet = (sec) => Float32Array.from({ length: Math.round(sec * R) }, (_, i) => 0.0006 * Math.sin(i * 0.21));
const cat = (...parts) => {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

group('asamblare — zona cântată');
test('findSung: găsește cântarea dintre două bucăți de vorbire, la cel mult 1,5 s de margini', () => {
  const rnd = rng(142);
  const x = cat(speech(120, rnd), sung(90, rnd), speech(100, rnd));
  const z = findSung(x, R);
  eq(z.length, 1, 'o singură zonă');
  near(z[0].a, 120, 1.5, 'începutul');
  near(z[0].b, 210, 1.5, 'sfârșitul');
});
test('findSung: în vorbire (cu pauze lungi) și în liniște nu găsește nimic', () => {
  const rnd = rng(7);
  eq(findSung(cat(speech(150, rnd), quiet(20), speech(150, rnd)), R), []);
  eq(findSung(quiet(120), R), [], 'liniștea nu e cântare');
});
test('findSung: o cântare la fel de tare ca vorbirea (o colindă mixată) e găsită și ea', () => {
  const rnd = rng(3);
  const z = findSung(cat(speech(90, rnd, 0.25), sung(70, rnd, 0.18), speech(90, rnd, 0.25)), R);
  eq(z.length, 1);
  near(z[0].a, 90, 1.5);
});
test('findSung: o cântare mai scurtă de 40 s nu contează (poate fi un răspuns scurt)', () => {
  const rnd = rng(11);
  eq(findSung(cat(speech(90, rnd), sung(25, rnd), speech(90, rnd)), R), []);
});
test('pickZones: zona lipită de început / sfârșit rămâne afară; din mijloc se alege cea mai lungă', () => {
  const r = pickZones([{ a: 0, b: 30 }, { a: 100, b: 150 }, { a: 300, b: 400 }, { a: 590, b: 600 }], 600);
  eq(r, { mid: { a: 300, b: 400 }, lo: 30, hi: 590 });
  eq(pickZones([], 600), { mid: null, lo: 0, hi: 600 });
});

test('findSung: ecoul de după cântare (o coadă care se stinge) intră în zonă, până la prima liniște', () => {
  const rnd = rng(21);
  const tail = Float32Array.from({ length: 3 * R }, (_, i) => 0.12 * Math.exp(-i / (0.9 * R)) * Math.sin((2 * Math.PI * 220 * i) / R));
  const z = findSung(cat(speech(90, rnd), sung(70, rnd), tail, quiet(0.8), speech(90, rnd)), R);
  eq(z.length, 1);
  ok(z[0].b > 160 + 1.5 && z[0].b < 163.8, 'sfârșitul zonei, după ecou: ' + z[0].b);
});

test('findSung: vorbirea (și încetă) care începe imediat după cântare nu intră în zonă', () => {
  for (const amp of [0.2, 0.05]) {
    const rnd = rng(31);
    const z = findSung(cat(speech(90, rnd), sung(70, rnd), speech(90, rnd, amp)), R);
    eq(z.length, 1);
    ok(z[0].b < 160 + 1.5, `vorbire ${amp}: sfârșitul zonei ${z[0].b}`);
  }
});

test('fadesOut: o coadă care scade e ecou; vorbirea (urcă și coboară) sau un sunet care stă pe loc nu', () => {
  const dbOf = (fn) => Float32Array.from({ length: 300 }, (_, i) => fn(i * 0.01)); // 3 s, câte 10 ms
  ok(fadesOut(dbOf((t) => -20 - 8 * t), 0, 3), 'scade cu 24 dB');
  ok(!fadesOut(dbOf((t) => (Math.floor(t * 4) % 2 ? -50 : -22)), 0, 3), 'silabe și goluri');
  ok(!fadesOut(dbOf(() => -22), 0, 3), 'la fel de tare tot timpul');
});

group('asamblare — marginile');
test('soundSpan / speechMarks: primul și ultimul cuvânt, înainte și după zonă', () => {
  const rnd = rng(5);
  const x = cat(quiet(2), speech(60, rnd), quiet(1.5), sung(60, rnd), quiet(1), speech(40, rnd), quiet(3));
  const z = findSung(x, R)[0];
  const m = speechMarks(x, R, z);
  near(m.first, 2, 0.1, 'primul cuvânt');
  ok(m.last1 > 61 && m.last1 <= 62.05, 'ultimul cuvânt înainte de cântare: ' + m.last1);
  ok(m.first2 >= 124 && m.first2 < 125.6, 'primul cuvânt după: ' + m.first2);
  ok(m.last > 164 && m.last <= 165.01, 'ultimul cuvânt (vorbirea se poate termina cu o pauză): ' + m.last);
  const db = envDb(x, R);
  eq(soundSpan(db, 0, 1.9, soundThreshold(db)), null, 'în liniște nu e niciun sunet');
});
test('audibleEnd: o piesă cu liniște la coadă se „termină” unde nu se mai aude', () => {
  const rnd = rng(9);
  near(audibleEnd(cat(sung(10, rnd), quiet(4)), R), 10, 0.05);
});

group('asamblare — planul');
const speechM = { dur: 600, start: 0, end: 600, zone: { a: 300, b: 400 }, first: 1, last1: 298, first2: 402, last: 598 };
const music = { cortina: { dur: 30, end: 29 }, mid: { dur: 240, end: 238 }, fin: { dur: 280, end: 275 } };
test('cântarea pornește la ultimul cuvânt; vorbirea își păstrează coada (suprapunerea) și nu primește fade', () => {
  const P = planAssembly(speechM, music, { overlap: 1, fadeIn: 3, pre: 0.15 });
  // cortina la 0; vorbirea după ce nu se mai aude cortina
  eq(P.music[0], { key: 'cortina', start: 0, duration: 30, fadeIn: 0 });
  near(P.speech[0].start, 29); near(P.speech[0].offset, 0.85); near(P.speech[0].duration, 298 + 1 - 0.85);
  // cântarea din mijloc: la ultimul cuvânt (29 + 298 - 0.85), cu fade 3 s, peste ultima secundă de vorbire
  near(P.music[1].start, 29 + 298 - 0.85);
  eq(P.music[1].fadeIn, 3);
  near(P.speech[0].start + P.speech[0].duration - P.music[1].start, 1, 1e-9, 'suprapunerea');
  // vorbirea 2 de la primul cuvânt de după zonă, după ce nu se mai aude cântarea
  near(P.speech[1].offset, 401.85);
  near(P.speech[1].start, P.music[1].start + 238);
  // cântarea de final, la ultimul cuvânt
  near(P.music[2].start, P.speech[1].start + (598 - 401.85));
  near(P.total, P.music[2].start + 280);
});
test('fără zonă: o singură bucată de vorbire, apoi cântarea de final; piesele lipsă nu apar', () => {
  const P = planAssembly({ dur: 300, start: 0, end: 300, zone: null, first: 0, last: 290, last1: 290 }, { fin: music.fin }, { overlap: 2, fadeIn: 3, pre: 0.15 });
  eq(P.speech.length, 1);
  eq(P.speech[0].start, 0);
  near(P.speech[0].duration, 292);
  eq(P.music.map((m) => m.key), ['fin']);
  near(P.music[0].start, 290);
});
test('suprapunerea nu trece de zona cântată (din brut nu intră nimic din cântare)', () => {
  const P = planAssembly({ ...speechM, last1: 299.6 }, music, { overlap: 3, fadeIn: 3 });
  ok(P.speech[0].offset + P.speech[0].duration <= 300 + 1e-9);
});
test('fade-ul unei piese scurte e cel mult jumătate din ea', () => {
  const P = planAssembly(speechM, { mid: { dur: 4, end: 4 } }, { fadeIn: 5 });
  eq(P.music[0].fadeIn, 2);
});
