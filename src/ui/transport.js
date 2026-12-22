// Panoul de jos, ca în Cool Edit: butoanele de redare, ceasul mare cu cifre verzi (și, în dreapta lui,
// durata totală), zoom-ul și casetele Început / Sfârșit / Durată pentru selecție.

import { h, btn, fitCanvas, setTip, css, showMenu } from './dom.js';
import { _t, dec } from '../i18n.js';
import { getSettings, setSettings } from '../settings.js';
import { TIME_FORMATS, fmtTime, parseTimeFmt } from '../audio/timefmt.js';
import { glowOff } from './playhead.js';
import { drawClock, clockType, loadClockFonts } from './clocks.js';
import { toHex } from './theme.js';
import { applyCeSizes, ceSplitter } from './cesizes.js';

// butoanele „SYNC” de sub ceasul mare (1.33), din Editor și din Multitrack: starea lor o scrie ui/sync.js
export const syncButtons = new Set();

// formatul timpului (1.18): același pe ceasul mare și în câmpuri, în Editor și în Multitrack
const tfmt = () => (TIME_FORMATS[getSettings().timeFormat] ? getSettings().timeFormat : 'dec');
export function timeFormatMenu(x, y) {
  const cur = tfmt();
  showMenu(x, y, [
    { heading: _t('Cum arată timpul') },
    ...Object.entries(TIME_FORMATS).map(([k, f]) => ({ id: `tf-${k}`, label: `${k === cur ? '● ' : ''}${f.name}`, action: () => setTimeFormat(k) })),
  ]);
}
export function setTimeFormat(k) {
  if (!TIME_FORMATS[k]) return;
  setSettings({ timeFormat: k });
  window.dispatchEvent(new CustomEvent('timeformat', { detail: k }));
}

// ---------------------------------------------------------------- cifre cu 7 segmente
const DIGITS = {
  0: 'abcdef',
  1: 'bc',
  2: 'abged',
  3: 'abgcd',
  4: 'fgbc',
  5: 'afgcd',
  6: 'afgedc',
  7: 'abc',
  8: 'abcdefg',
  9: 'abcdfg',
  '-': 'g',
  ' ': '',
};

function segPath(ctx, x0, y0, x1, y1, t) {
  // segment hexagonal între (x0,y0) și (x1,y1), orizontal sau vertical
  const ht = t / 2;
  ctx.beginPath();
  if (y0 === y1) {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + ht, y0 - ht);
    ctx.lineTo(x1 - ht, y0 - ht);
    ctx.lineTo(x1, y0);
    ctx.lineTo(x1 - ht, y0 + ht);
    ctx.lineTo(x0 + ht, y0 + ht);
  } else {
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + ht, y0 + ht);
    ctx.lineTo(x0 + ht, y1 - ht);
    ctx.lineTo(x0, y1);
    ctx.lineTo(x0 - ht, y1 - ht);
    ctx.lineTo(x0 - ht, y0 + ht);
  }
  ctx.closePath();
  ctx.fill();
}

function drawDigit(ctx, x, y, dw, dh, t, lit, on, off) {
  const g = Math.max(1, t * 0.18);
  const xl = x + t / 2;
  const xr = x + dw - t / 2;
  const yt = y + t / 2;
  const ym = y + dh / 2;
  const yb = y + dh - t / 2;
  const segs = {
    a: [xl + g, yt, xr - g, yt],
    g: [xl + g, ym, xr - g, ym],
    d: [xl + g, yb, xr - g, yb],
    f: [xl, yt + g, xl, ym - g],
    b: [xr, yt + g, xr, ym - g],
    e: [xl, ym + g, xl, yb - g],
    c: [xr, ym + g, xr, yb - g],
  };
  for (const [k, s] of Object.entries(segs)) {
    const isOn = lit.includes(k);
    ctx.fillStyle = isOn ? on : off;
    ctx.shadowBlur = isOn && !glowOff() ? t * 1.6 : 0; // 1.48: fără lumină la temele „pe negru”
    segPath(ctx, s[0], s[1], s[2], s[3], t);
  }
  ctx.shadowBlur = 0;
}

/** Desenează un text ca „1:23.456” cu cifre LCD. Întoarce lățimea. */
export function drawSevenSeg(ctx, text, x, y, dh, on = null, off = null, measureOnly = false) {
  on = on || css('--seg-on') || '#3dff6e';
  off = off || css('--seg-off') || '#0d2a15';
  const dw = dh * 0.52;
  const t = Math.max(2, dh * 0.12);
  const gap = dh * 0.16;
  let cx = x;
  ctx.save();
  ctx.shadowColor = on;
  for (const ch of text) {
    if (ch === ':' || ch === '.') {
      const w = dh * 0.22;
      if (!measureOnly) {
        ctx.fillStyle = on;
        ctx.shadowBlur = glowOff() ? 0 : t * 1.2;
        const r = t * 0.55;
        const dx = cx + w / 2 - gap / 3;
        if (ch === ':') {
          ctx.fillRect(dx - r, y + dh * 0.3 - r, 2 * r, 2 * r);
          ctx.fillRect(dx - r, y + dh * 0.7 - r, 2 * r, 2 * r);
        } else ctx.fillRect(dx - r, y + dh - 2 * r, 2 * r, 2 * r);
        ctx.shadowBlur = 0;
      }
      cx += w;
    } else {
      if (!measureOnly) drawDigit(ctx, cx, y, dw, dh, t, DIGITS[ch] || '', on, off);
      cx += dw + gap;
    }
  }
  ctx.restore();
  return cx - x;
}

// ---------------------------------------------------------------- microfonul colorat (1.50)
const MIC_STOPS = [
  [0, '#2ecc40'],
  [0.5, '#2ecc40'],
  [0.62, '#ffd21f'],
  [0.8, '#ffd21f'],
  [0.88, '#ff3b30'],
  [1, '#ff3b30'],
];

/** Locul pe iconiță (0 = jos, 1 = sus) pentru un nivel în dB, cu pragurile indicatoarelor (−12 dB galben, −3 dB roșu). */
export function micFill(db) {
  if (!isFinite(db) || db <= -60) return 0;
  if (db <= -12) return ((db + 60) / 48) * 0.56;
  if (db <= -3) return 0.56 + ((db + 12) / 9) * 0.28;
  return Math.min(1, 0.84 + ((db + 3) / 3) * 0.16);
}

/** Un gradient în iconița microfonului (în coordonatele ei, 24×24: jos y = 21, sus y = 3); întoarce opririle lui. */
function micGradient(button, id) {
  const svg = button.querySelector('svg');
  const NS = 'http://www.w3.org/2000/svg';
  const defs = document.createElementNS(NS, 'defs');
  const g = document.createElementNS(NS, 'linearGradient');
  g.setAttribute('id', id);
  g.setAttribute('gradientUnits', 'userSpaceOnUse');
  for (const [k, v] of [['x1', 0], ['y1', 21], ['x2', 0], ['y2', 3]]) g.setAttribute(k, v);
  const stops = [];
  for (let i = 0; i < MIC_STOPS.length + 2; i++) {
    const st = document.createElementNS(NS, 'stop');
    g.appendChild(st);
    stops.push(st);
  }
  defs.appendChild(g);
  svg.insertBefore(defs, svg.firstChild);
  svg.setAttribute('stroke', `url(#${id})`);
  svg.classList.add('mic-grad');
  return stops;
}

/** Culorile până la `f`, deasupra gri (opririle de peste `f` se strâng pe `f`, cum cere SVG-ul). */
function setMicStops(stops, f) {
  MIC_STOPS.forEach(([o, c], i) => {
    stops[i].setAttribute('offset', String(Math.min(o, f)));
    stops[i].setAttribute('stop-color', c);
    stops[i].removeAttribute('stop-opacity');
  });
  const off = stops[MIC_STOPS.length];
  const end = stops[MIC_STOPS.length + 1];
  for (const st of [off, end]) {
    st.setAttribute('stop-color', '#6b7280');
    st.setAttribute('stop-opacity', f >= 1 ? '0' : '0.55');
  }
  off.setAttribute('offset', String(f));
  end.setAttribute('offset', '1');
}

// ---------------------------------------------------------------- panoul
export class TransportPanel {
  /**
   * o = {prefix, onPlay, onStop, onLoop, onHome, onEnd, onRew, onFf, onZoomIn, onZoomOut, onZoomSel, onFit,
   *      onSelEdit(a, b), onSpeed(buton)}   (timpi în secunde)
   */
  constructor(o) {
    this.o = o;
    const p = o.prefix;
    // altă temă: ceasul mare se redesenează în culorile ei
    window.addEventListener('themechange', () => this.drawTimer(this.last ? this.last.time || 0 : 0, true));
    this.playBtn = btn('play', null, () => o.onPlay(), { title: _t('Redă / Pauză (Space)'), class: 'transport-play big', action: `${p}-play`, size: 20 });
    this.loopBtn = btn('loop', null, () => o.onLoop(), { title: _t('Repetă selecția la nesfârșit (L)'), class: 'tog-loop', action: `${p}-loop`, size: 18 });
    this.recBtn = btn('rec', null, () => o.onRecord(), {
      title: p === 'mt' ? _t('Înregistrează de la microfon pe pista pregătită (R). Cu o selecție de timp pe pistă: punch-in. Click dreapta: înregistrare programată.') : _t('Înregistrează de la microfon la cursor (R). Click dreapta: înregistrare programată.'),
      class: 'rec-btn',
      action: `${p}-rec`,
      size: 18,
    });
    // înregistrarea programată (1.19, ca „Timed Record Mode” din Cool Edit Pro)
    this.recBtn.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (o.onTimedRecord) o.onTimedRecord();
    });
    this.monBtn = btn('mic', null, () => o.onMonitor(), { title: _t('Arată nivelul microfonului pe indicatoare (fără să înregistreze)'), class: 'tog-mon', action: `${p}-monitor`, size: 18 });
    // 1.50 (varianta B): microfonul verde-galben-roșu; cât se aude microfonul, culorile urcă după nivel
    this.micStops = micGradient(this.monBtn, `${p}-mic-grad`);
    this.micLevel(null);
    // 1.50 (varianta A): butonul Pauză, între Play și Înregistrare: pune pe pauză redarea sau înregistrarea
    this.pauseBtn = btn('pause', null, () => o.onPause && o.onPause(), { title: _t('Pauză: oprește pe loc redarea sau înregistrarea; apeși din nou și continuă (P)'), class: 'tog-pause', action: `${p}-pause`, size: 18 });
    this.pauseBtn.disabled = true;
    // viteza de redare (1.13): 0,5× … 3×, cu tonul vocii neschimbat
    this.speedBtn = btn(null, '1×', () => o.onSpeed && o.onSpeed(this.speedBtn), { title: _t('Viteza de redare (tonul vocii rămâne același) · [ și ] = mai încet / mai repede'), class: 'speed-btn', action: `${p}-speed` });
    // tempo și metronom (1.22, varianta A aleasă de proprietar: în panoul de jos, cu pictograma de metronom)
    this.tempoBox = null;
    if (o.onMetronome) {
      this.metroBtn = btn('metronome', null, () => o.onMetronome(), { title: _t('Metronom: clicuri pe bătăi la redare și la înregistrare (nu intră în export). Click dreapta: setări'), class: 'tog-metro', action: `${p}-metronome`, size: 20 });
      this.metroBtn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        o.onTempo();
      });
      this.tempoBtn = h('button', { class: 'btn tempo-btn', 'data-action': `${p}-tempo`, 'data-tip': _t('Tempo-ul și măsura proiectului (click = setări: BPM, măsură, metronom, rigla în bare)'), 'aria-label': _t('Tempo-ul proiectului') }, h('span', { class: 'tempo-note' }, '♩'), h('b', { class: 'tempo-bpm' }, '120'), h('span', { class: 'tempo-sig' }, '4/4'));
      this.tempoBtn.addEventListener('click', () => o.onTempo());
      this.tempoBox = h('span', { class: 'tp-tempo' }, h('span', { class: 'tp-sep' }), this.metroBtn, this.tempoBtn);
    }
    this.timer = h('canvas', { class: 'big-timer', 'aria-label': _t('Poziția cursorului'), 'data-role': `${p}-timer`, 'data-total': '00:00.000' });
    this.timerBox = h('div', { class: 'timer-box', title: _t("Poziția cursorului; în dreapta, durata totală {0}. Click dreapta: alt format (eșantioane, SMPTE, CD).", p === 'mt' ? _t('a proiectului') : _t('a fișierului')) }, this.timer);
    this.timerBox.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      timeFormatMenu(e.clientX, e.clientY);
    });
    window.addEventListener('timeformat', () => {
      this.total = '';
      this.fill(true);
      this.drawTimer(this.last.time || 0, true);
    });
    // sincronizarea cu alte aparate (1.33, varianta B): butonul „SYNC” sub ceas, cu setările într-un meniu mic
    this.syncBtn = h('button', { type: 'button', class: 'sync-btn s-off', 'data-role': `${p}-sync`, 'aria-haspopup': 'dialog' }, h('span', { class: 'sb-led' }), h('b', {}, 'SYNC'), h('span', { class: 'sb-m' }));
    this.syncBtn.addEventListener('click', () => window.dispatchEvent(new CustomEvent('sync-open', { detail: this.syncBtn })));
    syncButtons.add(this.syncBtn);
    this.clockCol = h('div', { class: 'tp-clock' }, this.timerBox, this.syncBtn);
    this.total = '00:00.000';
    this.fields = {};
    const field = (key) => {
      const input = h('input', { class: 'time-input', 'data-field': `${p}-${key}`, spellcheck: 'false', 'aria-label': key });
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          this.commitField(key, input);
          input.blur();
        } else if (e.key === 'Escape') {
          input.blur();
        }
      });
      input.addEventListener('blur', () => this.commitField(key, input));
      input.addEventListener('focus', () => input.select());
      this.fields[key] = input;
      return input;
    };
    const grid = h(
      'div',
      { class: 'range-grid' },
      h('span'),
      h('span', { class: 'rg-head' }, _t('Început')),
      h('span', { class: 'rg-head' }, _t('Sfârșit')),
      h('span', { class: 'rg-head' }, _t('Durată')),
      h('span', { class: 'rg-label' }, _t('Selecție')),
      field('sel-start'),
      field('sel-end'),
      field('sel-len'),
      // 1.51: și ce se vede pe ecran (rândul „Vedere”, ca în Cool Edit Pro); arătat la tema „Studio clasic”
      h('span', { class: 'rg-label rg-view' }, _t('Vedere')),
      field('view-start'),
      field('view-end'),
      field('view-len'),
    );
    for (const k of ['view-start', 'view-end', 'view-len']) this.fields[k].classList.add('rg-view');
    this.grid = grid;
    this.root = h(
      'div',
      { class: 'transport-panel' },
      (this.tGroup = h(
        'div',
        { class: 'tp-group tp-transport' },
        btn('stop', null, () => o.onStop(), { title: 'Stop', action: `${p}-stop`, size: 18 }),
        this.playBtn,
        this.pauseBtn,
        this.recBtn,
        this.loopBtn,
        this.monBtn,
        h('span', { class: 'tp-sep' }),
        btn('start', null, () => o.onHome(), { title: _t('La început (Home)'), action: `${p}-home`, size: 18 }),
        btn('rew', null, () => o.onRew(), { title: _t('Înapoi 5 secunde (←)'), action: `${p}-rew`, size: 18 }),
        btn('ff', null, () => o.onFf(), { title: _t('Înainte 5 secunde (→)'), action: `${p}-ff`, size: 18 }),
        btn('end', null, () => o.onEnd(), { title: _t('La sfârșit (End)'), action: `${p}-end`, size: 18 }),
        h('span', { class: 'tp-sep' }),
        this.speedBtn,
        this.tempoBox,
      )),
      this.clockCol,
      h(
        'div',
        { class: 'tp-group tp-zoom' },
        btn('zoomin', null, () => o.onZoomIn(), { title: _t('Mărește (rotița pe dunga verde de sus, sau +)'), action: `${p}-zoomin`, size: 18 }),
        btn('zoomout', null, () => o.onZoomOut(), { title: _t('Micșorează (rotița pe dunga verde de sus, sau −)'), action: `${p}-zoomout`, size: 18 }),
        btn('zoomsel', null, () => o.onZoomSel(), { title: _t('Zoom pe selecție (Z)'), action: `${p}-zoomsel`, size: 18 }),
        btn('fit', null, () => o.onFit(), { title: _t('Tot pe ecran (și zoom vertical normal)'), action: `${p}-fit`, size: 18 }),
        h('span', { class: 'tp-sep' }),
        btn('vzoomin', null, () => o.onVZoomIn(), { title: p === 'ed' ? _t('Zoom vertical: undele mai mari (rotița pe undă)') : _t('Zoom vertical: undele mai mari (Alt + rotița)'), action: `${p}-vzoomin`, size: 18 }),
        btn('vzoomout', null, () => o.onVZoomOut(), { title: _t('Zoom vertical: undele mai mici'), action: `${p}-vzoomout`, size: 18 }),
      ),
      h('div', { class: 'spacer' }),
      grid,
    );
    this.last = {};
    // 1.51, tema „Studio clasic” (ca în Cool Edit Pro): marginile de tras (înălțimea panoului, lățimea zoom-ului și
    // a tabelului Selecție / Vedere; ceasul ia ce rămâne)
    applyCeSizes();
    const tipW = _t('Trage ca să muți marginea (dublu click: mărimea obișnuită)');
    const splitH = h('div', { class: 'ce-split-h', title: _t('Trage ca să faci unda mai mare sau panoul de jos mai mare (dublu click: mărimea obișnuită)') });
    const splitA = h('div', { class: 'ce-split ce-split-a', title: tipW });
    const splitB = h('div', { class: 'ce-split ce-split-b', title: tipW });
    this.root.append(splitH, splitA, splitB);
    const zoomG = this.root.querySelector('.tp-zoom');
    ceSplitter(splitH, 'bottom', { axis: 'y', sign: -1, measure: () => this.root.offsetHeight });
    ceSplitter(splitA, 'zoom', { axis: 'x', measure: () => zoomG.offsetWidth, min: () => zoomG.scrollWidth > zoomG.offsetWidth ? zoomG.scrollWidth : 60 });
    ceSplitter(splitB, 'sel', { axis: 'x', sign: -1, measure: () => grid.offsetWidth });
    // SYNC și viteza stau în colțurile ceasului, care umple panoul
    this.clockOv = h('div', { class: 'tp-clock-ov' });
    this.timerBox.appendChild(this.clockOv);
    this.placeForLayout();
    window.addEventListener('themechange', () => this.placeForLayout());
    // 1.52: fonturile ceasurilor noi vin puțin după pornire; atunci ceasul se desenează din nou cu ele
    loadClockFonts().then(() => this.drawTimer((this.last && this.last.time) || 0, true));
    new ResizeObserver(() => {
      this.drawTimer(this.last.time || 0, true);
      this.queueLayout();
    }).observe(this.timerBox);
    window.addEventListener('resize', () => this.drawTimer(this.last.time || 0, true)); // mărimea cifrelor ține de lățime
    new ResizeObserver(() => this.queueLayout()).observe(this.root);
  }

  queueLayout() {
    cancelAnimationFrame(this.layoutRaf);
    this.layoutRaf = requestAnimationFrame(() => this.layoutClock());
  }

  /**
   * Butonul „SYNC” sub ceas, fără să mute restul panoului (butoanele rămân la mijlocul ceasului):
   *  - pe două rânduri, cu loc liber sub ceas (Selecția e în stânga): butonul stă acolo, panoul nu crește;
   *  - totul pe un rând (ecran lat): panoul are jos loc pentru buton;
   *  - ceva chiar sub ceas (ecran foarte îngust): butonul ia loc normal, sub ceas.
   */
  /** Unde stau SYNC, tempo-ul și viteza: lângă ceas (de obicei) sau în colțurile lui (tema „Studio clasic”). */
  placeForLayout() {
    const ce = document.documentElement.dataset.layout === 'ce';
    if (ce === this.ceOn) return;
    this.ceOn = ce;
    if (ce) {
      const left = h('span', { class: 'tp-ov-left' }, this.syncBtn, this.tempoBox);
      this.clockOv.replaceChildren(left, this.speedBtn);
    } else {
      this.clockCol.appendChild(this.syncBtn);
      this.tGroup.append(this.speedBtn);
      if (this.tempoBox) this.tGroup.append(this.tempoBox);
      this.clockOv.replaceChildren();
    }
    this.layoutKey = '';
    this.queueLayout();
    this.drawTimer(this.last.time || 0, true);
  }

  layoutClock() {
    const panel = this.root;
    if (this.ceOn) {
      panel.classList.remove('sync-hang', 'sync-pad');
      return;
    }
    const col = this.clockCol;
    const w = panel.clientWidth;
    const key = `${w}|${col.offsetWidth}`;
    if (!panel.isConnected || !w || key === this.layoutKey) return;
    this.layoutKey = key;
    panel.classList.remove('sync-hang', 'sync-pad');
    const top = col.offsetTop;
    const bottom = top + col.offsetHeight;
    const L = col.offsetLeft;
    const R = L + col.offsetWidth;
    let below = false;
    let overlap = false;
    for (const el of panel.children) {
      if (el === col || !el.offsetHeight || el.offsetTop < bottom) continue;
      below = true;
      if (el.offsetLeft < R && el.offsetLeft + el.offsetWidth > L) overlap = true;
    }
    panel.classList.toggle('sync-hang', !overlap);
    panel.classList.toggle('sync-pad', !below);
  }

  /** Tempo-ul și metronomul afișate (1.22). */
  setTempo(tp, metroOn) {
    if (!this.tempoBox) return;
    const key = `${tp.bpm}|${tp.num}|${tp.den}|${!!metroOn}`;
    if (key === this.tempoKey) return;
    this.tempoKey = key;
    this.tempoBtn.querySelector('.tempo-bpm').textContent = String(Math.round(tp.bpm * 10) / 10).replace('.', dec());
    this.tempoBtn.querySelector('.tempo-sig').textContent = `${tp.num}/${tp.den}`;
    this.metroBtn.classList.toggle('on', !!metroOn);
    this.metroBtn.setAttribute('aria-pressed', String(!!metroOn));
  }

  /** Clipirea butonului de metronom pe fiecare bătaie (prima din bară, mai tare). */
  pulseBeat(accent) {
    if (!this.metroBtn) return;
    const b = this.metroBtn;
    b.classList.remove('beat', 'beat-accent');
    void b.offsetWidth;
    b.classList.add(accent ? 'beat-accent' : 'beat');
    clearTimeout(this.beatT);
    this.beatT = setTimeout(() => b.classList.remove('beat', 'beat-accent'), 140);
  }

  /** Eticheta butonului de viteză („1,5×”); evidențiat când nu e 1×. */
  setSpeed(label, normal) {
    this.speedBtn.querySelector('.btn-label').textContent = label;
    this.speedBtn.classList.toggle('on', !normal);
  }

  commitField(key, input) {
    const s = this.last;
    if (!s.view) return;
    const v = parseTimeFmt(input.value, tfmt(), s.sr || 44100, key === 'sel-len');
    if (!isFinite(v) || v < 0) return this.fill(true);
    const [sa, sb] = s.sel || [s.time, s.time];
    if (key === 'sel-start') this.o.onSelEdit(v, Math.max(v, sb));
    else if (key === 'sel-end') this.o.onSelEdit(Math.min(sa, v), v);
    else if (key === 'sel-len') this.o.onSelEdit(sa, sa + v);
    // 1.51: vederea (ce se vede pe ecran), dacă o schimbi de mână
    const [va, vb] = s.view;
    if (!this.o.onViewEdit) return this.fill(true);
    if (key === 'view-start') this.o.onViewEdit(v, Math.max(v + 0.01, vb));
    else if (key === 'view-end') this.o.onViewEdit(Math.min(va, v - 0.01), v);
    else if (key === 'view-len') this.o.onViewEdit(va, va + Math.max(0.01, v));
  }

  /**
   * Ceasul care umple tot locul lui (1.51, tema „Studio clasic”): cifrele cresc când tragi de margini; TOTAL rămâne
   * lângă, în dreapta. Desenat de clocks.js, în orice tip de ceas (și „Cifre LCD”).
   */
  drawTimerFill(text, time, fmt) {
    const box = this.timerBox;
    const W = Math.max(160, box.clientWidth - 6);
    const H = Math.max(36, box.clientHeight - 6);
    const ctx = fitCanvas(this.timer, W, H);
    const root = document.documentElement;
    const rec = this.last && this.last.recording;
    drawClock(root.dataset.clock || 'lcd', ctx, {
      W,
      H,
      main: text,
      probe: TIME_FORMATS[fmt].probe,
      total: this.total || TIME_FORMATS[fmt].probe,
      sec: Math.max(0, time),
      on: toHex(css('--seg-on')) || '#f2f2f2',
      bg: toHex(css('--clock-bg')) || '#8b929a',
      line: toHex(css('--clock-border')) || '#5b6168',
      label: _t('TOTAL'),
      glow: false, // ca în poză: cifre curate, fără strălucire
      rec: !!rec,
      own: root.dataset.clockOwn !== 'theme',
      font: root.dataset.clockFont || '',
    });
  }

  /**
   * Cât se aude microfonul (1.50): culorile urcă pe iconiță până la nivelul `db` (vârful, în dB). null = toate aprinse
   * (microfonul nu se ascultă). Același prag ca indicatoarele: verde până la −12 dB, galben până la −3 dB, apoi roșu.
   */
  micLevel(db) {
    const f = db == null ? 1 : micFill(db);
    if (f === this.micF) return;
    this.micF = f;
    setMicStops(this.micStops, f);
    this.monBtn.classList.toggle('mic-live', db != null);
  }

  /** s = {time, sel: [a,b] | null, view: [a,b], total, playing, loop, recording, paused} (secunde) */
  update(s) {
    const prev = this.last;
    this.last = s;
    if (prev.playing !== s.playing) {
      this.playBtn.classList.toggle('on', !!s.playing);
      setTip(this.playBtn, s.playing ? _t('Pauză (Space)') : _t('Redă (Space)'));
    }
    if (prev.loop !== s.loop) this.loopBtn.classList.toggle('on', !!s.loop);
    if (prev.recording !== s.recording) {
      this.recBtn.classList.toggle('on', !!s.recording);
      this.timerBox.classList.toggle('recording', !!s.recording);
    }
    if (prev.monitoring !== s.monitoring) this.monBtn.classList.toggle('on', !!s.monitoring);
    // 1.50: Pauza merge cât se redă / înregistrează și cât e pe pauză; aprinsă = pe pauză
    const canPause = !!(s.playing || s.recording || s.paused);
    if (this.pauseBtn.disabled === canPause) this.pauseBtn.disabled = !canPause;
    if (prev.paused !== s.paused) {
      this.pauseBtn.classList.toggle('on', !!s.paused);
      this.recBtn.classList.toggle('paused', !!(s.paused && s.recording));
      this.timerBox.classList.toggle('paused', !!s.paused);
    }
    this.drawTimer(s.time, prev.recording !== s.recording);
    this.fill(false);
  }

  fill(force) {
    const s = this.last;
    if (!s.view) return;
    const fmt = tfmt();
    const sr = s.sr || 44100;
    const set = (key, v) => {
      const el = this.fields[key];
      if (document.activeElement === el && !force) return;
      const txt = fmtTime(Math.max(0, v), fmt, sr, key === 'sel-len');
      if (el.value !== txt) el.value = txt;
    };
    const [sa, sb] = s.sel || [s.time, s.time];
    set('sel-start', sa);
    set('sel-end', sb);
    set('sel-len', sb - sa);
    const [va, vb] = s.view;
    set('view-start', va);
    set('view-end', vb);
    set('view-len', vb - va);
    // durata totală (cerută pe 4 nov 2026): în ceasul mare, la zi după orice modificare
    const tt = fmtTime(Math.max(0, s.total || 0), fmt, sr, true);
    if (tt !== this.total) {
      this.total = tt;
      this.timer.dataset.total = tt;
      this.drawTimer(s.time || 0, true);
    }
  }

  /**
   * Ceasul mare: poziția cu cifre mari și, după o linie, durata totală cu cifre mici (varianta aleasă pe
   * 4 nov 2026). La înregistrare, cifrele sunt roșii și apare un punct roșu.
   */
  drawTimer(time, force) {
    const fmt = tfmt();
    const text = fmtTime(Math.max(0, time), fmt, (this.last && this.last.sr) || 44100);
    if (!force && text === this.lastText) return;
    this.lastText = text;
    if (this.ceOn) return this.drawTimerFill(text, time, fmt);
    // cifre mari, cât încape: la lățimea proprietarului (1707 px) 48 px, pe ecrane mai înguste mai mici
    const vw = window.innerWidth || 1707;
    const dh = vw >= 1600 ? 48 : vw > 1380 ? 38 : vw >= 1120 ? 30 : 26;
    const sh = Math.round(dh * 0.42);
    const H = dh + 22;
    const rec = this.last && this.last.recording;
    const on = rec ? '#ff4a3d' : undefined;
    const off = rec ? '#2a0d0b' : undefined;
    const probe = this.timer.getContext('2d');
    const pr = TIME_FORMATS[fmt].probe;
    const mainW = Math.ceil(drawSevenSeg(probe, pr, 0, 0, dh, undefined, undefined, true));
    const totW = Math.ceil(drawSevenSeg(probe, pr, 0, 0, sh, undefined, undefined, true));
    const W = mainW + totW + 60;
    const ctx = fitCanvas(this.timer, W, H);
    ctx.fillStyle = css('--clock-bg') || '#020403';
    ctx.fillRect(0, 0, W, H);
    // 1.48: celelalte tipuri de ceas (Setări → Aspect → Ceasul); „Cifre LCD” rămâne desenat ca până acum
    const root = document.documentElement;
    const type = clockType(root.dataset.clock);
    if (type !== 'lcd') {
      drawClock(type, ctx, {
        W,
        H,
        main: text,
        probe: pr,
        total: this.total || pr,
        sec: Math.max(0, time),
        on: toHex(css('--seg-on')) || '#3dff6e',
        bg: toHex(css('--clock-bg')) || '#020403',
        line: toHex(css('--clock-border')) || '#1d3a24',
        label: _t('TOTAL'),
        glow: !glowOff(),
        rec: !!rec,
        own: root.dataset.clockOwn !== 'theme',
      font: root.dataset.clockFont || '',
      });
      return;
    }
    const tw = drawSevenSeg(ctx, text, 0, 0, dh, undefined, undefined, true);
    drawSevenSeg(ctx, text, mainW + 14 - tw, (H - dh) / 2, dh, on, off);
    if (rec) {
      ctx.fillStyle = '#ff4a3d';
      ctx.beginPath();
      ctx.arc(10, 10, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    // linia despărțitoare și totalul
    const x0 = mainW + 26;
    ctx.fillStyle = css('--clock-border') || '#1d3a24';
    ctx.fillRect(x0, 10, 1, H - 20);
    ctx.font = `700 ${Math.round(sh * 0.55)}px Inter, system-ui, sans-serif`;
    ctx.fillStyle = on || css('--seg-on') || '#3dff6e';
    ctx.globalAlpha = 0.75;
    ctx.fillText(_t('TOTAL'), x0 + 12, H / 2 - sh * 0.35);
    ctx.globalAlpha = 1;
    const w2 = drawSevenSeg(ctx, this.total, 0, 0, sh, undefined, undefined, true);
    drawSevenSeg(ctx, this.total, W - 10 - w2, H / 2 + 2, sh, on, off);
  }
}
