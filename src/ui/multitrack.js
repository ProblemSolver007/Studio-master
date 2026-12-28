// Vederea Multitrack: piste, clipuri pe linia timpului, redare, export, proiecte.

import { groupHelpKey } from './helpcatalog.js';
import { h, btn, icon, toast, modal, confirmBox, progressBox, delayedProgress, fitCanvas, css, showMenu, fileStamp } from './dom.js';
import { Overview } from './overview.js';
import { TransportPanel } from './transport.js';
import { drawRuler, drawGrid } from './ruler.js';
import { tempoOf, snapToBeat } from '../audio/tempo.js';
import { countInSeconds } from '../audio/metronome.js';
import { tempoDialog } from './tempodialog.js';
import { setTimeFormat } from './transport.js';
import { PeakCache, drawWaveform } from '../audio/peaks.js';
import { floatToPcm } from '../audio/wav.js';
import { TRACK_FX, hasTrackFx, prepareTrackFx, runChain, mixWet, renderTrackDry, trackFxLength, FX_TAIL, feedsFxBus, renderBusDry, busFxLength } from '../audio/trackfx.js';
import { EFFECT_BY_ID } from '../audio/fx/index.js';
import { effectDialog } from './fxdialog.js';
import { MultitrackPlayer, BufferPlayer } from '../audio/player.js';
import { decodeAudio, decodeAtRate, projectSampleRate } from '../audio/engine.js';
import { convertDialog, newRecordingDialog, recFormat, REC_RATES } from './formatdialogs.js';
import { VideoTrack } from './videotrack.js';
import { addMidiFile, loadMidiSource, renderSource, drawMidiNotes, channelsDialog, trackMidiSources, midiSummary, midiOutputs, isMidiSource, MIDI_TRACK_H } from './miditrack.js';
import { MidiOutPlayer } from './midiout.js';
import { isMidiName } from '../audio/smf.js';
import { isVideoName, probeVideo } from '../audio/video.js';
import { placeMono, toChannels } from '../audio/recformat.js';
import { resampleAll } from '../audio/resample.js';
import { analyzeProject, writeProject, mixdownProject, NORMALIZE_TARGET, FORMATS, writeBuffer } from '../audio/export.js';
import { exportDialog } from './exportdialog.js';
import { Organizer, SOURCE_MIME, PLUGIN_MIME } from './organizer.js';
import { isLv2 } from '../audio/fx/lv2.js';
import { audioFileInfo } from '../audio/fileinfo.js';
import { clamp, dbToGain, formatTime, dbToPct, pctToDb } from '../audio/util.js';
import { getSettings, setSettings, addRecent, removeRecent } from '../settings.js';
import {
  createProject,
  createTrack,
  createClip,
  uid,
  projectDuration,
  sourceDuration,
  findClip,
  splitClip,
  snapshotTracks,
  restoreTracks,
  serializeProject,
  parseProjectFile,
  MIN_CLIP,
  TRACK_COLORS,
  cutRange,
  insertTime,
  clipSegments,
  loopLenOf,
  setClipLoop,
  advanceClipHead,
  createBus,
  isBus,
  trackOutBus,
  trackSends,
  busInputs,
} from '../state/project.js';
import * as platform from '../platform.js';
import { ENV_MAX, envGainAt, gainLabel } from '../audio/automation.js';
import { VOL_MAX, hasClipVol, hasClipPan, envOf, effectiveEnv, valueAt, defaultOf, normalizeClipEnv, migrateTrackEnvelopes, bakeCurveIntoClips, panLabelParts } from '../audio/clipenv.js';
import { drawLivePeaks } from './livewave.js';
import { recorder, micSupported } from '../audio/recorder.js';
import { MarkerLayer } from './markers.js';
import { adjacentMarker, isRegion, sortMarkers } from '../audio/markers.js';
import { fadeGain, curveLabel, CURVES } from '../audio/curves.js';
import { getAudioContext } from '../audio/engine.js';
import { duckCurveFor, duckKeyTrack } from '../audio/ducking.js';
import { duckDialog } from './duckdialog.js';
import { applyAutoCrossfades, markManualFade } from '../state/crossfade.js';
import { ToolbarManager } from './toolbar.js';
import { actionFor } from '../keymap.js';
import { hasEq } from '../audio/trackeq.js';
import { eqDialog } from './eqdialog.js';
import { _t, dec } from '../i18n.js';
import { inputDeviceId } from '../audio/devices.js';
import { EdgeScroller } from './edgescroll.js';
import { drawPlayhead, drawPlayheadHead } from './playhead.js';

const LANE_H = 112; // înălțimea implicită a unei piste (1.16: fiecare pistă își poate avea înălțimea ei, ca în Cool Edit)
const LANE_MIN = 52;
const LANE_MAX = 360;
const TITLE_H = 18;
const RULER_H = 30;
const EDGE = 7;
const HANDLE = 7;
const SNAP_PX = 8;

export class MultitrackView {
  constructor(app) {
    this.app = app;
    this.project = createProject(projectSampleRate());
    this.player = new MultitrackPlayer(() => this.project);
    // pistele MIDI care cântă printr-un aparat (1.32): notele pleacă odată cu redarea, se opresc odată cu ea
    this.midiOut = new MidiOutPlayer(this);
    this.player.onStart = (from, t0, speed) => this.midiOut.start(from, t0, speed);
    this.player.onStop = () => this.midiOut.stop();
    // metronomul (1.22): pornit din butonul cu pictograma lui (sau C); nu intră în export
    this.player.metronome = () => {
      const s = getSettings();
      if (!s.metronome) return null;
      return { tempo: tempoOf(this.project), volume: s.metroVolume == null ? 70 : s.metroVolume, sound: s.metroSound || 'wood', onBeat: (beat) => this.transport && this.transport.pulseBeat(beat === 0) };
    };
    this.pps = 40;
    this.scrollX = 0;
    this.cursor = 0;
    this.playStart = 0;
    this.selectedClip = null;
    this.selectedTrack = null;
    this.undoStack = [];
    this.redoStack = [];
    this.dirty = false;
    this.drag = null;
    this.raf = 0;
    this.sel = null; // selecția de timp [început, sfârșit] în secunde
    this.selTracks = null; // pistele selecției (id-uri), ca în Cool Edit Pro; null = toate pistele
    // rigla în bare și bătăi (1.22): se redesenează când se schimbă formatul timpului sau tempo-ul
    window.addEventListener('timeformat', () => this.draw());
    this.multiClips = new Set(); // clipurile alese cu Ctrl + click (pentru grupare, 1.19)
    this.loop = false;
    this.vzoom = 1; // zoom vertical al formelor de undă
    this.build();
    this.renderHeaders();
    this.invalidate();
  }

  // ---------------------------------------------------------------- interfață
  build() {
    this.masterLabel = h('span', { class: 'mini-val' }, '100%');
    this.masterRange = h('input', { type: 'range', min: 0, max: 200, step: 1, value: 100, class: 'range', title: _t('Volumul general, în procente: 100% = neschimbat, 200% = dublu (dublu-click = 100%)'), 'aria-label': _t('Volum general'), 'data-role': 'master-vol' });
    this.masterRange.addEventListener('input', () => this.setMasterDb(pctToDb(parseFloat(this.masterRange.value))));
    this.masterRange.addEventListener('dblclick', () => this.setMasterDb(0));

    const toolbar = h(
      'div',
      { class: 'toolbar' },
      h(
        'div',
        { class: 'tgroup' },
        btn('file', _t('Nou'), () => this.newProject(), { title: _t('Proiect nou'), action: 'mt-new', class: 'opt' }),
        btn('folder', _t('Deschide'), () => this.openProject(), { title: _t('Deschide proiect (Ctrl+O)'), action: 'mt-open', class: 'opt' }),
        (this.recentBtn = btn('recent', null, () => this.recentMenu(), { title: _t('Proiecte și fișiere audio recente'), action: 'mt-recent' })),
        btn('save', _t('Salvează'), () => this.saveProject(false), { title: _t('Salvează proiectul (Ctrl+S)'), action: 'mt-save', class: 'opt' }),
      ),
      h(
        'div',
        { class: 'tgroup' },
        btn('import', _t('Importă audio'), () => this.importDialog(), { title: _t('Importă fișiere audio la poziția cursorului (Ctrl+I)'), class: 'accent', action: 'mt-import' }),
        btn('plus', _t('Pistă'), () => this.addTrack(), { title: _t('Pistă nouă'), action: 'mt-add-track', class: 'opt' }),
        btn('film', _t('Film'), () => this.video.addDialog(), { title: _t('Pune un film în proiect (MP4, MOV, MKV, WebM): imaginea în fila Video din stânga, sunetul pe o pistă'), action: 'mt-video', class: 'opt' }),
      ),
      h(
        'div',
        { class: 'tgroup' },
        btn('undo', null, () => this.undo(), { title: _t('Anulează (Ctrl+Z)'), action: 'mt-undo' }),
        btn('redo', null, () => this.redo(), { title: _t('Refă (Ctrl+Y)'), action: 'mt-redo' }),
        btn('split', null, () => this.splitAtCursor(), { title: _t('Taie clipul la cursor (S)'), action: 'mt-split' }),
        btn('trash', null, () => this.deleteSelected(), { title: _t('Taie bucata selectată pe undă sau șterge clipul selectat (D sau Delete; Shift+D închide și golul)'), action: 'mt-delete' }),
        btn('normalize', null, () => this.normalizeClipDialog(), { title: _t('Normalizează clipul selectat, în procente (N)'), action: 'mt-normalize' }),
        btn('marker', null, () => this.markerLayer.listDialog(), { title: _t('Lista de markere · M (sau F8) = marker nou la cursor, zonă pe selecție · Ctrl+← / → = la markerul anterior / următor'), action: 'mt-markers' }),
      ),
      // 1.16: liniile de pe clipuri, ca în Cool Edit Pro (View → Show Volume / Pan Envelopes, Enable Envelope Editing)
      h(
        'div',
        { class: 'tgroup env-group' },
        (this.envVolBtn = btn('envvol', null, () => this.toggleEnvView('vol'), { title: _t('Linia verde de volum pe clipuri: arată / ascunde (sus = 100%)'), action: 'mt-env-vol', class: 'tog env-vol' })),
        (this.envPanBtn = btn('envpan', null, () => this.toggleEnvView('pan'), { title: _t('Linia albastră de panoramare pe clipuri: arată / ascunde (sus = stânga, jos = dreapta)'), action: 'mt-env-pan', class: 'tog env-pan' })),
        (this.envEditBtn = btn('envedit', null, () => this.toggleEnvView('edit'), { title: _t('Editează liniile: click pe linie = punct nou, trage = mută, trage afară din clip = șterge'), action: 'mt-env-edit', class: 'tog env-edit' })),
      ),
      h('div', { class: 'spacer' }),
      h('div', { class: 'tgroup master', 'data-item': 'mt-master' }, icon('volume'), this.masterRange, this.masterLabel),
      btn('send', _t('Mixdown'), () => this.mixdownToEditor(), { title: _t('Mixdown: mixul tuturor pistelor (sau doar selecția de timp) devine un fișier nou în Editor (Ctrl+Shift+E)'), action: 'mt-mixdown' }),
      btn('export', _t('Exportă'), () => this.exportMix(), { title: _t('Exportă mixul (toate pistele împreună) în WAV, FLAC, AIFF, MP3 sau Opus (Ctrl+E)'), class: 'primary', action: 'mt-export' }),
    );
    // bara se poate personaliza (ce butoane, în ce ordine): click dreapta pe ea sau din Setări
    this.toolbarMgr = new ToolbarManager('multitrack', toolbar);
    this.toolbarMgr.apply();

    this.rulerCanvas = h('canvas', { class: 'ruler-canvas', 'aria-label': _t('Rigla de timp') });
    this.canvas = h('canvas', { class: 'lanes-canvas', tabindex: '0', 'aria-label': _t('Pistele și clipurile') });
    this.headers = h('div', { class: 'mt-headers' });
    this.lanes = h('div', { class: 'mt-lanes' }, this.canvas);
    this.tracksScroll = h('div', { class: 'mt-tracks' }, h('div', { class: 'mt-tracks-inner' }, this.headers, this.lanes));
    this.empty = h(
      'div',
      { class: 'empty-state' },
      h('div', { class: 'empty-icon' }, icon('layers', 42)),
      h('h2', {}, _t('Mai multe fișiere audio, pe piste')),
      h('p', {}, _t('Trage aici fișierele audio din Dolphin sau apasă „Importă audio”.')),
      h('p', { class: 'muted' }, _t('Fiecare fișier apare pe pista lui, ca să le poți aranja, suprapune și mixa împreună.')),
      btn('import', _t('Importă audio'), () => this.importDialog(), { class: 'accent' }),
    );
    this.hscrollInner = h('div', { class: 'hscroll-inner' });
    this.hscroll = h('div', { class: 'hscroll', 'aria-label': _t('Derulare orizontală') }, this.hscrollInner);
    this.hscroll.addEventListener('scroll', () => {
      if (this.ignoreHScroll) return;
      // evenimentul vine și după ce programul a mutat bara singur: doar o mutare făcută de tine contează
      if (Math.abs(this.hscroll.scrollLeft - (this.progScrollLeft ?? -1)) < 1) return;
      this.userScrolled();
      this.scrollX = this.hscroll.scrollLeft / this.pps;
      this.draw();
    });

    this.overview = new Overview({
      height: 46,
      total: () => projectDuration(this.project),
      view: () => [this.scrollX, this.scrollX + this.viewW / this.pps],
      setView: (a, b) => this.setView(a, b),
      cursor: () => this.playhead,
      selection: () => this.sel,
      markers: () => (this.project.markers || []).map((m) => m.pos),
      contentKey: () => `${snapshotTracks(this.project)}|${[...this.project.sources.values()].filter((x) => x.buffer).length}`,
      drawContent: (ctx, w, hh, total) => this.drawOverview(ctx, w, hh, total),
      fit: () => this.fit(),
    });
    this.transport = new TransportPanel({
      prefix: 'mt',
      onPlay: () => this.togglePlay(),
      onStop: () => (this.rec ? this.stopRecording() : this.stop(true)),
      onLoop: () => this.toggleLoop(),
      onHome: () => this.seek(0, true),
      onEnd: () => this.seek(projectDuration(this.project), false),
      onRew: () => this.seek(this.playhead - 5, true),
      onFf: () => this.seek(this.playhead + 5, true),
      onZoomIn: () => this.zoom(1.5),
      onZoomOut: () => this.zoom(1 / 1.5),
      onZoomSel: () => this.zoomToSelection(),
      onFit: () => this.fit(),
      onVZoomIn: () => this.vzoomBy(1.5),
      onVZoomOut: () => this.vzoomBy(1 / 1.5),
      onRecord: () => this.toggleRecord(),
      onPause: () => this.togglePause(),
      onTimedRecord: () => this.app.timedRecordDialog(this),
      onMonitor: () => this.toggleMonitor(),
      onSpeed: (b) => this.app.speedMenu(b),
      onMetronome: () => this.toggleMetronome(),
      onTempo: () => this.openTempoDialog(),
      onViewEdit: (a, b) => this.setView(a, b),
      onSelEdit: (a, b) => {
        this.sel = b - a > 0.001 ? [a, b] : null;
        this.cursor = a;
        this.playStart = a;
        this.draw();
      },
    });

    const main = h(
      'div',
      { class: 'mt-main' },
      h('div', { class: 'mt-overview-row' }, h('div', { class: 'mt-corner ov' }, _t('Tot proiectul')), this.overview.root),
      h('div', { class: 'mt-ruler-row' }, h('div', { class: 'mt-corner' }, _t('Piste')), h('div', { class: 'ruler-wrap' }, this.rulerCanvas)),
      (this.video = new VideoTrack(this)).row, // filmul (1.30), sub riglă
      (this.body = h('div', { class: 'mt-body' }, this.tracksScroll, this.empty)),
      h('div', { class: 'mt-hscroll-row' }, h('div', { class: 'mt-corner small' }), this.hscroll),
    );

    // `work`: aici se mută bara din stânga (Organizer) când e afișat Multitrack-ul
    this.work = h('div', { class: 'work' }, main);
    this.root = h('section', { class: 'view view-mt', 'data-view': 'multitrack' }, toolbar, this.work, this.transport.root);
    // fișiere trase din bara din stânga pe piste
    this.body.addEventListener('dragover', (e) => this.onSourceDragOver(e));
    this.body.addEventListener('drop', (e) => this.onSourceDrop(e));
    this.body.addEventListener('dragleave', (e) => {
      if (!this.body.contains(e.relatedTarget)) this.endSourceDrag();
    });

    // evenimente pe linia timpului
    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    // derularea lină la margini (1.45.1): selecția, mutarea și tăierea clipurilor
    this.edge = this.edgeScroller(() => this.drag && this.dragEv && this.onPointerMove(this.dragEv));
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('dblclick', (e) => this.onDoubleClick(e));
    this.canvas.addEventListener('contextmenu', (e) => this.onContextMenu(e));
    this.markerLayer = new MarkerLayer({
      ruler: this.rulerCanvas,
      list: () => this.project.markers || [],
      apply: (list) => {
        this.project.markers = list;
        this.draw();
      },
      snapshot: () => snapshotTracks(this.project),
      commit: (before) => {
        this.commit(before);
        this.draw();
      },
      toX: (t) => (t - this.scrollX) * this.pps,
      toPos: (x) => Math.max(0, Math.round(this.timeAt(x) * 1000) / 1000),
      edge: (step) => this.edgeScroller(step),
      toSec: (t) => t,
      fromSec: (t) => Math.max(0, t),
      cursor: () => this.cursor,
      selection: () => this.sel,
      go: (m, edge) => this.goMarker(m, edge),
    });
    this.rulerCanvas.addEventListener('pointerdown', (e) => {
      if (!this.markerLayer.pointerDown(e)) this.onRulerDown(e);
    });
    this.root.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    this.tracksScroll.addEventListener('scroll', () => this.draw());
    new ResizeObserver(() => this.draw()).observe(this.lanes);
    new ResizeObserver(() => this.draw()).observe(this.tracksScroll);
    this.masterRange.value = 100; // 100% = 0 dB
    this.syncEnvButtons();
  }

  // ---------------------------------------------------------------- liniile de pe clipuri (1.16, ca în Cool Edit Pro)
  /** Ce linii se văd și dacă se pot edita (butoanele din bară; ținute minte în setări). */
  get envView() {
    const s = getSettings();
    return { vol: s.envShowVol !== false, pan: !!s.envShowPan, edit: s.envEdit !== false };
  }

  toggleEnvView(k) {
    const key = { vol: 'envShowVol', pan: 'envShowPan', edit: 'envEdit' }[k];
    setSettings({ [key]: !this.envView[k] });
    this.syncEnvButtons();
    this.draw();
  }

  syncEnvButtons() {
    const v = this.envView;
    for (const [b, on] of [
      [this.envVolBtn, v.vol],
      [this.envPanBtn, v.pan],
      [this.envEditBtn, v.edit],
    ]) {
      if (!b) continue;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
  }

  /** Unde stau liniile în clip: sub bara de titlu, cu câțiva pixeli de margine sus și jos. */
  clipEnvGeom(r) {
    const y0 = r.y + TITLE_H + 5;
    return { y0, y1: Math.max(y0 + 6, r.y + r.h - 5) };
  }

  envValToY(kind, v, g) {
    return kind === 'pan' ? g.y0 + ((v + 1) / 2) * (g.y1 - g.y0) : g.y1 - (v / VOL_MAX) * (g.y1 - g.y0);
  }

  envYToVal(kind, y, g) {
    const u = clamp((y - g.y0) / (g.y1 - g.y0), 0, 1);
    if (kind === 'pan') {
      const p = u * 2 - 1;
      return Math.abs(p) < 0.04 ? 0 : Math.round(p * 100) / 100; // se lipește de centru
    }
    const v = (1 - u) * VOL_MAX;
    return v > 0.97 ? VOL_MAX : Math.round(v * 1000) / 1000; // se lipește de 100%
  }

  /** Secunda din sursă de sub x (pe clip) și invers. */
  /** Bucățile de sunet ale clipului, cu capetele lor în fișier (la un clip în buclă, câte una pe repetare, 1.19). */
  envSegs(clip) {
    return clipSegments(clip).map((s, i, all) => ({ ...s, i, a: s.src0, b: s.src0 + (s.t1 - s.t0), first: i === 0, last: i === all.length - 1 }));
  }

  /** Bucata de sub x (pe un clip în buclă). */
  segAtX(clip, x) {
    const segs = this.envSegs(clip);
    const t = this.scrollX + x / this.pps - clip.start;
    return segs.find((s) => t < s.t1) || segs[segs.length - 1];
  }

  srcAtX(clip, x, seg = null) {
    if (!loopLenOf(clip)) return clip.offset + (this.scrollX + x / this.pps - clip.start);
    const s = seg || this.segAtX(clip, x);
    return s.src0 + (this.scrollX + x / this.pps - clip.start - s.t0);
  }

  xAtSrc(clip, t, seg = null) {
    if (!loopLenOf(clip)) return (clip.start + (t - clip.offset) - this.scrollX) * this.pps;
    const s = seg || this.envSegs(clip)[0];
    return (clip.start + s.t0 + (t - s.src0) - this.scrollX) * this.pps;
  }

  envText(kind, v) {
    if (kind !== 'pan') return gainLabel(v);
    const [side, n] = panLabelParts(v);
    return side === 'C' ? _t('Centru') : side === 'L' ? _t('Stânga {0}%', n) : _t('Dreapta {0}%', n);
  }

  /**
   * Linia verde (volum, sus = 100%) și linia albastră (panoramare, mijloc = centru) ale unui clip, cu pătrățelele
   * punctelor și câte unul la fiecare capăt al clipului, ca în Cool Edit.
   */
  drawClipEnvelopes(ctx, clip, r, viewW) {
    const view = this.envView;
    const kinds = [];
    if (view.pan) kinds.push('pan');
    if (view.vol) kinds.push('vol');
    if (!kinds.length) return;
    const g = this.clipEnvGeom(r);
    const muted = this.isTrackSilent(this.project.tracks.find((t) => t.clips.includes(clip)) || {});
    ctx.save();
    ctx.globalAlpha = muted ? 0.5 : 1;
    ctx.beginPath();
    ctx.rect(r.x - 6, r.y, r.w + 12, r.h);
    ctx.clip();
    // la un clip în buclă (1.19), linia se desenează pe fiecare repetare (e aceeași bucată de sunet)
    for (const seg of this.envSegs(clip)) {
      const sx0 = (clip.start + seg.t0 - this.scrollX) * this.pps;
      const sx1 = (clip.start + seg.t1 - this.scrollX) * this.pps;
      if (sx1 < -8 || sx0 > viewW + 8) continue;
      this.drawEnvSeg(ctx, clip, seg, kinds, g, viewW);
    }
    ctx.restore();
    if (this.envLabel && this.envLabel.clipId === clip.id) {
      const { x, y, text } = this.envLabel;
      ctx.save();
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      const tw = ctx.measureText(text).width + 12;
      const bx = clamp(x + 10, 2, viewW - tw - 2);
      const by = clamp(y - 26, r.y + 2, r.y + r.h - 20);
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(bx, by, tw, 18);
      ctx.fillStyle = this.envLabel.removed ? '#ff8a80' : this.envLabel.kind === 'pan' ? css('--env-pan') || '#5ab4ff' : css('--env-vol') || '#5dff7a';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + 6, by + 9.5);
      ctx.restore();
    }
  }

  /** O bucată de sunet a clipului: linia și pătrățelele ei (capetele clipului doar la prima / ultima bucată). */
  drawEnvSeg(ctx, clip, seg, kinds, g, viewW) {
    const view = this.envView;
    const a = seg.a;
    const b = seg.b;
    const X = (t) => this.xAtSrc(clip, t, seg);
    // doar partea vizibilă a bucății
    const va = Math.max(a, this.srcAtX(clip, -8, seg));
    const vb = Math.min(b, this.srcAtX(clip, viewW + 8, seg));
    if (vb <= va) return;
    for (const kind of kinds) {
      const def = defaultOf(kind);
      const eff = effectiveEnv(clip, kind);
      const col = kind === 'pan' ? css('--env-pan') || '#5ab4ff' : css('--env-vol') || '#5dff7a';
      const Y = (v) => this.envValToY(kind, v, g);
      const path = [[X(va), Y(valueAt(eff, va, def))]];
      for (const p of eff) if (p.t > va && p.t < vb) path.push([X(p.t), Y(p.v)]);
      path.push([X(vb), Y(valueAt(eff, vb, def))]);
      for (const [w, c] of [
        [3.4, 'rgba(0,0,0,0.55)'],
        [1.6, col],
      ]) {
        ctx.lineWidth = w;
        ctx.strokeStyle = c;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        path.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      }
      if (!view.edit) continue;
      // pătrățelele: punctele puse de om și cele două capete ale clipului
      const raw = envOf(clip, kind);
      const d = this.drag && this.drag.mode === 'cenv' && this.drag.clipId === clip.id && this.drag.kind === kind ? this.drag : null;
      const box = (x, y, active, edge) => {
        if (x < -8 || x > viewW + 8) return;
        ctx.fillStyle = active ? '#ffffff' : col;
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
        ctx.strokeStyle = 'rgba(0,0,0,0.85)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 4, y - 4, 8, 8);
        if (edge) {
          ctx.fillStyle = 'rgba(0,0,0,0.6)';
          ctx.fillRect(x - 1, y - 1, 2, 2);
        }
      };
      raw.forEach((p, i) => {
        if (p.t < a - 1e-9 || p.t > b + 1e-9) return;
        box(X(p.t), Y(p.v), d && !d.removed && d.index === i, false);
      });
      const ends = [seg.first ? a : null, seg.last ? b : null].filter((t) => t != null);
      for (const t of ends) if (!raw.some((p) => Math.abs(p.t - t) < 1e-6)) box(X(t), Y(valueAt(eff, t, def)), false, true);
    }
  }

  /** Ce e sub mouse pe liniile clipurilor (doar cu „Editează liniile” pornit): punct, capăt, linie sau nimic. */
  clipEnvHit(x, y) {
    const view = this.envView;
    if (!view.edit || (!view.vol && !view.pan)) return null;
    const ti = this.trackIndexAt(y);
    const track = this.project.tracks[ti];
    if (!track) return null;
    const laneY = this.lay.tops[ti];
    const kinds = [];
    if (view.vol) kinds.push('vol');
    if (view.pan) kinds.push('pan');
    for (let i = track.clips.length - 1; i >= 0; i--) {
      const clip = track.clips[i];
      const r = this.clipRect(clip, laneY);
      if (x < r.x - 7 || x > r.x + r.w + 7 || y < r.y + TITLE_H - 2 || y > r.y + r.h + 3) continue;
      const g = this.clipEnvGeom(r);
      const segs = this.envSegs(clip);
      const sAt = this.segAtX(clip, x);
      for (const kind of kinds) {
        const def = defaultOf(kind);
        const eff = effectiveEnv(clip, kind);
        const raw = envOf(clip, kind);
        for (const seg of segs)
          for (let k = 0; k < raw.length; k++) {
            if (raw[k].t < seg.a - 1e-9 || raw[k].t > seg.b + 1e-9) continue;
            if (Math.abs(x - this.xAtSrc(clip, raw[k].t, seg)) <= 6 && Math.abs(y - this.envValToY(kind, raw[k].v, g)) <= 6) return { kind: 'point', env: kind, clip, track, ti, index: k, rect: r, seg };
          }
        for (const [edge, t, ex] of [
          ['a', segs[0].a, r.x],
          ['b', segs[segs.length - 1].b, r.x + r.w],
        ]) {
          if (Math.abs(x - ex) <= 7 && Math.abs(y - this.envValToY(kind, valueAt(eff, t, def), g)) <= 6) return { kind: 'edge', env: kind, clip, track, ti, edge, rect: r, seg: edge === 'a' ? segs[0] : segs[segs.length - 1] };
        }
        if (x >= r.x && x <= r.x + r.w) {
          const t = clamp(this.srcAtX(clip, x, sAt), sAt.a, sAt.b);
          if (Math.abs(y - this.envValToY(kind, valueAt(eff, t, def), g)) <= 4) return { kind: 'line', env: kind, clip, track, ti, rect: r, seg: sAt };
        }
      }
    }
    return null;
  }

  setClipEnv(clip, kind, list) {
    const key = kind === 'pan' ? 'panEnv' : 'volEnv';
    if (list && list.length) clip[key] = list;
    else delete clip[key];
  }

  /** Începe tragerea unui punct (unul nou, pus cu click pe linie, sau un capăt al clipului). */
  startClipEnvDrag(e, eh, x, y) {
    const { clip, env: kind } = eh;
    this.selectTrack(eh.track.id);
    this.selectedClip = clip.id;
    const before = snapshotTracks(this.project);
    const def = defaultOf(kind);
    const seg = eh.seg || this.envSegs(clip)[0];
    const a = seg.a;
    const b = seg.b;
    let list = envOf(clip, kind).map((p) => ({ ...p }));
    let t = null;
    if (eh.kind === 'edge') t = eh.edge === 'a' ? a : b;
    else if (eh.kind === 'line') t = clamp(this.srcAtX(clip, x, seg), a, b);
    if (t != null && !list.some((p) => Math.abs(p.t - t) < 1e-6)) list.push({ t, v: valueAt(effectiveEnv(clip, kind), t, def) });
    list.sort((p, q) => p.t - q.t);
    const index = eh.kind === 'point' ? eh.index : list.findIndex((p) => Math.abs(p.t - t) < 1e-6);
    this.setClipEnv(clip, kind, list);
    this.drag = { mode: 'cenv', clipId: clip.id, kind, index, edge: eh.kind === 'edge' ? eh.edge : null, before, changed: eh.kind !== 'point', x0: x, y0: y, removed: false, saved: null, seg };
    const p = list[index];
    this.envLabel = { clipId: clip.id, kind, x: this.xAtSrc(clip, p.t, seg), y: this.envValToY(kind, p.v, this.clipEnvGeom(eh.rect)), text: this.envText(kind, p.v) };
    this.canvas.setPointerCapture(e.pointerId);
    this.draw();
  }

  moveClipEnvDrag(d, x, y) {
    const found = findClip(this.project, d.clipId);
    if (!found) return;
    const { clip, track } = found;
    const ti = this.project.tracks.indexOf(track);
    const r = this.clipRect(clip, this.lay.tops[ti]);
    const g = this.clipEnvGeom(r);
    if (Math.abs(x - d.x0) > 1 || Math.abs(y - d.y0) > 1) d.changed = true;
    const list = envOf(clip, d.kind).slice();
    // tras afară din clip = punctul dispare (ca în Cool Edit); adus înapoi = revine. Capetele nu se pot scoate.
    const off = !d.edge && (y < r.y - 14 || y > r.y + r.h + 14 || x < r.x - 14 || x > r.x + r.w + 14);
    if (off && !d.removed) {
      d.saved = list.splice(d.index, 1)[0];
      d.removed = true;
    } else if (!off && d.removed) {
      list.splice(d.index, 0, d.saved);
      d.removed = false;
    }
    const seg = d.seg || this.envSegs(clip)[0];
    const a = seg.a;
    const b = seg.b;
    if (!d.removed) {
      let t = list[d.index].t;
      if (!d.edge) {
        t = clamp(this.srcAtX(clip, x, seg), a, b);
        const prev = list[d.index - 1];
        const next = list[d.index + 1];
        if (prev) t = Math.max(t, prev.t + 0.001);
        if (next) t = Math.min(t, next.t - 0.001);
      }
      const v = this.envYToVal(d.kind, y, g);
      list[d.index] = { t, v };
      this.envLabel = { clipId: clip.id, kind: d.kind, x: this.xAtSrc(clip, t, seg), y: this.envValToY(d.kind, v, g), text: this.envText(d.kind, v) };
    } else {
      this.envLabel = { clipId: clip.id, kind: d.kind, removed: true, x, y: clamp(y, r.y + 10, r.y + r.h - 10), text: _t('Lasă-l aici ca să-l ștergi') };
    }
    this.setClipEnv(clip, d.kind, list);
    this.draw();
  }

  deleteClipEnvPoint(clip, kind, index) {
    const before = snapshotTracks(this.project);
    const list = envOf(clip, kind).slice();
    list.splice(index, 1);
    this.setClipEnv(clip, kind, list);
    this.commit(before);
    this.restartIfPlaying();
    this.draw();
  }

  clearClipEnv(clipId, kind) {
    this.mutateClip(clipId, (c) => this.setClipEnv(c, kind, null));
  }

  toggleSpline(clipId) {
    this.mutateClip(clipId, (c) => {
      if (c.envSpline) delete c.envSpline;
      else c.envSpline = true;
    });
  }

  get viewW() {
    return Math.max(50, this.lanes.clientWidth);
  }

  setMasterDb(db) {
    this.player.masterDb = db;
    this.masterRange.value = dbToPct(db);
    this.masterLabel.textContent = `${dbToPct(db)}%`;
    this.player.refreshMix();
  }

  renderHeaders() {
    if (this.app.organizer) this.app.organizer.sync();
    this.headers.textContent = '';
    const p = this.project;
    this.relayout();
    for (const track of p.tracks) this.headers.appendChild(this.trackHeader(track));
    const contentH = Math.max(this.lay.total, 1);
    this.lanes.style.height = `${contentH}px`;
    this.empty.style.display = p.tracks.length ? 'none' : 'flex';
    this.tracksScroll.style.visibility = p.tracks.length ? 'visible' : 'hidden';
  }

  trackHeader(track) {
    const fmtDb = (v) => `${dbToPct(v)}%`; // volumul pistei, în procente
    const fmtPan = (v) => (Math.abs(v) < 0.005 ? 'C' : v < 0 ? `S ${Math.round(-v * 100)}` : `D ${Math.round(v * 100)}`);
    const volVal = h('span', { class: 'mini-val' }, fmtDb(track.volumeDb));
    const panVal = h('span', { class: 'mini-val' }, fmtPan(track.pan));
    const vol = h('input', { type: 'range', class: 'range', min: 0, max: 200, step: 1, value: dbToPct(track.volumeDb), title: _t('Volumul pistei, în procente: 100% = neschimbat, 200% = dublu (dublu-click = 100%)'), 'aria-label': _t("Volum {0}", track.name), 'data-role': 'track-vol' });
    const pan = h('input', { type: 'range', class: 'range', min: -100, max: 100, step: 1, value: Math.round(track.pan * 100), title: _t('Stânga – Dreapta (dublu-click = centru)'), 'aria-label': `Panoramare ${track.name}`, 'data-role': 'trk-pan' });
    let before = null;
    const startEdit = () => {
      if (!before) before = snapshotTracks(this.project);
    };
    const endEdit = () => {
      if (before) this.commit(before);
      before = null;
      this.refreshFxBuses(track);
    };
    vol.addEventListener('pointerdown', startEdit);
    vol.addEventListener('input', () => {
      startEdit();
      track.volumeDb = pctToDb(parseFloat(vol.value));
      volVal.textContent = fmtDb(track.volumeDb);
      this.player.refreshMix();
    });
    vol.addEventListener('change', endEdit);
    vol.addEventListener('dblclick', () => {
      const b = snapshotTracks(this.project);
      track.volumeDb = 0;
      vol.value = 100;
      volVal.textContent = fmtDb(0);
      this.player.refreshMix();
      this.commit(b);
    });
    pan.addEventListener('pointerdown', startEdit);
    pan.addEventListener('input', () => {
      startEdit();
      track.pan = parseInt(pan.value, 10) / 100;
      panVal.textContent = fmtPan(track.pan);
      this.player.refreshMix();
    });
    pan.addEventListener('change', endEdit);
    pan.addEventListener('dblclick', () => {
      const b = snapshotTracks(this.project);
      track.pan = 0;
      pan.value = 0;
      panVal.textContent = fmtPan(0);
      this.player.refreshMix();
      this.commit(b);
    });

    const name = h('input', { class: 'th-name', value: track.name, 'aria-label': _t('Numele pistei'), spellcheck: 'false' });
    name.addEventListener('change', () => {
      const b = snapshotTracks(this.project);
      track.name = name.value.trim() || track.name;
      name.value = track.name;
      this.commit(b);
    });
    name.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === 'Escape') name.blur();
      e.stopPropagation();
    });

    const toggle = (key, label, title) => {
      const b = h('button', { class: `tog tog-${key} ${track[key] ? 'on' : ''}`, title, 'aria-pressed': String(!!track[key]), 'data-role': `trk-${key}` }, label);
      b.addEventListener('click', () => {
        const snap = snapshotTracks(this.project);
        track[key] = !track[key];
        b.classList.toggle('on', track[key]);
        b.setAttribute('aria-pressed', String(track[key]));
        if (key === 'arm' && track.arm) {
          // un singur microfon: o singură pistă pregătită pentru înregistrare
          for (const t of this.project.tracks) if (t !== track) t.arm = false;
          this.renderHeaders();
        }
        this.player.refreshMix();
        this.commit(snap, false);
        this.draw();
        if (key === 'mute' || key === 'solo') this.refreshFxBuses(isBus(track) ? null : track, key === 'solo');
      });
      return b;
    };

    const dot = h('button', { class: 'th-dot', title: _t('Schimbă culoarea'), style: { background: track.color }, 'aria-label': _t('Culoarea pistei'), 'data-role': 'trk-dot' });
    dot.addEventListener('click', () => {
      const b = snapshotTracks(this.project);
      const i = TRACK_COLORS.indexOf(track.color);
      track.color = TRACK_COLORS[(i + 1) % TRACK_COLORS.length];
      dot.style.background = track.color;
      this.commit(b);
      this.draw();
    });
    const duckOn = !!(track.duck && track.duck.on);
    const duckKey = duckOn ? duckKeyTrack(this.project, track) : null;
    const duckBtn = h(
      'button',
      {
        class: `tog tog-duck ${duckOn ? 'on' : ''} ${duckOn && !duckKey ? 'warn' : ''}`,
        title: duckOn
          ? duckKey
            ? _t("Ducking automat: pista coboară cât timp se aude „{0}”. Click = setări", duckKey.name)
            : _t('Ducking automat: pista care comanda coborârea a fost ștearsă. Click = alege alta')
          : _t('Ducking automat: pista coboară singură cât timp se aude vocea de pe altă pistă. Click = setări'),
        'aria-pressed': String(duckOn),
        'data-role': 'duck',
      },
      'D',
    );
    duckBtn.addEventListener('click', () => this.duckDialog(track));
    const eqOn = hasEq(track);
    const eqBtn = h('button', { class: `tog tog-eq ${eqOn ? 'on' : ''}`, title: eqOn ? _t('Egalizatorul pistei e pornit. Click = setări') : _t('Egalizator cu 3 benzi pe pistă (joase, medii, înalte). Click = setări'), 'aria-pressed': String(eqOn), 'data-role': 'eq' }, 'EQ');
    eqBtn.addEventListener('click', () => this.eqDialog(track));
    // efectele pe pistă (1.20, varianta A aleasă de proprietar): butonul FX deschide panoul din dreapta
    const fxOn = hasTrackFx(track);
    const fxBtn = h('button', { class: `tog tog-fx ${fxOn ? 'on' : ''} ${this.fxPanelTrack === track.id ? 'open' : ''}`, title: fxOn ? _t('Efectele pistei sunt pornite. Click = panoul cu efecte') : isBus(track) ? _t('Efectele bus-ului (se aud pe toate pistele trimise aici). Click = panoul cu efecte') : _t('Efecte în timp real pe pistă (compresor, egalizator, reverb…), ieșirea și trimiterile spre bus-uri. Click = panoul pistei'), 'aria-pressed': String(fxOn), 'data-role': 'fx' }, 'FX');
    fxBtn.addEventListener('click', () => this.toggleFxPanel(track.id));
    const del = h('button', { class: 'th-del', title: _t('Șterge pista'), 'aria-label': _t('Șterge pista'), 'data-role': 'trk-del' }, icon('x', 14));
    del.addEventListener('click', () => this.deleteTrack(track));

    const bus = isBus(track);
    // pista MIDI (1.32, ca în Cool Edit Pro): eticheta „MIDI”, „Canale…”, prin ce se aude și ce instrumente are
    const midiSrc = bus ? null : trackMidiSources(this.project, track)[0] || null;
    let midiRow = null;
    let midiBtn = null;
    if (midiSrc) {
      midiBtn = h('button', { class: 'tog tog-midi', title: _t('Canalele fișierului MIDI: instrumentele, pornit / oprit, volumul, transpunerea'), 'data-role': 'midi-channels' }, _t('Canale…'));
      midiBtn.addEventListener('click', () => channelsDialog(this, track));
      const outs = midiOutputs(this.app);
      const sel = h(
        'select',
        { class: 'input mini th-midiout', 'data-role': 'midi-out', title: _t('Prin ce se aude pista: sintetizatorul din program (intră în export) sau un aparat MIDI (doar la redare)') },
        h('option', { value: '' }, _t('Sintetizatorul din program')),
        ...outs.map((o) => h('option', { value: o.name, selected: track.midiOut === o.name || null }, o.name)),
        track.midiOut && !outs.some((o) => o.name === track.midiOut) ? h('option', { value: track.midiOut, selected: true }, _t('{0} (neconectat)', track.midiOut)) : null,
      );
      sel.addEventListener('change', () => {
        const b = snapshotTracks(this.project);
        if (sel.value) track.midiOut = sel.value;
        else delete track.midiOut;
        this.commit(b);
        this.afterMidiChange();
      });
      sel.addEventListener('keydown', (e) => e.stopPropagation());
      midiRow = h('div', { class: 'th-midi' }, sel, h('div', { class: 'th-midisum', 'data-role': 'midi-summary', title: midiSummary(midiSrc) }, midiSummary(midiSrc)));
    }
    // ieșirea pistei (1.21): o etichetă mică „→ Bus 1” când nu iese în Master
    const ob = bus ? null : trackOutBus(this.project, track);
    const nSend = bus ? 0 : trackSends(this.project, track).length;
    const route = ob || nSend ? h('button', { class: 'th-route', title: _t('Unde ajunge sunetul pistei (click = panoul pistei)'), 'data-role': 'route' }, ob ? `→ ${ob.name}` : '', nSend ? ` ↗${nSend}` : '') : null;
    if (route) route.addEventListener('click', () => this.toggleFxPanel(track.id));
    const el = h(
      'div',
      { class: `track-head ${bus ? 'is-bus' : ''} ${this.selectedTrack === track.id ? 'selected' : ''}`, style: { height: `${this.laneH(track)}px` }, 'data-track': track.id },
      // rândul 1: culoarea, numele (întreg) și ștergerea; rândul 2: butoanele M S R D EQ FX (la bus: M EQ FX)
      h('div', { class: 'th-top' }, dot, bus ? h('span', { class: 'th-bus', title: _t('Bus: aici se adună pistele trimise, cu efectele lor; iese în Master') }, 'BUS') : null, midiSrc ? h('span', { class: 'th-bus th-miditag', title: _t('Pistă MIDI: notele se cântă prin sintetizatorul din program sau printr-un aparat MIDI') }, 'MIDI') : null, name, del),
      bus
        ? h('div', { class: 'th-toggles' }, toggle('mute', 'M', _t('Mut (bus-ul nu se aude, nici pistele trimise aici)')), eqBtn, fxBtn)
        : h(
            'div',
            { class: 'th-toggles' },
            toggle('mute', 'M', _t('Mut (nu se aude)')),
            toggle('solo', 'S', _t('Solo (se aude doar pista asta)')),
            midiSrc ? null : toggle('arm', 'R', _t('Pregătită pentru înregistrare: aici intră sunetul de la microfon când apeși Record')),
            duckBtn,
            eqBtn,
            fxBtn,
            midiBtn,
            route,
          ),
      midiRow,
      h('label', { class: 'th-row' }, h('span', { class: 'th-lbl' }, 'Vol'), vol, volVal),
      h('label', { class: 'th-row' }, h('span', { class: 'th-lbl' }, 'Pan'), pan, panVal),
    );
    // 1.16: marginea de jos a capului pistei se trage ca în Cool Edit (cu Shift: toate pistele deodată)
    const grip = h('div', { class: 'th-resize', title: _t('Trage ca să faci pista mai înaltă sau mai joasă (cu Shift: toate pistele; dublu-click = înălțimea obișnuită)'), 'data-role': 'track-resize' });
    grip.addEventListener('pointerdown', (e) => this.startTrackResize(e, track, grip));
    grip.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const b = snapshotTracks(this.project);
      for (const t of e.shiftKey ? this.project.tracks : [track]) delete t.height;
      this.renderHeaders();
      this.draw();
      this.commit(b);
    });
    el.appendChild(grip);
    el.addEventListener('mousedown', () => {
      this.selectedTrack = track.id;
      for (const x of this.headers.children) x.classList.toggle('selected', x.dataset.track === track.id);
    });
    return el;
  }

  /** Trage înălțimea pistei (sau, cu Shift, a tuturor); se vede pe loc, iar Ctrl+Z o aduce înapoi. */
  startTrackResize(e, track, grip) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const before = snapshotTracks(this.project);
    const all = e.shiftKey;
    const y0 = e.clientY;
    const h0 = this.laneH(track);
    const list = all ? this.project.tracks : [track];
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing-track');
    const move = (ev) => {
      const nh = clamp(Math.round(h0 + ev.clientY - y0), LANE_MIN, LANE_MAX);
      if (list.every((t) => this.laneH(t) === nh)) return;
      for (const t of list) t.height = nh;
      this.relayout();
      for (const head of this.headers.children) {
        const t = this.project.tracks.find((x) => x.id === head.dataset.track);
        if (t) head.style.height = `${this.laneH(t)}px`;
      }
      this.lanes.style.height = `${Math.max(this.lay.total, 1)}px`;
      this.draw();
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-track');
      this.commit(before);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  }

  // ---------------------------------------------------------------- desenare
  invalidate() {
    if (this.pendingDraw) return;
    this.pendingDraw = true;
    requestAnimationFrame(() => {
      this.pendingDraw = false;
      this.draw();
    });
  }

  /** Derularea lină la margini pentru o tragere: step() refă tragerea cu ultima poziție a mouse-ului. */
  edgeScroller(step) {
    return new EdgeScroller({
      width: () => this.viewW,
      scroll: (px) => {
        const before = this.scrollX;
        this.scrollX = Math.max(0, this.scrollX + px / this.pps);
        this.updateHScroll();
        return this.scrollX !== before;
      },
      step,
    });
  }

  contentSeconds() {
    return Math.max(projectDuration(this.project) + 30, this.viewW / this.pps);
  }

  updateHScroll() {
    // niciodată mai departe decât tot proiectul (și după o mărire a ferestrei sau o ștergere)
    if (this.viewW > 50 && this.pps < this.minPps()) this.pps = this.minPps();
    const total = this.contentSeconds() * this.pps;
    this.hscrollInner.style.width = `${Math.ceil(total)}px`;
    const maxX = Math.max(0, this.contentSeconds() - this.viewW / this.pps);
    this.scrollX = clamp(this.scrollX, 0, maxX);
    this.ignoreHScroll = true;
    this.hscroll.scrollLeft = this.scrollX * this.pps;
    this.progScrollLeft = this.hscroll.scrollLeft;
    this.ignoreHScroll = false;
  }

  /**
   * Ai derulat sau ai dat zoom cu mouse-ul în timpul redării (cerut pe 11 nov 2026): vederea nu mai sare înapoi la
   * cursorul de redare; îl urmărește din nou când cursorul ajunge iar pe ecran, la Play sau când muți cursorul.
   */
  userScrolled() {
    if (this.player.playing) this.followOff = true;
  }

  get playhead() {
    return this.player.playing ? this.player.position : this.cursor;
  }

  draw() {
    if (!this.root.isConnected) return;
    this.updateHScroll();
    const w = this.viewW;
    const colors = {
      bg: css('--panel-2'),
      tick: css('--line-strong'),
      text: css('--text-muted'),
      line: css('--line'),
    };
    const rctx = fitCanvas(this.rulerCanvas, w, RULER_H);
    // în bare și bătăi (1.22) când ceasul e în formatul acela
    const tempo = getSettings().timeFormat === 'bars' ? tempoOf(this.project) : null;
    drawRuler(rctx, w, RULER_H, this.scrollX, this.pps, colors, tempo);
    const selX = this.sel ? [(this.sel[0] - this.scrollX) * this.pps, (this.sel[1] - this.scrollX) * this.pps] : null;
    if (selX) {
      rctx.fillStyle = css('--sel-strong');
      rctx.fillRect(selX[0], 0, selX[1] - selX[0], RULER_H);
    }
    this.markerLayer.drawRuler(rctx, w, RULER_H);
    const phx = (this.playhead - this.scrollX) * this.pps;
    if (phx >= -9 && phx <= w + 9) drawPlayheadHead(rctx, phx, RULER_H, css('--playhead'));
    this.video.update(); // rândul filmului și imaginea din fila Video (1.30)

    const tracks = this.project.tracks;
    this.relayout();
    const L = this.lay;
    // pânza umple și spațiul liber de sub piste (click acolo = mută cursorul, fișiere lăsate acolo = pistă nouă)
    const hgt = Math.max(1, L.total, this.tracksScroll.clientHeight);
    const ctx = fitCanvas(this.canvas, w, hgt);
    ctx.clearRect(0, 0, w, hgt);
    // cu fundalul simplu în culoarea aleasă (1.15), și spațiul liber de sub piste are culoarea aceea
    const empty = css('--mt-empty');
    if (empty && empty !== 'transparent') {
      ctx.fillStyle = empty;
      ctx.fillRect(0, 0, w, hgt);
    }
    // pistele (fundal alternant)
    tracks.forEach((t, i) => {
      ctx.fillStyle = i % 2 ? css('--lane-b') : css('--lane-a');
      ctx.fillRect(0, L.tops[i], w, L.hs[i]);
      ctx.fillStyle = css('--line');
      ctx.fillRect(0, L.tops[i] + L.hs[i] - 1, w, 1);
    });
    drawGrid(ctx, w, hgt, this.scrollX, this.pps, css('--grid'), tempo);

    // doar pistele vizibile vertical
    const top = this.tracksScroll.scrollTop;
    const bottom = top + this.tracksScroll.clientHeight;
    tracks.forEach((track, i) => {
      const y = L.tops[i];
      if (y > bottom || y + L.hs[i] < top) return;
      if (isBus(track)) return this.drawBusLane(ctx, track, y, L.hs[i], w);
      for (const clip of track.clips) this.drawClip(ctx, track, clip, y, w);
      this.drawCrossfades(ctx, track, y);
      this.drawDuck(ctx, track, y, w);
      // liniile clipurilor (1.16) deasupra tuturor clipurilor pistei, ca un punct de la margine să nu fie acoperit
      for (const clip of track.clips) {
        const r = this.clipRect(clip, y);
        if (r.x <= w + 8 && r.x + r.w >= -8) this.drawClipEnvelopes(ctx, clip, r, w);
      }
      if (this.rec && this.rec.trackId === track.id) this.drawLiveTake(ctx, y, w);
    });

    this.markerLayer.drawLines(ctx, w, hgt);

    // un fișier tras din bara din stânga: unde va ajunge clipul
    if (this.dropGhost) {
      const g = this.dropGhost;
      const gx = (g.time - this.scrollX) * this.pps;
      const gy = g.trackIndex == null ? L.total : L.tops[g.trackIndex];
      const gh = g.trackIndex == null ? LANE_H : L.hs[g.trackIndex];
      ctx.save();
      ctx.fillStyle = css('--accent-soft-2');
      ctx.strokeStyle = css('--accent');
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 2;
      ctx.fillRect(gx, gy + 4, Math.max(8, g.dur * this.pps), gh - 8);
      ctx.strokeRect(gx + 1, gy + 5, Math.max(8, g.dur * this.pps) - 2, gh - 10);
      ctx.restore();
    }

    // selecția de timp: pe pistele peste care ai tras (1.17, ca în Cool Edit Pro) sau peste toate
    if (selX && selX[1] > 0 && selX[0] < w) {
      const bands = this.selTracks ? tracks.map((t, i) => (this.selTracks.includes(t.id) ? [L.tops[i], L.hs[i]] : null)).filter(Boolean) : [[0, hgt]];
      for (const [by, bh] of bands) {
        ctx.fillStyle = css(this.selTracks ? '--sel' : '--sel-mt');
        ctx.fillRect(selX[0], by, selX[1] - selX[0], bh);
        ctx.fillStyle = css('--sel-edge');
        ctx.fillRect(Math.round(selX[0]), by, 1, bh);
        ctx.fillRect(Math.round(selX[1]), by, 1, bh);
      }
    }

    // cursorul de redare
    if (phx >= -8 && phx <= w + 8) drawPlayhead(ctx, phx, 0, hgt, css('--playhead'));
    this.overview.draw();
    this.updateTransport();
  }

  updateTransport() {
    this.transport.update({
      sr: this.project.sampleRate,
      time: this.playhead,
      sel: this.sel,
      view: [this.scrollX, this.scrollX + this.viewW / this.pps],
      total: this.rec ? Math.max(projectDuration(this.project), this.rec.start + (recorder.frames || 0) / this.project.sampleRate) : projectDuration(this.project),
      playing: this.player.playing,
      loop: this.loop,
      recording: !!this.rec,
      monitoring: !!this.app.monitoring,
      paused: this.rec ? !!this.rec.paused : !!this.pausedPlay,
    });
    this.syncTempo();
  }

  /** Banda unui bus (1.21): fără clipuri; scrie ce intră în el. */
  drawBusLane(ctx, track, y, hh, w) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, y, w, hh - 1);
    ctx.clip();
    ctx.strokeStyle = css('--line');
    ctx.lineWidth = 1;
    for (let x = -hh; x < w; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, y + hh);
      ctx.lineTo(x + hh, y);
      ctx.stroke();
    }
    const ins = busInputs(this.project, track);
    const txt = ins.length
      ? _t("BUS · intră aici: {0}", ins.map((x) => (x.how === 'out' ? x.track.name : `${x.track.name} (${x.send.level}%${x.send.pre ? ' pre' : ''})`)).join(', '))
      : _t('BUS · nicio pistă trimisă aici încă (pe o pistă: FX → „Ieșirea pistei” sau „+ Trimite la un bus”)');
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    const tw = Math.min(w - 24, ctx.measureText(txt).width + 16);
    ctx.fillStyle = css('--panel-2');
    ctx.fillRect(10, y + hh / 2 - 12, tw, 24);
    ctx.fillStyle = css('--text-muted');
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 18, y + hh / 2, tw - 16);
    ctx.restore();
  }

  /**
   * Bucata care se înregistrează acum, desenată pe pista pregătită ca un clip obișnuit (1.15: fără fundal roșu,
   * „ca în Cool Edit”): unda în culoarea pistei, doar bara de titlu și capătul sunt roșii.
   */
  drawLiveTake(ctx, laneY, w) {
    const sr = this.project.sampleRate;
    const frames = recorder.frames || 0;
    const track = this.project.tracks.find((t) => t.id === this.rec.trackId);
    const color = track && this.trackWave ? track.color : css('--wave');
    const x0 = (this.rec.start - this.scrollX) * this.pps;
    const x1 = x0 + (frames / sr) * this.pps;
    const y = laneY + 5;
    const hh = this.hAt(laneY) - 10;
    ctx.save();
    ctx.fillStyle = css('--clip-bg');
    ctx.fillRect(x0, y, Math.max(2, x1 - x0), hh);
    ctx.fillStyle = hexA(color, 0.1);
    ctx.fillRect(x0, y, Math.max(2, x1 - x0), hh);
    ctx.fillStyle = 'rgba(255, 74, 61, 0.7)';
    ctx.fillRect(x0, y, Math.max(2, x1 - x0), TITLE_H);
    ctx.fillStyle = '#fff';
    ctx.font = '700 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(_t("● Înregistrez  {0}", formatTime(frames / sr)), Math.max(x0 + 8, 6), y + TITLE_H / 2 + 0.5);
    drawLivePeaks(ctx, recorder.peaks, { x0, fpp: sr / this.pps, w, y: y + TITLE_H, h: hh - TITLE_H, color, vzoom: this.vzoom });
    ctx.fillStyle = '#ff4a3d';
    if (x1 >= 0 && x1 <= w) ctx.fillRect(Math.round(x1), y, 2, hh);
    ctx.restore();
  }

  // ---------------------------------------------------------------- înregistrare
  /** `ask: false` (înregistrarea programată): fără fereastra cu formatul — se folosește cel salvat. */
  async toggleRecord({ ask = true } = {}) {
    if (this.rec) return this.stopRecording();
    if (this.recAsking) return;
    if (!micSupported()) return toast(_t('Înregistrarea nu e disponibilă aici.'), 'error');
    if (this.player.playing) this.stop(false);
    const before = snapshotTracks(this.project);
    let track = this.project.tracks.find((t) => t.arm && !isBus(t));
    if (!track) {
      const n = this.project.tracks.filter((t) => /^Înregistrare/.test(t.name)).length + 1;
      track = createTrack(this.project, _t("Înregistrare {0}", n));
      track.arm = true;
      for (const t of this.project.tracks) t.arm = false;
      this.project.tracks.push(track);
      this.renderHeaders();
    }
    const s = getSettings();
    const sr = this.project.sampleRate;
    // punch-in (1.19, ca în Cool Edit Pro): cu o selecție de timp pe pista pregătită, se înregistrează doar acolo —
    // pornește cu câteva secunde înainte (să te auzi intrând), se oprește singur la capăt, iar bucata nouă o înlocuiește pe cea veche
    const punch = this.sel && this.sel[1] - this.sel[0] >= 0.1 && (!this.selTracks || this.selTracks.includes(track.id)) ? [this.sel[0], this.sel[1]] : null;
    // formatul (1.29.1, la fiecare înregistrare, dacă nu ai zis „Nu mai întreba”): rata e a proiectului; alegi canalele
    // și rezoluția fișierului de pe disc
    let fmt = recFormat(sr);
    fmt = { rate: sr, channels: fmt.channels, bits: fmt.bits };
    if (ask && s.recFormatAsk !== false) {
      this.recAsking = true;
      const context = punch ? _t('Pista „{0}” · punch-in între {1} și {2}', track.name, formatTime(punch[0]), formatTime(punch[1])) : _t('Pista „{0}” · de la {1}', track.name, formatTime(this.cursor));
      let got = null;
      try {
        got = await newRecordingDialog(sr, { lockRate: sr, context });
      } finally {
        this.recAsking = false;
      }
      if (!got || this.rec) {
        restoreTracks(this.project, before);
        this.renderHeaders();
        this.draw();
        return;
      }
      const keep = getSettings().recFormat || {};
      setSettings({ recFormat: { rate: REC_RATES.includes(keep.rate) ? keep.rate : null, channels: got.channels, bits: got.bits }, recFormatAsk: got.ask });
      fmt = { rate: sr, channels: got.channels, bits: got.bits };
    }
    if (!(await this.ensureFx())) return restoreTracks(this.project, before);
    try {
      await recorder.open(inputDeviceId()); // 1.17: aparatul ales (sau cel conectat automat)
    } catch (e) {
      restoreTracks(this.project, before);
      this.renderHeaders();
      this.draw();
      return toast(_t("Nu pot deschide microfonul: {0}. Verifică dacă e conectat și dacă îl folosește alt program.", (e && e.message) || e), 'error', 8000);
    }
    const ctx = getAudioContext();
    // numărătoarea (1.22): cu metronomul pornit, încă una-două bare de clicuri înainte să înceapă înregistrarea
    const countIn = s.metronome && s.countIn ? countInSeconds(tempoOf(this.project), s.countIn) : 0;
    const t0 = ctx.currentTime + 0.15 + countIn;
    if (countIn) toast(_t("Numărătoare: {0} {1}, apoi înregistrez.", s.countIn, s.countIn === 1 ? _t('bară') : _t('bare')), 'info', Math.max(1500, countIn * 1000));
    const dir = this.project.filePath ? platform.joinPath(platform.dirname(this.project.filePath), _t('Inregistrari')) : await platform.recordingsDefaultDir();
    const stamp = fileStamp();
    const base = `${track.name}-${stamp}`.replace(/[^\p{L}\p{N} ._-]+/gu, '_');
    const pre = punch ? Math.min(Math.max(0, s.punchPreroll == null ? 2 : s.punchPreroll), punch[0]) : 0;
    const startAt = punch ? punch[0] - pre : this.cursor;
    this.rec = { trackId: track.id, start: startAt, punch, before, fmt, latency: recorder.latency(s.recordLatencyMs || 0) };
    if (punch) {
      this.cursor = startAt;
      toast(_t("Punch-in: înregistrez doar între {0} și {1} (pornesc cu {2} s înainte și mă opresc singur).", formatTime(punch[0]), formatTime(punch[1]), String(+pre.toFixed(1)).replace('.', dec())), 'info', 6000);
      const stopAfter = (punch[1] - startAt + 0.3) * 1000;
      const rec0 = this.rec;
      setTimeout(() => {
        if (this.rec === rec0) this.stopRecording();
      }, stopAfter + 150);
    }
    recorder.start({
      atFrame: Math.round(t0 * ctx.sampleRate),
      makeSink: (channels) => platform.recordingSink(dir, base, channels, ctx.sampleRate, 24),
      onData: () => this.invalidate(),
    });
    this.app.meter.setInput(recorder.analysers);
    // celelalte piste se aud în timpul înregistrării, pornite exact în același moment
    this.playStart = this.cursor;
    this.followOff = false;
    await this.player.play(this.cursor, null, t0, { countIn });
    this.startAnimation();
    this.updateTransport();
  }

  // ---------------------------------------------------------------- tempo și metronom (1.22)
  toggleMetronome() {
    const on = !getSettings().metronome;
    setSettings({ metronome: on });
    this.syncTempo();
    this.player.refreshMetronome();
  }

  syncTempo() {
    if (this.transport) this.transport.setTempo(tempoOf(this.project), getSettings().metronome);
  }

  /** Tempo-ul găsit de „Găsește bătăile” în Editor (1.24): doar BPM-ul se schimbă, cu Ctrl+Z în Multitrack. */
  setTempoBpm(bpm) {
    const before = snapshotTracks(this.project);
    this.project.tempo = { ...tempoOf(this.project), bpm: Math.round(bpm * 10) / 10 };
    this.commit(before);
    window.dispatchEvent(new CustomEvent('timeformat', { detail: getSettings().timeFormat || 'dec' })); // ceasurile, cu noul tempo
    this.syncTempo();
    this.draw();
    this.player.refreshMetronome();
  }

  async openTempoDialog() {
    const res = await tempoDialog({ project: this.project, cursor: this.cursor });
    if (!res) return;
    const before = snapshotTracks(this.project);
    this.project.tempo = res.tempo;
    this.commit(before);
    setSettings(res.settings);
    const fmt = getSettings().timeFormat || 'dec';
    if (res.barsView && fmt !== 'bars') {
      setSettings({ timeFormatPrev: fmt });
      setTimeFormat('bars');
    } else if (!res.barsView && fmt === 'bars') setTimeFormat(getSettings().timeFormatPrev && getSettings().timeFormatPrev !== 'bars' ? getSettings().timeFormatPrev : 'dec');
    else window.dispatchEvent(new CustomEvent('timeformat', { detail: fmt })); // ceasurile, cu noul tempo
    this.syncTempo();
    this.draw();
    this.player.refreshMetronome();
  }

  /**
   * Butonul Pauză (1.50). Cât se redă: oprește pe loc (ca Play), apăsat iar continuă. Cât se înregistrează: se opresc
   * și înregistrarea, și redarea celorlalte piste; la continuare pornesc amândouă în același cadru, de unde a rămas
   * înregistrarea, deci ce înregistrezi după pauză rămâne potrivit cu pistele. La punch-in nu se poate (se oprește singur).
   */
  async togglePause() {
    if (this.rec) return this.toggleRecPause();
    if (this.player.playing) {
      this.cursor = this.player.stop();
      cancelAnimationFrame(this.raf);
      this.pausedPlay = true;
      this.updatePlayButton();
      this.draw();
      return;
    }
    if (this.pausedPlay) return this.togglePlay();
  }

  async toggleRecPause() {
    const rec = this.rec;
    if (rec.punch) return toast(_t('Punch-in-ul nu se pune pe pauză: se oprește singur la capătul selecției.'), 'info', 4000);
    if (rec.pausing) return;
    rec.pausing = true;
    try {
      const sr = this.project.sampleRate;
      if (!rec.paused) {
        if (!(await recorder.pause())) return; // încă n-a început (de ex. în numărătoare)
        rec.paused = true;
        if (this.player.playing) this.player.stop();
        cancelAnimationFrame(this.raf);
        this.cursor = rec.start + (recorder.frames || 0) / sr;
      } else {
        const ctx = getAudioContext();
        const t1 = ctx.currentTime + 0.15;
        const pos = rec.start + (recorder.frames || 0) / sr;
        recorder.resume(Math.round(t1 * ctx.sampleRate));
        rec.paused = false;
        await this.player.play(pos, null, t1);
        this.startAnimation();
      }
    } finally {
      rec.pausing = false;
      this.updateTransport();
      this.draw();
    }
  }

  async stopRecording() {
    const rec = this.rec;
    if (!rec) return;
    this.pausedPlay = false;
    const res = await recorder.stop();
    this.rec = null;
    if (this.player.playing) this.player.stop();
    cancelAnimationFrame(this.raf);
    this.cursor = rec.start;
    if (!this.app.monitoring) {
      this.app.meter.setInput(null);
      recorder.close();
    }
    const track = this.project.tracks.find((t) => t.id === rec.trackId);
    const sr = this.project.sampleRate;
    const lat = Math.min(res ? res.frames - 1 : 0, Math.round(rec.latency * sr));
    if (!res || !track || res.frames - lat < sr * 0.05) {
      this.updateTransport();
      this.draw();
      return toast(_t('Înregistrarea a fost prea scurtă.'));
    }
    // formatul ales (1.29.1): canalele se schimbă acum, iar fișierul de pe disc se rescrie cu biții aleși
    const fmt = rec.fmt || { rate: sr, channels: res.channels.length, bits: 24 };
    const chs = fmt.channels === res.channels.length ? res.channels : toChannels(res.channels, fmt.channels);
    const buffer = { sampleRate: sr, length: res.frames, channels: chs };
    if (res.path && !res.writeError && (chs !== res.channels || fmt.bits !== 24)) {
      try {
        const sink = await platform.createSinkReplace(res.path, 'wav');
        await writeBuffer(buffer, { format: 'wav', bits: fmt.bits, sink });
      } catch (e) {
        res.writeError = e;
      }
    }
    const name = res.path ? platform.basename(res.path) : `${track.name}.wav`;
    const source = { id: uid('s'), name, path: res.path || null, buffer, peaks: new PeakCache(buffer), fileInfo: { format: 'wav', bits: fmt.bits, rate: sr, channels: chs.length, float: fmt.bits === 32 } };
    if (rec.punch) {
      // doar bucata din selecție; ce era pe pistă acolo se scoate (restul rămâne), cu fade-uri scurte la capete
      const [a, b0] = rec.punch;
      const recEnd = rec.start + (res.frames - lat) / sr;
      const b = Math.min(b0, recEnd);
      if (b - a < 0.05) {
        this.updateTransport();
        this.draw();
        return toast(_t('Punch-in oprit înainte de începutul selecției: nu am înlocuit nimic.'));
      }
      this.project.sources.set(source.id, source);
      cutRange(this.project, a, b, [track.id]);
      const clip = createClip(source, a);
      clip.name = platform.stripExt(name);
      clip.offset = lat / sr + (a - rec.start);
      clip.duration = b - a;
      clip.fadeIn = Math.min(0.01, clip.duration / 4);
      clip.fadeOut = Math.min(0.01, clip.duration / 4);
      track.clips.push(clip);
      this.selectedClip = clip.id;
      this.cursor = a;
      if (res.path) addRecent('recentAudio', res.path, name);
      this.commit(rec.before);
      this.renderHeaders();
      this.draw();
      return toast(_t("Punch-in gata: bucata {0} – {1} e înlocuită cu înregistrarea nouă (Ctrl+Z anulează).", formatTime(a), formatTime(b)), 'ok', 6000);
    }
    this.project.sources.set(source.id, source);
    const clip = createClip(source, rec.start);
    clip.name = platform.stripExt(name);
    clip.offset = lat / sr; // corecția întârzierii microfonului
    clip.duration = (res.frames - lat) / sr;
    track.clips.push(clip);
    this.selectedClip = clip.id;
    if (res.path) addRecent('recentAudio', res.path, name);
    this.commit(rec.before);
    this.renderHeaders();
    this.draw();
    if (res.writeError) toast(_t("Atenție: nu am putut scrie fișierul pe disc ({0}). Înregistrarea e doar în proiect până o salvezi din Editor.", res.writeError.message || res.writeError), 'error', 9000);
    else toast(_t("Înregistrare adăugată ({0}){1}.", formatTime(clip.duration), res.path ? `: ${res.path}` : ''), 'ok', 6000);
  }

  async toggleMonitor() {
    if (this.app.monitoring) {
      this.app.monitoring = false;
      if (!recorder.recording) {
        this.app.meter.setInput(null);
        recorder.close();
      }
    } else {
      try {
        await recorder.open(inputDeviceId()); // 1.17: aparatul ales (sau cel conectat automat)
      } catch (e) {
        return toast(_t("Nu pot deschide microfonul: {0}", (e && e.message) || e), 'error', 7000);
      }
      this.app.monitoring = true;
      this.app.meter.setInput(recorder.analysers);
      toast(_t('Indicatoarele arată acum nivelul microfonului. Vorbește normal și reglează volumul microfonului ca să stea mai ales în verde–galben.'), 'info', 7000);
    }
    this.app.editor.updateTransport();
    this.updateTransport();
  }

  drawOverview(ctx, w, hh, total) {
    const k = w / total;
    for (const track of this.project.tracks) {
      const silent = this.isTrackSilent(track);
      for (const clip of track.clips) {
        const src = this.project.sources.get(clip.sourceId);
        if (!src || !src.buffer) continue;
        if (!src.peaks) src.peaks = new PeakCache(src.buffer);
        const sr = src.buffer.sampleRate;
        drawWaveform(ctx, src.peaks, {
          x: clip.start * k,
          y: 2,
          w: Math.max(1, clip.duration * k),
          h: hh - 4,
          startFrame: clip.offset * sr,
          framesPerPx: sr / k,
          color: silent ? css('--wave-dim') : css('--wave'),
          gain: dbToGain(clip.gainDb + track.volumeDb),
        });
      }
    }
  }

  // ---------------------------------------------------------------- înălțimea pistelor (1.16)
  /** Înălțimea unei piste: a ei (trasă cu mouse-ul de marginea de jos a capului pistei) sau cea implicită. */
  laneH(track) {
    return clamp(Math.round(track.height || LANE_H), LANE_MIN, LANE_MAX);
  }

  /** Unde începe fiecare pistă și cât e de înaltă (recalculat la fiecare desenare; pistele sunt puține). */
  relayout() {
    const tops = [];
    const hs = [];
    let y = 0;
    for (const t of this.project.tracks) {
      const hh = this.laneH(t);
      tops.push(y);
      hs.push(hh);
      y += hh;
    }
    this.lay = { tops, hs, total: y, byTop: new Map(tops.map((t, i) => [t, hs[i]])) };
    return this.lay;
  }

  /** Înălțimea pistei care începe la `laneY` (pentru desenele care primesc doar începutul pistei). */
  hAt(laneY) {
    return (this.lay && this.lay.byTop.get(laneY)) || LANE_H;
  }

  /** Indicele pistei de la înălțimea `y` (sub ultima pistă: indici mai mari, cu înălțimea implicită). */
  trackIndexAt(y) {
    const L = this.lay || this.relayout();
    if (y < 0) return -1;
    if (y >= L.total) return L.tops.length + Math.floor((y - L.total) / LANE_H);
    for (let i = L.tops.length - 1; i >= 0; i--) if (y >= L.tops[i]) return i;
    return 0;
  }

  clipRect(clip, laneY) {
    return {
      x: (clip.start - this.scrollX) * this.pps,
      y: laneY + 5,
      w: clip.duration * this.pps,
      h: this.hAt(laneY) - 10,
    };
  }

  // ---------------------------------------------------------------- automatizarea volumului
  envY(laneY, g) {
    const y0 = laneY + 8;
    const y1 = laneY + this.hAt(laneY) - 8;
    return y1 - (g / ENV_MAX) * (y1 - y0);
  }


  /** Crossfade-urile automate: stingerea clipului de dedesubt se vede peste clipul care urmează. */
  drawCrossfades(ctx, track, laneY) {
    for (const c of track.clips) {
      if (!c.xfOut || !(c.fadeOut > 0)) continue;
      const r = this.clipRect(c, laneY);
      const fo = c.fadeOut * this.pps;
      const x0 = r.x + r.w - fo;
      const wy0 = r.y + TITLE_H;
      const wy1 = r.y + r.h;
      const n = Math.max(8, Math.min(48, Math.round(fo / 4)));
      ctx.save();
      ctx.strokeStyle = css('--fade-line');
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const yy = wy1 - (wy1 - wy0) * fadeGain(c.fadeOutCurve || 'lin', 1 - u);
        if (k) ctx.lineTo(x0 + fo * u, yy);
        else ctx.moveTo(x0, yy);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Ducking-ul automat: zona în care pista e coborâtă, umbrită, cu linia curbei punctată. */
  drawDuck(ctx, track, laneY, w) {
    const pts = duckCurveFor(this.project, track);
    if (!pts || !pts.length) return;
    const t0 = this.scrollX;
    const t1 = this.scrollX + w / this.pps;
    const X = (t) => (t - this.scrollX) * this.pps;
    const y1 = this.envY(laneY, 1);
    // doar punctele din zona vizibilă (plus vecinii), ca desenul să fie rapid și la proiecte lungi
    let i0 = pts.findIndex((p) => p.t >= t0);
    if (i0 < 0) return;
    i0 = Math.max(0, i0 - 1);
    const path = [];
    for (let i = i0; i < pts.length; i++) {
      path.push([X(pts[i].t), this.envY(laneY, pts[i].g)]);
      if (pts[i].t > t1) break;
    }
    if (!path.length) return;
    const col = css('--duck');
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(path[0][0], y1);
    for (const [x, y] of path) ctx.lineTo(x, y);
    ctx.lineTo(path[path.length - 1][0], y1);
    ctx.closePath();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = col;
    ctx.fill();
    ctx.globalAlpha = 0.95;
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    path.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.restore();
  }

  /** Egalizatorul pistei: se aude pe loc în timpul redării; „Renunță” revine la ce era. */
  async eqDialog(track) {
    const before = snapshotTracks(this.project);
    const orig = track.eq ? { ...track.eq } : null;
    let timer = 0;
    const res = await eqDialog({
      track,
      sampleRate: this.project.sampleRate,
      onChange: (eq) => {
        track.eq = eq;
        clearTimeout(timer);
        timer = setTimeout(() => this.restartIfPlaying(), 150);
      },
    });
    clearTimeout(timer);
    if (res) track.eq = res;
    else if (orig) track.eq = orig;
    else delete track.eq;
    if (res) this.commit(before);
    this.renderHeaders();
    this.restartIfPlaying();
    this.draw();
  }

  async duckDialog(track) {
    const others = this.project.tracks.filter((t) => t !== track && !isBus(t));
    if (!others.length) return toast(_t('Ai nevoie de încă o pistă (de exemplu vocea), după care să coboare pista asta.'), 'info', 5000);
    const res = await duckDialog({ project: this.project, track, others });
    if (!res) return;
    const before = snapshotTracks(this.project);
    if (res.action === 'bake') {
      // curba devine puncte pe liniile verzi ale clipurilor (se pot muta de mână); ducking-ul automat se oprește
      track.duck = res.duck;
      const curve = duckCurveFor(this.project, track) || [];
      const n = curve.length ? bakeCurveIntoClips(track, curve, envGainAt) : 0;
      track.duck = { ...res.duck, on: false };
      if (n && !this.envView.vol) this.toggleEnvView('vol');
      toast(n ? _t("Am pus {0} puncte pe liniile verzi de volum ale clipurilor. Le poți muta de mână.", n) : _t('Vocea nu trece de prag: n-am avut ce transforma.'), n ? 'ok' : 'info', 5000);
    } else {
      track.duck = res.duck;
      if (res.action === 'off') toast(_t("Ducking oprit pe „{0}”.", track.name));
    }
    this.commit(before);
    this.renderHeaders();
    this.restartIfPlaying();
    this.draw();
  }

  drawClip(ctx, track, clip, laneY, viewW) {
    const r = this.clipRect(clip, laneY);
    if (r.x > viewW || r.x + r.w < 0) return;
    // selectat: clipul ales, cele alese cu Ctrl + click și tot grupul lui (1.19)
    const cur = this.selectedClip && findClip(this.project, this.selectedClip);
    const sel = this.selectedClip === clip.id || this.multiClips.has(clip.id) || (!!clip.group && !!cur && cur.clip.group === clip.group);
    const src = this.project.sources.get(clip.sourceId);
    const color = track.color;
    const radius = 6;
    const muted = this.isTrackSilent(track) || !!clip.muted; // pista sau doar clipul fără sunet (1.18)

    ctx.save();
    ctx.globalAlpha = muted ? (clip.muted ? 0.32 : 0.45) : 1;
    roundRect(ctx, r.x, r.y, Math.max(2, r.w), r.h, radius);
    ctx.fillStyle = sel ? css('--clip-bg-sel') : css('--clip-bg');
    ctx.fill();
    if (this.trackWave) {
      // „culoarea pistei”: și fundalul clipului bate puțin în culoarea ei
      ctx.fillStyle = hexA(color, sel ? 0.16 : 0.1);
      ctx.fill();
    }
    ctx.save();
    ctx.clip();
    // bara de titlu
    ctx.fillStyle = hexA(color, sel ? 0.6 : 0.35);
    ctx.fillRect(r.x, r.y, r.w, TITLE_H);
    // forma de undă
    if (src && src.buffer) {
      if (!src.peaks) src.peaks = new PeakCache(src.buffer);
      const sr = src.buffer.sampleRate;
      // câte o bucată pentru fiecare repetare, la un clip în buclă (1.19)
      const segs = clipSegments(clip);
      for (const seg of segs) {
        const sx = r.x + seg.t0 * this.pps;
        const sw = (seg.t1 - seg.t0) * this.pps;
        if (sx > viewW || sx + sw < 0) continue;
        if (isMidiSource(src) && src.midi) {
          // pista MIDI (1.32): notele, colorate pe canale (cele oprite, șterse)
          drawMidiNotes(ctx, src, seg.src0, seg.src0 + (seg.t1 - seg.t0), { x: sx, y: r.y + TITLE_H + 2, w: sw, h: r.h - TITLE_H - 4 }, this.pps, viewW);
        } else drawWaveform(ctx, src.peaks, {
          x: sx,
          y: r.y + TITLE_H + 2,
          w: sw,
          h: r.h - TITLE_H - 4,
          startFrame: seg.src0 * sr,
          framesPerPx: sr / this.pps,
          color: this.trackWave ? trackWaveColor(color) : css('--wave'),
          gain: dbToGain(clip.gainDb) * this.vzoom,
          // roșu unde clipul, cu volumul lui și al pistei, trece de 100% (se taie la export)
          clipColor: css('--clip-mark'),
          audioGain: dbToGain(clip.gainDb + track.volumeDb),
          clipLeft: Math.max(0, sx),
          clipRight: Math.min(viewW, sx + sw),
        });
        if (seg.t0 > 0) {
          // unde începe o nouă repetare: o linie punctată, ca în Cool Edit Pro
          ctx.save();
          ctx.strokeStyle = hexA(color, 0.9);
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(Math.round(sx) + 0.5, r.y + TITLE_H);
          ctx.lineTo(Math.round(sx) + 0.5, r.y + r.h);
          ctx.stroke();
          ctx.restore();
        }
      }
    } else {
      ctx.fillStyle = 'rgba(217,119,107,0.25)';
      for (let x = r.x - r.h; x < r.x + r.w; x += 12) {
        ctx.beginPath();
        ctx.moveTo(x, r.y + r.h);
        ctx.lineTo(x + 6, r.y + r.h);
        ctx.lineTo(x + 6 + r.h, r.y + TITLE_H);
        ctx.lineTo(x + r.h, r.y + TITLE_H);
        ctx.fill();
      }
    }
    // fade-urile
    const fi = clip.fadeIn * this.pps;
    const fo = clip.fadeOut * this.pps;
    const wy0 = r.y + TITLE_H;
    const wy1 = r.y + r.h;
    // curba fiecărui fade (liniară, lentă/rapidă la început, în S), cu partea „tăiată” umbrită
    const fadePath = (x0, width, curve, isIn) => {
      const n = curve === 'lin' ? 1 : Math.max(8, Math.min(48, Math.round(width / 4)));
      const pts = [];
      for (let k = 0; k <= n; k++) {
        const u = k / n;
        const g = fadeGain(curve, isIn ? u : 1 - u);
        pts.push([x0 + width * u, wy1 - (wy1 - wy0) * g]);
      }
      return pts;
    };
    const fadeIn = fi > 0 ? fadePath(r.x, fi, clip.fadeInCurve || 'lin', true) : null;
    const fadeOut = fo > 0 ? fadePath(r.x + r.w - fo, fo, clip.fadeOutCurve || 'lin', false) : null;
    ctx.fillStyle = css('--fade-shade');
    for (const [pts, top] of [
      [fadeIn, [r.x + fi, r.x]],
      [fadeOut, [r.x + r.w, r.x + r.w - fo]],
    ]) {
      if (!pts) continue;
      ctx.beginPath();
      ctx.moveTo(top[1], wy0);
      ctx.lineTo(top[0], wy0);
      const list = top[0] > top[1] ? pts.slice().reverse() : pts;
      for (const [x, y] of list) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = css('--fade-line');
    ctx.lineWidth = 1.2;
    for (const pts of [fadeIn, fadeOut]) {
      if (!pts) continue;
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
    // textul din bara de titlu
    ctx.fillStyle = css('--text');
    ctx.font = '600 11px Inter, system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    let title = clip.name || (src ? src.name : '');
    if (!src || !src.buffer) title = _t("Fișier lipsă: {0}", title);
    if (clip.gainDb) title += `   ${dbToPct(clip.gainDb)}%`;
    if (clip.locked) title = `🔒 ${title}`;
    if (loopLenOf(clip)) title = `⟳ ${title}`;
    if (clip.group) title = `⛓ ${title}`;
    if (clip.muted) title += `   (${_t('fără sunet')})`;
    const tx = Math.max(r.x + 8, 6);
    ctx.fillText(title, tx, r.y + TITLE_H / 2 + 0.5, Math.max(10, r.x + r.w - tx - 8));
    ctx.restore();

    // marginea și mânerele de fade
    roundRect(ctx, r.x + 0.5, r.y + 0.5, Math.max(1, r.w - 1), r.h - 1, radius);
    ctx.strokeStyle = sel ? css('--text') : hexA(color, 0.85);
    ctx.lineWidth = sel ? 2 : 1;
    ctx.stroke();
    if (sel || (this.hover && this.hover.clipId === clip.id)) {
      ctx.fillStyle = css('--text');
      const hy = r.y + TITLE_H / 2;
      ctx.fillRect(r.x + fi - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE);
      ctx.fillRect(r.x + r.w - fo - HANDLE / 2, hy - HANDLE / 2, HANDLE, HANDLE);
    }
    ctx.restore();
  }

  isTrackSilent(track) {
    const anySolo = this.project.tracks.some((t) => t.solo && !isBus(t));
    if (anySolo ? !track.solo : track.mute) return true;
    // ieșirea într-un bus cu M (1.21) și nicio trimitere în altă parte: nu se aude nici ea
    const ob = track.clips ? trackOutBus(this.project, track) : null;
    return !!(ob && ob.mute && !trackSends(this.project, track).some((x) => !this.project.tracks.find((b) => b.id === x.bus).mute));
  }

  startAnimation() {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      if (!this.player.playing) return;
      const pos = this.player.position;
      const end = this.player.endAt;
      if (pos >= end && !this.rec) {
        if (this.loop && this.sel) {
          this.player.play(this.sel[0], this.sel[1]).then(() => this.startAnimation());
          return;
        }
        this.stop(false);
        this.cursor = this.sel ? this.sel[0] : end;
        this.draw();
        return;
      }
      // urmărește cursorul de redare (dacă n-ai derulat tu în altă parte; când cursorul revine pe ecran, îl urmărește iar)
      const viewSec = this.viewW / this.pps;
      const inView = pos >= this.scrollX && pos <= this.scrollX + viewSec * 0.92;
      if (this.followOff && inView) this.followOff = false;
      if (!this.followOff && !inView) this.scrollX = Math.max(0, pos - viewSec * 0.1);
      this.draw();
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- redare
  async togglePlay() {
    if (this.player.playing) {
      this.cursor = this.player.stop();
      this.updatePlayButton();
      this.draw();
      return;
    }
    this.pausedPlay = false;
    if (!this.project.tracks.length && !this.project.video) {
      toast(_t('Importă întâi niște fișiere audio.'), 'info');
      return;
    }
    this.followOff = false; // la Play vederea urmărește din nou cursorul
    if (!(await this.ensureFx())) return; // efectele pe piste (1.20)
    if (this.sel) {
      // cu o selecție, se redă doar selecția (ca în Cool Edit)
      const from = this.cursor > this.sel[0] && this.cursor < this.sel[1] - 0.05 ? this.cursor : this.sel[0];
      this.playStart = from;
      await this.player.play(from, this.sel[1]);
    } else {
      if (this.cursor >= projectDuration(this.project) - 0.01) this.cursor = 0;
      this.playStart = this.cursor;
      await this.player.play(this.cursor);
    }
    this.updatePlayButton();
    this.startAnimation();
  }

  /** Redă de la `t`, fără selecție (sincronizarea MTC, 1.33: pornește după timpul altui aparat). */
  async playFrom(t) {
    if (!this.project.tracks.length && !this.project.video) return;
    t = Math.max(0, t);
    if (t >= projectDuration(this.project) - 0.01) return this.seek(t, false);
    if (!(await this.ensureFx())) return;
    this.followOff = false;
    this.cursor = t;
    this.playStart = t;
    await this.player.play(t);
    this.updatePlayButton();
    this.startAnimation();
  }

  toggleLoop() {
    this.loop = !this.loop;
    toast(this.loop ? _t('Repetare pornită: selecția se redă la nesfârșit (fă întâi o selecție trăgând pe piste).') : _t('Repetare oprită.'), 'info', 3000);
    this.updateTransport();
  }

  setView(a, b) {
    if (!(b > a)) return;
    this.userScrolled();
    this.pps = clamp(this.viewW / (b - a), this.minPps(), 4000);
    this.scrollX = Math.max(0, a);
    this.draw();
  }

  zoomToSelection() {
    if (!this.sel) return toast(_t('Fă întâi o selecție: trage cu mouse-ul pe undă, pe un loc gol de pe pistă sau pe banda de sus.'));
    const m = (this.sel[1] - this.sel[0]) * 0.03;
    this.setView(Math.max(0, this.sel[0] - m), this.sel[1] + m);
  }

  stop(returnToStart) {
    if (returnToStart) this.pausedPlay = false; // Stop anulează pauza
    if (this.player.playing) {
      const pos = this.player.stop();
      this.cursor = returnToStart ? this.playStart : pos;
    } else if (returnToStart) {
      this.cursor = this.playStart;
    }
    cancelAnimationFrame(this.raf);
    this.updatePlayButton();
    this.draw();
  }

  updatePlayButton() {
    this.updateTransport();
  }

  async seek(t, keepPlaying) {
    t = Math.max(0, t);
    this.followOff = false;
    const wasPlaying = this.player.playing;
    this.cursor = t;
    this.playStart = t;
    if (wasPlaying && keepPlaying) {
      const until = this.sel && t < this.sel[1] ? this.sel[1] : null;
      await this.player.play(t, until);
      this.startAnimation();
    } else if (wasPlaying) {
      this.player.stop();
      this.updatePlayButton();
    }
    this.draw();
  }

  /** Viteza de redare s-a schimbat (butonul din panoul de jos, [ și ]): continuă de unde e, la noua viteză. */
  applySpeed() {
    this.player.speed = this.app.playSpeed;
    if (this.player.playing && !this.rec) this.restartIfPlaying();
  }

  /** După o modificare în timpul redării, repornește de la poziția curentă ca să se audă noul mix. */
  // ---------------------------------------------------------------- efectele pe pistă (1.20)
  /** Pregătește sunetul pistelor cu efecte (doar ce s-a schimbat), cu o fereastră de progres dacă durează. */
  async ensureFx() {
    if (!this.project.tracks.some(hasTrackFx)) return true;
    const pb = delayedProgress(_t('Pregătesc efectele pistelor'), 350);
    try {
      await prepareTrackFx(this.project, { onProgress: (f, name) => pb.set(f, name ? _t("Efectele de pe „{0}”…", name) : ''), signal: pb.signal });
    } catch (e) {
      pb.close();
      if (!(e && e.name === 'AbortError')) toast(_t("Efectele nu s-au putut pregăti: {0}", (e && e.message) || e), 'error', 8000);
      return false;
    }
    pb.close();
    return true;
  }

  toggleFxPanel(id) {
    this.fxPanelTrack = this.fxPanelTrack === id ? null : id;
    if (this.fxPanelTrack) this.selectTrack(id);
    this.renderHeaders();
    this.renderFxPanel();
  }

  /** Panoul din dreapta cu lanțul de efecte al pistei (ca în macheta A). */
  renderFxPanel() {
    if (this.fxPanel) this.fxPanel.remove();
    this.fxPanel = null;
    const track = this.fxPanelTrack && this.project.tracks.find((t) => t.id === this.fxPanelTrack);
    if (!track) {
      this.fxPanelTrack = null;
      return;
    }
    const list = track.fx || [];
    const slot = (s, i) => {
      const fx = EFFECT_BY_ID[s.type];
      // un plugin LV2 care nu e pe calculatorul ăsta (proiect adus de altundeva): se vede, dar nu se aude
      const name = fx ? fx.name.replace('…', '') : isLv2(s.type) ? _t('⚠ plugin lipsă: {0}', s.type.slice(4).replace(/^.*[#/]/, '')) : s.type;
      const pow = h('button', { class: `fxp-pow ${s.on ? 'on' : ''}`, title: s.on ? _t('Pornit: click = oprește efectul (rămâne în listă)') : _t('Oprit: click = pornește efectul'), 'aria-pressed': String(!!s.on), 'data-role': 'fx-power' }, '⏻');
      pow.addEventListener('click', () => this.editTrackFx(track, (t) => (t.fx[i].on = !t.fx[i].on)));
      const nm = h('button', { class: 'fxp-name', title: _t('Setările efectului (cu „Ascultă”)'), 'data-role': 'fx-open' }, name);
      nm.addEventListener('click', () => this.trackFxDialog(track, i));
      const gear = h('button', { class: 'fxp-ic', title: _t('Setările efectului'), 'aria-label': _t('Setările efectului'), 'data-role': 'fx-gear' }, '⚙');
      gear.addEventListener('click', () => this.trackFxDialog(track, i));
      const del = h('button', { class: 'fxp-ic', title: _t('Scoate efectul de pe pistă'), 'aria-label': _t('Scoate efectul'), 'data-role': 'fx-remove' }, '✕');
      del.addEventListener('click', () => this.editTrackFx(track, (t) => t.fx.splice(i, 1)));
      const grip = h('span', { class: 'fxp-grip', title: _t('Trage ca să schimbi ordinea') }, '⠿');
      const el = h('div', { class: `fxp-slot ${s.on ? '' : 'off'}`, draggable: 'true', 'data-index': String(i), 'data-type': s.type }, grip, pow, nm, gear, del);
      // ordinea se schimbă trăgând (ce e sus se aude primul)
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/x-fx-slot', String(i));
        e.dataTransfer.effectAllowed = 'move';
        el.classList.add('dragging');
      });
      el.addEventListener('dragend', () => el.classList.remove('dragging'));
      el.addEventListener('dragover', (e) => {
        if (![...e.dataTransfer.types].includes('text/x-fx-slot')) return;
        e.preventDefault();
        el.classList.add('drop');
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop'));
      el.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const from = parseInt(e.dataTransfer.getData('text/x-fx-slot'), 10);
        if (!isFinite(from) || from === i) return;
        this.moveTrackFx(track, from, i);
      });
      return el;
    };
    const add = h('button', { class: 'fxp-add', 'data-role': 'fx-add' }, _t('+ Adaugă un efect'));
    add.addEventListener('click', () => this.addTrackFxMenu(track, add));
    const mix = h('input', { type: 'range', class: 'range', min: '0', max: '100', step: '1', value: String(track.fxMix == null ? 100 : track.fxMix), 'data-role': 'fx-mix', 'aria-label': _t('Amestec (dry / wet)') });
    const mixVal = h('span', { class: 'mini-val' }, `${track.fxMix == null ? 100 : track.fxMix}%`);
    mix.addEventListener('input', () => (mixVal.textContent = `${mix.value}%`));
    mix.addEventListener('change', () => this.editTrackFx(track, (t) => (t.fxMix = parseInt(mix.value, 10))));
    const close = h('button', { class: 'fxp-close', title: _t('Închide panoul'), 'aria-label': _t('Închide panoul'), 'data-role': 'fx-close' }, icon('x', 14));
    close.addEventListener('click', () => this.toggleFxPanel(track.id));
    this.fxStatus = h('div', { class: 'fxp-status', 'data-role': 'fx-status' });
    this.fxPanel = h(
      'aside',
      { class: 'fx-panel', 'data-role': 'fx-panel', 'data-track': track.id },
      h('div', { class: 'fxp-head' }, h('span', { class: 'fxp-dot', style: { background: track.color } }), h('b', {}, isBus(track) ? _t("Efecte pe bus „{0}”", track.name) : _t("Efecte pe pista „{0}”", track.name)), close),
      h('div', { class: 'fxp-sec' }, _t('Lanțul de efecte (de sus în jos)')),
      h('div', { class: 'fxp-list', 'data-role': 'fx-list' }, ...list.map(slot), list.length ? null : h('p', { class: 'muted small fxp-empty' }, _t('Niciun efect încă.'))),
      add,
      h('div', { class: 'fxp-sec' }, isBus(track) ? _t('Bus-ul') : _t('Pista')),
      h('label', { class: 'fxp-row' }, h('span', {}, _t('Amestec (dry / wet)')), mix, mixVal),
      ...this.routingSection(track),
      this.fxStatus,
      h('p', { class: 'fxp-note' }, isBus(track) ? _t('Un bus adună mai multe piste și le trece prin aceleași efecte (de exemplu un singur reverb pentru toate vocile). Volumul, panoramarea și EQ-ul bus-ului sunt în capul lui, în stânga.') : _t('Efectele se aud în timp real, la redare și la export; fișierele nu se schimbă. Trage ⠿ ca să schimbi ordinea; ⏻ = oprit / pornit. Click pe nume = setări, cu „Ascultă”.')),
    );
    this.body.append(this.fxPanel);
  }

  /** O schimbare a efectelor pistei, cu Ctrl+Z; sunetul se pregătește din nou și redarea continuă cu el. */
  async editTrackFx(track, fn) {
    const before = snapshotTracks(this.project);
    if (!track.fx) track.fx = [];
    fn(track);
    if (!track.fx.length) delete track.fx;
    this.commit(before);
    this.renderHeaders();
    this.renderFxPanel();
    if (this.player.playing) {
      if (this.fxStatus) this.fxStatus.textContent = _t('Pregătesc sunetul…');
      await this.ensureFx();
      await this.restartIfPlaying();
      if (this.fxStatus) this.fxStatus.textContent = '';
    }
  }

  /**
   * Bus-urile în panou (1.21, ca în macheta A): la o pistă, „Ieșirea pistei” (Master sau un bus) și trimiterile
   * („Trimite la Bus 1”, cu nivel și pre / post); la un bus, ce intră în el.
   */
  routingSection(track) {
    const p = this.project;
    if (isBus(track)) {
      const ins = busInputs(p, track);
      return [
        h('div', { class: 'fxp-sec' }, _t('Ce intră în bus')),
        ins.length
          ? h(
              'div',
              { class: 'fxp-ins', 'data-role': 'bus-inputs' },
              ...ins.map((x) => h('div', { class: 'fxp-in' }, h('span', { class: 'fxp-dot', style: { background: x.track.color } }), h('span', { class: 'fxp-in-name' }, x.track.name), h('span', { class: 'fxp-in-how' }, x.how === 'out' ? _t('tot sunetul') : _t("trimitere {0}%{1}", x.send.level, x.send.pre ? ' (pre)' : '')))),
            )
          : h('p', { class: 'muted small fxp-empty', 'data-role': 'bus-inputs' }, _t('Nicio pistă încă. Pe o pistă: FX → „Ieșirea pistei” sau „+ Trimite la un bus”.')),
        h('div', { class: 'fxp-row' }, h('span', {}, _t('Ieșirea bus-ului')), h('b', { class: 'fxp-master' }, 'Master')),
      ];
    }
    const buses = p.tracks.filter(isBus);
    const busOptions = (cur, withMaster) => [
      withMaster ? h('option', { value: '' }, 'Master') : null,
      ...buses.map((b) => h('option', { value: b.id, selected: cur === b.id || null }, b.name)),
      h('option', { value: '__new' }, _t('+ Bus nou')),
    ];
    const pickBus = (v, t) => (v === '__new' ? this.pushBus() : v);
    const outSel = h('select', { class: 'input fxp-select', 'data-role': 'fx-out', 'aria-label': _t('Ieșirea pistei') }, ...busOptions(trackOutBus(p, track) ? track.out : '', true));
    outSel.addEventListener('change', () =>
      this.editRouting(track, (t) => {
        const v = pickBus(outSel.value, t);
        if (v) t.out = v;
        else delete t.out;
      }),
    );
    const sendRow = (x, i) => {
      const sel = h('select', { class: 'input fxp-select', 'data-role': 'fx-send-bus', 'aria-label': _t('Bus-ul trimiterii') }, ...busOptions(x.bus, false));
      sel.addEventListener('change', () => this.editRouting(track, (t) => (t.sends[i].bus = pickBus(sel.value, t))));
      const val = h('span', { class: 'mini-val' }, `${x.level}%`);
      const lvl = h('input', { type: 'range', class: 'range', min: '0', max: '100', step: '1', value: String(x.level), 'data-role': 'fx-send-level', 'aria-label': _t('Cât trimite (%)') });
      let before = null;
      lvl.addEventListener('input', () => {
        if (!before) before = snapshotTracks(p);
        x.level = parseInt(lvl.value, 10);
        val.textContent = `${x.level}%`;
        this.player.refreshMix();
      });
      lvl.addEventListener('change', () => {
        if (before) this.commit(before);
        before = null;
        this.draw();
        this.refreshFxBuses(track);
      });
      const pre = h('button', { class: `fxp-pre ${x.pre ? 'on' : ''}`, title: x.pre ? _t('Pre: trimite sunetul pistei dinainte de volum (volumul pistei nu contează). Click = post') : _t('Post: trimite după volumul și panoramarea pistei. Click = pre'), 'data-role': 'fx-send-pre', 'aria-pressed': String(!!x.pre) }, x.pre ? 'PRE' : 'POST');
      pre.addEventListener('click', () => this.editRouting(track, (t) => (t.sends[i].pre = !t.sends[i].pre)));
      const del = h('button', { class: 'fxp-ic', title: _t('Scoate trimiterea'), 'aria-label': _t('Scoate trimiterea'), 'data-role': 'fx-send-remove' }, '✕');
      del.addEventListener('click', () => this.editRouting(track, (t) => t.sends.splice(i, 1)));
      return h('div', { class: 'fxp-send', 'data-index': String(i) }, h('div', { class: 'fxp-send-top' }, h('span', { class: 'fxp-arrow' }, '↗'), sel, pre, del), h('div', { class: 'fxp-send-lvl' }, lvl, val));
    };
    const addSend = h('button', { class: 'fxp-add', 'data-role': 'fx-send-add' }, _t('+ Trimite la un bus'));
    addSend.addEventListener('click', () =>
      this.editRouting(track, (t) => {
        const used = new Set((t.sends || []).map((x) => x.bus));
        const b = buses.find((x) => !used.has(x.id) && x.id !== t.out);
        if (!t.sends) t.sends = [];
        t.sends.push({ id: uid('snd'), bus: b ? b.id : this.pushBus(), level: 50, pre: false });
      }),
    );
    return [
      h('div', { class: 'fxp-sec' }, _t('Unde ajunge sunetul')),
      h('label', { class: 'fxp-row' }, h('span', {}, _t('Ieșirea pistei')), outSel),
      h('div', { class: 'fxp-sends', 'data-role': 'fx-sends' }, ...(track.sends || []).map(sendRow)),
      addSend,
    ];
  }

  /** Un bus nou, în mijlocul unei schimbări (fără pas separat de Ctrl+Z); întoarce id-ul lui. */
  pushBus() {
    const b = createBus(this.project);
    this.project.tracks.push(b);
    return b.id;
  }

  /** Ieșirea / trimiterile pistei s-au schimbat: Ctrl+Z, panoul, desenul; dacă se redă, redarea continuă cu ele. */
  async editRouting(track, fn) {
    const before = snapshotTracks(this.project);
    fn(track);
    if (Array.isArray(track.sends) && !track.sends.length) delete track.sends;
    this.commit(before);
    this.renderHeaders();
    this.renderFxPanel();
    this.draw();
    if (this.player.playing) {
      await this.ensureFx();
      await this.restartIfPlaying();
    }
  }

  /** Volumul / M / S al unei piste trimise într-un bus cu efecte, schimbat în timpul redării: sunetul bus-ului se reface. */
  async refreshFxBuses(track, all = false) {
    if (!this.player.playing) return;
    const p = this.project;
    const need = all ? p.tracks.some((t) => !isBus(t) && feedsFxBus(p, t)) : track && feedsFxBus(p, track);
    if (!need) return;
    if (await this.ensureFx()) await this.restartIfPlaying();
  }

  moveTrackFx(track, from, to) {
    this.editTrackFx(track, (t) => {
      const [s] = t.fx.splice(from, 1);
      t.fx.splice(to, 0, s);
    });
  }

  /** „+ Adaugă un efect”: meniul cu efectele care merg pe pistă, pe grupuri. */
  addTrackFxMenu(track, anchor) {
    const r = anchor.getBoundingClientRect();
    const groups = new Map();
    for (const fx of TRACK_FX) {
      if (isLv2(fx.id)) continue;
      if (!groups.has(fx.group)) groups.set(fx.group, []);
      groups.get(fx.group).push(fx);
    }
    // pluginurile LV2 (1.36, varianta C): cele cu stea, apoi toate, pe feluri; fila „Pluginuri” le are pe toate
    const lv = this.app.lv2;
    const plug = [];
    if (lv && lv.available && lv.effects.length) {
      const item = (fx) => ({ id: `tfx-${fx.id}`, desc: fx.desc, label: fx.name, action: () => this.trackFxDialog(track, -1, fx.id) });
      const kinds = new Map();
      for (const fx of lv.effects) {
        const k = fx.lv2.kind.label;
        if (!kinds.has(k)) kinds.set(k, []);
        kinds.get(k).push(fx);
      }
      const st = lv.starred();
      plug.push({ sep: true }, { label: _t('Pluginuri LV2'), help: 'menu-lv2-group', submenu: [...st.map(item), ...(st.length ? [{ sep: true }] : []), ...[...kinds.entries()].map(([k, list]) => ({ label: k, submenu: list.map(item) }))] });
    }
    showMenu(r.left, r.bottom + 4, [
      { heading: _t('Adaugă pe pistă') },
      ...[...groups.entries()].map(([g, list]) => ({ label: g, help: groupHelpKey(g), submenu: list.map((fx) => ({ id: `tfx-${fx.id}`, desc: fx.desc, label: fx.name, action: () => this.trackFxDialog(track, -1, fx.id) })) })),
      ...plug,
    ]);
  }

  /** Un plugin pus pe o pistă (tras din fila „Pluginuri” sau dublu-click acolo): panoul pistei + fereastra lui. */
  async addPluginToTrack(track, fxId) {
    this.selectedTrack = track.id;
    if (this.fxPanelTrack !== track.id) this.toggleFxPanel(track.id);
    await this.trackFxDialog(track, -1, fxId);
  }

  /**
   * Fereastra unui efect de pe pistă (cea obișnuită, cu „Ascultă”: 6 s de la cursor, doar pista asta, cu tot lanțul).
   * index = -1: efect nou, se adaugă la sfârșitul lanțului doar dacă apeși „Pune pe pistă”.
   */
  async trackFxDialog(track, index, type = null) {
    const slotNow = index >= 0 ? track.fx[index] : null;
    const fxType = slotNow ? slotNow.type : type;
    const fx = EFFECT_BY_ID[fxType];
    if (!fx) return;
    const sr = this.project.sampleRate;
    const bus = isBus(track);
    const len = bus ? busFxLength(this.project) : trackFxLength(track);
    const at = Math.max(0, Math.min(this.cursor, Math.max(0, len - FX_TAIL - 1)));
    const prevPlayer = this.fxPreview || (this.fxPreview = new BufferPlayer());
    const params = await effectDialog(fx, {
      what: bus
        ? _t("pe bus-ul „{0}”, în timp real (fișierele nu se schimbă); „Ascultă” = 6 s de la cursor, ce intră în bus", track.name)
        : _t("pe pista „{0}”, în timp real (fișierele nu se schimbă); „Ascultă” = 6 s de la cursor, doar pista asta", track.name),
      initial: slotNow ? slotNow.params : null,
      applyLabel: slotNow ? _t('Păstrează') : bus ? _t('Pune pe bus') : _t('Pune pe pistă'),
      duration: 6,
      preview: async (p, onEnded) => {
        const n = Math.round(6 * sr);
        const from = Math.round(at * sr);
        const tmp = { ...track, fx: [...(track.fx || []).map((x) => ({ ...x })), ...(slotNow ? [] : [{ type: fxType, params: p, on: true }])] };
        const idx = slotNow ? index : tmp.fx.length - 1;
        let dry;
        if (bus) {
          await prepareTrackFx(this.project); // pistele trimise aici, cu efectele lor
          dry = renderBusDry(this.project, track, from, n);
        } else dry = renderTrackDry(this.project, track, from, n);
        const wet = await runChain(tmp, dry, sr, undefined, { index: idx, params: p });
        const [L, R] = mixWet(dry, wet, track.fxMix);
        prevPlayer.onEnded = onEnded;
        await prevPlayer.play({ sampleRate: sr, length: n, channels: [L, R] }, 0, n);
      },
      stopPreview: () => prevPlayer.stop(),
    });
    prevPlayer.stop();
    if (!params) return;
    const clean = { ...params };
    delete clean.profile;
    delete clean.span;
    if (slotNow) await this.editTrackFx(track, (t) => (t.fx[index] = { ...t.fx[index], params: clean }));
    else await this.editTrackFx(track, (t) => t.fx.push({ id: uid('fx'), type: fxType, params: clean, on: true }));
  }

  async restartIfPlaying() {
    if (!this.player.playing) return;
    const pos = this.player.position;
    await this.player.play(pos, this.sel && pos < this.sel[1] ? this.sel[1] : null);
    this.startAnimation();
  }

  // ---------------------------------------------------------------- zoom și derulare
  /** Cât de departe se poate da zoom out: tot proiectul pe lățimea ferestrei (ca la „Potrivește”), nu mai mult. */
  minPps() {
    const dur = Math.max(projectDuration(this.project), 5);
    // 1.45.1: și proiectele lungi (până la ~1 zi) încap întregi; înainte, sub 0,5 px/s nu mai micșora (~50 de minute)
    return clamp((this.viewW - 20) / (dur * 1.02), 0.01, 4000);
  }

  zoom(factor, anchorX) {
    if (anchorX != null) this.userScrolled(); // zoom în jurul mouse-ului: cursorul de redare poate ieși din vedere
    const ax = anchorX == null ? clamp((this.playhead - this.scrollX) * this.pps, 0, this.viewW) : anchorX;
    const tAtAnchor = this.scrollX + ax / this.pps;
    this.pps = clamp(this.pps * factor, this.minPps(), 4000);
    this.scrollX = Math.max(0, tAtAnchor - ax / this.pps);
    // micșorat de tot: se vede tot proiectul, de la început (1.45.1; înainte, cu mouse-ul în dreapta,
    // începutul proiectului rămânea ascuns, până la 30 s)
    if (this.pps <= this.minPps() * 1.001) this.scrollX = 0;
    this.draw();
  }

  fit() {
    this.pps = this.minPps();
    this.scrollX = 0;
    this.vzoom = 1;
    this.draw();
  }

  /** Zoom vertical: undele încete se văd mai mare (nu schimbă sunetul). */
  vzoomBy(factor) {
    this.vzoom = clamp(this.vzoom * factor, 1, 64);
    toast(this.vzoom > 1 ? _t("Zoom vertical ×{0}", +this.vzoom.toFixed(1)) : _t('Zoom vertical normal'), 'info', 1200);
    this.draw();
  }

  // ---------------------------------------------------------------- fișiere recente
  recentMenu() {
    const r = this.recentBtn.getBoundingClientRect();
    showMenu(r.left, r.bottom + 4, this.recentItems());
  }

  /** Proiectele și fișierele recente (butonul „Recente” și Fișier → Recente, 1.54). */
  recentItems() {
    const s = getSettings();
    const projects = (s.recentProjects || []).map((r) => ({ help: 'menu-recent-project', label: r.name, action: () => this.openRecentProject(r.path) }));
    const audio = (s.recentAudio || []).map((r) => ({ help: 'menu-recent-import', label: r.name, action: () => this.importRecent(r.path) }));
    const none = { label: _t('Nimic încă'), disabled: true };
    return [
      { heading: _t('Proiecte recente') },
      ...(projects.length ? projects : [none]),
      { sep: true },
      { heading: _t('Fișiere audio recente (se importă la cursor)') },
      ...(audio.length ? audio : [none]),
    ];
  }

  async openRecentProject(path) {
    if (!(await platform.fileExists(path))) {
      removeRecent('recentProjects', path);
      return toast(_t("Proiectul nu mai există: {0}", path), 'error', 6000);
    }
    await this.openProject(await platform.readProjectPath(path));
  }

  async importRecent(path) {
    if (!(await platform.fileExists(path))) {
      removeRecent('recentAudio', path);
      return toast(_t("Fișierul nu mai există: {0}", path), 'error', 6000);
    }
    await this.importFiles([await platform.readAudioPath(path)]);
  }

  // ---------------------------------------------------------------- salvare automată
  /** Apelată de program la fiecare câteva minute. Întoarce false dacă trebuie reîncercat mai târziu. */
  async autosave() {
    if (!this.dirty || !platform.isDesktop || !this.project.tracks.length) return true;
    if (this.drag) return false;
    if (!this.project.filePath) {
      if (!this.autosaveHinted) {
        this.autosaveHinted = true;
        toast(_t('Salvează proiectul o dată (Ctrl+S), ca să se poată salva apoi automat.'), 'info', 7000);
      }
      return true;
    }
    const r = await this.saveProject(false, { silent: true });
    if (r) toast(_t('Proiect salvat automat.'), 'ok', 2000);
    return true;
  }

  onWheel(e) {
    if (!this.root.contains(e.target)) return;
    if (!e.target.closest('.mt-lanes, .ruler-wrap, .overview')) return; // pe antetele pistelor: derulare normală
    e.preventDefault();
    if (e.ctrlKey) {
      // Ctrl + rotița = sus/jos printre piste
      this.tracksScroll.scrollTop += e.deltaY;
      return;
    }
    if (e.altKey) {
      // Alt + rotița = zoom vertical pe unde
      this.vzoomBy(e.deltaY < 0 ? 1.25 : 1 / 1.25);
      return;
    }
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      this.userScrolled();
      this.scrollX = Math.max(0, this.scrollX + d / this.pps);
      this.draw();
      return;
    }
    // rotița = zoom în jurul mouse-ului (ca în ocenaudio)
    const rect = this.lanes.getBoundingClientRect();
    const steps = clamp(e.deltaY / 100, -3, 3);
    this.zoom(Math.pow(1.25, -steps), clamp(e.clientX - rect.left, 0, this.viewW));
  }

  // ---------------------------------------------------------------- mouse pe pistă
  localPos(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  hitTest(x, y) {
    const ti = this.trackIndexAt(y);
    const track = this.project.tracks[ti];
    if (!track) return { track: null, trackIndex: ti };
    for (let i = track.clips.length - 1; i >= 0; i--) {
      const clip = track.clips[i];
      const r = this.clipRect(clip, this.lay.tops[ti]);
      if (x < r.x - 2 || x > r.x + r.w + 2 || y < r.y || y > r.y + r.h) continue;
      const fiX = r.x + clip.fadeIn * this.pps;
      const foX = r.x + r.w - clip.fadeOut * this.pps;
      // mânerele fade-urilor stau în colțurile de sus (bara de titlu), ca linia verde de dedesubt să fie liberă (1.16)
      const nearTop = y >= r.y - 3 && y <= r.y + TITLE_H + 1;
      let mode = 'move';
      if (nearTop && Math.abs(x - fiX) <= HANDLE + 1 && (clip.fadeIn > 0 || x - r.x < 14)) mode = 'fadein';
      else if (nearTop && Math.abs(x - foX) <= HANDLE + 1 && (clip.fadeOut > 0 || r.x + r.w - x < 14)) mode = 'fadeout';
      else if (x - r.x <= EDGE && r.w > EDGE * 3) mode = 'trimL';
      else if (r.x + r.w - x <= EDGE && r.w > EDGE * 3) mode = 'trimR';
      if (clip.locked) mode = 'locked'; // blocat pe loc (1.18): nu se mută, nu se scurtează, fade-urile rămân
      return { track, trackIndex: ti, clip, mode, rect: r };
    }
    return { track, trackIndex: ti, clip: null };
  }

  timeAt(x) {
    return Math.max(0, this.scrollX + x / this.pps);
  }

  /** Mutarea clipului: de bara de sus a clipului (titlul) sau cu click dreapta tras oriunde pe clip (ca în Cool Edit Pro). */
  isMoveGrip(hit, y) {
    return hit.clip && (hit.mode === 'move' || hit.mode === 'locked') && y <= hit.rect.y + TITLE_H;
  }

  onPointerDown(e) {
    if (e.button !== 0 && e.button !== 2) return;
    this.canvas.focus();
    const { x, y } = this.localPos(e);
    // liniile clipului (1.16) au prioritate, în afară de mânerele fade-urilor din colțurile de sus
    const hit0 = this.hitTest(x, y);
    const onFade = hit0.clip && (hit0.mode === 'fadein' || hit0.mode === 'fadeout');
    const eh = onFade ? null : this.clipEnvHit(x, y);
    if (e.button === 2) {
      // click dreapta tras pe un clip = îl muți (ca în Cool Edit Pro); fără tragere = meniul clipului
      if (eh || !hit0.clip) return;
      if (hit0.clip.locked) return; // blocat: doar meniul
      this.menuHold = null;
      this.selectedClip = hit0.clip.id;
      this.selectTrack(hit0.track.id);
      const c = hit0.clip;
      this.drag = { mode: 'move', right: true, group: c.group ? this.groupMates(c).map((m) => ({ id: m.id, start: m.start })) : null, clipId: c.id, x0: x, y0: y, sx0: this.scrollX, orig: { start: c.start, offset: c.offset, duration: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut, loopPhase: c.loopPhase || 0 }, before: snapshotTracks(this.project), changed: false, srcTrack: hit0.track.id };
      this.canvas.setPointerCapture(e.pointerId);
      this.draw();
      return;
    }
    if (eh) return this.startClipEnvDrag(e, eh, x, y);
    const hit = this.hitTest(x, y);
    if (hit.track) this.selectTrack(hit.track.id);
    // pe undă (sub bara clipului): tras = selectezi bucata de tăiat, ca în Cool Edit Pro (1.17); D o taie
    const onWave = hit.clip && (hit.mode === 'move' || hit.mode === 'locked') && !this.isMoveGrip(hit, y);
    if (hit.clip && hit.mode === 'locked' && !onWave) {
      this.selectedClip = hit.clip.id;
      toast(_t('Clipul e blocat pe loc. Click dreapta pe el → „Deblochează”.'), 'info', 3000);
      this.draw();
      return;
    }
    // Ctrl + click pe un clip (1.19): îl adaugi la / îl scoți din clipurile alese, ca să le grupezi
    if (hit.clip && e.ctrlKey && !e.shiftKey) {
      const id = hit.clip.id;
      if (this.multiClips.has(id)) this.multiClips.delete(id);
      else {
        if (this.selectedClip && !this.multiClips.size) this.multiClips.add(this.selectedClip);
        this.multiClips.add(id);
      }
      this.selectedClip = id;
      this.draw();
      return;
    }
    if (!e.shiftKey) this.multiClips.clear();
    if (hit.clip && !onWave) {
      this.selectedClip = hit.clip.id;
      const c = hit.clip;
      this.drag = {
        mode: hit.mode,
        group: hit.mode === 'move' && c.group ? this.groupMates(c).map((m) => ({ id: m.id, start: m.start })) : null,
        clipId: c.id,
        x0: x,
        y0: y,
        sx0: this.scrollX,
        orig: { start: c.start, offset: c.offset, duration: c.duration, fadeIn: c.fadeIn, fadeOut: c.fadeOut, loopPhase: c.loopPhase || 0 },
        before: snapshotTracks(this.project),
        changed: false,
        srcTrack: hit.track.id,
      };
      this.canvas.setPointerCapture(e.pointerId);
    } else {
      // pe undă sau într-o zonă fără clip: click = mută cursorul, tras = selecție de timp pe pistele peste care treci
      this.selectedClip = onWave ? hit.clip.id : null;
      const t = this.timeAt(x);
      const ext = e.shiftKey && this.sel;
      const anchor = e.shiftKey ? (this.sel ? (Math.abs(t - this.sel[0]) > Math.abs(t - this.sel[1]) ? this.sel[0] : this.sel[1]) : this.cursor) : t;
      const from = hit.track ? hit.trackIndex : null;
      this.drag = { mode: 'range', anchor, x0: x, moved: e.shiftKey, from: ext && this.selTracks ? this.selTrackRange() : from };
      if (e.shiftKey) {
        this.sel = [Math.min(anchor, t), Math.max(anchor, t)];
        if (!ext) this.selTracks = from == null ? null : [hit.track.id];
      } else this.seek(t, true);
      this.canvas.setPointerCapture(e.pointerId);
    }
    this.draw();
  }

  /** Prima pistă a selecției (indexul), ca Shift+click să extindă de acolo. */
  selTrackRange() {
    const ids = this.selTracks || [];
    const idx = this.project.tracks.findIndex((t) => ids.includes(t.id));
    return idx < 0 ? null : idx;
  }

  onPointerMove(e) {
    const { x, y } = this.localPos(e);
    if (!this.drag) {
      const hit = this.hitTest(x, y);
      const onFade = hit.clip && (hit.mode === 'fadein' || hit.mode === 'fadeout');
      const eh = onFade ? null : this.clipEnvHit(x, y);
      if (eh) {
        this.canvas.style.cursor = eh.kind === 'line' ? 'copy' : eh.kind === 'edge' ? 'ns-resize' : 'move';
        return;
      }
      const cursors = { move: 'grab', trimL: 'ew-resize', trimR: 'ew-resize', fadein: 'nesw-resize', fadeout: 'nwse-resize', locked: 'not-allowed' };
      // pe undă: cursor de text (selectezi); pe bara clipului: mâna (muți); blocat: interzis
      this.canvas.style.cursor = hit.clip ? ((hit.mode === 'move' || hit.mode === 'locked') && !this.isMoveGrip(hit, y) ? 'text' : cursors[hit.mode]) : 'text';
      const hv = hit.clip ? hit.clip.id : null;
      if ((this.hover && this.hover.clipId) !== hv) {
        this.hover = hv ? { clipId: hv } : null;
        this.invalidate();
      }
      return;
    }
    const d = this.drag;
    if (d.mode === 'cenv') return this.moveClipEnvDrag(d, x, y);
    this.dragEv = e;
    if (d.mode === 'range') {
      if (Math.abs(x - d.x0) > 3) d.moved = true;
      if (!d.moved) return;
      // la margine (sau dincolo de ea) vederea curge singură, și cu mouse-ul nemișcat (edgescroll.js)
      this.edge.update(x);
      const t = this.timeAt(x);
      this.sel = [Math.min(d.anchor, t), Math.max(d.anchor, t)];
      if (d.from == null) this.selTracks = null;
      else {
        const to = clamp(this.trackIndexAt(y), 0, this.project.tracks.length - 1);
        this.selTracks = this.project.tracks.slice(Math.min(d.from, to), Math.max(d.from, to) + 1).map((tr) => tr.id);
      }
      this.cursor = this.sel[0];
      if (!this.player.playing) this.playStart = this.cursor;
      this.draw();
      return;
    }
    const found = findClip(this.project, d.clipId);
    if (!found) return;
    const { clip } = found;
    // cât s-a mișcat mouse-ul + cât a curs vederea între timp (la margini)
    const dt = (x - d.x0) / this.pps + (this.scrollX - (d.sx0 ?? this.scrollX));
    if (Math.abs(x - d.x0) > 2 || Math.abs(y - d.y0) > 2) d.changed = true;
    if (!d.changed) return;
    if (d.mode === 'move' || d.mode === 'trimL' || d.mode === 'trimR' || d.mode === 'fadein' || d.mode === 'fadeout') this.edge.update(x);
    const o = d.orig;
    const srcDur = sourceDuration(this.project, clip.sourceId) || o.offset + o.duration;
    if (d.mode === 'move') {
      this.canvas.style.cursor = 'grabbing';
      clip.start = this.snapTime(Math.max(0, o.start + dt), clip);
      // un clip dintr-un grup (1.19): tot grupul se mută cu el, fiecare pe pista lui
      if (d.group) {
        let move = clip.start - o.start;
        for (const g of d.group) move = Math.max(move, -g.start); // nimic înainte de 0
        clip.start = o.start + move;
        for (const g of d.group) {
          const m = findClip(this.project, g.id);
          if (m) m.clip.start = g.start + move;
        }
        if (this.autoXfade) applyAutoCrossfades(this.project);
        this.draw();
        return;
      }
      // mutare pe altă pistă
      const ti = clamp(this.trackIndexAt(y), 0, this.project.tracks.length - 1);
      const target = this.project.tracks[ti];
      if (target && target !== found.track && !isBus(target)) {
        found.track.clips.splice(found.track.clips.indexOf(clip), 1);
        target.clips.push(clip);
        this.selectTrack(target.id);
      }
    } else if (d.mode === 'trimL') {
      // în buclă (1.19) clipul se poate lungi și la stânga cât vrei: se schimbă doar faza buclei
      const L = loopLenOf(clip);
      const minD = L ? -Infinity : -o.offset;
      let delta = clamp(dt, minD, o.duration - MIN_CLIP);
      if (o.start + delta < 0) delta = -o.start;
      const snapped = this.snapTime(o.start + delta, clip, true);
      delta = clamp(snapped - o.start, minD, o.duration - MIN_CLIP);
      clip.start = o.start + delta;
      clip.duration = o.duration - delta;
      if (L) {
        clip.loopPhase = o.loopPhase;
        advanceClipHead(clip, delta);
      } else clip.offset = o.offset + delta;
      this.fixFades(clip);
    } else if (d.mode === 'trimR') {
      const end = this.snapTime(o.start + o.duration + dt, clip, true);
      // în buclă, marginea din dreapta se trage oricât: bucata se repetă (cel mult o oră)
      clip.duration = clamp(end - o.start, MIN_CLIP, loopLenOf(clip) ? 3600 : srcDur - o.offset);
      this.fixFades(clip);
    } else if (d.mode === 'fadein') {
      const r = this.clipRect(clip, 0);
      clip.fadeIn = clamp((x - r.x) / this.pps, 0, clip.duration - clip.fadeOut);
      markManualFade(clip, 'in');
    } else if (d.mode === 'fadeout') {
      const r = this.clipRect(clip, 0);
      clip.fadeOut = clamp((r.x + r.w - x) / this.pps, 0, clip.duration - clip.fadeIn);
      markManualFade(clip, 'out');
    }
    // crossfade-ul automat se vede chiar în timp ce tragi clipul peste altul
    if ((d.mode === 'move' || d.mode === 'trimL' || d.mode === 'trimR') && this.autoXfade) applyAutoCrossfades(this.project);
    this.draw();
  }

  async onPointerUp(e) {
    const d = this.drag;
    this.drag = null;
    this.dragEv = null;
    this.edge.stop();
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignorat */
    }
    if (!d) return;
    if (d.mode === 'cenv') {
      this.envLabel = null;
      const f = findClip(this.project, d.clipId);
      if (f) this.setClipEnv(f.clip, d.kind, normalizeClipEnv(envOf(f.clip, d.kind), d.kind));
      // doar un click pe un punct, fără mișcare: nimic schimbat (commit nu pune nimic în istoric)
      if (d.changed || d.removed) {
        this.commit(d.before);
        await this.restartIfPlaying();
      }
      this.draw();
      return;
    }
    if (d.mode === 'range') {
      if (!d.moved) {
        this.sel = null;
        this.selTracks = null;
      } else if (this.player.playing) await this.seek(this.sel[0], true);
      this.draw();
      return;
    }
    this.canvas.style.cursor = d.right ? 'default' : 'grab';
    if (d.right) {
      // click dreapta fără tragere: abia acum meniul (pe Linux evenimentul vine la apăsare, pe Windows la ridicare)
      if (!d.changed && this.menuHold) {
        const m = this.menuHold;
        this.menuHold = null;
        this.onContextMenu(m, true);
      }
      if (d.changed) this.menuBlockUntil = performance.now() + 400;
    }
    if (d.changed) {
      this.commit(d.before);
      await this.restartIfPlaying();
    }
    this.draw();
  }

  fixFades(clip) {
    clip.fadeIn = clamp(clip.fadeIn, 0, clip.duration);
    clip.fadeOut = clamp(clip.fadeOut, 0, clip.duration - clip.fadeIn);
  }

  /** Lipește clipul de capetele altor clipuri, de cursor și de 0 (la mai puțin de 8 pixeli). */
  snapTime(t, clip, edgeOnly = false) {
    const thr = SNAP_PX / this.pps;
    const points = [0, this.cursor];
    for (const tr of this.project.tracks)
      for (const c of tr.clips) {
        if (c === clip) continue;
        points.push(c.start, c.start + c.duration);
      }
    let best = t;
    let bestD = thr;
    const cands = edgeOnly ? [0] : [0, clip.duration];
    // prinderea de bătăi (1.22): cea mai apropiată bătaie de începutul (și de capătul) clipului
    if (getSettings().snapBeats) {
      const tp = tempoOf(this.project);
      for (const off of cands) points.push(snapToBeat(tp, t + off));
    }
    for (const p of points)
      for (const off of cands) {
        const dd = Math.abs(t + off - p);
        if (dd < bestD) {
          bestD = dd;
          best = p - off;
        }
      }
    return Math.max(0, best);
  }

  onRulerDown(e) {
    const r = this.rulerCanvas.getBoundingClientRect();
    let last = null;
    const edge = this.edgeScroller(() => last && move(last));
    const move = (ev) => {
      last = ev;
      edge.update(ev.clientX - r.left);
      this.cursor = this.timeAt(ev.clientX - r.left);
      if (!this.player.playing) this.playStart = this.cursor;
      this.draw();
    };
    this.seek(this.timeAt(e.clientX - r.left), true);
    const up = () => {
      edge.stop();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (this.player.playing) this.seek(this.cursor, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  onDoubleClick(e) {
    const { x, y } = this.localPos(e);
    const eh = this.clipEnvHit(x, y);
    if (eh) {
      // dublu-click pe un punct = îl șterge (și tras afară din clip)
      if (eh.kind === 'point') this.deleteClipEnvPoint(eh.clip, eh.env, eh.index);
      return;
    }
    const hit = this.hitTest(x, y);
    if (hit.clip) this.openClipInEditor(hit.clip);
  }

  onContextMenu(e, held = false) {
    if (e.preventDefault) e.preventDefault();
    if (!held) {
      // click dreapta tras = mutare (vezi onPointerDown): meniul așteaptă să vedem dacă mouse-ul se mișcă
      if (this.drag && this.drag.right) {
        this.menuHold = { clientX: e.clientX, clientY: e.clientY };
        return;
      }
      if (this.menuBlockUntil && performance.now() < this.menuBlockUntil) return;
    }
    const { x, y } = this.localPos(e);
    const eh = this.clipEnvHit(x, y);
    if (eh) {
      const c = eh.clip;
      const vol = eh.env !== 'pan';
      showMenu(e.clientX, e.clientY, [
        { heading: vol ? _t('Linia verde: volumul clipului') : _t('Linia albastră: panoramarea clipului') },
        { help: 'menu-env-point', label: _t('Șterge punctul'), disabled: eh.kind !== 'point', action: () => this.deleteClipEnvPoint(c, eh.env, eh.index) },
        vol
          ? { help: 'menu-env-clear', label: _t('Șterge toate punctele (înapoi la 100%)'), disabled: !hasClipVol(c), action: () => this.clearClipEnv(c.id, 'vol') }
          : { help: 'menu-env-clear', label: _t('Șterge toate punctele (înapoi la centru)'), disabled: !hasClipPan(c), action: () => this.clearClipEnv(c.id, 'pan') },
        { help: 'menu-mt-spline', label: `${c.envSpline ? '● ' : ''}${_t('Linii rotunjite (spline)')}`, action: () => this.toggleSpline(c.id) },
      ]);
      return;
    }
    const hit = this.hitTest(x, y);
    if (!hit.clip) {
      // loc gol (1.18): inserezi timp liniștit aici, pe toate pistele (ca „Insert/Delete Time” din Cool Edit Pro)
      const t = this.timeAt(x);
      showMenu(e.clientX, e.clientY, [
        { id: 'mt-insert-time', label: _t("Inserează timp (liniște) la {0}…", formatTime(t)), action: () => this.insertTimeDialog(t) },
        { id: 'mt-delete-time', label: _t('Taie selecția și închide golul (Shift+D)'), disabled: !this.sel, action: () => this.deleteSelected(true) },
        { sep: true },
        { id: 'mt-bounce', label: _t('Bounce: mixul pistelor pe o pistă nouă…'), action: () => this.bounceDialog() },
        { id: 'mt-add-bus', label: _t('Bus nou (efecte comune pentru mai multe piste)'), action: () => this.toggleFxPanel(this.addBus().id) },
      ]);
      return;
    }
    this.selectedClip = hit.clip.id;
    this.draw();
    const clip = hit.clip;
    const t = this.timeAt(x);
    showMenu(e.clientX, e.clientY, [
      { id: 'mt-clip-mute', label: `${clip.muted ? '● ' : ''}${_t('Fără sunet (clipul)')}`, action: () => this.toggleClipFlag(clip.id, 'muted') },
      { id: 'mt-clip-loop', label: `${loopLenOf(clip) ? '● ' : ''}${_t('Repetă în buclă (trage marginea din dreapta)')}`, disabled: !!clip.locked, action: () => this.toggleClipLoop(clip.id) },
      clip.group
        ? { id: 'mt-ungroup', label: _t("Desparte grupul ({0} clipuri)", this.groupMates(clip).length + 1), key: 'Ctrl+Shift+G', action: () => this.ungroupClips(clip.id) }
        : { id: 'mt-group', label: this.multiClips.size >= 2 ? _t("Grupează clipurile selectate ({0})", this.multiClips.size) : _t('Grupează (selectează întâi mai multe cu Ctrl + click)'), key: 'Ctrl+G', disabled: this.multiClips.size < 2, action: () => this.groupClips() },
      { id: 'mt-clip-lock', label: clip.locked ? _t('🔒 Deblochează (se poate muta)') : _t('Blochează pe loc (nu se mai mută)'), action: () => this.toggleClipFlag(clip.id, 'locked') },
      { sep: true },
      { help: 'menu-mt-split', label: _t('Taie aici'), disabled: !!clip.locked, action: () => this.splitClipAt(clip.id, t) },
      { help: 'menu-mt-gain', label: _t('Volumul clipului (%)…'), action: () => this.clipGainDialog(clip.id) },
      { help: 'menu-mt-normalize', label: _t('Normalizează clipul…'), key: 'N', action: () => this.normalizeClipDialog(clip.id) },
      {
        label: _t('Curba fade in'),
        help: 'menu-mt-fadein-group',
        submenu: CURVES.map((c) => ({ id: `mt-fadein-${c}`, label: `${(clip.fadeInCurve || 'lin') === c ? '● ' : ''}${curveLabel(c, 'in')}`, action: () => this.setFadeCurve(clip.id, 'in', c) })),
      },
      {
        label: _t('Curba fade out'),
        help: 'menu-mt-fadeout-group',
        submenu: CURVES.map((c) => ({ id: `mt-fadeout-${c}`, label: `${(clip.fadeOutCurve || 'lin') === c ? '● ' : ''}${curveLabel(c, 'out')}`, action: () => this.setFadeCurve(clip.id, 'out', c) })),
      },
      { help: 'menu-mt-nofade', label: _t('Fără fade-uri'), action: () => this.mutateClip(clip.id, (c) => ((c.fadeIn = 0), (c.fadeOut = 0))) },
      { sep: true },
      { help: 'menu-mt-spline', label: `${clip.envSpline ? '● ' : ''}${_t('Linii rotunjite (spline)')}`, action: () => this.toggleSpline(clip.id) },
      { help: 'menu-mt-clear-vol', label: _t('Volumul desenat: înapoi la 100%'), disabled: !hasClipVol(clip), action: () => this.clearClipEnv(clip.id, 'vol') },
      { help: 'menu-mt-clear-pan', label: _t('Panoramarea desenată: înapoi la centru'), disabled: !hasClipPan(clip), action: () => this.clearClipEnv(clip.id, 'pan') },
      { sep: true },
      { help: 'menu-mt-open-editor', label: _t('Deschide în Editor'), action: () => this.openClipInEditor(clip) },
      { sep: true },
      { help: 'menu-mt-delete', label: clip.group ? _t("Șterge grupul ({0} clipuri)", this.groupMates(clip).length + 1) : _t('Șterge clipul'), danger: true, action: () => this.deleteClip(clip.id) },
    ]);
  }

  /** Click pe un marker: cursorul la el (redarea continuă de acolo); la o zonă se selectează zona. */
  goMarker(m, edge = 'start') {
    const t = edge === 'end' && isRegion(m) ? m.end : m.pos;
    const vis = this.viewW / this.pps;
    const range = isRegion(m) && edge === 'start' ? [m.pos, m.end] : [t, t];
    if (range[0] < this.scrollX || range[1] > this.scrollX + vis) this.scrollX = Math.max(0, range[0] - vis * 0.1);
    this.selTracks = null; // zona unui marker: peste toate pistele
    if (isRegion(m) && edge === 'start') {
      this.sel = [m.pos, m.end];
      this.seek(m.pos, true);
    } else {
      this.sel = null;
      this.seek(t, true);
    }
    this.draw();
  }


  selectTrack(id) {
    this.selectedTrack = id;
    for (const x of this.headers.children) x.classList.toggle('selected', x.dataset.track === id);
  }

  // ---------------------------------------------------------------- editare
  /** Undele clipurilor în culoarea pistei (Setări → Aspect). */
  get trackWave() {
    return document.documentElement.dataset.clips === 'track'; // pus de applyTheme (se vede și în previzualizare)
  }

  get autoXfade() {
    return getSettings().autoCrossfade !== false;
  }

  commit(before, markDirty = true) {
    // după orice schimbare (mutare, ștergere, lipire, înregistrare): crossfade-urile automate la zi
    if (this.autoXfade) applyAutoCrossfades(this.project);
    if (before === snapshotTracks(this.project)) return;
    this.undoStack.push(before);
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    if (markDirty) this.setDirty(true);
    else this.setDirty(true);
  }

  setDirty(v) {
    this.dirty = v;
    this.app.updateTitle();
    if (this.app.organizer) this.app.organizer.sync();
  }

  // ---------------------------------------------------------------- bara din stânga (1.14)
  /** Pune un fișier din proiect pe o pistă: trackIndex null = pista selectată, -1 = pistă nouă; time null = la cursor. */
  placeSource(sourceId, trackIndex = null, time = null) {
    const source = this.project.sources.get(sourceId);
    if (!source || !source.buffer) return toast(_t('Fișierul lipsește de pe disc.'), 'error');
    const before = snapshotTracks(this.project);
    source.hidden = false;
    let track = trackIndex === -1 ? null : trackIndex != null ? this.project.tracks[trackIndex] : this.project.tracks.find((t) => t.id === this.selectedTrack);
    if (isBus(track)) track = null; // pe un bus nu se pun clipuri (1.21): pistă nouă
    if (!track) {
      track = createTrack(this.project, platform.stripExt(source.name));
      this.project.tracks.push(track);
    }
    const clip = createClip(source, time != null ? Math.max(0, time) : this.cursor);
    clip.name = platform.stripExt(source.name);
    track.clips.push(clip);
    this.selectedClip = clip.id;
    this.selectedTrack = track.id;
    this.commit(before);
    this.renderHeaders();
    if (projectDuration(this.project) * this.pps > this.viewW * 1.5 || this.project.tracks.length === 1) this.fit();
    this.restartIfPlaying();
    this.draw();
    return clip;
  }

  /** Scoate un fișier din proiect (și clipurile lui, după confirmare). Fișierul de pe disc nu se atinge. */
  async removeSource(sourceId) {
    const source = this.project.sources.get(sourceId);
    if (!source) return;
    let uses = 0;
    for (const t of this.project.tracks) for (const c of t.clips) if (c.sourceId === sourceId) uses++;
    if (uses && !(await Organizer.confirmRemove(source.name, uses))) return;
    const before = snapshotTracks(this.project);
    for (const t of this.project.tracks) t.clips = t.clips.filter((c) => c.sourceId !== sourceId);
    source.hidden = true; // rămâne în memorie: Ctrl+Z aduce clipurile (și fișierul) înapoi
    if (uses) this.commit(before);
    else this.setDirty(true);
    this.restartIfPlaying();
    this.renderHeaders();
    this.draw();
  }

  /** Tragerea unui rând din bara din stânga peste piste. */
  onSourceDragOver(e) {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes(PLUGIN_MIME)) return this.onPluginDragOver(e);
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes(SOURCE_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const t = this.dropTarget(e.clientX, e.clientY);
    const dur = this.dragSource ? this.dragSource.dur : 2;
    this.dropGhost = { trackIndex: t.trackIndex != null ? t.trackIndex : null, time: t.time != null ? Math.max(0, t.time) : this.cursor, dur };
    this.draw();
  }

  /** Un plugin tras din fila „Pluginuri” peste o pistă: pista se evidențiază (ca la alegerea ei). */
  onPluginDragOver(e) {
    const t = this.dropTarget(e.clientX, e.clientY);
    const track = t.trackIndex != null ? this.project.tracks[t.trackIndex] : null;
    if (!track) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (this.selectedTrack !== track.id) {
      this.selectedTrack = track.id;
      this.renderHeaders();
    }
  }

  onSourceDrop(e) {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes(PLUGIN_MIME)) {
      e.preventDefault();
      e.stopPropagation();
      const t = this.dropTarget(e.clientX, e.clientY);
      const track = t.trackIndex != null ? this.project.tracks[t.trackIndex] : null;
      const id = e.dataTransfer.getData(PLUGIN_MIME);
      if (track && id) this.addPluginToTrack(track, id);
      return;
    }
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes(SOURCE_MIME)) return;
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData(SOURCE_MIME);
    const g = this.dropGhost;
    this.endSourceDrag();
    if (id && g) this.placeSource(id, g.trackIndex == null ? -1 : g.trackIndex, g.time);
  }

  endSourceDrag() {
    this.dragSource = null;
    if (this.dropGhost) {
      this.dropGhost = null;
      this.draw();
    }
  }

  undo() {
    if (!this.undoStack.length) return toast(_t('Nimic de anulat.'));
    this.redoStack.push(snapshotTracks(this.project));
    restoreTracks(this.project, this.undoStack.pop());
    this.afterStructureChange();
  }

  redo() {
    if (!this.redoStack.length) return toast(_t('Nimic de refăcut.'));
    this.undoStack.push(snapshotTracks(this.project));
    restoreTracks(this.project, this.redoStack.pop());
    this.afterStructureChange();
  }

  afterStructureChange() {
    if (this.selectedClip && !findClip(this.project, this.selectedClip)) this.selectedClip = null;
    // Ctrl+Z / Ctrl+Y pe instrumentele unui fișier MIDI (1.32): sunetul lui se calculează din nou
    const redo = [...this.project.sources.values()].filter((x) => x.needsRender && isMidiSource(x));
    if (redo.length)
      (async () => {
        for (const x of redo) await renderSource(this.project, x).catch(() => {});
        this.afterMidiChange();
      })();
    this.setDirty(true);
    this.renderHeaders();
    this.renderFxPanel();
    this.player.refreshMix();
    this.restartIfPlaying();
    this.draw();
  }

  /** Înainte de un export: pistele MIDI care cântă printr-un aparat nu se aud în el (1.32). */
  warnMidiOut() {
    const t = this.project.tracks.filter((x) => x.midiOut && trackMidiSources(this.project, x).length);
    if (t.length) toast(_t('Pista „{0}” cântă printr-un aparat MIDI, deci nu se aude în export. Alege „Sintetizatorul din program” pe pistă ca s-o pui în export.', t.map((x) => x.name).join('”, „')), 'info', 9000);
  }

  /** După ce s-au schimbat instrumentele sau ieșirea unei piste MIDI (1.32). */
  afterMidiChange() {
    this.renderHeaders();
    this.player.refreshMix();
    this.restartIfPlaying();
    this.draw();
  }

  mutateClip(id, fn) {
    const f = findClip(this.project, id);
    if (!f) return;
    const before = snapshotTracks(this.project);
    fn(f.clip, f.track);
    this.commit(before);
    this.restartIfPlaying();
    this.draw();
  }

  /** Curba unui fade; dacă clipul nu are încă fade-ul respectiv, îi punem unul de 2 secunde. */
  setFadeCurve(id, dir, curve) {
    this.mutateClip(id, (c) => {
      if (dir === 'in') {
        c.fadeInCurve = curve;
        markManualFade(c, 'in');
        if (!c.fadeIn) c.fadeIn = Math.min(2, Math.max(0, c.duration - c.fadeOut) / 2);
      } else {
        c.fadeOutCurve = curve;
        markManualFade(c, 'out');
        if (!c.fadeOut) c.fadeOut = Math.min(2, Math.max(0, c.duration - c.fadeIn) / 2);
      }
    });
    toast(_t("Curba fade {0}: „{1}”.", dir === 'in' ? 'in' : 'out', curveLabel(curve, dir)), 'ok', 2200);
  }

  splitClipAt(id, t) {
    const f = findClip(this.project, id);
    if (!f) return false;
    const before = snapshotTracks(this.project);
    const right = splitClip(f.track, f.clip, t);
    if (!right) return false;
    this.commit(before);
    this.selectedClip = right.id;
    this.restartIfPlaying();
    this.draw();
    return true;
  }

  splitAtCursor() {
    const t = this.playhead;
    if (this.selectedClip) {
      if (!this.splitClipAt(this.selectedClip, t)) toast(_t('Pune cursorul în interiorul clipului selectat.'));
      return;
    }
    const before = snapshotTracks(this.project);
    let n = 0;
    for (const track of this.project.tracks)
      for (const clip of [...track.clips]) if (splitClip(track, clip, t)) n++;
    if (n) {
      this.commit(before);
      this.restartIfPlaying();
      this.draw();
    } else toast(_t('Nu e niciun clip sub cursor.'));
  }

  /** Clipurile din același grup (1.19), fără clipul dat. */
  groupMates(clip) {
    if (!clip || !clip.group) return [];
    const out = [];
    for (const t of this.project.tracks) for (const c of t.clips) if (c !== clip && c.group === clip.group) out.push(c);
    return out;
  }

  deleteClip(id) {
    const f = findClip(this.project, id);
    if (!f) return;
    const before = snapshotTracks(this.project);
    // un clip dintr-un grup: se șterge tot grupul (ca în Cool Edit Pro)
    const all = [f.clip, ...this.groupMates(f.clip)];
    for (const t of this.project.tracks) t.clips = t.clips.filter((c) => !all.includes(c));
    if (all.length > 1) toast(_t("Am șters grupul ({0} clipuri). Ctrl+Z îl aduce înapoi.", all.length), 'info', 4000);
    if (all.some((c) => c.id === this.selectedClip)) this.selectedClip = null;
    this.multiClips.clear();
    this.commit(before);
    this.restartIfPlaying();
    this.draw();
  }

  /** Bucla clipului (1.19): pornită, clipul se repetă când îi tragi marginea din dreapta. */
  toggleClipLoop(id) {
    const f = findClip(this.project, id);
    if (!f) return;
    const srcDur = sourceDuration(this.project, f.clip.sourceId) || f.clip.offset + f.clip.duration;
    const on = !loopLenOf(f.clip);
    this.mutateClip(id, (c) => setClipLoop(c, on, srcDur));
    toast(on ? _t('Clipul e în buclă: trage-i marginea din dreapta și se repetă cât vrei (bun pentru un fond muzical).') : _t('Bucla e oprită: clipul trece o singură dată prin sunet.'), 'info', 5000);
  }

  /** Grupează clipurile selectate cu Ctrl + click (1.19, ca „Group Blocks”): se mută și se șterg împreună. */
  groupClips() {
    const ids = [...this.multiClips].filter((id) => findClip(this.project, id));
    if (ids.length < 2) return toast(_t('Selectează întâi cel puțin două clipuri: Ctrl + click pe fiecare.'));
    const before = snapshotTracks(this.project);
    const g = uid('g');
    for (const id of ids) findClip(this.project, id).clip.group = g;
    this.multiClips.clear();
    this.commit(before);
    this.draw();
    toast(_t("Am grupat {0} clipuri: se mută și se șterg împreună. Click dreapta → „Desparte grupul”.", ids.length), 'ok', 4500);
  }

  ungroupClips(id = this.selectedClip) {
    const f = id && findClip(this.project, id);
    if (!f || !f.clip.group) return toast(_t('Clipul ales nu e într-un grup.'));
    const before = snapshotTracks(this.project);
    const g = f.clip.group;
    for (const t of this.project.tracks) for (const c of t.clips) if (c.group === g) delete c.group;
    this.commit(before);
    this.draw();
    toast(_t('Grupul e desfăcut: fiecare clip se mută singur.'), 'info', 3000);
  }

  /** Fără sunet / blocat pe loc (1.18), cu Ctrl+Z. */
  toggleClipFlag(id, flag) {
    this.mutateClip(id, (c) => {
      if (c[flag]) delete c[flag];
      else c[flag] = true;
    });
    const f = findClip(this.project, id);
    if (f) toast(flag === 'muted' ? (f.clip.muted ? _t('Clipul nu se mai aude (nici la export). Click dreapta → „Fără sunet” îl pornește la loc.') : _t('Clipul se aude din nou.')) : f.clip.locked ? _t('Clipul e blocat pe loc: nu se mai mută și nu se scurtează din greșeală.') : _t('Clipul se poate muta din nou.'), 'info', 3500);
  }

  /** Inserează timp liniștit la `t`, pe toate pistele (markerele de după se mută și ele). */
  async insertTimeDialog(t = this.cursor) {
    const input = h('input', { type: 'number', step: '0.1', min: '0.01', max: '3600', value: String(getSettings().insertTimeSeconds || 2), class: 'input', autofocus: true, 'data-role': 'seconds' });
    const v = await modal({
      title: _t('Inserează timp'),
      body: h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, _t('Câte secunde')), input), h('p', { class: 'muted' }, _t("La {0}, pe toate pistele: ce urmează se mută mai încolo, iar un clip care trece peste acel loc se rupe în două. Clipurile blocate rămân pe loc.", formatTime(t)))),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Inserează'), value: () => parseFloat(String(input.value).replace(',', '.')), primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(parseFloat(String(input.value).replace(',', '.')));
      },
    });
    if (v == null || !isFinite(v) || v <= 0) return;
    setSettings({ insertTimeSeconds: v });
    const before = snapshotTracks(this.project);
    insertTime(this.project, t, v, null);
    for (const m of this.project.markers || []) {
      if (m.pos >= t) m.pos += v;
      if (m.end != null && m.end >= t) m.end += v;
    }
    if (this.autoXfade) applyAutoCrossfades(this.project);
    this.commit(before);
    await this.restartIfPlaying();
    this.draw();
    toast(_t("Am inserat {0} de liniște la {1} (Ctrl+Z anulează).", formatTime(v), formatTime(t)), 'ok', 3500);
  }

  /** D: cu o bucată selectată pe undă, o taie (ca în Cool Edit Pro); altfel șterge clipul selectat. */
  deleteSelected(ripple = false) {
    if (this.sel && this.sel[1] - this.sel[0] > 0.001) return this.cutSelection(ripple);
    if (this.selectedClip) this.deleteClip(this.selectedClip);
    else toast(_t('Selectează o bucată (trage cu mouse-ul pe undă) sau un clip (click pe bara lui).'));
  }

  /** Taie selecția din clipurile pistelor selectate; ripple = închide și golul (Shift+D). */
  async cutSelection(ripple = false) {
    if (!this.sel) return;
    const [a, b] = this.sel;
    const before = snapshotTracks(this.project);
    const ids = this.selTracks ? this.selTracks.filter((id) => this.project.tracks.some((t) => t.id === id)) : null;
    const res = cutRange(this.project, a, b, ids, { ripple });
    if (!res.cut) return toast(_t('În selecție nu e nicio bucată de clip pe pistele alese.'));
    if (this.autoXfade) applyAutoCrossfades(this.project);
    if (this.selectedClip && !findClip(this.project, this.selectedClip)) this.selectedClip = null;
    this.commit(before);
    this.sel = null;
    this.selTracks = null;
    this.cursor = a;
    this.playStart = a;
    const names = res.tracks.map((t) => `„${t.name}”`).join(', ');
    toast(ripple ? _t("Am tăiat {0} din {1} și am închis golul (Ctrl+Z anulează).", formatTime(b - a), names) : _t("Am tăiat {0} din {1} (Ctrl+Z anulează). Shift+D taie și închide golul.", formatTime(b - a), names), 'ok', 4500);
    await this.restartIfPlaying();
    this.draw();
  }

  async clipGainDialog(id) {
    const f = findClip(this.project, id);
    if (!f) return;
    const input = h('input', { type: 'number', step: '1', min: '0', max: '1000', value: String(dbToPct(f.clip.gainDb)), class: 'input', autofocus: true, 'data-role': 'clip-gain' });
    const v = await modal({
      title: _t('Volumul clipului'),
      body: h('div', { class: 'form' }, h('label', { class: 'field' }, h('span', {}, _t('Volum (%)')), input), h('p', { class: 'muted' }, _t('Ridică sau coboară doar acest clip. 100% = neschimbat, 200% = dublu, 50% = la jumătate. Fișierul nu se modifică.'))),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Aplică'), value: () => parseFloat(input.value), primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(parseFloat(input.value));
      },
    });
    if (v == null || !isFinite(v) || v < 0) return;
    this.mutateClip(id, (c) => (c.gainDb = clamp(pctToDb(v), -120, 20)));
  }

  /** Normalizează un clip fără să schimbe fișierul: îi reglează câștigul ca vârful să ajungă la procentul ales. */
  async normalizeClipDialog(id = this.selectedClip) {
    const f = id && findClip(this.project, id);
    if (!f) return toast(_t('Selectează întâi un clip (click pe el).'));
    const src = this.project.sources.get(f.clip.sourceId);
    if (!src || !src.buffer) return toast(_t('Fișierul acestui clip lipsește.'), 'error');
    const s = getSettings();
    const saved = (s.fx && s.fx.normalize && s.fx.normalize.percent) || 98;
    const input = h('input', { type: 'number', step: '1', min: '1', max: '200', value: String(saved), class: 'input', autofocus: true, 'data-role': 'percent' });
    const v = await modal({
      title: _t('Normalizează clipul'),
      body: h(
        'div',
        { class: 'form' },
        h('label', { class: 'field' }, h('span', {}, _t('Normalizează la (%)')), input),
        h('p', { class: 'muted' }, _t('Ridică sau coboară clipul ca cel mai puternic sunet al lui să ajungă la procentul ales (până la 200%; peste 100% vârfurile pot distorsiona la export). Fișierul nu se modifică, se schimbă doar volumul clipului.')),
      ),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Aplică'), value: () => parseFloat(input.value), primary: true },
      ],
      onKey: (e, close) => {
        if (e.key === 'Enter') close(parseFloat(input.value));
      },
    });
    if (v == null || !isFinite(v) || v <= 0) return;
    const sr = src.buffer.sampleRate;
    const a = Math.max(0, Math.round(f.clip.offset * sr));
    const b = Math.min(src.buffer.length, Math.round((f.clip.offset + f.clip.duration) * sr));
    let pk = 0;
    for (const ch of src.buffer.channels) for (let i = a; i < b; i++) {
      const x = Math.abs(ch[i]);
      if (x > pk) pk = x;
    }
    if (pk <= 0) return toast(_t('Clipul e complet liniștit.'));
    const pct = Math.min(200, v);
    setSettings({ fx: { ...(s.fx || {}), normalize: { ...((s.fx && s.fx.normalize) || {}), percent: pct } } });
    const db = clamp(20 * Math.log10(pct / 100 / pk), -40, 20);
    this.mutateClip(f.clip.id, (c) => (c.gainDb = Math.round(db * 10) / 10));
    toast(_t("Clip normalizat la {0}% (volumul clipului: {1}%).{2}", pct, dbToPct(db), pct > 100 ? _t(' Atenție: peste 100% vârfurile pot distorsiona la export.') : ''), pct > 100 ? 'info' : 'ok', pct > 100 ? 6000 : 3800);
  }

  addTrack(name) {
    const before = snapshotTracks(this.project);
    const t = createTrack(this.project, name);
    this.project.tracks.push(t);
    this.commit(before);
    this.renderHeaders();
    this.draw();
    return t;
  }

  async deleteTrack(track) {
    if (track.clips.length && !(await confirmBox(_t('Ștergi pista?'), _t("Pista „{0}” are {1} clip(uri). Le ștergi și pe ele? (Poți anula cu Ctrl+Z.)", track.name, track.clips.length), _t('Șterge'), _t('Renunță'), true))) return;
    const before = snapshotTracks(this.project);
    this.project.tracks.splice(this.project.tracks.indexOf(track), 1);
    if (isBus(track)) {
      // pistele care ieșeau în bus ies iar în Master; trimiterile spre el dispar (Ctrl+Z aduce tot înapoi)
      for (const t of this.project.tracks) {
        if (t.out === track.id) delete t.out;
        if (Array.isArray(t.sends)) {
          t.sends = t.sends.filter((x) => x.bus !== track.id);
          if (!t.sends.length) delete t.sends;
        }
      }
    }
    if (this.fxPanelTrack === track.id) this.fxPanelTrack = null;
    this.commit(before);
    this.renderHeaders();
    this.renderFxPanel();
    this.restartIfPlaying();
    this.draw();
  }

  /** Un bus nou (1.21), la sfârșitul listei de piste. */
  addBus() {
    const before = snapshotTracks(this.project);
    const b = createBus(this.project);
    this.project.tracks.push(b);
    this.commit(before);
    this.renderHeaders();
    this.draw();
    return b;
  }

  // ---------------------------------------------------------------- import
  async importDialog() {
    const files = await platform.pickAudioFiles(true);
    if (files.length) await this.importFiles(files);
  }

  /** files: [{name, path, data}]; opts: {trackIndex, time} pentru drag & drop */
  async importFiles(files, opts = {}) {
    // filmele (1.30): primul cu imagine devine filmul proiectului (cu sunetul pe o pistă); restul merg ca până acum
    const films = [];
    for (const f of files) {
      if (!isVideoName(f.name)) continue;
      try {
        if (await probeVideo(new Blob([f.data]))) films.push(f);
      } catch {
        /* nu e film: se încearcă drept fișier audio */
      }
    }
    // fișierele MIDI (1.32): fiecare pe pista lui, cântat prin sintetizatorul din program
    const mids = files.filter((f) => isMidiName(f.name));
    if (mids.length) {
      files = files.filter((f) => !mids.includes(f));
      const before = snapshotTracks(this.project);
      const at = opts.time != null ? opts.time : this.cursor;
      const added = [];
      for (const f of mids) {
        const t = await addMidiFile(this, f, at);
        if (t) added.push(t);
      }
      if (added.length) {
        this.commit(before);
        this.renderHeaders();
        this.player.refreshMix();
        await this.restartIfPlaying();
        this.draw();
        const src = trackMidiSources(this.project, added[0])[0];
        toast(added.length === 1 ? _t('MIDI adăugat: „{0}” ({1}, {2}). „Canale…” de pe pistă schimbă instrumentele.', src.name, midiSummary(src), formatTime(src.midi.duration)) : _t('Am adăugat {0} fișiere MIDI.', added.length), 'ok', 7000);
      }
      if (!files.length) return added.length;
    }
    if (films.length) {
      files = files.filter((f) => !films.includes(f));
      if (films.length > 1) toast(_t('Un proiect are un singur film: îl pun doar pe „{0}”.', films[0].name), 'info', 6000);
      await this.video.addFilm(films[0], { at: opts.time != null ? opts.time : null });
      if (!files.length) return 0;
    }
    const pb = files.length > 1 || files.some((f) => f.data.byteLength > 30e6) ? progressBox(_t('Import audio')) : null;
    const before = snapshotTracks(this.project);
    let added = 0;
    const start = opts.time != null ? opts.time : this.cursor;
    let batch = null; // „La fel pentru toate fișierele de acum” (1.29)
    try {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        if (pb) {
          if (pb.signal.aborted) break;
          pb.set(i / files.length, _t("Citesc „{0}”…", f.name));
        }
        let buffer;
        const fileInfo = audioFileInfo(f.data, f.path || f.name); // pentru „Salvează” din Editor (formatul de pe disc)
        // alt format decât proiectul (1.29, ca „Convert Sample Type” din Cool Edit Pro): întrebăm cum se convertește
        const pr = this.project.sampleRate;
        let conv = null;
        if (fileInfo.rate && fileInfo.rate !== pr && getSettings().mtConvertAsk !== false) {
          if (pb) pb.close();
          conv = batch || (await convertDialog({ name: f.name, rate: fileInfo.rate, channels: fileInfo.channels, bits: fileInfo.bits }, pr));
          if (!conv) continue; // Renunță: fișierul nu se pune
          if (conv.all) batch = conv;
          setSettings({ mtConvert: { quality: conv.quality, mono: conv.mono } });
        }
        try {
          if (conv && conv.quality === 'best') {
            const raw = await decodeAtRate(f.data, fileInfo.rate);
            const chs = raw.sampleRate === pr ? raw.channels : resampleAll(raw.channels, raw.sampleRate, pr);
            buffer = { sampleRate: pr, length: chs[0].length, channels: chs };
          } else buffer = await decodeAudio(f.data);
          if (conv && buffer.channels.length === 1 && conv.mono !== 'center') buffer = { ...buffer, channels: placeMono(buffer.channels, conv.mono) };
        } catch {
          toast(_t("Nu pot deschide „{0}”: formatul nu e suportat sau fișierul e deteriorat.", f.name), 'error', 6000);
          continue;
        }
        // același fișier, deja în proiect: nu-l mai adaug a doua oară în bara din stânga
        const known = f.path ? [...this.project.sources.values()].find((x) => x.path === f.path && x.buffer) : null;
        const source = known || { id: uid('s'), name: f.name, path: f.path, buffer, peaks: null, fileInfo };
        if (!known) source.peaks = new PeakCache(buffer);
        source.hidden = false;
        if (f.path) addRecent('recentAudio', f.path, f.name);
        this.project.sources.set(source.id, source);
        if (opts.binOnly) {
          added++;
          continue;
        }
        let track = null;
        if (opts.trackIndex != null && i === 0) track = this.project.tracks[opts.trackIndex] || null;
        if (isBus(track)) track = null;
        if (!track) {
          track = createTrack(this.project, platform.stripExt(f.name));
          this.project.tracks.push(track);
        }
        const clip = createClip(source, start);
        clip.name = platform.stripExt(f.name);
        track.clips.push(clip);
        this.selectedClip = clip.id;
        added++;
      }
    } finally {
      if (pb) pb.close();
    }
    if (added && opts.binOnly) {
      this.setDirty(true);
      toast(added === 1 ? _t('Am adăugat 1 fișier în proiect: îl găsești în stânga și îl tragi pe o pistă.') : _t("Am adăugat {0} fișiere în proiect: le găsești în stânga și le tragi pe piste.", added), 'ok', 4000);
      return;
    }
    if (added) {
      this.commit(before);
      this.renderHeaders();
      if (projectDuration(this.project) * this.pps > this.viewW * 1.5 || this.project.tracks.length === added) this.fit();
      this.restartIfPlaying();
      this.draw();
      toast(added === 1 ? _t('Am adăugat 1 fișier.') : _t("Am adăugat {0} fișiere.", added), 'ok');
    }
  }

  /** Locul (pistă, timp) unde au fost lăsate fișierele trase cu mouse-ul. */
  dropTarget(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    if (!this.project.tracks.length || clientX < r.left) return {};
    const y = clientY - r.top;
    const ti = this.trackIndexAt(y);
    return { trackIndex: ti >= 0 && ti < this.project.tracks.length ? ti : null, time: this.timeAt(clientX - r.left) };
  }

  /** Adaugă o sursă venită din Editor, pe o pistă nouă, la cursor. */
  addSourceAsNewTrack(source, name) {
    const before = snapshotTracks(this.project);
    source.id = source.id || uid('s');
    if (!source.peaks) source.peaks = new PeakCache(source.buffer);
    this.project.sources.set(source.id, source);
    const track = createTrack(this.project, name);
    const clip = createClip(source, this.cursor);
    clip.name = name;
    track.clips.push(clip);
    this.project.tracks.push(track);
    this.selectedClip = clip.id;
    this.commit(before);
    this.renderHeaders();
    this.draw();
  }

  /**
   * „Asamblează înregistrarea” (1.42): proiect nou cu pista „Vorbire” (bucățile din brut) și pista „Cântări” (cortina,
   * cântarea din mijloc, cântarea de final, cu fade doar la începutul cântărilor), după planul din audio/assemble.js.
   * false = a renunțat (proiectul de acum avea modificări nesalvate).
   */
  async assembleShow({ speech, music, plan }) {
    if (!(await this.confirmDiscard())) return false;
    this.stop(false);
    this.project = createProject(speech.buffer.sampleRate);
    this.video.reset();
    this.cursor = 0;
    this.playStart = 0;
    this.scrollX = 0;
    this.selectedClip = null;
    this.undoStack = [];
    this.redoStack = [];
    const add = (s) => {
      const src = { id: uid('s'), name: s.name, path: s.path || null, buffer: s.buffer, peaks: new PeakCache(s.buffer), fileInfo: s.fileInfo || null };
      this.project.sources.set(src.id, src);
      if (src.path) addRecent('recentAudio', src.path, src.name);
      return src;
    };
    const sp = add(speech);
    const voice = createTrack(this.project, _t('Vorbire'));
    plan.speech.forEach((p, i) => {
      const c = createClip(sp, p.start);
      c.offset = p.offset;
      c.duration = p.duration;
      c.name = plan.speech.length > 1 ? `${platform.stripExt(speech.name)} (${i + 1})` : platform.stripExt(speech.name);
      voice.clips.push(c);
    });
    this.project.tracks.push(voice);
    const songs = createTrack(this.project, _t('Cântări'));
    for (const m of plan.music) {
      const s = music[m.key];
      if (!s) continue;
      const c = createClip(add(s), m.start);
      c.fadeIn = m.fadeIn;
      c.name = platform.stripExt(s.name);
      songs.clips.push(c);
    }
    this.project.tracks.push(songs);
    this.setDirty(true);
    this.renderHeaders();
    this.fit();
    this.draw();
    return true;
  }

  openClipInEditor(clip) {
    const src = this.project.sources.get(clip.sourceId);
    if (!src || !src.buffer) return toast(_t('Fișierul acestui clip lipsește.'), 'error');
    const sr = src.buffer.sampleRate;
    // Se deschide tot fișierul, cu partea folosită în clip deja selectată.
    this.app.openInEditor({
      // sunetul unui film (1.30) se deschide ca fișier nou (Salvează întreabă unde), ca filmul să nu fie suprascris
      name: src.fromVideo || isMidiSource(src) ? `${platform.stripExt(src.name)}.wav` : src.name,
      path: src.fromVideo || isMidiSource(src) ? null : src.path,
      buffer: src.buffer,
      fileInfo: src.fileInfo || null,
      select: [Math.round(clip.offset * sr), Math.round((clip.offset + clip.duration) * sr)],
      // 1.51 (ca în Cool Edit Pro): ce modifici în Editor ajunge și în clipurile din Multitrack
      link: { project: this.project, sourceId: clip.sourceId },
    });
  }

  /**
   * Sunetul unui fișier din proiect s-a schimbat în Editor (1.51, ca în Cool Edit Pro: clipul și fișierul din Editor
   * sunt același sunet). `link` = {project, sourceId}; `edit` (opțional) spune ce bucată s-a schimbat: {a, b, len}
   * (cadre: [a, b) a devenit lungă de `len`) sau {trim: [a, b]}. Clipurile care foloseau tot fișierul îl folosesc tot;
   * celorlalte li se mută începutul și sfârșitul odată cu sunetul (sau doar se scurtează, dacă nu se știe ce s-a
   * schimbat, de ex. la Ctrl+Z). Întoarce true dacă a schimbat ceva.
   */
  sourceEdited(link, oldBuf, newBuf, edit = null) {
    if (!link || !this.project || link.project !== this.project || !newBuf) return false;
    const src = this.project.sources.get(link.sourceId);
    if (!src || src.buffer === newBuf) return false;
    const before = oldBuf || src.buffer;
    const srOld = before.sampleRate;
    const sr = newBuf.sampleRate;
    const oldSec = before.length / srOld;
    const newSec = newBuf.length / sr;
    src.buffer = newBuf;
    src.peaks = null; // se face din nou la desen
    if (this.project.fxCache) this.project.fxCache.clear(); // sunetul pregătit cu efectele pistelor, din nou
    const map = (t) => {
      if (!edit) return Math.min(t, newSec);
      if (edit.trim) return Math.max(0, Math.min(newSec, t - edit.trim[0] / sr));
      const a = edit.a / sr;
      const b = edit.b / sr;
      const len = edit.len / sr;
      if (t <= a) return t;
      if (t >= b) return Math.min(newSec, t + len - (b - a));
      return Math.min(a + len, t); // în bucata schimbată: cel mult până la capătul ei
    };
    for (const t of this.project.tracks) {
      for (const c of t.clips || []) {
        if (c.sourceId !== link.sourceId) continue;
        const whole = c.offset < 1e-6 && Math.abs(c.duration - oldSec) < 2 / srOld;
        if (whole) {
          c.duration = newSec;
        } else {
          const s0 = map(c.offset);
          const s1 = map(c.offset + c.duration);
          c.offset = s0;
          c.duration = Math.max(1 / sr, s1 - s0);
        }
        c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
        c.fadeOut = Math.min(c.fadeOut || 0, c.duration - (c.fadeIn || 0));
      }
    }
    this.setDirty(true);
    if (this.root && this.root.isConnected) this.draw();
    return true;
  }

  // ---------------------------------------------------------------- proiecte
  async confirmDiscard() {
    if (!this.dirty) return true;
    const v = await modal({
      title: _t('Modificări nesalvate'),
      body: h('p', {}, _t('Proiectul are modificări nesalvate. Ce faci cu ele?')),
      buttons: [
        { label: _t('Renunță'), value: 'cancel' },
        { label: _t('Nu salva'), value: 'discard', danger: true },
        { label: _t('Salvează'), value: 'save', primary: true },
      ],
    });
    if (v === 'save') return !!(await this.saveProject(false));
    return v === 'discard';
  }

  async newProject() {
    if (!(await this.confirmDiscard())) return;
    this.stop(false);
    this.project = createProject(projectSampleRate());
    this.video.reset();
    this.cursor = 0;
    this.playStart = 0;
    this.scrollX = 0;
    this.pps = 40;
    this.selectedClip = null;
    this.undoStack = [];
    this.redoStack = [];
    this.setDirty(false);
    this.renderHeaders();
    this.draw();
  }

  async saveProject(saveAs, { silent = false } = {}) {
    const p = this.project;
    if (!p.tracks.length && !p.video && ![...p.sources.values()].some((x) => !x.hidden && x.path)) {
      toast(_t('Proiectul e gol: importă întâi ceva.'));
      return null;
    }
    const orphans = [];
    for (const t of p.tracks) for (const c of t.clips) {
      const s = p.sources.get(c.sourceId);
      if (s && !s.path && platform.isDesktop) orphans.push(s.name);
    }
    if (orphans.length) {
      if (!silent || !this.orphanHinted) toast(_t('Unele clipuri vin din Editor fără să fi fost salvate ca fișier. Salvează-le întâi din Editor.'), 'error', 7000);
      if (silent) this.orphanHinted = true;
      return null;
    }
    const savedPath = await platform.saveProjectFile(
      (path) => serializeProject(p, path ? (abs) => platform.relativePath(platform.dirname(path), abs) : null),
      p.filePath,
      p.name === _t('Proiect nou') ? _t('Proiect') : p.name,
      saveAs,
    );
    if (!savedPath) return null;
    if (savedPath !== 'download') {
      p.filePath = savedPath;
      p.name = platform.stripExt(platform.basename(savedPath));
      addRecent('recentProjects', savedPath, platform.basename(savedPath));
    }
    this.setDirty(false);
    if (!silent) toast(_t('Proiect salvat.'), 'ok');
    return savedPath;
  }

  /** preset = {path, text} când proiectul vine din lista de recente. */
  async openProject(preset = null) {
    if (!(await this.confirmDiscard())) return;
    const file = preset || (await platform.openProjectFile());
    if (!file) return;
    let data;
    try {
      data = parseProjectFile(file.text);
    } catch (e) {
      toast(e.message || _t('Nu pot citi proiectul.'), 'error', 6000);
      return;
    }
    this.stop(false);
    const project = createProject(projectSampleRate());
    project.name = data.name || (file.path ? platform.stripExt(platform.basename(file.path)) : _t('Proiect'));
    project.filePath = file.path || null;
    if (file.path) addRecent('recentProjects', file.path, platform.basename(file.path));
    project.tracks = data.tracks;
    // 1.16: linia de volum de pe pistă (proiectele vechi) trece pe clipurile de sub ea, cu același sunet
    const moved = migrateTrackEnvelopes(project, envGainAt);
    if (moved) setTimeout(() => toast(_t("Volumul desenat al pistelor a trecut pe clipuri ({0}), ca în Cool Edit Pro.", moved), 'info', 6000), 600);
    if (data.tempo && typeof data.tempo === 'object') project.tempo = tempoOf({ tempo: data.tempo }); // 1.22
    project.markers = sortMarkers((Array.isArray(data.markers) ? data.markers : []).filter((m) => m && isFinite(m.pos)).map((m) => ({ id: m.id || `m${Math.random().toString(36).slice(2)}`, pos: Math.max(0, +m.pos), end: isFinite(m.end) && m.end > m.pos ? +m.end : null, name: String(m.name || 'Marker') })));
    const pb = progressBox(_t('Deschid proiectul'));
    const missing = [];
    try {
      const srcs = data.sources || [];
      for (let i = 0; i < srcs.length; i++) {
        const s = srcs[i];
        pb.set(i / Math.max(1, srcs.length), _t("Încarc „{0}”…", s.name));
        const candidates = [];
        if (file.path && s.relPath) candidates.push(platform.resolvePath(platform.dirname(file.path), s.relPath));
        if (s.path) candidates.push(s.path);
        let path = null;
        for (const c of candidates) if (await platform.fileExists(c)) {
          path = c;
          break;
        }
        let source = { id: s.id, name: s.name, path: path || s.path, buffer: null, peaks: null, ...(s.fromVideo ? { fromVideo: true } : {}), ...(s.kind === 'midi' ? { kind: 'midi', savedMidi: s.midi } : {}) };
        if (path && s.kind === 'midi') {
          // fișier MIDI (1.32): notele citite din nou, cântate cu instrumentele salvate în proiect
          try {
            source = await loadMidiSource(project, { ...s, path }, await platform.readFile(path), s.midi);
          } catch {
            source.kind = 'midi';
            missing.push(source);
          }
        } else if (path) {
          try {
            const data = await platform.readFile(path);
            source.fileInfo = audioFileInfo(data, path);
            source.buffer = await decodeAudio(data);
            source.peaks = new PeakCache(source.buffer);
          } catch {
            missing.push(source);
          }
        } else missing.push(source);
        project.sources.set(source.id, source);
      }
    } finally {
      pb.close();
    }
    let relinked = false;
    for (const src of missing) {
      const go = await confirmBox(_t('Fișier lipsă'), _t("Nu găsesc „{0}” ({1}). Vrei să-l cauți tu?", src.name, src.path || _t('fără cale')), _t('Caută…'), _t('Sari peste'));
      if (!go) continue;
      const [f] = await platform.pickAudioFiles(false);
      if (!f) continue;
      try {
        if (src.kind === 'midi') {
          // fișierul MIDI găsit în altă parte (1.32): citit și cântat din nou, cu instrumentele salvate
          project.sources.set(src.id, await loadMidiSource(project, { ...src, path: f.path, name: f.name }, f.data, src.savedMidi));
          relinked = true;
          continue;
        }
        src.fileInfo = audioFileInfo(f.data, f.path || f.name);
        src.buffer = await decodeAudio(f.data);
        src.peaks = new PeakCache(src.buffer);
        src.path = f.path;
        src.name = f.name;
        relinked = true;
      } catch {
        toast(_t("Nu pot deschide „{0}”.", f.name), 'error');
      }
    }
    this.project = project;
    // filmul (1.30): căutat lângă proiect, apoi la calea lui; dacă lipsește, fila Video are „Caută filmul…”
    this.video.reset();
    if (data.video && typeof data.video === 'object' && data.video.name) {
      const pb2 = progressBox(_t('Deschid proiectul'));
      pb2.set(0.9, _t("Încarc filmul „{0}”…", data.video.name));
      let found = false;
      try {
        found = await this.video.restore(data.video, file.path);
      } finally {
        pb2.close();
      }
      if (!found) setTimeout(() => toast(_t('Nu găsesc filmul „{0}”. În fila Video poți să-l cauți.', data.video.name), 'error', 8000), 300);
    }
    this.cursor = 0;
    this.playStart = 0;
    this.selectedClip = null;
    this.undoStack = [];
    this.redoStack = [];
    this.renderHeaders();
    this.fit();
    // dacă ai găsit tu fișiere mutate, proiectul trebuie salvat ca să țină minte noile locuri
    this.setDirty(relinked);
    const stillMissing = [...project.sources.values()].filter((s) => !s.buffer).length;
    if (stillMissing) toast(_t("{0} fișier(e) lipsă: clipurile lor sunt marcate cu roșu și nu se aud.", stillMissing), 'error', 7000);
    else toast(_t('Proiect deschis.'), 'ok');
  }

  // ---------------------------------------------------------------- export
  /** Mixdown în Editor: mixul (sau selecția) devine un fișier nou, nesalvat, în Editor. */
  /**
   * „Bounce” (1.19, ca în Cool Edit Pro): mixul pistelor alese (sau doar al selecției de timp) devine un clip pe o pistă
   * nouă, scris pe disc lângă înregistrări; pistele folosite pot rămâne fără sunet (M), ca să nu se audă de două ori.
   */
  async bounceDialog() {
    this.warnMidiOut();
    const p = this.project;
    const tracks = p.tracks.filter((t) => t.clips.length && !isBus(t));
    if (!tracks.length) return toast(_t('Nu e nimic de mixat încă.'));
    if (this.player.playing) this.stop(false);
    const anySolo = p.tracks.some((t) => t.solo);
    const boxes = tracks.map((t) => h('input', { type: 'checkbox', checked: (anySolo ? t.solo : !t.mute) || null, 'data-track': t.id }));
    const hasSel = this.sel && this.sel[1] - this.sel[0] > 0.01;
    const onlySel = h('input', { type: 'checkbox', checked: hasSel || null, disabled: !hasSel || null, 'data-role': 'bounce-sel' });
    const muteSrc = h('input', { type: 'checkbox', checked: true, 'data-role': 'bounce-mute' });
    const v = await modal({
      title: _t('Bounce: mixul pe o pistă nouă'),
      body: h(
        'div',
        { class: 'form' },
        h('p', { class: 'muted' }, _t('Pistele bifate se mixează (cu volumul, panoramarea, liniile și egalizatorul lor) într-un singur clip, pe o pistă nouă. Bun ca să „îngheți” un fond muzical făcut din mai multe bucăți.')),
        ...tracks.map((t, i) => h('label', { class: 'check' }, boxes[i], h('span', {}, t.name))),
        h('label', { class: 'check' }, onlySel, h('span', {}, hasSel ? _t("Doar selecția de timp ({0} – {1})", formatTime(this.sel[0]), formatTime(this.sel[1])) : _t('Doar selecția de timp (nu ai selectat nimic)'))),
        h('label', { class: 'check' }, muteSrc, h('span', {}, _t('Pistele folosite rămân fără sunet (M), ca să nu se audă de două ori'))),
      ),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Bounce'), value: 'ok', primary: true },
      ],
    });
    if (v !== 'ok') return;
    const chosen = tracks.filter((_, i) => boxes[i].checked);
    if (!chosen.length) return toast(_t('Bifează cel puțin o pistă.'));
    if (!(await this.ensureFx())) return;
    const dur = projectDuration(p);
    const range = onlySel.checked && hasSel ? [this.sel[0], Math.min(this.sel[1], dur)] : [0, dur];
    // bus-urile merg și ele (1.21), ca pistele trimise acolo să sune cu efectele bus-ului
    const sub = { ...p, tracks: [...chosen.map((t) => ({ ...t, mute: false, solo: false })), ...p.tracks.filter(isBus)] };
    const sr = p.sampleRate;
    const pb = delayedProgress(_t('Bounce'));
    let res;
    try {
      res = await mixdownProject(sub, { masterDb: 0, range, signal: pb.signal, onProgress: (f) => pb.set(f, _t('Mixez pistele…')) });
    } catch (e) {
      pb.close();
      if (e && e.name === 'AbortError') return toast(_t('Bounce anulat.'));
      return toast(_t("Bounce-ul a eșuat: {0}", (e && e.message) || e), 'error', 8000);
    }
    pb.close();
    if (res.peak <= 0) return toast(_t('Mixul pistelor alese e complet liniștit.'), 'error', 5000);
    const len = res.channels[0].length;
    const buffer = { sampleRate: sr, length: len, channels: res.channels };
    // pe disc (WAV 24 de biți, în folderul înregistrărilor), ca proiectul să se poată redeschide
    let path = null;
    try {
      const dir = p.filePath ? platform.joinPath(platform.dirname(p.filePath), _t('Inregistrari')) : await platform.recordingsDefaultDir();
      const sink = await platform.recordingSink(dir, `Bounce-${fileStamp()}`, 2, sr, 24);
      if (sink) {
        const STEP = 65536;
        for (let i = 0; i < len; i += STEP) await sink.write(floatToPcm(res.channels, Math.min(STEP, len - i), 24, 1, i));
        await sink.close();
        path = sink.path;
      }
    } catch (e) {
      toast(_t("Nu am putut scrie fișierul pe disc ({0}); bounce-ul e doar în proiect.", (e && e.message) || e), 'error', 8000);
    }
    const before = snapshotTracks(p);
    const name = path ? platform.basename(path) : 'Bounce.wav';
    const source = { id: uid('s'), name, path, buffer, peaks: new PeakCache(buffer) };
    p.sources.set(source.id, source);
    const n = p.tracks.filter((t) => /^Bounce/.test(t.name)).length + 1;
    const track = createTrack(p, `Bounce ${n}`);
    const clip = createClip(source, range[0]);
    clip.name = platform.stripExt(name);
    track.clips.push(clip);
    const last = Math.max(...chosen.map((t) => p.tracks.indexOf(t)));
    p.tracks.splice(last + 1, 0, track);
    if (muteSrc.checked) for (const t of chosen) t.mute = true;
    this.selectedClip = clip.id;
    this.commit(before);
    this.renderHeaders();
    this.draw();
    if (path) addRecent('recentAudio', path, name);
    toast(res.peak > 1 ? _t("Bounce gata, dar mixul trece de 100% (vârf {0}%): coboară volumul clipului nou.", Math.round(res.peak * 100)) : _t("Bounce gata: „{0}” ({1}) pe o pistă nouă{2}.", track.name, formatTime(len / sr), muteSrc.checked ? _t('; pistele folosite sunt acum fără sunet (M)') : ''), res.peak > 1 ? 'error' : 'ok', 7000);
  }

  async mixdownToEditor() {
    this.warnMidiOut();
    if (!(await this.ensureFx())) return;
    const p = this.project;
    const dur = projectDuration(p);
    if (!p.tracks.some((t) => t.clips.length) || dur <= 0) return toast(_t('Nu e nimic de mixat încă.'));
    if (this.player.playing) this.stop(false);
    const range = this.sel && this.sel[1] - this.sel[0] > 0.01 ? [this.sel[0], Math.min(this.sel[1], dur)] : [0, dur];
    const sr = p.sampleRate;
    const pb = delayedProgress(_t('Mixdown în Editor'));
    let res;
    try {
      res = await mixdownProject(p, { masterDb: this.player.masterDb, range, signal: pb.signal, onProgress: (f) => pb.set(f, _t('Mixez pistele…')) });
    } catch (e) {
      if (e && e.name === 'AbortError') return toast(_t('Mixdown anulat.'));
      return toast(_t("Mixdown-ul a eșuat: {0}", (e && e.message) || e), 'error', 8000);
    } finally {
      pb.close();
    }
    if (res.peak <= 0) return toast(_t('Mixul e complet liniștit (verifică Mute/Solo).'), 'error', 6000);
    // markerele din zona mixată vin și ele, în Editor
    const a = range[0];
    const len = res.channels[0].length;
    const markers = (p.markers || [])
      .filter((m) => m.pos >= a - 1e-6 && m.pos - a <= len / sr)
      .map((m) => ({ ...m, pos: Math.round((m.pos - a) * sr), end: m.end != null ? Math.min(len, Math.round((m.end - a) * sr)) : m.end }));
    const base = p.name === _t('Proiect nou') ? 'Mix' : p.name;
    const partial = range[0] > 0 || range[1] < dur - 1e-6;
    const ed = this.app.editor;
    ed.newDoc({ sampleRate: sr, length: len, channels: res.channels }, `${base}${partial ? '-selectie' : ''}-mixdown`, null, markers);
    ed.dirty = true;
    ed.updateState();
    this.app.showView('editor');
    this.app.updateTitle();
    if (res.peak > 1) toast(_t("Mixul trece peste 100% (vârf {0}%) și s-ar auzi distorsionat la salvare. Apasă N (Normalizează) înainte să-l salvezi.", Math.round(res.peak * 100)), 'error', 9000);
    else toast(_t("Mixdown gata: {0}, fișier nou (nesalvat) în Editor. Pistele au rămas neschimbate.", formatTime(len / sr, false)), 'ok', 5000);
  }

  async exportMix() {
    this.warnMidiOut();
    if (!(await this.ensureFx())) return;
    const p = this.project;
    const dur = projectDuration(p);
    if (!p.tracks.some((t) => t.clips.length) || dur <= 0) {
      toast(_t('Nu e nimic de exportat încă.'));
      return;
    }
    if (this.player.playing) this.stop(false);
    const opts = await exportDialog({ duration: dur, sampleRate: p.sampleRate, channels: 2, selection: this.sel });
    if (!opts) return;
    const range = opts.onlySel && this.sel ? [this.sel[0], Math.min(this.sel[1], dur)] : null;
    let pb = progressBox('Export');
    let gain = 1;
    try {
      const peak = await analyzeProject(p, { masterDb: this.player.masterDb, range, signal: pb.signal, onProgress: async (f) => pb.set(f * 0.25, _t('Analizez nivelul mixului…')) });
      pb.close();
      pb = null;
      if (peak <= 0) {
        toast(_t('Mixul e complet liniștit (verifică Mute/Solo).'), 'error', 6000);
        return;
      }
      if (opts.normalize) gain = opts.normalizePercent / 100 / peak;
      else if (peak > 1) {
        const over = 20 * Math.log10(peak);
        const v = await modal({
          title: _t('Atenție: distorsiune'),
          body: h('p', {}, _t("Mixajul depășește 0 dB cu {0} dB și s-ar auzi distorsionat. Îl cobor automat la −1 dB?", over.toFixed(1))),
          buttons: [
            { label: _t('Renunță'), value: null },
            { label: _t('Exportă așa'), value: 'asis' },
            { label: _t('Da, coboară'), value: 'fix', primary: true },
          ],
        });
        if (!v) return;
        if (v === 'fix') gain = NORMALIZE_TARGET / peak;
      }
      const ext = FORMATS[opts.format].ext;
      const base = p.name === _t('Proiect nou') ? 'Mix' : p.name;
      const sink = await platform.createSink(`${base}${range ? '-selectie' : ''}.${ext}`, opts.format);
      if (!sink) return;
      pb = progressBox('Export');
      try {
        await writeProject(p, {
          format: opts.format,
          bits: opts.bits,
          kbps: opts.kbps,
          rate: opts.rate,
          dither: opts.dither,
          gain,
          masterDb: this.player.masterDb,
          range,
          sink,
          signal: pb.signal,
          onProgress: (f) => pb.set(f, progressLabel(opts.format)),
        });
      } catch (e) {
        await sink.abort();
        throw e;
      }
      toast(_t("Gata! Am exportat {0}.", platform.savedText(sink.path)), 'ok', 6000);
      if (opts.format !== 'wav' && (p.markers || []).length) toast(_t('Markerele rămân în proiect; în fișier se păstrează doar la WAV.'), 'info', 6000);
    } catch (e) {
      if (e && e.name === 'AbortError') toast(_t('Export anulat.'));
      else toast(_t("Exportul a eșuat: {0}", (e && e.message) || e), 'error', 8000);
    } finally {
      if (pb) pb.close();
    }
  }

  // ---------------------------------------------------------------- tastatură
  onKey(e) {
    const k = e.key;
    const id = actionFor(e, 'multitrack'); // tastele se pot schimba din Setări → Scurtături
    if (this.rec) {
      e.preventDefault(); // în timpul înregistrării, celelalte taste nu fac nimic
      if (id === 'pause') this.togglePause();
      else if (k === ' ' || k === 'Escape' || id === 'record') this.stopRecording();
      return;
    }
    if (!id) {
      if (k === 'Escape') {
        this.selectedClip = null;
        this.sel = null;
        this.selTracks = null;
        this.draw();
      }
      return;
    }
    e.preventDefault();
    this.runCommand(id);
  }

  /** O comandă după numele ei din `keymap.js` (tastele și meniul de sus, 1.54). Întoarce false dacă acum nu se poate. */
  runCommand(id) {
    if (this.rec) {
      if (id === 'pause') this.togglePause();
      else if (id === 'record' || id === 'play') this.stopRecording();
      else return false;
      return true;
    }
    const run = {
      play: () => this.togglePlay(),
      pause: () => this.togglePause(),
      record: () => this.toggleRecord(),
      undo: () => this.undo(),
      redo: () => this.redo(),
      save: () => this.saveProject(false),
      'mt.saveAs': () => this.saveProject(true),
      open: () => this.openProject(),
      'mt.import': () => this.importDialog(),
      'mt.mixdown': () => this.mixdownToEditor(),
      'mt.export': () => this.exportMix(),
      'mt.addTrack': () => this.addTrack(),
      delete: () => this.deleteSelected(),
      'mt.rippleDelete': () => this.deleteSelected(true),
      'mt.group': () => this.groupClips(),
      'mt.bounce': () => this.bounceDialog(),
      'mt.metronome': () => this.toggleMetronome(),
      'mt.tempo': () => this.openTempoDialog(),
      'mt.ungroup': () => this.ungroupClips(),
      'mt.insertTime': () => this.insertTimeDialog(this.cursor),
      'mt.split': () => this.splitAtCursor(),
      normalize: () => this.normalizeClipDialog(),
      loop: () => this.toggleLoop(),
      speedDown: () => this.app.stepPlaySpeed(-1),
      speedUp: () => this.app.stepPlaySpeed(1),
      zoomSel: () => this.zoomToSelection(),
      markerPrev: () => this.markerLayer.jump(-1, adjacentMarker),
      markerNext: () => this.markerLayer.jump(1, adjacentMarker),
      marker: () => this.markerLayer.addAtCursor(),
      back: () => this.seek(this.playhead - 5, true),
      forward: () => this.seek(this.playhead + 5, true),
      home: () => this.seek(0, true),
      end: () => this.seek(projectDuration(this.project), false),
      zoomIn: () => this.zoom(1.5),
      zoomOut: () => this.zoom(1 / 1.5),
    }[id];
    if (!run) return false;
    run();
    return true;
  }

  onShow() {
    this.draw();
  }
}

// ---------------------------------------------------------------- ajutoare
/** Textul de sub bara de progres, la export. */
export function progressLabel(format) {
  return { mp3: _t('Codez MP3…'), opus: _t('Codez Opus…'), flac: _t('Comprim FLAC…'), aiff: _t('Scriu AIFF…') }[format] || _t('Scriu WAV…');
}

function roundRect(ctx, x, y, w, hh, r) {
  r = Math.min(r, w / 2, hh / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + hh, r);
  ctx.arcTo(x + w, y + hh, x, y + hh, r);
  ctx.arcTo(x, y + hh, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function hexA(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// Fereastra de export e în exportdialog.js (o folosește și Editorul).
export { exportDialog } from './exportdialog.js';

/** Culoarea pistei pentru undă; pe tema deschisă, mai închisă ca să se vadă bine pe fundal alb. */
function trackWaveColor(hex) {
  if (document.documentElement.dataset.mode !== 'light') return hex;
  const n = parseInt(hex.slice(1), 16);
  const k = 0.55;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
  return `rgb(${c.join(',')})`;
}
