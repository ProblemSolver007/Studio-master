// Atelierul de teme. 1.46: pornești de la o temă, îi schimbi culorile, colțurile și literele, iar la fiecare rând poți
// lua partea aceea de la altă temă („Ia de la…”). 1.48 (varianta A „Pe file”, aleasă de proprietar): sus culorile
// simple (o temă întreagă dintr-o culoare), în stânga file — Bază · Butoane · Unda · Ceasul și bara · Forme și litere —
// cu 28 de culori, colțuri, margini, litere, mărime, strălucire și ceasul; în dreapta o previzualizare mare cu butoane
// adevărate. Totul se vede pe loc pe tot programul; „Salvează” o pune în „Temele mele”. Export/import `.smtheme`.
import { h, modal, toast, confirmBox, fitCanvas } from './dom.js';
import { _t, dec } from '../i18n.js';
import {
  MODERN_THEMES,
  CLASSIC_VARIANTS,
  STYLE_THEMES,
  STYLE_GROUPS,
  THEME_FONTS,
  THEME_SHAPES,
  TW_COLORS,
  TW_LIMITS,
  SHAPE_RADIUS,
  SIMPLE_COLORS,
  simpleTheme,
  themeParts,
  contrastRatio,
  toHex,
  fontKey,
  newThemeId,
  themeFileText,
} from './theme.js';
import { CLOCK_TYPES, clockType } from './clocks.js';
import { WAVE_STYLES, WAVE_STYLE_INFO, drawWaveSample } from './wavestyles.js';
import { saveThemeFile, openThemeFiles } from '../platform.js';
import { themesFromFiles } from '../themezip.js';

const colorNames = () => ({
  bg: _t('Fundalul'),
  panel: _t('Panourile'),
  field: _t('Câmpurile (casete, liste)'),
  line: _t('Marginile și liniile'),
  text: _t('Textul'),
  muted: _t('Textul estompat'),
  btn: _t('Butoanele'),
  btnText: _t('Textul butoanelor'),
  btnLine: _t('Marginea butoanelor'),
  btnHover: _t('Butonul sub mouse'),
  btnOn: _t('Butonul apăsat'),
  accent: _t('Butonul principal'),
  accentText: _t('Textul butonului principal'),
  rec: _t('Butonul de înregistrare'),
  waveBg: _t('Fundalul undei'),
  wave: _t('Unda'),
  waveSel: _t('Unda selectată'),
  sel: _t('Selecția'),
  grid: _t('Grila'),
  playhead: _t('Linia de redare'),
  marker: _t('Markerele'),
  clock: _t('Cifrele ceasului'),
  clockBg: _t('Fondul ceasului'),
  meterLo: _t('Nivelul: verde'),
  meterMid: _t('Nivelul: galben'),
  meterHi: _t('Nivelul: roșu'),
  head: _t('Bara de sus'),
  headText: _t('Textul barei de sus'),
});
const tabNames = () => ({ base: _t('Bază'), btn: _t('Butoane'), wave: _t('Unda'), clock: _t('Ceasul și bara'), shape: _t('Forme și litere') });
const shapeNames = () => ({ square: _t('Drept'), soft: _t('Moale'), round: _t('Rotunjit'), pill: _t('Pastilă') });

/** Toate temele, pe grupe, pentru „Pornește de la” și „Ia de la…”. */
export function themeChoices(customs = []) {
  const groups = [];
  const push = (label, items) => items.length && groups.push({ label, items });
  push(_t('Temele mele'), customs.map((t) => [`custom:${t.id}`, t.name]));
  push(_t('Moderne închise'), Object.entries(MODERN_THEMES).filter(([, d]) => d.mode === 'dark').map(([k, d]) => [`modern:${k}`, d.name]));
  push(_t('Moderne deschise'), Object.entries(MODERN_THEMES).filter(([, d]) => d.mode === 'light').map(([k, d]) => [`modern:${k}`, d.name]));
  push(_t('Clasice'), Object.entries(CLASSIC_VARIANTS).map(([k, d]) => [`classic:${k}`, d.name]));
  for (const [g, G] of Object.entries(STYLE_GROUPS)) {
    push(G.name, Object.entries(STYLE_THEMES).filter(([, d]) => d.group === g).map(([k, d]) => [`style:${k}`, `${d.name} · ${d.like}`]));
  }
  return groups;
}

function themeSelect(groups, { placeholder, value, role, label, cls = '' }) {
  const sel = h('select', { class: `input tw-sel ${cls}`, 'data-role': role, 'aria-label': label || placeholder || '', 'data-tip': label || null });
  if (placeholder) sel.append(h('option', { value: '' }, placeholder));
  for (const g of groups) sel.append(h('optgroup', { label: g.label }, ...g.items.map(([v, n]) => h('option', { value: v }, n))));
  if (value) sel.value = value;
  return sel;
}

const clone = (t) => ({ id: t.id || null, name: t.name, parts: { ...t.parts } });
const isGrad = (v) => /gradient/i.test(v || '');

/**
 * Deschide Atelierul.
 * o = {
 *   theme: o temă din „Temele mele” de modificat (sau nimic, pentru una nouă);
 *   from: tema de la care pornești una nouă ('modern:dark', 'style:sxp', …);
 *   customs: temele tale (pentru „Ia de la…”);
 *   preview(t | null): arată tema pe tot programul (null = înapoi la ce era);
 *   save(t): o păstrează în „Temele mele”; remove(id): o șterge;
 *   clock: { get() → { type, own }, set({ type, own }) } — ceasul, pentru tot programul (1.48; poate lipsi);
 *   waveDefault(): felul undei ales în Setări (pentru „Ca în Setări”, 1.48; poate lipsi).
 * }
 * Întoarce tema salvată, 'deleted', sau null.
 */
export async function themeWorkshop(o) {
  const customs = o.customs || [];
  const names = colorNames();
  const choices = themeChoices(customs);
  let t;
  if (o.theme) t = { ...clone(o.theme), parts: themeParts(`custom:${o.theme.id}`, [o.theme]) || { ...o.theme.parts } };
  else {
    const n = customs.length + 1;
    t = { id: null, name: _t('Tema mea {0}', n), parts: themeParts(o.from || 'modern:dark', customs) || themeParts('modern:dark') };
  }
  const start = clone(t);
  const editing = !!t.id;
  const clock0 = o.clock ? o.clock.get() : null;

  // ---- sus: de unde pornești, numele, culorile simple
  const from = themeSelect(choices, { value: o.theme ? `custom:${t.id}` : o.from, role: 'tw-from', label: _t('Pornește de la') });
  from.addEventListener('change', () => {
    const p = themeParts(from.value, customs);
    if (p) t.parts = p;
    changed();
  });
  const nameIn = h('input', { class: 'input tw-name', type: 'text', maxlength: '40', value: t.name, 'data-role': 'tw-name', 'aria-label': _t('Numele temei') });
  nameIn.addEventListener('input', () => {
    t.name = nameIn.value;
  });
  const simple = h(
    'div',
    { class: 'tw-simple', role: 'group', 'aria-label': _t('Culori simple') },
    ...SIMPLE_COLORS.map(([k, n, c]) => {
      const b = h('button', { type: 'button', class: 'tw-sw', 'data-role': `tw-simple-${k}`, 'aria-label': n, 'data-tip': _t('{0}: o temă întreagă din culoarea aceasta', n), style: `background:${c}` });
      b.addEventListener('click', () => {
        t.parts = { ...simpleTheme(c) };
        from.value = '';
        changed();
      });
      return b;
    }),
  );

  // ---- rândurile cu culori, pe file
  const rows = {};
  const colorRow = (k) => {
    const pick = h('input', { type: 'color', class: 'tw-color', 'data-role': `tw-${k}`, 'aria-label': names[k] });
    const hex = h('span', { class: 'tw-hex', 'data-role': `tw-hex-${k}` });
    const take = themeSelect(choices, { placeholder: '↺', role: `tw-take-${k}`, label: _t('Ia „{0}” de la altă temă', names[k]), cls: 'tw-take' });
    pick.addEventListener('input', () => {
      t.parts[k] = pick.value.toLowerCase();
      changed();
    });
    take.addEventListener('change', () => {
      const p = take.value && themeParts(take.value, customs);
      take.value = '';
      if (!p) return;
      t.parts[k] = p[k];
      changed();
    });
    rows[k] = { pick, hex };
    return h('div', { class: 'tw-row' }, h('span', { class: 'tw-k' }, names[k]), pick, hex, take);
  };
  const panes = {};
  for (const [tab, keys] of Object.entries(TW_COLORS)) panes[tab] = h('div', { class: 'tw-pane', 'data-role': `tw-pane-${tab}` }, ...keys.map(colorRow));
  // 1.48: felul undei (20, cu „Ca în Setări” — tema urmează ce e ales acolo)
  const waveSel = h(
    'select',
    { class: 'input', 'data-role': 'tw-wave-style', 'aria-label': _t('Felul undei') },
    h('option', { value: '' }, _t('Ca în Setări')),
    ...WAVE_STYLES.map((k) => h('option', { value: k }, WAVE_STYLE_INFO[k].name)),
  );
  waveSel.addEventListener('change', () => {
    if (waveSel.value) t.parts.waveStyle = waveSel.value;
    else delete t.parts.waveStyle;
    changed();
  });
  panes.wave.prepend(h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Felul undei')), waveSel));

  // ---- fila „Forme și litere”
  const shapeBtns = {};
  const shapeSeg = h(
    'div',
    { class: 'tw-seg', role: 'group', 'aria-label': _t('Colțuri') },
    ...THEME_SHAPES.map((s) => {
      const b = h('button', { type: 'button', class: 'tw-seg-b', 'data-role': `tw-shape-${s}`, 'aria-pressed': 'false' }, shapeNames()[s]);
      b.addEventListener('click', () => {
        t.parts.shape = s;
        t.parts.radius = SHAPE_RADIUS[s];
        changed();
      });
      shapeBtns[s] = b;
      return b;
    }),
  );
  const takeShape = themeSelect(choices, { placeholder: '↺', role: 'tw-take-shape', label: _t('Ia colțurile de la altă temă'), cls: 'tw-take' });
  takeShape.addEventListener('change', () => {
    const p = takeShape.value && themeParts(takeShape.value, customs);
    takeShape.value = '';
    if (!p) return;
    t.parts.shape = p.shape;
    t.parts.radius = p.radius;
    changed();
  });
  const slider = (key, label, unit) => {
    const [lo, hi] = TW_LIMITS[key];
    const r = h('input', { type: 'range', class: 'tw-range', min: String(lo), max: String(hi), step: '1', 'data-role': `tw-${key}`, 'aria-label': label });
    const val = h('span', { class: 'tw-val', 'data-role': `tw-${key}-val` });
    r.addEventListener('input', () => {
      t.parts[key] = +r.value;
      if (key === 'radius') t.parts.shape = r.value >= 20 ? 'pill' : r.value >= 8 ? 'round' : r.value >= 4 ? 'soft' : 'square';
      changed();
    });
    return { r, val, unit, row: h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, label), r, val) };
  };
  const radius = slider('radius', _t('Cât de rotunde'), 'px');
  const border = slider('border', _t('Grosimea marginilor'), 'px');
  const size = slider('size', _t('Mărimea (litere și butoane)'), '%');
  const font = h('select', { class: 'input', 'data-role': 'tw-font', 'aria-label': _t('Litere') });
  const fillFonts = () => {
    font.replaceChildren(...Object.entries(THEME_FONTS).map(([k, f]) => h('option', { value: k }, f.name)));
    if (!fontKey(t.parts.font)) font.append(h('option', { value: 'other' }, _t('Ale temei alese')));
    font.value = fontKey(t.parts.font) || 'other';
  };
  font.addEventListener('change', () => {
    if (THEME_FONTS[font.value]) t.parts.font = THEME_FONTS[font.value].css;
    changed();
  });
  const takeFont = themeSelect(choices, { placeholder: '↺', role: 'tw-take-font', label: _t('Ia literele de la altă temă'), cls: 'tw-take' });
  takeFont.addEventListener('change', () => {
    const p = takeFont.value && themeParts(takeFont.value, customs);
    takeFont.value = '';
    if (!p) return;
    t.parts.font = p.font;
    changed();
  });
  const glow = h('select', { class: 'input', 'data-role': 'tw-glow', 'aria-label': _t('Strălucire') }, h('option', { value: 'on' }, _t('Da (lumină la linie, ceas, butoane)')), h('option', { value: 'off' }, _t('Nu')));
  glow.addEventListener('change', () => {
    if (glow.value === 'off') t.parts.glow = false;
    else delete t.parts.glow;
    changed();
  });
  // ceasul e al programului (nu al temei): se schimbă aici odată cu Setările, „Renunță” îl pune la loc
  let clockSel = null;
  let clockOwn = null;
  if (o.clock) {
    clockSel = h('select', { class: 'input', 'data-role': 'tw-clock-type', 'aria-label': _t('Ceasul') }, ...Object.entries(CLOCK_TYPES).map(([k, T]) => h('option', { value: k }, T.name)));
    clockSel.value = clockType(clock0.type);
    clockOwn = h('select', { class: 'input', 'data-role': 'tw-clock-own', 'aria-label': _t('Culoarea ceasului') }, h('option', { value: 'own' }, _t('Culoarea lui')), h('option', { value: 'theme' }, _t('În culoarea temei')));
    clockOwn.value = clock0.own === false ? 'theme' : 'own';
    const setClock = () => {
      o.clock.set({ type: clockSel.value, own: clockOwn.value !== 'theme' });
      if (o.preview) o.preview(clone(t));
    };
    clockSel.addEventListener('change', setClock);
    clockOwn.addEventListener('change', setClock);
  }
  panes.shape = h(
    'div',
    { class: 'tw-pane', 'data-role': 'tw-pane-shape' },
    h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Colțuri')), shapeSeg, takeShape),
    radius.row,
    border.row,
    h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Litere')), font, takeFont),
    size.row,
    h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Strălucire')), glow),
    clockSel ? h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Ceasul (pentru tot programul)')), clockSel) : null,
    clockOwn ? h('div', { class: 'tw-ctl' }, h('span', { class: 'tw-k' }, _t('Culoarea ceasului')), clockOwn) : null,
  );
  // filele
  const tabs = h('div', { class: 'tw-tabs', role: 'tablist' });
  let curTab = 'base';
  const showTab = (k) => {
    curTab = k;
    for (const b of tabs.children) {
      const on = b.dataset.tab === k;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    for (const [pk, el] of Object.entries(panes)) el.hidden = pk !== k;
  };
  for (const [k, n] of Object.entries(tabNames())) {
    const b = h('button', { type: 'button', class: 'tw-tab', role: 'tab', 'data-tab': k, 'data-role': `tw-tab-${k}` }, n);
    b.addEventListener('click', () => showTab(k));
    tabs.append(b);
  }

  // ---- previzualizarea și avertismentele
  const prev = h('div', { class: 'tw-prev', 'data-role': 'tw-preview' });
  const warn = h('div', { class: 'tw-warn', 'data-role': 'tw-warn', hidden: true });

  function refresh() {
    const P = t.parts;
    for (const k of Object.keys(rows)) {
      const v = P[k];
      rows[k].pick.value = toHex(v) || '#000000';
      rows[k].hex.textContent = isGrad(v) ? _t('degradeu') : toHex(v) || '—';
      rows[k].hex.title = isGrad(v) ? _t('Un degradeu luat de la o temă; alege o culoare ca să-l înlocuiești') : '';
    }
    for (const [s, b] of Object.entries(shapeBtns)) {
      b.classList.toggle('on', P.shape === s);
      b.setAttribute('aria-pressed', P.shape === s ? 'true' : 'false');
    }
    for (const [x, key] of [[radius, 'radius'], [border, 'border'], [size, 'size']]) {
      x.r.value = String(P[key]);
      x.val.textContent = key === 'radius' && P[key] >= 20 ? _t('pastilă') : `${P[key]} ${x.unit}`;
    }
    glow.value = P.glow === false ? 'off' : 'on';
    waveSel.value = WAVE_STYLES.includes(P.waveStyle) ? P.waveStyle : '';
    fillFonts();
    prev.replaceChildren(previewEl(P, P.waveStyle || (o.waveDefault ? o.waveDefault() : 'filled')));
    const msgs = [];
    const c = contrastRatio(P.text, P.panel);
    if (c < 4.5) msgs.push(_t('Textul se citește greu pe panouri (contrast {0}:1; e bine de la 4,5:1 în sus). Alege un text mai deschis sau panouri mai închise (ori invers).', c.toFixed(1).replace('.', dec())));
    if (contrastRatio(P.btnText, P.btn) < 4.5) msgs.push(_t('Textul butoanelor se citește greu (fila „Butoane”).'));
    if (contrastRatio(P.accentText, P.accent) < 3) msgs.push(_t('Textul de pe butonul principal se citește greu (fila „Butoane”).'));
    if (contrastRatio(P.wave, P.waveBg) < 1.6 || contrastRatio(P.wave, P.panel) < 1.6) msgs.push(_t('Unda se vede greu: are aproape aceeași culoare ca fundalul ei.'));
    warn.hidden = !msgs.length;
    warn.replaceChildren(...msgs.map((m) => h('div', {}, m)));
  }
  function changed() {
    refresh();
    if (o.preview) o.preview(clone(t));
  }

  const head = h(
    'div',
    { class: 'tw-top' },
    h('label', { class: 'tw-top-f' }, h('span', { class: 'tw-k' }, _t('Pornește de la')), from),
    h('label', { class: 'tw-top-f' }, h('span', { class: 'tw-k' }, _t('Numele temei')), nameIn),
  );
  const simpleBox = h('div', { class: 'tw-simple-box' }, h('div', { class: 'tw-h' }, _t('Culori simple — o temă întreagă dintr-o culoare')), simple);
  const left = h('div', { class: 'tw-left' }, tabs, ...Object.values(panes));
  const right = h('div', { class: 'tw-right' }, h('div', { class: 'tw-h' }, _t('Previzualizare')), prev, h('p', { class: 'muted small' }, _t('Schimbările se văd pe loc pe tot programul, în spatele ferestrei.')), warn);
  showTab('base');
  refresh();
  if (o.preview) o.preview(clone(t));

  const buttons = [
    {
      label: _t('Importă…'),
      left: true,
      role: 'tw-import',
      action: async () => {
        // 1.51.2: și o arhivă .zip cu teme, sau mai multe fișiere odată
        let files = [];
        try {
          files = await openThemeFiles();
        } catch {
          files = [];
        }
        if (!files.length) return;
        let r = { themes: [], zip: false };
        try {
          r = await themesFromFiles(files);
        } catch {
          /* nimic de importat */
        }
        // ce-i lipsește unei teme (fișier mai vechi) se completează din ea
        const full = (x) => themeParts('custom:imp', [{ id: 'imp', name: x.name, parts: x.parts }]) || x.parts;
        if (!r.themes.length) return toast(r.zip ? _t('În arhivă nu am găsit nicio temă Studio Master (fișiere .smtheme).') : _t('Fișierul nu e o temă Studio Master.'), 'error', 6000);
        if (r.themes.length === 1) {
          // o singură temă: se încarcă aici, ca una nouă; „Salvează” o păstrează
          const x = r.themes[0];
          t = { id: null, name: x.name, parts: full(x) };
          nameIn.value = t.name;
          from.value = '';
          changed();
          return toast(_t('Tema „{0}” e încărcată. Apasă „Salvează” ca s-o păstrezi.', t.name), 'info', 4000);
        }
        // mai multe: intră toate în „Temele mele” (fără dubluri), prima se deschide aici
        const known = new Set(customs.map((c) => JSON.stringify([c.name, c.parts])));
        const added = [];
        for (const x of r.themes) {
          const parts = full(x);
          const key = JSON.stringify([x.name, parts]);
          if (known.has(key)) continue;
          known.add(key);
          const ct = { id: newThemeId(), name: x.name, parts };
          if (o.save) o.save(ct);
          customs.push(ct);
          added.push(ct);
        }
        if (!added.length) return toast(_t('Temele din arhivă sunt deja în „Temele mele”.'), 'info', 5000);
        t = clone(added[0]);
        nameIn.value = t.name;
        from.value = '';
        changed();
        const names = added.slice(0, 5).map((c) => `„${c.name}”`).join(', ') + (added.length > 5 ? '…' : '');
        toast(_t('Am adăugat {0} teme în „Temele mele”: {1}. Prima e deschisă aici.', added.length, names), 'ok', 7000);
      },
    },
    {
      label: _t('Exportă…'),
      left: true,
      role: 'tw-export',
      action: async () => {
        const name = (t.name || _t('Tema mea')).trim();
        const r = await saveThemeFile(themeFileText({ name, parts: t.parts }), name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'tema');
        if (r && r !== 'download') toast(_t('Tema e salvată în fișier: {0}', r), 'info', 4000);
      },
    },
    {
      label: _t('Ca la început'),
      left: true,
      role: 'tw-reset',
      action: () => {
        t = clone(start);
        nameIn.value = t.name;
        from.value = o.theme ? `custom:${t.id}` : o.from || '';
        changed();
      },
    },
  ];
  if (editing) {
    buttons.push({
      label: _t('Șterge'),
      left: true,
      danger: true,
      role: 'tw-delete',
      action: async (_el, close) => {
        if (!(await confirmBox(_t('Ștergi tema?'), _t('Tema „{0}” dispare din „Temele mele”. (Dacă ai exportat-o, o poți importa înapoi.)', t.name), _t('Șterge'), _t('Renunță'), true))) return;
        if (o.remove) o.remove(t.id);
        close('deleted');
      },
    });
  }
  buttons.push({ label: _t('Renunță'), value: null }, { label: _t('Salvează în „Temele mele”'), primary: true, role: 'tw-save', value: 'save' });

  const res = await modal({
    title: editing ? _t('Atelierul de teme — „{0}”', t.name) : _t('Atelierul de teme'),
    body: h('div', { class: 'tw-body', 'data-role': 'tw-body' }, head, simpleBox, h('div', { class: 'tw-cols' }, left, right)),
    className: 'tw-modal',
    wide: true,
    buttons,
  });
  if (res === 'save') {
    const out = clone(t);
    out.id = out.id || newThemeId();
    out.name = (out.name || '').trim().slice(0, 40) || _t('Tema mea');
    if (o.save) o.save(out);
    return out;
  }
  if (o.clock && clock0) o.clock.set(clock0); // „Renunță”: ceasul de dinainte
  if (o.preview) o.preview(null);
  return res === 'deleted' ? 'deleted' : null;
}

/**
 * Previzualizarea: o bucată din program cu butoane adevărate (normal, sub mouse, apăsat, principal, înregistrare),
 * fișiere, undă cu selecție, grilă, marker și linia de redare, ceasul și nivelul.
 */
function previewEl(P, waveStyle) {
  const r = P.radius >= 20 ? 999 : P.radius;
  const r2 = Math.min(22, P.radius + 6);
  const bw = P.border;
  const glow = P.glow !== false;
  const st = (o) => Object.entries(o).map(([k, v]) => `${k}:${v}`).join(';');
  const btn = (txt, kind = '') => {
    const bg = { on: P.btnOn, hov: P.btnHover, pri: P.accent }[kind] || P.btn;
    const fg = kind === 'pri' ? P.accentText : kind === 'on' ? (contrastRatio('#000000', toHex(P.btnOn) || '#000000') > 7 ? '#000000' : '#ffffff') : kind === 'rec' ? P.rec : P.btnText;
    return h('span', { class: 'tp-b', style: st({ background: bg, color: fg, border: `${bw}px solid ${kind === 'on' ? P.btnOn : kind === 'pri' ? P.accent : P.btnLine}`, 'border-radius': `${r}px`, 'box-shadow': glow && (kind === 'pri' || kind === 'on') ? `0 3px 12px ${P.accent}66` : 'none' }) }, txt);
  };
  const field = (txt, muted) => h('div', { class: 'tp-f', style: st({ background: P.field, border: `${bw}px solid ${P.line}`, 'border-radius': `${Math.max(2, Math.min(r, 10))}px`, color: muted ? P.muted : P.text }) }, txt);
  // unda: pe pânză, cu felul ales, ca în program (grila, selecția, un marker, linia de redare)
  const cv = h('canvas', { class: 'tp-cv', 'data-role': 'tw-preview-wave', 'data-style': waveStyle });
  const svg = h('div', { class: 'tp-wave', style: st({ 'border-radius': `${Math.min(r, 10)}px`, border: `${bw}px solid ${P.line}` }) }, cv);
  requestAnimationFrame(() => {
    if (!cv.isConnected) return;
    const w = Math.max(120, Math.round(cv.clientWidth || 300));
    const hh = 96;
    const ctx = fitCanvas(cv, w, hh);
    drawWaveSample(ctx, { w, h: hh, style: waveStyle, color: toHex(P.wave) || '#b7a0ff', sel: toHex(P.waveSel) || '#ffffff', selBg: toHex(P.sel) || '#333333', bg: toHex(P.waveBg) || '#000000' });
    ctx.fillStyle = toHex(P.grid) || '#222222';
    for (const y of [0.25, 0.75]) ctx.fillRect(0, Math.round(hh * y), w, 1);
    const mk = Math.round(w * 0.77);
    ctx.fillStyle = toHex(P.marker) || '#ff66cc';
    ctx.fillRect(mk, 0, 1.5, hh);
    const ph = Math.round(w * 0.53);
    ctx.fillStyle = toHex(P.playhead) || '#ffd84a';
    if (glow) {
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 6;
    }
    ctx.fillRect(ph, 0, 2.5, hh);
  });
  const panel = (kids, cls) => h('div', { class: cls, style: st({ background: P.panel, border: `${bw}px solid ${P.line}`, 'border-radius': `${r2}px` }) }, ...kids);
  return h(
    'div',
    { class: 'tp', style: st({ background: P.bg, color: P.text, 'font-family': P.font, 'font-size': `${(12.5 * P.size) / 100}px` }) },
    h('div', { class: 'tp-head', style: st({ background: P.head, color: P.headText, 'border-bottom': `${bw}px solid ${P.line}` }) }, h('b', {}, 'Studio Master'), h('span', { style: 'opacity:.7' }, 'Multitrack'), h('span', { style: `border-bottom:2px solid ${P.accent}` }, 'Editor')),
    h(
      'div',
      { class: 'tp-main' },
      panel([h('div', { style: `color:${P.muted};font-size:.85em` }, _t('Fișiere')), field(_t('Predica.wav')), field(_t('Interviu.wav'), true)], 'tp-side'),
      h(
        'div',
        { class: 'tp-right' },
        panel([btn(_t('Deschide')), btn(_t('Sub mouse'), 'hov'), btn(_t('Apăsat'), 'on'), btn(_t('Efecte'), 'pri')], 'tp-tools'),
        svg,
        panel([btn('■'), btn('▶'), btn('●', 'rec'), h('span', { class: 'tp-clock', style: st({ background: P.clockBg, color: P.clock, 'border-radius': `${Math.min(r, 8)}px`, 'text-shadow': glow ? `0 0 8px ${P.clock}` : 'none' }) }, '02:47.381')], 'tp-tools'),
        h('div', { class: 'tp-meter' }, ...[[P.meterLo, 6], [P.meterMid, 2], [P.meterHi, 1], [P.field, 3]].map(([c, f]) => h('span', { style: `background:${c};flex:${f}` }))),
      ),
    ),
  );
}
