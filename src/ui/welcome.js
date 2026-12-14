// Fereastra de bun venit (1.37, cerută pe 17 nov: „în turul de început fă utilizatorul să-și aleagă tema”):
// pasul 1 = cum să arate (toate temele, în două file: Modern / Clasic, plus culoarea; se vede imediat în spatele
// ferestrei), pasul 2 = cum începi (un exemplu jazz, ghidul pe capitole sau singur). Apare o singură dată, la prima
// pornire (înainte de ghid), și oricând din ghid: „Bun venit și tema…”.
// Întoarce {action: 'example', id} | {action: 'guide'} | {action: 'alone'} | null (închis cu Esc / „Sari peste”).

import { h, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { _t } from '../i18n.js';
import { applyTheme, ACCENTS, CLASSIC_VARIANTS, MODERN_THEMES, modernTone, themeThumb } from './theme.js';
import { EXAMPLES, fmtSecs } from './examples.js';

export function openWelcome() {
  const saved = { ...(getSettings().appearance || {}) };
  const draft = { ...saved };
  let tab = draft.mode === 'classic' ? 'classic' : 'modern';
  let chosen = false; // a apăsat „Înainte” la pasul 1 → tema rămâne

  const preview = () => applyTheme(draft);
  const isOn = (kind, key) => (kind === 'classic' ? draft.mode === 'classic' && (draft.classic || 'gray') === key : draft.mode !== 'classic' && modernTone(draft.mode, draft.tone) === key);

  const body = h('div', { class: 'wl' });
  const cards = [];
  const sync = () => {
    for (const c of cards) {
      const on = isOn(c.kind, c.key);
      c.el.classList.toggle('on', on);
      c.el.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  };
  const makeCard = (kind, key, def) => {
    const prev = h('span', { class: 'tc-prev', 'aria-hidden': 'true' });
    prev.innerHTML = themeThumb(kind, key, draft.accent);
    const el = h('button', { type: 'button', class: 'theme-card', 'data-theme': `${kind}:${key}`, 'aria-pressed': 'false', 'data-tip': def.name }, prev, h('span', { class: 'tc-name' }, def.name));
    el.addEventListener('click', () => {
      if (kind === 'classic') {
        draft.mode = 'classic';
        draft.classic = key;
      } else {
        draft.mode = def.mode;
        draft.tone = key;
      }
      sync();
      preview();
    });
    cards.push({ kind, key, el, prev });
    return el;
  };
  const modernGrid = h('div', { class: 'theme-grid wl-grid', 'data-role': 'wl-modern' }, ...Object.entries(MODERN_THEMES).map(([k, d]) => makeCard('modern', k, d)));
  const classicGrid = h('div', { class: 'theme-grid wl-grid', 'data-role': 'wl-classic' }, ...Object.entries(CLASSIC_VARIANTS).map(([k, d]) => makeCard('classic', k, d)));

  const sw = h('div', { class: 'swatches', 'data-role': 'wl-accents' });
  for (const [k, a] of Object.entries(ACCENTS)) {
    const b = h('button', { type: 'button', class: `swatch ${draft.accent === k ? 'on' : ''}`, style: `background: ${a.dark}`, 'data-tip': a.name, 'aria-label': a.name, 'data-accent': k });
    b.addEventListener('click', () => {
      draft.accent = k;
      for (const x of sw.children) x.classList.toggle('on', x === b);
      for (const c of cards) c.prev.innerHTML = themeThumb(c.kind, c.key, draft.accent);
      preview();
    });
    sw.append(b);
  }

  const tabBtn = (id, label) => {
    const b = h('button', { type: 'button', class: 'wl-tab', 'data-role': `wl-tab-${id}`, role: 'tab' }, label);
    b.addEventListener('click', () => {
      tab = id;
      paintTabs();
    });
    return b;
  };
  const tModern = tabBtn('modern', _t('Modern'));
  const tClassic = tabBtn('classic', _t('Clasic (ca programele de pe Windows 98)'));
  const paintTabs = () => {
    tModern.classList.toggle('on', tab === 'modern');
    tClassic.classList.toggle('on', tab === 'classic');
    tModern.setAttribute('aria-selected', String(tab === 'modern'));
    tClassic.setAttribute('aria-selected', String(tab === 'classic'));
    modernGrid.hidden = tab !== 'modern';
    classicGrid.hidden = tab !== 'classic';
  };

  const step1 = () =>
    h(
      'div',
      { class: 'wl-step', 'data-step': '1' },
      h('p', { class: 'wl-sub' }, _t('Alege o temă. O vezi imediat în spatele ferestrei și o poți schimba oricând, din Setări.')),
      h('div', { class: 'wl-tabs', role: 'tablist' }, tModern, tClassic),
      modernGrid,
      classicGrid,
      h('div', { class: 'wl-acc' }, sw, h('span', { class: 'muted small' }, _t('Culoarea de accent (și a undelor)'))),
    );

  let doneFn = null;
  const step2 = () =>
    h(
      'div',
      { class: 'wl-step', 'data-step': '2' },
      h('p', { class: 'wl-sub' }, _t('Cum vrei să începi? Exemplele sunt fragmente dintr-o piesă reală de jazz, ca să te joci pe ele fără grijă: nu pot strica nimic.')),
      h(
        'div',
        { class: 'wl-ex', 'data-role': 'wl-examples' },
        ...EXAMPLES.map((ex) => {
          const b = h('button', { type: 'button', class: 'wl-ex-card', 'data-example': ex.id }, h('b', {}, ex.name), h('span', { class: 'wl-ex-t' }, fmtSecs(ex.secs)), h('span', { class: 'wl-ex-d' }, ex.desc), h('small', { class: 'wl-ex-c' }, ex.credit));
          b.addEventListener('click', () => doneFn({ action: 'example', id: ex.id }));
          return b;
        }),
      ),
      h(
        'div',
        { class: 'wl-go' },
        (() => {
          const g = h('button', { type: 'button', class: 'btn primary', 'data-role': 'wl-guide' }, _t('Ghidul pe capitole'));
          g.addEventListener('click', () => doneFn({ action: 'guide' }));
          return g;
        })(),
        (() => {
          const g = h('button', { type: 'button', class: 'btn', 'data-role': 'wl-alone' }, _t('Încep singur'));
          g.addEventListener('click', () => doneFn({ action: 'alone' }));
          return g;
        })(),
      ),
    );

  let skipBtn = null;
  let nextBtn = null;
  const showStep = (n) => {
    body.replaceChildren(n === 1 ? step1() : step2());
    paintTabs();
    sync();
    const root = body.closest('.modal');
    if (root) root.dataset.step = String(n);
    const head = root && root.querySelector('.modal-head');
    if (head) head.replaceChildren(h('span', {}, _t('Bun venit în Studio Master')), h('span', { class: 'wl-stepno' }, n === 1 ? _t('Pasul 1 din 2 · Cum să arate?') : _t('Pasul 2 din 2 · Cum începi?')));
    if (nextBtn) nextBtn.hidden = n === 2;
    if (skipBtn) skipBtn.textContent = n === 1 ? _t('Sari peste') : _t('Închide');
  };

  const save = () => {
    // tema aleasă rămâne în setări (restul aspectului — fundal, poză — nu se atinge)
    const cur = getSettings().appearance || {};
    setSettings({ appearance: { ...cur, mode: draft.mode, tone: draft.tone, classic: draft.classic, accent: draft.accent } });
    chosen = true;
  };

  return modal({
    title: _t('Bun venit în Studio Master'),
    className: 'welcome-modal',
    body,
    buttons: [
      { label: _t('Sari peste'), value: null, role: 'wl-skip' },
      {
        label: _t('Înainte'),
        primary: true,
        role: 'wl-next',
        action: () => {
          save();
          showStep(2);
        },
      },
    ],
    onOpen: (close) => {
      doneFn = (r) => {
        close(r);
      };
      const foot = document.querySelector('.welcome-modal .modal-foot');
      skipBtn = foot.querySelector('[data-role="wl-skip"]');
      nextBtn = foot.querySelector('[data-role="wl-next"]');
      showStep(1);
    },
    onClose: () => {
      // „Sari peste” / Esc la pasul 1: tema de dinainte se întoarce
      if (!chosen) applyTheme(saved);
      setSettings({ welcomeDone: true });
    },
  });
}
