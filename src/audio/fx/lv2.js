// Pluginurile LV2 ca efecte ale programului (1.36). Din ce spune gazda despre un plugin (lv2.js → `studio-lv2
// list`: numele, felul, porturile de control cu limitele lor) se face un efect ca toate celelalte din fx/index.js:
// {id, group, name, desc, params, process}. Așa merg singure fereastra cu glisoare, „Ascultă”, favoritele, procesarea
// în serie și efectele pe pistă. Funcțiile de aici sunt pure (testate în v136); sunetul trece prin `run`, dat din
// afară (src/ui/lv2client.js).

import { _t, lang, dec } from '../../i18n.js';

export const LV2_PREFIX = 'lv2:';
export const isLv2 = (id) => typeof id === 'string' && id.startsWith(LV2_PREFIX);

/** Felurile de pluginuri (fragmentul din URI-ul clasei LV2) → grupul nostru și felul arătat. */
const KINDS = {
  CompressorPlugin: ['dyn', 'Compresor'],
  LimiterPlugin: ['dyn', 'Limitator'],
  GatePlugin: ['dyn', 'Poartă de zgomot'],
  ExpanderPlugin: ['dyn', 'Expandor'],
  EnvelopePlugin: ['dyn', 'Dinamică'],
  DynamicsPlugin: ['dyn', 'Dinamică'],
  AmplifierPlugin: ['amp', 'Volum'],
  EQPlugin: ['eq', 'Egalizator'],
  ParaEQPlugin: ['eq', 'Egalizator parametric'],
  MultiEQPlugin: ['eq', 'Egalizator grafic'],
  FilterPlugin: ['eq', 'Filtru'],
  LowpassPlugin: ['eq', 'Filtru trece-jos'],
  HighpassPlugin: ['eq', 'Filtru trece-sus'],
  BandpassPlugin: ['eq', 'Filtru trece-bandă'],
  CombPlugin: ['eq', 'Filtru pieptene'],
  AllpassPlugin: ['eq', 'Filtru trece-tot'],
  ReverbPlugin: ['space', 'Reverb'],
  DelayPlugin: ['space', 'Ecou / întârziere'],
  SpatialPlugin: ['stereo', 'Spațializare'],
  ModulatorPlugin: ['mod', 'Modulație'],
  ChorusPlugin: ['mod', 'Chorus'],
  FlangerPlugin: ['mod', 'Flanger'],
  PhaserPlugin: ['mod', 'Phaser'],
  DistortionPlugin: ['mod', 'Distorsiune'],
  WaveshaperPlugin: ['mod', 'Distorsiune'],
  PitchPlugin: ['time', 'Pitch'],
  SimulatorPlugin: ['mod', 'Simulator'],
  UtilityPlugin: ['other', 'Utilitar'],
  ConverterPlugin: ['other', 'Convertor'],
  AnalyserPlugin: ['other', 'Analiză'],
  MixerPlugin: ['other', 'Mixer'],
  FunctionPlugin: ['other', 'Funcție'],
  SpectralPlugin: ['other', 'Spectral'],
  InstrumentPlugin: ['inst', 'Instrument'],
  GeneratorPlugin: ['inst', 'Generator'],
  OscillatorPlugin: ['inst', 'Oscilator'],
  ConstantPlugin: ['inst', 'Generator'],
};

/** Grupurile noastre (din meniul Efecte), pentru fiecare fel. */
export function ourGroup(key) {
  return (
    {
      dyn: _t('Dinamică'),
      amp: _t('Amplitudine'),
      eq: _t('Filtre și egalizare'),
      space: _t('Ecou și reverb'),
      stereo: 'Stereo',
      mod: _t('Modulație și distorsiune'),
      time: _t('Timp și pitch'),
    }[key] || _t('Speciale')
  );
}

/** Felul unui plugin: {key (dyn, eq, space…), label (de ex. „Compresor”)}; după clasă, apoi după părintele ei. */
export function lv2Kind(p) {
  const k = KINDS[p.kind] || KINDS[p.parent] || null;
  if (k) return { key: k[0], label: _t(k[1]) };
  return { key: 'other', label: _t('Altele') };
}

/**
 * Se poate folosi ca efect? {ok, why}. Nu: dacă cere ceva ce gazda nu are, dacă nu are ieșire audio, dacă e
 * instrument (fără intrare audio: cere note MIDI).
 */
export function lv2Usable(p) {
  if (p.missing && p.missing.length) return { ok: false, why: _t('cere ceva ce Studio Master nu are încă ({0})', p.missing.map((u) => u.replace(/^.*[#/]/, '')).join(', ')) };
  if (!p.aouts) return { ok: false, why: _t('nu scoate sunet') };
  if (!p.ains) return { ok: false, why: lv2Kind(p).key === 'inst' ? _t('e instrument (cere note MIDI)') : _t('nu primește sunet (e un generator)') };
  if (p.ains > 2 || p.aouts > 2) return { ok: false, why: _t('are {0} intrări și {1} ieșiri (merg doar cele mono sau stereo)', p.ains, p.aouts) };
  return { ok: true, why: '' };
}

// numele obișnuite ale parametrilor (în engleză, cum le scriu pluginurile), cu traducerea arătată în față
const NAMES = [
  [/^(enable|enabled|on|active|power)$/i, 'Pornit'],
  [/^bypass$/i, 'Ocolit (bypass)'],
  [/^input ?gain$|^in ?gain$|^input( level)?$/i, 'Câștig la intrare'],
  [/^output ?gain$|^out ?gain$|^output( level)?$|^makeup( gain)?$/i, 'Câștig la ieșire'],
  [/^gain$/i, 'Câștig'],
  [/^threshold$/i, 'Prag'],
  [/^ratio$/i, 'Raport'],
  [/^attack( time)?$/i, 'Atac'],
  [/^release( time)?$/i, 'Revenire'],
  [/^hold( time)?$/i, 'Ține'],
  [/^knee$/i, 'Tranziție'],
  [/^(dry\/wet|wet\/dry|mix|blend)$/i, 'Amestec'],
  [/^dry( level)?$/i, 'Sunetul inițial'],
  [/^wet( level)?$/i, 'Sunetul prelucrat'],
  [/^(frequency|freq|cutoff)$/i, 'Frecvență'],
  [/^(q|bandwidth|bw|resonance)$/i, 'Lățime (Q)'],
  [/^level$/i, 'Nivel'],
  [/^(ceiling|limit)$/i, 'Plafon'],
  [/^lookahead$/i, 'Privire înainte'],
  [/^(room ?size|size)$/i, 'Mărimea camerei'],
  [/^(decay|decay time|reverb time|rt60)$/i, 'Coada'],
  [/^pre-?delay$/i, 'Întârziere inițială'],
  [/^damping|^damp$/i, 'Atenuarea înaltelor'],
  [/^(width|stereo width)$/i, 'Lățime stereo'],
  [/^(delay|delay time|time)$/i, 'Întârziere'],
  [/^feedback$/i, 'Repetare (feedback)'],
  [/^(depth)$/i, 'Adâncime'],
  [/^(rate|speed)$/i, 'Viteză'],
  [/^drive$/i, 'Saturație (drive)'],
  [/^mode$/i, 'Mod'],
  [/^(stereo link|link)$/i, 'Legat stereo'],
  [/^(sidechain|side ?chain)$/i, 'Sidechain'],
];

/** Numele unui parametru, cu traducerea în față unde o știm (doar în română). */
export function paramLabel(name) {
  const n = String(name || '').trim();
  if (lang() !== 'ro') return n;
  for (const [re, ro] of NAMES) if (re.test(n)) return `${ro} (${n})`;
  return n;
}

const RESERVED = new Set(['profile', 'impulse', 'whole', 'span', 'preset', '__proto__', 'constructor']);
const paramId = (sym) => (RESERVED.has(sym) ? `lv2_${sym}` : sym);

/** Un pas „frumos” pentru un glisor: ~200 de trepte, rotunjit la 1, 2 sau 5 × 10^k. */
export function niceStep(span) {
  if (!(span > 0)) return 1;
  const raw = span / 200;
  const e = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / e;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * e;
}

/** Un număr cu atâtea zecimale câte cere pasul, cu virgula limbii și minusul tipografic. */
function num(v, step) {
  const d = Math.min(4, Math.max(0, Math.ceil(-Math.log10(step || 1) - 1e-9)));
  return v.toFixed(d).replace('.', dec()).replace('-', '−');
}

/**
 * Cum se arată valoarea unui glisor: secundele sub 1 s în ms, Hz peste 1000 în kHz, și eticheta pluginului când
 * valoarea e pe unul dintre punctele lui (de ex. „0,75 (1:4)” la raportul compresorului x42).
 */
export function lv2Format(c, step, log = false) {
  const pts = (c.points || []).filter((q) => Number.isFinite(q.v));
  const span = (Number.isFinite(c.max) ? c.max : 1) - (Number.isFinite(c.min) ? c.min : 0) || 1;
  // pe scară logaritmică: 3 cifre semnificative (pasul e mic, ca să se poată alege și valorile mici)
  const st = (v, s0) => (log && v ? Math.max(s0, Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 2)) : s0);
  return (v) => {
    let t;
    if (c.unit === 's' && Math.abs(v) < 1) t = `${num(v * 1000, st(v * 1000, Math.max(0.1, step * 1000)))} ms`;
    else if (c.unit === 'Hz' && Math.abs(v) >= 1000) t = `${num(v / 1000, st(v / 1000, Math.max(0.01, step / 1000)))} kHz`;
    else t = `${num(v, st(v, step))}${c.unit ? ` ${c.unit}` : ''}`;
    const near = pts.find((q) => Math.abs(q.v - v) <= span * 0.004);
    return near ? `${t} (${near.l})` : t;
  };
}

/** Parametrii pentru fereastră, din porturile de control de intrare ale pluginului. */
export function lv2Params(p) {
  const out = [];
  for (const c of p.ctrls || []) {
    if (c.out || c.latency) continue;
    const id = paramId(c.sym);
    const label = paramLabel(c.name || c.sym);
    let min = Number.isFinite(c.min) ? c.min : 0;
    let max = Number.isFinite(c.max) ? c.max : 1;
    if (max < min) [min, max] = [max, min];
    if (max === min) max = min + 1;
    const def = Number.isFinite(c.def) ? Math.min(max, Math.max(min, c.def)) : min;
    const base = { id, sym: c.sym, label };
    if (c.toggled) out.push({ ...base, type: 'check', def: def >= 0.5, lv2: 'toggle' });
    else if (c.enum && c.points && c.points.length) {
      const opts = [...c.points].sort((a, b) => a.v - b.v).map((q) => [q.v, q.l]);
      const near = opts.reduce((b, o) => (Math.abs(o[0] - def) < Math.abs(b[0] - def) ? o : b), opts[0]);
      out.push({ ...base, type: 'select', options: opts, def: near[0], lv2: 'enum' });
    } else {
      const unit = c.unit ? ` ${c.unit === '%' ? '%' : c.unit}` : '';
      const log = !!c.log && min > 0;
      const step = c.integer ? 1 : log ? niceStep(min * 2) : niceStep(max - min);
      out.push({ ...base, type: 'slider', min, max, step, def: c.integer ? Math.round(def) : def, unit, log, trigger: !!c.trigger, fmt: lv2Format(c, step, log) });
    }
  }
  return out;
}

/** Valorile pentru gazdă ({simbol: număr}) din parametrii ferestrei. */
export function lv2Values(fx, params) {
  const v = {};
  for (const d of fx.params) {
    if (!d.sym) continue;
    const x = params[d.id];
    if (x === undefined) continue;
    v[d.sym] = typeof x === 'boolean' ? (x ? 1 : 0) : Number(x);
  }
  return v;
}

/** Valorile unei presetări a pluginului ({simbol: număr}) → parametrii ferestrei ({id: valoare}). */
export function lv2PresetParams(fx, values) {
  const out = {};
  for (const d of fx.params) {
    if (!d.sym || values[d.sym] === undefined) continue;
    const v = Number(values[d.sym]);
    if (!Number.isFinite(v)) continue;
    if (d.type === 'check') out[d.id] = v >= 0.5;
    else if (d.type === 'select') out[d.id] = d.options.reduce((b, o) => (Math.abs(o[0] - v) < Math.abs(b[0] - v) ? o : b), d.options[0])[0];
    else out[d.id] = Math.min(d.max, Math.max(d.min, v));
  }
  return out;
}

/**
 * Efectul pentru un plugin. `run(uri, chs, sr, values, {tick})` → canalele procesate (Promise).
 * `opts.group` = grupul în care stă; `opts.loadPresets(uri)` → [{name, values}] (presetările pluginului, citite
 * când se deschide prima dată fereastra, prin `fx.prepare()`).
 */
export function lv2Effect(p, run, opts = {}) {
  const kind = lv2Kind(p);
  const fx = {
    id: LV2_PREFIX + p.uri,
    lv2: { uri: p.uri, author: p.author || '', kind, ains: p.ains, aouts: p.aouts, presets: p.presets || 0, latency: !!p.latency, bundle: p.bundle || '' },
    group: opts.group || ourGroup(kind.key),
    name: `${p.name}…`,
    desc: `${[p.author, kind.label, p.ains === 1 && p.aouts === 1 ? _t('mono (pe fiecare canal)') : 'stereo', 'LV2'].filter(Boolean).join(' · ')}. ${_t('Fereastra e făcută de Studio Master din parametrii pluginului; fereastra lui proprie (dacă are) nu se deschide aici.')}`,
    params: lv2Params(p),
    presets: null,
    prepare: async () => {
      if (fx.presetsLoaded || !opts.loadPresets || !p.presets) return;
      try {
        const list = await opts.loadPresets(p.uri);
        fx.presets = list.length ? list.map((q) => [q.name, lv2PresetParams(fx, q.values || {})]) : null;
        fx.presetsLoaded = true;
      } catch {
        /* fără presetări: fereastra merge oricum */
      }
    },
    process: async (chs, sr, params, tick) => {
      // presetările pluginului se aleg în fereastră: își pun valorile pe glisoare, deci aici vin doar valorile
      return run(p.uri, chs, sr, lv2Values(fx, params), { tick });
    },
  };
  return fx;
}
