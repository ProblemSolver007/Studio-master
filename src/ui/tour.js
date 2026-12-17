// Turul pe program (1.37, „Arată-mi pe program” din ghid): un spot luminează pe rând butoanele adevărate, cu o explicație
// lângă fiecare; „Înainte” trece la următorul. Pașii sunt: { key } (un buton cu data-action: textul vine din catalogul
// „Ce face?”) sau { sel, title, text } (o zonă oarecare). Un pas a cărui țintă nu se vede e sărit.

import { h, toast } from './dom.js';
import { _t } from '../i18n.js';
import { helpFor } from './helpcatalog.js';

const ED = '.view-ed';
const MT = '.view-mt';

const keys = (...k) => k.map((key) => ({ key }));
/** Pași care cer întâi o filă din bara din stânga (tab) și, opțional, o zonă „Setări” deschisă (open). */
const inTab = (tab, ...k) => k.map((key) => ({ key, tab }));
const inSettings = (tab, open, ...k) => k.map((key) => ({ key, tab, open }));
/** Pași în panoul cu efectele primei piste (se deschide singur). */
const inFxPanel = (...k) => k.map((key) => ({ key, panel: 'fx' }));
/** Pași „opționali”: există doar uneori (fila Pluginuri, doar unde merge gazda lor; locurile găsite, doar după analiză). Dacă n-au țintă, nu se numără. */
const opt = (steps) => steps.map((st) => ({ ...st, opt: true }));

/** Pași în fereastra Ducking (se deschide singură, pe prima pistă; se închide când turul trece la un pas din afara ei). */
const inDuck = (...k) => k.map((key) => ({ key, dialog: 'duck' }));

/** Legăturile cu aplicația (puse din src/app.js): orgTab(id) arată o filă din bara din stânga; trackPanel('fx') deschide panoul de efecte al primei piste; dialog(nume) deschide / închide o fereastră a turului. */
let hooks = {};
export function setTourHooks(x) {
  hooks = { ...hooks, ...x };
}

/** Tururile, după id-ul paginii din ghid. view = unde trebuie să fii; needs: 'file' = să fie un fișier deschis în Editor. */
export const TOURS = {
  'ed-scurt': {
    view: 'editor',
    needs: 'file',
    steps: [
      { sel: `${ED} .toolbar`, title: _t('Bara de unelte'), text: _t('Fișiere, tăiere și lipire, efecte, analiză. Ține mouse-ul pe un buton ca să vezi ce face, sau apasă Shift+F1 și apoi butonul.') },
      { sel: `${ED} .overview`, title: _t('Tot fișierul, în mic'), text: _t('Dreptunghiul galben e bucata pe care o vezi mare dedesubt. Click oriunde ca să sari acolo.') },
      { sel: `${ED} .ed-wave`, title: _t('Unda'), text: _t('Click = muți cursorul · tragi cu mouse-ul = selectezi · rotița = zoom · Shift + rotița = derulezi.') },
      { sel: `${ED} .transport-panel .tp-transport`, title: _t('Redare și înregistrare'), text: _t('Stop, Redă, Înregistrează, Repetă, începutul și sfârșitul, viteza.') },
      { sel: `${ED} .transport-panel .tp-clock`, title: _t('Ceasul'), text: _t('Unde e cursorul. În dreapta lui, TOTAL = cât durează tot fișierul; se schimbă imediat după fiecare tăiere.') },
      { sel: `${ED} .transport-panel .range-grid`, title: _t('Selecția în cifre'), text: _t('Început, sfârșit și durată. Poți scrie timpii de mână, apoi Enter.') },
      { sel: `.organizer`, title: _t('Bara din stânga'), text: _t('Fișierele deschise, efectele, favoritele, pluginurile și curățarea vorbirii.') },
      ...keys('settings', 'help'),
    ],
  },
  'ed-fisiere': { view: 'editor', needs: 'file', steps: keys('ed-open', 'ed-recent', 'ed-docs', 'ed-quicksave', 'ed-save', 'ed-send', 'ed-undo', 'ed-redo') },
  'ed-redare': {
    view: 'editor',
    needs: 'file',
    steps: keys('ed-stop', 'ed-play', 'ed-pause', 'ed-rec', 'ed-loop', 'ed-monitor', 'ed-home', 'ed-rew', 'ed-ff', 'ed-end', 'ed-speed', 'ed-zoomin', 'ed-zoomout', 'ed-zoomsel', 'ed-fit', 'ed-vzoomin'),
  },
  'ed-selectie': {
    view: 'editor',
    needs: 'file',
    steps: [
      { sel: `${ED} .ed-wave`, title: _t('Trage pe undă ca să selectezi'), text: _t('Bucata selectată se luminează. Play redă doar selecția; Shift + click mută marginea cea mai apropiată; click simplu renunță la selecție.') },
      { sel: `${ED} .transport-panel .range-grid`, title: _t('Selecția în cifre'), text: _t('Aici vezi început, sfârșit și durată, și le poți scrie de mână.') },
      ...keys('ed-markers', 'ed-zoomsel'),
    ],
  },
  'ed-taiere': { view: 'editor', needs: 'file', steps: keys('ed-cut', 'ed-copy', 'ed-paste', 'ed-mixpaste', 'ed-clip', 'ed-delete', 'ed-silence', 'ed-trim', 'ed-gen-silence') },
  'ed-efecte': { view: 'editor', needs: 'file', steps: keys('ed-fx', 'ed-amp', 'ed-normalize', 'ed-fadein', 'ed-fadeout') },
  'ed-unelte': { view: 'editor', needs: 'file', steps: keys('ed-stats', 'ed-spectral', 'ed-freq', 'ed-problems', 'ed-markers') },
  'ed-bara': {
    view: 'editor',
    needs: 'file',
    steps: [
      ...inTab('files', 'org-tab-files', 'org-open', 'org-send', 'org-close', 'org-sort'),
      ...inTab('effects', 'org-tab-effects'),
      ...inTab('favorites', 'org-tab-favorites', 'org-fav-manage'),
      ...opt(inTab('plugins', 'org-tab-plugins', 'pl-rescan', 'pl-where')),
      ...inTab('show', 'org-tab-show'),
      ...keys('org-collapse'),
    ],
  },
  'ed-curatare': {
    view: 'editor',
    needs: 'file',
    steps: [
      ...inTab('show', 'org-tab-show', 'sc-profile', 'sc-learn', 'sc-analyze'),
      ...inSettings('show', 'details.sc-settings', 'sc-settings', 'sc-minpause', 'sc-keep', 'sc-shortmin', 'sc-lang', 'sc-gpu'),
      ...inTab('show', 'sc-apply'),
      ...opt([...inTab('show', 'sc-on'), ...keys('scm-listen', 'scm-after', 'scm-cut', 'scm-keep', 'scm-prev', 'scm-next')]),
    ],
  },
  'mt-bara': {
    view: 'multitrack',
    steps: [...inTab('files', 'org-tab-files', 'org-import', 'org-place', 'org-edit', 'org-remove', 'org-sort'), ...inTab('effects', 'org-tab-effects'), ...inTab('favorites', 'org-tab-favorites'), ...opt(inTab('plugins', 'org-tab-plugins')), ...inTab('video', 'org-tab-video', 'video-add'), ...keys('org-collapse')],
  },
  'mt-pista': {
    view: 'multitrack',
    needs: 'track',
    steps: [
      ...keys('trk-dot', 'trk-mute', 'trk-solo', 'trk-arm', 'duck', 'eq', 'fx', 'track-vol', 'trk-pan', 'trk-del'),
      ...inFxPanel('fx-add', 'fx-mix', 'fx-out', 'fx-send-add', 'fx-close'),
    ],
  },
  // Pluginurile LV2 există doar unde merge gazda lor: toți pașii sunt opționali (fără ei, turul spune că nu are ce arăta)
  'ed-pluginuri': {
    view: 'editor',
    needs: 'file',
    steps: opt([
      ...inTab('plugins', 'org-tab-plugins'),
      { sel: '[data-role="pl-search"]', title: _t('Căutarea'), text: _t('Scrii o bucată din nume sau din fel („comp”, „reverb”) și lista se scurtează pe loc.'), tab: 'plugins' },
      { sel: '[data-role="lv-chips"]', title: _t('Felurile'), text: _t('Click pe un fel arată doar pluginurile lui; ★ = doar cele cu stea. Cifra spune câte sunt în fiecare fel.'), tab: 'plugins' },
      { sel: '[data-role="lv-list"]', title: _t('Lista pluginurilor'), text: _t('Dublu-click (sau Enter) pe un plugin deschide fereastra lui, cu „Ascultă” și „Aplică”. Cele care nu merg aici au ⚠ și motivul.'), tab: 'plugins' },
      ...inTab('plugins', 'lv-star', 'pl-rescan', 'pl-where'),
    ]),
  },
  'mt-pluginuri': {
    view: 'multitrack',
    needs: 'track',
    steps: opt([
      ...inTab('plugins', 'org-tab-plugins'),
      { sel: '[data-role="lv-list"]', title: _t('Trage un plugin pe o pistă'), text: _t('Cu mouse-ul, pe pista dorită; sau alegi pista și dai dublu-click pe plugin. Se deschide fereastra lui, cu „Ascultă” și „Pune pe pistă”.'), tab: 'plugins' },
      ...inTab('plugins', 'lv-star', 'pl-rescan'),
      ...inFxPanel('fx-add', 'fx-open', 'fx-power', 'fx-gear', 'fx-remove'),
    ]),
  },
  'mt-film': {
    view: 'multitrack',
    steps: [
      ...inTab('video', 'org-tab-video', 'video-add'),
      ...keys('mt-video', 'mt-sync'),
      ...opt(keys('midi-channels', 'midi-out', 'midi-summary')), // doar după ce ai pus un fișier MIDI pe o pistă
    ],
  },
  'mt-ducking': {
    view: 'multitrack',
    needs: 'tracks2',
    steps: [
      ...keys('duck'),
      ...inDuck('duck-key', 'duck-preset', 'duck-depthDb', 'duck-thresholdDb', 'duck-attackMs', 'duck-releaseMs', 'duck-holdMs', 'duck-bake', 'duck-apply'),
    ],
  },
  'mt-clipuri': { view: 'multitrack', steps: keys('mt-split', 'mt-delete', 'mt-normalize', 'mt-markers', 'mt-undo', 'mt-redo') },
  'mt-scurt': {
    view: 'multitrack',
    steps: [
      ...keys('mt-new', 'mt-open', 'mt-save', 'mt-import', 'mt-add-track', 'mt-video'),
      { sel: `${MT} .lanes-canvas, ${MT} .empty-state`, title: _t('Pistele'), text: _t('Fiecare pistă e un rând; clipurile (sunetele) se trag, se taie și se pun unde vrei.') },
      ...keys('mt-split', 'mt-mixdown', 'mt-export'),
    ],
  },
  'mt-redare': { view: 'multitrack', steps: keys('mt-stop', 'mt-play', 'mt-pause', 'mt-rec', 'mt-loop', 'mt-metronome', 'mt-tempo', 'mt-speed', 'mt-zoomin', 'mt-fit') },
  'mt-volum': { view: 'multitrack', steps: keys('mt-env-vol', 'mt-env-pan', 'mt-env-edit', 'master-vol') },
  'mt-export': { view: 'multitrack', steps: keys('mt-mixdown', 'mt-export', 'mt-save') },
};

/** Pasul ca {sel, title, text}: cheia din catalog devine selector și text. */
export function resolveStep(st) {
  if (st.key) {
    const e = helpFor(st.key);
    return { sel: `[data-action="${st.key}"], [data-role="${st.key}"]`, title: e ? e.n : st.key, text: e ? `${e.d} ${e.u}` : '', hint: e && e.k ? e.k : '', tab: st.tab, open: st.open, panel: st.panel, dialog: st.dialog, opt: st.opt };
  }
  return st;
}

const visible = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden';
};

/**
 * Pornește turul. `spec` = un element din TOURS. Întoarce o promisiune care se rezolvă la sfârșit sau la închidere.
 */
export function startTour(spec, { onEnd = null } = {}) {
  let steps = spec.steps.map(resolveStep);
  const block = h('div', { class: 'tr-block' }); // în timpul turului, click-urile nu ajung la program
  const spot = h('div', { class: 'tr-spot', 'data-role': 'tr-spot' });
  const ring = h('div', { class: 'tr-ring' });
  const bubble = h('div', { class: 'tr-bubble', role: 'dialog', 'aria-live': 'polite', 'data-role': 'tr-bubble' });
  document.body.append(block, spot, ring, bubble);
  document.body.classList.add('touring');
  let i = -1;
  let dir = 1;
  let ended = false;

  // zonele „Setări” deschise de tur se închid la sfârșit
  const opened = new Set();
  // înainte să caut ținta, aduc ecranul în starea pasului: fila din bara din stânga, setările deschise, panoul pistei
  const reveal = (st) => {
    if (hooks.dialog) hooks.dialog(st.dialog || null); // fereastra Ducking se deschide la pașii ei și se închide la ceilalți
    if (st.tab && hooks.orgTab) hooks.orgTab(st.tab);
    if (st.panel && hooks.trackPanel) hooks.trackPanel(st.panel);
    if (st.open) {
      for (const d of document.querySelectorAll(st.open)) {
        if (d.open || !visible(d)) continue;
        d.open = true;
        opened.add(d);
      }
    }
  };
  // prima țintă vizibilă (selectorul poate avea variante, de ex. unda sau, fără piste, ecranul gol)
  const find = (st) => {
    reveal(st);
    return [...document.querySelectorAll(st.sel)].find(visible) || null;
  };
  const end = (finished) => {
    if (ended) return;
    ended = true;
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
    for (const e of [block, spot, ring, bubble]) e.remove();
    for (const d of opened) d.open = false;
    if (hooks.dialog) hooks.dialog(null);
    document.body.classList.remove('touring');
    if (onEnd) onEnd(finished);
  };
  const go = (n) => {
    // sare peste pașii fără țintă vizibilă
    let k = n;
    while (k >= 0 && k < steps.length && !find(steps[k])) k += dir;
    if (k < 0) k = i < 0 ? 0 : i;
    if (k >= steps.length) return end(true);
    i = k;
    render();
  };
  const place = () => {
    if (ended || i < 0) return;
    const st = steps[i];
    const el = find(st);
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pad = 6;
    const box = { left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.height + pad * 2 };
    for (const t of [spot, ring]) Object.assign(t.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    const bw = Math.min(360, window.innerWidth - 24);
    bubble.style.width = `${bw}px`;
    const bh = bubble.getBoundingClientRect().height;
    let top = r.bottom + 16;
    if (top + bh > window.innerHeight - 12) top = r.top - bh - 16;
    if (top < 12) top = Math.max(12, Math.min(window.innerHeight - bh - 12, r.top + r.height / 2 - bh / 2));
    // dacă ținta e foarte mare (unda), cardul stă în ea, la mijloc
    if (r.height > window.innerHeight * 0.45) top = Math.max(12, Math.min(window.innerHeight - bh - 12, r.top + r.height / 2 - bh / 2));
    const left = Math.max(12, Math.min(window.innerWidth - bw - 12, r.left + r.width / 2 - bw / 2));
    Object.assign(bubble.style, { left: `${left}px`, top: `${top}px` });
  };
  const render = () => {
    const st = steps[i];
    const last = i === steps.length - 1;
    const btn = (label, role, fn, primary) => {
      const b = h('button', { type: 'button', class: `btn tr-b ${primary ? 'primary' : ''}`, 'data-role': role }, label);
      b.addEventListener('click', fn);
      return b;
    };
    const rows = [
      h('div', { class: 'tr-st' }, _t('Pasul {0} din {1}', i + 1, steps.length)),
      h('b', { class: 'tr-t' }, st.title),
      h('p', { class: 'tr-x' }, st.text || ''),
      st.hint ? h('p', { class: 'tr-k' }, h('span', { class: 'hm-k' }, st.hint)) : null,
      h(
        'div',
        { class: 'tr-bt' },
        btn(_t('Închide turul'), 'tr-close', () => end(false)),
        btn(_t('Înapoi'), 'tr-back', () => {
          dir = -1;
          go(i - 1);
        }),
        btn(last ? _t('Gata') : _t('Înainte'), 'tr-next', () => {
          dir = 1;
          go(i + 1);
        }, true),
      ),
    ];
    bubble.replaceChildren(...rows.filter(Boolean)); // replaceChildren(null) ar scrie „null”
    bubble.dataset.step = String(i);
    const el = find(st);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    place();
    requestAnimationFrame(place);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      end(false);
    } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      dir = 1;
      go(i + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      dir = -1;
      go(i - 1);
    }
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', place);
  // pașii opționali fără țintă nu se numără (altfel ar scrie „Pasul 3 din 15” la un tur cu 12 pași)
  steps = steps.filter((st) => !st.opt || find(st));
  if (!steps.length) {
    toast(_t('Pentru pagina asta nu am ce arăta acum pe program (de exemplu, pluginurile LV2 nu merg pe acest calculator).'), 'info', 6000);
    end(false);
    return { end: () => {}, steps };
  }
  dir = 1;
  go(0);
  return {
    end: () => end(false),
    get steps() {
      return steps;
    },
  };
}
