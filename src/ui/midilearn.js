// Controlerul USB / MIDI (1.31, varianta C aleasă de proprietar: modul „Învață” pe ecran, ca în programele noi).
//  - Controlerele obișnuite (Mackie Control, MMC) merg singure: Play / Stop / Rec / derulare / buclă, faderele pe
//    pistele 1–8 și pe volumul general, butoanele rotative pe panoramare, rotița pe cursor; luminile Play / Rec / buclă.
//  - Orice alt buton: butonul „MIDI” de sus (sau lumina din bara de jos) pornește modul „Învață”: tot ce se poate comanda
//    se încadrează; clic pe un buton sau un glisor din program, apoi miști butonul de pe controler — legat. Click dreapta
//    pe ceva legat = dezlegare. „Legăturile…” arată lista, aparatele și opțiunile.
// Legăturile se țin în setări (`settings.midi.map`: [{key, target}]); ținta = un buton cu `data-action` (merge în
// ambele părți: mt- / ed-), un control de pe pista N, volumul general sau cursorul.

import { h, icon, toast, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { parseMidi, keyOf, keyLabel, learnable, autoTarget, isContinuous, absValue, relDelta, isPress, ledMessages, MACKIE_BUTTONS } from '../audio/midictl.js';
import { SHORT } from './toolbar.js';
import { _t } from '../i18n.js';

// porturile virtuale care trimit înapoi tot ce primesc („Midi Through” din ALSA, „Through” din alte sisteme): nu sunt
// controlere. 1.31.1: luminile trimise acolo se întorceau ca apăsări de Play / Stop și opreau redarea imediat.
export const THROUGH_PORT = /\bthrough\b/i;
const ECHO_MS = 250; // un mesaj identic cu o lumină trimisă acum o clipă = ecou, nu apăsare

const ASSIGNABLE = '[data-action], .track-head input[type=range], .track-head .tog-mute, .track-head .tog-solo, .track-head .tog-arm, [data-item$="master"] input[type=range], [data-role$="-timer"]';
const tr = (s, ...a) => _t(s, ...a);

export class MidiController {
  constructor(app) {
    this.app = app;
    this.access = null;
    this.available = false;
    this.inputs = [];
    this.outputs = [];
    this.learning = false;
    this.pending = null; // ținta aleasă, care așteaptă un buton de pe controler
    this.last = null; // ultimul mesaj (pentru bandă și listă)
    this.prevCC = new Map();
    this.ledState = {};
    this.mackie = new Set(); // aparatele care au trimis deja ceva Mackie: doar ele primesc luminile
    this.sent = []; // [{sig, t}] luminile trimise de curând (ca un ecou să nu fie luat drept apăsare)
    this.status = h('button', { type: 'button', class: 'status-midi', 'data-role': 'midi-status', title: _t('Controlerul MIDI: clic = modul Învață') });
    this.status.addEventListener('click', () => this.toggleLearn());
    this.renderStatus();
    this.layer = h('div', { class: 'midi-layer', 'data-role': 'midi-layer', hidden: true });
    this.bannerText = h('span', { class: 'mb-text', 'data-role': 'midi-banner-text' });
    this.bannerLast = h('span', { class: 'mb-last', 'data-role': 'midi-last' });
    const listBtn = h('button', { type: 'button', class: 'btn small', 'data-role': 'midi-list' }, _t('Legăturile…'));
    listBtn.addEventListener('click', () => this.listDialog());
    const done = h('button', { type: 'button', class: 'btn small primary', 'data-role': 'midi-done' }, _t('Gata'));
    done.addEventListener('click', () => this.setLearn(false));
    this.banner = h('div', { class: 'midi-banner', 'data-role': 'midi-banner', hidden: true }, h('span', { class: 'mb-dot' }), this.bannerText, this.bannerLast, listBtn, done);
    document.body.append(this.layer, this.banner);
    // în modul „Învață”: clic pe ceva ce se poate comanda = îl alegi (nu se apasă)
    const grab = (e) => {
      if (!this.learning || this.banner.contains(e.target) || e.target.closest('.modal-back, .ctx-menu')) return;
      const el = e.target.closest && e.target.closest(ASSIGNABLE);
      if (!el || !this.app.view.root.contains(el)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'pointerdown' && e.button === 0) this.pick(el);
      if (e.type === 'contextmenu') this.unbindEl(el);
    };
    for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu']) document.addEventListener(t, grab, true);
    document.addEventListener(
      'keydown',
      (e) => {
        if (this.learning && e.key === 'Escape' && !document.querySelector('.modal-back')) {
          e.preventDefault();
          e.stopImmediatePropagation();
          if (this.pending) {
            this.pending = null;
            this.refresh();
          } else this.setLearn(false);
        }
      },
      true,
    );
    window.addEventListener('resize', () => this.learning && this.refresh());
    setInterval(() => this.tick(), 250);
  }

  get cfg() {
    const m = getSettings().midi || {};
    return { auto: m.auto !== false, leds: m.leds !== false, map: Array.isArray(m.map) ? m.map : [] };
  }

  save(patch) {
    setSettings({ midi: { ...this.cfg, ...patch } });
  }

  // ---------------------------------------------------------------- aparatele (Web MIDI)
  async init() {
    if (typeof navigator === 'undefined' || !navigator.requestMIDIAccess) return this.renderStatus();
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: true }); // cu SysEx: comenzile MMC
    } catch {
      try {
        this.access = await navigator.requestMIDIAccess();
      } catch {
        this.access = null;
      }
    }
    this.available = !!this.access;
    if (this.access) {
      this.access.onstatechange = () => this.bindPorts();
      this.bindPorts();
    }
    this.renderStatus();
  }

  bindPorts() {
    if (!this.access) return;
    const before = this.inputs.map((p) => p.id).join();
    const real = (p) => p.state !== 'disconnected' && !THROUGH_PORT.test(p.name || '');
    // porturile virtuale nu sunt controlere; prin ele vine doar timpul altui program (sincronizarea MTC, 1.33)
    for (const p of this.access.inputs.values()) if (!real(p)) p.onmidimessage = p.state === 'disconnected' ? null : (e) => this.handleThrough(e.data, p.name);
    this.inputs = [...this.access.inputs.values()].filter(real);
    this.outputs = [...this.access.outputs.values()].filter(real);
    for (const p of this.inputs) p.onmidimessage = (e) => this.handle(e.data, p.name);
    const now = this.inputs.map((p) => p.id).join();
    if (now !== before && this.inputs.length && before !== undefined && this.seen) toast(_t('Controler MIDI conectat: {0}.', this.inputs.map((p) => p.name).join(', ')), 'ok', 4000);
    this.seen = true;
    this.ledState = {};
    this.renderStatus();
    if (this.app.sync) this.app.sync.bindPorts();
  }

  renderStatus() {
    const n = this.inputs.length;
    this.status.hidden = !this.available && !this.learning;
    this.status.classList.toggle('none', !n);
    this.status.replaceChildren(h('span', { class: 'sm-led' }), n ? _t('MIDI: {0}', this.inputs[0].name + (n > 1 ? ` +${n - 1}` : '')) : _t('MIDI: niciun controler'));
  }

  // ---------------------------------------------------------------- mesajele
  /** Un mesaj de la controler (`data` = octeții). Și testele trimit pe aici. */
  handle(data, from = '') {
    const m = parseMidi(data);
    if (!m) return null;
    // timpul altui aparat (MTC): îl citește sincronizarea; nu e un buton
    if (m.type === 'mtc' || m.type === 'mtcqf') {
      if (this.app.sync) this.app.sync.onMtc(m, from, performance.now());
      return null;
    }
    // ecoul unei lumini trimise de noi (unele aparate trimit înapoi ce primesc): nu e o apăsare
    const sig = Array.from(data).join(',');
    const now = performance.now();
    this.sent = this.sent.filter((x) => now - x.t < ECHO_MS);
    const echo = this.sent.findIndex((x) => x.sig === sig);
    if (echo >= 0) {
      this.sent.splice(echo, 1);
      return null;
    }
    // un controler Mackie (butoane de transport sau fadere): de acum primește și luminile
    if (from && ((m.type === 'note' && m.ch === 0 && MACKIE_BUTTONS[m.num]) || (m.type === 'pb' && m.ch <= 8))) this.mackie.add(from);
    this.flash();
    const key = keyOf(m);
    this.last = { m, key, from };
    if (this.learning) this.bannerLast.textContent = this.lastText();
    if (this.learning && this.pending && learnable(m) && key) {
      this.bind(key, this.pending);
      this.pending = null;
      this.refresh();
      return 'learned';
    }
    const learned = key && this.cfg.map.find((x) => x.key === key);
    const target = learned ? learned.target : this.cfg.auto ? autoTarget(m) : null;
    const prev = key && m.type === 'cc' ? this.prevCC.get(key) : undefined;
    if (key && m.type === 'cc') this.prevCC.set(key, m.val);
    if (!target) return null;
    this.run(target, m, prev, !!learned);
    return target;
  }

  /** Un mesaj de pe un port virtual („Midi Through”): doar timpul (MTC) și, când urmărim alt program, comenzile MMC. */
  handleThrough(data, from = '') {
    const m = parseMidi(data);
    if (!m) return null;
    if (m.type === 'mtc' || m.type === 'mtcqf') return this.handle(data, from);
    if (m.type === 'mmc' && this.app.sync && this.app.sync.cfg.mode === 'follow') return this.handle(data, from);
    return null;
  }

  lastText() {
    const l = this.last;
    if (!l) return '';
    const v = l.m.type === 'pb' || l.m.type === 'cc' ? ` = ${l.m.val}` : l.m.type === 'note' ? ' ▼' : '';
    return _t('Ultimul: {0}', (l.key ? keyLabel(l.key, tr) : l.m.type.toUpperCase()) + v);
  }

  flash() {
    this.status.classList.add('act');
    clearTimeout(this.flashT);
    this.flashT = setTimeout(() => this.status.classList.remove('act'), 140);
  }

  /** Face ce trebuie pentru `target` (din legături sau din modul automat). */
  run(t, m, prev, learned) {
    const app = this.app;
    const view = app.view;
    if (t.kind === 'locate') {
      // timpul de pe ceasul MTC (de ex. 01:00:05:00) → locul din proiect, după începutul ales la sincronizare (1.33)
      const time = app.sync ? app.sync.fromTimecode(t.time) : t.time;
      if (view.seek) view.seek(time, true);
      else if (view.setCursor && view.buf) view.setCursor(Math.round(time * view.buf.sampleRate));
      return;
    }
    if (t.kind === 'jog') {
      const d = m.type === 'cc' ? relDelta(m.val) : 0;
      if (d) this.jog(d);
      return;
    }
    if (isContinuous(t)) {
      const el = this.elementOf(t);
      if (!el) return;
      if (t.relative && m.type === 'cc') {
        const min = +el.min;
        const max = +el.max;
        setRange(el, (+el.value - min) / (max - min) + relDelta(m.val) * 0.01);
      } else {
        const v = absValue(m);
        if (v != null) setRange(el, v);
      }
      return;
    }
    if (!isPress(m, prev)) return;
    if (t.kind === 'cmd') {
      if (t.id === 'marker' && view.markerLayer) view.markerLayer.addAtCursor();
      else if (t.id === 'undo' && view.undo) view.undo();
      return;
    }
    // MMC Play când se redă deja / Stop când e oprit (aparatele le trimit des de două ori): nu schimbă nimic
    if (m.type === 'mmc' && t.kind === 'transport') {
      const playing = !!(view.player && view.player.playing);
      if (m.cmd === 'play' && playing) return;
      if (m.cmd === 'stop' && !playing && !view.rec) return;
    }
    const el = this.elementOf(t);
    if (el && !el.disabled) el.click();
  }

  /** Rotița: mută cursorul cu câțiva pixeli pe pas (după zoom). */
  jog(d) {
    const v = this.app.view;
    if (v.seek && v.pps) return v.seek(Math.max(0, v.cursor + (d * 6) / v.pps), true);
    if (v.setCursor && v.buf) v.setCursor(Math.max(0, Math.min(v.buf.length, Math.round(v.cursor + d * 6 * v.fpp))));
  }

  // ---------------------------------------------------------------- țintele
  /** Ținta unui element din program (sau null dacă nu se poate comanda). */
  targetOf(el) {
    const a = el.closest('[data-action]');
    if (a) return { kind: 'action', id: a.dataset.action };
    const head = el.closest('.track-head');
    if (head) {
      const index = [...head.parentNode.children].indexOf(head);
      if (el.matches('input[type=range]')) return { kind: 'track', index, ctl: el.dataset.role === 'track-vol' ? 'vol' : 'pan' };
      for (const ctl of ['mute', 'solo', 'arm']) if (el.classList.contains(`tog-${ctl}`)) return { kind: 'track', index, ctl };
      return null;
    }
    if (el.closest('[data-item$="master"]')) return { kind: 'master' };
    if (el.matches('[data-role$="-timer"]')) return { kind: 'jog' };
    return null;
  }

  /** Elementul din partea afișată pentru `t` (butoanele mt- / ed- merg în amândouă). */
  elementOf(t) {
    const app = this.app;
    const root = app.view.root;
    const q = (r, s) => r.querySelector(s);
    if (t.kind === 'transport') {
      const p = app.active === 'editor' ? 'ed' : 'mt';
      return q(root, `[data-action="${p}-${t.id}"]`);
    }
    if (t.kind === 'action') {
      const other = t.id.startsWith('mt-') ? `ed-${t.id.slice(3)}` : t.id.startsWith('ed-') ? `mt-${t.id.slice(3)}` : null;
      return q(root, `[data-action="${t.id}"]`) || (other ? q(root, `[data-action="${other}"]`) : null);
    }
    if (t.kind === 'track') {
      const head = app.multitrack.root.querySelectorAll('.track-head')[t.index];
      if (!head) return null;
      if (t.ctl === 'vol') return head.querySelector('input[data-role="track-vol"]');
      if (t.ctl === 'pan') return head.querySelectorAll('input[type=range]')[1] || null;
      return head.querySelector(`.tog-${t.ctl}`);
    }
    if (t.kind === 'master') return q(root, '[data-item$="master"] input[type=range]') || q(app.multitrack.root, '[data-item$="master"] input[type=range]');
    if (t.kind === 'jog') return q(root, '[data-role$="-timer"]');
    return null;
  }

  targetLabel(t) {
    if (t.kind === 'action') {
      const el = this.elementOf(t);
      const s = SHORT[t.id] || (el && (el.getAttribute('aria-label') || el.dataset.tip)) || t.id;
      return String(s).replace(/\s*\(.*$/, '');
    }
    if (t.kind === 'transport') return { play: _t('Redă / Pauză'), stop: 'Stop', rec: _t('Înregistrează'), rew: _t('Înapoi'), ff: _t('Înainte'), loop: _t('Buclă') }[t.id] || t.id;
    if (t.kind === 'cmd') return t.id === 'marker' ? _t('Marker nou la cursor') : _t('Anulează');
    if (t.kind === 'track') return { vol: _t('Pista {0}: volum', t.index + 1), pan: _t('Pista {0}: panoramare', t.index + 1), mute: _t('Pista {0}: M (mut)', t.index + 1), solo: _t('Pista {0}: S (solo)', t.index + 1), arm: _t('Pista {0}: R (înregistrare)', t.index + 1) }[t.ctl];
    if (t.kind === 'master') return _t('Volumul general');
    if (t.kind === 'jog') return _t('Cursorul (rotița)');
    return '?';
  }

  // ---------------------------------------------------------------- legăturile
  bind(key, target) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const map = this.cfg.map.filter((x) => x.key !== key && !same(x.target, target));
    map.push({ key, target });
    this.save({ map });
    toast(_t('Legat: {0} → {1}.', keyLabel(key, tr), this.targetLabel(target)), 'ok', 3500);
  }

  unbindEl(el) {
    const t = this.targetOf(el);
    if (!t) return;
    const s = JSON.stringify(t);
    const map = this.cfg.map.filter((x) => JSON.stringify(x.target) !== s);
    if (map.length === this.cfg.map.length) return;
    this.save({ map });
    toast(_t('Dezlegat: {0}.', this.targetLabel(t)), 'info', 3000);
    this.refresh();
  }

  pick(el) {
    const t = this.targetOf(el);
    if (!t) return;
    this.pending = t;
    this.refresh();
  }

  // ---------------------------------------------------------------- modul „Învață”
  toggleLearn() {
    this.setLearn(!this.learning);
  }

  setLearn(on) {
    this.learning = !!on;
    this.pending = null;
    document.body.classList.toggle('midi-learning', this.learning);
    this.layer.hidden = !this.learning;
    this.banner.hidden = !this.learning;
    if (this.app.midiBtn) this.app.midiBtn.classList.toggle('on', this.learning);
    this.renderStatus();
    this.refresh();
  }

  /** Redesenează încadrările (la pornire, după o legătură, la fiecare sfert de secundă cât e pornit modul). */
  refresh() {
    if (!this.learning) {
      this.layer.replaceChildren();
      return;
    }
    const n = this.inputs.length;
    this.bannerText.textContent = this.pending
      ? _t('Mișcă acum butonul de pe controler pentru „{0}”… (Esc = renunț)', this.targetLabel(this.pending))
      : n
        ? _t('Modul Învață: clic pe un buton sau un glisor din program, apoi mișcă butonul de pe controler. Click dreapta = dezleagă. Esc = gata.')
        : _t('Modul Învață: niciun controler conectat. Conectează-l prin USB; poți alege deja ce vrei să legi.');
    this.bannerLast.textContent = this.lastText();
    const map = this.cfg.map;
    const pend = this.pending ? JSON.stringify(this.pending) : null;
    const parts = [h('div', { class: 'midi-dim' })];
    for (const el of this.app.view.root.querySelectorAll(ASSIGNABLE)) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4 || !el.offsetParent) continue;
      const t = this.targetOf(el);
      if (!t) continue;
      const s = JSON.stringify(t);
      const b = map.find((x) => JSON.stringify(x.target) === s);
      const now = pend === s;
      const cls = now ? 'now' : b ? 'done' : '';
      parts.push(h('div', { class: `midi-hl ${cls}`, style: { left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` } }));
      if (now || b) parts.push(h('div', { class: `midi-badge ${cls}`, 'data-role': 'midi-badge', style: { left: `${r.right - 8}px`, top: `${r.top - 13}px` } }, now ? _t('mișcă un buton…') : keyLabel(b.key, tr)));
    }
    this.layer.replaceChildren(...parts);
  }

  tick() {
    if (this.learning) this.refresh();
    this.leds();
  }

  /** Luminile Play / Stop / Rec / buclă pe controlerele Mackie (doar la schimbări). */
  leds() {
    // doar spre controlerele Mackie de la care a venit deja ceva (nu spre „Midi Through”, nu spre un pian digital,
    // care ar cânta notele luminilor)
    const outs = this.outputs.filter((o) => this.mackie.has(o.name));
    if (!outs.length || !this.cfg.leds || !this.cfg.auto) return;
    const v = this.app.view;
    const st = { play: !!(v.player && v.player.playing), rec: !!v.rec, loop: !!v.loop };
    st.stop = !st.play && !st.rec;
    const msgs = ledMessages(st, this.ledState);
    this.ledState = st;
    const t = performance.now();
    for (const msg of msgs) this.sent.push({ sig: msg.join(','), t });
    for (const o of outs) for (const msg of msgs) {
      try {
        o.send(msg);
      } catch {
        /* aparatul s-a deconectat */
      }
    }
  }

  // ---------------------------------------------------------------- lista
  async listDialog() {
    const cfg = this.cfg;
    const auto = h('input', { type: 'checkbox', checked: cfg.auto || null, 'data-role': 'midi-auto' });
    const leds = h('input', { type: 'checkbox', checked: cfg.leds || null, 'data-role': 'midi-leds' });
    const rows = h('div', { class: 'midi-rows', 'data-role': 'midi-rows' });
    const render = () => {
      const map = this.cfg.map;
      rows.replaceChildren(
        map.length
          ? h('div', { class: 'midi-row head' }, h('span', {}, _t('Pe controler')), h('span', {}, _t('În program')), h('span', {}))
          : h('p', { class: 'muted' }, _t('Nimic învățat încă. Butonul „MIDI” de sus pornește modul Învață.')),
        ...map.map((x) => {
          const del = h('button', { type: 'button', class: 'btn small icon-only', title: _t('Dezleagă'), 'data-role': 'midi-unbind' }, '✕');
          del.addEventListener('click', () => {
            this.save({ map: this.cfg.map.filter((y) => y !== x && y.key !== x.key) });
            render();
            this.refresh();
          });
          return h('div', { class: 'midi-row' }, h('span', { class: 'mono' }, keyLabel(x.key, tr)), h('span', {}, this.targetLabel(x.target)), del);
        }),
      );
    };
    render();
    const devs = this.inputs.length ? this.inputs.map((p) => h('div', { class: 'midi-dev' }, h('span', { class: 'sm-led on' }), p.name)) : [h('div', { class: 'midi-dev none' }, h('span', { class: 'sm-led' }), this.available ? _t('Niciun controler conectat.') : _t('MIDI nu e disponibil aici.'))];
    const v = await modal({
      title: _t('Controlerul MIDI'),
      className: 'midi-modal',
      body: h(
        'div',
        { class: 'form' },
        h('div', { class: 'midi-devs', 'data-role': 'midi-devs' }, ...devs),
        h('label', { class: 'check' }, auto, h('span', {}, _t('Automat: Mackie Control / MMC (Play, Stop, Rec, faderele pe pistele 1–8 și pe volumul general, butoanele rotative pe panoramare, rotița pe cursor)'))),
        h('label', { class: 'check' }, leds, h('span', {}, _t('Luminile Play / Rec / Buclă pe controler'))),
        h('h4', { class: 'midi-h' }, _t('Ce am învățat')),
        rows,
      ),
      buttons: [
        { label: _t('Dezleagă tot'), left: true, role: 'midi-clear', action: () => (this.save({ map: [] }), render(), this.refresh()) },
        { label: _t('Închide'), value: 'ok', primary: true },
      ],
    });
    this.save({ auto: auto.checked, leds: leds.checked });
    this.refresh();
    return v;
  }
}

/** Mută un glisor la `frac` (0…1) ca și cum l-ai trage: „input” acum, „change” (un pas de Ctrl+Z) după o pauză. */
export function setRange(el, frac) {
  const min = +el.min;
  const max = +el.max;
  const step = +el.step || 1;
  const v = Math.round((min + Math.max(0, Math.min(1, frac)) * (max - min)) / step) * step;
  if (+el.value === v) return;
  el.value = String(v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  clearTimeout(el.__midiT);
  el.__midiT = setTimeout(() => el.dispatchEvent(new Event('change', { bubbles: true })), 400);
}

export const midiIcon = () => icon('midi', 18);
