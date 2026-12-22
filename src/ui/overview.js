// Banda de sus cu TOATĂ unda (ca în ocenaudio): arată unde ești și te lasă să alegi ce vezi.
//  - tragi de dreptunghiul luminos = te muți prin fișier;
//  - tragi de marginile lui = zoom;
//  - tragi pe o zonă din afara lui = vezi exact zona aleasă;
//  - click = centrează acolo; dublu-click = tot pe ecran.

import { h, fitCanvas, css } from './dom.js';
import { _t } from '../i18n.js';
import { drawLivePeaks } from './livewave.js';

const EDGE = 6;

export class Overview {
  /**
   * o = {height, total(), view() -> [a, b], setView(a, b), cursor(), selection() -> [a,b]|null,
   *      drawContent(ctx, w, h, total), contentKey(), fit(), markers() -> [poziții] (opțional)}
   * Unitățile (secunde sau cadre) sunt alese de cel care folosește banda.
   */
  constructor(o) {
    this.o = o;
    this.height = o.height || 44;
    this.canvas = h('canvas', { class: 'overview-canvas', 'aria-label': _t('Toată unda: trage ca să alegi ce vezi') });
    this.root = h('div', { class: 'overview' }, this.canvas);
    this.cache = document.createElement('canvas');
    this.cacheKey = '';
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerup', (e) => this.up(e));
    this.canvas.addEventListener('dblclick', () => this.o.fit());
    new ResizeObserver(() => this.draw()).observe(this.root);
    window.addEventListener('themechange', () => {
      this.cacheKey = '';
      this.draw();
    });
  }

  get w() {
    return Math.max(50, this.root.clientWidth);
  }

  toX(u) {
    const t = this.o.total();
    return t > 0 ? (u / t) * this.w : 0;
  }

  toU(x) {
    return (Math.max(0, Math.min(this.w, x)) / this.w) * this.o.total();
  }

  draw() {
    if (!this.root.isConnected) return;
    const live = this.o.live ? this.o.live() : null;
    if (live) return this.drawLive(live);
    if (document.documentElement.dataset.layout === 'ce') return this.drawBar();
    const w = this.w;
    const H = this.height;
    const total = this.o.total();
    const dpr = window.devicePixelRatio || 1;
    const key = `${w}|${H}|${dpr}|${this.o.contentKey()}`;
    if (key !== this.cacheKey) {
      this.cacheKey = key;
      this.cache.width = Math.round(w * dpr);
      this.cache.height = Math.round(H * dpr);
      const c = this.cache.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.fillStyle = css('--wave-bg');
      c.fillRect(0, 0, w, H);
      c.fillStyle = css('--grid');
      c.fillRect(0, Math.round(H / 2), w, 1);
      if (total > 0) this.o.drawContent(c, w, H, total);
    }
    const ctx = fitCanvas(this.canvas, w, H);
    ctx.drawImage(this.cache, 0, 0, w, H);
    if (total <= 0) return;
    const sel = this.o.selection();
    if (sel && sel[1] > sel[0]) {
      ctx.fillStyle = css('--sel');
      ctx.fillRect(this.toX(sel[0]), 0, Math.max(1, this.toX(sel[1]) - this.toX(sel[0])), H);
    }
    // ce se vede acum
    const [a, b] = this.o.view();
    const x0 = Math.max(0, this.toX(a));
    const x1 = Math.min(w, this.toX(b));
    ctx.fillStyle = css('--ov-dim');
    ctx.fillRect(0, 0, x0, H);
    ctx.fillRect(x1, 0, w - x1, H);
    ctx.strokeStyle = css('--overview-box');
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + 0.75, 0.75, Math.max(3, x1 - x0 - 1.5), H - 1.5);
    // zona trasă pentru o vedere nouă
    if (this.drag && this.drag.mode === 'pick') {
      const p0 = Math.min(this.drag.x0, this.drag.x);
      const p1 = Math.max(this.drag.x0, this.drag.x);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(p0, 0, p1 - p0, H);
      ctx.strokeStyle = css('--overview-box');
      ctx.strokeRect(p0 + 0.5, 0.5, p1 - p0, H - 1);
    }
    // markerele: liniuțe mici sus și jos
    if (this.o.markers) {
      ctx.fillStyle = css('--marker');
      for (const p of this.o.markers()) {
        const mx = Math.round(this.toX(p));
        ctx.fillRect(mx, 0, 1, 7);
        ctx.fillRect(mx, H - 7, 1, 7);
      }
    }
    const cx = this.toX(this.o.cursor());
    ctx.fillStyle = css('--playhead');
    ctx.fillRect(Math.round(cx), 0, 1.5, H);
  }

  /**
   * Tema „Studio clasic” (1.51, ca în Cool Edit Pro): o dungă subțire, fără undă; partea verde e ce se vede acum.
   * Rotița pe ea face zoom pe timp, trasul mută vederea (ca până acum).
   */
  drawBar() {
    const w = this.w;
    const H = Math.max(10, this.root.clientHeight || 18);
    const ctx = fitCanvas(this.canvas, w, H);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, w, H);
    const total = this.o.total();
    if (total <= 0) return;
    const [a, b] = this.o.view();
    const x0 = Math.max(0, Math.round(this.toX(a)));
    const x1 = Math.min(w, Math.round(this.toX(b)));
    ctx.fillStyle = css('--overview-box');
    ctx.fillRect(x0, 1, Math.max(3, x1 - x0), H - 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(x0, 1, Math.max(3, x1 - x0), 1);
    const sel = this.o.selection();
    if (sel && sel[1] > sel[0]) {
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(this.toX(sel[0]), 1, Math.max(1, this.toX(sel[1]) - this.toX(sel[0])), H - 2);
    }
    if (this.drag && this.drag.mode === 'pick') {
      const p0 = Math.min(this.drag.x0, this.drag.x);
      const p1 = Math.max(this.drag.x0, this.drag.x);
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(p0, 0, p1 - p0, H);
    }
    if (this.o.markers) {
      ctx.fillStyle = css('--marker');
      for (const p of this.o.markers()) ctx.fillRect(Math.round(this.toX(p)), 0, 1, H);
    }
    ctx.fillStyle = css('--playhead');
    ctx.fillRect(Math.round(this.toX(this.o.cursor())), 0, 2, H);
  }

  /**
   * Înregistrare nouă (1.52): toată înregistrarea de până acum pe lățimea dungii (cel puțin cât fereastra care se
   * vede), chenarul ferestrei și capătul roșu. În tema „Studio clasic”, ca dunga obișnuită: verde pe ce se vede.
   */
  drawLive(L) {
    const w = this.w;
    const ce = document.documentElement.dataset.layout === 'ce';
    const H = ce ? Math.max(10, this.root.clientHeight || 18) : this.height;
    const ctx = fitCanvas(this.canvas, w, H);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, w, H);
    const end = Math.max(L.head, L.start + w * L.fpp, 1);
    const k = w / end;
    const x0 = Math.round(L.start * k);
    const x1 = Math.round((L.start + w * L.fpp) * k);
    if (ce) {
      ctx.fillStyle = css('--overview-box');
      ctx.fillRect(x0, 1, Math.max(3, x1 - x0), H - 2);
    } else {
      drawLivePeaks(ctx, L.peaks, { x0: 0, fpp: end / w, w, y: 2, h: H - 4, color: css('--wave') });
      ctx.strokeStyle = css('--overview-box');
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x0 + 0.75, 0.75, Math.max(3, x1 - x0) - 1.5, H - 1.5);
    }
    ctx.fillStyle = '#ff4a3d';
    ctx.fillRect(Math.min(w - 2, Math.round(L.head * k)), 0, 2, H);
  }

  pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return e.clientX - r.left;
  }

  hit(x) {
    const [a, b] = this.o.view();
    const x0 = this.toX(a);
    const x1 = this.toX(b);
    if (Math.abs(x - x0) <= EDGE) return 'left';
    if (Math.abs(x - x1) <= EDGE) return 'right';
    if (x > x0 && x < x1) return 'pan';
    return 'pick';
  }

  down(e) {
    if (e.button !== 0 || this.o.total() <= 0) return;
    const x = this.pos(e);
    const [a, b] = this.o.view();
    this.drag = { mode: this.hit(x), x0: x, x, a, b };
    this.canvas.setPointerCapture(e.pointerId);
  }

  move(e) {
    const x = this.pos(e);
    if (!this.drag) {
      const m = this.hit(x);
      this.canvas.style.cursor = m === 'pan' ? 'grab' : m === 'pick' ? 'crosshair' : 'ew-resize';
      return;
    }
    const d = this.drag;
    d.x = x;
    const total = this.o.total();
    const du = this.toU(x) - this.toU(d.x0);
    const minSpan = total / 2000;
    if (d.mode === 'pan') {
      const span = d.b - d.a;
      const a = Math.max(0, Math.min(total - span, d.a + du));
      this.o.setView(a, a + span);
    } else if (d.mode === 'left') {
      this.o.setView(Math.min(d.b - minSpan, Math.max(0, d.a + du)), d.b);
    } else if (d.mode === 'right') {
      this.o.setView(d.a, Math.max(d.a + minSpan, Math.min(total, d.b + du)));
    } else this.draw();
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignorat */
    }
    if (!d) return;
    if (d.mode === 'pick') {
      const total = this.o.total();
      if (Math.abs(d.x - d.x0) > 4) {
        const a = this.toU(Math.min(d.x0, d.x));
        const b = this.toU(Math.max(d.x0, d.x));
        this.o.setView(a, Math.max(b, a + total / 2000));
      } else {
        const [a, b] = this.o.view();
        const span = b - a;
        const c = this.toU(d.x);
        const na = Math.max(0, Math.min(total - span, c - span / 2));
        this.o.setView(na, na + span);
      }
    } else if (d.mode === 'pan' && Math.abs(d.x - d.x0) <= 2) {
      // click simplu în dreptunghi: nimic de făcut
    }
    this.draw();
  }
}
