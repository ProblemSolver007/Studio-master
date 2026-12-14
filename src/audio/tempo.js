// Tempo-ul proiectului, barele și bătăile (1.22, ca tempo-ul din „Session Properties” al lui Cool Edit Pro):
// BPM, măsura (de ex. 4/4), unde începe prima bară. Funcții pure (testate în v122).
//
// O „bătaie” durează 60 / BPM secunde (BPM = câte bătăi pe minut; numitorul măsurii e doar afișat). O bară are
// `num` bătăi. Pozițiile se scriu „bara:bătaia.miimi” de la 1 (prima bătaie a primei bare = 1:1.000), duratele de la 0.

export const DEFAULT_TEMPO = Object.freeze({ bpm: 120, num: 4, den: 4, offset: 0 });
export const BPM_MIN = 20;
export const BPM_MAX = 300;

const clampN = (v, a, b, d) => (isFinite(v) ? Math.min(b, Math.max(a, v)) : d);

/** Tempo-ul unui proiect, completat și în limite. */
export function tempoOf(project) {
  const t = (project && project.tempo) || {};
  return {
    bpm: clampN(+t.bpm, BPM_MIN, BPM_MAX, DEFAULT_TEMPO.bpm),
    num: Math.round(clampN(+t.num, 1, 16, DEFAULT_TEMPO.num)),
    den: [2, 4, 8, 16].includes(+t.den) ? +t.den : DEFAULT_TEMPO.den,
    offset: Math.max(0, isFinite(+t.offset) ? +t.offset : 0),
  };
}

export const beatDur = (tp) => 60 / tp.bpm;
export const barDur = (tp) => (60 / tp.bpm) * tp.num;

/** Câte bătăi de la începutul primei bare până la `sec` (poate fi negativ înainte de prima bară). */
export const beatsAt = (tp, sec) => ((sec - tp.offset) * tp.bpm) / 60;

/** Timpul (secunde) al bătăii cu numărul `b` (0 = prima bătaie a primei bare). */
export const timeOfBeat = (tp, b) => tp.offset + (b * 60) / tp.bpm;

/** „3:2.500” = bara 3, la jumătatea bătăii 2. Cu `dur`, o durată: „0:2.000” = două bătăi. */
export function fmtBars(sec, tp, dur = false) {
  const b = dur ? (sec * tp.bpm) / 60 : beatsAt(tp, sec);
  // miimile, rotunjite o singură dată (ca 1,9999 să nu se scrie 1:1.1000); înainte de prima bară: barele 0, −1…
  const m = Math.round(b * 1000);
  const idx = Math.floor(m / 1000);
  const milli = m - idx * 1000;
  const bar = Math.floor(idx / tp.num);
  const beat = idx - bar * tp.num;
  const k = dur ? 0 : 1;
  return `${bar + k}:${beat + k}.${String(milli).padStart(3, '0')}`;
}

/** Citește „3:2.5”, „3:2”, „3” (bara) sau „3.2.500”; NaN dacă nu se înțelege. */
export function parseBars(text, tp, dur = false) {
  const t = String(text).trim().replace(',', '.');
  const m = /^(-?\d+)(?:[:.](\d+)(?:\.(\d+))?)?$/.exec(t);
  if (!m) return NaN;
  const bar = Number(m[1]);
  const beat = m[2] != null ? Number(m[2]) : dur ? 0 : 1;
  const frac = m[3] != null ? Number(`0.${m[3]}`) : 0;
  const beats = (dur ? bar : bar - 1) * tp.num + (dur ? beat : beat - 1) + frac;
  return dur ? (beats * 60) / tp.bpm : timeOfBeat(tp, beats);
}

/** Cea mai apropiată bătaie (sau subdiviziune: `div` = 2 → optimi la 4/4). */
export function snapToBeat(tp, sec, div = 1) {
  const b = Math.round(beatsAt(tp, sec) * div) / div;
  return timeOfBeat(tp, b);
}

/** Bătăile din [from, to): [{t, beat (0…num-1), bar (de la 1)}]; beat 0 = prima din bară (accentuată). */
export function beatsBetween(tp, from, to, max = 100000) {
  const out = [];
  let b = Math.ceil(beatsAt(tp, from) - 1e-9);
  for (; out.length < max; b++) {
    const t = timeOfBeat(tp, b);
    if (t >= to) break;
    const beat = ((b % tp.num) + tp.num) % tp.num;
    out.push({ t, beat, bar: Math.floor(b / tp.num) + 1 });
  }
  return out;
}

/** „Bate tempo-ul”: din momentele apăsărilor (ms), BPM-ul (media ultimelor intervale), sau null. */
export function tapTempo(times) {
  if (times.length < 2) return null;
  const last = times.slice(-8);
  const iv = [];
  for (let i = 1; i < last.length; i++) iv.push(last[i] - last[i - 1]);
  const avg = iv.reduce((a, b) => a + b, 0) / iv.length;
  if (!(avg > 0)) return null;
  return Math.round(clampN(60000 / avg, BPM_MIN, BPM_MAX, DEFAULT_TEMPO.bpm) * 10) / 10;
}
