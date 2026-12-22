// Linia de redare (1.46, varianta B „cu halou”, aleasă de proprietar): linia care merge odată cu redarea sau cu
// înregistrarea, în culoarea temei (--playhead), mult mai vizibilă decât linia subțire de până acum:
// 3 px, cu un contur care o desparte de undă (închis pe culorile deschise, deschis pe cele închise), o lumină în jurul
// ei și un „cap” (triunghi) sus pe undă și pe riglă.
import { inkFor } from './theme.js';

/** Lățimea liniei colorate, în pixeli. */
export const PLAYHEAD_W = 3;
/** Cât de mare e lumina din jurul liniei (pixeli de estompare). */
export const PLAYHEAD_GLOW = 12;

/** 1.48: temele „pe negru” sunt fără strălucire (`data-glow="off"` pe <html>). */
export function glowOff() {
  return typeof document !== 'undefined' && !!document.documentElement && document.documentElement.dataset.glow === 'off';
}

/** Culoarea ca #rrggbb (pentru contrast); culorile rgb()/rgba() sunt citite și ele. */
export function hexOf(color) {
  const c = String(color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`.toLowerCase();
  const m = c.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (m) return `#${[m[1], m[2], m[3]].map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('')}`;
  return '#ffd84a';
}

/** Conturul liniei: închis pe o linie deschisă (galben), deschis pe una închisă (portocaliul temelor deschise). */
export function playheadOutline(color) {
  return inkFor(hexOf(color)) === 'dark' ? 'rgba(0, 0, 0, 0.72)' : 'rgba(255, 255, 255, 0.9)';
}

let haloCache = null;

/**
 * Lumina din jurul liniei, ca o bucată mică de imagine (1.51.1): aceeași lumină ca înainte (linia desenată de două
 * ori cu shadowBlur = PLAYHEAD_GLOW), dar calculată o singură dată pentru o culoare și o densitate a ecranului.
 * Dreptunghiul luminat trece de marginile bucății, deci fiecare rând are exact lumina din mijlocul liniei.
 * Întoarce {canvas, ext, w} (ext = cât iese lumina în stânga liniei, w = lățimea totală, în pixeli CSS) sau null.
 */
export function haloSprite(color, ctx) {
  const t = ctx && ctx.getTransform ? ctx.getTransform() : null;
  const dpr = t && t.a > 0 ? t.a : 1;
  const key = `${color}|${dpr}`;
  if (haloCache && haloCache.key === key) return haloCache;
  if (typeof document === 'undefined') return null;
  const ext = PLAYHEAD_GLOW * 2;
  const w = PLAYHEAD_W + ext * 2;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w * dpr);
  cv.height = 4;
  const c = cv.getContext('2d');
  if (!c) return null;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = color;
  c.shadowColor = color;
  c.shadowBlur = PLAYHEAD_GLOW;
  c.fillRect(ext, -200, PLAYHEAD_W, 400);
  c.fillRect(ext, -200, PLAYHEAD_W, 400);
  haloCache = { key, canvas: cv, ext, w };
  return haloCache;
}

/** Linia pe undă, de la `top`, înaltă `h`, la `x`. */
export function drawPlayhead(ctx, x, top, h, color) {
  const X = Math.round(x);
  const half = Math.floor(PLAYHEAD_W / 2);
  const out = playheadOutline(color);
  ctx.save();
  // conturul: câte un pixel de o parte și de alta
  ctx.fillStyle = out;
  ctx.fillRect(X - half - 1, top, PLAYHEAD_W + 2, h);
  // linia, de două ori cu lumină (haloul se vede mai bine); la temele „pe negru” (1.48), fără lumină.
  // 1.51.1: lumina e o „ștampilă” pregătită o dată (haloSprite) și întinsă pe înălțime: estomparea (shadowBlur)
  // pe toată înălțimea undei, la fiecare desen, făcea selecția trasă cu mouse-ul sacadată (~15 ms pe cadru)
  ctx.fillStyle = color;
  const halo = glowOff() ? null : haloSprite(color, ctx);
  if (halo) ctx.drawImage(halo.canvas, X - half - halo.ext, top, halo.w, h);
  ctx.fillRect(X - half, top, PLAYHEAD_W, h);
  // capul de sus (un triunghi în jos)
  triangle(ctx, X + 0.5, top, 7, 8, color, out);
  ctx.restore();
}

/** Capul liniei pe riglă (un triunghi mare, cu contur). */
export function drawPlayheadHead(ctx, x, rulerH, color) {
  ctx.save();
  triangle(ctx, Math.round(x) + 0.5, rulerH - 13, 8, 13, color, playheadOutline(color));
  ctx.restore();
}

function triangle(ctx, x, y, halfW, hgt, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(x - halfW, y);
  ctx.lineTo(x + halfW, y);
  ctx.lineTo(x, y + hgt);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

/**
 * Cursorul în tema „Studio clasic” (1.51, ca în Cool Edit Pro): o linie punctată subțire pe toată înălțimea, cu un
 * triunghi mic sus. (Cât se redă, linia de redare rămâne cea obișnuită.)
 */
export function drawDottedCursor(ctx, x, hgt, color) {
  const X = Math.round(x);
  ctx.save();
  ctx.fillStyle = color;
  for (let y = 0; y < hgt; y += 4) ctx.fillRect(X, y, 1, 2);
  ctx.beginPath();
  ctx.moveTo(X - 5, 0);
  ctx.lineTo(X + 6, 0);
  ctx.lineTo(X + 0.5, 7);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
