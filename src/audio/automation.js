// Automatizarea volumului pe pistă („volume envelope”, ca în Cool Edit).
// O pistă poate avea puncte {t: secunde pe linia timpului, g: câștig (1 = 100%, 0.5 = 50%)}.
// Între puncte, câștigul trece în linie dreaptă (la fel ca linearRampToValueAtTime din Web Audio),
// așa că redarea și exportul sună identic.

export const ENV_MAX = 2; // 200%

export const hasEnvelope = (track) => Array.isArray(track.envelope) && track.envelope.length > 0;

/** Câștigul automatizării la timpul t (secunde). */
export function envGainAt(env, t) {
  if (!env || !env.length) return 1;
  if (t <= env[0].t) return env[0].g;
  const last = env[env.length - 1];
  if (t >= last.t) return last.g;
  let lo = 0;
  let hi = env.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (env[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = env[lo];
  const b = env[hi];
  const span = b.t - a.t;
  return span > 0 ? a.g + ((b.g - a.g) * (t - a.t)) / span : b.g;
}

/** Câștigul pentru fiecare cadru al unui bloc (pentru mixerul de export). */
export function envBlock(env, startFrame, frames, sr, out) {
  for (let i = 0; i < frames; i++) out[i] = envGainAt(env, (startFrame + i) / sr);
  return out;
}

/** Programează automatizarea pe un AudioParam: `from` = poziția pe linia timpului, t0 = momentul de start. */
export function scheduleTrackEnvelope(param, env, from, t0, until = Infinity) {
  param.setValueAtTime(envGainAt(env, from), t0);
  for (const p of env) {
    if (p.t <= from) continue;
    param.linearRampToValueAtTime(p.g, t0 + (p.t - from));
    if (p.t > until) break;
  }
}

/** Ține punctele în ordine și în limite. */
export function normalizeEnvelope(env) {
  return env
    .map((p) => ({ t: Math.max(0, +p.t || 0), g: Math.min(ENV_MAX, Math.max(0, +p.g || 0)) }))
    .sort((a, b) => a.t - b.t);
}

export const gainLabel = (g) => {
  const pct = Math.round(g * 100);
  const db = g > 0 ? 20 * Math.log10(g) : -Infinity;
  return `${pct}%  (${isFinite(db) ? (db > 0 ? '+' : '') + db.toFixed(1).replace('-', '−') + ' dB' : '−∞ dB'})`;
};

/**
 * Volumul desenat merge cu clipul (1.15, cerut ca în Cool Edit, unde volumul ține de bucata de sunet).
 * Când muți un clip, punctele aflate sub el (între `a` și `b`, locul vechi) se mută cu `shift` secunde,
 * eventual pe altă pistă. Ca forma să rămână exact aceeași, la capetele clipului se pun puncte cu valoarea de
 * acolo; în locul vechi și în jurul locului nou se adaugă (doar dacă e nevoie) câte un punct „de pază”, ca
 * volumul din afara clipului să rămână neschimbat. Punctele care erau deja sub locul nou se înlocuiesc.
 * srcEnv = automatizarea pistei de unde pleacă clipul; dstEnv = a pistei unde ajunge (null = aceeași pistă).
 * Întoarce { src, dst } (puncte noi, sortate) sau null dacă sub clip nu era niciun punct.
 */
export function carryEnvelope(srcEnv, dstEnv, a, b, shift) {
  const EPS = 0.002;
  const src = srcEnv || [];
  const isIn = (p, lo, hi) => p.t >= lo - 1e-9 && p.t <= hi + 1e-9;
  const inside = src.filter((p) => isIn(p, a, b));
  if (!inside.length || Math.abs(shift) < 1e-9) return null;
  const na = a + shift;
  const nb = b + shift;
  const carried = [{ t: na, g: envGainAt(src, a) }, ...inside.filter((p) => p.t > a + 1e-9 && p.t < b - 1e-9).map((p) => ({ t: p.t + shift, g: p.g })), { t: nb, g: envGainAt(src, b) }];
  const sort = (env) => env.sort((p, q) => p.t - q.t);
  // pune un punct la t, cu volumul din ref, dacă în env volumul de acolo ar fi altul
  const guard = (env, ref, t) => {
    if (t < 0) return env;
    const want = envGainAt(ref, t);
    if (Math.abs(envGainAt(env, t) - want) > 1e-4) {
      env.push({ t, g: want });
      sort(env);
    }
    return env;
  };
  // pista de plecare, fără punctele clipului; afară volumul rămâne ca înainte
  let rest = sort(src.filter((p) => !isIn(p, a, b)));
  rest = guard(guard(rest, src, a - EPS), src, b + EPS);
  const base = dstEnv ? dstEnv.slice() : rest;
  const dst = sort([...base.filter((p) => !isIn(p, na - EPS / 2, nb + EPS / 2)), ...carried]);
  guard(guard(dst, base, na - EPS), base, nb + EPS);
  return dstEnv ? { src: rest, dst } : { src: dst, dst };
}
