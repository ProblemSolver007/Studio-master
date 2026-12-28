// Meniul de sus (1.54, varianta A aleasă de proprietar): un rând Fișier · Editare · Vizualizare · … · Ajutor sub antet,
// ca în programele clasice. Apare singur în temele „Studio clasic” (așezarea „ce”); din Setări → Aspect se pune în
// toate temele sau se ascunde. Numele meniurilor sunt ale noastre; comenzile sunt aceleași ca la butoane și taste
// (`runCommand` din Editor / Multitrack, după numele din `keymap.js`), cu tastele lor (și cele schimbate de tine).

import { h, modal, toast, showMenu } from './dom.js';
import { keysFor, prettyCombo, actionFor } from '../keymap.js';
import { getSettings, setSettings } from '../settings.js';
import { _t, lang } from '../i18n.js';
import { customizeToolbar } from './toolbar.js';
import { shortcutsDialog } from './keysdialog.js';
import { findBeatsDialog } from './beatsdialog.js';
import { scriptsSubmenu } from './scripts.js';
import { openWelcome } from './welcome.js';
import { afterWelcome } from './tutorial.js';
import { applyTheme } from './theme.js';
import * as platform from '../platform.js';

/** Meniurile, în ordine: [cheie, nume]. Editorul are toate zece; Multitrack-ul are „Inserează” în loc de Efecte…Favorite. */
export const ED_MENUS = [
  ['file', _t('Fișier')],
  ['edit', _t('Editare')],
  ['view', _t('Vizualizare')],
  ['fx', _t('Efecte')],
  ['gen', _t('Generează')],
  ['an', _t('Analiză')],
  ['fav', _t('Favorite')],
  ['opt', _t('Opțiuni')],
  ['win', _t('Fereastră')],
  ['help', _t('Ajutor')],
];
export const MT_MENUS = [
  ['file', _t('Fișier')],
  ['edit', _t('Editare')],
  ['view', _t('Vizualizare')],
  ['ins', _t('Inserează')],
  ['opt', _t('Opțiuni')],
  ['win', _t('Fereastră')],
  ['help', _t('Ajutor')],
];

/** Litera subliniată din fiecare meniu (Alt + litera îl deschide), pe limbi; fără două la fel într-o bară. */
const MNEMONICS = {
  ro: { file: 'f', edit: 'e', view: 'v', fx: 'c', gen: 'g', an: 'a', fav: 'r', opt: 'o', win: 't', help: 'j', ins: 'i' },
  en: { file: 'f', edit: 'e', view: 'v', fx: 'c', gen: 'g', an: 'a', fav: 'r', opt: 'o', win: 'w', help: 'h', ins: 'i' },
};
export function mnemonicOf(key) {
  return (MNEMONICS[lang()] || MNEMONICS.ro)[key];
}

/** Prima tastă a unei comenzi, cum se scrie (sau nimic). */
function keyOf(id) {
  const k = keysFor(id);
  return k && k.length ? prettyCombo(k[0]) : null;
}

/** Comenzile care merg și în timpul înregistrării (opresc sau pun pauză). */
const DURING_REC = ['record', 'pause', 'play'];

/** Elementele de meniu sunt inactive cât se înregistrează sau se procesează un efect (în afară de Stop / Pauză). */
export function guardItems(items, { rec = false, busy = false, noAudio = false } = {}) {
  const walk = (list) =>
    list.map((it) => {
      if (!it || it.sep || it.heading) return it;
      const c = { ...it };
      if (c.submenu) c.submenu = walk(c.submenu);
      const allowed = rec ? DURING_REC.includes(c.cmd) : !busy;
      if (!allowed || (noAudio && c.needsAudio)) c.disabled = true;
      return c;
    });
  return walk(items);
}

/** Toate elementele (cu submeniuri) inactive: meniul Efecte fără fișier deschis. */
function allDisabled(items) {
  return items.map((it) => (it && !it.sep && !it.heading ? { ...it, disabled: true, submenu: it.submenu ? allDisabled(it.submenu) : undefined } : it));
}

/** Meniul `key` pentru partea în care ești (Editor sau Multitrack). */
export function menuItems(app, key) {
  const mt = app.active === 'multitrack';
  const view = mt ? app.multitrack : app.editor;
  const cmd = (id, label, o = {}) => ({ id: `mb-${id}`, cmd: id, label, key: keyOf(id), help: o.help, disabled: !!o.disabled || (!mt && !view.canRun(id)), action: () => view.runCommand(id) });
  const glob = (id, label, o = {}) => ({ id: `mb-${id}`, cmd: id, label, key: keyOf(id), help: o.help, disabled: !!o.disabled, action: () => app.runGlobal(id) });
  const fn = (id, label, action, o = {}) => ({ id: `mb-${id}`, label, help: o.help, key: o.key || null, disabled: !!o.disabled, action });
  const sub = (id, label, submenu, o = {}) => ({ id: `mb-${id}`, label, help: o.help, disabled: !!o.disabled, submenu });
  const sep = { sep: true };
  const dot = (on, label) => `${on ? '● ' : ''}${label}`;

  // ---- comune (Opțiuni, Fereastră, Ajutor)
  const options = () => [
    fn('settings', _t('Setări…'), () => app.settingsDialog(), { help: 'settings' }),
    fn('keys', _t('Scurtături…'), () => shortcutsDialog(() => app.refreshStatusHint())),
    fn('customize', _t('Personalizează bara de butoane…'), () => customizeToolbar(view.toolbarMgr), { help: 'customize' }),
    sep,
    fn('devices', _t('Aparate audio (căști, boxe, microfoane)…'), () => app.devicesMenu(app.devBtn), { help: 'devices' }),
    fn('midi', _t('Controlerul MIDI: modul Învață'), () => app.midi.toggleLearn(), { help: 'midi-learn' }),
    fn('timed', _t('Înregistrare programată…'), () => app.timedRecordDialog(view)),
    ...(mt ? [] : [sep, sub('scripts', app.scriptRec ? _t('● Scripturi (se înregistrează)') : _t('Scripturi'), scriptsSubmenu(app.editor), { help: 'menu-script-group' })]),
    sep,
    fn('hide', _t('Ascunde meniul de sus'), () => hideMenuBar()),
  ];
  const windows = () => [
    glob('view.multitrack', dot(mt, _t('Multitrack')), { help: 'view-multitrack' }),
    glob('view.editor', dot(!mt, _t('Editor')), { help: 'view-editor' }),
    sep,
    { heading: _t('Fișierele deschise în Editor') },
    ...app.editor.docItems().map((it) => (it.action ? { ...it, help: 'menu-doc', action: () => (app.showView('editor'), it.action()) } : it)),
    sep,
    glob('organizer', _t('Bara din stânga (Fișiere, Efecte, Favorite)'), { help: 'organizer' }),
  ];
  const helpMenu = () => [
    glob('help', _t('Ghidul cu poze…'), { help: 'help' }),
    glob('helpmode', _t('„Ce face?”: apeși un buton și îți spune ce face')),
    fn('keylist', _t('Lista scurtăturilor…'), () => shortcutsDialog(() => app.refreshStatusHint())),
    fn('welcome', _t('Bun venit și tema…'), async () => {
      const r = await openWelcome();
      afterWelcome(app.active === 'multitrack' ? 'multitrack' : 'editor', r);
    }),
    sep,
    fn('update', _t('Caută o versiune nouă…'), () => app.updater.open(), { help: 'update' }),
    fn('about', _t('Despre Studio Master'), () => aboutDialog(app.version)),
  ];

  if (mt) {
    const m = app.multitrack;
    const ev = m.envView;
    const menus = {
      file: () => [
        fn('mt-new', _t('Proiect nou'), () => m.newProject(), { help: 'mt-new' }),
        cmd('open', _t('Deschide un proiect…'), { help: 'mt-open' }),
        sub('mt-recent', _t('Recente'), m.recentItems(), { help: 'mt-recent' }),
        sep,
        cmd('save', _t('Salvează proiectul'), { help: 'mt-save' }),
        cmd('mt.saveAs', _t('Salvează proiectul ca…')),
        sep,
        cmd('mt.import', _t('Importă audio…'), { help: 'mt-import' }),
        fn('mt-video', _t('Pune un film în proiect…'), () => m.video.addDialog(), { help: 'mt-video' }),
        sep,
        cmd('mt.export', _t('Exportă mixul…'), { help: 'mt-export' }),
        cmd('mt.mixdown', _t('Mixdown în Editor'), { help: 'mt-mixdown' }),
        sep,
        fn('quit', _t('Ieșire'), () => app.quit()),
      ],
      edit: () => [
        cmd('undo', _t('Anulează'), { help: 'mt-undo', disabled: !m.undoStack.length }),
        cmd('redo', _t('Refă'), { help: 'mt-redo', disabled: !m.redoStack.length }),
        sep,
        cmd('mt.split', _t('Taie clipul la cursor'), { help: 'mt-split' }),
        cmd('delete', _t('Șterge bucata selectată sau clipul'), { help: 'mt-delete' }),
        cmd('mt.rippleDelete', _t('Taie selecția și închide golul')),
        sep,
        cmd('mt.group', _t('Grupează clipurile alese')),
        cmd('mt.ungroup', _t('Desparte grupul')),
        sep,
        cmd('normalize', _t('Normalizează clipul…'), { help: 'mt-normalize' }),
        sep,
        cmd('marker', _t('Marker nou la cursor')),
        fn('mt-markers', _t('Lista de markere…'), () => m.markerLayer.listDialog(), { help: 'mt-markers' }),
        cmd('markerPrev', _t('La markerul anterior')),
        cmd('markerNext', _t('La markerul următor')),
      ],
      view: () => [
        cmd('zoomIn', _t('Zoom mai aproape')),
        cmd('zoomOut', _t('Zoom mai departe')),
        cmd('zoomSel', _t('Zoom pe selecție')),
        fn('fit', _t('Tot proiectul'), () => m.fit()),
        sep,
        fn('env-vol', dot(ev.vol, _t('Linia de volum pe clipuri')), () => m.toggleEnvView('vol'), { help: 'mt-env-vol' }),
        fn('env-pan', dot(ev.pan, _t('Linia de panoramare pe clipuri')), () => m.toggleEnvView('pan'), { help: 'mt-env-pan' }),
        fn('env-edit', dot(ev.edit, _t('Editează liniile')), () => m.toggleEnvView('edit'), { help: 'mt-env-edit' }),
        sep,
        cmd('loop', dot(m.loop, _t('Repetă selecția la nesfârșit'))),
        sep,
        glob('organizer', _t('Bara din stânga (Fișiere, Efecte, Favorite)'), { help: 'organizer' }),
      ],
      ins: () => [
        cmd('mt.addTrack', _t('Pistă nouă'), { help: 'mt-add-track' }),
        cmd('mt.import', _t('Audio…'), { help: 'mt-import' }),
        fn('mt-video', _t('Film…'), () => m.video.addDialog(), { help: 'mt-video' }),
        cmd('mt.insertTime', _t('Timp (liniște) la cursor, pe toate pistele…')),
        sep,
        cmd('mt.bounce', _t('Bounce: mixul pistelor pe o pistă nouă…')),
        sep,
        cmd('marker', _t('Marker la cursor')),
        cmd('mt.metronome', _t('Metronom pornit / oprit')),
        cmd('mt.tempo', _t('Tempo și metronom…')),
      ],
      opt: options,
      win: windows,
      help: helpMenu,
    };
    return guardItems(menus[key] ? menus[key]() : [], { rec: !!m.rec });
  }

  const e = app.editor;
  const has = !!e.buf;
  const sel = has && e.hasSel;
  const mono = has && e.buf.channels.length < 2;
  const lastFx = app.lastFx;
  const menus = {
    file: () => [
      cmd('open', _t('Deschide…'), { help: 'ed-open' }),
      sub('ed-recent', _t('Recente'), e.recentItems(), { help: 'ed-recent' }),
      cmd('ed.close', _t('Închide fișierul')),
      sep,
      cmd('save', _t('Salvează'), { help: 'ed-quicksave' }),
      cmd('ed.saveAs', _t('Salvează ca…'), { help: 'ed-save' }),
      fn('save-sel', _t('Salvează selecția ca…'), () => e.saveSelectionAs(), { disabled: !sel }),
      fn('revert', _t('Revino la versiunea salvată'), () => e.revert(), { disabled: !has || !e.path || !e.dirty || !platform.isDesktop }),
      sep,
      fn('copy-new', _t('Copiază selecția într-un fișier nou'), () => e.copyToNew(), { disabled: !sel }),
      fn('append', _t('Adaugă fișiere la sfârșit…'), () => e.appendDialog(), { disabled: !has }),
      fn('ed-send', _t('Trimite în Multitrack'), () => e.sendToMultitrack(), { help: 'ed-send', disabled: !has }),
      sep,
      cmd('ed.batch', _t('Procesare în serie…')),
      sep,
      fn('quit', _t('Ieșire'), () => app.quit()),
    ],
    edit: () => [
      cmd('undo', _t('Anulează'), { help: 'ed-undo', disabled: !e.undoStack.length }),
      cmd('redo', _t('Refă'), { help: 'ed-redo', disabled: !e.redoStack.length }),
      sep,
      cmd('ed.repeatFx', lastFx ? _t('Repetă „{0}”', lastFx.name) : _t('Repetă ultimul efect'), { disabled: !lastFx }),
      cmd('ed.repeatFxDialog', _t('Deschide din nou fereastra ultimului efect…'), { disabled: !lastFx }),
      sep,
      cmd('ed.cut', _t('Taie'), { help: 'ed-cut', disabled: !sel }),
      cmd('ed.copy', _t('Copiază'), { help: 'ed-copy', disabled: !sel }),
      cmd('ed.paste', _t('Lipește'), { help: 'ed-paste' }),
      cmd('ed.mixPaste', _t('Mix Paste…'), { help: 'ed-mixpaste' }),
      sub('ed-clip', _t('Clipboard'), e.clipItems(), { help: 'ed-clip' }),
      sep,
      cmd('delete', _t('Șterge selecția'), { help: 'ed-delete', disabled: !sel }),
      fn('ed-silence', _t('Liniște peste selecție'), () => e.silenceSel(), { help: 'ed-silence', disabled: !sel }),
      fn('ed-trim', _t('Păstrează doar selecția'), () => e.trimSel(), { help: 'ed-trim', disabled: !sel }),
      sep,
      cmd('ed.selectAll', _t('Selectează tot')),
      cmd('ed.zero', sel ? _t('Ajustează selecția la trecerile prin zero') : _t('Mută cursorul la o trecere prin zero')),
      sep,
      cmd('marker', _t('Marker nou la cursor')),
      fn('ed-markers', _t('Lista de markere…'), () => e.markerLayer.listDialog(), { help: 'ed-markers', disabled: !has }),
      cmd('markerPrev', _t('La markerul anterior')),
      cmd('markerNext', _t('La markerul următor')),
    ],
    view: () => [
      cmd('zoomIn', _t('Zoom mai aproape')),
      cmd('zoomOut', _t('Zoom mai departe')),
      cmd('zoomSel', _t('Zoom pe selecție'), { disabled: !sel }),
      fn('fit', _t('Tot fișierul'), () => e.fit(), { disabled: !has }),
      fn('vzoom-in', _t('Unda mai mare (pe înălțime)'), () => e.vzoomBy(1.5), { disabled: !has }),
      fn('vzoom-out', _t('Unda mai mică (pe înălțime)'), () => e.vzoomBy(1 / 1.5), { disabled: !has }),
      sep,
      sub('ed-spectral', _t('Vederea'), e.viewItems(), { help: 'ed-spectral', disabled: !has }),
      cmd('ed.playlist', _t('Play List…')),
      cmd('loop', dot(e.loop, _t('Repetă selecția la nesfârșit'))),
      sep,
      glob('organizer', _t('Bara din stânga (Fișiere, Efecte, Favorite)'), { help: 'organizer' }),
    ],
    fx: () => (has ? e.fxMenuItems() : allDisabled(e.fxMenuItems())),
    gen: () => [
      cmd('ed.silence', _t('Liniște…'), { help: 'ed-gen-silence' }),
      fn('gen-tone', _t('Ton / bip de cenzură…'), () => e.generateToneDialog(), { disabled: !has }),
      fn('gen-noise', _t('Zgomot (alb, roz, maro)…'), () => e.generateNoiseDialog(), { disabled: !has }),
      fn('gen-dtmf', _t('Tonuri de telefon (DTMF)…'), () => e.generateDtmfDialog(), { disabled: !has }),
    ],
    an: () => [
      cmd('ed.stats', _t('Statistici…'), { help: 'ed-stats' }),
      cmd('ed.freq', _t('Analiză de frecvență…'), { help: 'ed-freq' }),
      cmd('ed.phase', _t('Analiză de fază (goniometru, corelație)…'), { disabled: mono }),
      sep,
      cmd('ed.problems', _t('Caută probleme (clicuri, zone tăiate, găuri, zgomot)…'), { help: 'ed-problems' }),
      sep,
      cmd('ed.autoCue', _t('Găsește frazele și pune markere (Auto-Cue)…')),
      fn('beats', _t('Găsește bătăile (markere și tempo)…'), () => findBeatsDialog(e), { disabled: !has }),
    ],
    fav: () => (has ? e.favoriteItems() : allDisabled(e.favoriteItems())),
    opt: options,
    win: windows,
    help: helpMenu,
  };
  return guardItems(menus[key] ? menus[key]() : [], { rec: !!e.rec, busy: !!e.busy });
}

/** „Ascunde meniul de sus” (din meniul Opțiuni): rămâne ascuns; îl pui la loc din Setări → Aspect. */
function hideMenuBar() {
  const ap = { ...(getSettings().appearance || {}), menuBar: 'off' };
  setSettings({ appearance: ap });
  applyTheme();
  toast(_t('Meniul de sus e ascuns. Îl pui la loc din Setări → Aspect → „Meniul de sus”.'), 'ok', 6000);
}

/** Ajutor → Despre Studio Master. */
export function aboutDialog(version) {
  return modal({
    title: _t('Despre Studio Master'),
    body: h(
      'div',
      { class: 'about-body', 'data-role': 'about' },
      h('p', {}, h('b', {}, `Studio Master ${version || ''}`.trim())),
      h('p', {}, _t('Program de editat sunet: Editor pentru un fișier, Multitrack pentru mai multe piste.')),
      h('p', {}, _t('Licența: LGPL-3.0 sau mai nouă. Fonturile ceasurilor sunt sub licența liberă SIL OFL (lista e în README).')),
      h('p', { class: 'muted small' }, _t('Temele, butoanele și iconițele sunt desenate de noi; „în stilul …” spune doar ce amintesc.')),
    ),
    buttons: [{ label: _t('Închide'), value: null, primary: true }],
  });
}

/** Bara de meniu: butoanele de sus, deschiderea meniurilor (click, mouse, Alt + literă, F10, săgeți). */
export class MenuBar {
  constructor(app) {
    this.app = app;
    this.root = h('div', { class: 'menubar', role: 'menubar', 'data-role': 'menubar' });
    this.openKey = null;
    this.closeFn = null;
    this.token = null;
    // un click pe locul gol din bară închide meniul deschis
    this.root.addEventListener('pointerdown', (ev) => {
      if (ev.target === this.root) this.close();
    });
    window.addEventListener('keydown', (ev) => this.onKey(ev), true);
    this.render();
  }

  /** Se vede acum? (tema „Studio clasic” sau Setări → Aspect → „Meniul de sus”) */
  get visible() {
    return this.root.isConnected && getComputedStyle(this.root).display !== 'none';
  }

  menus() {
    return this.app.active === 'multitrack' ? MT_MENUS : ED_MENUS;
  }

  /** Refă butoanele pentru partea în care ești (la trecerea Editor ↔ Multitrack). */
  render() {
    this.close();
    this.root.textContent = '';
    for (const [key, label] of this.menus()) {
      const m = mnemonicOf(key);
      const i = m ? label.toLowerCase().indexOf(m) : -1;
      const parts = i >= 0 ? [label.slice(0, i), h('u', {}, label[i]), label.slice(i + 1)] : [label];
      const b = h('button', { type: 'button', class: 'mb-item', role: 'menuitem', 'data-menu': key, 'data-action': `menubar-${key}`, 'aria-haspopup': 'true', 'aria-expanded': 'false' }, ...parts);
      b.addEventListener('click', () => (this.openKey === key ? this.close() : this.open(key)));
      // cu un meniu deschis, trecând cu mouse-ul peste alt nume se deschide acela
      b.addEventListener('mouseenter', () => {
        if (this.openKey && this.openKey !== key) this.open(key);
      });
      this.root.appendChild(b);
    }
  }

  open(key, { focus = false } = {}) {
    const b = this.root.querySelector(`[data-menu="${key}"]`);
    if (!b) return;
    const token = {};
    this.token = token;
    const r = b.getBoundingClientRect();
    this.closeFn = showMenu(r.left, r.bottom, menuItems(this.app, key), {
      keepOpenOn: this.root,
      focusFirst: focus,
      className: 'mb-menu',
      onNav: (d) => this.step(d),
      onClose: () => {
        if (this.token !== token) return; // s-a deschis între timp alt meniu
        this.token = null;
        this.openKey = null;
        this.closeFn = null;
        this.mark(null);
      },
    });
    this.openKey = key;
    this.mark(key);
  }

  /** Săgeata stânga / dreapta: meniul vecin, deschis cu focus pe primul element. */
  step(d) {
    const keys = this.menus().map(([k]) => k);
    const i = keys.indexOf(this.openKey);
    if (i < 0) return;
    this.open(keys[(i + d + keys.length) % keys.length], { focus: true });
  }

  close() {
    if (this.closeFn) this.closeFn();
  }

  mark(key) {
    for (const b of this.root.children) {
      const on = b.dataset.menu === key;
      b.classList.toggle('open', on);
      b.setAttribute('aria-expanded', String(on));
    }
  }

  /** Alt + litera subliniată deschide meniul ei; F10 deschide primul meniu (sau îl închide). */
  onKey(e) {
    if (!this.visible || document.querySelector('.modal-back')) return;
    if (e.key === 'F10' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      if (this.openKey) this.close();
      else this.open(this.menus()[0][0], { focus: true });
      return;
    }
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const letter = /^Key([A-Z])$/.exec(e.code || '');
    const ch = (letter ? letter[1] : String(e.key || '')).toLowerCase();
    const hit = this.menus().find(([k]) => mnemonicOf(k) === ch);
    if (!hit) return;
    // o scurtătură pusă de tine pe aceeași combinație are întâietate (când nu e niciun meniu deschis)
    const scope = this.app.active === 'multitrack' ? 'multitrack' : 'editor';
    if (!this.openKey && (actionFor(e, 'global') || actionFor(e, scope))) return;
    e.preventDefault();
    e.stopPropagation();
    this.open(hit[0], { focus: true });
  }
}
