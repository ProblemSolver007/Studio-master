// Atelierul de teme (1.46): părțile unei teme, tema ta ca stil, contrastul și fișierele .smtheme (doar ce e sigur).
import { group, test, eq, ok } from './h.mjs';

globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const T = await import('../src/ui/theme.js');

group('atelierul de teme');
test('culorile citite în orice formă (și prima culoare dintr-un degradeu)', () => {
  eq(T.toHex('#ABCDEF'), '#abcdef');
  eq(T.toHex('#abc'), '#aabbcc');
  eq(T.toHex('rgba(10, 20, 30, 0.5)'), '#0a141e');
  eq(T.toHex('linear-gradient(180deg, #3d95ff 0%, #0a5fe8 12%)'), '#3d95ff');
  eq(T.toHex('nimic'), null);
});
test('contrastul: alb pe negru 21, gri pe gri aproape 1', () => {
  ok(Math.abs(T.contrastRatio('#ffffff', '#000000') - 21) < 0.01);
  ok(T.contrastRatio('#777777', '#787878') < 1.05);
});
test('fundaluri și litere: doar culori, degradeuri și nume de fonturi (nimic din afară)', () => {
  eq(T.safeBackground('#112233'), '#112233');
  ok(T.safeBackground('linear-gradient(180deg, #140a24 0%, #3b0f5c 55%, #ff3cac 100%)'));
  ok(T.safeBackground('repeating-linear-gradient(0deg, #f2f8f4 0 19px, #d4e8da 19px 20px), repeating-linear-gradient(90deg, transparent 0 19px, #d4e8da 19px 20px)'));
  for (const bad of ['url(https://rau.ro/x.png)', 'linear-gradient(red, blue), url(x)', 'linear-gradient(var(--x), red)', 'red; background: url(x)', 'expression(alert(1))', 'linear-gradient(red, blue);}', 'image-set(x)', 'blue']) {
    eq(T.safeBackground(bad), null, bad);
  }
  eq(T.safeFont(T.THEME_FONTS.mono.css), T.THEME_FONTS.mono.css);
  eq(T.safeFont("'Ubuntu', sans-serif"), "'Ubuntu', sans-serif");
  eq(T.safeFont('x; } body { display: none'), null);
  eq(T.safeFont('url(x)'), null);
});
test('părțile oricărei teme: moderne, clasice, stiluri — 7 culori, colțuri, litere', () => {
  for (const ref of ['modern:dark', 'modern:paper', 'classic:gray', 'style:sxp', 'style:ssynth', 'style:sgrid', 'style:s98']) {
    const p = T.themeParts(ref);
    ok(p, ref);
    for (const k of ['panel', 'text', 'accent', 'wave', 'playhead']) ok(/^#[0-9a-f]{6}$/.test(p[k]), `${ref}: ${k} = ${p[k]}`);
    ok(T.safeBackground(p.bg), `${ref}: fundalul ${p.bg}`);
    ok(T.safeBackground(p.head), `${ref}: bara ${p.head}`);
    ok(T.THEME_SHAPES.includes(p.shape), `${ref}: colțurile ${p.shape}`);
    ok(T.safeFont(p.font), `${ref}: literele`);
  }
  eq(T.themeParts('style:sspot').wave, '#1ed760');
  eq(T.themeParts('style:ssynth').shape, 'soft');
  eq(T.themeParts('classic:gray').shape, 'square');
  ok(/gradient/.test(T.themeParts('style:sxp').head), 'bara de la XP rămâne degradeu');
  eq(T.themeParts('nimic:x'), null);
  const mine = { id: 'cabc12', name: 'A mea', parts: T.themeParts('style:sobs') };
  eq(T.themeParts('custom:cabc12', [mine]), mine.parts);
});
test('tema ta ca stil: închisă sau deschisă după panouri, cu linia de redare aleasă', () => {
  const dark = T.customDef({ name: 'x', parts: { ...T.themeParts('modern:dark'), playhead: '#ff0000', shape: 'pill' } });
  eq(dark.base, 'dark');
  eq(dark.shape, 'pill');
  const v = T.styleVarsOf(dark);
  eq(v['--playhead'], '#ff0000');
  eq(v['--wave'], T.themeParts('modern:dark').wave);
  ok(T.contrastRatio(v['--text'], v['--panel'] && T.toHex(v['--panel'])) > 4.5);
  const light = T.customDef({ name: 'y', parts: T.themeParts('modern:paper') });
  eq(light.base, 'light');
  // o temă stricată nu strică programul: culori implicite
  const broken = T.customDef({ name: 'z', parts: { panel: 'nimic', bg: 'url(x)', head: 'x', font: 'x;}', shape: 'ciudat' } });
  ok(/^#/.test(broken.tone.panel) && /^#/.test(broken.bg) && broken.shape === 'round');
  ok(/^<svg/.test(T.themeThumb('custom', 'x', 'violet', { name: 'x', parts: T.themeParts('style:svscode') })), 'miniatura');
});
test('fișierul .smtheme: se scrie și se citește înapoi la fel; ce e ciudat sau periculos e refuzat', () => {
  const t = { id: 'cabc12', name: 'Seara mea', parts: T.themeParts('style:sxp') };
  const back = T.sanitizeCustomTheme(JSON.parse(T.themeFileText(t)));
  eq(back.name, 'Seara mea');
  eq(back.parts, t.parts);
  eq(back.id, null, 'un fișier importat devine o temă nouă');
  eq(T.sanitizeCustomTheme(null), null);
  eq(T.sanitizeCustomTheme({ kind: 'project', parts: t.parts }), null, 'alt fel de fișier');
  eq(T.sanitizeCustomTheme({ name: 'x', parts: { ...t.parts, text: 'red' } }), null, 'culoare care nu e #rrggbb');
  eq(T.sanitizeCustomTheme({ name: 'x', parts: { ...t.parts, bg: 'url(https://rau.ro/a.png)' } }), null, 'adresă în fundal');
  eq(T.sanitizeCustomTheme({ name: 'x', parts: { ...t.parts, head: 'linear-gradient(red, blue); } * { display:none' } }), null);
  const odd = T.sanitizeCustomTheme({ name: '<b>Numele</b>\u0000 meu foarte foarte foarte foarte foarte lung', parts: { ...t.parts, shape: 'triunghi', font: 'x;}' } });
  ok(!/[<>\u0000]/.test(odd.name) && odd.name.length <= 40, odd.name);
  eq(odd.parts.shape, 'round');
  ok(T.safeFont(odd.parts.font));
  ok(/^c[a-z0-9]+$/.test(T.newThemeId()));
  ok(T.newThemeId() !== T.newThemeId());
});
