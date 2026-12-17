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

/**
 * Lasă fereastra să respire doar din când în când (1.50): după cel puțin `ms` de lucru, o pauză scurtă prin
 * MessageChannel (setTimeout(0) are o așteptare minimă de 4 ms în Chromium, care la mii de bucăți adună secunde).
 * Întoarce o funcție de chemat des, în bucle; de cele mai multe ori nu așteaptă deloc.
 */
export function makeYield(ms = 12) {
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let last = now();
  // dacă fereastra are nevoie de mult timp ca să se redeseneze (calculator fără placă video), lucrăm bucăți mai
  // lungi între pauze: cel mult un sfert din timp merge pe desenat, ca lucrul să nu se lungească de câteva ori
  let slice = ms;
  const mc = typeof MessageChannel !== 'undefined' ? new MessageChannel() : null;
  const waiting = [];
  if (mc) {
    mc.port1.onmessage = () => {
      const r = waiting.shift();
      if (r) r();
    };
  }
  const fn = async () => {
    const t0 = now();
    if (t0 - last < slice) return;
    await new Promise((r) => {
      if (!mc) return setTimeout(r, 0);
      waiting.push(r);
      mc.port2.postMessage(0);
    });
    last = now();
    slice = Math.min(150, Math.max(ms, 3 * (last - t0)));
  };
  fn.close = () => {
    if (mc) {
      mc.port1.close();
      mc.port2.close();
    }
  };
  return fn;
}

/** Volumul în procente (100% = neschimbat, 200% = dublu, adică +6 dB). */
export const dbToPct = (db) => Math.round(dbToGain(db) * 100);
export const pctToDb = (pct) => (pct > 0 ? 20 * Math.log10(pct / 100) : -120);
