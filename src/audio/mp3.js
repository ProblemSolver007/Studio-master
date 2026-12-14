// Codare MP3 cu lamejs, într-un „worker” separat, ca interfața să nu se blocheze.

import LAME_SRC from './lame.txt';
import { _t } from '../i18n.js';

const WORKER_CODE = `
self.onmessage = function (e) {
  var m = e.data;
  try {
    if (m.type === 'init') {
      self.enc = new lamejs.Mp3Encoder(m.channels, m.sampleRate, m.kbps);
      self.postMessage({ type: 'ok', id: m.id });
    } else if (m.type === 'encode') {
      var d = m.right ? self.enc.encodeBuffer(m.left, m.right) : self.enc.encodeBuffer(m.left);
      self.postMessage({ type: 'data', id: m.id, data: d }, [d.buffer]);
    } else if (m.type === 'flush') {
      var f = self.enc.flush();
      self.postMessage({ type: 'data', id: m.id, data: f }, [f.buffer]);
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) });
  }
};
`;

export const MP3_RATES = [32000, 44100, 48000];
export const MP3_BITRATES = [128, 192, 256, 320];

export function mp3Available() {
  return typeof LAME_SRC === 'string' && LAME_SRC.length > 1000;
}

export class Mp3Encoder {
  constructor({ channels, sampleRate, kbps }) {
    if (!mp3Available()) throw new Error(_t('Componenta MP3 lipsește.'));
    if (!MP3_RATES.includes(sampleRate)) throw new Error(_t("MP3 nu suportă {0} Hz.", sampleRate));
    const blob = new Blob([LAME_SRC, '\n;\n', WORKER_CODE], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    this.worker = new Worker(url);
    URL.revokeObjectURL(url);
    this.pending = new Map();
    this.nextId = 1;
    this.opts = { channels, sampleRate, kbps };
    this.worker.onmessage = (e) => {
      const m = e.data;
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message));
      else p.resolve(m.data ? new Uint8Array(m.data.buffer, m.data.byteOffset, m.data.byteLength) : null);
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.reject(new Error(e.message || _t('Eroare la codarea MP3')));
      this.pending.clear();
    };
  }

  call(msg, transfer) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...msg, id }, transfer || []);
    });
  }

  init() {
    return this.call({ type: 'init', ...this.opts });
  }

  /** left/right: Int16Array (right = null pentru mono) */
  encode(left, right) {
    const transfer = [left.buffer];
    if (right) transfer.push(right.buffer);
    return this.call({ type: 'encode', left, right }, transfer);
  }

  flush() {
    return this.call({ type: 'flush' });
  }

  terminate() {
    this.worker.terminate();
    for (const p of this.pending.values()) p.reject(new Error(_t('Oprit')));
    this.pending.clear();
  }
}
