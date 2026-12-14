// Bara din stânga (1.14), ca „Organizer”-ul editoarelor audio clasice: filele Fișiere / Efecte / Favorite.
//  - Fișiere: în Editor, fișierele deschise; în Multitrack, fișierele proiectului (și cele încă nefolosite).
//    Fișierele trase din Dolphin peste bară se adaugă în listă; trase oriunde altundeva merg ca înainte.
//    În Multitrack, un rând se trage cu mouse-ul pe o pistă (devine clip acolo).
//  - Efecte: tot meniul Efecte, ca listă (dublu-click = efectul pe selecție, în Editor).
//  - Favorite: efectele salvate cu setările lor.
//  - Pluginuri (1.36, varianta C): pluginurile LV2 găsite pe calculator, cu căutare, felul lor și stele; dublu-click
//    = fereastra pluginului (Editor) sau efect pe pistă (Multitrack); în Multitrack se trag și pe o pistă.
// O singură bară, mutată în partea afișată (App.showView); lățimea, fila și starea se țin minte în setări.

import { h, icon, toast, confirmBox, showMenu, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { favoritesDialog } from './editdialogs.js';
import { formatTime } from '../audio/util.js';
import * as platform from '../platform.js';
import { _t, dec } from '../i18n.js';
import { lv2Kind } from '../audio/fx/lv2.js';

export const SOURCE_MIME = 'application/x-studio-master-source';
export const PLUGIN_MIME = 'application/x-studio-master-lv2';
const MIN_W = 180;
const MAX_W = 480;

const fmtRate = (sr) => (sr % 1000 ? `${(sr / 1000).toFixed(1).replace('.', dec())} kHz` : `${sr / 1000} kHz`);
const fmtCh = (n) => (n === 1 ? 'mono' : n === 2 ? 'stereo' : _t("{0} canale", n));

export class Organizer {
  constructor(app) {
    this.app = app;
    const s = { open: true, width: 250, tab: 'files', sort: 'added', fullPaths: false, ...(getSettings().organizer || {}) };
    this.state = s;
    this.view = 'editor';
    this.selected = null; // id-ul rândului ales (doc sau sursă)
    this.keys = { files: '', effects: '', favorites: '', plugins: '' };
    this.plKind = 'all'; // felul ales în fila Pluginuri („all”, „star” sau dyn / eq / space…)
    this.openGroups = new Set([_t('Amplitudine')]);

    // `short` (1.36): numele scurt, arătat când bara e îngustă (cu fila „Pluginuri” sunt 5 file); cel lung, în titlu
    const tab = (id, label, short = null) => {
      const b = h('button', { class: 'org-tab', role: 'tab', type: 'button', 'data-tab': id, 'data-role': `org-tab-${id}`, title: label }, short ? [h('span', { class: 't-long' }, label), h('span', { class: 't-short' }, short)] : label);
      b.addEventListener('click', () => this.setTab(id));
      return b;
    };
    // fila „Video” (1.30, varianta C): doar în Multitrack, cu imaginea filmului proiectului
    this.videoTab = tab('video', _t('Video'));
    // fila „Curățare” (1.34, varianta B; în interfață nu apare cuvântul „emisiune”, cerut pe 2 nov): doar în Editor, curățarea emisiunii (recunoașterea vorbirii)
    this.showTab = tab('show', _t('Curățare'), _t('Curăț.'));
    // fila „Pluginuri” (1.36, varianta C): doar unde merge gazda pluginurilor (programul instalat, pe Linux)
    this.pluginsTab = tab('plugins', _t('Pluginuri'));
    this.tabs = h('div', { class: 'org-tabs', role: 'tablist' }, tab('files', _t('Fișiere')), tab('effects', _t('Efecte')), tab('favorites', _t('Favorite'), _t('Fav.')), this.pluginsTab, this.videoTab, this.showTab);
    const collapse = h('button', { class: 'org-collapse', type: 'button', title: _t('Ascunde bara din stânga (Alt+9)'), 'aria-label': _t('Ascunde bara din stânga'), 'data-role': 'org-collapse' }, icon('back', 14));
    collapse.addEventListener('click', () => this.setOpen(false));

    // ---- Fișiere
    this.tools = h('div', { class: 'org-tools' });
    this.list = h('div', { class: 'org-list', role: 'listbox', tabindex: '0', 'aria-label': _t('Fișiere'), 'data-role': 'org-list' });
    this.list.addEventListener('keydown', (e) => this.onListKey(e));
    this.sortSel = h(
      'select',
      { class: 'input mini', 'data-role': 'org-sort', 'aria-label': _t('Ordinea fișierelor') },
      h('option', { value: 'added' }, _t('Adăugare')),
      h('option', { value: 'name' }, _t('Nume')),
      h('option', { value: 'duration' }, _t('Durată')),
    );
    this.sortSel.value = s.sort;
    this.sortSel.addEventListener('change', () => {
      this.save({ sort: this.sortSel.value });
      this.sync(true);
    });
    this.fullPaths = h('input', { type: 'checkbox', 'data-role': 'org-paths' });
    this.fullPaths.checked = !!s.fullPaths;
    this.fullPaths.addEventListener('change', () => {
      this.save({ fullPaths: this.fullPaths.checked });
      this.sync(true);
    });
    this.count = h('span', { class: 'org-count' });
    this.pageFiles = h(
      'div',
      { class: 'org-page', 'data-page': 'files' },
      this.tools,
      this.list,
      h('div', { class: 'org-foot' }, h('label', { class: 'org-sort' }, h('span', {}, _t('Ordine')), this.sortSel), h('label', { class: 'org-check' }, this.fullPaths, h('span', {}, _t('Căi complete'))), this.count),
    );

    // ---- Efecte
    this.fxSearch = h('input', { class: 'input org-search', type: 'search', placeholder: _t('Caută un efect…'), 'aria-label': _t('Caută un efect'), 'data-role': 'org-fx-search', spellcheck: 'false' });
    this.fxSearch.addEventListener('input', () => this.renderEffects(true));
    this.fxSearch.addEventListener('keydown', (e) => e.stopPropagation());
    this.fxTree = h('div', { class: 'org-list org-tree', role: 'tree', tabindex: '0', 'data-role': 'org-fx' });
    this.fxNote = h('p', { class: 'org-note' });
    this.pageEffects = h('div', { class: 'org-page', 'data-page': 'effects', hidden: true }, this.fxSearch, this.fxTree, this.fxNote);

    // ---- Favorite
    this.favList = h('div', { class: 'org-list', role: 'listbox', tabindex: '0', 'data-role': 'org-favs' });
    this.favNote = h('p', { class: 'org-note' });
    const manage = h('button', { class: 'btn small', type: 'button', 'data-role': 'org-fav-manage' }, _t('Gestionează…'));
    manage.addEventListener('click', async () => {
      await favoritesDialog();
      this.renderFavorites(true);
    });
    this.pageFavorites = h('div', { class: 'org-page', 'data-page': 'favorites', hidden: true }, this.favList, this.favNote, h('div', { class: 'org-foot' }, manage));

    // ---- Pluginuri (1.36)
    this.plSearch = h('input', { class: 'input org-search', type: 'search', placeholder: _t('Caută (de ex. „comp”, „reverb”)'), 'aria-label': _t('Caută un plugin'), 'data-role': 'pl-search', spellcheck: 'false' });
    this.plSearch.addEventListener('input', () => this.renderPlugins(true));
    this.plSearch.addEventListener('keydown', (e) => e.stopPropagation());
    this.plChips = h('div', { class: 'lv-chips', 'data-role': 'lv-chips' });
    this.plList = h('div', { class: 'org-list lv-list', role: 'listbox', tabindex: '0', 'data-role': 'lv-list' });
    this.plNote = h('p', { class: 'org-note' });
    const rescan = h('button', { class: 'btn small', type: 'button', 'data-role': 'pl-rescan', title: _t('Caută din nou pluginurile (după ce ai instalat altele)') }, icon('loop', 14), h('span', {}, _t('Caută din nou')));
    rescan.addEventListener('click', () => this.rescanPlugins());
    const where = h('button', { class: 'btn small', type: 'button', 'data-role': 'pl-where' }, _t('Unde caută…'));
    where.addEventListener('click', () => this.pluginsWhere());
    this.plCount = h('span', { class: 'org-count' });
    this.pagePlugins = h('div', { class: 'org-page', 'data-page': 'plugins', hidden: true }, this.plSearch, this.plChips, this.plList, this.plNote, h('div', { class: 'org-foot lv-foot' }, rescan, where, this.plCount));

    // ---- Video (1.30): pagina e a Multitrack-ului (imaginea, datele filmului, exportul)
    this.pageVideo = h('div', { class: 'org-page', 'data-page': 'video', hidden: true }, app.multitrack.video.panel);
    this.pageShow = h('div', { class: 'org-page', 'data-page': 'show', hidden: true }, app.clean.panel);

    this.resizer = h('div', { class: 'org-resize', title: _t('Trage ca să schimbi lățimea barei'), 'aria-hidden': 'true' });
    this.resizer.addEventListener('pointerdown', (e) => this.startResize(e));
    this.panel = h('div', { class: 'org-panel' }, h('div', { class: 'org-head' }, this.tabs, collapse), this.pageFiles, this.pageEffects, this.pageFavorites, this.pagePlugins, this.pageVideo, this.pageShow);
    const expand = h('button', { class: 'org-strip', type: 'button', title: _t('Arată bara din stânga (Alt+9)'), 'data-role': 'org-expand' }, icon('chevron', 14), h('span', {}, _t('Fișiere')));
    expand.addEventListener('click', () => this.setOpen(true));
    // mânerul de lățime e în afara panoului (panoul taie ce iese din el)
    this.root = h('aside', { class: 'organizer', 'data-role': 'organizer', 'aria-label': _t('Fișiere, efecte și favorite') }, this.panel, expand, this.resizer);

    // fișiere trase din Dolphin peste bară: se evidențiază (lăsarea lor e tratată în App, pentru toată fereastra)
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    this.root.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      this.root.classList.add('drop-here');
    });
    this.root.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) this.root.classList.remove('drop-here');
    });
    window.addEventListener('drop', () => {
      depth = 0;
      this.root.classList.remove('drop-here');
    });
    this.applyLayout();
    this.setTab(s.tab, false);
  }

  save(patch) {
    Object.assign(this.state, patch);
    setSettings({ organizer: { ...this.state } });
  }

  applyLayout() {
    const w = Math.max(MIN_W, Math.min(MAX_W, this.state.width || 250));
    this.root.style.setProperty('--org-w', `${w}px`);
    this.root.classList.toggle('collapsed', !this.state.open);
  }

  setOpen(open) {
    this.save({ open });
    this.applyLayout();
    if (open) this.sync(true);
  }

  toggle() {
    this.setOpen(!this.state.open);
  }

  setTab(id, persist = true) {
    if (!['files', 'effects', 'favorites', 'plugins', 'video', 'show'].includes(id)) id = 'files';
    if (persist) this.save({ tab: id });
    else this.state.tab = id;
    // în Editor fila Video nu există, iar în Multitrack fila Emisiune: se vede „Fișiere”, dar alegerea rămâne
    const noPlugins = !(this.app.lv2 && this.app.lv2.available);
    const shown = (id === 'video' && this.view !== 'multitrack') || (id === 'show' && this.view !== 'editor') || (id === 'plugins' && noPlugins) ? 'files' : id;
    this.videoTab.hidden = this.view !== 'multitrack';
    this.showTab.hidden = this.view !== 'editor';
    this.pluginsTab.hidden = noPlugins;
    for (const b of this.tabs.children) {
      b.classList.toggle('on', b.dataset.tab === shown);
      b.setAttribute('aria-selected', String(b.dataset.tab === shown));
    }
    this.pageFiles.hidden = shown !== 'files';
    this.pageEffects.hidden = shown !== 'effects';
    this.pageFavorites.hidden = shown !== 'favorites';
    this.pagePlugins.hidden = shown !== 'plugins';
    this.pageVideo.hidden = shown !== 'video';
    this.pageShow.hidden = shown !== 'show';
    if (shown === 'video') this.app.multitrack.video.update();
    if (shown === 'show') this.app.clean.refresh();
    if (this.view === 'editor' && this.app.editor) this.app.editor.draw(); // locurile găsite apar / dispar de pe undă
    this.sync(true);
  }

  /** Mută bara în partea afișată ('editor' sau 'multitrack'). */
  attach(view, slot) {
    this.view = view;
    if (this.root.parentNode !== slot) slot.prepend(this.root);
    this.selected = null;
    this.setTab(this.state.tab, false);
  }

  startResize(e) {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = this.root.getBoundingClientRect().width;
    const move = (ev) => {
      this.state.width = Math.round(Math.max(MIN_W, Math.min(MAX_W, w0 + ev.clientX - x0)));
      this.applyLayout();
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      this.save({ width: this.state.width });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ---------------------------------------------------------------- date
  /** Rândurile din fila Fișiere pentru partea afișată. */
  items() {
    if (this.view === 'multitrack') {
      const mt = this.app.multitrack;
      const used = new Map();
      for (const t of mt.project.tracks) for (const c of t.clips) used.set(c.sourceId, (used.get(c.sourceId) || 0) + 1);
      // „scos din proiect” = ascuns (rămâne în memorie, ca Ctrl+Z să poată readuce clipurile lui)
      return [...mt.project.sources.values()].filter((s) => !s.hidden || used.has(s.id)).map((s, i) => ({
        id: s.id,
        order: i,
        name: s.name,
        path: s.path,
        dur: s.buffer ? s.buffer.length / s.buffer.sampleRate : 0,
        sr: s.buffer && s.kind !== 'midi' ? s.buffer.sampleRate : 0,
        ch: s.buffer && s.kind !== 'midi' ? s.buffer.channels.length : 0,
        midi: s.kind === 'midi', // 1.32: „MIDI” în loc de rată / canale
        missing: !s.buffer,
        uses: used.get(s.id) || 0,
      }));
    }
    const ed = this.app.editor;
    return ed.docs.map((d, i) => ({
      id: `doc${i}`,
      doc: d,
      order: i,
      name: d.name,
      path: d.path,
      dur: d.buf ? d.buf.length / d.buf.sampleRate : 0,
      sr: d.buf ? d.buf.sampleRate : 0,
      ch: d.buf ? d.buf.channels.length : 0,
      dirty: !!d.dirty,
      active: d === ed.doc,
    }));
  }

  sorted() {
    const list = this.items();
    const by = this.state.sort;
    if (by === 'name') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    else if (by === 'duration') list.sort((a, b) => b.dur - a.dur);
    return list;
  }

  /** Reface ce s-a schimbat (se cheamă des: după editări, salvări, importuri). */
  sync(force = false) {
    if (!this.state.open) return;
    const tab = this.state.tab === 'video' && this.view !== 'multitrack' ? 'files' : this.state.tab;
    if (tab === 'files') this.renderFiles(force);
    else if (tab === 'effects') this.renderEffects(force);
    else if (tab === 'favorites') this.renderFavorites(force);
    else if (tab === 'plugins') this.renderPlugins(force);
  }

  // ---------------------------------------------------------------- fila Fișiere
  renderTools() {
    const mt = this.view === 'multitrack';
    const tool = (ic, label, tip, role, fn, disabled = false) => {
      const b = h('button', { class: 'btn icon-btn small', type: 'button', 'data-tip': tip, 'aria-label': tip, 'data-role': role, disabled: disabled || null }, icon(ic, 16));
      b.addEventListener('click', fn);
      return b;
    };
    const sel = this.selectedItem();
    const tools = [
      mt
        ? tool('import', _t('Importă'), _t('Adaugă fișiere în proiect (apar aici; le tragi apoi pe piste)'), 'org-import', () => this.importToBin())
        : tool('folder', _t('Deschide'), _t('Deschide fișiere audio (Ctrl+O)'), 'org-open', () => this.app.editor.openDialog()),
      mt
        ? tool('plus', _t('Pune la cursor'), _t('Pune fișierul ales pe pista selectată, la cursor'), 'org-place', () => sel && this.app.multitrack.placeSource(sel.id, null, null), !sel || sel.missing)
        : tool('send', _t('În Multitrack'), _t('Pune fișierul ales pe o pistă nouă în Multitrack'), 'org-send', () => sel && this.sendDocToMultitrack(sel.doc), !sel),
      mt
        ? tool('wave', _t('Editează'), _t('Deschide fișierul ales în Editor'), 'org-edit', () => sel && this.editSource(sel.id), !sel || sel.missing)
        : null,
      mt
        ? tool('x', _t('Scoate'), _t('Scoate fișierul ales din proiect (fișierul de pe disc rămâne)'), 'org-remove', () => sel && this.app.multitrack.removeSource(sel.id), !sel)
        : tool('x', _t('Închide'), _t('Închide fișierul ales (Ctrl+W)'), 'org-close', () => sel && this.app.editor.closeDoc(sel.doc), !sel),
    ];
    this.tools.replaceChildren(...tools.filter(Boolean));
  }

  selectedItem() {
    const list = this.items();
    if (this.view === 'editor' && !this.selected) return list.find((x) => x.active) || null;
    return list.find((x) => x.id === this.selected) || null;
  }

  renderFiles(force) {
    const list = this.sorted();
    const key = JSON.stringify([this.view, this.selected, this.state.fullPaths, list.map((x) => [x.id, x.name, x.path, Math.round(x.dur * 1000), x.sr, x.ch, x.dirty, x.active, x.uses, x.missing])]);
    if (!force && key === this.keys.files) return;
    this.keys.files = key;
    this.renderTools();
    const mt = this.view === 'multitrack';
    this.count.textContent = list.length === 1 ? _t('1 fișier') : _t("{0} fișiere", list.length);
    if (!list.length) {
      this.list.replaceChildren(
        h(
          'div',
          { class: 'org-empty' },
          icon('import', 28),
          h('p', {}, mt ? _t('Trage aici fișiere audio din Dolphin: intră în proiect, apoi le tragi pe piste.') : _t('Trage aici fișiere audio din Dolphin ca să le deschizi.')),
          h('p', { class: 'muted small' }, _t('Sau trage-le oriunde în fereastră, ca până acum.')),
        ),
      );
      return;
    }
    const sel = this.selectedItem();
    this.list.replaceChildren(
      ...list.map((x) => {
        const meta = [x.missing ? _t('lipsește de pe disc') : formatTime(x.dur, false), x.midi ? 'MIDI' : null, x.sr ? fmtRate(x.sr) : null, x.ch ? fmtCh(x.ch) : null].filter(Boolean).join(' · ');
        const badge = mt ? h('span', { class: `org-badge ${x.uses ? '' : 'unused'}`, title: x.uses ? _t("Folosit în {0} {1}", x.uses, x.uses === 1 ? 'clip' : _t('clipuri')) : _t('Nefolosit încă: trage-l pe o pistă') }, x.uses ? String(x.uses) : '–') : x.dirty ? h('span', { class: 'org-badge dirty', title: _t('Are modificări nesalvate') }, '•') : null;
        const row = h(
          'div',
          {
            class: `org-row ${sel && sel.id === x.id ? 'selected' : ''} ${x.active ? 'active' : ''} ${x.missing ? 'missing' : ''}`,
            role: 'option',
            'aria-selected': String(!!(sel && sel.id === x.id)),
            'data-id': x.id,
            draggable: mt && !x.missing ? 'true' : null,
            title: x.path || x.name,
          },
          h('span', { class: 'org-ico' }, icon('wave', 16)),
          h('span', { class: 'org-text' }, h('span', { class: 'org-name' }, this.state.fullPaths && x.path ? x.path : x.name), h('span', { class: 'org-meta' }, meta)),
          badge,
        );
        row.addEventListener('click', () => this.choose(x));
        row.addEventListener('dblclick', () => this.openItem(x));
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          this.choose(x);
          this.rowMenu(e, x);
        });
        if (mt && !x.missing)
          row.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData(SOURCE_MIME, x.id);
            e.dataTransfer.setData('text/plain', x.name);
            e.dataTransfer.effectAllowed = 'copy';
            this.app.multitrack.dragSource = { id: x.id, dur: x.dur };
          });
        row.addEventListener('dragend', () => this.app.multitrack.endSourceDrag && this.app.multitrack.endSourceDrag());
        return row;
      }),
    );
  }

  choose(x) {
    this.selected = x.id;
    if (this.view === 'editor' && x.doc) this.app.editor.activate(x.doc);
    this.sync(true);
  }

  openItem(x) {
    if (this.view === 'multitrack') {
      if (!x.missing) this.editSource(x.id);
    } else if (x.doc) this.app.editor.activate(x.doc);
  }

  rowMenu(e, x) {
    if (this.view === 'multitrack') {
      showMenu(e.clientX, e.clientY, [
        { help: 'menu-org-place', label: _t('Pune pe pista selectată, la cursor'), disabled: x.missing, action: () => this.app.multitrack.placeSource(x.id, null, null) },
        { help: 'menu-org-place-new', label: _t('Pune pe o pistă nouă, la cursor'), disabled: x.missing, action: () => this.app.multitrack.placeSource(x.id, -1, null) },
        { help: 'menu-mt-open-editor', label: _t('Deschide în Editor'), disabled: x.missing, action: () => this.editSource(x.id) },
        { sep: true },
        { help: 'menu-org-remove', label: _t('Scoate din proiect'), danger: true, action: () => this.app.multitrack.removeSource(x.id) },
      ]);
    } else {
      showMenu(e.clientX, e.clientY, [
        { help: 'menu-org-to-mt', label: _t('Pune pe o pistă nouă în Multitrack'), action: () => this.sendDocToMultitrack(x.doc) },
        { sep: true },
        { help: 'menu-close-doc', label: _t('Închide fișierul'), action: () => this.app.editor.closeDoc(x.doc) },
      ]);
    }
  }

  onListKey(e) {
    const list = this.sorted();
    if (!list.length) return;
    const i = Math.max(0, list.findIndex((x) => x.id === (this.selectedItem() || {}).id));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      this.choose(list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]);
      this.list.focus();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.openItem(list[i]);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      e.stopPropagation();
      const x = list[i];
      if (this.view === 'multitrack') this.app.multitrack.removeSource(x.id);
      else this.app.editor.closeDoc(x.doc);
    }
  }

  async importToBin() {
    const files = await platform.pickAudioFiles(true);
    if (files.length) await this.app.multitrack.importFiles(files, { binOnly: true });
  }

  /** Fișiere trase din Dolphin peste bară. */
  async dropFiles(files) {
    if (this.view === 'multitrack') await this.app.multitrack.importFiles(files, { binOnly: true });
    else await this.app.editor.dropFiles(files);
    this.setTab('files');
  }

  editSource(id) {
    const mt = this.app.multitrack;
    const src = mt.project.sources.get(id);
    if (!src || !src.buffer) return toast(_t('Fișierul lipsește de pe disc.'), 'error');
    // sunetul unui film (1.30): fișier nou în Editor, ca „Salvează” să nu scrie peste film
    const asNew = src.fromVideo || src.kind === 'midi'; // sunetul unui film / al unui MIDI: fișier nou, ca să nu fie suprascris
    this.app.openInEditor({ name: asNew ? `${platform.stripExt(src.name)}.wav` : src.name, path: asNew ? null : src.path, buffer: src.buffer, fileInfo: asNew ? null : src.fileInfo || null });
  }

  sendDocToMultitrack(d) {
    const ed = this.app.editor;
    if (d && d !== ed.doc) ed.activate(d);
    ed.sendToMultitrack();
  }

  // ---------------------------------------------------------------- fila Efecte
  renderEffects(force) {
    const ed = this.app.editor;
    const inEditor = this.view === 'editor';
    const can = inEditor && !!ed.buf;
    const q = this.fxSearch.value.trim().toLowerCase();
    const items = ed.fxMenuItems().filter((it) => !(it.label || '').startsWith('★'));
    const key = JSON.stringify([this.view, can, q, [...this.openGroups], ed.hasSel, ed.buf ? ed.buf.channels.length : 0, items.map((i) => i.label)]);
    if (!force && key === this.keys.effects) return;
    this.keys.effects = key;
    this.fxNote.textContent = !inEditor ? _t('Efectele se aplică fișierelor din Editor. În Multitrack, dublu-click pe un clip îl deschide acolo.') : !ed.buf ? _t('Deschide un fișier audio ca să folosești efectele.') : _t('Dublu-click (sau Enter) pe un efect: îl aplici pe selecție; fără selecție, pe tot fișierul.');
    const rows = [];
    const match = (it) => !q || (it.label || '').toLowerCase().includes(q);
    const leaf = (it, depth) => {
      const row = h('div', { class: `org-row org-leaf ${it.disabled || !can ? 'disabled' : ''}`, role: 'treeitem', tabindex: '-1', style: { paddingLeft: `${10 + depth * 14}px` }, 'data-fx': it.id || '' }, h('span', { class: 'org-ico' }, icon('fx', 14)), h('span', { class: 'org-name' }, it.label));
      const run = () => {
        if (!can || it.disabled || !it.action) return;
        it.action();
      };
      row.addEventListener('dblclick', run);
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          run();
        }
      });
      row.addEventListener('click', () => row.focus());
      return row;
    };
    const walk = (list, depth) => {
      for (const it of list) {
        if (it.sep || it.heading) continue;
        if (it.submenu) {
          const kids = it.submenu.filter((k) => !k.sep && !k.heading && !(k.disabled && !k.action && !k.submenu));
          const hit = q ? kids.some((k) => match(k) || (k.submenu && k.submenu.some(match))) || match(it) : true;
          if (!hit) continue;
          const open = !!q || this.openGroups.has(it.label);
          const row = h('div', { class: 'org-row org-group', role: 'treeitem', 'aria-expanded': String(open), tabindex: '-1', style: { paddingLeft: `${6 + depth * 14}px` } }, h('span', { class: 'org-caret' }, icon(open ? 'down' : 'chevron', 12)), h('span', { class: 'org-name' }, it.label));
          row.addEventListener('click', () => {
            if (this.openGroups.has(it.label)) this.openGroups.delete(it.label);
            else this.openGroups.add(it.label);
            this.renderEffects(true);
          });
          rows.push(row);
          if (open) walk(q && match(it) ? kids : kids.filter((k) => !q || match(k) || (k.submenu && k.submenu.some(match))), depth + 1);
        } else if (it.action && match(it)) rows.push(leaf(it, depth));
      }
    };
    walk(items, 0);
    this.fxTree.replaceChildren(...(rows.length ? rows : [h('p', { class: 'org-note' }, _t('Niciun efect cu numele ăsta.'))]));
  }

  // ---------------------------------------------------------------- fila Favorite
  renderFavorites(force) {
    const ed = this.app.editor;
    const favs = getSettings().favorites || [];
    const can = this.view === 'editor' && !!ed.buf;
    const key = JSON.stringify([this.view, can, favs.map((f) => f.name)]);
    if (!force && key === this.keys.favorites) return;
    this.keys.favorites = key;
    this.favNote.textContent = !favs.length ? _t('Niciun favorit încă: în fereastra unui efect apasă „Favorit” ca să-i salvezi setările cu un nume.') : can ? _t('Dublu-click: aplici favoritul pe selecție (sau pe tot fișierul).') : _t('Favoritele se aplică fișierelor din Editor.');
    this.favList.replaceChildren(
      ...favs.map((f) => {
        const row = h('div', { class: `org-row ${can ? '' : 'disabled'}`, role: 'option', 'data-fav': f.name }, h('span', { class: 'org-ico' }, icon('star', 14)), h('span', { class: 'org-name' }, f.name));
        row.addEventListener('dblclick', () => can && ed.runEffect(f.fx, f.params, f.name));
        return row;
      }),
    );
  }

  // ---------------------------------------------------------------- fila Pluginuri (1.36)
  /** S-a schimbat lista (căutare nouă) sau o stea: fila, meniul Efecte și fila Efecte se refac. */
  pluginsChanged() {
    this.keys.plugins = '';
    this.keys.effects = '';
    this.setTab(this.state.tab, false);
  }

  renderPlugins(force) {
    const lv = this.app.lv2;
    const mt = this.view === 'multitrack';
    const ed = this.app.editor;
    const q = this.plSearch.value.trim().toLowerCase();
    const stars = lv.stars();
    const key = JSON.stringify([this.view, q, this.plKind, [...stars], lv.effects.length, lv.unusable.length, lv.error, !!ed.buf]);
    if (!force && key === this.keys.plugins) return;
    this.keys.plugins = key;
    const all = [...lv.effects.map((fx) => ({ fx, p: fx.lv2, kind: fx.lv2.kind })), ...lv.unusable.map((u) => ({ fx: null, p: u.plugin, kind: lv2Kind(u.plugin), why: u.why }))];
    const name = (x) => (x.fx ? x.fx.name.replace('…', '') : x.p.name);
    // felurile, cu câte sunt din fiecare (doar cele care merg)
    const counts = new Map();
    for (const x of all) if (x.fx) counts.set(x.kind.key, { label: x.kind.label, n: ((counts.get(x.kind.key) || {}).n || 0) + 1 });
    const KIND_LABELS = { dyn: _t('Dinamică'), eq: 'EQ', space: _t('Reverb / ecou'), mod: _t('Modulație'), stereo: 'Stereo', time: _t('Pitch'), amp: _t('Volum'), other: _t('Altele') };
    const chip = (k, label, n) => {
      const b = h('button', { type: 'button', class: `lv-chip ${this.plKind === k ? 'on' : ''}`, 'data-kind': k }, `${label} · ${n}`);
      b.addEventListener('click', () => {
        this.plKind = this.plKind === k && k !== 'all' ? 'all' : k;
        this.renderPlugins(true);
      });
      return b;
    };
    const nStar = lv.effects.filter((f) => stars.has(f.lv2.uri)).length;
    this.plChips.replaceChildren(
      chip('all', _t('Toate'), lv.effects.length),
      ...[...counts.entries()].sort((a, b) => b[1].n - a[1].n).map(([k, v]) => chip(k, KIND_LABELS[k] || v.label, v.n)),
      ...(nStar ? [chip('star', '★', nStar)] : []),
    );
    if (!counts.has(this.plKind) && this.plKind !== 'all' && !(this.plKind === 'star' && nStar)) this.plKind = 'all';
    const match = (x) => {
      if (q && !`${name(x)} ${x.p.author || ''} ${x.kind.label}`.toLowerCase().includes(q)) return false;
      if (this.plKind === 'star') return !!x.fx && stars.has(x.p.uri);
      if (this.plKind !== 'all') return !!x.fx && x.kind.key === this.plKind;
      return true;
    };
    const shown = all.filter(match).sort((a, b) => name(a).localeCompare(name(b), undefined, { sensitivity: 'base' }));
    this.plCount.textContent = lv.effects.length === 1 ? _t('1 plugin') : _t('{0} pluginuri', lv.effects.length);
    const row = (x) => {
      const starOn = stars.has(x.p.uri);
      const star = h('button', { type: 'button', class: `lv-star ${starOn ? 'on' : ''}`, title: starOn ? _t('Scoate steaua') : _t('Pune o stea (apare și în meniul Efecte)'), 'aria-label': _t('Stea'), 'aria-pressed': String(starOn), 'data-role': 'lv-star', disabled: x.fx ? null : true }, starOn ? '★' : '☆');
      star.addEventListener('click', (e) => {
        e.stopPropagation();
        lv.toggleStar(x.p.uri);
      });
      const meta = x.fx ? [x.kind.label, x.p.author].filter(Boolean).join(' · ') : x.why;
      const r = h(
        'div',
        { class: `org-row lv-row ${x.fx ? '' : 'bad'}`, role: 'option', tabindex: '-1', 'data-uri': x.p.uri, draggable: x.fx && mt ? 'true' : null, title: x.fx ? x.fx.desc : x.why },
        star,
        h('span', { class: 'org-text' }, h('span', { class: 'org-name' }, name(x)), h('span', { class: 'org-meta' }, meta)),
        x.fx ? null : h('span', { class: 'lv-warn', title: x.why }, '⚠'),
      );
      if (x.fx) {
        r.addEventListener('dblclick', () => this.usePlugin(x.fx));
        r.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            this.usePlugin(x.fx);
          }
        });
        r.addEventListener('click', () => r.focus());
        if (mt)
          r.addEventListener('dragstart', (e) => {
            e.dataTransfer.setData(PLUGIN_MIME, x.fx.id);
            e.dataTransfer.setData('text/plain', name(x));
            e.dataTransfer.effectAllowed = 'copy';
          });
      }
      return r;
    };
    const rows = [];
    const favs = shown.filter((x) => x.fx && stars.has(x.p.uri));
    if (favs.length && this.plKind !== 'star') {
      const rest = shown.filter((x) => !favs.includes(x));
      rows.push(h('div', { class: 'lv-group' }, _t('Cu stea')), ...favs.map(row), ...(rest.length ? [h('div', { class: 'lv-group' }, _t('Toate'))] : []), ...rest.map(row));
    } else rows.push(...shown.map(row));
    if (!all.length) {
      rows.length = 0;
      rows.push(
        h(
          'div',
          { class: 'org-empty' },
          icon('fx', 28),
          h('p', {}, lv.error ? _t('Nu am putut citi pluginurile: {0}', lv.error) : _t('N-am găsit niciun plugin LV2 pe calculator.')),
          h('p', { class: 'muted small' }, _t('Vezi „Unde caută…” ca să afli cum adaugi pluginuri.')),
        ),
      );
    } else if (!shown.length) rows.push(h('p', { class: 'org-note' }, _t('Niciun plugin cu numele ăsta.')));
    this.plList.replaceChildren(...rows);
    this.plNote.textContent = !all.length ? '' : mt ? _t('Dublu-click: pluginul pe pista aleasă. Sau trage-l pe o pistă.') : !ed.buf ? _t('Deschide un fișier audio ca să folosești pluginurile.') : _t('Dublu-click (sau Enter): fereastra pluginului, pe selecție sau pe tot fișierul.');
  }

  /** Deschide bara pe fila „Pluginuri” (din meniul Efecte). */
  showPlugins() {
    if (!this.state.open) this.setOpen(true);
    this.setTab('plugins');
    this.plSearch.focus();
  }

  /** Dublu-click pe un plugin: în Editor, fereastra lui; în Multitrack, pe pista aleasă (altfel cea cu panoul FX deschis). */
  usePlugin(fx) {
    if (this.view === 'multitrack') {
      const mt = this.app.multitrack;
      const tracks = mt.project.tracks;
      // pista aleasă ultima (click pe capul ei); altfel cea cu panoul FX deschis
      const t = tracks.find((x) => x.id === mt.selectedTrack) || tracks.find((x) => x.id === mt.fxPanelTrack) || null;
      if (!t) return toast(_t('Alege întâi o pistă (click pe capul ei) sau trage pluginul pe o pistă.'), 'info', 3500);
      return mt.addPluginToTrack(t, fx.id);
    }
    const ed = this.app.editor;
    if (!ed.buf) return toast(_t('Deschide un fișier audio ca să folosești pluginurile.'), 'info', 3000);
    return ed.runEffect(fx.id);
  }

  async rescanPlugins() {
    const lv = this.app.lv2;
    this.plCount.textContent = _t('Caut…');
    await lv.scan(true);
    toast(lv.error ? _t('Nu am putut citi pluginurile: {0}', lv.error) : _t('Am găsit {0} pluginuri care merg ({1} nu merg aici).', lv.effects.length, lv.unusable.length), lv.error ? 'error' : 'ok', 3500);
  }

  /** „Unde caută…”: folderele în care se caută pluginurile și cum se pun altele. */
  async pluginsWhere() {
    const lv = this.app.lv2;
    const dirs = (lv.path || '').split(':').filter((d) => d && !/\/spec$/.test(d));
    await modal({
      title: _t('Unde caută pluginurile'),
      className: 'lv-where-modal',
      body: h(
        'div',
        { class: 'form' },
        h('p', {}, _t('Studio Master folosește pluginuri LV2 (standardul de pe Linux). Le caută în:')),
        h('ul', { class: 'lv-dirs', 'data-role': 'lv-dirs' }, ...(dirs.length ? dirs.map((d) => h('li', {}, h('code', {}, d))) : [h('li', { class: 'muted' }, _t('(niciun folder cu pluginuri încă)'))])),
        h('h4', {}, _t('Cum adaugi pluginuri pe Bazzite')),
        h('ol', {}, h('li', {}, _t('Din Flathub, ca extensii: în Konsole scrie de exemplu')), h('li', { class: 'lv-cmd' }, h('code', {}, 'flatpak install flathub org.freedesktop.LinuxAudio.Plugins.x42Plugins')), h('li', {}, _t('Sau pune folderul unui plugin (numele se termină cu „.lv2”) în folderul .lv2 din folderul tău personal.'))),
        h('p', { class: 'muted' }, _t('Apoi apasă „Caută din nou”. Merg efectele mono și stereo; instrumentele (care cer note MIDI) nu. Fereastra fiecărui plugin e făcută de Studio Master din parametrii lui.')),
      ),
      buttons: [{ label: _t('Închide'), value: true, primary: true }],
    });
  }

  /** Confirmare comună, folosită de Multitrack la scoaterea unui fișier folosit în clipuri. */
  static confirmRemove(name, uses) {
    return confirmBox(_t('Scoți fișierul din proiect?'), _t("„{0}” e folosit în {1} {2}. Le scot și pe ele? (Fișierul de pe disc rămâne; poți anula cu Ctrl+Z.)", name, uses, uses === 1 ? 'clip' : _t('clipuri')), _t('Scoate'), _t('Renunță'), true);
  }
}
