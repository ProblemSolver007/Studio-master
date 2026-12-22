// 1.48: cele 20 de ceasuri, cele 20 de feluri de undă, Atelierul pe file (toate culorile, colțuri, margini, mărime,
// culorile simple). Desenele se verifică pe o „pânză” falsă care ține minte ce s-a desenat și unde.
import { group, test, eq, ok } from './h.mjs';

globalThis.window = globalThis.window || { addEventListener() {}, dispatchEvent() {} };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {} };
const C = await import('../src/ui/clocks.js');
const PK = await import('../src/audio/peaks.js');
const T = await import('../src/ui/theme.js');

/** O pânză falsă: ține minte dreptunghiurile, textele și umbra; măsoară textul ca 0,6 × mărimea literei. */
function fakeCtx() {
  const log = [];
  const st = { fillStyle: '#000', strokeStyle: '#000', shadowBlur: 0, shadowColor: '', lineWidth: 1, font: '10px x', globalAlpha: 1, textAlign: 'left', textBaseline: 'alphabetic', lineCap: 'butt' };
  let maxBlur = 0;
  const stub = { addColorStop() {} };
  const ctx = new Proxy(st, {
    get(t, k) {
      if (k === 'log') return log;
      if (k === 'maxBlur') return maxBlur;
      if (k === 'measureText') return (s) => ({ width: String(s).length * (parseFloat(String(t.font).match(/(\d+(?:\.\d+)?)px/)?.[1] || 10) * 0.6) });
      if (k === 'createLinearGradient') return () => stub;
      if (k in t) return t[k];
      return (...a) => {
        if (t.shadowBlur > maxBlur) maxBlur = t.shadowBlur;
        log.push({ op: k, a, fill: t.fillStyle, blur: t.shadowBlur, align: t.textAlign });
      };
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
  return ctx;
}

group('ceasurile (1.48)');
test('45 de tipuri (1.51: +Obișnuit; 1.52: +24 cu fonturi libere), cu nume și descriere; necunoscut → „Cifre LCD”', () => {
  const keys = Object.keys(C.CLOCK_TYPES);
  eq(keys.length, 45);
  for (const k of keys) ok(C.CLOCK_TYPES[k].name && C.CLOCK_TYPES[k].sub, k);
  eq(C.clockType('altceva'), 'lcd');
  eq(C.clockType('nixie'), 'nixie');
  ok(C.hasOwnColor('led') && C.hasOwnColor('nixie') && !C.hasOwnColor('lcd') && !C.hasOwnColor('studio'));
});
test('fiecare tip se desenează în ceas, fără să iasă din el (și cu ore, cadre, eșantioane)', () => {
  for (const k of Object.keys(C.CLOCK_TYPES)) {
    for (const [main, probe] of [['02:47.381', '0:00:00.000'], ['1:02:47.381', '0:00:00.000'], ['000123456', '000000000'], ['00:12:34:20', '00:00:00:00']]) {
      const ctx = fakeCtx();
      C.drawClock(k, ctx, { W: 475, H: 70, main, probe, total: '12:34.250', sec: 167.4, on: '#c2aeff', bg: '#020403', line: '#333333', label: 'TOTAL', glow: true, own: true });
      for (const e of ctx.log) {
        if (e.op === 'fillRect') ok(e.a[0] >= -1 && e.a[0] + e.a[2] <= 476.5, `${k} ${main}: dreptunghi în afară ${JSON.stringify(e.a)}`);
        if (e.op === 'fillText') {
          const x = e.a[0] === undefined ? 0 : e.a[1];
          ok(x >= 0 && x <= 475, `${k} ${main}: text în afară la ${x}`);
        }
      }
      ok(ctx.log.length > 10, `${k}: a desenat`);
      // cifrele mari nu trec de linia dinaintea totalului (se micșorează dacă nu încap)
      const sep = ctx.log.find((e) => e.op === 'fillRect' && e.a[2] === 1 && e.a[3] === 50);
      ok(sep, `${k}: linia dinaintea totalului`);
      // și nici linia nu e împinsă peste total: totalul stă după ea
      for (const e of ctx.log.slice(ctx.log.indexOf(sep))) if ((e.op === 'fillText' || e.op === 'strokeText') && /^\d$/.test(e.a[0])) ok(e.a[1] > sep.a[0], `${k} ${main}: totalul e peste linie`);
      for (const e of ctx.log.slice(0, ctx.log.indexOf(sep))) {
        if ((e.op === 'fillText' || e.op === 'strokeText') && e.align === 'center' && /^\d$/.test(e.a[0])) {
          const size = parseFloat(String(e.font || '').match(/(\d+(?:\.\d+)?)px/)?.[1] || 0);
          ok(e.a[1] < sep.a[0], `${k} ${main}: cifra „${e.a[0]}” trece de linie (${e.a[1].toFixed(0)} > ${sep.a[0].toFixed(0)})`);
        }
      }
    }
  }
});
test('la temele pe negru: nicio strălucire; la înregistrare: roșu', () => {
  for (const k of Object.keys(C.CLOCK_TYPES)) {
    const ctx = fakeCtx();
    C.drawClock(k, ctx, { W: 475, H: 70, main: '02:47.381', total: '12:34.250', sec: 3, on: '#c2aeff', bg: '#000000', line: '#333', glow: false, own: true });
    eq(ctx.maxBlur, 0, `${k}: fără strălucire`);
    const rec = fakeCtx();
    C.drawClock(k, rec, { W: 475, H: 70, main: '02:47.381', total: '12:34.250', sec: 3, on: '#c2aeff', bg: '#000000', line: '#333', glow: true, own: true, rec: true });
    ok(rec.log.filter((e) => e.fill === '#ff4a3d' || e.op === 'strokeText').length >= 6, `${k}: cifrele roșii la înregistrare`);
  }
});
test('„Culoarea lui” față de „În culoarea temei”', () => {
  const draw = (own) => {
    const ctx = fakeCtx();
    C.drawClock('led', ctx, { W: 475, H: 70, main: '02:47.381', total: '12:34.250', sec: 3, on: '#c2aeff', bg: '#020403', line: '#333', glow: false, own });
    return new Set(ctx.log.map((e) => e.fill));
  };
  ok(draw(true).has('#ff2d1e') && !draw(true).has('#c2aeff'), 'roșu, al lui');
  ok(draw(false).has('#c2aeff') && !draw(false).has('#ff2d1e'), 'culoarea temei');
});
test('miniaturile (compact): fără total', () => {
  const ctx = fakeCtx();
  C.drawClock('plain', ctx, { W: 150, H: 30, main: '02:47.381', total: 'X', sec: 1, on: '#ffffff', bg: '#000', line: '#333', glow: false, own: true, compact: true });
  ok(!ctx.log.some((e) => e.op === 'fillText' && e.a[0] === 'TOTAL'));
});

group('felurile undei (1.48)');
const sine = (len, amp, f = 0.05) => {
  const x = new Float32Array(len);
  for (let i = 0; i < len; i++) x[i] = amp * Math.sin(i * f);
  return { length: len, sampleRate: 48000, channels: [x] };
};
test('RMS-ul din cache: o sinusoidă de amplitudine 1 are ~0,707, la orice mărime a bucății', () => {
  const c = new PK.PeakCache(sine(200000, 1));
  for (const [a, b] of [[0, 100], [0, 5000], [1000, 60000], [0, 200000]]) ok(Math.abs(c.rms(a, b) - Math.SQRT1_2) < 0.02, `${a}-${b}: ${c.rms(a, b)}`);
  ok(Math.abs(new PK.PeakCache(sine(50000, 0.5)).rms(0, 50000) - 0.3536) < 0.01);
  eq(c.rms(10, 10), 0);
});
test('20 de feluri; necunoscut → „Plină”', () => {
  eq(PK.WAVE_STYLES.length, 20);
  eq(PK.WAVE_STYLES[0], 'filled');
  eq(PK.currentWaveStyle(), 'filled');
});
test('fiecare fel se desenează doar în bucata lui (clipul, selecția) și cu semnele de tăiere', () => {
  const c = new PK.PeakCache(sine(96000, 1.2));
  for (const st of PK.WAVE_STYLES) {
    const ctx = fakeCtx();
    PK.drawWaveform(ctx, c, { x: 40, y: 2, w: 300, h: 100, startFrame: 0, framesPerPx: 320, color: '#b7a0ff', style: st, clipColor: '#ff2020', clipLeft: 100, clipRight: 220 });
    ok(ctx.log.length > 5, `${st}: a desenat`);
    if (st !== 'filled') {
      const ri = ctx.log.findIndex((e) => e.op === 'rect');
      const clip = ctx.log[ri];
      ok(clip && clip.a[0] === 100 && clip.a[2] === 120, `${st}: decupat la selecție ${clip && JSON.stringify(clip.a)}`);
      ok(ctx.log[ri + 1] && ctx.log[ri + 1].op === 'clip', `${st}: decupat (clip)`);
      ok(ctx.log.some((e) => e.op === 'fillRect' && e.fill === '#ff2020'), `${st}: semnele de tăiere`);
    }
  }
});
test('fără nimic de desenat (în afara sursei) nu se întâmplă nimic', () => {
  const c = new PK.PeakCache(sine(1000, 0.5));
  for (const st of PK.WAVE_STYLES) {
    const ctx = fakeCtx();
    PK.drawWaveform(ctx, c, { x: 0, y: 0, w: 100, h: 50, startFrame: 5000, framesPerPx: 100, color: '#fff', style: st });
    ok(!ctx.log.some((e) => e.op === 'fillRect' && e.a[3] > 1.5), `${st}: nu desenează undă unde nu e sunet`);
  }
});

group('Atelierul pe file (1.48)');
test('28 de culori pe 4 file, primele 7 cele vechi', () => {
  eq(T.TW_KEYS.length, 28);
  for (const k of T.THEME_COLORS) ok(T.TW_KEYS.includes(k), k);
  eq(T.TW_NEW.length, 21);
});
test('o temă oarecare dă toate părțile (culori #rrggbb, colțuri, margini, mărime)', () => {
  for (const ref of ['modern:dark', 'modern:light', 'classic:gray', 'style:sxp', 'style:ndracula', 'style:s98']) {
    const p = T.themeParts(ref);
    for (const k of T.TW_NEW) ok(/^#[0-9a-f]{6}$/.test(p[k]), `${ref}: ${k} = ${p[k]}`);
    ok(p.radius >= 0 && p.radius <= 20 && p.border === 1 && p.size === 100, ref);
  }
  eq(T.themeParts('style:spastel').radius, 20, 'pastilă');
  eq(T.themeParts('style:s98').radius, 2, 'drept');
});
test('o temă veche (1.46) se completează, iar culorile ei rămân', () => {
  const old = { id: 'cold1', name: 'Veche', parts: { bg: '#101820', panel: '#1b2430', text: '#f0f4f8', accent: '#ff7a00', wave: '#00d1ff', playhead: '#ffe600', head: '#1b2430', shape: 'soft', font: 'Inter' } };
  const p = T.themeParts('custom:cold1', [old]);
  eq([p.accent, p.wave, p.shape, p.radius], ['#ff7a00', '#00d1ff', 'soft', 4]);
  ok(/^#[0-9a-f]{6}$/.test(p.btn) && /^#[0-9a-f]{6}$/.test(p.clock));
  // fără culorile noi, tema arată ca înainte: nimic din Atelier nu trece peste
  const d = T.customDef(old);
  eq(Object.keys(d.vars).length, 0);
  eq(d.tw, false);
});
test('culorile noi ajung în variabilele programului', () => {
  const parts = { ...T.themeParts('modern:dark'), btn: '#112233', btnText: '#fefefe', btnOn: '#1020a0', field: '#010203', line: '#445566', sel: '#334455', grid: '#222222', marker: '#00ff00', clock: '#ff8800', clockBg: '#000001', meterLo: '#00aa00', headText: '#abcdef', accentText: '#123123', radius: 12, border: 2, size: 110, waveStyle: 'bars' };
  const d = T.customDef({ name: 'x', parts });
  const v = T.styleVarsOf(d);
  eq([v['--tw-btn'], v['--tw-btn-text'], v['--tw-btn-on'], v['--tw-btn-on-text']], ['#112233', '#fefefe', '#1020a0', '#ffffff']);
  eq([v['--field'], v['--line'], v['--sel'], v['--grid'], v['--marker']], ['#010203', '#445566', '#334455', '#222222', '#00ff00']);
  eq([v['--seg-on'], v['--clock-bg'], v['--meter-lo'], v['--tw-head-text'], v['--accent-ink']], ['#ff8800', '#000001', '#00aa00', '#abcdef', '#123123']);
  eq([d.tw, d.radius, d.border, d.size, d.waveStyle], [true, 12, 2, 110, 'bars']);
});
test('fișierul .smtheme: părțile noi se păstrează, cele greșite se aruncă, limitele se țin', () => {
  const parts = { ...T.themeParts('modern:dark'), radius: 40, border: -3, size: 300, waveStyle: 'pills', btn: 'url(x)', clock: '#ABCDEF' };
  const x = T.sanitizeCustomTheme({ name: 'y', parts });
  eq([x.parts.radius, x.parts.border, x.parts.size, x.parts.waveStyle, x.parts.btn, x.parts.clock], [20, 0, 120, 'pills', undefined, '#abcdef']);
  eq(T.sanitizeCustomTheme({ name: 'z', parts: { ...parts, waveStyle: 'evil' } }).parts.waveStyle, undefined);
});
test('culorile simple: 16, fiecare dă o temă întreagă care se citește', () => {
  eq(T.SIMPLE_COLORS.length, 16);
  for (const [k, , c] of T.SIMPLE_COLORS) {
    const p = T.simpleTheme(c);
    for (const key of T.TW_KEYS) ok(/^#[0-9a-f]{6}$/.test(p[key]), `${k}: ${key} = ${p[key]}`);
    ok(T.contrastRatio(p.text, p.panel) >= 4.5, `${k}: textul`);
    ok(T.contrastRatio(p.btnText, p.btn) >= 4.5, `${k}: textul butoanelor`);
    ok(T.contrastRatio(p.accentText, p.accent) >= 3, `${k}: butonul principal`);
    ok(T.contrastRatio(p.wave, p.waveBg) >= 2, `${k}: unda`);
  }
  eq(T.simpleTheme('#000000').glow, false, 'negrul e fără strălucire');
  eq(T.simpleTheme('#000000').bg, '#000000');
});
