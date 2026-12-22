// Unda înregistrării, desenată în timp real (1.15, „ca în Cool Edit”): din vârfurile pe care le strânge
// recorder-ul (recorder.peaks: min / max pe blocuri de PEAK_BLOCK cadre), fără să aștepte oprirea.

import { PEAK_BLOCK } from '../audio/recorder.js';

/**
 * Desenează vârfurile pk = {min, max} începând de la x0 (pixeli), cu `fpp` cadre ale înregistrării pe pixel,
 * în banda [y, y + h]. Desenează doar ce încape între 0 și w.
 */
export function drawLivePeaks(ctx, pk, { x0, fpp, w, y, h, color, vzoom = 1 }) {
  const n = pk && pk.min ? pk.min.length : 0;
  if (!n || !(fpp > 0)) return;
  const mid = y + h / 2;
  const half = (h / 2) * 0.92;
  const bpp = fpp / PEAK_BLOCK; // blocuri pe pixel
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(w, Math.ceil(x0 + n / bpp));
  ctx.fillStyle = color;
  for (let px = xa; px < xb; px++) {
    const b0 = Math.max(0, Math.floor((px - x0) * bpp));
    const b1 = Math.max(b0 + 1, Math.floor((px + 1 - x0) * bpp));
    let mn = 0;
    let mx = 0;
    for (let b = b0; b < b1 && b < n; b++) {
      if (pk.min[b] < mn) mn = pk.min[b];
      if (pk.max[b] > mx) mx = pk.max[b];
    }
    const top = mid - Math.min(1, mx * vzoom) * half;
    const bot = mid - Math.max(-1, mn * vzoom) * half;
    ctx.fillRect(px, top, 1, Math.max(1, bot - top));
  }
}

/**
 * Fereastra de timp pentru o înregistrare nouă (1.51, ca în Cool Edit Pro): lățime fixă (`secs`, implicit 20 s), fără
 * să se strângă; când capătul ajunge la 85 % din lățime, unda se derulează odată cu el. `start` e pe pixeli întregi
 * (multiplu de cadre pe pixel), ca fiecare coloană să arate mereu aceeași bucată de sunet: unda alunecă, nu „tremură”.
 * Înainte (până la 1.50) fereastra creștea de la 10 s la 2 minute, iar unda se strângea tot timpul.
 */
export function liveWindow(frames, sr, W = 1000, secs = 20) {
  const win = secs * sr;
  const fpp = win / Math.max(1, W);
  const lead = win * 0.85;
  const start = frames > lead ? Math.floor((frames - lead) / fpp) * fpp : 0;
  return { start, win, fpp };
}
