// Linia de redare (1.46, varianta B „cu halou”): culoarea temei, conturul care o desparte de undă, lățimea, lumina, capul.
import { group, test, eq, ok } from './h.mjs';

globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const { drawPlayhead, drawPlayheadHead, playheadOutline, hexOf, PLAYHEAD_W, PLAYHEAD_GLOW } = await import('../src/ui/playhead.js');

/** Un „ctx” care ține minte ce s-a desenat. */
function fakeCtx() {
  const log = [];
  const st = { fillStyle: '', strokeStyle: '', shadowBlur: 0, shadowColor: '', lineWidth: 1 };
  const ctx = new Proxy(st, {
    get(t, k) {
      if (k === 'log') return log;
      if (k in t) return t[k];
      return (...a) => log.push({ op: k, a, fill: t.fillStyle, blur: t.shadowBlur, shadow: t.shadowColor });
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
  return ctx;
}

group('linia de redare');
test('culorile citite în orice formă', () => {
  eq(hexOf('#FFD84A'), '#ffd84a');
  eq(hexOf('#fd4'), '#ffdd44');
  eq(hexOf('rgb(217, 119, 6)'), '#d97706');
  eq(hexOf('rgba(255,255,0,0.5)'), '#ffff00');
  eq(hexOf('ceva'), '#ffd84a');
});
test('conturul: închis la o linie deschisă (galben, portocaliu), deschis la o linie închisă', () => {
  ok(/^rgba\(0, 0, 0/.test(playheadOutline('#ffd84a')), 'galben');
  ok(/^rgba\(0, 0, 0/.test(playheadOutline('#d97706')), 'portocaliul temelor deschise');
  ok(/^rgba\(255, 255, 255/.test(playheadOutline('#1a237e')), 'albastru închis');
  ok(/^rgba\(255, 255, 255/.test(playheadOutline('#7a1f00')), 'roșu închis');
});
test('linia: contur de 5 px, linia de 3 px cu lumină, capul sus', () => {
  // 1.51.1: lumina e o imagine mică pregătită o dată (cu shadowBlur), apoi doar întinsă pe înălțime
  const made = [];
  try {
  globalThis.document = {
    documentElement: { dataset: {} },
    createElement: () => {
      const sc = fakeCtx();
      const cv = { width: 0, height: 0, getContext: () => sc, sc };
      made.push(cv);
      return cv;
    },
  };
  const ctx = fakeCtx();
  drawPlayhead(ctx, 100.4, 0, 200, '#ffd84a');
  const rects = ctx.log.filter((x) => x.op === 'fillRect');
  eq(PLAYHEAD_W, 3);
  // conturul, fără lumină
  eq(rects[0].a, [98, 0, 5, 200]);
  ok(/^rgba\(0, 0, 0/.test(rects[0].fill));
  eq(rects[0].blur, 0);
  // linia colorată, o dată, fără estompare pe undă (estomparea la fiecare desen făcea selecția sacadată)
  eq(rects[1].a, [99, 0, 3, 200]);
  eq(rects[1].fill, '#ffd84a');
  ok(rects.every((r) => r.blur === 0), 'nicio estompare pe pânza undei');
  // lumina: imaginea pregătită, pusă în jurul liniei, pe toată înălțimea
  eq(made.length, 1);
  const img = ctx.log.find((x) => x.op === 'drawImage');
  ok(img, 'lumina e desenată');
  ok(img.a[0] === made[0], 'imaginea pregătită');
  eq(img.a.slice(1), [99 - PLAYHEAD_GLOW * 2, 0, PLAYHEAD_W + PLAYHEAD_GLOW * 4, 200]);
  // în imagine: linia de două ori cu lumină (ca înainte), mai înaltă decât imaginea (fiecare rând = mijlocul liniei)
  const sr = made[0].sc.log.filter((x) => x.op === 'fillRect');
  eq(sr.length, 2);
  for (const r of sr) {
    eq(r.blur, PLAYHEAD_GLOW);
    eq(r.shadow, '#ffd84a');
    eq(r.a[2], PLAYHEAD_W);
    ok(r.a[1] < 0 && r.a[1] + r.a[3] > made[0].height, 'trece de marginile imaginii');
  }
  // aceeași culoare: aceeași imagine; altă culoare: alta
  drawPlayhead(fakeCtx(), 50, 0, 100, '#ffd84a');
  eq(made.length, 1);
  drawPlayhead(fakeCtx(), 50, 0, 100, '#d97706');
  eq(made.length, 2);
  // temele fără strălucire: fără lumină
  globalThis.document.documentElement.dataset.glow = 'off';
  const c2 = fakeCtx();
  drawPlayhead(c2, 50, 0, 100, '#ffd84a');
  ok(!c2.log.some((x) => x.op === 'drawImage'), 'fără lumină');
  ok(PLAYHEAD_GLOW >= 8, 'lumina se vede');
  // capul: un triunghi umplut și conturat, fără lumină
  const fill = ctx.log.find((x) => x.op === 'fill');
  ok(fill && fill.blur === 0, 'capul fără lumină');
  ok(ctx.log.some((x) => x.op === 'stroke'));
  ok(ctx.log.some((x) => x.op === 'save') && ctx.log.some((x) => x.op === 'restore'), 'nu strică setările pânzei');
  } finally {
    delete globalThis.document; // celelalte teste rulează fără „document”
  }
});
test('capul de pe riglă: triunghi mare în josul riglei', () => {
  const ctx = fakeCtx();
  drawPlayheadHead(ctx, 50, 30, '#ffd84a');
  const pts = ctx.log.filter((x) => x.op === 'moveTo' || x.op === 'lineTo').map((x) => x.a);
  eq(pts, [[42.5, 17], [58.5, 17], [50.5, 30]]);
});
