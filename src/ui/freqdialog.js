// Fereastra „Analiză de frecvență” (ca în Cool Edit / Audition): spectrul mediu al selecției
// sau al întregului fișier, pe o scară logaritmică, cu frecvența și nivelul de sub mouse.

import { h, modal, fitCanvas, css } from './dom.js';
import { averageSpectrum, peakFrequency } from '../audio/spectrum.js';
import { formatTime } from '../audio/util.js';
import { _t, dec } from '../i18n.js';

const SIZES = [1024, 2048, 4096, 8192, 16384];
const FMIN = 20;
const DB_MIN = -110;
const DB_MAX = 0;

const fmtHz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2).replace('.', dec())} kHz` : `${Math.round(f)} Hz`);
const fmtDb = (d) => `${d.toFixed(1).replace('.', dec()).replace('-', '−')} dB`;

/** buf: {sampleRate, channels}; a, b: cadrele analizate. */
export async function freqDialog(buf, a, b, whatLabel) {
  const sr = buf.sampleRate;
  const fmax = sr / 2;
  const W = 640;
  const H = 300;
  const canvas = h('canvas', { class: 'freq-canvas', 'data-role': 'freq-canvas', 'aria-label': _t('Spectrul de frecvență') });
  const sizeSel = h('select', { class: 'input mini', 'data-role': 'freq-size' }, ...SIZES.map((n) => h('option', { value: String(n), selected: n === 8192 || null }, `${n} (${(sr / n).toFixed(1).replace('.', dec())} Hz)`)));
  const chSel = h(
    'select',
    { class: 'input mini', 'data-role': 'freq-ch' },
    h('option', { value: 'mix' }, buf.channels.length > 1 ? _t('Stânga + dreapta (medie)') : 'Mono'),
    ...(buf.channels.length > 1 ? [h('option', { value: 'lr' }, _t('Stânga și dreapta separat'))] : []),
  );
  const peakOut = h('div', { class: 'freq-peak', 'data-role': 'freq-peak' }, 'Calculez…');
  const hover = h('div', { class: 'freq-hover muted' }, _t('Mișcă mouse-ul peste grafic ca să vezi frecvența și nivelul.'));
  let data = null; // [db] sau [dbL, dbR]
  const X = (f) => (Math.log(f / FMIN) / Math.log(fmax / FMIN)) * W;
  const F = (x) => FMIN * Math.pow(fmax / FMIN, x / W);
  const Y = (d) => ((DB_MAX - d) / (DB_MAX - DB_MIN)) * H;

  const paint = (mouseX = null) => {
    const ctx = fitCanvas(canvas, W, H);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, W, H);
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter((v) => v < fmax)) {
      const x = Math.round(X(f)) + 0.5;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(x, 0, 1, H);
      ctx.fillStyle = css('--text-muted');
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : String(f), x + 3, H - 13);
    }
    for (let d = -100; d <= 0; d += 20) {
      const y = Math.round(Y(d)) + 0.5;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(0, y, W, 1);
      ctx.fillStyle = css('--text-muted');
      ctx.fillText(`${d} dB`.replace('-', '−'), 4, y + 2);
    }
    if (!data) return;
    const colors = data.length > 1 ? [css('--wave'), css('--env')] : [css('--wave')];
    const n = (data[0].length - 1) * 2;
    const binHz = sr / n;
    data.forEach((db, ci) => {
      // pe fiecare pixel: cea mai mare valoare din benzile care îi corespund
      ctx.beginPath();
      let started = false;
      for (let x = 0; x <= W; x++) {
        const b0 = F(x) / binHz;
        const b1 = F(x + 1) / binHz;
        let v = -Infinity;
        if (b1 - b0 < 1) {
          // la frecvențe joase o bandă ține mai mulți pixeli: linie netedă între benzi, nu „scări”
          const k = Math.max(1, Math.min(db.length - 2, Math.floor(b0)));
          const u = Math.min(1, Math.max(0, b0 - k));
          v = db[k] + (db[k + 1] - db[k]) * u;
        } else {
          const k0 = Math.max(1, Math.floor(b0));
          const k1 = Math.max(k0, Math.min(db.length - 1, Math.floor(b1)));
          for (let k = k0; k <= k1; k++) if (db[k] > v) v = db[k];
        }
        const y = Y(Math.max(DB_MIN - 5, v));
        if (started) ctx.lineTo(x, y);
        else {
          ctx.moveTo(x, y);
          started = true;
        }
      }
      ctx.strokeStyle = colors[ci];
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (ci === 0 && data.length === 1) {
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.globalAlpha = 0.18;
        ctx.fillStyle = colors[0];
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    });
    if (mouseX != null) {
      ctx.fillStyle = css('--playhead');
      ctx.fillRect(Math.round(mouseX), 0, 1, H);
    }
  };

  let ctrl = null;
  const compute = async () => {
    if (ctrl) ctrl.abort();
    const my = (ctrl = new AbortController());
    peakOut.textContent = 'Calculez…';
    const n = Number(sizeSel.value);
    try {
      const res = await averageSpectrum(buf.channels, a, b, n, { signal: my.signal, perChannel: chSel.value === 'lr' });
      if (my.signal.aborted) return;
      data = chSel.value === 'lr' ? res : [res];
      const pk = peakFrequency(chSel.value === 'lr' ? res[0] : res, sr);
      peakOut.textContent = _t("Cea mai puternică frecvență: {0}, la {1}", fmtHz(pk.hz), fmtDb(pk.db));
      paint();
    } catch (e) {
      if (!(e && e.name === 'AbortError')) peakOut.textContent = _t("Analiza a eșuat: {0}", (e && e.message) || e);
    }
  };
  sizeSel.addEventListener('change', compute);
  chSel.addEventListener('change', compute);
  canvas.addEventListener('mousemove', (e) => {
    if (!data) return;
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const f = F(x);
    const n = (data[0].length - 1) * 2;
    const k = Math.min(data[0].length - 1, Math.max(1, Math.round(f / (sr / n))));
    hover.textContent = `${fmtHz(f)}: ${data.map((d) => fmtDb(d[k])).join(' / ')}`;
    paint(x);
  });

  const body = h(
    'div',
    { class: 'form freq-form' },
    h('p', { class: 'muted' }, _t("Spectrul mediu al {0}. Frecvențele joase sunt în stânga, cele înalte în dreapta; cu cât linia e mai sus, cu atât frecvența se aude mai tare. Un vârf îngust și fix la 50 Hz (și la 100, 150…) e bâzâit de rețea.", whatLabel)),
    h('div', { class: 'freq-opts' }, h('label', { class: 'field' }, h('span', {}, _t('Mărimea FFT (rezoluție)')), sizeSel), h('label', { class: 'field' }, h('span', {}, _t('Canale')), chSel)),
    canvas,
    peakOut,
    hover,
  );
  setTimeout(() => {
    paint();
    compute();
  }, 0);
  await modal({ title: _t('Analiză de frecvență'), body, wide: true, buttons: [{ label: _t('Închide'), value: null, primary: true }], className: 'freq-modal' });
  if (ctrl) ctrl.abort();
}

export const freqWhat = (hasSel, a, b, sr) => (hasSel ? _t("selecției ({0} – {1})", formatTime(a / sr), formatTime(b / sr)) : _t('întregului fișier'));
