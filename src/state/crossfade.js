// Crossfade automat: când două clipuri de pe aceeași pistă se suprapun, primul se stinge și al doilea
// pornește în aceeași zonă, cu curbe în S (sumele lor dau mereu 100%, deci volumul nu „sare”).
// Fade-urile puse așa sunt marcate (xfIn / xfOut). Dacă suprapunerea dispare, se scot singure.
// Un fade pus de tine (tras de mână sau ales din meniu) nu e atins.

export const XF_MIN = 0.005; // secunde: sub atât nu e o suprapunere reală

const SIDES = [
  { want: 'out', len: 'fadeOut', curve: 'fadeOutCurve', flag: 'xfOut', other: 'fadeIn' },
  { want: 'in', len: 'fadeIn', curve: 'fadeInCurve', flag: 'xfIn', other: 'fadeOut' },
];

/** Suprapunerile de pe o pistă: Map(clip → {in?: secunde, out?: secunde}). */
export function overlaps(track) {
  const clips = [...track.clips].sort((a, b) => a.start - b.start);
  const want = new Map();
  const get = (c) => {
    if (!want.has(c)) want.set(c, {});
    return want.get(c);
  };
  for (let i = 0; i + 1 < clips.length; i++) {
    const a = clips[i];
    const b = clips[i + 1];
    const aEnd = a.start + a.duration;
    const bEnd = b.start + b.duration;
    const ov = aEnd - b.start;
    // doar suprapunere parțială (un clip în interiorul altuia nu e o trecere de la unul la altul)
    if (ov > XF_MIN && b.start > a.start + XF_MIN && bEnd > aEnd + XF_MIN) {
      const wa = get(a);
      const wb = get(b);
      wa.out = Math.max(wa.out || 0, ov);
      wb.in = Math.max(wb.in || 0, ov);
    }
  }
  return want;
}

/** Pune / actualizează / scoate crossfade-urile automate. Întoarce true dacă s-a schimbat ceva. */
export function applyAutoCrossfades(project) {
  let changed = false;
  for (const track of project.tracks) {
    const want = overlaps(track);
    for (const c of track.clips) {
      const w = want.get(c) || {};
      for (const s of SIDES) {
        if (w[s.want] != null) {
          if (!c[s.flag] && c[s.len] > 0) continue; // fade pus de mână: rămâne cum e
          const len = Math.min(w[s.want], Math.max(0, c.duration - c[s.other]));
          if (c[s.len] !== len || c[s.curve] !== 'sin' || !c[s.flag]) {
            c[s.len] = len;
            c[s.curve] = 'sin';
            c[s.flag] = true;
            changed = true;
          }
        } else if (c[s.flag]) {
          c[s.len] = 0;
          c[s.curve] = 'lin';
          delete c[s.flag];
          changed = true;
        }
      }
    }
  }
  return changed;
}

/** Fade-ul devine „al tău” (nu mai e schimbat automat). */
export function markManualFade(clip, side) {
  delete clip[side === 'in' ? 'xfIn' : 'xfOut'];
}
