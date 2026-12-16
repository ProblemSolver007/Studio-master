// Felurile undei (1.48): numele lor și miniaturile (din Setări → Aspect și din Atelierul de teme). Desenul în sine e
// în audio/peaks.js (drawWaveform), același pentru Editor, Multitrack și miniaturi.
import { _t } from '../i18n.js';
import { PeakCache, drawWaveform, WAVE_STYLES } from '../audio/peaks.js';

export { WAVE_STYLES };

/** Numele și descrierea fiecărui fel, în ordinea din machete. */
export const WAVE_STYLE_INFO = {
  filled: { name: _t('Plină'), sub: _t('ca până acum') },
  bars: { name: _t('Bare'), sub: _t('cu spații între ele') },
  pills: { name: _t('Bare rotunjite'), sub: _t('ca în aplicațiile de muzică') },
  top: { name: _t('Doar sus'), sub: _t('de jos în sus, ca un egalizator') },
  outline: { name: _t('Doar conturul'), sub: _t('o linie sus, una jos') },
  soft: { name: _t('Contur și umplere'), sub: _t('umplută ușor, cu margine') },
  dots: { name: _t('Puncte'), sub: _t('coloane de puncte') },
  needles: { name: _t('Ace'), sub: _t('linii subțiri, rare') },
  steps: { name: _t('Trepte'), sub: _t('pixeli mari, ca în jocurile vechi') },
  gradient: { name: _t('Degradeu'), sub: _t('mai deschisă spre margini') },
  level: { name: _t('Colorată după nivel'), sub: _t('verde, galben, roșu ca la indicator') },
  rms: { name: _t('Cu miez'), sub: _t('vârfurile deschise, partea tare plină') },
  mirror: { name: _t('Cu reflexie'), sub: _t('sus plină, jos ca o oglindire') },
  smooth: { name: _t('Netedă'), sub: _t('o curbă lină, fără zimți') },
  scope: { name: _t('Osciloscop'), sub: _t('o singură linie care zbârnâie') },
  neon: { name: _t('Neon'), sub: _t('contur cu lumină (fără lumină la temele pe negru)') },
  two: { name: _t('Două culori'), sub: _t('sus culoarea undei, jos accentul') },
  led: { name: _t('Blocuri LED'), sub: _t('segmente ca la un egalizator') },
  cut: { name: _t('Siluetă'), sub: _t('fundal colorat, unda decupată') },
  shadow: { name: _t('Cu umbră'), sub: _t('unda ridicată de pe fundal') },
};

/** Felul (necunoscut → „Plină”). */
export const waveStyleKey = (k) => (WAVE_STYLES.includes(k) ? k : 'filled');

// o „vorbire” mică, făcută pe loc (silabe cu pauze), pentru miniaturi și pentru previzualizarea din Atelier
let sample = null;
function sampleCache() {
  if (sample) return sample;
  const len = 48000;
  const x = new Float32Array(len);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < len; i++) {
    const t = i / len;
    const syll = Math.max(0, Math.sin(t * Math.PI * 26)) ** 1.3;
    const phrase = 0.3 + 0.7 * Math.abs(Math.sin(t * Math.PI * 2.3 + 0.3));
    const env = syll * phrase * (0.6 + 0.35 * Math.sin(t * 41));
    x[i] = env * (0.7 * Math.sin(i * 0.11) + 0.3 * rnd());
  }
  sample = new PeakCache({ length: len, sampleRate: 48000, channels: [x] });
  return sample;
}

/**
 * Desenează unda de probă într-o pânză (deja dimensionată, cu ctx-ul ei): fundalul, unda și, dacă vrei, o selecție.
 * o = { w, h, style, color, sel (culoarea undei selectate), selBg (fundalul selecției), bg }.
 */
export function drawWaveSample(ctx, o) {
  const c = sampleCache();
  ctx.fillStyle = o.bg || '#000000';
  ctx.fillRect(0, 0, o.w, o.h);
  const fpp = c.buffer.length / o.w;
  const base = { x: 0, y: 2, w: o.w, h: o.h - 4, startFrame: 0, framesPerPx: fpp, style: waveStyleKey(o.style), color: o.color, gain: 1.2 };
  if (o.selBg && o.sel) {
    ctx.fillStyle = o.selBg;
    ctx.fillRect(Math.round(o.w * 0.4), 0, Math.round(o.w * 0.22), o.h);
  }
  drawWaveform(ctx, c, base);
  if (o.sel) drawWaveform(ctx, c, { ...base, color: o.sel, clipLeft: Math.round(o.w * 0.4), clipRight: Math.round(o.w * 0.62) });
}
