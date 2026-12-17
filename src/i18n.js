// Limba interfeței (1.14): engleza implicit, româna la alegere (Setări → Limba).
// Textele din cod sunt scrise în română și trec prin _t('text românesc'); cheia e chiar textul românesc,
// iar traducerea engleză e în src/i18n/en.js. Un text fără traducere rămâne în română (vezi testul ui114,
// care caută texte românești rămase). Locurile de completat din șabloane: {0}, {1}…
//   _t('Am găsit {0} clicuri', n)
// Limba se schimbă la repornirea interfeței (App.setLanguage reîncarcă fereastra).

import { getSettings } from './settings.js';
import EN from './i18n/en.js';

export const LANGS = { en: 'English', ro: 'Română' };
let current = null;

/** Limba aleasă: ?lang= din adresă (teste) → setări → engleza. În Node (testele unitare) rămâne româna. */
export function lang() {
  if (current) return current;
  if (typeof window === 'undefined' || typeof document === 'undefined') return (current = 'ro');
  let l = null;
  try {
    const m = /[?&]lang=(en|ro)\b/.exec(window.location.search || '');
    if (m) l = m[1];
  } catch {
    /* fără adresă */
  }
  if (!l) l = getSettings().lang;
  current = LANGS[l] ? l : 'en';
  try {
    document.documentElement.lang = current;
  } catch {
    /* fără document */
  }
  return current;
}

/** Limba dată din afară (1.50: în firul de fundal al efectelor, unde nu există fereastră). */
export function useLanguage(l) {
  if (LANGS[l]) current = l;
}

/** Textul în limba aleasă, cu {0}, {1}… înlocuite. */
export function _t(key, ...args) {
  let s = key;
  if (lang() === 'en') {
    const v = EN[key];
    if (typeof v === 'string') s = v;
  }
  if (args.length) s = s.replace(/\{(\d+)\}/g, (m, i) => (args[i] == null ? '' : String(args[i])));
  return s;
}

/** Pentru teste: cheile fără traducere dintr-o listă. */
export function missing(keys) {
  return keys.filter((k) => typeof EN[k] !== 'string');
}

/** Separatorul zecimal: „1,5” în română, „1.5” în engleză. */
export function dec() {
  return lang() === 'ro' ? ',' : '.';
}
