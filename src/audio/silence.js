// Liniștea și frazele: „Șterge pauzele” (Delete Silence în Cool Edit) și „Găsește frazele” (Auto-Cue).
// Totul pornește de la nivelul sunetului pe ferestre de 10 ms.

import { _t, dec } from '../i18n.js';
const WIN = 0.01; // secunde

/** Nivelul (dBFS) pe ferestre de 10 ms: RMS-ul cel mai mare dintre canale. Întoarce {db, win} (win în eșantioane). */
export async function levels(chs, sr, tick = async () => {}) {
  const n = chs[0] ? chs[0].length : 0;
  const win = Math.max(1, Math.round(WIN * sr));
  const count = Math.ceil(n / win);
  const db = new Float32Array(count);
  for (let w = 0; w < count; w++) {
    const s = w * win;
    const e = Math.min(n, s + win);
    let best = 0;
    for (const ch of chs) {
      let sum = 0;
      for (let i = s; i < e; i++) sum += ch[i] * ch[i];
      if (sum > best) best = sum;
    }
    db[w] = best > 0 ? 10 * Math.log10(best / (e - s)) : -120;
    if ((w & 8191) === 0) await tick(w / count);
  }
  return { db, win, n };
}

const cache = new WeakMap();
/** Ca `levels`, dar ținut minte pentru aceleași canale (fereastra de efect recalculează des rezumatul). */
export async function levelsCached(chs, sr) {
  const key = chs[0];
  if (key && cache.has(key)) return cache.get(key);
  const lv = await levels(chs, sr);
  if (key) cache.set(key, lv);
  return lv;
}

function percentile(arr, q) {
  const a = Float32Array.from(arr).sort();
  return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : -120;
}

/**
 * Pragul de liniște găsit singur: între zgomotul de fond (cele mai liniștite 5% din ferestre) și sunetul
 * obișnuit (75%). `clear` = fișierul are pauze limpezi (sunetul e cu cel puțin 12 dB peste zgomot).
 */
export function suggestThreshold(lv) {
  // liniștea digitală (zero curat, de ex. adăugată la capete) n-are zgomot de fond: nu intră în calcul,
  // altfel pragul ar ieși mult sub zgomotul din pauzele adevărate
  const live = lv.db.filter((v) => v > -100);
  const src = live.length >= lv.db.length * 0.05 ? live : lv.db;
  const floor = percentile(src, 0.05);
  const typical = percentile(src, 0.75);
  const gap = typical - floor;
  const db = Math.round(Math.min(-20, Math.max(-75, floor + Math.max(6, gap * 0.3))));
  return { db, floor, typical, clear: gap >= 12 };
}

/**
 * Pauzele: ferestre sub prag, de cel puțin `minPause` secunde. Bucățile de sunet mai scurte decât
 * `minSound` secunde dintre ferestrele liniștite nu întrerup pauza (un clic, un zgomot scurt).
 * Întoarce [{a, b}] în eșantioane, în ordine.
 */
export function findPauses(lv, sr, { thresholdDb, minPause = 0.8, minSound = 0.04 }) {
  const { db, win, n } = lv;
  const count = db.length;
  const quiet = new Uint8Array(count);
  for (let w = 0; w < count; w++) quiet[w] = db[w] <= thresholdDb ? 1 : 0;
  // sunetele prea scurte devin liniște
  const minSoundW = Math.max(0, Math.round((minSound * sr) / win));
  for (let w = 0; w < count; ) {
    if (quiet[w]) {
      w++;
      continue;
    }
    let e = w;
    while (e < count && !quiet[e]) e++;
    if (e - w < minSoundW) quiet.fill(1, w, e);
    w = e;
  }
  const minPauseW = Math.max(1, Math.round((minPause * sr) / win));
  const out = [];
  for (let w = 0; w < count; ) {
    if (!quiet[w]) {
      w++;
      continue;
    }
    let e = w;
    while (e < count && quiet[e]) e++;
    if (e - w >= minPauseW) out.push({ a: w * win, b: Math.min(n, e * win) });
    w = e;
  }
  return out;
}

/**
 * Ce se taie din pauze: dintr-o pauză din mijloc rămâne `keep` secunde (jumătate înainte, jumătate după);
 * cu `edges`, liniștea de la început și de la sfârșit se scurtează la `keep / 2`.
 * Întoarce [{a, b}] = bucățile de șters, în ordine.
 */
export function planCuts(pauses, n, sr, { keep = 0.4, edges = true }) {
  const half = Math.round((keep * sr) / 2);
  const cuts = [];
  for (const p of pauses) {
    const atStart = p.a === 0;
    const atEnd = p.b >= n;
    if ((atStart || atEnd) && !edges) continue;
    let a = p.a + half; // din mijloc: rămâne o jumătate înainte și una după
    let b = p.b - half;
    if (atStart && !atEnd) a = 0; // la început rămâne doar jumătatea dinaintea sunetului
    if (atEnd && !atStart) b = n; // la sfârșit, doar jumătatea de după
    if (b - a > 0) cuts.push({ a, b });
  }
  return cuts;
}

/**
 * Șterge bucățile `cuts` din canale. La fiecare îmbinare, ultimele `xf` eșantioane se amestecă lin cu cele
 * dinaintea capătului tăieturii (ambele sunt în liniște), ca să nu apară clicuri.
 */
export function removeCuts(chs, cuts, xf = 0) {
  const n = chs[0] ? chs[0].length : 0;
  let removed = 0;
  for (const c of cuts) removed += c.b - c.a;
  return chs.map((src) => {
    const dst = new Float32Array(n - removed);
    let w = 0;
    let r = 0;
    for (const c of cuts) {
      dst.set(src.subarray(r, c.a), w);
      w += c.a - r;
      const X = Math.min(xf, c.a - r, c.b - c.a);
      for (let k = 0; k < X; k++) {
        const t = (k + 0.5) / X;
        dst[w - X + k] = src[c.a - X + k] * (1 - t) + src[c.b - X + k] * t;
      }
      r = c.b;
    }
    dst.set(src.subarray(r), w);
    return dst;
  });
}

/** Unde ajunge poziția `p` după tăieturi (o poziție dintr-o bucată tăiată ajunge la locul tăieturii). */
export function mapThroughCuts(p, cuts) {
  let shift = 0;
  for (const c of cuts) {
    if (p < c.a) break;
    if (p < c.b) return c.a - shift;
    shift += c.b - c.a;
  }
  return p - shift;
}

/**
 * Frazele = sunetul dintre pauze, cu o mică margine (`padBefore`, `padAfter` secunde) care nu intră în
 * frazele vecine. Frazele mai scurte decât `minPhrase` secunde (zgomote izolate) se lasă deoparte.
 */
export function findPhrases(pauses, n, sr, { minPhrase = 0.3, padBefore = 0.05, padAfter = 0.1 } = {}) {
  const sounds = [];
  let pos = 0;
  for (const p of pauses) {
    if (p.a > pos) sounds.push({ a: pos, b: p.a });
    pos = p.b;
  }
  if (pos < n) sounds.push({ a: pos, b: n });
  const kept = sounds.filter((s) => s.b - s.a >= minPhrase * sr);
  const pb = Math.round(padBefore * sr);
  const pa = Math.round(padAfter * sr);
  return kept.map((s, i) => {
    const prevEnd = i ? kept[i - 1].b : 0;
    const nextStart = i < kept.length - 1 ? kept[i + 1].a : n;
    return { a: Math.max(prevEnd, s.a - pb, 0), b: Math.min(nextStart, s.b + pa, n) };
  });
}

/** „12,3 s” sau „1:02,5” */
export function secText(sec) {
  if (sec < 60) return `${sec.toFixed(1).replace('.', dec())} s`;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0').replace('.', dec())}`;
}

/** „1 pauză”, „3 pauze”, „20 de pauze” (în română, de la 20 în sus se pune „de”). */
export function plural(n, one, many) {
  if (n === 1) return `1 ${one}`;
  const r = n % 100;
  return `${n} ${r >= 20 || (r === 0 && n > 0) ? _t('de ') : ''}${many}`;
}

/** „−45 dB” (cu semnul minus tipografic). */
export const dbText = (db) => `${String(Math.round(db)).replace('-', '−')} dB`;

