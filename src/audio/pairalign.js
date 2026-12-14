// Compararea unei înregistrări brute cu varianta ei editată (1.35): ce bucăți din brut au rămas, în ce ordine, și ce
// s-a tăiat. Merge și când în varianta editată s-au adăugat muzică, cortine sau jingle-uri (și pe sub vorbire) și
// când sunetul a fost egalizat / comprimat / făcut MP3: se compară „amprente” (perechi de vârfuri din spectru, ca la
// aplicațiile care recunosc melodiile), nu sunetul însuși. Funcții pure (testate în v135); totul la 16 kHz, mono.

import { fft } from './fx/denoise.js';

export const AL_RATE = 16000;
const N = 1024; // fereastra (64 ms)
const HOP = 256; // pasul (16 ms)
export const AL_FPS = AL_RATE / HOP;
const LO = 10; // ~160 Hz
const HI = 256; // ~4 kHz
const NB = HI - LO;
const DT_MAX = 48;
const DF_MAX = 80;

/**
 * Vârfurile spectrului: [{t (cadru), f (bandă)}] — un punct e vârf dacă e cel mai tare din vecinătatea lui (±4 cadre,
 * ±6 benzi) și trece de un prag. Pe bucăți de timp, ca să nu țină tot spectrul în memorie.
 */
export async function spectralPeaks(x, tick = null) {
  const frames = Math.max(0, Math.floor((x.length - N) / HOP));
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const TR = 4;
  const FRD = 6;
  const CH = 1024; // cadre pe bucată
  const ts = [];
  const fs = [];
  // pragul: mediana nivelului (log) pe un eșantion de cadre + 1,5
  const sample = [];
  for (let t = 0; t < frames; t += Math.max(1, Math.floor(frames / 400))) {
    spec(t, re, im, win, x);
    for (let b = LO; b < HI; b += 7) sample.push(Math.log(re[b] * re[b] + im[b] * im[b] + 1e-12));
  }
  sample.sort((a, b) => a - b);
  const thr = (sample.length ? sample[sample.length >> 1] : 0) + 3; // ~1,5 în amplitudine
  let prevTail = null; // ultimele TR cadre din bucata de dinainte
  for (let c0 = 0; c0 < frames; c0 += CH) {
    const a = Math.max(0, c0 - TR);
    const b = Math.min(frames, c0 + CH + TR);
    const rows = b - a;
    const S = new Float32Array(rows * NB);
    for (let t = a; t < b; t++) {
      if (prevTail && t < c0 && prevTail.has(t)) S.set(prevTail.get(t), (t - a) * NB);
      else {
        spec(t, re, im, win, x);
        const o = (t - a) * NB;
        for (let k = 0; k < NB; k++) {
          const q = LO + k;
          S[o + k] = Math.log(re[q] * re[q] + im[q] * im[q] + 1e-12);
        }
      }
    }
    // maxim pe frecvență, apoi pe timp
    const M1 = new Float32Array(rows * NB);
    for (let r = 0; r < rows; r++) {
      const o = r * NB;
      for (let k = 0; k < NB; k++) {
        let m = -Infinity;
        for (let d = Math.max(0, k - FRD); d <= Math.min(NB - 1, k + FRD); d++) if (S[o + d] > m) m = S[o + d];
        M1[o + k] = m;
      }
    }
    for (let t = c0; t < Math.min(frames, c0 + CH); t++) {
      const r = t - a;
      for (let k = 0; k < NB; k++) {
        const v = S[r * NB + k];
        if (v <= thr) continue;
        let isMax = true;
        for (let d = Math.max(0, r - TR); d <= Math.min(rows - 1, r + TR) && isMax; d++) if (M1[d * NB + k] > v) isMax = false;
        if (isMax) {
          ts.push(t);
          fs.push(LO + k);
        }
      }
    }
    prevTail = new Map();
    for (let t = Math.max(a, c0 + CH - TR); t < b; t++) prevTail.set(t, S.subarray((t - a) * NB, (t - a + 1) * NB).slice());
    if (tick) await tick(Math.min(1, (c0 + CH) / Math.max(1, frames)));
  }
  return { t: Int32Array.from(ts), f: Int16Array.from(fs), frames };
}

function spec(t, re, im, win, x) {
  const s = t * HOP;
  for (let i = 0; i < N; i++) {
    re[i] = (x[s + i] || 0) * win[i];
    im[i] = 0;
  }
  fft(re, im);
}

/** Amprentele: perechi de vârfuri apropiate → {h (număr), t (cadrul primului vârf)}, sortate după h. */
export function fingerprints(pk, fan = 6) {
  const n = pk.t.length;
  const hs = [];
  const tt = [];
  for (let i = 0; i < n; i++) {
    let used = 0;
    for (let j = i + 1; j < n && used < fan; j++) {
      const dt = pk.t[j] - pk.t[i];
      if (dt <= 0) continue;
      if (dt > DT_MAX) break;
      const df = pk.f[j] - pk.f[i];
      if (Math.abs(df) > DF_MAX) continue;
      hs.push(((pk.f[i] << 14) | (pk.f[j] << 6) | dt) >>> 0);
      tt.push(pk.t[i]);
      used++;
    }
  }
  const idx = Array.from({ length: hs.length }, (_, i) => i).sort((a, b) => hs[a] - hs[b] || tt[a] - tt[b]);
  return { h: Uint32Array.from(idx, (i) => hs[i]), t: Int32Array.from(idx, (i) => tt[i]) };
}

/**
 * Unde se regăsește varianta editată în brut: pe ferestre de 0,5 s din editat, decalajul cel mai des (editat − brut,
 * în cadre) și câte amprente îl susțin. Întoarce [{e (cadrul ferestrei), off, n}] (off = null dacă nimic sigur).
 */
export function matchWindows(fpRaw, fpEd, edFrames, { win = Math.round(AL_FPS), hop = Math.round(AL_FPS / 2), minVotes = 8 } = {}) {
  // pentru fiecare amprentă din editat: decalajele posibile (fără amprentele foarte dese, care nu spun nimic)
  const byWin = new Map();
  const H = fpRaw.h;
  const lower = (v) => {
    let lo = 0;
    let hi = H.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (H[m] < v) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  for (let i = 0; i < fpEd.h.length; i++) {
    const v = fpEd.h[i];
    const a = lower(v);
    let b = a;
    while (b < H.length && H[b] === v) b++;
    if (b === a || b - a > 20) continue;
    const te = fpEd.t[i];
    const w0 = Math.floor(te / hop);
    for (let k = a; k < b; k++) {
      const off = te - fpRaw.t[k];
      for (let w = Math.max(0, w0 - Math.ceil(win / hop) + 1); w <= w0; w++) {
        let m = byWin.get(w);
        if (!m) byWin.set(w, (m = new Map()));
        m.set(off, (m.get(off) || 0) + 1);
      }
    }
  }
  const out = [];
  const nW = Math.ceil(edFrames / hop);
  for (let w = 0; w < nW; w++) {
    const m = byWin.get(w);
    let best = null;
    let bestN = 0;
    if (m)
      for (const [off, c] of m) {
        const n = c + (m.get(off - 1) || 0) + (m.get(off + 1) || 0);
        if (n > bestN) {
          bestN = n;
          best = off;
        }
      }
    out.push({ e: w * hop, off: bestN >= minVotes ? best : null, n: bestN });
  }
  return out;
}

/**
 * Bucățile potrivite: ferestrele vecine cu același decalaj (±2 cadre) se unesc. O bucată prea scurtă (sub
 * `minLen` ferestre) e îndoielnică și se lasă deoparte; un ocol scurt care revine la același decalaj se sare.
 * [{e0, e1, off}] în cadre (din editat).
 */
export function segmentsOf(wins, { hop = Math.round(AL_FPS / 2), minLen = 2, detour = Math.round(AL_FPS * 4) } = {}) {
  const segs = [];
  let cur = null;
  for (const w of wins) {
    if (w.off == null) {
      if (cur) segs.push(cur);
      cur = null;
      continue;
    }
    if (cur && Math.abs(w.off - cur.off) <= 2) {
      cur.e1 = w.e + hop;
      cur.n++;
    } else {
      if (cur) segs.push(cur);
      cur = { e0: w.e, e1: w.e + hop, off: w.off, n: 1 };
    }
  }
  if (cur) segs.push(cur);
  // bucățile cu același decalaj, despărțite doar de o liniște scurtă, sunt una singură
  const merged = [];
  for (const s of segs.filter((q) => q.n >= minLen)) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(s.off - last.off) <= 2 && s.e0 - last.e1 <= hop * 6) {
      last.e1 = s.e1;
      last.n += s.n;
    } else merged.push({ ...s });
  }
  // un ocol scurt (sub `detour` cadre) după care decalajul revine la cel dinainte: acolo nu s-a tăiat nimic (același
  // decalaj = aceeași lungime), doar o bucată care sună la fel ca alta (o frază repetată) a tras potrivirea în altă parte
  const out = [];
  for (let i = 0; i < merged.length; i++) {
    const s = { ...merged[i] };
    for (let j = i + 1; j < merged.length && merged[j].e0 - s.e1 <= detour; j++) {
      if (Math.abs(merged[j].off - s.off) <= 2) {
        s.e1 = merged[j].e1;
        s.n += merged[j].n;
        i = j;
        j = i;
      }
    }
    out.push(s);
  }
  return out;
}

/** Decalajul exact (eșantioane) al unei bucăți, prin corelare în jurul celui găsit din amprente (±`span` eșantioane). */
export function refineOffset(raw, ed, eStart, eLen, off, span = HOP * 2) {
  const L = Math.min(eLen, AL_RATE * 4);
  if (L < 1000) return off;
  const e0 = eStart + Math.floor((eLen - L) / 2);
  let best = off;
  let bestV = -Infinity;
  for (let d = -span; d <= span; d += 4) {
    let v = 0;
    const r0 = e0 - (off + d);
    if (r0 < 0 || r0 + L > raw.length) continue;
    for (let i = 0; i < L; i += 2) v += ed[e0 + i] * raw[r0 + i];
    if (v > bestV) {
      bestV = v;
      best = off + d;
    }
  }
  // apoi eșantion cu eșantion în jurul celui mai bun
  const coarse = best;
  for (let d = -4; d <= 4; d++) {
    let v = 0;
    const r0 = e0 - (coarse + d);
    if (r0 < 0 || r0 + L > raw.length) continue;
    for (let i = 0; i < L; i++) v += ed[e0 + i] * raw[r0 + i];
    if (v > bestV) {
      bestV = v;
      best = coarse + d;
    }
  }
  return best;
}

/**
 * Brutul ↔ editatul, complet. `raw`, `ed` = sunetul la 16 kHz mono. Întoarce:
 *  - kept: [{ra, rb, ea, eb}] (secunde) — bucățile din brut care au rămas, cu locul lor în editat, în ordinea din brut;
 *  - cuts: [{a, b, kept, removed}] (secunde, în brut) — între două bucăți rămase: cât era în brut (a…b), cât a
 *    rămas în editat (`kept`, de ex. o pauză scurtată) și cât s-a tăiat (`removed`);
 *  - added: [{a, b}] (secunde, în editat) — ce nu vine din brut (muzică, cortine, jingle-uri);
 *  - reused: [{ra, rb, ea, eb}] — bucăți din brut puse încă o dată în altă parte (de ex. o frază în introducere);
 *  - coverage: cât din editat s-a regăsit (0…1).
 * Bucățile găsite din amprente se verifică pe sunet (`corrAt` ≥ `MIN_CORR`), iar tăieturile se socotesc doar pe firul
 * principal (`mainChain`).
 */
export async function alignPair(raw, ed, tick = async () => {}) {
  const pr = await spectralPeaks(raw, (f) => tick(f * 0.4));
  const pe = await spectralPeaks(ed, (f) => tick(0.4 + f * 0.4));
  const fr = fingerprints(pr);
  const fe = fingerprints(pe);
  await tick(0.85);
  const wins = matchWindows(fr, fe, pe.frames);
  const segs = segmentsOf(wins);
  await tick(0.9);
  // decalajul exact al fiecărei bucăți (eșantioane), apoi granițele între bucăți
  const rawDur = raw.length / AL_RATE;
  const parts = segs
    .map((s) => {
      const off = refineOffset(raw, ed, s.e0 * HOP, (s.e1 - s.e0) * HOP, s.off * HOP);
      // potrivirea din amprente se verifică pe sunetul însuși: o potrivire întâmplătoare (în muzica de la început, de
      // ex.) are corelația mică (pe emisiunea adevărată: 0,09–0,36, față de 0,94–0,99 la bucățile adevărate)
      const q = corrAt(raw, ed, s.e0 * HOP, (s.e1 - s.e0) * HOP, off);
      return { ea: (s.e0 * HOP) / AL_RATE, eb: Math.min(ed.length, s.e1 * HOP + N) / AL_RATE, off: off / AL_RATE, q };
    })
    .filter((p) => p.q >= MIN_CORR || p.eb - p.ea >= 8);
  // capetele: o bucată ține cât timp editatul seamănă cu brutul la decalajul ei (pe ferestre de 10 ms), dar nu iese
  // din brut (înainte de începutul lui sau după sfârșit)
  // În doi pași: întâi fiecare bucată se strânge până unde chiar se potrivește (marginile din amprente sunt cu până la
  // ~1 s prea largi), apoi se întinde în afară, până la marginile deja strânse ale vecinelor.
  for (const p of parts) {
    p.ea = extendEdge(raw, ed, p.off, p.ea, -1, p.ea);
    p.eb = extendEdge(raw, ed, p.off, p.eb, +1, p.eb);
  }
  const inner = parts.map((p) => [p.ea, p.eb]);
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    p.ea = Math.max(p.off, extendEdge(raw, ed, p.off, p.ea, -1, i > 0 ? inner[i - 1][1] : 0));
    p.eb = Math.min(p.off + rawDur, extendEdge(raw, ed, p.off, p.eb, +1, i + 1 < parts.length ? inner[i + 1][0] : ed.length / AL_RATE));
  }
  const all = parts.map((p) => ({ ra: Math.max(0, p.ea - p.off), rb: Math.min(rawDur, p.eb - p.off), ea: p.ea, eb: p.eb })).filter((k) => k.rb - k.ra > 0.2);
  // firul principal: bucățile în aceeași ordine și în brut, și în editat (cel mai lung șir); celelalte sunt bucăți din
  // brut folosite încă o dată (de ex. o frază pusă și în introducere) și nu spun nimic despre ce s-a tăiat
  const chain = mainChain(all);
  const kept = all.filter((k) => chain.has(k));
  const reused = all.filter((k) => !chain.has(k));
  const byRaw = [...kept].sort((a, b) => a.ra - b.ra);
  // între două bucăți rămase: în brut era `b - a`, în editat a rămas `kept` (liniștea / pauza scurtată; marginile
  // de liniște nu se pot potrivi când sub vorbire e muzică). S-a tăiat diferența.
  const cuts = [];
  const added = [];
  for (let i = 1; i < byRaw.length; i++) {
    const p = byRaw[i - 1];
    const q = byRaw[i];
    const rawGap = q.ra - p.rb;
    const edGap = q.ea >= p.eb ? q.ea - p.eb : null; // null = bucățile nu sunt în aceeași ordine în editat
    if (edGap == null) continue;
    if (rawGap - edGap >= 0.04) cuts.push({ a: p.rb, b: q.ra, kept: Math.max(0, edGap), removed: rawGap - edGap });
    else if (edGap - rawGap >= 0.3) added.push({ a: p.eb, b: q.ea }); // ceva pus între ele (un jingle)
  }
  const byEd = [...kept].sort((a, b) => a.ea - b.ea);
  const edDur = ed.length / AL_RATE;
  if (byEd.length && byEd[0].ea >= 0.3) added.unshift({ a: 0, b: byEd[0].ea });
  if (byEd.length && edDur - byEd[byEd.length - 1].eb >= 0.3) added.push({ a: byEd[byEd.length - 1].eb, b: edDur });
  if (!byEd.length) added.push({ a: 0, b: edDur });
  const coverage = byEd.reduce((s2, k) => s2 + (k.eb - k.ea), 0) / Math.max(1e-9, edDur);
  await tick(1);
  return { kept: byRaw, cuts, added, reused, coverage, rawDur, edDur };
}

/** Sub cât de asemănătoare (corelația pe sunet) o bucată găsită din amprente e lăsată deoparte. */
export const MIN_CORR = 0.5;

/**
 * Cât de bine se potrivește editatul cu brutul la decalajul `off` (eșantioane), pe bucata [eStart, eStart + eLen):
 * corelația normalizată pe mijlocul ei (cel mult 4 s), cea mai bună din trei bucăți de câte o secundă.
 */
export function corrAt(raw, ed, eStart, eLen, off) {
  const L = Math.min(eLen, AL_RATE * 4);
  if (L < 400) return 0;
  const e0 = eStart + Math.floor((eLen - L) / 2);
  const W = Math.min(L, AL_RATE);
  let best = 0;
  for (const s of [0, Math.floor((L - W) / 2), L - W]) {
    let xy = 0;
    let xx = 0;
    let yy = 0;
    const r0 = e0 + s - off;
    if (r0 < 0 || r0 + W > raw.length || e0 + s + W > ed.length) continue;
    for (let i = 0; i < W; i++) {
      const p = ed[e0 + s + i];
      const q = raw[r0 + i];
      xy += p * q;
      xx += p * p;
      yy += q * q;
    }
    if (xx < 1e-9 || yy < 1e-9) continue;
    best = Math.max(best, xy / Math.sqrt(xx * yy));
  }
  return best;
}

/**
 * Firul principal: dintre bucățile potrivite ({ra, rb, ea, eb}), cel mai lung șir (după durată) care merge înainte
 * și în brut, și în editat (o suprapunere de cel mult 0,3 s e iertată). Întoarce mulțimea lor.
 */
export function mainChain(parts) {
  const p = [...parts].sort((a, b) => a.ea - b.ea || a.ra - b.ra);
  const n = p.length;
  const best = new Float64Array(n);
  const prev = new Int32Array(n).fill(-1);
  let top = -1;
  for (let i = 0; i < n; i++) {
    const len = p[i].eb - p[i].ea;
    best[i] = len;
    for (let j = 0; j < i; j++) {
      if (p[j].eb <= p[i].ea + 0.3 && p[j].rb <= p[i].ra + 0.3 && p[j].ra < p[i].ra && best[j] + len > best[i]) {
        best[i] = best[j] + len;
        prev[i] = j;
      }
    }
    if (top < 0 || best[i] > best[top]) top = i;
  }
  const set = new Set();
  for (let i = top; i >= 0; i = prev[i]) set.add(p[i]);
  return set;
}

/**
 * Mută capătul unei bucăți (`t`, secunde în editat) cât timp editatul încă seamănă cu brutul la decalajul `off`:
 * pe ferestre de 10 ms, corelația normalizată ≥ 0,6 (sau ambele liniștite). Nu trece de `limit`.
 */
export function extendEdge(raw, ed, off, t, dir, limit) {
  const W = 160;
  const offS = Math.round(off * AL_RATE);
  let e = Math.round(t * AL_RATE);
  const lim = Math.round(limit * AL_RATE);
  const similar = (e0) => {
    const r0 = e0 - offS;
    if (r0 < 0 || r0 + W > raw.length || e0 < 0 || e0 + W > ed.length) return false;
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < W; i++) {
      const p = ed[e0 + i];
      const q = raw[r0 + i];
      xy += p * q;
      xx += p * p;
      yy += q * q;
    }
    if (xx < 1e-7 && yy < 1e-7) return true; // amândouă în liniște
    if (xx < 1e-9 || yy < 1e-9) return false;
    return xy / Math.sqrt(xx * yy) >= 0.6;
  };
  // întâi înapoi în bucată, până unde chiar se potrivește (amprentele au o margine de ±0,3 s): trei ferestre la rând
  // (30 ms), ca o fereastră care seamănă întâmplător (o notă din muzică peste o silabă) să nu fie luată drept început
  const at = (q) => (dir < 0 ? q : q - W);
  const sure = (q) => similar(at(q)) && similar(at(q - dir * W)) && similar(at(q - 2 * dir * W));
  // (ferestrele amprentelor au 1 s, deci o bucată poate începe cu până la ~1 s înaintea locului adevărat: cel mult 1,2 s)
  let guard = 0;
  while (guard++ < 120 && !sure(e)) e -= dir * W;
  // apoi în afară, cât timp se potrivește
  guard = 0;
  while (guard++ < 400) {
    const next = dir < 0 ? e - W : e;
    if (dir < 0 ? next < lim : next + W > lim) break;
    if (!similar(next)) break;
    e += dir * W;
  }
  return e / AL_RATE;
}
