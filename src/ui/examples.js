// Exemplele audio din program (1.37.1): două fragmente din înregistrarea reală „it’s a jazz thing” de smiling cynic
// (Christopher Hawes), licența CC BY 3.0 (renderer/examples/*.ogg; sursa și condițiile sunt în LICENSES.txt). Licența cere
// creditarea autorului, deci fiecare card o arată. Se deschid din ghid și din fereastra de bun venit, în Editor,
// FĂRĂ cale pe disc: „Salvează” întreabă unde, deci fișierele din program nu pot fi rescrise din greșeală.

import { _t } from '../i18n.js';

/** Creditul cerut de licența CC BY 3.0 (autor, titlu, licență, ce s-a schimbat). */
const CREDIT = _t('Muzică: „it’s a jazz thing” de smiling cynic, licența CC BY 3.0. Fragment scurtat.');

export const EXAMPLES = [
  { id: 'fragment', file: 'exemplu-jazz-fragment.ogg', name: _t('Jazz: un fragment'), secs: 40, desc: _t('Patruzeci de secunde de jazz instrumental. Bun pentru tăieri, fade in / out, normalizat și efecte.'), credit: CREDIT },
  { id: 'inceput', file: 'exemplu-jazz-inceput.ogg', name: _t('Jazz: primul minut'), secs: 60, desc: _t('Începutul piesei, un minut întreg. Bun pentru markere, pentru Multitrack și pentru mixat cu o voce deasupra.'), credit: CREDIT },
];

export const exampleById = (id) => EXAMPLES.find((e) => e.id === id) || null;

/** Citește exemplul: prin program (Electron) sau, la teste în browser, de pe serverul local. */
export async function readExample(ex) {
  const studio = typeof window !== 'undefined' ? window.studio : undefined;
  if (studio && studio.readExample) {
    const u8 = await studio.readExample(ex.file);
    return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
  }
  const r = await fetch(`examples/${ex.file}`);
  if (!r.ok) throw new Error(`exemplu: ${r.status}`);
  return r.arrayBuffer();
}

/** Mm:ss pentru lista de exemple. */
export const fmtSecs = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
