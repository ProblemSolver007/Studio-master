// Procesare în serie: aceleași efecte (sau favorite) pe mai multe fișiere audio, salvate într-un folder ales.
// Fișierele originale nu se modifică. Fiecare fișier se citește, se prelucrează și se scrie pe rând,
// ca să nu țină toate în memorie deodată.

import { groupHelpKey } from './helpcatalog.js';
import { h, modal, toast, showMenu, progressBox, icon } from './dom.js';
import { effectDialog } from './fxdialog.js';
import { EFFECTS, EFFECT_BY_ID, defaultParams } from '../audio/fx/index.js';
import { makeTicker } from '../audio/fx/common.js';
import { decodeAudio } from '../audio/engine.js';
import { writeBuffer, FORMATS as OUT } from '../audio/export.js';
import { opusAvailable } from '../audio/encoders/opus.js';
import { mp3Available } from '../audio/mp3.js';
import { getSettings, setSettings } from '../settings.js';
import * as platform from '../platform.js';
import { getScripts, runSteps } from './scripts.js';
import { _t } from '../i18n.js';

const FORMATS = [
  ['wav16', _t('WAV 16 biți (CD)'), { format: 'wav', bits: 16, dither: true }],
  ['wav24', _t('WAV 24 biți (studio)'), { format: 'wav', bits: 24, dither: true }],
  ['flac16', _t('FLAC 16 biți (fără pierderi, mic)'), { format: 'flac', bits: 16, dither: true }],
  ['flac24', _t('FLAC 24 biți'), { format: 'flac', bits: 24, dither: true }],
  ['aiff16', _t('AIFF 16 biți (Mac)'), { format: 'aiff', bits: 16, dither: true }],
  ['mp3-320', 'MP3 320 kbps', { format: 'mp3', kbps: 320 }],
  ['mp3-192', 'MP3 192 kbps', { format: 'mp3', kbps: 192 }],
  ['mp3-128', 'MP3 128 kbps', { format: 'mp3', kbps: 128 }],
  ['opus-128', 'Opus 128 kbps', { format: 'opus', kbps: 128 }],
  ['opus-64', _t('Opus 64 kbps (vorbire)'), { format: 'opus', kbps: 64 }],
];

const stepLabel = (st) => {
  if (st.script) return `▶ Script „${st.script}” (${st.steps.length} ${st.steps.length === 1 ? 'pas' : _t('pași')})`;
  const fx = EFFECT_BY_ID[st.fx];
  const base = st.fav ? `★ ${st.fav}` : fx ? fx.name.replace('…', '') : st.fx;
  if (st.fx === 'normalize' && !st.fav) return _t("{0} la {1}%", base, st.params.percent);
  if (st.fx === 'amplify' && !st.fav) return _t("{0} la {1}%", base, st.params.percent);
  return base;
};

/** editor: pentru profilul de zgomot luat deja (reducerea de zgomot îl folosește). */
export async function batchDialog(editor) {
  const s = getSettings();
  const files = [];
  const steps = (s.batchSteps || []).filter((st) => (st.script ? Array.isArray(st.steps) : EFFECT_BY_ID[st.fx]));
  let folder = null;
  const fileList = h('ol', { class: 'batch-files', 'data-role': 'batch-files' });
  const stepList = h('ol', { class: 'batch-steps', 'data-role': 'batch-steps' });
  const folderLabel = h('span', { class: 'batch-folder muted', 'data-role': 'batch-folder' }, _t('niciun folder ales'));
  const fmt = h('select', { class: 'input', 'data-role': 'batch-format' }, ...FORMATS.filter(([id]) => (mp3Available() || !id.startsWith('mp3')) && (opusAvailable() || !id.startsWith('opus'))).map(([id, label]) => h('option', { value: id, selected: id === (s.batchFormat || 'wav16') || null }, label)));
  const suffix = h('input', { class: 'input', value: s.batchSuffix != null ? s.batchSuffix : '-procesat', 'data-role': 'batch-suffix', spellcheck: 'false' });
  const summary = h('p', { class: 'muted', 'data-role': 'batch-summary' });

  const update = () => {
    const ok = files.length && steps.length && folder;
    summary.textContent = ok
      ? _t("Gata de pornire: {0} {1}, {2} {3}. Originalele nu se modifică.", files.length, files.length === 1 ? _t('fișier') : _t('fișiere'), steps.length, steps.length === 1 ? 'pas' : _t('pași'))
      : _t("Mai trebuie: {0}.", [!files.length && _t('fișierele'), !steps.length && _t('cel puțin un efect'), !folder && _t('folderul')].filter(Boolean).join(', '));
  };
  const renderFiles = () => {
    fileList.textContent = '';
    files.forEach((f, i) => {
      const x = h('button', { class: 'key-x', 'aria-label': _t("Scoate {0}", f.name), 'data-tip': _t('Scoate din listă') }, icon('x', 12));
      x.addEventListener('click', () => {
        files.splice(i, 1);
        renderFiles();
      });
      fileList.appendChild(h('li', {}, h('span', {}, f.name), x));
    });
    if (!files.length) fileList.appendChild(h('li', { class: 'muted' }, _t('Niciun fișier încă.')));
    update();
  };
  const renderSteps = () => {
    stepList.textContent = '';
    steps.forEach((st, i) => {
      const mk = (txt, tip, fn, dis) => {
        const b = h('button', { class: 'btn icon-btn small', 'data-tip': tip, 'aria-label': tip, disabled: dis || null }, txt);
        b.addEventListener('click', fn);
        return b;
      };
      stepList.appendChild(
        h(
          'li',
          {},
          h('span', {}, stepLabel(st)),
          h(
            'span',
            { class: 'tb-acts' },
            mk('↑', _t('Mai devreme'), () => (steps.splice(i - 1, 0, steps.splice(i, 1)[0]), renderSteps()), i === 0),
            mk('↓', _t('Mai târziu'), () => (steps.splice(i + 1, 0, steps.splice(i, 1)[0]), renderSteps()), i === steps.length - 1),
            mk(icon('x', 12), _t('Scoate pasul'), () => (steps.splice(i, 1), renderSteps())),
          ),
        ),
      );
    });
    if (!steps.length) stepList.appendChild(h('li', { class: 'muted' }, _t('Niciun efect încă. Adaugă unul (de exemplu Normalizează la 98%).')));
    update();
  };

  const addFiles = async () => {
    const picked = await platform.pickAudioRefs();
    for (const f of picked) if (!files.some((x) => x.path && x.path === f.path)) files.push(f);
    renderFiles();
  };
  const addEffect = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const groups = [];
    for (const fx of EFFECTS) {
      if (fx.needsProfile && !(editor && editor.noiseProfile)) continue; // fără profil de zgomot luat
      let g = groups.find((x) => x.label === fx.group);
      if (!g) groups.push((g = { label: fx.group, help: groupHelpKey(fx.group), submenu: [] }));
      g.submenu.push({
        desc: fx.desc,
        label: fx.name,
        action: async () => {
          const params = await effectDialog(fx, { what: _t('fiecărui fișier, în întregime'), configOnly: true, applyLabel: _t('Adaugă pasul'), profile: profileFor(editor), stopPreview: () => {}, preview: async () => {} });
          if (!params) return;
          steps.push({ fx: fx.id, params });
          renderSteps();
        },
      });
    }
    showMenu(r.left, r.bottom + 4, groups);
  };
  const addFavorite = (e) => {
    const favs = (getSettings().favorites || []).filter((f) => EFFECT_BY_ID[f.fx]);
    const r = e.currentTarget.getBoundingClientRect();
    if (!favs.length) return toast(_t('Nu ai încă favorite. Le salvezi din fereastra oricărui efect (butonul „Favorit”).'), 'info', 5000);
    showMenu(
      r.left,
      r.bottom + 4,
      favs.map((f) => ({
        help: 'menu-batch-fav',
        label: `★ ${f.name}`,
        action: () => {
          steps.push({ fx: f.fx, params: { ...defaultParams(EFFECT_BY_ID[f.fx]), ...f.params }, fav: f.name });
          renderSteps();
        },
      })),
    );
  };
  const addScript = (e) => {
    const scripts = getScripts();
    const r = e.currentTarget.getBoundingClientRect();
    if (!scripts.length) return toast(_t('Nu ai încă scripturi. Le înregistrezi din Efecte → Scripturi.'), 'info', 5000);
    showMenu(
      r.left,
      r.bottom + 4,
      scripts.map((sc) => ({
        help: 'menu-batch-script',
        label: `▶ ${sc.name}`,
        action: () => {
          steps.push({ script: sc.name, steps: sc.steps });
          renderSteps();
        },
      })),
    );
  };
  const pickOut = async () => {
    const d = await platform.pickFolder(_t('Unde salvez fișierele prelucrate?'));
    if (!d) return;
    folder = d;
    folderLabel.textContent = d;
    folderLabel.classList.remove('muted');
    update();
  };

  renderFiles();
  renderSteps();
  const btnRow = (...b) => h('div', { class: 'btn-row' }, ...b);
  const B = (label, fn, role) => h('button', { class: 'btn', onClick: fn, 'data-role': role }, label);
  const v = await modal({
    title: _t('Procesare în serie'),
    wide: true,
    className: 'batch-modal',
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t('Aceleași efecte pe mai multe fișiere deodată, de exemplu: normalizează toate fișierele la 98% și salvează-le ca MP3.')),
      h('h3', {}, _t('1. Fișierele')),
      fileList,
      btnRow(B(_t('Adaugă fișiere…'), addFiles, 'batch-add-files')),
      h('h3', {}, _t('2. Ce se face cu fiecare (în ordine)')),
      stepList,
      btnRow(B(_t('+ Efect…'), addEffect, 'batch-add-fx'), B(_t('+ Favorit…'), addFavorite, 'batch-add-fav'), B('+ Script…', addScript, 'batch-add-script')),
      h('h3', {}, _t('3. Unde și cum se salvează')),
      h('div', { class: 'field' }, h('span', {}, 'Folder'), h('span', { class: 'photo-row' }, folderLabel, B(_t('Alege folderul…'), pickOut, 'batch-folder-pick'))),
      h('label', { class: 'field' }, h('span', {}, 'Format'), fmt),
      h('label', { class: 'field' }, h('span', {}, _t('Adaugă la nume')), suffix),
      summary,
    ),
    buttons: [
      { label: _t('Renunță'), value: null },
      { label: _t('Pornește'), value: 'run', primary: true, role: 'batch-run', validate: () => (files.length && steps.length && folder ? true : (toast(summary.textContent, 'info', 4000), false)) },
    ],
  });
  setSettings({ batchSteps: steps, batchFormat: fmt.value, batchSuffix: suffix.value });
  if (v !== 'run') return null;
  return runBatch({ files, steps, folder, format: FORMATS.find(([id]) => id === fmt.value)[2], suffix: suffix.value, editor });
}

function profileFor(editor) {
  return {
    canCapture: false,
    info: () => (editor && editor.noiseProfile ? _t("Se folosește profilul luat din „{0}”.", editor.noiseProfile.from) : _t('Ia întâi profilul zgomotului în Editor.')),
    capture: async () => {},
  };
}

/** Rulează lista: întoarce {done: [căi], failed: [{name, error}]}. */
export async function runBatch({ files, steps, folder, format, suffix, editor }) {
  const pb = progressBox(_t('Procesare în serie'));
  const done = [];
  const failed = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const head = _t("Fișierul {0} din {1}: {2}", i + 1, files.length, f.name);
      const part = (frac, what) => pb.set((i + frac) / files.length, `${head} — ${what}`);
      try {
        part(0, _t('citesc…'));
        let buf = await decodeAudio(await f.load());
        let chs = buf.channels;
        for (let k = 0; k < steps.length; k++) {
          const st = steps[k];
          const span = 0.8 / steps.length;
          const tick = makeTicker((x) => part(0.1 + span * (k + x), stepLabel(st)), pb.signal);
          if (st.script) {
            // un script: pașii lui, pe tot fișierul
            const res = await runSteps(st.steps, { sampleRate: buf.sampleRate, length: chs[0].length, channels: chs }, { whole: true, tick });
            chs = res.buf.channels;
            continue;
          }
          const fx = EFFECT_BY_ID[st.fx];
          if (fx.stereoOnly && chs.length < 2) continue; // efect doar pentru stereo: fișierul mono rămâne cum e
          const params = { ...st.params, profile: editor ? editor.noiseProfile : null };
          const out = await fx.process(chs, buf.sampleRate, params, tick);
          chs = Array.isArray(out) ? out : out.channels || chs;
        }
        buf = { sampleRate: buf.sampleRate, length: chs[0].length, channels: chs };
        const ext = OUT[format.format].ext;
        const stem = f.name.replace(/\.[^.]+$/, '');
        const sink = await platform.createSinkIn(folder, `${stem}${suffix}.${ext}`, format.format);
        try {
          await writeBuffer(buf, { ...format, sink, signal: pb.signal, onProgress: (x) => part(0.9 + 0.1 * x, _t('salvez…')) });
        } catch (e) {
          await sink.abort();
          throw e;
        }
        done.push(sink.path);
      } catch (e) {
        if (e && e.name === 'AbortError') throw e;
        failed.push({ name: f.name, error: (e && e.message) || String(e) });
      }
    }
  } catch (e) {
    if (e && e.name === 'AbortError') {
      pb.close();
      toast(_t("Procesare oprită. Am terminat {0} {1}.", done.length, done.length === 1 ? _t('fișier') : _t('fișiere')), 'info', 6000);
      return { done, failed, aborted: true };
    }
    throw e;
  } finally {
    pb.close();
  }
  if (failed.length) toast(_t("Gata: {0} reușite, {1} cu probleme ({2}).", done.length, failed.length, failed.map((x) => x.name).join(', ')), 'error', 9000);
  else toast(_t("Gata! Am salvat {0} {1} în {2}.", done.length, done.length === 1 ? _t('fișier') : _t('fișiere'), folder), 'ok', 7000);
  return { done, failed };
}
