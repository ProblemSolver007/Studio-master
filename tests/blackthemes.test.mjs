// Temele „pe negru” (1.48, varianta A „Negru curat”): fundal negru simplu, panouri aproape negre, fără strălucire,
// nume ale noastre cu „în stilul …”, culori care se citesc pe negru; „fără strălucire” trece și în Atelier.
import { group, test, eq, ok } from './h.mjs';

globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const T = await import('../src/ui/theme.js');
const P = await import('../src/ui/playhead.js');

const black = Object.entries(T.STYLE_THEMES).filter(([, d]) => d.black);
const HEX = /^#[0-9a-f]{6}$/;

group('teme pe negru');
test('66 de teme, în cele 3 grupe noi', () => {
  eq(black.length, 66);
  const count = (g) => black.filter(([, d]) => d.group === g).length;
  eq([count('bcode'), count('bapps'), count('bstyle')], [40, 17, 9]);
  for (const g of ['bcode', 'bapps', 'bstyle']) ok(T.STYLE_GROUPS[g] && T.STYLE_GROUPS[g].name, `grupa ${g}`);
  // și invers: în grupele noi sunt doar teme pe negru
  for (const d of Object.values(T.STYLE_THEMES)) if (['bcode', 'bapps', 'bstyle'].includes(d.group)) ok(d.black, d.name);
});
test('fundal negru simplu, panouri aproape negre, bara de sus neagră, fără strălucire', () => {
  for (const [k, d] of black) {
    eq(d.bg, '#000000', `${k}: fundalul`);
    eq(d.head, '#000000', `${k}: bara de sus`);
    eq(d.tone.base, '#000000', `${k}: baza`);
    eq(d.tone.panel, '#111111', `${k}: panourile`);
    eq(d.glow, false, `${k}: fără strălucire`);
    eq(d.base, 'dark', k);
    ok(!d.glass, `${k}: fără sticlă`);
    for (const c of [d.acc, d.wave, d.playhead, d.tone.text]) ok(HEX.test(c), `${k}: ${c}`);
  }
});
test('culorile se citesc pe negru (litere, accent, undă, linia de redare)', () => {
  for (const [k, d] of black) {
    ok(T.contrastRatio(d.tone.text, '#111111') >= 4.5, `${k}: litere`);
    ok(T.contrastRatio(d.acc, '#111111') >= 3, `${k}: accent`);
    ok(T.contrastRatio(d.wave, '#000000') >= 3, `${k}: undă`);
    ok(T.contrastRatio(d.playhead, '#000000') >= 3, `${k}: linia de redare`);
  }
});
test('nume ale noastre, fără dubluri, și „în stilul …” la fiecare', () => {
  const others = new Set([...Object.values(T.STYLE_THEMES).filter((d) => !d.black), ...Object.values(T.MODERN_THEMES), ...Object.values(T.CLASSIC_VARIANTS)].map((d) => d.name));
  const names = black.map(([, d]) => d.name);
  eq(new Set(names).size, names.length, 'fiecare temă nouă are alt nume');
  for (const n of names) ok(!others.has(n), `„${n}” e deja numele altei teme`);
  for (const [k, d] of black) {
    ok(d.like && d.like.length > 2, `${k}: în stilul`);
    ok(d.name.toLowerCase() !== String(d.like).toLowerCase(), `${k}: numele nu e cel al programului`);
  }
});
test('culorile temei ajung în variabile, cu linia de redare a temei', () => {
  const d = T.STYLE_THEMES.ndracula;
  const v = T.styleVarsOf(d);
  eq(v['--playhead'], '#f1fa8c');
  eq(v['--wave'], '#ff79c6');
  eq(v['--accent'], '#bd93f9');
  eq(v['--base'], '#000000');
  eq(v['--style-head'], '#000000');
});
test('miniatura arată și linia de redare', () => {
  ok(T.themeThumb('style', 'nyoutube').includes('fill="#ffffff"/>'), 'linia albă');
  ok(T.themeThumb('style', 'ndracula').includes('#f1fa8c'));
  ok(!T.themeThumb('style', 'sxp').includes('x="88" y="18"'), 'celelalte stiluri rămân ca înainte');
});

group('fără strălucire, și în Atelier');
test('o temă pe negru dă mai departe „fără strălucire”', () => {
  eq(T.themeParts('style:namber').glow, false);
  eq(T.themeParts('style:sxp').glow, undefined);
  eq(T.themeParts('modern:dark').glow, undefined);
});
test('tema ta păstrează „fără strălucire” (și din fișier)', () => {
  const parts = T.themeParts('style:nnord');
  eq(T.customDef({ name: 'x', parts }).glow, false);
  eq(T.customDef({ name: 'x', parts: T.themeParts('style:s10') }).glow, undefined);
  const back = T.sanitizeCustomTheme(JSON.parse(T.themeFileText({ name: 'Nord pe negru', parts })));
  eq(back.parts.glow, false);
  // doar „false” contează; altceva nu ajunge în temă
  for (const g of [true, 'false', 0, null]) eq(T.sanitizeCustomTheme({ name: 'y', parts: { ...parts, glow: g } }).parts.glow, undefined, String(g));
});
test('linia de redare fără lumină când data-glow = off', () => {
  const log = [];
  const st = { fillStyle: '', shadowBlur: 0, shadowColor: '' };
  const ctx = new Proxy(st, {
    get: (t, k) => (k in t ? t[k] : (...a) => log.push({ op: k, a, blur: t.shadowBlur })),
    set: (t, k, v) => ((t[k] = v), true),
  });
  const html = { dataset: { glow: 'off' } };
  globalThis.document = { documentElement: html };
  try {
    ok(P.glowOff());
    P.drawPlayhead(ctx, 50, 0, 100, '#ffffff');
    const rects = log.filter((x) => x.op === 'fillRect');
    eq(rects.length, 2, 'conturul și linia, o singură dată');
    ok(rects.every((r) => r.blur === 0), 'fără lumină');
    html.dataset.glow = '';
    ok(!P.glowOff());
  } finally {
    delete globalThis.document;
  }
  ok(!P.glowOff(), 'fără pagină: cu lumină, ca înainte');
});
