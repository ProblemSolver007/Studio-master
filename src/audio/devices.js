// Aparatele audio (1.17, cerut pe 11 nov 2026): „să le recunoască, să treacă automat pe ele (gen dacă am un microfon
// conectat să-l folosească automat), dar să am posibilitatea să selectez altceva”.
// Ieșirea (căști, boxe, mixer) și intrarea (microfon, mixer) au fiecare trei feluri de alegere:
//   'auto'   = aparatul extern conectat cel mai recent (căști / microfon pe USB, mixer…); fără niciunul, cel din sistem;
//   'system' = cel ales în sistem (KDE / PipeWire);
//   un id    = exact aparatul acela (dacă se deconectează, până revine se folosește alegerea automată).
// Când apare un aparat nou și alegerea e „Automat”, programul trece singur pe el și spune asta.

import { getSettings, setSettings } from '../settings.js';
import { getAudioContext } from './engine.js';
import { _t } from '../i18n.js';

// aparatele „din laptop” (sau ecranele HDMI): nu se aleg singure cât timp e conectat altceva. Numele vin de la
// PipeWire, de ex. „Built-in Audio Analog Stereo”, „Family 17h/19h HD Audio Controller Analog Stereo”,
// „sof-hda-dsp Speaker”; aparatele pe USB / Bluetooth au numele lor („Blue Yeti Analog Stereo”, „WH-1000XM4”).
const INTERNAL = /(built-?in|hd audio controller|high definition audio|hda intel|sof-hda|\bpci\b|\bhda\b|laptop|notebook|\binternal\b|integrat|digital microphone|\bdmic\b|microphone array|speaker \+ headphones)/i;
const SCREEN = /(hdmi|displayport|\bdp\b)/i;
const MONITOR = /^monitor of /i; // „ce se aude pe calculator” (PipeWire / PulseAudio): niciodată ales singur
const PSEUDO = new Set(['default', 'communications', '']);

export const isMonitor = (d) => MONITOR.test(d.label || '');
export const isExternal = (d) => !isMonitor(d) && !SCREEN.test(d.label || '') && (/usb|bluetooth/i.test(d.label || '') || !INTERNAL.test(d.label || ''));
const key = (d) => `${d.kind}:${d.label || d.id}`;

/**
 * Alegerea automată (funcție pură, testată): dintre aparatele adevărate (fără „default” și fără monitoare), cel
 * extern văzut prima dată cel mai recent; la egalitate, primul din listă. Fără aparat extern: null (= sistemul).
 * `seen` = { cheie: momentul în care a apărut prima dată (0 = era deja la prima pornire) }.
 */
export function autoPick(list, seen = {}) {
  const real = list.filter((d) => !PSEUDO.has(d.id) && !isMonitor(d));
  const ext = real.filter(isExternal);
  if (!ext.length) return null;
  let best = ext[0];
  for (const d of ext) if ((seen[key(d)] || 0) > (seen[key(best)] || 0)) best = d;
  return best;
}

/** Ce aparat se folosește pentru o alegere ('auto' / 'system' / id), din lista de acum. */
export function resolve(choice, list, seen = {}) {
  if (choice && choice !== 'auto' && choice !== 'system') {
    const d = list.find((x) => x.id === choice);
    if (d) return { device: d, fallback: false };
    // aparatul ales nu e conectat acum: ca la „Automat”, până revine
    return { device: autoPick(list, seen), fallback: true };
  }
  if (choice === 'system') return { device: null, fallback: false };
  return { device: autoPick(list, seen), fallback: false };
}

// ---------------------------------------------------------------- starea (în program)
const state = { inputs: [], outputs: [], seen: null, listeners: new Set(), sink: null, started: false, labelsAsked: false };

export const devices = () => ({ inputs: state.inputs.slice(), outputs: state.outputs.slice() });
export const onDevicesChange = (fn) => (state.listeners.add(fn), () => state.listeners.delete(fn));

function choices() {
  const s = getSettings();
  // din 1.3: microfonul ales în Setări rămâne alegerea pentru intrare
  const inp = s.audioIn || (s.recordDevice ? s.recordDevice : 'auto');
  return { out: s.audioOut || 'auto', in: inp };
}

/** Aparatul folosit acum (null = cel din sistem). */
export function currentOutput() {
  return resolve(choices().out, state.outputs, state.seen || {});
}
export function currentInput() {
  return resolve(choices().in, state.inputs, state.seen || {});
}
/** Ce ar alege „Automat” acum (null = cel din sistem). */
export const autoOutput = () => resolve('auto', state.outputs, state.seen || {}).device;
export const autoInput = () => resolve('auto', state.inputs, state.seen || {}).device;
/** Alegerile din setări ('auto' / 'system' / id). */
export const deviceChoices = () => choices();
/** Id-ul de dat lui getUserMedia ('' = microfonul din sistem). */
export const inputDeviceId = () => (currentInput().device ? currentInput().device.id : '');

export const deviceName = (d, kind) => (d ? d.label : kind === 'output' ? _t('Ieșirea din sistem') : _t('Microfonul din sistem'));

async function readList() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return { inputs: [], outputs: [] };
  let all = await navigator.mediaDevices.enumerateDevices();
  // numele apar doar după ce programul a primit voie la microfon: o dată, cerut scurt (fără să înregistreze)
  if (all.some((d) => d.kind === 'audioinput' && !d.label) && !state.labelsAsked && navigator.mediaDevices.getUserMedia) {
    state.labelsAsked = true;
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
      all = await navigator.mediaDevices.enumerateDevices();
    } catch {
      /* fără voie: rămân numele generice */
    }
  }
  const map = (kind, generic) =>
    all
      .filter((d) => d.kind === kind)
      .map((d, i) => ({ id: d.deviceId, kind: kind === 'audioinput' ? 'input' : 'output', label: d.label || (d.deviceId === 'default' ? generic : `${generic} ${i + 1}`), groupId: d.groupId }));
  return { inputs: map('audioinput', _t('Microfon')), outputs: map('audiooutput', _t('Ieșire')) };
}

/** Pune ieșirea aleasă pe AudioContext (setSinkId), dacă s-a schimbat. */
async function applyOutput() {
  const ctx = getAudioContext();
  if (!ctx.setSinkId) return;
  const d = currentOutput().device;
  const id = d ? d.id : '';
  if (state.sink === id) return;
  try {
    await ctx.setSinkId(id);
    state.sink = id;
  } catch {
    state.sink = null; // aparatul a dispărut între timp: se reîncearcă la următoarea schimbare
  }
}

/**
 * Citește aparatele din nou și, dacă s-a schimbat ce se folosește, aplică și anunță.
 * Întoarce { added, removed, outChanged, inChanged } (pentru mesaje).
 */
export async function refreshDevices() {
  const prevOut = currentOutput().device;
  const prevIn = currentInput().device;
  const prevAll = new Set([...state.inputs, ...state.outputs].filter((d) => !PSEUDO.has(d.id)).map(key));
  const list = await readList();
  state.inputs = list.inputs;
  state.outputs = list.outputs;
  // când a apărut fiecare aparat (prima pornire = 0: tot ce era deja conectat)
  const first = !getSettings().audioSeen;
  const seen = { ...(getSettings().audioSeen || {}) };
  const now = Date.now();
  const all = [...list.inputs, ...list.outputs].filter((d) => !PSEUDO.has(d.id));
  let changed = false;
  for (const d of all) {
    const k = key(d);
    if (!(k in seen)) {
      seen[k] = first ? 0 : now;
      changed = true;
    }
  }
  // un aparat scos și băgat la loc devine din nou „cel mai nou”
  if (state.started) for (const d of all) if (!prevAll.has(key(d)) && seen[key(d)] !== now) {
    seen[key(d)] = now;
    changed = true;
  }
  if (changed || first) setSettings({ audioSeen: seen });
  state.seen = seen;
  const added = state.started ? all.filter((d) => !prevAll.has(key(d))) : [];
  const nowKeys = new Set(all.map(key));
  const removed = state.started ? [...prevAll].filter((k) => !nowKeys.has(k)) : [];
  const out = currentOutput().device;
  const inp = currentInput().device;
  await applyOutput();
  const res = { initial: !state.started, added, removed, outChanged: (prevOut && prevOut.id) !== (out && out.id), inChanged: (prevIn && prevIn.id) !== (inp && inp.id), output: out, input: inp };
  for (const fn of state.listeners) fn(res);
  return res;
}

/** Pornește urmărirea aparatelor (la deschiderea programului). */
export async function startDevices() {
  if (state.started) return;
  if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
    let t = 0;
    navigator.mediaDevices.addEventListener('devicechange', () => {
      clearTimeout(t);
      t = setTimeout(() => refreshDevices().catch(() => {}), 400); // la conectare vin mai multe evenimente deodată
    });
  }
  await refreshDevices().catch(() => {});
  state.started = true;
}

/** Alege ieșirea sau intrarea ('auto' / 'system' / id) și o aplică. */
export async function chooseDevice(kind, choice) {
  if (kind === 'output') setSettings({ audioOut: choice });
  else setSettings({ audioIn: choice, recordDevice: choice === 'auto' || choice === 'system' ? '' : choice });
  await applyOutput();
  const res = { added: [], removed: [], outChanged: kind === 'output', inChanged: kind === 'input', output: currentOutput().device, input: currentInput().device, chosen: true };
  for (const fn of state.listeners) fn(res);
  return res;
}

/** Un sunet scurt (două tonuri), ca să auzi pe ce aparat iese sunetul. */
export async function testTone() {
  const ctx = getAudioContext();
  if (ctx.state !== 'running') await ctx.resume().catch(() => {});
  const t0 = ctx.currentTime + 0.05;
  for (const [f, dt] of [
    [660, 0],
    [880, 0.18],
  ]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t0 + dt);
    g.gain.linearRampToValueAtTime(0.25, t0 + dt + 0.02);
    g.gain.linearRampToValueAtTime(0, t0 + dt + 0.16);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t0 + dt);
    o.stop(t0 + dt + 0.18);
  }
}
