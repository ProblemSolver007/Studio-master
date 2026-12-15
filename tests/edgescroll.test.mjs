// Derularea lină la margini (1.45.1): viteza după cât de aproape de margine e mouse-ul și derularea care continuă
// cadru cu cadru cu mouse-ul nemișcat (ceasul și cadrele sunt simulate).
import { group, test, eq, ok, near } from './h.mjs';
import { edgeSpeed, EdgeScroller, EDGE_ZONE, EDGE_MIN_SPEED, EDGE_MAX_SPEED } from '../src/ui/edgescroll.js';

group('derularea la margini');
test('viteza: 0 la mijloc, spre stânga cu minus, spre dreapta cu plus, mai repede mai aproape de margine', () => {
  const w = 1000;
  eq(edgeSpeed(500, w), 0);
  eq(edgeSpeed(EDGE_ZONE + 1, w), 0);
  eq(edgeSpeed(w - EDGE_ZONE - 1, w), 0);
  ok(edgeSpeed(EDGE_ZONE - 1, w) < 0, 'stânga');
  ok(edgeSpeed(w - EDGE_ZONE + 1, w) > 0, 'dreapta');
  near(edgeSpeed(w - EDGE_ZONE + 0.001, w), EDGE_MIN_SPEED, 1);
  ok(edgeSpeed(w - 2, w) > edgeSpeed(w - 20, w), 'mai aproape = mai repede');
  ok(edgeSpeed(w + 20, w) > edgeSpeed(w - 2, w), 'dincolo de margine = și mai repede');
  eq(edgeSpeed(w + 500, w), EDGE_MAX_SPEED, 'cel mult viteza cea mai mare');
  eq(edgeSpeed(-500, w), -EDGE_MAX_SPEED);
  near(edgeSpeed(10, w), -edgeSpeed(w - 10, w), 1e-9, 'la fel în stânga și în dreapta');
});
test('viteza: vedere prea îngustă sau poziție necunoscută → nimic', () => {
  eq(edgeSpeed(5, EDGE_ZONE * 2), 0);
  eq(edgeSpeed(NaN, 1000), 0);
});

function harness(w = 1000) {
  const st = { t: 0, frames: [], scrolled: 0, steps: 0, limit: Infinity };
  const s = new EdgeScroller({
    width: () => w,
    scroll: (px) => {
      const next = Math.min(st.limit, Math.max(0, st.scrolled + px));
      const moved = next !== st.scrolled;
      st.scrolled = next;
      return moved;
    },
    step: () => st.steps++,
    now: () => st.t,
    frame: (fn) => (st.frames.push(fn), st.frames.length),
    cancel: () => (st.frames.length = 0),
  });
  // trec `n` cadre de câte `ms` milisecunde
  st.run = (n, ms = 16) => {
    for (let i = 0; i < n; i++) {
      const fn = st.frames.shift();
      if (!fn) return;
      st.t += ms;
      fn();
    }
  };
  st.s = s;
  return st;
}

test('mouse-ul nemișcat la margine: vederea curge cadru cu cadru, iar tragerea ține pasul', () => {
  const st = harness();
  st.s.update(995);
  ok(st.s.running);
  st.run(30); // ~0,5 s fără nicio mișcare a mouse-ului
  ok(st.scrolled > 200, `a derulat ${st.scrolled.toFixed(0)} px`);
  eq(st.steps, 30, 'tragerea refăcută la fiecare cadru');
  const a = st.scrolled;
  st.run(10);
  ok(st.scrolled > a, 'continuă');
});
test('derularea e după timp, nu după numărul de cadre (la fel de lină la 30 sau la 144 de cadre pe secundă)', () => {
  const a = harness();
  a.s.update(990);
  a.run(30, 1000 / 30);
  const b = harness();
  b.s.update(990);
  b.run(144, 1000 / 144);
  near(a.scrolled, b.scrolled, a.scrolled * 0.02);
});
test('un cadru foarte întârziat nu dă un salt mare', () => {
  const st = harness();
  st.s.update(999);
  st.run(1, 2000);
  ok(st.scrolled <= EDGE_MAX_SPEED * 0.05 + 1e-9, `${st.scrolled}`);
});
test('mouse-ul iese din zonă: derularea se oprește; stop() oprește tot', () => {
  const st = harness();
  st.s.update(995);
  st.run(5);
  st.s.update(500);
  st.run(5);
  eq(st.s.running, false);
  const a = st.scrolled;
  st.run(10);
  eq(st.scrolled, a);
  st.s.update(5); // acum spre stânga
  st.run(5);
  ok(st.scrolled < a, 'spre stânga');
  st.s.stop();
  eq(st.s.running, false);
  const b = st.scrolled;
  st.run(10);
  eq(st.scrolled, b);
});
test('la începutul sau la capătul fișierului: nu mai derulează și nu reface tragerea degeaba', () => {
  const st = harness();
  st.s.update(5); // spre stânga, dar suntem la început
  st.run(10);
  eq(st.scrolled, 0);
  eq(st.steps, 0);
  st.s.stop();
  st.limit = 100;
  st.s.update(999);
  st.run(60);
  eq(st.scrolled, 100);
  const steps = st.steps;
  st.run(10);
  eq(st.steps, steps);
});
test('mișcările mouse-ului din zonă nu pornesc mai multe derulări deodată', () => {
  const st = harness();
  for (let i = 0; i < 20; i++) st.s.update(990 + (i % 5));
  eq(st.frames.length, 1);
});
