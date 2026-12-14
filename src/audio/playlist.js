// Play List (1.27, ca fereastra „Play List” din Cool Edit Pro): zonele cu nume din fișier, redate într-o ordine aleasă,
// fiecare de câte ori vrei. Lista: [{id, marker (id-ul unei zone), loops}]. În WAV se păstrează în blocul RIFF standard
// „plst” (vezi markers.js). Funcții pure (testate în v127).

import { isRegion } from './markers.js';
import { makeBuffer } from './editops.js';

export const MAX_LOOPS = 99;
let counter = 0;
export const playlistId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Intrările valabile: doar cele care arată spre o zonă care încă există; `loops` între 1 și 99. */
export function cleanPlaylist(playlist, markers) {
  if (!Array.isArray(playlist) || !playlist.length) return [];
  const byId = new Map((markers || []).filter(isRegion).map((m) => [m.id, m]));
  const out = [];
  for (const e of playlist) {
    if (!e || !byId.has(e.marker)) continue;
    const loops = Math.max(1, Math.min(MAX_LOOPS, Math.round(Number(e.loops) || 1)));
    out.push({ id: e.id || playlistId(), marker: e.marker, loops });
  }
  return out;
}

/** Fiecare bucată de redat, cu repetările separat: [{index, rep (1…), loops, marker, from, to, len}]. */
export function playlistPieces(playlist, markers) {
  const byId = new Map((markers || []).map((m) => [m.id, m]));
  const out = [];
  cleanPlaylist(playlist, markers).forEach((e, index) => {
    const m = byId.get(e.marker);
    const from = Math.max(0, Math.round(m.pos));
    const to = Math.max(from, Math.round(m.end));
    for (let rep = 1; rep <= e.loops; rep++) out.push({ index, rep, loops: e.loops, marker: m, from, to, len: to - from });
  });
  return out;
}

/** Cât durează toată lista (cadre). */
export const playlistFrames = (playlist, markers) => playlistPieces(playlist, markers).reduce((s, p) => s + p.len, 0);

/**
 * Lista lipită într-un singur sunet, plus harta: [{start (în sunetul nou), len, from (în fișier), index, rep, loops,
 * name}]. Bucățile din afara fișierului se taie la marginea lui. Cu `xfade` > 0 (cadre), bucățile vecine se suprapun
 * atât (cel mult jumătate din cea mai scurtă dintre ele), cu o trecere lină de putere constantă: fără clicuri la
 * lipituri; lista iese mai scurtă cu suprapunerile. Cu 0 (implicit), lipite exact.
 */
export function renderPlaylist(buf, playlist, markers, xfade = 0) {
  const pieces = playlistPieces(playlist, markers).map((p) => {
    const to = Math.min(buf.length, p.to);
    const from = Math.min(p.from, to);
    return { ...p, from, to, len: to - from };
  });
  // suprapunerea dintre bucata k − 1 și k
  const ov = pieces.map((p, k) => (k === 0 ? 0 : Math.max(0, Math.min(Math.round(xfade), p.len >> 1, pieces[k - 1].len >> 1))));
  const total = Math.max(0, pieces.reduce((s, p) => s + p.len, 0) - ov.reduce((s, v) => s + v, 0));
  const chs = buf.channels.map(() => new Float32Array(total));
  const map = [];
  let at = 0;
  pieces.forEach((p, k) => {
    const start = at - ov[k];
    const fin = ov[k];
    const fout = k + 1 < pieces.length ? ov[k + 1] : 0;
    for (let c = 0; c < chs.length; c++) {
      const src = buf.channels[c];
      const y = chs[c];
      if (!fin && !fout) {
        y.set(src.subarray(p.from, p.to), start);
        continue;
      }
      for (let i = 0; i < p.len; i++) {
        let g = 1;
        if (i < fin) g = Math.sin((Math.PI / 2) * ((i + 0.5) / fin));
        else if (i >= p.len - fout) g = Math.cos((Math.PI / 2) * ((i - (p.len - fout) + 0.5) / fout));
        y[start + i] += src[p.from + i] * g;
      }
    }
    map.push({ start, len: p.len, from: p.from, index: p.index, rep: p.rep, loops: p.loops, name: p.marker.name || 'Marker', marker: p.marker.id });
    at = start + p.len;
  });
  return { buffer: makeBuffer(buf.sampleRate, chs), map };
}

/** Durata listei (cadre) cu trecerile dintre bucăți (vezi `renderPlaylist`). */
export function playlistFramesX(playlist, markers, xfade = 0) {
  const ps = playlistPieces(playlist, markers);
  let t = 0;
  ps.forEach((p, k) => (t += p.len - (k === 0 ? 0 : Math.max(0, Math.min(Math.round(xfade), p.len >> 1, ps[k - 1].len >> 1)))));
  return t;
}

/** Trecerile din fereastră (ms): 0 = lipite exact. */
export const XFADES = [0, 10, 30, 100];

/** Unde suntem în fișier când sunetul lipit e la `pos`: {frame, piece (din hartă), i}; null dacă lista e goală. */
export function sourceAt(map, pos) {
  if (!map.length) return null;
  let lo = 0;
  let hi = map.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (map[mid].start <= pos) lo = mid;
    else hi = mid - 1;
  }
  const piece = map[lo];
  const off = Math.max(0, Math.min(piece.len, pos - piece.start));
  return { frame: piece.from + off, piece, i: lo };
}

/** Zonele fișierului nou făcut din listă: câte una pe fiecare bucată, cu numele ei (repetările: „Nume (2)”). */
export function playlistRegions(map, makeId) {
  return map
    .filter((p) => p.len > 0)
    .map((p) => ({ id: makeId(), pos: p.start, end: p.start + p.len, name: p.loops > 1 ? `${p.name} (${p.rep})` : p.name }));
}
