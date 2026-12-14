// Scripturi (ca „Scripts & Batch Processing” din Cool Edit): înregistrezi o serie de prelucrări făcute în
// Editor (efecte cu setările lor, normalizare, fade-uri, ștergerea pauzelor…), îi dai un nume și o rulezi apoi
// dintr-un click pe alt fișier sau pe o selecție. Un script e și un pas în procesarea în serie.
//
// Un pas: {kind: 'fx', fx, params, name} | {kind: 'op', op, name} | {kind: 'fade', dir, curve, name}
import { h, modal, toast, confirmBox } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { EFFECT_BY_ID, defaultParams } from '../audio/fx/index.js';
import * as ops from '../audio/editops.js';
import { plural } from '../audio/silence.js';
import { _t } from '../i18n.js';

/** Parametrii de păstrat într-un pas (fără profilul de zgomot sau poziția din selecție). */
export function cleanParams(p) {
  const out = { ...p };
  delete out.profile;
  delete out.span;
  return out;
}

const OPS = {
  invert: { name: _t('Inversează faza'), run: (b) => ops.invert(b, 0, b.length) },
  reverse: { name: _t('Întoarce (de la coadă la cap)'), run: (b) => ops.reverse(b, 0, b.length) },
  swap: { name: _t('Schimbă stânga cu dreapta'), run: (b) => (b.channels.length > 1 ? ops.swapChannels(b, 0, b.length) : b) },
  mono: { name: _t('Convertește în mono'), run: (b) => (b.channels.length > 1 ? ops.toMono(b) : b), whole: true },
  stereo: { name: _t('Convertește în stereo'), run: (b) => (b.channels.length === 1 ? ops.toStereo(b) : b), whole: true },
};
export const opName = (op) => (OPS[op] ? OPS[op].name : op);

export const getScripts = () => getSettings().scripts || [];

/** Textul unui pas, pentru liste. */
export function stepText(s) {
  if (s.kind === 'fx') return s.name || (EFFECT_BY_ID[s.fx] ? EFFECT_BY_ID[s.fx].name.replace('…', '') : s.fx);
  if (s.kind === 'fade') return s.name || (s.dir === 'in' ? 'Fade in' : 'Fade out');
  return s.name || opName(s.op);
}

/** Pasul se poate pune într-un script? (Reducerea de zgomot cere profilul luat din fișier.) */
export function recordable(step) {
  if (step.kind !== 'fx') return true;
  const fx = EFFECT_BY_ID[step.fx];
  return !!fx && !fx.needsProfile;
}

// ---------------------------------------------------------------- înregistrare
export function startRecording(app) {
  app.scriptRec = { steps: [], skipped: 0 };
  app.updateScriptBadge();
  toast(_t('Înregistrez un script: fiecare efect sau prelucrare pe care o aplici de acum intră în el. Când termini, apasă pe „● Script” din bara de jos.'), 'info', 7000);
}

export function cancelRecording(app) {
  app.scriptRec = null;
  app.updateScriptBadge();
  toast(_t('Înregistrarea scriptului s-a oprit, fără să salvez nimic.'));
}

export async function stopRecording(app) {
  const rec = app.scriptRec;
  if (!rec) return;
  if (!rec.steps.length) {
    app.scriptRec = null;
    app.updateScriptBadge();
    return toast(_t('Scriptul n-are niciun pas, așa că nu l-am salvat.'));
  }
  const name = h('input', { class: 'input', autofocus: true, maxlength: '60', 'data-role': 'script-name', value: `Script ${getScripts().length + 1}` });
  const list = h('ol', { class: 'script-steps' }, ...rec.steps.map((s) => h('li', {}, stepText(s))));
  const v = await modal({
    title: _t('Salvează scriptul'),
    body: h(
      'div',
      { class: 'form' },
      h('label', { class: 'field' }, h('span', {}, _t('Nume')), name),
      h('p', { class: 'muted' }, _t("Pașii înregistrați ({0}):", rec.steps.length)),
      list,
      rec.skipped ? h('p', { class: 'muted' }, _t("Am lăsat deoparte {0} cu reducerea de zgomot: cere profilul zgomotului din fiecare fișier.", plural(rec.skipped, 'pas', _t('pași')))) : null,
    ),
    buttons: [
      { label: _t('Aruncă scriptul'), value: 'drop', left: true, danger: true },
      { label: _t('Mai înregistrez'), value: null },
      { label: _t('Salvează'), value: 'save', primary: true, role: 'save-script' },
    ],
    onKey: (e, close) => {
      if (e.key === 'Enter' && document.activeElement === name) close('save');
    },
  });
  if (v === 'drop') return cancelRecording(app);
  if (v !== 'save') return; // continuă înregistrarea
  const title = name.value.trim() || `Script ${getScripts().length + 1}`;
  const scripts = getScripts().filter((s) => s.name !== title);
  scripts.push({ id: `scr${Date.now().toString(36)}`, name: title, steps: rec.steps });
  setSettings({ scripts });
  app.scriptRec = null;
  app.updateScriptBadge();
  toast(_t("Script salvat: „{0}”. Îl rulezi din Efecte → Scripturi.", title), 'ok', 5000);
}

// ---------------------------------------------------------------- rulare
/**
 * Rulează pașii pe bucata `piece` (un buffer). Întoarce {buf, mapPos, notes}: bufferul nou, cum se mută
 * pozițiile (pentru markere) și pașii săriți. `whole` = scriptul rulează pe tot fișierul (mono/stereo merg doar așa).
 */
export async function runSteps(steps, piece, { whole, tick = async () => {} }) {
  let buf = piece;
  let map = (q) => q;
  const notes = [];
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const t0 = i / steps.length;
    const sub = (f) => tick(t0 + f / steps.length);
    const before = buf.length;
    if (s.kind === 'fx') {
      const fx = EFFECT_BY_ID[s.fx];
      if (!fx) {
        notes.push(_t("„{0}” nu mai există", stepText(s)));
        continue;
      }
      if (fx.needsProfile) {
        notes.push(_t("„{0}” cere profilul zgomotului", stepText(s)));
        continue;
      }
      if (fx.stereoOnly && buf.channels.length < 2) {
        notes.push(_t("„{0}” merge doar pe stereo", stepText(s)));
        continue;
      }
      const out = await fx.process(buf.channels, buf.sampleRate, { ...defaultParams(fx), ...s.params, span: { offset: 0, total: buf.length } }, sub);
      const prev = map;
      if (out.mapPos) map = (q) => out.mapPos(prev(q));
      else if (out[0].length !== before) map = (q) => Math.round((prev(q) * out[0].length) / before);
      buf = ops.makeBuffer(buf.sampleRate, out);
    } else if (s.kind === 'fade') {
      buf = (s.dir === 'in' ? ops.fadeIn : ops.fadeOut)(buf, 0, buf.length, s.curve || 'lin');
    } else if (s.kind === 'op') {
      const op = OPS[s.op];
      if (!op) continue;
      if (op.whole && !whole) {
        notes.push(_t("„{0}” merge doar pe tot fișierul", op.name));
        continue;
      }
      buf = op.run(buf);
    }
    await sub(1);
  }
  return { buf, mapPos: map, notes };
}

// ---------------------------------------------------------------- meniu și administrare
export function scriptsSubmenu(editor) {
  const app = editor.app;
  const rec = app.scriptRec;
  const scripts = getScripts();
  return [
    rec
      ? { id: 'script-stop', label: _t("■ Oprește și salvează scriptul ({0})", plural(rec.steps.length, 'pas', _t('pași'))), action: () => stopRecording(app) }
      : { id: 'script-rec', label: _t('● Înregistrează un script nou'), action: () => startRecording(app) },
    rec ? { id: 'script-cancel', label: _t('Renunță la înregistrare'), action: () => cancelRecording(app) } : null,
    { sep: true },
    ...(scripts.length
      ? scripts.map((s, i) => ({ id: `script-${i}`, label: `▶ ${s.name} (${plural(s.steps.length, 'pas', _t('pași'))})`, disabled: !editor.buf || !!rec, action: () => editor.runScript(s) }))
      : [{ label: _t('Niciun script încă: alege „Înregistrează un script nou”'), disabled: true }]),
    { sep: true },
    { id: 'script-manage', label: _t('Gestionează scripturile…'), disabled: !scripts.length, action: () => manageScriptsDialog() },
  ].filter(Boolean);
}

export async function manageScriptsDialog() {
  const box = h('div', { class: 'script-manage' });
  const render = () => {
    const scripts = getScripts();
    box.replaceChildren(
      ...(scripts.length
        ? scripts.map((s) => {
            const name = h('input', { class: 'input', value: s.name, maxlength: '60', 'data-role': 'script-rename' });
            name.addEventListener('change', () => {
              const v = name.value.trim();
              if (!v) return (name.value = s.name);
              setSettings({ scripts: getScripts().map((x) => (x.id === s.id ? { ...x, name: v } : x)) });
            });
            const del = h('button', { class: 'btn small danger', 'data-role': 'script-delete' }, _t('Șterge'));
            del.addEventListener('click', async () => {
              if (!(await confirmBox(_t('Șterge scriptul'), _t("Ștergi scriptul „{0}”?", s.name), _t('Șterge'), _t('Renunță'), true))) return;
              setSettings({ scripts: getScripts().filter((x) => x.id !== s.id) });
              render();
            });
            return h('div', { class: 'script-item' }, h('div', { class: 'script-head' }, name, del), h('ol', { class: 'script-steps' }, ...s.steps.map((st) => h('li', {}, stepText(st)))));
          })
        : [h('p', { class: 'muted' }, _t('Nu mai ai niciun script.'))]),
    );
  };
  render();
  await modal({ title: _t('Scripturi'), body: h('div', { class: 'form' }, h('p', { class: 'muted' }, _t('Numele se schimbă direct în căsuță.')), box), buttons: [{ label: _t('Închide'), value: true, primary: true }] });
}
