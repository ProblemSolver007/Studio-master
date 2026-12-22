// Tipurile de ceas (1.48, toate cele 20 alese de proprietar; implicit fiecare în culoarea lui, cu comutator
// „În culoarea temei”). Fiecare tip desenează aceeași așezare ca ceasul de până acum: poziția cu cifre mari în stânga,
// o linie, apoi „TOTAL” și durata totală cu cifre mici. Cifrele stau în căsuțe de lățime fixă, ca să nu „joace”;
// dacă nu încap (litere groase, podoabe în stânga), se micșorează. La temele „pe negru” (data-glow="off") nu
// strălucesc. drawClock(type, ctx, o): o = { W, H, main, probe (cel mai lat text posibil), total, sec, on, bg, line,
// label, glow, rec, own }.
import { _t } from '../i18n.js';
const SEG7 = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', '-': 'g' };
const DOT57 = {
  0: ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], 1: ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  2: ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], 3: ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  4: ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], 5: ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  6: ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], 7: ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  8: ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], 9: ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
};
const PIX35 = { 0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'] };
const INTER = "Inter, 'Noto Sans', system-ui, sans-serif";
const SERIF = "'Noto Serif', 'DejaVu Serif', Georgia, serif";
const MONO = "'DejaVu Sans Mono', 'Noto Sans Mono', Consolas, monospace";
// 1.52: fonturi libere (SIL Open Font License 1.1), în renderer/fonts (doar literele latine), cu nume proprii ca să nu
// se încurce cu cele instalate. Licențele: renderer/fonts/<font>-OFL.txt.
const FONT = {
  orbitron: "'SM Orbitron', " + INTER,
  vt323: "'SM VT323', " + MONO,
  bebas: "'SM Bebas Neue', " + INTER,
  sharetech: "'SM Share Tech Mono', " + MONO,
  monoton: "'SM Monoton', " + INTER,
  blackops: "'SM Black Ops One', " + INTER,
  caveat: "'SM Caveat', " + SERIF,
  courier: "'SM Courier Prime', " + MONO,
  audiowide: "'SM Audiowide', " + INTER,
  patrick: "'SM Patrick Hand', " + SERIF,
  michroma: "'SM Michroma', " + INTER,
  cinzel: "'SM Cinzel', " + SERIF,
  bungee: "'SM Bungee Shade', " + INTER,
  bangers: "'SM Bangers', " + INTER,
  rye: "'SM Rye', " + SERIF,
  fraktur: "'SM UnifrakturMaguntia', " + SERIF,
  pressstart: "'SM Press Start 2P', " + MONO,
  vibes: "'SM Great Vibes', " + SERIF,
  oswald: "'SM Oswald', " + INTER,
  tiltneon: "'SM Tilt Neon', " + INTER,
  rubikglitch: "'SM Rubik Glitch', " + INTER,
  fredoka: "'SM Fredoka', " + INTER,
  spray: "'SM Rubik Spray Paint', " + INTER,
  barcode: "'SM Libre Barcode 39 Text', " + MONO,
};
const FONT_LOADS = [
  ['SM Orbitron', 600], ['SM VT323', 400], ['SM Bebas Neue', 400], ['SM Share Tech Mono', 400], ['SM Monoton', 400], ['SM Black Ops One', 400],
  ['SM Caveat', 700], ['SM Courier Prime', 700], ['SM Audiowide', 400], ['SM Patrick Hand', 400], ['SM Michroma', 400], ['SM Cinzel', 500],
  ['SM Bungee Shade', 400], ['SM Bangers', 400], ['SM Rye', 400], ['SM UnifrakturMaguntia', 400], ['SM Press Start 2P', 400], ['SM Great Vibes', 400],
  ['SM Oswald', 600], ['SM Tilt Neon', 400], ['SM Rubik Glitch', 400], ['SM Fredoka', 600], ['SM Rubik Spray Paint', 400], ['SM Libre Barcode 39 Text', 400],
];

/**
 * „Fontul cifrelor” (1.52): orice font pe ceasurile cu litere. name = numele fontului (și ceasul de la care vine);
 * weight = grosimea fișierului (null: a ceasului, la fonturile cu toate grosimile).
 */
export const CLOCK_FONTS = {
  inter: { name: 'Inter', css: INTER, weight: null },
  serif: { name: 'Noto Serif', css: SERIF, weight: null },
  mono: { name: 'DejaVu Sans Mono', css: MONO, weight: 400 },
  orbitron: { name: 'Orbitron', from: 'dash', css: FONT.orbitron, weight: 600 },
  vt323: { name: 'VT323', from: 'crt', css: FONT.vt323, weight: 400 },
  bebas: { name: 'Bebas Neue', from: 'score', css: FONT.bebas, weight: 400 },
  sharetech: { name: 'Share Tech Mono', from: 'lab', css: FONT.sharetech, weight: 400 },
  monoton: { name: 'Monoton', from: 'retro', css: FONT.monoton, weight: 400 },
  blackops: { name: 'Black Ops One', from: 'stencil', css: FONT.blackops, weight: 400 },
  caveat: { name: 'Caveat', from: 'hand', css: FONT.caveat, weight: 700 },
  courier: { name: 'Courier Prime', from: 'typewriter', css: FONT.courier, weight: 700 },
  audiowide: { name: 'Audiowide', from: 'future', css: FONT.audiowide, weight: 400 },
  patrick: { name: 'Patrick Hand', from: 'chalk', css: FONT.patrick, weight: 400 },
  michroma: { name: 'Michroma', from: 'synth', css: FONT.michroma, weight: 400 },
  cinzel: { name: 'Cinzel', from: 'lux', css: FONT.cinzel, weight: 500 },
  bungee: { name: 'Bungee Shade', from: 'shop', css: FONT.bungee, weight: 400 },
  bangers: { name: 'Bangers', from: 'comic', css: FONT.bangers, weight: 400 },
  rye: { name: 'Rye', from: 'western', css: FONT.rye, weight: 400 },
  fraktur: { name: 'UnifrakturMaguntia', from: 'gothic', css: FONT.fraktur, weight: 400 },
  pressstart: { name: 'Press Start 2P', from: 'arcade', css: FONT.pressstart, weight: 400 },
  vibes: { name: 'Great Vibes', from: 'script', css: FONT.vibes, weight: 400 },
  oswald: { name: 'Oswald', from: 'news', css: FONT.oswald, weight: 600 },
  tiltneon: { name: 'Tilt Neon', from: 'tubes', css: FONT.tiltneon, weight: 400 },
  rubikglitch: { name: 'Rubik Glitch', from: 'glitch', css: FONT.rubikglitch, weight: 400 },
  fredoka: { name: 'Fredoka', from: 'kids', css: FONT.fredoka, weight: 600 },
  spray: { name: 'Rubik Spray Paint', from: 'graffiti', css: FONT.spray, weight: 400 },
  barcode: { name: 'Libre Barcode 39 Text', from: 'barcode', css: FONT.barcode, weight: 400 },
};
/** Fontul ales (necunoscut / gol → al fiecărui ceas). */
export const clockFontKey = (k) => (k && CLOCK_FONTS[k] ? k : '');
let fontsReady = null;
/**
 * Încarcă fonturile ceasurilor (o dată). Pânza nu așteaptă un font: îl încărcăm dinainte și, când e gata, anunțăm
 * („clockfonts”) ca ceasurile să se deseneze din nou cu el.
 */
export function loadClockFonts() {
  if (fontsReady) return fontsReady;
  if (typeof document === 'undefined' || !document.fonts || !document.fonts.load) return (fontsReady = Promise.resolve());
  fontsReady = Promise.all(FONT_LOADS.map(([fam, w]) => document.fonts.load(`${w} 40px '${fam}'`, '0123456789:.').catch(() => null))).then(() => {
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('clockfonts'));
  });
  return fontsReady;
}
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`; };
const isSep = (ch) => ch === ':' || ch === '.';

// --------------------------------------------------------------- cifre din segmente (7 și 14)
function seg(ctx, x0, y0, x1, y1, t) {
  const ht = t / 2;
  ctx.beginPath();
  if (y0 === y1) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + ht, y0 - ht); ctx.lineTo(x1 - ht, y0 - ht); ctx.lineTo(x1, y0); ctx.lineTo(x1 - ht, y0 + ht); ctx.lineTo(x0 + ht, y0 + ht); }
  else if (x0 === x1) { ctx.moveTo(x0, y0); ctx.lineTo(x0 + ht, y0 + ht); ctx.lineTo(x0 + ht, y1 - ht); ctx.lineTo(x0, y1); ctx.lineTo(x0 - ht, y1 - ht); ctx.lineTo(x0 - ht, y0 + ht); }
  else { const a = Math.atan2(y1 - y0, x1 - x0) + Math.PI / 2; const dx = Math.cos(a) * ht * 0.8, dy = Math.sin(a) * ht * 0.8; ctx.moveTo(x0 + dx, y0 + dy); ctx.lineTo(x1 + dx, y1 + dy); ctx.lineTo(x1 - dx, y1 - dy); ctx.lineTo(x0 - dx, y0 - dy); }
  ctx.closePath();
  ctx.fill();
}
function segPainter({ thin = 0.12, skew = 0, fourteen = false, offA = 0.1 } = {}) {
  return {
    cell: (h, ch) => (isSep(ch) ? h * 0.24 : h * 0.56),
    draw(ctx, ch, x, y, h, S) {
      const t = Math.max(2, h * thin);
      ctx.save();
      ctx.transform(1, 0, -skew, 1, skew * (y + h), 0);
      if (isSep(ch)) {
        ctx.fillStyle = S.on; if (S.glow) { ctx.shadowColor = S.on; ctx.shadowBlur = t; }
        const r = t * 0.55, cx = x + h * 0.1;
        if (ch === ':') { ctx.fillRect(cx - r, y + h * 0.3 - r, 2 * r, 2 * r); ctx.fillRect(cx - r, y + h * 0.7 - r, 2 * r, 2 * r); } else ctx.fillRect(cx - r, y + h - 2 * r, 2 * r, 2 * r);
        ctx.restore();
        return;
      }
      const dw = h * 0.5, g = Math.max(1, t * 0.2);
      const xl = x + t / 2, xr = x + dw - t / 2, yt = y + t / 2, ym = y + h / 2, yb = y + h - t / 2, xm = (xl + xr) / 2;
      const segs = { a: [xl + g, yt, xr - g, yt], g: [xl + g, ym, xr - g, ym], d: [xl + g, yb, xr - g, yb], f: [xl, yt + g, xl, ym - g], b: [xr, yt + g, xr, ym - g], e: [xl, ym + g, xl, yb - g], c: [xr, ym + g, xr, yb - g] };
      if (fourteen) Object.assign(segs, { h: [xl + t, yt + t, xm - g, ym - t], i: [xm, yt + g, xm, ym - g], j: [xr - t, yt + t, xm + g, ym - t], k: [xl + t, yb - t, xm - g, ym + t], l: [xm, ym + g, xm, yb - g], m: [xr - t, yb - t, xm + g, ym + t] });
      const lit = SEG7[ch] || '';
      for (const [k, s] of Object.entries(segs)) {
        const on = lit.includes(k);
        ctx.fillStyle = on ? S.on : rgba(S.onHex, offA);
        ctx.shadowColor = S.on; ctx.shadowBlur = on && S.glow ? t * 1.4 : 0;
        seg(ctx, s[0], s[1], s[2], s[3], t);
      }
      ctx.restore();
    },
  };
}

// --------------------------------------------------------------- cifre din puncte și pixeli
function gridPainter(table, cols, rows, { round = true, off = 0.08, gap = 0.18 } = {}) {
  return {
    cell: (h, ch) => (isSep(ch) ? (h / rows) * 2 : (h / rows) * (cols + 1)),
    draw(ctx, ch, x, y, h, S) {
      const p = h / rows, r = (p * (1 - gap)) / 2;
      const dot = (cx, cy, on) => {
        ctx.fillStyle = on ? S.on : rgba(S.onHex, off);
        ctx.shadowColor = S.on; ctx.shadowBlur = on && S.glow ? p * 0.8 : 0;
        if (round) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill(); } else ctx.fillRect(cx - p / 2, cy - p / 2, p + 0.5, p + 0.5);
      };
      if (isSep(ch)) {
        if (ch === ':') { dot(x + p / 2, y + p * (rows > 5 ? 2.5 : 1.5), true); dot(x + p / 2, y + p * (rows > 5 ? 4.5 : 3.5), true); } else dot(x + p / 2, y + p * (rows - 0.5), true);
        return;
      }
      const m = table[ch];
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const on = m && m[j][i] === '1';
        if (on || round) dot(x + p * (i + 0.5), y + p * (j + 0.5), on);
      }
    },
  };
}

// --------------------------------------------------------------- cifre din litere (cu celule fixe, ca să nu „joace”)
const RAINBOW = ['#e63946', '#f4a261', '#e9b949', '#2a9d8f', '#457b9d', '#9b5de5', '#f15bb5', '#00a6e0', '#00a676', '#ff7b00'];
function fontPainter(font, { italic = false, stroke = 0, weight = 400, track = 0.04, outline = null, glitch = false, rainbow = false } = {}) {
  const f = (h) => `${italic ? 'italic ' : ''}${weight} ${Math.round(h * 1.32)}px ${font}`;
  return {
    cell(h, ch, ctx) {
      ctx.font = f(h);
      return isSep(ch) ? ctx.measureText(ch).width + h * track : ctx.measureText('0').width + h * track;
    },
    draw(ctx, ch, x, y, h, S, w) {
      ctx.font = f(h);
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'center';
      ctx.shadowColor = S.on; ctx.shadowBlur = S.glow ? h * 0.22 : 0;
      const by = y + h * 0.99;
      const cx = x + w / 2;
      if (stroke) { ctx.lineWidth = Math.max(1.5, h * stroke); ctx.strokeStyle = S.on; ctx.strokeText(ch, cx, by); }
      else {
        // 1.52: „Glitch” (copii roșii și albastre, mutate), contur („Benzi desenate”), curcubeu („Pentru copii”)
        if (glitch && !S.rec) {
          const sb = ctx.shadowBlur;
          ctx.shadowBlur = 0;
          ctx.fillStyle = 'rgba(255, 40, 90, 0.85)'; ctx.fillText(ch, cx - h * 0.05, by);
          ctx.fillStyle = 'rgba(40, 240, 255, 0.85)'; ctx.fillText(ch, cx + h * 0.05, by + h * 0.02);
          ctx.shadowBlur = sb;
        }
        if (outline) { ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2, h * 0.1); ctx.strokeStyle = outline; ctx.strokeText(ch, cx, by); }
        ctx.fillStyle = isSep(ch) && S.sep ? S.sep : rainbow && S.own && !S.rec && /\d/.test(ch) ? RAINBOW[+ch] : S.on;
        ctx.fillText(ch, cx, by);
      }
      ctx.textAlign = 'left';
    },
  };
}

/** Un ceas cu litere: fontul și felul lor (1.52: „Fontul cifrelor” poate pune alt font). */
const FP = (fam, fo) => ({ fam, fo, p: () => fontPainter(fam, fo) });

// --------------------------------------------------------------- cifre în „căsuțe”: tuburi, plăcuțe, role
function boxPainter(kind) {
  const inner = fontPainter(INTER, { weight: kind === 'nixie' ? 300 : 700 });
  return {
    cell: (h, ch) => (isSep(ch) ? h * 0.24 : h * 0.66),
    draw(ctx, ch, x, y, h, S, w) {
      if (isSep(ch)) {
        ctx.fillStyle = kind === 'flip' && !S.rec ? '#d9d9d9' : S.on;
        const r = h * 0.05, cx = x + w / 2;
        if (ch === ':') { ctx.beginPath(); ctx.arc(cx, y + h * 0.33, r, 0, 7); ctx.arc(cx, y + h * 0.67, r, 0, 7); ctx.fill(); } else { ctx.beginPath(); ctx.arc(cx, y + h * 0.9, r, 0, 7); ctx.fill(); }
        return;
      }
      const bw = w - h * 0.06, bx = x + h * 0.03, rr = h * 0.12;
      ctx.save();
      if (kind === 'nixie') {
        // tubul de sticlă, plasa și cifrele stinse din spate
        ctx.strokeStyle = 'rgba(200, 160, 120, 0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(bx, y - h * 0.08, bw, h * 1.16, [bw / 2, bw / 2, rr, rr]); ctx.stroke();
        ctx.fillStyle = 'rgba(255, 140, 50, 0.05)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255, 170, 110, 0.10)';
        for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(bx + (bw * i) / 6, y); ctx.lineTo(bx + (bw * i) / 6, y + h); ctx.stroke(); }
        ctx.font = `300 ${Math.round(h * 1.0)}px ${INTER}`; ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255, 150, 80, 0.07)';
        for (const d of '8406') ctx.fillText(d, x + w / 2, y + h * 0.86);
        ctx.textAlign = 'left';
        inner.draw(ctx, ch, x, y + h * 0.1, h * 0.76, S, w);
      } else if (kind === 'flip') {
        ctx.fillStyle = '#262626'; ctx.beginPath(); ctx.roundRect(bx, y - h * 0.04, bw, h * 1.08, rr); ctx.fill();
        ctx.fillStyle = '#2e2e2e'; ctx.beginPath(); ctx.roundRect(bx, y - h * 0.04, bw, h * 0.54, [rr, rr, 0, 0]); ctx.fill();
        inner.draw(ctx, ch, x, y + h * 0.1, h * 0.76, { ...S, on: S.rec ? S.on : '#ededed', glow: false }, w);
        ctx.fillStyle = '#0a0a0a'; ctx.fillRect(bx, y + h * 0.5 - 1, bw, 2);
        ctx.fillStyle = '#555'; ctx.fillRect(bx - 1, y + h * 0.44, 2, h * 0.12); ctx.fillRect(bx + bw - 1, y + h * 0.44, 2, h * 0.12);
      } else {
        // rola contorului: cifra de dinainte și cea de după se văd pe jumătate, ca pe un casetofon
        ctx.beginPath(); ctx.rect(bx, y - h * 0.06, bw, h * 1.12); ctx.clip();
        const gr = ctx.createLinearGradient(0, y - h * 0.06, 0, y + h * 1.06);
        gr.addColorStop(0, '#000'); gr.addColorStop(0.25, '#1c1c1c'); gr.addColorStop(0.5, '#262626'); gr.addColorStop(0.75, '#1c1c1c'); gr.addColorStop(1, '#000');
        ctx.fillStyle = gr; ctx.fillRect(bx, y - h * 0.06, bw, h * 1.12);
        const n = +ch, roll = S.roll && S.roll(ch) || 0;
        for (const [d, dy] of [[(n + 9) % 10, -1], [n, 0], [(n + 1) % 10, 1]]) inner.draw(ctx, String(d), x, y + h * 0.12 + (dy - roll) * h * 0.92, h * 0.72, { ...S, on: S.rec ? S.on : '#f2f2f2', glow: false }, w);
        ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(bx, y - h * 0.06, bw, h * 0.2); ctx.fillRect(bx, y + h * 0.92, bw, h * 0.2);
      }
      ctx.restore();
    },
  };
}

// --------------------------------------------------------------- tipurile
export const CLOCK_TYPES = {
  lcd: { name: _t('Cifre LCD'), sub: _t('ca până acum'), p: () => segPainter() },
  led: { name: _t('Ceas deșteptător'), sub: _t('LED roșu'), own: { on: '#ff2d1e', bg: '#0a0101' }, p: () => segPainter({ thin: 0.15, offA: 0.08 }) },
  calc: { name: _t('Calculator de buzunar'), sub: _t('ecran cu cristale lichide'), own: { on: '#1b2117', bg: '#a7b498', line: '#7f8c72', noGlow: true }, p: () => segPainter({ thin: 0.11, skew: 0.09, offA: 0.06 }) },
  vfd: { name: _t('Afișaj fluorescent'), sub: _t('casetofoane și combine muzicale'), own: { on: '#57f5df', bg: '#03100f' }, mesh: true, p: () => segPainter({ thin: 0.09, skew: 0.12, offA: 0.07 }) },
  seg14: { name: _t('Segmente stelate'), sub: _t('afișaje cu 14 segmente'), own: { on: '#ffb52e', bg: '#0c0700' }, p: () => segPainter({ thin: 0.1, fourteen: true, offA: 0.07 }) },
  nixie: { name: _t('Tuburi cu cifre'), sub: _t('tuburile Nixie, anii ’60'), own: { on: '#ff8f3a', bg: '#080402' }, p: () => boxPainter('nixie') },
  flip: { name: _t('Plăcuțe rabatabile'), sub: _t('foi care se întorc'), own: { on: '#ededed', bg: '#0d0d0d' }, p: () => boxPainter('flip') },
  counter: { name: _t('Contor de casetofon'), sub: _t('cifre pe role'), own: { on: '#f2f2f2', bg: '#050505' }, p: () => boxPainter('counter') },
  dots: { name: _t('Matrice de puncte'), sub: _t('panouri cu becuri'), own: { on: '#ffcf3a', bg: '#070500' }, p: () => gridPainter(DOT57, 5, 7, { round: true }) },
  pixel: { name: _t('Joc vechi'), sub: _t('cifre din pixeli'), own: { on: '#7dff5a', bg: '#040a03' }, p: () => gridPainter(PIX35, 3, 5, { round: false, off: 0 }) },
  plain: { name: _t('Simplu, subțire'), sub: _t('litere subțiri'), ...FP(INTER, { weight: 200 }) },
  // 1.51: litere drepte, obișnuite (ceasul temei „Studio clasic”, alb pe gri)
  regular: { name: _t('Obișnuit'), sub: _t('litere drepte, ca pe un ecran de birou'), ...FP(INTER, { weight: 400 }) },
  bold: { name: _t('Gros'), sub: _t('litere groase'), ...FP(INTER, { weight: 800 }) },
  serif: { name: _t('Elegant'), sub: _t('litere cu serife'), own: { on: '#f1e6cf', bg: '#0b0906' }, ...FP(SERIF, { weight: 400 }) },
  mono: { name: _t('Terminal'), sub: _t('ca în Konsole'), own: { on: '#3dff6e', bg: '#020602' }, term: true, ...FP(MONO, { weight: 400, track: 0 }) },
  stopwatch: { name: _t('Cronometru'), sub: _t('cifre înclinate, de sport'), own: { on: '#ffffff', sep: '#ffd21f', bg: '#060606' }, ...FP(INTER, { weight: 800, italic: true }) },
  neon: { name: _t('Tub de neon'), sub: _t('firmă luminoasă'), own: { on: '#ff4fd8', bg: '#07020a' }, ...FP(INTER, { weight: 300, stroke: 0.045 }) },
  studio: { name: _t('Ceas de studio radio'), sub: _t('cerc cu 60 de puncte'), deco: 'ring', ...FP(INTER, { weight: 600 }) },
  analog: { name: _t('Cadran cu ace'), sub: _t('minute și secunde'), deco: 'dial', ...FP(INTER, { weight: 500 }) },
  ruler: { name: _t('Riglă care curge'), sub: _t('ca banda unui magnetofon'), deco: 'ruler', ...FP(INTER, { weight: 600 }) },
  binary: { name: _t('Binar'), sub: _t('becuri aprinse și stinse'), deco: 'binary', ...FP(INTER, { weight: 600 }) },
  // 1.52: ceasuri noi, cu fonturi libere
  dash: { name: _t('Tablou de bord'), sub: _t('cifre ca la o mașină modernă'), own: { on: '#3ad7ff', bg: '#020c14' }, ...FP(FONT.orbitron, { weight: 600, track: 0.06 }) },
  crt: { name: _t('Monitor vechi'), sub: _t('ecran cu linii, chihlimbar'), own: { on: '#ffb000', bg: '#120a00' }, fx: 'scan', ...FP(FONT.vt323, { weight: 400, track: 0 }) },
  score: { name: _t('Tabelă de stadion'), sub: _t('cifre înalte, de scor'), own: { on: '#ffffff', sep: '#ff3b30', bg: '#0b1d0f' }, ...FP(FONT.bebas, { weight: 400, track: 0.08 }) },
  lab: { name: _t('Aparat de măsură'), sub: _t('cifre tehnice, de laborator'), own: { on: '#e8f1f2', bg: '#101417' }, ...FP(FONT.sharetech, { weight: 400, track: 0.02 }) },
  retro: { name: _t('Neon anii ’80'), sub: _t('litere cu dungi'), own: { on: '#ff4fd8', bg: '#0b0216' }, ...FP(FONT.monoton, { weight: 400, track: 0.04 }) },
  stencil: { name: _t('Șablon'), sub: _t('cifre vopsite cu șablonul'), own: { on: '#c8c28a', bg: '#1c1f14', noGlow: true }, ...FP(FONT.blackops, { weight: 400, track: 0.05 }) },
  hand: { name: _t('Scris de mână'), sub: _t('cerneală pe hârtie dictando'), own: { on: '#1d3a8a', bg: '#f6f1e2', line: '#c9c2ad', noGlow: true }, fx: 'paper', ...FP(FONT.caveat, { weight: 700, track: 0.02 }) },
  typewriter: { name: _t('Mașină de scris'), sub: _t('litere bătute pe hârtie'), own: { on: '#1a1a1a', bg: '#efe9da', line: '#bdb5a2', noGlow: true }, ...FP(FONT.courier, { weight: 700, track: 0 }) },
  future: { name: _t('Futurist'), sub: _t('litere rotunjite, de film SF'), own: { on: '#b69cff', bg: '#0a0714' }, ...FP(FONT.audiowide, { weight: 400, track: 0.04 }) },
  chalk: { name: _t('Cretă pe tablă'), sub: _t('ca la școală'), own: { on: '#f2f2ea', bg: '#24382c', line: '#5f7566', noGlow: true }, fx: 'chalk', ...FP(FONT.patrick, { weight: 400, track: 0.03 }) },
  synth: { name: _t('Sintetizator'), sub: _t('litere late, portocalii'), own: { on: '#ff8a1f', bg: '#0c0602' }, ...FP(FONT.michroma, { weight: 400, track: 0.02 }) },
  lux: { name: _t('Ceas de lux'), sub: _t('cifre aurii, subțiri'), own: { on: '#e8c77a', bg: '#0b0906' }, ...FP(FONT.cinzel, { weight: 500, track: 0.04 }) },
  shop: { name: _t('Firmă de magazin'), sub: _t('litere cu umbră, ca pe o firmă'), own: { on: '#ffd23f', bg: '#0d1a3a', noGlow: true }, ...FP(FONT.bungee, { weight: 400, track: 0.03 }) },
  comic: { name: _t('Benzi desenate'), sub: _t('galben, cu contur negru'), own: { on: '#ffe14d', bg: '#d7261e', line: '#7a1410', noGlow: true }, fx: 'halftone', ...FP(FONT.bangers, { weight: 400, track: 0.06, outline: '#111111' }) },
  western: { name: _t('Vestul sălbatic'), sub: _t('litere de lemn, pe un afiș vechi'), own: { on: '#5a3311', bg: '#ead7a8', line: '#b79d6b', noGlow: true }, ...FP(FONT.rye, { weight: 400, track: 0.03 }) },
  gothic: { name: _t('Gotic'), sub: _t('litere de carte veche'), own: { on: '#e9dcc0', bg: '#1a1410' }, ...FP(FONT.fraktur, { weight: 400, track: 0.04 }) },
  arcade: { name: _t('Consolă de jocuri'), sub: _t('pixeli mari, pe televizor'), own: { on: '#7cf7ff', bg: '#14072b' }, fx: 'scan', ...FP(FONT.pressstart, { weight: 400, track: 0.02 }) },
  script: { name: _t('Caligrafie'), sub: _t('scris frumos, înclinat'), own: { on: '#f3d9ff', bg: '#170b1f' }, ...FP(FONT.vibes, { weight: 400, track: 0.02 }) },
  news: { name: _t('Știri TV'), sub: _t('ca pe banda de jos a știrilor'), own: { on: '#ffffff', bg: '#0b1630', line: '#2b3b63', noGlow: true }, fx: 'news', ...FP(FONT.oswald, { weight: 600, track: 0.04 }) },
  tubes: { name: _t('Neon cursiv'), sub: _t('tuburi de neon albastre'), own: { on: '#4fc3ff', bg: '#020617' }, ...FP(FONT.tiltneon, { weight: 400, track: 0.04 }) },
  glitch: { name: _t('Glitch'), sub: _t('imagine care „sare”'), own: { on: '#ffffff', bg: '#050505', noGlow: true }, ...FP(FONT.rubikglitch, { weight: 400, track: 0.04, glitch: true }) },
  kids: { name: _t('Pentru copii'), sub: _t('fiecare cifră în altă culoare'), own: { on: '#3a3a3a', bg: '#fff8e7', line: '#e6d9b8', noGlow: true }, ...FP(FONT.fredoka, { weight: 600, track: 0.04, rainbow: true }) },
  graffiti: { name: _t('Graffiti'), sub: _t('vopsea cu spray, pe zid'), own: { on: '#7dff4f', bg: '#3a1d14' }, fx: 'brick', ...FP(FONT.spray, { weight: 400, track: 0.03 }) },
  barcode: { name: _t('Cod de bare'), sub: _t('timpul, ca la casa de marcat'), own: { on: '#111111', bg: '#ffffff', line: '#cccccc', noGlow: true }, ...FP(FONT.barcode, { weight: 400, track: 0 }) },
};

function paint(ctx, painter, text, x, y, h, S, measure) {
  let cx = x;
  for (const ch of text) {
    const w = painter.cell(h, ch, ctx);
    if (!measure) painter.draw(ctx, ch, cx, y, h, S, w);
    cx += w;
  }
  return cx - x;
}

export function drawClock(type, ctx, o) {
  const T = CLOCK_TYPES[type] || CLOCK_TYPES.lcd;
  const own = o.own && T.own;
  const onHex = o.rec ? '#ff4a3d' : own ? T.own.on : o.on;
  const S = { on: onHex, onHex, rec: !!o.rec, glow: o.glow && !(own && T.own.noGlow), sep: !o.rec && own && T.own.sep, roll: o.roll, own: !!own };
  const { W, H } = o;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = own ? T.own.bg : o.bg;
  ctx.fillRect(0, 0, W, H);
  if (own) fxUnder(ctx, W, H, T);
  // „Fontul cifrelor” (1.52): pe ceasurile cu litere, alt font (cu felul literelor ceasului: contur, înclinare…)
  const CF = o.font && T.fam ? CLOCK_FONTS[o.font] : null;
  const P = CF ? fontPainter(CF.css, { ...T.fo, weight: CF.weight || T.fo.weight || 400 }) : T.p();
  let left = 14;
  let mainH = H * 0.66;
  let mainY = (H - mainH) / 2;
  // podoabele unor tipuri, în stânga cifrelor sau sub ele
  if (T.deco === 'ring' || T.deco === 'dial') {
    const r = H / 2 - 5, cx = 10 + r, cy = H / 2;
    if (T.deco === 'ring') {
      const s = Math.floor(o.sec % 60);
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
        const big = i % 5 === 0;
        ctx.fillStyle = i <= s ? onHex : rgba(onHex, 0.13);
        ctx.shadowColor = onHex; ctx.shadowBlur = i <= s && S.glow ? 4 : 0;
        ctx.beginPath(); ctx.arc(cx + Math.cos(a) * r, cy + Math.sin(a) * r, big ? 2.2 : 1.4, 0, 7); ctx.fill();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = onHex; ctx.font = `700 ${Math.round(r * 0.62)}px ${INTER}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(Math.floor(o.sec % 60)).padStart(2, '0'), cx, cy + 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    } else {
      ctx.strokeStyle = rgba(onHex, 0.5); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke();
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82); ctx.lineTo(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95); ctx.stroke(); }
      const hand = (frac, len, w, col) => { const a = frac * Math.PI * 2 - Math.PI / 2; ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * r * len, cy + Math.sin(a) * r * len); ctx.stroke(); };
      hand(((o.sec / 60) % 60) / 60, 0.6, 2.6, onHex);
      hand((o.sec % 60) / 60, 0.88, 1.4, '#ff4a3d');
      ctx.fillStyle = onHex; ctx.beginPath(); ctx.arc(cx, cy, 2.4, 0, 7); ctx.fill();
    }
    left = 2 * r + 24;
    mainH = H * 0.56; mainY = (H - mainH) / 2;
  } else if (T.deco === 'ruler') {
    mainH = H * 0.42; mainY = 7;
  } else if (T.deco === 'binary') {
    // fiecare cifră a poziției, de sus în jos: 8, 4, 2, 1
    const p = (H - 12) / 4;
    let bx = 12;
    for (const ch of o.main) {
      if (isSep(ch)) { bx += p * 0.55; continue; }
      const n = +ch;
      for (let b = 0; b < 4; b++) {
        const on = (n >> (3 - b)) & 1;
        ctx.fillStyle = on ? onHex : rgba(onHex, 0.12); ctx.shadowColor = onHex; ctx.shadowBlur = on && S.glow ? 5 : 0;
        ctx.beginPath(); ctx.arc(bx + p / 2, 6 + p * b + p / 2, p * 0.36, 0, 7); ctx.fill();
      }
      bx += p;
    }
    ctx.shadowBlur = 0;
    left = bx + 12; mainH = H * 0.34; mainY = (H - mainH) / 2;
  }
  let smallH = Math.round(H * 0.27);
  // o.compact (miniaturile din Setări): doar poziția, fără total
  let totW = o.compact ? 0 : paint(ctx, P, o.total, 0, 0, smallH, S, true);
  // cifrele încap întotdeauna: dacă sunt prea late (litere groase, podoabe în stânga), se micșorează
  const roomTot = W * 0.27;
  if (totW > roomTot) { smallH *= roomTot / totW; totW = paint(ctx, P, o.total, 0, 0, smallH, S, true); }
  const room = W - left - (o.compact ? 8 : 26 + totW + 22) - (T.term ? mainH * 0.55 + mainH * 0.5 : 0);
  let mainW = paint(ctx, P, o.probe || o.main, 0, 0, mainH, S, true);
  if (mainW > room) { const k = room / mainW; mainY += (mainH * (1 - k)) / 2; mainH *= k; mainW = paint(ctx, P, o.probe || o.main, 0, 0, mainH, S, true); }
  const x0 = Math.max(left + mainW + 18, W - totW - 30);
  // poziția
  if (T.term) { ctx.fillStyle = rgba(onHex, 0.6); ctx.font = `400 ${Math.round(mainH * 0.7)}px ${MONO}`; ctx.fillText('>', left - 4, mainY + mainH * 0.95); left += mainH * 0.55; }
  const mw = paint(ctx, P, o.main, 0, 0, mainH, S, true);
  paint(ctx, P, o.main, left + (mainW - mw), mainY, mainH, S);
  if (T.term && Math.floor(o.sec * 2) % 2 === 0) { ctx.fillStyle = onHex; ctx.fillRect(left + mainW + 4, mainY + mainH * 0.15, mainH * 0.42, mainH * 0.82); }
  if (T.deco === 'ruler') {
    // rigla trece pe sub acul din mijloc: o gradație pe secundă, numerele la fiecare 5 s
    const top = mainY + mainH + 8, rh = H - top - 4, cx = left + mainW / 2, pps = 14;
    ctx.save(); ctx.beginPath(); ctx.rect(left - 4, top, mainW + 8, rh); ctx.clip();
    ctx.fillStyle = rgba(onHex, 0.08); ctx.fillRect(left - 4, top, mainW + 8, rh);
    const s0 = Math.floor(o.sec - mainW / 2 / pps) - 1;
    ctx.font = `600 ${Math.round(rh * 0.42)}px ${INTER}`; ctx.textAlign = 'center';
    for (let s = s0; s < s0 + mainW / pps + 3; s++) {
      if (s < 0) continue;
      const x = cx + (s - o.sec) * pps;
      if (x < left - 4 || x > left + mainW + 4) continue; // doar în fereastra riglei
      ctx.fillStyle = rgba(onHex, s % 5 === 0 ? 0.9 : 0.45);
      ctx.fillRect(Math.round(x), top + rh - (s % 5 === 0 ? rh * 0.5 : rh * 0.28), 1, rh);
      if (s % 5 === 0) ctx.fillText(String(s), x, top + rh * 0.44);
    }
    ctx.restore();
    ctx.fillStyle = '#ff4a3d'; ctx.fillRect(Math.round(cx) - 1, top - 2, 2, rh + 4);
    ctx.textAlign = 'left';
  }
  if (o.rec) { ctx.fillStyle = '#ff4a3d'; ctx.beginPath(); ctx.arc(8, 8, 3.5, 0, 7); ctx.fill(); }
  // linia și totalul
  ctx.shadowBlur = 0;
  if (o.compact) {
    if (T.mesh) meshOver(ctx, W, H);
    fxOver(ctx, W, H, T, own);
    ctx.restore();
    return;
  }
  ctx.fillStyle = own ? T.own.line || rgba(onHex, 0.3) : o.line;
  ctx.fillRect(x0, 10, 1, H - 20);
  ctx.font = `700 ${Math.round(smallH * 0.55)}px ${INTER}`;
  ctx.fillStyle = onHex; ctx.globalAlpha = 0.75;
  ctx.fillText(o.label || 'TOTAL', x0 + 12, H / 2 - smallH * 0.35);
  ctx.globalAlpha = 1;
  paint(ctx, P, o.total, W - 10 - totW, H / 2 + 2, smallH, S);
  if (T.mesh) meshOver(ctx, W, H);
  fxOver(ctx, W, H, T, own);
  ctx.restore();
}

/**
 * Fundalurile unor ceasuri (1.52), doar în culorile lor: hârtie dictando, puncte de tipar (benzi desenate),
 * banda roșie a știrilor, cărămizi.
 */
function fxUnder(ctx, W, H, T) {
  if (T.fx === 'paper') {
    ctx.fillStyle = 'rgba(70, 110, 190, 0.16)';
    const step = Math.max(8, Math.round(H / 7));
    for (let y = step; y < H; y += step) ctx.fillRect(0, y, W, 1);
    ctx.fillStyle = 'rgba(210, 60, 60, 0.28)';
    ctx.fillRect(Math.round(W * 0.03) + 4, 0, 1, H);
  } else if (T.fx === 'halftone') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    for (let y = 3, r = 0; y < H; y += 6, r++) for (let x = r % 2 ? 6 : 3; x < W; x += 6) { ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 7); ctx.fill(); }
  } else if (T.fx === 'news') {
    ctx.fillStyle = '#d62828';
    ctx.fillRect(0, Math.round(H * 0.86), W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(0, Math.round(H * 0.86), W, 1);
  } else if (T.fx === 'brick') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    const bh = Math.max(8, Math.round(H / 5));
    for (let y = 0, r = 0; y < H; y += bh, r++) {
      ctx.fillRect(0, y, W, 1);
      for (let x = r % 2 ? bh : 0; x < W; x += bh * 2) ctx.fillRect(x, y, 1, bh);
    }
  }
}

/** Efectele de după cifre (1.52): liniile ecranului vechi, praful de cretă. Mereu la fel (fără pâlpâit). */
function fxOver(ctx, W, H, T, own) {
  if (T.fx === 'scan') {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
  } else if (T.fx === 'chalk' && own) {
    // puncte mici de culoarea tablei, peste cifre: creta nu acoperă tot
    ctx.fillStyle = T.own.bg;
    let r = 12345;
    const n = Math.round((W * H) / 26);
    for (let i = 0; i < n; i++) {
      r = (r * 1103515245 + 12345) >>> 0;
      const x = r % W;
      r = (r * 1103515245 + 12345) >>> 0;
      const y = r % H;
      ctx.globalAlpha = 0.35 + ((r >>> 8) % 50) / 100;
      ctx.fillRect(x, y, 1.2, 1.2);
    }
    ctx.globalAlpha = 1;
  }
}

/** Plasa fină a afișajului fluorescent. */
function meshOver(ctx, W, H) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < W; x += 3) ctx.fillRect(x, 0, 1, H);
  for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1);
}

/** Tipul ales (necunoscut → cel de până acum). */
export const clockType = (k) => (CLOCK_TYPES[k] ? k : 'lcd');
/** Are tipul o culoare a lui (roșu, portocaliu…)? Altfel e mereu în culoarea temei. */
export const hasOwnColor = (k) => !!(CLOCK_TYPES[k] && CLOCK_TYPES[k].own);
