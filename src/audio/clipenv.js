// Volumul și panoramarea desenate pe fiecare clip, ca în Cool Edit Pro (1.16, cerut pe 11 nov 2026: „sistemul de
// automatizare exact ca în Cool Edit Pro”). Linia verde de volum stă sus pe clip (100%), linia albastră de
// panoramare la mijloc (sus = stânga, jos = dreapta); punctele se pun cu click pe linie și se scot trăgându-le
// afară din clip.
//
// Punctele țin de sunet, nu de locul de pe pistă: `t` = secunde în fișierul-sursă al clipului. Așa, liniile merg
// cu clipul când îl muți, rămân pe aceeași bucată de sunet când îl scurtezi de margini și se împart singure când
// îl tai (ambele bucăți păstrează toate punctele; fiecare arată doar partea ei).
//   clip.volEnv = [{ t, v }]  v = câștig 0…1 (1 = 100%, sus)
//   clip.panEnv = [{ t, v }]  v = −1 (stânga, sus) … 0 (centru) … 1 (dreapta, jos)
//   clip.envSpline = true     liniile trec rotunjit prin puncte (ca „Use spline curves” din Cool Edit)
// Între puncte, valoarea trece în linie dreaptă (ca linearRampToValueAtTime); curbele rotunjite se transformă
// întâi în multe puncte apropiate. Astfel redarea (player.js) și exportul (mixer.js) sună identic.

export const VOL_MAX = 1; // linia verde: sus = 100% (ca în Cool Edit); peste 100% rămân volumul clipului și al pistei
export const SPLINE_STEP = 0.02; // secunde între punctele curbei rotunjite

export const hasClipVol = (c) => !!(c && Array.isArray(c.volEnv) && c.volEnv.length);
export const hasClipPan = (c) => !!(c && Array.isArray(c.panEnv) && c.panEnv.length);
export const defaultOf = (kind) => (kind === 'pan' ? 0 : 1);
export const limitsOf = (kind) => (kind === 'pan' ? [-1, 1] : [0, VOL_MAX]);
export const envOf = (clip, kind) => (kind === 'pan' ? clip.panEnv : clip.volEnv) || [];

/** Valoarea liniei la `t` (secunde în sursă): între puncte în linie dreaptă, în afara lor ca la capăt. */
export function valueAt(pts, t, def = 1) {
  if (!pts || !pts.length) return def;
  if (t <= pts[0].t) return pts[0].v;
  const last = pts[pts.length - 1];
  if (t >= last.t) return last.v;
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const span = b.t - a.t;
  return span > 0 ? a.v + ((b.v - a.v) * (t - a.t)) / span : b.v;
}

/** Punctele în ordine, fără dubluri de timp, în limitele liniei. */
export function normalizeClipEnv(pts, kind = 'vol') {
  const [lo, hi] = limitsOf(kind);
  const out = (pts || [])
    .filter((p) => p && isFinite(p.t) && isFinite(p.v))
    .map((p) => ({ t: Math.max(0, Math.round(p.t * 1e6) / 1e6), v: Math.min(hi, Math.max(lo, Math.round(p.v * 1e4) / 1e4)) }))
    .sort((a, b) => a.t - b.t);
  return out.filter((p, i) => i === 0 || p.t - out[i - 1].t > 1e-6);
}

/**
 * Curba rotunjită (interpolare cubică monotonă, Fritsch–Carlson): trece prin toate punctele și nu iese din
 * intervalul dintre două puncte vecine, deci nu trece niciodată de 100% și nici de capetele panoramării.
 */
export function splinePoints(pts, step = SPLINE_STEP) {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const d = [];
  const m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1].v - pts[i].v) / Math.max(1e-9, pts[i + 1].t - pts[i].t));
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  const out = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const hh = p1.t - p0.t;
    const steps = Math.max(1, Math.ceil(hh / step));
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
      const h10 = u ** 3 - 2 * u ** 2 + u;
      const h01 = -2 * u ** 3 + 3 * u ** 2;
      const h11 = u ** 3 - u ** 2;
      const v = h00 * p0.v + h10 * hh * m[i] + h01 * p1.v + h11 * hh * m[i + 1];
      const lo = Math.min(p0.v, p1.v);
      const hi = Math.max(p0.v, p1.v);
      out.push({ t: p0.t + u * hh, v: Math.min(hi, Math.max(lo, v)) });
    }
  }
  out.push({ ...pts[n - 1] });
  return out;
}

// curba rotunjită se calculează o dată pentru fiecare formă a liniei (cheia = punctele)
const cache = new WeakMap();
/** Punctele folosite la redare / export / desen: cele puse de om sau, cu „spline”, curba rotunjită. */
export function effectiveEnv(clip, kind) {
  const pts = envOf(clip, kind);
  if (!clip.envSpline || pts.length < 3) return pts;
  let c = cache.get(clip);
  if (!c) cache.set(clip, (c = {}));
  const key = JSON.stringify(pts);
  if (!c[kind] || c[kind].key !== key) c[kind] = { key, pts: splinePoints(pts) };
  return c[kind].pts;
}

/** Valorile liniei pentru `frames` cadre, de la secunda `srcStart` a sursei (mixerul de export). */
export function clipEnvBlock(pts, def, srcStart, frames, sr, out) {
  if (!pts.length) return out.fill(def, 0, frames);
  let j = 0;
  for (let i = 0; i < frames; i++) {
    const t = srcStart + i / sr;
    while (j < pts.length && pts[j].t <= t) j++;
    if (j === 0) out[i] = pts[0].v;
    else if (j >= pts.length) out[i] = pts[pts.length - 1].v;
    else {
      const a = pts[j - 1];
      const b = pts[j];
      const span = b.t - a.t;
      out[i] = span > 0 ? a.v + ((b.v - a.v) * (t - a.t)) / span : b.v;
    }
  }
  return out;
}

/**
 * Programează linia pe un AudioParam (redarea): `srcFrom` = secunda din sursă care se aude la momentul `when`,
 * `srcUntil` = până unde se aude clipul.
 */
export function scheduleClipEnv(param, pts, def, srcFrom, when, srcUntil = Infinity) {
  param.setValueAtTime(valueAt(pts, srcFrom, def), when);
  for (const p of pts) {
    if (p.t <= srcFrom) continue;
    param.linearRampToValueAtTime(p.v, when + (p.t - srcFrom));
    if (p.t > srcUntil) break;
  }
}

/** Panoramarea ca StereoPannerNode (intrare stereo): câștigurile pentru valoarea p. */
export function panPair(p) {
  const x = p <= 0 ? ((p + 1) * Math.PI) / 2 : (p * Math.PI) / 2;
  return { p, c: Math.cos(x), s: Math.sin(x) };
}

/**
 * Proiectele de dinainte de 1.16 aveau o singură linie de volum pe pistă (până la 200%). Linia trece pe clipurile
 * de sub ea, cu același sunet: punctele din dreptul fiecărui clip (plus câte unul la capetele lui) devin puncte ale
 * clipului; ce trecea de 100% intră în volumul clipului (iar linia se împarte la același număr).
 * `gainAt(env, t)` = valoarea liniei vechi (envGainAt). Întoarce câte clipuri au primit puncte.
 */
export function migrateTrackEnvelopes(project, gainAt) {
  let n = 0;
  for (const track of project.tracks || []) {
    const env = Array.isArray(track.envelope) ? track.envelope : [];
    if (env.length) {
      for (const clip of track.clips) {
        const a = clip.start;
        const b = clip.start + clip.duration;
        const at = (t) => gainAt(env, t);
        const pts = [{ t: a, g: at(a) }, ...env.filter((p) => p.t > a && p.t < b).map((p) => ({ t: p.t, g: p.g })), { t: b, g: at(b) }];
        if (pts.every((p) => Math.abs(p.g - 1) < 1e-6) && !hasClipVol(clip)) continue;
        const max = Math.max(...pts.map((p) => p.g));
        let scale = 1;
        if (max > VOL_MAX) {
          scale = max;
          clip.gainDb = (clip.gainDb || 0) + 20 * Math.log10(max);
        }
        const old = clip.volEnv || [];
        const toSrc = (t) => clip.offset + (t - clip.start);
        // dacă clipul avea deja linia lui, cele două se înmulțesc
        const times = [...new Set([...pts.map((p) => toSrc(p.t)), ...old.map((p) => p.t).filter((t) => t >= clip.offset && t <= clip.offset + clip.duration)])].sort((x, y) => x - y);
        clip.volEnv = normalizeClipEnv(
          times.map((t) => ({ t, v: (at(clip.start + (t - clip.offset)) / scale) * valueAt(old, t, 1) })),
          'vol',
        );
        n++;
      }
    }
    delete track.envelope;
    delete track.showEnv;
  }
  return n;
}

/**
 * Ducking-ul „înghețat” (din 1.7 mergea pe linia pistei): curba de coborâre (puncte {t pe pistă, g}) se înmulțește
 * cu linia fiecărui clip de pe pistă. Întoarce numărul de puncte puse.
 */
export function bakeCurveIntoClips(track, curve, gainAt) {
  let count = 0;
  for (const clip of track.clips) {
    const a = clip.start;
    const b = clip.start + clip.duration;
    const inside = curve.filter((p) => p.t > a && p.t < b);
    if (!inside.length && Math.abs(gainAt(curve, a) - 1) < 1e-6 && Math.abs(gainAt(curve, b) - 1) < 1e-6) continue;
    const old = clip.volEnv || [];
    const toSrc = (t) => clip.offset + (t - clip.start);
    const toLine = (s) => clip.start + (s - clip.offset);
    const times = [...new Set([toSrc(a), ...inside.map((p) => toSrc(p.t)), toSrc(b), ...old.map((p) => p.t).filter((t) => t > clip.offset && t < clip.offset + clip.duration)])].sort((x, y) => x - y);
    clip.volEnv = normalizeClipEnv(
      times.map((s) => ({ t: s, v: Math.min(VOL_MAX, gainAt(curve, toLine(s))) * valueAt(old, s, 1) })),
      'vol',
    );
    count += clip.volEnv.length;
  }
  return count;
}

export const panLabelParts = (p) => (Math.abs(p) < 0.005 ? ['C', 0] : p < 0 ? ['L', Math.round(-p * 100)] : ['R', Math.round(p * 100)]);
