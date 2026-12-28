// Ajutoare mici pentru interfață: elemente, iconițe, ferestre de dialog, notificări.

import { _t } from '../i18n.js';
import { getSettings } from '../settings.js';
import { menuHelpFor } from './helpcatalog.js';
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return el;
}

const P = {
  midi: '<circle cx="12" cy="12" r="9"/><circle cx="7.4" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="16.6" cy="11" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="15.4" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="15.4" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="16.8" r="1" fill="currentColor" stroke="none"/><path d="M10.5 3.6v2.2h3V3.6"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  start: '<path d="M7 5v14"/><path d="M18 6v12l-8.5-6z" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  import: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 20h14"/>',
  export: '<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M5 20h14"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>',
  saveas: '<path d="M12 20H5V4h11l3 3v4"/><path d="M8 4v5h7V4"/><path d="M8 20v-6h4"/><path d="m14 21 .6-2.6 5-5 2 2-5 5z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  cut: '<circle cx="6" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M8.5 7.5 20 19M8.5 16.5 20 5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>',
  paste: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/>',
  silence: '<path d="M4 12h16" stroke-dasharray="2 3"/>',
  trim: '<path d="M7 4v16M17 4v16"/><path d="M10 9h4v6h-4z" fill="currentColor"/>',
  amp: '<path d="M3 12h3l3-7 6 14 3-7h3"/>',
  normalize: '<path d="M4 6h16M4 18h16"/><path d="M6 15l3-6 3 4 3-5 3 7"/>',
  fadein: '<path d="M4 19 20 5v14z" fill="currentColor" fill-opacity=".25"/><path d="M4 19 20 5"/>',
  fadeout: '<path d="M4 5l16 14H4z" fill="currentColor" fill-opacity=".25"/><path d="M4 5l16 14"/>',
  zoomin: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5M11 8.5v5"/>',
  zoomout: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5M8.5 11h5"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  split: '<path d="M12 3v18"/><path d="M5 8h4v8H5zM15 8h4v8h-4z"/>',
  send: '<path d="M4 12h12"/><path d="m12 7 5 5-5 5"/><path d="M20 5v14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  wave: '<path d="M3 12h2l2-6 3 12 3-15 3 18 2-9h3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  update: '<circle cx="12" cy="12" r="9"/><path d="M12 7v9M8 12.5l4 4 4-4"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  selectall: '<rect x="4" y="5" width="16" height="14" rx="2" stroke-dasharray="3 2"/>',
  volume: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/>',
  fx: '<path d="M5 19 19 5"/><path d="M15 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" fill="currentColor"/><path d="M6 10l.7 1.3L8 12l-1.3.7L6 14l-.7-1.3L4 12l1.3-.7z" fill="currentColor"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="m15 6-6 6 6 6"/>',
  sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  help: '<circle cx="12" cy="12" r="9.2"/><path d="M9.4 9.3a2.7 2.7 0 0 1 5.3.8c0 1.8-2.6 2.3-2.6 4"/><path d="M12 17.3h.01" stroke-width="2.4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  loop: '<path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/>',
  rew: '<path d="M11 6v12l-8-6z" fill="currentColor"/><path d="M20 6v12l-8-6z" fill="currentColor"/>',
  ff: '<path d="M13 6v12l8-6z" fill="currentColor"/><path d="M4 6v12l8-6z" fill="currentColor"/>',
  end: '<path d="M17 5v14"/><path d="M6 6v12l8.5-6z" fill="currentColor"/>',
  zoomsel: '<rect x="4" y="7" width="16" height="10" rx="1.5" stroke-dasharray="3 2"/><path d="M9 12h6M12 9.5v5"/>',
  generate: '<path d="M3 12c2-6 4-6 6 0s4 6 6 0 4-6 6 0"/>',
  recent: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  rec: '<circle cx="12" cy="12" r="6.5" fill="currentColor" stroke="none"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>',
  vzoomin: '<path d="M12 4v16"/><path d="m8.5 7.5 3.5-3.5 3.5 3.5M8.5 16.5l3.5 3.5 3.5-3.5"/><path d="M4 12h3M17 12h3"/>',
  star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"/>',
  marker: '<path d="M6 21V4"/><path d="M6 4h11l-2.5 4L17 12H6" fill="currentColor" fill-opacity=".3"/>',
  headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4.5" height="6.5" rx="1.6"/><rect x="16.5" y="14" width="4.5" height="6.5" rx="1.6"/>',
  // 1.16: liniile de pe clipuri (volum, panoramare, editare), desenate de noi
  envvol: '<rect x="3" y="5" width="18" height="14" rx="2" stroke-opacity=".45"/><path d="M5 8h5l4 7h5"/><rect x="8.6" y="6.6" width="2.8" height="2.8" fill="currentColor" stroke="none"/><rect x="12.6" y="13.6" width="2.8" height="2.8" fill="currentColor" stroke="none"/>',
  envpan: '<rect x="3" y="5" width="18" height="14" rx="2" stroke-opacity=".45"/><path d="M5 12h4l3-3.5 3 7 2-3.5h2"/><path d="M8 3.5 6.5 2M16 3.5l1.5-1.5" stroke-opacity=".7"/>',
  envedit: '<path d="M3 17l5-6 4 3 8-8"/><rect x="6.5" y="9.5" width="3" height="3" fill="currentColor"/><rect x="10.5" y="12.5" width="3" height="3" fill="currentColor"/><path d="M15 21l2-5 2 5" stroke-opacity=".8"/>',
  stats: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
  spectrum: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M6 16h2M10 16h3M15 16h3M6 12h4M12 12h2M16 12h2M7 8h2M11 8h5"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5"/><path d="M12 17.2v.3"/>',
  freq: '<path d="M3 20h18"/><path d="M3 17c2 0 2.5-9 4.5-9S10 14 12 14s2-7 4-7 3 8 5 10"/>',
  mixpaste: '<rect x="5" y="6" width="11" height="14" rx="2"/><path d="M8 6V4h5v2"/><path d="M13 12c1.5-2 3-2 4.5 0s3 2 4.5 0" transform="translate(-2 2)"/>',
  files: '<path d="M8 3h7l4 4v11H8z"/><path d="M15 3v4h4"/><path d="M5 7v14h11"/>',
  clipboards: '<rect x="8" y="5" width="11" height="15" rx="2"/><path d="M11 5V3.5h5V5"/><path d="M5 8v12a2 2 0 0 0 2 2h8"/>',
  zero: '<path d="M2 12h20" opacity=".45"/><path d="M3 15c2.5 0 3.5-7 6-7s3.5 7 6 7 3.5-7 6-7"/><circle cx="12" cy="12" r="1.7" fill="currentColor"/>',
  vzoomout: '<path d="M12 3v6M12 15v6"/><path d="m8.5 5.5 3.5 3.5 3.5-3.5M8.5 18.5l3.5-3.5 3.5 3.5"/><path d="M4 12h16"/>',
  // 1.22: metronomul (corpul ca o piramidă tăiată, brațul cu greutatea), desenat de noi
  metronome: '<path d="M9.3 3.2h5.4L19 20.8H5z"/><path d="M6.6 15.2h10.8"/><g class="metro-arm"><path d="M12 15.2 15.4 5.8"/><circle cx="14.5" cy="8.3" r="1.4" fill="currentColor" stroke="none"/></g>',
};

export function icon(name, size = 18) {
  const span = document.createElement('span');
  span.className = `ico ico-${name}`; // 1.53: numele, ca pachetele de butoane să poată colora fiecare iconiță
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
  return span;
}

/** Buton cu iconiță și (opțional) text. */
export function btn(iconName, label, onClick, opts = {}) {
  const b = h(
    'button',
    {
      class: `btn ${opts.class || ''} ${iconName && (!label || opts.iconOnly) ? 'icon-btn' : ''}`.trim(),
      'data-tip': opts.title || label || '',
      'aria-label': opts.title || label || '',
      'data-action': opts.action || null,
      onClick,
    },
    iconName ? icon(iconName, opts.size || 18) : null,
    label && !opts.iconOnly ? h('span', { class: 'btn-label' }, label) : null,
  );
  return b;
}

// ---------- notificări ----------
let toastHost = null;
export function toast(message, kind = 'info', ms = 3800) {
  if (!toastHost) {
    toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toastHost);
  }
  const t = h('div', { class: `toast toast-${kind}` }, message);
  toastHost.appendChild(t);
  // cel mult 3 mesaje odată; cele vechi dispar
  while (toastHost.children.length > 3) toastHost.firstChild.remove();
  setTimeout(() => {
    t.classList.add('out');
    setTimeout(() => t.remove(), 300);
  }, ms);
}

// ---------- ferestre de dialog ----------
export function modal({ title, body, buttons, onKey, wide, onClose, onOpen, className }) {
  return new Promise((resolve) => {
    const back = h('div', { class: 'modal-back' });
    const box = h('div', { class: `modal ${wide ? 'wide' : ''} ${className || ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    let closed = false;
    const close = (v) => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', key, true);
      back.remove();
      if (onClose) onClose(v);
      resolve(v);
    };
    const key = (e) => {
      // cu două ferestre una peste alta, tastele merg doar la cea de deasupra
      const backs = document.querySelectorAll('.modal-back');
      if (backs[backs.length - 1] !== back) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(null);
        return;
      }
      // Enter/Space cu focusul încă pe un buton din spatele ferestrei (de ex. apăsat foarte repede
      // după deschidere) nu trebuie să apese acel buton: Enter = butonul principal al ferestrei.
      if (!box.contains(document.activeElement) && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        const primary = footer.querySelector('.primary');
        if (e.key === 'Enter' && primary) primary.click();
        return;
      }
      if (onKey) onKey(e, close);
    };
    const footer = h('div', { class: 'modal-foot' });
    for (const b of buttons) {
      const el = h('button', { class: `btn ${b.primary ? 'primary' : ''} ${b.danger ? 'danger' : ''} ${b.left ? 'left' : ''}`, 'data-value': b.action ? null : String(b.value), 'data-role': b.role || null }, b.icon ? icon(b.icon, 16) : null, h('span', { class: 'btn-label' }, b.label));
      el.addEventListener('click', () => {
        if (b.action) return b.action(el, close); // butoane care nu închid fereastra (ex. „Ascultă”)
        if (b.validate && !b.validate()) return;
        close(typeof b.value === 'function' ? b.value() : b.value);
      });
      footer.appendChild(el);
    }
    box.append(h('div', { class: 'modal-head' }, title), h('div', { class: 'modal-body' }, body), footer);
    back.appendChild(box);
    back.addEventListener('mousedown', (e) => {
      if (e.target === back) close(null);
    });
    document.body.appendChild(back);
    document.addEventListener('keydown', key, true);
    if (onOpen) onOpen(close); // pentru butoane din conținut care închid fereastra
    const focusEl = box.querySelector('[autofocus]') || footer.querySelector('.primary') || footer.lastChild;
    if (focusEl) {
      focusEl.focus(); // imediat, ca tastele să nu mai ajungă la butonul din spate
      setTimeout(() => !box.contains(document.activeElement) && focusEl.focus(), 0);
    }
  });
}

export function confirmBox(title, text, okLabel = _t('Da'), cancelLabel = _t('Renunță'), danger = false) {
  return modal({
    title,
    body: h('p', {}, text),
    buttons: [
      { label: cancelLabel, value: false },
      { label: okLabel, value: true, primary: !danger, danger },
    ],
  }).then((v) => v === true);
}

/** Fereastră de progres cu buton „Anulează”. */
export function progressBox(title, ctrl = new AbortController()) {
  const bar = h('div', { class: 'progress-fill' });
  const pct = h('div', { class: 'progress-pct' }, '0%');
  const label = h('div', { class: 'progress-label' }, '');
  const back = h('div', { class: 'modal-back' });
  const cancel = h('button', { class: 'btn' }, _t('Anulează'));
  cancel.addEventListener('click', () => ctrl.abort());
  back.appendChild(
    h(
      'div',
      { class: 'modal', role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' }, title),
      h('div', { class: 'modal-body' }, label, h('div', { class: 'progress' }, bar), pct),
      h('div', { class: 'modal-foot' }, cancel),
    ),
  );
  document.body.appendChild(back);
  return {
    signal: ctrl.signal,
    set(frac, text) {
      const p = Math.max(0, Math.min(1, frac));
      bar.style.width = `${(p * 100).toFixed(1)}%`;
      pct.textContent = `${Math.round(p * 100)}%`;
      if (text != null) label.textContent = text;
    },
    close() {
      back.remove();
    },
  };
}

/** Ca progressBox, dar fereastra apare doar dacă lucrarea durează mai mult de `delay` ms. */
export function delayedProgress(title, delay = 300) {
  const ctrl = new AbortController();
  let box = null;
  let last = [0, ''];
  const timer = setTimeout(() => {
    box = progressBox(title, ctrl);
    box.set(...last);
  }, delay);
  return {
    signal: ctrl.signal,
    set(frac, text) {
      last = [frac, text];
      if (box) box.set(frac, text);
    },
    close() {
      clearTimeout(timer);
      if (box) box.close();
    },
  };
}

/** Pregătește un canvas pentru ecrane cu scalare (de ex. 150%). */
export function fitCanvas(canvas, cssW, cssH) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(cssW * dpr));
  const hgt = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== hgt) {
    canvas.width = w;
    canvas.height = hgt;
  }
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext('2d');
  // golit de fiecare dată: fundalurile temelor sunt ușor transparente, iar fără golire desenul de dinainte
  // rămânea dedesubt ca o umbră (de ex. unda de dinainte de o tăiere)
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// ---------- meniuri (cu submeniuri, ca meniul „Efecte” din Cool Edit) ----------
let openMenuEl = null;
let closeOpenMenu = null;

/**
 * items: [{label, action, key, disabled, danger, submenu: [...]}, {sep: true}, {heading: 'Titlu'}]
 * opts (1.54, pentru meniul de sus): `keepOpenOn` = un element pe care un click nu închide meniul (bara de meniu se
 * ocupă singură de el); `onNav(dir)` = săgeata stânga (-1) / dreapta (+1) când nu mai e submeniu de deschis sau închis;
 * `focusFirst` = primul element primește focusul (meniul deschis din tastatură); `onClose`; `className` pe meniul de sus.
 * Săgețile sus / jos, Home / End mută focusul în meniu; dreapta deschide submeniul, stânga îl închide.
 */
export function showMenu(x, y, items, opts = {}) {
  if (closeOpenMenu) closeOpenMenu();
  const layers = [];
  const build = (list, level) => {
    const menu = h('div', { class: 'ctx-menu', role: 'menu', 'data-level': String(level) });
    for (const it of list) {
      if (it.sep) {
        menu.appendChild(h('div', { class: 'ctx-sep' }));
        continue;
      }
      if (it.heading) {
        menu.appendChild(h('div', { class: 'ctx-head' }, it.heading));
        continue;
      }
      const b = h(
        'button',
        { class: `ctx-item ${it.danger ? 'danger' : ''} ${it.submenu ? 'has-sub' : ''}`, role: 'menuitem', disabled: it.disabled || null, 'data-fx': it.id || null },
        h('span', { class: 'ctx-label' }, it.label),
        it.key ? h('kbd', { class: 'ctx-key' }, it.key) : null,
        it.submenu ? icon('chevron', 14) : null,
      );
      b._menuItem = it;
      if (it.submenu) {
        const open = () => {
          while (layers.length > level + 1) layers.pop().remove();
          const sub = build(it.submenu, level + 1);
          document.body.appendChild(sub);
          layers.push(sub);
          const r = b.getBoundingClientRect();
          const sr = sub.getBoundingClientRect();
          let left = r.right + 2;
          if (left + sr.width > window.innerWidth - 8) left = r.left - sr.width - 2;
          sub.style.left = `${Math.max(8, left)}px`;
          sub.style.top = `${Math.max(8, Math.min(r.top - 5, window.innerHeight - sr.height - 8))}px`;
          for (const x of menu.querySelectorAll('.ctx-item.open')) x.classList.remove('open');
          b.classList.add('open');
        };
        b.addEventListener('mouseenter', open);
        b.addEventListener('click', open);
      } else {
        b.addEventListener('mouseenter', () => {
          while (layers.length > level + 1) layers.pop().remove();
          for (const x of menu.querySelectorAll('.ctx-item.open')) x.classList.remove('open');
        });
        b.addEventListener('click', () => {
          close();
          if (it.action) it.action();
        });
      }
      menu.appendChild(b);
    }
    return menu;
  };
  const root = build(items, 0);
  if (opts.className) root.classList.add(opts.className);
  document.body.appendChild(root);
  layers.push(root);
  const r = root.getBoundingClientRect();
  root.style.left = `${Math.max(8, Math.min(x, window.innerWidth - r.width - 8))}px`;
  root.style.top = `${Math.max(8, Math.min(y, window.innerHeight - r.height - 8))}px`;

  // ---- descrierea de lângă meniu (1.39): ținând mouse-ul pe un element, apare lângă meniu ce face
  let helpEl = null;
  let helpBtn = null;
  let helpTimer = 0;
  const hideHelp = () => {
    clearTimeout(helpTimer);
    helpTimer = 0;
    if (helpEl) helpEl.remove();
    helpEl = null;
    helpBtn = null;
  };
  const showHelp = (btn, entry) => {
    if (!helpEl) {
      helpEl = h('div', { class: 'ctx-help', role: 'tooltip', 'data-role': 'ctx-help' });
      document.body.appendChild(helpEl);
    }
    helpBtn = btn;
    const rows = [h('h4', {}, entry.n)];
    if (entry.u) {
      rows.push(h('p', {}, h('b', {}, _t('Ce face:')), ' ', entry.d));
      rows.push(h('p', {}, h('b', {}, _t('La ce îți folosește:')), ' ', entry.u));
    } else rows.push(h('p', {}, entry.d));
    helpEl.replaceChildren(...rows);
    helpEl.dataset.for = btn.dataset.fx || '';
    // lângă tot grupul de meniuri (meniul și submeniurile deschise), niciodată peste ele
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cw = Math.min(310, vw - 24);
    helpEl.style.width = `${cw}px`;
    const ch = helpEl.getBoundingClientRect().height;
    let L = Infinity;
    let R = -Infinity;
    let B = -Infinity;
    for (const l of layers) {
      const lr = l.getBoundingClientRect();
      L = Math.min(L, lr.left);
      R = Math.max(R, lr.right);
      B = Math.max(B, lr.bottom);
    }
    const br = btn.getBoundingClientRect();
    let left = R + 8;
    let top = Math.max(8, Math.min(br.top - 6, vh - ch - 8));
    if (left + cw > vw - 8) left = L - cw - 8;
    if (left < 8) {
      // nu încape pe lateral: sub grup, sau deasupra lui
      left = Math.max(8, Math.min(br.left, vw - cw - 8));
      top = B + 8 + ch <= vh - 8 ? B + 8 : Math.max(8, br.top - ch - 8);
    }
    helpEl.style.left = `${left}px`;
    helpEl.style.top = `${top}px`;
  };
  const hover = (btn, now) => {
    if (getSettings().menuHelp === false) return hideHelp();
    const entry = btn && btn._menuItem ? menuHelpFor(btn._menuItem) : null;
    if (!entry) return hideHelp();
    if (btn === helpBtn) return;
    clearTimeout(helpTimer);
    // prima dată cu o mică întârziere (să nu licărească la trecerea mouse-ului); apoi, de la un element la altul, pe loc
    if (helpEl || now) showHelp(btn, entry);
    else helpTimer = setTimeout(() => showHelp(btn, entry), 380);
  };
  const moved = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const btn = el && el.closest ? el.closest('.ctx-item') : null;
    hover(btn && layers.some((l) => l.contains(btn)) ? btn : null, false);
  };
  const focused = (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.ctx-item') : null;
    if (btn && layers.some((l) => l.contains(btn))) hover(btn, true);
  };
  window.addEventListener('pointermove', moved, true);
  window.addEventListener('focusin', focused, true);

  const close = () => {
    hideHelp();
    for (const l of layers) l.remove();
    layers.length = 0;
    openMenuEl = null;
    closeOpenMenu = null;
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', esc, true);
    window.removeEventListener('pointermove', moved, true);
    window.removeEventListener('focusin', focused, true);
    if (opts.onClose) opts.onClose();
  };
  const outside = (e) => {
    if (opts.keepOpenOn && opts.keepOpenOn.contains(e.target)) return;
    if (!layers.some((l) => l.contains(e.target))) close();
  };
  const enabledIn = (layer) => [...layer.querySelectorAll('.ctx-item')].filter((b) => !b.disabled);
  const focusIn = (layer, which) => {
    const list = enabledIn(layer);
    const b = which === 'last' ? list[list.length - 1] : list[0];
    if (b) b.focus();
  };
  const esc = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      return;
    }
    // 1.54: din tastatură, ca în meniurile obișnuite
    const k = e.key;
    if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k) || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    const act = document.activeElement;
    const li = layers.findIndex((l) => l.contains(act));
    if (li < 0) {
      // nimic cu focus în meniu încă: săgețile încep de la meniul cel mai adânc deschis
      if (k === 'ArrowLeft' || k === 'ArrowRight') {
        if (opts.onNav) opts.onNav(k === 'ArrowLeft' ? -1 : 1);
        return;
      }
      return focusIn(layers[layers.length - 1], k === 'ArrowUp' || k === 'End' ? 'last' : 'first');
    }
    const layer = layers[li];
    if (k === 'Home' || k === 'End') return focusIn(layer, k === 'End' ? 'last' : 'first');
    if (k === 'ArrowDown' || k === 'ArrowUp') {
      const list = enabledIn(layer);
      if (!list.length) return;
      const i = list.indexOf(act);
      const j = k === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
      list[j].focus();
      return;
    }
    if (k === 'ArrowRight') {
      if (act._menuItem && act._menuItem.submenu && !act.disabled) {
        act.click();
        if (layers[li + 1]) focusIn(layers[li + 1], 'first');
      } else if (opts.onNav) opts.onNav(1);
      return;
    }
    // ArrowLeft: închide submeniul și te întoarce la elementul din care s-a deschis
    if (layers.length - 1 > li) {
      // un submeniu deschis fără nimic de ales în el (de ex. „Niciun favorit încă”): se închide el întâi
      while (layers.length > li + 1) layers.pop().remove();
      for (const x of layer.querySelectorAll('.ctx-item.open')) x.classList.remove('open');
    } else if (li > 0) {
      while (layers.length > li) layers.pop().remove();
      const parent = layers[li - 1].querySelector('.ctx-item.open');
      if (parent) {
        parent.classList.remove('open');
        parent.focus();
      }
    } else if (opts.onNav) opts.onNav(-1);
  };
  // 1.54: puse pe loc (nu după un setTimeout): pe `window`, în faza de captură, apăsarea care a deschis meniul a trecut
  // deja (sau, dacă e chiar acum aici, lista de ascultători e deja copiată), deci nu-l închide; iar meniul deschis din
  // tastatură (săgețile din bara de sus) răspunde la tasta următoare chiar dacă pagina n-a mai desenat între timp.
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', esc, true);
  openMenuEl = root;
  closeOpenMenu = close;
  if (opts.focusFirst) focusIn(root, 'first');
  return close;
}

export const menuIsOpen = () => !!openMenuEl;
/** Închide meniul deschis (cu tot cu submeniuri și descrierea de lângă el), dacă e unul. */
export const closeMenu = () => {
  if (closeOpenMenu) closeOpenMenu();
};

// ---------- timp: afișare și citire ----------
/** Citește „1:02:03.5”, „02:03.500”, „3.5” sau „3,5” în secunde. Întoarce NaN dacă nu se poate. */
export function parseTime(text) {
  const t = String(text).trim().replace(',', '.');
  if (!t) return NaN;
  const parts = t.split(':');
  if (parts.length > 3 || parts.some((p) => p === '' || isNaN(Number(p)))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

/** Data și ora locală pentru nume de fișiere: 2026-11-02_09-38-53. */
export function fileStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

// ---------- explicațiile butoanelor (tooltip) ----------
/** Schimbă explicația unui element (folosește-o în loc de el.title). */
export function setTip(el, text) {
  el.dataset.tip = text;
  el.setAttribute('aria-label', text);
}

/**
 * Explicații proprii, în locul celor ale sistemului: acelea apar lângă vârful cursorului și, cu un cursor mare,
 * rămân acoperite de el. Ale noastre apar DEASUPRA butonului (cursorul se întinde doar în jos și la dreapta
 * de vârful lui); dacă sus nu e loc, apar sub buton, în stânga cursorului.
 */
export function initTooltips() {
  const tip = h('div', { class: 'tooltip', role: 'tooltip' });
  document.body.appendChild(tip);
  let cur = null;
  let suppressed = null; // după un click, explicația nu mai apare până nu ieși de pe buton
  let timer = 0;
  let px = 0;
  let py = 0;
  const hide = () => {
    clearTimeout(timer);
    tip.classList.remove('on');
    cur = null;
  };
  // textul: din data-tip; un „title” rămas (scris direct în cod) e mutat acolo, ca sistemul să nu-l mai arate
  const textOf = (el) => {
    if (el.hasAttribute('title')) {
      const t = el.getAttribute('title');
      el.removeAttribute('title');
      if (t) el.dataset.tip = t;
    }
    return el.dataset.tip || '';
  };
  const show = (el) => {
    const text = textOf(el);
    if (!el.isConnected || !text) return;
    tip.textContent = text;
    tip.style.left = '0px';
    tip.style.top = '0px';
    tip.classList.add('on');
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 8;
    let left = Math.min(vw - tw - 6, Math.max(6, r.left + r.width / 2 - tw / 2));
    let top = r.top - th - gap;
    if (top < 6) {
      top = r.bottom + gap;
      left = px - tw - 14;
      if (left < 6) {
        // nici în stânga nu e loc: mai jos, sub cursor (care poate avea până la ~110 pixeli)
        left = 6;
        top = Math.max(top, py + 110);
      }
      if (top + th > vh - 6) top = Math.max(6, vh - th - 6);
    }
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  };
  document.addEventListener(
    'pointerover',
    (e) => {
      const el = e.target && e.target.closest ? e.target.closest('[data-tip], [title]') : null;
      if (el === cur) return;
      hide();
      if (!el || e.buttons || el === suppressed) return;
      textOf(el); // scoate imediat „title”, înainte să apară explicația sistemului
      cur = el;
      timer = setTimeout(() => cur === el && show(el), 450);
    },
    true,
  );
  document.addEventListener(
    'pointermove',
    (e) => {
      px = e.clientX;
      py = e.clientY;
    },
    true,
  );
  document.addEventListener(
    'pointerout',
    (e) => {
      if (cur && !(e.relatedTarget && cur.contains(e.relatedTarget))) hide();
      if (suppressed && !(e.relatedTarget && suppressed.contains(e.relatedTarget))) suppressed = null;
    },
    true,
  );
  window.addEventListener(
    'pointerdown',
    (e) => {
      suppressed = cur || (e.target && e.target.closest ? e.target.closest('[data-tip], [title]') : null);
      hide();
    },
    true,
  );
  for (const ev of ['wheel', 'keydown']) window.addEventListener(ev, hide, true);
  window.addEventListener('blur', hide);
  document.addEventListener('scroll', hide, true);
}

