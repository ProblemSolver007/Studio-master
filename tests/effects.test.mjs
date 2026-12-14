// Toate efectele din meniul „Efecte”: fiecare, cu parametrii impliciți, pe un sunet făcut pe loc.
// Verificăm că nu aruncă erori, că întorc canale cu numere finite și că nu „explodează” volumul.
// Apoi câteva efecte importante sunt verificate pe numere (amplificare, normalizare, egalizor, compresor, filtre…).
import { group, test, eq, ok, near, SR, sine, whiteNoise, rms, peakOf, db, finite, toneLevel } from './h.mjs';
import { EFFECTS, EFFECT_BY_ID, defaultParams } from '../src/audio/fx/index.js';
import { noiseProfile } from '../src/audio/fx/denoise.js';
import { integratedLoudness } from '../src/audio/stats.js';

const voiceLike = (sec = 1.2) => {
  // „vorbire” sintetică: trei sunete scurte cu pauze între ele (nu e voce reală, e doar ceva cu pauze și vârfuri)
  const n = Math.round(sec * SR), y = new Float32Array(n);
  for (const [t0, t1, f] of [[0.05, 0.35, 180], [0.55, 0.8, 220], [0.95, 1.15, 160]]) {
    const a = Math.round(t0 * SR), b = Math.round(t1 * SR);
    for (let i = a; i < b; i++) {
      const env = Math.sin(Math.PI * (i - a) / (b - a));
      y[i] = 0.4 * env * (Math.sin(2 * Math.PI * f * i / SR) + 0.4 * Math.sin(2 * Math.PI * 2.1 * f * i / SR));
    }
  }
  const nz = whiteNoise(sec, { amp: 0.004, seed: 3 });
  for (let i = 0; i < n; i++) y[i] += nz[i];
  return y;
};

group('efecte — registrul');
test('fiecare efect are id unic, grup, nume, descriere și funcție de procesare', () => {
  ok(EFFECTS.length >= 75, 'sunt ' + EFFECTS.length + ' efecte');
  const seen = new Set();
  for (const e of EFFECTS) {
    ok(typeof e.id === 'string' && e.id, 'id');
    ok(!seen.has(e.id), 'id dublu: ' + e.id); seen.add(e.id);
    ok(e.group && e.name && e.desc, 'text lipsă la ' + e.id);
    ok(typeof e.process === 'function', 'process lipsă la ' + e.id);
    ok(Array.isArray(e.params), 'params la ' + e.id);
    eq(EFFECT_BY_ID[e.id], e);
  }
});
test('parametrii au tip, id unic în efect și valori implicite în limite', () => {
  for (const e of EFFECTS) {
    const ids = new Set();
    for (const p of e.params) {
      if (p.type === 'heading') continue; // titlurile din dialog nu sunt parametri
      ok(p.id && p.type, `${e.id}: parametru fără id/tip`);
      ok(!ids.has(p.id), `${e.id}: parametru dublu ${p.id}`); ids.add(p.id);
      if (p.type === 'slider' && typeof p.def === 'number') ok(p.def >= p.min - 1e-9 && p.def <= p.max + 1e-9, `${e.id}.${p.id}: ${p.def} ∉ [${p.min}, ${p.max}]`);
    }
  }
});

group('efecte — fum (rulează toate)');
const mono = [voiceLike()];
const stereo = [voiceLike(), voiceLike().map((v, i) => v * 0.7 + 0.05 * Math.sin(i / 50))];
// efecte care au nevoie de ceva în plus decât parametrii impliciți
const SKIP = new Set([]); // nimic exclus în mod normal
const impulse = (() => { // un „clap” sintetic: zgomot scurt care se stinge repede
  const n = Math.round(0.15 * SR), y = whiteNoise(0.15, { amp: 1, seed: 11 });
  for (let i = 0; i < n; i++) y[i] *= Math.exp(-i / (0.02 * SR));
  return { sampleRate: SR, length: n, channels: [y] };
})();
for (const e of EFFECTS) {
  if (SKIP.has(e.id)) continue;
  test(`${e.id} (${e.group})`, async () => {
    const p = { ...defaultParams(e), span: { offset: 0, total: mono[0].length } };
    if (e.id === 'denoise') p.profile = await noiseProfile([whiteNoise(0.6, { amp: 0.01, seed: 5 })], SR);
    if (e.id === 'convolution') p.impulse = impulse;
    const chs = e.stereoOnly ? stereo : mono;
    let ticks = 0;
    const out = await e.process(chs.map((c) => c.slice()), SR, p, () => { ticks++; });
    const arr = Array.isArray(out) ? out : out && out.channels;
    ok(Array.isArray(arr) && arr.length >= 1, 'n-a întors canale');
    for (const c of arr) {
      ok(c instanceof Float32Array || Array.isArray(c), 'canal de tip neașteptat');
      ok(c.length > 0, 'canal gol');
      ok(finite(c), 'NaN/Infinity în rezultat');
      ok(peakOf(c) < 50, 'volum nerealist: ' + peakOf(c));
    }
  });
}

// ---------------------------------------------------------------- numere
const run = async (id, chs, over = {}) => {
  const e = EFFECT_BY_ID[id];
  const p = { ...defaultParams(e), ...over, span: { offset: 0, total: chs[0].length } };
  const out = await e.process(chs.map((c) => c.slice()), SR, p, () => {});
  return Array.isArray(out) ? out : out.channels;
};
const lvl = (x, f) => db(toneLevel(x, f));

group('efecte — numere');
test('amplify: 50% înjumătățește, 200% dublează', async () => {
  const x = sine(500, 0.2, { amp: 0.4 });
  near(peakOf((await run('amplify', [x], { percent: 50 }))[0]), 0.2, 1e-4);
  near(peakOf((await run('amplify', [x], { percent: 200 }))[0]), 0.8, 1e-4);
  eq(peakOf((await run('amplify', [x], { percent: 0 }))[0]), 0);
});
test('normalize: vârful ajunge la procentul cerut; stereo egal păstrează raportul', async () => {
  const L = sine(300, 0.2, { amp: 0.2 }), R = sine(300, 0.2, { amp: 0.1 });
  const [a, b] = await run('normalize', [L, R], { percent: 100, equal: true });
  near(peakOf(a), 1, 1e-4); near(peakOf(b) / peakOf(a), 0.5, 1e-3);
  const [c, d] = await run('normalize', [L, R], { percent: 90, equal: false });
  near(peakOf(c), 0.9, 1e-4); near(peakOf(d), 0.9, 1e-4);
});
test('dcOffset: scoate componenta continuă', async () => {
  const x = sine(300, 0.3, { amp: 0.3 }).map((v) => v + 0.2);
  const [y] = await run('dcOffset', [x]);
  let m = 0; for (const v of y) m += v; m /= y.length;
  ok(Math.abs(m) < 0.005, 'media rămasă: ' + m);
  near(peakOf(y), 0.3, 0.02);
});
test('filtru trece-sus: taie 100 Hz, lasă 5 kHz', async () => {
  const x = new Float32Array(SR / 2); const a = sine(100, 0.5, { amp: 0.3 }), b = sine(5000, 0.5, { amp: 0.3 });
  for (let i = 0; i < x.length; i++) x[i] = a[i] + b[i];
  const [y] = await run('filter', [x], { kind: 'highpass', freq: 1000, slope: 24 });
  const k = y.subarray(4000);
  ok(lvl(k, 100) < lvl(x.subarray(4000), 100) - 30, 'jos nu e tăiat destul');
  near(lvl(k, 5000), lvl(x.subarray(4000), 5000), 1, 'sus s-a schimbat');
});
test('filtru trece-jos: taie 5 kHz, lasă 100 Hz', async () => {
  const x = new Float32Array(SR / 2); const a = sine(100, 0.5, { amp: 0.3 }), b = sine(5000, 0.5, { amp: 0.3 });
  for (let i = 0; i < x.length; i++) x[i] = a[i] + b[i];
  const [y] = await run('filter', [x], { kind: 'lowpass', freq: 1000, slope: 24 });
  const k = y.subarray(4000);
  ok(lvl(k, 5000) < lvl(x.subarray(4000), 5000) - 30); near(lvl(k, 100), lvl(x.subarray(4000), 100), 1);
});
test('hum: scoate bâzâitul de 50 Hz, păstrează 1 kHz', async () => {
  const x = new Float32Array(SR); const a = sine(50, 1, { amp: 0.2 }), b = sine(1000, 1, { amp: 0.2 });
  for (let i = 0; i < x.length; i++) x[i] = a[i] + b[i];
  const [y] = await run('hum', [x], { freq: 50, harmonics: 3, q: 30 });
  const k = y.subarray(SR / 4);
  ok(lvl(k, 50) < lvl(x.subarray(SR / 4), 50) - 20, 'bâzâitul a rămas'); near(lvl(k, 1000), lvl(x.subarray(SR / 4), 1000), 1);
});
test('egalizor grafic: banda de 1 kHz ridicată cu 12 dB ridică un ton de 1 kHz', async () => {
  const x = sine(1000, 0.5, { amp: 0.1 });
  const gains = [0, 0, 0, 0, 0, 12, 0, 0, 0, 0];
  const [y] = await run('eq', [x], { gains, output: 0 });
  const d = lvl(y.subarray(8000), 1000) - lvl(x.subarray(8000), 1000);
  ok(d > 9 && d < 14, 'diferență ' + d.toFixed(1) + ' dB');
  const [z] = await run('eq', [x], { gains: new Array(10).fill(0), output: 0 });
  near(lvl(z.subarray(8000), 1000), lvl(x.subarray(8000), 1000), 0.2, 'plat = neschimbat');
});
test('compresor: sunetul tare scade, cel încet rămâne', async () => {
  const loud = sine(300, 0.5, { amp: 0.8 }), quiet = sine(300, 0.5, { amp: 0.01 });
  const [a] = await run('compressor', [loud], { threshold: -20, ratio: 8, attack: 1, release: 50, knee: 0, makeup: 0 });
  const [b] = await run('compressor', [quiet], { threshold: -20, ratio: 8, attack: 1, release: 50, knee: 0, makeup: 0 });
  ok(rms(a, 20000) < rms(loud, 20000) * 0.6, 'tare nu a scăzut: ' + rms(a, 20000) / rms(loud, 20000));
  near(rms(b, 20000) / rms(quiet, 20000), 1, 0.05, 'cel încet s-a schimbat');
});
test('limiter: vârfurile nu trec de plafon', async () => {
  const x = sine(200, 0.5, { amp: 0.95 });
  const [y] = await run('limiter', [x], { ceiling: -6, gain: 0, release: 50, lookahead: 5 });
  ok(peakOf(y) <= 0.505, 'vârf ' + peakOf(y));
  ok(peakOf(y) > 0.3, 'prea mult tăiat');
});
test('poartă (gate): zgomotul slab se reduce, vorbirea tare nu', async () => {
  const x = new Float32Array(SR); const loud = sine(300, 0.3, { amp: 0.5 }), hiss = whiteNoise(1, { amp: 0.003 });
  for (let i = 0; i < x.length; i++) x[i] = hiss[i] + (i < loud.length ? loud[i] : 0);
  const [y] = await run('gate', [x], { threshold: -40, reduction: 30, attack: 2, hold: 50, release: 50 });
  ok(rms(y, 30000, 43000) < rms(x, 30000, 43000) * 0.2, 'zgomotul nu s-a redus');
  near(rms(y, 3000, 10000) / rms(x, 3000, 10000), 1, 0.05, 'vorbirea s-a schimbat');
});
test('viteză: 200% înjumătățește lungimea; înălțimea 12 semitonuri dublează frecvența', async () => {
  const x = sine(440, 1, { amp: 0.4 });
  const [s] = await run('speed', [x], { speed: 200 });
  ok(Math.abs(s.length - x.length / 2) < 400, 'lungime ' + s.length);
  const [p] = await run('pitch', [x], { semitones: 12, cents: 0 });
  ok(Math.abs(p.length - x.length) < 3000, 'pitch schimbă lungimea: ' + p.length);
  const f = zcf(p.subarray(6000, p.length - 6000)); ok(Math.abs(f - 880) < 25, 'frecvență ' + f);
});
const zcf = (x) => { let c = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) c++; return c * SR / x.length; };
test('tempo: 200% scurtează la jumătate fără să schimbe înălțimea', async () => {
  const x = sine(440, 1, { amp: 0.4 });
  const [t] = await run('tempo', [x], { tempo: 200 });
  ok(Math.abs(t.length - x.length / 2) < 3000, 'lungime ' + t.length);
  const f = zcf(t.subarray(4000, t.length - 4000)); ok(Math.abs(f - 440) < 20, 'frecvență ' + f);
});
test('ecou: un impuls apare din nou după întârziere', async () => {
  const x = new Float32Array(SR); x[1000] = 1;
  const [y] = await run('echo', [x], { delay: 300, feedback: 0, mix: 50 });
  const at = 1000 + Math.round(0.3 * SR);
  ok(Math.abs(y[at]) > 0.1 || Math.abs(y[at + 1]) > 0.1 || Math.abs(y[at - 1]) > 0.1, 'nu e ecou la ' + at);
  ok(Math.abs(y[at + 5000]) < 0.01);
});
test('lărgime stereo 0% = mono; schimbarea canalelor din mixer', async () => {
  const L = sine(300, 0.2, { amp: 0.4 }), R = sine(500, 0.2, { amp: 0.4 });
  const [a, b] = await run('width', [L, R], { width: 0 });
  for (let i = 0; i < a.length; i += 97) near(a[i], b[i], 1e-5);
  const [c, d] = await run('chmix', [L, R], { ll: 0, lr: 100, rl: 100, rr: 0 });
  near(c[300], R[300], 1e-4); near(d[300], L[300], 1e-4);
});
test('vocea din centru: ce e identic în ambele canale dispare', async () => {
  const c = sine(400, 0.5, { amp: 0.3 });
  const [a, b] = await run('center', [c, c.slice()], { mode: 'remove', amount: 100, low: 100, high: 8000, sharpness: 4 });
  ok(rms(a, 8000) < rms(c, 8000) * 0.3 && rms(b, 8000) < rms(c, 8000) * 0.3, 'nu s-a redus: ' + rms(a, 8000) / rms(c, 8000));
});
test('repeat: de 3 ori = de trei ori mai lung', async () => {
  const x = sine(300, 0.2);
  const [y] = await run('repeat', [x], { times: 3, cross: 0 });
  ok(Math.abs(y.length - 3 * x.length) <= 4, 'lungime ' + y.length);
});
test('bitcrusher: 4 biți = cel mult 16 valori diferite', async () => {
  const x = sine(300, 0.2, { amp: 0.7 });
  const [y] = await run('bitcrusher', [x], { bits: 4, rate: SR, mix: 100 });
  const set = new Set(Array.from(y, (v) => v.toFixed(4)));
  ok(set.size <= 17, 'valori: ' + set.size);
});
test('declick: o pocnitură izolată dispare, sunetul rămâne', async () => {
  const x = sine(300, 0.5, { amp: 0.3 }); x[10000] += 0.8;
  const [y] = await run('declick', [x], { sensitivity: 5, maxLen: 2 });
  ok(Math.abs(y[10000]) < 0.45, 'pocnitura a rămas: ' + y[10000]);
  near(rms(y, 15000, 20000), rms(x, 15000, 20000), 0.01);
});
test('șterge liniștea: pauzele lungi se scurtează', async () => {
  const x = new Float32Array(3 * SR);
  const s = sine(300, 0.5, { amp: 0.4 }); x.set(s, 0); x.set(s, 2 * SR);
  const [y] = await run('deleteSilence', [x], { auto: false, threshold: -40, minPause: 0.5, keep: 0.2, minSound: 40, edges: true });
  ok(y.length < x.length - SR / 2, 'lungime ' + y.length + ' din ' + x.length);
});
test('sonoritate: ținta de −16 LUFS e atinsă', async () => {
  const x = new Float32Array(8 * SR);
  const v = sine(220, 8, { amp: 0.05 }); const w = sine(1500, 8, { amp: 0.03 }); for (let i = 0; i < x.length; i++) x[i] = v[i] + w[i];
  const [y] = await run('loudness', [x], { target: -16, truePeak: -1, limit: true });
  const l = await integratedLoudness([y], SR);
  const val = typeof l === 'number' ? l : l.lufs ?? l.integrated;
  ok(Math.abs(val - -16) < 1.2, 'LUFS ' + val);
});
