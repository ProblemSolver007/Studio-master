// Ferestrele noi din 1.18, ca în Cool Edit Pro:
// - „Analiză de fază”: goniometrul (unda stânga–dreapta ca un nor de puncte), corelația (cât de „mono” e sunetul:
//   +1 = la fel în ambele canale, 0 = foarte lat, −1 = în contratimp, se anulează în mono), echilibrul și corelația
//   în timp, ca să găsești bucățile cu probleme;
// - „Împarte pe benzi de frecvență”: alegi câte benzi și unde se taie.

import { h, modal, fitCanvas, css } from './dom.js';
import { formatTime } from '../audio/util.js';
import { _t, dec } from '../i18n.js';

/** Măsurătorile (funcție pură, testată): corelația, echilibrul și corelația pe ferestre. */
export function phaseStats(L, R, a, b, windows = 200) {
  const n = Math.max(0, b - a);
  let sll = 0;
  let srr = 0;
  let slr = 0;
  const per = [];
  const win = Math.max(1, Math.floor(n / windows));
  let wl = 0;
  let wr = 0;
  let wlr = 0;
  let k = 0;
  for (let i = a; i < b; i++) {
    const l = L[i];
    const r = R[i];
    sll += l * l;
    srr += r * r;
    slr += l * r;
    wl += l * l;
    wr += r * r;
    wlr += l * r;
    if (++k === win) {
      per.push(wl > 1e-12 && wr > 1e-12 ? wlr / Math.sqrt(wl * wr) : null);
      wl = wr = wlr = 0;
      k = 0;
    }
  }
  const corr = sll > 1e-12 && srr > 1e-12 ? slr / Math.sqrt(sll * srr) : 1;
  const bal = sll > 1e-12 && srr > 1e-12 ? 10 * Math.log10(srr / sll) : 0; // > 0 = mai tare în dreapta
  return { corr, balance: bal, per, rmsL: Math.sqrt(sll / (n || 1)), rmsR: Math.sqrt(srr / (n || 1)) };
}

const fmt = (v, d = 2) => v.toFixed(d).replace('.', dec()).replace('-', '−');

export async function phaseDialog(buf, a, b, whatLabel) {
  const sr = buf.sampleRate;
  const [L, R] = buf.channels;
  const st = phaseStats(L, R, a, b);
  const G = 300;
  const gon = h('canvas', { class: 'phase-gon', 'data-role': 'phase-gon', 'aria-label': _t('Goniometru') });
  const T = { w: 620, h: 110 };
  const line = h('canvas', { class: 'phase-time', 'data-role': 'phase-time', 'aria-label': _t('Corelația în timp') });
  const paintGon = () => {
    const ctx = fitCanvas(gon, G, G);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, G, G);
    ctx.strokeStyle = css('--grid');
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(G / 2, 0);
    ctx.lineTo(G / 2, G);
    ctx.moveTo(0, G / 2);
    ctx.lineTo(G, G / 2);
    ctx.moveTo(0, 0);
    ctx.lineTo(G, G);
    ctx.moveTo(G, 0);
    ctx.lineTo(0, G);
    ctx.stroke();
    ctx.fillStyle = css('--text-dim');
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText('M', G / 2 + 4, 12);
    ctx.fillText(_t('S'), G - 14, G / 2 - 4);
    ctx.fillText(_t('St'), 6, 14);
    ctx.fillText(_t('Dr'), G - 20, 14);
    // cel mult 60 000 de puncte, ca fereastra să se deschidă repede
    const n = b - a;
    const step = Math.max(1, Math.floor(n / 60000));
    let pk = 1e-6;
    for (let i = a; i < b; i += step) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
    const k = (G / 2 - 8) / (pk * Math.SQRT2);
    ctx.fillStyle = css('--wave');
    ctx.globalAlpha = Math.min(0.6, Math.max(0.08, 3000 / (n / step)));
    for (let i = a; i < b; i += step) {
      const x = G / 2 + (R[i] - L[i]) * k;
      const y = G / 2 - (L[i] + R[i]) * k;
      ctx.fillRect(x, y, 1.5, 1.5);
    }
    ctx.globalAlpha = 1;
  };
  const paintLine = () => {
    const ctx = fitCanvas(line, T.w, T.h);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, T.w, T.h);
    const Y = (c) => ((1 - c) / 2) * (T.h - 10) + 5;
    ctx.fillStyle = 'rgba(240, 80, 70, 0.18)';
    ctx.fillRect(0, Y(0), T.w, Y(-1) - Y(0)); // sub zero: problemă în mono
    ctx.strokeStyle = css('--grid');
    ctx.beginPath();
    for (const c of [1, 0.5, 0, -0.5, -1]) {
      ctx.moveTo(0, Y(c));
      ctx.lineTo(T.w, Y(c));
    }
    ctx.stroke();
    ctx.strokeStyle = css('--wave');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    st.per.forEach((c, i) => {
      if (c == null) {
        started = false;
        return;
      }
      const x = (i / Math.max(1, st.per.length - 1)) * T.w;
      if (!started) ctx.moveTo(x, Y(c));
      else ctx.lineTo(x, Y(c));
      started = true;
    });
    ctx.stroke();
    ctx.fillStyle = css('--text-dim');
    ctx.font = '11px Inter, sans-serif';
    ctx.fillText('+1', 4, Y(1) + 10);
    ctx.fillText('0', 4, Y(0) - 3);
    ctx.fillText('−1', 4, Y(-1) - 2);
  };
  const verdict =
    st.corr > 0.9
      ? _t('Aproape mono: stânga și dreapta sunt aproape la fel.')
      : st.corr > 0.3
        ? _t('Stereo obișnuit: sună bine și în mono.')
        : st.corr > 0
          ? _t('Stereo foarte lat: în mono (radio, telefon) poate pierde din volum.')
          : _t('Atenție: canalele sunt în contratimp; în mono sunetul se anulează în parte. Încearcă „Inversează faza” pe un singur canal.');
  const worst = st.per.reduce((m, c, i) => (c != null && (m.c == null || c < m.c) ? { c, i } : m), { c: null, i: 0 });
  const worstAt = worst.c != null ? formatTime((a + (worst.i + 0.5) * ((b - a) / st.per.length)) / sr) : '';
  const bal = Math.abs(st.balance) < 0.5 ? _t('la mijloc') : st.balance > 0 ? _t("cu {0} dB mai tare în dreapta", fmt(st.balance, 1)) : _t("cu {0} dB mai tare în stânga", fmt(-st.balance, 1));
  const body = h(
    'div',
    { class: 'phase-body' },
    h('p', { class: 'muted' }, _t("Analiza {0}.", whatLabel)),
    h(
      'div',
      { class: 'phase-row' },
      gon,
      h(
        'div',
        { class: 'phase-info' },
        h('div', { class: 'phase-big', 'data-role': 'phase-corr' }, _t("Corelația: {0}", fmt(st.corr))),
        h('p', {}, verdict),
        h('p', { 'data-role': 'phase-balance' }, _t("Echilibrul: {0}.", bal)),
        worst.c != null && worst.c < 0.3 ? h('p', { class: 'muted' }, _t("Cea mai mică corelație: {0}, la {1}.", fmt(worst.c), worstAt)) : null,
        h('p', { class: 'muted small' }, _t('Goniometrul: o linie verticală = mono; un nor rotund = stereo lat; o linie orizontală = canale în contratimp.')),
      ),
    ),
    h('h4', { class: 'fx-heading' }, _t('Corelația în timp')),
    line,
  );
  requestAnimationFrame(() => {
    paintGon();
    // linia corelației cât lățimea ferestrei (nu mai lată decât conținutul ei)
    const wAvail = body.clientWidth || T.w;
    T.w = Math.max(240, Math.min(T.w, Math.floor(wAvail)));
    paintLine();
  });
  await modal({ title: _t('Analiză de fază'), body, wide: true, buttons: [{ label: _t('Închide'), value: null, primary: true }], className: 'phase-modal' });
}

/** Fereastra „Împarte pe benzi de frecvență”: câte benzi și frecvențele de tăiere. Întoarce { freqs } sau null. */
export async function bandSplitDialog(whatLabel) {
  const DEF = { 2: [500], 3: [250, 4000], 4: [150, 1000, 6000], 5: [100, 500, 2500, 8000] };
  const count = h('select', { class: 'input', 'data-role': 'bands' }, ...[2, 3, 4, 5].map((n) => h('option', { value: String(n), selected: n === 3 || null }, _t("{0} benzi", n))));
  const inputs = h('div', { class: 'band-freqs' });
  const fill = () => {
    inputs.innerHTML = '';
    DEF[count.value].forEach((f, i) => inputs.append(h('label', { class: 'field' }, h('span', {}, _t("Tăietura {0} (Hz)", i + 1)), h('input', { type: 'number', class: 'input mini', min: '20', max: '20000', step: '1', value: String(f), 'data-role': `cut-${i + 1}` }))));
  };
  count.addEventListener('change', fill);
  fill();
  const v = await modal({
    title: _t('Împarte pe benzi de frecvență'),
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t("Împarte sunetul {0} în benzi (de ex. basul, mijlocul și înaltele), fiecare într-un fișier nou. Adunate la loc, benzile dau exact sunetul de la început.", whatLabel)),
      h('label', { class: 'field' }, h('span', {}, _t('Câte benzi')), count),
      inputs,
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Împarte'), value: () => [...inputs.querySelectorAll('input')].map((i) => parseFloat(i.value)), primary: true },
    ],
  });
  if (!v) return null;
  const freqs = v.filter((f) => isFinite(f) && f >= 20 && f <= 20000);
  return freqs.length ? { freqs: [...new Set(freqs)].sort((x, y) => x - y) } : null;
}
