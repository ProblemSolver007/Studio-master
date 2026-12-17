// Lista efectelor din meniul „Efecte” (ca în Cool Edit), cu parametrii lor.
// Fiecare efect primește canalele bucății selectate și întoarce canale noi.

import { graphicEq, passFilter, parametricEq, humFilter, EQ_BANDS, EQ_BANDS_20, EQ_BANDS_30, EQ_Q } from './filters.js';
import { pitchBend, fftFilter, multitap, envelope } from './drawn.js';
import { levels, levelsCached, suggestThreshold, findPauses, planCuts, removeCuts, mapThroughCuts, secText, plural, dbText } from '../silence.js';
import { compressor, noiseGate, limiter } from './dynamics.js';
import { chorus, flanger, distortion } from './modulation.js';
import { stereoWidth, channelMixer, centerChannel } from './stereo.js';
import { declick, declip, dehiss } from './restore.js';
import { echo, reverb } from './space.js';
import { pitchShift, tempo, speed } from './timepitch.js';
import { reduceNoise } from './denoise.js';
import { sciFilter, dynamicEq, removeDc } from './sci.js';
import { phaser, stereoRotate, autoPan, doppler, convolution, echoChamber } from './spatial.js';
import { dynamicsProcessing, DYN_IDENTITY, dynamicDelay, phaseShift, stretchGlide } from './advanced.js';
import { panExpand, simpleDelay, fullReverb, quickVerb, notchFilter, quickFilter, QF_BANDS, music, bassTreble, repeatPiece } from './classic.js';
import { loudnessNormalize, speechLeveler, multibandCompressor, deplosive, breathControl, mouthDeclick, dereverb, adaptiveNoise, vocalEnhancer, autoPhase } from './voice.js';
import { saturation, exciter, transientShaper, bassMono, tremolo, vibrato, ringMod, bitcrusher, wah, vocoder, harmonizer, pitchCorrect, paulstretch, mastering } from './colour.js';
import { _t, dec } from '../../i18n.js';

const pctDb = (pct) => (pct <= 0 ? '−∞ dB' : `${pct >= 100 ? '+' : ''}${(20 * Math.log10(pct / 100)).toFixed(1)} dB`.replace('-', '−'));
const signed = (v, unit = '') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}${unit}`;

function peakOf(chs) {
  let p = 0;
  for (const c of chs) for (let i = 0; i < c.length; i++) {
    const v = Math.abs(c[i]);
    if (v > p) p = v;
  }
  return p;
}

const scaled = (chs, k) => chs.map((c) => {
  const y = new Float32Array(c.length);
  for (let i = 0; i < c.length; i++) y[i] = c[i] * k;
  return y;
});

const GEQ_PRESETS = [
  [_t('Plat (fără schimbări)'), { gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], output: 0 }],
  [_t('Voce mai clară'), { gains: [-6, -4, -1, -2, 0, 1, 3, 3, 2, 0], output: 0 }],
  [_t('Voce mai caldă'), { gains: [0, 2, 3, 2, 0, 0, -1, -1, 0, 0], output: -2 }],
  [_t('Bas mai plin'), { gains: [3, 5, 3, 0, 0, 0, 0, 0, 0, 0], output: -3 }],
  [_t('Taie bubuitul'), { gains: [-15, -10, -4, 0, 0, 0, 0, 0, 0, 0], output: 0 }],
  [_t('Telefon'), { gains: [-15, -15, -12, -4, 2, 4, 4, -6, -15, -15], output: 0 }],
];
/** Câștigul unei frecvențe oarecare, din cele 10 benzi (interpolare pe scară logaritmică). */
function interpGains(g10, f) {
  if (f <= EQ_BANDS[0]) return g10[0];
  for (let i = 1; i < EQ_BANDS.length; i++) {
    if (f <= EQ_BANDS[i]) {
      const u = Math.log(f / EQ_BANDS[i - 1]) / Math.log(EQ_BANDS[i] / EQ_BANDS[i - 1]);
      return g10[i - 1] + (g10[i] - g10[i - 1]) * u;
    }
  }
  return g10[g10.length - 1];
}

const flat = (a, b, y = 0) => [{ x: a, y }, { x: b, y }];

export const EFFECTS = [
  // ---------------------------------------------------------------- amplitudine
  {
    id: 'amplify',
    group: _t('Amplitudine'),
    name: _t('Amplifică…'),
    desc: _t('Mărește sau micșorează volumul. 100% = neschimbat, 200% = dublu, 50% = la jumătate.'),
    params: [{ id: 'percent', label: _t('Volum'), type: 'slider', min: 0, max: 400, step: 1, def: 100, fmt: (v) => `${v}%  (${pctDb(v)})` }],
    process: async (chs, sr, p) => scaled(chs, p.percent / 100),
  },
  {
    id: 'normalize',
    group: _t('Amplitudine'),
    name: _t('Normalizează…'),
    key: 'N',
    desc: _t('Aduce cel mai puternic sunet la procentul ales din maximul posibil. 100% = chiar la limită; 95–98% e o alegere sigură. Peste 100% (până la 200%) vârfurile se taie la salvare și se aud distorsionate.'),
    params: [
      { id: 'percent', label: _t('Normalizează la'), type: 'slider', min: 10, max: 200, step: 1, def: 98, fmt: (v) => `${v}%  (${pctDb(v)})${v > 100 ? _t('  ⚠ peste limită') : ''}` },
      { id: 'equal', label: _t('Stânga și dreapta la fel (păstrează echilibrul stereo)'), type: 'check', def: true },
    ],
    process: async (chs, sr, p) => {
      const target = p.percent / 100;
      if (p.equal || chs.length === 1) {
        const pk = peakOf(chs);
        return pk > 0 ? scaled(chs, target / pk) : chs.map((c) => c.slice());
      }
      return chs.map((c) => {
        const pk = peakOf([c]);
        return pk > 0 ? scaled([c], target / pk)[0] : c.slice();
      });
    },
    report: (out) => (peakOf(out) > 1.0001 ? _t('atenție, vârful e peste 100%: la salvare se taie și se aude distorsionat') : _t('aplicat')),
  },
  {
    id: 'envelope',
    group: _t('Amplitudine'),
    name: _t('Volum desenat (Envelope)…'),
    desc: _t('Desenezi cu mouse-ul cum urcă și coboară volumul de la începutul până la sfârșitul bucății selectate: de exemplu, muzica scade sub o voce și apoi revine. 100% = neschimbat, 0% = liniște, 200% = dublu. Unda din spate arată cum va ieși.'),
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Volumul în timp'),
        type: 'curve',
        xMin: 0,
        xMax: 1,
        xGrid: [0.25, 0.5, 0.75],
        xLabel: (x) => `${Math.round(x * 100)}%`,
        timeAxis: true,
        background: 'wave',
        smoothParam: 'smooth',
        yMin: 0,
        yMax: 200,
        yStep: 1,
        flat: 100,
        yGrid: [0, 50, 100, 150, 200],
        yLabel: (y) => `${Math.round(y)}%`,
        hint: _t('Click pe linie = punct nou · trage = mută · dublu-click = șterge. Linia groasă e 100% (neschimbat). Unda din spate arată sunetul după schimbare.'),
        def: flat(0, 1, 100),
      },
      { id: 'smooth', label: _t('Curbe line (trecerile se rotunjesc)'), type: 'check', def: true },
    ],
    presets: [
      [_t('Fără schimbări'), { curve: flat(0, 1, 100) }],
      [_t('Coboară la mijloc (sub o voce)'), { curve: [{ x: 0, y: 100 }, { x: 0.12, y: 30 }, { x: 0.88, y: 30 }, { x: 1, y: 100 }] }],
      [_t('Intră și iese lin'), { curve: [{ x: 0, y: 0 }, { x: 0.1, y: 100 }, { x: 0.9, y: 100 }, { x: 1, y: 0 }] }],
      [_t('Crește treptat'), { curve: [{ x: 0, y: 40 }, { x: 1, y: 100 }] }],
      [_t('Scade treptat'), { curve: [{ x: 0, y: 100 }, { x: 1, y: 40 }] }],
      [_t('Mai tare la mijloc'), { curve: [{ x: 0, y: 100 }, { x: 0.2, y: 150 }, { x: 0.8, y: 150 }, { x: 1, y: 100 }] }],
    ],
    process: (chs, sr, p, tick) => envelope(chs, sr, p, tick),
    report: (out) => (peakOf(out) > 1.0001 ? _t('atenție, pe alocuri vârful trece de 100%: la salvare se taie și se aude distorsionat (zonele apar cu roșu)') : _t('aplicat')),
  },
  // ---------------------------------------------------------------- pauze și fraze
  {
    id: 'dcOffset',
    group: _t('Amplitudine'),
    name: _t('Elimină decalajul DC…'),
    desc: _t('Unele plăci de sunet adaugă un mic „decalaj”: unda nu mai stă centrată pe zero (se vede în Statistici). Asta strică tăieturile și fade-urile. Efectul o aduce la loc.'),
    params: [
      {
        id: 'mode',
        label: _t('Cum'),
        type: 'select',
        def: 'mean',
        options: [
          ['mean', _t('Scade media (decalaj fix, cel mai des)')],
          ['filter', _t('Trece-sus blând la 10 Hz (decalaj care se schimbă)')],
        ],
      },
    ],
    process: (chs, sr, p, tick) => removeDc(chs, sr, p, tick),
  },
  {
    id: 'deleteSilence',
    group: _t('Pauze și fraze'),
    name: _t('Șterge pauzele (Delete Silence)…'),
    desc: _t('Scurtează singur pauzele lungi: unde e liniște mai mult decât „Pauza minimă”, rămâne doar cât alegi la „Lasă pauzele la”. Bun la vorbire cu pauze mari. Markerele se mută odată cu sunetul, iar îmbinările se fac lin, fără clicuri.'),
    changesLength: true,
    params: [
      { id: 'auto', label: _t('Prag automat (îl află din zgomotul de fond)'), type: 'check', def: true },
      { id: 'threshold', label: _t('Prag de liniște (când nu e automat)'), type: 'slider', min: -80, max: -10, step: 1, def: -45, unit: ' dB', offWhen: (p) => p.auto },
      { id: 'minPause', label: _t('Pauza minimă (mai scurte nu se ating)'), type: 'slider', min: 0.2, max: 5, step: 0.05, def: 0.8, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
      { id: 'keep', label: _t('Lasă pauzele la'), type: 'slider', min: 0, max: 2, step: 0.05, def: 0.4, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
      { id: 'minSound', label: _t('Zgomote scurte ignorate (sub)'), type: 'slider', min: 0, max: 200, step: 5, def: 40, unit: ' ms' },
      { id: 'edges', label: _t('Scurtează și liniștea de la început și de la sfârșit'), type: 'check', def: true },
    ],
    presets: [
      [_t('Vorbire (pauzele peste 0,8 s rămân de 0,4 s)'), { minPause: 0.8, keep: 0.4 }],
      [_t('Strâns (pauzele peste 0,5 s rămân de 0,25 s)'), { minPause: 0.5, keep: 0.25 }],
      [_t('Blând (doar pauzele peste 2 s, rămân de 0,8 s)'), { minPause: 2, keep: 0.8 }],
    ],
    // rezumatul din fereastră, recalculat la fiecare schimbare (nivelurile se calculează o singură dată)
    summary: async (chs, sr, p) => {
      const lv = await levelsCached(chs, sr);
      const sug = suggestThreshold(lv);
      const th = p.auto ? sug.db : p.threshold;
      const cuts = planCuts(findPauses(lv, sr, { thresholdDb: th, minPause: p.minPause, minSound: p.minSound / 1000 }), lv.n, sr, p);
      const removed = cuts.reduce((s, c) => s + c.b - c.a, 0) / sr;
      const total = lv.n / sr;
      const warn = p.auto && !sug.clear ? _t(' · atenție: bucata nu are pauze limpezi (muzică?)') : '';
      if (!cuts.length) return _t("Nicio pauză de scurtat (prag {0}).{1}", dbText(th), warn);
      return _t("{0} de scurtat · cu {1} mai scurt ({2} → {3}) · prag {4}{5}", plural(cuts.length, _t('pauză'), _t('pauze')), secText(removed), secText(total), secText(total - removed), dbText(th), warn);
    },
    process: async (chs, sr, p, tick) => {
      const lv = await levels(chs, sr, (f) => tick(f * 0.6));
      const th = p.auto ? suggestThreshold(lv).db : p.threshold;
      const cuts = planCuts(findPauses(lv, sr, { thresholdDb: th, minPause: p.minPause, minSound: p.minSound / 1000 }), lv.n, sr, p);
      await tick(0.7);
      const out = removeCuts(chs, cuts, Math.round(0.005 * sr));
      // pentru markere: unde ajunge fiecare poziție din bucată (`cuts` ajunge și din firul de fundal, `mapPos` nu)
      out.mapPos = (q) => mapThroughCuts(q, cuts);
      out.cuts = cuts;
      out.info = { count: cuts.length, removed: (lv.n - out[0].length) / sr, threshold: th };
      return out;
    },
    report: (out) => (out.info && out.info.count ? _t("am scurtat {0}, cu {1} în total", plural(out.info.count, _t('pauză'), _t('pauze')), secText(out.info.removed)) : _t('nu era nicio pauză de scurtat')),
  },
  // ---------------------------------------------------------------- dinamică
  {
    id: 'compressor',
    group: _t('Dinamică'),
    name: _t('Compresor…'),
    desc: _t('Apropie sunetele încete de cele puternice: vocea sună mai „plină” și mai egală.'),
    params: [
      { id: 'threshold', label: _t('Prag'), type: 'slider', min: -60, max: 0, step: 1, def: -20, unit: ' dB' },
      { id: 'ratio', label: _t('Raport'), type: 'slider', min: 1, max: 20, step: 0.5, def: 4, fmt: (v) => `${v}:1` },
      { id: 'attack', label: _t('Atac'), type: 'slider', min: 0.1, max: 200, step: 0.1, def: 5, unit: ' ms', log: true },
      { id: 'release', label: _t('Revenire'), type: 'slider', min: 10, max: 2000, step: 1, def: 120, unit: ' ms', log: true },
      { id: 'knee', label: _t('Tranziție (knee)'), type: 'slider', min: 0, max: 12, step: 1, def: 6, unit: ' dB' },
      { id: 'makeup', label: _t('Câștig după'), type: 'slider', min: 0, max: 24, step: 0.5, def: 6, unit: ' dB' },
    ],
    presets: [
      [_t('Voce puternică'), { threshold: -20, ratio: 4, attack: 5, release: 120, knee: 6, makeup: 6 }],
      [_t('Ușor'), { threshold: -14, ratio: 2, attack: 20, release: 250, knee: 6, makeup: 2 }],
      [_t('Puternic'), { threshold: -28, ratio: 8, attack: 3, release: 80, knee: 4, makeup: 10 }],
      [_t('Limitator (fără vârfuri peste −1 dB)'), { threshold: -1, ratio: 20, attack: 0.1, release: 60, knee: 0, makeup: 0 }],
    ],
    process: (chs, sr, p, tick) => compressor(chs, sr, p, tick),
  },
  {
    id: 'gate',
    group: _t('Dinamică'),
    name: _t('Poartă de zgomot (noise gate)…'),
    desc: _t('Coboară automat sunetul în pauze (respirații, zgomot de cameră), dar lasă vocea neatinsă.'),
    params: [
      { id: 'threshold', label: _t('Prag (sub el = pauză)'), type: 'slider', min: -80, max: -10, step: 1, def: -45, unit: ' dB' },
      { id: 'reduction', label: _t('Cât coboară pauzele'), type: 'slider', min: 3, max: 80, step: 1, def: 24, unit: ' dB' },
      { id: 'attack', label: _t('Deschidere'), type: 'slider', min: 0.1, max: 50, step: 0.1, def: 2, unit: ' ms', log: true },
      { id: 'hold', label: _t('Ține deschis'), type: 'slider', min: 0, max: 1000, step: 10, def: 150, unit: ' ms' },
      { id: 'release', label: _t('Închidere'), type: 'slider', min: 10, max: 2000, step: 1, def: 200, unit: ' ms', log: true },
    ],
    process: (chs, sr, p, tick) => noiseGate(chs, sr, p, tick),
  },
  {
    id: 'limiter',
    group: _t('Dinamică'),
    name: _t('Limitator (hard limiter)…'),
    desc: _t('Nimic nu mai trece de plafon, fără distorsiune: vârfurile sunt coborâte lin, cu câteva milisecunde înainte. Cu „Câștig înainte” sunetul devine mai tare fără să treacă de plafon.'),
    params: [
      { id: 'ceiling', label: _t('Plafon (nimic peste)'), type: 'slider', min: -12, max: 0, step: 0.1, def: -1, unit: ' dB' },
      { id: 'gain', label: _t('Câștig înainte'), type: 'slider', min: 0, max: 24, step: 0.5, def: 0, unit: ' dB' },
      { id: 'release', label: _t('Revenire'), type: 'slider', min: 10, max: 1000, step: 1, def: 100, unit: ' ms', log: true },
      { id: 'lookahead', label: _t('Privire înainte'), type: 'slider', min: 1, max: 20, step: 0.5, def: 5, unit: ' ms' },
    ],
    presets: [
      [_t('Siguranță (−1 dB)'), { ceiling: -1, gain: 0, release: 100, lookahead: 5 }],
      [_t('Mai tare (+6 dB)'), { ceiling: -1, gain: 6, release: 80, lookahead: 5 }],
      [_t('Foarte tare (+10 dB)'), { ceiling: -0.5, gain: 10, release: 60, lookahead: 3 }],
    ],
    process: (chs, sr, p, tick) => limiter(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- filtre
  {
    id: 'eq',
    group: _t('Filtre și egalizare'),
    name: _t('Egalizator grafic…'),
    desc: _t('Ridică sau coboară basul, mediile și înaltele (10 benzi).'),
    wide: true,
    params: [
      { id: 'gains', label: _t('Benzi'), type: 'eq', bands: EQ_BANDS, min: -15, max: 15, def: EQ_BANDS.map(() => 0) },
      { id: 'output', label: _t('Câștig general'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
    ],
    presets: GEQ_PRESETS,
    process: (chs, sr, p, tick) => graphicEq(chs, sr, p, tick),
  },
  ...[20, 30].map((nb) => {
    const bands = nb === 20 ? EQ_BANDS_20 : EQ_BANDS_30;
    return {
      id: `graphicEq${nb}`,
      group: _t('Filtre și egalizare'),
      name: _t("Egalizator grafic cu {0} de benzi…", nb),
      desc: _t("Ca egalizatorul cu 10 benzi, dar mai fin: {0}. Bun ca să scoți sau să ridici exact o zonă.", nb === 20 ? _t('câte o jumătate de octavă') : _t('câte o treime de octavă (frecvențele standard din studiouri)')),
      wide: true,
      params: [
        { id: 'gains', label: _t('Benzi'), type: 'eq', bands, min: -15, max: 15, def: bands.map(() => 0) },
        { id: 'output', label: _t('Câștig general'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      ],
      presets: GEQ_PRESETS.map(([name, p]) => [name, { gains: bands.map((f) => Math.round(interpGains(p.gains, f) * 2) / 2), output: p.output }]),
      process: (chs, sr, p, tick) => graphicEq(chs, sr, p, tick, bands, EQ_Q[nb]),
    };
  }),
  {
    id: 'filter',
    group: _t('Filtre și egalizare'),
    name: _t('Filtru trece-sus / trece-jos…'),
    desc: _t('Taie tot ce e sub (trece-sus) sau peste (trece-jos) frecvența aleasă.'),
    params: [
      {
        id: 'kind',
        label: 'Tip',
        type: 'select',
        def: 'highpass',
        options: [
          ['highpass', _t('Trece-sus: taie basul (bubuit, vibrații, vânt)')],
          ['lowpass', _t('Trece-jos: taie înaltele (fâșâit, șuierat)')],
        ],
      },
      { id: 'freq', label: _t('Frecvența'), type: 'slider', min: 20, max: 20000, step: 1, def: 80, unit: ' Hz', log: true },
      { id: 'slope', label: _t('Pantă'), type: 'select', def: 24, options: [[12, _t('12 dB/octavă (blând)')], [24, _t('24 dB/octavă (abrupt)')]] },
    ],
    presets: [
      [_t('Taie bubuitul (voce)'), { kind: 'highpass', freq: 80, slope: 24 }],
      [_t('Taie fâșâitul'), { kind: 'lowpass', freq: 9000, slope: 12 }],
    ],
    process: (chs, sr, p, tick) => passFilter(chs, sr, { ...p, slope: Number(p.slope) }, tick),
  },
  {
    id: 'fftFilter',
    group: _t('Filtre și egalizare'),
    name: _t('Filtru FFT (desenezi curba)…'),
    desc: _t('Desenezi cât rămâne din fiecare frecvență: linia sus = mai tare, jos = mai încet. Bun pentru tăieturi foarte precise (o frecvență anume, un sunet de telefon, doar vocea).'),
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Curba'),
        type: 'curve',
        xMin: 20,
        xMax: 20000,
        xLog: true,
        xGrid: [50, 100, 200, 500, 1000, 2000, 5000, 10000],
        xLabel: (x) => (x >= 1000 ? `${(x / 1000).toFixed(x >= 10000 ? 1 : 2).replace('.', dec())} kHz` : `${Math.round(x)} Hz`),
        yMin: -40,
        yMax: 20,
        yStep: 0.5,
        yGrid: [-40, -30, -20, -10, 0, 10, 20],
        yLabel: (y) => `${y > 0 ? '+' : ''}${y.toFixed(1).replace('.', dec()).replace('-', '−')} dB`,
        hint: _t('Click pe linie = punct nou · trage = mută · dublu-click = șterge. 0 dB = neschimbat; −40 dB = aproape dispare.'),
        def: flat(20, 20000),
      },
      {
        id: 'size',
        label: _t('Precizie'),
        type: 'select',
        def: 4096,
        options: [
          [2048, _t('Normală (reacționează repede, pentru vorbire)')],
          [4096, _t('Bună (implicit)')],
          [8192, _t('Foarte fină (tăieturi înguste; sunetul se poate „întinde” puțin)')],
        ],
      },
    ],
    presets: [
      [_t('Plat (fără schimbări)'), { curve: flat(20, 20000) }],
      [_t('Telefon (300–3400 Hz)'), { curve: [{ x: 20, y: -40 }, { x: 250, y: -40 }, { x: 350, y: 0 }, { x: 3200, y: 0 }, { x: 3800, y: -40 }, { x: 20000, y: -40 }] }],
      [_t('Sunet vechi, îngust (AM)'), { curve: [{ x: 20, y: -40 }, { x: 150, y: -40 }, { x: 250, y: 0 }, { x: 1500, y: 3 }, { x: 4500, y: 0 }, { x: 5500, y: -40 }, { x: 20000, y: -40 }] }],
      [_t('Fără bas sub 100 Hz'), { curve: [{ x: 20, y: -40 }, { x: 70, y: -40 }, { x: 110, y: 0 }, { x: 20000, y: 0 }] }],
      [_t('Doar vocea (100 Hz – 8 kHz)'), { curve: [{ x: 20, y: -40 }, { x: 80, y: -40 }, { x: 110, y: 0 }, { x: 8000, y: 0 }, { x: 10000, y: -40 }, { x: 20000, y: -40 }] }],
      [_t('Scoate un ton (1 kHz)'), { curve: [{ x: 20, y: 0 }, { x: 940, y: 0 }, { x: 1000, y: -40 }, { x: 1060, y: 0 }, { x: 20000, y: 0 }] }],
      [_t('Mai multă prezență (2–5 kHz)'), { curve: [{ x: 20, y: 0 }, { x: 1500, y: 0 }, { x: 3000, y: 4 }, { x: 6000, y: 0 }, { x: 20000, y: 0 }] }],
    ],
    process: (chs, sr, p, tick) => fftFilter(chs, sr, { ...p, size: Number(p.size) }, tick),
  },
  {
    id: 'parametric',
    group: _t('Filtre și egalizare'),
    name: _t('Egalizator parametric…'),
    desc: _t('Egalizare precisă: alegi exact frecvența, cât ridici sau cobori (dB) și cât de îngustă e banda (Q mare = îngustă). Benzile lăsate la 0 dB nu schimbă nimic.'),
    wide: true,
    params: [
      { type: 'heading', label: _t('Bas (raft jos)') },
      { id: 'lowFreq', label: _t('Frecvența'), type: 'slider', min: 30, max: 500, step: 1, def: 100, unit: ' Hz', log: true },
      { id: 'lowGain', label: _t('Câștig'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { type: 'heading', label: _t('Banda 1') },
      { id: 'f1', label: _t('Frecvența'), type: 'slider', min: 40, max: 2000, step: 1, def: 250, unit: ' Hz', log: true },
      { id: 'g1', label: _t('Câștig'), type: 'slider', min: -18, max: 18, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'q1', label: _t('Lățime (Q)'), type: 'slider', min: 0.3, max: 12, step: 0.1, def: 1, log: true },
      { type: 'heading', label: _t('Banda 2') },
      { id: 'f2', label: _t('Frecvența'), type: 'slider', min: 200, max: 8000, step: 1, def: 1000, unit: ' Hz', log: true },
      { id: 'g2', label: _t('Câștig'), type: 'slider', min: -18, max: 18, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'q2', label: _t('Lățime (Q)'), type: 'slider', min: 0.3, max: 12, step: 0.1, def: 1, log: true },
      { type: 'heading', label: _t('Banda 3') },
      { id: 'f3', label: _t('Frecvența'), type: 'slider', min: 1000, max: 16000, step: 1, def: 4000, unit: ' Hz', log: true },
      { id: 'g3', label: _t('Câștig'), type: 'slider', min: -18, max: 18, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'q3', label: _t('Lățime (Q)'), type: 'slider', min: 0.3, max: 12, step: 0.1, def: 1, log: true },
      { type: 'heading', label: _t('Înalte (raft sus)') },
      { id: 'highFreq', label: _t('Frecvența'), type: 'slider', min: 2000, max: 18000, step: 10, def: 8000, unit: ' Hz', log: true },
      { id: 'highGain', label: _t('Câștig'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { type: 'heading', label: _t('La final') },
      { id: 'output', label: _t('Câștig general'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Plat (fără schimbări)'), { lowGain: 0, g1: 0, g2: 0, g3: 0, highGain: 0, output: 0 }],
      [_t('Voce: mai puțin „înfundată”'), { lowFreq: 100, lowGain: 0, f1: 300, g1: -4, q1: 1.2, f2: 1000, g2: 0, q2: 1, f3: 4000, g3: 2, q3: 1, highFreq: 10000, highGain: 1, output: 0 }],
      [_t('Voce: mai prezentă'), { lowFreq: 120, lowGain: -2, f1: 250, g1: 0, q1: 1, f2: 1000, g2: 0, q2: 1, f3: 3500, g3: 3, q3: 0.8, highFreq: 10000, highGain: 2, output: -1 }],
      [_t('Voce: mai puțin nazală'), { lowFreq: 100, lowGain: 0, f1: 250, g1: 0, q1: 1, f2: 1000, g2: -4, q2: 2, f3: 4000, g3: 0, q3: 1, highFreq: 8000, highGain: 0, output: 0 }],
      [_t('Taie un ton (−18 dB la 1 kHz, îngust)'), { lowGain: 0, f1: 250, g1: 0, f2: 1000, g2: -18, q2: 12, g3: 0, highGain: 0, output: 0 }],
    ],
    process: (chs, sr, p, tick) => parametricEq(chs, sr, p, tick),
  },
  {
    id: 'hum',
    group: _t('Filtre și egalizare'),
    name: _t('Elimină bâzâitul de rețea (50/60 Hz)…'),
    desc: _t('Scoate bâzâitul de la priză sau de la un cablu prost (50 Hz în Europa, 60 Hz în America) și armonicele lui, cu filtre foarte înguste: vocea rămâne neatinsă.'),
    params: [
      { id: 'freq', label: _t('Frecvența de bază'), type: 'slider', min: 20, max: 20000, step: 0.5, def: 50, unit: ' Hz', log: true },
      { id: 'harmonics', label: _t('Câte armonici (50, 100, 150…)'), type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'q', label: _t('Cât de îngust (Q)'), type: 'slider', min: 5, max: 200, step: 1, def: 30, log: true },
    ],
    presets: [
      [_t('Bâzâit 50 Hz (România, Europa)'), { freq: 50, harmonics: 5, q: 30 }],
      [_t('Bâzâit 60 Hz (America)'), { freq: 60, harmonics: 5, q: 30 }],
      [_t('Un singur ton (1000 Hz)'), { freq: 1000, harmonics: 1, q: 20 }],
    ],
    process: (chs, sr, p, tick) => humFilter(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- timp și pitch
  {
    id: 'sciFilter',
    group: _t('Filtre și egalizare'),
    name: _t('Filtre științifice (Butterworth, Cebîșev, Bessel)…'),
    desc: _t('Filtre clasice, cu panta aleasă exact: Butterworth (plat în banda de trecere), Cebîșev (pantă mai abruptă, cu o mică ondulație), Bessel (fără „sunet” la marginea tăieturii, bun pe impulsuri).'),
    params: [
      {
        id: 'family',
        label: _t('Tipul'),
        type: 'select',
        def: 'butterworth',
        options: [
          ['butterworth', _t('Butterworth (plat)')],
          ['chebyshev', _t('Cebîșev (cel mai abrupt)')],
          ['bessel', _t('Bessel (cel mai „curat” în timp)')],
        ],
      },
      {
        id: 'kind',
        label: _t('Ce face'),
        type: 'select',
        def: 'lowpass',
        options: [
          ['lowpass', _t('Trece-jos: păstrează ce e sub frecvența 1')],
          ['highpass', _t('Trece-sus: păstrează ce e peste frecvența 1')],
          ['bandpass', _t('Trece-bandă: păstrează ce e între frecvența 1 și 2')],
          ['bandstop', _t('Oprește-bandă: taie ce e între frecvența 1 și 2')],
        ],
      },
      { id: 'order', label: _t('Ordinul (panta: 6 dB/octavă pentru fiecare)'), type: 'slider', min: 1, max: 12, step: 1, def: 4 },
      { id: 'f1', label: _t('Frecvența 1'), type: 'slider', min: 20, max: 20000, step: 1, def: 1000, unit: ' Hz', log: true },
      { id: 'f2', label: _t('Frecvența 2 (la bandă)'), type: 'slider', min: 20, max: 20000, step: 1, def: 4000, unit: ' Hz', log: true },
      { id: 'ripple', label: _t('Ondulația (doar Cebîșev)'), type: 'slider', min: 0.1, max: 3, step: 0.1, def: 1, unit: ' dB' },
    ],
    presets: [
      [_t('Telefon (300–3400 Hz)'), { family: 'butterworth', kind: 'bandpass', order: 6, f1: 300, f2: 3400 }],
      [_t('Radio AM vechi'), { family: 'chebyshev', kind: 'bandpass', order: 4, f1: 200, f2: 4500, ripple: 1 }],
      [_t('Taie sub 80 Hz, abrupt'), { family: 'butterworth', kind: 'highpass', order: 8, f1: 80 }],
      [_t('Taie peste 15 kHz'), { family: 'bessel', kind: 'lowpass', order: 6, f1: 15000 }],
    ],
    process: (chs, sr, p, tick) => sciFilter(chs, sr, p, tick),
  },
  {
    id: 'dynEq',
    group: _t('Filtre și egalizare'),
    name: _t('Egalizator dinamic (de-esser)…'),
    desc: _t('O bandă care se coboară singură doar când e prea tare (de exemplu „s”-urile ascuțite, respirațiile sau un bas care bubuie din când în când), sau se ridică doar când e prea încet. Restul sunetului rămâne neatins.'),
    params: [
      { id: 'freq', label: _t('Frecvența benzii'), type: 'slider', min: 40, max: 16000, step: 1, def: 6500, unit: ' Hz', log: true },
      { id: 'q', label: _t('Lățimea (Q: mai mare = mai îngust)'), type: 'slider', min: 0.3, max: 10, step: 0.1, def: 2 },
      {
        id: 'mode',
        label: _t('Ce face'),
        type: 'select',
        def: 'cut',
        options: [
          ['cut', _t('Coboară banda când trece de prag')],
          ['boost', _t('Ridică banda când e sub prag')],
        ],
      },
      { id: 'threshold', label: _t('Pragul'), type: 'slider', min: -70, max: 0, step: 1, def: -30, unit: ' dB' },
      { id: 'ratio', label: _t('Cât de tare reacționează (raport)'), type: 'slider', min: 1, max: 20, step: 0.5, def: 4, unit: ':1' },
      { id: 'range', label: _t('Cel mult'), type: 'slider', min: 1, max: 24, step: 1, def: 10, unit: ' dB' },
      { id: 'attack', label: _t('Atac'), type: 'slider', min: 0.1, max: 50, step: 0.1, def: 2, unit: ' ms', log: true },
      { id: 'release', label: _t('Revenire'), type: 'slider', min: 5, max: 1000, step: 1, def: 80, unit: ' ms', log: true },
    ],
    presets: [
      [_t('De-esser (voce)'), { freq: 6500, q: 2, mode: 'cut', threshold: -32, ratio: 5, range: 10, attack: 1, release: 60 }],
      [_t('Calmează basul care bubuie'), { freq: 90, q: 1.2, mode: 'cut', threshold: -24, ratio: 3, range: 8, attack: 10, release: 200 }],
      [_t('Prezență la voce când e încet'), { freq: 3000, q: 1, mode: 'boost', threshold: -40, ratio: 2, range: 6, attack: 5, release: 150 }],
    ],
    process: (chs, sr, p, tick) => dynamicEq(chs, sr, p, tick),
  },
  {
    id: 'pitch',
    group: _t('Timp și pitch'),
    name: _t('Pitch (tonul)…'),
    desc: _t('Vocea sau muzica sună mai gros ori mai subțire; durata rămâne aceeași. 12 semitonuri = o octavă.'),
    params: [
      { id: 'semitones', label: _t('Semitonuri'), type: 'slider', min: -12, max: 12, step: 1, def: 0, fmt: (v) => signed(v) },
      { id: 'cents', label: _t('Reglaj fin (cenți)'), type: 'slider', min: -100, max: 100, step: 1, def: 0, fmt: (v) => signed(v) },
    ],
    presets: [
      [_t('Puțin mai gros (−1)'), { semitones: -1, cents: 0 }],
      [_t('Puțin mai subțire (+1)'), { semitones: 1, cents: 0 }],
      [_t('Voce de robot gros (−5)'), { semitones: -5, cents: 0 }],
      [_t('Voce de desen animat (+7)'), { semitones: 7, cents: 0 }],
    ],
    process: (chs, sr, p, tick) => pitchShift(chs, sr, p, tick),
  },
  {
    id: 'tempo',
    group: _t('Timp și pitch'),
    name: _t('Tempo (viteză fără schimbarea tonului)…'),
    desc: _t('Grăbește sau încetinește fără să se schimbe tonul vocii. 110% = cu 10% mai repede.'),
    changesLength: true,
    params: [{ id: 'tempo', label: 'Tempo', type: 'slider', min: 50, max: 200, step: 1, def: 100, unit: '%' }],
    process: (chs, sr, p, tick) => tempo(chs, sr, p, tick),
  },
  {
    id: 'speed',
    group: _t('Timp și pitch'),
    name: _t('Viteză (ca la casetofon)…'),
    desc: _t('Se schimbă și viteza, și tonul, ca la o bandă derulată mai repede sau mai încet.'),
    changesLength: true,
    params: [{ id: 'speed', label: _t('Viteză'), type: 'slider', min: 50, max: 200, step: 1, def: 100, unit: '%' }],
    process: (chs, sr, p, tick) => speed(chs, sr, p, tick),
  },
  {
    id: 'pitchBend',
    group: _t('Timp și pitch'),
    name: _t('Pitch Bender (tonul se schimbă în timp)…'),
    desc: _t('Desenezi cum urcă sau coboară tonul de la începutul până la sfârșitul bucății, ca la o bandă încetinită sau grăbită: unde linia e sus, sunetul e mai subțire și mai rapid; unde e jos, mai gros și mai lent.'),
    changesLength: true,
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Tonul în timp'),
        type: 'curve',
        xMin: 0,
        xMax: 1,
        xGrid: [0.25, 0.5, 0.75],
        xLabel: (x) => `${Math.round(x * 100)}%`,
        yMin: -12,
        yMax: 12,
        yStep: 0.1,
        yGrid: [-12, -6, 0, 6, 12],
        yLabel: (y) => _t("{0}{1} st", y > 0 ? '+' : '', y.toFixed(1).replace('.', dec()).replace('-', '−')),
        hint: _t('Click pe linie = punct nou · trage = mută · dublu-click = șterge. „st” = semitonuri; 12 = o octavă. Orizontal: de la începutul (0%) la sfârșitul (100%) bucății.'),
        def: flat(0, 1),
      },
    ],
    presets: [
      [_t('Fără schimbări'), { curve: flat(0, 1) }],
      [_t('Banda se oprește (coboară la final)'), { curve: [{ x: 0, y: 0 }, { x: 0.6, y: 0 }, { x: 1, y: -12 }] }],
      [_t('Banda pornește (urcă la început)'), { curve: [{ x: 0, y: -12 }, { x: 0.35, y: 0 }, { x: 1, y: 0 }] }],
      [_t('Urcă ușor'), { curve: [{ x: 0, y: 0 }, { x: 1, y: 3 }] }],
      [_t('Coboară ușor'), { curve: [{ x: 0, y: 0 }, { x: 1, y: -3 }] }],
      [_t('Val (sus–jos)'), { curve: [{ x: 0, y: 0 }, { x: 0.25, y: 2 }, { x: 0.5, y: 0 }, { x: 0.75, y: -2 }, { x: 1, y: 0 }] }],
    ],
    process: (chs, sr, p, tick) => pitchBend(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- ecou și reverb
  {
    id: 'doppler',
    group: _t('Timp și pitch'),
    name: _t('Efect Doppler (trece pe lângă tine)…'),
    desc: _t('Ca o mașină sau un avion care trece pe lângă tine: tonul urcă la apropiere și coboară la depărtare. Cel mai aproape e la mijlocul bucății selectate.'),
    params: [
      { id: 'speed', label: _t('Viteza'), type: 'slider', min: 5, max: 400, step: 1, def: 80, unit: ' km/h', log: true },
      { id: 'distance', label: _t('Cât de aproape trece'), type: 'slider', min: 1, max: 100, step: 0.5, def: 10, unit: ' m', log: true },
      {
        id: 'direction',
        label: _t('Direcția (pe stereo)'),
        type: 'select',
        def: 'lr',
        options: [
          ['lr', _t('Din stânga spre dreapta')],
          ['rl', _t('Din dreapta spre stânga')],
        ],
      },
      { id: 'loudness', label: _t('Mai încet când e departe'), type: 'check', def: true },
    ],
    presets: [
      [_t('Mașină pe stradă'), { speed: 60, distance: 6 }],
      [_t('Tren'), { speed: 120, distance: 15 }],
      [_t('Avion jos'), { speed: 300, distance: 60 }],
    ],
    process: (chs, sr, p, tick) => doppler(chs, sr, p, tick),
  },
  {
    id: 'echo',
    group: _t('Ecou și reverb'),
    name: _t('Ecou…'),
    desc: _t('Repetă sunetul după o pauză, din ce în ce mai încet.'),
    params: [
      { id: 'delay', label: _t('Întârziere'), type: 'slider', min: 20, max: 2000, step: 1, def: 300, unit: ' ms', log: true },
      { id: 'feedback', label: _t('Repetări (feedback)'), type: 'slider', min: 0, max: 90, step: 1, def: 40, unit: '%' },
      { id: 'mix', label: _t('Cât se aude ecoul'), type: 'slider', min: 0, max: 100, step: 1, def: 35, unit: '%' },
    ],
    presets: [
      [_t('Ecou scurt'), { delay: 120, feedback: 20, mix: 25 }],
      [_t('Munte'), { delay: 450, feedback: 45, mix: 40 }],
      [_t('Stadion'), { delay: 700, feedback: 30, mix: 35 }],
    ],
    process: (chs, sr, p, tick) => echo(chs, sr, p, tick),
  },
  {
    id: 'multitap',
    group: _t('Ecou și reverb'),
    name: _t('Ecou multiplu (multitap)…'),
    desc: _t('Până la 4 repetări, fiecare cu întârzierea, volumul și locul ei (stânga–dreapta, la fișierele stereo). Repetarea reia tot modelul după ultima întârziere.'),
    wide: true,
    params: [
      { id: 'dry', label: _t('Sunetul original'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'feedback', label: _t('Repetarea modelului'), type: 'slider', min: 0, max: 90, step: 1, def: 0, unit: '%' },
      { id: 'h1', label: _t('Repetarea 1'), type: 'heading' },
      { id: 'delay1', label: _t('Întârziere'), type: 'slider', min: 0, max: 2000, step: 5, def: 150, unit: ' ms' },
      { id: 'level1', label: _t('Volum'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'pan1', label: _t('Stânga – dreapta'), type: 'slider', min: -100, max: 100, step: 5, def: 0, fmt: (v) => (v === 0 ? 'centru' : v < 0 ? `S ${-v}` : `D ${v}`) },
      { id: 'h2', label: _t('Repetarea 2'), type: 'heading' },
      { id: 'delay2', label: _t('Întârziere'), type: 'slider', min: 0, max: 2000, step: 5, def: 300, unit: ' ms' },
      { id: 'level2', label: _t('Volum'), type: 'slider', min: 0, max: 100, step: 1, def: 35, unit: '%' },
      { id: 'pan2', label: _t('Stânga – dreapta'), type: 'slider', min: -100, max: 100, step: 5, def: 0, fmt: (v) => (v === 0 ? 'centru' : v < 0 ? `S ${-v}` : `D ${v}`) },
      { id: 'h3', label: _t('Repetarea 3'), type: 'heading' },
      { id: 'delay3', label: _t('Întârziere'), type: 'slider', min: 0, max: 2000, step: 5, def: 0, unit: ' ms' },
      { id: 'level3', label: _t('Volum'), type: 'slider', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { id: 'pan3', label: _t('Stânga – dreapta'), type: 'slider', min: -100, max: 100, step: 5, def: 0, fmt: (v) => (v === 0 ? 'centru' : v < 0 ? `S ${-v}` : `D ${v}`) },
      { id: 'h4', label: _t('Repetarea 4'), type: 'heading' },
      { id: 'delay4', label: _t('Întârziere'), type: 'slider', min: 0, max: 2000, step: 5, def: 0, unit: ' ms' },
      { id: 'level4', label: _t('Volum'), type: 'slider', min: 0, max: 100, step: 1, def: 0, unit: '%' },
      { id: 'pan4', label: _t('Stânga – dreapta'), type: 'slider', min: -100, max: 100, step: 5, def: 0, fmt: (v) => (v === 0 ? 'centru' : v < 0 ? `S ${-v}` : `D ${v}`) },
    ],
    presets: [
      [_t('Slapback (ecou scurt de studio)'), { dry: 100, feedback: 0, delay1: 90, level1: 45, pan1: 0, delay2: 0, level2: 0, pan2: 0, delay3: 0, level3: 0, pan3: 0, delay4: 0, level4: 0, pan4: 0 }],
      [_t('Ping-pong stânga–dreapta'), { dry: 100, feedback: 35, delay1: 250, level1: 50, pan1: -100, delay2: 500, level2: 40, pan2: 100, delay3: 0, level3: 0, pan3: 0, delay4: 0, level4: 0, pan4: 0 }],
      [_t('Munte (repetări care se sting)'), { dry: 100, feedback: 25, delay1: 300, level1: 50, pan1: -30, delay2: 600, level2: 35, pan2: 30, delay3: 900, level3: 22, pan3: -15, delay4: 1200, level4: 12, pan4: 15 }],
      [_t('Stadion'), { dry: 100, feedback: 20, delay1: 180, level1: 30, pan1: -50, delay2: 420, level2: 25, pan2: 50, delay3: 700, level3: 18, pan3: 0, delay4: 0, level4: 0, pan4: 0 }],
    ],
    process: (chs, sr, p, tick) => multitap(chs, sr, p, tick),
  },
  {
    id: 'reverb',
    group: _t('Ecou și reverb'),
    name: _t('Reverb (cameră, sală)…'),
    desc: _t('Adaugă senzația unei încăperi: de la o cameră mică la o sală mare.'),
    params: [
      { id: 'room', label: _t('Mărimea încăperii'), type: 'slider', min: 0, max: 100, step: 1, def: 55, unit: '%' },
      { id: 'damping', label: _t('Pereți moi (atenuare)'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'mix', label: _t('Cât se aude reverbul'), type: 'slider', min: 0, max: 100, step: 1, def: 20, unit: '%' },
      { id: 'width', label: _t('Lățime stereo'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Cameră mică'), { room: 30, damping: 60, mix: 15, width: 80 }],
      ['Studio', { room: 45, damping: 70, mix: 10, width: 100 }],
      [_t('Sală mare'), { room: 80, damping: 40, mix: 25, width: 100 }],
      [_t('Biserică'), { room: 95, damping: 25, mix: 35, width: 100 }],
    ],
    process: (chs, sr, p, tick) => reverb(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- modulație și distorsiune
  {
    id: 'echoChamber',
    group: _t('Ecou și reverb'),
    name: _t('Cameră de ecou (camera desenată în metri)…'),
    desc: _t('Pune sunetul într-o cameră: alegi mărimea ei în metri, cât de mult reflectă pereții și unde stau sursa și microfonul. Bun pentru o voce „în altă cameră” sau ca să potrivești o înregistrare cu alta.'),
    params: [
      { id: 'width', label: _t('Lățimea camerei'), type: 'slider', min: 1, max: 50, step: 0.5, def: 6, unit: ' m' },
      { id: 'length', label: _t('Lungimea camerei'), type: 'slider', min: 1, max: 50, step: 0.5, def: 8, unit: ' m' },
      { id: 'height', label: _t('Înălțimea'), type: 'slider', min: 2, max: 20, step: 0.5, def: 3, unit: ' m' },
      { id: 'reflect', label: _t('Cât reflectă pereții'), type: 'slider', min: 0, max: 95, step: 1, def: 65, unit: '%' },
      { id: 'srcX', label: _t('Sursa: stânga–dreapta'), type: 'slider', min: 5, max: 95, step: 1, def: 30, unit: '%' },
      { id: 'srcY', label: _t('Sursa: față–spate'), type: 'slider', min: 5, max: 95, step: 1, def: 35, unit: '%' },
      { id: 'micX', label: _t('Microfonul: stânga–dreapta'), type: 'slider', min: 5, max: 95, step: 1, def: 60, unit: '%' },
      { id: 'micY', label: _t('Microfonul: față–spate'), type: 'slider', min: 5, max: 95, step: 1, def: 65, unit: '%' },
      { id: 'order', label: _t('Câte reflexii urmărește'), type: 'slider', min: 1, max: 16, step: 1, def: 8 },
      { id: 'mix', label: _t('Cât se aude camera'), type: 'slider', min: 0, max: 100, step: 1, def: 40, unit: '%' },
    ],
    presets: [
      [_t('Baie'), { width: 2.5, length: 3, height: 2.5, reflect: 85, mix: 45 }],
      [_t('Cameră de zi'), { width: 4, length: 5, height: 2.7, reflect: 55, mix: 30 }],
      [_t('Sală de clasă'), { width: 7, length: 9, height: 3.2, reflect: 70, mix: 40 }],
      [_t('Hală'), { width: 25, length: 40, height: 10, reflect: 80, order: 10, mix: 50 }],
    ],
    process: (chs, sr, p, tick) => echoChamber(chs, sr, p, tick),
  },
  {
    id: 'convolution',
    group: _t('Ecou și reverb'),
    name: _t('Convoluție (sunetul unui loc real)…'),
    desc: _t('Sunetul capătă „locul” dintr-o înregistrare de impuls: o pocnitură sau un clap înregistrat într-o sală, o biserică, o scară, sau un difuzor de telefon. Deschide înregistrarea impulsului, selecteaz-o și copiaz-o (Ctrl+C), apoi aplică efectul aici.'),
    needsImpulse: true,
    params: [
      { id: 'note', label: _t('Impulsul se ia din clipboard-ul ales acum (Ctrl+C pe el, în orice fișier deschis).'), type: 'note' },
      { id: 'mix', label: _t('Cât se aude locul'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { id: 'gain', label: _t('Volumul locului'), type: 'slider', min: -24, max: 12, step: 0.5, def: 0, unit: ' dB' },
    ],
    process: (chs, sr, p, tick) => convolution(chs, sr, p, tick),
  },
  {
    id: 'chorus',
    group: _t('Modulație și distorsiune'),
    name: _t('Chorus (mai multe voci)…'),
    desc: _t('Adaugă câteva copii ușor întârziate și „legănate” ale sunetului, ca un cor: vocea sau instrumentul sună mai plin.'),
    params: [
      { id: 'voices', label: _t('Voci'), type: 'slider', min: 1, max: 6, step: 1, def: 3 },
      { id: 'delay', label: _t('Întârziere'), type: 'slider', min: 5, max: 50, step: 0.5, def: 20, unit: ' ms' },
      { id: 'depth', label: _t('Adâncime'), type: 'slider', min: 0, max: 10, step: 0.1, def: 3, unit: ' ms' },
      { id: 'rate', label: _t('Viteza legănării'), type: 'slider', min: 0.05, max: 5, step: 0.05, def: 0.8, unit: ' Hz', log: true },
      { id: 'mix', label: _t('Cât se aude efectul'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ],
    presets: [
      [_t('Ușor'), { voices: 2, delay: 18, depth: 2, rate: 0.6, mix: 35 }],
      [_t('Cor'), { voices: 5, delay: 25, depth: 4, rate: 0.9, mix: 55 }],
    ],
    process: (chs, sr, p, tick) => chorus(chs, sr, p, tick),
  },
  {
    id: 'flanger',
    group: _t('Modulație și distorsiune'),
    name: 'Flanger…',
    desc: _t('O copie foarte puțin întârziată, cu întârzierea care urcă și coboară: sunetul „de avion” sau „de tub”.'),
    params: [
      { id: 'delay', label: _t('Întârziere'), type: 'slider', min: 0.1, max: 10, step: 0.1, def: 1, unit: ' ms' },
      { id: 'depth', label: _t('Adâncime'), type: 'slider', min: 0, max: 10, step: 0.1, def: 2, unit: ' ms' },
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.02, max: 5, step: 0.01, def: 0.25, unit: ' Hz', log: true },
      { id: 'feedback', label: _t('Reacție (feedback)'), type: 'slider', min: -90, max: 90, step: 1, def: 50, unit: '%' },
      { id: 'mix', label: _t('Cât se aude efectul'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ],
    presets: [
      [_t('Avion'), { delay: 1, depth: 3, rate: 0.15, feedback: 60, mix: 50 }],
      [_t('Blând'), { delay: 2, depth: 1.5, rate: 0.3, feedback: 20, mix: 35 }],
    ],
    process: (chs, sr, p, tick) => flanger(chs, sr, p, tick),
  },
  {
    id: 'distortion',
    group: _t('Modulație și distorsiune'),
    name: _t('Distorsiune…'),
    desc: _t('Împinge sunetul peste limită și îi deformează vârfurile: de la căldura unui amplificator cu lămpi la un megafon.'),
    params: [
      { id: 'drive', label: _t('Cât de tare se împinge'), type: 'slider', min: 0, max: 40, step: 0.5, def: 12, unit: ' dB' },
      {
        id: 'kind',
        label: _t('Fel'),
        type: 'select',
        def: 'soft',
        options: [
          ['soft', _t('Rotundă (amplificator împins)')],
          ['hard', _t('Tăiată brusc (aspră)')],
          ['tube', _t('Cu lămpi (caldă, asimetrică)')],
        ],
      },
      { id: 'tone', label: _t('Ton (taie înaltele peste)'), type: 'slider', min: 500, max: 20000, step: 10, def: 8000, unit: ' Hz', log: true },
      { id: 'mix', label: _t('Cât se aude efectul'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'output', label: _t('Volum la ieșire'), type: 'slider', min: -24, max: 6, step: 0.5, def: -6, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Căldură (lămpi)'), { drive: 6, kind: 'tube', tone: 12000, mix: 100, output: -3 }],
      [_t('Megafon'), { drive: 24, kind: 'hard', tone: 3500, mix: 100, output: -10 }],
      [_t('Telefon vechi'), { drive: 14, kind: 'soft', tone: 2800, mix: 100, output: -6 }],
    ],
    process: (chs, sr, p, tick) => distortion(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- stereo
  {
    id: 'phaser',
    group: _t('Modulație și distorsiune'),
    name: _t('Phaser (sunet „rotitor”)…'),
    desc: _t('Câteva „găuri” în spectru care urcă și coboară încet: sunetul rotitor de chitară sau de orgă din anii ’70.'),
    params: [
      { id: 'stages', label: _t('Trepte (mai multe = mai pronunțat)'), type: 'slider', min: 2, max: 12, step: 2, def: 6 },
      { id: 'freq', label: _t('Frecvența de mijloc'), type: 'slider', min: 100, max: 4000, step: 1, def: 700, unit: ' Hz', log: true },
      { id: 'depth', label: _t('Cât se plimbă (octave)'), type: 'slider', min: 0, max: 4, step: 0.1, def: 2 },
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.02, max: 8, step: 0.01, def: 0.4, unit: ' Hz', log: true },
      { id: 'feedback', label: _t('Reacție (feedback)'), type: 'slider', min: -90, max: 90, step: 1, def: 40, unit: '%' },
      { id: 'mix', label: _t('Cât se aude efectul'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Lent, cald'), { stages: 4, freq: 500, depth: 1.5, rate: 0.2, feedback: 30, mix: 100 }],
      [_t('Clasic'), { stages: 6, freq: 700, depth: 2, rate: 0.4, feedback: 40, mix: 100 }],
      [_t('Rapid, intens'), { stages: 10, freq: 900, depth: 2.5, rate: 2, feedback: 70, mix: 100 }],
    ],
    process: (chs, sr, p, tick) => phaser(chs, sr, p, tick),
  },
  {
    id: 'width',
    group: 'Stereo',
    name: _t('Lărgime stereo…'),
    desc: _t('Cât de „lat” sună stereo: 0% = mono (totul în centru), 100% = neschimbat, peste 100% = mai larg.'),
    stereoOnly: true,
    params: [{ id: 'width', label: _t('Lărgime'), type: 'slider', min: 0, max: 250, step: 1, def: 100, unit: '%' }],
    presets: [
      ['Mono', { width: 0 }],
      [_t('Mai îngust'), { width: 60 }],
      [_t('Mai larg'), { width: 150 }],
    ],
    process: (chs, sr, p, tick) => stereoWidth(chs, sr, p, tick),
  },
  {
    id: 'center',
    group: 'Stereo',
    name: _t('Vocea din centru (elimină / păstrează)…'),
    desc: _t('Ce sună la fel în stânga și în dreapta (de obicei vocea solistului) poate fi scos (karaoke) sau păstrat singur. Funcționează doar pe înregistrări stereo în care vocea e la mijloc.'),
    stereoOnly: true,
    params: [
      {
        id: 'mode',
        label: _t('Ce fac'),
        type: 'select',
        def: 'remove',
        options: [
          ['remove', _t('Elimină vocea din centru (karaoke)')],
          ['extract', _t('Păstrează doar vocea din centru')],
        ],
      },
      { id: 'amount', label: _t('Cât'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'low', label: _t('De la frecvența'), type: 'slider', min: 20, max: 2000, step: 1, def: 150, unit: ' Hz', log: true },
      { id: 'high', label: _t('Până la frecvența'), type: 'slider', min: 1000, max: 20000, step: 10, def: 7000, unit: ' Hz', log: true },
      { id: 'sharpness', label: _t('Cât de strict e „centrul”'), type: 'slider', min: 1, max: 12, step: 1, def: 4 },
    ],
    presets: [
      [_t('Karaoke (păstrează basul și tobele)'), { mode: 'remove', amount: 100, low: 150, high: 7000, sharpness: 4 }],
      [_t('Doar vocea'), { mode: 'extract', amount: 100, low: 100, high: 10000, sharpness: 6 }],
    ],
    process: (chs, sr, p, tick) => centerChannel(chs, sr, p, tick),
  },
  {
    id: 'chmix',
    group: 'Stereo',
    name: _t('Mixer de canale…'),
    desc: _t('Alcătuiești din nou stânga și dreapta din canalele originale. Util când o înregistrare are câte un microfon pe fiecare canal (de ex. „Doar stânga, în ambele”).'),
    stereoOnly: true,
    params: [
      { type: 'heading', label: _t('Stânga nouă') },
      { id: 'll', label: _t('din stânga'), type: 'slider', min: -100, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'lr', label: _t('din dreapta'), type: 'slider', min: -100, max: 100, step: 1, def: 0, unit: '%' },
      { type: 'heading', label: _t('Dreapta nouă') },
      { id: 'rl', label: _t('din stânga'), type: 'slider', min: -100, max: 100, step: 1, def: 0, unit: '%' },
      { id: 'rr', label: _t('din dreapta'), type: 'slider', min: -100, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Neschimbat'), { ll: 100, lr: 0, rl: 0, rr: 100 }],
      [_t('Doar stânga, în ambele'), { ll: 100, lr: 0, rl: 100, rr: 0 }],
      [_t('Doar dreapta, în ambele'), { ll: 0, lr: 100, rl: 0, rr: 100 }],
      [_t('Mono (amestec)'), { ll: 50, lr: 50, rl: 50, rr: 50 }],
      [_t('Schimbă stânga cu dreapta'), { ll: 0, lr: 100, rl: 100, rr: 0 }],
    ],
    process: (chs, sr, p, tick) => channelMixer(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- zgomot
  {
    id: 'rotate',
    group: 'Stereo',
    name: _t('Rotește câmpul stereo…'),
    desc: _t('Rotește imaginea stereo: la +45° ce era la mijloc ajunge în dreapta, la −45° în stânga. Cu „Viteză”, imaginea se rotește continuu, ca un sunet care se învârte în jurul tău.'),
    stereoOnly: true,
    params: [
      { id: 'angle', label: _t('Unghiul'), type: 'slider', min: -180, max: 180, step: 1, def: 30, unit: '°' },
      { id: 'speed', label: _t('Viteză (0 = fix)'), type: 'slider', min: -360, max: 360, step: 1, def: 0, unit: ' °/s' },
    ],
    presets: [
      [_t('Puțin spre dreapta'), { angle: 20, speed: 0 }],
      [_t('Puțin spre stânga'), { angle: -20, speed: 0 }],
      [_t('Se învârte încet'), { angle: 0, speed: 45 }],
    ],
    process: (chs, sr, p, tick) => stereoRotate(chs, sr, p, tick),
  },
  {
    id: 'autopan',
    group: 'Stereo',
    name: _t('Panoramare automată (binaurală)…'),
    desc: _t('Sunetul se plimbă singur între stânga și dreapta. „Binaural” adaugă și întârzierea dintre urechi, ca în căști sunetul să pară că vine cu adevărat dintr-o parte.'),
    stereoOnly: true,
    params: [
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.02, max: 10, step: 0.01, def: 0.5, unit: ' Hz', log: true },
      { id: 'depth', label: _t('Cât de departe merge'), type: 'slider', min: 0, max: 100, step: 1, def: 80, unit: '%' },
      {
        id: 'shape',
        label: _t('Forma mișcării'),
        type: 'select',
        def: 'sine',
        options: [
          ['sine', _t('Lină (sinus)')],
          ['triangle', _t('Constantă (triunghi)')],
          ['square', _t('Sare dintr-o parte în alta')],
        ],
      },
      { id: 'binaural', label: _t('Binaural (pentru căști)'), type: 'check', def: true },
    ],
    process: (chs, sr, p, tick) => autoPan(chs, sr, p, tick),
  },
  {
    id: 'brainwave',
    group: 'Stereo',
    name: _t('Sincronizator de unde cerebrale…'),
    desc: _t('Mișcă sunetul între urechi la frecvența undelor creierului (de ascultat în căști): alfa ≈ 10 Hz relaxare, teta ≈ 6 Hz meditație, delta ≈ 2 Hz somn, beta ≈ 20 Hz atenție. Efect de atmosferă, nu un tratament.'),
    stereoOnly: true,
    params: [
      { id: 'rate', label: _t('Frecvența'), type: 'slider', min: 0.5, max: 40, step: 0.1, def: 10, unit: ' Hz', log: true },
      { id: 'depth', label: _t('Intensitatea'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
    ],
    presets: [
      [_t('Delta (2 Hz, somn)'), { rate: 2, depth: 50 }],
      [_t('Teta (6 Hz, meditație)'), { rate: 6, depth: 50 }],
      [_t('Alfa (10 Hz, relaxare)'), { rate: 10, depth: 50 }],
      [_t('Beta (20 Hz, atenție)'), { rate: 20, depth: 40 }],
    ],
    process: (chs, sr, p, tick) => autoPan(chs, sr, { ...p, shape: 'sine', binaural: true }, tick),
  },
  {
    id: 'denoise',
    group: _t('Zgomot și restaurare'),
    name: _t('Reducere de zgomot…'),
    desc: _t('Pasul 1: selectează o bucată unde se aude DOAR zgomotul (o pauză) și apasă „Ia profilul zgomotului”. Pasul 2: aplică pe tot fișierul sau pe selecție.'),
    needsProfile: true,
    params: [
      { id: 'profile', label: _t('Profilul zgomotului'), type: 'profile' },
      { id: 'reduction', label: _t('Cât coboară zgomotul'), type: 'slider', min: 3, max: 40, step: 1, def: 15, unit: ' dB' },
      { id: 'sensitivity', label: _t('Sensibilitate'), type: 'slider', min: 1, max: 4, step: 0.1, def: 2, fmt: (v) => (v < 1.6 ? _t("{0} (blândă)", v) : v > 2.8 ? _t("{0} (agresivă)", v) : _t("{0} (normală)", v)) },
    ],
    process: (chs, sr, p, tick) => reduceNoise(chs, sr, p, tick),
  },
  {
    id: 'dehiss',
    group: _t('Zgomot și restaurare'),
    name: _t('Reducere de fâșâit (automată)…'),
    desc: _t('Scoate fâșâitul de pe înalte (casete, microfoane ieftine, preamplificatoare) fără să mai iei un profil: programul îl găsește singur în momentele cele mai liniștite.'),
    params: [
      { id: 'freq', label: _t('Doar peste frecvența'), type: 'slider', min: 500, max: 12000, step: 10, def: 3000, unit: ' Hz', log: true },
      { id: 'reduction', label: _t('Cât coboară fâșâitul'), type: 'slider', min: 3, max: 30, step: 1, def: 12, unit: ' dB' },
      { id: 'sensitivity', label: _t('Sensibilitate'), type: 'slider', min: 1, max: 4, step: 0.1, def: 2, fmt: (v) => (v < 1.6 ? _t("{0} (blândă)", v) : v > 2.8 ? _t("{0} (agresivă)", v) : _t("{0} (normală)", v)) },
    ],
    presets: [
      [_t('Casetă'), { freq: 2500, reduction: 12, sensitivity: 2 }],
      [_t('Ușor'), { freq: 5000, reduction: 8, sensitivity: 1.5 }],
    ],
    process: (chs, sr, p, tick) => dehiss(chs, sr, p, tick),
  },
  {
    id: 'declick',
    group: _t('Zgomot și restaurare'),
    name: _t('Elimină clicurile și pocniturile…'),
    desc: _t('Găsește clicurile scurte (de la disc de vinil, cablu, gură uscată) și le înlocuiește cu sunetul „ghicit” din jur. Restul rămâne neatins.'),
    params: [
      { id: 'sensitivity', label: _t('Sensibilitate'), type: 'slider', min: 1, max: 10, step: 0.5, def: 5, fmt: (v) => (v < 3.5 ? _t("{0} (doar clicurile mari)", v) : v > 7 ? _t("{0} (și cele mici)", v) : _t("{0} (normală)", v)) },
      { id: 'maxLen', label: _t('Cel mai lung clic'), type: 'slider', min: 0.2, max: 5, step: 0.1, def: 2, unit: ' ms' },
    ],
    presets: [
      [_t('Vinil'), { sensitivity: 6, maxLen: 2 }],
      [_t('Doar pocniturile mari'), { sensitivity: 3, maxLen: 3 }],
    ],
    report: (out) => (out.repaired ? `${out.repaired} ${out.repaired === 1 ? _t('clic reparat') : _t('clicuri reparate')}` : _t('nu am găsit clicuri')),
    process: (chs, sr, p, tick) => declick(chs, sr, p, tick),
  },
  {
    id: 'declip',
    group: _t('Zgomot și restaurare'),
    name: _t('Repară vârfurile tăiate…'),
    desc: _t('Când înregistrarea a fost prea tare, unda „lovește tavanul” și se aude distorsionat. Efectul reface vârfurile tăiate, continuând curba undei.'),
    params: [
      { id: 'threshold', label: _t('Tăiat de la (din vârf)'), type: 'slider', min: 80, max: 100, step: 0.5, def: 98, unit: '%' },
      { id: 'lower', label: _t('Coboară volumul dacă vârfurile refăcute trec de 100%'), type: 'check', def: true },
    ],
    process: (chs, sr, p, tick) => declip(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- 1.23: ce mai lipsea din Cool Edit Pro
  {
    id: 'dynamics',
    group: _t('Dinamică'),
    name: _t('Procesare dinamică (desenezi curba)…'),
    desc: _t('Ca „Dynamics Processing” din Cool Edit Pro: desenezi cât de tare iese sunetul pentru fiecare nivel care intră. Linia dreaptă (−80 → −80, 0 → 0) = neschimbat; mai jos = mai încet. Așa faci un compresor, un expander (pauzele mai liniștite), o poartă de zgomot sau un limitator, ori toate deodată.'),
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Ieșirea pentru fiecare nivel de intrare'),
        type: 'curve',
        xMin: -80,
        xMax: 0,
        xGrid: [-70, -60, -50, -40, -30, -20, -10],
        xLabel: (x) => `${Math.round(x)} dB`.replace('-', '−'),
        yMin: -80,
        yMax: 0,
        yStep: 0.5,
        yGrid: [-60, -40, -20, 0],
        yLabel: (y) => `${y.toFixed(0)} dB`.replace('-', '−'),
        diagonal: true,
        fillTo: -80,
        hint: _t('Orizontal: cât de tare intră sunetul; vertical: cât de tare iese. Linia punctată = neschimbat. Click pe linie = punct nou · trage = mută · dublu-click = șterge.'),
        def: DYN_IDENTITY,
      },
      {
        id: 'detect',
        label: _t('Nivelul măsurat'),
        type: 'select',
        def: 'rms',
        options: [
          ['rms', _t('Mediu (RMS, ca urechea; pentru voce)')],
          ['peak', _t('Vârf (pentru limitator)')],
        ],
      },
      { id: 'attack', label: _t('Atac'), type: 'slider', min: 0.1, max: 500, step: 0.1, def: 5, unit: ' ms', log: true },
      { id: 'release', label: _t('Revenire'), type: 'slider', min: 1, max: 5000, step: 1, def: 100, unit: ' ms', log: true },
      { id: 'lookahead', label: _t('Privește înainte'), type: 'slider', min: 0, max: 20, step: 0.5, def: 0, unit: ' ms' },
      { id: 'output', label: _t('Câștig după'), type: 'slider', min: -20, max: 20, step: 0.5, def: 0, unit: ' dB' },
      { id: 'link', label: _t('Stânga și dreapta împreună (imaginea stereo rămâne pe loc)'), type: 'check', def: true },
    ],
    presets: [
      [_t('Neschimbat (linie dreaptă)'), { curve: DYN_IDENTITY, attack: 5, release: 100, lookahead: 0, output: 0, detect: 'rms' }],
      [_t('Compresor 3:1 peste −20 dB'), { curve: [{ x: -80, y: -80 }, { x: -20, y: -20 }, { x: 0, y: -13.5 }], attack: 5, release: 120, lookahead: 0, output: 5, detect: 'rms' }],
      [_t('Voce radio (pauze mai liniștite, vocea strânsă)'), { curve: [{ x: -80, y: -80 }, { x: -55, y: -75 }, { x: -45, y: -45 }, { x: -24, y: -24 }, { x: 0, y: -12 }], attack: 3, release: 150, lookahead: 2, output: 8, detect: 'rms' }],
      [_t('Expander (pauzele mai liniștite)'), { curve: [{ x: -80, y: -80 }, { x: -60, y: -80 }, { x: -40, y: -40 }, { x: 0, y: 0 }], attack: 2, release: 200, lookahead: 0, output: 0, detect: 'rms' }],
      [_t('Poartă de zgomot (sub −50 dB)'), { curve: [{ x: -80, y: -80 }, { x: -52, y: -80 }, { x: -50, y: -50 }, { x: 0, y: 0 }], attack: 1, release: 150, lookahead: 3, output: 0, detect: 'rms' }],
      [_t('Limitator la −1 dB'), { curve: [{ x: -80, y: -80 }, { x: -1, y: -1 }, { x: 0, y: -1 }], attack: 0.1, release: 60, lookahead: 5, output: 0, detect: 'peak' }],
    ],
    process: (chs, sr, p, tick) => dynamicsProcessing(chs, sr, p, tick),
    report: (out) => (peakOf(out) > 1.0001 ? _t('atenție, pe alocuri vârful trece de 100%: la salvare se taie și se aude distorsionat (zonele apar cu roșu)') : _t('aplicat')),
  },
  {
    id: 'dynDelay',
    group: _t('Ecou și reverb'),
    name: _t('Întârziere dinamică (desenezi întârzierea)…'),
    desc: _t('Ca „Dynamic Delay” din Cool Edit Pro: un ecou a cărui întârziere urmează linia desenată, de la începutul la sfârșitul bucății. Când întârzierea se schimbă, ecoul urcă sau coboară puțin pe ton, ca o bandă. Cu „Doar ecoul” și o întârziere mică faci un vibrato.'),
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Întârzierea în timp'),
        type: 'curve',
        xMin: 0,
        xMax: 1,
        xGrid: [0.25, 0.5, 0.75],
        xLabel: (x) => `${Math.round(x * 100)}%`,
        timeAxis: true,
        smoothParam: 'smooth',
        yMin: 1,
        yMax: 1000,
        yStep: 0.5,
        flat: 250,
        yGrid: [250, 500, 750, 1000],
        yLabel: (y) => `${Math.round(y)} ms`,
        hint: _t('Click pe linie = punct nou · trage = mută · dublu-click = șterge. Vertical: întârzierea ecoului (1–1000 ms).'),
        def: flat(0, 1, 250),
      },
      { id: 'smooth', label: _t('Curbe line (trecerile se rotunjesc)'), type: 'check', def: true },
      { id: 'wet', label: _t('Volumul ecoului'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'feedback', label: _t('Repetare (feedback)'), type: 'slider', min: 0, max: 90, step: 1, def: 30, unit: '%' },
      { id: 'dryOff', label: _t('Doar ecoul (fără sunetul original)'), type: 'check', def: false },
    ],
    presets: [
      [_t('Ecou fix de 250 ms'), { curve: flat(0, 1, 250), wet: 50, feedback: 30, dryOff: false, smooth: true }],
      [_t('Ecoul se lungește (100 → 600 ms)'), { curve: [{ x: 0, y: 100 }, { x: 1, y: 600 }], wet: 45, feedback: 35, dryOff: false, smooth: true }],
      [_t('Ecoul se scurtează (600 → 100 ms)'), { curve: [{ x: 0, y: 600 }, { x: 1, y: 100 }], wet: 45, feedback: 35, dryOff: false, smooth: true }],
      [_t('Flanger lent desenat (1–8 ms)'), { curve: [{ x: 0, y: 1 }, { x: 0.25, y: 8 }, { x: 0.5, y: 1 }, { x: 0.75, y: 8 }, { x: 1, y: 1 }], wet: 70, feedback: 50, dryOff: false, smooth: true }],
      [_t('Vibrato de bandă (doar ecoul)'), { curve: [{ x: 0, y: 6 }, { x: 0.125, y: 12 }, { x: 0.25, y: 6 }, { x: 0.375, y: 12 }, { x: 0.5, y: 6 }, { x: 0.625, y: 12 }, { x: 0.75, y: 6 }, { x: 0.875, y: 12 }, { x: 1, y: 6 }], wet: 100, feedback: 0, dryOff: true, smooth: true }],
    ],
    process: (chs, sr, p, tick) => dynamicDelay(chs, sr, p, tick),
  },
  {
    id: 'phaseShift',
    group: _t('Filtre și egalizare'),
    name: _t('Defazare desenată (Graphic Phase Shifter)…'),
    desc: _t('Desenezi cu câte grade se rotește faza fiecărei frecvențe (−180°…+180°), pe ambele canale sau doar pe unul. Volumul nu se schimbă. Bun ca să potrivești două microfoane care se „anulează” între ele, să întorci faza basului sau să lărgești puțin un sunet stereo.'),
    wide: true,
    params: [
      {
        id: 'curve',
        label: _t('Rotirea fazei pe frecvențe'),
        type: 'curve',
        xMin: 20,
        xMax: 20000,
        xLog: true,
        xGrid: [50, 100, 200, 500, 1000, 2000, 5000, 10000],
        xLabel: (x) => (x >= 1000 ? `${(x / 1000).toFixed(x >= 10000 ? 1 : 2).replace('.', dec())} kHz` : `${Math.round(x)} Hz`),
        yMin: -180,
        yMax: 180,
        yStep: 1,
        yGrid: [-180, -90, 0, 90, 180],
        yLabel: (y) => `${y > 0 ? '+' : ''}${Math.round(y)}°`.replace('-', '−'),
        hint: _t('Click pe linie = punct nou · trage = mută · dublu-click = șterge. 0° = neschimbat; ±180° = faza întoarsă.'),
        def: flat(20, 20000),
      },
      {
        id: 'channel',
        label: _t('Canalul'),
        type: 'select',
        def: 'both',
        options: [
          ['both', _t('Ambele canale')],
          ['left', _t('Doar stânga')],
          ['right', _t('Doar dreapta')],
        ],
      },
      {
        id: 'size',
        label: _t('Precizie'),
        type: 'select',
        def: 4096,
        options: [
          [2048, _t('Normală (reacționează repede, pentru vorbire)')],
          [4096, _t('Bună (implicit)')],
          [8192, _t('Foarte fină (pentru bas)')],
        ],
      },
    ],
    presets: [
      [_t('Fără schimbări'), { curve: flat(20, 20000), channel: 'both' }],
      [_t('Faza întoarsă (180° peste tot)'), { curve: flat(20, 20000, 180), channel: 'both' }],
      [_t('Basul cu faza întoarsă (sub 150 Hz)'), { curve: [{ x: 20, y: 180 }, { x: 120, y: 180 }, { x: 200, y: 0 }, { x: 20000, y: 0 }], channel: 'both' }],
      [_t('Stereo mai larg (dreapta +90°)'), { curve: flat(20, 20000, 90), channel: 'right' }],
      [_t('Faza se rotește treptat (−180° → +180°)'), { curve: [{ x: 20, y: -180 }, { x: 20000, y: 180 }], channel: 'both' }],
    ],
    process: (chs, sr, p, tick) => phaseShift(chs, sr, p, tick),
  },
  {
    id: 'stretch',
    group: _t('Timp și pitch'),
    name: _t('Stretch cu glisare (tempo, ton sau viteză)…'),
    desc: _t('Ca „Stretch” din Cool Edit Pro: tempo-ul, tonul sau viteza trec lin de la o valoare (la începutul bucății) la alta (la sfârșit). Cu aceeași valoare la ambele capete, schimbarea e la fel peste tot. 100% = neschimbat; 200% = de două ori mai repede (sau o octavă mai sus).'),
    changesLength: true,
    params: [
      {
        id: 'mode',
        label: _t('Ce se schimbă'),
        type: 'select',
        def: 'tempo',
        options: [
          ['tempo', _t('Tempo-ul (tonul rămâne; durata se schimbă)')],
          ['pitch', _t('Tonul (durata rămâne)')],
          ['speed', _t('Viteza, ca la casetofon (și tonul, și durata)')],
        ],
      },
      { id: 'from', label: _t('La începutul bucății'), type: 'slider', min: 50, max: 200, step: 1, def: 100, unit: '%' },
      { id: 'to', label: _t('La sfârșitul bucății'), type: 'slider', min: 50, max: 200, step: 1, def: 120, unit: '%' },
    ],
    presets: [
      [_t('Accelerează ușor (100% → 120%)'), { mode: 'tempo', from: 100, to: 120 }],
      [_t('Încetinește la final (100% → 70%)'), { mode: 'tempo', from: 100, to: 70 }],
      [_t('Tonul urcă un ton (100% → 112%)'), { mode: 'pitch', from: 100, to: 112 }],
      [_t('Banda se oprește (viteza 100% → 50%)'), { mode: 'speed', from: 100, to: 50 }],
      [_t('Totul cu 5% mai repede (fix)'), { mode: 'tempo', from: 105, to: 105 }],
    ],
    process: (chs, sr, p, tick) => stretchGlide(chs, sr, p, tick),
  },
  // ---------------------------------------------------------------- 1.25: ce mai lipsea din Cool Edit Pro + uneltele noi
  {
    id: 'panExpand',
    group: 'Stereo',
    name: _t('Panoramare și lărgire (Pan/Expand)…'),
    desc: _t('Ca „Pan/Expand” din Cool Edit Pro: mută sunetul din centru (de obicei vocea) spre stânga sau spre dreapta și, separat, strânge sau lărgește ce e diferit între canale (instrumentele din laturi). 0 și 100% = neschimbat.'),
    stereoOnly: true,
    params: [
      { id: 'center', label: _t('Centrul se mută'), type: 'slider', min: -100, max: 100, step: 1, def: 0, fmt: (v) => (v === 0 ? _t('rămâne în mijloc') : `${Math.abs(v)}% ${v < 0 ? _t('spre stânga') : _t('spre dreapta')}`) },
      { id: 'expand', label: _t('Lățimea laturilor'), type: 'slider', min: 0, max: 300, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Neschimbat'), { center: 0, expand: 100 }],
      [_t('Vocea puțin spre stânga'), { center: -30, expand: 100 }],
      [_t('Vocea puțin spre dreapta'), { center: 30, expand: 100 }],
      [_t('Mai larg (150%)'), { center: 0, expand: 150 }],
      [_t('Foarte larg (250%)'), { center: 0, expand: 250 }],
      [_t('Doar centrul (laturile scoase)'), { center: 0, expand: 0 }],
    ],
    process: (chs, sr, p) => panExpand(chs, sr, p),
  },
  {
    id: 'autoPhase',
    group: 'Stereo',
    name: _t('Corectarea automată a fazei…'),
    desc: _t('Ca „Automatic Phase Correction” din Cool Edit Pro: află dacă un canal vine puțin mai târziu decât celălalt (o casetă cu capul strâmb, două microfoane la distanțe diferite) sau are faza întoarsă, și îl potrivește. Sunetul devine mai clar și nu se mai „anulează” când e ascultat în mono.'),
    stereoOnly: true,
    params: [
      { id: 'maxShift', label: _t('Cel mult cât de întârziat'), type: 'slider', min: 0.1, max: 20, step: 0.1, def: 5, unit: ' ms', log: true },
      { id: 'polarity', label: _t('Întoarce faza, dacă e inversată'), type: 'check', def: true },
    ],
    presets: [
      [_t('Casetă (întârziere mică, sub 1 ms)'), { maxShift: 1, polarity: true }],
      [_t('Două microfoane (până la 10 ms)'), { maxShift: 10, polarity: true }],
      [_t('Doar întârzierea (faza rămâne)'), { maxShift: 5, polarity: false }],
    ],
    process: (chs, sr, p, tick) => autoPhase(chs, sr, p, tick),
    report: (out) => {
      const i = out.info;
      if (!i) return _t('aplicat');
      if (Math.abs(i.corr) < 0.2) return _t('stânga și dreapta nu seamănă destul (sunt sunete diferite), așa că n-am schimbat nimic');
      if (!i.changed) return _t('canalele erau deja potrivite');
      const parts = [];
      if (Math.abs(i.lag) >= 0.05) parts.push(_t('{0} venea mai târziu cu {1} ms', i.lag > 0 ? _t('dreapta') : _t('stânga'), Math.abs(i.ms).toFixed(2).replace('.', dec())));
      if (i.inverted) parts.push(_t('dreapta avea faza întoarsă'));
      return `${_t('potrivit')}: ${parts.join('; ')}`;
    },
  },
  {
    id: 'delay',
    group: _t('Ecou și reverb'),
    name: _t('Întârziere simplă (Delay)…'),
    desc: _t('Ca „Delay” din Cool Edit Pro: sunetul se aude încă o dată după câteva milisecunde, separat pe stânga și pe dreapta. Sub 30 ms sună ca o dublare (mai „gros”); peste 100 ms, ca un ecou. Cu faza întoarsă la repetare, sunetul pare să vină din afara difuzoarelor.'),
    params: [
      { id: 'hL', label: _t('Stânga (sau mono)'), type: 'heading' },
      { id: 'left', label: _t('Întârzierea'), type: 'slider', min: 0, max: 2000, step: 1, def: 200, unit: ' ms' },
      { id: 'wetL', label: _t('Cât de tare se aude repetarea'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'invL', label: _t('Repetarea cu faza întoarsă'), type: 'check', def: false },
      { id: 'hR', label: _t('Dreapta'), type: 'heading' },
      { id: 'right', label: _t('Întârzierea'), type: 'slider', min: 0, max: 2000, step: 1, def: 250, unit: ' ms' },
      { id: 'wetR', label: _t('Cât de tare se aude repetarea'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'invR', label: _t('Repetarea cu faza întoarsă'), type: 'check', def: false },
    ],
    presets: [
      [_t('Dublare (voce mai groasă)'), { left: 18, right: 27, wetL: 60, wetR: 60, invL: false, invR: false }],
      [_t('Ecou scurt (slapback, 110 ms)'), { left: 110, right: 110, wetL: 40, wetR: 40, invL: false, invR: false }],
      [_t('Ecou doar în dreapta (300 ms)'), { left: 0, right: 300, wetL: 0, wetR: 60, invL: false, invR: false }],
      [_t('Stânga și dreapta pe rând (250 / 500 ms)'), { left: 250, right: 500, wetL: 45, wetR: 45, invL: false, invR: false }],
      [_t('Din afara difuzoarelor (faza întoarsă)'), { left: 20, right: 20, wetL: 50, wetR: 50, invL: true, invR: false }],
    ],
    process: (chs, sr, p) => simpleDelay(chs, sr, p),
  },
  {
    id: 'fullReverb',
    group: _t('Ecou și reverb'),
    name: _t('Reverb complet (Full Reverb)…'),
    desc: _t('Ca „Full Reverb” din Cool Edit Pro: o încăpere întreagă, reglată în detaliu — mărimea, cât durează coada, primele reflexii de pe pereți, cât de repede se sting înaltele, „culoarea” ecoului și amestecul cu sunetul original.'),
    wide: true,
    params: [
      { id: 'hRoom', label: _t('Încăperea'), type: 'heading' },
      { id: 'size', label: _t('Mărimea'), type: 'slider', min: 2, max: 100, step: 1, def: 30, unit: ' m' },
      { id: 'decay', label: _t('Cât durează coada (până la −60 dB)'), type: 'slider', min: 0.1, max: 10, step: 0.05, def: 1.6, log: true, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
      { id: 'preDelay', label: _t('Pauza până începe ecoul'), type: 'slider', min: 0, max: 200, step: 1, def: 15, unit: ' ms' },
      { id: 'early', label: _t('Reflexiile de pe pereți'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { id: 'damping', label: _t('Înaltele se sting peste'), type: 'slider', min: 1000, max: 20000, step: 10, def: 6000, unit: ' Hz', log: true },
      { id: 'lowCut', label: _t('Fără bas în ecou sub'), type: 'slider', min: 20, max: 500, step: 1, def: 80, unit: ' Hz', log: true },
      { id: 'hColor', label: _t('Culoarea ecoului'), type: 'heading' },
      { id: 'colorLow', label: _t('Joase'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'colorMid', label: _t('Medii'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'colorHigh', label: _t('Înalte'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'hMix', label: _t('Amestecul'), type: 'heading' },
      { id: 'dry', label: _t('Sunetul original'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'wet', label: _t('Ecoul'), type: 'slider', min: 0, max: 200, step: 1, def: 30, unit: '%' },
      { id: 'width', label: _t('Lățimea ecoului (stereo)'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: (() => {
      const base = { size: 30, decay: 1.6, preDelay: 15, early: 60, damping: 6000, lowCut: 80, colorLow: 0, colorMid: 0, colorHigh: 0, dry: 100, wet: 30, width: 100 };
      return [
        [_t('Studio de radio (puțin aer)'), { ...base, size: 4, decay: 0.3, preDelay: 2, early: 50, damping: 9000, wet: 12 }],
        [_t('Cameră mică'), { ...base, size: 6, decay: 0.5, preDelay: 3, early: 70, damping: 7000, wet: 25 }],
        [_t('Baie'), { ...base, size: 3, decay: 1.2, preDelay: 0, early: 90, damping: 12000, wet: 40, colorHigh: 2 }],
        [_t('Sală de concert'), { ...base, size: 40, decay: 2.2, preDelay: 25, early: 50, damping: 5000, wet: 35 }],
        [_t('Biserică / catedrală'), { ...base, size: 80, decay: 5, preDelay: 40, early: 40, damping: 4000, wet: 45, colorLow: 2 }],
        [_t('Doar ecoul (fără original)'), { ...base, dry: 0, wet: 100 }],
      ];
    })(),
    process: (chs, sr, p, tick) => fullReverb(chs, sr, p, tick),
  },
  {
    id: 'quickVerb',
    group: _t('Ecou și reverb'),
    name: _t('Reverb rapid (QuickVerb)…'),
    desc: _t('Ca „QuickVerb” din Cool Edit Pro: un reverb simplu, cu doar trei reglaje, care se calculează repede. Sună puțin mai „metalic” decât celelalte; bun pentru încercări rapide și efecte.'),
    params: [
      { id: 'decay', label: _t('Cât durează coada'), type: 'slider', min: 0.2, max: 6, step: 0.05, def: 1.2, log: true, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
      { id: 'damping', label: _t('Cât de „mort” e locul (înaltele se sting)'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      { id: 'mix', label: _t('Cât se aude ecoul'), type: 'slider', min: 0, max: 100, step: 1, def: 25, unit: '%' },
    ],
    presets: [
      [_t('Puțin aer'), { decay: 0.5, damping: 60, mix: 15 }],
      [_t('Cameră'), { decay: 1.2, damping: 50, mix: 25 }],
      [_t('Sală mare'), { decay: 3, damping: 30, mix: 35 }],
      [_t('Tunel metalic'), { decay: 4, damping: 0, mix: 50 }],
    ],
    process: (chs, sr, p, tick) => quickVerb(chs, sr, p, tick),
  },
  {
    id: 'notch',
    group: _t('Filtre și egalizare'),
    name: _t('Taie frecvențe anume (Notch Filter)…'),
    desc: _t('Ca „Notch Filter” din Cool Edit Pro: taie doar frecvențele scrise de tine (un fluier, bâzâitul prizei și armonicele lui, un bip de test) sau tonurile de telefon, fără să atingă restul sunetului.'),
    params: [
      { id: 'freqs', label: _t('Frecvențele (Hz)'), type: 'text', rows: 1, def: '1000', hint: _t('Despărțite prin spațiu sau virgulă; zecimalele cu punct. Exemplu: 50 100 150 2400.5 15.6k') },
      { id: 'depth', label: _t('Cât de adânc taie'), type: 'slider', min: 3, max: 60, step: 1, def: 30, unit: ' dB' },
      {
        id: 'width',
        label: _t('Cât de îngust'),
        type: 'select',
        def: 'narrow',
        options: [
          ['wide', _t('Lat (ia și din vecine)')],
          ['narrow', _t('Îngust (implicit)')],
          ['veryNarrow', _t('Foarte îngust (doar frecvența)')],
        ],
      },
      { id: 'dtmf', label: _t('Taie și tonurile de telefon (DTMF)'), type: 'check', def: false },
    ],
    presets: [
      [_t('Bâzâitul prizei: 50 Hz și armonicele'), { freqs: '50 100 150 200 250 300', depth: 30, width: 'veryNarrow', dtmf: false }],
      [_t('Bâzâit de 60 Hz (America) și armonicele'), { freqs: '60 120 180 240 300 360', depth: 30, width: 'veryNarrow', dtmf: false }],
      [_t('Bipul de test de 1 kHz'), { freqs: '1000', depth: 40, width: 'narrow', dtmf: false }],
      [_t('Fluierul de 15,6 kHz (televizor vechi)'), { freqs: '15625', depth: 30, width: 'narrow', dtmf: false }],
      [_t('Tonurile de telefon (DTMF)'), { freqs: '', depth: 40, width: 'narrow', dtmf: true }],
    ],
    process: (chs, sr, p, tick) => notchFilter(chs, sr, p, tick),
    report: (out) => (out.count ? _t('tăiate: {0}', plural(out.count, _t('frecvență'), _t('frecvențe'))) : _t('nicio frecvență scrisă: n-am schimbat nimic')),
  },
  {
    id: 'quickFilter',
    group: _t('Filtre și egalizare'),
    name: _t('Filtru rapid cu 8 benzi (Quick Filter)…'),
    desc: _t('Ca „Quick Filter” din Cool Edit Pro: 8 benzi fixe, de la bas la înalte. Cu „Trecere lină”, egalizarea se schimbă treptat de la setările de la început la cele de la sfârșit (de exemplu, un sunet „de telefon” care se deschide încet).'),
    wide: true,
    params: [
      { id: 'gains', label: _t('Benzile'), type: 'eq', bands: QF_BANDS, labels: ['86', '172', '345', '689', '1.4k', '2.8k', '5.5k', '11k'], min: -18, max: 18, def: QF_BANDS.map(() => 0) },
      { id: 'master', label: _t('Câștig general'), type: 'slider', min: -18, max: 18, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'sweep', label: _t('Trecere lină de la început la sfârșit'), type: 'check', def: false },
      { id: 'hEnd', label: _t('La sfârșitul bucății (doar cu trecerea lină)'), type: 'heading' },
      { id: 'gainsEnd', label: _t('Benzile la sfârșit'), type: 'eq', bands: QF_BANDS, labels: ['86', '172', '345', '689', '1.4k', '2.8k', '5.5k', '11k'], min: -18, max: 18, def: QF_BANDS.map(() => 0) },
      { id: 'masterEnd', label: _t('Câștig general la sfârșit'), type: 'slider', min: -18, max: 18, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB'), offWhen: (p) => !p.sweep },
    ],
    presets: (() => {
      const z = QF_BANDS.map(() => 0);
      const phone = [-18, -18, -8, 2, 4, 2, -18, -18];
      return [
        [_t('Plat (fără schimbări)'), { gains: z, master: 0, sweep: false, gainsEnd: z, masterEnd: 0 }],
        [_t('Radio vechi (AM)'), { gains: [-18, -12, 0, 3, 3, 0, -12, -18], master: 0, sweep: false, gainsEnd: z, masterEnd: 0 }],
        [_t('Telefon'), { gains: phone, master: 2, sweep: false, gainsEnd: z, masterEnd: 0 }],
        [_t('Mai mult bas'), { gains: [6, 4, 2, 0, 0, 0, 0, 0], master: -3, sweep: false, gainsEnd: z, masterEnd: 0 }],
        [_t('Mai clar'), { gains: [-4, -2, 0, 0, 2, 4, 4, 2], master: 0, sweep: false, gainsEnd: z, masterEnd: 0 }],
        [_t('Se deschide treptat (din telefon în plin)'), { gains: phone, master: 2, sweep: true, gainsEnd: z, masterEnd: 0 }],
        [_t('Pleacă treptat în fundal'), { gains: z, master: 0, sweep: true, gainsEnd: [0, 0, 0, 0, -6, -12, -18, -18], masterEnd: -6 }],
      ];
    })(),
    process: (chs, sr, p, tick) => quickFilter(chs, sr, p, tick),
  },
  {
    id: 'bassTreble',
    group: _t('Filtre și egalizare'),
    name: _t('Bas și înalte…'),
    desc: _t('Cele două butoane de ton de la orice radio: basul (sub ~120 Hz) și înaltele (peste ~6 kHz), ridicate sau coborâte.'),
    params: [
      { id: 'bass', label: _t('Bas'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'treble', label: _t('Înalte'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'output', label: _t('Câștig general'), type: 'slider', min: -15, max: 15, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Neschimbat'), { bass: 0, treble: 0, output: 0 }],
      [_t('Mai mult bas'), { bass: 6, treble: 0, output: -3 }],
      [_t('Mai clar'), { bass: 0, treble: 4, output: -1 }],
      [_t('Mai cald'), { bass: 3, treble: -2, output: -1 }],
      [_t('Mai subțire (fără bubuit)'), { bass: -8, treble: 0, output: 0 }],
    ],
    process: (chs, sr, p, tick) => bassTreble(chs, sr, p, tick),
  },
  {
    id: 'loudness',
    group: _t('Amplitudine'),
    name: _t('Loudness la țintă (LUFS)…'),
    desc: _t('Aduce bucata la tăria percepută aleasă, măsurată ca la radio și pe platformele de azi (LUFS, EBU R128): −23 pentru radio / TV în Europa, −16 pentru podcast, −14 pentru Spotify și YouTube. Un limitator care vede și vârfurile dintre eșantioane („true peak”) ține sunetul sub plafon, ca să nu se distorsioneze la MP3.'),
    wholePreview: true,
    params: [
      { id: 'target', label: _t('Ținta'), type: 'slider', min: -36, max: -6, step: 0.5, def: -16, fmt: (v) => `${String(v).replace('.', dec()).replace('-', '−')} LUFS` },
      { id: 'truePeak', label: _t('Vârful real cel mult'), type: 'slider', min: -6, max: 0, step: 0.1, def: -1, fmt: (v) => `${v.toFixed(1).replace('.', dec()).replace('-', '−')} dBTP` },
      { id: 'limit', label: _t('Limitează vârfurile (recomandat)'), type: 'check', def: true },
    ],
    presets: [
      [_t('Podcast (−16 LUFS, −1 dBTP)'), { target: -16, truePeak: -1, limit: true }],
      [_t('Radio / TV în Europa, EBU R128 (−23 LUFS, −1 dBTP)'), { target: -23, truePeak: -1, limit: true }],
      [_t('Spotify, YouTube (−14 LUFS, −1 dBTP)'), { target: -14, truePeak: -1, limit: true }],
      [_t('Carte audio (−19 LUFS, −3 dBTP)'), { target: -19, truePeak: -3, limit: true }],
      [_t('TV în SUA, ATSC A/85 (−24 LUFS, −2 dBTP)'), { target: -24, truePeak: -2, limit: true }],
    ],
    process: (chs, sr, p, tick) => loudnessNormalize(chs, sr, p, tick),
    report: (out) => {
      const i = out.info;
      const f = (v) => v.toFixed(1).replace('.', dec()).replace('-', '−');
      if (!i || i.before == null) return _t('bucata e prea scurtă (sub 0,4 s) sau e liniște: n-am schimbat nimic');
      const peak = Number.isFinite(i.peak) ? _t(', vârful real {0} dBTP', f(i.peak)) : '';
      return i.after != null ? `${f(i.before)} LUFS → ${f(i.after)} LUFS${peak}` : `${f(i.before)} LUFS${peak}`;
    },
  },
  {
    id: 'multiband',
    group: _t('Dinamică'),
    name: _t('Compresor pe benzi (multiband)…'),
    desc: _t('Ca procesoarele de la radio și de la mastering: sunetul se împarte în 4 benzi (bas, medii joase, medii înalte, înalte) și fiecare se comprimă separat. Așa poți ține basul în frâu fără să atingi vocea, sau poți face vocea densă și egală. Cu raport 1:1 și câștig 0, sunetul iese neschimbat.'),
    wide: true,
    params: [
      { id: 'hX', label: _t('Unde se împart benzile'), type: 'heading' },
      { id: 'f1', label: _t('Bas / medii joase'), type: 'slider', min: 40, max: 500, step: 1, def: 120, unit: ' Hz', log: true },
      { id: 'f2', label: _t('Medii joase / medii înalte'), type: 'slider', min: 300, max: 4000, step: 10, def: 1000, unit: ' Hz', log: true },
      { id: 'f3', label: _t('Medii înalte / înalte'), type: 'slider', min: 2000, max: 16000, step: 10, def: 6000, unit: ' Hz', log: true },
      ...[1, 2, 3, 4].flatMap((k) => [
        { id: `h${k}`, label: [_t('Bas'), _t('Medii joase'), _t('Medii înalte'), _t('Înalte')][k - 1], type: 'heading' },
        { id: `t${k}`, label: _t('Prag'), type: 'slider', min: -60, max: 0, step: 1, def: k === 1 || k === 4 ? -24 : -20, unit: ' dB' },
        { id: `r${k}`, label: _t('Raport'), type: 'slider', min: 1, max: 20, step: 0.5, def: 2, fmt: (v) => `${String(v).replace('.', dec())}:1` },
        { id: `g${k}`, label: _t('Câștig după'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      ]),
      { id: 'hAll', label: _t('Pentru toate benzile'), type: 'heading' },
      { id: 'attack', label: _t('Atac'), type: 'slider', min: 0.5, max: 200, step: 0.5, def: 10, unit: ' ms', log: true },
      { id: 'release', label: _t('Revenire'), type: 'slider', min: 10, max: 2000, step: 1, def: 150, unit: ' ms', log: true },
      { id: 'output', label: _t('Câștig general'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
      { id: 'limit', label: _t('Ține vârfurile sub −0,5 dB'), type: 'check', def: true },
    ],
    presets: (() => {
      const mk = (f, t, r, g, o = {}) => ({ f1: f[0], f2: f[1], f3: f[2], t1: t[0], t2: t[1], t3: t[2], t4: t[3], r1: r[0], r2: r[1], r3: r[2], r4: r[3], g1: g[0], g2: g[1], g3: g[2], g4: g[3], attack: 10, release: 150, output: 0, limit: true, ...o });
      return [
        [_t('Neschimbat (1:1)'), mk([120, 1000, 6000], [-20, -20, -20, -20], [1, 1, 1, 1], [0, 0, 0, 0])],
        [_t('Voce de radio (densă, în față)'), mk([150, 1200, 5500], [-28, -24, -22, -26], [3, 3, 2.5, 2.5], [1, 2, 3, 2], { attack: 5, release: 120, output: 2 })],
        [_t('Podcast (voce caldă, egală)'), mk([120, 800, 5000], [-30, -22, -20, -26], [2.5, 2.5, 2, 3], [0, 1, 2, 0], { output: 1 })],
        [_t('Mastering ușor (muzică)'), mk([120, 1000, 6000], [-18, -16, -16, -18], [2, 1.5, 1.5, 2], [0, 0, 0.5, 1], { attack: 20, release: 200 })],
        [_t('Ține basul în frâu'), mk([120, 1000, 6000], [-28, -20, -20, -20], [4, 1, 1, 1], [0, 0, 0, 0])],
        [_t('Liniștește înaltele ascuțite'), mk([120, 1000, 5000], [-20, -20, -20, -32], [1, 1, 1, 5], [0, 0, 0, 0], { attack: 2, release: 80 })],
      ];
    })(),
    process: (chs, sr, p, tick) => multibandCompressor(chs, sr, p, tick),
  },
  {
    id: 'vocalEnhancer',
    group: _t('Voce'),
    name: _t('Îmbunătățește vocea (Vocal Enhancer)…'),
    desc: _t('Un singur reglaj pentru o voce mai bună: scoate bubuitul și „noroiul” din medii, aduce vocea în față, liniștește „s”-urile și o comprimă puțin. Alegi dacă e voce de bărbat sau de femeie. Pentru muzica de sub o voce, „îi face loc” vocii. Nivelul general rămâne cam același.'),
    params: [
      {
        id: 'mode',
        label: _t('Pentru'),
        type: 'select',
        def: 'male',
        options: [
          ['male', _t('Voce de bărbat')],
          ['female', _t('Voce de femeie')],
          ['music', _t('Muzica de sub voce (îi face loc vocii)')],
        ],
      },
      { id: 'amount', label: _t('Cât de mult'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
    ],
    presets: [
      [_t('Bărbat, discret'), { mode: 'male', amount: 35 }],
      [_t('Bărbat, voce de radio'), { mode: 'male', amount: 90 }],
      [_t('Femeie, discret'), { mode: 'female', amount: 35 }],
      [_t('Femeie, voce de radio'), { mode: 'female', amount: 90 }],
      [_t('Muzică sub voce'), { mode: 'music', amount: 70 }],
    ],
    process: (chs, sr, p, tick) => vocalEnhancer(chs, sr, p, tick),
  },
  {
    id: 'speechLeveler',
    group: _t('Voce'),
    name: _t('Nivelator de vorbire (Speech Leveler)…'),
    desc: _t('Urcă frazele spuse încet și le coboară pe cele tari, lin, ca toată vorbirea să se audă la fel (de exemplu, un invitat mai departe de microfon). Pauzele nu se urcă, deci zgomotul de fond nu crește.'),
    params: [
      { id: 'target', label: _t('Nivelul dorit (RMS)'), type: 'slider', min: -40, max: -6, step: 0.5, def: -20, unit: ' dB' },
      { id: 'window', label: _t('Cât de repede reacționează'), type: 'slider', min: 0.2, max: 5, step: 0.1, def: 1, fmt: (v) => _t('urmărește ultimele {0} s', v.toFixed(1).replace('.', dec())) },
      { id: 'maxBoost', label: _t('Cel mult cât urcă'), type: 'slider', min: 0, max: 30, step: 0.5, def: 12, unit: ' dB' },
      { id: 'maxCut', label: _t('Cel mult cât coboară'), type: 'slider', min: 0, max: 30, step: 0.5, def: 12, unit: ' dB' },
      { id: 'gate', label: _t('Sub acest nivel e pauză (nu se urcă)'), type: 'slider', min: -80, max: -20, step: 1, def: -50, unit: ' dB' },
      { id: 'limit', label: _t('Ține vârfurile sub −1 dB'), type: 'check', def: true },
    ],
    presets: [
      [_t('Vorbire / podcast (lin)'), { target: -20, window: 1.5, maxBoost: 10, maxCut: 10, gate: -50, limit: true }],
      [_t('Interviu cu voci diferite'), { target: -20, window: 0.8, maxBoost: 15, maxCut: 12, gate: -48, limit: true }],
      [_t('Telefon sau înregistrare slabă'), { target: -18, window: 0.6, maxBoost: 20, maxCut: 6, gate: -45, limit: true }],
      [_t('Doar îndulcește diferențele'), { target: -20, window: 3, maxBoost: 6, maxCut: 6, gate: -50, limit: true }],
    ],
    process: (chs, sr, p, tick) => speechLeveler(chs, sr, p, tick),
  },
  {
    id: 'deplosive',
    group: _t('Voce'),
    name: _t('Pocniturile de „p” (De-plosive)…'),
    desc: _t('Scoate bufniturile din microfon de la „p”, „b”, „t” (suflul care lovește membrana): găsește locurile unde basul sare brusc mult peste restul vocii și îl coboară doar acolo. În rest, sunetul rămâne neatins.'),
    params: [
      { id: 'sensitivity', label: _t('Sensibilitatea (mai mare = și cele mici)'), type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'reduction', label: _t('Cel mult cât coboară'), type: 'slider', min: 3, max: 30, step: 1, def: 18, unit: ' dB' },
      { id: 'freq', label: _t('Basul de sub'), type: 'slider', min: 60, max: 300, step: 1, def: 150, unit: ' Hz', log: true },
    ],
    presets: [
      [_t('Ușor'), { sensitivity: 3, reduction: 12, freq: 120 }],
      [_t('Normal'), { sensitivity: 5, reduction: 18, freq: 150 }],
      [_t('Puternic (microfon fără burete)'), { sensitivity: 8, reduction: 24, freq: 200 }],
    ],
    process: (chs, sr, p, tick) => deplosive(chs, sr, p, tick),
    report: (out) => (out.hits ? _t('coborâte: {0}', plural(out.hits, _t('pocnitură'), _t('pocnituri'))) : _t('n-am găsit pocnituri')),
  },
  {
    id: 'breath',
    group: _t('Voce'),
    name: _t('Respirațiile (Breath Control)…'),
    desc: _t('Găsește respirațiile dintre fraze (un fâșâit mult mai încet decât vorbirea) și le coboară sau le scoate de tot, cu treceri line. Vorbirea și pauzele cu liniște adevărată nu se ating.'),
    params: [
      { id: 'sensitivity', label: _t('Sensibilitatea (mai mare = găsește mai multe)'), type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'reduction', label: _t('Cât coboară respirațiile'), type: 'slider', min: 3, max: 60, step: 1, def: 15, fmt: (v) => (v >= 60 ? _t('de tot (liniște)') : `${v} dB`) },
      { id: 'minLen', label: _t('Cel puțin cât durează o respirație'), type: 'slider', min: 50, max: 500, step: 10, def: 120, unit: ' ms' },
    ],
    presets: [
      [_t('Le coboară puțin (−10 dB)'), { sensitivity: 5, reduction: 10, minLen: 120 }],
      [_t('Le coboară mult (−20 dB)'), { sensitivity: 5, reduction: 20, minLen: 120 }],
      [_t('Le scoate de tot'), { sensitivity: 5, reduction: 60, minLen: 120 }],
      [_t('Și respirațiile scurte, ușoare'), { sensitivity: 8, reduction: 15, minLen: 70 }],
    ],
    process: (chs, sr, p, tick) => breathControl(chs, sr, p, tick),
    report: (out) => (out.breaths ? _t('coborâte: {0}', plural(out.breaths, _t('respirație'), _t('respirații'))) : _t('n-am găsit respirații')),
  },
  {
    id: 'mouthDeclick',
    group: _t('Voce'),
    name: _t('Clicurile din gură (Mouth De-click)…'),
    desc: _t('Scoate clicurile mici din gură (salivă, limbă), care la o voce aproape de microfon se aud în căști: salturi foarte scurte în înalte, refăcute din sunetul din jur.'),
    params: [
      { id: 'sensitivity', label: _t('Sensibilitatea (mai mare = și cele mici)'), type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'maxLen', label: _t('Cel mai lung clic'), type: 'slider', min: 0.3, max: 3, step: 0.1, def: 1.5, fmt: (v) => `${v.toFixed(1).replace('.', dec())} ms` },
    ],
    presets: [
      [_t('Ușor'), { sensitivity: 3, maxLen: 1 }],
      [_t('Normal'), { sensitivity: 5, maxLen: 1.5 }],
      [_t('Puternic'), { sensitivity: 8, maxLen: 2.5 }],
    ],
    process: (chs, sr, p, tick) => mouthDeclick(chs, sr, p, tick),
    report: (out) => (out.repaired ? _t('reparate: {0}', plural(out.repaired, _t('clic'), _t('clicuri'))) : _t('n-am găsit clicuri')),
  },
  {
    id: 'dereverb',
    group: _t('Zgomot și restaurare'),
    name: _t('Ecoul camerei (DeReverb)…'),
    desc: _t('Reduce ecoul camerei dintr-o înregistrare de voce (o încăpere goală, un telefon pus pe masă): coada sunetului dintre cuvinte se scade, iar vocea rămâne. Prea mult face vocea să sune „sub apă”.'),
    params: [
      { id: 'amount', label: _t('Cât de tare'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { id: 't60', label: _t('Cât de lung e ecoul camerei'), type: 'slider', min: 0.2, max: 3, step: 0.05, def: 0.6, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
      { id: 'floor', label: _t('Cel mult cât coboară'), type: 'slider', min: 6, max: 30, step: 1, def: 18, unit: ' dB' },
    ],
    presets: [
      [_t('Doar puțin'), { amount: 30, t60: 0.6, floor: 10 }],
      [_t('Cameră mică'), { amount: 60, t60: 0.4, floor: 18 }],
      [_t('Sufragerie, birou'), { amount: 60, t60: 0.7, floor: 18 }],
      [_t('Sală mare, biserică'), { amount: 70, t60: 1.6, floor: 20 }],
    ],
    process: (chs, sr, p, tick) => dereverb(chs, sr, p, tick),
  },
  {
    id: 'adaptiveNoise',
    group: _t('Zgomot și restaurare'),
    name: _t('Zgomotul de fond, fără profil (adaptiv)…'),
    desc: _t('Scoate fâșâitul și zgomotul de fond fără să mai iei profilul: îl află singur din momentele cele mai liniștite din jur, chiar dacă se schimbă puțin în timp. Pentru zgomot constant și pauze clare, „Reducerea zgomotului” (cu profil) e mai precisă.'),
    params: [
      { id: 'reduction', label: _t('Cel mult cât coboară zgomotul'), type: 'slider', min: 3, max: 40, step: 1, def: 15, unit: ' dB' },
      { id: 'sensitivity', label: _t('Sensibilitatea (mai mare = scoate mai mult)'), type: 'slider', min: 1, max: 10, step: 1, def: 5 },
      { id: 'learn', label: _t('Zgomotul se află din'), type: 'slider', min: 0.5, max: 5, step: 0.1, def: 1.5, fmt: (v) => _t('câte {0} s în jur', v.toFixed(1).replace('.', dec())) },
    ],
    presets: [
      [_t('Ușor (fâșâit discret)'), { reduction: 10, sensitivity: 4, learn: 1.5 }],
      [_t('Normal'), { reduction: 15, sensitivity: 5, learn: 1.5 }],
      [_t('Puternic (zgomot mult)'), { reduction: 24, sensitivity: 7, learn: 2 }],
      [_t('Zgomot care se schimbă (stradă, mașină)'), { reduction: 15, sensitivity: 6, learn: 0.8 }],
    ],
    process: (chs, sr, p, tick) => adaptiveNoise(chs, sr, p, tick),
  },
  {
    id: 'music',
    group: _t('Speciale'),
    name: _t('Melodie din sunetul selectat (Music)…'),
    desc: _t('Ca „Music” din Cool Edit Pro: sunetul selectat (o notă de pian, un cuvânt, un „bip”) devine un instrument și cântă melodia scrisă de tine, fiecare notă redată mai sus sau mai jos.'),
    changesLength: true,
    params: [
      { id: 'notes', label: _t('Notele'), type: 'text', rows: 3, def: 'Do Re Mi Fa Sol*2 Sol*2', hint: _t("Do Re Mi Fa Sol La Si (sau C D E F G A B), cu # sau b. Do' = o octavă mai sus, Do, = mai jos. Do/2 = jumătate de timp, Do*2 = doi timpi. - = pauză.") },
      { id: 'tempo', label: _t('Tempo'), type: 'slider', min: 40, max: 300, step: 1, def: 120, unit: ' BPM' },
      { id: 'base', label: _t('Sunetul selectat e nota'), type: 'select', def: 0, options: [_t('Do (C)'), _t('Do# (C#)'), _t('Re (D)'), _t('Mi♭ (E♭)'), _t('Mi (E)'), _t('Fa (F)'), _t('Fa# (F#)'), _t('Sol (G)'), _t('La♭ (A♭)'), _t('La (A)'), _t('Si♭ (B♭)'), _t('Si (B)')].map((s, i) => [i, s]) },
      { id: 'legato', label: _t('Notele sună până la capăt (se suprapun)'), type: 'check', def: false },
    ],
    presets: [
      [_t('Gama Do major'), { notes: "Do Re Mi Fa Sol La Si Do'", tempo: 120, legato: false }],
      [_t('Acord pe rând (Do–Mi–Sol)'), { notes: "Do/2 Mi/2 Sol/2 Do'*2", tempo: 100, legato: true }],
      [_t('Sonerie (trei note)'), { notes: "Mi'/2 Do'/2 Sol*2", tempo: 140, legato: false }],
      [_t('Bas care coboară'), { notes: 'Do, La,, Fa,, Sol,,*2', tempo: 90, legato: false }],
    ],
    process: (chs, sr, p, tick) => music(chs, sr, p, tick),
  },
  {
    id: 'repeat',
    group: _t('Speciale'),
    name: _t('Repetă bucata…'),
    desc: _t('Pune bucata selectată de mai multe ori una după alta (de exemplu, o buclă de ritm sau un jingle), cu o trecere lină între repetări, dacă vrei.'),
    changesLength: true,
    params: [
      { id: 'times', label: _t('De câte ori în total'), type: 'slider', min: 2, max: 50, step: 1, def: 2, fmt: (v) => _t('de {0} ori', v) },
      { id: 'cross', label: _t('Trecerea lină dintre repetări'), type: 'slider', min: 0, max: 200, step: 1, def: 0, unit: ' ms' },
    ],
    presets: [
      [_t('De 2 ori'), { times: 2, cross: 0 }],
      [_t('De 4 ori (buclă)'), { times: 4, cross: 0 }],
      [_t('De 8 ori, cu treceri line (20 ms)'), { times: 8, cross: 20 }],
    ],
    process: (chs, sr, p) => repeatPiece(chs, sr, p),
  },
  // ---------------------------------------------------------------- 1.26: efectele „de culoare” din programele noi
  {
    id: 'saturation',
    group: _t('Modulație și distorsiune'),
    name: _t('Saturație (bandă, lampă)…'),
    desc: _t('Căldura aparatelor vechi: sunetul e împins ușor printr-o bandă de magnetofon sau printr-o lampă, care îi rotunjesc vârfurile și îi adaugă armonici. Puțin face vocea și muzica mai „pline”; mult, mai murdare. Nivelul rămâne același, dacă vrei.'),
    params: [
      {
        id: 'mode',
        label: _t('Felul'),
        type: 'select',
        def: 'tape',
        options: [
          ['tape', _t('Bandă de magnetofon (rotunjește vârfurile)')],
          ['tube', _t('Lampă (caldă, cu armonici pare)')],
          ['soft', _t('Moale (cea mai curată)')],
        ],
      },
      { id: 'drive', label: _t('Cât de tare e împins'), type: 'slider', min: 0, max: 24, step: 0.5, def: 6, unit: ' dB' },
      { id: 'warmth', label: _t('Căldura (mai puține înalte)'), type: 'slider', min: 0, max: 100, step: 1, def: 30, unit: '%' },
      { id: 'mix', label: _t('Cât din sunetul saturat'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'keepLevel', label: _t('Păstrează nivelul'), type: 'check', def: true },
      { id: 'output', label: _t('Câștig după'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Bandă, ușor'), { mode: 'tape', drive: 4, warmth: 30, mix: 100, keepLevel: true, output: 0 }],
      [_t('Bandă împinsă'), { mode: 'tape', drive: 14, warmth: 45, mix: 100, keepLevel: true, output: 0 }],
      [_t('Lampă caldă (voce)'), { mode: 'tube', drive: 8, warmth: 35, mix: 100, keepLevel: true, output: 0 }],
      [_t('Lampă puternică'), { mode: 'tube', drive: 18, warmth: 40, mix: 100, keepLevel: true, output: 0 }],
      [_t('Doar un pic de culoare (30%)'), { mode: 'soft', drive: 10, warmth: 20, mix: 30, keepLevel: true, output: 0 }],
    ],
    process: (chs, sr, p, tick) => saturation(chs, sr, p, tick),
  },
  {
    id: 'exciter',
    group: _t('Modulație și distorsiune'),
    name: _t('Exciter (strălucire, „aer”)…'),
    desc: _t('Adaugă strălucire: din înaltele de peste frecvența aleasă face armonici noi, care se pun peste sunet. Altfel decât egalizatorul, aduce înalte care lipseau (o voce înfundată, un MP3 vechi). Basul și mediile nu se ating.'),
    params: [
      { id: 'freq', label: _t('De la frecvența'), type: 'slider', min: 1000, max: 10000, step: 10, def: 3000, unit: ' Hz', log: true },
      { id: 'amount', label: _t('Cât de mult'), type: 'slider', min: 0, max: 100, step: 1, def: 40, unit: '%' },
      {
        id: 'mode',
        label: _t('Felul'),
        type: 'select',
        def: 'warm',
        options: [
          ['warm', _t('Cald (armonici pare)')],
          ['bright', _t('Strălucitor (armonici impare)')],
        ],
      },
    ],
    presets: [
      [_t('Voce înfundată'), { freq: 3000, amount: 45, mode: 'warm' }],
      [_t('Aer pe toată piesa'), { freq: 6000, amount: 30, mode: 'warm' }],
      [_t('MP3 vechi (înaltele pierdute)'), { freq: 4000, amount: 60, mode: 'bright' }],
    ],
    process: (chs, sr, p, tick) => exciter(chs, sr, p, tick),
  },
  {
    id: 'tremolo',
    group: _t('Modulație și distorsiune'),
    name: _t('Tremolo…'),
    desc: _t('Volumul urcă și coboară regulat, ca la amplificatoarele de chitară vechi. Cu stânga și dreapta defazate, sunetul trece dintr-o parte în alta.'),
    params: [
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.1, max: 20, step: 0.1, def: 5, unit: ' Hz', log: true },
      { id: 'depth', label: _t('Cât de adânc'), type: 'slider', min: 0, max: 100, step: 1, def: 50, unit: '%' },
      {
        id: 'shape',
        label: _t('Forma'),
        type: 'select',
        def: 'sine',
        options: [
          ['sine', _t('Lină (sinus)')],
          ['triangle', _t('Triunghi')],
          ['square', _t('Pătrat (tăios)')],
        ],
      },
      { id: 'stereo', label: _t('Dreapta față de stânga'), type: 'slider', min: 0, max: 180, step: 1, def: 0, unit: '°' },
    ],
    presets: [
      [_t('Tremolo de chitară'), { rate: 5, depth: 50, shape: 'sine', stereo: 0 }],
      [_t('Elicopter (rapid, pătrat)'), { rate: 12, depth: 90, shape: 'square', stereo: 0 }],
      [_t('Dintr-o parte în alta'), { rate: 0.5, depth: 80, shape: 'sine', stereo: 180 }],
      [_t('Pulsare lentă'), { rate: 1, depth: 40, shape: 'triangle', stereo: 0 }],
    ],
    process: (chs, sr, p, tick) => tremolo(chs, sr, p, tick),
  },
  {
    id: 'vibrato',
    group: _t('Modulație și distorsiune'),
    name: _t('Vibrato…'),
    desc: _t('Tonul urcă și coboară regulat, puțin, ca vocea unui cântăreț sau o bandă de casetofon care „plânge”. Durata nu se schimbă.'),
    params: [
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.1, max: 12, step: 0.1, def: 5.5, unit: ' Hz', log: true },
      { id: 'depth', label: _t('Cât de mult'), type: 'slider', min: 0, max: 200, step: 1, def: 30, unit: _t(' cenți') },
      { id: 'stereo', label: _t('Dreapta față de stânga'), type: 'slider', min: 0, max: 180, step: 1, def: 0, unit: '°' },
    ],
    presets: [
      [_t('Cântăreț (ușor)'), { rate: 5.5, depth: 25, stereo: 0 }],
      [_t('Bandă care „plânge” (lent)'), { rate: 0.8, depth: 20, stereo: 0 }],
      [_t('Vibrato puternic'), { rate: 6, depth: 80, stereo: 0 }],
      [_t('Lărgime (stereo, 90°)'), { rate: 3, depth: 15, stereo: 90 }],
    ],
    process: (chs, sr, p, tick) => vibrato(chs, sr, p, tick),
  },
  {
    id: 'ringMod',
    group: _t('Modulație și distorsiune'),
    name: _t('Modulator în inel (Ring Mod)…'),
    desc: _t('Sunetul e înmulțit cu un ton: la frecvențe joase (30–60 Hz) iese o voce de robot, la frecvențe mai mari un sunet metalic, de clopot sau „extraterestru”.'),
    params: [
      { id: 'freq', label: _t('Frecvența tonului'), type: 'slider', min: 1, max: 5000, step: 1, def: 440, unit: ' Hz', log: true },
      {
        id: 'shape',
        label: _t('Forma'),
        type: 'select',
        def: 'sine',
        options: [
          ['sine', _t('Lină (sinus)')],
          ['square', _t('Pătrat (tăios)')],
        ],
      },
      { id: 'mix', label: _t('Cât din sunetul modulat'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Voce de robot (30 Hz)'), { freq: 30, shape: 'sine', mix: 100 }],
      [_t('Clopot metalic (600 Hz)'), { freq: 600, shape: 'sine', mix: 70 }],
      [_t('Extraterestru (1,2 kHz)'), { freq: 1200, shape: 'sine', mix: 100 }],
    ],
    process: (chs, sr, p, tick) => ringMod(chs, sr, p, tick),
  },
  {
    id: 'bitcrusher',
    group: _t('Modulație și distorsiune'),
    name: _t('Lo-fi (Bitcrusher)…'),
    desc: _t('Sunetul „de jucărie” al aparatelor vechi: mai puțini biți (zgomot granulat) și o rată de eșantionare mai mică (sunet aspru, ca la jocurile pe 8 biți).'),
    params: [
      { id: 'bits', label: _t('Biți'), type: 'slider', min: 1, max: 16, step: 1, def: 8 },
      { id: 'rate', label: _t('Rata de eșantionare'), type: 'slider', min: 1000, max: 44100, step: 100, def: 11025, unit: ' Hz', log: true },
      { id: 'mix', label: _t('Cât din sunetul lo-fi'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Joc vechi pe 8 biți'), { bits: 8, rate: 11025, mix: 100 }],
      [_t('Telefon vechi'), { bits: 8, rate: 4000, mix: 100 }],
      [_t('Radio de jucărie'), { bits: 6, rate: 8000, mix: 100 }],
      [_t('Distrus (4 biți)'), { bits: 4, rate: 6000, mix: 100 }],
    ],
    process: (chs, sr, p, tick) => bitcrusher(chs, sr, p, tick),
  },
  {
    id: 'wah',
    group: _t('Modulație și distorsiune'),
    name: _t('Wah-wah…'),
    desc: _t('Un filtru îngust care se plimbă de la sunete joase la înalte, ca pedala de chitară: singur, regulat, sau după cât de tare cânți (auto-wah: o notă tare îl deschide).'),
    params: [
      {
        id: 'mode',
        label: _t('Cum se mișcă'),
        type: 'select',
        def: 'lfo',
        options: [
          ['lfo', _t('Singur, regulat')],
          ['auto', _t('După cât de tare e sunetul (auto-wah)')],
        ],
      },
      { id: 'rate', label: _t('Viteză'), type: 'slider', min: 0.1, max: 10, step: 0.1, def: 1.5, unit: ' Hz', log: true, offWhen: (p) => p.mode === 'auto' },
      { id: 'sensitivity', label: _t('Sensibilitatea'), type: 'slider', min: 1, max: 10, step: 1, def: 5, offWhen: (p) => p.mode !== 'auto' },
      { id: 'low', label: _t('Cel mai jos'), type: 'slider', min: 100, max: 2000, step: 10, def: 400, unit: ' Hz', log: true },
      { id: 'high', label: _t('Cel mai sus'), type: 'slider', min: 500, max: 6000, step: 10, def: 2200, unit: ' Hz', log: true },
      { id: 'q', label: _t('Cât de îngust (rezonanța)'), type: 'slider', min: 1, max: 15, step: 0.5, def: 5 },
      { id: 'mix', label: _t('Cât din sunetul filtrat'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      { id: 'output', label: _t('Câștig după'), type: 'slider', min: -12, max: 12, step: 0.5, def: 6, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Wah lent'), { mode: 'lfo', rate: 0.7, sensitivity: 5, low: 400, high: 2200, q: 5, mix: 100, output: 6 }],
      [_t('Wah rapid'), { mode: 'lfo', rate: 4, sensitivity: 5, low: 500, high: 2500, q: 6, mix: 100, output: 6 }],
      [_t('Auto-wah (chitară funk)'), { mode: 'auto', rate: 1.5, sensitivity: 6, low: 350, high: 2500, q: 6, mix: 100, output: 6 }],
      [_t('Auto-wah discret pe voce'), { mode: 'auto', rate: 1.5, sensitivity: 5, low: 600, high: 3000, q: 3, mix: 50, output: 2 }],
    ],
    process: (chs, sr, p, tick) => wah(chs, sr, p, tick),
  },
  {
    id: 'transientShaper',
    group: _t('Dinamică'),
    name: _t('Atacul și coada (Transient Shaper)…'),
    desc: _t('Întărește sau înmoaie atacul (prima lovitură a unei tobe, începutul unei consoane) și, separat, coada (ce rămâne după lovitură, ecoul camerei). Un sunet care ține la fel nu se schimbă.'),
    params: [
      { id: 'attack', label: _t('Atacul'), type: 'slider', min: -100, max: 100, step: 1, def: 0, fmt: (v) => signed(v, '%') },
      { id: 'sustain', label: _t('Coada'), type: 'slider', min: -100, max: 100, step: 1, def: 0, fmt: (v) => signed(v, '%') },
      { id: 'output', label: _t('Câștig după'), type: 'slider', min: -12, max: 12, step: 0.5, def: 0, fmt: (v) => signed(v, ' dB') },
    ],
    presets: [
      [_t('Tobe mai pocnite'), { attack: 60, sustain: 0, output: -2 }],
      [_t('Tobe mai moi'), { attack: -50, sustain: 0, output: 0 }],
      [_t('Mai puțin ecou de cameră'), { attack: 0, sustain: -60, output: 0 }],
      [_t('Chitară cu mai mult sustain'), { attack: -20, sustain: 50, output: -2 }],
    ],
    process: (chs, sr, p, tick) => transientShaper(chs, sr, p, tick),
  },
  {
    id: 'bassMono',
    group: 'Stereo',
    name: _t('Basul în mono…'),
    desc: _t('Aduce basul (sub frecvența aleasă) în mono și lasă restul imaginii stereo neatinsă. Basul stereo face probleme la vinil, la radio și la boxele cu un singur subwoofer; în mono se aude la fel de plin peste tot.'),
    stereoOnly: true,
    params: [{ id: 'freq', label: _t('Sub frecvența'), type: 'slider', min: 40, max: 300, step: 1, def: 120, unit: ' Hz', log: true }],
    presets: [
      [_t('Sub 80 Hz'), { freq: 80 }],
      [_t('Sub 120 Hz (obișnuit)'), { freq: 120 }],
      [_t('Sub 200 Hz (vinil, radio)'), { freq: 200 }],
    ],
    process: (chs, sr, p, tick) => bassMono(chs, sr, p, tick),
  },
  {
    id: 'vocoder',
    group: _t('Voce'),
    name: _t('Vocoder (voce de robot cântată)…'),
    desc: _t('Vocea „cântă” printr-un sintetizator: cuvintele se înțeleg, dar sună ca un robot pe nota sau pe acordul ales. Cu zgomot în loc de sintetizator iese o șoaptă de fantomă. Pe un fișier stereo poți pune vocea în stânga și un instrument în dreapta.'),
    params: [
      {
        id: 'carrier',
        label: _t('Ce cântă vocea'),
        type: 'select',
        def: 'saw',
        options: [
          ['saw', _t('Un sintetizator')],
          ['noise', _t('Zgomot (șoaptă)')],
          ['right', _t('Canalul drept (în stânga e vocea)')],
        ],
      },
      {
        id: 'note',
        label: _t('Nota'),
        type: 'select',
        def: 48,
        options: [
          [36, _t('Do 2 (65 Hz)')],
          [41, _t('Fa 2 (87 Hz)')],
          [43, _t('Sol 2 (98 Hz)')],
          [45, _t('La 2 (110 Hz)')],
          [48, _t('Do 3 (131 Hz, ca o voce de bărbat)')],
          [52, _t('Mi 3 (165 Hz)')],
          [55, _t('Sol 3 (196 Hz)')],
          [57, _t('La 3 (220 Hz)')],
          [60, _t('Do 4 (262 Hz, ca o voce de femeie)')],
        ],
      },
      {
        id: 'chord',
        label: _t('Acordul'),
        type: 'select',
        def: 'single',
        options: [
          ['single', _t('O singură notă')],
          ['fifth', _t('Cu cvinta')],
          ['major', _t('Acord major')],
          ['minor', _t('Acord minor')],
          ['octave', _t('Cu octava')],
        ],
      },
      {
        id: 'bands',
        label: _t('Benzi'),
        type: 'select',
        def: 16,
        options: [
          [8, _t('8 (robot vechi)')],
          [16, _t('16 (implicit)')],
          [24, '24'],
          [32, _t('32 (cel mai clar)')],
        ],
      },
      { id: 'release', label: _t('Cât de lin urmărește vocea'), type: 'slider', min: 5, max: 300, step: 1, def: 40, unit: ' ms', log: true },
      { id: 'clarity', label: _t('Claritatea consoanelor'), type: 'slider', min: 0, max: 100, step: 1, def: 30, unit: '%' },
      { id: 'mix', label: _t('Cât din sunetul vocoderului'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Robot clasic (o notă)'), { carrier: 'saw', note: 48, chord: 'single', bands: 16, release: 40, clarity: 30, mix: 100 }],
      [_t('Cor de roboți (acord major)'), { carrier: 'saw', note: 48, chord: 'major', bands: 24, release: 50, clarity: 30, mix: 100 }],
      [_t('Robot vechi, gros'), { carrier: 'saw', note: 36, chord: 'octave', bands: 8, release: 30, clarity: 10, mix: 100 }],
      [_t('Șoaptă de fantomă'), { carrier: 'noise', note: 48, chord: 'single', bands: 24, release: 60, clarity: 40, mix: 100 }],
      [_t('Voce + instrument (stereo)'), { carrier: 'right', note: 48, chord: 'single', bands: 32, release: 40, clarity: 30, mix: 100 }],
    ],
    process: (chs, sr, p, tick) => vocoder(chs, sr, p, tick),
  },
  {
    id: 'harmonizer',
    group: _t('Voce'),
    name: _t('Armonizator (voci în plus)…'),
    desc: _t('Pune lângă voce încă una sau două voci care cântă aceeași melodie mai sus sau mai jos (o terță, o cvintă, o octavă), puțin dezacordate și întârziate, ca un cor mic. Cu „Aceeași notă”, vocea se dublează.'),
    params: (() => {
      const ivs = [
        ['off', _t('Fără')],
        [0, _t('Aceeași notă (dublare)')],
        [-12, _t('O octavă mai jos')],
        [-7, _t('Cvintă mai jos')],
        [-5, _t('Cvartă mai jos')],
        [-3, _t('Terță mică mai jos')],
        [3, _t('Terță mică mai sus')],
        [4, _t('Terță mare mai sus')],
        [5, _t('Cvartă mai sus')],
        [7, _t('Cvintă mai sus')],
        [12, _t('O octavă mai sus')],
      ];
      return [
        { id: 'hV1', label: _t('Vocea 1 (spre stânga)'), type: 'heading' },
        { id: 'v1', label: _t('Intervalul'), type: 'select', def: 4, options: ivs },
        { id: 'l1', label: _t('Volumul'), type: 'slider', min: 0, max: 100, step: 1, def: 70, unit: '%' },
        { id: 'hV2', label: _t('Vocea 2 (spre dreapta)'), type: 'heading' },
        { id: 'v2', label: _t('Intervalul'), type: 'select', def: 7, options: ivs },
        { id: 'l2', label: _t('Volumul'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { id: 'hAll', label: _t('Pentru amândouă'), type: 'heading' },
        { id: 'detune', label: _t('Dezacordul'), type: 'slider', min: 0, max: 30, step: 1, def: 6, unit: _t(' cenți') },
        { id: 'delay', label: _t('Întârzierea'), type: 'slider', min: 0, max: 60, step: 1, def: 15, unit: ' ms' },
        { id: 'spread', label: _t('Cât de depărtate în stereo'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
        { id: 'dry', label: _t('Vocea originală'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
      ];
    })(),
    presets: [
      [_t('Terță mare deasupra'), { v1: 4, l1: 70, v2: 'off', l2: 60, detune: 5, delay: 12, spread: 30, dry: 100 }],
      [_t('Cvintă deasupra'), { v1: 7, l1: 65, v2: 'off', l2: 60, detune: 5, delay: 12, spread: 30, dry: 100 }],
      [_t('Cor de trei voci (terță + cvintă)'), { v1: 4, l1: 70, v2: 7, l2: 60, detune: 6, delay: 15, spread: 60, dry: 100 }],
      [_t('Octavă jos (voce gravă)'), { v1: -12, l1: 70, v2: 'off', l2: 60, detune: 0, delay: 0, spread: 0, dry: 100 }],
      [_t('Dublare (aceeași notă)'), { v1: 0, l1: 70, v2: 0, l2: 70, detune: 10, delay: 20, spread: 80, dry: 100 }],
    ],
    process: (chs, sr, p, tick) => harmonizer(chs, sr, p, tick),
  },
  {
    id: 'pitchCorrect',
    group: _t('Voce'),
    name: _t('Corectarea tonului (pitch correction)…'),
    desc: _t('Trage notele cântate fals spre cea mai apropiată notă din gama aleasă. Încet, sună natural; imediat, iese efectul „robotic” cunoscut din muzica pop (cel numit de obicei „auto-tune”). Consoanele și liniștea nu se ating.'),
    params: [
      { id: 'key', label: _t('Tonalitatea'), type: 'select', def: 0, options: [_t('Do (C)'), _t('Do# (C#)'), _t('Re (D)'), _t('Mi♭ (E♭)'), _t('Mi (E)'), _t('Fa (F)'), _t('Fa# (F#)'), _t('Sol (G)'), _t('La♭ (A♭)'), _t('La (A)'), _t('Si♭ (B♭)'), _t('Si (B)')].map((s, i) => [i, s]) },
      {
        id: 'scale',
        label: _t('Gama'),
        type: 'select',
        def: 'chromatic',
        options: [
          ['chromatic', _t('Toate notele (cromatică)')],
          ['major', _t('Majoră')],
          ['minor', _t('Minoră')],
          ['pentaMajor', _t('Pentatonică majoră')],
          ['pentaMinor', _t('Pentatonică minoră')],
        ],
      },
      { id: 'speed', label: _t('Cât de repede corectează'), type: 'slider', min: 0, max: 200, step: 1, def: 40, fmt: (v) => (v === 0 ? _t('imediat (robotic)') : `${v} ms`) },
      { id: 'amount', label: _t('Cât de mult'), type: 'slider', min: 0, max: 100, step: 1, def: 100, unit: '%' },
    ],
    presets: [
      [_t('Natural (discret, orice notă)'), { key: 0, scale: 'chromatic', speed: 80, amount: 70 }],
      [_t('Efectul robotic (imediat)'), { key: 0, scale: 'chromatic', speed: 0, amount: 100 }],
      [_t('Do major, natural'), { key: 0, scale: 'major', speed: 50, amount: 100 }],
      [_t('La minor, natural'), { key: 9, scale: 'minor', speed: 50, amount: 100 }],
    ],
    process: (chs, sr, p, tick) => pitchCorrect(chs, sr, p, tick),
  },
  {
    id: 'paulstretch',
    group: _t('Timp și pitch'),
    name: _t('Întindere extremă (Paulstretch)…'),
    desc: _t('Face bucata de 2 până la 50 de ori mai lungă fără să-i schimbe tonul, transformată într-un nor de sunet lin: dintr-o notă sau un acord iese un fundal ambiental, bun sub o voce sau la începutul unei înregistrări.'),
    changesLength: true,
    params: [
      { id: 'stretch', label: _t('De câte ori mai lung'), type: 'slider', min: 2, max: 50, step: 0.5, def: 8, log: true, fmt: (v) => `×${String(v).replace('.', dec())}` },
      { id: 'window', label: _t('Fereastra (mai mare = mai lin)'), type: 'slider', min: 0.05, max: 1, step: 0.01, def: 0.25, log: true, fmt: (v) => `${v.toFixed(2).replace('.', dec())} s` },
    ],
    presets: [
      [_t('×4, lin'), { stretch: 4, window: 0.2 }],
      [_t('×8, ambiental'), { stretch: 8, window: 0.25 }],
      [_t('×20, nor de sunet'), { stretch: 20, window: 0.5 }],
      [_t('×50, fundal care nu se mai termină'), { stretch: 50, window: 0.8 }],
    ],
    process: (chs, sr, p, tick) => paulstretch(chs, sr, p, tick),
  },
  {
    id: 'mastering',
    group: _t('Amplitudine'),
    name: _t('Mastering dintr-un pas…'),
    desc: _t('Pentru o piesă sau o înregistrare terminată: curăță basul de sub 25 Hz, egalizează după stilul ales, comprimă pe 4 benzi, aduce basul în mono, reglează lățimea stereo și, la sfârșit, aduce totul la loudness-ul țintă (LUFS), cu vârful real sub plafon.'),
    wholePreview: true,
    params: [
      {
        id: 'style',
        label: _t('Stilul'),
        type: 'select',
        def: 'balanced',
        options: [
          ['balanced', _t('Echilibrat')],
          ['warm', _t('Cald')],
          ['bright', _t('Strălucitor')],
          ['loud', _t('Dens și tare')],
          ['voice', _t('Voce / podcast')],
        ],
      },
      { id: 'target', label: _t('Ținta'), type: 'slider', min: -24, max: -8, step: 0.5, def: -14, fmt: (v) => `${String(v).replace('.', dec()).replace('-', '−')} LUFS` },
      { id: 'intensity', label: _t('Cât de mult (egalizare și compresie)'), type: 'slider', min: 0, max: 100, step: 1, def: 60, unit: '%' },
      { id: 'width', label: _t('Lățimea stereo'), type: 'slider', min: 0, max: 200, step: 1, def: 100, unit: '%' },
      { id: 'truePeak', label: _t('Vârful real cel mult'), type: 'slider', min: -3, max: 0, step: 0.1, def: -1, fmt: (v) => `${v.toFixed(1).replace('.', dec()).replace('-', '−')} dBTP` },
    ],
    presets: [
      [_t('Spotify, YouTube (echilibrat, −14 LUFS)'), { style: 'balanced', target: -14, intensity: 60, width: 100, truePeak: -1 }],
      [_t('Podcast (voce, −16 LUFS)'), { style: 'voice', target: -16, intensity: 60, width: 100, truePeak: -1 }],
      [_t('Radio / TV în Europa (−23 LUFS)'), { style: 'balanced', target: -23, intensity: 50, width: 100, truePeak: -1 }],
      [_t('Piesă caldă (−14 LUFS)'), { style: 'warm', target: -14, intensity: 60, width: 110, truePeak: -1 }],
      [_t('Tare, pentru club (−9 LUFS)'), { style: 'loud', target: -9, intensity: 90, width: 110, truePeak: -1 }],
    ],
    process: (chs, sr, p, tick) => mastering(chs, sr, p, tick),
    report: (out) => {
      const i = out.info;
      const f = (v) => v.toFixed(1).replace('.', dec()).replace('-', '−');
      if (!i || i.before == null) return _t('bucata e prea scurtă (sub 0,4 s) sau e liniște: n-am schimbat nimic');
      const peak = Number.isFinite(i.peak) ? _t(', vârful real {0} dBTP', f(i.peak)) : '';
      return i.after != null ? `${f(i.before)} LUFS → ${f(i.after)} LUFS${peak}` : `${f(i.before)} LUFS${peak}`;
    },
  },
];

/** Cum se mută o poziție din bucată după efect (1.50: și pentru rezultatele venite din firul de fundal). */
export function mapPosOf(out) {
  if (!out) return null;
  if (out.mapPos) return out.mapPos;
  if (out.cuts) return (q) => mapThroughCuts(q, out.cuts);
  return null;
}

export const EFFECT_BY_ID = Object.fromEntries(EFFECTS.map((e) => [e.id, e]));

export function defaultParams(fx) {
  const p = {};
  for (const d of fx.params) if (d.def !== undefined) p[d.id] = Array.isArray(d.def) ? d.def.map((v) => (v && typeof v === 'object' ? { ...v } : v)) : d.def;
  return p;
}
