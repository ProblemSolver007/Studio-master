// Fereastra unui efect: glisoare, presetări, „Ascultă” (previzualizare) și „Aplică”.
// Se construiește automat din descrierea efectului (src/audio/fx/index.js).

import { h, modal, icon, toast, fitCanvas } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { defaultParams } from '../audio/fx/index.js';
import { curveEval } from '../audio/fx/drawn.js';
import { formatTime } from '../audio/util.js';
import { _t, dec } from '../i18n.js';

const fmtNum = (v, step) => {
  const dec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return Number(v).toFixed(dec);
};

function valueText(def, v) {
  if (def.fmt) return def.fmt(v);
  return `${fmtNum(v, def.step || 1)}${def.unit || ''}`.replace(/^-/, '−');
}

export function slider(def, value, onChange) {
  const toPos = (v) => (def.log ? (Math.log(v / def.min) / Math.log(def.max / def.min)) * 1000 : v);
  const fromPos = (p) => {
    if (!def.log) return Number(p);
    const v = def.min * Math.pow(def.max / def.min, p / 1000);
    const st = def.step || 1;
    return Math.round(v / st) * st;
  };
  const range = h('input', {
    type: 'range',
    class: 'range fx-range',
    min: def.log ? 0 : def.min,
    max: def.log ? 1000 : def.max,
    step: def.log ? 1 : def.step || 1,
    value: toPos(value),
    'data-param': def.id,
    'aria-label': def.label,
  });
  const out = h('span', { class: 'fx-val' }, valueText(def, value));
  let cur = value;
  const set = (v, fromRange) => {
    cur = Math.min(def.max, Math.max(def.min, v));
    if (!fromRange) range.value = toPos(cur);
    out.textContent = valueText(def, cur);
    onChange(cur);
  };
  range.addEventListener('input', () => set(fromPos(range.value), true));
  range.addEventListener('dblclick', () => set(def.def, false));
  const row = h('label', { class: 'fx-row' }, h('span', { class: 'fx-label' }, def.label), range, out);
  return { row, set: (v) => set(v, false), get: () => cur };
}

/**
 * Editorul de curbe (Pitch Bender, filtrul FFT): puncte pe un grafic, unite cu linii.
 * Click = punct nou (și îl poți trage imediat), trage = mută, dublu-click = șterge
 * (la capete, dublu-click = înapoi la 0). Capetele rămân la marginile graficului.
 */
/**
 * Editorul de curbe. `extra` (opțional): `wave(coloane)` = unda bucății (min/max pe coloană), pusă în spate
 * când `def.background === 'wave'`; `duration` (secunde) pentru axa de timp (`def.timeAxis`); `smooth()` spune
 * dacă se desenează curba lină (parametrul `def.smoothParam` al efectului).
 */
export function curveEditor(def, value, onChange, extra = {}) {
  const W = 640;
  const H = 230;
  const flatY = def.flat ?? 0;
  const smoothOn = () => !!(extra.smooth && extra.smooth());
  const dur = def.timeAxis && extra.duration > 0 ? extra.duration : 0;
  const tLabel = (sec) => (dur < 60 ? `${sec.toFixed(dur < 10 ? 2 : 1).replace('.', dec())} s` : formatTime(sec, false));
  const xLabel = dur ? (x) => tLabel(x * dur) : def.xLabel;
  const wave = def.background === 'wave' && extra.wave ? extra.wave(W) : null;
  const PAD = 12;
  const lx = def.xLog ? (x) => Math.log(x / def.xMin) / Math.log(def.xMax / def.xMin) : (x) => (x - def.xMin) / (def.xMax - def.xMin);
  const ux = def.xLog ? (u) => def.xMin * Math.pow(def.xMax / def.xMin, u) : (u) => def.xMin + u * (def.xMax - def.xMin);
  const X = (x) => lx(x) * W;
  const Y = (y) => PAD + ((def.yMax - y) / (def.yMax - def.yMin)) * (H - 2 * PAD);
  const fromY = (py) => def.yMax - ((py - PAD) / (H - 2 * PAD)) * (def.yMax - def.yMin);
  const snap = (y) => Math.min(def.yMax, Math.max(def.yMin, Math.round(y / (def.yStep || 0.1)) * (def.yStep || 0.1)));
  const norm = (pts) => {
    const p = (pts || []).map((q) => ({ x: Math.min(def.xMax, Math.max(def.xMin, +q.x)), y: snap(+q.y) })).sort((a, b) => a.x - b.x);
    if (!p.length || p[0].x > def.xMin) p.unshift({ x: def.xMin, y: p.length ? p[0].y : flatY });
    if (p[p.length - 1].x < def.xMax) p.push({ x: def.xMax, y: p[p.length - 1].y });
    p[0].x = def.xMin;
    p[p.length - 1].x = def.xMax;
    return p;
  };
  let pts = norm(value);
  let drag = -1;
  let hover = null;
  const canvas = h('canvas', { class: 'curve-canvas', 'data-param': def.id, 'aria-label': def.label });
  // valoarea de sub mouse pe un rând fix (ca fereastra să nu se miște în timp ce tragi), explicația dedesubt
  const readout = h('div', { class: 'curve-readout small', 'data-role': 'curve-readout' }, ' ');
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  // valoarea curbei la x (lină sau pe segmente drepte, cum o va aplica efectul)
  const valueAt = (x) => {
    if (smoothOn()) return curveEval(pts, true)(x);
    let y = pts[0].y;
    for (let k = 1; k < pts.length; k++) {
      if (x <= pts[k].x) {
        const a = pts[k - 1];
        const b = pts[k];
        const t = (lx(x) - lx(a.x)) / (lx(b.x) - lx(a.x) || 1);
        y = a.y + (b.y - a.y) * t;
        break;
      }
    }
    return y;
  };
  // unda din spate = doar cum va ieși (înmulțită cu curba, în procente). Fără „fantoma” undei de dinainte
  // (cerut pe 3 nov 2026: încurca, părea că sunetul tăiat a rămas acolo)
  const paintWave = (ctx) => {
    const mid = H / 2;
    const amp = H / 2 - PAD;
    const at = curveEval(pts, smoothOn());
    ctx.fillStyle = css('--wave');
    ctx.globalAlpha = 0.55;
    for (let x = 0; x < W; x++) {
      const g = at(ux((x + 0.5) / W)) / (flatY || 100);
      const mn = Math.max(-1.15, wave[2 * x] * g);
      const mx = Math.min(1.15, wave[2 * x + 1] * g);
      const y0 = mid - mx * amp;
      ctx.fillRect(x, y0, 1, Math.max(1, mid - mn * amp - y0));
    }
    ctx.globalAlpha = 1;
  };
  const paint = () => {
    const ctx = fitCanvas(canvas, W, H);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, W, H);
    if (wave) paintWave(ctx);
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    // etichetele axelor, cu un mic fundal (să se citească și peste undă)
    const label = (text, x, y) => {
      if (wave) {
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = css('--wave-bg');
        ctx.fillRect(x - 2, y - 1, ctx.measureText(text).width + 4, 12);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = css('--text-muted');
      ctx.fillText(text, x, y);
    };
    for (const gx of def.xGrid || []) {
      const x = Math.round(X(gx)) + 0.5;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(x, 0, 1, H);
      label(xLabel ? xLabel(gx) : String(gx), x + 3, H - 13);
    }
    for (const gy of def.yGrid || []) {
      const y = Math.round(Y(gy)) + 0.5;
      ctx.fillStyle = gy === flatY ? css('--line-strong') : css('--grid');
      ctx.fillRect(0, y, W, 1);
      label(def.yLabel ? def.yLabel(gy) : String(gy), 4, y + 2);
    }
    // linia „neschimbat” (ieșire = intrare), la Procesarea dinamică (1.23)
    if (def.diagonal) {
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = css('--line-strong');
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(X(def.xMin), Y(def.xMin));
      ctx.lineTo(X(def.xMax), Y(def.xMax));
      ctx.stroke();
      ctx.restore();
    }
    const acc = css('--accent');
    const zero = Y(Math.min(def.yMax, Math.max(def.yMin, def.fillTo ?? 0)));
    ctx.beginPath();
    if (smoothOn()) {
      const at = curveEval(pts, true);
      for (let px = 0; px <= W; px += 2) {
        const y = Y(at(ux(px / W)));
        if (px) ctx.lineTo(px, y);
        else ctx.moveTo(px, y);
      }
    } else pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Y(p.y)) : ctx.moveTo(X(p.x), Y(p.y))));
    ctx.strokeStyle = acc;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.lineTo(W, zero);
    ctx.lineTo(0, zero);
    ctx.closePath();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = acc;
    ctx.fill();
    ctx.globalAlpha = 1;
    pts.forEach((p, i) => {
      const x = X(p.x);
      const y = Y(p.y);
      ctx.fillStyle = i === drag ? '#ffffff' : acc;
      ctx.fillRect(x - 5, y - 5, 10, 10);
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 5.5, y - 5.5, 11, 11);
    });
    if (hover) {
      ctx.fillStyle = css('--playhead');
      ctx.fillRect(Math.round(hover.px), 0, 1, H);
    }
  };
  const local = (e) => {
    // în interiorul chenarului (desenul nu include marginea de 1 px)
    const r = canvas.getBoundingClientRect();
    return { px: ((e.clientX - r.left - canvas.clientLeft) / canvas.clientWidth) * W, py: ((e.clientY - r.top - canvas.clientTop) / canvas.clientHeight) * H };
  };
  const hit = (px, py) => pts.findIndex((p) => Math.abs(X(p.x) - px) <= 9 && Math.abs(Y(p.y) - py) <= 9);
  const show = (x, y) => {
    readout.textContent = `${xLabel ? xLabel(x) : x.toFixed(2)}: ${def.yLabel ? def.yLabel(y) : y.toFixed(1)}`;
  };
  const changed = () => onChange(pts.map((p) => ({ ...p })));
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const { px, py } = local(e);
    let i = hit(px, py);
    if (i < 0) {
      // punct nou, între vecinii lui
      const x = ux(Math.min(1, Math.max(0, px / W)));
      if (x <= def.xMin || x >= def.xMax) return;
      const p = { x, y: snap(fromY(py)) };
      i = pts.findIndex((q) => q.x > x);
      pts.splice(i, 0, p);
    }
    drag = i;
    canvas.setPointerCapture(e.pointerId);
    paint();
    show(pts[i].x, pts[i].y);
  });
  canvas.addEventListener('pointermove', (e) => {
    const { px, py } = local(e);
    if (drag >= 0) {
      const p = pts[drag];
      if (drag > 0 && drag < pts.length - 1) {
        const lo = pts[drag - 1].x;
        const hi = pts[drag + 1].x;
        const x = ux(Math.min(1, Math.max(0, px / W)));
        p.x = Math.min(hi - (hi - lo) * 1e-4, Math.max(lo + (hi - lo) * 1e-4, x));
      }
      p.y = snap(fromY(py));
      hover = null;
      paint();
      show(p.x, p.y);
      return;
    }
    const u = Math.min(1, Math.max(0, px / W));
    hover = { px };
    const x = ux(u);
    paint();
    show(x, valueAt(x));
  });
  canvas.addEventListener('pointerleave', () => {
    hover = null;
    paint();
    readout.textContent = ' ';
  });
  canvas.addEventListener('pointerup', () => {
    if (drag < 0) return;
    drag = -1;
    paint();
    changed();
  });
  canvas.addEventListener('dblclick', (e) => {
    const { px, py } = local(e);
    const i = hit(px, py);
    if (i < 0) return;
    if (i === 0 || i === pts.length - 1) pts[i].y = flatY;
    else pts.splice(i, 1);
    paint();
    changed();
  });
  // „înapoi la neschimbat”: linia orizontală, sau diagonala (ieșire = intrare) la Procesarea dinamică (1.23)
  const flatBtn = h('button', { class: 'btn small', 'data-role': 'curve-flat', type: 'button' }, def.diagonal ? _t('Linie dreaptă (neschimbat)') : _t("Linie dreaptă ({0})", def.yLabel ? def.yLabel(flatY) : flatY));
  flatBtn.addEventListener('click', () => {
    pts = norm(def.diagonal ? [{ x: def.xMin, y: def.xMin }, { x: def.xMax, y: def.xMax }] : [{ x: def.xMin, y: flatY }, { x: def.xMax, y: flatY }]);
    paint();
    changed();
  });
  setTimeout(paint, 0);
  const onTheme = () => (canvas.isConnected ? paint() : window.removeEventListener('themechange', onTheme));
  window.addEventListener('themechange', onTheme);
  return {
    row: h('div', { class: 'fx-curve' }, h('div', { class: 'fx-curve-head' }, h('span', { class: 'fx-label' }, def.label), readout, flatBtn), canvas, h('div', { class: 'muted small' }, def.hint || '')),
    set: (v) => {
      pts = norm(v);
      paint();
      changed();
    },
    get: () => pts.map((p) => ({ ...p })),
    repaint: paint,
  };
}

function eqBands(def, values, onChange) {
  const vals = values.slice();
  const cols = def.bands.map((f, i) => {
    const out = h('span', { class: 'eq-val' }, `${vals[i] > 0 ? '+' : ''}${vals[i]}`);
    const r = h('input', { type: 'range', class: 'eq-range', min: def.min, max: def.max, step: 0.5, value: vals[i], orient: 'vertical', 'data-band': String(i), 'aria-label': `${f} Hz` });
    const upd = () => {
      vals[i] = Number(r.value);
      out.textContent = `${vals[i] > 0 ? '+' : ''}${vals[i]}`;
      onChange(vals.slice());
    };
    r.addEventListener('input', upd);
    r.addEventListener('dblclick', () => {
      r.value = 0;
      upd();
    });
    const label = def.labels ? def.labels[i] : f >= 1000 ? `${f / 1000}k` : String(f);
    return { el: h('div', { class: 'eq-col' }, out, r, h('span', { class: 'eq-f' }, label)), r, upd };
  });
  const grid = h(
    'div',
    { class: 'eq-grid' },
    h('div', { class: 'eq-scale' }, h('span', {}, `+${def.max}`), h('span', {}, '0 dB'), h('span', {}, `${def.min}`.replace('-', '−'))),
    ...cols.map((c) => c.el),
  );
  return {
    row: h('div', { class: 'fx-eq' }, grid, h('p', { class: 'muted small' }, _t('Trage în sus = mai mult, în jos = mai puțin. Dublu-click pe o bandă = 0.'))),
    set: (arr) => {
      arr.forEach((v, i) => {
        cols[i].r.value = v;
        cols[i].upd();
      });
    },
    get: () => vals.slice(),
  };
}

/**
 * o = {what, preview(params, onEnded) -> Promise, stopPreview(), profile: {info(), capture(), canCapture}}
 * Întoarce parametrii aleși sau null.
 */
export async function effectDialog(fx, o) {
  if (fx.prepare) await fx.prepare(); // pluginurile LV2 (1.36): presetările lor se citesc acum
  // o.initial (1.20): setările unui efect deja pus pe o pistă; altfel cele folosite ultima dată
  const saved = o.initial || (getSettings().fx || {})[fx.id] || {};
  const params = { ...defaultParams(fx), ...saved };
  const controls = {};
  const rows = [];
  let previewing = false;
  let previewBtn = null;

  const stopPreview = () => {
    if (previewing) o.stopPreview();
    previewing = false;
    if (previewBtn) previewBtn.replaceChildren(icon('play', 16), h('span', { class: 'btn-label' }, _t('Ascultă')));
  };
  const repaints = [];
  const changed = () => {
    repaints.forEach((f) => f()); // de ex. curba devine lină când bifezi „Curbe line”
    if (previewing) startPreview(); // ascultarea se actualizează cu noile valori
  };
  const startPreview = async () => {
    previewing = true;
    previewBtn.replaceChildren(icon('stop', 16), h('span', { class: 'btn-label' }, _t('Oprește')));
    try {
      await o.preview({ ...params }, () => {
        previewing = false;
        if (previewBtn) previewBtn.replaceChildren(icon('play', 16), h('span', { class: 'btn-label' }, _t('Ascultă')));
      });
    } catch (e) {
      stopPreview();
      if (profileStatus && e && /profil/i.test(e.message)) profileStatus.classList.add('warn');
    }
  };

  let profileStatus = null;
  // rezumatul calculat pe bucata aleasă (de ex. câte pauze se scurtează), actualizat la fiecare schimbare
  let summaryEl = null;
  if (fx.summary && o.summary) {
    summaryEl = h('div', { class: 'fx-summary', 'data-role': 'fx-summary', 'aria-live': 'polite' }, 'Analizez…');
    let timer = 0;
    let seq = 0;
    const update = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const text = await o.summary({ ...params });
          if (my === seq) summaryEl.textContent = text;
        } catch (e) {
          if (my === seq) summaryEl.textContent = _t("Nu am putut analiza: {0}", (e && e.message) || e);
        }
      }, 120);
    };
    repaints.push(update);
    update();
  }
  for (const def of fx.params) {
    if (def.type === 'heading') {
      rows.push(h('h4', { class: 'fx-heading' }, def.label));
    } else if (def.type === 'note') {
      rows.push(h('p', { class: 'muted fx-note' }, def.label));
    } else if (def.type === 'slider') {
      const c = slider(def, params[def.id], (v) => ((params[def.id] = v), changed()));
      controls[def.id] = c;
      rows.push(c.row);
      // un glisor care nu contează acum (de ex. pragul, când e automat) se estompează
      if (def.offWhen) {
        const sync = () => {
          const off = !!def.offWhen(params);
          c.row.classList.toggle('is-off', off);
          c.row.querySelector('input').disabled = off;
        };
        repaints.push(sync);
        sync();
      }
    } else if (def.type === 'select') {
      const sel = h('select', { class: 'input', 'data-param': def.id }, ...def.options.map(([v, label]) => h('option', { value: String(v), selected: String(params[def.id]) === String(v) }, label)));
      sel.addEventListener('change', () => {
        const opt = def.options.find(([v]) => String(v) === sel.value);
        params[def.id] = opt ? opt[0] : sel.value;
        changed();
      });
      controls[def.id] = { set: (v) => (sel.value = String(v)) };
      rows.push(h('label', { class: 'fx-row' }, h('span', { class: 'fx-label' }, def.label), sel));
    } else if (def.type === 'text') {
      // un text scris de mână (1.25: notele de la „Muzică”), cu o explicație dedesubt
      const ta = h('textarea', { class: 'input fx-text', rows: String(def.rows || 3), spellcheck: 'false', 'data-param': def.id }, String(params[def.id] ?? ''));
      ta.addEventListener('input', () => ((params[def.id] = ta.value), changed()));
      ta.addEventListener('keydown', (e) => e.stopPropagation()); // Enter / Space scriu în text, nu închid fereastra
      controls[def.id] = { set: (v) => (ta.value = String(v ?? '')) };
      rows.push(h('label', { class: 'fx-row fx-row-text' }, h('span', { class: 'fx-label' }, def.label), ta));
      if (def.hint) rows.push(h('p', { class: 'muted small fx-note' }, def.hint));
    } else if (def.type === 'check') {
      const cb = h('input', { type: 'checkbox', checked: !!params[def.id], 'data-param': def.id });
      cb.addEventListener('change', () => ((params[def.id] = cb.checked), changed()));
      controls[def.id] = { set: (v) => (cb.checked = !!v) };
      rows.push(h('label', { class: 'check' }, cb, h('span', {}, def.label)));
    } else if (def.type === 'curve') {
      const c = curveEditor(def, params[def.id], (v) => ((params[def.id] = v), changed()), {
        wave: o.wave,
        duration: o.duration,
        smooth: def.smoothParam ? () => params[def.smoothParam] : null,
      });
      controls[def.id] = c;
      repaints.push(c.repaint);
      rows.push(c.row);
    } else if (def.type === 'eq') {
      const c = eqBands(def, params[def.id], (v) => ((params[def.id] = v), changed()));
      controls[def.id] = c;
      rows.push(c.row);
    } else if (def.type === 'profile') {
      profileStatus = h('div', { class: 'profile-status' }, o.profile.info());
      const capBtn = h('button', { class: 'btn accent', 'data-role': 'capture-profile', disabled: !o.profile.canCapture || null }, icon('wave', 16), _t('Ia profilul zgomotului din selecție'));
      capBtn.addEventListener('click', async () => {
        capBtn.disabled = true;
        profileStatus.textContent = _t('Analizez zgomotul…');
        try {
          await o.profile.capture();
        } finally {
          profileStatus.textContent = o.profile.info();
          profileStatus.classList.remove('warn');
          capBtn.disabled = !o.profile.canCapture;
        }
      });
      rows.push(h('div', { class: 'fx-profile' }, h('span', { class: 'fx-label' }, def.label), profileStatus, capBtn));
    }
  }

  let presetRow = null;
  if (fx.presets) {
    const sel = h('select', { class: 'input', 'data-role': 'preset' }, h('option', { value: '' }, _t('— alege —')), ...fx.presets.map(([name], i) => h('option', { value: String(i) }, name)));
    sel.addEventListener('change', () => {
      const pr = fx.presets[Number(sel.value)];
      if (!pr) return;
      for (const [k, v] of Object.entries(pr[1])) {
        params[k] = Array.isArray(v) ? v.slice() : v;
        if (controls[k]) controls[k].set(v);
      }
      changed();
    });
    presetRow = h('label', { class: 'fx-row fx-preset' }, h('span', { class: 'fx-label' }, _t('Presetări')), sel);
  }

  // ★ Favorit: setările de acum, cu un nume, aplicate apoi dintr-un click (Efecte → Favorite)
  const favName = h('input', { class: 'input', 'data-role': 'fav-name', placeholder: _t('Numele favoritului'), maxlength: '60' });
  const favSave = h('button', { class: 'btn accent small', 'data-role': 'fav-save' }, _t('Salvează favoritul'));
  const favRow = h('div', { class: 'fav-row', hidden: true }, h('span', { class: 'fx-label' }, _t('★ Favorit')), favName, favSave);
  favSave.addEventListener('click', () => {
    const name = favName.value.trim() || fx.name.replace('…', '');
    const p = { ...params };
    delete p.profile;
    const list = (getSettings().favorites || []).filter((f) => f.name !== name);
    list.push({ id: `fav${Date.now().toString(36)}`, name, fx: fx.id, params: p });
    setSettings({ favorites: list });
    favRow.hidden = true;
    toast(_t("Favorit salvat: „{0}”. Îl găsești în Efecte → Favorite.", name), 'ok', 4000);
  });
  favName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      favSave.click();
    }
  });

  const body = h(
    'div',
    { class: 'form fx-form', 'data-fx': fx.id },
    h('p', { class: 'muted' }, fx.desc),
    presetRow,
    ...rows,
    summaryEl,
    favRow,
    h('p', { class: 'fx-what' }, _t("Se aplică {0}.", o.what)),
  );

  const res = await modal({
    title: fx.name.replace('…', ''),
    body,
    wide: !!fx.wide,
    className: 'fx-modal',
    onClose: () => stopPreview(),
    buttons: [
      o.configOnly ? null : {
        label: _t('Ascultă'),
        icon: 'play',
        left: true,
        role: 'preview',
        action: (el) => {
          previewBtn = el;
          if (previewing) stopPreview();
          else startPreview();
        },
      },
      o.configOnly ? null : {
        label: _t('Favorit'),
        icon: 'star',
        left: true,
        role: 'fav',
        action: () => {
          favRow.hidden = !favRow.hidden;
          if (!favRow.hidden) {
            favName.value = favName.value || fx.name.replace('…', '');
            favName.focus();
            favName.select();
          }
        },
      },
      { label: _t('Renunță'), value: null },
      { label: o.applyLabel || _t('Aplică'), value: () => ({ ...params }), primary: true },
    ].filter(Boolean),
    onKey: (e, close) => {
      if (e.key === 'Enter' && e.target.tagName !== 'SELECT' && e.target.tagName !== 'BUTTON' && e.target !== favName) close({ ...params });
    },
  });
  if (res) {
    const toSave = { ...res };
    delete toSave.profile;
    setSettings({ fx: { ...(getSettings().fx || {}), [fx.id]: toSave } });
  }
  return res;
}
