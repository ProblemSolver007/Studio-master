// Fereastra de bun venit. 1.37 (cerută pe 17 nov: „în turul de început fă utilizatorul să-și aleagă tema”).
// 1.48 (cerută pe 16 dec: „la prima pornire pune-i să-și aleagă tema și stilul”; varianta A „Trei pași”):
//   pasul 1 = tema: toate grupele în stânga (moderne, clasice, sisteme, programe, pe negru… și culorile simple),
//             miniaturile grupei alese în dreapta; se vede imediat în spatele ferestrei;
//   pasul 2 = ceasul (20) și felul undei (20), cu miniaturi;
//   pasul 3 = cum începi (un exemplu de jazz, ghidul pe capitole sau singur).
// Apare o singură dată, la prima pornire (înainte de ghid), și oricând din ghid: „Bun venit și tema…”.
// Întoarce {action: 'example', id} | {action: 'guide'} | {action: 'alone'} | null (închis cu Esc / „Sari peste”).

import { h, modal, fitCanvas, css } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { _t } from '../i18n.js';
import { applyTheme, CLASSIC_VARIANTS, MODERN_THEMES, STYLE_THEMES, STYLE_GROUPS, modernTone, themeThumb, SIMPLE_COLORS, simpleTheme, toHex, newThemeId, shownClock, pickClock } from './theme.js';
import { CLOCK_TYPES, drawClock, clockType, loadClockFonts } from './clocks.js';
import { WAVE_STYLES, WAVE_STYLE_INFO, waveStyleKey, drawWaveSample } from './wavestyles.js';
import { EXAMPLES, fmtSecs } from './examples.js';

export function openWelcome() {
  const saved = { ...(getSettings().appearance || {}) };
  const draft = { ...saved };
  let simple = null; // o culoare simplă aleasă: [cheie, nume, culoare] (devine o temă a ta la „Înainte”)
  let chosen = false; // a apăsat „Înainte” la pasul 1 → tema rămâne
  let step = 1;

  const preview = () => (simple ? applyTheme({ ...draft, mode: 'custom', customTheme: { id: 'wl-simple', name: simple[1], parts: simpleTheme(simple[2]) } }) : applyTheme(draft));
  const isOn = (kind, key) => {
    if (simple) return kind === 'simple' && key === simple[0];
    if (kind === 'classic') return draft.mode === 'classic' && (draft.classic || 'gray') === key;
    if (kind === 'style') return draft.mode === 'style' && draft.style === key;
    if (kind === 'modern') return !['classic', 'style', 'custom'].includes(draft.mode) && modernTone(draft.mode, draft.tone) === key;
    if (kind === 'custom') return draft.mode === 'custom' && draft.custom === key;
    return false;
  };

  // ---- pasul 1: grupele și temele
  const groups = [
    { key: 'mdark', name: _t('Moderne închise'), items: Object.entries(MODERN_THEMES).filter(([, d]) => d.mode === 'dark').map(([k, d]) => ['modern', k, d]) },
    { key: 'mlight', name: _t('Moderne deschise'), items: Object.entries(MODERN_THEMES).filter(([, d]) => d.mode === 'light').map(([k, d]) => ['modern', k, d]) },
    { key: 'classic', name: _t('Clasice'), items: Object.entries(CLASSIC_VARIANTS).map(([k, d]) => ['classic', k, d]) },
    ...Object.entries(STYLE_GROUPS).map(([g, G]) => ({ key: g, name: G.name, items: Object.entries(STYLE_THEMES).filter(([, d]) => d.group === g).map(([k, d]) => ['style', k, d]) })),
    { key: 'simple', name: _t('Culori simple'), items: SIMPLE_COLORS.map(([k, n, c]) => ['simple', k, { name: n, color: c }]) },
  ];
  const groupOfDraft = () => {
    if (simple) return 'simple';
    if (draft.mode === 'style') return (STYLE_THEMES[draft.style] || {}).group || 'os';
    if (draft.mode === 'classic') return 'classic';
    return (MODERN_THEMES[modernTone(draft.mode, draft.tone)] || {}).mode === 'light' ? 'mlight' : 'mdark';
  };
  let openGroup = groupOfDraft();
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
    if (kind === 'simple') prev.innerHTML = themeThumb('custom', key, 'violet', { name: def.name, parts: simpleTheme(def.color) });
    else prev.innerHTML = themeThumb(kind, key, draft.accent || 'violet');
    const tip = def.like ? _t('{0} — în stilul {1}', def.name, def.like) : def.name;
    const el = h('button', { type: 'button', class: 'theme-card', 'data-theme': `${kind}:${key}`, 'aria-pressed': 'false', 'data-tip': tip }, prev, h('span', { class: 'tc-name' }, def.name), def.like ? h('span', { class: 'tc-like' }, def.like) : null);
    el.addEventListener('click', () => {
      simple = null;
      if (kind === 'classic') {
        draft.mode = 'classic';
        draft.classic = key;
      } else if (kind === 'style') {
        draft.mode = 'style';
        draft.style = key;
      } else if (kind === 'simple') simple = SIMPLE_COLORS.find((x) => x[0] === key);
      else {
        draft.mode = def.mode;
        draft.tone = key;
      }
      sync();
      preview();
    });
    cards.push({ kind, key, el });
    return el;
  };
  const grids = {};
  const groupBtns = {};
  const showGroup = (k) => {
    openGroup = k;
    for (const [gk, b] of Object.entries(groupBtns)) {
      b.classList.toggle('on', gk === k);
      b.setAttribute('aria-selected', gk === k ? 'true' : 'false');
    }
    for (const [gk, g] of Object.entries(grids)) g.hidden = gk !== k;
    if (grids[k] && !grids[k].childElementCount) {
      const G = groups.find((x) => x.key === k);
      grids[k].append(...G.items.map(([kind, key, def]) => makeCard(kind, key, def)));
      sync();
    }
  };
  const step1 = () => {
    const list = h(
      'div',
      { class: 'wl-groups', role: 'tablist', 'data-role': 'wl-groups' },
      ...groups.map((G) => {
        const b = h('button', { type: 'button', class: 'wl-g', role: 'tab', 'data-role': `wl-group-${G.key}` }, h('span', {}, G.name), h('i', {}, String(G.items.length)));
        b.addEventListener('click', () => showGroup(G.key));
        groupBtns[G.key] = b;
        return b;
      }),
    );
    for (const G of groups) grids[G.key] = h('div', { class: 'theme-grid wl-grid', 'data-role': `wl-themes-${G.key}`, hidden: true });
    const el = h(
      'div',
      { class: 'wl-step', 'data-step': '1' },
      h('p', { class: 'wl-sub' }, _t('Alege o temă. O vezi imediat în spatele ferestrei și o poți schimba oricând, din Setări.')),
      h('div', { class: 'wl-two' }, list, h('div', { class: 'wl-grids' }, ...Object.values(grids))),
    );
    showGroup(openGroup);
    return el;
  };

  // ---- pasul 2: ceasul și felul undei
  const miniCards = { clock: [], wave: [] };
  // 1.52: ceasurile cu fonturi noi se desenează din nou când fonturile sunt gata
  loadClockFonts().then(() => paintMinis());
  const paintMinis = () => {
    const on = toHex(css('--seg-on')) || '#3dff6e';
    const cbg = toHex(css('--clock-bg')) || '#020403';
    const wcol = toHex(css('--wave')) || '#b7a0ff';
    const wbg = toHex(css('--wave-bg')) || '#000000';
    const glow = document.documentElement.dataset.glow !== 'off';
    for (const c of miniCards.clock) {
      drawClock(c.k, fitCanvas(c.cv, 150, 30), { W: 150, H: 30, main: '02:47.381', probe: '00:00.000', total: '', sec: 167.381, on, bg: cbg, line: '#333333', glow, own: draft.clockOwn !== false, compact: true });
      const sel = shownClock(draft) === c.k;
      c.el.classList.toggle('on', sel);
      c.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
    }
    for (const c of miniCards.wave) {
      drawWaveSample(fitCanvas(c.cv, 150, 30), { w: 150, h: 30, style: c.k, color: wcol, bg: wbg });
      const sel = waveStyleKey(draft.waveStyle) === c.k;
      c.el.classList.toggle('on', sel);
      c.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
    }
  };
  const mini = (kind, k, name, tip) => {
    const cv = h('canvas', { class: 'cc-prev', 'aria-hidden': 'true' });
    const el = h('button', { type: 'button', class: 'clock-card', 'data-role': `wl-${kind}-${k}`, 'aria-pressed': 'false', 'data-tip': tip }, cv, h('span', { class: 'cc-name' }, name));
    el.addEventListener('click', () => {
      if (kind === 'clock') pickClock(draft, k);
      else draft.waveStyle = k;
      preview();
      paintMinis();
    });
    miniCards[kind].push({ k, el, cv });
    return el;
  };
  const step2 = () => {
    miniCards.clock = [];
    miniCards.wave = [];
    const el = h(
      'div',
      { class: 'wl-step', 'data-step': '2' },
      h('p', { class: 'wl-sub' }, _t('Alege ceasul și felul în care se desenează unda. Le poți schimba oricând, din Setări → Aspect.')),
      h('h4', { class: 'wl-h' }, _t('Ceasul')),
      h('div', { class: 'clock-grid wl-mini', 'data-role': 'wl-clocks' }, ...Object.entries(CLOCK_TYPES).map(([k, T]) => mini('clock', k, T.name, `${T.name} — ${T.sub}`))),
      h('h4', { class: 'wl-h' }, _t('Felul undei')),
      h('div', { class: 'clock-grid wl-mini', 'data-role': 'wl-waves' }, ...WAVE_STYLES.map((k) => mini('wave', k, WAVE_STYLE_INFO[k].name, `${WAVE_STYLE_INFO[k].name} — ${WAVE_STYLE_INFO[k].sub}`))),
    );
    requestAnimationFrame(paintMinis);
    return el;
  };

  // ---- pasul 3: cum începi
  let doneFn = null;
  const step3 = () =>
    h(
      'div',
      { class: 'wl-step', 'data-step': '3' },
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

  const body = h('div', { class: 'wl' });
  let skipBtn = null;
  let nextBtn = null;
  let backBtn = null;
  const titles = () => ({ 1: _t('Pasul 1 din 3 · Tema'), 2: _t('Pasul 2 din 3 · Ceasul și unda'), 3: _t('Pasul 3 din 3 · Cum începi?') });
  const showStep = (n) => {
    step = n;
    body.replaceChildren(n === 1 ? step1() : n === 2 ? step2() : step3());
    const root = body.closest('.modal');
    if (root) root.dataset.step = String(n);
    const head = root && root.querySelector('.modal-head');
    if (head) head.replaceChildren(h('span', {}, _t('Bun venit în Studio Master')), h('span', { class: 'wl-stepno', 'data-role': 'wl-stepno' }, titles()[n]));
    if (nextBtn) nextBtn.hidden = n === 3;
    if (backBtn) backBtn.hidden = n === 1;
    if (skipBtn) skipBtn.textContent = n === 1 ? _t('Sari peste') : _t('Închide');
  };

  // ce ai ales rămâne în setări (restul aspectului — fundal, poză — nu se atinge)
  const save = () => {
    const s = getSettings();
    const cur = s.appearance || {};
    const next = { ...cur, mode: draft.mode, tone: draft.tone, classic: draft.classic, style: draft.style, custom: draft.custom, accent: draft.accent, clock: draft.clock, themeClock: draft.themeClock, clockOwn: draft.clockOwn, waveStyle: draft.waveStyle };
    if (simple) {
      // o culoare simplă devine o temă a ta („Temele mele”), ca s-o poți modifica apoi în Atelier
      const list = (s.customThemes || []).filter((t) => t && t.id);
      let t = list.find((x) => x.name === simple[1] && x.fromSimple === simple[0]);
      if (!t) {
        t = { id: newThemeId(), name: simple[1], fromSimple: simple[0], parts: simpleTheme(simple[2]) };
        list.push(t);
      }
      setSettings({ customThemes: list });
      next.mode = 'custom';
      next.custom = t.id;
      draft.mode = 'custom';
      draft.custom = t.id;
      simple = null;
    }
    setSettings({ appearance: next });
    chosen = true;
  };

  return modal({
    title: _t('Bun venit în Studio Master'),
    className: 'welcome-modal',
    body,
    buttons: [
      { label: _t('Sari peste'), value: null, role: 'wl-skip' },
      {
        label: _t('Înapoi'),
        role: 'wl-back',
        action: () => showStep(Math.max(1, step - 1)),
      },
      {
        label: _t('Înainte'),
        primary: true,
        role: 'wl-next',
        action: () => {
          save();
          applyTheme();
          showStep(Math.min(3, step + 1));
        },
      },
    ],
    onOpen: (close) => {
      doneFn = (r) => {
        if (step < 3) save();
        close(r);
      };
      const foot = document.querySelector('.welcome-modal .modal-foot');
      skipBtn = foot.querySelector('[data-role="wl-skip"]');
      nextBtn = foot.querySelector('[data-role="wl-next"]');
      backBtn = foot.querySelector('[data-role="wl-back"]');
      showStep(1);
    },
    onClose: () => {
      // „Sari peste” / Esc la pasul 1: tema de dinainte se întoarce; mai târziu („Închide”) rămâne ce vezi
      if (!chosen) applyTheme(saved);
      else {
        save();
        applyTheme();
      }
      setSettings({ welcomeDone: true });
    },
  });
}
