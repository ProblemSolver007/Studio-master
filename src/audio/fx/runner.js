// Rulează un efect în firul de fundal (1.50), cu progres și „Renunță”, ca fereastra să nu înghețe.
// Unde nu există Worker (teste în Node) sau dacă firul nu pornește, efectul rulează ca înainte, în fereastră.

import WORKER_CODE from 'fxworker:code';
import { lang } from '../../i18n.js';
import { makeYield } from '../util.js';
import { isLv2 } from './lv2.js';

let worker = null;
let broken = false;
let nextJob = 1;
const jobs = new Map();

function getWorker() {
  if (worker || broken) return worker;
  try {
    const url = URL.createObjectURL(new Blob([WORKER_CODE], { type: 'text/javascript' }));
    worker = new Worker(url);
    worker.onmessage = (e) => {
      const m = e.data || {};
      const j = jobs.get(m.job);
      if (!j) return;
      if (m.progress != null) return j.onProgress && j.onProgress(m.progress);
      jobs.delete(m.job);
      if (m.error === 'abort') j.reject(new DOMException('Anulat', 'AbortError'));
      else if (m.error) j.reject(new Error(m.error));
      else j.resolve(Object.assign(m.out, m.extra || {}, m.peaks ? { peakBase: m.peaks } : {}));
    };
    worker.onerror = (e) => {
      // firul a căzut: lucrările din el eșuează, iar următoarele rulează în fereastră
      for (const j of jobs.values()) j.reject(new Error((e && e.message) || 'worker'));
      jobs.clear();
      worker = null;
      broken = true;
    };
  } catch {
    broken = true;
    worker = null;
  }
  return worker;
}

/** Copiază bucata [a, b) a fiecărui canal, pe bucăți, cu pauze scurte (o oră stereo = 1,3 GB de copiat). */
async function copyRange(chs, a, b) {
  const step = makeYield(16);
  try {
    const out = [];
    for (const c of chs) {
      const d = new Float32Array(b - a);
      for (let s = a; s < b; s += 1 << 22) {
        d.set(c.subarray(s, Math.min(b, s + (1 << 22))), s - a);
        await step();
      }
      out.push(d);
    }
    return out;
  } finally {
    step.close();
  }
}

/**
 * Efectul `fx` pe bucata [a, b) a canalelor `chs` (tablourile întregi ale fișierului), cu parametrii `params`.
 * onProgress(f), signal (AbortSignal). Întoarce canalele noi (cu eventualele câmpuri în plus: info, cuts…).
 * withPeaks: firul calculează și forma de undă a rezultatului (`peakBase`: nivelul de bază, câte unul pe canal).
 */
export async function processInBackground(fx, chs, a, b, sr, params, { onProgress, signal, tick, withPeaks = false } = {}) {
  // pluginurile LV2 trec prin procesul principal (programul gazdă): rămân în fereastră, ca înainte
  const w = typeof Worker !== 'undefined' && !fx.mainThread && !isLv2(fx.id) ? getWorker() : null;
  if (!w) return fx.process(chs.map((c) => c.subarray(a, b)), sr, params, tick);
  const input = await copyRange(chs, a, b);
  if (signal && signal.aborted) throw new DOMException('Anulat', 'AbortError');
  const job = nextJob++;
  globalThis.__smFxJobs = job; // pentru teste: câte efecte au mers în fundal
  return new Promise((resolve, reject) => {
    jobs.set(job, { resolve, reject, onProgress });
    // „Anulează”: firul se oprește pe loc (terminate) și se face altul la următorul efect; fișierul rămâne cum era
    if (signal)
      signal.addEventListener(
        'abort',
        () => {
          if (!jobs.has(job)) return;
          jobs.delete(job);
          if (worker === w) {
            w.terminate();
            worker = null;
            for (const j of jobs.values()) j.reject(new DOMException('Anulat', 'AbortError'));
            jobs.clear();
          }
          reject(new DOMException('Anulat', 'AbortError'));
        },
        { once: true },
      );
    try {
      w.postMessage({ cmd: 'run', job, id: fx.id, chs: input, sr, params, lang: lang(), peaks: !!withPeaks }, input.map((c) => c.buffer));
    } catch (err) {
      // parametri care nu se pot trimite în fir (n-ar trebui): ca înainte, în fereastră
      jobs.delete(job);
      fx.process(chs.map((c) => c.subarray(a, b)), sr, params, tick).then(resolve, reject);
    }
  });
}
