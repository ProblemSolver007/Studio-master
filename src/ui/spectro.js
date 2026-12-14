// Vederea spectrală din Editor: timpul pe orizontală, frecvența pe verticală (scară logaritmică),
// nivelul în culori. Se calculează pe bucăți (cât să nu blocheze programul) și se păstrează
// până se schimbă fișierul, zoom-ul sau poziția.

import { framePower, powerToDb, logRows, logY, SPECTRO_LUT } from '../audio/spectrum.js';
import { stereoColumn } from '../audio/stereoviews.js';
import { _t } from '../i18n.js';

export const SPEC_FMIN = 30;
const FLOOR_DB = -100; // sub atât = negru
const RANGE_DB = 90; // −10 dBFS și peste = alb
const BUDGET_MS = 14;
// vederile stereo (1.24): puterea adunată pe un rând e mai mare decât a unei singure frecvențe
const ST_FLOOR_DB = -90;
const ST_RANGE_DB = 80;

export class SpectroView {
  constructor(onUpdate) {
    this.onUpdate = onUpdate; // cere o redesenare (din Editor)
    this.key = '';
    this.lanes = [];
    this.col = 0;
    this.timer = 0;
    this.mode = 'freq'; // 'freq' (frecvențe, câte un lan pe canal), 'pan' sau 'phase' (1.24: un singur lan, stereo)
  }

  /**
   * Mărimea ferestrei FFT: ~93 ms (4096 la 44,1 kHz), ca frecvențele joase (bâzâit, bas) să se vadă clar;
   * mai mare când o coloană de pixeli ține mult sunet (zoom departe).
   */
  fftSize(sr, framesPerCol) {
    let n = sr >= 32000 ? 4096 : 2048;
    while (n < framesPerCol * 2 && n < 8192) n <<= 1;
    return n;
  }

  /** Desenează lanurile (câte unul pe canal), pornind calculul dacă vederea s-a schimbat. */
  draw(ctx, buf, version, scrollF, fpp, w, hgt) {
    const dpr = window.devicePixelRatio || 1;
    const stereo = this.mode !== 'freq';
    const nch = stereo ? 1 : buf.channels.length;
    const W = Math.max(1, Math.round(w * dpr));
    const laneH = hgt / nch;
    const H = Math.max(8, Math.round((laneH - 8) * dpr));
    const key = `${this.mode}|${version}|${buf.length}|${scrollF}|${fpp}|${W}|${H}|${nch}`;
    if (key !== this.key || buf !== this.buf) this.start(key, buf, scrollF, fpp, W, H, dpr);
    for (let c = 0; c < nch; c++) {
      const l = this.lanes[c];
      if (l) ctx.drawImage(l.canvas, 0, c * laneH + 4, w, laneH - 8);
    }
  }

  start(key, buf, scrollF, fpp, W, H, dpr) {
    clearTimeout(this.timer);
    this.key = key;
    this.buf = buf;
    this.scrollF = scrollF;
    this.fpp = fpp;
    this.W = W;
    this.dpr = dpr;
    this.n = this.fftSize(buf.sampleRate, fpp / dpr);
    this.stereo = this.mode !== 'freq';
    this.H = H;
    this.rows = this.stereo ? null : logRows(H, this.n, buf.sampleRate, SPEC_FMIN);
    this.power = new Float64Array(this.stereo ? H : (this.n >> 1) + 1);
    this.lanes = (this.stereo ? [0] : buf.channels).map(() => {
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const cx = canvas.getContext('2d');
      const img = cx.createImageData(W, H);
      for (let i = 3; i < img.data.length; i += 4) img.data[i] = 255; // negru opac
      return { canvas, cx, img };
    });
    // coloanele cu sunet: mai departe de sfârșitul fișierului nu e nimic de calculat
    const endCol = Math.ceil(((buf.length - scrollF) / fpp) * dpr);
    this.lastCol = Math.max(0, Math.min(W, endCol));
    this.col = 0;
    this.done = false;
    this.step();
  }

  step() {
    const t0 = performance.now();
    const { buf, n, rows, power, W } = this;
    const H = this.H;
    const nch = buf.channels.length;
    const from = this.col;
    while (this.col < this.lastCol && performance.now() - t0 < BUDGET_MS) {
      const x = this.col++;
      const center = Math.round(this.scrollF + ((x + 0.5) / this.dpr) * this.fpp);
      if (this.stereo) {
        // panorama / faza (1.24): puterea pe rânduri, întinsă puțin pe verticală ca punctele să se vadă
        const L = buf.channels[0];
        const R = buf.channels[nch > 1 ? 1 : 0];
        stereoColumn(L, R, center, n, H, this.mode, power, buf.sampleRate);
        const d = this.lanes[0].img.data;
        for (let r = 0; r < H; r++) {
          const p = power[r] + 0.5 * ((r > 0 ? power[r - 1] : 0) + (r + 1 < H ? power[r + 1] : 0)) + 0.25 * ((r > 1 ? power[r - 2] : 0) + (r + 2 < H ? power[r + 2] : 0));
          const v = (powerToDb(p) - ST_FLOOR_DB) / ST_RANGE_DB;
          const i = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
          const o = (r * W + x) * 4;
          d[o] = SPECTRO_LUT[i * 3];
          d[o + 1] = SPECTRO_LUT[i * 3 + 1];
          d[o + 2] = SPECTRO_LUT[i * 3 + 2];
        }
        continue;
      }
      for (let c = 0; c < nch; c++) {
        framePower(buf.channels[c], center - (n >> 1), n, power, false, 'bh');
        const d = this.lanes[c].img.data;
        for (let r = 0; r < H; r++) {
          let p = 0;
          const lo = rows.lo[r];
          const hi = rows.hi[r];
          if (hi > lo) for (let b = lo; b <= hi; b++) p = power[b] > p ? power[b] : p;
          else p = power[lo] + (power[lo + 1 < power.length ? lo + 1 : lo] - power[lo]) * rows.frac[r];
          const v = (powerToDb(p) - FLOOR_DB) / RANGE_DB;
          const i = v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0;
          const o = (r * W + x) * 4;
          d[o] = SPECTRO_LUT[i * 3];
          d[o + 1] = SPECTRO_LUT[i * 3 + 1];
          d[o + 2] = SPECTRO_LUT[i * 3 + 2];
        }
      }
    }
    for (const l of this.lanes) l.cx.putImageData(l.img, 0, 0, from, 0, this.col - from, H);
    this.onUpdate();
    if (this.col < this.lastCol) this.timer = setTimeout(() => this.step(), 0);
    else this.done = true;
  }

  stop() {
    clearTimeout(this.timer);
    this.key = '';
    this.lanes = [];
  }
}

/** Liniile și etichetele de frecvență (50 Hz … 20 kHz) peste vederea spectrală. */
export function drawFreqScale(ctx, sr, nch, w, hgt, color, text) {
  const laneH = hgt / nch;
  const marks = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((f) => f < sr / 2);
  ctx.save();
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (let c = 0; c < nch; c++) {
    const y0 = c * laneH + 4;
    const hh = laneH - 8;
    for (const f of marks) {
      const y = Math.round(y0 + logY(f, sr, SPEC_FMIN) * hh) + 0.5;
      ctx.fillStyle = color;
      ctx.fillRect(0, y, w, 1);
      const label = f >= 1000 ? `${f / 1000} kHz` : `${f} Hz`;
      const tw = ctx.measureText(label).width;
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(w - tw - 12, y - 7, tw + 8, 14);
      ctx.fillStyle = text;
      ctx.fillText(label, w - tw - 8, y);
    }
  }
  ctx.restore();
}

/** Liniile și etichetele vederilor stereo (1.24): stânga / centru / dreapta sau +180° … −180°. */
export function drawStereoScale(ctx, mode, w, hgt, color, text) {
  const marks =
    mode === 'phase'
      ? [
          [0, '+180°'],
          [0.25, '+90°'],
          [0.5, _t('0° (în fază)')],
          [0.75, '−90°'],
          [1, '−180°'],
        ]
      : [
          [0, _t('Stânga')],
          [0.25, _t('50% stânga')],
          [0.5, _t('Centru')],
          [0.75, _t('50% dreapta')],
          [1, _t('Dreapta')],
        ];
  ctx.save();
  ctx.font = '600 10px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const y0 = 4;
  const hh = hgt - 8;
  for (const [f, label] of marks) {
    const y = Math.round(y0 + f * hh) + 0.5;
    ctx.fillStyle = color;
    ctx.fillRect(0, y, w, 1);
    const tw = ctx.measureText(label).width;
    const ty = Math.min(hgt - 9, Math.max(9, y));
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(w - tw - 12, ty - 7, tw + 8, 14);
    ctx.fillStyle = text;
    ctx.fillText(label, w - tw - 8, ty);
  }
  ctx.restore();
}
