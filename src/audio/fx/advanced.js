// Efectele din Cool Edit Pro care mai lipseau (1.23), făcute de la zero:
//  - Procesare dinamică (Dynamics Processing): desenezi cât iese pentru fiecare nivel care intră (dB → dB);
//  - Întârziere dinamică (Dynamic Delay): întârzierea ecoului urmează o curbă desenată în timp;
//  - Defazare desenată (Graphic Phase Shifter): desenezi cu câte grade se rotește faza fiecărei frecvențe;
//  - Stretch cu glisare: tempo-ul, tonul sau viteza trec lin de la o valoare (la început) la alta (la sfârșit).
// Funcții pure pe canale Float32Array (testate în v123).

import { fft } from './denoise.js';
import { sortPoints, curveAt, curveEval, varResample } from './drawn.js';
import { timeStretch } from './timepitch.js';
import { dbToGain, subTick } from './common.js';

const coef = (ms, sr) => (ms <= 0 ? 0 : Math.exp(-1 / ((ms / 1000) * sr)));
const spanOf = (p, n) => ({ off: p.span && p.span.offset ? p.span.offset : 0, total: Math.max(1, p.span && p.span.total ? p.span.total : n) });

// ---------------------------------------------------------------- Procesare dinamică
export const DYN_MIN = -80;
export const DYN_IDENTITY = [
  { x: DYN_MIN, y: DYN_MIN },
  { x: 0, y: 0 },
];

/**
 * Funcția nivel care intră (dB) → câștig (dB), din curba desenată (−80…0 dB). Sub −80 dB câștigul rămâne cel de la
 * −80; peste 0 dB (sunet peste limită) curba continuă cu panta ultimei bucăți (un limitator rămâne limitator).
 */
export function dynGainFn(curve) {
  const pts = sortPoints(curve && curve.length ? curve : DYN_IDENTITY);
  const STEP = 0.1;
  const N = Math.round(-DYN_MIN / STEP);
  const table = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) {
    const lv = DYN_MIN + i * STEP;
    table[i] = curveAt(pts, lv) - lv;
  }
  const a = pts.length > 1 ? pts[pts.length - 2] : { x: DYN_MIN, y: DYN_MIN };
  const b = pts[pts.length - 1];
  const slope = b.x - a.x > 0 ? (b.y - a.y) / (b.x - a.x) : 1;
  const y0 = curveAt(pts, 0);
  return (lv) => {
    if (!(lv > DYN_MIN)) return table[0];
    if (lv >= 0) return y0 + slope * lv - lv;
    const f = (lv - DYN_MIN) / STEP;
    const i = f | 0;
    return table[i] + (table[Math.min(N, i + 1)] - table[i]) * (f - i);
  };
}

/**
 * Procesarea dinamică: nivelul (RMS sau vârf, cu atac / revenire) trece prin curbă; `lookahead` (ms) = câștigul se
 * aplică puțin mai devreme, ca vârfurile bruște să fie prinse de la început. `link` = același câștig pe toate
 * canalele (imaginea stereo rămâne pe loc).
 */
export async function dynamicsProcessing(chs, sr, { curve = DYN_IDENTITY, attack = 5, release = 100, detect = 'rms', lookahead = 0, output = 0, link = true } = {}, tick = async () => {}) {
  const n = chs[0].length;
  const gainOf = dynGainFn(curve);
  const aC = coef(attack, sr);
  const rC = coef(release, sr);
  const L = Math.max(0, Math.round((lookahead / 1000) * sr));
  const og = dbToGain(output);
  const rms = detect !== 'peak';
  const groups = link || chs.length === 1 ? [chs.map((_, c) => c)] : chs.map((_, c) => [c]);
  const out = chs.map(() => new Float32Array(n));
  const g = new Float32Array(n);
  let done = 0;
  // RMS: media pătratelor pe ~20 ms (cât pentru o perioadă de bas), apoi atacul / revenirea pe nivelul obținut.
  // Vârf cu „privește înainte”: nivelul = cel mai mare vârf din următoarele L eșantioane (un limitator nu scapă nimic).
  const mC = coef(20, sr);
  const peakAhead = !rms && L > 0;
  const absAt = new Float32Array(peakAhead ? n : 0);
  const dq = new Int32Array(peakAhead ? n : 0);
  for (const grp of groups) {
    // detectorul pornește de la nivelul primelor 20 ms (altfel începutul ar trece neprocesat cât se „umple” media)
    const k0 = Math.min(n, Math.max(1, Math.round(0.02 * sr)));
    let ms = 0;
    let pk0 = 0;
    for (let i = 0; i < k0; i++)
      for (const c of grp) {
        const x = chs[c][i];
        ms += (x * x) / (k0 * grp.length);
        pk0 = Math.max(pk0, Math.abs(x));
      }
    let env = rms ? Math.sqrt(ms) : pk0;
    let cur = 1;
    if (peakAhead)
      for (let i = 0; i < n; i++) {
        let v = 0;
        for (const c of grp) v = Math.max(v, Math.abs(chs[c][i]));
        absAt[i] = v;
      }
    let qh = 0;
    let qt = 0;
    let filled = 0; // până unde a intrat fereastra
    for (let i = 0; i < n; i++) {
      let v = 0;
      if (peakAhead) {
        // fereastra [i, i + L]: coada de maxime (indici cu vârfuri descrescătoare)
        const end = Math.min(n - 1, i + L);
        for (; filled <= end; filled++) {
          while (qt > qh && absAt[dq[qt - 1]] <= absAt[filled]) qt--;
          dq[qt++] = filled;
        }
        while (dq[qh] < i) qh++;
        v = absAt[dq[qh]];
      } else {
        for (const c of grp) {
          const x = chs[c][i];
          const a = rms ? x * x : Math.abs(x);
          if (a > v) v = a;
        }
        if (rms) {
          ms = mC * ms + (1 - mC) * v;
          v = Math.sqrt(ms);
        }
      }
      env = v > env ? aC * env + (1 - aC) * v : rC * env + (1 - rC) * v;
      // câștigul se recalculează la fiecare 4 eșantioane (la vârf cu privire înainte, la fiecare)
      if (peakAhead || (i & 3) === 0) cur = Math.pow(10, gainOf(20 * Math.log10(env + 1e-12)) / 20);
      g[i] = cur;
      if ((i & 0x3ffff) === 0) await tick((done + i / n / 2) / groups.length);
    }
    // la RMS, câștigul se aplică cu L eșantioane mai devreme; la vârf, fereastra a făcut deja asta
    const sh = peakAhead ? 0 : L;
    for (const c of grp) {
      const x = chs[c];
      const y = out[c];
      for (let i = 0; i < n; i++) y[i] = x[i] * g[i + sh < n ? i + sh : n - 1] * og;
    }
    done++;
  }
  return out;
}

// ---------------------------------------------------------------- Întârziere dinamică
/**
 * Un ecou a cărui întârziere urmează curba desenată (ms, de la începutul la sfârșitul bucății). Când întârzierea se
 * schimbă, ecoul urcă sau coboară puțin pe ton, ca o bandă (așa face și Cool Edit Pro). `feedback` = cât din ecou se
 * repetă (%), `wet` = volumul ecoului (%), `dryOff` = doar ecoul (fără sunetul original: vibrato, „bandă”).
 */
export async function dynamicDelay(chs, sr, p = {}, tick = async () => {}) {
  const { curve = [{ x: 0, y: 250 }, { x: 1, y: 250 }], feedback = 30, wet = 50, dryOff = false, smooth = false } = p;
  const n = chs[0].length;
  const { off, total } = spanOf(p, n);
  const den = total > 1 ? total - 1 : 1;
  const fb = Math.max(0, Math.min(95, feedback)) / 100;
  const wg = Math.max(0, Math.min(100, wet)) / 100;
  const dg = dryOff ? 0 : 1;
  const out = [];
  for (let c = 0; c < chs.length; c++) {
    const at = curveEval(curve, smooth);
    const x = chs[c];
    const w = new Float32Array(n); // linia de întârziere: sunetul + ce se repetă
    const y = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const d = Math.max(1, (Math.max(0, at((off + i) / den)) / 1000) * sr);
      const pos = i - d;
      let dl = 0;
      if (pos >= 0) {
        const ip = Math.floor(pos);
        const fr = pos - ip;
        dl = w[ip] + (ip + 1 < i ? (w[ip + 1] - w[ip]) * fr : 0);
      }
      w[i] = x[i] + fb * dl;
      y[i] = x[i] * dg + dl * wg;
      if ((i & 0x3ffff) === 0) await tick((c + i / n) / chs.length);
    }
    out.push(y);
  }
  return out;
}

// ---------------------------------------------------------------- Defazare desenată
/**
 * Rotește faza fiecărei frecvențe cu unghiul din curbă (grade, −180…180; între puncte pe scara logaritmică), pe
 * ambele canale sau doar pe unul. Fereastră sinus, 50% suprapunere: cu 0° peste tot sunetul iese exact la fel.
 * Volumul frecvențelor nu se schimbă.
 */
export async function phaseShift(chs, sr, { curve = [{ x: 20, y: 0 }, { x: 20000, y: 0 }], channel = 'both', size = 4096 } = {}, tick = async () => {}) {
  const pts = sortPoints(curve);
  const N = [1024, 2048, 4096, 8192, 16384].includes(Number(size)) ? Number(size) : 4096;
  const hop = N >> 1;
  const half = N >> 1;
  const cs = new Float64Array(half + 1);
  const sn = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) {
    const hz = Math.max(1, (k * sr) / N);
    const ph = (curveAt(pts, hz, true) * Math.PI) / 180;
    cs[k] = Math.cos(ph);
    sn[k] = Math.sin(ph);
  }
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = Math.sin((Math.PI * (i + 0.5)) / N);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const n = chs[0].length;
  const which = chs.length < 2 || channel === 'both' ? chs.map((_, c) => c) : [channel === 'right' ? 1 : 0];
  const out = chs.map((c) => c.slice());
  let done = 0;
  for (const c of which) {
    const x = chs[c];
    const y = new Float64Array(n + 2 * N);
    for (let start = -hop; start < n; start += hop) {
      for (let i = 0; i < N; i++) {
        const j = start + i;
        re[i] = j >= 0 && j < n ? x[j] * win[i] : 0;
        im[i] = 0;
      }
      fft(re, im);
      // frecvențele pozitive × e^(iφ), cele negative × e^(−iφ) (ca semnalul să rămână real); 0 Hz și Nyquist rămân
      for (let k = 1; k < half; k++) {
        const a = re[k];
        const b = im[k];
        re[k] = a * cs[k] - b * sn[k];
        im[k] = a * sn[k] + b * cs[k];
        const a2 = re[N - k];
        const b2 = im[N - k];
        re[N - k] = a2 * cs[k] + b2 * sn[k];
        im[N - k] = -a2 * sn[k] + b2 * cs[k];
      }
      fft(re, im, true);
      for (let i = 0; i < N; i++) y[start + i + N] += re[i] * win[i];
      if (((start / hop) & 63) === 0) await tick((done + Math.max(0, start) / n) / which.length);
    }
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) o[i] = y[i + N];
    out[c] = o;
    done++;
  }
  return out;
}

// ---------------------------------------------------------------- Stretch cu glisare
export const STRETCH_MODES = ['tempo', 'pitch', 'speed'];

/** Raportul la poziția u (0…1 din bucată): trece lin (pe scară logaritmică) de la `from`% la `to`%. */
export const glideAt = (from, to, u) => {
  const a = Math.max(1, from) / 100;
  const b = Math.max(1, to) / 100;
  return a * Math.pow(b / a, Math.min(1, Math.max(0, u)));
};

/**
 * `mode`: 'tempo' = mai repede / mai rar fără să se schimbe tonul (durata se schimbă), 'pitch' = tonul, fără să se
 * schimbe durata, 'speed' = ca la casetofon (și tonul, și durata). `from` / `to` în procente (100 = neschimbat;
 * 200 = de două ori mai repede / o octavă mai sus). Cu from = to, stretch constant.
 */
export async function stretchGlide(chs, sr, p = {}, tick = async () => {}) {
  const { mode = 'tempo', from = 100, to = 100 } = p;
  const n = chs[0].length;
  if (!n) return chs.map((c) => c.slice());
  const { off, total } = spanOf(p, n);
  const u = (pos) => (off + pos) / total;
  const r = (x) => glideAt(from, to, x);
  const constant = Math.abs(from - to) < 1e-9;
  if (mode === 'speed') return varResample(chs, (pos) => r(u(pos)), tick);
  if (mode === 'tempo') return timeStretch(chs, sr, constant ? 1 / r(0) : (x) => 1 / r(u(x * n)), tick);
  // tonul: întâi întins în timp cu raportul (durata × r), apoi citit de r ori mai repede → durata de la început
  const st = await timeStretch(chs, sr, constant ? r(0) : (x) => r(u(x * n)), subTick(tick, 0, 0.6));
  if (constant && Math.abs(r(0) - 1) < 1e-9) return st;
  const P = st.frameStarts; // unde în sunetul inițial începe fiecare cadru (doar la stretch variabil)
  const hop = st.hop;
  const origAt = (s) => {
    if (!P) return s / r(0);
    const k = s / hop;
    const i = Math.min(P.length - 2, Math.max(0, Math.floor(k)));
    return P[i] + (P[i + 1] - P[i]) * (k - i);
  };
  const res = await varResample(st, (s) => r(u(Math.min(n, origAt(s)))), subTick(tick, 0.6, 1));
  return res.map((c) => {
    if (c.length === n) return c;
    const o = new Float32Array(n);
    o.set(c.subarray(0, Math.min(n, c.length)));
    return o;
  });
}
