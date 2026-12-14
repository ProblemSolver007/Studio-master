// Formatul timpului pe ceasul mare și în câmpurile Început / Sfârșit / Durată (1.18, ca „Display Time Format”
// din Cool Edit Pro): click dreapta pe ceas sau Setări → Lucru. Funcții pure (testate în v118).
import { formatTime } from './util.js';
import { _t } from '../i18n.js';
import { DEFAULT_TEMPO, fmtBars, parseBars } from './tempo.js';

// tempo-ul folosit de „Bare și bătăi” (1.22): al proiectului din Multitrack (îl dă app.js)
let tempoSource = () => DEFAULT_TEMPO;
export const setTempoSource = (fn) => (tempoSource = fn);
export const currentTempo = () => tempoSource() || DEFAULT_TEMPO;

export const TIME_FORMATS = {
  dec: { name: _t('Minute și secunde (mm:ss.ms)'), probe: '0:00:00.000' },
  samples: { name: _t('Eșantioane (cadre audio)'), probe: '000000000' },
  smpte30: { name: _t('SMPTE 30 cadre/s (video)'), fps: 30, probe: '00:00:00:00' },
  smpte25: { name: _t('SMPTE 25 cadre/s (EBU, TV în Europa)'), fps: 25, probe: '00:00:00:00' },
  smpte24: { name: _t('SMPTE 24 cadre/s (film)'), fps: 24, probe: '00:00:00:00' },
  cd: { name: _t('CD (75 de cadre pe secundă)'), fps: 75, probe: '000:00:00' },
  bars: { name: _t('Bare și bătăi (tempo-ul proiectului)'), probe: '000:0.000' },
};

const pad = (n, w = 2) => String(n).padStart(w, '0');

/**
 * Timpul `sec` în formatul ales (`sr` = rata de eșantionare, pentru „Eșantioane”). `dur` = e o durată (la „Bare și
 * bătăi” se numără de la 0, nu de la prima bară).
 */
export function fmtTime(sec, fmt = 'dec', sr = 44100, dur = false) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  if (fmt === 'bars') return fmtBars(sec, currentTempo(), dur);
  const F = TIME_FORMATS[fmt] || TIME_FORMATS.dec;
  if (fmt === 'samples') return String(Math.round(sec * sr));
  if (!F.fps) return formatTime(sec);
  // cadre întregi; puțin peste, ca 0,04 s la 25 cadre/s să fie exact cadrul 1
  const frames = Math.floor(sec * F.fps + 1e-6);
  const ff = frames % F.fps;
  const total = Math.floor(frames / F.fps);
  if (fmt === 'cd') return `${pad(Math.floor(total / 60))}:${pad(total % 60)}:${pad(ff)}`;
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor(total / 60) % 60)}:${pad(total % 60)}:${pad(ff)}`;
}

/** Citește un timp scris în formatul ales; merge oricând și „1:23.5” sau „83,5” (secunde). NaN dacă nu se înțelege. */
export function parseTimeFmt(text, fmt = 'dec', sr = 44100, dur = false) {
  const t = String(text).trim().replace(',', '.');
  if (!t) return NaN;
  if (fmt === 'bars') {
    const v = parseBars(t, currentTempo(), dur);
    if (isFinite(v)) return v;
  }
  const F = TIME_FORMATS[fmt] || TIME_FORMATS.dec;
  if (fmt === 'samples' && /^\d+$/.test(t)) return Number(t) / sr;
  const parts = t.split(':');
  if (parts.some((p) => p === '' || isNaN(Number(p)))) return NaN;
  const n = parts.map(Number);
  if (F.fps && !t.includes('.')) {
    if (fmt === 'cd' && n.length === 3) return n[0] * 60 + n[1] + n[2] / F.fps;
    if (fmt !== 'cd' && n.length === 4) return n[0] * 3600 + n[1] * 60 + n[2] + n[3] / F.fps;
  }
  if (parts.length > 3) return NaN;
  return n.reduce((acc, p) => acc * 60 + p, 0);
}
