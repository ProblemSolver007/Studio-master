// Markerele pe ecran (ca „cue”-urile din Cool Edit): stegulețe pe riglă, linii punctate peste undă,
// tragere cu mouse-ul, redenumire, meniu și fereastra „Lista de markere”. Folosit de Editor și de Multitrack.

import { h, modal, showMenu, toast, css, parseTime } from './dom.js';
import { isRegion, sortMarkers, nextMarkerName, markerId } from '../audio/markers.js';
import { formatTime } from '../audio/util.js';
import { _t } from '../i18n.js';

const FLAG_H = 13;

export class MarkerLayer {
  /**
   * o = {
   *   list() -> markerele curente; apply(list) -> le înlocuiește (fără Undo, pentru tragere);
   *   snapshot() -> stare pentru Undo; commit(snapshot) -> pune starea veche în istoric;
   *   toX(pos), toPos(x): poziție <-> pixel; toSec(pos), fromSec(sec): poziție <-> secunde;
   *   cursor() -> poziția cursorului; selection() -> [a, b] sau null;
   *   go(marker, edge) -> mută cursorul la marker (edge = 'start' | 'end') sau selectează zona;
   *   ruler: pânza riglei; redraw()
   *   edge(step) -> un EdgeScroller (derularea lină când tragi un marker la margine; opțional)
   * }
   */
  constructor(o) {
    this.o = o;
    this.flags = [];
    const r = o.ruler;
    r.addEventListener('dblclick', (e) => {
      const hit = this.hitRuler(e);
      if (hit) this.rename(hit.m);
    });
    r.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.contextMenu(e);
    });
  }

  get color() {
    return css('--marker') || '#ff7eb6';
  }

  // ---------------------------------------------------------------- desenare
  /** Stegulețele de pe riglă (cu numele) și zonele, ca o bandă jos pe riglă. */
  drawRuler(ctx, w, hgt) {
    this.flags = [];
    const list = this.o.list();
    if (!list.length) return;
    const col = this.color;
    ctx.save();
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    const y0 = hgt - FLAG_H - 1; // sub cifrele riglei
    for (const m of list) {
      const x = this.o.toX(m.pos);
      const x1 = isRegion(m) ? this.o.toX(m.end) : x;
      if (x1 < -2 || x > w + 2) continue;
      if (isRegion(m)) {
        ctx.fillStyle = hexA(col, 0.35);
        ctx.fillRect(x, hgt - 4, x1 - x, 3);
        // capătul zonei: o liniuță cu un mic triunghi
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(x1), y0, 1, hgt - y0);
        ctx.beginPath();
        ctx.moveTo(x1 + 1, y0);
        ctx.lineTo(x1 - 5, y0);
        ctx.lineTo(x1 + 1, y0 + 6);
        ctx.fill();
        this.flags.push({ m, edge: 'end', x0: x1 - 6, x1: x1 + 3, y0, y1: hgt, x: x1 });
      }
      const name = m.name || '';
      const tw = Math.min(140, ctx.measureText(name).width);
      const fw = tw + 10;
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(x), y0, 1, hgt - y0);
      ctx.beginPath();
      ctx.moveTo(x, y0);
      ctx.lineTo(x + fw, y0);
      ctx.lineTo(x + fw - 3, y0 + FLAG_H / 2);
      ctx.lineTo(x + fw, y0 + FLAG_H);
      ctx.lineTo(x, y0 + FLAG_H);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2a0718';
      ctx.fillText(name, x + 4, y0 + FLAG_H / 2 + 0.5, tw);
      this.flags.push({ m, edge: 'start', x0: x - 3, x1: x + fw, y0, y1: hgt, x });
    }
    ctx.restore();
  }

  /** Linii punctate peste undă / piste; zonele au un fundal foarte discret. */
  drawLines(ctx, w, hgt) {
    const list = this.o.list();
    if (!list.length) return;
    const col = this.color;
    ctx.save();
    for (const m of list) {
      const x = this.o.toX(m.pos);
      const x1 = isRegion(m) ? this.o.toX(m.end) : x;
      if (x1 < -2 || x > w + 2) continue;
      if (isRegion(m)) {
        ctx.fillStyle = hexA(col, 0.06);
        ctx.fillRect(x, 0, x1 - x, hgt);
      }
      ctx.strokeStyle = hexA(col, 0.85);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      for (const xx of isRegion(m) ? [x, x1] : [x]) {
        ctx.beginPath();
        ctx.moveTo(Math.round(xx) + 0.5, 0);
        ctx.lineTo(Math.round(xx) + 0.5, hgt);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- mouse
  hitRuler(e) {
    const r = this.o.ruler.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    for (let i = this.flags.length - 1; i >= 0; i--) {
      const f = this.flags[i];
      if (x >= f.x0 && x <= f.x1 && y >= f.y0 - 2 && y <= f.y1) return f;
    }
    return null;
  }

  /** Click pe un steguleț: tras = mută markerul, click simplu = mergi la el. true dacă a fost pe un marker. */
  pointerDown(e) {
    if (e.button !== 0) return false;
    const f = this.hitRuler(e);
    if (!f) return false;
    e.preventDefault();
    const r = this.o.ruler.getBoundingClientRect();
    const startX = e.clientX;
    const before = this.o.snapshot();
    const orig = this.o.list();
    const id = f.m.id;
    const grab = this.o.toPos(startX - r.left); // locul apucat: markerul se mută cu cât muți mouse-ul
    let moved = false;
    let last = null;
    const edge = this.o.edge ? this.o.edge(() => last && move(last)) : null;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - startX) < 4) return;
      moved = true;
      last = ev;
      if (edge) edge.update(ev.clientX - r.left);
      const delta = this.o.toPos(ev.clientX - r.left) - grab;
      const list = orig.map((m) => {
        if (m.id !== id) return m;
        if (f.edge === 'end') return { ...m, end: Math.max(m.pos, m.end + delta) };
        const pos = Math.max(0, m.pos + delta);
        if (isRegion(m)) return { ...m, pos, end: pos + (m.end - m.pos) }; // zona se mută întreagă
        return { ...m, pos };
      });
      this.o.apply(sortMarkers(list));
    };
    const up = () => {
      if (edge) edge.stop();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) {
        const m = this.o.list().find((x) => x.id === id);
        if (m && m.end != null && m.end <= m.pos) this.o.apply(this.o.list().map((x) => (x.id === id ? { ...x, end: null } : x)));
        this.o.commit(before);
      } else {
        const m = orig.find((x) => x.id === id);
        if (m) this.o.go(m, f.edge);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return true;
  }

  contextMenu(e) {
    const f = this.hitRuler(e);
    const r = this.o.ruler.getBoundingClientRect();
    const at = Math.max(0, this.o.toPos(e.clientX - r.left));
    if (!f) {
      showMenu(e.clientX, e.clientY, [
        { help: 'menu-mk-add', label: _t('Adaugă un marker aici'), key: 'M', action: () => this.add(at) },
        { help: 'menu-mk-list', label: _t('Lista de markere…'), action: () => this.listDialog() },
        this.o.playlist ? { help: 'menu-w-playlist', label: _t('Play List…'), key: 'Alt+P', action: () => this.o.playlist() } : null,
      ].filter(Boolean));
      return;
    }
    const m = f.m;
    showMenu(e.clientX, e.clientY, [
      { heading: m.name || 'Marker' },
      { help: 'menu-mk-go', label: isRegion(m) ? _t('Selectează zona') : _t('Mergi la marker'), action: () => this.o.go(m, 'start') },
      { help: 'menu-mk-rename', label: _t('Redenumește…'), action: () => this.rename(m) },
      isRegion(m) ? { help: 'menu-mk-point', label: _t('Fă din zonă un punct'), action: () => this.update(m.id, { end: null }) } : null,
      { sep: true },
      { help: 'menu-mk-list', label: _t('Lista de markere…'), action: () => this.listDialog() },
      this.o.playlist ? { help: 'menu-w-playlist', label: _t('Play List…'), key: 'Alt+P', action: () => this.o.playlist() } : null,
      { help: 'menu-mk-delete', label: _t('Șterge markerul'), danger: true, action: () => this.remove(m.id) },
    ].filter(Boolean));
  }

  // ---------------------------------------------------------------- operații (toate cu Undo)
  change(list) {
    const before = this.o.snapshot();
    this.o.apply(sortMarkers(list));
    this.o.commit(before);
  }

  /** Marker nou la `pos`; cu `end` > pos devine zonă. */
  add(pos, end = null) {
    const list = this.o.list();
    const name = nextMarkerName(list, end != null && end > pos ? _t('Zonă') : 'Marker');
    const m = { id: markerId(), pos, end: end != null && end > pos ? end : null, name };
    this.change([...list, m]);
    const t = formatTime(this.o.toSec(pos));
    toast(m.end != null ? _t("Zonă adăugată: „{0}” ({1} – {2}).", name, t, formatTime(this.o.toSec(m.end))) : _t("Marker adăugat: „{0}” la {1}.", name, t), 'ok', 2500);
    return m;
  }

  /** M / F8: marker la cursor sau, dacă e o selecție, zonă pe selecție (ca în Cool Edit). */
  addAtCursor() {
    const sel = this.o.selection();
    if (sel && sel[1] > sel[0]) return this.add(sel[0], sel[1]);
    return this.add(this.o.cursor());
  }

  update(id, patch) {
    this.change(this.o.list().map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }

  remove(id) {
    this.change(this.o.list().filter((m) => m.id !== id));
  }

  async rename(m) {
    const input = h('input', { class: 'input', value: m.name || '', autofocus: true, maxlength: '120', 'data-role': 'marker-name' });
    const v = await modal({
      title: _t('Numele markerului'),
      body: h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, _t('Nume')), input)),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Salvează'), value: () => input.value.trim(), primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(input.value.trim());
      },
    });
    if (v == null || v === m.name) return;
    this.update(m.id, { name: v || m.name });
  }

  /** Ctrl+← / Ctrl+→: la markerul anterior / următor. */
  jump(dir, adjacent) {
    const hit = adjacent(this.o.list(), this.o.cursor(), dir);
    if (!hit) return toast(dir > 0 ? _t('Nu mai e niciun marker după cursor.') : _t('Nu mai e niciun marker înainte de cursor.'));
    this.o.go(hit.m, hit.p === hit.m.pos ? 'start' : 'end', true);
  }

  // ---------------------------------------------------------------- fereastra „Lista de markere”
  async listDialog() {
    const fmt = (pos) => formatTime(this.o.toSec(pos));
    const rows = this.o.list().map((m) => ({ ...m }));
    const body = h('div', { class: 'marker-list' });
    let goId = null;
    let closeFn = null;
    const render = () => {
      body.textContent = '';
      if (!rows.length) {
        body.append(h('p', { class: 'muted' }, _t('Nu ai niciun marker încă. Apasă M (sau F8) ca să pui unul la cursor; dacă ai o selecție, M face din ea o zonă cu nume.')));
        return;
      }
      body.append(
        h(
          'div',
          { class: 'mk-row mk-head' },
          h('span', {}, '#'),
          h('span', {}, _t('Nume')),
          h('span', {}, _t('Început')),
          h('span', {}, _t('Sfârșit')),
          h('span', {}, _t('Durată')),
          h('span', {}),
        ),
      );
      rows.forEach((m, i) => {
        const name = h('input', { class: 'input', value: m.name || '', 'data-role': 'mk-name' });
        name.addEventListener('input', () => (m.name = name.value));
        const start = h('input', { class: 'input mono', value: fmt(m.pos), 'data-role': 'mk-start' });
        const end = h('input', { class: 'input mono', value: isRegion(m) ? fmt(m.end) : '', placeholder: '—', 'data-role': 'mk-end' });
        const dur = h('span', { class: 'mono muted' }, isRegion(m) ? formatTime(this.o.toSec(m.end) - this.o.toSec(m.pos)) : '');
        const readTimes = () => {
          const a = parseTime(start.value);
          const b = end.value.trim() ? parseTime(end.value) : NaN;
          start.classList.toggle('bad', !isFinite(a));
          end.classList.toggle('bad', !!end.value.trim() && !isFinite(b));
          if (isFinite(a)) m.pos = this.o.fromSec(Math.max(0, a));
          m.end = isFinite(b) && this.o.fromSec(b) > m.pos ? this.o.fromSec(b) : null;
          dur.textContent = isRegion(m) ? formatTime(this.o.toSec(m.end) - this.o.toSec(m.pos)) : '';
        };
        start.addEventListener('change', readTimes);
        end.addEventListener('change', readTimes);
        const go = h('button', { class: 'btn small', title: _t('Mergi la marker (închide lista)'), 'data-role': 'mk-go' }, _t('Mergi'));
        go.addEventListener('click', () => {
          goId = m.id;
          closeFn('apply');
        });
        const del = h('button', { class: 'btn small danger', title: _t('Șterge markerul'), 'data-role': 'mk-del' }, '×');
        del.addEventListener('click', () => {
          rows.splice(rows.indexOf(m), 1);
          render();
        });
        body.append(h('div', { class: 'mk-row' }, h('span', { class: 'muted' }, String(i + 1)), name, start, end, dur, h('span', { class: 'mk-actions' }, go, del)));
      });
    };
    render();
    const v = await modal({
      title: _t('Lista de markere'),
      wide: true,
      className: 'marker-modal',
      body,
      buttons: [
        {
          label: _t('Adaugă la cursor'),
          left: true,
          role: 'mk-add',
          action: () => {
            const sel = this.o.selection();
            const has = sel && sel[1] > sel[0];
            const list = rows.length ? rows : [];
            rows.push({ id: markerId(), pos: has ? sel[0] : this.o.cursor(), end: has ? sel[1] : null, name: nextMarkerName(list, has ? _t('Zonă') : 'Marker') });
            rows.sort((x, y) => x.pos - y.pos);
            render();
          },
        },
        ...(this.o.playlist ? [{ label: _t('Play List…'), left: true, role: 'mk-playlist', action: (el, close) => close('playlist') }] : []),
        { label: _t('Renunță'), value: null },
        { label: _t('Aplică'), value: 'apply', primary: true },
      ],
      onKey: (e, close) => {
        closeFn = close;
      },
      onOpen: (close) => (closeFn = close),
    });
    if (v !== 'apply' && v !== 'playlist') return;
    const now = sortMarkers(rows.map((m) => ({ ...m, name: (m.name || '').trim() || 'Marker' })));
    if (JSON.stringify(now) !== JSON.stringify(this.o.list())) this.change(now);
    // „Play List…”: schimbările din listă se păstrează, apoi se deschide Play List-ul (cu zonele de acum)
    if (v === 'playlist') return this.o.playlist();
    if (goId) {
      const m = this.o.list().find((x) => x.id === goId);
      if (m) this.o.go(m, 'start');
    }
  }
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
