// Markerele (punctele cu nume, ca „cue”-urile din Cool Edit) și zonele cu nume.
// Un marker: { id, pos, end, name } — `end` > `pos` înseamnă zonă; altfel e un punct.
// În Editor pozițiile sunt în cadre (eșantioane), în Multitrack în secunde.
// În fișierele WAV se păstrează ca în Cool Edit / Audition: blocurile „cue ” și „LIST/adtl” (labl + ltxt).

let counter = 0;
export const markerId = () => `m${Date.now().toString(36)}${(counter++).toString(36)}`;

export const isRegion = (m) => m.end != null && m.end > m.pos;

export function sortMarkers(list) {
  return list.slice().sort((x, y) => x.pos - y.pos || (x.end || 0) - (y.end || 0));
}

/** „Marker 1”, „Marker 2”… (următorul număr liber). */
export function nextMarkerName(list, base = 'Marker') {
  let n = 0;
  const re = new RegExp(`^${base} (\\d+)$`);
  for (const m of list) {
    const r = re.exec(m.name || '');
    if (r) n = Math.max(n, parseInt(r[1], 10));
  }
  return `${base} ${n + 1}`;
}

/**
 * Mută markerele după o editare care a înlocuit [a, b) cu `len` cadre (Editor).
 *  - înainte de a: rămân pe loc;
 *  - după b: se mută cu diferența de lungime;
 *  - în interior: dacă bucata a fost ștearsă (len = 0) dispar, altfel se mută proporțional
 *    (de ex. după un efect de tempo rămân în același loc din vorbire).
 */
export function shiftMarkers(list, a, b, len) {
  if (!list.length) return list;
  const d = len - (b - a);
  const map = (p) => {
    if (p < a) return p;
    if (p >= b) return p + d; // la o inserare (a = b) markerul de la cursor merge cu sunetul lui
    if (p === a) return a; // începutul bucății înlocuite sau șterse
    if (len === 0) return null; // în bucata ștearsă
    return Math.round(a + ((p - a) * len) / (b - a));
  };
  const out = [];
  for (const m of list) {
    if (isRegion(m)) {
      let p = map(m.pos);
      let e = map(m.end);
      if (p == null && e == null) continue; // toată zona a fost ștearsă
      if (p == null) p = a;
      if (e == null) e = a;
      out.push({ ...m, pos: p, end: e > p ? e : null });
    } else {
      const p = map(m.pos);
      if (p != null) out.push({ ...m, pos: p });
    }
  }
  return out;
}

/** După „Păstrează doar selecția” [a, b): rămân doar markerele din interior, mutate la început. */
export function trimMarkers(list, a, b) {
  const out = [];
  for (const m of list) {
    if (isRegion(m)) {
      const p = Math.max(a, m.pos);
      const e = Math.min(b, m.end);
      if (e > p) out.push({ ...m, pos: p - a, end: e - a });
      else if (m.pos >= a && m.pos <= b) out.push({ ...m, pos: m.pos - a, end: null });
    } else if (m.pos >= a && m.pos <= b) out.push({ ...m, pos: m.pos - a });
  }
  return out;
}

/** Markerul anterior / următor față de poziția `pos` (pentru Ctrl+← / Ctrl+→). */
export function adjacentMarker(list, pos, dir, eps = 0) {
  const pts = [];
  for (const m of list) {
    pts.push({ m, p: m.pos });
    if (isRegion(m)) pts.push({ m, p: m.end });
  }
  let best = null;
  for (const x of pts) {
    if (dir > 0 ? x.p > pos + eps : x.p < pos - eps) {
      if (!best || (dir > 0 ? x.p < best.p : x.p > best.p)) best = x;
    }
  }
  return best;
}

// ---------------------------------------------------------------- WAV

const enc = new TextEncoder();

function decodeText(bytes) {
  let end = bytes.indexOf(0);
  if (end < 0) end = bytes.length;
  const b = bytes.subarray(0, end);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/** Citește markerele dintr-un WAV (ArrayBuffer). Pozițiile sunt în cadrele fișierului. */
export function parseWavMarkers(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  if (bytes.length < 12) return null;
  const v = new DataView(arrayBuffer);
  const tag = (o) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  let sampleRate = 0;
  const cues = new Map(); // id -> poziție
  const names = new Map();
  const lengths = new Map();
  const plst = [];
  let p = 12;
  while (p + 8 <= bytes.length) {
    const id = tag(p);
    const size = v.getUint32(p + 4, true);
    const body = p + 8;
    const bodyEnd = Math.min(bytes.length, body + size);
    if (id === 'fmt ' && size >= 8) sampleRate = v.getUint32(body + 4, true);
    else if (id === 'cue ' && size >= 4) {
      const count = v.getUint32(body, true);
      for (let i = 0; i < count && body + 4 + (i + 1) * 24 <= bodyEnd; i++) {
        const o = body + 4 + i * 24;
        cues.set(v.getUint32(o, true), v.getUint32(o + 20, true));
      }
    } else if (id === 'LIST' && size >= 4 && tag(body) === 'adtl') {
      let q = body + 4;
      while (q + 8 <= bodyEnd) {
        const sid = tag(q);
        const ssize = v.getUint32(q + 4, true);
        const sb = q + 8;
        if ((sid === 'labl' || sid === 'note') && ssize >= 4) {
          const cid = v.getUint32(sb, true);
          if (sid === 'labl' || !names.has(cid)) names.set(cid, decodeText(bytes.subarray(sb + 4, Math.min(bodyEnd, sb + ssize))));
        } else if (sid === 'ltxt' && ssize >= 8) {
          lengths.set(v.getUint32(sb, true), v.getUint32(sb + 4, true));
        }
        q = sb + ssize + (ssize & 1);
      }
    } else if (id === 'plst' && size >= 4) {
      // Play List (1.27): pentru fiecare bucată id-ul cue, lungimea (eșantioane) și de câte ori se repetă
      const count = v.getUint32(body, true);
      for (let i = 0; i < count && body + 4 + (i + 1) * 12 <= bodyEnd; i++) {
        const o = body + 4 + i * 12;
        plst.push({ cue: v.getUint32(o, true), len: v.getUint32(o + 4, true), loops: v.getUint32(o + 8, true) });
      }
    }
    if (size > bytes.length) break; // bloc „data” cu lungime greșită (de ex. fișier întrerupt)
    p = body + size + (size & 1);
  }
  if (!cues.size) return { sampleRate, markers: [], playlist: [] };
  const markers = [];
  const byCue = new Map();
  for (const [cid, pos] of cues) {
    let len = lengths.get(cid) || 0;
    // un cue din Play List fără lungime în „ltxt” își ia lungimea de acolo (devine zonă)
    if (!len) {
      const pl = plst.find((x) => x.cue === cid && x.len > 0);
      if (pl) len = pl.len;
    }
    const m = { id: markerId(), pos, end: len > 0 ? pos + len : null, name: names.get(cid) || `Marker ${cid}` };
    byCue.set(cid, m);
    markers.push(m);
  }
  const playlist = [];
  for (const x of plst) {
    const m = byCue.get(x.cue);
    if (m && isRegion(m)) playlist.push({ id: `p${playlist.length}${m.id}`, marker: m.id, loops: Math.max(1, Math.min(99, x.loops || 1)) });
  }
  return { sampleRate, markers: sortMarkers(markers), playlist };
}

/**
 * Blocurile „cue ” + „LIST/adtl” pentru markere (pozițiile în cadre) și, dacă e o Play List (1.27), „plst”
 * (pentru fiecare bucată: id-ul cue al zonei, lungimea ei, de câte ori). Gol dacă nu sunt markere.
 */
export function wavMarkerChunks(list, playlist = null) {
  const ms = sortMarkers(list);
  if (!ms.length) return new Uint8Array(0);
  const pieces = [];
  const chunk = (id, body) => {
    const h = new Uint8Array(8 + body.length + (body.length & 1));
    const v = new DataView(h.buffer);
    for (let i = 0; i < 4; i++) h[i] = id.charCodeAt(i);
    v.setUint32(4, body.length, true);
    h.set(body, 8);
    return h;
  };
  // cue
  const cue = new Uint8Array(4 + 24 * ms.length);
  const cv = new DataView(cue.buffer);
  cv.setUint32(0, ms.length, true);
  ms.forEach((m, i) => {
    const o = 4 + i * 24;
    const pos = Math.max(0, Math.round(m.pos));
    cv.setUint32(o, i + 1, true); // id
    cv.setUint32(o + 4, pos, true); // poziția
    cue.set([0x64, 0x61, 0x74, 0x61], o + 8); // 'data'
    cv.setUint32(o + 12, 0, true);
    cv.setUint32(o + 16, 0, true);
    cv.setUint32(o + 20, pos, true); // eșantionul
  });
  pieces.push(chunk('cue ', cue));
  // LIST/adtl: numele (labl) și lungimea zonelor (ltxt)
  const subs = [];
  ms.forEach((m, i) => {
    const name = enc.encode(m.name || `Marker ${i + 1}`);
    const labl = new Uint8Array(4 + name.length + 1);
    new DataView(labl.buffer).setUint32(0, i + 1, true);
    labl.set(name, 4);
    subs.push(chunk('labl', labl));
    if (isRegion(m)) {
      const lt = new Uint8Array(20);
      const lv = new DataView(lt.buffer);
      lv.setUint32(0, i + 1, true);
      lv.setUint32(4, Math.round(m.end - m.pos), true);
      lt.set([0x72, 0x67, 0x6e, 0x20], 8); // 'rgn '
      subs.push(chunk('ltxt', lt));
    }
  });
  const listLen = 4 + subs.reduce((s, x) => s + x.length, 0);
  const adtl = new Uint8Array(listLen);
  adtl.set([0x61, 0x64, 0x74, 0x6c], 0); // 'adtl'
  let o = 4;
  for (const x of subs) {
    adtl.set(x, o);
    o += x.length;
  }
  pieces.push(chunk('LIST', adtl));
  // plst: doar intrările care arată spre o zonă din listă
  if (playlist && playlist.length) {
    const cueOf = new Map(ms.map((m, i) => [m.id, i + 1]));
    const ok = playlist.filter((e) => cueOf.has(e.marker) && isRegion(ms[cueOf.get(e.marker) - 1]));
    if (ok.length) {
      const pl = new Uint8Array(4 + 12 * ok.length);
      const pv = new DataView(pl.buffer);
      pv.setUint32(0, ok.length, true);
      ok.forEach((e, i) => {
        const cid = cueOf.get(e.marker);
        const m = ms[cid - 1];
        pv.setUint32(4 + i * 12, cid, true);
        pv.setUint32(8 + i * 12, Math.round(m.end - m.pos), true);
        pv.setUint32(12 + i * 12, Math.max(1, Math.min(99, Math.round(e.loops) || 1)), true);
      });
      pieces.push(chunk('plst', pl));
    }
  }
  const total = pieces.reduce((s, x) => s + x.length, 0);
  const out = new Uint8Array(total);
  o = 0;
  for (const x of pieces) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}

/** Schimbă unitatea pozițiilor (de ex. alt sample rate): pos * factor. */
export function scaleMarkers(list, factor) {
  if (factor === 1) return list;
  return list.map((m) => ({ ...m, pos: Math.round(m.pos * factor), end: isRegion(m) ? Math.round(m.end * factor) : null }));
}
