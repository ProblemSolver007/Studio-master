// Preferințe păstrate între porniri (în profilul programului).

const KEY = 'studio-master.settings.v1';

const defaults = {
  sampleRate: 44100,
  wavBits: 16,
  mp3Kbps: 192,
  opusKbps: 128,
  dither: true, // la salvarea pe 16/24 de biți (1.13)
  normalize: true,
  normalizePercent: 95,
  exportFormat: 'wav',
  silenceSeconds: 1,
  toneFreq: 1000,
  tonePercent: 30,
  toneSeconds: 1,
  fx: {},
  autosaveMinutes: 5,
  recordDevice: '',
  recordLatencyMs: 0,
  recentProjects: [],
  recentAudio: [],
  fadeInCurve: 'lin',
  fadeOutCurve: 'lin',
  mixPasteMode: 'overlap',
  mixPastePercent: 100,
  mixPasteXfadeMs: 10,
  favorites: [], // {id, name, fx, params}: efecte cu setări salvate
  autoCrossfade: true, // crossfade în S când suprapui două clipuri pe aceeași pistă
  // liniile de pe clipuri (1.16, ca în Cool Edit Pro): volumul (verde) se vede, panoramarea (albastră) nu, editarea e pornită
  envShowVol: true,
  envShowPan: false,
  envEdit: true,
  startView: 'editor', // la pornire: 'editor' (un singur fișier) sau 'multitrack'
  // aspectul (src/ui/theme.js): tema închisă cu fundalul „Unde” (varianta 3, mov), cerută ca implicită pe 2 nov 2026
  // design 1.8: varianta 2 „Colorat pe piste” (aleasă pe 2 nov 2026): bara ca înainte, undele în culoarea pistei
  appearance: { mode: 'dark', accent: 'violet', bg: 'waves', strength: 85, photo: null, clipColors: 'track' },
  toolbarStyle: 'auto', // 'auto' (iconiță + text), 'labels' (etichete sub iconițe), 'icons' (doar iconițe)
  toolbars: {}, // ordinea și butoanele ascunse, pentru 'editor' și 'multitrack'
  noiseKind: 'pink',
  noisePercent: 30,
  noiseSeconds: 2,
  dtmfDigits: '0721 123 456',
  dtmfToneMs: 120,
  dtmfGapMs: 80,
  dtmfPercent: 50,
  lang: 'en', // limba interfeței (1.14): 'en' sau 'ro'
  taskbarMotion: true, // iconița din bara de activități se mișcă și arată progresul (1.14.2, de probă)
  logoMotion: true, // sigla din antet se mișcă după sunet (1.14.1)
  tutorialRuns: { editor: 0, multitrack: 0 }, // de câte ori s-a deschis singur ghidul cu poze (cel mult 3)
  menuHelp: true, // descrierea care apare lângă meniuri când ții mouse-ul pe un element (1.39)
  welcomeDone: false, // fereastra de bun venit (tema + cum începi) s-a arătat o dată (1.37)
  guideProgress: { editor: [], multitrack: [] }, // paginile ghidului pe care le-ai văzut (după id-ul paginii), pentru capitole (1.37)
};

let cache = null;

export function getSettings() {
  if (cache) return cache;
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    saved = {};
  }
  // 1.8: noul aspect implicit („Unde”). Cine avea încă vechiul implicit (albastru + „Lumini de studio”),
  // neales explicit, trece o singură dată la cel nou; o alegere proprie rămâne neatinsă.
  if (!saved.lookV) {
    const a = saved.appearance;
    if (!a || (a.mode === 'dark' && a.accent === 'blue' && a.bg === 'lights')) saved.appearance = { ...defaults.appearance, photo: (a && a.photo) || null };
    saved.lookV = 2;
  }
  cache = { ...defaults, ...saved };
  return cache;
}

export function setSettings(patch) {
  cache = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(cache));
  } catch {
    /* fără stocare: setările țin doar până la închidere */
  }
  return cache;
}

// ---------- fișiere recente ----------
const RECENT_MAX = 10;

/** kind: 'recentProjects' sau 'recentAudio' */
export function addRecent(kind, path, name) {
  if (!path) return;
  const list = (getSettings()[kind] || []).filter((x) => x.path !== path);
  list.unshift({ path, name: name || path.split(/[\\/]/).pop() });
  setSettings({ [kind]: list.slice(0, RECENT_MAX) });
}

export function removeRecent(kind, path) {
  setSettings({ [kind]: (getSettings()[kind] || []).filter((x) => x.path !== path) });
}
