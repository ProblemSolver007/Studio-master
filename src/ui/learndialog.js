// Fereastra „Învață din fișierele editate” (1.35, macheta D): perechi brut → editat; pentru fiecare, programul află ce
// s-a tăiat (pairalign.js), recunoaște vorbirea din brut (păstrată), găsește locurile (showclean.js) și le pune față în
// față (learn.js). Profilele (de ex. unul pe fiecare emisiune) se țin într-un fișier în folderul programului.
// În interfață nu apare cuvântul „emisiune” (cerut pe 2 nov 2026): se spune „profil” și „înregistrare”.

import { h, toast, modal, confirmBox } from './dom.js';
import { _t, dec } from '../i18n.js';
import { formatTime } from '../audio/util.js';
import * as platform from '../platform.js';
import { decodeAtRate } from '../audio/engine.js';
import { alignPair } from '../audio/pairalign.js';
import { analyzeShow, audioKey, nameKey, envelope, sameEnvelope, rawHints, ASR_RATE } from '../audio/showclean.js';
import { labelItems, addExamples, newProfile, keptFrom, looksUnedited, addEdited, alreadyEdited } from '../audio/learn.js';
import { asrStatus, transcribe, cacheGet, cachePut, asrAvailable } from './asrclient.js';
import { catName } from './showpanel.js';
import { ensureAsrModel, mb } from './asrmodel.js';

const studio = typeof window !== 'undefined' ? window.studio : undefined;
const LS_KEY = 'studio-master.curatare-profiluri';

/** Profilele: {list: [profile], active: id | null}. */
export async function loadProfiles() {
  try {
    if (studio && studio.cleanProfilesGet) {
      const p = await studio.cleanProfilesGet();
      if (p && Array.isArray(p.list)) return p;
    } else {
      const p = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
      if (p && Array.isArray(p.list)) return p;
    }
  } catch {
    /* fișier stricat: o luăm de la capăt */
  }
  return { list: [], active: null };
}

export async function saveProfiles(p) {
  if (studio && studio.cleanProfilesPut) return studio.cleanProfilesPut(p);
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(p));
  } catch {
    /* fără stocare */
  }
  return true;
}

const num1 = (v) => String(Math.round(v * 10) / 10).replace('.', dec());
const num2 = (v) => String(Math.round(v * 100) / 100).replace('.', dec());

/** Sunetul unui fișier la 16 kHz, mono (media canalelor). */
async function mono16(data) {
  const b = await decodeAtRate(data, ASR_RATE);
  const n = b.length;
  if (b.channels.length === 1) return b.channels[0];
  const x = new Float32Array(n);
  for (const c of b.channels) for (let i = 0; i < n; i++) x[i] += c[i] / b.channels.length;
  return x;
}

/** Ce a învățat, în propoziții: [{cat, text}]. */
export function learnedLines(p) {
  const L = p && p.learned;
  if (!L) return [];
  const out = [];
  const ed = L.edited;
  if (L.keepPause != null) out.push({ cat: 'pauza', text: L.minPause != null ? _t('Pauzele mai lungi de {0} s le scurtezi la ~{1} s.', num1(L.minPause), num1(L.keepPause)) : _t('Din pauzele lungi lași ~{0} s.', num1(L.keepPause)) });
  if (ed && ed.files) {
    // fără perechi nu se știe la cât scurtează; se spune doar ce se propune (din cea mai lungă pauză lăsată)
    if (!ed.longest) out.push({ cat: 'pauza', text: _t('Pauze: în fișierele editate nu e nicio pauză de 1 s sau mai lungă, deci propun să scurtezi pauzele de la {0} s în sus.', num1(L.minPause)) });
    else if (L.keepPause != null) out.push({ cat: 'pauza', text: _t('În fișierele editate, cea mai lungă pauză lăsată de tine e de ~{0} s.', num1(ed.longest)) });
    else out.push({ cat: 'pauza', text: _t('Pauze: în fișierele editate, cea mai lungă pauză lăsată de tine e de ~{0} s, deci propun să scurtezi cele mai lungi de {1} s.', num1(ed.longest), num1(L.minPause)) });
  }
  // pauzele scurte (1.43): pe tranșe de lungime, cât lași din ele
  const sb = (L.short || []).filter((b) => b.n >= 3);
  if (sb.length) {
    const range = (b) => (b.hi >= 3.5 ? _t('{0} s în sus', num2(b.lo)) : `${num2(b.lo)}–${num2(b.hi)} s`);
    const part = (b) => (b.rate < 0.5 ? _t('{0}: le lași de obicei', range(b)) : b.keep < 0.05 ? _t('{0}: le scoți de tot ({1} din 10)', range(b), Math.round(b.rate * 10)) : _t('{0}: lași ~{1} s ({2} din 10)', range(b), num2(b.keep), Math.round(b.rate * 10)));
    out.push({ cat: 'scurt', text: _t('Pauzele scurte — {0}.', sb.map(part).join('; ')) });
  }
  for (const [c, s] of Object.entries(L.cats || {})) {
    if (c === 'pauza') continue;
    if (s.n >= 3) {
      const pct = Math.round(s.rate * 100);
      const how = pct >= 90 ? _t('le tai aproape mereu') : pct <= 10 ? _t('le lași aproape mereu') : _t('tai {0} din 10, pe cele mai sigure (peste {1}%)', Math.round(s.rate * 10), Math.round(Math.min(1, s.thr) * 100));
      out.push({ cat: c, text: `${catName(c)}: ${how} (${_t('{0} exemple', s.n)}).` });
    }
    if (s.kept >= 3) out.push({ cat: c, text: `${catName(c)}: ${_t('{0} găsite în fișierele editate și lăsate de tine; le bifez doar când sunt foarte sigur (peste {1}%).', s.kept, Math.round(Math.min(1, s.keptThr) * 100))}` });
  }
  const other = (p.pairs || []).reduce((s, q) => s + ((q.stats && q.stats.other) || 0), 0);
  if (other) out.push({ cat: 'alt', text: _t('Alte tăieturi, pe care încă nu le găsesc singur (de ex. o frază spusă din nou): {0}.', other) });
  return out;
}

/**
 * Vorbirea dintr-un sunet (16 kHz, mono), recunoscută o singură dată și păstrată (după amprentă și după nume). Întoarce
 * cuvintele sau null dacă s-a oprit. `what` = „din brut” / „din fișierul editat”, pentru mesajul de progres.
 */
async function speechOf(x, name, { lang, useGpu, onStep, signal, what }) {
  const key = audioKey(x);
  const env = envelope(x);
  const nk = nameKey(name, x.length / ASR_RATE);
  let cached = await cacheGet(key);
  if (!(cached && cached.words)) {
    const byName = await cacheGet(nk);
    if (byName && sameEnvelope(byName.env, env)) cached = byName; // deja recunoscut în fila „Curățare”
  }
  if (cached && cached.words && cached.lang === lang) return cached.words;
  // modelul lipsește: aceeași fereastră „Descarcă” ca la „Analizează vorbirea” (1.41.2; înainte era doar o eroare)
  const st = await asrStatus();
  if (!st || !st.model || !st.model.ready) {
    const ok = await ensureAsrModel({
      status: st,
      onProgress: (done, total) => onStep(0.25, done ? _t('Descarc modelul de limbă: {0} din {1}', mb(done), mb(total)) : _t('Descarc modelul de limbă…')),
    });
    if (signal && signal.aborted) return null;
    if (!ok) throw new Error(_t('Fără modelul de limbă programul nu poate asculta vorbirea. Apasă din nou „Învață” ca să-l descarci.'));
  }
  const t0 = performance.now();
  const res = await transcribe(x, {
    lang,
    useGpu,
    onProgress: (f, inf) => {
      if (inf && inf.stage === 'prepare') return onStep(0.26, _t('Pregătesc sunetul…'));
      const el = (performance.now() - t0) / 1000;
      const left = f > 0.03 ? (el / f) * (1 - f) : null;
      onStep(0.26 + f * 0.64, left != null ? _t('Recunosc vorbirea {0}: {1}% · mai durează cam {2}', what, Math.round(f * 100), formatTime(left).replace(/\.\d+$/, '')) : _t('Recunosc vorbirea {0}…', what));
    },
  });
  if (!res) return null;
  await cachePut(key, { words: res.words, lang, model: res.model, at: Date.now(), env });
  await cachePut(nk, { words: res.words, lang, model: res.model, at: Date.now(), env });
  return res.words;
}

/**
 * Învață o pereche: {raw, ed} = {name, path, load()}. `onStep(f, text)` pentru progres. Întoarce {profile, stats}.
 * `opts.lang` = limba vorbirii, `opts.useGpu`.
 */
export async function learnPair(profile, raw, ed, { lang = 'ro', useGpu = true, onStep = () => {}, signal } = {}) {
  onStep(0.02, _t('Citesc „{0}”…', raw.name));
  const x = await mono16(await raw.load());
  if (signal && signal.aborted) return null;
  onStep(0.06, _t('Citesc „{0}”…', ed.name));
  const y = await mono16(await ed.load());
  onStep(0.1, _t('Compar brutul cu varianta editată…'));
  const al = await alignPair(x, y, (f) => new Promise((r) => (onStep(0.1 + f * 0.15, _t('Compar brutul cu varianta editată…')), setTimeout(r, 0))));
  if (al.coverage < 0.3) throw new Error(_t('„{0}” nu pare să fie făcută din „{1}” (s-a regăsit doar {2}%).', ed.name, raw.name, Math.round(al.coverage * 100)));
  if (signal && signal.aborted) return null;
  const hints = rawHints(x);
  const added = al.added.reduce((s, c) => s + (c.b - c.a), 0);
  // nimic tăiat: din perechea asta s-ar învăța doar „nu tăia nimic” (de obicei brutul era deja curățat) → nu se învață
  // și nici nu se mai recunoaște vorbirea (ar dura degeaba)
  if (!al.cuts.length) {
    onStep(1, _t('Gata.'));
    return { profile: null, skipped: 'nocut', hints, stats: { cuts: 0, removed: 0, added, byCat: {}, other: 0, rawDur: al.rawDur, edDur: al.edDur, processed: hints.processed } };
  }
  // vorbirea din brut (o singură dată; se păstrează)
  const words = await speechOf(x, raw.name, { lang, useGpu, onStep, signal, what: _t('din brut') });
  if (!words) return null;
  onStep(0.92, _t('Caut locurile din brut și le pun față în față cu ce ai tăiat…'));
  // pauzele se caută de la 1 s, ca să se vadă și de la ce lungime le scurtezi
  const { items } = await analyzeShow(x, words, { minPause: 1, keepPause: 0.8, short: { all: true } }, () => new Promise((r) => setTimeout(r, 0)));
  const L = labelItems(items, al.cuts);
  const byCat = {};
  for (const s of L.samples) if (s.cut) byCat[s.cat] = (byCat[s.cat] || 0) + 1;
  const stats = { cuts: al.cuts.length, removed: al.cuts.reduce((s, c) => s + c.removed, 0), added, byCat, other: L.other.length, rawDur: al.rawDur, edDur: al.edDur, processed: hints.processed };
  const p = addExamples(profile, L, 'pair');
  p.pairs = [...(profile.pairs || []), { raw: raw.name, ed: ed.name, at: Date.now(), stats }];
  onStep(1, _t('Gata.'));
  return { profile: p, stats, hints };
}

/** Starea unei perechi învățate, pe scurt. */
export function pairSummary(s) {
  if (!s) return '';
  const parts = Object.entries(s.byCat || {}).map(([c, n]) => `${n} × ${catName(c).toLowerCase()}`);
  return _t('{0} tăieturi ({1} scos)', s.cuts, formatTime(s.removed).replace(/\.\d+$/, '')) + (parts.length ? ` · ${parts.join(', ')}` : '') + (s.processed ? ` · ${_t('brutul pare deja curățat')}` : '');
}

/**
 * Învață dintr-un fișier GATA EDITAT (fără brut): ce găsește analiza în el e „lăsat”. `ed` = {name, path, load()}.
 * Întoarce {profile, stats, hints} sau {profile: null, skipped: 'dup' | 'raw', ...} dacă nu se învață nimic din el.
 */
export async function learnEdited(profile, ed, { lang = 'ro', useGpu = true, onStep = () => {}, signal } = {}) {
  onStep(0.02, _t('Citesc „{0}”…', ed.name));
  const y = await mono16(await ed.load());
  if (signal && signal.aborted) return null;
  const dur = y.length / ASR_RATE;
  if (alreadyEdited(profile, ed.name, dur)) return { profile: null, skipped: 'dup', stats: { dur } };
  const words = await speechOf(y, ed.name, { lang, useGpu, onStep, signal, what: _t('din fișierul editat') });
  if (!words) return null;
  onStep(0.92, _t('Caut locurile din fișier, ca să știu ce lași în pace…'));
  // pauzele se caută de la 1 s, ca să se vadă cea mai lungă pauză lăsată
  const { items } = await analyzeShow(y, words, { minPause: 1, keepPause: 0.8, short: { off: true } }, () => new Promise((r) => setTimeout(r, 0)));
  const k = keptFrom(items);
  const stats = { kept: k.samples.length, byCat: k.byCat, longest: k.longest, dur };
  // un fișier cu pauze lungi pare brut: din el n-ar ieși „ce lași”, ci „lași tot”
  if (looksUnedited(k)) return { profile: null, skipped: 'raw', stats: { ...stats, longPauses: k.longPauses } };
  const p = addEdited(profile, { name: ed.name, dur, samples: k.samples, longest: k.longest, stats });
  onStep(1, _t('Gata.'));
  return { profile: p, stats };
}

/** Un fișier editat învățat, pe scurt. */
export function edSummary(s) {
  if (!s) return '';
  const parts = Object.entries(s.byCat || {}).map(([c, n]) => `${n} × ${catName(c).toLowerCase()}`);
  return _t('{0} locuri lăsate', s.kept) + (parts.length ? ` (${parts.join(', ')})` : '') + ` · ${s.longest ? _t('cea mai lungă pauză lăsată: {0} s', num1(s.longest)) : _t('nicio pauză de la 1 s în sus')}`;
}

/** De ce nu s-a învățat nimic dintr-un fișier editat. */
export function edSkipText(res) {
  if (res.skipped === 'dup') return _t('Fișierul ăsta e deja învățat în profil.');
  return _t('Fișierul are {0} pauze de peste 3 s: pare brut, nu editat. N-am învățat nimic din el. Pune-l la „Perechi: brut → editat”, împreună cu varianta lui editată.', res.stats.longPauses);
}

/** De ce nu s-a învățat nimic dintr-o pereche fără tăieturi (cu semnele de brut deja curățat, dacă sunt). */
export function noCutText(stats, hints) {
  const t =
    stats.added >= 1
      ? _t('Nimic tăiat: în varianta editată e tot brutul, doar cu {0} adăugat (muzică, introducere). N-am învățat nimic din perechea asta, ca să nu învăț „nu tăia nimic”.', formatTime(stats.added).replace(/\.\d+$/, ''))
      : _t('Nimic tăiat: varianta editată e aceeași înregistrare ca brutul. N-am învățat nimic din perechea asta, ca să nu învăț „nu tăia nimic”.');
  if (!hints || !hints.processed) return t;
  return `${t} ${_t('Iar brutul pare deja curățat: nicio pauză mai lungă de {0} s și liniște perfectă între fraze. Pune înregistrarea de dinainte de orice prelucrare.', num1(hints.longestPause))}`;
}

/** Fereastra. `cleaner` = app.clean (pentru profilul ales și reîmprospătarea filei). */
export async function learnDialog(cleaner) {
  if (!asrAvailable()) return toast(_t('Recunoașterea vorbirii merge doar în programul instalat.'), 'error', 4000);
  let store = await loadProfiles();
  let prof = store.list.find((p) => p.id === store.active) || store.list[0] || null;
  const nameIn = h('input', { class: 'input', 'data-role': 'ln-name', placeholder: _t('de ex. „Duminica la radio”'), value: prof ? prof.name : '' });
  const profSel = h('select', { class: 'input', 'data-role': 'ln-profile' });
  const pairsBox = h('div', { class: 'ln-pairs', 'data-role': 'ln-pairs' });
  const learnedBox = h('div', { class: 'ln-learned', 'data-role': 'ln-learned' });
  const status = h('div', { class: 'ln-status', 'data-role': 'ln-status' });
  const bar = h('div', { class: 'sc-progress', hidden: true }, h('i'));
  const pending = []; // perechile adăugate acum, încă neînvățate: {raw, ed, state, text}
  const pendingEd = []; // fișierele gata editate adăugate acum, încă neînvățate: {ed, state, text}
  let mode = 'pairs'; // 'pairs' = perechi brut → editat; 'edited' = doar fișiere editate (1.40)
  const tabPairs = h('button', { type: 'button', class: 'btn small', role: 'tab', 'data-role': 'ln-tab-pairs' }, _t('Perechi: brut → editat'));
  const tabEd = h('button', { type: 'button', class: 'btn small', role: 'tab', 'data-role': 'ln-tab-edited' }, _t('Doar fișiere editate'));
  const tabs = h('div', { class: 'ln-tabs', role: 'tablist' }, tabPairs, tabEd);
  const noteEl = h('p', { class: 'muted ln-note' });
  let busy = false;
  let ctrl = null;
  const save = async () => {
    if (prof) {
      const i = store.list.findIndex((p) => p.id === prof.id);
      if (i >= 0) store.list[i] = prof;
      else store.list.push(prof);
      store.active = prof.id;
    }
    await saveProfiles(store);
    if (cleaner) cleaner.profilesChanged(store);
  };
  const pairRows = () => {
    const rows = [];
    for (const q of (prof && prof.pairs) || [])
      rows.push(h('div', { class: 'ln-pair done' }, h('span', { class: 'ln-f' }, '🎙 ', q.raw), h('span', {}, '→'), h('span', { class: 'ln-f' }, '📻 ', q.ed), h('span', { class: 'ln-st ok' }, `✓ ${pairSummary(q.stats)}`)));
    for (const q of pending) {
      const del = h('button', { type: 'button', class: 'btn small icon-only', title: _t('Scoate perechea'), 'data-role': 'ln-del' }, '✕');
      del.disabled = busy;
      del.addEventListener('click', () => {
        pending.splice(pending.indexOf(q), 1);
        render();
      });
      let edCell;
      if (q.ed) edCell = h('span', { class: 'ln-f' }, '📻 ', q.ed.name);
      else {
        const b = h('button', { type: 'button', class: 'btn small primary', 'data-role': 'ln-pick-ed' }, _t('Alege varianta editată…'));
        b.addEventListener('click', () => pickEdited(q));
        edCell = h('span', { class: 'ln-f' }, b);
      }
      rows.push(h('div', { class: `ln-pair ${q.state}` }, h('span', { class: 'ln-f' }, '🎙 ', q.raw.name), h('span', {}, '→'), edCell, h('span', { class: `ln-st ${q.state === 'error' ? 'err' : q.state === 'warn' ? 'warn' : ''}` }, q.text), q.state === 'new' || q.state === 'need' || q.state === 'warn' ? del : null));
    }
    if (!rows.length) rows.push(h('p', { class: 'muted' }, _t('Nicio pereche încă. Adaugă o înregistrare brută și varianta ei editată (de la tine, din alt program sau cea care s-a difuzat).')));
    return rows;
  };
  const edRows = () => {
    const rows = [];
    for (const q of (prof && prof.edited) || []) rows.push(h('div', { class: 'ln-pair ln-ed done' }, h('span', { class: 'ln-f' }, '📻 ', q.name), h('span', { class: 'ln-st ok' }, `✓ ${edSummary(q.stats)}`)));
    for (const q of pendingEd) {
      const del = h('button', { type: 'button', class: 'btn small icon-only', title: _t('Scoate fișierul'), 'data-role': 'ln-del' }, '✕');
      del.disabled = busy;
      del.addEventListener('click', () => {
        pendingEd.splice(pendingEd.indexOf(q), 1);
        render();
      });
      rows.push(h('div', { class: `ln-pair ln-ed ${q.state}` }, h('span', { class: 'ln-f' }, '📻 ', q.ed.name), h('span', { class: `ln-st ${q.state === 'error' ? 'err' : q.state === 'warn' ? 'warn' : ''}` }, q.text), q.state === 'new' || q.state === 'warn' || q.state === 'error' ? del : null));
    }
    if (!rows.length) rows.push(h('p', { class: 'muted' }, _t('Niciun fișier încă. Adaugă fișiere gata editate (cele difuzate sau cele pe care le-ai terminat), mai multe deodată dacă vrei.')));
    return rows;
  };
  const render = () => {
    profSel.replaceChildren(...store.list.map((p) => h('option', { value: p.id }, p.name)), h('option', { value: '__new' }, _t('+ Profil nou…')));
    profSel.value = prof ? prof.id : '__new';
    nameIn.value = prof ? prof.name : nameIn.value;
    const rows = mode === 'edited' ? edRows() : pairRows();
    pairsBox.replaceChildren(...rows);
    for (const [t, m] of [[tabPairs, 'pairs'], [tabEd, 'edited']]) {
      t.classList.toggle('primary', mode === m);
      t.setAttribute('aria-selected', String(mode === m));
      t.disabled = busy;
    }
    addBtn.hidden = mode !== 'pairs';
    addEdBtn.hidden = mode !== 'edited';
    noteEl.textContent = mode === 'edited' ? _t('Din fișiere gata editate programul învață ce să lase în pace, nu ce să taie. Perechile brut → editat rămân cea mai bună școală. Totul rămâne pe calculatorul tău.') : _t('Totul rămâne pe calculatorul tău. Muzica, cortinele și jingle-urile puse în varianta editată sunt recunoscute și sărite.');
    const lines = learnedLines(prof);
    learnedBox.replaceChildren(
      h('h4', {}, _t('Ce a învățat până acum')),
      lines.length ? h('div', { class: 'ln-lines' }, ...lines.map((l) => h('div', {}, h('span', { class: 'sc-dot', style: { background: CATCOL[l.cat] || '#9aa3ad' } }), h('span', {}, l.text)))) : h('p', { class: 'muted' }, _t('Încă nimic. Programul învață din fiecare pereche și din ce alegi tu („taie” / „lasă”) în fila „Curățare”.')),
      ...(prof && prof.choices ? [h('p', { class: 'muted' }, _t('Și din {0} curățări făcute de tine aici.', prof.choices))] : []),
    );
  };
  const CATCOL = { pauza: '#4aa8ff', ezit: '#ffd84a', rep: '#ff9a3d', tuse: '#c77dff', buf: '#ff5a5a', alt: '#9aa3ad' };
  profSel.addEventListener('change', () => {
    if (profSel.value === '__new') {
      prof = null;
      nameIn.value = '';
      nameIn.focus();
    } else prof = store.list.find((p) => p.id === profSel.value) || null;
    render();
  });
  nameIn.addEventListener('change', async () => {
    const name = nameIn.value.trim();
    if (!name) return;
    if (prof) prof = { ...prof, name };
    else prof = newProfile(name);
    await save();
    render();
  });
  const ensureProfile = async () => {
    if (prof) return prof;
    const name = nameIn.value.trim() || _t('Profilul meu');
    prof = newProfile(name);
    await save();
    return prof;
  };
  // perechea, în doi pași (două butoane, două dialoguri): întâi brutul, apoi varianta editată
  const addPair = async () => {
    toast(_t('Alege înregistrarea brută (cum a ieșit de la microfon).'), 'info', 3000);
    const [raw] = await platform.pickAudioRefs();
    if (!raw) return;
    pending.push({ raw, ed: null, state: 'need', text: '' });
    render();
  };
  const pickEdited = async (q) => {
    const [ed] = await platform.pickAudioRefs();
    if (!ed) return;
    q.ed = ed;
    q.state = 'new';
    q.text = _t('de învățat');
    render();
  };
  const runPairs = async () => {
    if (busy) return;
    const todo = pending.filter((q) => q.state === 'new' || q.state === 'error');
    if (!todo.length) return toast(_t('Adaugă întâi o pereche (brut → editat).'), 'info', 3000);
    await ensureProfile();
    busy = true;
    ctrl = new AbortController();
    bar.hidden = false;
    const c = cleaner ? cleaner.cfg : { lang: 'ro', gpu: true };
    for (const q of todo) {
      q.state = 'run';
      try {
        const res = await learnPair(prof, q.raw, q.ed, {
          lang: c.lang,
          useGpu: c.gpu,
          signal: ctrl.signal,
          onStep: (f, text) => {
            q.text = text;
            bar.firstChild.style.width = `${Math.round(f * 100)}%`;
            status.textContent = `${q.raw.name}: ${text}`;
            render();
          },
        });
        if (!res) {
          q.state = 'new';
          q.text = _t('oprit');
          break;
        }
        if (res.skipped) {
          q.state = 'warn';
          q.text = noCutText(res.stats, res.hints);
          render();
          continue;
        }
        prof = res.profile;
        pending.splice(pending.indexOf(q), 1);
        await save();
      } catch (e) {
        q.state = 'error';
        q.text = String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      }
      render();
    }
    busy = false;
    bar.hidden = true;
    status.textContent = '';
    render();
  };
  const addEd = async () => {
    const refs = await platform.pickAudioRefs();
    for (const ed of refs) if (!pendingEd.some((q) => q.ed.name === ed.name && q.ed.path === ed.path)) pendingEd.push({ ed, state: 'new', text: _t('de învățat') });
    render();
  };
  const runEd = async () => {
    if (busy) return;
    const todo = pendingEd.filter((q) => q.state === 'new' || q.state === 'error');
    if (!todo.length) return toast(_t('Adaugă întâi un fișier editat.'), 'info', 3000);
    await ensureProfile();
    busy = true;
    ctrl = new AbortController();
    bar.hidden = false;
    const c = cleaner ? cleaner.cfg : { lang: 'ro', gpu: true };
    for (const q of todo) {
      q.state = 'run';
      try {
        const res = await learnEdited(prof, q.ed, {
          lang: c.lang,
          useGpu: c.gpu,
          signal: ctrl.signal,
          onStep: (f, text) => {
            q.text = text;
            bar.firstChild.style.width = `${Math.round(f * 100)}%`;
            status.textContent = `${q.ed.name}: ${text}`;
            render();
          },
        });
        if (!res) {
          q.state = 'new';
          q.text = _t('oprit');
          break;
        }
        if (res.skipped) {
          q.state = 'warn';
          q.text = edSkipText(res);
          render();
          continue;
        }
        prof = res.profile;
        pendingEd.splice(pendingEd.indexOf(q), 1);
        await save();
      } catch (e) {
        q.state = 'error';
        q.text = String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
      }
      render();
    }
    busy = false;
    bar.hidden = true;
    status.textContent = '';
    render();
  };
  const run = () => (mode === 'edited' ? runEd() : runPairs());
  const setMode = (m) => {
    if (busy || mode === m) return;
    mode = m;
    render();
  };
  tabPairs.addEventListener('click', () => setMode('pairs'));
  tabEd.addEventListener('click', () => setMode('edited'));
  const addBtn = h('button', { type: 'button', class: 'btn', 'data-role': 'ln-add' }, _t('+ Adaugă o pereche…'));
  addBtn.addEventListener('click', addPair);
  const addEdBtn = h('button', { type: 'button', class: 'btn', 'data-role': 'ln-add-ed' }, _t('+ Adaugă fișiere editate…'));
  addEdBtn.addEventListener('click', addEd);
  render();
  await modal({
    title: _t('Învață din fișierele editate'),
    className: 'learn-modal',
    wide: true,
    body: h(
      'div',
      { class: 'form' },
      tabs,
      h('div', { class: 'ln-head' }, h('label', {}, _t('Profilul'), profSel), h('label', {}, _t('Numele'), nameIn)),
      pairsBox,
      h('div', { class: 'ln-tools' }, addBtn, addEdBtn),
      bar,
      status,
      learnedBox,
      noteEl,
    ),
    onKey: (e) => {
      if (busy && e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    buttons: [
      {
        label: _t('Uită tot'),
        left: true,
        danger: true,
        role: 'ln-forget',
        action: async () => {
          if (!prof || busy) return;
          if (!(await confirmBox(_t('Uită tot'), _t('Profilul „{0}” uită tot ce a învățat (perechile, fișierele editate și alegerile). Fișierele tale nu se schimbă.', prof.name), _t('Uită'), _t('Renunță'), true))) return;
          prof = { ...newProfile(prof.name), id: prof.id };
          await save();
          render();
        },
      },
      { label: _t('Închide'), value: 'close', role: 'ln-close', validate: () => (busy ? (ctrl.abort(), cleaner && cleaner.cancel(), false) : true) },
      { label: _t('Învață'), primary: true, role: 'ln-run', action: () => run() },
    ],
  });
  return prof;
}
