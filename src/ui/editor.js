// Vederea Editor: fișierele deschise (ca în Cool Edit, poți avea mai multe și treci de la unul la altul),
// cu formă de undă pe canale, selecție, markere, efecte și operații de editare.

import { h, btn, icon, toast, modal, progressBox, delayedProgress, fitCanvas, css, showMenu, fileStamp, confirmBox, setTip } from './dom.js';
import { MarkerLayer } from './markers.js';
import { mixPasteDialog, statsDialog, favoritesDialog, noiseDialog, dtmfDialog } from './editdialogs.js';
import { drawRuler } from './ruler.js';
import { currentTempo } from '../audio/timefmt.js';
import { exportDialog, progressLabel } from './multitrack.js';
import { timeFormatMenu } from './transport.js';
import { Overview } from './overview.js';
import { TransportPanel } from './transport.js';
import { effectDialog } from './fxdialog.js';
import { PeakCache, drawWaveform } from '../audio/peaks.js';
import { BufferPlayer } from '../audio/player.js';
import { decodeAudio, getAudioContext } from '../audio/engine.js';
import { recorder, micSupported } from '../audio/recorder.js';
import { drawLivePeaks, liveWindow } from './livewave.js';
import { writeBuffer, FORMATS, describeFormat } from '../audio/export.js';
import { audioFileInfo, savableFormat, saveOptions } from '../audio/fileinfo.js';
import * as ops from '../audio/editops.js';
import { EFFECTS, EFFECT_BY_ID, defaultParams, mapPosOf } from '../audio/fx/index.js';
import { processInBackground } from '../audio/fx/runner.js';
import { isLv2 } from '../audio/fx/lv2.js';
import { noiseProfile } from '../audio/fx/denoise.js';
import { makeTicker } from '../audio/fx/common.js';
import { clamp, formatTime, makeYield } from '../audio/util.js';
import { shiftMarkers, trimMarkers, adjacentMarker, parseWavMarkers, scaleMarkers, isRegion, markerId } from '../audio/markers.js';
import { cleanPlaylist, renderPlaylist, sourceAt, playlistRegions } from '../audio/playlist.js';
import { playlistDialog } from './playlistdialog.js';
import { decodeRaw, isRawName } from '../audio/raw.js';
import { newRecordingDialog, recFormat } from './formatdialogs.js';
import { parseSmf, isMidiName } from '../audio/smf.js';
import { renderMidi, defaultMidiSettings } from '../audio/synth.js';
import { convertRecording } from '../audio/recformat.js';
import { rawOpenDialog } from './rawdialog.js';
import { curveLabel, CURVES } from '../audio/curves.js';
import { getSettings, setSettings, addRecent, removeRecent } from '../settings.js';
import { uid } from '../state/project.js';
import * as platform from '../platform.js';
import { SpectroView, drawFreqScale, drawStereoScale, SPEC_FMIN } from './spectro.js';
import { stereoColumn, freqAtY, panText, rowToPan, rowToPhase } from '../audio/stereoviews.js';
import { framePower, powerToDb } from '../audio/spectrum.js';
import { fmtTime } from '../audio/timefmt.js';
import { freqDialog } from './freqdialog.js';
import { phaseDialog, bandSplitDialog } from './phasedialog.js';
import { splitBands } from '../audio/fx/sci.js';
import { ToolbarManager } from './toolbar.js';
import { actionFor } from '../keymap.js';
import { batchDialog } from './batch.js';
import { problemsDialog } from './problemsdialog.js';
import { autoCueDialog } from './autocue.js';
import { findBeatsDialog } from './beatsdialog.js';
import { groupHelpKey } from './helpcatalog.js';
import { cleanParams, scriptsSubmenu, runSteps, recordable, startRecording, stopRecording, stepText } from './scripts.js';
import { zeroSelection, nearestZero } from '../audio/zerocross.js';
import { plural } from '../audio/silence.js';
import { _t, dec } from '../i18n.js';
import { inputDeviceId } from '../audio/devices.js';
import { EdgeScroller } from './edgescroll.js';
import { drawPlayhead, drawPlayheadHead, drawDottedCursor } from './playhead.js';

const RULER_H = 30;
/** De la câți pixeli de mers cu mouse-ul apăsat un clic devine selecție (1.46.1). */
const DRAG_PX = 4;
// cursorul pentru selecția pe un singur canal: linia de text cu „S” / „D” (sau „L” / „R” în engleză) lângă ea
const chCursors = {};
function channelCursor(ch) {
  const letter = (ch === 0 ? _t('S|stânga') : _t('D|dreapta')).split('|')[0];
  if (!chCursors[letter]) {
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='26' height='24'><path d='M5 3h6M8 3v18M5 21h6' stroke='black' stroke-width='3'/><path d='M5 3h6M8 3v18M5 21h6' stroke='white' stroke-width='1.4'/><text x='14' y='${ch === 0 ? 11 : 22}' font-family='sans-serif' font-weight='700' font-size='11' fill='white' stroke='black' stroke-width='2.5' paint-order='stroke'>${letter}</text></svg>`;
    chCursors[letter] = `url("data:image/svg+xml,${encodeURIComponent(svg)}") 8 12, text`;
  }
  return chCursors[letter];
}
const UNDO_BYTES = 2.5e9; // cât istoric păstrăm (aprox.)
const PREVIEW_SECONDS = 6;
let bufferVersion = 0;
// 1.50: forma de undă a fiecărui sunet (cât timp sunetul există: în fișier sau în istoric)
const PEAKS = new WeakMap();
let untitled = 0;

/** Starea unui fișier deschis în Editor (fiecare fișier are istoricul, selecția și vederea lui). */
const docDefaults = () => ({
  buf: null,
  name: '',
  path: null,
  dirty: false,
  undoStack: [],
  redoStack: [],
  selA: 0,
  selB: 0,
  cursor: 0,
  fpp: 1000, // cadre pe pixel
  scrollF: 0, // primul cadru vizibil
  vzoom: 1, // zoom vertical
  peaks: [],
  bufVersion: 0,
  version: 0, // crește la orice schimbare (pentru copia de siguranță)
  recoveryVersion: null,
  slot: null, // locul copiei de siguranță (0, 1, 2…)
  markers: [], // {id, pos, end, name} în cadre
  playlist: [], // 1.27: Play List = [{id, marker (id-ul unei zone), loops}]
  selCh: null, // 1.18: selecția doar pe un canal (0 = stânga, 1 = dreapta), ca în Cool Edit Pro; null = amândouă
  fileInfo: null, // {format, bits, rate, float} al fișierului de pe disc (pentru „Salvează”)
  clean: null, // 1.34: curățarea emisiunii — {buf, words, items, cur, stats} (cuvintele recunoscute și locurile găsite)
});
const DOC_KEYS = Object.keys(docDefaults());

/** Un fișier MIDI cântat cu instrumentele din fișier (1.32), cu fereastra de progres dacă durează. */
async function renderMidiDelayed(midi, sr, name) {
  const pb = delayedProgress(_t('Deschid „{0}”', name), 250);
  try {
    return await renderMidi(midi, defaultMidiSettings(midi), sr, {
      signal: pb.signal,
      onProgress: async (fr) => {
        pb.set(fr, _t('Cânt notele din „{0}”…', name));
        await new Promise((r) => setTimeout(r, 0));
      },
    });
  } catch (e) {
    if (!(e && e.name === 'AbortError')) toast(_t('Nu am putut cânta „{0}”: {1}', name, (e && e.message) || e), 'error', 8000);
    return null;
  } finally {
    pb.close();
  }
}

export class EditorView {
  constructor(app) {
    window.addEventListener('timeformat', () => this.root && this.draw()); // rigla în bare și bătăi (1.22)
    this.app = app;
    this.docs = []; // fișierele deschise
    this.doc = docDefaults(); // fișierul activ (gol când nu e niciunul deschis)
    this.loop = false;
    this.noiseProfile = null; // rămâne și când treci la alt fișier, ca în Cool Edit
    // vederea (1.24, varianta A aleasă de proprietar): 'wave' (unda), 'freq' (frecvențe, F), 'pan' / 'phase' (stereo)
    this.viewMode = 'wave';
    this.spectro = new SpectroView(() => {
      if (!this.specRaf) this.specRaf = requestAnimationFrame(() => ((this.specRaf = 0), this.draw()));
    });
    this.player = new BufferPlayer();
    this.player.onEnded = () => {
      if (this.plPlay) {
        this.plPlay = null;
        this.updateState();
      }
      this.draw();
    };
    this.plPlay = null; // 1.27: Play List-ul care se redă acum ({buffer, map})
    this.previewPlayer = new BufferPlayer();
    this.build();
    this.updateState();
  }

  build() {
    const b = (ic, label, fn, title, action) => btn(ic, label, fn, { title, action, class: 'opt' });
    this.needsAudio = [];
    this.needsSel = [];
    const A = (el) => (this.needsAudio.push(el), el);
    const S = (el) => (this.needsSel.push(el), el);

    this.fxBtn = A(btn('fx', _t('Efecte'), () => this.openFxMenu(), { title: _t('Efecte: pitch, tempo, egalizator, compresor, ecou, reducere de zgomot…'), class: 'accent fx-btn', action: 'ed-fx' }));
    this.fxBtn.appendChild(icon('down', 14));
    const toolbar = h(
      'div',
      { class: 'toolbar' },
      h(
        'div',
        { class: 'tgroup' },
        b('folder', _t('Deschide'), () => this.openDialog(), _t('Deschide unul sau mai multe fișiere audio (Ctrl+O)'), 'ed-open'),
        (this.recentBtn = btn('recent', null, () => this.recentMenu(), { title: _t('Fișiere audio recente'), action: 'ed-recent' })),
        (this.docBtn = btn('files', _t('Fișiere'), () => this.docMenu(), { title: _t('Fișierele deschise și comenzile pentru fișier (copiază în fișier nou, adaugă la sfârșit, revino la salvat, închide)'), class: 'doc-btn', action: 'ed-docs' })),
        // „Salvează” rescrie fișierul pe loc, în formatul lui; „Salvează ca…” (doar iconiță) alege nume și format
        A(b('save', _t('Salvează'), () => this.save(), _t('Salvează peste fișierul deschis, în același format (Ctrl+S)'), 'ed-quicksave')),
        A(btn('saveas', null, () => this.saveAs(), { title: _t('Salvează ca…: alt nume sau alt format (WAV, FLAC, MP3, Opus…) (Ctrl+Shift+S)'), action: 'ed-save' })),
        A(b('send', _t('În Multitrack'), () => this.sendToMultitrack(), _t('Pune fișierul pe o pistă nouă în Multitrack'), 'ed-send')),
      ),
      h('div', { class: 'tgroup' }, A(btn('undo', null, () => this.undo(), { title: _t('Anulează (Ctrl+Z)'), action: 'ed-undo' })), A(btn('redo', null, () => this.redo(), { title: _t('Refă (Ctrl+Y)'), action: 'ed-redo' }))),
      h(
        'div',
        { class: 'tgroup' },
        S(btn('cut', null, () => this.cut(), { title: _t('Taie (Ctrl+X)'), action: 'ed-cut' })),
        S(btn('copy', null, () => this.copy(), { title: _t('Copiază (Ctrl+C)'), action: 'ed-copy' })),
        A(btn('paste', null, () => this.paste(), { title: _t('Lipește la cursor sau peste selecție (Ctrl+V)'), action: 'ed-paste' })),
        A(btn('mixpaste', null, () => this.mixPaste(), { title: _t('Mix Paste: lipește peste, inserează sau înlocuiește, cu volum și trecere lină (Ctrl+Shift+V)'), action: 'ed-mixpaste' })),
        (this.clipBtn = btn('clipboards', null, () => this.clipMenu(), { title: _t('Clipboard-ul curent (sunt 5; Alt+1…5): Copiază și Taie pun în el, Lipește ia din el'), class: 'clip-btn', action: 'ed-clip' })),
        S(btn('trash', null, () => this.deleteSel(), { title: _t('Șterge selecția (D sau Delete)'), action: 'ed-delete' })),
        S(btn('silence', null, () => this.silenceSel(), { title: _t('Liniște peste selecție'), action: 'ed-silence' })),
        S(btn('trim', null, () => this.trimSel(), { title: _t('Păstrează doar selecția'), action: 'ed-trim' })),
        A(btn('generate', null, () => this.generateSilenceDialog(), { title: _t('Generează liniște de câte secunde vrei (G)'), action: 'ed-gen-silence' })),
      ),
      h(
        'div',
        { class: 'tgroup' },
        this.fxBtn,
        A(btn('amp', _t('Amplifică'), () => this.runEffect('amplify'), { title: _t('Mărește sau micșorează volumul, în procente'), action: 'ed-amp' })),
        A(btn('normalize', _t('Normalizează'), () => this.runEffect('normalize'), { title: _t('Aduce vârful la procentul ales (N)'), action: 'ed-normalize' })),
        (this.fadeInBtn = S(btn('fadein', null, () => this.fade('in'), { title: _t('Fade in pe selecție'), action: 'ed-fadein' }))),
        (this.fadeOutBtn = S(btn('fadeout', null, () => this.fade('out'), { title: _t('Fade out pe selecție'), action: 'ed-fadeout' }))),
      ),
      h(
        'div',
        { class: 'tgroup' },
        (this.markerBtn = A(btn('marker', _t('Markere'), () => this.markerLayer.listDialog(), { title: _t('Lista de markere · M (sau F8) = marker nou la cursor, zonă pe selecție · Ctrl+← / → = la markerul anterior / următor'), action: 'ed-markers' }))),
        A(btn('stats', null, () => this.showStats(), { title: _t('Statistici: vârf, RMS, decalaj DC, distorsiuni, loudness (LUFS)'), action: 'ed-stats' })),
        (this.specBtn = A(btn('spectrum', null, () => this.viewMenu(), { title: _t('Vederea: undă, frecvențe (F), panoramă stereo sau fază stereo'), action: 'ed-spectral', 'aria-pressed': 'false', class: 'view-btn' }))),
        A(btn('freq', null, () => this.freqAnalysis(), { title: _t('Analiză de frecvență: spectrul mediu al selecției (sau al întregului fișier)'), action: 'ed-freq' })),
        A(btn('alert', null, () => problemsDialog(this), { title: _t('Caută probleme (Shift+P): zone tăiate, clicuri, găuri, zgomot de fond, bâzâit — și pune markere la ele'), action: 'ed-problems' })),
      ),
    );
    this.docBtn.appendChild(icon('down', 14));
    // numărul clipboard-ului curent, mic, pe iconiță (butonul rămâne îngust, ca bara să încapă pe un rând)
    this.clipNum = h('span', { class: 'clip-num', 'data-role': 'clip-num', 'aria-hidden': 'true', hidden: true }, '1');
    this.clipBtn.appendChild(this.clipNum);
    // câte fișiere sunt deschise: tot o cifră pe iconiță (cu „Fișiere (3)” bara nu mai încăpea pe un rând la 1707 px)
    this.docNum = h('span', { class: _t('clip-num doc-num'), 'data-role': 'doc-num', 'aria-hidden': 'true', hidden: true }, '1');
    this.docBtn.appendChild(this.docNum);
    this.toolbarMgr = new ToolbarManager('editor', toolbar);
    this.toolbarMgr.apply();

    this.overview = new Overview({
      height: 46,
      total: () => (this.buf ? this.buf.length : 0),
      view: () => [this.scrollF, Math.min(this.buf ? this.buf.length : 0, this.scrollF + this.viewW * this.fpp)],
      setView: (a, b) => this.setViewFrames(a, b),
      cursor: () => this.playheadFrame,
      selection: () => (this.hasSel ? [this.selA, this.selB] : null),
      markers: () => this.markers.map((m) => m.pos),
      contentKey: () => `${this.bufVersion}`,
      // înregistrare nouă (1.52): toată înregistrarea de până acum, fereastra care se vede și capătul
      live: () => (!this.buf && this.rec && this.liveView ? { peaks: recorder.peaks, ...this.liveView, head: recorder.liveFrames(this.liveView.sr) } : null),
      drawContent: (ctx, w, hh) => {
        const fpp = this.buf.length / w;
        for (const pc of this.peaks) drawWaveform(ctx, pc, { x: 0, y: 2, w, h: hh - 4, startFrame: 0, framesPerPx: fpp, color: css('--wave'), clipColor: css('--clip-mark') });
      },
      fit: () => this.fit(),
    });

    this.rulerCanvas = h('canvas', { class: 'ruler-canvas' });
    this.canvas = h('canvas', { class: 'wave-canvas', tabindex: '0', 'aria-label': _t('Forma de undă') });
    this.waveWrap = h('div', { class: 'ed-wave' }, this.canvas);
    // 1.51: scala din dreapta (eșantioane / dB / procente), ca în Cool Edit Pro; se vede la tema „Studio clasic”
    this.ampRuler = h('canvas', { class: 'amp-ruler', 'data-role': 'amp-ruler' });
    this.ampRulerBox = h('div', { class: 'amp-ruler-box', title: _t('Amplitudinea · click dreapta pe undă pentru unități') }, this.ampRuler);
    this.ampRulerBox.addEventListener('contextmenu', (e) => this.waveMenu(e));
    this.hscrollInner = h('div', { class: 'hscroll-inner' });
    this.hscroll = h('div', { class: 'hscroll' }, this.hscrollInner);
    this.hscroll.addEventListener('scroll', () => {
      if (this.ignoreHScroll || !this.buf) return;
      if (Math.abs(this.hscroll.scrollLeft - (this.progScrollLeft ?? -1)) < 1) return; // mutată de program, nu de tine
      this.userScrolled();
      this.scrollF = this.hscroll.scrollLeft * this.fpp;
      this.draw();
    });
    this.info = h('div', { class: 'ed-info' });
    this.hint = h('div', { class: 'ed-sel' }, this.wheelHint());
    this.empty = h(
      'div',
      { class: 'empty-state' },
      h('div', { class: 'empty-icon' }, icon('wave', 42)),
      h('h2', {}, _t('Deschide un fișier audio')),
      h('p', {}, _t('Taie, curăță, aplică efecte, schimbă tonul sau volumul — apoi salvează în formatul dorit.')),
      h('p', { class: 'muted' }, _t('WAV, MP3, FLAC, OGG, Opus, M4A, AIFF. Poți trage fișierul aici din Dolphin sau înregistra direct cu ● (R). Fișierul original nu se modifică până nu salvezi.')),
      btn('folder', _t('Deschide fișier'), () => this.openDialog(), { class: 'accent' }),
    );
    this.transport = new TransportPanel({
      prefix: 'ed',
      onPlay: () => this.togglePlay(),
      onStop: () => (this.rec ? this.stopRecording() : this.stopPlay(true)),
      onLoop: () => this.toggleLoop(),
      onHome: () => this.jump(0),
      onEnd: () => this.buf && this.jump(this.buf.length),
      onRew: () => this.nudge(-5),
      onFf: () => this.nudge(5),
      onZoomIn: () => this.zoom(1 / 1.5),
      onZoomOut: () => this.zoom(1.5),
      onZoomSel: () => this.zoomToSelection(),
      onFit: () => this.fit(),
      onVZoomIn: () => this.vzoomBy(1.5),
      onVZoomOut: () => this.vzoomBy(1 / 1.5),
      onRecord: () => this.toggleRecord(),
      onPause: () => this.togglePause(),
      onTimedRecord: () => this.app.timedRecordDialog(this),
      onMonitor: () => this.app.multitrack.toggleMonitor(),
      onSpeed: (b) => this.app.speedMenu(b),
      onSelEdit: (a, b) => this.buf && this.setSelection(Math.round(a * this.buf.sampleRate), Math.round(b * this.buf.sampleRate)),
      onViewEdit: (a, b) => this.buf && this.setViewFrames(Math.round(a * this.buf.sampleRate), Math.round(b * this.buf.sampleRate)),
    });
    this.main = h(
      'div',
      { class: 'ed-main' },
      this.overview.root,
      h('div', { class: 'ed-ruler' }, this.rulerCanvas),
      h('div', { class: 'ed-wave-row' }, this.waveWrap, this.ampRulerBox),
      h('div', { class: 'ed-bottom' }, this.hscroll),
      h('div', { class: 'ed-status' }, this.info, this.hint),
    );
    // `work`: aici se mută bara din stânga (Organizer) când e afișat Editorul
    this.work = h('div', { class: 'work' }, h('div', { class: 'ed-body' }, this.main, this.empty));
    this.root = h('section', { class: 'view view-ed', 'data-view': 'editor' }, toolbar, this.work, this.transport.root);

    // derularea lină la margini (1.45.1): cât timp tragi lângă margine, vederea curge singură
    this.edge = this.edgeScroller(() => this.dragEv && this.onMove(this.dragEv));
    this.canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    this.canvas.addEventListener('pointermove', (e) => {
      this.onMove(e);
      this.showReadout(e);
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.lastHover = null;
      this.app.setReadout(null);
    });
    this.canvas.addEventListener('pointerup', (e) => this.onUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onUp(e));
    this.canvas.addEventListener('dblclick', () => this.selectAll());
    this.canvas.addEventListener('contextmenu', (e) => this.waveMenu(e));
    this.markerLayer = new MarkerLayer({
      ruler: this.rulerCanvas,
      list: () => this.markers,
      apply: (list) => {
        this.markers = list;
        this.draw();
      },
      snapshot: () => this.undoEntry(),
      commit: (entry) => this.pushUndo(entry),
      toX: (f) => (f - this.scrollF) / this.fpp,
      toPos: (x) => this.frameAt(x),
      edge: (step) => this.edgeScroller(step),
      width: () => this.viewW,
      toSec: (f) => f / (this.buf ? this.buf.sampleRate : 44100),
      fromSec: (sec) => (this.buf ? clamp(Math.round(sec * this.buf.sampleRate), 0, this.buf.length) : 0),
      cursor: () => this.cursor,
      selection: () => (this.hasSel ? [this.selA, this.selB] : null),
      go: (m, edge) => this.goMarker(m, edge),
      playlist: () => this.playlistDialog(),
    });
    this.rulerCanvas.addEventListener('pointerdown', (e) => {
      if (!this.buf || this.markerLayer.pointerDown(e)) return;
      const r = this.rulerCanvas.getBoundingClientRect();
      this.jump(this.frameAt(e.clientX - r.left));
    });
    this.root.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    new ResizeObserver(() => this.draw()).observe(this.waveWrap);
  }

  get viewW() {
    return Math.max(50, this.waveWrap.clientWidth);
  }

  get hasSel() {
    return this.buf && this.selB > this.selA;
  }

  get playheadFrame() {
    if (!this.player.playing) return this.cursor;
    // Play List (1.27): poziția din sunetul lipit → locul din fișier
    if (this.plPlay) {
      const at = sourceAt(this.plPlay.map, this.player.positionFrame);
      return at ? at.frame : this.cursor;
    }
    return this.player.positionFrame;
  }

  updateState() {
    const has = !!this.buf;
    // 1.52: o înregistrare nouă (fără fișier) se vede în zona undei, pe tot ecranul, ca un fișier deschis
    const live = !has && !!this.rec;
    if (this.app.clean) this.app.clean.sync(); // fila „Emisiune” (1.34): alt fișier sau sunet schimbat
    this.main.style.display = has || live ? '' : 'none';
    this.empty.style.display = has || live ? 'none' : 'flex';
    for (const el of this.needsAudio) el.disabled = !has;
    for (const el of this.needsSel) el.disabled = !this.hasSel;
    if (has) {
      const sr = this.buf.sampleRate;
      const ch = this.buf.channels.length;
      const n = this.docs.length;
      this.info.textContent = `${this.name}${this.dirty ? ' •' : ''}   ·   ${formatTime(this.buf.length / sr)}   ·   ${sr} Hz   ·   ${ch === 1 ? 'mono' : ch === 2 ? 'stereo' : ch + _t(' canale')}${this.markers.length ? `   ·   ${this.markers.length} ${this.markers.length === 1 ? 'marker' : _t('markere')}` : ''}${this.playlist.length ? `   ·   Play List: ${this.playlist.length}` : ''}${n > 1 ? _t("   ·   fișierul {0} din {1}", this.docs.indexOf(this.doc) + 1, n) : ''}`;
    }
    this.docNum.hidden = this.docs.length < 2;
    this.docNum.textContent = String(this.docs.length);
    this.docBtn.setAttribute('aria-label', this.docs.length > 1 ? _t("Fișiere ({0} deschise)", this.docs.length) : _t('Fișiere'));
    if (this.app.organizer) this.app.organizer.sync();
    const s = getSettings();
    setTip(this.fadeInBtn, _t("Fade in pe selecție (curba: {0})", curveLabel(s.fadeInCurve || 'lin', 'in')));
    setTip(this.fadeOutBtn, _t("Fade out pe selecție (curba: {0})", curveLabel(s.fadeOutCurve || 'lin', 'out')));
    this.updateTransport();
  }

  updateTransport() {
    const extra = { recording: !!this.rec, monitoring: !!this.app.monitoring, loop: this.loop, paused: this.rec ? !!this.rec.paused : !!this.pausedPlay };
    if (this.rec) {
      const sr = getAudioContext().sampleRate;
      const got = recorder.frames || 0;
      const t = (this.rec.atFrame + got) / sr;
      // durata totală în timp ce înregistrez: fișierul nou crește; într-unul deschis, înregistrarea înlocuiește selecția
      const r = this.rec.range;
      const total = this.buf && r ? (this.buf.length - (r[1] - r[0])) / this.buf.sampleRate + got / sr : got / sr;
      this.transport.update({ ...extra, time: t, sel: null, view: this.buf ? [this.scrollF / sr, Math.min(this.buf.length, this.scrollF + this.viewW * this.fpp) / sr] : [0, 0], total, playing: false });
      return;
    }
    if (!this.buf) {
      this.transport.update({ ...extra, time: 0, sel: null, view: [0, 0], total: 0, playing: false });
      return;
    }
    const sr = this.buf.sampleRate;
    const vEnd = Math.min(this.buf.length, this.scrollF + this.viewW * this.fpp);
    this.transport.update({
      ...extra,
      sr,
      time: this.playheadFrame / sr,
      sel: this.hasSel ? [this.selA / sr, this.selB / sr] : null,
      view: [this.scrollF / sr, vEnd / sr],
      total: this.buf.length / sr,
      playing: this.player.playing,
    });
  }

  // ---------------------------------------------------------------- înregistrare
  /** Înregistrează de la microfon: într-un fișier nou sau, dacă e deschis unul, la cursor (ori peste selecție). */
  /** `ask: false` (înregistrarea programată): fără fereastra cu formatul — se folosește cel salvat. */
  async toggleRecord({ ask = true } = {}) {
    if (this.rec) return this.stopRecording();
    if (this.recAsking) return;
    if (!micSupported()) return toast(_t('Înregistrarea nu e disponibilă aici.'), 'error');
    if (this.player.playing) this.stopPlay(false);
    const s = getSettings();
    const ctxSr = getAudioContext().sampleRate;
    // formatul (1.29, ca „New Waveform” din Cool Edit Pro; 1.29.1 la fiecare înregistrare), dacă nu ai zis „Nu mai
    // întreba”. Cu un fișier deschis alegi și unde: în el (la cursor / peste selecție, în formatul lui) sau într-unul nou.
    let fmt = null;
    let target = this.buf ? 'open' : 'new';
    if (ask && s.recFormatAsk !== false) {
      const sr0 = this.buf ? this.buf.sampleRate : ctxSr;
      const open = this.buf
        ? {
            name: this.name,
            rate: sr0,
            channels: this.buf.channels.length,
            bits: this.doc.fileInfo && this.doc.fileInfo.bits ? this.doc.fileInfo.bits : null,
            where: this.hasSel ? _t('peste selecție ({0})', formatTime((this.selB - this.selA) / sr0)) : _t('la cursor ({0})', formatTime(this.cursor / sr0)),
          }
        : null;
      this.recAsking = true;
      try {
        fmt = await newRecordingDialog(ctxSr, { open });
      } finally {
        this.recAsking = false;
      }
      if (!fmt || this.rec) return;
      target = fmt.target;
      if (target === 'new') setSettings({ recFormat: { rate: fmt.rate, channels: fmt.channels, bits: fmt.bits }, recFormatAsk: fmt.ask });
      else setSettings({ recFormatAsk: fmt.ask });
      if (open) setSettings({ recTarget: target });
      if (target === 'open') fmt = null;
    } else if (!this.buf) fmt = recFormat(ctxSr);
    try {
      await recorder.open(inputDeviceId()); // 1.17: aparatul ales (sau cel conectat automat)
    } catch (e) {
      return toast(_t("Nu pot deschide microfonul: {0}. Verifică dacă e conectat și dacă îl folosește alt program.", (e && e.message) || e), 'error', 8000);
    }
    // fișier nou cu altul deschis: fișierul deschis se lasă deoparte cât înregistrez (rămâne în listă, neschimbat)
    let prevDoc = null;
    if (target === 'new' && this.buf) {
      this.stopPreview();
      prevDoc = this.doc;
      this.doc = docDefaults();
      this.updateState();
      this.app.updateTitle();
    }
    const ctx = getAudioContext();
    const dir = await platform.recordingsDefaultDir();
    const stamp = fileStamp();
    this.rec = {
      range: this.buf ? (this.hasSel ? [this.selA, this.selB] : [this.cursor, this.cursor]) : null,
      atFrame: this.buf ? (this.hasSel ? this.selA : this.cursor) : 0,
      fmt,
      prevDoc,
    };
    recorder.start({
      atFrame: Math.round((ctx.currentTime + 0.1) * ctx.sampleRate),
      // fișier nou: se scrie direct pe disc; inserare într-un fișier deschis: doar în memorie (se salvează cu Salvează ca)
      makeSink: this.buf ? null : (channels) => platform.recordingSink(dir, _t("Inregistrare-{0}", stamp), channels, ctx.sampleRate, 24),
      onData: () => this.invalidate(),
    });
    this.app.meter.setInput(recorder.analysers);
    if (!this.buf) {
      // înregistrare nouă: zona undei apare (în locul panoului gol), cu numele fișierului în care se scrie
      this.updateState();
      const f = fmt || { rate: ctx.sampleRate, channels: 2 };
      const chs = f.channels === 1 ? 'mono' : f.channels === 2 ? 'stereo' : f.channels + _t(' canale');
      this.info.textContent = `${_t("Inregistrare-{0}", stamp)}.wav   ·   ${f.rate} Hz   ·   ${chs}`;
    }
    this.updateTransport();
    this.draw();
    this.recLoop();
  }

  /** Câte cadre are înregistrarea de acum (pentru teste și pentru ceas). */
  recFrames() {
    return recorder.frames || 0;
  }

  /**
   * Butonul Pauză (1.50): cât se redă, oprește pe loc (ca Play); cât se înregistrează, pune înregistrarea pe pauză.
   * Apăsat din nou, continuă de acolo. Bucata de după pauză se lipește de cea de dinainte.
   */
  async togglePause() {
    if (this.rec) {
      const rec = this.rec;
      if (rec.pausing) return;
      rec.pausing = true;
      try {
        if (!rec.paused) {
          if (!(await recorder.pause())) return;
          rec.paused = true;
        } else {
          const ctx = getAudioContext();
          recorder.resume(Math.round((ctx.currentTime + 0.05) * ctx.sampleRate));
          rec.paused = false;
        }
      } finally {
        rec.pausing = false;
        this.updateTransport();
        this.draw();
      }
      return;
    }
    if (this.player.playing) {
      // ține minte locul exact (și cu o selecție, unde Play ar porni iar de la începutul ei)
      const at = Math.round(this.playheadFrame);
      this.stopPlay(false);
      this.pausedPlay = { at };
      this.updateTransport();
      return;
    }
    if (this.pausedPlay) {
      const { at } = this.pausedPlay;
      const inSel = this.hasSel && at >= this.selA && at < this.selB && !this.loop;
      return this.togglePlay(inSel || !this.hasSel ? at : null);
    }
  }

  async stopRecording() {
    const rec = this.rec;
    if (!rec) return;
    const lw = this.liveView; // 1.52: fereastra înregistrării noi, ca fișierul să rămână în aceeași imagine
    this.liveView = null;
    this.pausedPlay = null;
    const res = await recorder.stop();
    this.rec = null;
    if (!this.app.monitoring) {
      this.app.meter.setInput(null);
      recorder.close();
    }
    const sr = getAudioContext().sampleRate;
    if (!res || res.frames < sr * 0.05) {
      if (rec.prevDoc && !this.buf && this.docs.includes(rec.prevDoc)) {
        // nimic înregistrat: revii la fișierul de dinainte
        this.doc = rec.prevDoc;
        this.updateState();
        this.app.updateTitle();
      }
      this.updateTransport();
      this.draw();
      return toast(_t('Înregistrarea a fost prea scurtă.'));
    }
    let piece = ops.makeBuffer(sr, res.channels);
    if (!rec.range) {
      const name = res.path ? platform.basename(res.path) : 'Inregistrare.wav';
      // formatul ales (1.29): canalele și rata se schimbă acum; fișierul de pe disc se rescrie cu biții aleși
      const fmt = rec.fmt || { rate: sr, channels: res.channels.length, bits: 24 };
      const same = fmt.rate === sr && fmt.channels === res.channels.length && fmt.bits === 24;
      if (!same) {
        piece = convertRecording(res.channels, sr, fmt);
        if (res.path && !res.writeError) {
          try {
            const sink = await platform.createSinkReplace(res.path, 'wav');
            await writeBuffer(piece, { format: 'wav', bits: fmt.bits, sink });
          } catch (e) {
            res.writeError = e;
          }
        }
      }
      const d = this.setBuffer(piece, name, res.path);
      d.fileInfo = { format: 'wav', bits: fmt.bits, rate: piece.sampleRate, float: fmt.bits === 32 }; // cum e fișierul pe disc
      if (!res.path) this.dirty = true; // în browser nu există fișier pe disc
      if (res.path) addRecent('recentAudio', res.path, name);
      this.updateState();
      if (lw) {
        // aceeași fereastră ca în timpul înregistrării (și dacă fișierul e mai scurt decât ea)
        const k = piece.sampleRate / lw.sr;
        d.keepFpp = lw.fpp * k;
        this.fpp = clamp(lw.fpp * k, 0.05, this.maxFpp());
        this.scrollF = Math.max(0, lw.start * k);
      }
      this.app.updateTitle();
    } else {
      const [a, b] = rec.range;
      // în formatul fișierului deschis (1.29.1): și rata lui, dacă e alta decât cea la care merge placa de sunet
      if (this.buf.sampleRate !== sr) piece = convertRecording(res.channels, sr, { rate: this.buf.sampleRate, channels: this.buf.channels.length });
      this.apply(ops.replace(this.buf, a, b, piece), a, a + piece.length, null, { a, b, len: piece.length });
    }
    if (res.writeError) toast(_t("Atenție: nu am putut scrie fișierul pe disc ({0}). Salvează-l cu „Salvează ca…”.", res.writeError.message || res.writeError), 'error', 9000);
    else toast(_t("Înregistrare gata ({0}){1}.", formatTime(piece.length / piece.sampleRate), res.path ? `: ${res.path}` : ''), 'ok', 6000);
  }

  /** În timp ce înregistrez într-un fișier deschis: capătul înregistrării rămâne la vedere (vederea merge după el). */
  followRecording() {
    if (!this.rec || !this.buf) {
      this.recLen = 0;
      return;
    }
    const ctxSr = getAudioContext().sampleRate;
    const head = this.rec.atFrame + (recorder.liveFrames(ctxSr) * this.buf.sampleRate) / ctxSr;
    this.recLen = head;
    // 1.51: vederea alunecă odată cu capătul (ca în Cool Edit Pro), nu sare câte o pagină; pe pixeli întregi, ca unda
    // să nu „tremure”
    if (!this.rec.paused && (head - this.scrollF) / this.fpp > this.viewW * 0.85) this.scrollF = Math.max(0, Math.floor((head - this.viewW * 0.85 * this.fpp) / this.fpp) * this.fpp);
  }

  /** Cât timp se înregistrează într-un fișier deschis, unda se desenează la fiecare cadru al ecranului (1.51). */
  recLoop() {
    if (!this.rec) return;
    this.draw();
    requestAnimationFrame(() => this.recLoop());
  }

  /**
   * Treptele scalei din dreapta (1.51), pentru o bandă de înălțime `laneH`: valori de amplitudine (0…1, pozitive) la
   * care se pun numere, cât să încapă la cel puțin ~16 px una de alta. Unitățile: eșantioane pe 16 biți (ca în Cool Edit
   * Pro), dB sau procente (click dreapta pe undă → „Scara de volum”).
   */
  ampTicks(laneH) {
    const half = (laneH / 2 - 4) * 0.92;
    const g = this.vzoom || 1;
    const mode = getSettings().ampScale || 'smpl';
    const top = 1 / g; // amplitudinea de la marginea de sus
    if (mode === 'db') {
      const out = [];
      for (const d of [0, -1, -2, -3, -4, -6, -9, -12, -18, -24, -30, -36, -48, -60]) {
        const a = Math.pow(10, d / 20);
        if (a <= top * 1.0001 && (!out.length || (out[out.length - 1].a - a) * g * half >= 16)) out.push({ a, t: d === 0 ? '0' : String(d).replace('-', '−') });
      }
      return { mode, unit: 'dB', ticks: out };
    }
    const full = mode === 'pct' ? 100 : 32768;
    const span = top * full;
    // pasul: 1, 2 sau 5 × 10^k, cel puțin ~18 px
    const per = span / Math.max(1, half / 18);
    const p10 = Math.pow(10, Math.floor(Math.log10(per)));
    const step = [1, 2, 5, 10].map((m) => m * p10).find((x) => x >= per) || 10 * p10;
    const out = [];
    for (let v = 0; v <= span + 1e-9; v += step) out.push({ a: v / full, t: String(Math.round(v * 100) / 100) });
    return { mode, unit: mode === 'pct' ? '%' : 'smpl', ticks: out };
  }

  /** Scala din dreapta (1.51, tema „Studio clasic”): pentru fiecare canal, numerele de sus până jos, cu gradații. */
  drawAmpRuler(hgt, nch, laneH) {
    const RW = Math.max(30, this.ampRulerBox.clientWidth);
    const ctx = fitCanvas(this.ampRuler, RW, hgt);
    ctx.fillStyle = css('--panel-2');
    ctx.fillRect(0, 0, RW, hgt);
    ctx.fillStyle = css('--line-strong');
    ctx.fillRect(0, 0, 1, hgt);
    if (getSettings().ampScale === 'off') return;
    const { unit, ticks } = this.ampTicks(laneH);
    const half = (laneH / 2 - 4) * 0.92;
    const g = this.vzoom || 1;
    ctx.font = '10px Tahoma, Verdana, Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < nch; c++) {
      const mid = c * laneH + laneH / 2;
      if (c > 0) {
        ctx.fillStyle = css('--line-strong');
        ctx.fillRect(0, Math.round(c * laneH), RW, 1);
      }
      for (const { a, t } of ticks) {
        for (const sgn of a === 0 ? [1] : [1, -1]) {
          const y = Math.round(mid - sgn * a * g * half) + 0.5;
          if (y < c * laneH + 4 || y > (c + 1) * laneH - 4) continue;
          ctx.fillStyle = css('--text');
          ctx.fillRect(1, y - 0.5, 5, 1);
          const label = sgn < 0 && t !== '0' ? (unit === 'dB' ? t : `−${t}`) : t;
          ctx.fillText(label, 9, y);
        }
      }
    }
    // unitățile, sus în colț
    ctx.fillStyle = css('--text-dim');
    ctx.font = '9px Tahoma, Verdana, Inter, system-ui, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(unit, RW - ctx.measureText(unit).width - 3, 2);
  }

  /** Liniile punctate de ajutor pe undă, la numerele din scala din dreapta (1.51, „Studio clasic”). */
  drawCeGrid(ctx, y, laneH, x1) {
    if (getSettings().ampScale === 'off') return;
    const { ticks } = this.ampTicks(laneH);
    const half = (laneH / 2 - 4) * 0.92;
    const mid = y + laneH / 2;
    const g = this.vzoom || 1;
    ctx.save();
    ctx.fillStyle = css('--grid-soft');
    for (const { a } of ticks) {
      if (a === 0) continue;
      for (const sgn of [1, -1]) {
        const yy = Math.round(mid - sgn * a * g * half);
        if (yy < y + 2 || yy > y + laneH - 2) continue;
        for (let x = 0; x < x1; x += 4) ctx.fillRect(x, yy, 2, 1);
      }
    }
    ctx.restore();
  }

  /** Unda care se înregistrează acum, desenată pe loc peste fișier, de la locul înregistrării (1.15), cu capătul roșu. */
  /**
   * Scara de volum din stânga undei (1.18, ca rigla verticală din Cool Edit Pro): sus = cel mai tare cât se vede
   * (0 dB la zoom normal), liniile punctate = jumătate (−6 dB), mijlocul = liniște. Ține cont de zoom-ul vertical.
   * Click dreapta pe undă → „Scara de volum”: dB, procente sau ascunsă.
   */
  drawAmpScale(ctx, y, laneH, x) {
    const mode = getSettings().ampScale || 'db';
    if (mode === 'off' || laneH < 70) return;
    const half = (laneH / 2 - 4) * 0.92;
    const mid = y + laneH / 2;
    const g = this.vzoom || 1;
    const num = (v) => (Math.abs(v - Math.round(v)) < 0.05 ? String(Math.round(v)) : v.toFixed(1).replace('.', dec()));
    const lab = (a) => (a <= 0 ? (mode === 'pct' ? '0%' : '−∞') : mode === 'pct' ? `${num(a * 100)}%` : `${num(20 * Math.log10(a)).replace('-', '−')} dB`);
    ctx.save();
    ctx.font = '600 10px Inter, system-ui, sans-serif';
    ctx.fillStyle = css('--text-dim');
    ctx.textBaseline = 'middle';
    ctx.fillText(lab(1 / g), x, Math.round(mid - half) + 8);
    ctx.fillText(lab(0.5 / g), x, Math.round(mid - half * 0.5) - 7);
    ctx.fillText(lab(0), x, Math.round(mid) - 7);
    ctx.restore();
  }

  drawLiveTake(ctx, w, hgt, nch, laneH) {
    const ctxSr = getAudioContext().sampleRate;
    const frames = recorder.liveFrames(ctxSr);
    const fppRec = (this.fpp * ctxSr) / this.buf.sampleRate;
    const x0 = (this.rec.atFrame - this.scrollF) / this.fpp;
    const x1 = x0 + frames / fppRec;
    if (x1 < 0 || x0 > w) return;
    const a = Math.max(0, x0);
    const b = Math.min(w, x1);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(a, 0, b - a, hgt);
    // unda nouă arată ca restul fișierului (aceeași culoare); doar capătul e roșu
    for (let c = 0; c < nch; c++) drawLivePeaks(ctx, recorder.peaks, { x0, fpp: fppRec, w, y: c * laneH, h: laneH, color: css('--wave'), vzoom: this.vzoom });
    ctx.fillStyle = '#ff4a3d';
    if (x1 >= 0 && x1 <= w) ctx.fillRect(Math.round(x1), 0, 2, hgt);
  }

  /**
   * Înregistrare nouă, fără fișier deschis (1.52, varianta A aleasă de proprietar: „vreau să-mi apară unda ce o
   * înregistrez pe tot ecranul, nu doar într-un cadran mic”): unda ocupă toată zona undei, ca la un fișier deschis —
   * câte o bandă pe canal (S / D), rigla de timp, dunga de sus, scala —, într-o fereastră de lățime fixă care curge
   * ca o bandă (liveWindow: capătul la 85 %, fără să se strângă). Rotița pe dunga de sus sau pe riglă: câte secunde se
   * văd (5 s – 2 minute); pe undă: mărimea undei (ca la un fișier deschis). După Stop, fișierul rămâne în aceeași
   * imagine (vezi stopRecording). Până la 1.51, unda stătea într-o căsuță de 220 px pe panoul gol.
   */
  drawLiveFull() {
    const w = this.viewW;
    const hgt = Math.max(60, this.waveWrap.clientHeight);
    const sr = getAudioContext().sampleRate;
    const head = recorder.liveFrames(sr);
    const { start, fpp } = liveWindow(head, sr, w, this.liveSecs || 20);
    this.liveView = { start, fpp, sr };
    const ce = document.documentElement.dataset.layout === 'ce';
    const rctx = fitCanvas(this.rulerCanvas, w, RULER_H);
    drawRuler(rctx, w, RULER_H, start / sr, sr / fpp, { bg: css('--panel-2'), tick: css('--line-strong'), text: css('--text-muted'), line: css('--line'), flip: ce }, getSettings().timeFormat === 'bars' ? currentTempo() : null);
    const ctx = fitCanvas(this.canvas, w, hgt);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, w, hgt);
    // câte benzi: cum va fi fișierul (formatul ales); unde se potrivește cu microfonul, fiecare canal are unda lui
    const recCh = recorder.chPeaks ? recorder.chPeaks.length : 0;
    const nch = Math.max(1, (this.rec.fmt && this.rec.fmt.channels) || recCh || 1);
    const laneH = hgt / nch;
    const x0 = -start / fpp;
    for (let c = 0; c < nch; c++) {
      const y = c * laneH;
      const mid = y + laneH / 2;
      ctx.fillStyle = css('--grid');
      ctx.fillRect(0, Math.round(mid), w, 1);
      ctx.fillStyle = css('--grid-soft');
      ctx.fillRect(0, Math.round(mid - (laneH / 2 - 4) * 0.92 * 0.5), w, 1);
      ctx.fillRect(0, Math.round(mid + (laneH / 2 - 4) * 0.92 * 0.5), w, 1);
      const pk = recCh === nch ? recorder.chPeaks[c] : recorder.peaks;
      drawLivePeaks(ctx, pk, { x0, fpp, w, y: y + 4, h: laneH - 8, color: css('--wave'), vzoom: this.vzoom });
      if (!ce) this.drawAmpScale(ctx, y, laneH, nch > 1 ? 22 : 6);
      else this.drawCeGrid(ctx, y, laneH, w);
      if (c > 0) {
        ctx.fillStyle = css('--line-strong');
        ctx.fillRect(0, y, w, 1);
      }
      if (nch > 1) {
        ctx.fillStyle = ce ? '#ffffff' : css('--text-muted');
        ctx.font = ce ? "bold 11px Tahoma, Verdana, 'DejaVu Sans', sans-serif" : '600 10px Inter, system-ui, sans-serif';
        ctx.fillText(nch === 2 ? (c === 0 ? _t('S|stânga') : _t('D|dreapta')).split('|')[0] : String(c + 1), 6, y + 14);
      }
    }
    if (ce) this.drawAmpRuler(hgt, nch, laneH);
    // eticheta: cât s-a înregistrat (mică, în colț; ceasul mare arată același timp)
    const t = _t("● Înregistrez  {0}", formatTime(head / sr));
    ctx.font = '700 13px Inter, system-ui, sans-serif';
    // după scala de volum din stânga (în tema clasică scala e în dreapta, deci lângă S / D)
    const bx = ce ? (nch > 1 ? 22 : 10) : nch > 1 ? 70 : 54;
    const tw = ctx.measureText(t).width + 20;
    ctx.fillStyle = 'rgba(40, 6, 4, 0.85)';
    ctx.fillRect(bx, 6, tw, 24);
    ctx.fillStyle = '#ff5a4f';
    ctx.fillText(t, bx + 10, 23);
    if (this.vzoom > 1) {
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = css('--text-muted');
      const z = _t("Zoom vertical ×{0}", +this.vzoom.toFixed(1));
      ctx.fillText(z, w - ctx.measureText(z).width - 10, 16);
    }
    // linia înregistrării: roșie, la fel de vizibilă ca linia de redare
    drawPlayhead(ctx, Math.min(w - 3, Math.round((head - start) / fpp)), 0, hgt, '#ff4a3d');
    this.overview.draw();
    this.updateTransport();
  }


  // ---------------------------------------------------------------- încărcare
  // ---------------------------------------------------------------- fișierele deschise
  get anyDirty() {
    return this.docs.some((d) => d.dirty);
  }

  get dirtyCount() {
    return this.docs.filter((d) => d.dirty).length;
  }

  findDoc(path) {
    return path ? this.docs.find((d) => d.path === path) : null;
  }

  /** Fișier nou în listă, devine cel activ. */
  newDoc(buffer, name, path, markers = [], playlist = []) {
    this.stopPlay(false);
    this.stopPreview();
    const d = docDefaults();
    this.docs.push(d);
    this.doc = d;
    this.buf = buffer;
    this.name = name;
    this.path = path || null;
    this.markers = (markers || []).filter((m) => m.pos <= buffer.length).map((m) => (isRegion(m) && m.end > buffer.length ? { ...m, end: buffer.length } : m));
    this.playlist = cleanPlaylist(playlist, this.markers);
    this.version = 1;
    this.rebuildPeaks();
    this.updateState();
    this.app.updateTitle();
    requestAnimationFrame(() => this.fit());
    return d;
  }

  /** Păstrat pentru codul vechi: deschide bufferul ca fișier nou. */
  setBuffer(buffer, name, path, markers = []) {
    return this.newDoc(buffer, name, path, markers);
  }

  activate(d) {
    if (!d || d === this.doc) return;
    if (this.rec) return toast(_t('Oprește întâi înregistrarea.')); // înregistrarea intră în fișierul de acum
    this.stopPlay(false);
    this.pausedPlay = null;
    this.stopPreview();
    this.doc = d;
    this.updateState();
    this.app.updateTitle();
    this.draw();
  }

  /** Fișierele deschise (butonul „Fișiere” și Fereastră, în meniul de sus). */
  docItems() {
    return this.docs.length ? this.docs.map((d, i) => ({ id: `doc-${i}`, label: `${d === this.doc ? '● ' : ''}${d.name}${d.dirty ? '  •' : ''}`, action: () => this.activate(d) })) : [{ label: _t('Niciun fișier deschis'), disabled: true }];
  }

  docMenu() {
    const r = this.docBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [
      { heading: _t('Fișiere deschise') },
      ...this.docItems(),
      { sep: true },
      { id: 'copy-new', label: _t('Copiază selecția într-un fișier nou'), disabled: !this.hasSel, action: () => this.copyToNew() },
      { id: 'save-sel', label: _t('Salvează selecția ca…'), disabled: !this.hasSel, action: () => this.saveSelectionAs() },
      { id: 'append', label: _t('Adaugă fișiere la sfârșit…'), disabled: !this.buf, action: () => this.appendDialog() },
      { id: 'revert', label: _t('Revino la versiunea salvată'), disabled: !this.buf || !this.path || !this.dirty || !platform.isDesktop, action: () => this.revert() },
      { sep: true },
      { id: 'close-doc', label: _t('Închide fișierul'), key: 'Ctrl+W', disabled: !this.buf, action: () => this.closeDoc() },
      { sep: true },
      { id: 'batch', label: _t('Procesare în serie (mai multe fișiere)…'), action: () => batchDialog(this) },
    ]);
  }

  async closeDoc(d = this.doc) {
    if (!d || !d.buf) return false;
    if (this.rec) return toast(_t('Oprește întâi înregistrarea.')), false;
    this.activate(d);
    if (!(await this.confirmDiscard())) return false;
    this.clearRecovery(d);
    this.stopPlay(false);
    const i = this.docs.indexOf(d);
    this.docs.splice(i, 1);
    this.doc = this.docs[Math.min(i, this.docs.length - 1)] || docDefaults();
    this.updateState();
    this.app.updateTitle();
    if (this.buf) this.draw();
    return true;
  }

  async openDialog() {
    const files = await platform.pickAudioFiles(true);
    for (const f of files) await this.loadFile(f);
  }

  /** Citește un fișier (cu markerele din WAV) și îl deschide; dacă e deja deschis, doar trece la el. */
  async loadFile(f) {
    const open = this.findDoc(f.path);
    if (open) {
      this.activate(open);
      return toast(_t("„{0}” e deja deschis.", f.name), 'info', 2500);
    }
    const pb = f.data.byteLength > 30e6 ? progressBox(_t('Deschid fișierul')) : null;
    if (pb) pb.set(0.3, _t("Citesc „{0}”…", f.name));
    try {
      // fișier MIDI (1.32): cântat prin sintetizatorul din program, se deschide ca sunet nou (Salvează întreabă unde)
      if (isMidiName(f.name)) {
        if (pb) pb.close();
        let midi;
        try {
          midi = parseSmf(f.data);
        } catch {
          return toast(_t('„{0}” nu e un fișier MIDI pe care să-l pot citi.', f.name), 'error', 7000);
        }
        const r = await renderMidiDelayed(midi, getAudioContext().sampleRate, f.name);
        if (!r) return;
        const d = this.newDoc({ sampleRate: r.sampleRate, length: r.length, channels: r.channels }, `${platform.stripExt(f.name)}.wav`, null);
        d.fileInfo = null;
        this.dirty = true;
        this.updateState();
        this.app.updateTitle();
        return toast(_t('„{0}” s-a deschis ca sunet, cântat de sintetizatorul din program. Pentru instrumente pe canale, pune-l în Multitrack.', f.name), 'ok', 7000);
      }
      // PCM brut (1.28): fără antet, deci întrebăm cum e făcut
      if (isRawName(f.name)) {
        if (pb) pb.close();
        const rp = await rawOpenDialog(f.name, f.data.byteLength);
        if (!rp) return;
        const d = this.newDoc(decodeRaw(f.data, rp), f.name, f.path);
        d.fileInfo = null;
        if (f.path) addRecent('recentAudio', f.path, f.name);
        return;
      }
      const wm = parseWavMarkers(f.data); // înainte de decodare (decodarea „consumă” datele)
      const info = audioFileInfo(f.data, f.path || f.name);
      const buffer = await decodeAudio(f.data);
      const markers = wm && wm.markers.length ? scaleMarkers(wm.markers, buffer.sampleRate / (wm.sampleRate || buffer.sampleRate)) : [];
      const d = this.newDoc(buffer, f.name, f.path, markers, wm && wm.playlist ? wm.playlist : []);
      d.fileInfo = info;
      if (f.path) addRecent('recentAudio', f.path, f.name);
      if (markers.length) toast(_t("„{0}”: {1} {2} citite din fișier.", f.name, markers.length, markers.length === 1 ? 'marker' : _t('markere')), 'info', 3000);
    } catch {
      toast(_t("Nu pot deschide „{0}”: formatul nu e suportat sau fișierul e deteriorat.", f.name), 'error', 6000);
    } finally {
      if (pb) pb.close();
    }
  }

  /** Deschide un buffer deja decodat (de ex. din Multitrack). Lucrăm pe o copie. */
  openBuffer({ name, path, buffer, select, fileInfo = null, link = null }) {
    let d = this.findDoc(path);
    if (d) {
      this.activate(d);
      if (link) {
        // era deja deschis: de acum e legat de clip; dacă avea modificări, clipurile le primesc acum
        d.mtLink = link;
        if (d.dirty) this.app.multitrack.sourceEdited(link, null, d.buf, null);
      }
    } else {
      const copy = ops.makeBuffer(buffer.sampleRate, buffer.channels.map((c) => c.slice()));
      d = this.newDoc(copy, name, path);
      d.fileInfo = fileInfo;
      d.mtLink = link;
      this.loadMarkersFromDisk(d);
    }
    if (select && select[1] - select[0] > 0 && (select[0] > 0 || select[1] < this.buf.length)) {
      this.selA = clamp(select[0], 0, this.buf.length);
      this.selB = clamp(select[1], 0, this.buf.length);
      this.cursor = this.selA;
      this.updateState();
      this.draw();
      toast(link ? _t('Am deschis tot fișierul; partea folosită în clip e selectată. Ce modifici aici se vede și în Multitrack.') : _t('Am deschis tot fișierul; partea folosită în clip e selectată.'), 'info', 5000);
    }
  }

  /** Markerele salvate în WAV-ul de pe disc, pentru un fișier venit din Multitrack. */
  async loadMarkersFromDisk(d) {
    if (!platform.isDesktop || !d.path || !/\.wav$/i.test(d.path)) return;
    try {
      const f = await platform.readAudioPath(d.path);
      const wm = parseWavMarkers(f.data);
      if (!wm || !wm.markers.length || d.markers.length || d.undoStack.length || !this.docs.includes(d)) return;
      d.markers = scaleMarkers(wm.markers, d.buf.sampleRate / (wm.sampleRate || d.buf.sampleRate)).filter((m) => m.pos <= d.buf.length);
      d.playlist = cleanPlaylist(wm.playlist, d.markers);
      if (d === this.doc) {
        this.updateState();
        this.draw();
      }
    } catch {
      /* fără markere */
    }
  }

  /** Copiază selecția într-un fișier nou (ca „Copy to New” din Cool Edit). */
  copyToNew() {
    if (!this.needSel()) return;
    const piece = this.selPiece();
    const markers = trimMarkers(this.markers, this.selA, this.selB);
    this.newDoc(piece, _t("Fără titlu {0}", ++untitled), null, markers);
    this.dirty = true;
    this.updateState();
    this.app.updateTitle();
    toast(_t('Selecția e acum un fișier nou (nesalvat). Îl găsești și în lista „Fișiere”.'), 'ok', 4000);
  }

  /** Adaugă unul sau mai multe fișiere la sfârșitul celui deschis (ca „Open Append” din Cool Edit). */
  async appendDialog() {
    if (!this.buf) return;
    const files = await platform.pickAudioFiles(true);
    if (!files.length) return;
    let out = this.buf;
    let markers = this.markers;
    const start = this.buf.length;
    const names = [];
    for (const f of files) {
      try {
        const wm = parseWavMarkers(f.data);
        const piece = await decodeAudio(f.data);
        if (piece.sampleRate !== out.sampleRate) throw new Error(_t('rată diferită'));
        const at = out.length;
        out = ops.replace(out, at, at, piece);
        if (wm && wm.markers.length) markers = [...markers, ...scaleMarkers(wm.markers, piece.sampleRate / (wm.sampleRate || piece.sampleRate)).map((m) => ({ ...m, pos: m.pos + at, end: isRegion(m) ? m.end + at : null }))];
        names.push(f.name);
      } catch {
        toast(_t("Nu pot adăuga „{0}”.", f.name), 'error', 5000);
      }
    }
    if (!names.length) return;
    const entry = this.undoEntry();
    const old = this.buf;
    this.buf = out;
    this.syncToMultitrack(old);
    this.markers = markers;
    this.selA = start;
    this.selB = out.length;
    this.cursor = start;
    this.rebuildPeaks();
    this.pushUndo(entry);
    this.fit();
    toast(_t("Adăugat la sfârșit: {0}.", names.join(', ')), 'ok', 3500);
  }

  /** Renunță la modificări și citește din nou fișierul de pe disc. */
  async revert() {
    if (!this.buf || !this.path) return;
    const ok = await confirmBox(_t('Revii la versiunea salvată?'), _t("Toate modificările din „{0}” se pierd și fișierul se citește din nou de pe disc. Nu se poate anula.", this.name), _t('Revino la salvat'), _t('Renunță'), true);
    if (!ok) return;
    try {
      const f = await platform.readAudioPath(this.path);
      const wm = parseWavMarkers(f.data);
      const info = audioFileInfo(f.data, this.path);
      const buffer = await decodeAudio(f.data);
      this.doc.fileInfo = info;
      this.stopPlay(false);
      this.clearRecovery(this.doc);
      const old = this.buf;
      this.buf = buffer;
      this.syncToMultitrack(old);
      this.markers = wm && wm.markers.length ? scaleMarkers(wm.markers, buffer.sampleRate / (wm.sampleRate || buffer.sampleRate)) : [];
      this.playlist = cleanPlaylist(wm && wm.playlist, this.markers);
      this.undoStack = [];
      this.redoStack = [];
      this.selA = this.selB = this.cursor = 0;
      this.dirty = false;
      this.version++;
      this.rebuildPeaks();
      this.updateState();
      this.app.updateTitle();
      this.fit();
      toast(_t('Am revenit la fișierul salvat.'), 'ok', 2500);
    } catch {
      toast(_t('Nu pot citi fișierul de pe disc (a fost mutat sau șters?).'), 'error', 6000);
    }
  }

  /**
   * Forma de undă a sunetului de acum (1.50): se păstrează pentru fiecare sunet (Ctrl+Z / Ctrl+Y nu o mai calculează
   * din nou) și, după o editare cunoscută (`edit` = {a, b, len}, față de sunetul `from`), se face din cea veche, fără
   * să citească tot sunetul; unde a ieșit aproximativă, se reface exact pe bucăți, cu fereastra liberă.
   */
  rebuildPeaks(edit = null, from = null) {
    const buf = this.buf;
    if (!buf) {
      this.peaks = [];
      this.bufVersion = ++bufferVersion;
      return;
    }
    let pk = PEAKS.get(buf);
    if (!pk) {
      const old = from && edit && from.channels.length === buf.channels.length ? PEAKS.get(from) : null;
      pk = buf.channels.map((_, i) => (old && old[i] ? new PeakCache(buf, i, { from: { cache: old[i], edit } }) : new PeakCache(buf, i)));
      PEAKS.set(buf, pk);
    }
    this.peaks = pk;
    this.bufVersion = ++bufferVersion;
    if (pk.some((p) => p.approx)) this.refinePeaks(buf, pk);
  }

  /** Reface exact, în fundal, unda aproximată după o editare; se oprește dacă între timp sunetul s-a schimbat. */
  refinePeaks(buf, pk) {
    if (pk.refining) return;
    pk.refining = true;
    const step = makeYield(8);
    (async () => {
      try {
        for (const p of pk) if (!(await p.refine(step, () => this.buf !== buf))) return;
        if (this.buf === buf) {
          this.bufVersion = ++bufferVersion;
          this.draw();
        }
      } finally {
        pk.refining = false;
        step.close();
      }
    })();
  }

  async confirmDiscard() {
    if (!this.dirty) return true;
    const v = await modal({
      title: _t('Modificări nesalvate'),
      body: h('p', {}, _t("„{0}” are modificări nesalvate în Editor. Ce faci cu ele?", this.name)),
      buttons: [
        { label: _t('Renunță'), value: 'cancel' },
        { label: _t('Nu salva'), value: 'discard', danger: true },
        { label: _t('Salvează…'), value: 'save', primary: true },
      ],
    });
    if (v === 'save') return !!(await this.save());
    if (v === 'discard') this.clearRecovery(this.doc);
    return v === 'discard';
  }

  // ---------------------------------------------------------------- salvare automată (copii de siguranță)
  /** Scrie o copie de siguranță (WAV pe 32 de biți) pentru fiecare fișier schimbat. false = încearcă mai târziu. */
  async autosave() {
    if (!platform.isDesktop || !this.docs.some((d) => d.dirty)) return true;
    if (this.busy || this.player.playing || this.dragging) return false;
    let wrote = 0;
    for (const d of this.docs) {
      if (!d.buf || !d.dirty || d.recoveryVersion === d.version) continue;
      if (d.slot == null) d.slot = this.freeSlot();
      const sink = await platform.recoverySink(d.slot);
      if (!sink) continue;
      const version = d.version;
      try {
        await writeBuffer(d.buf, { format: 'wav', bits: 32, sink });
        await platform.recoveryWriteMeta(d.slot, { name: d.name, path: d.path, savedAt: Date.now(), sampleRate: d.buf.sampleRate, length: d.buf.length, markers: d.markers, playlist: d.playlist });
        d.recoveryVersion = version;
        wrote++;
      } catch {
        await sink.abort();
      }
    }
    if (wrote) toast(wrote === 1 ? _t('Copie de siguranță din Editor salvată.') : _t("Copii de siguranță pentru {0} fișiere din Editor salvate.", wrote), 'ok', 2000);
    return true;
  }

  freeSlot() {
    const used = new Set(this.docs.map((d) => d.slot).filter((x) => x != null));
    let i = 0;
    while (used.has(i)) i++;
    return i;
  }

  /** Șterge copia de siguranță a unui fișier (după salvare, „Nu salva” sau închidere). */
  clearRecovery(d = this.doc) {
    d.recoveryVersion = null;
    if (d.slot == null) return Promise.resolve();
    const slot = d.slot;
    d.slot = null;
    return platform.recoveryClear(slot);
  }

  // ---------------------------------------------------------------- fișiere recente
  recentMenu() {
    const r = this.recentBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [{ heading: _t('Fișiere audio recente') }, ...this.recentItems()]);
  }

  /** Fișierele recente (butonul „Recente” și Fișier → Recente). */
  recentItems() {
    const list = getSettings().recentAudio || [];
    return list.length ? list.map((x) => ({ help: 'menu-recent-audio', label: x.name, action: () => this.openRecent(x.path) })) : [{ label: _t('Nimic încă'), disabled: true }];
  }

  async openRecent(path) {
    if (!(await platform.fileExists(path))) {
      removeRecent('recentAudio', path);
      return toast(_t("Fișierul nu mai există: {0}", path), 'error', 6000);
    }
    await this.loadFile(await platform.readAudioPath(path));
  }

  // ---------------------------------------------------------------- desenare
  updateHScroll() {
    if (!this.buf) return;
    // și după o mărire a ferestrei: niciodată mai departe decât tot fișierul
    if (this.fpp > this.maxFpp()) this.fpp = this.maxFpp();
    const len = Math.max(this.buf.length, this.recLen || 0); // în timp ce înregistrez, fișierul „crește”
    const pad = this.rec ? Math.round(this.viewW * 0.35) : 40; // la înregistrare rămâne loc în dreapta capătului
    const totalPx = len / this.fpp;
    this.hscrollInner.style.width = `${Math.ceil(totalPx + pad)}px`;
    const maxF = Math.max(0, len - this.viewW * this.fpp + pad * this.fpp);
    this.scrollF = clamp(this.scrollF, 0, maxF);
    this.ignoreHScroll = true;
    this.hscroll.scrollLeft = this.scrollF / this.fpp;
    this.progScrollLeft = this.hscroll.scrollLeft;
    this.ignoreHScroll = false;
  }

  invalidate() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => {
      this.pending = false;
      this.draw();
    });
  }

  draw() {
    if (!this.root.isConnected) return this.updateTransport();
    if (!this.buf) return this.rec ? this.drawLiveFull() : this.updateTransport();
    this.followRecording();
    this.updateHScroll();
    const w = this.viewW;
    const hgt = Math.max(60, this.waveWrap.clientHeight);
    const sr = this.buf.sampleRate;
    const pps = sr / this.fpp;
    const rctx = fitCanvas(this.rulerCanvas, w, RULER_H);
    // 1.51: tema „Studio clasic” (ca în Cool Edit Pro): rigla sub undă (gradațiile sus), scala în dreapta, cursorul punctat
    const ce = document.documentElement.dataset.layout === 'ce';
    // în bare și bătăi (1.22, tempo-ul proiectului) când ceasul e în formatul acela
    drawRuler(rctx, w, RULER_H, this.scrollF / sr, pps, { bg: css('--panel-2'), tick: css('--line-strong'), text: css('--text-muted'), line: css('--line'), flip: ce }, getSettings().timeFormat === 'bars' ? currentTempo() : null);
    this.markerLayer.drawRuler(rctx, w, RULER_H);

    const ctx = fitCanvas(this.canvas, w, hgt);
    ctx.fillStyle = css('--wave-bg');
    ctx.fillRect(0, 0, w, hgt);
    const nch = this.buf.channels.length;
    const laneH = hgt / nch;
    const xOf = (f) => (f - this.scrollF) / this.fpp;
    const endX = xOf(this.buf.length);
    const selX0 = this.hasSel ? Math.max(0, xOf(this.selA)) : 0;
    const selX1 = this.hasSel ? Math.min(w, xOf(this.selB)) : 0;

    // selecția (fundal mai deschis, ca în Cool Edit); doar pe un canal, dacă așa ai selectat (1.18)
    const oneCh = this.oneCh;
    const selY0 = oneCh == null ? 0 : oneCh * laneH;
    const selH = oneCh == null ? hgt : laneH;
    if (selX1 > selX0) {
      ctx.fillStyle = css('--sel');
      ctx.fillRect(selX0, selY0, selX1 - selX0, selH);
    }
    const gridC = css('--grid');
    if (this.spectral) {
      // vederea spectrală: frecvențele în culori (se calculează pe bucăți, în fundal)
      this.spectro.mode = this.view;
      this.spectro.draw(ctx, this.buf, this.version, this.scrollF, this.fpp, w, hgt);
      if (selX1 > selX0) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(selX0, selY0, selX1 - selX0, selH);
        ctx.fillStyle = css('--accent');
        ctx.fillRect(Math.round(selX0), 0, 1, hgt);
        ctx.fillRect(Math.round(selX1) - 1, 0, 1, hgt);
      }
      if (this.view === 'freq') drawFreqScale(ctx, sr, nch, Math.min(w, Math.max(0, endX)), hgt, 'rgba(255,255,255,0.10)', 'rgba(255,255,255,0.8)');
      else drawStereoScale(ctx, this.view, Math.min(w, Math.max(0, endX)), hgt, 'rgba(255,255,255,0.14)', 'rgba(255,255,255,0.85)');
    }
    for (let c = 0; c < nch && !this.spectral; c++) {
      const y = c * laneH;
      const mid = y + laneH / 2;
      // linii de ghidaj: 0 și ±50%
      ctx.fillStyle = gridC;
      ctx.fillRect(0, Math.round(mid), Math.min(w, endX), 1);
      ctx.fillStyle = css('--grid-soft');
      ctx.fillRect(0, Math.round(mid - (laneH / 2 - 4) * 0.92 * 0.5), Math.min(w, endX), 1);
      ctx.fillRect(0, Math.round(mid + (laneH / 2 - 4) * 0.92 * 0.5), Math.min(w, endX), 1);
      // unde sunetul e tăiat (la 100%), unda se colorează în roșu
      const wo = { x: 0, y: y + 4, w, h: laneH - 8, startFrame: this.scrollF, framesPerPx: this.fpp, color: css('--wave'), clipRight: Math.min(w, endX), gain: this.vzoom, clipColor: css('--clip-mark'), audioGain: 1 };
      drawWaveform(ctx, this.peaks[c], wo);
      if (selX1 > selX0 && (oneCh == null || oneCh === c)) drawWaveform(ctx, this.peaks[c], { ...wo, color: css('--wave-sel'), clipLeft: selX0, clipRight: Math.min(selX1, endX) });
      if (selX1 > selX0 && oneCh === c) {
        ctx.font = '600 11px Inter, system-ui, sans-serif';
        ctx.fillStyle = css('--accent-text');
        ctx.fillText(c === 0 ? _t('doar stânga') : _t('doar dreapta'), Math.max(selX0 + 6, 60), y + laneH - 9);
      }
      if (!ce) this.drawAmpScale(ctx, y, laneH, nch > 1 ? 22 : 6);
      else this.drawCeGrid(ctx, y, laneH, Math.min(w, endX));
      if (c > 0) {
        ctx.fillStyle = css('--line-strong');
        ctx.fillRect(0, y, w, 1);
      }
      if (nch > 1) {
        ctx.fillStyle = ce ? '#ffffff' : css('--text-muted');
        ctx.font = ce ? "bold 11px Tahoma, Verdana, 'DejaVu Sans', sans-serif" : '600 10px Inter, system-ui, sans-serif';
        ctx.fillText(nch === 2 ? (c === 0 ? _t('S|stânga') : _t('D|dreapta')).split('|')[0] : String(c + 1), 6, y + 14);
      }
    }
    if (endX < w) {
      ctx.fillStyle = css('--beyond');
      ctx.fillRect(Math.max(0, endX), 0, w - endX, hgt);
    }
    if (this.rec) this.drawLiveTake(ctx, w, hgt, nch, laneH);
    this.markerLayer.drawLines(ctx, w, hgt);
    if (this.app.clean) {
      // locurile găsite la curățarea emisiunii (1.34), colorate, și bara mică de lângă cel ales
      this.app.clean.drawOverlay(ctx, w, hgt, (t) => (t * sr - this.scrollF) / this.fpp);
      this.app.clean.placeMini();
    }
    if (this.rec) {
      const srr = getAudioContext().sampleRate;
      const t = _t("● Înregistrez la {0}:  {1}", formatTime(this.rec.atFrame / srr), formatTime((recorder.frames || 0) / srr));
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(t).width + 24;
      ctx.fillStyle = 'rgba(40, 6, 4, 0.85)';
      ctx.fillRect(12, 12, tw, 30);
      ctx.fillStyle = '#ff5a4f';
      ctx.fillText(t, 24, 32);
    }
    if (this.vzoom > 1) {
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.fillStyle = css('--text-muted');
      const t = _t("Zoom vertical ×{0}", +this.vzoom.toFixed(1));
      ctx.fillText(t, w - ctx.measureText(t).width - 10, 16);
    }
    // cursorul / redarea
    const ph = this.playheadFrame;
    const px = xOf(ph);
    if (px >= -8 && px <= w + 8) {
      if (ce && !this.player.playing && !this.rec) {
        // „Studio clasic”: cursorul e o linie punctată subțire, cu un triunghi mic sus și unul pe riglă
        drawDottedCursor(ctx, px, hgt, css('--playhead'));
        drawPlayheadHead(rctx, px, RULER_H, css('--playhead'));
      } else {
        // 1.46: linia mai groasă, cu contur, halou și cap (playhead.js); capul și pe riglă
        drawPlayhead(ctx, px, 0, hgt, css('--playhead'));
        drawPlayheadHead(rctx, px, RULER_H, css('--playhead'));
      }
    }
    if (ce) this.drawAmpRuler(hgt, nch, laneH);
    else if (this.ampRuler.width > 1) fitCanvas(this.ampRuler, 1, 1);
    this.overview.draw();
    this.updateTransport();
  }

  // ---------------------------------------------------------------- zoom și vedere
  /** Cât de departe se poate da zoom out: tot fișierul pe lățimea ferestrei, nu mai mult. */
  maxFpp() {
    // keepFpp (1.52): o înregistrare nouă, mai scurtă decât fereastra în care s-a văzut, rămâne în fereastra aceea
    return this.buf ? Math.max(0.05, this.buf.length / Math.max(50, this.viewW), (this.doc && this.doc.keepFpp) || 0) : 1;
  }

  fit() {
    if (!this.buf) return;
    this.fpp = this.maxFpp();
    this.scrollF = 0;
    this.vzoom = 1;
    this.draw();
  }

  /** Zoom vertical: undele încete se văd mai mare (nu schimbă sunetul). */
  vzoomBy(factor) {
    this.vzoom = clamp(this.vzoom * factor, 1, 64);
    this.draw();
  }

  zoom(factor, anchorX) {
    if (!this.buf) return;
    if (anchorX != null) this.userScrolled();
    const ax = anchorX == null ? clamp((this.playheadFrame - this.scrollF) / this.fpp, 0, this.viewW) : anchorX;
    const fAt = this.scrollF + ax * this.fpp;
    this.fpp = clamp(this.fpp * factor, 0.05, this.maxFpp());
    this.scrollF = Math.max(0, fAt - ax * this.fpp);
    // micșorat de tot: se vede tot fișierul, de la început (1.45.1; înainte, locul de sub mouse rămânea pe loc
    // și începutul fișierului putea rămâne ascuns)
    if (this.fpp >= this.maxFpp() * 0.999) this.scrollF = 0;
    this.draw();
  }

  /** Derulat / zoom cu mouse-ul în timpul redării: vederea nu mai sare înapoi la cursor până nu revine el pe ecran. */
  userScrolled() {
    if (this.player.playing) this.followOff = true;
  }

  setViewFrames(a, b) {
    if (!this.buf || !(b > a)) return;
    this.userScrolled();
    this.fpp = clamp((b - a) / this.viewW, 0.05, this.maxFpp());
    this.scrollF = Math.max(0, a);
    this.draw();
  }

  zoomToSelection() {
    if (!this.hasSel) return toast(_t('Selectează întâi o bucată.'));
    const m = (this.selB - this.selA) * 0.03;
    this.setViewFrames(Math.max(0, this.selA - m), Math.min(this.buf.length, this.selB + m));
  }

  /**
   * Rotița (1.51, ca în Cool Edit Pro, cerut de un prieten al proprietarului): pe dunga verde de sus și pe rigla de
   * timp = zoom pe timp; pe undă = amplitudinea mai mare / mai mică (zoom vertical). Setări → Lucru → „Rotița pe undă”
   * poate pune la loc felul de dinainte (pe undă = zoom pe timp). Ctrl + rotița pe undă = celălalt zoom; Shift + rotița
   * sau rotița în lateral = derulare stânga-dreapta.
   */
  onWheel(e) {
    if (!this.root.contains(e.target) || !e.target.closest('.ed-main')) return;
    if (!this.buf) {
      // înregistrare nouă (1.52): pe undă, mărimea undei; pe dunga de sus / riglă, câte secunde se văd (5 s – 2 min)
      if (!this.rec) return;
      e.preventDefault();
      const st = clamp(-e.deltaY / 100, -3, 3);
      const onTop = !!e.target.closest('.overview, .ed-ruler');
      if (!onTop && ((getSettings().wheelWave || 'amp') === 'amp') !== !!e.ctrlKey) this.vzoomBy(Math.pow(1.25, st));
      else this.liveSecs = clamp((this.liveSecs || 20) * Math.pow(1.25, -st), 5, 120);
      return;
    }
    e.preventDefault();
    const horizontal = !e.ctrlKey && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY));
    if (horizontal) {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.userScrolled();
      this.scrollF = Math.max(0, this.scrollF + d * this.fpp);
      this.draw();
      return;
    }
    const steps = clamp(-e.deltaY / 100, -3, 3); // în sus = mai aproape / mai mare
    const onBar = !!e.target.closest('.overview, .ed-ruler');
    const ampOnWave = (getSettings().wheelWave || 'amp') === 'amp';
    // pe undă: amplitudinea (sau timpul, după Setări); Ctrl inversează; pe dunga de sus și pe riglă: mereu timpul
    const amp = !onBar && ampOnWave !== !!e.ctrlKey;
    if (amp) {
      this.vzoomBy(Math.pow(1.25, steps));
      return;
    }
    const r = this.waveWrap.getBoundingClientRect();
    let x = clamp(e.clientX - r.left, 0, this.viewW);
    if (e.target.closest('.overview')) {
      // pe dunga verde (tot fișierul): zoom în jurul locului de sub mouse, dacă se vede; altfel în jurul mijlocului
      const ov = this.overview.root.getBoundingClientRect();
      const f = ((e.clientX - ov.left) / Math.max(1, ov.width)) * this.buf.length;
      const xf = (f - this.scrollF) / this.fpp;
      x = xf >= 0 && xf <= this.viewW ? xf : this.viewW / 2;
    }
    this.zoom(Math.pow(1.25, -steps), x); // factorul > 1 = mai departe; rotița în sus = mai aproape
  }

  // ---------------------------------------------------------------- selecție cu mouse-ul
  frameAt(x) {
    return clamp(Math.round(this.scrollF + x * this.fpp), 0, this.buf ? this.buf.length : 0);
  }

  /**
   * Pe un fișier stereo, sus pe canalul stâng sau jos pe cel drept (o cincime din înălțimea lui) selectezi doar
   * canalul acela, ca în Cool Edit Pro (1.18). Întoarce 0, 1 sau null (amândouă).
   */
  channelZone(y) {
    if (!this.buf || this.buf.channels.length !== 2 || this.spectral) return null;
    const hgt = this.canvas.getBoundingClientRect().height;
    const zone = Math.min(40, (hgt / 2) * 0.2);
    if (y < zone) return 0;
    if (y > hgt - zone) return 1;
    return null;
  }

  onDown(e) {
    if (!this.buf || e.button !== 0) return;
    this.canvas.focus();
    const r = this.canvas.getBoundingClientRect();
    const f = this.frameAt(e.clientX - r.left);
    if (e.shiftKey) {
      const anchor = Math.abs(f - this.selA) > Math.abs(f - this.selB) ? this.selA : this.selB;
      this.anchor = this.hasSel ? anchor : this.cursor;
    } else {
      this.anchor = f;
      this.selCh = this.channelZone(e.clientY - r.top);
    }
    this.dragging = true;
    // 1.46.1: un clic nu mai face o selecție; selecția începe abia după ce mouse-ul a mers câțiva pixeli
    // (tremurul mâinii la clic făcea o selecție foarte scurtă, iar Play reda doar bucățica aceea)
    this.press = { x: e.clientX, moved: e.shiftKey, playing: this.player.playing };
    this.canvas.setPointerCapture(e.pointerId);
    if (e.shiftKey) this.setSelection(this.anchor, f);
    else if (!this.press.playing) this.setCursor(f); // în timpul redării: la ridicare, redarea continuă de aici
  }

  onMove(e) {
    if (!this.dragging) {
      // cursorul arată „S” / „D” deasupra zonei în care selectezi doar un canal
      if (!this.buf) return;
      const r0 = this.canvas.getBoundingClientRect();
      const z = this.channelZone(e.clientY - r0.top);
      const want = z == null ? '' : channelCursor(z);
      if (this.canvas.style.cursor !== want) this.canvas.style.cursor = want;
      return;
    }
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const pr = this.press;
    if (pr && !pr.moved) {
      if (Math.abs(e.clientX - pr.x) < DRAG_PX) return; // încă un clic
      pr.moved = true;
    }
    // la margine (sau dincolo de ea) vederea curge singură, și cu mouse-ul nemișcat (edgescroll.js)
    this.dragEv = e;
    this.edge.update(x);
    this.setSelection(this.anchor, this.frameAt(x));
  }

  /** Derularea lină la margini pentru o tragere: step() refă tragerea cu ultima poziție a mouse-ului. */
  edgeScroller(step) {
    return new EdgeScroller({
      width: () => this.viewW,
      scroll: (px) => {
        if (!this.buf) return false;
        const before = this.scrollF;
        this.scrollF = Math.max(0, this.scrollF + px * this.fpp);
        this.updateHScroll();
        return this.scrollF !== before;
      },
      step,
    });
  }

  onUp(e) {
    this.edge.stop();
    this.dragEv = null;
    const pr = this.press;
    this.press = null;
    const click = this.dragging && pr && !pr.moved;
    if (click && pr.playing && this.buf) {
      // un clic în timpul redării: redarea sare acolo și continuă (ca în Multitrack)
      this.dragging = false;
      this.jump(this.anchor);
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        /* ignorat */
      }
      return;
    }
    if (this.dragging && this.buf && getSettings().snapZero) this.adjustToZero(true);
    this.dragging = false;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignorat */
    }
  }

  setSelection(a, b) {
    if (!this.buf) return;
    a = clamp(Math.round(a), 0, this.buf.length);
    b = clamp(Math.round(b), 0, this.buf.length);
    this.selA = Math.min(a, b);
    this.selB = Math.max(a, b);
    this.cursor = this.selA;
    if (this.player.playing) this.player.stop();
    this.updateState();
    this.draw();
  }

  setCursor(f) {
    this.setSelection(f, f);
  }

  /** Mută cursorul; dacă se redă, continuă de acolo. */
  async jump(f) {
    if (!this.buf) return;
    if (this.plPlay) {
      // în timpul Play List-ului: oprește lista și mută cursorul (fără să redea fișierul de acolo)
      this.stopPlay(false);
      return this.setCursor(f);
    }
    const wasPlaying = this.player.playing;
    this.setCursor(f);
    if (wasPlaying) await this.togglePlay();
  }

  nudge(seconds) {
    if (!this.buf) return;
    const f = clamp(this.playheadFrame + seconds * this.buf.sampleRate, 0, this.buf.length);
    this.jump(f);
  }

  selectAll() {
    if (!this.buf) return;
    this.selCh = null;
    this.setSelection(0, this.buf.length);
  }

  /** Canalul pe care se lucrează acum: 0 / 1, sau null când se lucrează pe amândouă (sau fișierul e mono). */
  get oneCh() {
    return this.buf && this.buf.channels.length === 2 && this.hasSel && this.selCh != null ? this.selCh : null;
  }

  /** Alege canalul selecției din meniu (Ambele / Stânga / Dreapta). */
  setSelChannel(ch) {
    if (!this.buf || this.buf.channels.length !== 2) return;
    this.selCh = ch;
    this.updateState();
    this.draw();
  }

  chName(ch) {
    return ch === 0 ? _t('canalul stâng') : _t('canalul drept');
  }

  // ---------------------------------------------------------------- redare
  async togglePlay(fromFrame = null) {
    if (!this.buf) return;
    if (this.player.playing) return this.stopPlay(false);
    this.pausedPlay = null;
    this.stopPreview();
    const from = fromFrame != null && fromFrame < this.buf.length ? fromFrame : this.hasSel ? this.selA : this.cursor >= this.buf.length ? 0 : this.cursor;
    const to = this.hasSel ? this.selB : this.buf.length;
    await this.player.play(this.buf, from, to, this.loop && this.hasSel, this.app.playSpeed);
    this.followOff = false;
    const tick = () => {
      if (!this.player.playing) return this.draw();
      const pf = this.player.positionFrame;
      const right = this.scrollF + this.viewW * this.fpp;
      // urmărește cursorul, dacă n-ai derulat tu în altă parte (când revine pe ecran, îl urmărește iar)
      const inView = pf >= this.scrollF && pf <= right - this.viewW * this.fpp * 0.08;
      if (this.followOff && inView) this.followOff = false;
      if (!this.followOff && !inView) this.scrollF = Math.max(0, pf - this.viewW * this.fpp * 0.1);
      this.draw();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Redă de la secunda `sec`, fără selecție (sincronizarea MTC, 1.33: pornește după timpul altui aparat). */
  async playFrom(sec) {
    if (!this.buf || this.rec) return;
    const f = clamp(Math.round(sec * this.buf.sampleRate), 0, this.buf.length);
    if (this.plPlay) this.stopPlay(false);
    this.setCursor(f);
    if (f < this.buf.length - 1) await this.togglePlay();
  }

  /** Redă doar bucata [f0, f1), fără să schimbe selecția (verificarea locurilor găsite, 1.34). */
  async playRange(f0, f1) {
    if (!this.buf) return;
    this.stopPreview();
    await this.player.play(this.buf, f0, f1, false, 1);
    const tick = () => {
      this.draw();
      if (this.player.playing) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Viteza s-a schimbat: dacă se redă, continuă de la poziția de acum, la noua viteză. */
  async applySpeed() {
    if (!this.buf || !this.player.playing || this.rec) return;
    const p = this.player;
    const pl = this.plPlay;
    await p.play(pl ? pl.buffer : this.buf, p.fromFrame, p.toFrame, p.loop, this.app.playSpeed, p.positionFrame);
    if (pl) this.plPlay = pl; // play() a oprit redarea de dinainte (și a șters Play List-ul)
  }

  /** returnToStart: Stop duce cursorul înapoi unde a pornit redarea; altfel rămâne unde s-a oprit (pauză). */
  stopPlay(returnToStart = true) {
    if (returnToStart) this.pausedPlay = null; // Stop (sau o editare) anulează pauza
    if (this.player.playing && !returnToStart && !this.hasSel) this.cursor = Math.round(this.playheadFrame);
    this.player.stop();
    if (this.plPlay) {
      this.plPlay = null;
      this.updateState();
    }
    this.draw();
  }

  toggleLoop() {
    this.loop = !this.loop;
    toast(this.loop ? _t('Repetare pornită: selecția se redă la nesfârșit.') : _t('Repetare oprită.'), 'info', 2200);
    if (this.player.playing && !this.plPlay) {
      this.player.stop();
      this.togglePlay();
    }
    this.updateTransport();
  }

  // ---------------------------------------------------------------- editare (cu Undo)
  /** Ce se pune în istoric: sunetul, selecția și markerele (markerele singure nu copiază sunetul). */
  undoEntry() {
    return { buf: this.buf, selA: this.selA, selB: this.selB, markers: this.markers, playlist: this.playlist };
  }

  /** Pune o stare veche în istoric (folosit de markere și de apply). */
  pushUndo(entry) {
    this.undoStack.push(entry);
    this.redoStack = [];
    this.trimUndo();
    this.dirty = true;
    this.version++;
    this.updateState();
    this.app.updateTitle();
    this.draw();
  }

  /** Limităm memoria istoricului, pentru toate fișierele deschise la un loc. */
  trimUndo() {
    const sizeOf = () => {
      const seen = new Set();
      let total = 0;
      for (const d of this.docs)
        for (const u of [...d.undoStack, ...d.redoStack, d]) {
          if (u.buf && !seen.has(u.buf)) {
            seen.add(u.buf);
            total += ops.bufferBytes(u.buf);
          }
        }
      return total;
    };
    let total = sizeOf();
    const order = [this.doc, ...this.docs.filter((d) => d !== this.doc)];
    for (const d of order) {
      while (total > UNDO_BYTES && d.undoStack.length > (d === this.doc ? 1 : 0)) {
        d.undoStack.shift();
        total = sizeOf();
      }
    }
  }

  /**
   * Aplică o editare. `edit` spune ce s-a schimbat, ca markerele să se mute odată cu sunetul:
   * {a, b, len} = bucata [a, b) a devenit lungă de `len` cadre; {trim: [a, b]} = s-a păstrat doar [a, b);
   * {markers} = lista nouă de markere, deja mutată (de ex. după ștergerea pauzelor, cu multe tăieturi).
   */
  apply(newBuf, selA, selB, label, edit = null, span = null) {
    if (this.player.playing) this.stopPlay();
    // selecție doar pe un canal (1.18): o schimbare care nu mută timpul rămâne doar pe canalul acela
    const ch = this.oneCh;
    if (ch != null && newBuf.length === this.buf.length && newBuf.channels.length === 2 && newBuf !== this.buf) {
      newBuf = ops.makeBuffer(newBuf.sampleRate, newBuf.channels.map((c, i) => (i === ch ? c : this.buf.channels[i])));
    }
    const entry = this.undoEntry();
    const old = this.buf;
    if (edit && edit.markers) this.markers = edit.markers; // markerele noi, calculate de cel care editează
    else if (edit && edit.trim) this.markers = trimMarkers(this.markers, edit.trim[0], edit.trim[1]);
    else if (edit) this.markers = shiftMarkers(this.markers, edit.a, edit.b, edit.len);
    this.buf = newBuf;
    this.selA = clamp(selA, 0, newBuf.length);
    this.selB = clamp(selB, 0, newBuf.length);
    this.cursor = this.selA;
    // ce s-a schimbat în sunet (pentru forma de undă): `span` dat de cel care editează, sau din `edit`
    const pe = span || (edit && edit.a != null ? edit : edit && edit.trim ? { a: 0, b: edit.trim[0], len: 0 } : null);
    this.rebuildPeaks(pe, old);
    this.pushUndo(entry);
    this.syncToMultitrack(old, edit && (edit.a != null || edit.trim) ? edit : null);
    if (label) toast(label, 'ok', 1800);
  }

  /** Ce face rotița (1.51): textul din bara de sub undă, după setare. */
  wheelHint() {
    return (getSettings().wheelWave || 'amp') === 'amp'
      ? _t('Rotița pe undă = mărimea undei · pe dunga verde = zoom · Shift + rotița = derulare · trage = selectezi')
      : _t('Rotița mouse-ului = zoom · Shift + rotița = derulare · trage = selectezi');
  }

  /** Fișierul deschis dintr-un clip (1.51, ca în Cool Edit Pro): sunetul nou ajunge și în Multitrack. */
  syncToMultitrack(old, edit = null) {
    const d = this.doc;
    if (!d || !d.mtLink || !this.buf || old === this.buf) return;
    this.app.multitrack.sourceEdited(d.mtLink, old, this.buf, edit);
  }

  restoreEntry(u) {
    const sameAudio = u.buf === this.buf;
    const old = this.buf;
    this.buf = u.buf;
    this.selA = u.selA;
    this.selB = u.selB;
    this.markers = u.markers || [];
    this.playlist = u.playlist || [];
    this.cursor = this.selA;
    this.dirty = true;
    this.version++;
    if (!sameAudio) this.rebuildPeaks(); // la markere nu recalculăm forma de undă
    if (!sameAudio) this.syncToMultitrack(old);
    this.updateState();
    this.app.updateTitle();
    this.draw();
  }

  undo() {
    if (!this.undoStack.length) return toast(_t('Nimic de anulat.'));
    this.stopPlay();
    this.redoStack.push(this.undoEntry());
    this.restoreEntry(this.undoStack.pop());
  }

  redo() {
    if (!this.redoStack.length) return toast(_t('Nimic de refăcut.'));
    this.stopPlay();
    this.undoStack.push(this.undoEntry());
    this.restoreEntry(this.redoStack.pop());
  }

  needSel() {
    if (this.hasSel) return true;
    toast(_t('Selectează întâi o bucată (trage cu mouse-ul pe forma de undă).'));
    return false;
  }

  /** Bucata selectată; pe un singur canal, doar canalul acela (mono). */
  selPiece() {
    const piece = ops.slice(this.buf, this.selA, this.selB);
    const ch = this.oneCh;
    return ch == null ? piece : ops.makeBuffer(piece.sampleRate, [piece.channels[ch]]);
  }

  cut() {
    if (!this.needSel()) return;
    if (this.oneCh != null) {
      // pe un singur canal timpul nu se poate scoate (canalele s-ar decala): bucata se copiază, iar în locul ei rămâne liniște
      this.app.clipboard = this.selPiece();
      this.updateClipBtn();
      return this.apply(ops.silence(this.buf, this.selA, this.selB), this.selA, this.selB, _t("Tăiat din {0} în clipboard-ul {1}; în locul lui e liniște (canalele rămân sincronizate).", this.chName(this.oneCh), this.app.clipIndex + 1));
    }
    this.app.clipboard = ops.slice(this.buf, this.selA, this.selB);
    this.updateClipBtn();
    this.apply(ops.remove(this.buf, this.selA, this.selB), this.selA, this.selA, _t("Tăiat în clipboard-ul {0}.", this.app.clipIndex + 1), { a: this.selA, b: this.selB, len: 0 });
  }

  copy() {
    if (!this.needSel()) return;
    this.app.clipboard = this.selPiece();
    this.updateClipBtn();
    toast(_t("Copiat în clipboard-ul {0} ({1}).", this.app.clipIndex + 1, formatTime((this.selB - this.selA) / this.buf.sampleRate)), 'ok', 2000);
  }

  // ---------------------------------------------------------------- cele 5 clipboard-uri
  clipText(i) {
    const c = this.app.clipboards[i];
    return c && c.length ? `${formatTime(c.length / c.sampleRate)}${c.channels.length > 1 ? ', stereo' : ', mono'}` : _t('gol');
  }

  updateClipBtn() {
    const i = this.app.clipIndex;
    this.clipNum.textContent = String(i + 1);
    this.clipNum.hidden = i === 0; // cifra apare doar când e ales alt clipboard decât primul (cerut pe 4 nov 2026)
    setTip(this.clipBtn, _t("Clipboard-ul {0} ({1}). Sunt 5; Alt+1…5 îl alege. Copiază și Taie pun în el, Lipește ia din el.", i + 1, this.clipText(i)));
  }

  setClip(i) {
    this.app.clipIndex = clamp(i, 0, 4);
    this.updateClipBtn();
    toast(_t("Clipboard-ul {0}: {1}.", i + 1, this.clipText(i)), 'info', 1800);
  }

  clipMenu() {
    const r = this.clipBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [{ heading: _t('Clipboard-ul curent') }, ...this.clipItems()]);
  }

  /** Cele 5 clipboard-uri (butonul și Editare → Clipboard). */
  clipItems() {
    return this.app.clipboards.map((c, i) => ({ id: `clip-${i + 1}`, label: `${i === this.app.clipIndex ? '● ' : ''}Clipboard ${i + 1} — ${this.clipText(i)}`, key: `Alt+${i + 1}`, action: () => this.setClip(i) }));
  }

  // ---------------------------------------------------------------- trecerile prin zero
  /** Capetele selecției (sau cursorul) la cea mai apropiată trecere prin zero, cel mult 25 ms mai încolo. */
  adjustToZero(quiet = false) {
    if (!this.buf) return;
    const max = Math.round(0.025 * this.buf.sampleRate);
    if (this.hasSel) {
      const [a, b] = zeroSelection(this.buf.channels, this.selA, this.selB, max);
      if (a !== this.selA || b !== this.selB) {
        this.selA = a;
        this.selB = b;
        this.cursor = a;
        this.updateState();
        this.draw();
      }
    } else {
      this.cursor = nearestZero(this.buf.channels, this.cursor, max, 0);
      this.updateState();
      this.draw();
    }
    if (!quiet) toast(this.hasSel ? _t('Capetele selecției sunt acum pe trecerile prin zero.') : _t('Cursorul e acum pe o trecere prin zero.'), 'ok', 1800);
  }

  paste() {
    const clip = this.app.clipboard;
    if (!clip || !clip.length) return toast(_t('Nu ai copiat nimic încă.'));
    if (clip.sampleRate !== this.buf.sampleRate) return toast(_t('Bucata copiată are altă rată de eșantionare.'), 'error');
    const a = this.hasSel ? this.selA : this.cursor;
    const b = this.hasSel ? this.selB : this.cursor;
    this.apply(ops.replace(this.buf, a, b, clip), a, a + clip.length, 'Lipit.', { a, b, len: clip.length });
  }

  deleteSel() {
    if (!this.needSel()) return;
    if (this.oneCh != null) return this.apply(ops.silence(this.buf, this.selA, this.selB), this.selA, this.selB, _t("Pe {0} bucata a devenit liniște (doar pe un canal timpul nu se scoate, altfel canalele s-ar decala).", this.chName(this.oneCh)));
    this.apply(ops.remove(this.buf, this.selA, this.selB), this.selA, this.selA, 'Șters.', { a: this.selA, b: this.selB, len: 0 });
  }

  silenceSel() {
    if (!this.needSel()) return;
    this.apply(ops.silence(this.buf, this.selA, this.selB), this.selA, this.selB, _t('Liniște aplicată.'), null, { a: this.selA, b: this.selB, len: this.selB - this.selA });
  }

  trimSel() {
    if (!this.needSel()) return;
    if (this.oneCh != null) toast(_t('„Păstrează doar selecția” se face pe ambele canale.'), 'info', 3500);
    const len = this.selB - this.selA;
    this.apply(ops.trimTo(this.buf, this.selA, this.selB), 0, len, _t('Am păstrat doar selecția.'), { trim: [this.selA, this.selB] });
  }

  /** Fade pe selecție, cu curba aleasă ultima dată (sau cu `curve`, care devine noua alegere). */
  fade(kind, curve = null) {
    if (!this.needSel()) return;
    const key = kind === 'in' ? 'fadeInCurve' : 'fadeOutCurve';
    if (curve) setSettings({ [key]: curve });
    const c = curve || getSettings()[key] || 'lin';
    const fn = kind === 'in' ? ops.fadeIn : ops.fadeOut;
    this.apply(fn(this.buf, this.selA, this.selB, c), this.selA, this.selB, _t("{0} aplicat, curba „{1}”.", kind === 'in' ? 'Fade in' : 'Fade out', curveLabel(c, kind)), null, { a: this.selA, b: this.selB, len: this.selB - this.selA });
    this.recordStep({ kind: 'fade', dir: kind, curve: c, name: `${kind === 'in' ? 'Fade in' : 'Fade out'} (${curveLabel(c, kind)})` });
  }

  rangeOrAll() {
    const sr = this.buf.sampleRate;
    return this.hasSel ? [this.selA, this.selB, _t("selecției ({0} – {1})", formatTime(this.selA / sr), formatTime(this.selB / sr))] : [0, this.buf.length, _t('întregului fișier')];
  }

  /** Operații instant din meniul Efecte (fără fereastră). */
  instant(kind) {
    if (!this.buf) return;
    const before = this.buf;
    this.instantOp(kind);
    if (this.buf !== before) this.recordStep({ kind: 'op', op: kind });
  }

  instantOp(kind) {
    const [a, b] = this.rangeOrAll();
    if (kind === 'invert') this.apply(ops.invert(this.buf, a, b), this.selA, this.selB, _t('Faza inversată.'), null, { a, b, len: b - a });
    else if (kind === 'reverse') this.apply(ops.reverse(this.buf, a, b), this.selA, this.selB, _t('Întors de la coadă la cap.'), null, { a, b, len: b - a });
    else if (kind === 'swap') {
      if (this.buf.channels.length < 2) return toast(_t('Fișierul e mono: nu are stânga și dreapta.'));
      this.apply(ops.swapChannels(this.buf, a, b), this.selA, this.selB, _t('Am schimbat stânga cu dreapta.'), null, { a, b, len: b - a });
    } else if (kind === 'mono') {
      if (this.buf.channels.length === 1) return toast(_t('Fișierul e deja mono.'));
      this.apply(ops.toMono(this.buf), this.selA, this.selB, _t('Tot fișierul e acum mono.'));
    } else if (kind === 'stereo') {
      if (this.buf.channels.length === 2) return toast(_t('Fișierul e deja stereo.'));
      this.apply(ops.toStereo(this.buf), this.selA, this.selB, _t('Tot fișierul e acum stereo.'));
    }
  }

  // ---------------------------------------------------------------- efecte
  openFxMenu() {
    if (!this.buf) return;
    const r = this.fxBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, this.fxMenuItems());
  }

  /** Meniul Efecte (folosit și de fila „Efecte” din bara din stânga). Fără fișier: aceeași listă, toată inactivă. */
  /** Submeniul „Pluginuri LV2” (1.36, varianta C): cele cu stea și drumul spre fila „Pluginuri”. */
  pluginMenu() {
    const lv = this.app.lv2;
    if (!lv || !lv.available) return [];
    const st = lv.starred();
    return [
      {
        label: _t('Pluginuri LV2'),
        help: 'menu-lv2-group',
        submenu: [
          ...st.map((fx) => ({ id: fx.id, desc: fx.desc, label: fx.name, action: () => this.runEffect(fx.id) })),
          ...(st.length ? [{ sep: true }] : [{ label: _t('Niciun plugin cu stea încă'), disabled: true }]),
          { id: 'lv2-all', label: _t('Toate pluginurile ({0})…', lv.effects.length), action: () => this.app.organizer.showPlugins() },
        ],
      },
    ];
  }

  fxMenuItems() {
    const mono = this.buf ? this.buf.channels.length < 2 : false;
    const groups = [];
    for (const fx of EFFECTS) {
      if (isLv2(fx.id)) continue; // pluginurile LV2 (1.36): doar cele cu stea, în submeniul lor (fila „Pluginuri” le are pe toate)
      let g = groups.find((x) => x.name === fx.group);
      if (!g) groups.push((g = { name: fx.group, items: [] }));
      g.items.push({ id: fx.id, desc: fx.desc, label: fx.name + (fx.stereoOnly && mono ? _t(' (doar stereo)') : ''), key: fx.key, disabled: fx.stereoOnly && mono, action: () => this.runEffect(fx.id) });
    }
    const amp = groups.find((g) => g.name === _t('Amplitudine'));
    amp.items.push(
      { sep: true },
      { id: 'fadein', label: _t('Fade in (pe selecție)'), disabled: !this.hasSel, submenu: CURVES.map((c) => ({ id: `fadein-${c}`, label: curveLabel(c, 'in'), action: () => this.fade('in', c) })) },
      { id: 'fadeout', label: _t('Fade out (pe selecție)'), disabled: !this.hasSel, submenu: CURVES.map((c) => ({ id: `fadeout-${c}`, label: curveLabel(c, 'out'), action: () => this.fade('out', c) })) },
      { id: 'invert', label: _t('Inversează faza'), action: () => this.instant('invert') },
    );
    const pf = groups.find((g) => g.name === _t('Pauze și fraze'));
    pf.items.push(
      { id: 'autocue', label: _t('Găsește frazele și pune markere (Auto-Cue)…'), action: () => autoCueDialog(this) },
      { id: 'findbeats', label: _t('Găsește bătăile (markere și tempo)…'), action: () => findBeatsDialog(this) },
      { sep: true },
      { id: 'zero', label: this.hasSel ? _t('Ajustează selecția la trecerile prin zero') : _t('Mută cursorul la o trecere prin zero'), key: 'Shift+Z', action: () => this.adjustToZero() },
    );
    const flt = groups.find((g) => g.name === _t('Filtre și egalizare'));
    flt.items.push({ sep: true }, { id: 'bandsplit', label: _t('Împarte pe benzi de frecvență (fișiere noi)…'), action: () => this.bandSplit() });
    const st = groups.find((g) => g.name === 'Stereo');
    st.items.push(
      { sep: true },
      { id: 'swap', label: _t('Schimbă stânga cu dreapta'), disabled: mono, action: () => this.instant('swap') },
      { id: 'mono', label: _t('Convertește tot fișierul în mono'), disabled: mono, action: () => this.instant('mono') },
      { id: 'stereo', label: _t('Convertește tot fișierul în stereo'), disabled: !mono, action: () => this.instant('stereo') },
    );
    const items = [
      { label: _t('★ Favorite'), help: 'menu-fav-group', submenu: this.favoriteItems() },
      { label: this.app.scriptRec ? _t('● Scripturi (se înregistrează)') : _t('Scripturi'), help: 'menu-script-group', submenu: scriptsSubmenu(this) },
      { sep: true },
      ...groups.map((g) => ({ label: g.name, help: groupHelpKey(g.name), submenu: g.items })),
      ...this.pluginMenu(),
      { id: 'reverse', label: _t('Întoarce (de la coadă la cap)'), action: () => this.instant('reverse') },
      { sep: true },
      {
        label: _t('Generează'),
        help: 'menu-gen-group',
        submenu: [
          { id: 'gen-silence', label: _t('Liniște…'), key: 'G', action: () => this.generateSilenceDialog() },
          { id: 'gen-tone', label: _t('Ton / bip de cenzură…'), action: () => this.generateToneDialog() },
          { id: 'gen-noise', label: _t('Zgomot (alb, roz, maro)…'), action: () => this.generateNoiseDialog() },
          { id: 'gen-dtmf', label: _t('Tonuri de telefon (DTMF)…'), action: () => this.generateDtmfDialog() },
        ],
      },
      { sep: true },
      { id: 'problems', label: _t('Caută probleme (clicuri, zone tăiate, găuri, zgomot)…'), action: () => problemsDialog(this) },
      {
        label: _t('Analiză'),
        help: 'menu-an-group',
        submenu: [
          { id: 'an-freq', label: _t('Analiză de frecvență…'), action: () => this.freqAnalysis() },
          { id: 'an-phase', label: _t('Analiză de fază (goniometru, corelație)…'), disabled: mono, action: () => this.phaseAnalysis() },
          { id: 'an-stats', label: _t('Statistici…'), action: () => this.showStats() },
        ],
      },
      { id: 'repeat-fx', label: this.app.lastFx ? _t("Repetă „{0}”", this.app.lastFx.name) : _t('Repetă ultimul efect'), key: 'F2', disabled: !this.app.lastFx, action: () => this.repeatLastFx(false) },
      { id: 'batch', label: _t('Procesare în serie (mai multe fișiere)…'), action: () => batchDialog(this) },
    ];
    return items;
  }

  /** Favoritele (Efecte → ★ Favorite și meniul de sus Favorite, 1.54). */
  favoriteItems() {
    const mono = this.buf ? this.buf.channels.length < 2 : false;
    const favs = getSettings().favorites || [];
    return [
      ...(favs.length
        ? favs.map((f, i) => ({ id: `fav-${i}`, label: f.name, disabled: !!(EFFECT_BY_ID[f.fx] && EFFECT_BY_ID[f.fx].stereoOnly && mono), action: () => this.runEffect(f.fx, f.params, f.name) }))
        : [{ label: _t('Niciun favorit încă: în fereastra unui efect apasă „Favorit”'), disabled: true }]),
      { sep: true },
      { id: 'fav-manage', label: _t('Gestionează favoritele…'), disabled: !favs.length, action: () => favoritesDialog() },
    ];
  }

  stopPreview() {
    this.previewPlayer.stop();
  }

  /** Pune o listă nouă de markere (de ex. frazele găsite de Auto-Cue), cu Undo. */
  setMarkers(list, label) {
    const entry = this.undoEntry();
    this.markers = list;
    this.pushUndo(entry);
    if (label) toast(label, 'ok', 2500);
  }

  // ---------------------------------------------------------------- Play List (1.27)
  /** Fereastra „Play List” (Alt+P, meniul de pe undă / riglă, Lista de markere). */
  playlistDialog() {
    if (!this.buf) return null;
    this.stopPlay(false);
    return playlistDialog(this);
  }

  /** Trecerea dintre bucățile Play List-ului, în cadre (din Setări; implicit 10 ms). */
  playlistXfadeFrames() {
    const ms = getSettings().playlistXfade;
    return ((Number.isFinite(ms) ? ms : 10) / 1000) * this.buf.sampleRate;
  }

  /** Lista nouă, cu Ctrl+Z. */
  setPlaylist(list) {
    const entry = this.undoEntry();
    this.playlist = cleanPlaylist(list, this.markers);
    this.pushUndo(entry);
  }

  /** Redă lista: bucățile lipite, iar cursorul de pe undă sare prin zonele din fișier. */
  async playPlaylist() {
    if (!this.buf) return;
    const list = cleanPlaylist(this.playlist, this.markers);
    if (!list.length) return toast(_t('Play List-ul e gol: deschide-l (Alt+P) și adaugă zone.'), 'info', 4000);
    this.stopPlay(false);
    this.stopPreview();
    const pl = renderPlaylist(this.buf, list, this.markers, this.playlistXfadeFrames());
    if (!pl.buffer.length) return toast(_t('Zonele din Play List sunt goale.'), 'info', 3000);
    await this.player.play(pl.buffer, 0, pl.buffer.length, false, this.app.playSpeed);
    this.plPlay = pl;
    this.followOff = false;
    const pieces = list.length;
    const tick = () => {
      if (!this.player.playing || this.plPlay !== pl) return this.draw();
      const at = sourceAt(pl.map, this.player.positionFrame);
      if (at) {
        const p = at.piece;
        this.info.textContent = _t('▶ Play List {0}/{1}: {2} ({3} din {4})', p.index + 1, pieces, p.name, p.rep, p.loops);
        const pf = at.frame;
        const right = this.scrollF + this.viewW * this.fpp;
        if (pf < this.scrollF || pf > right - this.viewW * this.fpp * 0.08) this.scrollF = Math.max(0, pf - this.viewW * this.fpp * 0.1);
      }
      this.draw();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** Lista lipită devine un fișier nou în Editor, cu câte o zonă pe fiecare bucată. */
  savePlaylistAsNew() {
    if (!this.buf) return;
    const list = cleanPlaylist(this.playlist, this.markers);
    if (!list.length) return toast(_t('Play List-ul e gol: deschide-l (Alt+P) și adaugă zone.'), 'info', 4000);
    const pl = renderPlaylist(this.buf, list, this.markers, this.playlistXfadeFrames());
    const base = platform.stripExt(this.name || 'Play List');
    this.newDoc(pl.buffer, `${base} – Play List`, null, playlistRegions(pl.map, markerId));
    this.dirty = true;
    this.updateState();
    this.app.updateTitle();
    toast(_t('Am făcut un fișier nou din Play List ({0}); îl salvezi cu Ctrl+S.', formatTime(pl.buffer.length / pl.buffer.sampleRate)), 'ok', 5000);
  }

  // ---------------------------------------------------------------- scripturi
  /** Un pas nou în scriptul care se înregistrează (dacă se înregistrează unul). */
  recordStep(step) {
    const rec = this.app.scriptRec;
    if (!rec) return;
    if (!recordable(step)) {
      rec.skipped++;
      return toast(_t("„{0}” nu intră în script: cere profilul zgomotului din fiecare fișier.", stepText(step)), 'info', 4000);
    }
    rec.steps.push(step);
    this.app.updateScriptBadge();
  }

  /** Rulează un script pe selecție (sau pe tot fișierul), ca o singură operație (un singur Ctrl+Z). */
  async runScript(script) {
    if (!this.buf || this.busy) return;
    if (this.player.playing) this.stopPlay();
    const [a, b] = this.rangeOrAll();
    const whole = !this.hasSel;
    const pb = delayedProgress(`Script „${script.name}”`, 250);
    this.busy = true;
    try {
      const tick = makeTicker((f) => pb.set(f, _t('Rulez pașii…')), pb.signal);
      const res = await runSteps(script.steps, ops.slice(this.buf, a, b), { whole, tick });
      pb.close();
      const newBuf = whole ? res.buf : ops.replace(this.buf, a, b, res.buf);
      const len = res.buf.length;
      const note = res.notes.length ? _t(" Am sărit: {0}.", res.notes.join('; ')) : '';
      this.apply(newBuf, whole ? this.selA : a, whole ? this.selB : a + len, `Script „${script.name}”: ${plural(script.steps.length - res.notes.length, _t('pas aplicat'), _t('pași aplicați'))}.${note}`, this.markerEdit(a, b, len, res.mapPos));
    } catch (e) {
      pb.close();
      if (e && e.name === 'AbortError') toast(_t('Script anulat. Fișierul a rămas neschimbat.'));
      else toast(_t("Scriptul a eșuat: {0}", (e && e.message) || e), 'error', 8000);
    } finally {
      this.busy = false;
    }
  }

  /**
   * Cum se mută markerele după ce bucata [a, b) a devenit lungă de `len`. Cu `mapPos` (poziție din bucată →
   * poziție nouă din bucată, de ex. după ștergerea pauzelor) fiecare marker ajunge exact lângă sunetul lui;
   * altfel, ca înainte, proporțional.
   */
  markerEdit(a, b, len, mapPos) {
    if (!mapPos) return { a, b, len };
    const d = len - (b - a);
    const map = (p) => (p < a ? p : p >= b ? p + d : a + mapPos(p - a));
    return {
      markers: this.markers.map((m) => {
        const pos = map(m.pos);
        const end = m.end != null ? map(m.end) : null;
        return { ...m, pos, end: end != null && end > pos ? end : null };
      }),
    };
  }

  /** Unda bucății [a, b) pe `cols` coloane: [min, max] pe coloană (toate canalele), pentru desenul din spatele curbelor. */
  rangeWave(a, b, cols) {
    const out = new Float32Array(cols * 2);
    const len = b - a;
    if (!this.buf || len <= 0) return out;
    // la bucăți foarte lungi se citește doar o parte din eșantioane (destul pentru un desen)
    const step = Math.max(1, Math.floor(len / cols / 4000));
    for (let c = 0; c < cols; c++) {
      const s = a + Math.floor((c * len) / cols);
      const e = Math.max(s + 1, a + Math.floor(((c + 1) * len) / cols));
      let mn = 0;
      let mx = 0;
      for (const ch of this.buf.channels) {
        for (let i = s; i < e; i += step) {
          const v = ch[i];
          if (v < mn) mn = v;
          else if (v > mx) mx = v;
        }
      }
      out[2 * c] = mn;
      out[2 * c + 1] = mx;
    }
    return out;
  }

  /** Deschide fereastra efectului; cu `preset` (un favorit) se aplică direct, fără fereastră. */
  async runEffect(id, preset = null, favName = null) {
    if (!this.buf) return;
    const fx = EFFECT_BY_ID[id];
    if (!fx) return toast(_t('Efectul nu mai există în această versiune.'), 'error');
    if (fx.stereoOnly && this.buf.channels.length < 2) return toast(_t("„{0}” funcționează doar pe fișiere stereo; fișierul acesta e mono.", fx.name.replace('…', '')), 'error', 5000);
    // convoluția (1.18): impulsul (sunetul locului) vine din clipboard
    const impulse = fx.needsImpulse ? this.app.clipboard : undefined;
    if (fx.needsImpulse && !(impulse && impulse.length)) return toast(_t('Pentru convoluție, copiază întâi impulsul (Ctrl+C): deschide înregistrarea locului (o pocnitură, un clap într-o sală), selecteaz-o și copiaz-o, apoi revino aici.'), 'error', 9000);
    const [a, b, what0] = this.rangeOrAll();
    const sr = this.buf.sampleRate;
    // selecția doar pe un canal (1.18): efectul primește doar canalul acela
    const ch = this.oneCh;
    if (ch != null && fx.stereoOnly) return toast(_t("„{0}” are nevoie de ambele canale: selectează pe mijlocul undei, nu sus / jos.", fx.name.replace('…', '')), 'error', 6000);
    const what = ch == null ? what0 : `${what0}, ${_t('doar pe')} ${this.chName(ch)}`;
    const pick = (list) => (ch == null ? list : [list[ch]]);
    if (this.player.playing) this.stopPlay();
    let previewTimer = 0;
    // rezumatul din fereastră (de ex. câte pauze se scurtează) se calculează pe aceeași bucată
    const sumChs = fx.summary ? this.buf.channels.map((c) => c.subarray(a, b)) : null;
    const params = preset ? { ...defaultParams(fx), ...preset } : await effectDialog(fx, {
      what,
      summary: fx.summary ? (p) => fx.summary(sumChs, sr, p) : null,
      duration: (b - a) / sr,
      wave: (cols) => this.rangeWave(a, b, cols),
      profile: {
        canCapture: this.hasSel,
        info: () => {
          const p = this.noiseProfile;
          if (!p) return _t('Nu ai luat încă profilul zgomotului.');
          return _t("Profil luat din {0} s de zgomot ({1}).", p.seconds.toFixed(1).replace('.', dec()), p.from);
        },
        capture: async () => {
          if (!this.hasSel) return;
          const chs = this.buf.channels.map((c) => c.subarray(this.selA, this.selB));
          const prof = await noiseProfile(chs, sr);
          prof.from = this.name;
          this.noiseProfile = prof;
        },
      },
      preview: (p, onEnded) =>
        new Promise((resolve, reject) => {
          clearTimeout(previewTimer);
          // mică întârziere: când tragi de un glisor, nu recalculăm la fiecare pixel
          previewTimer = setTimeout(async () => {
            try {
              const n = Math.min(b - a, Math.round(PREVIEW_SECONDS * sr));
              const chs = pick(this.buf.channels).map((c) => c.slice(a, a + n));
              // span: la curbele în timp (volum desenat), începutul bucății primește partea lui din curbă
              // whole (1.25): efectele care măsoară toată bucata (loudness) se reglează după tot, nu doar după început
              const whole = fx.wholePreview ? pick(this.buf.channels).map((c) => c.subarray(a, b)) : undefined;
              let out = await fx.process(chs, sr, { ...p, profile: this.noiseProfile, impulse, whole, span: { offset: 0, total: b - a } }, makeTicker());
              // pe un singur canal se aude împreună cu celălalt, neschimbat
              if (ch != null) out = this.buf.channels.map((c, i) => (i === ch ? out[0] : c.slice(a, a + out[0].length)));
              const tmp = ops.makeBuffer(sr, out);
              this.previewPlayer.onEnded = onEnded;
              await this.previewPlayer.play(tmp, 0, tmp.length);
              resolve();
            } catch (e) {
              if (fx.needsProfile && !this.noiseProfile) toast(_t('Ia întâi profilul zgomotului (pasul 1).'), 'error', 5000);
              reject(e);
            }
          }, 120);
        }),
      stopPreview: () => {
        clearTimeout(previewTimer);
        this.stopPreview();
      },
    });
    this.stopPreview();
    if (!params) return;
    if (fx.needsProfile && !this.noiseProfile) return toast(_t('Ia întâi profilul zgomotului: selectează o pauză cu zgomot și apasă „Ia profilul zgomotului din selecție”.'), 'error', 8000);
    const pb = delayedProgress(fx.name.replace('…', ''), 250);
    this.busy = true;
    try {
      const tick = makeTicker((f) => pb.set(f, 'Procesez…'), pb.signal);
      // 1.50: în firul de fundal — fereastra rămâne liberă (derulezi, asculți, apeși „Renunță”)
      const wholeFile = a === 0 && b === this.buf.length && ch == null;
      let out = await processInBackground(fx, pick(this.buf.channels), a, b, sr, { ...params, profile: this.noiseProfile, impulse, span: { offset: 0, total: b - a } }, { onProgress: (f) => pb.set(f, 'Procesez…'), signal: pb.signal, tick, withPeaks: wholeFile });
      if (ch != null) {
        if (out[0].length !== b - a) {
          pb.close();
          return toast(_t("„{0}” schimbă durata, deci se poate aplica doar pe ambele canale (altfel s-ar decala).", fx.name.replace('…', '')), 'error', 7000);
        }
        out = this.buf.channels.map((c, i) => (i === ch ? out[0] : c.slice(a, b)));
      }
      const piece = ops.makeBuffer(sr, out);
      const newBuf = ops.replace(this.buf, a, b, piece);
      // pe tot fișierul, forma de undă vine gata făcută din firul de fundal
      if (wholeFile && out.peakBase && newBuf.channels.length === out.peakBase.length) PEAKS.set(newBuf, newBuf.channels.map((_, i) => PeakCache.fromBase(newBuf, i, out.peakBase[i])));
      const hadSel = this.hasSel;
      pb.close();
      const title = favName ? _t("Favorit „{0}”", favName) : fx.name.replace('…', '');
      this.apply(newBuf, hadSel ? a : this.selA, hadSel ? a + piece.length : this.selB, `${title}: ${fx.report ? fx.report(out) : _t('aplicat')}.`, this.markerEdit(a, b, piece.length, mapPosOf(out)), { a, b, len: piece.length });
      this.recordStep({ kind: 'fx', fx: id, params: cleanParams(params), name: favName || fx.name.replace('…', '') });
      // F2 = același efect încă o dată, cu aceleași setări (ca „Repeat Last Command” din Cool Edit Pro)
      this.app.lastFx = { id, params: cleanParams(params), name: favName || fx.name.replace('…', '') };
    } catch (e) {
      pb.close();
      if (e && e.name === 'AbortError') toast(_t('Efect anulat. Fișierul a rămas neschimbat.'));
      else toast(_t("Efectul a eșuat: {0}", (e && e.message) || e), 'error', 8000);
    } finally {
      this.busy = false;
    }
  }

  async generateSilenceDialog() {
    if (!this.buf) return;
    const s = getSettings();
    const sr = this.buf.sampleRate;
    const input = h('input', { type: 'number', step: '0.1', min: '0.01', max: '3600', value: String(s.silenceSeconds), class: 'input', autofocus: true, 'data-role': 'seconds' });
    const where = this.hasSel ? _t("Înlocuiește selecția ({0}) cu liniștea.", formatTime((this.selB - this.selA) / sr)) : _t("Se inserează la cursor ({0}); restul se mută mai încolo.", formatTime(this.cursor / sr));
    const v = await modal({
      title: _t('Generează liniște'),
      body: h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, _t('Câte secunde')), input), h('p', { class: 'muted' }, where)),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Generează'), value: () => parseFloat(String(input.value).replace(',', '.')), primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(parseFloat(String(input.value).replace(',', '.')));
      },
    });
    if (v == null || !isFinite(v) || v <= 0) return;
    setSettings({ silenceSeconds: v });
    const frames = Math.round(v * sr);
    const a = this.hasSel ? this.selA : this.cursor;
    const b = this.hasSel ? this.selB : this.cursor;
    const blank = ops.makeBuffer(sr, this.buf.channels.map(() => new Float32Array(frames)));
    this.apply(ops.replace(this.buf, a, b, blank), a, a + frames, _t("Am generat {0} s de liniște.", String(v).replace('.', dec())), { a, b, len: frames });
  }

  async generateToneDialog() {
    if (!this.buf) return;
    const s = getSettings();
    const sr = this.buf.sampleRate;
    const freq = h('input', { type: 'number', step: '1', min: '20', max: '20000', value: String(s.toneFreq), class: 'input', autofocus: true, 'data-role': 'tone-freq' });
    // 1.18, ca „Generate Tones” din Cool Edit Pro: forma undei și glisarea până la altă frecvență
    const glide = h('input', { type: 'checkbox', checked: !!s.toneGlide || null, 'data-role': 'tone-glide' });
    const freq2 = h('input', { type: 'number', step: '1', min: '20', max: '20000', value: String(s.toneFreq2 || 4000), class: 'input', disabled: !s.toneGlide || null, 'data-role': 'tone-freq2' });
    glide.addEventListener('change', () => (freq2.disabled = !glide.checked));
    const shapes = [
      ['sine', _t('Sinus (curat)')],
      ['triangle', _t('Triunghi (moale)')],
      ['square', _t('Pătrat (aspru)')],
      ['saw', _t('Dinte de fierăstrău (strident)')],
    ];
    const shape = h('select', { class: 'input', 'data-role': 'tone-shape' }, ...shapes.map(([k, l]) => h('option', { value: k, selected: (s.toneShape || 'sine') === k || null }, l)));
    const vol = h('input', { type: 'number', step: '1', min: '1', max: '100', value: String(s.tonePercent), class: 'input' });
    const secs = h('input', { type: 'number', step: '0.1', min: '0.01', max: '3600', value: String(this.hasSel ? +((this.selB - this.selA) / sr).toFixed(3) : s.toneSeconds), class: 'input', disabled: this.hasSel || null });
    const where = this.hasSel ? _t('Înlocuiește selecția cu tonul (bun pentru „bip”-ul peste un cuvânt).') : _t('Se inserează la cursor.');
    const read = () => ({ f: parseFloat(freq.value), f2: glide.checked ? parseFloat(freq2.value) : null, shape: shape.value, p: parseFloat(vol.value), d: parseFloat(String(secs.value).replace(',', '.')) });
    const v = await modal({
      title: _t('Generează ton'),
      body: h(
        'div',
        { class: 'form' },
        h('label', { class: 'field' }, h('span', {}, _t('Frecvența (Hz)')), freq),
        h('label', { class: 'field' }, h('span', {}, _t('Forma undei')), shape),
        h('label', { class: 'check' }, glide, h('span', {}, _t('Glisează până la altă frecvență (baleiaj)'))),
        h('label', { class: 'field' }, h('span', {}, _t('Frecvența de la sfârșit (Hz)')), freq2),
        h('label', { class: 'field' }, h('span', {}, _t('Volum (%)')), vol),
        h('label', { class: 'field' }, h('span', {}, _t('Durata (secunde)')), secs),
        h('p', { class: 'muted' }, _t("{0} 1000 Hz = bipul clasic. Baleiajul (de exemplu 20 Hz → 20 000 Hz) e bun ca să încerci boxele sau căștile.", where)),
      ),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Generează'), value: read, primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(read());
      },
    });
    if (!v || !isFinite(v.f) || !isFinite(v.p) || !isFinite(v.d) || v.d <= 0) return;
    setSettings({ toneFreq: v.f, tonePercent: v.p, toneSeconds: this.hasSel ? s.toneSeconds : v.d, toneShape: v.shape, toneGlide: v.f2 != null, toneFreq2: v.f2 != null && isFinite(v.f2) ? v.f2 : s.toneFreq2 });
    const a = this.hasSel ? this.selA : this.cursor;
    const b = this.hasSel ? this.selB : this.cursor;
    const frames = this.hasSel ? b - a : Math.round(v.d * sr);
    const nyq = sr / 2 - 1;
    const t = ops.tone(sr, this.buf.channels.length, frames, clamp(v.f, 20, nyq), clamp(v.p, 0, 100) / 100, { shape: v.shape, freq2: v.f2 != null && isFinite(v.f2) ? clamp(v.f2, 20, nyq) : null });
    this.apply(ops.replace(this.buf, a, b, t), a, a + frames, v.f2 != null ? _t("Ton generat: {0} Hz → {1} Hz.", Math.round(v.f), Math.round(v.f2)) : _t('Ton generat.'), { a, b, len: frames });
  }

  /** Pune bucata generată la cursor (sau în locul selecției). */
  insertGenerated(piece, label) {
    const a = this.hasSel ? this.selA : this.cursor;
    const b = this.hasSel ? this.selB : this.cursor;
    this.apply(ops.replace(this.buf, a, b, piece), a, a + piece.length, label, { a, b, len: piece.length });
  }

  async generateNoiseDialog() {
    if (!this.buf) return;
    const sr = this.buf.sampleRate;
    const v = await noiseDialog({ hasSel: this.hasSel, selSeconds: (this.selB - this.selA) / sr });
    if (!v) return;
    const frames = this.hasSel ? this.selB - this.selA : Math.round(v.seconds * sr);
    this.insertGenerated(ops.noise(sr, this.buf.channels.length, frames, v.kind, v.percent / 100), _t("Zgomot {0} generat ({1}).", v.label, formatTime(frames / sr)));
  }

  async generateDtmfDialog() {
    if (!this.buf) return;
    const v = await dtmfDialog();
    if (!v) return;
    const piece = ops.dtmf(this.buf.sampleRate, this.buf.channels.length, v.digits, v.toneMs, v.gapMs, v.percent / 100);
    if (!piece.length) return toast(_t('Scrie cifrele (0–9, *, #, A–D).'), 'error');
    this.insertGenerated(piece, _t("Tonuri de telefon generate: {0}.", v.digits.trim()));
  }

  // ---------------------------------------------------------------- markere, Mix Paste, statistici
  /** Click pe un marker: cursorul la el; la o zonă se selectează toată zona. */
  goMarker(m, edge = 'start') {
    if (!this.buf) return;
    const f = edge === 'end' && isRegion(m) ? m.end : m.pos;
    const visible = this.scrollF + this.viewW * this.fpp;
    const wanted = isRegion(m) && edge === 'start' ? [m.pos, m.end] : [f, f];
    if (wanted[0] < this.scrollF || wanted[1] > visible) this.scrollF = Math.max(0, wanted[0] - this.viewW * this.fpp * 0.1);
    if (isRegion(m) && edge === 'start') this.setSelection(m.pos, m.end);
    else this.jump(f);
  }

  async mixPaste() {
    if (!this.buf) return;
    const res = await mixPasteDialog({
      clipboard: this.app.clipboard,
      sampleRate: this.buf.sampleRate,
      where: formatTime(this.cursor / this.buf.sampleRate),
      pickFile: async () => {
        const [f] = await platform.pickAudioFiles(false);
        if (!f) return null;
        const b = await decodeAudio(f.data);
        return { name: f.name, buffer: b };
      },
    });
    if (!res) return;
    const { piece, mode, gain, xfadeMs, repeat } = res;
    if (piece.sampleRate !== this.buf.sampleRate) return toast(_t('Bucata are altă rată de eșantionare.'), 'error');
    const at = this.hasSel ? this.selA : this.cursor;
    const r = ops.mixPaste(this.buf, at, piece, { mode, gain, repeat, xfade: Math.round((xfadeMs / 1000) * this.buf.sampleRate) });
    const labels = { insert: _t('Inserat'), overlap: _t('Mixat peste'), replace: _t('Înlocuit') };
    this.apply(r.buffer, r.a, r.b, `Mix Paste: ${labels[mode].toLowerCase()} (${formatTime((r.b - r.a) / this.buf.sampleRate)}).`, mode === 'insert' ? { a: at, b: at, len: r.b - r.a } : null);
  }

  /** O vedere în culori (frecvențe, panoramă sau fază), în locul undei. */
  get spectral() {
    return this.view !== 'wave';
  }

  /** Vederea folosită acum: panorama și faza au nevoie de stereo (pe un fișier mono rămâne unda). */
  get view() {
    const m = this.viewMode;
    if ((m === 'pan' || m === 'phase') && !(this.buf && this.buf.channels.length === 2)) return 'wave';
    return m;
  }

  /** F: frecvențele ↔ unda (ca înainte). */
  toggleSpectral() {
    if (!this.buf) return;
    this.setView(this.view === 'freq' ? 'wave' : 'freq');
  }

  /** Schimbă vederea (1.24): 'wave', 'freq', 'pan', 'phase'. */
  setView(mode) {
    if (!this.buf) return;
    if ((mode === 'pan' || mode === 'phase') && this.buf.channels.length !== 2) return toast(_t('Panorama și faza stereo se văd doar pe fișiere stereo; fișierul acesta e mono.'), 'error', 5000);
    const was = this.view;
    this.viewMode = mode;
    if (!this.spectral) this.spectro.stop();
    else this.spectro.mode = this.view;
    this.specBtn.classList.toggle('on', this.spectral);
    this.specBtn.setAttribute('aria-pressed', String(this.spectral));
    this.specBtn.dataset.view = this.view;
    this.draw();
    if (was === this.view) return;
    const tips = {
      freq: _t('Vedere spectrală: jos sunt frecvențele joase, sus cele înalte; cu cât e mai deschis la culoare, cu atât e mai tare. F = înapoi la undă.'),
      pan: _t('Panoramă stereo: unde se aude fiecare sunet — sus stânga, la mijloc centru, jos dreapta; cu cât e mai deschis, cu atât e mai tare.'),
      phase: _t('Fază stereo: la mijloc (0°) stânga și dreapta sunt în fază; spre margini sunt defazate (sus +180°, jos −180°). Sunetul de la margini se poate anula în mono.'),
    };
    if (tips[this.view]) toast(tips[this.view], 'info', 5000);
  }

  /** Meniul butonului de vedere (1.24, varianta A). */
  viewMenu() {
    if (!this.buf) return;
    const r = this.specBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, [{ heading: _t('Vederea') }, ...this.viewItems()]);
  }

  /** Vederile (butonul „Vederea” și Vizualizare → Vederea). Fără fișier: toate inactive. */
  viewItems() {
    const mono = !this.buf || this.buf.channels.length !== 2;
    const cur = this.view;
    const item = (id, label, key, disabled = false) => ({ id: `view-${id}`, label: `${cur === id ? '● ' : ''}${label}${disabled && this.buf ? _t(' (doar stereo)') : ''}`, key, disabled: disabled || !this.buf, action: () => this.setView(id) });
    return [item('wave', _t('Undă')), item('freq', _t('Frecvențe (spectru)'), 'F'), item('pan', _t('Panoramă stereo'), null, mono), item('phase', _t('Fază stereo'), null, mono)];
  }

  /** Datele de sub mouse (1.24), în bara de jos: timpul, canalul și nivelul / frecvența / panorama / faza. */
  readoutAt(x, y) {
    if (!this.buf) return null;
    const r = this.canvas.getBoundingClientRect();
    const hgt = r.height;
    if (x < 0 || y < 0 || x > r.width || y > hgt) return null;
    const f = this.frameAt(x);
    if (f >= this.buf.length) return null;
    const sr = this.buf.sampleRate;
    const nch = this.buf.channels.length;
    const fmt = getSettings().timeFormat || 'dec';
    const parts = [];
    const db = (v) => (v > -200 ? `${v.toFixed(1).replace('.', dec())} dB`.replace('-', '−') : '−∞ dB');
    const view = this.view;
    const N = 4096;
    if (view === 'pan' || view === 'phase') {
      const u = Math.min(1, Math.max(0, (y - 4) / Math.max(1, hgt - 8)));
      const rows = 101;
      const out = new Float64Array(rows);
      stereoColumn(this.buf.channels[0], this.buf.channels[1], f, N, rows, view, out, sr);
      const k = Math.round(u * (rows - 1));
      const p = out[k] + (out[k - 1] || 0) + (out[k + 1] || 0);
      parts.push(view === 'pan' ? panText(rowToPan(u), _t) : `${rowToPhase(u) > 0 ? '+' : ''}${Math.round(rowToPhase(u))}°`.replace('-', '−'), db(powerToDb(p)));
    } else {
      const laneH = hgt / nch;
      const c = Math.min(nch - 1, Math.floor(y / laneH));
      if (nch > 1) parts.push(c === 0 ? _t('stânga') : _t('dreapta'));
      const ly = y - c * laneH;
      if (view === 'freq') {
        const hz = freqAtY((ly - 4) / Math.max(1, laneH - 8), sr, SPEC_FMIN);
        const pw = new Float64Array((N >> 1) + 1);
        framePower(this.buf.channels[c], f - (N >> 1), N, pw, false, 'bh');
        const b = Math.round((hz * N) / sr);
        let p = 0;
        for (let k = Math.max(0, b - 1); k <= Math.min(N >> 1, b + 1); k++) p = Math.max(p, pw[k]);
        parts.push(hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 10000 ? 1 : 2).replace('.', dec())} kHz` : `${Math.round(hz)} Hz`, db(powerToDb(p)));
      } else {
        // nivelul de la înălțimea mouse-ului, pe scara undei (ca în Cool Edit Pro)
        const half = (laneH / 2 - 4) * 0.92 * (this.vzoom || 1);
        const a = Math.abs(laneH / 2 - ly) / Math.max(1, half);
        parts.push(db(a > 0 ? 20 * Math.log10(a) : -Infinity));
      }
    }
    return { time: fmtTime(f / sr, fmt), parts };
  }

  showReadout(e) {
    if (this.dragging || !this.buf) return;
    const r = this.canvas.getBoundingClientRect();
    this.lastHover = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (this.readoutRaf) return;
    this.readoutRaf = requestAnimationFrame(() => {
      this.readoutRaf = 0;
      const h0 = this.lastHover;
      this.app.setReadout(h0 ? this.readoutAt(h0.x, h0.y) : null);
    });
  }

  /** F2: repetă ultimul efect cu aceleași setări (fără fereastră); F3: îi deschide fereastra (1.18). */
  repeatLastFx(withDialog = false) {
    const l = this.app.lastFx;
    if (!l) return toast(_t('Niciun efect aplicat încă. F2 repetă ultimul efect, cu aceleași setări.'));
    if (!this.buf) return;
    if (withDialog) return this.runEffect(l.id);
    toast(_t("Repet „{0}” (F2), cu aceleași setări.", l.name), 'info', 2000);
    return this.runEffect(l.id, l.params, null);
  }

  /** Analiză de fază (1.18): goniometru, corelație și echilibru stânga–dreapta. */
  async phaseAnalysis() {
    if (!this.buf) return;
    if (this.buf.channels.length < 2) return toast(_t('Analiza de fază are sens doar pe fișiere stereo; fișierul acesta e mono.'), 'error', 5000);
    const [a, b, what] = this.rangeOrAll();
    await phaseDialog(this.buf, a, b, what);
  }

  /** Împarte pe benzi de frecvență (Frequency Band Splitter, 1.18): fiecare bandă devine un fișier nou. */
  async bandSplit() {
    if (!this.buf) return;
    const [a, b, what] = this.rangeOrAll();
    const r = await bandSplitDialog(what);
    if (!r) return;
    const sr = this.buf.sampleRate;
    const pb = delayedProgress(_t('Împart pe benzi'), 250);
    this.busy = true;
    try {
      const chs = this.buf.channels.map((c) => c.subarray(a, b));
      const bands = await splitBands(chs, sr, r.freqs, makeTicker((f) => pb.set(f, _t('Procesez…')), pb.signal));
      pb.close();
      const base = this.name.replace(/\.[^.]+$/, '');
      const fs = [...r.freqs].sort((x, y) => x - y);
      const hz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f % 1000 ? 1 : 0).replace('.', dec())} kHz` : `${Math.round(f)} Hz`);
      bands.forEach((band, i) => {
        const label = i === 0 ? _t("sub {0}", hz(fs[0])) : i === fs.length ? _t("peste {0}", hz(fs[fs.length - 1])) : `${hz(fs[i - 1])}–${hz(fs[i])}`;
        const d = this.newDoc(ops.makeBuffer(sr, band), _t("{0} – banda {1} ({2}).wav", base, i + 1, label), null, []);
        d.dirty = true;
      });
      this.updateState();
      toast(_t("Am făcut {0} fișiere noi, câte unul pentru fiecare bandă (adunate la loc dau sunetul întreg). Le găsești în lista de fișiere.", bands.length), 'ok', 6000);
    } catch (e) {
      pb.close();
      if (!(e && e.name === 'AbortError')) toast(_t("Nu am putut împărți: {0}", (e && e.message) || e), 'error', 7000);
    } finally {
      this.busy = false;
    }
  }

  /** Analiză de frecvență: spectrul mediu al selecției sau al întregului fișier. */
  async freqAnalysis() {
    if (!this.buf) return;
    const [a, b, what] = this.rangeOrAll();
    await freqDialog(this.buf, a, b, what);
  }

  async showStats() {
    if (!this.buf) return;
    const [a, b, what] = this.rangeOrAll();
    await statsDialog(this.buf, a, b, what);
  }

  // ---------------------------------------------------------------- salvare
  /**
   * „Salvează” (Ctrl+S): rescrie fișierul de pe disc, în formatul lui (biții și rata lui), fără întrebări.
   * Fișier nou, fără loc pe disc, sau un format care nu se poate scrie (de ex. M4A) → „Salvează ca…”.
   */
  async save() {
    if (!this.buf) return null;
    const fmt = platform.isDesktop && this.path ? savableFormat(this.path) : null;
    if (!fmt) return this.saveAs();
    if (!this.dirty) {
      toast(_t('Nimic de salvat: fișierul e la fel ca pe disc.'), 'info', 2500);
      return this.path;
    }
    this.stopPlay();
    const opts = saveOptions(this.doc.fileInfo && this.doc.fileInfo.format === fmt ? this.doc.fileInfo : { format: fmt }, getSettings(), this.buf.sampleRate);
    let sink;
    try {
      sink = await platform.createSinkReplace(this.path, opts.format);
    } catch (e) {
      toast(_t("Nu pot scrie peste „{0}” ({1}). Alege alt loc.", this.name, (e && e.message) || e), 'error', 7000);
      return this.saveAs();
    }
    const pb = progressBox(_t('Salvez'));
    try {
      await writeBuffer(this.buf, { ...opts, sink, markers: this.markers, playlist: this.playlist, signal: pb.signal, onProgress: (f) => pb.set(f, progressLabel(opts.format)) });
    } catch (e) {
      await sink.abort();
      pb.close();
      if (e && e.name === 'AbortError') toast(_t('Salvare anulată (fișierul de pe disc a rămas cum era).'));
      else toast(_t("Nu am putut salva: {0}. Fișierul de pe disc a rămas cum era.", (e && e.message) || e), 'error', 8000);
      return null;
    }
    pb.close();
    this.doc.fileInfo = { format: opts.format, bits: opts.bits || null, rate: opts.rate || null, float: opts.format === 'wav' && opts.bits === 32 };
    this.dirty = false;
    this.clearRecovery(this.doc);
    this.updateState();
    this.app.updateTitle();
    addRecent('recentAudio', this.path, this.name);
    toast(_t("Salvat: {0} ({1}).", this.name, describeFormat({ ...opts, rate: opts.rate || null })), 'ok', 4000);
    if (fmt !== 'wav' && this.markers.length) toast(_t("Markerele nu se pot păstra în {0}. Ca să le păstrezi, salvează (și) ca WAV.", FORMATS[fmt].label), 'info', 7000);
    if ((fmt === 'mp3' || fmt === 'opus') && !this.doc.lossyWarned) {
      this.doc.lossyWarned = true;
      toast(_t("{0} pierde puțin din calitate la fiecare salvare. Dacă mai lucrezi la el, păstrează și o copie în WAV sau FLAC (Salvează ca…).", FORMATS[fmt].label), 'info', 9000);
    }
    return this.path;
  }

  async saveAs() {
    if (!this.buf) return null;
    this.stopPlay();
    const opts = await exportDialog({
      duration: this.buf.length / this.buf.sampleRate,
      sampleRate: this.buf.sampleRate,
      channels: this.buf.channels.length,
      title: _t('Salvează fișierul'),
      showNormalize: false,
      markers: this.markers.length,
    });
    if (!opts) return null;
    const ext = FORMATS[opts.format].ext;
    const base = platform.stripExt(this.name || _t('Inregistrare'));
    const sink = await platform.createSink(`${base}${this.dirty ? '-editat' : ''}.${ext}`, opts.format);
    if (!sink) return null;
    const pb = progressBox(_t('Salvez'));
    try {
      await writeBuffer(this.buf, { format: opts.format, bits: opts.bits, kbps: opts.kbps, rate: opts.rate, dither: opts.dither, sink, markers: this.markers, playlist: this.playlist, signal: pb.signal, onProgress: (f) => pb.set(f, progressLabel(opts.format)) });
    } catch (e) {
      await sink.abort();
      pb.close();
      if (e && e.name === 'AbortError') toast(_t('Salvare anulată.'));
      else toast(_t("Nu am putut salva: {0}", (e && e.message) || e), 'error', 8000);
      return null;
    }
    pb.close();
    if (platform.isDesktop) {
      this.path = sink.path;
      this.name = platform.basename(sink.path);
      addRecent('recentAudio', sink.path, this.name);
      // „Salvează” de acum înainte rescrie în formatul ales acum
      this.doc.fileInfo = { format: opts.format, bits: opts.bits, rate: opts.rate, float: opts.format === 'wav' && opts.bits === 32 };
    }
    this.dirty = false;
    this.clearRecovery(this.doc);
    this.updateState();
    this.app.updateTitle();
    toast(_t("Salvat: {0}", platform.savedText(sink.path)), 'ok', 6000);
    if (opts.format !== 'wav' && this.markers.length) toast(_t("Markerele nu se pot păstra în {0}. Ca să le păstrezi, salvează (și) ca WAV.", FORMATS[opts.format].label), 'info', 7000);
    return sink.path;
  }

  /** Salvează doar bucata selectată într-un fișier (ca „Save Selection” din Cool Edit Pro, 1.18); fișierul deschis rămâne cum e. */
  async saveSelectionAs() {
    if (!this.needSel()) return null;
    this.stopPlay();
    const piece = this.selPiece();
    const markers = trimMarkers(this.markers, this.selA, this.selB);
    const opts = await exportDialog({
      duration: piece.length / piece.sampleRate,
      sampleRate: piece.sampleRate,
      channels: piece.channels.length,
      title: _t('Salvează selecția'),
      showNormalize: false,
      markers: markers.length,
    });
    if (!opts) return null;
    const ext = FORMATS[opts.format].ext;
    const base = platform.stripExt(this.name || _t('Inregistrare'));
    const sink = await platform.createSink(`${base}-${_t('selectie')}.${ext}`, opts.format);
    if (!sink) return null;
    const pb = progressBox(_t('Salvez'));
    try {
      await writeBuffer(piece, { format: opts.format, bits: opts.bits, kbps: opts.kbps, rate: opts.rate, dither: opts.dither, sink, markers, playlist: this.playlist, signal: pb.signal, onProgress: (f) => pb.set(f, progressLabel(opts.format)) });
    } catch (e) {
      await sink.abort();
      pb.close();
      if (e && e.name === 'AbortError') toast(_t('Salvare anulată.'));
      else toast(_t("Nu am putut salva: {0}", (e && e.message) || e), 'error', 8000);
      return null;
    }
    pb.close();
    if (platform.isDesktop) addRecent('recentAudio', sink.path, platform.basename(sink.path));
    toast(_t("Selecția ({0}) e salvată în „{1}”. Fișierul deschis a rămas neschimbat.", formatTime(piece.length / piece.sampleRate), platform.savedText(sink.path)), 'ok', 6000);
    return sink.path;
  }

  /** Click dreapta pe undă (1.18, ca în Cool Edit Pro): editarea de bază și canalul selecției. */
  waveMenu(e) {
    e.preventDefault();
    if (!this.buf) return;
    const stereo = this.buf.channels.length === 2;
    const ch = this.hasSel ? this.selCh : null;
    const dot = (on) => (on ? '● ' : '');
    showMenu(e.clientX, e.clientY, [
      { id: 'w-cut', label: _t('Taie'), key: 'Ctrl+X', disabled: !this.hasSel, action: () => this.cut() },
      { id: 'w-copy', label: _t('Copiază'), key: 'Ctrl+C', disabled: !this.hasSel, action: () => this.copy() },
      { id: 'w-paste', label: _t('Lipește'), key: 'Ctrl+V', disabled: !(this.app.clipboard && this.app.clipboard.length), action: () => this.paste() },
      { id: 'w-delete', label: _t('Șterge selecția'), key: 'D', disabled: !this.hasSel, action: () => this.deleteSel() },
      { id: 'w-silence', label: _t('Liniște peste selecție'), disabled: !this.hasSel, action: () => this.silenceSel() },
      { sep: true },
      { id: 'w-all', label: _t('Selectează tot'), key: 'Ctrl+A', action: () => this.selectAll() },
      ...(stereo
        ? [
            { heading: _t('Selecția e pe') },
            { id: 'w-ch-both', label: `${dot(ch == null)}${_t('Ambele canale')}`, disabled: !this.hasSel, action: () => this.setSelChannel(null) },
            { id: 'w-ch-left', label: `${dot(ch === 0)}${_t('Doar canalul stâng (sus pe undă)')}`, disabled: !this.hasSel, action: () => this.setSelChannel(0) },
            { id: 'w-ch-right', label: `${dot(ch === 1)}${_t('Doar canalul drept (jos pe undă)')}`, disabled: !this.hasSel, action: () => this.setSelChannel(1) },
          ]
        : []),
      { sep: true },
      { id: 'w-playlist', label: _t('Play List…'), key: 'Alt+P', action: () => this.playlistDialog() },
      { sep: true },
      { id: 'w-save-sel', label: _t('Salvează selecția ca…'), disabled: !this.hasSel, action: () => this.saveSelectionAs() },
      { id: 'w-copy-new', label: _t('Copiază selecția într-un fișier nou'), disabled: !this.hasSel, action: () => this.copyToNew() },
      { sep: true },
      {
        label: document.documentElement.dataset.layout === 'ce' ? _t('Scara de volum (dreapta undei)') : _t('Scara de volum (stânga undei)'),
        help: 'menu-w-scale',
        submenu: [
          ['db', _t('În decibeli (dB)')],
          ['pct', _t('În procente')],
          ['smpl', _t('În eșantioane (ca în Cool Edit Pro)')],
          ['off', _t('Ascunsă')],
        ].map(([k, l]) => ({ id: `w-amp-${k}`, label: `${dot((getSettings().ampScale || (document.documentElement.dataset.layout === 'ce' ? 'smpl' : 'db')) === k)}${l}`, action: () => (setSettings({ ampScale: k }), this.draw()) })),
      },
      { id: 'w-timefmt', label: _t('Cum arată timpul (ceasul de jos)…'), action: () => setTimeout(() => timeFormatMenu(e.clientX, e.clientY), 0) },
    ]);
  }

  /** Ca proiectul Multitrack să poată fi redeschis, fișierul trebuie salvat pe disc: întreabă și salvează. false = renunță. */
  async ensureSavedForMultitrack() {
    if (platform.isDesktop && (this.dirty || !this.path)) {
      const v = await modal({
        title: _t('Salvezi întâi?'),
        body: h('p', {}, _t('Ca proiectul Multitrack să poată fi redeschis mai târziu, fișierul editat trebuie salvat pe disc. Îl salvezi acum?')),
        buttons: [
          { label: _t('Renunță'), value: null },
          ...(this.path && savableFormat(this.path) ? [{ label: _t('Salvează ca…'), value: 'saveas' }, { label: _t('Salvează'), value: 'save', primary: true }] : [{ label: _t('Salvează…'), value: 'saveas', primary: true }]),
        ],
      });
      if (!v) return false;
      if (!(await (v === 'save' ? this.save() : this.saveAs()))) return false;
    }
    return true;
  }

  async sendToMultitrack() {
    if (!this.buf) return;
    if (!(await this.ensureSavedForMultitrack())) return;
    const copy = ops.makeBuffer(this.buf.sampleRate, this.buf.channels.map((c) => c.slice()));
    this.app.multitrack.addSourceAsNewTrack({ id: uid('s'), name: this.name, path: this.path, buffer: copy, peaks: null, fileInfo: this.doc.fileInfo }, platform.stripExt(this.name));
    this.app.showView('multitrack');
    toast(_t('Am pus fișierul pe o pistă nouă, la cursor.'), 'ok');
  }

  // ---------------------------------------------------------------- tastatură
  onKey(e) {
    if (this.busy) return e.preventDefault(); // se procesează un efect
    const k = e.key;
    const id = actionFor(e, 'editor'); // tastele se pot schimba din Setări → Scurtături
    if (this.rec) {
      e.preventDefault();
      if (id === 'pause') this.togglePause();
      else if (k === ' ' || k === 'Escape' || id === 'record') this.stopRecording();
      return;
    }
    if (!id) {
      if (k === 'Escape' && this.buf) this.setCursor(this.cursor);
      return;
    }
    if (!this.canRun(id)) return;
    e.preventDefault();
    this.runCommand(id);
  }

  /** Fără fișier deschis merg doar redarea, înregistrarea, deschiderea și câteva comenzi fără sunet. */
  canRun(id) {
    return !!this.buf || ED_NO_AUDIO.includes(id);
  }

  /**
   * O comandă după numele ei din `keymap.js` (aceeași pentru taste și pentru meniul de sus, 1.54).
   * Întoarce false dacă acum nu se poate (se procesează un efect, nu e fișier deschis…).
   */
  runCommand(id) {
    if (this.busy) return false;
    if (this.rec) {
      if (id === 'pause') this.togglePause();
      else if (id === 'record' || id === 'play') this.stopRecording();
      else return false;
      return true;
    }
    if (!this.canRun(id)) return false;
    const run = {
      play: () => this.togglePlay(),
      pause: () => this.togglePause(),
      record: () => this.toggleRecord(),
      open: () => this.openDialog(),
      save: () => this.save(),
      'ed.saveAs': () => this.saveAs(),
      'ed.close': () => this.closeDoc(),
      'ed.spectral': () => this.toggleSpectral(),
      'ed.freq': () => this.freqAnalysis(),
      'ed.phase': () => this.phaseAnalysis(),
      'ed.repeatFx': () => this.repeatLastFx(false),
      'ed.repeatFxDialog': () => this.repeatLastFx(true),
      'ed.bandSplit': () => this.bandSplit(),
      'ed.stats': () => this.showStats(),
      'ed.fx': () => this.openFxMenu(),
      'ed.amplify': () => this.runEffect('amplify'),
      'ed.batch': () => batchDialog(this),
      'ed.problems': () => problemsDialog(this),
      'ed.zero': () => this.adjustToZero(),
      'ed.deleteSilence': () => this.runEffect('deleteSilence'),
      'ed.autoCue': () => autoCueDialog(this),
      'ed.playlist': () => this.playlistDialog(),
      'ed.clip1': () => this.setClip(0),
      'ed.clip2': () => this.setClip(1),
      'ed.clip3': () => this.setClip(2),
      'ed.clip4': () => this.setClip(3),
      'ed.clip5': () => this.setClip(4),
      'ed.scriptRec': () => (this.app.scriptRec ? stopRecording(this.app) : startRecording(this.app)),
      marker: () => this.markerLayer.addAtCursor(),
      markerPrev: () => this.markerLayer.jump(-1, adjacentMarker),
      markerNext: () => this.markerLayer.jump(1, adjacentMarker),
      'ed.mixPaste': () => this.mixPaste(),
      undo: () => this.undo(),
      redo: () => this.redo(),
      'ed.cut': () => this.cut(),
      'ed.copy': () => this.copy(),
      'ed.paste': () => this.paste(),
      'ed.selectAll': () => this.selectAll(),
      delete: () => this.deleteSel(),
      normalize: () => this.runEffect('normalize'),
      'ed.silence': () => this.generateSilenceDialog(),
      loop: () => this.toggleLoop(),
      speedDown: () => this.app.stepPlaySpeed(-1),
      speedUp: () => this.app.stepPlaySpeed(1),
      zoomSel: () => this.zoomToSelection(),
      home: () => this.jump(0),
      end: () => this.jump(this.buf.length),
      back: () => this.nudge(-5),
      forward: () => this.nudge(5),
      zoomIn: () => this.zoom(1 / 1.5),
      zoomOut: () => this.zoom(1.5),
    }[id];
    if (!run) return false;
    run();
    return true;
  }

  onShow() {
    if (this.buf) requestAnimationFrame(() => this.draw());
    else this.updateTransport();
  }

  async dropFiles(files) {
    for (const f of files) await this.loadFile(f);
  }
}

/** Comenzile care merg și fără fișier deschis (tastele și meniul de sus). */
export const ED_NO_AUDIO = ['play', 'pause', 'record', 'open', 'ed.batch', 'ed.scriptRec', 'ed.clip1', 'ed.clip2', 'ed.clip3', 'ed.clip4', 'ed.clip5'];

// câmpurile fișierului activ (this.buf, this.selA, this.markers…) sunt ale obiectului din this.doc
for (const k of DOC_KEYS) {
  Object.defineProperty(EditorView.prototype, k, {
    get() {
      return this.doc[k];
    },
    set(v) {
      this.doc[k] = v;
    },
    configurable: true,
  });
}
