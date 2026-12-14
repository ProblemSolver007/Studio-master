// Fereastra „Capetele înregistrării” (1.44, varianta B aleasă de proprietar): unda primelor și a ultimelor fraze,
// numerotate, cu textul lor. Clic pe o frază (în listă sau pe undă) = o tai / o las. Liniștea de la margini se taie
// singură. „Ascultă tăietura” și „Ascultă ce rămâne” pentru fiecare capăt. „Taie capetele” = tăierea, acum (un Ctrl+Z).

import { h, modal } from './dom.js';
import { _t, dec } from '../i18n.js';
import { formatTime } from '../audio/util.js';
import * as ops from '../audio/editops.js';
import { removeCuts } from '../audio/silence.js';
import { sideCuts, sideSummary } from '../audio/ends.js';

const num1 = (v) => String(Math.round(v * 10) / 10).replace('.', dec());
/** Secunde, pe înțeles: „14,4 s” sau, peste un minut, „01:05”. */
export const secs = (v) => (v < 59.95 ? `${num1(v)} s` : formatTime(v).replace(/\.\d+$/, ''));
const CUT_COL = '#f05d4f';
const PAD = 1.5; // secunde de undă arătate dincolo de frazele capătului

/** Copia alegerilor, ca „Renunță” să nu schimbe nimic. */
const copyEnds = (e) => ({ ...e, head: { ...e.head, items: e.head.items.map((p) => ({ ...p })) }, tail: { ...e.tail, items: e.tail.items.map((p) => ({ ...p })) } });

/**
 * Deschide fereastra pentru capetele din `cleaner.res.ends`. Întoarce capetele alese (copie) dacă s-a apăsat
 * „Taie capetele”, altfel null.
 */
export async function endsDialog(cleaner) {
  const r = cleaner.res;
  const buf = cleaner.ed.buf;
  if (!r || !r.ends || !buf) return null;
  const work = copyEnds(r.ends);
  const dur = work.dur;
  const sr = buf.sampleRate;
  const db = r.ends.db || null;
  const sections = [];

  const stopAll = () => {
    cleaner.preview.onEnded = null;
    cleaner.stopListening();
    for (const s of sections) s.setPlaying(null);
  };

  const section = (which) => {
    const side = work[which];
    const L = side.items;
    const from = which === 'head' ? 0 : Math.max(0, (L.length ? L[0].t0 : dur) - PAD);
    const to = which === 'head' ? Math.min(dur, (L.length ? L[L.length - 1].t1 : 0) + PAD) : dur;
    const canvas = h('canvas', { class: 'ends-wave', 'data-role': `ends-wave-${which}`, 'aria-hidden': 'true' });
    const sum = h('span', { class: 'ends-sum', 'data-role': `ends-sum-${which}` });
    const list = h('div', { class: 'ends-list', 'data-role': `ends-list-${which}` });
    const xOf = (t, w) => ((t - from) / (to - from)) * w;
    let peaks = null;
    const draw = () => {
      const w = canvas.clientWidth || 800;
      const hh = canvas.clientHeight || 72;
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(hh * dpr);
        peaks = null;
      }
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, hh);
      if (!peaks) {
        peaks = new Float32Array(Math.ceil(w));
        const a0 = Math.floor(from * sr);
        const per = ((to - from) * sr) / w;
        for (let px = 0; px < peaks.length; px++) {
          const a = Math.floor(a0 + px * per);
          const b = Math.min(buf.length, Math.floor(a0 + (px + 1) * per));
          let m = 0;
          for (const ch of buf.channels) for (let i = a; i < b; i += 4) m = Math.max(m, Math.abs(ch[i]));
          peaks[px] = m;
        }
        let mx = 0;
        for (const v of peaks) mx = Math.max(mx, v);
        if (mx > 0) for (let i = 0; i < peaks.length; i++) peaks[i] /= mx;
      }
      const cs = getComputedStyle(canvas);
      const acc = cs.getPropertyValue('--accent').trim() || '#a98bff';
      const cuts = sideCuts(side, which, dur, db);
      const cutAt = (t) => cuts.some((c) => t >= c.a && t < c.b);
      // unda: mov unde rămâne, ștearsă unde se taie
      for (let px = 0; px < peaks.length; px++) {
        const t = from + ((px + 0.5) / peaks.length) * (to - from);
        const v = Math.max(0.5, peaks[px] * (hh / 2 - 4));
        ctx.fillStyle = cutAt(t) ? 'rgba(240,93,79,0.55)' : acc;
        ctx.fillRect(px, hh / 2 - v, 1, v * 2);
      }
      // tăieturile: dungi roșii și margini
      ctx.save();
      for (const c of cuts) {
        const x0 = Math.max(0, xOf(c.a, w));
        const x1 = Math.min(w, xOf(c.b, w));
        if (x1 <= x0) continue;
        ctx.fillStyle = 'rgba(240,93,79,0.14)';
        ctx.fillRect(x0, 0, x1 - x0, hh);
        ctx.beginPath();
        ctx.rect(x0, 0, x1 - x0, hh);
        ctx.clip();
        ctx.strokeStyle = 'rgba(240,93,79,0.35)';
        ctx.lineWidth = 2;
        for (let s = x0 - hh; s < x1; s += 9) {
          ctx.beginPath();
          ctx.moveTo(s, hh);
          ctx.lineTo(s + hh, 0);
          ctx.stroke();
        }
        ctx.restore();
        ctx.save();
        ctx.fillStyle = CUT_COL;
        if (c.a > from + 0.01) ctx.fillRect(x0, 0, 2, hh);
        if (c.b < to - 0.01) ctx.fillRect(x1 - 2, 0, 2, hh);
      }
      ctx.restore();
      // numerele frazelor
      ctx.font = '600 10px system-ui, sans-serif';
      L.forEach((p, i) => {
        const x = xOf(p.t0, w);
        const lab = String(i + 1);
        const tw = ctx.measureText(lab).width + 8;
        ctx.fillStyle = p.cut ? CUT_COL : 'rgba(0,0,0,0.65)';
        ctx.fillRect(x, 2, tw, 14);
        ctx.fillStyle = '#fff';
        ctx.fillText(lab, x + 4, 13);
      });
    };
    const toggle = (i) => {
      L[i].cut = !L[i].cut;
      stopAll();
      render();
    };
    canvas.addEventListener('click', (e) => {
      const rect = canvas.getBoundingClientRect();
      const t = from + ((e.clientX - rect.left) / rect.width) * (to - from);
      // fraza de sub clic, sau cea mai apropiată (la cel mult 0,6 s)
      let best = -1;
      let bd = 0.6;
      L.forEach((p, i) => {
        const d = t < p.t0 ? p.t0 - t : t > p.t1 ? t - p.t1 : 0;
        if (d < bd || (d === 0 && bd > 0)) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0) toggle(best);
    });
    const listenCut = h('button', { type: 'button', class: 'btn small', 'data-role': `ends-hear-cut-${which}` }, _t('▶ Ascultă tăietura'));
    const listenKeep = h('button', { type: 'button', class: 'btn small', 'data-role': `ends-hear-keep-${which}` }, _t('▶ Ascultă ce rămâne'));
    let playing = null;
    const setPlaying = (what) => {
      playing = what;
      listenCut.textContent = what === 'cut' ? _t('■ Oprește') : _t('▶ Ascultă tăietura');
      listenKeep.textContent = what === 'keep' ? _t('■ Oprește') : _t('▶ Ascultă ce rămâne');
    };
    const play = async (what) => {
      if (playing === what) return stopAll();
      stopAll();
      const cuts = sideCuts(side, which, dur, db)
        .map((c) => ({ a: Math.max(0, Math.round(c.a * sr)), b: Math.min(buf.length, Math.round(c.b * sr)) }))
        .filter((c) => c.b > c.a);
      let chs;
      if (what === 'cut') {
        if (!cuts.length) return;
        // doar bucățile tăiate, una după alta (fiecare cel mult 20 s), cu o mică liniște între ele
        const gap = Math.round(0.35 * sr);
        const parts = cuts.map((c) => ({ a: c.a, b: Math.min(c.b, c.a + 20 * sr) }));
        const n = parts.reduce((s, c) => s + (c.b - c.a) + gap, 0);
        chs = buf.channels.map((ch) => {
          const o = new Float32Array(n);
          let k = 0;
          for (const c of parts) {
            o.set(ch.subarray(c.a, c.b), k);
            k += c.b - c.a + gap;
          }
          return o;
        });
      } else {
        // ce rămâne: începutul (sau sfârșitul) înregistrării după tăiere, ~10 s
        const a = Math.max(0, Math.round(from * sr));
        const b = Math.min(buf.length, Math.round(to * sr));
        const local = cuts.map((c) => ({ a: Math.max(0, c.a - a), b: Math.min(b - a, c.b - a) })).filter((c) => c.b > c.a);
        let part = buf.channels.map((ch) => ch.slice(a, b));
        if (local.length) part = removeCuts(part, local, Math.round(0.008 * sr));
        const len = Math.min(part[0].length, 10 * sr);
        chs = which === 'head' ? part.map((ch) => ch.slice(0, len)) : part.map((ch) => ch.slice(ch.length - len));
      }
      if (!chs[0].length) return;
      setPlaying(what);
      await cleaner.preview.play(ops.makeBuffer(sr, chs), 0, chs[0].length, false, 1);
      cleaner.preview.onEnded = () => {
        cleaner.preview.onEnded = null;
        for (const sct of sections) sct.setPlaying(null);
      };
    };
    listenCut.addEventListener('click', () => play('cut'));
    listenKeep.addEventListener('click', () => play('keep'));
    const render = () => {
      const s = sideSummary(side, which, dur);
      const parts = [];
      if (s.phrases) parts.push(s.phrases === 1 ? _t('tai o frază') : _t('tai {0} fraze', s.phrases));
      if (s.quiet) parts.push(parts.length ? _t('și {0} s de liniște', num1(s.quiet)) : _t('tai {0} s de liniște', num1(s.quiet)));
      sum.textContent = s.seconds > 0.05 ? `${parts.join(' ')} · ${secs(s.seconds)}` : _t('nu se taie nimic');
      if (which === 'tail' && side.recited) sum.prepend(h('span', { class: 'ends-warn', title: _t('Doar un indiciu: ascultă înainte să tai.') }, '⚠ ', _t('vocea stă pe o notă: pare recitat'), ' · '));
      list.replaceChildren(
        ...L.map((p, i) => {
          const b = h(
            'button',
            { type: 'button', class: `ends-ph ${p.cut ? 'cut' : ''} ${p.rec ? 'rec' : ''}`, 'data-role': 'ends-ph', 'data-i': String(i), 'aria-pressed': String(!!p.cut), title: p.cut ? _t('Clic = o las') : _t('Clic = o tai') },
            h('span', { class: 'ends-n' }, String(i + 1)),
            h('span', { class: 'ends-t' }, formatTime(p.t0).replace(/\.\d+$/, '')),
            h('span', { class: 'ends-x' }, p.kind === 'sunet' ? _t('(sunet fără cuvinte)') : `«${p.text}»`),
          );
          b.addEventListener('click', () => toggle(i));
          return b;
        }),
      );
      listenCut.disabled = s.seconds <= 0.05;
      draw();
      updateTotal();
    };
    sections.push({ render, draw, setPlaying });
    return {
      el: h(
        'section',
        { class: 'ends-side', 'data-side': which },
        h('div', { class: 'ends-h' }, h('b', {}, which === 'head' ? _t('Început') : _t('Sfârșit')), sum),
        canvas,
        list,
        h('div', { class: 'ends-tools' }, listenCut, listenKeep),
      ),
      render,
    };
  };

  const total = h('span', { class: 'ends-total', 'data-role': 'ends-total' });
  const updateTotal = () => {
    const s = sideSummary(work.head, 'head', dur).seconds + sideSummary(work.tail, 'tail', dur).seconds;
    total.textContent = s > 0.05 ? _t('În total: {0} mai scurt', secs(s)) : '';
  };
  const head = section('head');
  const tail = section('tail');
  const body = h(
    'div',
    { class: 'ends-body', 'data-role': 'ends-dialog' },
    h('p', { class: 'ends-lead' }, _t('Clic pe o frază: o tai sau o las. Liniștea de la capete se taie singură.')),
    head.el,
    tail.el,
    total,
  );
  const onResize = () => sections.forEach((s) => s.draw());
  const res = await modal({
    title: _t('Capetele înregistrării'),
    body,
    wide: true,
    className: 'ends-modal',
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Taie capetele'), value: 'cut', primary: true, role: 'ends-apply' },
    ],
    onOpen: () => {
      requestAnimationFrame(() => {
        head.render();
        tail.render();
      });
      window.addEventListener('resize', onResize);
    },
    onClose: () => {
      window.removeEventListener('resize', onResize);
      stopAll();
    },
  });
  return res === 'cut' ? work : null;
}
