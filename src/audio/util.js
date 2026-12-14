// Funcții mici, folosite peste tot.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const dbToGain = (db) => (db <= -96 ? 0 : Math.pow(10, db / 20));

export const gainToDb = (g) => (g <= 0 ? -Infinity : 20 * Math.log10(g));

/** 83.456 s -> "01:23.456" (sau "1:01:23.456" peste o oră) */
export function formatTime(sec, withMs = true) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const totalMs = Math.round(sec * 1000);
  const ms = totalMs % 1000;
  const s = Math.floor(totalMs / 1000) % 60;
  const m = Math.floor(totalMs / 60000) % 60;
  const h = Math.floor(totalMs / 3600000);
  const pad = (n, w = 2) => String(n).padStart(w, '0');
  const base = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
  return withMs ? `${base}.${pad(ms, 3)}` : base;
}

/** Ponderile stânga/dreapta pentru panoramare, identice cu StereoPannerNode din Web Audio. */
export function panWeights(pan) {
  const p = clamp(pan, -1, 1);
  return {
    p,
    cosL: p <= 0 ? Math.cos((p + 1) * Math.PI / 2) : Math.cos(p * Math.PI / 2),
    sinR: p <= 0 ? Math.sin((p + 1) * Math.PI / 2) : Math.sin(p * Math.PI / 2),
  };
}

export const yieldToUi = () => new Promise((r) => setTimeout(r, 0));

/** Volumul în procente (100% = neschimbat, 200% = dublu, adică +6 dB). */
export const dbToPct = (db) => Math.round(dbToGain(db) * 100);
export const pctToDb = (pct) => (pct > 0 ? 20 * Math.log10(pct / 100) : -120);
