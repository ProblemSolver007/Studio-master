// Atelierul de teme (1.46, varianta C aleasă de proprietar): pornești de la o temă, îi schimbi culorile, colțurile
// și literele, iar la fiecare rând poți lua partea aceea de la altă temă („Ia de la…”). Totul se vede pe loc pe tot
// programul; „Salvează” o pune în grupa „Temele mele”. O temă se poate exporta într-un fișier `.smtheme` și importa.
import { h, modal, toast, confirmBox } from './dom.js';
import { _t, dec } from '../i18n.js';
import {
  MODERN_THEMES,
  CLASSIC_VARIANTS,
  STYLE_THEMES,
  STYLE_GROUPS,
  THEME_FONTS,
  THEME_SHAPES,
  THEME_COLORS,
  themeParts,
  themeThumb,
  contrastRatio,
  toHex,
  fontKey,
  newThemeId,
  sanitizeCustomTheme,
  themeFileText,
} from './theme.js';
import { saveThemeFile, openThemeFile } from '../platform.js';

const colorNames = () => ({
  bg: _t('Fundal'),
  panel: _t('Panouri'),
  text: _t('Text'),
  accent: _t('Butoane (accent)'),
  wave: _t('Unda'),
  playhead: _t('Linia de redare'),
  head: _t('Bara de sus'),
});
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

function themeSelect(groups, { placeholder, value, role, label }) {
  const sel = h('select', { class: 'input tw-sel', 'data-role': role, 'aria-label': label || placeholder || '' });
  if (placeholder) sel.append(h('option', { value: '' }, placeholder));
  for (const g of groups) sel.append(h('optgroup', { label: g.label }, ...g.items.map(([v, n]) => h('option', { value: v }, n))));
  if (value) sel.value = value;
  return sel;
}

const clone = (t) => ({ id: t.id || null, name: t.name, parts: { ...t.parts } });

/**
 * Deschide Atelierul.
 * o = {
 *   theme: o temă din „Temele mele” de modificat (sau nimic, pentru una nouă);
 *   from: tema de la care pornești una nouă ('modern:dark', 'style:sxp', …);
 *   customs: temele tale (pentru „Ia de la…”);
 *   preview(t | null): arată tema pe tot programul (null = înapoi la ce era);
 *   save(t): o păstrează în „Temele mele”; remove(id): o șterge.
 * }
 * Întoarce tema salvată, 'deleted', sau null.
 */
export async function themeWorkshop(o) {
  const customs = o.customs || [];
  const names = colorNames();
  const choices = themeChoices(customs);
  let t;
  if (o.theme) t = clone(o.theme);
  else {
    const n = customs.length + 1;
    t = { id: null, name: _t('Tema mea {0}', n), parts: themeParts(o.from || 'modern:dark', customs) || themeParts('modern:dark') };
  }
  const editing = !!t.id;

  // ---- rândurile
  const from = themeSelect(choices, { value: o.theme ? `custom:${t.id}` : o.from, role: 'tw-from', label: _t('Pornește de la') });
  const rows = {};
  const colorRow = (k) => {
    const pick = h('input', { type: 'color', class: 'tw-color', 'data-role': `tw-${k}`, 'aria-label': names[k] });
    const hex = h('span', { class: 'tw-hex', 'data-role': `tw-hex-${k}` });
    const take = themeSelect(choices, { placeholder: _t('Ia de la…'), role: `tw-take-${k}`, label: _t('Ia „{0}” de la altă temă', names[k]) });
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
  const shapeBtns = {};
  const shapeSeg = h(
    'div',
    { class: 'tw-seg', role: 'group', 'aria-label': _t('Colțuri') },
    ...THEME_SHAPES.map((s) => {
      const b = h('button', { type: 'button', class: 'tw-seg-b', 'data-role': `tw-shape-${s}`, 'aria-pressed': 'false' }, shapeNames()[s]);
      b.addEventListener('click', () => {
        t.parts.shape = s;
        changed();
      });
      shapeBtns[s] = b;
      return b;
    }),
  );
  const takeShape = themeSelect(choices, { placeholder: _t('Ia de la…'), role: 'tw-take-shape', label: _t('Ia colțurile de la altă temă') });
  takeShape.addEventListener('change', () => {
    const p = takeShape.value && themeParts(takeShape.value, customs);
    takeShape.value = '';
    if (!p) return;
    t.parts.shape = p.shape;
    changed();
  });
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
  const takeFont = themeSelect(choices, { placeholder: _t('Ia de la…'), role: 'tw-take-font', label: _t('Ia literele de la altă temă') });
  takeFont.addEventListener('change', () => {
    const p = takeFont.value && themeParts(takeFont.value, customs);
    takeFont.value = '';
    if (!p) return;
    t.parts.font = p.font;
    changed();
  });
  const nameIn = h('input', { class: 'input', type: 'text', maxlength: '40', value: t.name, 'data-role': 'tw-name', 'aria-label': _t('Numele temei') });
  nameIn.addEventListener('input', () => {
    t.name = nameIn.value;
  });
  from.addEventListener('change', () => {
    const p = themeParts(from.value, customs);
    if (p) t.parts = p;
    changed();
  });

  // ---- previzualizarea și avertismentele
  const prev = h('div', { class: 'tw-prev', 'data-role': 'tw-preview', 'aria-hidden': 'true' });
  const warn = h('div', { class: 'tw-warn', 'data-role': 'tw-warn', hidden: true });

  function refresh() {
    for (const k of THEME_COLORS) {
      const v = t.parts[k];
      const hx = toHex(v) || '#000000';
      rows[k].pick.value = hx;
      rows[k].hex.textContent = /gradient/i.test(v || '') ? _t('degradeu') : hx;
      rows[k].hex.title = /gradient/i.test(v || '') ? _t('Un degradeu luat de la o temă; alege o culoare ca să-l înlocuiești') : '';
    }
    for (const [s, b] of Object.entries(shapeBtns)) {
      b.classList.toggle('on', t.parts.shape === s);
      b.setAttribute('aria-pressed', t.parts.shape === s ? 'true' : 'false');
    }
    fillFonts();
    prev.innerHTML = themeThumb('custom', t.id || 'nou', 'violet', t);
    const c = contrastRatio(t.parts.text, t.parts.panel);
    const msgs = [];
    if (c < 4.5) msgs.push(_t('Textul se citește greu pe panouri (contrast {0}:1; e bine de la 4,5:1 în sus). Alege un text mai deschis sau panouri mai închise (ori invers).', c.toFixed(1).replace('.', dec())));
    if (contrastRatio(t.parts.wave, t.parts.panel) < 1.6) msgs.push(_t('Unda se vede greu: are aproape aceeași culoare ca panourile.'));
    warn.hidden = !msgs.length;
    warn.replaceChildren(...msgs.map((m) => h('div', {}, m)));
  }
  function changed() {
    refresh();
    if (o.preview) o.preview(clone(t));
  }

  const left = h(
    'div',
    { class: 'tw-left' },
    h('div', { class: 'tw-row' }, h('span', { class: 'tw-k' }, _t('Pornește de la')), from),
    h('h4', { class: 'tw-h' }, _t('Culori')),
    ...THEME_COLORS.map(colorRow),
    h('h4', { class: 'tw-h' }, _t('Colțuri și litere')),
    h('div', { class: 'tw-row' }, h('span', { class: 'tw-k' }, _t('Colțuri')), shapeSeg, takeShape),
    h('div', { class: 'tw-row' }, h('span', { class: 'tw-k' }, _t('Litere')), font, takeFont),
    h('div', { class: 'tw-row' }, h('span', { class: 'tw-k' }, _t('Numele temei')), nameIn),
  );
  const right = h('div', { class: 'tw-right' }, prev, h('p', { class: 'muted small' }, _t('Schimbările se văd pe loc pe tot programul, în spatele ferestrei.')), warn);
  refresh();
  if (o.preview) o.preview(clone(t));

  const buttons = [
    {
      label: _t('Importă…'),
      left: true,
      role: 'tw-import',
      action: async () => {
        let f;
        try {
          f = await openThemeFile();
        } catch {
          return toast(_t('Fișierul nu e o temă Studio Master.'), 'error');
        }
        if (!f) return;
        let x = null;
        try {
          x = sanitizeCustomTheme(JSON.parse(f.text));
        } catch {
          x = null;
        }
        if (!x) return toast(_t('Fișierul nu e o temă Studio Master.'), 'error');
        t = { id: null, name: x.name, parts: x.parts }; // o temă importată se păstrează ca una nouă
        nameIn.value = t.name;
        from.value = '';
        changed();
        toast(_t('Tema „{0}” e încărcată. Apasă „Salvează” ca s-o păstrezi.', t.name), 'info', 4000);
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
    body: h('div', { class: 'tw-body', 'data-role': 'tw-body' }, left, right),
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
  if (o.preview) o.preview(null);
  return res === 'deleted' ? 'deleted' : null;
}
