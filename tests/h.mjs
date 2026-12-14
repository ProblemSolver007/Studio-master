// Mica unealtă de testare (fără biblioteci): test(), eq(), ok(), near(), rejects().
// Fiecare fișier tests/*.test.mjs o importă și înregistrează teste; tests/run-unit.mjs le rulează pe toate.
export const registry = [];
let current = '';
export const group = (name) => { current = name; };
export const test = (name, fn) => registry.push({ group: current, name, fn });
export function ok(c, m) { if (!c) throw new Error(m || 'condiția e falsă'); }
export function eq(a, b, m) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${m || 'diferit'}: ${x} != ${y}`);
}
export function near(a, b, tol = 1e-6, m) {
  if (!(Math.abs(a - b) <= tol)) throw new Error(`${m || 'nu e aproape'}: ${a} vs ${b} (±${tol})`);
}
export async function rejects(fn, m) {
  try { await fn(); } catch { return; }
  throw new Error(m || 'trebuia să arunce o eroare');
}

// ---------- sunete făcute pe loc (nimic din fișierele proprietarului) ----------
export const SR = 44100;
/** Generator pseudo-aleator repetabil (mulberry32). */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function sine(freq, sec, { sr = SR, amp = 0.5, phase = 0 } = {}) {
  const n = Math.round(sec * sr), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = amp * Math.sin(2 * Math.PI * freq * i / sr + phase);
  return y;
}
export function whiteNoise(sec, { sr = SR, amp = 0.3, seed = 7 } = {}) {
  const r = rng(seed), n = Math.round(sec * sr), y = new Float32Array(n);
  for (let i = 0; i < n; i++) y[i] = amp * (2 * r() - 1);
  return y;
}
export const rms = (x, a = 0, b = x.length) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return Math.sqrt(s / Math.max(1, b - a)); };
export const peakOf = (x) => { let p = 0; for (let i = 0; i < x.length; i++) { const v = Math.abs(x[i]); if (v > p) p = v; } return p; };
export const db = (v) => 20 * Math.log10(Math.max(v, 1e-12));
export const finite = (x) => { for (let i = 0; i < x.length; i++) if (!Number.isFinite(x[i])) return false; return true; };
/** Frecvența dominantă, prin trecerile prin zero (bun pentru sinusuri curate). */
export function zeroCrossFreq(x, sr = SR) {
  let c = 0;
  for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0 && x[i] >= 0)) c++;
  return c * sr / x.length;
}
/** Puterea la o frecvență (un singur bin Goertzel), relativ la RMS. */
export function toneLevel(x, freq, sr = SR) {
  const w = 2 * Math.PI * freq / sr, cw = 2 * Math.cos(w);
  let s0 = 0, s1 = 0, s2 = 0;
  for (let i = 0; i < x.length; i++) { s0 = x[i] + cw * s1 - s2; s2 = s1; s1 = s0; }
  const p = s1 * s1 + s2 * s2 - cw * s1 * s2;
  return Math.sqrt(Math.max(p, 0)) * 2 / x.length;
}
export const buf = (chs, sr = SR) => ({ sampleRate: sr, length: chs[0].length, channels: chs });
