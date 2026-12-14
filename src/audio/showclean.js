// Curățarea emisiunii (1.34): ce se poate tăia dintr-o înregistrare vorbită, găsit din cuvintele recunoscute
// (whisper.cpp, cu timpii lor) și din sunet. Funcții pure (testate în v134); fereastra e în ui/showpanel.js.
//
// Ce caută:
//  - pauza   = liniște mai lungă de `minPause` (implicit 3 s): se scurtează la `keepPause` (0,8 s), nu se scoate de tot;
//  - ezit    = ezitările: „ăăă”, „îîî”, „hm” (scrise de recunoaștere) sau un sunet vocal lung, pe același ton, fără cuvinte;
//  - rep     = repetările și bâlbele: „că că”, „în care în care”, „pri- primarul”;
//  - tuse    = tusea, strănutul, dresul glasului (zgomot scurt și puternic, fără cuvinte);
//  - buf     = bufnitura (ceva a căzut): sunet care sare brusc mult peste vorbire; peste cuvinte se coboară, nu se taie;
//  - alt     = alt sunet fără cuvinte (foi, scaun, clic de mouse) — nebifat de la început.
// Timpii sunt în secunde; analiza sunetului se face pe varianta de 16 kHz, mono (aceeași pe care o aude recunoașterea).

import { fft } from './fx/denoise.js';
import { levels, findPauses } from './silence.js';
import { findEnds } from './ends.js';

export const CATS = ['pauza', 'scurt', 'ezit', 'rep', 'tuse', 'buf', 'alt'];
/** Pauzele scurte (1.43): de la atât în sus (s), până la pragul pauzelor lungi. */
export const SHORT_MIN = 0.25;

/**
 * Cât rămâne dintr-o pauză scurtă de `d` secunde (1.43), după curba învățată din perechi (`curve` = tranșe {lo, hi, n,
 * rate, keep}, din learn.js) sau, fără ea, după regula de început (de la 0,8 s rămân 0,4 s). null = pauza rămâne cum e
 * (omul n-o scurtează de obicei sau n-ar avea ce tăia). `minKeep` = cât rămâne cel puțin (setarea din „Curățare”).
 */
export function shortKeep(d, curve = null, minKeep = 0) {
  let keep;
  const bins = (curve || []).filter((b) => b.n >= 3);
  if (!bins.length) keep = d >= 0.8 ? 0.4 : null;
  else {
    const mid = (b) => (b.lo + Math.min(b.hi, 4)) / 2;
    const b = bins.find((q) => d >= q.lo && d < q.hi) || bins.reduce((p, q) => (Math.abs(mid(q) - d) < Math.abs(mid(p) - d) ? q : p));
    keep = b.rate >= 0.5 ? b.keep : null;
  }
  if (keep == null) return null;
  keep = Math.max(keep, minKeep || 0);
  return d - keep >= 0.08 ? keep : null;
}
export const ASR_RATE = 16000;

// „ă”, „ăă”, „îîî”, „ââ”, „ăm”, „îm”, „hm”, „mm”, „aaa”, „eee” (dar nu „a”, „e”, „î” singure: sunt cuvinte)
const FILLER = /^(?:[ăâî]+m*|[ăâî]*[ăâî]m+|h+m+|m{2,}h*|a{3,}|e{3,}|ă+h+|e+h+m*|u+h+m*|u+m+|h+m+m+)$/u;
// repetări care pot fi spuse intenționat („da, da”, „încet, încet”): rămân nebifate
const MAYBE_ON_PURPOSE = new Set(['da', 'nu', 'foarte', 'încet', 'mai', 'bine', 'gata', 'hai', 'așa', 'ia', 'vai', 'ei']);

/** Cuvântul fără punctuație, cu litere mici („Că,” → „că”); liniuța de la sfârșit rămâne („pri-”). */
export function normWord(w) {
  const s = String(w || '').toLowerCase().normalize('NFC');
  const t = s.replace(/[^\p{L}\p{N}-]+/gu, '').replace(/^-+/, '');
  return t.replace(/ş/g, 'ș').replace(/ţ/g, 'ț');
}

export const isFiller = (w) => {
  const n = normWord(w).replace(/-+$/, '');
  return !!n && FILLER.test(n);
};

/** Bucățile de vorbire: [{a, b}] din cuvinte, cu o mică margine, unite când se ating. */
export function wordSpans(words, pad = 0.08) {
  const out = [];
  for (const w of words) {
    const a = Math.max(0, w.t0 - pad);
    const b = w.t1 + pad;
    const last = out[out.length - 1];
    if (last && a <= last.b) last.b = Math.max(last.b, b);
    else out.push({ a, b });
  }
  return out;
}

/** E momentul `t` (s) în vorbire? (căutare binară în bucățile din `wordSpans`) */
export function inSpans(spans, t) {
  let lo = 0;
  let hi = spans.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (t < spans[m].a) hi = m - 1;
    else if (t > spans[m].b) lo = m + 1;
    else return true;
  }
  return false;
}

/** Textul din jurul unui loc: câteva cuvinte înainte și după; cuvintele locului între „«” și „»”. */
export function contextText(words, t0, t1, { before = 4, after = 4, label = null } = {}) {
  let i = 0;
  while (i < words.length && words[i].t1 <= t0 + 0.01) i++;
  let j = i;
  while (j < words.length && words[j].t0 < t1 - 0.01) j++;
  const pre = words.slice(Math.max(0, i - before), i).map((w) => w.w);
  const mid = words.slice(i, j).map((w) => w.w);
  const post = words.slice(j, j + after).map((w) => w.w);
  const core = label ? `«${label}»` : mid.length ? `«${mid.join(' ')}»` : '«…»';
  return `${i - before > 0 ? '…' : ''}${[...pre, core, ...post].join(' ')}${j + after < words.length ? '…' : ''}`.trim();
}

// ---------------------------------------------------------------- din cuvinte
/** Ezitările scrise de recunoaștere: [{t0, t1, words: [i]}]. */
export function wordFillers(words) {
  const out = [];
  words.forEach((w, i) => {
    if (isFiller(w.w)) out.push({ t0: w.t0, t1: w.t1, i0: i, i1: i + 1 });
  });
  return out;
}

/**
 * Repetările: un cuvânt (sau 2–3 cuvinte) spus de două ori la rând, ori început și reluat („pri- primarul”).
 * Se taie prima spunere (cu pauza de după ea), ca să rămână a doua, cea întreagă. [{t0, t1, i0, i1, kind, onPurpose}]
 */
const SENT_END = /[.?!…]['"”»)]*$/;

export function findRepeats(words, { maxGap = 1.2 } = {}) {
  const n = words.map((w) => normWord(w.w));
  const out = [];
  let i = 0;
  while (i < words.length - 1) {
    let hit = null;
    // 3, 2, apoi 1 cuvânt repetat
    for (const k of [3, 2, 1]) {
      if (i + 2 * k > words.length) continue;
      let same = true;
      for (let q = 0; q < k && same; q++) {
        const a = n[i + q].replace(/-+$/, '');
        same = !!a && a === n[i + k + q].replace(/-+$/, '') && !isFiller(a);
        // „…verset cu verset. Cu ajutorul…”: sfârșit de propoziție în mijlocul unei bucăți = începutul altei propoziții, nu repetare
        if (same && q < k - 1 && (SENT_END.test(words[i + q].w) || SENT_END.test(words[i + k + q].w))) same = false;
      }
      if (!same) continue;
      const gap = words[i + k].t0 - words[i + k - 1].t1;
      if (gap > maxGap) continue;
      hit = { k, kind: 'repeat' };
      break;
    }
    if (!hit) {
      // început de cuvânt reluat: „pri-” / „pri” urmat de „primarul”, sau „pri-primarul” într-un singur cuvânt
      const a = n[i];
      const b = n[i + 1];
      const stem = a.replace(/-+$/, '');
      const gap = words[i + 1].t0 - words[i].t1;
      if (stem.length >= 1 && b.length > stem.length + 1 && b.startsWith(stem) && (a.endsWith('-') || stem.length <= Math.max(3, b.length * 0.6)) && gap <= maxGap && !isFiller(stem) && (a.endsWith('-') || stem.length >= 2) && !/^\p{N}/u.test(stem)) hit = { k: 1, kind: 'partial' };
    }
    if (hit) {
      const first = words[i];
      const next = words[i + hit.k];
      const word = n[i].replace(/-+$/, '');
      out.push({ t0: first.t0, t1: next.t0, i0: i, i1: i + hit.k, kind: hit.kind, onPurpose: hit.kind === 'repeat' && hit.k === 1 && MAYBE_ON_PURPOSE.has(word) });
      i += hit.k;
    } else i++;
  }
  // „pri-primarul” scris lipit
  words.forEach((w, idx) => {
    const m = /^(\p{L}{1,4})-(\p{L}+)$/u.exec(normWord(w.w));
    if (m && m[2].startsWith(m[1]) && m[2].length > m[1].length + 1) {
      const frac = m[1].length / (m[1].length + 1 + m[2].length);
      out.push({ t0: w.t0, t1: w.t0 + (w.t1 - w.t0) * frac, i0: idx, i1: idx, kind: 'partial', onPurpose: false });
    }
  });
  return out.sort((x, y) => x.t0 - y.t0);
}

// ---------------------------------------------------------------- din sunet
const FR = 0.01; // pasul analizei (s)

/** Statistici de nivel: vorbirea (în cuvinte), zgomotul de fond, pragurile. */
export function levelStats(db, spans) {
  const sp = [];
  const all = [];
  for (let f = 0; f < db.length; f++) {
    const v = db[f];
    all.push(v);
    if (inSpans(spans, f * FR + FR / 2)) sp.push(v);
  }
  const q = (arr, p) => {
    if (!arr.length) return -60;
    const s = Float32Array.from(arr).sort();
    return s[Math.min(s.length - 1, Math.floor(p * s.length))];
  };
  const speech = sp.length > 50 ? q(sp, 0.5) : q(all, 0.7);
  const speechHi = sp.length > 50 ? q(sp, 0.97) : q(all, 0.98);
  const floor = Math.max(-100, q(all, 0.05));
  const quiet = Math.max(floor + 8, speech - 28);
  return { speech, speechHi, floor, quiet, event: Math.max(quiet + 6, speech - 18) };
}

/** Planeitatea spectrului (1 = zgomot, ~0 = ton), centrul de greutate (Hz) și cât de „vocal” e (0…1) pentru fereastra de la `s`. */
export function frameFeatures(x, s, sr = ASR_RATE, N = 512) {
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const v = x[s + i] || 0;
    re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  }
  fft(re, im);
  const half = N >> 1;
  const lo = Math.round((100 * N) / sr);
  const hi = Math.round((6000 * N) / sr);
  let sumP = 0;
  let sumLog = 0;
  let sumF = 0;
  const pw = new Float64Array(half + 1);
  for (let b = 0; b <= half; b++) pw[b] = re[b] * re[b] + im[b] * im[b];
  for (let b = lo; b <= hi; b++) {
    const p = pw[b] + 1e-14;
    sumP += p;
    sumLog += Math.log(p);
    sumF += p * ((b * sr) / N);
  }
  const nb = hi - lo + 1;
  const flat = Math.exp(sumLog / nb) / (sumP / nb);
  const centroid = sumF / sumP;
  // 24 de benzi (în dB), ca să se vadă cât de mult se schimbă sunetul de la o fereastră la alta
  const bands = new Float32Array(24);
  for (let k = 0; k < 24; k++) {
    const b0 = Math.round(lo * Math.pow(hi / lo, k / 24));
    const b1 = Math.max(b0 + 1, Math.round(lo * Math.pow(hi / lo, (k + 1) / 24)));
    let e = 0;
    for (let b = b0; b < b1; b++) e += pw[b];
    bands[k] = 10 * Math.log10(e / (b1 - b0) + 1e-14);
  }
  // autocorelația (din puterea spectrului): vârful între 2,5 și 12,5 ms = vocea are un ton (80…400 Hz)
  for (let b = 0; b < N; b++) {
    const p = b <= half ? pw[b] : pw[N - b];
    re[b] = p;
    im[b] = 0;
  }
  fft(re, im, true);
  const r0 = re[0] || 1e-14;
  let best = 0;
  for (let lag = Math.round(sr / 400); lag <= Math.round(sr / 80); lag++) best = Math.max(best, re[lag] / r0);
  return { flat, centroid, voiced: Math.max(0, Math.min(1, best)), bands };
}

/** Cât de asemănătoare sunt două ferestre (benzile lor, fără nivelul general): 1 = la fel, 0 = deloc. */
export function bandSimilarity(p, q) {
  let mp = 0;
  let mq = 0;
  for (let k = 0; k < p.length; k++) {
    mp += p[k];
    mq += q[k];
  }
  mp /= p.length;
  mq /= q.length;
  let num = 0;
  let dp = 0;
  let dq = 0;
  for (let k = 0; k < p.length; k++) {
    const a = p[k] - mp;
    const b = q[k] - mq;
    num += a * b;
    dp += a * a;
    dq += b * b;
  }
  return dp && dq ? num / Math.sqrt(dp * dq) : 0;
}

/** Evenimentele de sunet fără cuvinte: [{t0, t1, peak, attack, bursts, flat, centroid, voiced, drop}]. */
export function soundEvents(x, db, spans, st, sr = ASR_RATE) {
  const out = [];
  const nF = db.length;
  let f = 0;
  const outside = (fi) => !inSpans(spans, fi * FR + FR / 2);
  while (f < nF) {
    if (!(db[f] > st.event && outside(f))) {
      f++;
      continue;
    }
    let g = f;
    let lastLoud = f;
    while (g < nF && outside(g) && (db[g] > st.event || g - lastLoud < 25)) {
      if (db[g] > st.event) lastLoud = g;
      g++;
    }
    const a = f;
    const b = lastLoud + 1;
    f = g;
    if (b - a < 6) continue; // sub 60 ms
    let peak = -200;
    let attack = 0;
    let sum = 0;
    let sum2 = 0;
    for (let k = a; k < b; k++) {
      peak = Math.max(peak, db[k]);
      // saltul de nivel, socotit de la pragul de liniște (după o liniște digitală, orice început ar fi un „salt”)
      if (k >= 2) attack = Math.max(attack, db[k] - Math.max(st.quiet, Math.min(db[k - 1], db[k - 2])));
      sum += db[k];
      sum2 += db[k] * db[k];
    }
    // cât de repede se stinge după vârf: până la 20 dB sub el (o bufnitură, în câteva sutimi; o tuse, mai încet)
    let pk = a;
    for (let k = a; k < b; k++) if (db[k] > db[pk]) pk = k;
    let decay = 0;
    while (pk + decay < b && db[pk + decay] > db[pk] - 20) decay++;
    const mean = sum / (b - a);
    const dbStd = Math.sqrt(Math.max(0, sum2 / (b - a) - mean * mean));
    // câte izbucniri (vârfuri despărțite de scăderi de cel puțin 8 dB)
    let bursts = 0;
    let up = false;
    let lo = db[a];
    for (let k = a; k < b; k++) {
      if (!up && db[k] > lo + 8) {
        up = true;
        bursts++;
      }
      if (up && db[k] < peak - 10) {
        up = false;
        lo = db[k];
      }
      if (!up) lo = Math.min(lo, db[k]);
    }
    // trăsăturile spectrului, pe câteva ferestre din eveniment
    let flat = 0;
    let centroid = 0;
    let voiced = 0;
    let n = 0;
    let simSum = 0;
    let simN = 0;
    let prevBands = null;
    const step = Math.max(3, Math.floor((b - a) / 12)); // cel puțin 30 ms între ferestre
    for (let k = a; k < b; k += step) {
      if (db[k] < st.event) {
        prevBands = null;
        continue;
      }
      const ff = frameFeatures(x, Math.max(0, Math.round(k * FR * sr) - 96), sr);
      flat += ff.flat;
      centroid += ff.centroid;
      voiced += ff.voiced;
      n++;
      if (prevBands) {
        simSum += bandSimilarity(prevBands, ff.bands);
        simN++;
      }
      prevBands = ff.bands;
    }
    const third = Math.max(1, Math.floor((b - a) / 3));
    const avg = (p, q) => {
      let s = 0;
      for (let k = p; k < q; k++) s += db[k];
      return s / Math.max(1, q - p);
    };
    out.push({ t0: a * FR, t1: b * FR, peak, attack, decay: decay * FR, dbStd, bursts: Math.max(1, bursts), flat: n ? flat / n : 0, centroid: n ? centroid / n : 0, voiced: n ? voiced / n : 0, stable: simN ? simSum / simN : 0, drop: avg(a, a + third) - avg(b - third, b) });
  }
  return out;
}

/**
 * Felul unui eveniment și cât de sigur e: {cat, conf}. Reguli simple pentru început; din 1.35 le ajustează ce a
 * învățat programul din emisiunile editate.
 */
export function classifyEvent(e, st) {
  const dur = e.t1 - e.t0;
  const loudOver = e.peak - st.speechHi;
  // bufnitura: sare brusc, e scurtă, trece de cea mai tare vorbire și se stinge
  if (e.attack >= 20 && dur <= 0.7 && loudOver >= 2 && e.drop >= 8 && e.flat >= 0.08 && e.decay <= 0.07) return { cat: 'buf', conf: Math.min(0.99, 0.8 + loudOver / 50) };
  // „ăăă” nerecunoscut: vocal, pe același sunet (spectrul aproape nu se schimbă), nivel aproape constant
  if (e.voiced >= 0.5 && e.flat < 0.15 && e.stable >= 0.85 && e.dbStd <= 4.5 && dur >= 0.25 && dur <= 3) return { cat: 'ezit', conf: Math.min(0.92, 0.45 + (e.stable - 0.85) * 2 + (dur > 0.5 ? 0.15 : 0.05)) };
  // ce seamănă cu vorbirea (are ton, se schimbă repede) e vorbire pe care recunoașterea n-a prins-o în timpii ei
  if (e.flat < 0.12) return null;
  // tusea: zgomot puternic, cu început brusc, una–trei izbucniri
  if (e.voiced >= 0.4) return null; // mai mult vocal decât zgomot: vorbire
  if (e.centroid >= 700 && dur >= 0.12 && dur <= 2.5 && e.peak >= st.speech - 2 && e.attack >= 10) return { cat: 'tuse', conf: Math.min(0.97, 0.55 + e.flat * 0.6 + (e.bursts >= 2 ? 0.1 : 0) + Math.max(0, e.peak - st.speech) / 60) };
  // alt zgomot cam cât vorbirea (foi, scaun); respirațiile sunt mai încet și rămân
  if (dur >= 0.12 && e.peak >= st.speech - 3) return { cat: 'alt', conf: 0.45 };
  return null;
}

/** Bufniturile peste vorbire: salturi bruște mult peste cea mai tare vorbire (se coboară, nu se taie). */
export function bangsOverSpeech(db, spans, st) {
  const out = [];
  for (let f = 3; f < db.length; f++) {
    if (!inSpans(spans, f * FR + FR / 2)) continue;
    const before = Math.min(db[f - 1], db[f - 2], db[f - 3]);
    const jump = db[f] - before;
    // peste o vorbire care merge deja (nu un început de cuvânt după liniște), mult peste cea mai tare vorbire
    if (before >= st.speech - 8 && jump >= 15 && db[f] >= st.speechHi + 6) {
      // o bufnitură e scurtă și se stinge repede; o silabă apăsată rămâne tare mai mult
      let peakF = f;
      for (let k = f; k < Math.min(db.length, f + 4); k++) if (db[k] > db[peakF]) peakF = k;
      let loud = 0;
      for (let k = f; k < Math.min(db.length, f + 20); k++) if (db[k] >= st.speechHi + 6) loud++;
      const after = db[Math.min(db.length - 1, peakF + 8)];
      if (loud > 6 || db[peakF] - after < 8) continue;
      let g = f;
      while (g < db.length && db[g] > st.speechHi - 2 && g - f < 40) g++;
      out.push({ t0: Math.max(0, (f - 1) * FR), t1: Math.max((g + 2) * FR, (f + 6) * FR), peak: db[f] });
      f = g + 5;
    }
  }
  return out;
}

/**
 * Vocalele ținute lung (un „ăăă” lipit de cuvânt, „săăău…”): cel puțin `minDur` secunde de sunet vocal care aproape
 * nu se schimbă. O vocală obișnuită ține 0,06–0,2 s. Se caută peste tot, și în cuvinte (recunoașterea le lipește
 * des de cuvântul de lângă ele). [{t0, t1, voiced, stable}]
 */
export function sustainedVowels(x, db, st, sr = ASR_RATE, { minDur = 0.34 } = {}) {
  const out = [];
  const step = 2; // la 20 ms
  let run = null;
  let prev = null;
  const close = (end) => {
    if (run && end - run.a >= Math.round(minDur / FR)) out.push({ t0: run.a * FR, t1: end * FR, voiced: run.v / run.n, stable: run.s / Math.max(1, run.n - 1) });
    run = null;
  };
  for (let f = 0; f < db.length; f += step) {
    if (db[f] < st.speech - 12) {
      close(f);
      prev = null;
      continue;
    }
    const ff = frameFeatures(x, Math.max(0, Math.round(f * FR * sr) - 96), sr);
    const sim = prev ? bandSimilarity(prev.bands, ff.bands) : 0;
    const steady = ff.voiced >= 0.45 && ff.flat < 0.15 && prev && sim >= 0.9 && Math.abs(db[f] - prev.db) < 3;
    if (steady) {
      if (!run) run = { a: f - step, v: prev.voiced, s: 0, n: 1 };
      run.v += ff.voiced;
      run.s += sim;
      run.n++;
    } else close(f);
    prev = { bands: ff.bands, voiced: ff.voiced, db: db[f] };
  }
  close(db.length);
  return out;
}

/**
 * Cepstrul pe fiecare cadru de 10 ms (12 valori, ca la recunoașterea vorbirii), normalizat pe toată vorbirea (media 0,
 * abaterea 1 pe fiecare valoare): așa două silabe la fel seamănă mult, iar două diferite ale aceluiași om, puțin.
 * Cadrele liniștite rămân null. Întoarce un Array de Float32Array(12) | null.
 */
export function cepstra(x, db, st, sr = ASR_RATE, tick = null) {
  const N = 512;
  const half = N >> 1;
  const lo = Math.round((100 * N) / sr);
  const hi = Math.round((6000 * N) / sr);
  const NB = 24;
  const edges = [];
  for (let k = 0; k <= NB; k++) edges.push(Math.round(lo * Math.pow(hi / lo, k / NB)));
  const dct = [];
  for (let c = 1; c <= 12; c++) {
    const row = new Float64Array(NB);
    for (let k = 0; k < NB; k++) row[k] = Math.cos((Math.PI * c * (k + 0.5)) / NB);
    dct.push(row);
  }
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const bands = new Float64Array(NB);
  const out = new Array(db.length).fill(null);
  const thr = st.speech - 20;
  const sum = new Float64Array(12);
  const sum2 = new Float64Array(12);
  let n = 0;
  for (let f = 0; f < db.length; f++) {
    if (db[f] < thr) continue;
    const s0 = Math.max(0, Math.round(f * FR * sr) - 176);
    for (let i = 0; i < N; i++) {
      re[i] = (x[s0 + i] || 0) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < NB; k++) {
      let e = 0;
      for (let q = edges[k]; q < Math.max(edges[k] + 1, edges[k + 1]); q++) e += re[q] * re[q] + im[q] * im[q];
      bands[k] = Math.log(e + 1e-12);
    }
    const c = new Float32Array(12);
    for (let j = 0; j < 12; j++) {
      let v = 0;
      for (let k = 0; k < NB; k++) v += dct[j][k] * bands[k];
      c[j] = v;
      sum[j] += v;
      sum2[j] += v * v;
    }
    out[f] = c;
    n++;
    if (tick && (f & 16383) === 0) tick(f / db.length);
  }
  if (n > 1)
    for (const c of out) {
      if (!c) continue;
      for (let j = 0; j < 12; j++) {
        const m = sum[j] / n;
        const sd = Math.sqrt(Math.max(1e-9, sum2[j] / n - m * m));
        c[j] = (c[j] - m) / sd;
      }
    }
  void half;
  return out;
}

const cos12 = (p, q) => {
  let num = 0;
  let a = 0;
  let b = 0;
  for (let j = 0; j < 12; j++) {
    num += p[j] * q[j];
    a += p[j] * p[j];
    b += q[j] * q[j];
  }
  return a && b ? num / Math.sqrt(a * b) : 0;
};

/** Cât de asemănătoare sunt două șiruri de cadre (DTW, cu o bandă în jurul diagonalei): 0…1. */
export function seqSimilarity(p, q, sim = cos12) {
  const n = p.length;
  const m = q.length;
  if (!n || !m) return 0;
  const INF = 1e9;
  let prev = new Float64Array(m + 1).fill(INF);
  let cur = new Float64Array(m + 1);
  let plen = new Float64Array(m + 1);
  let clen = new Float64Array(m + 1);
  prev[0] = 0;
  const band = Math.max(3, Math.ceil(Math.max(n, m) * 0.3));
  for (let i = 1; i <= n; i++) {
    cur.fill(INF);
    clen.fill(0);
    const jc = Math.round((i * m) / n);
    for (let j = Math.max(1, jc - band); j <= Math.min(m, jc + band); j++) {
      const d = (1 - sim(p[i - 1], q[j - 1])) / 2; // 0 = la fel, 1 = opuse
      let best = prev[j - 1];
      let bl = plen[j - 1];
      if (prev[j] < best) {
        best = prev[j];
        bl = plen[j];
      }
      if (cur[j - 1] < best) {
        best = cur[j - 1];
        bl = clen[j - 1];
      }
      cur[j] = d + best;
      clen[j] = bl + 1;
    }
    [prev, cur] = [cur, prev];
    [plen, clen] = [clen, plen];
  }
  return prev[m] >= INF ? 0 : Math.max(0, 1 - (2 * prev[m]) / Math.max(1, plen[m]));
}

const PHRASE_PREP = new Set(['cu', 'la', 'de', 'în', 'pe', 'după', 'peste', 'sub', 'lângă', 'spre', 'din']);

/**
 * „Cuvânt + prepoziție + același cuvânt” e o expresie, nu o repetare: „verset cu verset”, „pas cu pas”, „zi de zi”,
 * „față în față”. `wa` = cuvintele dinainte de pauza scurtă, `wb` = cele de după ea. (Cuvântul trebuie să aibă 4+ litere
 * și să nu fie el însuși prepoziție: „de la de la” rămâne bâlbâială.)
 */
export function isPhrasePattern(wa, wb) {
  return wa.length === 2 && wb.length >= 1 && wa[0].length >= 4 && !PHRASE_PREP.has(wa[0]) && PHRASE_PREP.has(wa[1]) && wa[0] === wb[0];
}

/**
 * Repetările auzite (recunoașterea le „curăță” des din text): de o parte și de alta a unei pauze scurte (sub 0,6 s)
 * sună la fel — sfârșitul dinainte („…spuneam că”) și începutul de după („că se…”), pe 0,1–0,6 s. Se taie bucata
 * dinainte de pauză, cu pauza cu tot. Cuvintele recunoscute ajută: cuvinte diferite de o parte și de alta = nu e
 * repetare. [{t0, t1, kind, sim}]
 */
export function heardRepeats(x, db, st, words, sr = ASR_RATE, { minSim = 0.78, cep = null } = {}) {
  const C = cep || cepstra(x, db, st, sr);
  const thr = Math.max(st.quiet + 10, st.speech - 20);
  const out = [];
  const voiced = (a, b) => {
    let k = 0;
    for (let f = a; f < b; f++) if (C[f]) k++;
    return k >= (b - a) * 0.6;
  };
  const seq = (a, b) => {
    const r = [];
    for (let f = a; f < b; f++) if (C[f]) r.push(C[f]);
    return r;
  };
  const wordsIn = (t0, t1) => words.filter((w) => w.t1 > t0 + 0.02 && w.t0 < t1 - 0.02).map((w) => normWord(w.w).replace(/-+$/, ''));
  let f = 1;
  while (f < db.length) {
    // o pauză scurtă: cădere sub prag între două bucăți de vorbire
    if (!(db[f - 1] > thr && db[f] <= thr)) {
      f++;
      continue;
    }
    const g0 = f;
    while (f < db.length && db[f] <= thr) f++;
    const g1 = f;
    const gap = g1 - g0;
    if (gap < 3 || gap > 60 || g1 >= db.length) continue;
    let best = null;
    // cât ține bucata de dinainte de pauză (până la tăcerea de dinaintea ei): și ea se încearcă întreagă
    let a0 = g0 - 1;
    let q = 0;
    while (a0 > 0 && g0 - a0 < 120 && q < 8) {
      q = db[a0 - 1] <= thr ? q + 1 : 0;
      a0--;
    }
    const whole = g0 - a0 - q;
    const Ls = [12, 16, 22, 30, 40, 50, 60, 75, 90, 105, 120];
    if (whole >= 10 && whole <= 120 && !Ls.includes(whole)) Ls.push(whole);
    Ls.sort((p1, p2) => p1 - p2);
    for (const L of Ls) {
      if (g0 - L < 0 || g1 + L > db.length) break;
      if (!voiced(g0 - L, g0) || !voiced(g1, g1 + L)) continue;
      const s1 = seqSimilarity(seq(g0 - L, g0), seq(g1, g1 + L));
      // cea mai lungă bucată care încă sună la fel (ca să se taie toată prima spunere, nu doar sfârșitul ei)
      if (s1 >= minSim && (!best || s1 > best.sim - 0.06)) best = { L, sim: Math.max(s1, best ? best.sim : 0) };
    }
    if (!best) continue;
    const t0 = (g0 - best.L) * FR;
    const t1 = g1 * FR;
    const wa = wordsIn(t0, g0 * FR);
    const wb = wordsIn(t1, (g1 + best.L) * FR);
    if (wa.length && wb.length && !wa.some((w) => wb.includes(w) || w.startsWith(wb[0]) || wb[0].startsWith(w))) continue;
    if (isPhrasePattern(wa, wb)) continue; // „verset cu verset”, „pas cu pas”: așa se spune, nu e bâlbâială
    out.push({ t0, t1, kind: 'repeat', sim: best.sim });
  }
  // locurile care se suprapun: rămâne cel care sună cel mai la fel
  out.sort((p1, p2) => p2.sim - p1.sim);
  const keep = [];
  for (const c of out) if (!keep.some((k) => c.t0 < k.t1 + 0.05 && c.t1 > k.t0 - 0.05)) keep.push(c);
  return keep.sort((p1, p2) => p1.t0 - p2.t0);
}

/** Mută un capăt de tăietură în cel mai liniștit loc din jur (±`win` s), ca să nu prindă din cuvintele vecine. */
export function snapQuiet(db, t, win = 0.08, lo = 0, hi = Infinity) {
  const c = Math.round(t / FR);
  let best = c;
  for (let f = Math.max(0, c - Math.round(win / FR)); f <= Math.min(db.length - 1, c + Math.round(win / FR)); f++) {
    const tt = f * FR;
    if (tt < lo || tt > hi) continue;
    if (db[f] < db[best] - 0.5 || (Math.abs(db[f] - db[best]) <= 0.5 && Math.abs(f - c) < Math.abs(best - c))) best = f;
  }
  return Math.min(hi, Math.max(lo, best * FR));
}

let nextId = 1;
const item = (cat, t0, t1, cutA, cutB, conf, extra = {}) => ({ id: nextId++, cat, t0, t1, cut: [cutA, cutB], action: 'cut', conf, on: conf >= 0.7, ...extra });

/**
 * Tot ce se poate tăia din emisiune. `x` = sunetul la 16 kHz, mono; `words` = cuvintele recunoscute (secunde).
 * opts: {minPause (3 s), keepPause (0,8 s), cats: {pauza: true…}, short: {curve, minKeep, all, off} (1.43)}. Întoarce
 * {items, stats} (locurile, în ordine).
 */
export async function analyzeShow(x, words, opts = {}, tick = async () => {}) {
  const sr = ASR_RATE;
  const minPause = opts.minPause ?? 3;
  const keepPause = Math.max(0, opts.keepPause ?? 0.8);
  const lv = await levels([x], sr, (f) => tick(f * 0.5));
  const db = lv.db;
  const spans = wordSpans(words);
  const st = levelStats(db, spans);
  const dur = x.length / sr;
  const items = [];
  const ctx = (t0, t1, label) => contextText(words, t0, t1, { label });
  // etichetele din text (traduse de cine cheamă; implicit în română)
  const L = { pause: '⏸', tuse: 'tuse', buf: 'bufnitură', ezit: 'ăăă', alt: 'sunet', bufOver: 'bufnitură peste vorbire', ...(opts.labels || {}) };
  // pauzele lungi
  const pauses = findPauses(lv, sr, { thresholdDb: st.quiet, minPause, minSound: 0.06 });
  for (const p of pauses) {
    const a = p.a / sr;
    const b = Math.min(dur, p.b / sr);
    const mid = (a + b) / 2;
    if (inSpans(spans, mid) && b - a < minPause * 1.5) continue; // un cuvânt spus încet în mijloc: nu e pauză
    const atStart = a <= 0.01;
    const atEnd = b >= dur - 0.01;
    const half = keepPause / 2;
    const ca = atStart ? 0 : a + half;
    const cb = atEnd ? dur : b - half;
    if (cb - ca < 0.2) continue;
    items.push(item('pauza', a, b, ca, cb, 0.97, { len: b - a, keep: keepPause, text: ctx(a, b, L.pause) }));
  }
  // pauzele scurte (1.43): de la 0,25 s până la pragul celor lungi, strânse cum le strânge omul. `short.all` (la
  // învățare) = toate, ca să se vadă cât a lăsat omul din fiecare; `short.off` = deloc
  const sh = opts.short || {};
  if (!sh.off) {
    for (const p of findPauses(lv, sr, { thresholdDb: st.quiet, minPause: SHORT_MIN, minSound: 0.06 })) {
      const a = p.a / sr;
      const b = Math.min(dur, p.b / sr);
      const d = b - a;
      if (d >= minPause || a <= 0.01 || b >= dur - 0.01) continue;
      if (items.some((it) => it.cat === 'pauza' && it.t0 < b && it.t1 > a)) continue;
      const keep = sh.all ? null : shortKeep(d, sh.curve, sh.minKeep);
      if (keep == null && !sh.all) continue;
      const k = keep == null ? d : keep;
      const it = item('scurt', a, b, a + k / 2, b - k / 2, 0.6, { len: d, keep: k, text: ctx(a, b, L.pause) });
      it.on = keep != null;
      items.push(it);
    }
  }
  await tick(0.6);
  // din cuvinte: ezitări și repetări
  for (const fl of wordFillers(words)) {
    const lo = fl.i0 > 0 ? words[fl.i0 - 1].t1 : 0;
    const hi = fl.i1 < words.length ? words[fl.i1].t0 : dur;
    const a = snapQuiet(db, fl.t0, 0.08, lo, fl.t1);
    const b = snapQuiet(db, fl.t1, 0.08, a, hi);
    items.push(item('ezit', fl.t0, fl.t1, a, b, 0.9, { text: ctx(fl.t0, fl.t1), word: words[fl.i0].w }));
  }
  for (const r of findRepeats(words)) {
    const lo = r.i0 > 0 ? words[r.i0 - 1].t1 : 0;
    const a = snapQuiet(db, r.t0, 0.06, lo, r.t0 + 0.05);
    const b = snapQuiet(db, r.t1, 0.06, Math.max(a, r.t1 - 0.06), r.t1 + 0.02);
    const conf = r.onPurpose ? 0.5 : r.kind === 'partial' ? 0.8 : 0.88;
    items.push(item('rep', r.t0, r.t1, a, b, conf, { text: ctx(r.t0, words[r.i1] ? words[r.i1].t1 : r.t1), kind: r.kind }));
  }
  // din sunet: tuse, bufnituri, ezitări fără cuvinte, alte sunete
  const events = soundEvents(x, db, spans, st, sr);
  for (const e of events) {
    const c = classifyEvent(e, st);
    if (!c) continue;
    if (items.some((it) => it.cat === 'ezit' && it.t0 < e.t1 && it.t1 > e.t0)) continue; // deja găsită din cuvinte
    const a = Math.max(0, e.t0 - 0.02);
    const b = Math.min(dur, e.t1 + 0.03);
    const label = L[c.cat];
    items.push(item(c.cat, e.t0, e.t1, a, b, c.conf, { text: ctx(e.t0, e.t1, label), feats: { peak: e.peak, attack: e.attack, decay: e.decay, flat: e.flat, centroid: e.centroid, voiced: e.voiced, stable: e.stable, dbStd: e.dbStd, bursts: e.bursts } }));
  }
  // repetările auzite (dacă recunoașterea nu le-a scris)
  for (const r of heardRepeats(x, db, st, words, sr)) {
    if (items.some((it) => it.t0 < r.t1 + 0.05 && it.t1 > r.t0 - 0.05 && ((it.cat !== 'pauza' && it.cat !== 'scurt') || (it.t0 < r.t1 && it.t1 > r.t0) && it.cat === 'pauza'))) continue; // deja găsit (din text, o tuse…)
    const a = snapQuiet(db, r.t0, 0.04, Math.max(0, r.t0 - 0.05), r.t0 + 0.03);
    const b = snapQuiet(db, r.t1, 0.04, Math.max(a, r.t1 - 0.05), r.t1 + 0.01);
    items.push(item('rep', r.t0, r.t1, a, b, Math.min(0.92, 0.5 + (r.sim - 0.78) * 2.5), { text: ctx(r.t0, r.t1 + 0.4), kind: r.kind, heard: true, sim: r.sim }));
  }
  await tick(0.7);
  // vocalele ținute lung: „ăăă” lipit de un cuvânt sau un cuvânt lungit
  for (const v of sustainedVowels(x, db, st, sr)) {
    if (items.some((it) => (it.cat === 'ezit' || it.cat === 'pauza') && it.t0 < v.t1 && it.t1 > v.t0)) continue;
    const w = words.find((q) => q.t0 < v.t1 && q.t1 > v.t0);
    const alone = !w || isFiller(w.w);
    if (!alone && v.t1 - v.t0 < 0.5) continue; // o vocală lungă la sfârșit de frază e firească
    const a = alone ? Math.max(0, v.t0 - 0.02) : v.t0 + 0.1; // dintr-un cuvânt lungit rămâne începutul vocalei
    const b = Math.min(dur, v.t1 + 0.02);
    if (b - a < 0.2) continue;
    items.push(item('ezit', v.t0, v.t1, a, b, alone ? 0.85 : Math.min(0.85, 0.5 + (v.t1 - v.t0) * 0.3), { text: ctx(v.t0, v.t1, alone ? L.ezit : null), held: !alone }));
  }
  for (const bg of bangsOverSpeech(db, spans, st)) {
    if (items.some((it) => it.t0 < bg.t1 && it.t1 > bg.t0)) continue;
    items.push({ ...item('buf', bg.t0, bg.t1, bg.t0, bg.t1, 0.75, { text: ctx(bg.t0, bg.t1, L.bufOver) }), action: 'duck', gainDb: -14 });
  }
  await tick(1);
  // o pauză scurtă cuprinsă (cel puțin pe jumătate) în altă tăietură (între cele două spuneri ale unei repetări, lângă un „ăăă”) nu mai
  // apare separat: s-ar tăia oricum odată cu locul acela
  const others = items.filter((it) => it.cat !== 'scurt' && it.cat !== 'pauza' && it.action !== 'duck');
  const kept = items.filter((it) => it.cat !== 'scurt' || !others.some((o) => Math.min(o.cut[1], it.t1) - Math.max(o.cut[0], it.t0) >= 0.5 * (it.t1 - it.t0)));
  const allowed = opts.cats || {};
  const list = kept.filter((it) => allowed[it.cat] !== false).sort((p, q) => p.t0 - q.t0);
  // capetele înregistrării (1.44): frazele de la început și de la sfârșit, liniștea de la margini, sfârșitul recitat
  const ends = findEnds(x, words, { sr, db, quiet: st.quiet });
  if (ends) Object.defineProperty(ends, 'db', { value: db, enumerable: false });
  return { items: list, stats: { ...st, duration: dur, words: words.length, pauses: pauses.length }, ends };
}

// ---------------------------------------------------------------- aplicarea
/**
 * Tăieturile și coborârile pentru locurile bifate, în eșantioane la rata `sr` a fișierului: {cuts: [{a, b}] unite și
 * în ordine, ducks: [{a, b, gain}]}. O tăietură care s-ar suprapune cu alta se unește cu ea.
 */
export function planApply(items, sr, n) {
  const cuts = [];
  const ducks = [];
  for (const it of items) {
    if (!it.on) continue;
    const a = Math.max(0, Math.min(n, Math.round(it.cut[0] * sr)));
    const b = Math.max(0, Math.min(n, Math.round(it.cut[1] * sr)));
    if (b <= a) continue;
    if (it.action === 'duck') ducks.push({ a, b, gain: Math.pow(10, (it.gainDb ?? -14) / 20) });
    else cuts.push({ a, b });
  }
  cuts.sort((p, q) => p.a - q.a);
  const merged = [];
  for (const c of cuts) {
    const last = merged[merged.length - 1];
    if (last && c.a <= last.b) last.b = Math.max(last.b, c.b);
    else merged.push({ ...c });
  }
  return { cuts: merged, ducks };
}

/** Coboară bucățile `ducks` în canale (pe loc), cu margini line de 10 ms. */
export function applyDucks(chs, ducks, sr) {
  const r = Math.max(1, Math.round(0.01 * sr));
  for (const d of ducks) {
    for (const ch of chs) {
      for (let i = Math.max(0, d.a - r); i < Math.min(ch.length, d.b + r); i++) {
        let g = d.gain;
        if (i < d.a) g = 1 + (d.gain - 1) * ((i - (d.a - r)) / r);
        else if (i >= d.b) g = 1 + (d.gain - 1) * (1 - (i - d.b) / r);
        ch[i] *= g;
      }
    }
  }
}

/** Cât se scurtează emisiunea (secunde) cu locurile bifate. */
export function savedSeconds(items) {
  const { cuts } = planApply(items, 1000, Number.MAX_SAFE_INTEGER);
  return cuts.reduce((s, c) => s + (c.b - c.a), 0) / 1000;
}

/** Cuvintele după tăieturi (timpii mutați; cuvintele tăiate dispar) — ca transcrierea să rămână bună. */
export function wordsThroughCuts(words, cuts, sr) {
  const out = [];
  for (const w of words) {
    const a = Math.round(w.t0 * sr);
    const b = Math.round(w.t1 * sr);
    const inside = cuts.some((c) => a >= c.a && b <= c.b);
    if (inside) continue;
    let sa = 0;
    let sb = 0;
    for (const c of cuts) {
      if (c.b <= a) sa += c.b - c.a;
      else if (c.a < a) sa += a - c.a;
      if (c.b <= b) sb += c.b - c.a;
      else if (c.a < b) sb += b - c.a;
    }
    out.push({ ...w, t0: (a - sa) / sr, t1: Math.max((a - sa) / sr, (b - sb) / sr) });
  }
  return out;
}

/** Amprenta sunetului (pentru transcrierile păstrate): rapidă, din fiecare al 7-lea eșantion. */
export function audioKey(x) {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x12345678 >>> 0;
  const step = 7;
  for (let i = 0; i < x.length; i += step) {
    const v = Math.round(x[i] * 32767) & 0xffff;
    h1 = Math.imul(h1 ^ v, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (v + i), 2246822519) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${(x.length >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * A doua cheie a transcrierilor păstrate (1.35): după numele fișierului și durată, plus „anvelopa” sunetului (nivelul
 * pe fiecare secundă), ca același fișier citit pe alt drum (altă conversie la 16 kHz) să-și găsească transcrierea.
 */
export function nameKey(name, seconds) {
  const str = `${String(name || '').toLowerCase()}|${Math.round(seconds * 10)}`;
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9747b28c >>> 0;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 2246822519) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

/** Nivelul (dB, cu o zecimală) pe fiecare secundă a sunetului de 16 kHz. */
export function envelope(x) {
  const out = [];
  for (let s = 0; s + ASR_RATE <= x.length; s += ASR_RATE) {
    let e = 0;
    for (let i = s; i < s + ASR_RATE; i++) e += x[i] * x[i];
    out.push(Math.round(10 * (10 * Math.log10(e / ASR_RATE + 1e-12))) / 10);
  }
  return out;
}

/**
 * Semne că o înregistrare „brută” a fost deja prelucrată (găsit pe 17 nov, pe o emisiune adevărată): pauzele
 * scurtate toate sub ~1 s și liniște perfectă (digitală) între fraze, adică fără zgomotul camerei — de la un „noise
 * gate” sau de la „scurtează liniștea” din alt program. O înregistrare luată direct de la microfon are și pauze mai
 * lungi, și zgomot de fond. Pe ferestre de 20 ms: liniște = sub −55 dB, liniște digitală = sub −90 dB.
 * Întoarce {dur, longestPause, digital (cât din timp e liniște digitală, 0…1), processed}.
 */
export function rawHints(x, rate = ASR_RATE) {
  const W = Math.round(rate * 0.02);
  const n = Math.floor(x.length / W);
  let run = 0;
  let longest = 0;
  let digital = 0;
  for (let f = 0; f < n; f++) {
    let e = 0;
    for (let i = f * W; i < (f + 1) * W; i++) e += x[i] * x[i];
    const db = 10 * Math.log10(e / W + 1e-14);
    if (db < -90) digital++;
    if (db < -55) run++;
    else {
      longest = Math.max(longest, run);
      run = 0;
    }
  }
  longest = Math.max(longest, run);
  const dur = x.length / rate;
  const longestPause = (longest * W) / rate;
  const dig = n ? digital / n : 0;
  return { dur, longestPause: Math.round(longestPause * 100) / 100, digital: Math.round(dig * 1000) / 1000, processed: dur >= 300 && longestPause < 1.2 && dig >= 0.03 };
}

/** Sunt două anvelope ale aceluiași sunet? (aceeași lungime ±1 s, diferența medie sub 1,5 dB) */
export function sameEnvelope(a, b) {
  if (!a || !b || Math.abs(a.length - b.length) > 1 || !a.length) return false;
  const n = Math.min(a.length, b.length);
  let d = 0;
  for (let i = 0; i < n; i++) d += Math.min(20, Math.abs(a[i] - b[i]));
  return d / n < 1.5;
}
