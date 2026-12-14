// Modul „Ce face?” (1.37): apeși Shift+F1 (sau „Ce face butonul?” din ghid), apoi orice buton: în loc să facă ce
// face, îți arată un card cu ce face, la ce îți folosește, cum și tasta, plus legătura spre pagina din ghid.
// Explicațiile sunt în helpcatalog.js (după data-action); un buton fără intrare arată măcar explicația scurtă.
// Esc (sau F1 / Shift+F1 / „Ieși”) închide modul.

import { h, closeMenu } from './dom.js';
import { _t } from '../i18n.js';
import { helpFor, modalButtonHelp } from './helpcatalog.js';
import { EFFECT_BY_ID } from '../audio/fx/index.js';
import { openTutorial } from './tutorial.js';

const BLOCK = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu', 'auxclick', 'dragstart', 'wheel'];

/** Cheia din catalog pentru un element: data-action, sau „view-…” la filele Editor / Multitrack. */
export function helpKeyOf(el) {
  if (!el) return '';
  if (el.dataset && el.dataset.action) return el.dataset.action;
  if (el.classList && el.classList.contains('tab') && el.dataset.tab) return `view-${el.dataset.tab}`;
  return '';
}

/** Elementul „explicabil” de sub un click: butonul (sau ce are data-action / data-tip) cel mai apropiat. */
export function explainableAt(t) {
  if (!(t instanceof Element)) return null;
  return t.closest('[data-action]') || t.closest('button, [role="tab"], select, summary, label, .tab, .org-tab, input, textarea') || t.closest('[data-tip]');
}

/** Controlul unei etichete (label): câmpul din ea; pentru orice alt element, chiar el. */
function controlOf(el) {
  if (el && el.tagName === 'LABEL') return el.querySelector('[data-role], input, select, textarea, button') || el;
  return el;
}

/** Textul unui câmp dintr-o fereastră: eticheta lui, fără textul controalelor din ea. */
function fieldLabel(el) {
  const l = el.closest && el.closest('label');
  if (!l) return '';
  const span = l.querySelector('b, span');
  return ((span || l).textContent || '').trim();
}

/** Explicația scrisă lângă câmp, în fereastră (un paragraf „muted” din același câmp sau imediat după el). */
function fieldHint(el) {
  const box = el.closest && el.closest('label, .field, .check');
  const near = box && (box.querySelector('.muted, small, .hint') || (box.nextElementSibling && box.nextElementSibling.classList.contains('muted') ? box.nextElementSibling : null));
  return near ? (near.textContent || '').trim() : '';
}

export class HelpMode {
  constructor(app) {
    this.app = app;
    this.on = false;
    this.card = null;
    this.ring = null;
    this.banner = null;
    this.shield = null;
    this.handler = (e) => this.onEvent(e);
  }

  toggle() {
    if (this.on) this.stop();
    else this.start();
  }

  start() {
    if (this.on) return;
    // meniurile se închid; peste o fereastră obișnuită (Salvează, Setări, un efect…) modul merge, dar nu peste ghid sau bun venit
    closeMenu();
    document.querySelectorAll('.ctx-menu, .ctx-help').forEach((m) => m.remove());
    if (document.querySelector('.tutorial-modal, .welcome-modal')) return;
    this.on = true;
    document.body.classList.add('help-mode');
    this.banner = h(
      'div',
      { class: 'hm-banner', 'data-role': 'hm-banner' },
      h('span', {}, _t('Modul „Ce face?”: apasă orice buton ca să afli ce face · Esc = ieși')),
      (() => {
        const x = h('button', { type: 'button', class: 'hm-exit', 'data-role': 'hm-exit' }, _t('Ieși'));
        x.addEventListener('click', () => this.stop());
        return x;
      })(),
    );
    // un „scut” transparent peste tot ecranul primește click-urile (un buton dezactivat nu primește niciunul);
    // butonul de dedesubt se găsește după poziție
    this.shield = h('div', { class: 'hm-shield', 'data-role': 'hm-shield' });
    this.ring = h('div', { class: 'hm-ring', hidden: true });
    this.card = h('div', { class: 'hm-card', role: 'status', hidden: true, 'data-role': 'hm-card' });
    document.body.append(this.shield, this.ring, this.card, this.banner);
    // „wheel” fără „passive”, ca preventDefault să poată opri derularea programului din spate
    for (const t of BLOCK) window.addEventListener(t, this.handler, t === 'wheel' ? { capture: true, passive: false } : true);
    window.addEventListener('keydown', this.handler, true);
    window.addEventListener('keyup', this.handler, true);
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    document.body.classList.remove('help-mode');
    for (const t of BLOCK) window.removeEventListener(t, this.handler, true);
    window.removeEventListener('keydown', this.handler, true);
    window.removeEventListener('keyup', this.handler, true);
    for (const e of [this.card, this.ring, this.banner, this.shield]) if (e) e.remove();
    this.card = this.ring = this.banner = this.shield = null;
  }

  onEvent(e) {
    const inside = (t) => t instanceof Element && !!t.closest('.hm-card, .hm-banner');
    if (e.type === 'keydown' || e.type === 'keyup') {
      if (inside(e.target)) {
        if (e.type === 'keydown' && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.stop();
        }
        return;
      }
      if (e.key === 'Escape' || e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === 'keydown') this.stop();
        return;
      }
      if (e.key !== 'Tab' && e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt') {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }
    if (inside(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'click') this.explainAt(e.clientX, e.clientY, e.target);
    // rotița nu deranjează programul din spate, dar o fereastră lungă (Setări) tot se poate derula
    if (e.type === 'wheel' && document.elementsFromPoint) {
      const body = document.elementsFromPoint(e.clientX, e.clientY).map((x) => x.closest && x.closest('.modal-body')).find(Boolean);
      if (body) {
        body.scrollTop += e.deltaY;
        this.hideCard();
      }
    }
  }

  hideCard() {
    if (this.card) this.card.hidden = true;
    if (this.ring) this.ring.hidden = true;
  }

  /** Ce e sub cursor, dincolo de scut (și de cardul / inelul nostru); fără coordonate, ținta evenimentului. */
  explainAt(x, y, fallback) {
    let under = fallback;
    if (document.elementsFromPoint && Number.isFinite(x) && Number.isFinite(y)) {
      under = document.elementsFromPoint(x, y).find((el) => !el.closest('.hm-shield, .hm-ring, .hm-card, .hm-banner')) || null;
    }
    this.explain(under);
  }

  /** Cardul pentru elementul de sub click. */
  explain(target) {
    const hit = explainableAt(target);
    if (!hit) return this.hideCard();
    const el = controlOf(hit);
    const key = helpKeyOf(el) || helpKeyOf(hit);
    const role = (el.dataset && el.dataset.role) || (hit.dataset && hit.dataset.role);
    const text = (el.tagName === 'BUTTON' ? (el.textContent || '').trim() : '') || fieldLabel(el);
    const entry = helpFor(key) || helpFor(role) || (el.dataset && el.dataset.theme ? helpFor('settings-theme') : null) || (el.tagName === 'BUTTON' ? modalButtonHelp(text) : null);
    // într-o fereastră de efect, un parametru fără explicație proprie primește explicația efectului
    const fxForm = !entry && el.closest ? el.closest('.fx-form[data-fx]') : null;
    const fxDesc = fxForm && EFFECT_BY_ID[fxForm.dataset.fx] ? EFFECT_BY_ID[fxForm.dataset.fx].desc : '';
    const label = text || (el.textContent || '').trim();
    // prima explicație care nu repetă doar numele câmpului
    const tip = [el.dataset && el.dataset.tip, el.getAttribute('aria-label'), fieldHint(el), fxDesc].find((x) => x && x.trim() && x.trim() !== label) || '';
    const card = this.card;
    const rows = [];
    if (entry) {
      rows.push(h('h4', {}, entry.n));
      rows.push(h('p', {}, h('b', {}, _t('Ce face:')), ' ', entry.d));
      rows.push(h('p', {}, h('b', {}, _t('La ce îți folosește:')), ' ', entry.u));
      if (entry.h) rows.push(h('p', {}, h('b', {}, _t('Cum:')), ' ', entry.h));
      const foot = h('div', { class: 'hm-foot' });
      if (entry.k) foot.append(h('span', { class: 'hm-k', 'data-tip': _t('Tasta') }, entry.k));
      if (entry.g) {
        const more = h('button', { type: 'button', class: 'hm-more', 'data-role': 'hm-more' }, _t('Mai mult în ghid'), ' ›');
        more.addEventListener('click', () => {
          this.stop();
          openTutorial(entry.g[0], { pageTab: entry.g[1] });
        });
        foot.append(more);
      }
      if (foot.childNodes.length) rows.push(foot);
    } else {
      rows.push(h('h4', {}, label || tip.split(/[.:(·]/)[0] || _t('Acest buton')));
      rows.push(h('p', {}, tip || _t('Pentru acest buton nu am încă o explicație.')));
      // explicația venită din efect sau din textul scris lângă câmp ajunge; „vine mai târziu” rămâne doar la butoanele fără nimic de-al lor
      if (!tip || (tip !== fxDesc && tip !== fieldHint(el))) rows.push(h('p', { class: 'hm-soft' }, _t('Explicația lungă pentru acest buton vine într-o versiune următoare.')));
    }
    card.replaceChildren(...rows);
    card.dataset.key = key || '';
    card.dataset.known = entry ? '1' : '0';
    card.hidden = false;
    // inel în jurul butonului și card lângă el (dedesubt; dacă nu e loc, deasupra), în ecran
    const r = (hit.tagName === 'LABEL' ? hit : el).getBoundingClientRect();
    this.ring.hidden = false;
    Object.assign(this.ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    const cw = Math.min(380, window.innerWidth - 24);
    card.style.width = `${cw}px`;
    const ch = card.getBoundingClientRect().height;
    const left = Math.max(12, Math.min(window.innerWidth - cw - 12, r.left + r.width / 2 - cw / 2));
    let top = r.bottom + 12;
    if (top + ch > window.innerHeight - 56) top = Math.max(12, r.top - ch - 12);
    Object.assign(card.style, { left: `${left}px`, top: `${top}px` });
  }
}
