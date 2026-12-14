// Capetele înregistrării (1.44): ce e de tăiat la început și la sfârșit. Funcții pure (testate în tests/ends.test.mjs);
// fereastra e în ui/endsdialog.js, rândul din listă în ui/showpanel.js.
//
//  - frazele = cuvintele recunoscute, grupate după pauze și după punctuație;
//  - liniștea dinaintea primului cuvânt păstrat și de după ultimul se taie singură (rămân LEAD / TRAIL secunde);
//  - la început, ce fraze se taie alege omul: din sunet nu se poate ști dacă o frază e un anunț („mai așteptăm puțin”)
//    sau începutul predicii, așa că nimic nu e bifat;
//  - la sfârșit, dacă ultimele fraze par recitate (vocea stă pe o notă, ca la o binecuvântare spusă pe ton), ele sunt
//    propuse pentru tăiere, cu un semn de întrebare: e doar un indiciu, omul le ascultă și hotărăște;
//  - un sunet fără cuvinte la capete (muzică, zgomot) apare ca „frază” separată, lăsată de la început.
// Timpii sunt în secunde; sunetul analizat e varianta de 16 kHz, mono.

const FR = 0.01; // pasul nivelurilor (db), ca în showclean.js
export const ENDS_SPAN = 40; // cât de la fiecare capăt se arată (s)
export const ENDS_MAX = 12; // cel mult atâtea fraze la un capăt
export const LEAD = 0.3; // liniștea lăsată înaintea primei fraze păstrate
export const TRAIL = 0.6; // și după ultima
export const RECITED = 0.5; // cât din voce stă pe o notă ca să pară recitat (vorbirea obișnuită: ~0,24; în 12 s rar peste 0,45)
const SENT_END = /[.?!…;:]['"”»)]*$/;

/** Frazele: [{i0, i1, t0, t1, text}] din cuvinte, despărțite la pauze de `gap` s, la sfârșit de propoziție sau când se lungesc. */
export function phrasesOf(words, { gap = 0.5, maxLen = 8 } = {}) {
  const out = [];
  let cur = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (cur) {
      const prev = words[i - 1];
      const g = w.t0 - prev.t1;
      const len = cur.t1 - cur.t0;
      if (g >= gap || (SENT_END.test(String(prev.w).trim()) && g >= 0.12) || (len > maxLen && g >= 0.2) || len > maxLen * 1.6) {
        out.push(cur);
        cur = null;
      }
    }
    if (!cur) cur = { i0: i, i1: i + 1, t0: w.t0, t1: w.t1 };
    cur.i1 = i + 1;
    cur.t1 = Math.max(cur.t1, w.t1);
  }
  if (cur) out.push(cur);
  for (const p of out) p.text = words.slice(p.i0, p.i1).map((w) => String(w.w).trim()).filter(Boolean).join(' ');
  return out;
}

/**
 * Înălțimea vocii (Hz) din 20 în 20 ms între `t0` și `t1` (0 = fără ton: liniște, consoane, zgomot). YIN pe sunetul
 * coborât la 8 kHz. Întoarce {f0: Float32Array, hop, t0}.
 */
export function pitchTrack(x, sr, t0, t1, { hop = 0.02, fmin = 70, fmax = 400, thr = 0.25 } = {}) {
  const D = sr >= 16000 ? 2 : 1;
  const r = sr / D;
  const a = Math.max(0, Math.floor(t0 * sr));
  const b = Math.min(x.length, Math.ceil(t1 * sr));
  const n = Math.max(0, Math.floor((b - a) / D));
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = a + i * D;
    y[i] = D === 1 ? x[k] : 0.25 * (x[k - 1] || 0) + 0.5 * x[k] + 0.25 * (x[k + 1] || 0);
  }
  const W = Math.round(0.03 * r);
  const minLag = Math.floor(r / fmax);
  const maxLag = Math.ceil(r / fmin);
  const H = Math.max(1, Math.round(hop * r));
  const frames = n > W + maxLag ? Math.floor((n - W - maxLag) / H) + 1 : 0;
  const f0 = new Float32Array(frames);
  // pragul de liniște: mult sub cadrele tari din bucată
  const en = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * H, end = f * H + W; i < end; i++) e += y[i] * y[i];
    en[f] = e / W;
  }
  const sorted = Float32Array.from(en).sort();
  const gate = Math.max(1e-8, 0.01 * (sorted.length ? sorted[Math.floor(0.9 * (sorted.length - 1))] : 0));
  const d = new Float32Array(maxLag + 2);
  for (let f = 0; f < frames; f++) {
    if (en[f] < gate) continue;
    const s = f * H;
    let run = 0;
    for (let tau = 1; tau <= maxLag + 1; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const q = y[s + i] - y[s + i + tau];
        sum += q * q;
      }
      run += sum;
      d[tau] = run > 0 ? (sum * tau) / run : 1;
    }
    let best = -1;
    for (let tau = minLag; tau <= maxLag; tau++) {
      if (d[tau] < thr) {
        while (tau < maxLag && d[tau + 1] < d[tau]) tau++;
        best = tau;
        break;
      }
    }
    if (best < 0) continue;
    const p = d[best - 1];
    const q = d[best + 1];
    const den = p - 2 * d[best] + q;
    const shift = den > 1e-9 ? Math.max(-0.5, Math.min(0.5, (p - q) / (2 * den))) : 0;
    f0[f] = r / (best + shift);
  }
  return { f0, hop: H / r, t0: a / sr };
}

/**
 * Cât din vocea dintre `t0` și `t1` stă pe o notă (0…1): în ferestre de 2 s, partea din cadrele cu ton aflate la cel
 * mult ½ semiton de mijlocul (mediana) ferestrei. null = prea puțină voce ca să se poată spune.
 */
export function monoRatio(track, t0, t1, { win = 2, tol = 0.5, minF = 15 } = {}) {
  const { f0, hop } = track;
  const fa = Math.max(0, Math.floor((t0 - track.t0) / hop));
  const fb = Math.min(f0.length, Math.ceil((t1 - track.t0) / hop));
  const step = Math.max(1, Math.round(win / hop));
  let on = 0;
  let all = 0;
  for (let w = fa; w < fb; w += step) {
    const st = [];
    for (let f = w; f < Math.min(fb, w + step); f++) if (f0[f] > 0) st.push(12 * Math.log2(f0[f] / 100));
    if (st.length < minF) continue;
    const s = st.slice().sort((p, q) => p - q);
    const med = s[s.length >> 1];
    for (const v of st) if (Math.abs(v - med) <= tol) on++;
    all += st.length;
  }
  return all >= 15 ? on / all : null;
}

/**
 * De la ce frază (index în `phrases`) sfârșitul pare recitat, sau -1: cel mai lung șir de fraze de la sfârșit care,
 * împreună, stau pe o notă și care începe cu o frază ce stă ea însăși pe notă. Un șir scurt (sub 12 s) trebuie să stea
 * mai clar pe notă. O frază de cel puțin 2 s spusă clar obișnuit (sub 0,3) oprește căutarea.
 */
export function recitedFrom(track, phrases, { min = RECITED, minDur = 5 } = {}) {
  let best = -1;
  const last = phrases.length - 1;
  for (let k = last; k >= 0; k--) {
    const own = monoRatio(track, phrases[k].t0, phrases[k].t1);
    if (own != null && own < 0.3 && phrases[k].t1 - phrases[k].t0 >= 2) break;
    if (own == null || own < min - 0.05) continue;
    const len = phrases[last].t1 - phrases[k].t0;
    const all = monoRatio(track, phrases[k].t0, phrases[last].t1);
    if (all != null && len >= minDur && all >= (len < 12 ? min + 0.06 : min)) best = k;
  }
  return best;
}

/** Un sunet fără cuvinte între `a` și `b` (s): {t0, t1} dacă se aude cel puțin 0,4 s peste liniște, altfel null. */
function soundBetween(db, a, b, quiet) {
  if (!db || b - a < 0.4) return null;
  const fa = Math.max(0, Math.floor(a / FR));
  const fb = Math.min(db.length, Math.floor(b / FR));
  let loud = 0;
  let first = -1;
  let last = -1;
  for (let f = fa; f < fb; f++) {
    if (db[f] > quiet + 6) {
      loud++;
      if (first < 0) first = f;
      last = f;
    }
  }
  if (loud * FR < 0.4) return null;
  return { t0: Math.max(a, first * FR - 0.05), t1: Math.min(b, (last + 1) * FR + 0.05) };
}

/** Cel mai liniștit loc în jurul lui `t` (±`win` s), între `lo` și `hi`. */
function snap(db, t, win, lo, hi) {
  const clampT = (v) => Math.min(hi, Math.max(lo, v));
  if (!db) return clampT(t);
  const c = Math.round(t / FR);
  let best = -1;
  for (let f = Math.max(0, c - Math.round(win / FR)); f <= Math.min(db.length - 1, c + Math.round(win / FR)); f++) {
    const tt = f * FR;
    if (tt < lo || tt > hi) continue;
    if (best < 0 || db[f] < db[best] - 0.5 || (Math.abs(db[f] - db[best]) <= 0.5 && Math.abs(f - c) < Math.abs(best - c))) best = f;
  }
  return best < 0 ? clampT(t) : clampT(best * FR);
}

/**
 * Capetele: {dur, head: {items, next}, tail: {items, prev, recited}} sau null (fără cuvinte). `items` = frazele
 * de la capăt [{t0, t1, text, kind: 'fraza' | 'sunet', cut, rec?}], în ordine; `next` = începutul primei fraze de
 * după cele de la început, `prev` = sfârșitul ultimei fraze dinaintea celor de la sfârșit. `db` = nivelurile din 10 în
 * 10 ms (ca în showclean.js), `quiet` = pragul de liniște (dB).
 */
export function findEnds(x, words, { sr = 16000, db = null, quiet = -50, span = ENDS_SPAN, max = ENDS_MAX } = {}) {
  const dur = x.length / sr;
  const ph = phrasesOf(words || []);
  if (!ph.length) return null;
  const mk = (p) => ({ t0: p.t0, t1: p.t1, text: p.text, kind: 'fraza', cut: false });
  // la o înregistrare scurtă capetele nu se suprapun: fiecare primește cel mult jumătate din fraze
  const half = Math.max(1, Math.floor(ph.length / 2));
  let nh = 0;
  while (nh < Math.min(max, half) && (nh === 0 || ph[nh].t0 < span)) nh++;
  let nt = 0;
  while (nt < Math.min(max, ph.length - nh) && (nt === 0 || ph[ph.length - 1 - nt].t1 > dur - span)) nt++;
  const head = ph.slice(0, nh).map(mk);
  const tailPh = ph.slice(ph.length - nt);
  const tail = tailPh.map(mk);
  const pre = soundBetween(db, 0, ph[0].t0 - 0.15, quiet);
  if (pre) head.unshift({ ...pre, text: '', kind: 'sunet', cut: false });
  const post = soundBetween(db, ph[ph.length - 1].t1 + 0.15, dur, quiet);
  // sfârșitul recitat
  let recited = null;
  if (tailPh.length) {
    const track = pitchTrack(x, sr, tailPh[0].t0, tailPh[tailPh.length - 1].t1);
    const k = recitedFrom(track, tailPh);
    if (k >= 0) {
      for (let i = k; i < tail.length; i++) tail[i].cut = tail[i].rec = true;
      recited = { from: k, ratio: monoRatio(track, tailPh[k].t0, tailPh[tailPh.length - 1].t1) };
    }
  }
  if (post) tail.push({ ...post, text: '', kind: 'sunet', cut: false });
  return {
    dur,
    head: { items: head, next: nh < ph.length ? ph[nh].t0 : null },
    tail: { items: tail, prev: ph.length - nt > 0 ? ph[ph.length - nt - 1].t1 : null, recited },
  };
}

/**
 * Bucățile tăiate la un capăt: [{a, b}] în secunde. La început, totul de la 0 până la prima frază păstrată (minus
 * LEAD); la sfârșit, de la ultima frază păstrată (plus TRAIL) până la capăt; între frazele păstrate, frazele tăiate
 * pleacă cu pauza de după ele (rămâne pauza dinaintea lor, firească).
 */
export function sideCuts(side, which, dur, db = null) {
  const L = side.items;
  const out = [];
  if (!L.length) return out;
  const gapBefore = (i) => (i > 0 ? L[i].t0 - L[i - 1].t1 : Infinity);
  if (which === 'head') {
    let i = 0;
    while (i < L.length && L[i].cut) i++;
    const firstKept = i < L.length ? L[i].t0 : side.next;
    const end = firstKept == null ? dur : Math.max(0, firstKept - LEAD);
    if (end > 0.12) out.push({ a: 0, b: firstKept == null ? dur : snap(db, end, 0.1, Math.max(0, firstKept - LEAD - 0.2), firstKept - 0.08) });
    for (; i < L.length; i++) {
      if (!L[i].cut) continue;
      let j = i;
      while (j + 1 < L.length && L[j + 1].cut) j++;
      const nextT0 = j + 1 < L.length ? L[j + 1].t0 : side.next;
      if (nextT0 == null) {
        out.push({ a: snap(db, L[i - 1].t1 + Math.min(TRAIL, gapBefore(i) / 2), 0.08, L[i - 1].t1 + 0.05, L[i].t0), b: dur });
        break;
      }
      const gAfter = nextT0 - L[j].t1;
      const dd = Math.min(0.1, gapBefore(i) / 2, gAfter / 2);
      out.push({ a: snap(db, L[i].t0 - dd, 0.06, L[i - 1].t1 + 0.04, L[i].t0), b: snap(db, nextT0 - dd, 0.06, L[j].t1, nextT0) });
      i = j;
    }
  } else {
    let k = L.length - 1;
    while (k >= 0 && L[k].cut) k--;
    const lastKept = k >= 0 ? L[k].t1 : side.prev;
    const startAll = lastKept == null ? 0 : lastKept + TRAIL;
    if (dur - startAll > 0.12) out.push({ a: lastKept == null ? 0 : snap(db, startAll, 0.1, lastKept + 0.1, Math.min(dur, lastKept + TRAIL + 0.3)), b: dur });
    for (let i = 0; i < k; i++) {
      if (!L[i].cut) continue;
      let j = i;
      while (j + 1 <= k && L[j + 1].cut) j++;
      const nextT0 = L[j + 1].t0;
      if (i === 0 && side.prev == null) {
        out.push({ a: 0, b: snap(db, Math.max(0, nextT0 - LEAD), 0.1, Math.max(0, nextT0 - LEAD - 0.2), nextT0 - 0.08) });
      } else {
        const prevT1 = i > 0 ? L[i - 1].t1 : side.prev;
        const gB = L[i].t0 - prevT1;
        const dd = Math.min(0.1, gB / 2, (nextT0 - L[j].t1) / 2);
        out.push({ a: snap(db, L[i].t0 - dd, 0.06, prevT1 + 0.04, L[i].t0), b: snap(db, nextT0 - dd, 0.06, L[j].t1, nextT0) });
      }
      i = j;
    }
  }
  return out.filter((c) => c.b - c.a > 0.05).sort((p, q) => p.a - q.a);
}

/** Toate tăieturile capetelor: [{a, b}] în secunde, unite și în ordine. */
export function endsCuts(ends, db = null) {
  if (!ends) return [];
  const all = [...sideCuts(ends.head, 'head', ends.dur, db), ...sideCuts(ends.tail, 'tail', ends.dur, db)].sort((p, q) => p.a - q.a);
  const out = [];
  for (const c of all) {
    const last = out[out.length - 1];
    if (last && c.a <= last.b) last.b = Math.max(last.b, c.b);
    else out.push({ ...c });
  }
  return out;
}

/** Ce se taie la un capăt: {phrases: câte fraze, quiet: liniștea de la margine (s), seconds: tot (s)}. */
export function sideSummary(side, which, dur) {
  const cuts = sideCuts(side, which, dur);
  const seconds = cuts.reduce((s, c) => s + (c.b - c.a), 0);
  const phrases = side.items.filter((it) => it.cut).length;
  const L = side.items;
  let quiet = 0;
  if (L.length) {
    if (which === 'head') quiet = L[0].cut ? L[0].t0 : Math.max(0, L[0].t0 - LEAD);
    else quiet = L[L.length - 1].cut ? dur - L[L.length - 1].t1 : Math.max(0, dur - L[L.length - 1].t1 - TRAIL);
  }
  return { phrases, quiet: quiet > 0.12 ? quiet : 0, seconds };
}

/** Capetele ca „locuri” pentru planApply din showclean.js (doar când sunt bifate). */
export function endsItems(ends) {
  if (!ends || !ends.on || ends.done) return [];
  return endsCuts(ends, ends.db || null).map((c) => ({ on: true, action: 'cut', cut: [c.a, c.b] }));
}

/** Un timp (s) mutat prin tăieturile [{a, b}] (s): ce era după o tăietură vine mai devreme; în tăietură = începutul ei. */
export function timeThroughCuts(t, cuts) {
  let shift = 0;
  for (const c of cuts) {
    if (t >= c.b) shift += c.b - c.a;
    else if (t > c.a) return c.a - shift;
    else break;
  }
  return t - shift;
}

/** Locurile găsite, mutate prin tăieturi; cele atinse de o tăietură dispar (s-au dus odată cu ea). */
export function itemsThroughCuts(items, cuts) {
  const out = [];
  for (const it of items) {
    if (cuts.some((c) => it.t0 < c.b && it.t1 > c.a)) continue;
    const m = (t) => timeThroughCuts(t, cuts);
    out.push({ ...it, t0: m(it.t0), t1: m(it.t1), cut: [m(it.cut[0]), m(it.cut[1])] });
  }
  return out;
}
