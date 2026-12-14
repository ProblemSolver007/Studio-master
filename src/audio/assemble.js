// Asamblarea înregistrării (1.42, varianta A aleasă de proprietar): cortina, vorbirea până la cântarea din biserică,
// cântarea aleasă de el în locul ei, restul vorbirii, cântarea de final. Cântarea din brut se scoate toată; cântarea
// aleasă intră ușor peste finalul vorbirii (vorbirea își păstrează coada, fără fade), cu fade doar la începutul ei.
// Funcții pure (testate în v142), pe sunet mono la orice frecvență.

export const HOP = 0.01; // 10 ms
const WIN = 2; // fereastra de analiză (s)
const STEP = 1; // pasul ei (s)

/** Nivelul pe bucăți de 10 ms, în dB. */
export function envDb(x, sr) {
  const H = Math.max(1, Math.round(sr * HOP));
  const n = Math.floor(x.length / H);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    const o = i * H;
    for (let j = 0; j < H; j++) s += x[o + j] * x[o + j];
    e[i] = 10 * Math.log10(s / H + 1e-10);
  }
  return e;
}

const pct = (arr, p) => {
  const s = Float32Array.from(arr).sort();
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * p))] : -100;
};

/**
 * Cât de „cântat” e fiecare pas de 1 s: vorbirea are goluri dese între cuvinte și urcă și coboară mult (diferență mare
 * între cele mai tari și cele mai slabe bucăți); cântarea (corul, strana, o colindă) e continuă. Liniștea e și ea
 * continuă, dar slabă, deci contează și nivelul (față de vorbirea din același fișier).
 */
export function sungFrames(db) {
  const W = Math.round(WIN / HOP);
  const S = Math.round(STEP / HOP);
  const loud = [];
  const fr = [];
  for (let w = 0; w + W <= db.length; w += S) {
    const s = db.subarray(w, w + W);
    const p90 = pct(s, 0.9);
    const p10 = pct(s, 0.1);
    let dips = 0;
    for (const v of s) if (v < p90 - 12) dips++;
    fr.push({ p90, rng: p90 - p10, dips: dips / W });
    loud.push(p90);
  }
  // nu e liniște: cel mult cu 8 dB sub nivelul obișnuit al fișierului (al vorbirii, de obicei). Cântarea poate fi și
  // mai tare (strana, în biserică), și la fel de tare (o colindă mixată)
  // Și oricum cu cel puțin 20 dB peste zgomotul de fond (un fișier doar cu liniște nu are cântare).
  const mid = pct(loud, 0.5);
  const floor = pct(db, 0.05);
  return fr.map((f) => f.rng < 14 && f.dips < 0.15 && f.p90 > mid - 8 && f.p90 > floor + 20);
}

/**
 * Zonele cântate: [{a, b}] în secunde, cel puțin `minDur` (implicit 40 s). Un pas izolat nu contează: se votează pe
 * 15 s în jur, iar golurile scurte dintre zone (o pauză între strofe) se unesc.
 */
export function findSung(x, sr, { minDur = 40, vote = 15, join = 12 } = {}) {
  const db = envDb(x, sr);
  const f = sungFrames(db);
  const half = Math.floor(vote / 2);
  const on = f.map((_, i) => {
    let n = 0;
    let k = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(f.length - 1, i + half); j++, k++) if (f[j]) n++;
    return n / k >= 0.6;
  });
  const zones = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    let j = i;
    while (j + 1 < on.length && on[j + 1]) j++;
    // fereastra de la i acoperă [i, i+2) s; marginea se pune la mijlocul ei
    const a = i * STEP + WIN / 2 - STEP / 2;
    const b = j * STEP + WIN / 2 + STEP / 2;
    const last = zones[zones.length - 1];
    if (last && a - last.b <= join) last.b = b;
    else zones.push({ a, b });
    i = j;
  }
  const dur = db.length * HOP;
  const thr = soundThreshold(db);
  return zones
    .filter((z) => z.b - z.a >= minDur)
    .map((z) => {
      const level = pct(db.subarray(Math.round(z.a / HOP), Math.round(z.b / HOP)), 0.5);
      // votul pe 15 s rotunjește marginile: se întind cât timp sunetul rămâne aproape de nivelul cântării (pe 100 ms)
      const a0 = grow(db, z.a, -1, level - 12);
      const b0 = grow(db, z.b, +1, level - 12);
      const b = snapQuiet(db, Math.min(dur, b0), +1, thr);
      // după cântare, biserica mai sună câteva secunde (ecoul, ultimul acord): zona ține până la prima liniște
      // (doar peste un sunet mai slab decât cântarea: vorbirea care începe imediat după ea nu se taie)
      const run = silentRunAfter(db, b, thr, { maxDb: level - 4 });
      const tail = run && fadesOut(db, b, run.a);
      return { a: snapQuiet(db, Math.max(0, a0), -1, thr), b: tail ? Math.min(dur, (run.a + run.b) / 2) : b };
    });
}

/**
 * Sunetul dintre a și b se stinge (ca ecoul): pe bucăți de 0,5 s, cel mai tare loc nu urcă cu mai mult de 3 dB peste
 * cel mai slab de până atunci și, de la prima la ultima bucată, scade cu cel puțin 12 dB. Vorbirea urcă și coboară.
 */
export function fadesOut(db, a, b) {
  const W = Math.round(0.5 / HOP);
  const i0 = Math.round(a / HOP);
  const i1 = Math.round(b / HOP);
  const max = [];
  // bucăți întregi, numărate de la liniște înapoi (ultima bucată nu e un rest de câteva clipe)
  for (let i = i1 - W; i >= i0; i -= W) {
    let m = -200;
    for (let j = i; j < i + W; j++) m = Math.max(m, db[j]);
    max.unshift(m);
  }
  if (max.length < 2) return true; // liniștea vine aproape imediat
  let low = max[0];
  for (const m of max) {
    if (m > low + 3) return false;
    low = Math.min(low, m);
  }
  return max[0] - max[max.length - 1] >= 12;
}

/**
 * Prima liniște de cel puțin `minRun` s (sub prag), în cel mult `within` s după t: {a, b} sau null. Cu `maxDb`: null
 * dacă până la ea sunetul urcă din nou peste maxDb (măsurat pe 100 ms, după primele 0,5 s) — atunci nu e o coadă.
 */
export function silentRunAfter(db, t, thr, { within = 8, minRun = 0.3, maxDb = Infinity } = {}) {
  const i0 = Math.max(0, Math.round(t / HOP));
  const i1 = Math.min(db.length, i0 + Math.round(within / HOP));
  const need = Math.round(minRun / HOP);
  let run = 0;
  let acc = 0;
  for (let i = i0; i < i1; i++) {
    acc += db[i] - (i - 10 >= i0 ? db[i - 10] : 0);
    if (i - i0 >= 50 && acc / 10 > maxDb) return null;
    run = db[i] < thr ? run + 1 : 0;
    if (run >= need) {
      let j = i;
      while (j + 1 < db.length && db[j + 1] < thr) j++;
      return { a: (i - run + 1) * HOP, b: (j + 1) * HOP };
    }
  }
  return null;
}

/** Marginea t mutată în direcția dir cât timp nivelul pe 100 ms rămâne peste `floor` (cel mult 10 s). */
function grow(db, t, dir, floor) {
  let i = Math.max(0, Math.min(db.length - 1, Math.round(t / HOP)));
  const stop = i + dir * Math.round(10 / HOP);
  const avg = (k) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, k - 5); j < Math.min(db.length, k + 5); j++, n++) s += db[j];
    return n ? s / n : -200;
  };
  while (i !== stop && i + dir >= 0 && i + dir < db.length && avg(i + dir) > floor) i += dir;
  return i * HOP;
}

/**
 * Marginea mutată pe prima liniște spre exteriorul zonei (cel mult 1,5 s), ca să nu sară peste cuvinte; dacă nu e
 * niciuna, pe cea mai liniștită clipă din apropiere.
 */
function snapQuiet(db, t, dir, thr) {
  const i0 = Math.round(t / HOP);
  const avg15 = (k) => {
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, k - 7); j <= Math.min(db.length - 1, k + 7); j++, n++) s += db[j];
    return s / n;
  };
  for (let k = 0; k <= Math.round(1.5 / HOP); k++) {
    const i = i0 + dir * k;
    if (i < 0 || i >= db.length) break;
    if (avg15(i) < thr) return i * HOP;
  }
  // cel mult 1,5 s spre afară: mai departe poate fi o pauză dintre cuvinte (ecoul lung îl prinde silentRunAfter)
  const lo = Math.max(0, i0 - Math.round((dir < 0 ? 1.5 : 1) / HOP));
  const hi = Math.min(db.length - 1, i0 + Math.round((dir < 0 ? 1 : 1.5) / HOP));
  let best = i0;
  let bv = Infinity;
  for (let i = lo; i <= hi; i++) {
    // 150 ms în jur, ca să nu se oprească într-o mică gaură dintre silabe
    let s = 0;
    let n = 0;
    for (let j = Math.max(0, i - 7); j <= Math.min(db.length - 1, i + 7); j++, n++) s += db[j];
    if (s / n < bv) {
      bv = s / n;
      best = i;
    }
  }
  return Math.max(0, Math.min(db.length, best)) * HOP;
}

/** Pragul peste care e „sunet” (vorbire), față de zgomotul de fond și de vorbirea din același fișier. */
export function soundThreshold(db) {
  return Math.max(pct(db, 0.1) + 10, pct(db, 0.9) - 30);
}

/** Primul și ultimul sunet dintre a și b (secunde), cel puțin 30 ms la rând peste prag. null dacă nu e niciunul. */
export function soundSpan(db, a, b, thr = soundThreshold(db)) {
  const i0 = Math.max(0, Math.floor(a / HOP));
  const i1 = Math.min(db.length, Math.ceil(b / HOP));
  let first = -1;
  let last = -1;
  let run = 0;
  for (let i = i0; i < i1; i++) {
    run = db[i] > thr ? run + 1 : 0;
    if (run === 3) {
      if (first < 0) first = i - 2;
      last = i;
    } else if (run > 3) last = i;
  }
  return first < 0 ? null : { a: first * HOP, b: (last + 1) * HOP };
}

/** Unde se termină de auzit o piesă (cortina, o cântare): după ultimul loc peste vârf − 40 dB. */
export function audibleEnd(x, sr) {
  const db = envDb(x, sr);
  let peak = -100;
  for (const v of db) if (v > peak) peak = v;
  for (let i = db.length - 1; i >= 0; i--) if (db[i] > peak - 40) return Math.min(x.length / sr, (i + 1) * HOP);
  return x.length / sr;
}

/**
 * Planul asamblării: unde intră fiecare bucată pe cele două piste (Vorbire, Cântări). Totul în secunde.
 *  speech: {dur, end, zone: {a, b} | null, first, last1, first2, last} — din vorbire (end = până unde e vorbirea) (first/last = primul / ultimul sunet,
 *          last1 = ultimul cuvânt dinaintea zonei, first2 = primul de după ea)
 *  music:  {cortina, mid, fin} — fiecare {dur, end} (end = unde nu se mai aude) sau null
 *  overlap: cât din coada vorbirii rămâne sub începutul cântării; fadeIn: fade-ul cântării; pre: cât se lasă înainte
 *  de primul cuvânt.
 * Întoarce {speech: [{offset, duration, start}], music: [{key, start, duration, fadeIn}], total}.
 */
export function planAssembly(speech, music, { overlap = 1, fadeIn = 3, pre = 0.15 } = {}) {
  const out = { speech: [], music: [], total: 0 };
  let t = 0;
  if (music.cortina) {
    out.music.push({ key: 'cortina', start: 0, duration: music.cortina.dur, fadeIn: 0 });
    t = music.cortina.end;
  }
  const z = speech.zone;
  const end = speech.end != null ? speech.end : speech.dur;
  const parts = z
    ? [
        { a: Math.max(speech.start || 0, speech.first - pre), last: speech.last1, b: z.a, song: 'mid' },
        { a: Math.max(z.b, speech.first2 - pre), last: speech.last, b: end, song: 'fin' },
      ]
    : [{ a: Math.max(speech.start || 0, speech.first - pre), last: speech.last, b: end, song: 'fin' }];
  for (const p of parts) {
    const end = Math.min(p.b, p.last + overlap); // coada vorbirii rămâne sub cântare
    const duration = Math.max(0, end - p.a);
    out.speech.push({ offset: p.a, duration, start: t });
    const songAt = t + (p.last - p.a); // cântarea pornește când se termină ultimul cuvânt
    t += duration;
    const m = music[p.song];
    if (m) {
      out.music.push({ key: p.song, start: songAt, duration: m.dur, fadeIn: Math.min(fadeIn, m.dur / 2) });
      t = Math.max(t, songAt + m.end);
    }
  }
  out.total = Math.max(t, ...out.music.map((m) => m.start + m.duration), 0);
  return out;
}

/**
 * Ce trebuie aflat din vorbire pentru plan (o singură trecere). `zone` = zona cântată din mijloc (sau null); lo / hi =
 * de unde până unde e vorbirea (o cântare chiar la începutul sau la sfârșitul brutului rămâne afară).
 */
export function speechMarks(x, sr, zone, lo = 0, hi = x.length / sr) {
  const db = envDb(x, sr);
  const thr = soundThreshold(db);
  const dur = x.length / sr;
  const mid = zone && zone.a > lo && zone.b < hi ? zone : null;
  const p1 = soundSpan(db, lo, mid ? mid.a : hi, thr) || { a: lo, b: mid ? mid.a : hi };
  const m = { dur, start: lo, end: hi, zone: mid, first: p1.a, last: p1.b, last1: p1.b };
  if (mid) {
    const p2 = soundSpan(db, mid.b, hi, thr) || { a: mid.b, b: hi };
    m.first2 = p2.a;
    m.last = p2.b;
  }
  return m;
}

/**
 * Zona din mijloc și marginile vorbirii, din zonele găsite: o zonă lipită de începutul (sau sfârșitul) brutului nu e
 * „din mijloc”, ci se lasă afară; dintre celelalte se alege cea mai lungă.
 */
export function pickZones(zones, dur, edge = 10) {
  let lo = 0;
  let hi = dur;
  const inner = [];
  for (const z of zones) {
    if (z.a <= edge) lo = Math.max(lo, z.b);
    else if (z.b >= dur - edge) hi = Math.min(hi, z.a);
    else inner.push(z);
  }
  const mid = inner.filter((z) => z.a > lo && z.b < hi).sort((p, q) => q.b - q.a - (p.b - p.a))[0] || null;
  return { mid, lo, hi };
}
