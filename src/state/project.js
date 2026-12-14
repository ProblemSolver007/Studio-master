// Modelul de date al unui proiect multitrack.
//
// Un proiect are:
//  - surse: fișierele audio importate (o singură dată, chiar dacă apar în mai multe clipuri)
//  - piste: fiecare cu volum, panoramare, mute/solo și o listă de clipuri
//  - clipuri: o bucată dintr-o sursă, așezată pe linia timpului (start, offset, durată, fade-uri, câștig)

import { _t } from '../i18n.js';
let counter = 0;
export const uid = (p = 'id') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export const TRACK_COLORS = ['#3ddc68', '#4fc3f7', '#ffd84a', '#ff8a65', '#c792ea', '#4dd0e1'];

export const MIN_CLIP = 0.02; // secunde

export function createProject(sampleRate = 44100) {
  return {
    name: _t('Proiect nou'),
    sampleRate,
    tracks: [],
    sources: new Map(), // id -> {id, name, path, buffer, peaks}
    markers: [], // {id, pos, end, name} în secunde (end > pos = zonă)
    filePath: null,
  };
}

export function createTrack(project, name) {
  const idx = project.tracks.length;
  return {
    id: uid('t'),
    name: name || _t("Pista {0}", idx + 1),
    color: TRACK_COLORS[idx % TRACK_COLORS.length],
    volumeDb: 0,
    pan: 0,
    mute: false,
    solo: false,
    clips: [],
  };
}

export function createClip(source, start = 0) {
  const dur = source.buffer.length / source.buffer.sampleRate;
  return {
    id: uid('c'),
    sourceId: source.id,
    name: source.name,
    start: Math.max(0, start),
    offset: 0,
    duration: dur,
    fadeIn: 0,
    fadeOut: 0,
    gainDb: 0,
  };
}

export function sourceDuration(project, sourceId) {
  const s = project.sources.get(sourceId);
  return s ? s.buffer.length / s.buffer.sampleRate : 0;
}

export function projectDuration(project) {
  let end = 0;
  for (const t of project.tracks) for (const c of t.clips) end = Math.max(end, c.start + c.duration);
  // filmul (1.30) face parte din proiect: redarea și exportul merg până la capătul lui
  if (project.video && project.video.duration > 0) end = Math.max(end, project.video.start + project.video.duration);
  return end;
}

/** Un clip MIDI pe o pistă care cântă printr-un aparat (1.32): nu face sunet în program (nici în export). */
export const midiOutClip = (track, src) => !!(track && track.midiOut && src && src.kind === 'midi');

/** Setările surselor MIDI (instrumentele canalelor, transpunerea), pentru istoric. */
const midiState = (project) => {
  const o = {};
  for (const s of project.sources.values()) if (s.kind === 'midi' && s.settings) o[s.id] = s.settings;
  return o;
};

/** Ce din film se ține în istoric și în fișierul proiectului (fără datele încărcate). */
export const VIDEO_KEYS = ['name', 'path', 'start', 'duration', 'width', 'height', 'fps', 'codec', 'container', 'hasAudio', 'audioSourceId', 'audioClipId', 'mediaId'];
export const videoState = (v) => (v ? Object.fromEntries(VIDEO_KEYS.filter((k) => v[k] !== undefined).map((k) => [k, v[k]])) : null);

export function findClip(project, clipId) {
  for (const track of project.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

/** Pistele obișnuite (cu clipuri) care se aud, ținând cont de Mute și Solo. Bus-urile (1.21) au regula lor. */
export function audibleTracks(project) {
  const anySolo = project.tracks.some((t) => t.solo && !isBus(t));
  return project.tracks.filter((t) => !isBus(t) && (anySolo ? t.solo : !t.mute));
}

// ---------- bus-urile (1.21, ca „Bus” din Multitrack-ul Cool Edit Pro) ----------
// Un bus e o pistă fără clipuri (kind: 'bus') prin care trec alte piste: pista își trimite tot sunetul acolo
// (track.out = id-ul bus-ului, în loc de Master) și / sau doar o parte (track.sends = [{id, bus, level, pre}], level
// 0…100%, pre = înainte de volumul pistei). Bus-ul are volum, panoramare, M, EQ și efecte, și iese mereu în Master.
// Solo de pe piste nu oprește bus-urile (altfel o pistă cu Solo trimisă într-un bus n-ar mai suna).

export const isBus = (t) => !!t && t.kind === 'bus';

export function createBus(project, name) {
  const n = project.tracks.filter(isBus).length + 1;
  const t = createTrack(project, name || _t("Bus {0}", n));
  t.kind = 'bus';
  t.color = '#9aa4b2';
  return t;
}

/** Bus-ul în care iese pista (sau null = Master); un bus care nu mai există = Master. */
export function trackOutBus(project, track) {
  if (!track.out || isBus(track)) return null;
  const b = project.tracks.find((t) => t.id === track.out);
  return isBus(b) ? b : null;
}

/** Trimiterile valide ale pistei (spre bus-uri care există, cu nivel > 0). */
export function trackSends(project, track) {
  if (isBus(track) || !Array.isArray(track.sends)) return [];
  return track.sends.filter((s) => s.level > 0 && isBus(project.tracks.find((t) => t.id === s.bus)));
}

/** Ce intră într-un bus: [{track, how: 'out' | 'send', send}] (pentru panou). */
export function busInputs(project, bus) {
  const res = [];
  for (const t of project.tracks) {
    if (isBus(t)) continue;
    const o = trackOutBus(project, t);
    if (o && o.id === bus.id) res.push({ track: t, how: 'out' });
    for (const s of trackSends(project, t)) if (s.bus === bus.id) res.push({ track: t, how: 'send', send: s });
  }
  return res;
}

/** Bus-ul se aude (M nu e apăsat). */
export const busAudible = (bus) => !bus.mute;

// ---------- clipurile în buclă (1.19, ca „Loop” din Cool Edit Pro) ----------
// clip.loop = true: bucata de sunet [offset, offset + loopLen) se repetă cât e de lung clipul (tragi marginea din dreapta).
// clip.loopPhase = unde în buclă e începutul clipului (după ce l-ai scurtat de la stânga sau l-ai tăiat în două).

/** Lungimea buclei (secunde) sau 0 dacă clipul nu e în buclă. */
export const loopLenOf = (clip) => (clip.loop && clip.loopLen > 0 ? clip.loopLen : 0);

/**
 * Bucățile continue de sunet ale unui clip: [{t0, t1, src0}] (t0 / t1 în secunde de la începutul clipului, src0 =
 * secunda din fișier la t0). Un clip obișnuit are una singură; unul în buclă, câte una pentru fiecare repetare.
 */
export function clipSegments(clip) {
  const L = loopLenOf(clip);
  if (!L) return [{ t0: 0, t1: clip.duration, src0: clip.offset }];
  const out = [];
  const ph = ((clip.loopPhase || 0) % L + L) % L;
  let t = 0;
  let src = clip.offset + ph;
  let left = L - ph;
  while (t < clip.duration - 1e-9 && out.length < 100000) {
    const t1 = Math.min(clip.duration, t + left);
    out.push({ t0: t, t1, src0: src });
    t = t1;
    src = clip.offset;
    left = L;
  }
  return out;
}

/** Începutul clipului se mută cu `d` secunde în sunet (scurtat de la stânga, tăiat): la buclă se schimbă faza. */
export function advanceClipHead(clip, d) {
  const L = loopLenOf(clip);
  if (L) clip.loopPhase = ((((clip.loopPhase || 0) + d) % L) + L) % L;
  else clip.offset += d;
}

/** Pornește / oprește bucla. `srcDur` = lungimea fișierului (secunde). */
export function setClipLoop(clip, on, srcDur) {
  if (on) {
    if (clip.loop) return;
    clip.loop = true;
    clip.loopLen = Math.max(MIN_CLIP, Math.min(clip.duration, srcDur - clip.offset));
    clip.loopPhase = 0;
    return;
  }
  if (!clip.loop) return;
  const L = loopLenOf(clip);
  const ph = L ? (((clip.loopPhase || 0) % L) + L) % L : 0;
  clip.offset += ph;
  clip.duration = Math.max(MIN_CLIP, Math.min(clip.duration, L - ph, srcDur - clip.offset));
  clip.fadeIn = Math.min(clip.fadeIn, clip.duration);
  clip.fadeOut = Math.min(clip.fadeOut, clip.duration - clip.fadeIn);
  delete clip.loop;
  delete clip.loopLen;
  delete clip.loopPhase;
}

/** Împarte un clip în două, la timpul `at` (secunde pe linia timpului). */
export function splitClip(track, clip, at) {
  const local = at - clip.start;
  if (local <= MIN_CLIP || local >= clip.duration - MIN_CLIP) return null;
  const right = {
    ...clip,
    // liniile desenate (1.16) țin de sunet: fiecare bucată le păstrează pe toate (copii separate)
    ...(clip.volEnv ? { volEnv: clip.volEnv.map((p) => ({ ...p })) } : {}),
    ...(clip.panEnv ? { panEnv: clip.panEnv.map((p) => ({ ...p })) } : {}),
    id: uid('c'),
    start: at,
    offset: clip.offset,
    duration: clip.duration - local,
    fadeIn: 0,
    fadeOut: Math.min(clip.fadeOut, clip.duration - local),
  };
  advanceClipHead(right, local); // clip obișnuit: offset + local; în buclă: faza
  clip.duration = local;
  clip.fadeOut = 0;
  clip.fadeIn = Math.min(clip.fadeIn, clip.duration);
  track.clips.splice(track.clips.indexOf(clip) + 1, 0, right);
  return right;
}

/** Fade-ul scurt pus la o tăietură din mijlocul sunetului, ca să nu se audă un „clic” (5 ms, practic nu se aude). */
export const CUT_FADE = 0.005;

/**
 * Taie bucata de timp [a, b] din clipurile pistelor alese (null = toate), ca în Cool Edit Pro: selectezi pe undă și
 * apeși D (1.17). Clipurile din interior dispar, cele atinse se scurtează, cel care trece peste se rupe în două.
 * ripple = true închide și golul: ce urmează pe pistele acelea vine mai în față cu lungimea tăiată.
 * Întoarce { cut: câte clipuri au fost atinse, tracks: pistele atinse }.
 */
export function cutRange(project, a, b, trackIds = null, { ripple = false, fade = CUT_FADE } = {}) {
  const res = { cut: 0, tracks: [] };
  if (!(b - a > 1e-6)) return res;
  const len = b - a;
  const EPS = 1e-9;
  const short = (c) => c.duration < MIN_CLIP;
  for (const track of project.tracks) {
    if (trackIds && !trackIds.includes(track.id)) continue;
    let touched = false;
    for (const clip of track.clips.slice()) {
      const s = clip.start;
      const e = clip.start + clip.duration;
      if (e <= a + EPS || s >= b - EPS) continue;
      if (clip.locked) continue; // clipul blocat pe loc (1.18) nu se taie
      touched = true;
      res.cut++;
      const keepLeft = a - s >= MIN_CLIP;
      const keepRight = e - b >= MIN_CLIP;
      if (!keepLeft && !keepRight) {
        track.clips.splice(track.clips.indexOf(clip), 1);
        continue;
      }
      if (keepLeft && keepRight) {
        const right = splitClip(track, clip, b);
        if (right) {
          right.fadeIn = Math.min(fade, right.duration - right.fadeOut);
          delete right.xfIn;
        }
      }
      if (keepLeft) {
        clip.duration = a - s;
        clip.fadeIn = Math.min(clip.fadeIn, clip.duration);
        clip.fadeOut = Math.min(fade, clip.duration - clip.fadeIn);
        delete clip.xfOut;
      } else {
        const d = b - s;
        clip.start = b;
        advanceClipHead(clip, d);
        clip.duration -= d;
        clip.fadeOut = Math.min(clip.fadeOut, clip.duration);
        clip.fadeIn = Math.min(fade, clip.duration - clip.fadeOut);
        delete clip.xfIn;
      }
    }
    for (const c of track.clips.slice()) if (short(c)) track.clips.splice(track.clips.indexOf(c), 1);
    if (touched) {
      res.tracks.push(track);
      if (ripple) for (const c of track.clips) if (c.start >= b - EPS && !c.locked) c.start = Math.max(0, c.start - len);
    }
  }
  return res;
}

/**
 * Inserează timp liniștit la `at` (ca „Insert/Delete Time” din Cool Edit Pro, 1.18): pe pistele alese (null = toate),
 * tot ce începe după `at` se mută mai încolo cu `len`, iar un clip care trece peste `at` se rupe în două. Clipurile
 * blocate pe loc rămân unde sunt. Întoarce câte clipuri s-au mutat.
 */
export function insertTime(project, at, len, trackIds = null) {
  if (!(len > 0)) return 0;
  let moved = 0;
  for (const track of project.tracks) {
    if (trackIds && !trackIds.includes(track.id)) continue;
    for (const clip of track.clips.slice()) {
      if (clip.locked) continue;
      if (clip.start < at - 1e-9 && clip.start + clip.duration > at + 1e-9) {
        const right = splitClip(track, clip, at);
        if (right) {
          right.start += len;
          moved++;
        }
      } else if (clip.start >= at - 1e-9) {
        clip.start += len;
        moved++;
      }
    }
  }
  return moved;
}

// ---------- Salvare / deschidere ----------

/** Doar structura (pistele și markerele, fără audio), pentru istoric (Undo). */
export function snapshotTracks(project) {
  return JSON.stringify({ tracks: project.tracks, markers: project.markers || [], tempo: project.tempo || null, video: videoState(project.video), midi: midiState(project) });
}

export function restoreTracks(project, snap) {
  const data = JSON.parse(snap);
  if (Array.isArray(data)) project.tracks = data; // format vechi: doar pistele
  else {
    project.tracks = data.tracks;
    project.markers = data.markers || [];
    // tempo-ul (1.22) se anulează și el cu Ctrl+Z
    if (data.tempo !== undefined) {
      if (data.tempo) project.tempo = data.tempo;
      else delete project.tempo;
    }
    // instrumentele fișierelor MIDI (1.32): ce s-a schimbat se cântă din nou (`needsRender`, vezi multitrack)
    if (data.midi) {
      for (const [id, st] of Object.entries(data.midi)) {
        const src = project.sources.get(id);
        if (src && src.kind === 'midi' && JSON.stringify(src.settings) !== JSON.stringify(st)) {
          src.settings = st;
          src.needsRender = true;
        }
      }
    }
    // filmul (1.30): locul lui, adăugarea și scoaterea
    if (data.video !== undefined) {
      if (data.video) project.video = { ...(project.video && project.video.path === data.video.path ? project.video : {}), ...data.video };
      else delete project.video;
    }
  }
}

export function serializeProject(project, relPathFn) {
  const usedIds = new Set();
  for (const t of project.tracks) for (const c of t.clips) usedIds.add(c.sourceId);
  const sources = [];
  for (const s of project.sources.values()) {
    // din 1.14 rămân și fișierele încă nefolosite din bara din stânga (dacă sunt pe disc), nu și cele scoase din proiect
    if (!usedIds.has(s.id) && (s.hidden || !s.path)) continue;
    sources.push({ id: s.id, name: s.name, path: s.path || null, relPath: s.path && relPathFn ? relPathFn(s.path) : null, ...(s.fromVideo ? { fromVideo: true } : {}), ...(s.kind === 'midi' ? { kind: 'midi', midi: s.settings } : {}) });
  }
  const v = videoState(project.video);
  if (v && v.path && relPathFn) v.relPath = relPathFn(v.path);
  return JSON.stringify(
    {
      app: 'Studio Master',
      format: 1,
      name: project.name,
      sampleRate: project.sampleRate,
      sources,
      tracks: project.tracks,
      markers: project.markers || [],
      ...(project.tempo ? { tempo: project.tempo } : {}),
      ...(v ? { video: v } : {}),
    },
    null,
    2,
  );
}

export function parseProjectFile(text) {
  const data = JSON.parse(text);
  if (data.app !== 'Studio Master' || !Array.isArray(data.tracks)) {
    throw new Error(_t('Fișierul nu e un proiect Studio Master.'));
  }
  return data;
}
