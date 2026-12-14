// Sincronizarea cu alte aparate și programe (1.33, varianta B aleasă de proprietar: butonul „SYNC” sub ceasul mare,
// mereu la vedere, cu setările într-un meniu mic).
//  - „Trimite timpul”: Studio Master e ceasul. La redare pleacă MTC (sferturile de cadru, la timp cu ce se aude), la
//    Play / Stop / mutarea cursorului timpul întreg și, dacă e bifat, comenzile MMC; la cerere și ceasul MIDI (tempo).
//  - „Urmează timpul”: alt aparat e ceasul. Când vine MTC, Studio Master pornește de unde spune timpul primit, se
//    ține după el (dacă se depărtează, sare la loc) și se oprește când timpul nu mai vine.
// Setările stau în `settings.sync`; aparatele sunt cele din Web MIDI (le deschide controlerul MIDI, ui/midilearn.js),
// de data asta *cu* porturile virtuale („Midi Through”), prin care se leagă programele de pe același calculator.

import { h, toast, setTip } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { getAudioContext } from '../audio/engine.js';
import { projectDuration } from '../state/project.js';
import { PLAY_LEAD } from '../audio/player.js';
import { currentTempo } from '../audio/timefmt.js';
import { SYNC_RATE_IDS, rateOf, fmtTcSec, parseTc, secondsToTc, fmtTc, qfEvents, firstCycleK, fullFrameMsg, mmcMsg, mmcLocateMsg, clockEvents, clockStart, CLOCK, MtcReader } from '../audio/mtc.js';
import { syncButtons } from './transport.js';
import { _t } from '../i18n.js';

const TICK = 20; // ms între programări
const LOOKAHEAD = 0.1; // secunde programate înainte
const JUMP = 0.08; // o săritură a cursorului (buclă, mutat în timpul redării) față de cât ar fi trebuit să meargă
const TIMEOUT = 250; // ms fără MTC = celălalt aparat s-a oprit
const DRIFT = 0.1; // secunde de depărtare față de timpul primit, de la care se sare la loc
const FIX_GAP = 1000; // ms între două sărituri la loc

export const SYNC_DEFAULTS = Object.freeze({ mode: 'off', port: '', rate: '25', offset: '00:00:00:00', mmc: true, clock: false });
export const SYNC_MODES = ['off', 'send', 'follow'];

/** Setările de sincronizare, completate și în limite. */
export function syncCfg(s) {
  const c = { ...SYNC_DEFAULTS, ...(s || {}) };
  if (!SYNC_MODES.includes(c.mode)) c.mode = 'off';
  if (!SYNC_RATE_IDS.includes(String(c.rate))) c.rate = '25';
  c.rate = String(c.rate);
  c.port = typeof c.port === 'string' ? c.port : '';
  c.mmc = c.mmc !== false;
  c.clock = !!c.clock;
  if (!isFinite(parseTc(c.offset, c.rate))) c.offset = SYNC_DEFAULTS.offset;
  return c;
}

const TIPS = {
  off: () => _t('Sincronizarea cu alte aparate (MTC / MMC) e oprită. Clic = setări.'),
  send: () => _t('Sincronizare: Studio Master trimite timpul (MTC) spre celelalte aparate. Clic = setări.'),
  wait: () => _t('Sincronizare: aștept timpul de la celălalt aparat (sau niciun aparat MIDI conectat). Clic = setări.'),
  lock: () => _t('Sincronizare: Studio Master urmează timpul primit de la celălalt aparat. Clic = setări.'),
};

const latency = () => {
  const ctx = getAudioContext();
  return (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
};

export class SyncController {
  constructor(app) {
    this.app = app;
    this.reader = new MtcReader();
    this.tx = null; // trimiterea în curs: {pos, perf, speed, k, j, wait}
    this.idlePos = null; // unde era cursorul oprit (ca o mutare să trimită timpul nou)
    this.idleAt = 0;
    this.rx = { lastQf: -Infinity, pos: 0, at: 0, chasing: false, hold: false, fix: 0, busy: false, rate: null };
    this.timer = 0;
    this.pop = null;
    this.lastRender = '';
    this.sentCount = 0;
    window.addEventListener('sync-open', (e) => this.toggle(e.detail));
    this.apply();
  }

  get cfg() {
    return syncCfg(getSettings().sync);
  }

  /** Întârzierea ieșirii audio (secunde): ce se calculează acum se aude peste atât. */
  latency() {
    return latency();
  }

  save(patch) {
    const before = this.cfg;
    setSettings({ sync: syncCfg({ ...before, ...patch }) });
    if (patch.mode && patch.mode !== before.mode) this.resetState();
    this.apply();
  }

  /** Începutul proiectului pe ceasul MTC (de ex. 01:00:00:00 = 3600 s). */
  get offSec() {
    const c = this.cfg;
    const v = parseTc(c.offset, c.rate);
    return isFinite(v) ? v : 0;
  }

  /** Un timp primit (MMC „mută la”) → locul din proiect. Cu sincronizarea oprită rămâne cum e. */
  fromTimecode(sec) {
    return this.cfg.mode === 'off' ? sec : Math.max(0, sec - this.offSec);
  }

  resetState() {
    this.tx = null;
    this.idlePos = null;
    this.reader.reset();
    this.rx = { lastQf: -Infinity, pos: 0, at: 0, chasing: false, hold: false, fix: 0, busy: false, rate: null };
  }

  apply() {
    const on = this.cfg.mode !== 'off';
    if (on && !this.timer) this.timer = setInterval(() => this.tick(), TICK);
    if (!on && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    this.render(true);
  }

  // ---------------------------------------------------------------- aparatele
  ports(kind) {
    const a = this.app.midi && this.app.midi.access;
    if (!a || !a[kind]) return [];
    return [...a[kind].values()].filter((p) => p.state !== 'disconnected');
  }

  /** Ieșirile spre care pleacă timpul: aparatul ales sau toate. */
  outputs() {
    const port = this.cfg.port;
    const all = this.ports('outputs');
    return port ? all.filter((p) => p.name === port) : all;
  }

  /** Aparatele s-au schimbat (le anunță controlerul MIDI). */
  bindPorts() {
    this.render(true);
    if (this.pop) this.fillPorts();
  }

  send(outs, msg, at) {
    const now = performance.now();
    const midi = this.app.midi;
    if (msg[0] === 0xf0 && midi) {
      // ecoul (un aparat care trimite înapoi ce primește) nu e o apăsare; lista ține doar ce e de curând
      midi.sent = midi.sent.filter((x) => now - x.t < 1000);
      midi.sent.push({ sig: msg.join(','), t: now });
    }
    for (const o of outs) {
      try {
        if (at != null && at > now + 1) o.send(msg, at);
        else o.send(msg);
        this.sentCount++;
      } catch {
        /* aparatul s-a deconectat sau nu primește SysEx */
      }
    }
  }

  // ---------------------------------------------------------------- partea afișată (Editor sau Multitrack)
  /** {playing, pos (s), speed, rec, end} pentru partea afișată; null dacă nu e nimic de redat. */
  adapter() {
    const app = this.app;
    if (app.active === 'editor') {
      const ed = app.editor;
      if (!ed.buf) return null;
      const sr = ed.buf.sampleRate;
      return { playing: !!ed.player.playing, pos: ed.playheadFrame / sr, speed: ed.player.playing && ed.player.sp ? app.playSpeed : 1, rec: !!ed.rec, end: ed.buf.length / sr };
    }
    const mt = app.multitrack;
    const p = mt.player;
    return { playing: !!p.playing, pos: mt.playhead, speed: p.playing && p.sp ? p.speed : 1, rec: !!mt.rec, end: projectDuration(mt.project) };
  }

  async playFrom(sec) {
    const v = this.app.view;
    if (v.playFrom) await v.playFrom(sec);
  }

  stopHere() {
    const app = this.app;
    if (app.active === 'editor') app.editor.stopPlay(false);
    else app.multitrack.stop(false);
  }

  locate(sec) {
    const app = this.app;
    if (app.active === 'editor') {
      const ed = app.editor;
      if (ed.buf) ed.setCursor(Math.max(0, Math.min(ed.buf.length, Math.round(sec * ed.buf.sampleRate))));
    } else app.multitrack.seek(sec, false);
  }

  // ---------------------------------------------------------------- la fiecare 20 ms
  tick() {
    const c = this.cfg;
    const now = performance.now();
    if (c.mode === 'send') this.tickSend(c, now);
    else if (c.mode === 'follow') this.tickFollow(now);
    this.render();
  }

  tickSend(c, now) {
    const a = this.adapter();
    const outs = this.outputs();
    if (!a || !outs.length) {
      this.tx = null;
      return;
    }
    const rate = rateOf(c.rate);
    const off = this.offSec;
    if (!a.playing) {
      if (this.tx) this.txStop(c, outs, a);
      // cursorul mutat cât e oprit: timpul nou (și „mută la”), ca celelalte aparate să vină în același loc
      if (this.idlePos == null || (Math.abs(a.pos - this.idlePos) > 0.5 / rate.real && now - this.idleAt > 60)) {
        const first = this.idlePos == null;
        this.idlePos = a.pos;
        this.idleAt = now;
        this.send(outs, fullFrameMsg(a.pos + off, rate));
        if (c.mmc && !first) this.send(outs, mmcLocateMsg(a.pos + off, rate));
      }
      return;
    }
    if (!this.tx) {
      // Play: „mută la” + Play, timpul întreg; sferturile pornesc când cursorul chiar merge (după pregătire)
      this.send(outs, fullFrameMsg(a.pos + off, rate));
      if (c.mmc) {
        this.send(outs, mmcLocateMsg(a.pos + off, rate));
        this.send(outs, mmcMsg('play'));
      }
      this.tx = { wait: a.pos, pos: a.pos, perf: now, speed: a.speed, k: null, j: null };
      if (c.clock) this.clockStartAt(c, outs, a.pos, false);
      return;
    }
    const tx = this.tx;
    if (tx.wait != null) {
      if (Math.abs(a.pos - tx.wait) < 1e-4) return; // încă se pregătește (redarea pornește după `PLAY_LEAD`)
      tx.wait = null;
      this.anchor(a, now, off, rate, tx.k);
    } else {
      const pred = tx.pos + ((now - tx.perf) / 1000) * tx.speed;
      const err = a.pos - pred;
      if (a.speed !== tx.speed) {
        // altă viteză: redarea repornește din același loc; sferturile continuă de unde erau
        this.anchor(a, now, off, rate, tx.k);
        tx.wait = a.pos;
        return;
      }
      if (Math.abs(err) > JUMP) return this.jumped(c, outs, a, now, off, rate);
      else {
        // ceasul audio merge în pași (cât un bloc de sunet): corecția e lină, ca sferturile să vină la distanțe egale
        tx.pos = pred + err * 0.15;
        tx.perf = now;
      }
    }
    this.schedule(c, outs, now, off, rate);
  }

  anchor(a, now, off, rate, k = null) {
    const tx = this.tx;
    tx.pos = a.pos;
    tx.perf = now;
    tx.speed = a.speed;
    tx.k = k != null ? k : firstCycleK(a.pos + off, rate);
  }

  /** Cursorul a sărit în timpul redării (bucla, „înapoi 5 s”): timpul întreg, „mută la” și sferturile de la locul nou. */
  jumped(c, outs, a, now, off, rate) {
    this.send(outs, fullFrameMsg(a.pos + off, rate));
    if (c.mmc) this.send(outs, mmcLocateMsg(a.pos + off, rate));
    this.anchor(a, now, off, rate);
    this.tx.k = null; // sferturile o iau de la locul nou, cu un rând întreg, după ce redarea chiar merge
    this.tx.wait = a.pos;
    if (c.clock) this.clockStartAt(c, outs, a.pos, true);
  }

  clockStartAt(c, outs, pos, restart) {
    const tp = currentTempo();
    if (restart) this.send(outs, CLOCK.stop);
    const st = clockStart(pos, tp);
    for (const m of st.msgs) this.send(outs, m);
    this.tx.j = st.j;
  }

  /** Trimite (cu momentul exact) ce urmează în următoarea zecime de secundă. */
  schedule(c, outs, now, off, rate) {
    const tx = this.tx;
    const lat = latency();
    const until = tx.pos + LOOKAHEAD * tx.speed;
    const at = (p) => now + ((p - tx.pos) / tx.speed + lat) * 1000;
    const evs = qfEvents(null, until + off, rate, tx.k);
    for (const e of evs) this.send(outs, e.msg, at(e.time - off));
    if (evs.length) tx.k = evs[evs.length - 1].k + 1;
    if (c.clock && tx.j != null) {
      const ce = clockEvents(null, until, currentTempo(), tx.j);
      for (const e of ce) this.send(outs, CLOCK.tick, at(e.time));
      if (ce.length) tx.j = ce[ce.length - 1].j + 1;
    }
  }

  txStop(c, outs, a) {
    const rate = rateOf(c.rate);
    if (c.mmc) this.send(outs, mmcMsg('stop'));
    if (c.clock) this.send(outs, CLOCK.stop);
    for (const o of outs) if (typeof o.clear === 'function') o.clear(); // sferturile programate pentru mai târziu
    this.send(outs, fullFrameMsg(a.pos + this.offSec, rate));
    this.tx = null;
    this.idlePos = a.pos;
    this.idleAt = performance.now();
  }

  // ---------------------------------------------------------------- urmărirea (alt aparat e ceasul)
  /** Un mesaj MTC de la un aparat (`from` = numele lui), primit la momentul `t` (ms). */
  onMtc(m, from, t = performance.now()) {
    const c = this.cfg;
    if (c.mode !== 'follow') return;
    if (c.port && from && from !== c.port) return;
    const r = this.reader.feed(m, t);
    if (!r) return;
    const rx = this.rx;
    rx.rate = r.rate;
    const pos = r.time - this.offSec;
    const a = this.adapter();
    if (r.kind === 'full') {
      // timpul întreg: celălalt aparat s-a mutat sau s-a oprit; vin după el (și aștept să pornească din nou)
      rx.pos = pos;
      rx.at = t;
      rx.full = true;
      if (!a || a.rec) return;
      if (a.playing && rx.chasing) this.stopHere();
      rx.chasing = false;
      this.locate(Math.max(0, pos));
      this.render();
      return;
    }
    rx.lastQf = t;
    rx.pos = pos;
    rx.at = t;
    rx.full = false;
    this.chase(a);
  }

  /** Locul din proiect unde e acum celălalt aparat. */
  masterPos(now = performance.now()) {
    return this.rx.pos + (now - this.rx.at) / 1000;
  }

  chase(a) {
    const rx = this.rx;
    if (!a || a.rec || rx.busy) return;
    const now = performance.now();
    const target = this.masterPos(now);
    if (!a.playing) {
      if (rx.chasing || rx.hold) {
        // oprit de mână (sau s-a terminat) cât timp celălalt aparat încă merge: nu pornesc iar până nu se oprește și el
        rx.chasing = false;
        rx.hold = true;
        return;
      }
      if (target < 0 || target >= a.end - 0.05) return; // înainte de începutul proiectului sau după sfârșit: aștept
      rx.chasing = true;
      rx.fix = now;
      this.start(target + PLAY_LEAD + latency());
      return;
    }
    rx.chasing = true;
    const drift = a.pos - latency() - target;
    if (Math.abs(drift) > DRIFT && now - rx.fix > FIX_GAP) {
      rx.fix = now;
      this.start(target + PLAY_LEAD + latency());
    }
  }

  async start(sec) {
    const rx = this.rx;
    rx.busy = true;
    try {
      if (this.app.playSpeed !== 1) this.app.setPlaySpeed(1, true); // după timpul altuia se merge cu viteza normală
      await this.playFrom(Math.max(0, sec));
    } finally {
      rx.busy = false;
    }
  }

  tickFollow(now) {
    const rx = this.rx;
    if (now - rx.lastQf <= TIMEOUT) return;
    rx.hold = false;
    if (rx.chasing && !rx.busy) {
      // celălalt aparat s-a oprit (nu mai vine timpul)
      rx.chasing = false;
      const a = this.adapter();
      if (a && a.playing && !a.rec) this.stopHere();
    }
  }

  // ---------------------------------------------------------------- butonul și meniul
  /** Starea pentru buton: off | send | wait | lock, și textul mic de lângă „SYNC”. */
  status() {
    const c = this.cfg;
    const r = rateOf(c.rate);
    const fps = r.drop ? '29,97' : String(r.fps);
    if (c.mode === 'off') return { state: 'off', short: _t('oprită'), long: _t('Sincronizarea e oprită.') };
    const midi = !!(this.app.midi && this.app.midi.access);
    if (!midi) return { state: 'wait', short: c.mode === 'send' ? _t('trimite · {0}', fps) : _t('urmează · {0}', fps), long: _t('MIDI nu e disponibil aici (niciun aparat).') };
    if (c.mode === 'send') {
      const a = this.adapter();
      const outs = this.outputs();
      const tc = a ? fmtTcSec(a.pos + this.offSec, r) : '--:--:--:--';
      if (!outs.length) return { state: 'wait', short: _t('trimite · {0}', fps), long: c.port ? _t('Aparatul „{0}” nu e conectat.', c.port) : _t('Niciun aparat MIDI conectat.') };
      return { state: 'send', short: _t('trimite · {0}', fps), long: a && a.playing ? _t('{0} · trimit', tc) : _t('{0} · gata (pornește cu Play)', tc), tc };
    }
    const live = performance.now() - this.rx.lastQf <= TIMEOUT;
    const rr = this.rx.rate || r;
    if (live) {
      const tc = fmtTc(secondsToTc(this.masterPos() + this.offSec, rr));
      return { state: 'lock', short: _t('urmează · {0}', fps), long: this.rx.hold ? _t('{0} · primesc timpul, dar ai oprit tu (aștept să se oprească și celălalt aparat)', tc) : _t('{0} · urmez timpul primit', tc), tc };
    }
    return { state: 'wait', short: _t('aștept · {0}', fps), long: _t('Aștept timpul (MTC) de la celălalt aparat…') };
  }

  render(force) {
    const st = this.status();
    const key = `${st.state}|${st.short}|${st.long}`;
    if (!force && key === this.lastRender) return;
    this.lastRender = key;
    for (const b of syncButtons) {
      b.className = `sync-btn s-${st.state}`;
      b.dataset.state = st.state;
      const m = b.querySelector('.sb-m');
      if (m) m.textContent = st.short;
      setTip(b, TIPS[st.state]());
    }
    if (this.pop) this.popStatus.textContent = st.long;
  }

  toggle(anchor) {
    if (this.pop) return this.close();
    this.open(anchor);
  }

  close() {
    if (!this.pop) return;
    this.pop.remove();
    this.pop = null;
    document.removeEventListener('pointerdown', this.outside, true);
    document.removeEventListener('keydown', this.esc, true);
    window.removeEventListener('resize', this.closeFn);
  }

  open(anchor) {
    const c = this.cfg;
    const sel = (role, opts, value) => {
      const s = h('select', { class: 'input', 'data-role': role }, ...opts.map(([v, label]) => h('option', { value: v }, label)));
      s.value = value;
      return s;
    };
    const mode = sel(
      'sync-mode',
      [
        ['off', _t('Oprită')],
        ['send', _t('Trimite timpul (MTC)')],
        ['follow', _t('Urmează timpul (MTC)')],
      ],
      c.mode,
    );
    this.portSel = h('select', { class: 'input', 'data-role': 'sync-port' });
    this.portLabel = h('span', {});
    const rate = sel(
      'sync-rate',
      [
        ['24', _t('24 (film)')],
        ['25', _t('25 (EBU, TV în Europa)')],
        ['2997', _t('29,97 drop (TV NTSC)')],
        ['30', '30'],
      ],
      c.rate,
    );
    const offset = h('input', { class: 'input mono', 'data-role': 'sync-offset', value: c.offset, spellcheck: 'false', 'aria-label': _t('Începutul proiectului pe ceasul MTC') });
    const mmc = h('input', { type: 'checkbox', 'data-role': 'sync-mmc', checked: c.mmc || null });
    const clock = h('input', { type: 'checkbox', 'data-role': 'sync-clock', checked: c.clock || null });
    this.clockText = h('span', {});
    this.popStatus = h('div', { class: 'sp-stat', 'data-role': 'sync-status' });
    this.popHelp = h('p', { class: 'sp-help muted', 'data-role': 'sync-help' });
    this.sendOnly = [h('label', { class: 'check' }, mmc, h('span', {}, _t('Și comenzile MMC (Play / Stop / mută la)'))), h('label', { class: 'check' }, clock, this.clockText)];
    const row = (label, el) => h('div', { class: 'sp-row' }, h('span', { class: 'sp-label' }, label), el);
    this.pop = h(
      'div',
      { class: 'sync-pop', 'data-role': 'sync-pop', role: 'dialog', 'aria-label': _t('Sincronizare (MTC / MMC)') },
      h('div', { class: 'sp-title' }, _t('Sincronizare (MTC / MMC)')),
      row(_t('Programul'), mode),
      row(this.portLabel, this.portSel),
      row(_t('Cadre / s'), rate),
      row(_t('Începe la'), offset),
      ...this.sendOnly,
      this.popStatus,
      this.popHelp,
    );
    this.pop.addEventListener('keydown', (e) => e.stopPropagation()); // tastele scrise aici nu pornesc scurtăturile
    mode.addEventListener('change', () => {
      this.save({ mode: mode.value });
      this.fillPorts();
    });
    this.portSel.addEventListener('change', () => this.save({ port: this.portSel.value }));
    rate.addEventListener('change', () => {
      // începutul rămâne același număr de cadre, dacă se poate (29 de cadre nu există la 25 pe secundă)
      const r = rateOf(rate.value);
      const parts = String(this.cfg.offset).split(/[:;.]/).map(Number);
      if (parts.length === 4 && parts[3] >= r.fps) parts[3] = r.fps - 1;
      const text = parts.map((n) => String(n).padStart(2, '0')).join(':');
      const ok = isFinite(parseTc(text, r));
      this.save({ rate: rate.value, offset: ok ? fmtTcSec(parseTc(text, r), r) : SYNC_DEFAULTS.offset });
      offset.value = this.cfg.offset;
    });
    const commit = () => {
      const v = parseTc(offset.value, this.cfg.rate);
      if (!isFinite(v)) {
        toast(_t('Scrie timpul ca 01:00:00:00 (ore:minute:secunde:cadre).'), 'error', 3500);
        offset.value = this.cfg.offset;
        return;
      }
      this.save({ offset: fmtTcSec(v, this.cfg.rate) });
      offset.value = this.cfg.offset;
    };
    offset.addEventListener('change', commit);
    offset.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') offset.blur();
      if (e.key === 'Escape') {
        offset.value = this.cfg.offset;
        offset.blur();
      }
    });
    offset.addEventListener('focus', () => offset.select());
    mmc.addEventListener('change', () => this.save({ mmc: mmc.checked }));
    clock.addEventListener('change', () => this.save({ clock: clock.checked }));
    document.body.append(this.pop);
    this.fillPorts();
    this.render(true);
    this.place(anchor);
    this.outside = (e) => {
      if (this.pop && !this.pop.contains(e.target) && !(anchor && anchor.contains(e.target))) this.close();
    };
    this.esc = (e) => {
      if (e.key === 'Escape' && this.pop) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      }
    };
    this.closeFn = () => this.close();
    document.addEventListener('pointerdown', this.outside, true);
    document.addEventListener('keydown', this.esc, true);
    window.addEventListener('resize', this.closeFn);
  }

  /** Meniul deasupra butonului (sau dedesubt, dacă sus nu e loc), în fereastră. */
  place(anchor) {
    const p = this.pop;
    const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: 20, top: window.innerHeight - 40, bottom: window.innerHeight - 20 };
    const w = p.offsetWidth;
    const hh = p.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
    const top = r.top - hh - 8 >= 8 ? r.top - hh - 8 : Math.min(window.innerHeight - hh - 8, r.bottom + 8);
    p.style.left = `${left}px`;
    p.style.top = `${Math.max(8, top)}px`;
  }

  /** Lista aparatelor (ieșiri la „Trimite”, intrări la „Urmează”) și ce se vede după mod. */
  fillPorts() {
    if (!this.pop) return;
    const c = this.cfg;
    const follow = c.mode === 'follow';
    const names = [...new Set(this.ports(follow ? 'inputs' : 'outputs').map((p) => p.name))];
    const opts = [h('option', { value: '' }, _t('Toate aparatele'))];
    for (const n of names) opts.push(h('option', { value: n }, n));
    if (c.port && !names.includes(c.port)) opts.push(h('option', { value: c.port }, _t('{0} (neconectat)', c.port)));
    this.portSel.replaceChildren(...opts);
    this.portSel.value = c.port;
    this.portLabel.textContent = follow ? _t('De la') : _t('Spre');
    this.portSel.disabled = c.mode === 'off';
    for (const el of this.sendOnly) el.hidden = follow;
    this.clockText.textContent = _t('Și ceasul MIDI după tempo-ul proiectului ({0} BPM), pentru tobe electronice și aparate cu ritm', Math.round(currentTempo().bpm));
    this.popHelp.textContent =
      c.mode === 'send'
        ? _t('Studio Master e ceasul: celelalte aparate (un mixer, un aparat video, alt program) merg după el. Pe un singur calculator, alege „Midi Through” și în celălalt program.')
        : follow
          ? _t('Alt aparat e ceasul: Studio Master pornește, se oprește și se mută singur după timpul primit. Comenzile MMC primite merg dacă e bifat „Automat” la controlerul MIDI.')
          : _t('Pentru lucrul cu alte aparate: un mixer digital, un aparat video sau alt program de pe calculator.');
  }
}
