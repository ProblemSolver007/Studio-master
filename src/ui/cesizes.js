// Zonele care se pot mări și micșora cu mouse-ul în tema „Studio clasic” (1.51, ca în Cool Edit Pro):
// înălțimea panoului de jos (cât rămâne pentru undă), lățimea butoanelor de zoom, a tabelului Selecție / Vedere
// și înălțimea indicatorului de nivel. Ceasul ia tot ce rămâne. Mărimile se țin minte în setări (ceSizes).
import { getSettings, setSettings } from '../settings.js';

const VARS = {
  bottom: ['--ce-bottom-h', 70, 420],
  zoom: ['--ce-zoom-w', 60, 600],
  sel: ['--ce-sel-w', 180, 700],
  meter: ['--ce-meter-h', 24, 160],
};

/** Pune mărimile salvate pe pagină (variabile CSS); fără ele rămân cele din styles.css. */
export function applyCeSizes() {
  const s = (getSettings().ceSizes || {});
  const root = document.documentElement;
  for (const [k, [v, min, max]] of Object.entries(VARS)) {
    const n = Number(s[k]);
    if (n > 0) root.style.setProperty(v, `${Math.max(min, Math.min(max, Math.round(n)))}px`);
    else root.style.removeProperty(v);
  }
}

/**
 * O margine de tras cu mouse-ul. `key` = bottom | zoom | sel | meter; `measure()` = mărimea de acum (px);
 * `sign` = +1 dacă trasul spre dreapta/jos mărește zona, −1 invers; `axis` = 'x' sau 'y'.
 * Dublu click: mărimea obișnuită.
 */
export function ceSplitter(el, key, { axis, sign = 1, measure, min: minFn }) {
  const [cssVar, MIN, MAX] = VARS[key];
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    const start = axis === 'x' ? e.clientX : e.clientY;
    const size0 = measure();
    const lo = Math.max(MIN, minFn ? minFn() : 0);
    let size = size0;
    const move = (ev) => {
      const d = ((axis === 'x' ? ev.clientX : ev.clientY) - start) * sign;
      size = Math.round(Math.max(lo, Math.min(MAX, size0 + d)));
      document.documentElement.style.setProperty(cssVar, `${size}px`);
      window.dispatchEvent(new Event('resize'));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (size !== size0) setSettings({ ceSizes: { ...(getSettings().ceSizes || {}), [key]: size } });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });
  el.addEventListener('dblclick', () => {
    const s = { ...(getSettings().ceSizes || {}) };
    delete s[key];
    setSettings({ ceSizes: s });
    applyCeSizes();
    window.dispatchEvent(new Event('resize'));
  });
}
