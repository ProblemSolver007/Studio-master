// Firul de fundal al efectelor (1.50): aici rulează `process` al efectelor din Editor, ca fereastra să rămână liberă
// (poți derula, asculta, apăsa „Renunță”). Codul e împachetat separat de scripts/build.mjs și pornit dintr-un Blob.
// Mesaje: {cmd: 'run', job, id, chs, sr, params, lang} → {job, progress} … {job, done, out, extra} sau {job, error};
// {cmd: 'abort', job} oprește lucrul la următorul `tick`.

import { EFFECT_BY_ID } from './index.js';
import { useLanguage } from '../../i18n.js';
import { PeakCache } from '../peaks.js';

const aborted = new Set();

self.onmessage = async (e) => {
  const m = e.data || {};
  if (m.cmd === 'abort') {
    aborted.add(m.job);
    return;
  }
  if (m.cmd !== 'run') return;
  const job = m.job;
  if (m.lang) useLanguage(m.lang);
  const fx = EFFECT_BY_ID[m.id];
  let last = 0;
  const tick = async (f) => {
    if (aborted.has(job)) throw new DOMException('Anulat', 'AbortError');
    const t = performance.now();
    if (t - last > 50) {
      last = t;
      self.postMessage({ job, progress: Math.max(0, Math.min(1, f)) });
      // o pauză scurtă, ca să ajungă și mesajul „abort”
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  try {
    if (!fx) throw new Error('efect necunoscut: ' + m.id);
    const out = await fx.process(m.chs, m.sr, m.params, tick);
    m.chs = null; // intrarea nu mai trebuie: memoria se poate elibera înainte de trimitere
    // ce mai are rezultatul în afară de canale (de ex. info, cuts), fără funcții
    const extra = {};
    for (const k of Object.keys(out)) if (!/^\d+$/.test(k) && typeof out[k] !== 'function') extra[k] = out[k];
    const seen = new Set();
    const chs = Array.from(out, (c) => {
      // trimis fără copie doar dacă tabloul își ocupă singur memoria; altfel o copie (de ex. bucăți din același tablou)
      const whole = c.byteOffset === 0 && c.byteLength === c.buffer.byteLength && !seen.has(c.buffer);
      const r = whole ? c : c.slice();
      seen.add(r.buffer);
      return r;
    });
    // forma de undă a rezultatului, calculată tot aici (fereastra n-o mai citește din nou)
    const peaks = m.peaks
      ? chs.map((c) => {
          const l = new PeakCache({ length: c.length, sampleRate: m.sr, channels: [c] }, 0).levels[0];
          return { min: l.min, max: l.max, sq: l.sq };
        })
      : null;
    const transfer = chs.map((c) => c.buffer);
    if (peaks) for (const p of peaks) transfer.push(p.min.buffer, p.max.buffer, p.sq.buffer);
    self.postMessage({ job, done: true, out: chs, extra, peaks }, transfer);
  } catch (err) {
    self.postMessage({ job, error: err && err.name === 'AbortError' ? 'abort' : String((err && err.message) || err) });
  } finally {
    aborted.delete(job);
  }
};
