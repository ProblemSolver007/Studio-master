// Învățarea (1.35): programul se ia după ce taie omul. Din fiecare pereche brut → editat (pairalign.js) și din
// alegerile „taie / lasă” din fila „Curățare” rămân exemple: {cat, conf, cut}. Din ele se află, pe fiecare fel de loc,
// de la ce încredere încolo îl taie omul (pragul), cât lasă din pauze și de la ce lungime le scurtează.
// 1.40: și din fișiere GATA EDITATE, fără brut: tot ce găsește analiza într-un fișier terminat de om e „lăsat” (omul a
// ales să-l păstreze sau n-a observat). Din asta programul află ce să NU mai bifeze (pragul urcă, niciodată nu coboară)
// și cât de lungă e cea mai lungă pauză pe care o lasă. Nu poate afla ce taie omul: pentru asta trebuie perechile.
// 1.43: și pauzele scurte (de la 0,25 s): pe tranșe de lungime, cât de des le strânge omul și cât lasă din ele.
// Funcții pure (testate în v135, v140 și assemble/pauze scurte).

import { CATS } from './showclean.js';

export const DEFAULT_THR = 0.7;

/** Cât din [a, b) acoperă bucățile `cuts` ([{a, b}], în ordine). */
export function overlapWith(a, b, cuts) {
  let s = 0;
  for (const c of cuts) {
    if (c.b <= a) continue;
    if (c.a >= b) break;
    s += Math.min(b, c.b) - Math.max(a, c.a);
  }
  return s;
}

/**
 * Locurile găsite în brut, puse față în față cu ce s-a tăiat în editat. Întoarce:
 *  - samples: [{cat, conf, cut}] — un loc e „tăiat” dacă cel puțin jumătate din ce s-ar fi tăiat lipsește din editat;
 *  - pauses: [{len, kept}] — pauzele lungi: cât au fost și cât a rămas din ele;
 *  - shorts: [{len, kept}] — la fel, pauzele scurte (1.43);
 *  - other: [{a, b, removed}] — tăieturi pe care analiza nu le-a găsit (de ex. o frază spusă din nou);
 *  - stats: câte s-au tăiat din fiecare fel.
 */
export function labelItems(items, cuts) {
  const cs = [...cuts].sort((p, q) => p.a - q.a);
  const samples = [];
  const pauses = [];
  const shorts = [];
  const stats = {};
  for (const it of items) {
    const [a, b] = it.cut;
    if (it.cat === 'scurt') {
      // cât din pauză lipsește în editat (doar din interiorul ei: o tăietură poate lua și o respirație de lângă)
      const plen = it.t1 - it.t0;
      const removed = Math.min(plen, overlapWith(it.t0, it.t1, cs));
      shorts.push({ len: +plen.toFixed(3), kept: +Math.max(0, plen - removed).toFixed(3) });
      const st = (stats.scurt = stats.scurt || { n: 0, cut: 0 });
      st.n++;
      if (removed >= Math.min(0.1, plen * 0.3)) st.cut++;
      continue;
    }
    const len = Math.max(1e-6, b - a);
    let cut;
    if (it.cat === 'pauza') {
      // în brut pauza e [t0, t1]; tăietura care o cuprinde spune cât a rămas din ea
      const c = cs.find((q) => q.a < it.t1 && q.b > it.t0);
      const plen = it.t1 - it.t0;
      const removed = c ? Math.min(plen, c.removed != null ? c.removed : overlapWith(it.t0, it.t1, [c])) : 0;
      pauses.push({ len: plen, kept: Math.max(0, plen - removed) });
      cut = removed >= Math.min(0.5, plen * 0.25);
    } else cut = overlapWith(a, b, cs) / len >= 0.5;
    samples.push({ cat: it.cat, conf: +it.conf.toFixed(3), cut });
    const s = (stats[it.cat] = stats[it.cat] || { n: 0, cut: 0 });
    s.n++;
    if (cut) s.cut++;
  }
  const other = cs.filter((c) => (c.removed != null ? c.removed : c.b - c.a) >= 0.15 && !items.some((it) => it.t0 < c.b && it.t1 > c.a)).map((c) => ({ a: c.a, b: c.b, removed: c.removed != null ? c.removed : c.b - c.a }));
  return { samples, pauses, shorts, other, stats };
}

/**
 * Pragul pe un fel de loc: încrederea de la care încolo se taie, ales ca să se potrivească cu cât mai multe dintre
 * alegerile omului (la egalitate, la mijlocul intervalului bun). Cu prea puține exemple rămâne cel obișnuit.
 */
export function bestThreshold(samples, def = DEFAULT_THR) {
  if (samples.length < 3) return { thr: def, acc: null };
  const cands = [0, 1.01, ...samples.map((s) => s.conf), ...samples.map((s) => s.conf + 0.001)].sort((a, b) => a - b);
  let best = -1;
  const good = [];
  for (const t of cands) {
    let ok = 0;
    for (const s of samples) if (s.conf >= t === s.cut) ok++;
    if (ok > best) {
      best = ok;
      good.length = 0;
    }
    if (ok === best) good.push(t);
  }
  const thr = good.length ? (good[0] + good[good.length - 1]) / 2 : def;
  return { thr: Math.min(1.01, Math.max(0, thr)), acc: best / samples.length };
}

const median = (arr) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Un percentil (0..1) dintr-o listă de numere, fără interpolare. */
const percentile = (arr, q) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))];
};

/**
 * Din locurile găsite într-un fișier GATA EDITAT (analizat cu pauzele de la 1 s): ce rămâne ca exemple „lăsate” și cea
 * mai lungă pauză. `samples` nu cuprinde pauzele (ele dau doar `longest`; 0 = nicio pauză de la 1 s în sus).
 */
export function keptFrom(items) {
  const samples = [];
  const byCat = {};
  let longest = 0;
  let longPauses = 0;
  for (const it of items) {
    if (it.cat === 'scurt') continue;
    if (it.cat === 'pauza') {
      const len = it.t1 - it.t0;
      longest = Math.max(longest, len);
      if (len >= 3) longPauses++;
      continue;
    }
    samples.push({ cat: it.cat, conf: +it.conf.toFixed(3) });
    byCat[it.cat] = (byCat[it.cat] || 0) + 1;
  }
  return { samples, byCat, longest: Math.round(longest * 100) / 100, longPauses };
}

/** Un fișier cu 3 sau mai multe pauze de peste 3 s nu pare editat (pare brut): din el nu se învață „ce lași”. */
export const looksUnedited = (k) => k.longPauses >= 3;

/** Pragul din exemplele „lăsate”: puțin peste ce a lăsat omul în 9 din 10 cazuri (9 din 10 au încrederea sub el). */
export function keptThreshold(confs) {
  if (!confs.length) return null;
  return Math.round(Math.min(0.99, percentile(confs, 0.9) + 0.02) * 1000) / 1000;
}

/** Tranșele de lungime ale pauzelor (s), pentru curba pauzelor scurte. */
export const SHORT_BINS = [0.25, 0.5, 0.8, 1.2, 2, 3.5];

/**
 * Curba pauzelor scurte (1.43), din exemplele {len, kept}: pe fiecare tranșă, câte sunt (n), cât de des le strânge
 * omul (rate: a scos cel puțin 0,1 s sau o treime) și cât lasă din cele strânse (keep, mediana, rotunjită la 0,05 s).
 */
export function shortCurve(ex) {
  const out = [];
  for (let i = 0; i + 1 < SHORT_BINS.length; i++) {
    const lo = SHORT_BINS[i];
    const hi = SHORT_BINS[i + 1];
    const s = ex.filter((e) => e.len >= lo && e.len < hi);
    if (!s.length) continue;
    const cut = s.filter((e) => e.len - e.kept >= Math.min(0.1, e.len * 0.3));
    const k = median(cut.map((e) => e.kept));
    out.push({ lo, hi, n: s.length, rate: Math.round((cut.length / s.length) * 100) / 100, keep: k == null ? null : Math.round(k * 20) / 20 });
  }
  return out;
}

/**
 * Ce a învățat: {cats: {cat: {n, cut, rate, thr, acc, kept?}}, keepPause, minPause, examples, edited?} din exemplele
 * adunate (`samples` și `pauses` din toate perechile și alegerile). `ed` = {kept: [{cat, conf}], longests: [s]} din
 * fișierele gata editate (1.40): pot doar să ridice pragul unui fel de loc (cu cel puțin 3 exemple) și să ridice de la
 * ce lungime se scurtează pauzele (de la cea mai lungă pauză lăsată, plus o jumătate de secundă).
 */
export function learnProfile(samples, pauses = [], ed = {}, shorts = []) {
  const kept = ed.kept || [];
  const cats = {};
  for (const c of CATS) {
    const s = samples.filter((q) => q.cat === c);
    const k = c === 'pauza' ? [] : kept.filter((q) => q.cat === c);
    if (!s.length && !k.length) continue;
    const cut = s.filter((q) => q.cut).length;
    const { thr, acc } = bestThreshold(s);
    cats[c] = { n: s.length, cut, rate: s.length ? cut / s.length : null, thr, acc };
    if (k.length >= 3) {
      const kt = keptThreshold(k.map((q) => q.conf));
      cats[c].kept = k.length;
      cats[c].keptThr = kt;
      if (kt > cats[c].thr) cats[c].thr = kt; // doar în sus: din fișiere editate nu se învață ce să tai
    }
  }
  const shortened = pauses.filter((p) => p.len - p.kept >= 0.3);
  const keep = median(shortened.map((p) => p.kept));
  const keepPause = keep == null ? null : Math.round(Math.min(2, Math.max(0.2, keep)) * 10) / 10;
  // de la ce lungime scurtează: aproape de cea mai scurtă pauză scurtată (a zecea parte din ele), rotunjit la 0,5 s
  const lens = shortened.map((p) => p.len).sort((a, b) => a - b);
  let minPause = lens.length >= 2 ? lens[Math.floor(lens.length * 0.1)] : null;
  if (minPause != null) minPause = Math.round(Math.max(1, Math.min(8, minPause - 0.2)) * 2) / 2;
  // cea mai lungă pauză lăsată în fișierele editate (a noua zecime dintre fișiere): mai scurte de atât nu se propun
  const longs = (ed.longests || []).filter((v) => Number.isFinite(v));
  let edited = null;
  if (longs.length) {
    const lg = percentile(longs, 0.9);
    const edMin = Math.round(Math.max(1.5, Math.min(8, lg + 0.5)) * 2) / 2;
    minPause = minPause == null ? edMin : Math.max(minPause, edMin);
    edited = { files: longs.length, longest: Math.round(lg * 10) / 10, kept: kept.length };
  }
  // pauzele scurte: doar dacă perechile au fost învățate cu ele (de la 1.43); pauzele lungi de până la 3,5 s intră și
  // ele în curbă (tranșele de sus)
  const short = shorts.length >= 5 ? shortCurve([...shorts, ...pauses.filter((p) => p.len < SHORT_BINS[SHORT_BINS.length - 1])]) : null;
  return { cats, keepPause, minPause, examples: samples.length, ...(short ? { short } : {}), ...(edited ? { edited } : {}) };
}

/** Locurile găsite, bifate după ce a învățat (pragul pe fiecare fel). Locurile se schimbă pe loc; le și întoarce. */
export function applyProfile(items, learned) {
  if (!learned || !learned.cats) return items;
  for (const it of items) {
    const c = learned.cats[it.cat];
    if (c && (c.n >= 3 || c.kept >= 3)) it.on = it.conf >= c.thr;
  }
  return items;
}

/** Profilul gol (o emisiune / un fel de înregistrare). */
export const newProfile = (name) => ({ id: `p${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, name, pairs: [], samples: [], pauses: [], shorts: [], edited: [], kept: [], longests: [], choices: 0, learned: null, updated: Date.now() });

/** Adaugă exemplele unei perechi sau ale unor alegeri și reînvață. `src` = 'pair' | 'choice'. */
export function addExamples(profile, { samples = [], pauses = [], shorts = [] }, src = 'pair') {
  const p = { ...profile, samples: [...profile.samples, ...samples.map((s) => ({ ...s, src }))], pauses: [...profile.pauses, ...pauses], shorts: [...(profile.shorts || []), ...shorts] };
  // cel mult 4000 de exemple (cele mai noi rămân)
  if (p.samples.length > 4000) p.samples = p.samples.slice(-4000);
  if (p.pauses.length > 1000) p.pauses = p.pauses.slice(-1000);
  if (p.shorts.length > 3000) p.shorts = p.shorts.slice(-3000);
  if (src === 'choice') p.choices = (p.choices || 0) + 1;
  p.learned = learnProfile(p.samples, p.pauses, { kept: p.kept, longests: p.longests }, p.shorts);
  p.updated = Date.now();
  return p;
}

/**
 * Adaugă un fișier gata editat (1.40): `r` = {name, dur, samples, longest, stats} (din `keptFrom` + numele). Exemplele
 * „lăsate” se țin separat de cele din perechi și alegeri, ca să nu se amestece. Întoarce profilul nou (cu ce a învățat).
 */
export function addEdited(profile, r) {
  const p = {
    ...profile,
    edited: [...(profile.edited || []), { name: r.name, dur: r.dur, at: Date.now(), stats: r.stats }],
    kept: [...(profile.kept || []), ...r.samples.map((q) => ({ cat: q.cat, conf: q.conf }))],
    longests: [...(profile.longests || []), r.longest],
  };
  if (p.kept.length > 2000) p.kept = p.kept.slice(-2000);
  if (p.longests.length > 200) p.longests = p.longests.slice(-200);
  if (p.edited.length > 200) p.edited = p.edited.slice(-200);
  p.learned = learnProfile(p.samples, p.pauses, { kept: p.kept, longests: p.longests }, p.shorts || []);
  p.updated = Date.now();
  return p;
}

/** Fișierul ăsta (același nume, aceeași durată ±1 s) e deja învățat în profil? */
export const alreadyEdited = (profile, name, dur) => ((profile && profile.edited) || []).some((e) => e.name === name && Math.abs(e.dur - dur) < 1);
