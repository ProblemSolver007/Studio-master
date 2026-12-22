// Indicatoarele de nivel de jos (verde / galben / roșu), ca în Cool Edit.
// Arată vârful fiecărui canal în timpul redării, cu vârful maxim ținut o clipă
// și cu „lumini de distorsiune” care rămân roșii până dai click pe ele.

import { h, fitCanvas, css } from './dom.js';
import { ceSplitter } from './cesizes.js';
import { getMeterAnalysers, onPlay } from '../audio/engine.js';
import { _t } from '../i18n.js';

// 1.48: culorile nivelului (verde, galben, roșu), din temă; se citesc o dată, până la următoarea schimbare a temei
let meterCache = null;
if (typeof window !== 'undefined') window.addEventListener('themechange', () => (meterCache = null));
function meterColors() {
  if (meterCache) return meterCache;
  const pick = (n, d) => (/^#[0-9a-f]{6}$/i.test(css(n)) ? css(n).toLowerCase() : d);
  const dim = (hex) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.19).toString(16).padStart(2, '0')).join('');
  const lo = pick('--meter-lo', '#30e05a');
  const mid = pick('--meter-mid', '#ffd60a');
  const hi = pick('--meter-hi', '#ff3b30');
  meterCache = { lo, mid, hi, loOff: lo === '#30e05a' ? '#0f2e17' : dim(lo), midOff: mid === '#ffd60a' ? '#3a3208' : dim(mid), hiOff: hi === '#ff3b30' ? '#3a1210' : dim(hi) };
  return meterCache;
}

const MIN_DB = -60;
const FALL_DB_PER_S = 24;
const HOLD_MS = 1600;
const LABELS = [-60, -54, -48, -42, -36, -30, -24, -21, -18, -15, -12, -9, -6, -3, 0];

export class LevelMeter {
  constructor() {
    this.canvas = h('canvas', { class: 'meter-canvas', 'aria-label': _t('Indicatoare de nivel (click = șterge semnalul de distorsiune)') });
    // 1.51: în tema „Studio clasic” indicatorul se poate face mai înalt, trăgând de marginea de sus
    const grip = h('div', { class: 'ce-split-h meter-grip', title: _t('Trage ca să faci indicatorul mai înalt sau mai scund (dublu click: mărimea obișnuită)') });
    this.root = h('div', { class: 'meters' }, this.canvas, grip);
    ceSplitter(grip, 'meter', { axis: 'y', sign: -1, measure: () => this.root.offsetHeight });
    this.level = [-Infinity, -Infinity];
    this.hold = [-Infinity, -Infinity];
    this.holdAt = [0, 0];
    this.clip = [false, false];
    this.running = false;
    this.idleSince = 0;
    this.wokeAt = 0;
    this.input = null; // analizoarele microfonului, când se monitorizează intrarea
    this.buf = new Float32Array(2048);
    this.listeners = []; // cine mai vrea nivelul la fiecare cadru (sigla din antet, 1.14.1)
    this.current = null;
    this.canvas.addEventListener('click', () => {
      this.clip = [false, false];
      this.draw();
    });
    new ResizeObserver(() => this.draw()).observe(this.root);
    onPlay(() => this.wake());
  }

  /** fn(analysers) la fiecare cadru cât se ascultă ceva; fn(null) când indicatoarele se opresc. */
  onFrame(fn) {
    this.listeners.push(fn);
  }

  emit(an) {
    for (const fn of this.listeners) fn(an);
  }

  /** Arată nivelul microfonului (analysers) sau, cu null, iar ieșirea. */
  setInput(analysers) {
    this.input = analysers || null;
    this.level = [-Infinity, -Infinity];
    this.hold = [-Infinity, -Infinity];
    this.root.classList.toggle('input', !!this.input);
    this.wake();
    this.draw();
  }

  wake() {
    // la fiecare pornire numărătoarea de liniște o ia de la capăt: sunetul poate ajunge abia peste câteva zeci de ms
    this.idleSince = 0;
    this.wokeAt = performance.now();
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.idleSince = 0;
    const loop = () => {
      if (!this.running) return this.emit(null);
      this.update();
      this.draw();
      this.emit(this.running ? this.current : null);
      if (this.running) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  update() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const an = this.input || getMeterAnalysers();
    this.current = an;
    let active = false;
    for (let c = 0; c < 2; c++) {
      an[c].getFloatTimeDomainData(this.buf);
      let pk = 0;
      for (let i = 0; i < this.buf.length; i++) {
        const v = Math.abs(this.buf[i]);
        if (v > pk) pk = v;
      }
      if (pk >= 0.999) this.clip[c] = true;
      const d = pk > 0 ? 20 * Math.log10(pk) : -Infinity;
      const fallen = this.level[c] - FALL_DB_PER_S * dt;
      this.level[c] = Math.max(d, isFinite(fallen) ? fallen : -Infinity);
      if (this.level[c] < MIN_DB - 1) this.level[c] = -Infinity;
      if (d >= this.hold[c] || now - this.holdAt[c] > HOLD_MS) {
        if (d >= this.hold[c]) {
          this.hold[c] = d;
          this.holdAt[c] = now;
        } else this.hold[c] = Math.max(d, this.hold[c] - FALL_DB_PER_S * 2 * dt);
      }
      if (pk > 1e-4 || isFinite(this.level[c])) active = true;
    }
    // după ce se liniștește totul, oprim bucla (nu consumă procesor degeaba)
    if (!active && !this.input && now - this.wokeAt > 500) {
      if (!this.idleSince) this.idleSince = now;
      else if (now - this.idleSince > 1500) {
        this.running = false;
        this.hold = [-Infinity, -Infinity];
      }
    } else this.idleSince = 0;
  }

  draw() {
    const w = Math.max(100, this.root.clientWidth);
    const H = Math.max(34, Math.min(160, this.root.clientHeight || 34));
    const ctx = fitCanvas(this.canvas, w, H);
    ctx.fillStyle = css('--meter-bg');
    ctx.fillRect(0, 0, w, H);
    const left = 22;
    const right = 30;
    const bw = w - left - right;
    const barH = H <= 34 ? 8 : Math.floor((H - 15) / 2);
    const ys = [4, 4 + barH + 3];
    const xOf = (db) => left + ((Math.max(MIN_DB, Math.min(0, db)) - MIN_DB) / -MIN_DB) * bw;
    const seg = 4;
    // 1.48: culorile nivelului pot fi alese în Atelier (--meter-lo/mid/hi); stinse = aceeași culoare, foarte închisă
    const mc = meterColors();
    const colorAt = (db, on) => {
      if (db > -3) return on ? mc.hi : mc.hiOff;
      if (db > -12) return on ? mc.mid : mc.midOff;
      return on ? mc.lo : mc.loOff;
    };
    ctx.font = '600 9px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 2; c++) {
      const y = ys[c];
      ctx.fillStyle = this.input ? '#ff5a4f' : css('--text-muted');
      ctx.fillText(c === 0 ? _t('S|stânga').split('|')[0] : _t('D|dreapta').split('|')[0], 7, y + barH / 2 + 0.5);
      const lv = this.level[c];
      const lvX = isFinite(lv) ? xOf(lv) : left;
      for (let x = left; x < left + bw; x += seg) {
        const db = MIN_DB + ((x + seg / 2 - left) / bw) * -MIN_DB;
        ctx.fillStyle = colorAt(db, x + seg / 2 <= lvX);
        ctx.fillRect(x, y, seg - 1, barH);
      }
      // vârful ținut
      const hd = this.hold[c];
      if (isFinite(hd) && hd > MIN_DB) {
        const hx = xOf(hd);
        ctx.fillStyle = colorAt(hd, true);
        ctx.fillRect(Math.min(left + bw - 3, hx - 1), y - 1, 3, barH + 2);
      }
      // lumina de distorsiune
      ctx.fillStyle = this.clip[c] ? '#ff3b30' : '#2a1515';
      ctx.fillRect(left + bw + 8, y, 16, barH);
    }
    // scala în dB
    ctx.fillStyle = css('--text-dim');
    ctx.textBaseline = 'alphabetic';
    const pxPerDb = bw / -MIN_DB;
    let lastX = -100;
    if (this.input) {
      // eticheta MICROFON ocupă începutul scalei: sar peste numerele de sub ea
      ctx.font = '700 9px Inter, system-ui, sans-serif';
      lastX = left + 2 + ctx.measureText(_t('MICROFON')).width + 4;
      ctx.font = '600 9px Inter, system-ui, sans-serif';
    }
    for (const d of LABELS) {
      if (pxPerDb < 10 && d % 6 !== 0 && d !== -3) continue;
      const x = xOf(d);
      const t = d === 0 ? '0' : String(d).replace('-', '−');
      const tw = ctx.measureText(t).width;
      const tx = Math.min(left + bw - tw, Math.max(left, x - tw / 2));
      if (tx < lastX + 6) continue;
      ctx.fillText(t, tx, H - 2);
      lastX = tx + tw;
    }
    ctx.fillText('dB', left + bw + 9, H - 2);
    if (this.input) {
      ctx.fillStyle = '#ff5a4f';
      ctx.font = '700 9px Inter, system-ui, sans-serif';
      ctx.fillText(_t('MICROFON'), left + 2, H - 2);
    }
  }
}
