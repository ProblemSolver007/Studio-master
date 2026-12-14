// „Asamblează înregistrarea” (1.42, varianta A aleasă de proprietar): o bandă cu cele cinci bucăți (cortina, vorbirea,
// cântarea din mijloc, vorbirea, cântarea de final), zona cântată găsită în brut (cu marginile de mutat și de ascultat),
// cele trei piese alese de el la fiecare înregistrare și „Pune în Multitrack”. Cântarea din brut se scoate toată;
// cântarea aleasă intră ușor peste coada vorbirii, cu fade doar la începutul ei.

import { h, toast, modal } from './dom.js';
import { _t, dec } from '../i18n.js';
import { getSettings, setSettings } from '../settings.js';
import { parseTimeFmt } from '../audio/timefmt.js';
import { decodeAudio, decodeAtRate } from '../audio/engine.js';
import { resampleAll } from '../audio/resample.js';
import { audioFileInfo } from '../audio/fileinfo.js';
import { findSung, pickZones, speechMarks, planAssembly, audibleEnd } from '../audio/assemble.js';
import * as platform from '../platform.js';

const SLOTS = [
  ['cortina', () => _t('Cortină')],
  ['mid', () => _t('Cântare în mijloc')],
  ['fin', () => _t('Cântare de final')],
];
const PLACEHOLDER = { cortina: 30, mid: 240, fin: 240 }; // cât ocupă pe bandă o piesă încă nealeasă
const DEFAULTS = { overlap: 1, fadeIn: 3 };

const num1 = (v) => String(Math.round(v * 10) / 10).replace('.', dec());
/** „9:51,8” (minute:secunde, cu o zecimală). */
export const clock = (s) => {
  const tt = Math.max(0, Math.round(s * 10));
  const m = Math.floor(tt / 600);
  const r = tt - m * 600;
  const tenth = r % 10;
  return `${m}:${String(Math.floor(r / 10)).padStart(2, '0')}${tenth ? dec() + tenth : ''}`;
};

/** Media canalelor (pentru analiză). */
function monoOf(buf) {
  if (buf.channels.length === 1) return buf.channels[0];
  const n = buf.length;
  const x = new Float32Array(n);
  for (const c of buf.channels) for (let i = 0; i < n; i++) x[i] += c[i] / buf.channels.length;
  return x;
}

/** O piesă aleasă (cortina, o cântare), adusă la frecvența vorbirii. */
async function loadPiece(f, sr) {
  const info = audioFileInfo(f.data, f.path || f.name);
  let buf;
  if (info.rate) {
    const raw = await decodeAtRate(f.data, info.rate);
    const chs = raw.sampleRate === sr ? raw.channels : resampleAll(raw.channels, raw.sampleRate, sr);
    buf = { sampleRate: sr, length: chs[0].length, channels: chs };
  } else buf = await decodeAudio(f.data);
  if (buf.sampleRate !== sr) {
    const chs = resampleAll(buf.channels, buf.sampleRate, sr);
    buf = { sampleRate: sr, length: chs[0].length, channels: chs };
  }
  return { name: f.name, path: f.path || null, buffer: buf, fileInfo: info, dur: buf.length / sr, end: audibleEnd(monoOf(buf), sr) };
}

export async function assembleDialog(cleaner) {
  const app = cleaner.app;
  const ed = app.editor;
  const buf = ed && ed.buf;
  if (!buf) return toast(_t('Deschide întâi în Editor înregistrarea brută (sau curățată).'), 'info', 5000);
  const sr = buf.sampleRate;
  const x = monoOf(buf);
  const dur = buf.length / sr;
  const found = pickZones(findSung(x, sr), dur);
  const cfg = { ...DEFAULTS, ...(getSettings().assemble || {}) };
  const st = { zone: found.mid ? { ...found.mid } : null, lo: found.lo, hi: found.hi, pieces: {}, marks: null };

  // ---- zona cântată din brut
  const zStart = h('input', { class: 'input mini asm-time', 'data-role': 'asm-zone-a', 'aria-label': _t('Începutul cântării din brut') });
  const zEnd = h('input', { class: 'input mini asm-time', 'data-role': 'asm-zone-b', 'aria-label': _t('Sfârșitul cântării din brut') });
  const zErr = h('div', { class: 'asm-err', 'data-role': 'asm-zone-err', hidden: true });
  const zHas = h('input', { type: 'checkbox', 'data-role': 'asm-zone-on', checked: st.zone ? true : null });
  const listen = (role, at) => {
    const b = h('button', { type: 'button', class: 'btn small', 'data-role': role, title: _t('Ascultă 3 s înainte și 3 s după') }, _t('▶ Ascultă'));
    b.addEventListener('click', () => {
      if (!st.zone) return;
      const t = at();
      ed.playRange(Math.max(0, Math.round((t - 3) * sr)), Math.min(buf.length, Math.round((t + 3) * sr)));
    });
    return b;
  };
  const zoneNote = h('div', { class: 'asm-note muted', 'data-role': 'asm-zone-note' });
  const zoneRow = h(
    'div',
    { class: 'asm-zone' },
    h('label', { class: 'check' }, zHas, h('span', {}, _t('Cântarea din biserică, din brut (se scoate toată)'))),
    h('div', { class: 'asm-zone-edges' }, h('span', {}, _t('de la')), zStart, listen('asm-listen-a', () => st.zone.a), h('span', {}, _t('până la')), zEnd, listen('asm-listen-b', () => st.zone.b)),
    zErr,
    zoneNote,
  );
  const showZone = () => {
    zStart.value = st.zone ? clock(st.zone.a) : '';
    zEnd.value = st.zone ? clock(st.zone.b) : '';
    zStart.disabled = zEnd.disabled = !st.zone;
    zoneNote.textContent = found.mid
      ? _t('Am găsit-o singur; mută marginile dacă e nevoie.')
      : _t('N-am găsit cântare în brut. Bifează și scrie unde e, dacă vrei cântarea din mijloc.');
  };
  const readZone = () => {
    zErr.hidden = true;
    if (!zHas.checked) {
      st.zone = null;
      return true;
    }
    const a = parseTimeFmt(zStart.value, 'dec', sr);
    const b = parseTimeFmt(zEnd.value, 'dec', sr);
    if (!(a >= 0 && b > a && b <= dur)) {
      zErr.textContent = _t('Scrie începutul și sfârșitul ca „9:52”, între 0:00 și {0}.', clock(dur));
      zErr.hidden = false;
      return false;
    }
    st.zone = { a, b };
    return true;
  };
  zHas.addEventListener('change', () => {
    if (zHas.checked && !st.zone) st.zone = found.mid ? { ...found.mid } : { a: dur / 2, b: Math.min(dur, dur / 2 + 120) };
    if (!zHas.checked) st.zone = null;
    showZone();
    update();
  });
  for (const el of [zStart, zEnd]) el.addEventListener('change', () => readZone() && update());

  // ---- piesele alese
  const slotRows = {};
  const slots = h('div', { class: 'asm-slots' });
  for (const [key, label] of SLOTS) {
    const name = h('span', { class: 'asm-name muted', 'data-role': `asm-name-${key}` }, _t('neales'));
    const pick = h('button', { type: 'button', class: 'btn small', 'data-role': `asm-pick-${key}` }, _t('Alege…'));
    const clear = h('button', { type: 'button', class: 'btn small', 'data-role': `asm-clear-${key}`, title: _t('Scoate piesa'), hidden: true }, '✕');
    pick.addEventListener('click', async () => {
      const files = await platform.pickAudioFiles(false);
      if (!files || !files.length) return;
      pick.disabled = true;
      try {
        st.pieces[key] = await loadPiece(files[0], sr);
      } catch {
        toast(_t("Nu pot deschide „{0}”: formatul nu e suportat sau fișierul e deteriorat.", files[0].name), 'error', 6000);
      } finally {
        pick.disabled = false;
      }
      update();
    });
    clear.addEventListener('click', () => {
      delete st.pieces[key];
      update();
    });
    slotRows[key] = { name, clear, row: h('div', { class: 'asm-slot', 'data-role': `asm-slot-${key}` }, h('span', { class: 'asm-label' }, label()), name, pick, clear) };
    slots.append(slotRows[key].row);
  }

  // ---- trecerile
  const sel = (role, vals, val, on) => {
    const s = h('select', { class: 'input mini', 'data-role': role }, ...vals.map((v) => h('option', { value: String(v) }, `${num1(v)} s`)));
    s.value = String(val);
    s.addEventListener('change', () => {
      on(+s.value);
      setSettings({ assemble: { ...cfg } });
      update();
    });
    return s;
  };
  const trans = h(
    'div',
    { class: 'asm-trans' },
    h('label', { class: 'sc-set', title: _t('Cât din finalul vorbirii rămâne sub începutul cântării') }, h('span', {}, _t('Cântarea intră peste vorbire cu')), sel('asm-overlap', [0, 0.5, 1, 1.5, 2, 3], cfg.overlap, (v) => (cfg.overlap = v))),
    h('label', { class: 'sc-set', title: _t('Doar cântarea are fade, la început; vorbirea rămâne neatinsă') }, h('span', {}, _t('Fade la începutul cântării')), sel('asm-fade', [0.5, 1, 2, 3, 4, 5], cfg.fadeIn, (v) => (cfg.fadeIn = v))),
  );

  // ---- banda
  const lane = h('div', { class: 'asm-lane', 'data-role': 'asm-lane' });
  const total = h('div', { class: 'asm-total muted', 'data-role': 'asm-total' });
  const block = (key, label, secs, kind, missing) =>
    h('div', { class: `asm-b ${kind}${missing ? ' missing' : ''}`, 'data-role': `asm-b-${key}`, style: `flex:${Math.max(secs, 1)}`, title: `${label} · ${clock(secs)}` }, h('span', {}, label), h('small', {}, missing ? _t('neales') : clock(secs)));

  const plan = () => {
    st.marks = speechMarks(x, sr, st.zone, st.lo, st.hi);
    const music = {};
    for (const [k] of SLOTS) if (st.pieces[k]) music[k] = st.pieces[k];
    if (!st.marks.zone) delete music.mid;
    return planAssembly(st.marks, music, { overlap: cfg.overlap, fadeIn: cfg.fadeIn });
  };

  const update = () => {
    for (const [k] of SLOTS) {
      const p = st.pieces[k];
      slotRows[k].name.textContent = p ? `${p.name} · ${clock(p.dur)}` : _t('neales');
      slotRows[k].name.classList.toggle('muted', !p);
      slotRows[k].clear.hidden = !p;
    }
    slotRows.mid.row.classList.toggle('off', !st.zone);
    const P = plan();
    const sp = P.speech;
    const bl = [];
    const piece = (k, label) => bl.push(block(k, label, st.pieces[k] ? st.pieces[k].dur : PLACEHOLDER[k], 'music', !st.pieces[k]));
    piece('cortina', _t('Cortină'));
    if (st.marks.zone) {
      bl.push(block('v1', _t('Vorbire 1'), sp[0].duration, 'speech'));
      piece('mid', _t('Cântare'));
      bl.push(block('v2', _t('Vorbire 2'), sp[1].duration, 'speech'));
    } else bl.push(block('v1', _t('Vorbire'), sp[0].duration, 'speech'));
    piece('fin', _t('Final'));
    lane.replaceChildren(...bl);
    const missing = SLOTS.filter(([k]) => !st.pieces[k] && (k !== 'mid' || st.marks.zone)).length;
    total.textContent = missing
      ? _t('Durata, fără piesele nealese: {0}.', clock(P.total))
      : _t('Durata totală: {0}.', clock(P.total));
  };

  showZone();
  update();

  const body = h(
    'div',
    { class: 'form asm' },
    lane,
    total,
    zoneRow,
    h('div', { class: 'asm-h' }, _t('Piesele de data asta')),
    slots,
    trans,
    h('p', { class: 'muted asm-help' }, _t('Se folosește fișierul din Editor așa cum e acum (și după tăieturi). În Multitrack primești o pistă „Vorbire” și una „Cântări”, ca să reglezi trecerile și volumul.')),
  );

  const go = await modal({
    title: _t('Asamblează înregistrarea'),
    className: 'asm-modal',
    wide: true,
    body,
    buttons: [
      { label: _t('Renunță'), value: false },
      { label: _t('Pune în Multitrack'), value: true, primary: true, role: 'asm-go', validate: () => readZone() },
    ],
  });
  if (!go) return;
  const P = plan();
  if (!(await ed.ensureSavedForMultitrack())) return;
  const speech = { name: ed.name, path: ed.path, buffer: { sampleRate: sr, length: buf.length, channels: buf.channels.map((c) => c.slice()) }, fileInfo: ed.doc.fileInfo };
  const ok = await app.multitrack.assembleShow({ speech, music: st.pieces, plan: P });
  if (!ok) return;
  app.showView('multitrack');
  const n = P.music.length;
  toast(n ? _t('Gata: vorbirea și {0} piese sunt în Multitrack. Ascultă trecerile și ajustează-le acolo.', n) : _t('Gata: vorbirea e în Multitrack. Alege piesele data viitoare sau trage-le direct pe pista „Cântări”.'), 'ok', 7000);
}
