// Sigla din antet (1.14.1): aceeași cu iconița programului (build/icon.svg): unda cu ochelari de soare și căști,
// cu gura făcută din 9 bare colorate ca un indicator de nivel (verde jos, galben, roșu sus).
// Când se aude ceva (redarea sau microfonul, la înregistrare), barele urmăresc sunetul ca un egalizator:
// fiecare bară e o bandă de frecvență, de la bași (stânga) la înalte (dreapta). În liniște revin la desenul iconiței.
// Se oprește din Setări → Aspect („Sigla se mișcă după sunet”) și când sistemul cere mai puțină mișcare.

import { getSettings } from '../settings.js';
import { hasTaskbar, taskbarIcon } from '../platform.js';

const W = 21; // lățimea unei bare (în unitățile desenului, 512 × 512)
const SCALE = 56; // înălțimea la care bara ajunge la roșu
/** Barele gurii: poziția, baza (pe curba zâmbetului) și înălțimea din iconiță. */
export const BARS = [];
for (let x = 152; x <= 360; x += 26) {
  const t = (x - 256) / 112;
  const k = 1 - t * t;
  BARS.push({ x, bottom: 330 + 60 * k, rest: 26 + 48 * k });
}
const STOPS = [
  [0, '#2fd35a'],
  [0.3, '#a8f03a'],
  [0.52, '#ffd21f'],
  [0.72, '#ff8a1f'],
  [0.9, '#ff3b3b'],
];
const LO_HZ = 60;
const HI_HZ = 14000;
const FALL_PER_S = 2.6; // cât de repede coboară barele (din toată înălțimea, pe secundă)
const TILT_DB = 20; // cât ridic ultima bandă (înaltele) față de prima (bașii)
const RANGE_DB = 30; // cât cuprinde bara, de jos până sus
const REF_FALL_DB_PER_S = 6;
const REF_FLOOR_DB = -62;
const RETURN_MS = 450; // cât durează întoarcerea la desenul iconiței

// restul desenului (plăcuța, căștile, ochelarii), copiat din build/icon.svg; id-urile au prefixul bm-
const HEAD = `<defs>
<linearGradient id="bm-bg" x1="0" y1="0" x2="0.9" y2="1"><stop offset="0" stop-color="#1f2b22"/><stop offset="1" stop-color="#0a0e0b"/></linearGradient>
<linearGradient id="bm-wv" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#9dffb4"/><stop offset="0.55" stop-color="#3ddc68"/><stop offset="1" stop-color="#22b84c"/></linearGradient>
<linearGradient id="bm-lens" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9dffb4"/><stop offset="1" stop-color="#22b84c"/></linearGradient>
<radialGradient id="bm-glow" cx="0.5" cy="0.45" r="0.6"><stop offset="0" stop-color="#3ddc68" stop-opacity="0.22"/><stop offset="1" stop-color="#3ddc68" stop-opacity="0"/></radialGradient>
<clipPath id="bm-lenses"><path d="M146 200H246Q252 200 250 210L243 252Q239 272 217 272H175Q153 272 149 252L141 214Q139 200 146 200Z"/><path d="M366 200H266Q260 200 262 210L269 252Q273 272 295 272H337Q359 272 363 252L371 214Q373 200 366 200Z"/></clipPath>
<filter id="bm-gl" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="7" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
${BARS.map((b, i) => `<linearGradient id="bm-m${i}" gradientUnits="userSpaceOnUse" x1="0" y1="${b.bottom}" x2="0" y2="${b.bottom - SCALE}">${STOPS.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`).join('\n')}
</defs>
<rect x="24" y="24" width="464" height="464" rx="112" fill="url(#bm-bg)"/>
<rect x="24" y="24" width="464" height="464" rx="112" fill="url(#bm-glow)"/>
<rect x="25.5" y="25.5" width="461" height="461" rx="110.5" fill="none" stroke="#9dffb4" stroke-opacity="0.16" stroke-width="3"/>
<path d="M96 296A160 210 0 0 1 416 296" fill="none" stroke="url(#bm-wv)" stroke-width="26" stroke-linecap="round"/>
<rect x="62" y="232" width="58" height="128" rx="26" fill="url(#bm-wv)"/>
<rect x="392" y="232" width="58" height="128" rx="26" fill="url(#bm-wv)"/>
<rect x="80" y="262" width="22" height="68" rx="11" fill="#0a0e0b" fill-opacity=".5"/>
<rect x="410" y="262" width="22" height="68" rx="11" fill="#0a0e0b" fill-opacity=".5"/>
<path d="M146 200H246Q252 200 250 210L243 252Q239 272 217 272H175Q153 272 149 252L141 214Q139 200 146 200Z" fill="url(#bm-lens)"/>
<path d="M366 200H266Q260 200 262 210L269 252Q273 272 295 272H337Q359 272 363 252L371 214Q373 200 366 200Z" fill="url(#bm-lens)"/>
<rect x="132" y="190" width="248" height="20" rx="10" fill="#9dffb4"/>
<path d="M244 216Q256 206 268 216" fill="none" stroke="#9dffb4" stroke-width="11" stroke-linecap="round"/>
<g clip-path="url(#bm-lenses)" fill="#0a0e0b" fill-opacity=".45"><path d="M168 210H192L168 280H144Z"/><path d="M292 210H308L286 280H270Z"/></g>`;

/** Desenul siglei; `heights` = înălțimea fiecărei bare (implicit cea din iconiță). */
export function brandSvg(size = 30, heights = BARS.map((b) => b.rest)) {
  const bars = BARS.map((b, i) => `<rect x="${b.x - W / 2}" y="${(b.bottom - heights[i]).toFixed(1)}" width="${W}" height="${heights[i].toFixed(1)}" rx="${W / 2}" fill="url(#bm-m${i})"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true">${HEAD}<g class="bm-bars" filter="url(#bm-gl)">${bars}</g></svg>`;
}

/** Marginile celor 9 benzi de frecvență (scară logaritmică, ca la egalizator). */
export function bandEdges(n = BARS.length, lo = LO_HZ, hi = HI_HZ) {
  const out = [];
  for (let i = 0; i <= n; i++) out.push(lo * Math.pow(hi / lo, i / n));
  return out;
}

/**
 * Din spectrul în dB (getFloatFrequencyData) face vârful fiecărei benzi, în dB. Înaltele au de la natură
 * mai puțină energie decât bașii: le ridic treptat (până la TILT_DB la ultima bandă), ca să se miște și barele din dreapta.
 */
export function bandPeaks(spectrum, sampleRate, n = BARS.length) {
  const edges = bandEdges(n);
  const binHz = sampleRate / 2 / spectrum.length;
  const out = new Array(n).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    const a = Math.max(1, Math.min(spectrum.length - 1, Math.floor(edges[i] / binHz)));
    const z = Math.max(a + 1, Math.min(spectrum.length, Math.ceil(edges[i + 1] / binHz)));
    let pk = -Infinity;
    for (let j = a; j < z; j++) if (spectrum[j] > pk) pk = spectrum[j];
    out[i] = pk + (i / (n - 1)) * TILT_DB;
  }
  return out;
}

/**
 * Nivelul fiecărei bare (0…1) față de „referință”: cea mai tare bandă din ultima vreme. Așa sigla se mișcă la fel de
 * frumos și la o înregistrare încetă, și la muzică masterizată tare; sub REF_FLOOR_DB referința nu mai coboară (liniștea rămâne liniște).
 */
export function bandLevels(peaks, ref) {
  return peaks.map((p) => Math.max(0, Math.min(1, (p - (ref - RANGE_DB)) / RANGE_DB)));
}

/** Referința nouă: urcă imediat la cea mai tare bandă, coboară încet (REF_FALL_DB_PER_S). */
export function nextRef(peaks, ref, dt) {
  const top = Math.max(...peaks);
  const fallen = Number.isFinite(ref) ? ref - REF_FALL_DB_PER_S * dt : -Infinity;
  return Math.max(top, fallen, REF_FLOOR_DB);
}

/** Înălțimea barei i pentru nivelul v (0…1): cel puțin o cincime, cel mult puțin peste desenul iconiței. */
export function barHeight(i, v) {
  const r = BARS[i].rest;
  return Math.min(r * 1.12, r * (0.2 + 0.95 * v));
}

export class BrandMark {
  constructor(size = 30) {
    this.root = document.createElement('span');
    this.root.className = 'brand-mark';
    this.root.innerHTML = brandSvg(size);
    this.rects = [...this.root.querySelectorAll('.bm-bars rect')];
    this.level = BARS.map(() => 1);
    this.live = false; // barele urmăresc sunetul acum
    this.spec = null;
    this.ref = -Infinity;
    this.last = 0;
    this.backRaf = 0;
    this.reduce = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  }

  get reduced() {
    return !!(this.reduce && this.reduce.matches);
  }

  /** Sigla din antet se mișcă. */
  get headOn() {
    return getSettings().logoMotion !== false && !this.reduced;
  }

  /** Iconița din bara de activități se mișcă (1.14.2, de probă; doar în programul desktop). */
  get taskbarOn() {
    return getSettings().taskbarMotion !== false && !this.reduced && hasTaskbar();
  }

  get enabled() {
    return this.headOn || this.taskbarOn;
  }

  /** Apelată de indicatoarele de nivel la fiecare cadru: analizoarele care se ascultă acum, sau null când s-au oprit. */
  frame(analysers) {
    if (!analysers || !this.enabled) return this.rest();
    const a = analysers[0];
    const b = analysers[1];
    if (!this.spec || this.spec.length !== a.frequencyBinCount) {
      this.spec = new Float32Array(a.frequencyBinCount);
      this.spec2 = new Float32Array(a.frequencyBinCount);
    }
    a.getFloatFrequencyData(this.spec);
    if (b && b !== a) {
      b.getFloatFrequencyData(this.spec2);
      for (let i = 0; i < this.spec.length; i++) if (this.spec2[i] > this.spec[i]) this.spec[i] = this.spec2[i];
    }
    const now = performance.now();
    const dt = this.live ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    const peaks = bandPeaks(this.spec, a.context.sampleRate);
    this.ref = nextRef(peaks, this.live ? this.ref : -Infinity, dt);
    const v = bandLevels(peaks, this.ref);
    cancelAnimationFrame(this.backRaf);
    this.backRaf = 0;
    if (!this.live) this.level = v.slice(); // prima dată pornesc direct de la sunet
    this.live = true;
    for (let i = 0; i < v.length; i++) this.level[i] = Math.max(v[i], this.level[i] - FALL_PER_S * dt);
    const hs = this.level.map((x, i) => barHeight(i, x));
    if (this.headOn) this.apply(hs);
    else if (!this.headRest) this.apply(BARS.map((b) => b.rest));
    this.headRest = !this.headOn;
    if (this.taskbarOn) this.taskbarFrame(hs, now);
  }

  /** Un cadru pentru bara de activități, de cel mult ~7 ori pe secundă (64 × 64, PNG). */
  async taskbarFrame(hs, now) {
    if (this.tbBusy || now - (this.tbAt || 0) < 140) return;
    this.tbBusy = true;
    this.tbAt = now;
    try {
      if (!this.tbCanvas) {
        this.tbCanvas = document.createElement('canvas');
        this.tbCanvas.width = this.tbCanvas.height = 64;
      }
      const img = new Image();
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(brandSvg(64, hs));
      await img.decode();
      if (!this.live) return; // s-a oprit între timp
      const ctx = this.tbCanvas.getContext('2d');
      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(img, 0, 0, 64, 64);
      taskbarIcon(this.tbCanvas.toDataURL('image/png'));
      this.tbSent = true;
    } catch {
      // un cadru pierdut nu contează
    } finally {
      this.tbBusy = false;
    }
  }

  /** Înapoi la desenul iconiței, lin. */
  rest() {
    if (this.tbSent) {
      taskbarIcon(null); // înapoi la iconița obișnuită
      this.tbSent = false;
    }
    if (!this.live) return;
    this.live = false;
    const from = this.rects.map((r) => parseFloat(r.getAttribute('height')));
    const t0 = performance.now();
    const step = () => {
      const p = Math.min(1, (performance.now() - t0) / RETURN_MS);
      const e = 1 - Math.pow(1 - p, 3);
      this.apply(from.map((f, i) => f + (BARS[i].rest - f) * e));
      this.backRaf = p < 1 ? requestAnimationFrame(step) : 0;
    };
    cancelAnimationFrame(this.backRaf);
    this.backRaf = requestAnimationFrame(step);
  }

  apply(heights) {
    this.rects.forEach((r, i) => {
      r.setAttribute('y', (BARS[i].bottom - heights[i]).toFixed(1));
      r.setAttribute('height', heights[i].toFixed(1));
    });
  }
}
