// Sintetizatorul din program (1.32): cântă notele unui fișier MIDI cu instrumente făcute aici, din formule — sinusuri
// adunate (pian, orgă, coarde, alămuri…), coardă ciupită (chitară, metoda Karplus–Strong) și zgomot / sinusuri care
// coboară (tobele). Fără mostre luate de altundeva. Totul se calculează dinainte, ca un fișier audio obișnuit (deci
// intră în redare, mixdown, export, efecte); se recalculează când schimbi instrumentele. Funcții pure (testate în v132).

import { DRUM_CH } from './smf.js';

/** Instrumentele: id, numele, programul General MIDI care le reprezintă (pentru aparatele MIDI). */
export const INSTRUMENTS = [
  { id: 'piano', name: 'Pian', gm: 0 },
  { id: 'bells', name: 'Clopoței', gm: 9 },
  { id: 'organ', name: 'Orgă', gm: 16 },
  { id: 'guitar', name: 'Chitară', gm: 24 },
  { id: 'bass', name: 'Bas', gm: 33 },
  { id: 'strings', name: 'Coarde', gm: 48 },
  { id: 'brass', name: 'Alămuri', gm: 61 },
  { id: 'reed', name: 'Saxofon', gm: 65 },
  { id: 'flute', name: 'Flaut', gm: 73 },
  { id: 'lead', name: 'Sintetizator', gm: 80 },
  { id: 'pad', name: 'Pad (fundal moale)', gm: 88 },
  { id: 'drums', name: 'Tobe', gm: 0 },
];
export const INSTRUMENT_BY_ID = Object.fromEntries(INSTRUMENTS.map((i) => [i.id, i]));

/** Familia General MIDI a unui program (0…127); canalul 10 = tobe. */
export function instrumentForProgram(program, ch) {
  if (ch === DRUM_CH) return 'drums';
  const p = program == null ? 0 : program;
  if (p < 8) return 'piano';
  if (p < 16) return 'bells';
  if (p < 24) return 'organ';
  if (p < 32) return 'guitar';
  if (p < 40) return 'bass';
  if (p < 56) return 'strings';
  if (p < 64) return 'brass';
  if (p < 72) return 'reed';
  if (p < 80) return 'flute';
  if (p < 88) return 'lead';
  if (p < 104) return 'pad';
  if (p < 112) return 'guitar';
  if (p < 120) return 'bells';
  return 'pad';
}

/** Setările implicite pentru un fișier: toate canalele pornite, instrumentul din fișier, volumul lui. */
export function defaultMidiSettings(midi) {
  const channels = {};
  for (const ch of Object.keys(midi.channels)) channels[ch] = { on: true, inst: 'auto', vol: 1 };
  return { transpose: 0, channels };
}

/** Instrumentul folosit pe un canal (cu „auto” = cel din fișier). */
export function channelInstrument(midi, settings, ch) {
  const c = (settings && settings.channels && settings.channels[ch]) || {};
  if (c.inst && c.inst !== 'auto' && INSTRUMENT_BY_ID[c.inst]) return c.inst;
  const info = midi.channels[ch] || {};
  return instrumentForProgram(info.program, Number(ch));
}

// ---------------------------------------------------------------- instrumentele cu sinusuri adunate
const saw = (n) => Array.from({ length: n }, (_, i) => [i + 1, 1 / (i + 1), 1 + i * 0.15]);
const square = (n) => Array.from({ length: n }, (_, i) => [2 * i + 1, 1 / (2 * i + 1), 1 + i * 0.2]);
const PATCHES = {
  // partials: [raport, amplitudine, cât de repede se stinge față de fundamentală]
  piano: { partials: [1, 2, 3, 4, 5, 6, 7].map((k, i) => [k * (1 + 0.0004 * k * k), [1, 0.55, 0.32, 0.22, 0.14, 0.09, 0.06][i], Math.pow(k, 0.6)]), attack: 0.003, tau: 2.2, release: 0.18, bright: 0.35, gain: 0.9 },
  bells: { partials: [[1, 1, 1], [2, 0.4, 1.4], [2.76, 0.6, 1.2], [5.4, 0.3, 2], [8.93, 0.15, 3]], attack: 0.002, tau: 2.5, release: 0.6, bright: 0.2, gain: 0.6 },
  organ: { partials: [[0.5, 0.35, 1], [1, 1, 1], [2, 0.6, 1], [3, 0.3, 1], [4, 0.25, 1], [6, 0.12, 1], [8, 0.08, 1]], attack: 0.012, sustain: 1, release: 0.06, vib: [6.5, 6, 0], gain: 0.45 },
  bass: { partials: [[1, 1, 1], [2, 0.6, 1.5], [3, 0.35, 2], [4, 0.2, 2.6], [5, 0.1, 3]], attack: 0.004, tau: 1.6, release: 0.08, bright: 0.3, gain: 1.1 },
  strings: { partials: saw(12), attack: 0.18, sustain: 0.85, decay: 0.5, release: 0.35, vib: [5.5, 12, 0.25], voices: [-7, 7], gain: 0.42 },
  brass: { partials: saw(10), attack: 0.04, sustain: 0.8, decay: 0.3, release: 0.12, vib: [5, 8, 0.3], gain: 0.55 },
  reed: { partials: [1, 2, 3, 4, 5, 6, 7, 8].map((k, i) => [k, [1, 0.5, 0.7, 0.35, 0.4, 0.2, 0.2, 0.1][i], 1]), attack: 0.03, sustain: 0.9, decay: 0.4, release: 0.1, vib: [5, 15, 0.2], gain: 0.5 },
  flute: { partials: [[1, 1, 1], [2, 0.25, 1], [3, 0.08, 1]], attack: 0.06, sustain: 0.9, decay: 0.3, release: 0.12, vib: [5, 10, 0.2], breath: 0.06, gain: 0.7 },
  lead: { partials: square(8), attack: 0.005, sustain: 0.7, decay: 0.25, release: 0.08, voices: [-5, 5], gain: 0.4 },
  pad: { partials: saw(8), attack: 0.6, sustain: 1, release: 1.2, vib: [0.3, 6, 0], voices: [-12, 0, 12], gain: 0.3 },
};

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fOf = (p) => 440 * Math.pow(2, (p - 69) / 12);

/** O notă cu sinusuri adunate, scrisă (adunată) în L / R de la cadrul `s0`. */
function additive(P, f, vel, held, sr, L, R, s0, gl, gr, rnd) {
  const nyq = sr * 0.45;
  const tau = P.tau ? P.tau * Math.min(1.6, Math.max(0.35, Math.pow(440 / f, 0.35))) : 0;
  const rel = P.release;
  const n = Math.min(L.length - s0, Math.ceil((held + rel + (P.sustain ? 0 : 0)) * sr));
  if (n <= 0) return;
  const voices = P.voices || [0];
  const vg = 1 / Math.sqrt(voices.length);
  const parts = [];
  for (const cents of voices) {
    const fv = f * Math.pow(2, cents / 1200);
    for (const [ratio, amp, tf] of P.partials) {
      const fp = fv * ratio;
      if (fp >= nyq) continue;
      const k = ratio;
      const a = amp * vg * (P.bright ? Math.pow(vel, (k - 1) * P.bright) : 1);
      const ph = rnd() * Math.PI * 2;
      const w = (2 * Math.PI * fp) / sr;
      parts.push({ w, cw: Math.cos(w), sw: Math.sin(w), c: Math.cos(ph), s: Math.sin(ph), a, d: tau ? Math.exp(-tf / (tau * sr)) : 1 });
    }
  }
  if (!parts.length) return;
  const att = Math.max(1, P.attack * sr);
  const heldN = held * sr;
  const relN = Math.max(1, rel * sr);
  const [vr, vd, vdel] = P.vib || [0, 0, 0];
  const decayK = P.decay ? Math.exp(-1 / (P.decay * sr)) : 1;
  let dec = 1;
  let relStart = 1;
  let breathLp = 0;
  for (let i = 0; i < n; i++) {
    // anvelopa: urcare, (stingere spre sustain), apoi oprirea după ce se ridică degetul
    let env = i < att ? i / att : 1;
    if (P.sustain != null) {
      dec *= decayK;
      env *= P.sustain + (1 - P.sustain) * dec;
    }
    if (i >= heldN) {
      if (i - heldN < 1) relStart = env;
      env = relStart * Math.max(0, 1 - (i - heldN) / relN);
    }
    // vibrato: rotația puțin mai rapidă sau mai lentă, schimbată la fiecare 32 de cadre (e lent)
    if (vr && (i & 31) === 0 && i > vdel * sr) {
      const wm = 1 + (Math.pow(2, vd / 1200) - 1) * Math.sin((2 * Math.PI * vr * i) / sr);
      for (const q of parts) {
        q.cw = Math.cos(q.w * wm);
        q.sw = Math.sin(q.w * wm);
      }
    }
    let x = 0;
    for (const q of parts) {
      const c = q.c * q.cw - q.s * q.sw;
      q.s = q.s * q.cw + q.c * q.sw;
      q.c = c;
      x += q.a * q.s;
      q.a *= q.d;
    }
    if (P.breath) {
      breathLp += 0.15 * (rnd() * 2 - 1 - breathLp);
      x += P.breath * breathLp * 4;
    }
    if ((i & 1023) === 1023)
      for (const q of parts) {
        const m = Math.hypot(q.c, q.s) || 1;
        q.c /= m;
        q.s /= m;
      }
    const y = x * env;
    L[s0 + i] += y * gl;
    R[s0 + i] += y * gr;
  }
}

/** Chitara: o coardă ciupită (Karplus–Strong), cu întârziere fracționară ca să fie acordată. */
function pluck(f, vel, held, sr, L, R, s0, gl, gr, rnd) {
  const period = sr / f;
  const N = Math.max(2, Math.ceil(period) + 2);
  const buf = new Float32Array(N);
  // ciupitura: zgomot netezit mai mult la viteză mică (sunet mai moale)
  let lp = 0;
  let lp2 = 0;
  const k = 0.35 + vel * 0.4; // mai tare = mai strălucitor
  for (let i = 0; i < N; i++) {
    lp += k * (rnd() * 2 - 1 - lp);
    lp2 += k * (lp - lp2);
    buf[i] = lp2 * 1.6;
  }
  const n = Math.min(L.length - s0, Math.ceil((held + 0.12) * sr), Math.ceil(6 * sr));
  const damp = Math.min(0.9995, 0.996 + 0.0035 * Math.min(1, 110 / f));
  const frac = Math.ceil(period) - period;
  let w = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const r0 = buf[w];
    const r1 = buf[(w + 1) % N];
    const y = r0 + (r1 - r0) * frac;
    const out = (y + prev) * 0.5 * (i < held * sr ? damp : 0.985);
    prev = y;
    buf[(w + Math.ceil(period)) % N] = out;
    w = (w + 1) % N;
    const env = i < 16 ? i / 16 : 1;
    L[s0 + i] += out * env * gl;
    R[s0 + i] += out * env * gr;
  }
}

/** Tobele General MIDI (canalul 10), după numărul notei. */
function drum(p, vel, sr, L, R, s0, gl, gr, rnd) {
  const put = (i, y) => {
    if (s0 + i < L.length) {
      L[s0 + i] += y * gl;
      R[s0 + i] += y * gr;
    }
  };
  const hp = { x: 0, y: 0, y2: 0, x2: 0 };
  const noiseHP = (a) => {
    const x = rnd() * 2 - 1;
    hp.y = a * (hp.y + x - hp.x);
    hp.x = x;
    hp.y2 = a * (hp.y2 + hp.y - hp.x2);
    hp.x2 = hp.y;
    return hp.y2;
  };
  const len = (s) => Math.min(Math.ceil(s * sr), L.length - s0);
  if (p === 35 || p === 36) {
    // toba mare: un sinus care coboară repede, cu un mic clic
    let ph = 0;
    for (let i = 0, n = len(0.5); i < n; i++) {
      const t = i / sr;
      ph += (2 * Math.PI * (45 + 110 * Math.exp(-t / 0.03))) / sr;
      put(i, 1.1 * (Math.sin(ph) * Math.exp(-t / 0.28) + (t < 0.003 ? (rnd() - 0.5) * 0.6 : 0)));
    }
  } else if (p === 38 || p === 40 || p === 37) {
    // toba mică (și „side stick”): zgomot + un ton scurt
    const side = p === 37;
    let ph = 0;
    for (let i = 0, n = len(side ? 0.06 : 0.3); i < n; i++) {
      const t = i / sr;
      ph += (2 * Math.PI * (side ? 800 : 185)) / sr;
      put(i, (side ? 0.5 : 0.45) * Math.sin(ph) * Math.exp(-t / (side ? 0.015 : 0.08)) + (side ? 0.3 : 0.6) * noiseHP(0.92) * Math.exp(-t / (side ? 0.01 : 0.12)));
    }
  } else if (p === 39) {
    // palme: trei rafale scurte, apoi coada
    for (let i = 0, n = len(0.2); i < n; i++) {
      const t = i / sr;
      const b = t < 0.03 ? Math.exp(-(t % 0.01) / 0.003) : Math.exp(-(t - 0.03) / 0.06);
      put(i, 0.55 * noiseHP(0.85) * b);
    }
  } else if (p === 42 || p === 44 || p === 46) {
    // hi-hat: zgomot subțire, scurt (închis) sau lung (deschis)
    const tau = p === 46 ? 0.25 : 0.035;
    for (let i = 0, n = len(p === 46 ? 0.6 : 0.1); i < n; i++) put(i, 0.35 * noiseHP(0.6) * Math.exp(-i / sr / tau));
  } else if ([41, 43, 45, 47, 48, 50].includes(p)) {
    // tom-uri: sinusuri care coboară, mai sus la notele mai mari
    const base = 70 + (p - 41) * 16;
    let ph = 0;
    for (let i = 0, n = len(0.45); i < n; i++) {
      const t = i / sr;
      ph += (2 * Math.PI * base * (1 + 0.6 * Math.exp(-t / 0.05))) / sr;
      put(i, 0.8 * Math.sin(ph) * Math.exp(-t / 0.25));
    }
  } else if ([49, 52, 55, 57].includes(p)) {
    // cinele: zgomot lung
    for (let i = 0, n = len(2); i < n; i++) put(i, 0.3 * noiseHP(0.7) * Math.exp(-i / sr / 0.9));
  } else if ([51, 53, 59].includes(p)) {
    // ride: zgomot + câteva tonuri „metalice”
    const fr = [520, 830, 1140];
    const ph = [0, 0, 0];
    for (let i = 0, n = len(1.4); i < n; i++) {
      const t = i / sr;
      let m = 0;
      for (let k = 0; k < 3; k++) {
        ph[k] += (2 * Math.PI * fr[k]) / sr;
        m += Math.sin(ph[k]);
      }
      put(i, 0.12 * noiseHP(0.7) * Math.exp(-t / 0.5) + 0.06 * m * Math.exp(-t / 0.8));
    }
  } else if (p === 56) {
    // talanga
    let a = 0;
    let b = 0;
    for (let i = 0, n = len(0.25); i < n; i++) {
      a += (2 * Math.PI * 562) / sr;
      b += (2 * Math.PI * 845) / sr;
      put(i, 0.25 * (Math.sign(Math.sin(a)) + Math.sign(Math.sin(b))) * Math.exp(-i / sr / 0.08));
    }
  } else {
    // restul (tamburină, percuții): un clic scurt de zgomot
    for (let i = 0, n = len(0.08); i < n; i++) put(i, 0.3 * noiseHP(0.75) * Math.exp(-i / sr / 0.025));
  }
}

const panGains = (pan) => {
  const a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(a) * Math.SQRT2, Math.sin(a) * Math.SQRT2];
};

/** Notele care se aud cu setările date (canalele oprite scoase, transpunerea aplicată, fără tobe). */
export function audibleNotes(midi, settings) {
  const tr = Math.round((settings && settings.transpose) || 0);
  const out = [];
  for (const n of midi.notes) {
    const c = settings && settings.channels && settings.channels[n.ch];
    if (c && c.on === false) continue;
    const p = n.ch === DRUM_CH ? n.p : n.p + tr;
    if (p < 0 || p > 127) continue;
    out.push(p === n.p ? n : { ...n, p });
  }
  return out;
}

/** Cât durează sunetul (notele + coada celor mai lungi instrumente). */
export function renderLength(midi, sr) {
  return Math.max(1, Math.ceil((midi.duration + 2.2) * sr));
}

/**
 * Cântă fișierul la rata `sr`: {sampleRate, length, channels: [L, R]}. Dacă mixul trece de 95%, tot sunetul se
 * coboară (aceeași scădere peste tot, ca un volum), ca să nu se taie. `onProgress(f)` din când în când (poate fi async).
 */
export async function renderMidi(midi, settings, sr, { onProgress = null, signal = null } = {}) {
  const n = renderLength(midi, sr);
  const L = new Float32Array(n);
  const R = new Float32Array(n);
  const notes = audibleNotes(midi, settings);
  const inst = {};
  const gains = {};
  for (const ch of Object.keys(midi.channels)) {
    inst[ch] = channelInstrument(midi, settings, ch);
    const c = (settings && settings.channels && settings.channels[ch]) || {};
    const info = midi.channels[ch];
    gains[ch] = { vol: (c.vol == null ? 1 : c.vol) * (info.volume == null ? 1 : info.volume), pan: panGains(info.pan || 0) };
  }
  const rnd = mulberry(12345);
  for (let i = 0; i < notes.length; i++) {
    if (signal && signal.aborted) {
      const e = new Error('Abort');
      e.name = 'AbortError';
      throw e;
    }
    const note = notes[i];
    const id = inst[note.ch] || 'piano';
    const g = gains[note.ch] || { vol: 1, pan: [1, 1] };
    const vel = note.v / 127;
    const amp = Math.pow(vel, 1.6) * g.vol * 0.22;
    const s0 = Math.round(note.t * sr);
    if (s0 >= n) continue;
    const gl = amp * g.pan[0];
    const gr = amp * g.pan[1];
    if (id === 'drums') drum(note.p, vel, sr, L, R, s0, gl * 1.3, gr * 1.3, rnd);
    else if (id === 'guitar') pluck(fOf(note.p), vel, note.d, sr, L, R, s0, gl * 1.6, gr * 1.6, rnd);
    else {
      const P = PATCHES[id] || PATCHES.piano;
      additive(P, fOf(note.p), vel, note.d, sr, L, R, s0, gl * P.gain, gr * P.gain, rnd);
    }
    if (onProgress && (i & 63) === 63) await onProgress(i / notes.length);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  if (peak > 0.95) {
    const k = 0.9 / peak;
    for (let i = 0; i < n; i++) {
      L[i] *= k;
      R[i] *= k;
    }
  }
  if (onProgress) await onProgress(1);
  return { sampleRate: sr, length: n, channels: [L, R], peak: Math.min(peak, 0.9) };
}
