// Curățarea emisiunii (1.34, varianta B aleasă de proprietar): fila „Curățare” din bara din stânga, în Editor.
// „Analizează vorbirea” → recunoașterea vorbirii (whisper.cpp, pe calculator) + sunetul → locurile de tăiat, colorate
// pe undă. Se verifică unul câte unul: Space = ascultă, Shift+Space = cum sună după tăiere, Enter = taie, ⌫ = lasă,
// ← / → = anteriorul / următorul, Esc = gata. „Taie bifatele” face toate tăieturile odată (un singur Ctrl+Z).
// Din 1.35 programul învață emisiunea din perechile brut / editat și din alegerile de aici.

import { h, toast, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { _t, dec } from '../i18n.js';
import { formatTime } from '../audio/util.js';
import * as ops from '../audio/editops.js';
import { removeCuts, mapThroughCuts } from '../audio/silence.js';
import { analyzeShow, planApply, applyDucks, savedSeconds, wordsThroughCuts, audioKey, nameKey, envelope, sameEnvelope, CATS } from '../audio/showclean.js';
import { asrAvailable, asrStatus, asrCancel, toAsrMono, transcribe, cacheGet, cachePut } from './asrclient.js';
import { ensureAsrModel, mb } from './asrmodel.js';
import { BufferPlayer } from '../audio/player.js';
import { applyProfile, addExamples } from '../audio/learn.js';
import { learnDialog, loadProfiles, saveProfiles } from './learndialog.js';
import { assembleDialog } from './assembledialog.js';
import { endsDialog, secs as endsSecs } from './endsdialog.js';
import { endsCuts, endsItems, sideSummary, itemsThroughCuts } from '../audio/ends.js';

export const ENDS_COLOR = '#3ddc97'; // capetele înregistrării (1.44)
export const CAT_COLORS = { pauza: '#4aa8ff', scurt: '#9fd0ff', ezit: '#ffd84a', rep: '#ff9a3d', tuse: '#c77dff', buf: '#ff5a5a', alt: '#9aa3ad' };
export const catName = (c) => ({ pauza: _t('Pauză lungă'), scurt: _t('Pauză scurtă'), ezit: _t('Ezitare'), rep: _t('Repetare / bâlbă'), tuse: _t('Tuse'), buf: _t('Bufnitură'), alt: _t('Alt sunet') })[c] || c;
const DEFAULTS = { minPause: 3, keepPause: 0.8, minShortKeep: 0, lang: 'ro', gpu: true };
const CONTEXT = 2; // secunde ascultate înainte și după un loc
/** Un număr cu o zecimală, cu virgulă în română („4,6”). */
const num1 = (v) => String(Math.round(v * 10) / 10).replace('.', dec());
const num2 = (v) => String(Math.round(v * 100) / 100).replace('.', dec());

export class ShowCleaner {
  constructor(app) {
    this.app = app;
    this.busy = null; // {kind: 'download' | 'asr' | 'analyze', progress, text}
    this.preview = new BufferPlayer();
    this.store = { list: [], active: null }; // profilele de curățare (1.35)
    this.build();
    document.addEventListener('keydown', (e) => this.onKey(e), true);
    loadProfiles().then((st) => this.profilesChanged(st));
  }

  /** Profilul ales (ce a învățat programul din fișierele editate și din alegerile de aici), sau null. */
  get profile() {
    return this.store.list.find((p) => p.id === this.store.active) || null;
  }

  profilesChanged(store) {
    this.store = store;
    const sel = this.profSel;
    sel.replaceChildren(h('option', { value: '' }, _t('Fără profil')), ...store.list.map((p) => h('option', { value: p.id }, p.name)));
    sel.value = this.profile ? this.profile.id : '';
    this.refresh();
  }

  async learn() {
    await learnDialog(this);
    this.refresh();
  }

  get ed() {
    return this.app.editor;
  }

  get cfg() {
    return { ...DEFAULTS, ...(getSettings().cleanup || {}) };
  }

  save(patch) {
    setSettings({ cleanup: { ...this.cfg, ...patch } });
  }

  /** Rezultatul pentru fișierul afișat (doar dacă sunetul n-a mai fost schimbat între timp). */
  get res() {
    const d = this.ed.doc;
    return d && d.clean && d.clean.buf === d.buf && d.clean.items ? d.clean : null;
  }

  /** Fila „Curățare” e cea arătată acum (în Editor)? */
  get shown() {
    const o = this.app.organizer;
    return !!(o && this.app.active === 'editor' && o.state.open && !this.panel.closest('[hidden]') && this.panel.isConnected);
  }

  // ---------------------------------------------------------------- fila
  build() {
    this.title = h('div', { class: 'sc-file', 'data-role': 'sc-file' });
    this.status = h('div', { class: 'sc-status', 'data-role': 'sc-status' });
    this.bar = h('div', { class: 'sc-progress', hidden: true }, h('i'));
    this.cancelBtn = h('button', { type: 'button', class: 'btn small', 'data-role': 'sc-cancel', hidden: true }, _t('Oprește'));
    this.cancelBtn.addEventListener('click', () => this.cancel());
    this.goBtn = h('button', { type: 'button', class: 'btn primary sc-go', 'data-role': 'sc-analyze' }, _t('Analizează vorbirea'));
    this.goBtn.addEventListener('click', () => this.analyze());
    // profilul (1.35): după ce a învățat din fișierele editate și din alegerile de aici
    this.profSel = h('select', { class: 'input mini sc-prof', 'data-role': 'sc-profile', 'aria-label': _t('Profilul') }, h('option', { value: '' }, _t('Fără profil')));
    this.profSel.addEventListener('change', async () => {
      this.store = { ...this.store, active: this.profSel.value || null };
      await saveProfiles(this.store);
      this.refresh();
    });
    this.learnBtn = h('button', { type: 'button', class: 'btn small', 'data-role': 'sc-learn', title: _t('Învață din fișierele editate: perechi brut → editat') }, _t('Învață…'));
    this.learnBtn.addEventListener('click', () => this.learn());
    // asamblarea (1.42): cortina, vorbirea, cântările, pe piste în Multitrack
    this.asmBtn = h('button', { type: 'button', class: 'btn small sc-asm', 'data-role': 'sc-assemble', title: _t('Cortina, vorbirea și cântările, puse pe piste în Multitrack') }, _t('Asamblează…'));
    this.asmBtn.addEventListener('click', () => assembleDialog(this));
    this.profRow = h('div', { class: 'sc-row sc-profrow' }, h('span', { class: 'sc-plabel' }, _t('Profilul')), this.profSel, this.learnBtn);
    const c = this.cfg;
    const sel = (role, opts, val, on) => {
      const s = h('select', { class: 'input mini', 'data-role': role }, ...opts.map(([v, l]) => h('option', { value: String(v) }, l)));
      s.value = String(val);
      s.addEventListener('change', () => on(s.value));
      return s;
    };
    const secs = (v) => `${num1(v)} s`;
    this.minSel = sel('sc-minpause', [2, 2.5, 3, 4, 5].map((v) => [v, secs(v)]), c.minPause, (v) => this.save({ minPause: +v }));
    this.keepSel = sel('sc-keep', [0.3, 0.5, 0.8, 1, 1.5].map((v) => [v, secs(v)]), c.keepPause, (v) => this.save({ keepPause: +v }));
    // pauzele scurte (1.43): cât rămâne cel puțin din fiecare (0 = cât lasă omul, după profil)
    this.shortSel = sel('sc-shortmin', [[0, _t('cât las eu')], ...[0.1, 0.15, 0.2, 0.3].map((v) => [v, `${String(v).replace('.', dec())} s`])], c.minShortKeep, (v) => this.save({ minShortKeep: +v }));
    this.langSel = sel(
      'sc-lang',
      [
        ['ro', _t('română')],
        ['en', _t('engleză')],
        ['auto', _t('o recunoaște singur')],
      ],
      c.lang,
      (v) => this.save({ lang: v }),
    );
    const gpu = h('input', { type: 'checkbox', 'data-role': 'sc-gpu', checked: c.gpu || null });
    gpu.addEventListener('change', () => this.save({ gpu: gpu.checked }));
    this.settings = h(
      'details',
      { class: 'sc-settings' },
      h('summary', { 'data-role': 'sc-settings' }, _t('Setări')),
      h('label', { class: 'sc-set' }, h('span', {}, _t('Pauzele mai lungi de')), this.minSel),
      h('label', { class: 'sc-set' }, h('span', {}, _t('se scurtează la')), this.keepSel),
      h('label', { class: 'sc-set' }, h('span', {}, _t('Din pauzele scurte rămâne cel puțin')), this.shortSel),
      h('label', { class: 'sc-set' }, h('span', {}, _t('Limba vorbirii')), this.langSel),
      h('label', { class: 'check' }, gpu, h('span', {}, _t('Folosește placa video (mult mai repede, dacă se poate)'))),
    );
    this.chips = h('div', { class: 'sc-chips', 'data-role': 'sc-chips' });
    this.list = h('div', { class: 'sc-list', 'data-role': 'sc-list', role: 'listbox', 'aria-label': _t('Locurile găsite') });
    this.endsBox = h('div', { class: 'sc-ends-box', 'data-role': 'sc-ends-box' }); // capetele (1.44), deasupra listei, mereu la vedere
    this.applyBtn = h('button', { type: 'button', class: 'btn primary sc-apply', 'data-role': 'sc-apply' }, _t('Taie bifatele'));
    this.applyBtn.addEventListener('click', () => this.apply());
    this.help = h('p', { class: 'sc-help muted', 'data-role': 'sc-help' });
    this.panel = h('div', { class: 'sc-panel', 'data-role': 'sc-panel' }, this.title, this.profRow, h('div', { class: 'sc-row' }, this.goBtn, this.cancelBtn), h('div', { class: 'sc-row' }, this.asmBtn), this.bar, this.status, this.settings, this.chips, this.endsBox, this.list, h('div', { class: 'sc-foot' }, this.applyBtn), this.help);
    // bara mică de lângă locul ales, pe undă
    const b = (role, label, key, fn, primary) => {
      const el = h('button', { type: 'button', class: `btn small ${primary ? 'primary' : ''}`, 'data-role': role }, label, key ? h('span', { class: 'k' }, key) : null);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return el;
    };
    this.miniInfo = h('span', { class: 'scm-info' });
    this.miniCut = b('scm-cut', _t('✂ Taie'), 'Enter', () => this.decide(true), true);
    this.mini = h(
      'div',
      { class: 'sc-mini', 'data-role': 'sc-mini', hidden: true },
      h('span', { class: 'scm-dot' }),
      this.miniInfo,
      b('scm-listen', _t('▶ Ascultă'), 'Space', () => this.listen(false)),
      b('scm-after', _t('După tăiere'), '⇧Space', () => this.listen(true)),
      this.miniCut,
      b('scm-keep', _t('Lasă'), '⌫', () => this.decide(false)),
      b('scm-prev', '←', null, () => this.step(-1)),
      b('scm-next', '→', null, () => this.step(1)),
    );
    this.mini.addEventListener('pointerdown', (e) => e.stopPropagation());
  }

  /** Redesenează fila doar dacă s-a schimbat ceva care se vede (alt fișier, sunetul schimbat). */
  sync() {
    const ed = this.ed;
    const d = ed.doc;
    const key = `${d && d.name}|${d && d.buf ? d.buf.length : 0}|${d && d.version}|${!!this.res}`;
    if (key === this.syncKey) return;
    this.syncKey = key;
    if (this.shown || !this.res) this.refresh();
  }

  /** Redesenează fila (după o schimbare a fișierului, a rezultatelor sau a stării). */
  refresh() {
    const ed = this.ed;
    const r = this.res;
    const has = !!ed.buf;
    this.title.textContent = has ? `${ed.doc.name} · ${formatTime(ed.buf.length / ed.buf.sampleRate)}` : _t('Niciun fișier deschis');
    const b = this.busy;
    this.goBtn.disabled = !has || !!b;
    this.goBtn.textContent = r ? _t('Analizează din nou') : _t('Analizează vorbirea');
    this.cancelBtn.hidden = !b || b.kind === 'analyze';
    this.bar.hidden = !b;
    if (b) this.bar.firstChild.style.width = `${Math.round((b.progress || 0) * 100)}%`;
    if (b) this.status.textContent = b.text;
    else if (r) {
      const on = r.items.filter((x) => x.on);
      const endsOn = endsItems(r.ends).length ? 1 : 0;
      const found = r.items.length + (this.endsRelevant(r) ? 1 : 0);
      this.status.textContent = found ? _t('{0} locuri găsite · {1} bifate · {2} mai scurt', found, on.length + endsOn, formatTime(savedSeconds([...r.items, ...endsItems(r.ends)]))) : _t('N-am găsit nimic de tăiat.');
    } else if (ed.doc && ed.doc.clean && ed.doc.clean.applied && ed.doc.clean.buf === ed.buf) this.status.textContent = _t('Gata: {0} tăieturi, {1} mai scurt. Ctrl+Z le anulează pe toate.', ed.doc.clean.applied.count, formatTime(ed.doc.clean.applied.saved));
    else this.status.textContent = has ? _t('Programul ascultă fișierul (vorbirea și sunetele) și îți arată ce s-ar putea tăia: pauze lungi, „ăăă”, repetări, tuse, bufnituri.') : '';
    this.learnBtn.disabled = !!b;
    this.profSel.disabled = !!b;
    this.renderChips(r);
    this.renderList(r);
    const endsN = r && endsItems(r.ends).length ? 1 : 0;
    this.applyBtn.disabled = !r || !(r.items.some((x) => x.on) || endsN) || !!b;
    const n = r ? r.items.filter((x) => x.on).length + endsN : 0;
    this.applyBtn.textContent = n ? _t('Taie bifatele ({0})', n) : _t('Taie bifatele');
    this.help.textContent = r && r.items.length ? _t('Pe undă: Space = ascultă · Shift+Space = după tăiere · Enter = taie · ⌫ = lasă · ← → = celălalt loc · Esc = gata') : '';
    this.placeMini();
  }

  renderChips(r) {
    if (!r || !r.items.length) return this.chips.replaceChildren();
    const chips = [];
    for (const c of CATS) {
      const all = r.items.filter((x) => x.cat === c);
      if (!all.length) continue;
      const on = all.filter((x) => x.on).length;
      const el = h('button', { type: 'button', class: `sc-chip ${on ? '' : 'off'}`, 'data-cat': c, title: _t('Clic = bifează / debifează toate') }, h('i', { style: { background: CAT_COLORS[c] } }), `${catName(c)} · ${all.length}`);
      el.addEventListener('click', () => {
        const to = !on;
        for (const x of all) {
          x.on = to;
          x.seen = true;
        }
        this.changed();
      });
      chips.push(el);
    }
    this.chips.replaceChildren(...chips);
  }

  renderList(r) {
    const er = this.endsRow(r);
    this.endsBox.replaceChildren(...(er ? [er] : []));
    this.endsBox.hidden = !er;
    if (!r) return this.list.replaceChildren();
    const row1 = (it) => {
      const chk = h('input', { type: 'checkbox', checked: it.on || null, 'aria-label': _t('Taie'), 'data-role': 'sc-on' });
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', () => {
        it.on = chk.checked;
        it.seen = true;
        this.changed();
      });
      const len = it.cat === 'pauza' || it.cat === 'scurt' ? `${num2(it.t1 - it.t0)} s → ${num2(it.keep)} s` : `${num1(it.cut[1] - it.cut[0])} s${it.action === 'duck' ? ` · ${_t('se coboară')}` : ''}`;
      const row = h(
        'div',
        { class: `sc-item ${it.id === r.cur ? 'cur' : ''} ${it.on ? '' : 'keep'}`, role: 'option', 'aria-selected': String(it.id === r.cur), 'data-id': String(it.id), 'data-cat': it.cat },
        h('span', { class: 'sc-dot', style: { background: CAT_COLORS[it.cat] } }),
        h('span', { class: 'sc-main' }, h('span', { class: 'sc-name' }, catName(it.cat), h('span', { class: 'sc-time' }, formatTime(it.t0))), h('small', {}, `${len} · ${it.text || ''}`)),
        chk,
      );
      row.addEventListener('click', () => this.select(it.id));
      return row;
    };
    // pauzele scurte (1.43, varianta A): un singur rând, care se poate desface
    const shorts = r.items.filter((it) => it.cat === 'scurt');
    const rows = [];
    if (shorts.length) {
      const on = shorts.filter((x) => x.on);
      const chk = h('input', { type: 'checkbox', checked: on.length ? true : null, 'aria-label': _t('Strânge pauzele scurte'), 'data-role': 'sc-short-on' });
      chk.indeterminate = on.length > 0 && on.length < shorts.length;
      chk.addEventListener('click', (e) => e.stopPropagation());
      chk.addEventListener('change', () => {
        for (const x of shorts) x.on = chk.checked;
        this.changed();
      });
      const open = h('button', { type: 'button', class: 'btn small sc-short-open', 'data-role': 'sc-short-open' }, this.shortOpen ? _t('▾ Ascunde-le') : _t('▸ Arată-le una câte una'));
      open.addEventListener('click', (e) => {
        e.stopPropagation();
        this.shortOpen = !this.shortOpen;
        const cur = this.current();
        if (!this.shortOpen && cur && cur.cat === 'scurt') r.cur = null;
        this.changed();
      });
      rows.push(
        h(
          'div',
          { class: `sc-item sc-group ${on.length ? '' : 'keep'}`, 'data-role': 'sc-short-group', 'data-cat': 'scurt' },
          h('span', { class: 'sc-dot', style: { background: CAT_COLORS.scurt } }),
          h('span', { class: 'sc-main' }, h('span', { class: 'sc-name' }, _t('Pauze scurte: {0}', shorts.length)), h('small', {}, _t('{0} strânse · {1} mai scurt', on.length, formatTime(savedSeconds(on))))),
          chk,
        ),
        h('div', { class: 'sc-short-bar' }, open),
      );
      if (this.shortOpen) rows.push(...shorts.map((it) => row1(it)).map((el) => (el.classList.add('sc-sub'), el)));
    }
    rows.push(...r.items.filter((it) => it.cat !== 'scurt').map(row1));
    this.list.replaceChildren(...rows);
    const cur = this.list.querySelector('.sc-item.cur');
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  changed() {
    this.refresh();
    this.ed.draw();
  }

  // ---------------------------------------------------------------- capetele înregistrării (1.44)
  /** Are rost rândul „Capetele”? (e ceva de tăiat, s-au tăiat deja, sau sfârșitul pare recitat) */
  endsRelevant(r) {
    const e = r && r.ends;
    if (!e) return false;
    if (e.done) return true;
    return sideSummary(e.head, 'head', e.dur).seconds + sideSummary(e.tail, 'tail', e.dur).seconds > 0.05 || e.head.items.length + e.tail.items.length > 0;
  }

  /** Rândul „Capetele” din listă: ce se taie la început și la sfârșit, „Alege…” și bifa (intră în „Taie bifatele”). */
  endsRow(r) {
    if (!this.endsRelevant(r)) return null;
    const e = r.ends;
    const sh = sideSummary(e.head, 'head', e.dur);
    const st = sideSummary(e.tail, 'tail', e.dur);
    const secs = endsSecs;
    let info;
    if (e.done) info = _t('Tăiate: început {0}, sfârșit {1}', secs(e.done.head), secs(e.done.tail));
    else {
      const parts = [_t('început {0}', secs(sh.seconds)), _t('sfârșit {0}', secs(st.seconds))];
      if (e.tail.recited) parts[1] += ` (${_t('pare recitat')})`;
      info = parts.join(' · ');
    }
    const chk = h('input', { type: 'checkbox', checked: e.on && !e.done ? true : null, disabled: e.done ? true : null, 'aria-label': _t('Taie capetele'), 'data-role': 'sc-ends-on' });
    chk.addEventListener('click', (ev) => ev.stopPropagation());
    chk.addEventListener('change', () => {
      e.on = chk.checked;
      this.changed();
    });
    const pick = h('button', { type: 'button', class: 'btn small sc-ends-open', 'data-role': 'sc-ends-open', disabled: e.done || this.busy ? true : null }, _t('Alege…'));
    pick.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.openEnds();
    });
    const row = h(
      'div',
      { class: `sc-item sc-ends ${e.on || e.done ? '' : 'keep'}`, 'data-role': 'sc-ends', title: e.done ? null : _t('Clic = alegi ce tai la început și la sfârșit') },
      h('span', { class: 'sc-dot', style: { background: ENDS_COLOR } }),
      h('span', { class: 'sc-main' }, h('span', { class: 'sc-name' }, _t('Capetele')), h('small', { title: info }, info)),
      e.done ? h('span') : pick,
      chk,
    );
    if (!e.done) row.addEventListener('click', () => this.openEnds());
    return row;
  }

  /** Fereastra „Capetele înregistrării”; cu „Taie capetele” se taie acum doar capetele, iar lista rămâne (mutată). */
  async openEnds() {
    const r = this.res;
    if (!r || !r.ends || r.ends.done || this.busy) return;
    this.stopListening();
    const chosen = await endsDialog(this);
    if (!chosen || this.res !== r) return;
    // alegerile rămân și pentru „Taie bifatele”, chiar dacă tăierea de acum nu se face
    r.ends.head = chosen.head;
    r.ends.tail = chosen.tail;
    r.ends.on = true;
    this.applyEnds();
  }

  /** Taie acum doar capetele (un Ctrl+Z); locurile găsite rămân, mutate la noii timpi. */
  applyEnds() {
    const r = this.res;
    const ed = this.ed;
    if (!r || !r.ends || !ed.buf) return;
    const buf = ed.buf;
    const sr = buf.sampleRate;
    const secCuts = endsCuts(r.ends, r.ends.db || null);
    const cuts = secCuts.map((c) => ({ a: Math.max(0, Math.round(c.a * sr)), b: Math.min(buf.length, Math.round(c.b * sr)) })).filter((c) => c.b > c.a);
    if (!cuts.length) {
      this.changed();
      return;
    }
    const out = removeCuts(buf.channels, cuts, Math.round(0.008 * sr));
    const newBuf = ops.makeBuffer(sr, out);
    const saved = cuts.reduce((s, c) => s + (c.b - c.a), 0) / sr;
    const head = secCuts.filter((c) => c.a < r.ends.dur / 2).reduce((s, c) => s + (c.b - c.a), 0);
    const words = wordsThroughCuts(r.words, cuts, sr);
    const items = itemsThroughCuts(r.items, secCuts);
    const edit = ed.markerEdit(0, buf.length, newBuf.length, (p) => mapThroughCuts(p, cuts));
    ed.apply(newBuf, 0, 0, _t('Capetele înregistrării: {0} mai scurt. Ctrl+Z le pune la loc.', endsSecs(saved)), edit);
    const ends = { ...r.ends, on: false, done: { head, tail: saved - head } };
    const cur = items.some((x) => x.id === r.cur) ? r.cur : null;
    ed.doc.clean = { ...r, buf: newBuf, words, items, ends, cur };
    this.changed();
  }

  // ---------------------------------------------------------------- analiza
  setBusy(kind, progress, text) {
    this.busy = kind ? { kind, progress, text } : null;
    this.refresh();
  }

  async analyze() {
    const ed = this.ed;
    if (!ed.buf || this.busy) return;
    if (!asrAvailable()) return toast(_t('Recunoașterea vorbirii merge doar în programul instalat.'), 'error', 4000);
    const doc = ed.doc;
    const buf = ed.buf;
    const c = this.cfg;
    try {
      let st = await asrStatus();
      if (!st || !st.cpu) throw new Error(_t('Programul de recunoaștere a vorbirii lipsește din pachet.'));
      if (!st.model.ready && !(doc.clean && doc.clean.words && doc.clean.buf === buf)) {
        this.setBusy(null);
        st = await ensureAsrModel({
          status: st,
          onProgress: (done, total) => this.setBusy('download', done / (total || 1), done ? _t('Descarc modelul de limbă: {0} din {1}', mb(done), mb(total)) : _t('Descarc modelul de limbă…')),
        });
        if (!st) return this.setBusy(null);
        toast(_t('Modelul de limbă e descărcat. De acum recunoașterea merge fără internet.'), 'ok', 4000);
      }
      this.setBusy('asr', 0, _t('Pregătesc sunetul…'));
      const x = toAsrMono(buf.channels, buf.sampleRate);
      let words = doc.clean && doc.clean.buf === buf && doc.clean.words ? doc.clean.words : null;
      let info = {};
      const key = audioKey(x);
      const env = envelope(x);
      const nk = doc.name ? nameKey(doc.name, x.length / 16000) : null;
      if (!words) {
        let cached = await cacheGet(key);
        if (!(cached && cached.words) && nk && !doc.dirty) {
          const byName = await cacheGet(nk);
          if (byName && sameEnvelope(byName.env, env)) cached = byName; // același fișier, citit pe alt drum
        }
        if (cached && cached.words && cached.lang === c.lang) {
          words = cached.words;
          info = { cached: true };
        }
      }
      if (!words) {
        const t0 = performance.now();
        const total = buf.length / buf.sampleRate;
        const res = await transcribe(x, {
          lang: c.lang,
          useGpu: c.gpu,
          onProgress: (f, inf) => {
            if (inf && inf.stage === 'prepare') return this.setBusy('asr', 0, _t('Pregătesc sunetul…'));
            const el = (performance.now() - t0) / 1000;
            const left = f > 0.03 ? (el / f) * (1 - f) : null;
            const where = inf && inf.gpu ? _t('pe placa video ({0})', inf.gpu) : _t('pe procesor');
            this.setBusy('asr', f, left != null ? _t('Recunosc vorbirea {0}: {1}% · mai durează cam {2}', where, Math.round(f * 100), formatTime(left).replace(/\.\d+$/, '')) : _t('Recunosc vorbirea {0}… ({1} de sunet)', where, formatTime(total).replace(/\.\d+$/, '')));
          },
        });
        if (!res) return this.setBusy(null);
        words = res.words;
        info = { gpu: res.gpu, seconds: res.seconds };
        await cachePut(key, { words, lang: c.lang, model: res.model, at: Date.now(), env });
        if (nk && !doc.dirty) await cachePut(nk, { words, lang: c.lang, model: res.model, at: Date.now(), env });
      }
      this.setBusy('analyze', 0.95, _t('Caut pauzele, ezitările, repetările și zgomotele…'));
      const labels = { tuse: _t('tuse'), buf: _t('bufnitură'), ezit: _t('ăăă'), alt: _t('sunet'), bufOver: _t('bufnitură peste vorbire') };
      const prof = this.profile;
      const L = prof && prof.learned;
      const minPause = L && L.minPause != null ? L.minPause : c.minPause;
      const keepPause = L && L.keepPause != null ? L.keepPause : c.keepPause;
      const short = { curve: (L && L.short) || null, minKeep: c.minShortKeep || 0 };
      const out = await analyzeShow(x, words, { minPause, keepPause, labels, short }, () => new Promise((r) => setTimeout(r, 0)));
      if (L) applyProfile(out.items, L); // bifate după cum taie omul
      if (ed.doc !== doc || doc.buf !== buf) {
        this.setBusy(null);
        return toast(_t('Fișierul s-a schimbat cât timp îl ascultam. Apasă din nou „Analizează” (vorbirea recunoscută a rămas păstrată).'), 'info', 6000);
      }
      // primul loc de verificat: nu o pauză scurtă (ele stau strânse într-un singur rând)
      const first = out.items.find((x2) => x2.on && x2.cat !== 'scurt') || out.items.find((x2) => x2.cat !== 'scurt') || null;
      // capetele (1.44): bifate de la început dacă e ceva de tăiat (liniștea de la margini, un sfârșit care pare recitat)
      if (out.ends) out.ends.on = sideSummary(out.ends.head, 'head', out.ends.dur).seconds + sideSummary(out.ends.tail, 'tail', out.ends.dur).seconds > 0.05;
      doc.clean = { buf, words, items: out.items, stats: out.stats, cur: first ? first.id : null, info, ends: out.ends || null };
      this.setBusy(null);
      if (first) this.select(first.id);
      else this.changed();
      const where = info.cached ? _t('vorbirea era deja recunoscută') : info.gpu ? _t('recunoaștere pe placa video, {0}', formatTime(info.seconds || 0).replace(/\.\d+$/, '')) : _t('recunoaștere pe procesor, {0}', formatTime(info.seconds || 0).replace(/\.\d+$/, ''));
      toast(prof && L ? _t('Am găsit {0} locuri ({1}); bifate după profilul „{2}”.', out.items.length, where, prof.name) : _t('Am găsit {0} locuri ({1}).', out.items.length, where), 'ok', 4000);
    } catch (e) {
      this.setBusy(null);
      toast(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error', 7000);
    }
  }

  cancel() {
    asrCancel();
  }

  // ---------------------------------------------------------------- verificarea, pe undă
  current() {
    const r = this.res;
    return r ? r.items.find((x) => x.id === r.cur) || null : null;
  }

  /** Alege locul `id`: îl arată pe undă (derulează până la el, dacă nu se vede). */
  select(id) {
    const r = this.res;
    if (!r) return;
    r.cur = id;
    const it = this.current();
    if (it) it.seen = true; // l-a văzut: alegerea lui contează la învățare
    const ed = this.ed;
    if (it && ed.buf) {
      const sr = ed.buf.sampleRate;
      const f0 = it.t0 * sr;
      const f1 = it.t1 * sr;
      const span = ed.viewW * ed.fpp;
      if (f0 < ed.scrollF || f1 > ed.scrollF + span) ed.scrollF = Math.max(0, Math.min(ed.buf.length - span, (f0 + f1) / 2 - span / 2));
    }
    this.changed();
  }

  /** Locurile prin care se trece cu ← → (pauzele scurte doar când rândul lor e desfăcut), în ordinea din listă. */
  visible() {
    const r = this.res;
    if (!r) return [];
    const rest = r.items.filter((x) => x.cat !== 'scurt');
    return this.shortOpen ? [...r.items.filter((x) => x.cat === 'scurt'), ...rest] : rest;
  }

  step(d) {
    const v = this.visible();
    if (!v.length) return;
    const i = v.findIndex((x) => x.id === this.res.cur);
    const j = Math.max(0, Math.min(v.length - 1, (i < 0 ? 0 : i) + d));
    this.select(v[j].id);
  }

  decide(on) {
    const it = this.current();
    if (!it) return;
    it.on = on;
    const v = this.visible();
    const i = v.indexOf(it);
    if (i >= 0 && i < v.length - 1) this.select(v[i + 1].id);
    else this.changed();
  }

  /** Ascultă locul ales, cu 2 s înainte și după; cu `after`, cum sună după tăiere (sau coborâre). */
  async listen(after) {
    const it = this.current();
    const ed = this.ed;
    if (!it || !ed.buf) return;
    const buf = ed.buf;
    const sr = buf.sampleRate;
    const a = Math.max(0, Math.round((it.t0 - CONTEXT) * sr));
    const b = Math.min(buf.length, Math.round((it.t1 + CONTEXT) * sr));
    if (ed.player.playing) ed.stopPlay(false);
    this.preview.stop();
    if (!after) {
      await ed.playRange(a, b);
      return;
    }
    let chs = buf.channels.map((ch) => ch.slice(a, b));
    const local = { ...it, on: true, cut: [it.cut[0] - a / sr, it.cut[1] - a / sr] };
    const plan = planApply([local], sr, b - a);
    if (plan.ducks.length) applyDucks(chs, plan.ducks, sr);
    if (plan.cuts.length) chs = removeCuts(chs, plan.cuts, Math.round(0.008 * sr));
    await this.preview.play(ops.makeBuffer(sr, chs), 0, chs[0].length, false, 1);
  }

  onKey(e) {
    if (this.app.active !== 'editor' || !this.shown || !this.current() || this.busy) return;
    if (document.querySelector('.modal-back') || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.closest('input, select, textarea, [contenteditable]') || (t.closest('button') && (e.key === 'Enter' || e.key === ' ')))) return;
    const map = {
      Enter: () => this.decide(true),
      Backspace: () => this.decide(false),
      Delete: () => this.decide(false),
      ArrowRight: () => this.step(1),
      ArrowLeft: () => this.step(-1),
      ' ': () => (this.ed.player.playing || this.preview.playing ? this.stopListening() : this.listen(e.shiftKey)),
      Escape: () => {
        this.stopListening();
        this.res.cur = null;
        this.changed();
      },
    };
    const f = map[e.key];
    if (!f) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    f();
  }

  stopListening() {
    this.preview.stop();
    if (this.ed.player.playing) this.ed.stopPlay(false);
  }

  /** Locurile găsite, colorate pe undă (doar cât e deschisă fila „Curățare”). */
  drawOverlay(ctx, w, hgt, xOf) {
    const r = this.res;
    if (!r || !this.shown) return;
    // capetele (1.44): ce se taie la început și la sfârșit, verde, cu dungi
    if (r.ends && !r.ends.done) {
      for (const c of endsCuts(r.ends, r.ends.db || null)) {
        const x0 = xOf(c.a);
        const x1 = Math.max(x0 + 2, xOf(c.b));
        if (x1 < 0 || x0 > w) continue;
        ctx.globalAlpha = r.ends.on ? 0.22 : 0.08;
        ctx.fillStyle = ENDS_COLOR;
        ctx.fillRect(x0, 0, x1 - x0, hgt);
        ctx.globalAlpha = 1;
        ctx.fillRect(x0, 0, x1 - x0, 4);
      }
    }
    for (const it of r.items) {
      const x0 = xOf(it.t0);
      const x1 = Math.max(x0 + 3, xOf(it.t1));
      if (x1 < 0 || x0 > w) continue;
      const col = CAT_COLORS[it.cat];
      ctx.globalAlpha = it.on ? 0.26 : 0.1;
      ctx.fillStyle = col;
      ctx.fillRect(x0, 0, x1 - x0, hgt);
      // ce se taie (la pauze: doar mijlocul), mai apăsat
      const c0 = xOf(it.cut[0]);
      const c1 = Math.max(c0 + 2, xOf(it.cut[1]));
      if (it.on && it.action !== 'duck') {
        ctx.globalAlpha = 0.22;
        ctx.fillRect(c0, 0, c1 - c0, hgt);
      }
      ctx.globalAlpha = 1;
      ctx.fillRect(x0, 0, x1 - x0, 4);
      if (it.id === r.cur) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.strokeRect(x0 + 1, 1, x1 - x0 - 2, hgt - 2);
      }
    }
    ctx.globalAlpha = 1;
  }

  /** Bara mică deasupra locului ales. */
  placeMini() {
    const ed = this.ed;
    const it = this.current();
    const wrap = ed.waveWrap;
    if (!it || !this.shown || !ed.buf || this.busy) {
      this.mini.hidden = true;
      return;
    }
    if (this.mini.parentNode !== wrap) wrap.append(this.mini);
    const sr = ed.buf.sampleRate;
    const x = (it.t0 * sr - ed.scrollF) / ed.fpp;
    const x1 = (it.t1 * sr - ed.scrollF) / ed.fpp;
    this.mini.hidden = x1 < 0 || x > ed.viewW;
    this.mini.querySelector('.scm-dot').style.background = CAT_COLORS[it.cat];
    this.miniInfo.textContent = `${catName(it.cat)} · ${num1(it.t1 - it.t0)} s · ${Math.round(it.conf * 100)}%`;
    this.miniCut.classList.toggle('on', !!it.on);
    const mw = this.mini.offsetWidth || 420;
    const left = Math.max(4, Math.min(ed.viewW - mw - 4, (x + x1) / 2 - mw / 2));
    this.mini.style.left = `${left}px`;
  }

  // ---------------------------------------------------------------- tăierea
  apply() {
    const r = this.res;
    const ed = this.ed;
    if (!r || !ed.buf) return;
    const buf = ed.buf;
    const sr = buf.sampleRate;
    const plan = planApply([...r.items, ...endsItems(r.ends)], sr, buf.length);
    if (!plan.cuts.length && !plan.ducks.length) return;
    this.stopListening();
    let chs = buf.channels;
    if (plan.ducks.length) {
      chs = chs.map((c) => c.slice());
      applyDucks(chs, plan.ducks, sr);
    }
    const out = plan.cuts.length ? removeCuts(chs, plan.cuts, Math.round(0.008 * sr)) : chs;
    const newBuf = ops.makeBuffer(sr, out);
    const count = r.items.filter((x) => x.on).length + (endsItems(r.ends).length ? 1 : 0);
    const saved = plan.cuts.reduce((s, c) => s + (c.b - c.a), 0) / sr;
    const doc = ed.doc;
    const words = wordsThroughCuts(r.words, plan.cuts, sr);
    const edit = ed.markerEdit(0, buf.length, newBuf.length, (p) => mapThroughCuts(p, plan.cuts));
    const decisions = r.items.map((x) => ({ cat: x.cat, on: x.on, conf: x.conf }));
    ed.apply(newBuf, 0, 0, _t('Curățarea vorbirii: {0} locuri, {1} mai scurt. Ctrl+Z anulează tot.', count, formatTime(saved)), edit);
    doc.clean = { buf: newBuf, words, items: null, applied: { count, saved, decisions } };
    this.changed();
    this.learnChoices(r.items);
  }

  /** Alegerile de aici (doar locurile văzute sau schimbate) intră în profilul ales (1.35). */
  async learnChoices(items) {
    const prof = this.profile;
    if (!prof) return;
    const samples = items.filter((x) => x.seen && x.cat !== 'pauza' && x.cat !== 'scurt').map((x) => ({ cat: x.cat, conf: +x.conf.toFixed(3), cut: !!x.on }));
    const pauses = items.filter((x) => x.seen && x.cat === 'pauza').map((x) => ({ len: x.t1 - x.t0, kept: x.on ? x.keep : x.t1 - x.t0 }));
    if (!samples.length && !pauses.length) return;
    const p = addExamples(prof, { samples, pauses }, 'choice');
    this.store = { ...this.store, list: this.store.list.map((q) => (q.id === p.id ? p : q)) };
    await saveProfiles(this.store);
  }
}
