// Sincronizarea cu alte aparate și programe (1.33): MIDI Time Code (MTC), comenzile MMC și ceasul MIDI. Aici doar
// socotelile și mesajele (funcții pure, testate în v133); trimiterea și urmărirea sunt în ui/sync.js.
//
// Pe scurt, pentru cine citește prima dată:
//  - MTC = „ceasul” unui aparat, trimis pe cablul MIDI: ore:minute:secunde:cadre (ca la video). Merge în bucăți de câte
//    un octet („sferturi de cadru”, 4 pe cadru); opt bucăți la rând dau un timp întreg (deci un timp la 2 cadre).
//    Când ceasul sare (Stop, mutat cursorul), se trimite timpul întreg dintr-o dată („full frame”).
//  - MMC = telecomanda: Play, Stop, „mută la” (locate).
//  - Ceasul MIDI = 24 de impulsuri pe pătrime, după tempo; pentru tobe electronice, arpegiatoare, aparate cu ritm.
//  - 29,97 „drop” = televiziunea NTSC: ceasul numără 30 de cadre pe secundă, dar sare peste numerele 00 și 01 la
//    începutul fiecărui minut, în afară de minutele 0, 10, 20… — ca să nu rămână în urmă față de ceasul de perete.

/** Felurile de cadre pe secundă: `fps` = cât numără ceasul, `real` = câte cadre trec de fapt într-o secundă. */
export const SYNC_RATES = {
  24: { id: '24', fps: 24, real: 24, drop: false, code: 0 },
  25: { id: '25', fps: 25, real: 25, drop: false, code: 1 },
  2997: { id: '2997', fps: 30, real: 30000 / 1001, drop: true, code: 2 },
  30: { id: '30', fps: 30, real: 30, drop: false, code: 3 },
};
export const SYNC_RATE_IDS = ['24', '25', '2997', '30'];
export const rateOf = (id) => SYNC_RATES[id] || SYNC_RATES[25];
export const rateByCode = (code) => SYNC_RATE_IDS.map(rateOf).find((r) => r.code === (code & 3));

const DAY = 24 * 3600;
const pad = (n) => String(n).padStart(2, '0');

/** Numărul cadrului (de la 00:00:00:00) → {h, m, s, f}. La „drop” se sar numerele care lipsesc. */
export function framesToTc(n, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  n = Math.max(0, Math.floor(n));
  if (r.drop) {
    // 17982 de cadre în 10 minute, 1798 într-un minut care sare 2 numere
    const d = Math.floor(n / 17982);
    const m = n % 17982;
    n += 18 * d + (m > 1 ? 2 * Math.floor((m - 2) / 1798) : 0);
  }
  const f = n % r.fps;
  const total = Math.floor(n / r.fps);
  return { h: Math.floor(total / 3600) % 24, m: Math.floor(total / 60) % 60, s: total % 60, f };
}

/** {h, m, s, f} → numărul cadrului (de la 00:00:00:00). */
export function tcToFrames(tc, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const n = ((tc.h * 60 + tc.m) * 60 + tc.s) * r.fps + tc.f;
  if (!r.drop) return n;
  const mins = tc.h * 60 + tc.m;
  return n - 2 * (mins - Math.floor(mins / 10));
}

/** Secunde → {h, m, s, f} (cadrul în care cade momentul; puțin peste, ca 0,04 s la 25 cadre/s să fie cadrul 1). */
export const secondsToTc = (sec, rate) => framesToTc(Math.floor(Math.max(0, sec) * (typeof rate === 'string' ? rateOf(rate) : rate).real + 1e-6), rate);

/** {h, m, s, f} → secunde (începutul cadrului). */
export const tcToSeconds = (tc, rate) => tcToFrames(tc, rate) / (typeof rate === 'string' ? rateOf(rate) : rate).real;

export const fmtTc = (tc) => `${pad(tc.h)}:${pad(tc.m)}:${pad(tc.s)}:${pad(tc.f)}`;
export const fmtTcSec = (sec, rate) => fmtTc(secondsToTc(sec, rate));

/**
 * Citește „01:00:00:00” (sau cu „;” înainte de cadre, cum se scrie la „drop”) → secunde; NaN dacă nu e un timp bun.
 * Un cadru care la „drop” nu există (00 sau 01 la început de minut) trece la primul care există.
 */
export function parseTc(text, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const m = /^\s*(\d{1,2})[:.](\d{1,2})[:.](\d{1,2})[:;.](\d{1,2})\s*$/.exec(String(text));
  if (!m) return NaN;
  const tc = { h: +m[1], m: +m[2], s: +m[3], f: +m[4] };
  if (tc.h > 23 || tc.m > 59 || tc.s > 59 || tc.f >= r.fps) return NaN;
  if (r.drop && tc.s === 0 && tc.f < 2 && tc.m % 10) tc.f = 2;
  return tcToSeconds(tc, r);
}

// ---------------------------------------------------------------- mesajele MTC
/** Timpul întreg dintr-o dată („full frame”): F0 7F 7F 01 01 hh mm ss ff F7 (în `hh` și felul cadrelor). */
export function fullFrameMsg(sec, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const tc = secondsToTc(sec % DAY, r);
  return [0xf0, 0x7f, 0x7f, 0x01, 0x01, (r.code << 5) | tc.h, tc.m, tc.s, tc.f, 0xf7];
}

/** Bucata `piece` (0…7) a timpului `tc`: F1 0pppdddd. 0–1 = cadrele, 2–3 = secundele, 4–5 = minutele, 6–7 = orele + felul cadrelor. */
export function qfMsg(tc, rate, piece) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const v = [tc.f & 15, tc.f >> 4, tc.s & 15, tc.s >> 4, tc.m & 15, tc.m >> 4, tc.h & 15, ((tc.h >> 4) & 1) | (r.code << 1)][piece];
  return [0xf1, (piece << 4) | (v & 15)];
}

/**
 * Sferturile de cadru de trimis între secundele `a` (inclusiv) și `b` (exclusiv) ale ceasului (timpul MTC, cu tot cu
 * începutul ales, de ex. 01:00:00:00): [{k, time, msg}]. `k` = al câtelea sfert de la 00:00:00:00; bucata = k % 8, iar
 * cele opt bucăți ale unui rând spun timpul cadrului de la bucata 0 (care e mereu un cadru par). `fromK` = de unde
 * continuă (ca să nu se sară și să nu se repete nimic între două apeluri).
 */
export function qfEvents(a, b, rate, fromK = null) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const q = 4 * r.real;
  let k = fromK != null ? fromK : Math.ceil(a * q - 1e-9);
  const out = [];
  let tc = null;
  for (; k / q < b; k++) {
    const piece = k % 8;
    if (!tc || piece === 0) tc = framesToTc(Math.floor((k - piece) / 4), r);
    out.push({ k, time: k / q, msg: qfMsg(tc, r, piece) });
  }
  return out;
}

/** Primul sfert cu bucata 0 de la secunda `a` încolo (de acolo pornește trimiterea, ca rândul să fie întreg). */
export function firstCycleK(a, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const k = Math.ceil(a * 4 * r.real - 1e-9);
  return Math.ceil(k / 8) * 8;
}

/**
 * Citește MTC-ul primit. `feed(m, t)` cu mesajul citit de `parseMidi` și momentul lui (ms): întoarce
 * {kind: 'full', time, rate} la timpul întreg, {kind: 'qf', time, rate} când s-a strâns un rând de opt bucăți (timpul
 * de *acum*: cel din bucăți + 2 cadre, cât a durat trimiterea lor), altfel null. Bucățile care nu vin în ordine (ceasul
 * merge înapoi, s-a pierdut ceva) se aruncă și se așteaptă un rând nou.
 */
export class MtcReader {
  constructor() {
    this.reset();
  }

  reset() {
    this.parts = new Array(8).fill(0);
    this.expect = 0;
    this.lastAt = -Infinity;
  }

  feed(m, t = 0) {
    if (!m) return null;
    if (m.type === 'mtc') {
      this.expect = 0;
      return { kind: 'full', time: m.time, rate: m.rate };
    }
    if (m.type !== 'mtcqf') return null;
    if (m.piece !== this.expect) {
      this.expect = m.piece === 0 ? 1 : 0;
      if (m.piece === 0) this.parts[0] = m.val;
      return null;
    }
    this.parts[m.piece] = m.val;
    this.lastAt = t;
    if (m.piece < 7) {
      this.expect = m.piece + 1;
      return null;
    }
    this.expect = 0;
    const p = this.parts;
    const rate = rateByCode((p[7] >> 1) & 3);
    const tc = { h: p[6] | ((p[7] & 1) << 4), m: p[4] | ((p[5] & 3) << 4), s: p[2] | ((p[3] & 3) << 4), f: p[0] | ((p[1] & 1) << 4) };
    if (tc.h > 23 || tc.m > 59 || tc.s > 59 || tc.f >= rate.fps) return null;
    return { kind: 'qf', time: (tcToFrames(tc, rate) + 2) / rate.real, rate, tc };
  }
}

// ---------------------------------------------------------------- MMC (telecomanda)
const MMC_CODES = { stop: 1, play: 2, ff: 4, rew: 5, rec: 6, recexit: 7, pause: 9 };

/** Comanda MMC pentru toate aparatele (7F): F0 7F 7F 06 cc F7. */
export const mmcMsg = (cmd) => [0xf0, 0x7f, 0x7f, 0x06, MMC_CODES[cmd] || 1, 0xf7];

/** „Mută la” (locate): F0 7F 7F 06 44 06 01 hh mm ss ff 00 F7. */
export function mmcLocateMsg(sec, rate) {
  const r = typeof rate === 'string' ? rateOf(rate) : rate;
  const tc = secondsToTc(sec % DAY, r);
  return [0xf0, 0x7f, 0x7f, 0x06, 0x44, 0x06, 0x01, (r.code << 5) | tc.h, tc.m, tc.s, tc.f, 0x00, 0xf7];
}

// ---------------------------------------------------------------- ceasul MIDI
export const CLOCK_PPQN = 24;
export const CLOCK = { tick: [0xf8], start: [0xfa], cont: [0xfb], stop: [0xfc] };

/** „Song Position Pointer”: locul în șaisprezecimi (6 impulsuri fiecare), F2 lsb msb. */
export function sppMsg(sixteenths) {
  const n = Math.max(0, Math.min(16383, Math.round(sixteenths)));
  return [0xf2, n & 0x7f, n >> 7];
}

/**
 * Impulsurile ceasului între secundele `a` (inclusiv) și `b` (exclusiv) ale proiectului, după tempo-ul `tp` ({bpm,
 * offset}): [{j, time}]; `j` = al câtelea impuls de la prima bătaie. `fromJ` = de unde continuă.
 */
export function clockEvents(a, b, tp, fromJ = null) {
  const per = 60 / tp.bpm / CLOCK_PPQN;
  const off = tp.offset || 0;
  let j = fromJ != null ? fromJ : Math.ceil((a - off) / per - 1e-9);
  const out = [];
  for (; off + j * per < b; j++) if (j >= 0) out.push({ j, time: off + j * per });
  return out;
}

/**
 * Pornirea ceasului de la secunda `sec`: șaisprezecimea următoare (spp), impulsul ei (j) și momentul ei. La începutul
 * primei bare se trimite „Start”, altfel „Song Position” + „Continue”.
 */
export function clockStart(sec, tp) {
  const per16 = 60 / tp.bpm / 4;
  const spp = Math.max(0, Math.ceil((sec - (tp.offset || 0)) / per16 - 1e-9));
  return { spp, j: spp * 6, time: (tp.offset || 0) + spp * per16, msgs: spp === 0 ? [CLOCK.start] : [sppMsg(spp), CLOCK.cont] };
}
