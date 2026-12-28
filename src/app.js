// Pornirea programului: antetul cu file (Multitrack / Editor), scurtături, drag & drop, închidere.

import { h, btn, icon, modal, toast, menuIsOpen, initTooltips, fitCanvas, css as cssVar } from './ui/dom.js';
import { CLOCK_TYPES, CLOCK_FONTS, drawClock, clockType, loadClockFonts } from './ui/clocks.js';
import { BTN_PACKS, btnPackKey, btnPackPreview } from './ui/btnpacks.js';
import { WAVE_STYLES, WAVE_STYLE_INFO, waveStyleKey, drawWaveSample } from './ui/wavestyles.js';
import { applyTheme, ACCENTS, BACKGROUNDS, CLASSIC_VARIANTS, MODERN_THEMES, STYLE_THEMES, STYLE_GROUPS, modernTone, themeThumb, PLAIN_COLORS, shrinkPhoto, toHex, cleanWavesOf, shownClock, pickClock } from './ui/theme.js';
import { applyToolbarStyle, customizeToolbar } from './ui/toolbar.js';
import { actionFor, statusHint, ACTIONS } from './keymap.js';
import { shortcutsDialog } from './ui/keysdialog.js';
import { LevelMeter } from './ui/meters.js';
import { BrandMark } from './ui/brandmark.js';
import { MultitrackView } from './ui/multitrack.js';
import { EditorView } from './ui/editor.js';
import { getSettings, setSettings } from './settings.js';
import { mp3Available } from './audio/mp3.js';
import { projectSampleRate, resumeAudio, decodeAudio } from './audio/engine.js';
import { newRecordingDialog, recFormat, formatText } from './ui/formatdialogs.js';
import { MidiController } from './ui/midilearn.js';
import { SyncController } from './ui/sync.js';
import { ShowCleaner } from './ui/showpanel.js';
import { formatTime } from './audio/util.js';
import { recorder } from './audio/recorder.js';
import { TIME_FORMATS } from './audio/timefmt.js';
import { setTimeFormat } from './ui/transport.js';
import { setTempoSource } from './audio/timefmt.js';
import { tempoOf } from './audio/tempo.js';
import { startDevices, refreshDevices, onDevicesChange, chooseDevice, devices, currentOutput, currentInput, autoOutput, autoInput, deviceChoices, deviceName, inputDeviceId, isMonitor, testTone } from './audio/devices.js';
import * as platform from './platform.js';
import { renderPlayback } from './audio/player.js';
import { mixBlock } from './audio/mixer.js';
import { serializeProject, projectDuration, isBus } from './state/project.js';
import { averageSpectrum, SPECTRO_LUT } from './audio/spectrum.js';
import { stereoColumn } from './audio/stereoviews.js';
import { stopRecording as stopScriptRecording } from './ui/scripts.js';
import { SPEEDS, speedLabel, stepSpeed } from './audio/speedplay.js';
import { showMenu } from './ui/dom.js';
import { openTutorial, TutorialAuto, setGuideHooks } from './ui/tutorial.js';
import { setTourHooks } from './ui/tour.js';
import { HelpMode } from './ui/helpmode.js';
import { exampleById, readExample } from './ui/examples.js';
import { Organizer } from './ui/organizer.js';
import { Lv2Plugins } from './ui/lv2fx.js';
import { Updater, updateSettings, updateAvailable } from './ui/updater.js';
import { themeWorkshop } from './ui/themeworkshop.js';
import { MenuBar } from './ui/menubar.js';
import { _t, lang, LANGS } from './i18n.js';

const VERSION = '1.54.0';

class App {
  constructor() {
    // 5 clipboard-uri, ca în Cool Edit: Copiază/Taie pun în cel curent, Lipește ia din el (Alt+1…5 îl alege)
    this.clipboards = [null, null, null, null, null];
    this.clipIndex = 0;
    this.scriptRec = null; // scriptul în curs de înregistrare: {steps, skipped}
    this.active = 'multitrack';
    this.monitoring = false; // indicatoarele arată microfonul
    this.playSpeed = 1; // viteza de redare, comună pentru Editor și Multitrack (nu se ține minte între porniri)
    platform.setLanguage(lang()); // dialogurile sistemului în aceeași limbă cu interfața
    this.multitrack = new MultitrackView(this);
    // „Bare și bătăi” (1.22) folosește tempo-ul proiectului din Multitrack, și în Editor
    setTempoSource(() => tempoOf(this.multitrack.project));
    this.editor = new EditorView(this);
    this.tutorialAuto = new TutorialAuto(this); // ghidul cu poze, primele porniri (1.13.2)
    // „Ce face?” (1.37): Shift+F1, apoi orice buton; ghidul îl pornește, deschide exemple și face turul pe program
    this.helpMode = new HelpMode(this);
    setGuideHooks({
      openExample: (id) => this.openExample(id),
      helpMode: () => this.helpMode.start(),
      prepareTour: (spec) => this.prepareTour(spec),
    });
    // turul pe program (1.38): arată fila cerută din bara din stânga și panoul de efecte al primei piste
    setTourHooks({
      orgTab: (id) => {
        const o = this.organizer;
        if (!o) return;
        if (!o.state.open) o.setOpen(true);
        if (o.state.tab !== id) o.setTab(id, false);
      },
      trackPanel: () => {
        const mt = this.multitrack;
        const t = mt.project.tracks.find((x) => !isBus(x));
        if (t && mt.fxPanelTrack !== t.id) mt.toggleFxPanel(t.id);
      },
      // fereastra Ducking a turului: o deschide pe prima pistă (nume) sau o închide (null) — doar pe ea, nicio altă fereastră
      dialog: (name) => {
        const open = document.querySelector('.duck-modal');
        if (name === 'duck' && !open) {
          const mt = this.multitrack;
          const t = mt.project.tracks.find((x) => !isBus(x));
          if (t) mt.duckDialog(t);
        } else if (name !== 'duck' && open) {
          const no = open.querySelector('[data-value="null"]');
          if (no) no.click();
        }
      },
    });
    this.clean = new ShowCleaner(this); // curățarea emisiunii (1.34): fila „Emisiune” din Editor
    // pluginurile LV2 (1.36, varianta C): căutate în spate, puse printre efecte, cu fila lor în bara din stânga
    this.lv2 = new Lv2Plugins({
      groupOf: () => _t('Pluginuri LV2'),
      onChange: () => {
        // sunetul pregătit al pistelor cu pluginuri se reface (poate a fost făcut înainte să fie găsite)
        const pr = this.multitrack && this.multitrack.project;
        if (pr && pr.fxCache) pr.fxCache.clear();
        if (this.organizer) this.organizer.pluginsChanged();
      },
    });
    this.organizer = new Organizer(this); // bara din stânga: Fișiere / Efecte / Favorite (1.14)
    this.midi = new MidiController(this); // controlerul USB / MIDI (1.31)
    this.sync = new SyncController(this); // sincronizarea MTC / MMC cu alte aparate (1.33)
    this.updater = new Updater(this); // actualizarea de pe GitHub (1.45)
    applyTheme(); // aspectul ales (temă, culoare, fundal), înainte de primul desen
    applyToolbarStyle(); // cum arată butoanele din bare (iconiță + text, etichete, doar iconițe)
    this.build();
    this.bindGlobal();
    initTooltips(); // explicațiile butoanelor, deasupra lor (nu sub cursor)
    window.addEventListener('themechange', () => {
      this.multitrack.draw();
      this.editor.draw();
      this.meter.draw();
    });
    // după ce se încarcă fontul, redesenez textele de pe canvas (riglă, titluri de clipuri)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => window.dispatchEvent(new CustomEvent('themechange')));
    this.showView(getSettings().startView === 'multitrack' ? 'multitrack' : 'editor');
    this.updateTitle();
    this.startAutosave();
    this.checkRecovery();
    this.updater.startup(); // la fiecare pornire: e o versiune nouă? (se oprește din Setări)
    // aparatele audio (1.17): le recunoaște, trece singur pe cele conectate acum, anunță schimbările
    onDevicesChange((r) => this.onDevices(r));
    startDevices();
    this.midi.init(); // controlerul MIDI (1.31): legat dacă e conectat; altfel doar lumina din bara de jos
  }

  // ---------------------------------------------------------------- aparatele audio (1.17)
  /** Căștile / boxele și microfonul folosite acum, în explicația butonului din antet. */
  updateDeviceTip() {
    if (!this.devBtn) return;
    const tip = _t("Aparate audio · Sunetul iese pe: {0} · Înregistrez de pe: {1}", deviceName(currentOutput().device, 'output'), deviceName(currentInput().device, 'input'));
    this.devBtn.dataset.tip = tip;
    this.devBtn.setAttribute('aria-label', tip);
  }

  async onDevices(r) {
    this.updateDeviceTip();
    if (r.initial) return; // la pornire: fără mesaje (se trece în liniște pe ce e conectat)
    if (r.outChanged) toast(_t("🎧 Sunetul iese acum pe „{0}”.", deviceName(r.output, 'output')), 'info', 5000);
    if (r.inChanged) {
      if (recorder.recording) {
        toast(_t("🎙 „{0}” e gata; îl folosesc după ce oprești înregistrarea de acum.", deviceName(r.input, 'input')), 'info', 6000);
        return;
      }
      if (recorder.isOpen) {
        recorder.close();
        this.meter.setInput(null);
        if (this.monitoring) {
          try {
            await recorder.open(inputDeviceId());
            this.meter.setInput(recorder.analysers);
          } catch {
            this.monitoring = false;
          }
        }
      }
      toast(_t("🎙 Înregistrez acum de pe „{0}”.", deviceName(r.input, 'input')), 'info', 5000);
    }
    if (!r.chosen && !r.outChanged && !r.inChanged && r.added.length) {
      // un aparat nou, dar alegerea e fixă: doar spune că există
      toast(_t("S-a conectat „{0}”. Îl alegi din butonul cu căști din dreapta sus.", r.added[0].label), 'info', 6000);
    }
  }

  /** Meniul cu aparatele: ieșiri și intrări, „Automat”, „Din sistem” sau un aparat anume. */
  devicesMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    const { inputs, outputs } = devices();
    const ch = deviceChoices();
    const real = (l) => l.filter((d) => d.id !== 'default' && d.id !== 'communications' && d.id);
    const dot = (on) => (on ? '● ' : '');
    const item = (kind, choice, label) => ({ id: `dev-${kind}-${choice}`, label: `${dot((kind === 'output' ? ch.out : ch.in) === choice)}${label}`, action: () => chooseDevice(kind, choice) });
    const section = (kind, list, autoDev) => [
      item(kind, 'auto', _t("Automat: {0}", deviceName(autoDev, kind))),
      item(kind, 'system', kind === 'output' ? _t('Cel ales în sistem (KDE)') : _t('Cel ales în sistem (KDE)')),
      ...real(list).map((d) => item(kind, d.id, isMonitor(d) ? _t("Ce se aude pe calculator ({0})", d.label.replace(/^monitor of /i, '')) : d.label)),
    ];
    showMenu(r.right - 340, r.bottom + 6, [
      { heading: _t('Ieșire: căști, boxe, mixer') },
      ...section('output', outputs, autoOutput()),
      { help: 'menu-dev-test', label: _t('▶ Probează sunetul'), action: () => testTone() },
      { sep: true },
      { heading: _t('Intrare: microfon, mixer') },
      ...section('input', inputs, autoInput()),
      { sep: true },
      { help: 'menu-dev-refresh', label: _t('Caută din nou aparatele'), action: () => refreshDevices() },
    ]);
  }

  // ---------------------------------------------------------------- înregistrarea programată (1.19)
  /**
   * Ca „Timed Record Mode” din Cool Edit Pro: pornește singură la o oră (sau peste câteva minute) și, dacă vrei, se
   * oprește după o durată. Se alege cu click dreapta pe butonul roșu, în Editor sau în Multitrack.
   */
  async timedRecordDialog(view) {
    const hhmm = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    if (this.timedRec) {
      const r = this.timedRec;
      const v = await modal({
        title: _t('Înregistrare programată'),
        body: h('p', {}, r.running ? _t("Înregistrez acum; mă opresc singur la {0}.", hhmm(new Date(r.stopAt))) : _t("Înregistrarea pornește singură la {0} ({1}){2}.", hhmm(new Date(r.startAt)), r.view === this.multitrack ? 'Multitrack' : 'Editor', r.stopAfter ? _t(" și se oprește după {0} minute", Math.round(r.stopAfter / 60000)) : '')),
        buttons: [
          { label: _t('Închide'), value: null },
          { label: r.running ? _t('Nu mă mai opri singur') : _t('Anulează programarea'), value: 'cancel', danger: true },
        ],
      });
      if (v === 'cancel') this.cancelTimedRecord(true);
      return;
    }
    const now = new Date(Date.now() + 5 * 60000);
    const s = getSettings();
    const mode = h('select', { class: 'input', 'data-role': 'timed-mode' }, h('option', { value: 'in' }, _t('Peste câteva minute')), h('option', { value: 'at' }, _t('La o anumită oră')));
    const mins = h('input', { type: 'number', class: 'input mini', min: '0', max: '1440', step: '1', value: String(s.timedInMinutes == null ? 5 : s.timedInMinutes), 'data-role': 'timed-in' });
    const at = h('input', { type: 'time', class: 'input', value: s.timedAt || hhmm(now), 'data-role': 'timed-at' });
    const stop = h('select', { class: 'input', 'data-role': 'timed-stop' }, h('option', { value: 'after', selected: s.timedStop !== 'manual' || null }, _t('După o anumită durată')), h('option', { value: 'manual', selected: s.timedStop === 'manual' || null }, _t('Când apăs Stop')));
    const dur = h('input', { type: 'number', class: 'input mini', min: '1', max: '1440', step: '1', value: String(s.timedMinutes || 60), 'data-role': 'timed-dur' });
    const inRow = h('label', { class: 'field' }, h('span', {}, _t('Peste (minute)')), mins);
    const atRow = h('label', { class: 'field', hidden: true }, h('span', {}, _t('La ora')), at);
    const durRow = h('label', { class: 'field', hidden: s.timedStop === 'manual' || null }, h('span', {}, _t('Cât înregistrez (minute)')), dur);
    mode.addEventListener('change', () => ((inRow.hidden = mode.value !== 'in'), (atRow.hidden = mode.value !== 'at')));
    stop.addEventListener('change', () => (durRow.hidden = stop.value !== 'after'));
    const where = view === this.multitrack ? _t('pe pista pregătită cu R (sau pe una nouă), de la cursor') : _t('în Editor, la cursor (sau într-un fișier nou)');
    // formatul (1.29.1): la ora aleasă nu e nimeni să răspundă la fereastra cu formatul, așa că se folosește cel de acum
    const rf = recFormat(projectSampleRate());
    const ed = this.editor;
    const fmtNow = view === this.multitrack
      ? formatText(this.multitrack.project.sampleRate, rf.channels, rf.bits)
      : ed.buf
        ? formatText(ed.buf.sampleRate, ed.buf.channels.length, ed.doc.fileInfo && ed.doc.fileInfo.bits) + _t(' (ca fișierul deschis)')
        : formatText(rf.rate, rf.channels, rf.bits);
    const v = await modal({
      title: _t('Înregistrare programată'),
      body: h(
        'div',
        { class: 'form' },
        h('label', { class: 'field' }, h('span', {}, _t('Pornește')), mode),
        inRow,
        atRow,
        h('label', { class: 'field' }, h('span', {}, _t('Se oprește')), stop),
        durRow,
        h('p', { class: 'muted' }, _t("Înregistrez {0}. Lasă programul deschis și laptopul pornit (fără somn); microfonul ales e cel din butonul cu căști.", where)),
        h('p', { class: 'muted small', 'data-role': 'timed-format' }, _t('Formatul: {0} (fără întrebare la pornire; îl schimbi din Setări).', fmtNow)),
      ),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('Programează'), value: 'ok', primary: true },
      ],
    });
    if (v !== 'ok') return;
    let startAt;
    if (mode.value === 'at') {
      const [H, M] = String(at.value || '').split(':').map(Number);
      if (!isFinite(H) || !isFinite(M)) return toast(_t('Scrie ora (de exemplu 14:30).'), 'error');
      const d = new Date();
      d.setHours(H, M, 0, 0);
      if (d.getTime() <= Date.now() + 1000) d.setDate(d.getDate() + 1); // ora a trecut azi: mâine
      startAt = d.getTime();
    } else startAt = Date.now() + Math.max(0, parseFloat(mins.value) || 0) * 60000;
    const stopAfter = stop.value === 'after' ? Math.max(1, parseFloat(dur.value) || 60) * 60000 : null;
    setSettings({ timedInMinutes: parseFloat(mins.value) || 0, timedAt: at.value, timedStop: stop.value, timedMinutes: parseFloat(dur.value) || 60 });
    const r = { view, startAt, stopAfter, running: false, timer: 0, stopTimer: 0, stopAt: 0 };
    r.timer = setTimeout(() => this.runTimedRecord(r), Math.max(0, startAt - Date.now()));
    this.timedRec = r;
    this.updateTimedBadge();
    toast(_t("Programat: înregistrarea pornește la {0}{1}.", hhmm(new Date(startAt)), stopAfter ? _t(" și se oprește după {0} minute", Math.round(stopAfter / 60000)) : ''), 'ok', 6000);
  }

  async runTimedRecord(r) {
    if (this.timedRec !== r) return;
    this.showView(r.view === this.multitrack ? 'multitrack' : 'editor');
    if (document.querySelector('.modal-back')) document.querySelectorAll('.modal-back').forEach((m) => m.remove()); // o fereastră uitată deschisă nu oprește înregistrarea
    if (!r.view.rec) await r.view.toggleRecord({ ask: false }); // nu e nimeni să răspundă: formatul salvat (1.29.1)
    if (!r.view.rec) {
      this.timedRec = null;
      this.updateTimedBadge();
      return toast(_t('Înregistrarea programată nu a putut porni (microfonul?).'), 'error', 10000);
    }
    r.running = true;
    // oprită de mână înainte de timp: programarea se încheie
    r.poll = setInterval(() => {
      if (this.timedRec === r && !r.view.rec) this.cancelTimedRecord(false);
    }, 2000);
    if (r.stopAfter) {
      r.stopAt = Date.now() + r.stopAfter;
      r.stopTimer = setTimeout(async () => {
        if (this.timedRec !== r) return;
        clearInterval(r.poll);
        if (r.view.rec) await r.view.stopRecording();
        this.timedRec = null;
        this.updateTimedBadge();
      }, r.stopAfter);
    } else {
      clearInterval(r.poll);
      this.timedRec = null;
    }
    this.updateTimedBadge();
  }

  cancelTimedRecord(say = false) {
    const r = this.timedRec;
    if (!r) return;
    clearTimeout(r.timer);
    clearTimeout(r.stopTimer);
    clearInterval(r.poll);
    this.timedRec = null;
    this.updateTimedBadge();
    if (say) toast(r.running ? _t('Înregistrarea continuă; o oprești tu cu Stop.') : _t('Programarea e anulată.'), 'info', 4000);
  }

  updateTimedBadge() {
    const r = this.timedRec;
    const hhmm = (t) => {
      const d = new Date(t);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    this.timedBadge.hidden = !r;
    if (r) this.timedBadge.textContent = r.running ? _t("⏺ Înregistrez până la {0}", hhmm(r.stopAt)) : _t("⏰ Înregistrare la {0}", hhmm(r.startAt));
  }

  // ---------------------------------------------------------------- viteza de redare
  /** Schimbă viteza (0,5× … 3×); dacă se redă, continuă de unde e, la noua viteză. */
  setPlaySpeed(s, quiet = false) {
    if (!SPEEDS.includes(s) || s === this.playSpeed) return;
    this.playSpeed = s;
    for (const v of [this.editor, this.multitrack]) v.transport.setSpeed(speedLabel(s), s === 1);
    this.editor.applySpeed();
    this.multitrack.applySpeed();
    if (!quiet) toast(s === 1 ? _t('Viteza normală (1×).') : _t("Redare la {0} (tonul vocii rămâne același; fișierul nu se schimbă).", speedLabel(s)), 'info', 2500);
  }

  stepPlaySpeed(dir) {
    this.setPlaySpeed(stepSpeed(this.playSpeed, dir));
  }

  speedMenu(anchor) {
    const r = anchor.getBoundingClientRect();
    showMenu(r.left, r.top, [
      { heading: _t('Viteza de redare') },
      ...SPEEDS.map((s) => ({ id: `speed-${s}`, label: `${s === this.playSpeed ? '● ' : ''}${speedLabel(s)}${s === 1 ? ' (normal)' : ''}`, action: () => this.setPlaySpeed(s, true) })),
    ]);
    // meniul se deschide deasupra butonului (panoul e jos)
    const m = document.querySelector('.ctx-menu[data-level="0"]');
    if (m) m.style.top = `${Math.max(8, r.top - m.getBoundingClientRect().height - 4)}px`;
  }

  // ---------------------------------------------------------------- salvare automată
  startAutosave() {
    this.lastAuto = { mt: Date.now(), ed: Date.now() };
    setInterval(() => this.autosaveTick(false), 15000);
  }

  /** force = salvează acum (folosit și la teste). */
  async autosaveTick(force) {
    const mins = getSettings().autosaveMinutes;
    if ((!mins && !force) || this.autosaving) return;
    if (document.querySelector('.modal-back') || menuIsOpen()) return; // o fereastră e deschisă: mai târziu
    const now = Date.now();
    const due = mins * 60000;
    this.autosaving = true;
    try {
      if (force || now - this.lastAuto.mt >= due) {
        if (await this.multitrack.autosave()) this.lastAuto.mt = now;
      }
      if (force || now - this.lastAuto.ed >= due) {
        if (await this.editor.autosave()) this.lastAuto.ed = now;
      }
    } finally {
      this.autosaving = false;
    }
  }

  autosaveNow() {
    return this.autosaveTick(true);
  }

  /** La pornire: dacă programul nu s-a închis normal, oferă copiile de siguranță din Editor. */
  async checkRecovery() {
    const list = await platform.recoveryCheck();
    if (!list || !list.length) return;
    const hhmm = (t) => {
      const d = new Date(t || Date.now());
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    const dur = (m) => (m.length && m.sampleRate ? ` (${formatTime(m.length / m.sampleRate, false)})` : '');
    const one = list.length === 1;
    const text = one
      ? _t("Data trecută Studio Master nu s-a închis normal. Am găsit o copie de siguranță a fișierului „{0}”{1} din Editor, de la ora {2}. O deschid?", list[0].name, dur(list[0]), hhmm(list[0].savedAt))
      : _t("Data trecută Studio Master nu s-a închis normal. Am găsit copii de siguranță pentru {0} fișiere din Editor: {1}. Le deschid?", list.length, list.map((m) => `„${m.name}”${dur(m)}`).join(', '));
    const v = await modal({
      title: one ? _t('Am găsit o copie de siguranță') : _t('Am găsit copii de siguranță'),
      body: h('p', {}, text),
      buttons: [
        { label: one ? _t('Șterge copia') : _t('Șterge copiile'), value: 'delete', danger: true },
        { label: _t('Mai târziu'), value: null },
        { label: one ? _t('Deschide copia') : _t('Deschide copiile'), value: 'open', primary: true },
      ],
    });
    if (v === 'delete') return platform.recoveryClear();
    if (v !== 'open') return;
    let opened = 0;
    for (const meta of list) {
      try {
        const buffer = await decodeAudio(await platform.recoveryRead(meta.slot));
        const d = this.editor.newDoc(buffer, meta.name, meta.path, meta.markers || [], meta.playlist || []);
        d.dirty = true; // încă nesalvat ca fișier
        d.slot = meta.slot; // copia rămâne până salvezi
        opened++;
      } catch {
        toast(_t("Copia de siguranță pentru „{0}” e deteriorată și nu poate fi deschisă.", meta.name), 'error', 6000);
      }
    }
    if (!opened) return;
    this.editor.updateState();
    this.updateTitle();
    this.showView('editor');
    toast(opened === 1 ? _t('Copia a fost deschisă. Salvează-o cu Ctrl+S (Salvează ca…).') : _t("Am deschis {0} copii (lista „Fișiere”). Salvează-le cu Ctrl+S.", opened), 'ok', 6000);
  }

  build() {
    const tab = (id, ic, label, key) => {
      const b = h('button', { class: 'tab', role: 'tab', 'data-tab': id, title: `${label} (${key})`, 'aria-selected': 'false' }, icon(ic, 17), h('span', {}, label));
      b.addEventListener('click', () => this.showView(id));
      return b;
    };
    this.tabs = h('nav', { class: 'tabs', role: 'tablist' }, tab('multitrack', 'layers', 'Multitrack', 'Ctrl+1'), tab('editor', 'wave', 'Editor', 'Ctrl+2'));
    this.brand = new BrandMark(30); // sigla: aceeași cu iconița programului (1.14.1)
    const logo = h(
      'div',
      { class: 'brand' },
      this.brand.root,
      h('span', { class: 'brand-name' }, 'Studio Master'),
    );
    const header = h(
      'header',
      { class: 'app-header' },
      logo,
      this.tabs,
      h('div', { class: 'spacer' }),
      btn('sidebar', null, () => this.organizer.toggle(), { title: _t('Arată / ascunde bara din stânga: Fișiere, Efecte, Favorite (Alt+9)'), class: 'ghost', action: 'organizer' }),
      btn('sliders', null, () => customizeToolbar(this.view.toolbarMgr), { title: _t('Personalizează butoanele: ce se vede, în ce ordine și cum arată (pentru partea în care ești)'), class: 'ghost', action: 'customize' }),
      btn('help', null, () => this.openGuide(), { title: _t('Ghidul cu poze pentru partea în care ești: Editor sau Multitrack (F1)'), class: 'ghost', action: 'help' }),
      (this.midiBtn = btn('midi', null, () => this.midi.toggleLearn(), { title: _t('Controlerul MIDI: modul Învață (clic pe un buton din program, apoi mișcă butonul de pe controler)'), class: 'ghost', action: 'midi-learn' })),
      (this.devBtn = btn('headphones', null, () => this.devicesMenu(this.devBtn), { title: _t('Aparate audio: căști, boxe, mixere, microfoane'), class: 'ghost', action: 'devices' })),
      this.updater.button(() => btn('update', null, () => this.updater.open(), { title: _t('Actualizare: caută o versiune nouă pe GitHub și o instalează'), class: 'ghost', action: 'update' })),
      btn('settings', null, () => this.settingsDialog(), { title: _t('Setări și scurtături'), class: 'ghost', action: 'settings' }),
    );
    this.menubar = new MenuBar(this); // 1.54: meniul de sus (în temele „Studio clasic”, sau din Setări → Aspect)
    this.viewHost = h('main', { class: 'view-host' }, this.multitrack.root, this.editor.root);
    this.meter = new LevelMeter();
    this.meter.onFrame((an) => {
      this.brand.frame(an); // sigla se mișcă după sunet (1.14.1)
      this.taskbarProgress(an); // progresul redării pe iconița din bara de activități (1.14.2, de probă)
      this.micColors(an);
    });
    this.status = h(
      'footer',
      { class: 'statusbar' },
      (this.statusHint = h('span', { class: 'status-hint' }, statusHint())),
      h('span', { class: 'spacer' }),
      (this.scriptBadge = h('button', { class: 'status-script', hidden: true, 'data-role': 'script-badge', title: _t('Se înregistrează un script: clic ca să-l oprești și să-l salvezi') })),
      (this.timedBadge = h('button', { class: 'status-script status-timed', hidden: true, 'data-role': 'timed-badge', onClick: () => this.timedRecordDialog(this.timedRec ? this.timedRec.view : this.view) })),
      this.midi.status,
      h('span', { class: 'status-rate' }, `${projectSampleRate()} Hz`),
      h('span', { class: 'status-offline' }, '● offline'),
    );
    this.scriptBadge.addEventListener('click', () => stopScriptRecording(this));
    this.dropOverlay = h('div', { class: 'drop-overlay' }, h('div', { class: 'drop-box' }, icon('import', 40), h('div', {}, _t('Lasă fișierele aici'))));
    document.body.append(header, this.menubar.root, this.viewHost, this.meter.root, this.status, this.dropOverlay);
  }

  /** Microfonul din panoul de jos (1.50): cât se aude microfonul, culorile urcă după nivelul lui; altfel toate aprinse. */
  micColors(an) {
    const m = this.meter;
    const db = an && m.input ? Math.max(m.level[0], m.level[1]) : null;
    for (const v of [this.editor, this.multitrack]) if (v && v.transport) v.transport.micLevel(db);
  }

  showView(id) {
    this.active = id;
    this.multitrack.root.hidden = id !== 'multitrack';
    this.editor.root.hidden = id !== 'editor';
    this.organizer.attach(id, id === 'editor' ? this.editor.work : this.multitrack.work);
    for (const t of this.tabs.children) t.setAttribute('aria-selected', String(t.dataset.tab === id));
    if (this.menubar) this.menubar.render(); // meniurile Editorului sau ale Multitrack-ului
    const v = this.view;
    if (v.onShow) v.onShow();
    this.tutorialAuto.onView(id);
  }

  /** Ghidul cu poze al părții în care ești (butonul „?” sau F1). */
  openGuide() {
    if (document.querySelector('.tutorial-modal')) return;
    return openTutorial(this.active === 'multitrack' ? 'multitrack' : 'editor');
  }

  /** Un exemplu audio din program (1.37), deschis în Editor fără cale pe disc: „Salvează” întreabă unde. */
  async openExample(id) {
    const ex = exampleById(id);
    if (!ex) return;
    try {
      const data = await readExample(ex);
      this.showView('editor');
      await this.editor.loadFile({ name: ex.file, path: null, data });
    } catch {
      toast(_t('Nu pot deschide exemplul.'), 'error', 6000);
    }
  }

  /** Înainte de turul pe program: partea potrivită și, în Editor, un fișier deschis (dacă nu e niciunul, primul exemplu de jazz). */
  async prepareTour(spec) {
    this.showView(spec.view === 'multitrack' ? 'multitrack' : 'editor');
    if (spec.needs === 'file' && !this.editor.docs.length) await this.openExample('fragment');
    // tot ce schimbă turul (bara din stânga, o pistă goală, panoul de efecte) se pune înapoi la sfârșit
    const org = this.organizer;
    const was = { open: org.state.open, tab: org.state.tab };
    const mt = this.multitrack;
    let added = 0;
    const dirty = mt.dirty;
    // 'track' = măcar o pistă; 'tracks2' = două (Ducking are nevoie de una „cheie”, de ex. vocea)
    const wanted = spec.needs === 'tracks2' ? 2 : spec.needs === 'track' ? 1 : 0;
    while (mt.project.tracks.filter((t) => !isBus(t)).length < wanted) {
      mt.addTrack();
      added++;
    }
    await new Promise((r) => setTimeout(r, 350)); // să se așeze ecranul înainte să luminăm butoane
    return () => {
      if (mt.fxPanelTrack) mt.toggleFxPanel(mt.fxPanelTrack);
      if (added) {
        for (let i = 0; i < added; i++) mt.undo();
        mt.redoStack = [];
        mt.setDirty(dirty);
      }
      if (org.state.tab !== was.tab) org.setTab(was.tab, false);
      if (org.state.open !== was.open) org.setOpen(was.open);
    };
  }

  get view() {
    return this.active === 'editor' ? this.editor : this.multitrack;
  }

  /** Deschide în Editor (ca fișier nou în listă sau, dacă e deja deschis, trece la el). */
  openInEditor(src) {
    this.editor.openBuffer(src);
    this.showView('editor');
  }

  get clipboard() {
    return this.clipboards[this.clipIndex];
  }

  set clipboard(v) {
    this.clipboards[this.clipIndex] = v;
  }

  /** Bara de jos arată când se înregistrează un script, cu numărul de pași. */
  updateScriptBadge() {
    const rec = this.scriptRec;
    this.scriptBadge.hidden = !rec;
    if (rec) this.scriptBadge.textContent = _t("● Script: {0} {1} · oprește", rec.steps.length, rec.steps.length === 1 ? 'pas' : _t('pași'));
  }


  /**
   * Datele de sub mouse (1.24, varianta A): în bara de jos, în locul scurtăturilor, cât timp mouse-ul e pe undă.
   * `r` = {time, parts: [text]} sau null (înapoi la scurtături).
   */
  setReadout(r) {
    if (!this.statusHint) return;
    if (!r) {
      if (this.readoutOn) {
        this.readoutOn = false;
        this.statusHint.classList.remove('is-readout');
        this.statusHint.textContent = statusHint();
      }
      return;
    }
    this.readoutOn = true;
    this.statusHint.classList.add('is-readout');
    this.statusHint.dataset.role = 'readout';
    this.statusHint.replaceChildren(_t('Sub mouse: '), h('b', {}, r.time), ...r.parts.flatMap((t) => [' · ', t]));
  }
  updateTitle() {
    const mt = this.multitrack;
    const name = mt.project ? mt.project.name : _t('Proiect nou');
    const dirty = mt.dirty || this.editor.anyDirty;
    platform.setWindowTitle(`${dirty ? '• ' : ''}${name} — Studio Master`);
    if (this.organizer) this.organizer.sync();
  }

  isDirty() {
    return this.multitrack.dirty || this.editor.anyDirty;
  }

  bindGlobal() {
    // scurtături
    window.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal-back') || menuIsOpen()) {
        // „Ce face?” merge și peste ferestre (Salvează, Setări, efecte…): Shift+F1 chiar și din câmpuri
        if (!this.helpMode.on && actionFor(e, 'global') === 'helpmode') {
          e.preventDefault();
          this.helpMode.start();
        }
        return;
      }
      const t = e.target;
      const tag = t && t.tagName;
      const typing = (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(t.type)) || tag === 'TEXTAREA' || tag === 'SELECT';
      if (typing) return;
      // săgețile pe un glisor (volum, pan) mișcă glisorul, nu cursorul
      if (tag === 'INPUT' && t.type === 'range' && e.key.startsWith('Arrow')) return;
      const g = actionFor(e, 'global');
      if (g) {
        e.preventDefault();
        return this.runGlobal(g);
      }
      if (e.key === ' ' && (tag === 'BUTTON' || (tag === 'INPUT' && t.type === 'range'))) e.preventDefault();
      this.view.onKey(e);
    });
    // primul click pornește sistemul audio
    window.addEventListener('pointerdown', () => resumeAudio(), { once: true });

    // drag & drop din Dolphin
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth++;
      this.dropOverlay.classList.add('on');
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) this.dropOverlay.classList.remove('on');
    });
    window.addEventListener('dragover', (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('drop', async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      this.dropOverlay.classList.remove('on');
      const files = await platform.filesFromDrop(e.dataTransfer.files);
      if (!files.length) return toast(_t('Nu am găsit fișiere audio printre cele trase.'), 'error');
      // lăsate peste bara din stânga: intră în listă (în Multitrack, fără să pună clipuri)
      if (e.target && e.target.closest && e.target.closest('.organizer')) return this.organizer.dropFiles(files);
      if (this.active === 'editor') this.editor.dropFiles(files);
      else this.multitrack.importFiles(files, this.multitrack.dropTarget(e.clientX, e.clientY));
    });

    // închiderea ferestrei
    let asking = false;
    const handler = async () => {
      if (!this.isDirty()) {
        await platform.recoveryClear();
        return platform.closeWindowNow();
      }
      if (asking) return;
      asking = true;
      try {
        await askClose();
      } finally {
        asking = false;
      }
    };
    const askClose = async () => {
      const parts = [];
      if (this.multitrack.dirty) parts.push(_t('proiectul Multitrack'));
      const n = this.editor.dirtyCount;
      if (n) parts.push(n === 1 ? _t('fișierul din Editor') : _t("{0} fișiere din Editor", n));
      const onlyProject = this.multitrack.dirty && !n;
      const v = await modal({
        title: _t('Închizi Studio Master?'),
        body: h('p', {}, _t("Ai modificări nesalvate în {0}. Dacă închizi fără să salvezi, se pierd.", parts.join(_t(' și ')))),
        buttons: [
          { label: _t('Renunță'), value: null },
          { label: _t('Închide fără să salvezi'), value: 'discard', danger: true },
          onlyProject ? { label: _t('Salvează și închide'), value: 'save', primary: true } : null,
        ].filter(Boolean),
      });
      if (v === 'discard') {
        await platform.recoveryClear();
        platform.closeWindowNow();
      }
      else if (v === 'save') {
        this.showView('multitrack');
        if (await this.multitrack.saveProject(false)) {
          await platform.recoveryClear();
          platform.closeWindowNow();
        }
      }
    };
    handler.isDirty = () => this.isDirty();
    platform.onCloseRequest(handler);
    this.quitHandler = handler;
  }

  /** Fișier → Ieșire (1.54): ca butonul X al ferestrei (întreabă de modificările nesalvate). */
  quit() {
    if (this.quitHandler) return this.quitHandler();
  }

  /** Comenzile pentru tot programul (tastele și meniul de sus). */
  runGlobal(id) {
    if (id === 'view.multitrack' || id === 'view.editor') return this.showView(id === 'view.editor' ? 'editor' : 'multitrack');
    if (id === 'help') return this.openGuide();
    if (id === 'helpmode') return this.helpMode.toggle();
    if (id === 'organizer') return this.organizer.toggle();
  }

  /** Bara de jos arată tastele (și cele schimbate din Scurtături). */
  refreshStatusHint() {
    this.statusHint.textContent = statusHint();
  }

  get version() {
    return VERSION;
  }

  /** Secțiunea „Aspect” din Setări: se vede pe loc; `draft` se salvează doar la „Salvează”. */
  /** Setări → Actualizări: „Versiunea de dinainte: X” și „Întoarce-te la X” (1.47, varianta A aleasă de proprietar). */
  previousRow() {
    if (!updateAvailable()) return null;
    let prev = null;
    const text = h('span', { 'data-role': 'update-prev' }, _t('Versiunea de dinainte: se caută…'));
    const btn = h('button', { type: 'button', class: 'btn small primary', 'data-role': 'update-back', disabled: true, onClick: () => this.updater.rollback(prev) }, _t('Întoarce-te la versiunea de dinainte'));
    this.updater.previous().then((p) => {
      if (p && p.ok) {
        prev = p;
        text.textContent = _t('Versiunea de dinainte: {0}', p.version);
        btn.textContent = _t('Întoarce-te la {0}', p.version);
        btn.disabled = false;
      } else {
        text.textContent = p ? _t('Versiunea de dinainte: nu e pe GitHub') : _t('Versiunea de dinainte: nu pot întreba GitHub acum');
        btn.hidden = true;
      }
    });
    return h('div', { class: 'field' }, text, btn);
  }

  appearanceSection(draft) {
    const preview = () => applyTheme(draft);
    // temele (1.17): două secțiuni, Modern și Clasic, cu câte o carte pentru fiecare temă (o mică previzualizare)
    // 1.49: o carte din categoria „Curate” e aleasă doar când și tema e curată; una obișnuită, doar când nu e
    const isOn = (kind, key, clean = false) => !!draft.clean === clean && isOnTheme(kind, key);
    const isOnTheme = (kind, key) =>
      kind === 'custom'
        ? draft.mode === 'custom' && draft.custom === key
        : kind === 'style'
          ? draft.mode === 'style' && (draft.style || 's98') === key
          : kind === 'classic'
            ? draft.mode === 'classic' && (draft.classic || 'gray') === key
            : draft.mode !== 'classic' && draft.mode !== 'style' && draft.mode !== 'custom' && modernTone(draft.mode, draft.tone) === key;
    const cards = [];
    const syncRows = () => {
      const cl = draft.mode === 'classic';
      const st = draft.mode === 'style' || draft.mode === 'custom'; // 1.45: un stil (și tema ta, 1.46) își are culorile și fundalul lui
      for (const c of cards) {
        const on = isOn(c.kind, c.key, !!c.clean);
        c.el.classList.toggle('on', on);
        c.el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      for (const r of bgRows) r.hidden = cl || st || !!draft.clean;
      plainRow.hidden = st || (draft.bg !== 'plain' && !cl);
      accentRow.hidden = st;
    };
    const minis = []; // miniaturile din rândurile grupelor închise (1.46)
    const paintCards = () => {
      for (const c of cards) c.prev.innerHTML = themeThumb(c.kind, c.key, draft.accent, c.ct, { clean: !!c.clean });
      for (const m of minis) m.el.innerHTML = themeThumb(m.kind, m.key, draft.accent, m.ct, { clean: !!m.clean });
    };
    const card = (kind, key, def, clean = false) => {
      const role = clean ? null : kind === 'classic' ? (key === 'gray' ? 'mode-classic' : null) : key === 'dark' || key === 'light' ? `mode-${key}` : null;
      const prev = h('span', { class: 'tc-prev', 'aria-hidden': 'true' });
      const tip = def.like ? _t('{0} — în stilul {1}', def.name, def.like) : def.name;
      const el = h('button', { type: 'button', class: 'theme-card', 'data-theme': `${clean ? 'clean:' : ''}${kind}:${key}`, 'data-role': role, 'aria-pressed': 'false', 'data-tip': clean ? _t('{0} — curată', tip) : tip }, prev, h('span', { class: 'tc-name' }, def.name), def.like ? h('span', { class: 'tc-like' }, def.like) : null);
      el.addEventListener('click', () => {
        draft.clean = clean;
        if (kind === 'custom') {
          draft.mode = 'custom';
          draft.custom = key;
        } else if (kind === 'style') {
          draft.mode = 'style';
          draft.style = key;
        } else if (kind === 'classic') {
          draft.mode = 'classic';
          draft.classic = key;
        } else {
          draft.mode = def.mode;
          draft.tone = key;
        }
        syncRows();
        preview();
      });
      cards.push({ kind, key, el, prev, ct: kind === 'custom' ? def : null, clean });
      return el;
    };
    // 1.46: temele în grupe care se strâng (varianta A aleasă de proprietar): câte un rând pentru fiecare grupă,
    // cu numărul temelor și câteva miniaturi; se deschide doar grupa pe care o apeși (la început, cea cu tema ta)
    const entries = (obj, kind, keep = () => true) => Object.entries(obj).filter(([, d]) => keep(d)).map(([k, d]) => [kind, k, d]);
    const customs = () => (getSettings().customThemes || []).filter((t) => t && t.id && t.parts);
    const groupDefs = [
      { key: 'mine', name: _t('Temele mele'), sub: _t('Făcute de tine în Atelierul de teme'), items: [], mine: true },
      { key: 'mdark', name: _t('Moderne închise'), sub: _t('Sticlă, fundaluri și unde colorate'), items: entries(MODERN_THEMES, 'modern', (d) => d.mode === 'dark') },
      { key: 'mlight', name: _t('Moderne deschise'), sub: _t('Luminoase, pentru zi'), items: entries(MODERN_THEMES, 'modern', (d) => d.mode === 'light') },
      { key: 'classic', name: _t('Clasice'), sub: _t('Panouri în relief, ca editoarele audio de altădată'), items: entries(CLASSIC_VARIANTS, 'classic') },
      ...Object.entries(STYLE_GROUPS).map(([g, G]) => ({ key: g, name: G.name, sub: G.sub, items: entries(STYLE_THEMES, 'style', (d) => d.group === g) })),
    ];
    // 1.49: categoria „Curate” (varianta B): toate temele de mai sus (și ale tale), cu zona mare și fundalul negre sau albe
    groupDefs.push({
      key: 'clean',
      name: _t('Curate'),
      sub: _t('Toate temele, cu zona de lucru și fundalul negre (sau albe), fără lumini și fără unde'),
      clean: true,
      items: [...customs().map((t) => ['custom', t.id, t]), ...groupDefs.flatMap((G) => G.items)],
    });
    const groupOf = () => {
      if (draft.clean) return 'clean';
      if (draft.mode === 'custom' && customs().some((t) => t.id === draft.custom)) return 'mine';
      if (draft.mode === 'style') return (STYLE_THEMES[draft.style || 's98'] || {}).group || 'os';
      if (draft.mode === 'classic') return 'classic';
      return (MODERN_THEMES[modernTone(draft.mode, draft.tone)] || {}).mode === 'light' ? 'mlight' : 'mdark';
    };
    const groups = [];
    let openKey = groupOf();
    const showOpen = () => {
      for (const g of groups) {
        const on = g.key === openKey;
        g.el.classList.toggle('open', on);
        g.head.setAttribute('aria-expanded', on ? 'true' : 'false');
        g.body.hidden = !on;
      }
    };
    // la ce temă ești acum (de la ea pornește o temă nouă în Atelier)
    const currentRef = () => {
      if (draft.mode === 'custom' && customs().some((t) => t.id === draft.custom)) return `custom:${draft.custom}`;
      if (draft.mode === 'style') return `style:${STYLE_THEMES[draft.style] ? draft.style : 's98'}`;
      if (draft.mode === 'classic') return `classic:${draft.classic || 'gray'}`;
      return `modern:${modernTone(draft.mode, draft.tone)}`;
    };
    const workshop = async (theme) => {
      const res = await themeWorkshop({
        theme,
        from: currentRef(),
        customs: customs(),
        preview: (t) => (t ? applyTheme({ ...draft, mode: 'custom', customTheme: t }) : preview()),
        save: (t) => {
          const list = customs();
          const at = list.findIndex((x) => x.id === t.id);
          if (at >= 0) list[at] = t;
          else list.push(t);
          setSettings({ customThemes: list });
        },
        remove: (id) => setSettings({ customThemes: customs().filter((x) => x.id !== id) }),
        // 1.48: felul undei din Setări (tema ta îl folosește când nu are felul ei)
        waveDefault: () => waveStyleKey(draft.waveStyle),
        // 1.48: ceasul se alege și din Atelier (pentru tot programul; se păstrează la „Salvează” din Setări)
        clock: {
          get: () => ({ type: draft.clock, own: draft.clockOwn }),
          set: ({ type, own }) => {
            draft.clock = type;
            draft.clockOwn = own;
            paintClocks();
          },
        },
      });
      if (res && res !== 'deleted') {
        draft.mode = 'custom';
        draft.custom = res.id;
        openKey = 'mine';
      } else if (res === 'deleted' && draft.mode === 'custom' && !customs().some((t) => t.id === draft.custom)) {
        draft.mode = 'dark'; // tema aleasă a fost ștearsă
        draft.tone = 'dark';
      }
      fillMine();
      showOpen();
      syncRows();
      preview();
    };
    let mineGrid = null;
    let mineCount = null;
    const fillMine = (first = false) => {
      for (let i = cards.length - 1; i >= 0; i--) if (cards[i].kind === 'custom' && !cards[i].clean) cards.splice(i, 1);
      const list = customs();
      const els = list.map((t) => {
        const el = card('custom', t.id, t);
        const pen = h('span', { class: 'tc-edit', role: 'button', tabindex: '0', 'data-role': 'theme-edit', 'aria-label': _t('Modifică tema „{0}”', t.name), 'data-tip': _t('Modifică în Atelier') }, '✎');
        const go = (e) => {
          e.stopPropagation();
          workshop(t);
        };
        pen.addEventListener('click', go);
        pen.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && go(e));
        el.append(pen);
        return el;
      });
      const plus = h('button', { type: 'button', class: 'theme-card tc-new', 'data-role': 'theme-new', 'data-tip': _t('Fă-ți tema ta, pornind de la cea aleasă acum') }, h('span', { class: 'tc-plus', 'aria-hidden': 'true' }, '+'), h('span', { class: 'tc-name' }, _t('Temă nouă…')));
      plus.addEventListener('click', () => workshop(null));
      mineGrid.replaceChildren(...els, plus);
      mineCount.textContent = String(list.length);
      if (first) return; // la deschiderea Setărilor, miniaturile și rândurile se fac la sfârșit, o dată pentru toate
      paintCards();
      syncRows();
    };
    // 1.49: „Unde în fundal”, doar la temele curate: 0 % = curat de tot; mai mult = undele temei se văd din nou, cât vrei
    const cleanWavesRow = () => {
      const val = h('span', { class: 'tw-val', 'data-role': 'clean-waves-val' }, `${cleanWavesOf(draft)} %`);
      const r = h('input', { type: 'range', class: 'tw-range', min: '0', max: '100', step: '5', value: String(cleanWavesOf(draft)), 'data-role': 'clean-waves', 'aria-label': _t('Unde în fundal') });
      r.addEventListener('input', () => {
        draft.cleanWaves = +r.value;
        val.textContent = `${draft.cleanWaves} %`;
        if (draft.clean) preview();
      });
      return h('div', { class: 'field clean-waves' }, h('span', {}, _t('Unde în fundal')), h('span', { class: 'clean-waves-ctl' }, r, val), h('p', { class: 'muted small' }, _t('La 0 % zona de lucru și fundalul sunt curate de tot. Mută cursorul dacă vrei să se vadă undele temei în spate.')));
    };
    const groupEl = (G) => {
      const grid = h('div', { class: 'theme-grid', 'data-role': `themes-${G.key}` }, ...G.items.map(([kind, k, d]) => card(kind, k, d, !!G.clean)));
      const sw = h('span', { class: 'tg-sw', 'aria-hidden': 'true' });
      for (const [kind, k, d] of G.items.slice(0, 5)) {
        const el = h('span', { class: 'tg-mini' });
        minis.push({ el, kind, key: k, ct: kind === 'custom' ? d : null, clean: !!G.clean });
        sw.append(el);
      }
      const count = h('span', { class: 'tg-count' }, String(G.items.length));
      if (G.mine) {
        mineGrid = grid;
        mineCount = count;
      }
      const head = h(
        'button',
        { type: 'button', class: 'tg-head', 'data-role': `theme-group-${G.key}`, 'aria-expanded': 'false' },
        h('span', { class: 'tg-chev', 'aria-hidden': 'true' }),
        h('span', { class: 'tg-name' }, G.name),
        count,
        h('span', { class: 'tg-sub' }, G.sub),
        sw,
      );
      const body = h('div', { class: 'tg-body' }, G.clean ? cleanWavesRow() : null, grid);
      const el = h('div', { class: 'theme-group', 'data-group': G.key }, head, body);
      head.addEventListener('click', () => {
        openKey = openKey === G.key ? null : G.key; // a doua apăsare o strânge la loc
        showOpen();
      });
      groups.push({ key: G.key, el, head, body });
      return el;
    };
    const themeGroups = h('div', { class: 'theme-groups', 'data-role': 'theme-groups' }, ...groupDefs.map(groupEl));
    fillMine(true);
    showOpen();
    const workshopBtn = h('button', { type: 'button', class: 'btn', 'data-role': 'theme-workshop', 'data-tip': _t('Pornești de la tema aleasă și îi schimbi culorile, colțurile și literele; poți lua părți și din alte teme') }, _t('Atelierul de teme…'));
    workshopBtn.addEventListener('click', () => workshop(null));
    const clipSel = h(
      'select',
      { class: 'input', 'data-role': 'clip-colors' },
      h('option', { value: 'track', selected: draft.clipColors !== 'accent' || null }, _t('În culoarea fiecărei piste')),
      h('option', { value: 'accent', selected: draft.clipColors === 'accent' || null }, _t('În culoarea temei')),
    );
    clipSel.addEventListener('change', () => {
      draft.clipColors = clipSel.value;
      preview();
    });
    const sw = h('div', { class: 'swatches' });
    for (const [k, a] of Object.entries(ACCENTS)) {
      const b = h('button', { type: 'button', class: `swatch ${draft.accent === k ? 'on' : ''}`, style: `background: ${a.dark}`, 'data-tip': a.name, 'aria-label': a.name, 'data-accent': k });
      b.addEventListener('click', () => {
        draft.accent = k;
        for (const x of sw.children) x.classList.toggle('on', x === b);
        paintCards();
        preview();
      });
      sw.append(b);
    }
    const accentRow = h('div', { class: 'field', 'data-role': 'accent-row' }, h('span', {}, _t('Culoare (și undele)')), sw);
    const bgSel = h('select', { class: 'input', 'data-role': 'bg' }, ...Object.entries(BACKGROUNDS).map(([k, label]) => h('option', { value: k, selected: draft.bg === k || null }, label)));
    const photoInfo = h('span', { class: 'muted small', 'data-role': 'photo-info' }, draft.photo ? _t('Ai o poză aleasă.') : _t('Nicio poză aleasă.'));
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, 'data-role': 'photo-file' });
    const pick = h('button', { type: 'button', class: 'btn small', 'data-role': 'pick-photo' }, _t('Alege poza…'));
    pick.addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try {
        draft.photo = await shrinkPhoto(f);
        draft.bg = 'photo';
        bgSel.value = 'photo';
        photoInfo.textContent = _t("Poza: {0}", f.name);
        preview();
      } catch {
        toast(_t('Nu pot citi imaginea aleasă.'), 'error');
      }
      file.value = '';
    });
    // culoarea fundalului simplu (1.15): negru, griuri ca în Cool Edit Pro, culori; sau orice culoare
    const plainSw = h('div', { class: 'swatches plain-swatches', 'data-role': 'plain-colors' });
    const plainMark = () => {
      for (const x of plainSw.children) x.classList.toggle('on', (x.dataset.color || '') === (draft.plainColor || '') && x.dataset.color !== 'custom');
      custom.classList.toggle('on', !!draft.plainColor && !PLAIN_COLORS.includes(draft.plainColor));
    };
    const choosePlain = (c) => {
      draft.plainColor = c;
      if (draft.bg !== 'plain' && draft.mode !== 'classic') {
        draft.bg = 'plain';
        bgSel.value = 'plain';
      }
      plainMark();
      plainRow.hidden = false;
      preview();
    };
    const theme = h('button', { type: 'button', class: 'swatch swatch-theme', 'data-color': '', 'data-tip': _t('Culoarea temei'), 'aria-label': _t('Culoarea temei') });
    theme.addEventListener('click', () => choosePlain(null));
    plainSw.append(theme);
    for (const c of PLAIN_COLORS) {
      const b = h('button', { type: 'button', class: 'swatch', style: `background: ${c}`, 'data-color': c, 'data-tip': c, 'aria-label': c });
      b.addEventListener('click', () => choosePlain(c));
      plainSw.append(b);
    }
    const picker = h('input', { type: 'color', value: draft.plainColor || '#808080', 'data-role': 'plain-custom', 'aria-label': _t('Altă culoare…') });
    const custom = h('label', { class: 'swatch swatch-custom', 'data-color': 'custom', 'data-tip': _t('Altă culoare…') }, picker);
    picker.addEventListener('input', () => choosePlain(picker.value.toLowerCase()));
    plainSw.append(custom);
    plainMark();
    const plainRow = h('div', { class: 'field field-top', hidden: draft.bg !== 'plain' && draft.mode !== 'classic' }, h('span', {}, _t('Culoarea fundalului')), plainSw);
    bgSel.addEventListener('change', () => {
      draft.bg = bgSel.value;
      syncRows();
      if (draft.bg === 'photo' && !draft.photo) {
        file.click();
        return;
      }
      preview();
    });
    const strength = h('input', { type: 'range', class: 'range', min: '0', max: '100', step: '1', value: String(draft.strength == null ? 85 : draft.strength), 'data-role': 'bg-strength', 'aria-label': _t('Cât de vizibil e fundalul') });
    strength.addEventListener('input', () => {
      draft.strength = Number(strength.value);
      preview();
    });
    // 1.48: ceasul — 20 de tipuri (toate alese de proprietar), cu miniaturi; implicit fiecare în culoarea lui
    const clockCards = [];
    const clockThumb = (cv, k) => {
      const ctx = fitCanvas(cv, 150, 30);
      drawClock(k, ctx, { W: 150, H: 30, main: '02:47.381', probe: '00:00.000', total: '', sec: 167.381, on: toHex(cssVar('--seg-on')) || '#3dff6e', bg: toHex(cssVar('--clock-bg')) || '#020403', line: '#333333', glow: document.documentElement.dataset.glow !== 'off', own: draft.clockOwn !== false, font: draft.clockFont || '', compact: true });
    };
    const paintClocks = () => {
      for (const c of clockCards) {
        clockThumb(c.cv, c.k);
        const on = shownClock(draft) === c.k;
        c.el.classList.toggle('on', on);
        c.el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    const clockGrid = h(
      'div',
      { class: 'clock-grid', 'data-role': 'clock-grid' },
      ...Object.entries(CLOCK_TYPES).map(([k, T]) => {
        const cv = h('canvas', { class: 'cc-prev', 'aria-hidden': 'true' });
        const el = h('button', { type: 'button', class: 'clock-card', 'data-role': `clock-${k}`, 'aria-pressed': 'false', 'data-tip': `${T.name} — ${T.sub}` }, cv, h('span', { class: 'cc-name' }, T.name));
        el.addEventListener('click', () => {
          pickClock(draft, k); // 1.51: la „Studio clasic” ceasul ales rămâne al temei
          preview();
          paintClocks();
        });
        clockCards.push({ k, el, cv });
        return el;
      }),
    );
    const clockOwnSel = h(
      'select',
      { class: 'input', 'data-role': 'clock-own' },
      h('option', { value: 'own', selected: draft.clockOwn !== false || null }, _t('Culoarea lui (roșu, portocaliu…)')),
      h('option', { value: 'theme', selected: draft.clockOwn === false || null }, _t('În culoarea temei')),
    );
    clockOwnSel.addEventListener('change', () => {
      draft.clockOwn = clockOwnSel.value !== 'theme';
      preview();
      paintClocks();
    });
    // 1.52: „Fontul cifrelor”: orice font pe ceasurile cu litere (gol = fontul fiecărui ceas)
    const clockFontSel = h(
      'select',
      { class: 'input', 'data-role': 'clock-font' },
      h('option', { value: '', selected: !draft.clockFont || null }, _t('Al fiecărui ceas')),
      ...Object.entries(CLOCK_FONTS).map(([k, F]) => h('option', { value: k, selected: draft.clockFont === k || null }, F.from && CLOCK_TYPES[F.from] ? `${F.name} (${CLOCK_TYPES[F.from].name})` : F.name)),
    );
    clockFontSel.addEventListener('change', () => {
      draft.clockFont = clockFontSel.value || null;
      preview();
      paintClocks();
    });
    // 1.52: ceasurile cu fonturi noi se desenează din nou când fonturile sunt gata
    loadClockFonts().then(() => clockGrid.isConnected && paintClocks());
    // 1.48: felul undei — 20, cu miniaturi; o temă din Atelier poate avea felul ei (atunci scrie aici)
    const waveCards = [];
    const ownWave = () => {
      if (draft.mode !== 'custom') return null;
      const ct = customs().find((x) => x.id === draft.custom);
      return ct && ct.parts && WAVE_STYLES.includes(ct.parts.waveStyle) ? ct.parts.waveStyle : null;
    };
    const waveNote = h('p', { class: 'muted small', 'data-role': 'wave-style-note', hidden: true });
    const paintWaves = () => {
      const col = toHex(cssVar('--wave')) || '#b7a0ff';
      const bg = toHex(cssVar('--wave-bg')) || '#000000';
      for (const c of waveCards) {
        const ctx = fitCanvas(c.cv, 150, 34);
        drawWaveSample(ctx, { w: 150, h: 34, style: c.k, color: col, bg });
        const on = waveStyleKey(draft.waveStyle) === c.k;
        c.el.classList.toggle('on', on);
        c.el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
      const own = ownWave();
      waveNote.hidden = !own;
      if (own) waveNote.textContent = _t('Tema ta din Atelier își are felul ei de undă: „{0}”. Alegerea de aici e pentru celelalte teme.', WAVE_STYLE_INFO[own].name);
    };
    const waveGrid = h(
      'div',
      { class: 'clock-grid', 'data-role': 'wave-style-grid' },
      ...WAVE_STYLES.map((k) => {
        const cv = h('canvas', { class: 'cc-prev', 'aria-hidden': 'true' });
        const el = h('button', { type: 'button', class: 'clock-card', 'data-role': `wave-style-${k}`, 'aria-pressed': 'false', 'data-tip': `${WAVE_STYLE_INFO[k].name} — ${WAVE_STYLE_INFO[k].sub}` }, cv, h('span', { class: 'cc-name' }, WAVE_STYLE_INFO[k].name));
        el.addEventListener('click', () => {
          draft.waveStyle = k;
          preview();
          paintWaves();
        });
        waveCards.push({ k, el, cv });
        return el;
      }),
    );
    // miniaturile urmează tema aleasă (culoarea temei, strălucirea); după închiderea Setărilor nu mai ascultă
    const onTheme = () => {
      if (!clockGrid.isConnected) return window.removeEventListener('themechange', onTheme);
      paintClocks();
      paintWaves();
    };
    window.addEventListener('themechange', onTheme);
    // fundalul, poza și cât de vizibil e: doar la temele moderne (cele clasice au panouri opace)
    const bgRows = [
      h('label', { class: 'field' }, h('span', {}, _t('Fundal')), bgSel),
      h('div', { class: 'field' }, h('span', {}, _t('Poza ta')), h('span', { class: 'photo-row' }, photoInfo, pick, file)),
      h('label', { class: 'field' }, h('span', {}, _t('Cât de vizibil e fundalul')), strength),
    ];
    // 1.53: butoanele — pachetul (miniaturi), pachetul butoanelor de redare, mărimea, culorile, textul
    const bpCards = [];
    const paintBp = () => {
      for (const c of bpCards) {
        const on = btnPackKey(draft.btnPack) === c.k;
        c.el.classList.toggle('on', on);
        c.el.setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    };
    const bpGrid = h(
      'div',
      { class: 'bp-grid', 'data-role': 'btn-pack-grid' },
      ...Object.entries(BTN_PACKS).map(([k, P]) => {
        const el = h('button', { type: 'button', class: 'bp-card', 'data-role': `btn-pack-${k}`, 'aria-pressed': 'false' }, btnPackPreview(k), h('span', { class: 'bp-name' }, P.name), h('span', { class: 'bp-sub' }, P.sub));
        el.addEventListener('click', () => {
          draft.btnPack = k === 'default' ? null : k;
          preview();
          paintBp();
        });
        bpCards.push({ k, el });
        return el;
      }),
    );
    const sel = (role, cur, opts, onChange) => {
      const el = h('select', { class: 'input', 'data-role': role }, ...opts.map(([v, t]) => h('option', { value: v, selected: (cur || '') === v || null }, t)));
      el.addEventListener('change', () => {
        onChange(el.value);
        preview();
      });
      return el;
    };
    const bpTpSel = sel('btn-pack-tp', draft.btnPackTp, [['', _t('La fel ca bara de sus')], ...Object.entries(BTN_PACKS).map(([k, P]) => [k, P.name])], (v) => (draft.btnPackTp = v || null));
    const bpSizeSel = sel('btn-size', draft.btnSize === 'small' || draft.btnSize === 'large' ? draft.btnSize : '', [['small', _t('Mici')], ['', _t('Normale')], ['large', _t('Mari')]], (v) => (draft.btnSize = v || null));
    const bpColorSel = sel('btn-colors', draft.btnColors === 'theme' ? 'theme' : '', [['', _t('Ale pachetului')], ['theme', _t('Ale temei')]], (v) => (draft.btnColors = v || null));
    const bpLabelSel = sel('btn-labels', draft.btnLabels === 'off' ? 'off' : '', [['', _t('Cu text')], ['off', _t('Doar pictogramele')]], (v) => (draft.btnLabels = v || null));
    // 1.54: meniul de sus (Fișier · Editare · … · Ajutor)
    const menuBarSel = sel('menu-bar', draft.menuBar === 'on' || draft.menuBar === 'off' ? draft.menuBar : '', [['', _t('Doar în temele „Studio clasic”')], ['on', _t('În toate temele')], ['off', _t('Ascuns')]], (v) => (draft.menuBar = v || null));
    paintBp();
    paintCards();
    syncRows();
    requestAnimationFrame(() => {
      paintClocks();
      paintWaves();
    });
    return [
      h('h3', {}, _t('Aspect')),
      h('div', { class: 'tg-tools' }, h('h4', { class: 'tg-title' }, _t('Teme')), workshopBtn),
      themeGroups,
      h('div', { class: 'tg-tools' }, h('h4', { class: 'tg-title' }, _t('Ceasul'))),
      clockGrid,
      h('label', { class: 'field' }, h('span', {}, _t('Culoarea ceasului')), clockOwnSel),
      h('label', { class: 'field' }, h('span', {}, _t('Fontul cifrelor')), clockFontSel),
      h('p', { class: 'muted small' }, _t('Fontul se pune pe ceasurile cu litere; cele desenate (LCD, tuburi, puncte, pixeli, plăcuțe, role) rămân cum sunt.')),
      h('div', { class: 'tg-tools' }, h('h4', { class: 'tg-title' }, _t('Felul undei'))),
      waveGrid,
      waveNote,
      h('div', { class: 'tg-tools' }, h('h4', { class: 'tg-title' }, _t('Butoanele'))),
      bpGrid,
      h('label', { class: 'field' }, h('span', {}, _t('Butoanele de redare')), bpTpSel),
      h('label', { class: 'field' }, h('span', {}, _t('Mărimea butoanelor')), bpSizeSel),
      h('label', { class: 'field' }, h('span', {}, _t('Culorile butoanelor')), bpColorSel),
      h('label', { class: 'field' }, h('span', {}, _t('Textul de pe butoane')), bpLabelSel),
      h('p', { class: 'muted small' }, _t('Toate pachetele sunt desenate de noi; „în stilul …” spune doar ce amintesc. „Doar pictogramele” scoate textul de pe butoanele din bara de sus (îl vezi când ții mouse-ul pe ele).')),
      h('div', { class: 'tg-tools' }, h('h4', { class: 'tg-title' }, _t('Meniul de sus'))),
      h('label', { class: 'field' }, h('span', {}, _t('Fișier · Editare · … · Ajutor')), menuBarSel),
      h('p', { class: 'muted small' }, _t('Aceleași comenzi ca butoanele, cu tastele lor. Alt + litera subliniată deschide un meniu, F10 îl deschide pe primul.')),
      accentRow,
      bgRows[0],
      plainRow,
      h('label', { class: 'field' }, h('span', {}, _t('Undele din Multitrack')), clipSel),
      bgRows[1],
      bgRows[2],
      h('p', { class: 'muted' }, _t('Schimbările se văd imediat; rămân doar dacă apeși „Salvează”. Poza ta e păstrată în setările programului (micșorată), nu se trimite nicăieri.')),
    ];
  }

  /** Cât a cântat (0…1) din fișierul din Editor sau din proiect; -1 când nu cântă. Trimis de cel mult 2 ori pe secundă. */
  taskbarProgress(an) {
    if (!platform.hasTaskbar()) return;
    let f = -1;
    const v = this.view;
    const p = v && v.player;
    if (an && p && p.playing && getSettings().taskbarMotion !== false) {
      if (v === this.editor) f = v.buf && v.buf.length ? v.playheadFrame / v.buf.length : -1;
      else {
        const d = projectDuration(v.project);
        f = d > 0 ? p.position / d : -1;
      }
    }
    const now = performance.now();
    if (f < 0 ? this.tbProg < 0 : Math.abs(f - this.tbProg) < 0.005 || now - (this.tbProgAt || 0) < 500) return;
    this.tbProg = f;
    this.tbProgAt = now;
    platform.taskbarProgress(f);
  }

  async settingsDialog() {
    const s = getSettings();
    const look = { mode: 'dark', accent: 'violet', bg: 'waves', strength: 85, photo: null, clipColors: 'track', plainColor: null, ...(s.appearance || {}) };
    const auto = h(
      'select',
      { class: 'input', 'data-role': 'autosave' },
      ...[
        [0, _t('Oprită')],
        [2, _t('La fiecare 2 minute')],
        [5, _t('La fiecare 5 minute')],
        [10, _t('La fiecare 10 minute')],
      ].map(([m, label]) => h('option', { value: String(m), selected: s.autosaveMinutes === m }, label)),
    );
    // aparatele audio (1.17): „Automat” = ce e conectat acum (căști / microfon pe USB, mixer), sau altul ales
    const ch = deviceChoices();
    const devSel = (kind, list, cur, autoDev) => {
      const sel = h('select', { class: 'input', 'data-role': kind === 'output' ? 'audio-out' : 'mic' });
      const opt = (v, label) => sel.append(h('option', { value: v, selected: cur === v || null }, label));
      opt('auto', _t("Automat (acum: {0})", deviceName(autoDev, kind)));
      opt('system', _t('Cel ales în sistem (KDE)'));
      for (const d of list) if (d.id && d.id !== 'default' && d.id !== 'communications') opt(d.id, isMonitor(d) ? _t("Ce se aude pe calculator ({0})", d.label.replace(/^monitor of /i, '')) : d.label);
      if (![...sel.options].some((o) => o.selected)) sel.value = 'auto';
      return sel;
    };
    const outSel = devSel('output', devices().outputs, ch.out, autoOutput());
    const mic = devSel('input', devices().inputs, ch.in, autoInput());
    const micHint = h('p', { class: 'muted' }, _t('„Automat”: când conectezi căști, boxe, un mixer sau un microfon (de exemplu pe USB), programul trece singur pe ele și îți spune. Alegi altul oricând, de aici sau din butonul cu căști din dreapta sus. Înregistrările merg în folderul proiectului (subfolderul „Inregistrari”) sau, dacă proiectul nu e salvat încă, în Muzică/Studio Master/Inregistrari.'));
    const lat = h('input', { type: 'number', class: 'input mini', min: '-500', max: '500', step: '1', value: String(s.recordLatencyMs || 0), 'data-role': 'latency' });
    // formatul înregistrărilor noi și conversia în Multitrack (1.29)
    const recAsk = h('input', { type: 'checkbox', checked: s.recFormatAsk !== false, 'data-role': 'rec-ask' });
    const mtAsk = h('input', { type: 'checkbox', checked: s.mtConvertAsk !== false, 'data-role': 'mt-convert-ask' });
    const fmtNow = () => { const f = recFormat(projectSampleRate()); return formatText(f.rate, f.channels, f.bits); };
    const recFmtBtn = h('button', { type: 'button', class: 'btn small', 'data-role': 'rec-format' }, fmtNow());
    recFmtBtn.addEventListener('click', async () => {
      const f = await newRecordingDialog(projectSampleRate(), { title: _t('Formatul înregistrărilor noi'), okLabel: _t('Păstrează') });
      if (!f) return;
      setSettings({ recFormat: { rate: f.rate, channels: f.channels, bits: f.bits }, recFormatAsk: f.ask });
      recAsk.checked = f.ask;
      recFmtBtn.textContent = fmtNow();
    });
    const start = h(
      'select',
      { class: 'input', 'data-role': 'start-view' },
      h('option', { value: 'editor', selected: s.startView !== 'multitrack' }, _t('Editor (un fișier audio)')),
      h('option', { value: 'multitrack', selected: s.startView === 'multitrack' }, _t('Multitrack (mai multe piste)')),
    );
    const xfade = h('input', { type: 'checkbox', checked: s.autoCrossfade !== false, 'data-role': 'auto-xfade' });
    // formatul timpului (1.18): ceasul mare și câmpurile Început / Sfârșit / Durată
    // rotița pe undă (1.51): amplitudinea, ca în Cool Edit Pro, sau zoom pe timp, ca înainte
    const wheelSel = h(
      'select',
      { class: 'input', 'data-role': 'wheel-wave' },
      h('option', { value: 'amp', selected: (s.wheelWave || 'amp') === 'amp' || null }, _t('Amplitudinea mai mare / mai mică (ca în Cool Edit Pro)')),
      h('option', { value: 'time', selected: s.wheelWave === 'time' || null }, _t('Zoom pe timp')),
    );
    const tfSel = h('select', { class: 'input', 'data-role': 'time-format' }, ...Object.entries(TIME_FORMATS).map(([k, f]) => h('option', { value: k, selected: (s.timeFormat || 'dec') === k || null }, f.name)));
    const snapZero = h('input', { type: 'checkbox', checked: !!s.snapZero, 'data-role': 'snap-zero' });
    const menuHelp = h('input', { type: 'checkbox', checked: s.menuHelp !== false, 'data-role': 'menu-help' });
    const logoMotion = h('input', { type: 'checkbox', checked: s.logoMotion !== false, 'data-role': 'logo-motion' });
    const taskbarMotion = h('input', { type: 'checkbox', checked: s.taskbarMotion !== false, 'data-role': 'taskbar-motion' });
    // actualizarea (1.45): verificarea săptămânală se poate opri
    const updAuto = h('input', { type: 'checkbox', checked: updateSettings().auto !== false, 'data-role': 'update-auto' });
    const looks = this.appearanceSection(look);
    looks.splice(looks.length - 1, 0, h('label', { class: 'check' }, logoMotion, h('span', {}, _t('Sigla din colț se mișcă după sunet (la redare și la înregistrare)'))), h('label', { class: 'check' }, taskbarMotion, h('span', {}, _t('Iconița din bara de activități se mișcă și arată cât a cântat (de probă)'))));
    const rate = h('select', { class: 'input' }, h('option', { value: '44100', selected: s.sampleRate === 44100 }, '44 100 Hz (CD, MP3)'), h('option', { value: '48000', selected: s.sampleRate === 48000 }, '48 000 Hz (video, studio)'));
    // cu mouse-ul (tastele de la tastatură se schimbă din „Editează scurtăturile…”)
    const keys = [
      [_t('Rotița'), _t('Zoom pe linia timpului')],
      [_t('Rotița pe dunga verde de sus'), _t('Zoom pe timp (Editor)')],
      [_t('Rotița pe undă'), _t('Amplitudinea (Editor; se poate schimba mai sus, la „Rotița pe undă”) / zoom (Multitrack)')],
      [_t('Shift + rotița'), _t('Derulare stânga–dreapta')],
      [_t('Ctrl + rotița'), _t('Pe undă, celălalt zoom (Editor) / sus-jos printre piste (Multitrack)')],
      [_t('Alt + rotița'), _t('Zoom vertical (Multitrack)')],
      [_t('Tras pe undă / pe bara clipului'), _t('Selectezi o bucată (D o taie) / muți clipul; click dreapta tras = mută, ca în Cool Edit')],
      [_t('R, D (la pistă)'), _t('Pregătită pentru înregistrare, ducking')],
      [_t('Click pe linia verde / albastră'), _t('Punct nou pe volumul / panoramarea clipului; tras afară din clip = șters')],
      ['Dublu-click', _t('Deschide clipul în Editor')],
      [_t('Click dreapta'), _t('Meniul clipului; pe bara de butoane: personalizează bara')],
      [_t('Dublu-click pe marker'), _t('Redenumește markerul')],
    ];
    const keyCount = ACTIONS.length;
    // limba (1.14): numele limbilor rămân în limba lor, ca să le găsească oricine
    const langSel = h('select', { class: 'input', 'data-role': 'lang' }, ...Object.entries(LANGS).map(([k, name]) => h('option', { value: k, selected: lang() === k || null }, name)));
    const v = await modal({
      title: _t('Setări'),
      wide: true,
      className: 'settings-modal',
      body: h(
        'div',
        { class: 'form settings' },
        h('label', { class: 'field' }, h('span', {}, _t('Language / Limba')), langSel),
        ...looks,
        h('h3', {}, _t('Lucru')),
        h('label', { class: 'field' }, h('span', {}, _t('Pornește în')), start),
        h('label', { class: 'field' }, h('span', {}, _t('Cum arată timpul')), tfSel),
        h('label', { class: 'field' }, h('span', {}, _t('Rotița pe undă (Editor)')), wheelSel),
        h('p', { class: 'muted' }, _t('Pe dunga verde de sus și pe rigla de timp, rotița face mereu zoom pe timp. Ctrl + rotița pe undă face celălalt zoom; Shift + rotița derulează stânga-dreapta.')),
        h('label', { class: 'check' }, xfade, h('span', {}, _t('Crossfade automat când suprapui două clipuri pe aceeași pistă (Multitrack)'))),
        h('label', { class: 'check' }, snapZero, h('span', {}, _t('Lipește selecția de trecerile prin zero (Editor): tăieturile nu mai fac clic'))),
        h('label', { class: 'check' }, menuHelp, h('span', {}, _t('Meniuri: arată lângă meniu ce face fiecare element, când ții mouse-ul pe el'))),
        h('label', { class: 'field' }, h('span', {}, _t('Salvare automată')), auto),
        h('p', { class: 'muted' }, _t('Proiectul Multitrack se salvează singur (după ce l-ai salvat o dată). Din Editor se păstrează o copie de siguranță, oferită la pornire dacă programul s-a închis neașteptat.')),
        h('h3', {}, _t('Aparate audio')),
        h('div', { class: 'field' }, h('span', {}, _t('Sunetul iese pe (căști, boxe)')), h('span', { class: 'dev-row' }, outSel, h('button', { type: 'button', class: 'btn small', 'data-role': 'test-tone', onClick: async () => (await chooseDevice('output', outSel.value), testTone()) }, _t('Probează')))),
        h('label', { class: 'field' }, h('span', {}, _t('Înregistrez de pe (microfon, mixer)')), mic),
        h('div', { class: 'field' }, h('span', {}, _t('Corecție de întârziere (ms)')), lat),
        micHint,
        h('div', { class: 'field' }, h('span', {}, _t('Formatul înregistrărilor noi')), recFmtBtn),
        h('label', { class: 'check' }, recAsk, h('span', {}, _t('Întreabă formatul la fiecare înregistrare, în Editor și în Multitrack (ca în Cool Edit Pro)'))),
        h('label', { class: 'check' }, mtAsk, h('span', {}, _t('Multitrack: întreabă cum convertesc un fișier cu altă rată decât proiectul'))),
        h('label', { class: 'field' }, h('span', {}, _t('Rata de eșantionare')), rate),
        h('p', { class: 'muted' }, _t('Toate fișierele se convertesc automat la această rată. Schimbarea se aplică după repornirea programului.')),
        h('h3', {}, _t('Actualizări')),
        h('div', { class: 'field' }, h('span', {}, _t('Versiunea ta: {0}', VERSION)), h('button', { type: 'button', class: 'btn small', 'data-role': 'update-now', onClick: () => this.updater.check() }, _t('Caută o versiune nouă'))),
        this.previousRow(),
        h('label', { class: 'check' }, updAuto, h('span', {}, _t('Caută singur la fiecare pornire și anunță-mă când e o versiune nouă'))),
        h('p', { class: 'muted' }, _t('Programul întreabă doar pagina lui de pe GitHub care sunt versiunile; nu trimite nimic despre tine sau despre fișierele tale.')),
        h('h3', {}, _t('Bare de butoane')),
        h(
          'div',
          { class: 'btn-row' },
          h('button', { class: 'btn', 'data-role': 'customize-ed', onClick: () => customizeToolbar(this.editor.toolbarMgr) }, _t('Personalizează bara Editorului…')),
          h('button', { class: 'btn', 'data-role': 'customize-mt', onClick: () => customizeToolbar(this.multitrack.toolbarMgr) }, _t('Personalizează bara Multitrack…')),
        ),
        h('p', { class: 'muted' }, _t('Alegi ce butoane se văd, în ce ordine și cum arată. Merge și cu click dreapta pe bară.')),
        h('h3', {}, _t('Scurtături')),
        h(
          'div',
          { class: 'btn-row' },
          h('button', { class: 'btn accent', 'data-role': 'edit-keys', onClick: () => shortcutsDialog(() => (this.statusHint.textContent = statusHint())) }, _t('Editează scurtăturile…')),
        ),
        h('p', { class: 'muted' }, _t("Toate cele {0} de comenzi de la tastatură se pot schimba: alegi tasta (sau o combinație cu Ctrl, Shift, Alt) pentru fiecare.", keyCount)),
        h('div', { class: 'keys' }, ...keys.map(([k, d]) => h('div', { class: 'key-row' }, h('kbd', {}, k), h('span', {}, d)))),
        h('p', { class: 'muted small' }, _t("Studio Master {0} · MP3: {1} · Funcționează offline (pe internet doar ca să afle de o versiune nouă, dacă vrei).", VERSION, mp3Available() ? 'lamejs (LGPL)' : _t('indisponibil'))),
        h('p', { class: 'muted small' }, _t('Exemplele audio: „it’s a jazz thing” de smiling cynic (Christopher Hawes), licența CC BY 3.0, fragmente scurtate.')),
      ),
      buttons: [
        { label: _t('Închide'), value: null },
        { label: _t('Salvează'), value: 'save', primary: true },
      ],
    });
    if (v === 'save') setSettings({ appearance: look });
    applyTheme(); // la „Închide” se revine la aspectul salvat
    if (v === 'save') {
      if (outSel.value !== ch.out) await chooseDevice('output', outSel.value);
      if (mic.value !== ch.in) await chooseDevice('input', mic.value);
      if (tfSel.value !== (s.timeFormat || 'dec')) setTimeFormat(tfSel.value);
      setSettings({ update: { ...updateSettings(), auto: updAuto.checked } });
      if (wheelSel.value !== (s.wheelWave || 'amp')) {
        setSettings({ wheelWave: wheelSel.value });
        if (this.editor.hint) this.editor.hint.textContent = this.editor.wheelHint();
        if (this.statusHint && !this.readoutOn) this.statusHint.textContent = statusHint();
      }
      setSettings({ wheelWave: wheelSel.value, menuHelp: menuHelp.checked, logoMotion: logoMotion.checked, taskbarMotion: taskbarMotion.checked, snapZero: snapZero.checked, autoCrossfade: xfade.checked, startView: start.value, autosaveMinutes: parseInt(auto.value, 10), recordLatencyMs: parseFloat(lat.value) || 0, recFormatAsk: recAsk.checked, mtConvertAsk: mtAsk.checked });
      const sr = parseInt(rate.value, 10);
      if (sr !== s.sampleRate) {
        setSettings({ sampleRate: sr });
        toast(_t('Rata nouă se aplică după ce repornești Studio Master.'), 'info', 6000);
      }
      if (langSel.value !== lang()) this.setLanguage(langSel.value);
    }
  }

  /** Schimbă limba: interfața se reface (fereastra se reîncarcă) dacă nu e nimic nesalvat. */
  setLanguage(l) {
    setSettings({ lang: l });
    platform.setLanguage(l);
    if (this.isDirty()) {
      toast(l === 'ro' ? _t('Limba se schimbă la următoarea pornire (ai modificări nesalvate).') : 'The language will change the next time you start Studio Master (you have unsaved changes).', 'info', 7000);
      return;
    }
    // ?lang= din adresă (doar la teste) ar avea întâietate: atunci îl scot din adresă
    if (/[?&]lang=/.test(window.location.search)) {
      const u = new URL(window.location.href);
      u.searchParams.delete('lang');
      window.location.replace(u.toString());
    } else window.location.reload();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.app = new App();
  // pentru verificările automate: redarea și exportul trebuie să sune identic
  window.studioCheck = { renderPlayback, mixBlock, serializeProject, averageSpectrum, tempoOf, stereoColumn, SPECTRO_LUT };
});
