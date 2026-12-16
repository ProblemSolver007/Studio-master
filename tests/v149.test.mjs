// 1.49: categoria „Curate” — miniaturile curate și cursorul „Unde în fundal”.
import { group, test, eq, ok } from './h.mjs';

globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const T = await import('../src/ui/theme.js');

group('teme curate (1.49)');
test('miniatura curată: zona undei și fundalul negre la temele închise, albe la cele deschise', () => {
  const zone = (svg) => svg.match(/<rect x="36" y="18" width="79" height="39"[^>]*fill="([^"]+)"/)[1];
  const bg = (svg) => svg.match(/<rect width="120" height="62" fill="([^"]+)"/)[1];
  for (const [kind, key, want] of [['modern', 'dark', '#000000'], ['modern', 'midnight', '#000000'], ['modern', 'light', '#ffffff'], ['style', 'sxp', null], ['style', 'ndracula', '#000000'], ['classic', 'gray', null]]) {
    const svg = T.themeThumb(kind, key, 'orange', null, { clean: true });
    const z = zone(svg);
    ok(z === '#000000' || z === '#ffffff', `${kind}:${key}: ${z}`);
    if (want) eq(z, want, `${kind}:${key}`);
    eq(bg(svg), z, `${kind}:${key}: fundalul ca zona`);
  }
  // fără „clean”, miniatura rămâne ca înainte
  ok(T.themeThumb('modern', 'midnight', 'orange') !== T.themeThumb('modern', 'midnight', 'orange', null, { clean: true }));
});
test('„Unde în fundal”: 0–100, implicit 0', () => {
  eq(T.cleanWavesOf({}), 0);
  eq(T.cleanWavesOf({ cleanWaves: 60 }), 60);
  eq(T.cleanWavesOf({ cleanWaves: 400 }), 100);
  eq(T.cleanWavesOf({ cleanWaves: -5 }), 0);
  eq(T.cleanWavesOf({ cleanWaves: 'x' }), 0);
  eq(T.cleanWavesOf(null), 0);
});
