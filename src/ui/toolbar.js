// Barele de butoane personalizabile (Editor și Multitrack): ce butoane se văd, în ce ordine,
// în ce grupuri și cum arată (iconiță + text, etichete sub iconițe, doar iconițe).
// Butoanele rămân aceleași elemente (cu funcțiile lor); doar se mută în altă ordine.

import { h, icon, modal, toast, showMenu } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { _t } from '../i18n.js';

/** Numele scurte ale butoanelor (pentru etichete și pentru lista de personalizare). */
export const SHORT = {
  'mt-new': _t('Nou'),
  'mt-open': _t('Deschide'),
  'mt-recent': _t('Recente'),
  'mt-save': _t('Salvează'),
  'mt-import': _t('Importă audio'),
  'mt-add-track': _t('Pistă'),
  'mt-video': _t('Film'),
  'mt-undo': _t('Anulează'),
  'mt-redo': _t('Refă'),
  'mt-split': _t('Taie clipul'),
  'mt-delete': _t('Șterge'),
  'mt-normalize': _t('Normalizează'),
  'mt-markers': _t('Markere'),
  'mt-env-vol': _t('Linia de volum'),
  'mt-env-pan': _t('Linia de panoramare'),
  'mt-env-edit': _t('Editează liniile'),
  'mt-master': _t('Volum general'),
  'mt-mixdown': _t('Mixdown'),
  'mt-export': _t('Exportă'),
  'ed-open': _t('Deschide'),
  'ed-recent': _t('Recente'),
  'ed-docs': _t('Fișiere'),
  'ed-quicksave': _t('Salvează'),
  'ed-save': _t('Salvează ca…'),
  'ed-send': _t('În Multitrack'),
  'ed-undo': _t('Anulează'),
  'ed-redo': _t('Refă'),
  'ed-cut': _t('Taie'),
  'ed-copy': _t('Copiază'),
  'ed-paste': _t('Lipește'),
  'ed-mixpaste': 'Mix Paste',
  'ed-clip': 'Clipboard',
  'ed-delete': _t('Șterge'),
  'ed-silence': _t('Liniște'),
  'ed-trim': _t('Păstrează'),
  'ed-gen-silence': _t('Generează'),
  'ed-fx': _t('Efecte'),
  'ed-amp': _t('Amplifică'),
  'ed-normalize': _t('Normalizează'),
  'ed-fadein': 'Fade in',
  'ed-fadeout': 'Fade out',
  'ed-markers': _t('Markere'),
  'ed-stats': _t('Statistici'),
  'ed-spectral': _t('Spectru'),
  'ed-freq': _t('Frecvențe'),
  'ed-problems': _t('Probleme'),
};

export const TOOLBAR_STYLES = [
  ['auto', _t('Iconiță și text (implicit)')],
  ['labels', _t('Etichete sub iconițe (mai mari, mai ușor de citit)')],
  ['icons', _t('Doar iconițe (compact; numele apare când ții mouse-ul pe buton)')],
];

export function applyToolbarStyle(style = getSettings().toolbarStyle) {
  document.documentElement.dataset.tbstyle = TOOLBAR_STYLES.some(([v]) => v === style) ? style : 'auto';
}

const BREAK = '|';
const SPACER = 'spacer';

export class ToolbarManager {
  /** view: 'editor' | 'multitrack'; el: elementul .toolbar, construit cu ordinea implicită. */
  constructor(view, el) {
    this.view = view;
    this.el = el;
    this.items = new Map(); // id → {id, el, label, group}
    this.defaultOrder = [];
    for (const child of [...el.children]) {
      if (child.classList.contains('spacer')) {
        this.defaultOrder.push(SPACER);
        continue;
      }
      if (child.classList.contains('tgroup') && child.dataset.item) {
        this.add(child.dataset.item, child, true); // un grup care se mută întreg (ex. volumul general)
        this.defaultOrder.push(child.dataset.item, BREAK);
        continue;
      }
      const btns = child.classList.contains('tgroup') ? [...child.children] : [child];
      for (const b of btns) if (b.dataset && b.dataset.action) {
        this.add(b.dataset.action, b, false);
        this.defaultOrder.push(b.dataset.action);
      }
      this.defaultOrder.push(BREAK);
    }
    this.defaultOrder = tidy(this.defaultOrder);
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [{ help: 'menu-customize-bar', label: _t('Personalizează bara de butoane…'), action: () => customizeToolbar(this) }]);
    });
  }

  add(id, el, group) {
    const textEl = el.querySelector && el.querySelector('.btn-label');
    const label = SHORT[id] || (textEl && textEl.textContent) || el.getAttribute('aria-label') || id;
    // butoanele fără text primesc o etichetă ascunsă, arătată în stilul „Etichete sub iconițe”
    if (!group && !textEl && el.tagName === 'BUTTON') el.appendChild(h('span', { class: 'btn-label auto' }, label));
    const iconEl = el.querySelector && el.querySelector('svg');
    this.items.set(id, { id, el, label, group, iconHtml: iconEl ? iconEl.outerHTML : '' });
  }

  get config() {
    const all = getSettings().toolbars || {};
    return all[this.view] || null;
  }

  /** Ordinea salvată, completată cu butoanele noi (apărute după salvare) la locul lor implicit. */
  layout(cfg = this.config) {
    if (!cfg || !Array.isArray(cfg.order)) return { order: this.defaultOrder.slice(), hidden: new Set() };
    const order = cfg.order.filter((t) => t === BREAK || t === SPACER || this.items.has(t));
    for (const [i, id] of this.defaultOrder.entries()) {
      if (id === BREAK || id === SPACER || order.includes(id)) continue;
      // după vecinul lui din ordinea implicită, dacă există; altfel la sfârșit
      let at = order.length;
      for (let k = i - 1; k >= 0; k--) {
        const j = order.indexOf(this.defaultOrder[k]);
        if (this.defaultOrder[k] !== BREAK && this.defaultOrder[k] !== SPACER && j >= 0) {
          at = j + 1;
          break;
        }
      }
      order.splice(at, 0, id);
    }
    return { order: tidy(order), hidden: new Set((cfg.hidden || []).filter((id) => this.items.has(id))) };
  }

  apply(cfg = this.config) {
    const { order, hidden } = this.layout(cfg);
    this.el.textContent = '';
    let g = null;
    const flush = () => {
      if (g && g.children.length) this.el.appendChild(g);
      g = null;
    };
    for (const t of order) {
      if (t === BREAK) flush();
      else if (t === SPACER) {
        flush();
        this.el.appendChild(h('div', { class: 'spacer' }));
      } else {
        const it = this.items.get(t);
        if (!it || hidden.has(t)) continue;
        if (it.group) {
          flush();
          this.el.appendChild(it.el);
        } else {
          if (!g) g = h('div', { class: 'tgroup' });
          g.appendChild(it.el);
        }
      }
    }
    flush();
  }
}

/** Fără separatori la început/sfârșit sau dublați. */
function tidy(order) {
  const out = [];
  for (const t of order) {
    if (t === BREAK && (!out.length || out[out.length - 1] === BREAK || out[out.length - 1] === SPACER)) continue;
    if (t === SPACER && out[out.length - 1] === BREAK) out.pop();
    out.push(t);
  }
  while (out.length && out[out.length - 1] === BREAK) out.pop();
  return out;
}

/** Fereastra „Personalizează bara de butoane”. */
export async function customizeToolbar(mgr) {
  const startStyle = getSettings().toolbarStyle || 'auto';
  const startCfg = mgr.config;
  let { order, hidden } = mgr.layout();
  order = order.slice();
  hidden = new Set(hidden);
  const draft = () => ({ order: order.slice(), hidden: [...hidden] });

  const style = h('select', { class: 'input', 'data-role': 'tb-style' }, ...TOOLBAR_STYLES.map(([v, label]) => h('option', { value: v, selected: v === startStyle || null }, label)));
  style.addEventListener('change', () => applyToolbarStyle(style.value));
  const list = h('ol', { class: 'tb-list', 'data-role': 'tb-list' });
  let dragFrom = -1;

  const preview = () => mgr.apply(draft());
  const move = (i, j) => {
    if (j < 0 || j >= order.length || i === j) return;
    const [t] = order.splice(i, 1);
    order.splice(j, 0, t);
    render();
    preview();
  };
  const render = () => {
    list.textContent = '';
    order.forEach((t, i) => {
      const it = mgr.items.get(t);
      const sep = t === BREAK || t === SPACER;
      const vis = h('input', { type: 'checkbox', checked: !hidden.has(t), 'aria-label': _t('Se vede'), 'data-role': 'tb-visible' });
      vis.addEventListener('change', () => {
        if (vis.checked) hidden.delete(t);
        else hidden.add(t);
        row.classList.toggle('off', !vis.checked);
        preview();
      });
      const up = h('button', { class: 'btn icon-btn small', 'aria-label': _t('Mai sus'), 'data-tip': _t('Mai sus (mai la stânga în bară)'), 'data-role': 'tb-up', disabled: i === 0 || null }, '↑');
      const down = h('button', { class: 'btn icon-btn small', 'aria-label': _t('Mai jos'), 'data-tip': _t('Mai jos (mai la dreapta în bară)'), 'data-role': 'tb-down', disabled: i === order.length - 1 || null }, '↓');
      up.addEventListener('click', () => move(i, i - 1));
      down.addEventListener('click', () => move(i, i + 1));
      const del = sep ? h('button', { class: 'btn icon-btn small', 'aria-label': _t('Scoate'), 'data-tip': _t('Scoate separatorul'), 'data-role': 'tb-remove' }, icon('x', 14)) : null;
      if (del) del.addEventListener('click', () => {
        order.splice(i, 1);
        render();
        preview();
      });
      const name = sep
        ? h('span', { class: 'tb-sep-label' }, t === BREAK ? _t('──  separator (grup nou)  ──') : _t('⟷  spațiu (împinge ce urmează la dreapta)'))
        : h('span', { class: 'tb-name' }, h('span', { class: 'tb-ico', html: it.iconHtml || '' }), it.label);
      const row = h(
        'li',
        { class: `tb-row ${sep ? 'sep' : ''} ${!sep && hidden.has(t) ? 'off' : ''}`, draggable: 'true', 'data-item': t },
        h('span', { class: 'tb-grip', 'aria-hidden': 'true' }, '⋮⋮'),
        sep ? h('span', { class: 'tb-check-spacer' }) : vis,
        name,
        h('span', { class: 'tb-acts' }, up, down, del),
      );
      row.addEventListener('dragstart', (e) => {
        dragFrom = i;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(i));
      });
      row.addEventListener('dragend', () => row.classList.remove('dragging'));
      row.addEventListener('dragover', (e) => {
        e.preventDefault();
        row.classList.add('over');
      });
      row.addEventListener('dragleave', () => row.classList.remove('over'));
      row.addEventListener('drop', (e) => {
        e.preventDefault();
        row.classList.remove('over');
        if (dragFrom >= 0) move(dragFrom, i);
        dragFrom = -1;
      });
      list.appendChild(row);
    });
  };
  render();

  const title = mgr.view === 'editor' ? _t('Personalizează bara Editorului') : _t('Personalizează bara Multitrack');
  const v = await modal({
    title,
    wide: true,
    className: 'tb-modal',
    body: h(
      'div',
      { class: 'form' },
      h('label', { class: 'field' }, h('span', {}, _t('Butoanele arată')), style),
      h('p', { class: 'muted' }, _t('Bifează ce butoane vrei să vezi și trage-le (sau folosește ↑ ↓) în ordinea dorită. Separatorii împart butoanele în grupuri. Schimbările se văd imediat în bară.')),
      list,
    ),
    buttons: [
      { label: _t('Înapoi la implicit'), value: 'reset', left: true, role: 'tb-reset' },
      {
        label: '+ Separator',
        left: true,
        role: 'tb-add-sep',
        action: () => {
          order.push(BREAK);
          render();
          list.lastChild.scrollIntoView({ block: 'nearest' });
        },
      },
      { label: _t('Renunță'), value: null },
      { label: _t('Salvează'), value: 'save', primary: true, role: 'tb-save' },
    ],
  });
  const all = { ...(getSettings().toolbars || {}) };
  if (v === 'save') {
    all[mgr.view] = draft();
    setSettings({ toolbars: all, toolbarStyle: style.value });
    applyToolbarStyle(style.value);
    mgr.apply();
    toast(_t('Bara de butoane a fost salvată.'), 'ok', 2500);
  } else if (v === 'reset') {
    delete all[mgr.view];
    setSettings({ toolbars: all, toolbarStyle: 'auto' });
    applyToolbarStyle('auto');
    mgr.apply();
    toast(_t('Bara de butoane e din nou ca la început.'), 'ok', 2500);
  } else {
    applyToolbarStyle(startStyle);
    mgr.apply(startCfg);
  }
}
