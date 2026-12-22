// Rigla de timp de deasupra pistelor și a formei de undă.

import { formatTime } from '../audio/util.js';
import { beatsAt, timeOfBeat } from '../audio/tempo.js';

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200];

export function chooseStep(pxPerSec, minPx = 90) {
  for (const s of STEPS) if (s * pxPerSec >= minPx) return s;
  return STEPS[STEPS.length - 1];
}

function label(t, step) {
  if (step >= 1) return formatTime(t, false);
  const s = formatTime(t, true);
  return step >= 0.1 ? s.slice(0, -2) : step >= 0.01 ? s.slice(0, -1) : s;
}

/**
 * Pasul riglei în bare și bătăi (1.22): cât de des scriem numere (`label`, în bătăi) și cât de des punem liniuțe
 * (`tick`, în bătăi), după câți pixeli are o bătaie.
 */
export function barSteps(tp, pps) {
  const beatPx = (60 / tp.bpm) * pps;
  const barPx = beatPx * tp.num;
  if (beatPx >= 70) return { label: 1, tick: beatPx >= 160 ? 0.25 : 0.5, beatPx };
  if (barPx >= 60) return { label: tp.num, tick: 1, beatPx };
  let n = 2;
  while (n * barPx < 60 && n < 4096) n *= 2;
  return { label: tp.num * n, tick: tp.num * Math.max(1, n / 4), beatPx };
}

/**
 * Desenează rigla. startSec = timpul la marginea stângă, pps = pixeli pe secundă. Cu `tempo` (1.22, formatul
 * „Bare și bătăi”), rigla arată barele (numere mari) și bătăile (bara.bătaia), ca în Cool Edit Pro.
 */
export function drawRuler(ctx, w, h, startSec, pps, colors, tempo = null) {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, w, h);
  if (tempo) return drawBarRuler(ctx, w, h, startSec, pps, colors, tempo);
  const step = chooseStep(pps);
  const minor = step / 5;
  const endSec = startSec + w / pps;
  // 1.51: colors.flip = rigla stă sub undă (tema „Studio clasic”): gradațiile pornesc de sus, numerele dedesubt
  const flip = !!colors.flip;
  ctx.strokeStyle = colors.tick;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let t = Math.floor(startSec / minor) * minor; t <= endSec; t += minor) {
    const x = Math.round((t - startSec) * pps) + 0.5;
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    ctx.moveTo(x, flip ? 0 : h);
    ctx.lineTo(x, flip ? (major ? 9 : 4) : major ? h - 12 : h - 5);
  }
  ctx.stroke();
  ctx.fillStyle = colors.text;
  ctx.font = flip ? '700 10px Tahoma, Verdana, Inter, system-ui, sans-serif' : '11px Inter, system-ui, sans-serif';
  ctx.textBaseline = flip ? 'bottom' : 'top';
  for (let t = Math.max(0, Math.floor(startSec / step) * step); t <= endSec; t += step) {
    const x = Math.round((t - startSec) * pps);
    ctx.fillText(label(t, step), flip ? x + 2 : x + 4, flip ? h - 3 : 5);
  }
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, flip ? 0 : h - 1, w, 1);
  return step;
}

function drawBarRuler(ctx, w, h, startSec, pps, colors, tp) {
  const st = barSteps(tp, pps);
  const endSec = startSec + w / pps;
  const b0 = Math.floor(beatsAt(tp, startSec) / st.tick) * st.tick;
  const b1 = beatsAt(tp, endSec);
  ctx.lineWidth = 1;
  ctx.textBaseline = 'top';
  for (let b = b0, guard = 0; b <= b1 && guard < 5000; b += st.tick, guard++) {
    const t = timeOfBeat(tp, b);
    const x = Math.round((t - startSec) * pps) + 0.5;
    const isBar = Math.abs(b / tp.num - Math.round(b / tp.num)) < 1e-6;
    const isBeat = Math.abs(b - Math.round(b)) < 1e-6;
    const isLabel = Math.abs(b / st.label - Math.round(b / st.label)) < 1e-6;
    ctx.fillStyle = isBar ? colors.text : colors.tick;
    const len = isBar && isLabel ? h : isBar ? 12 : isBeat ? 8 : 4;
    ctx.fillRect(x - 0.5, h - len, 1, len);
    if (!isLabel || t < 0) continue;
    const bi = Math.round(b);
    const bar = Math.floor(bi / tp.num) + 1;
    const beat = bi - (bar - 1) * tp.num + 1;
    if (isBar) {
      ctx.fillStyle = colors.text;
      ctx.font = '700 12px Inter, system-ui, sans-serif';
      ctx.fillText(String(bar), x + 4, 4);
    } else {
      ctx.fillStyle = colors.tick;
      ctx.font = '10px Inter, system-ui, sans-serif';
      ctx.fillText(`${bar}.${beat}`, x + 3, h - 15);
    }
  }
  ctx.fillStyle = colors.line;
  ctx.fillRect(0, h - 1, w, 1);
  return st;
}

/** Linii verticale discrete în zona pistelor, aliniate cu rigla (cu `tempo`: barele, iar mai stins bătăile). */
export function drawGrid(ctx, w, h, startSec, pps, color, tempo = null) {
  if (tempo) {
    const st = barSteps(tempo, pps);
    const endSec = startSec + w / pps;
    const step = st.beatPx >= 14 ? 1 : st.label;
    ctx.fillStyle = color;
    for (let b = Math.floor(beatsAt(tempo, startSec) / step) * step, g = 0; b <= beatsAt(tempo, endSec) && g < 5000; b += step, g++) {
      const t = timeOfBeat(tempo, b);
      if (t < 0) continue;
      const bar = Math.abs(b / tempo.num - Math.round(b / tempo.num)) < 1e-6;
      ctx.globalAlpha = bar ? 1 : 0.4;
      ctx.fillRect(Math.round((t - startSec) * pps), 0, 1, h);
    }
    ctx.globalAlpha = 1;
    return;
  }
  const step = chooseStep(pps);
  const endSec = startSec + w / pps;
  ctx.fillStyle = color;
  for (let t = Math.max(0, Math.floor(startSec / step) * step); t <= endSec; t += step) {
    const x = Math.round((t - startSec) * pps);
    ctx.fillRect(x, 0, 1, h);
  }
}
