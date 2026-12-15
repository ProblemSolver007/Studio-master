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
  const ctx = fakeCtx();
  drawPlayhead(ctx, 100.4, 0, 200, '#ffd84a');
  const rects = ctx.log.filter((x) => x.op === 'fillRect');
  eq(PLAYHEAD_W, 3);
  // conturul, fără lumină
  eq(rects[0].a, [98, 0, 5, 200]);
  ok(/^rgba\(0, 0, 0/.test(rects[0].fill));
  eq(rects[0].blur, 0);
  // linia colorată, cu lumină, de două ori
  for (const r of rects.slice(1, 3)) {
    eq(r.a, [99, 0, 3, 200]);
    eq(r.fill, '#ffd84a');
    eq(r.blur, PLAYHEAD_GLOW);
    eq(r.shadow, '#ffd84a');
  }
  ok(PLAYHEAD_GLOW >= 8, 'lumina se vede');
  // capul: un triunghi umplut și conturat, fără lumină
  const fill = ctx.log.find((x) => x.op === 'fill');
  ok(fill && fill.blur === 0, 'capul fără lumină');
  ok(ctx.log.some((x) => x.op === 'stroke'));
  ok(ctx.log.some((x) => x.op === 'save') && ctx.log.some((x) => x.op === 'restore'), 'nu strică setările pânzei');
});
test('capul de pe riglă: triunghi mare în josul riglei', () => {
  const ctx = fakeCtx();
  drawPlayheadHead(ctx, 50, 30, '#ffd84a');
  const pts = ctx.log.filter((x) => x.op === 'moveTo' || x.op === 'lineTo').map((x) => x.a);
  eq(pts, [[42.5, 17], [58.5, 17], [50.5, 30]]);
});
