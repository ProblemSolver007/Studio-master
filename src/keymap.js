// Scurtăturile de la tastatură, toate într-un singur loc, ca să poată fi schimbate din Setări.
// Fiecare acțiune are un id, unde merge (Editor, Multitrack, amândouă sau tot programul) și tastele implicite.
// Ce schimbi tu se păstrează în setări (`keys`: {id: ['Ctrl+E', ...]}); restul rămâne implicit.

import { getSettings, setSettings } from './settings.js';
import { _t } from './i18n.js';

// scope: 'global' (oriunde), 'both' (Editor și Multitrack, fiecare cu felul lui), 'editor', 'multitrack'
export const ACTIONS = [
  { id: 'view.multitrack', scope: 'global', label: _t('Treci în Multitrack'), keys: ['Ctrl+1'] },
  { id: 'view.editor', scope: 'global', label: _t('Treci în Editor'), keys: ['Ctrl+2'] },
  { id: 'help', scope: 'global', label: _t('Ghidul cu poze (pentru Editor sau Multitrack)'), keys: ['F1'] },
  { id: 'helpmode', scope: 'global', label: _t('„Ce face?”: apeși un buton și îți spune ce face'), keys: ['Shift+F1'] },
  { id: 'organizer', scope: 'global', label: _t('Arată / ascunde bara din stânga (Fișiere, Efecte, Favorite)'), keys: ['Alt+9'] },

  { id: 'play', scope: 'both', label: _t('Redă / pauză'), keys: ['Space'] },
  { id: 'record', scope: 'both', label: _t('Înregistrează / oprește înregistrarea'), keys: ['R'] },
  { id: 'pause', scope: 'both', label: _t('Pauză: redarea sau înregistrarea (apeși din nou și continuă)'), keys: ['P'] },
  { id: 'home', scope: 'both', label: _t('La început'), keys: ['Home'] },
  { id: 'end', scope: 'both', label: _t('La sfârșit'), keys: ['End'] },
  { id: 'back', scope: 'both', label: _t('Înapoi 5 secunde'), keys: ['ArrowLeft'] },
  { id: 'forward', scope: 'both', label: _t('Înainte 5 secunde'), keys: ['ArrowRight'] },
  { id: 'zoomIn', scope: 'both', label: _t('Zoom mai aproape'), keys: ['+', '='] },
  { id: 'zoomOut', scope: 'both', label: _t('Zoom mai departe'), keys: ['-'] },
  { id: 'zoomSel', scope: 'both', label: _t('Zoom pe selecție'), keys: ['Z'] },
  { id: 'loop', scope: 'both', label: _t('Repetă selecția la nesfârșit'), keys: ['L'] },
  { id: 'speedDown', scope: 'both', label: _t('Redare mai încet (0,5× … 3×)'), keys: ['[', '<'] },
  { id: 'speedUp', scope: 'both', label: _t('Redare mai repede (0,5× … 3×)'), keys: [']', '>'] },
  { id: 'undo', scope: 'both', label: _t('Anulează'), keys: ['Ctrl+Z'] },
  { id: 'redo', scope: 'both', label: _t('Refă'), keys: ['Ctrl+Y', 'Ctrl+Shift+Z'] },
  { id: 'open', scope: 'both', label: _t('Deschide (fișier audio în Editor, proiect în Multitrack)'), keys: ['Ctrl+O'] },
  { id: 'save', scope: 'both', label: _t('Salvează (fișierul în Editor, proiectul în Multitrack)'), keys: ['Ctrl+S'] },
  { id: 'delete', scope: 'both', label: _t('Șterge selecția / clipul'), keys: ['D', 'Delete', 'Backspace'] },
  { id: 'normalize', scope: 'both', label: _t('Normalizează (în procente)'), keys: ['N'] },
  { id: 'marker', scope: 'both', label: _t('Marker nou la cursor (pe o selecție: zonă)'), keys: ['M', 'F8'] },
  { id: 'markerPrev', scope: 'both', label: _t('La markerul anterior'), keys: ['Ctrl+ArrowLeft'] },
  { id: 'markerNext', scope: 'both', label: _t('La markerul următor'), keys: ['Ctrl+ArrowRight'] },

  { id: 'ed.saveAs', scope: 'editor', label: _t('Salvează fișierul ca… (alt nume sau alt format)'), keys: ['Ctrl+Shift+S'] },
  { id: 'ed.cut', scope: 'editor', label: _t('Taie'), keys: ['Ctrl+X'] },
  { id: 'ed.copy', scope: 'editor', label: _t('Copiază'), keys: ['Ctrl+C'] },
  { id: 'ed.paste', scope: 'editor', label: _t('Lipește'), keys: ['Ctrl+V'] },
  { id: 'ed.mixPaste', scope: 'editor', label: 'Mix Paste', keys: ['Ctrl+Shift+V'] },
  { id: 'ed.selectAll', scope: 'editor', label: _t('Selectează tot'), keys: ['Ctrl+A'] },
  { id: 'ed.close', scope: 'editor', label: _t('Închide fișierul'), keys: ['Ctrl+W'] },
  { id: 'ed.silence', scope: 'editor', label: _t('Generează liniște'), keys: ['G'] },
  { id: 'ed.amplify', scope: 'editor', label: _t('Amplifică (în procente)'), keys: [] },
  { id: 'ed.spectral', scope: 'editor', label: _t('Vedere spectrală'), keys: ['F'] },
  { id: 'ed.freq', scope: 'editor', label: _t('Analiză de frecvență'), keys: [] },
  { id: 'ed.stats', scope: 'editor', label: _t('Statistici'), keys: [] },
  { id: 'ed.fx', scope: 'editor', label: _t('Meniul Efecte'), keys: [] },
  { id: 'ed.batch', scope: 'editor', label: _t('Procesare în serie'), keys: [] },
  { id: 'ed.problems', scope: 'editor', label: _t('Caută probleme'), keys: ['Shift+P'] },
  { id: 'ed.repeatFx', scope: 'editor', label: _t('Repetă ultimul efect, cu aceleași setări'), keys: ['F2'] },
  { id: 'ed.repeatFxDialog', scope: 'editor', label: _t('Deschide din nou fereastra ultimului efect'), keys: ['F3'] },
  { id: 'ed.phase', scope: 'editor', label: _t('Analiză de fază'), keys: [] },
  { id: 'ed.bandSplit', scope: 'editor', label: _t('Împarte pe benzi de frecvență'), keys: [] },
  { id: 'ed.zero', scope: 'editor', label: _t('Ajustează selecția la trecerile prin zero'), keys: ['Shift+Z'] },
  { id: 'ed.deleteSilence', scope: 'editor', label: _t('Șterge pauzele'), keys: [] },
  { id: 'ed.autoCue', scope: 'editor', label: _t('Găsește frazele (Auto-Cue)'), keys: [] },
  { id: 'ed.playlist', scope: 'editor', label: _t('Play List (zonele redate într-o ordine aleasă)'), keys: ['Alt+P'] },
  { id: 'ed.clip1', scope: 'editor', label: _t('Clipboard-ul 1'), keys: ['Alt+1'] },
  { id: 'ed.clip2', scope: 'editor', label: _t('Clipboard-ul 2'), keys: ['Alt+2'] },
  { id: 'ed.clip3', scope: 'editor', label: _t('Clipboard-ul 3'), keys: ['Alt+3'] },
  { id: 'ed.clip4', scope: 'editor', label: _t('Clipboard-ul 4'), keys: ['Alt+4'] },
  { id: 'ed.clip5', scope: 'editor', label: _t('Clipboard-ul 5'), keys: ['Alt+5'] },
  { id: 'ed.scriptRec', scope: 'editor', label: _t('Începe / oprește înregistrarea unui script'), keys: [] },

  { id: 'mt.import', scope: 'multitrack', label: _t('Importă audio'), keys: ['Ctrl+I'] },
  { id: 'mt.saveAs', scope: 'multitrack', label: _t('Salvează proiectul ca…'), keys: ['Ctrl+Shift+S'] },
  { id: 'mt.export', scope: 'multitrack', label: _t('Exportă mixul'), keys: ['Ctrl+E'] },
  { id: 'mt.mixdown', scope: 'multitrack', label: _t('Mixdown în Editor'), keys: ['Ctrl+Shift+E'] },
  { id: 'mt.split', scope: 'multitrack', label: _t('Taie clipul la cursor'), keys: ['S'] },
  { id: 'mt.bounce', scope: 'multitrack', label: _t('Bounce: mixul pistelor pe o pistă nouă'), keys: [] },
  { id: 'mt.group', scope: 'multitrack', label: _t('Grupează clipurile alese (Ctrl + click pe ele)'), keys: ['Ctrl+G'] },
  { id: 'mt.ungroup', scope: 'multitrack', label: _t('Desparte grupul clipului selectat'), keys: ['Ctrl+Shift+G'] },
  { id: 'mt.rippleDelete', scope: 'multitrack', label: _t('Taie selecția și închide golul (pe pistele selectate)'), keys: ['Shift+D'] },
  { id: 'mt.insertTime', scope: 'multitrack', label: _t('Inserează timp (liniște) la cursor, pe toate pistele'), keys: ['Shift+I'] },
  { id: 'mt.addTrack', scope: 'multitrack', label: _t('Pistă nouă'), keys: [] },
  { id: 'mt.metronome', scope: 'multitrack', label: _t('Metronom pornit / oprit'), keys: ['C'] },
  { id: 'mt.tempo', scope: 'multitrack', label: _t('Tempo și metronom (setări)'), keys: [] },
];

export const SCOPE_LABELS = { global: _t('Tot programul'), both: _t('Editor și Multitrack'), editor: _t('Doar în Editor'), multitrack: _t('Doar în Multitrack') };

const byId = new Map(ACTIONS.map((a) => [a.id, a]));

/** Combinația de taste dintr-o apăsare, în forma salvată (ex. „Ctrl+Shift+E”, „Space”, „F8”). */
export function comboOf(e) {
  let k = e.key;
  if (!k || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Dead', 'Unidentified'].includes(k)) return null;
  if (k === ' ' || k === 'Spacebar') k = 'Space';
  else if (k.length === 1) k = k.toUpperCase();
  const mods = [];
  if (e.ctrlKey || e.metaKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  // la semne (+, -, =) Shift e deja în caracter; la litere, cifre și taste speciale contează
  if (e.shiftKey && !(k.length === 1 && !/[A-Z0-9]/.test(k))) mods.push('Shift');
  return [...mods, k].join('+');
}

/** Cum se afișează o combinație (săgeți în loc de nume). */
export function prettyCombo(c) {
  return c
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace(/\+\+$/, '+Plus')
    .replace(/^\+$/, 'Plus');
}

/** Tastele de acum ale unei acțiuni (cele schimbate de tine sau cele implicite). */
export function keysFor(id, overrides = getSettings().keys || {}) {
  if (Array.isArray(overrides[id])) return overrides[id];
  const a = byId.get(id);
  return a ? a.keys : [];
}

const scopesFor = (where) => (where === 'global' ? ['global'] : [where, 'both', 'global']);
let cache = null;

function table() {
  const ov = getSettings().keys || {};
  const sig = JSON.stringify(ov);
  if (cache && cache.sig === sig) return cache.map;
  const map = new Map(); // `${scope}|${combo}` → id
  for (const a of ACTIONS) for (const c of keysFor(a.id, ov)) map.set(`${a.scope}|${c}`, a.id);
  cache = { sig, map };
  return map;
}

/** Ce acțiune pornește apăsarea `e` într-un loc ('global', 'editor' sau 'multitrack'). */
export function actionFor(e, where) {
  const c = comboOf(e);
  if (!c) return null;
  const map = table();
  for (const s of scopesFor(where)) {
    const id = map.get(`${s}|${c}`);
    if (id) return id;
  }
  return null;
}

/** Scopurile care se pot ciocni (aceeași tastă ar porni două lucruri în același loc). */
export function overlaps(a, b) {
  if (a === b || a === 'global' || b === 'global') return true;
  if (a === 'both' || b === 'both') return true;
  return false;
}

/** Cine mai folosește combinația `combo` acolo unde lucrează acțiunea `id` (în `draft`). */
export function conflictsOf(combo, id, draft) {
  const me = byId.get(id);
  const out = [];
  for (const a of ACTIONS) {
    if (a.id === id || !overlaps(a.scope, me.scope)) continue;
    if ((draft[a.id] || keysFor(a.id, {})).includes(combo)) out.push(a);
  }
  return out;
}

/** Tastele care nu pot fi folosite (le folosește programul pentru altceva). */
export const RESERVED = ['Escape', 'Tab', 'Enter'];

export function saveKeys(draft) {
  // păstrez doar ce diferă de implicit, ca butoanele noi din versiunile viitoare să-și ia tastele
  const out = {};
  for (const a of ACTIONS) {
    const k = draft[a.id];
    if (Array.isArray(k) && JSON.stringify(k) !== JSON.stringify(a.keys)) out[a.id] = k;
  }
  setSettings({ keys: out });
  cache = null;
}

/** Textul scurt din bara de jos, cu tastele de acum. */
export function statusHint() {
  const k = (id) => prettyCombo(keysFor(id)[0] || '—');
  // 1.51: cu rotița ca în Cool Edit Pro (implicit), pe undă se schimbă mărimea undei, nu zoom-ul pe timp
  if ((getSettings().wheelWave || 'amp') === 'amp') return _t("{0} = redă/pauză · {1} = înregistrează · rotița: pe undă = mărimea undei, pe dunga verde = zoom · {2} = șterge · {3} = normalizează · {4} = liniște · {5} = repetă · {6} = ghid", k('play'), k('record'), k('delete'), k('normalize'), k('ed.silence'), k('loop'), k('help'));
  return _t("{0} = redă/pauză · {1} = înregistrează · rotița = zoom · {2} = șterge · {3} = normalizează · {4} = liniște · {5} = repetă · {6} = ghid", k('play'), k('record'), k('delete'), k('normalize'), k('ed.silence'), k('loop'), k('help'));
}
