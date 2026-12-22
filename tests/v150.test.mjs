// 1.50: viteza — conversia în PCM, scrierile strânse, forma de undă după editări, citirea rapidă a WAV-ului,
// înlocuirea fără copie, poziția după efecte venite din firul de fundal.
import { group, test, eq, ok } from './h.mjs';
import { toPcm, Quantizer } from '../src/audio/quantize.js';
import { bufferedSink } from '../src/audio/sink.js';
import { makeYield } from '../src/audio/util.js';
import { PeakCache } from '../src/audio/peaks.js';
import { wavInfo, wavSamples } from '../src/audio/wav.js';
import * as ops from '../src/audio/editops.js';
import { mapPosOf } from '../src/audio/fx/index.js';

const noise = (n, seed) => {
  const a = new Float32Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    a[i] = (s / 4294967296 - 0.5) * 2.4;
  }
  // valori grele: capetele, NaN, jumătăți exacte de pas, zero negativ, eșantioane deja „pe pas”
  a[0] = 1;
  a[1] = -1;
  a[2] = NaN;
  a[3] = 0.5 / 32768;
  a[4] = -0.5 / 32768;
  a[5] = 1.5 / 32768;
  a[6] = -1.5 / 32768;
  a[7] = 0.5 / 8388608;
  a[8] = -2.5 / 8388608;
  a[9] = -0;
  for (let i = 20; i < 400; i++) a[i] = Math.round(a[i] * 1000) / 32768;
  return a;
};

/** Drumul vechi (până la 1.49): octet cu octet, cu Quantizer.q. */
function oldPcm(chs, n, bits, gain, q, big) {
  const nch = chs.length;
  const out = new Uint8Array(n * nch * (bits / 8));
  const v = new DataView(out.buffer);
  let o = 0;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < nch; c++) {
      const s = chs[c][i] * gain;
      if (bits === 32) {
        v.setFloat32(o, s, !big);
        o += 4;
      } else if (bits === 16) {
        v.setInt16(o, q.q(s), !big);
        o += 2;
      } else {
        let x = q.q(s);
        if (x < 0) x += 0x1000000;
        if (big) {
          out[o] = (x >> 16) & 0xff;
          out[o + 1] = (x >> 8) & 0xff;
          out[o + 2] = x & 0xff;
        } else {
          out[o] = x & 0xff;
          out[o + 1] = (x >> 8) & 0xff;
          out[o + 2] = (x >> 16) & 0xff;
        }
        o += 3;
      }
    }
  return out;
}

group('viteza (1.50)');

test('toPcm: același rezultat la octet ca drumul vechi (16/24/32 biți, cu și fără dither, mono/stereo, câștig, AIFF, lungimi impare, bucăți la rând)', () => {
  let cases = 0;
  for (const n of [30000, 30003]) {
    const ch = [noise(n, 1), noise(n, 7)];
    for (const bits of [16, 24, 32])
      for (const gain of [1, 0.7, 1.3])
        for (const chs of [[ch[0]], ch])
          for (const dither of [false, true])
            for (const big of [false, true]) {
              if (bits === 32 && dither) continue;
              const qa = new Quantizer(bits, dither);
              const qb = new Quantizer(bits, dither);
              for (let rep = 0; rep < 2; rep++) {
                const a = oldPcm(chs, n, bits, gain, qa, big);
                const b = toPcm(chs, n, bits, { gain, quant: bits < 32 ? qb : null, big });
                let d = -1;
                for (let i = 0; i < a.length; i++)
                  if (a[i] !== b[i]) {
                    d = i;
                    break;
                  }
                eq(d, -1, `${bits} biți, câștig ${gain}, ${chs.length} canale, dither ${dither}, ${big ? 'AIFF' : 'WAV'}, n=${n}, bucata ${rep}: primul octet diferit`);
              }
              cases++;
            }
  }
  ok(cases >= 60, 'cazuri: ' + cases);
});

test('Quantizer.ints (FLAC): la fel ca q() eșantion cu eșantion, și cu dither', () => {
  const ch = [noise(20001, 3), noise(20001, 5)];
  for (const bits of [16, 24])
    for (const dither of [false, true]) {
      const qa = new Quantizer(bits, dither);
      const qb = new Quantizer(bits, dither);
      const A = ch.map((c) => Int32Array.from(c, (v) => qa.q(v * 0.9)));
      const B = qb.ints(ch, 20001, 0, 0.9);
      for (let c = 0; c < 2; c++) for (let i = 0; i < 20001; i++) if (A[c][i] !== B[c][i]) throw new Error(`${bits} ${dither} canal ${c} eșantion ${i}: ${A[c][i]} ≠ ${B[c][i]}`);
    }
});

test('bufferedSink: strânge scrierile mici, păstrează ordinea, scrie tot înainte de patch și de close', async () => {
  const log = [];
  const sink = {
    write: async (u8) => {
      await new Promise((r) => setTimeout(r, 1));
      log.push(['w', Array.from(u8)]);
    },
    patch: async (o, b) => log.push(['p', o, Array.from(b)]),
    close: async () => log.push(['c']),
    abort: async () => log.push(['a']),
  };
  const b = bufferedSink(sink, 8);
  for (let i = 0; i < 20; i++) await b.write(new Uint8Array([i, i]));
  await b.patch(0, new Uint8Array([99]));
  await b.write(new Uint8Array([50]));
  await b.close();
  const writes = log.filter((x) => x[0] === 'w');
  ok(writes.length < 20, 'mai puține scrieri: ' + writes.length);
  const all = writes.flatMap((x) => x[1]);
  eq(all.slice(0, 40).join(','), Array.from({ length: 40 }, (_, k) => Math.floor(k / 2)).join(','), 'ordinea');
  const ip = log.findIndex((x) => x[0] === 'p');
  eq(log.slice(0, ip).flatMap((x) => (x[0] === 'w' ? x[1] : [])).length, 40, 'tot ce era înainte de patch a fost scris înainte de el');
  eq(log[log.length - 1][0], 'c', 'close la sfârșit');
  eq(log[log.length - 2][1].join(','), '50', 'ultima bucată, înainte de close');
  eq(bufferedSink(b), b, 'nu se împachetează de două ori');
});

test('makeYield: nu așteaptă deloc cât n-a trecut timpul unei bucăți', async () => {
  const y = makeYield(50);
  const t = performance.now();
  for (let i = 0; i < 10000; i++) await y();
  ok(performance.now() - t < 200, 'zece mii de chemări fără așteptare');
  y.close();
});

const peaksOf = (buf) => new PeakCache(buf, 0);
const sameLevels = (A, B, exact) => {
  for (let l = 0; l < A.levels.length; l++) {
    const a = A.levels[l];
    const b = B.levels[l];
    eq(a.min.length, b.min.length, 'nivelul ' + l + ': lungimea');
    for (let k = 0; k < a.min.length; k++) {
      if (exact) {
        if (a.min[k] !== b.min[k] || a.max[k] !== b.max[k] || Math.abs(a.sq[k] - b.sq[k]) > 1e-6 * (1 + b.sq[k])) throw new Error(`nivelul ${l}, blocul ${k}: diferit`);
      } else if (a.min[k] > b.min[k] || a.max[k] < b.max[k]) throw new Error(`nivelul ${l}, blocul ${k}: mai îngust decât adevărul`);
    }
  }
};

test('forma de undă după o editare: din cea veche, cel mult puțin mai lată, iar după `refine` exactă (ștergere, inserare, mutare cu blocuri întregi, tăiere la capete, efect pe o bucată)', async () => {
  const n = 600000;
  const ch = noise(n, 11).map((v, i) => v * Math.abs(Math.sin(i / 7000)));
  const old = { sampleRate: 44100, length: n, channels: [ch] };
  const op = peaksOf(old);
  const edits = [
    ['ștergere', 100000, 144100, 0],
    ['inserare', 300001, 300001, 5003],
    ['mutare cu blocuri întregi', 200000, 200000 + 256 * 40, 0],
    ['efect pe o bucată', 50000, 90000, 40000],
    ['la început', 0, 1, 0],
  ];
  for (const [name, a, b, len] of edits) {
    const piece = Float32Array.from({ length: len }, (_, i) => Math.sin(i / 3) * 0.95);
    const out = new Float32Array(n - (b - a) + len);
    out.set(ch.subarray(0, a));
    out.set(piece, a);
    out.set(ch.subarray(b), a + len);
    const nb = { sampleRate: 44100, length: out.length, channels: [out] };
    const inc = new PeakCache(nb, 0, { from: { cache: op, edit: { a, b, len } } });
    const ex = peaksOf(nb);
    sameLevels(inc, ex, false);
    if ((len - (b - a)) % 256 === 0) ok(!inc.approx, name + ': fără aproximare');
    await inc.refine(async () => {});
    ok(!inc.approx, name + ': refăcută');
    sameLevels(inc, ex, true);
  }
  // tăierea la capete (Trim): [ta, tb) rămâne, scrisă ca ștergerea lui [0, ta)
  const ta = 12345;
  const tb = 500000;
  const tr = { sampleRate: 44100, length: tb - ta, channels: [ch.slice(ta, tb)] };
  const inc = new PeakCache(tr, 0, { from: { cache: op, edit: { a: 0, b: ta, len: 0 } } });
  sameLevels(inc, peaksOf(tr), false);
  await inc.refine(async () => {});
  sameLevels(inc, peaksOf(tr), true);
  // `refine` se oprește când i se spune și nu lasă valori pe jumătate
  const half = new PeakCache({ sampleRate: 44100, length: n - 7, channels: [ch.slice(7)] }, 0, { from: { cache: op, edit: { a: 0, b: 7, len: 0 } } });
  const before = half.levels;
  eq(await half.refine(async () => {}, () => true), false);
  eq(half.levels, before, 'oprită: rămâne aproximarea de dinainte');
  // din nivelul de bază gata făcut (firul de fundal)
  const fb = PeakCache.fromBase(old, 0, op.levels[0]);
  sameLevels(fb, op, true);
});

const wavBytes = (bits, ch, frames, { code = 1, rate = 44100, extra = 0 } = {}) => {
  const bps = bits / 8;
  const data = new Uint8Array(frames * ch * bps);
  const dv = new DataView(data.buffer);
  let s = 9;
  for (let i = 0; i < frames * ch; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const v = (s / 4294967296 - 0.5) * 2;
    if (bits === 16) dv.setInt16(i * 2, i === 0 ? -32768 : i === 1 ? 32767 : Math.round(v * 32767), true);
    else if (bits === 24) {
      const x = i === 0 ? -8388608 : i === 1 ? 8388607 : Math.round(v * 8388607);
      const y = x < 0 ? x + 0x1000000 : x;
      data[i * 3] = y & 255;
      data[i * 3 + 1] = (y >> 8) & 255;
      data[i * 3 + 2] = (y >> 16) & 255;
    } else if (bits === 32) dv.setFloat32(i * 4, v, true);
    else data[i] = Math.round(v * 127 + 128);
  }
  const head = new Uint8Array(44 + extra);
  const hv = new DataView(head.buffer);
  const w = (o, t) => [...t].forEach((c, k) => (head[o + k] = c.charCodeAt(0)));
  w(0, 'RIFF');
  hv.setUint32(4, 36 + extra + data.length, true);
  w(8, 'WAVE');
  let o = 12;
  if (extra) {
    w(12, 'LIST');
    hv.setUint32(16, extra - 8, true);
    o = 12 + extra;
  }
  w(o, 'fmt ');
  hv.setUint32(o + 4, 16, true);
  hv.setUint16(o + 8, code, true);
  hv.setUint16(o + 10, ch, true);
  hv.setUint32(o + 12, rate, true);
  hv.setUint32(o + 16, rate * ch * bps, true);
  hv.setUint16(o + 20, ch * bps, true);
  hv.setUint16(o + 22, bits, true);
  w(o + 24, 'data');
  hv.setUint32(o + 28, data.length, true);
  const all = new Uint8Array(head.length + data.length);
  all.set(head);
  all.set(data, head.length);
  return { all, data };
};

test('WAV-ul citit rapid: valorile decodorului din Chromium (16 biți: negativele / 32768, pozitivele × fround(1/32767); 24: / 8388608; 32: la fel), și null pentru ce nu știe', async () => {
  for (const [bits, ch, code, extra] of [[16, 2, 1, 0], [16, 1, 1, 14], [24, 2, 1, 0], [24, 1, 1, 0], [32, 2, 3, 0]]) {
    const { all, data } = wavBytes(bits, ch, 3001, { code, extra });
    const wi = wavInfo(all);
    ok(wi, `${bits}/${ch}: recunoscut`);
    eq(wi.frames, 3001);
    eq(wi.channels, ch);
    const chans = Array.from({ length: ch }, () => new Float32Array(3001));
    await wavSamples(all, wi, chans);
    const dv = new DataView(data.buffer);
    for (let i = 0; i < 3001; i++)
      for (let c = 0; c < ch; c++) {
        const k = i * ch + c;
        let want;
        if (bits === 16) {
          const x = dv.getInt16(k * 2, true);
          want = Math.fround(x < 0 ? x / 32768 : x * Math.fround(1 / 32767));
        } else if (bits === 24) want = Math.fround(((data[k * 3] | (data[k * 3 + 1] << 8) | (data[k * 3 + 2] << 16)) << 8 >> 8) / 8388608);
        else want = dv.getFloat32(k * 4, true);
        if (chans[c][i] !== want) throw new Error(`${bits}/${ch}: cadrul ${i}, canalul ${c}: ${chans[c][i]} ≠ ${want}`);
      }
    if (bits === 16) {
      eq(chans[1 % ch][Math.floor(1 / ch)], Math.fround(32767 * Math.fround(1 / 32767)), 'maximul');
      eq(chans[0][0], -1, 'minimul');
    }
  }
  eq(wavInfo(wavBytes(8, 1, 100).all), null, '8 biți: decodorul browserului');
  eq(wavInfo(wavBytes(16, 3, 100).all), null, '3 canale: decodorul browserului');
  eq(wavInfo(wavBytes(16, 2, 100, { code: 2 }).all), null, 'comprimat: decodorul browserului');
  eq(wavInfo(new Uint8Array(10)), null);
  // înregistrare neterminată: lungimea datelor 0 → cât e în fișier
  const unf = wavBytes(16, 2, 500).all;
  new DataView(unf.buffer).setUint32(40, 0, true);
  eq(wavInfo(unf).frames, 500);
});

test('replace pe tot fișierul folosește bucata nouă fără copie; pe o parte, copiază ca înainte', () => {
  const buf = ops.makeBuffer(100, [new Float32Array(1000).fill(0.5), new Float32Array(1000).fill(0.25)]);
  const all = ops.makeBuffer(100, [new Float32Array(1000).fill(1), new Float32Array(1000).fill(2)]);
  const r = ops.replace(buf, 0, 1000, all);
  eq(r.channels[0], all.channels[0], 'același tablou');
  const view = ops.makeBuffer(100, [all.channels[0].subarray(0, 1000), all.channels[1]]);
  ok(ops.replace(buf, 0, 1000, { ...view, channels: [new Float32Array(2000).subarray(0, 1000), all.channels[1]] }).channels[0] !== all.channels[0], 'o bucată dintr-un tablou mai mare se copiază');
  const part = ops.replace(buf, 100, 200, ops.makeBuffer(100, [new Float32Array(50).fill(9), new Float32Array(50).fill(8)]));
  eq(part.length, 950);
  eq(part.channels[0][100], 9);
  eq(part.channels[0][150], 0.5);
  eq(buf.channels[0][100], 0.5, 'originalul neatins');
});

test('liniștea, volumul și inversarea (fără funcție pe eșantion) dau aceleași valori ca înainte', () => {
  const ch = noise(5000, 2).map((v) => (Number.isNaN(v) ? 0 : v));
  const buf = ops.makeBuffer(100, [ch, ch.map((v) => v / 2)]);
  const g = ops.gain(buf, 1000, 3000, 0.37);
  const s = ops.silence(buf, 10, 20);
  const iv = ops.invert(buf, 4000, 5000);
  for (let c = 0; c < 2; c++)
    for (let i = 0; i < 5000; i++) {
      const v = buf.channels[c][i];
      eq(g.channels[c][i], i >= 1000 && i < 3000 ? Math.fround(v * 0.37) : v, 'volum ' + i);
      eq(s.channels[c][i], i >= 10 && i < 20 ? 0 : v, 'liniște ' + i);
      eq(iv.channels[c][i], i >= 4000 ? -v : v, 'invers ' + i);
    }
  eq(buf.channels[0][1500], ch[1500], 'originalul neatins');
});

test('poziția după „Șterge liniștea” și pentru rezultatele din firul de fundal (fără funcții, doar `cuts`)', () => {
  const cuts = [{ a: 100, b: 200 }];
  const viaCuts = mapPosOf({ cuts });
  ok(viaCuts, 'din cuts');
  eq(viaCuts(50), 50);
  eq(viaCuts(250), 150);
  const fn = (q) => q + 1;
  eq(mapPosOf({ mapPos: fn, cuts }), fn, 'mapPos are întâietate');
  eq(mapPosOf({}), null);
  eq(mapPosOf(null), null);
});

import { liveWindow } from '../src/ui/livewave.js';

group('înregistrarea, ca în Cool Edit Pro (1.51)');

test('liveWindow: lățime fixă (nu se strânge), capătul stă la 85 %, începutul pe pixeli întregi și crește odată cu capătul', () => {
  const sr = 44100;
  const W = 1000;
  const a = liveWindow(5 * sr, sr, W, 20);
  eq(a.start, 0, 'la început, de la 0');
  eq(a.win, 20 * sr);
  let last = 0;
  for (const secs of [17.5, 18, 30, 60.37, 600]) {
    const r = liveWindow(secs * sr, sr, W, 20);
    eq(r.win, 20 * sr, 'aceeași lățime la ' + secs + ' s');
    ok(Math.abs(r.start / r.fpp - Math.round(r.start / r.fpp)) < 1e-9, 'pe pixeli întregi');
    const x = (secs * sr - r.start) / r.fpp;
    if (secs > 17.1) ok(x > W * 0.84 && x <= W * 0.851 + 1, 'capătul pe la 85 %: ' + x);
    ok(r.start >= last, 'începutul doar crește');
    last = r.start;
  }
  eq(liveWindow(100 * sr, sr, W, 5).win, 5 * sr, 'altă lățime aleasă');
});
