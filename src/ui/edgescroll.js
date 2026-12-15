// Derularea lină la margini (1.45.1). Cât timp tragi cu mouse-ul (o selecție, un clip, un marker, cursorul pe riglă)
// lângă marginea din stânga sau din dreapta a vederii, ori dincolo de ea, vederea curge singură, cadru cu cadru,
// chiar dacă mouse-ul stă pe loc. Mai aproape de margine (sau dincolo de ea) = mai repede.
// Înainte, vederea se mișca doar la fiecare mișcare a mouse-ului (câte 20 px), deci se „bloca” la margine.

/** Lățimea zonei de lângă fiecare margine în care începe derularea (pixeli). */
export const EDGE_ZONE = 32;
/** Viteza la intrarea în zonă și cea mai mare (la o zonă dincolo de margine), în pixeli de ecran pe secundă. */
export const EDGE_MIN_SPEED = 160;
export const EDGE_MAX_SPEED = 2400;

/**
 * Viteza derulării pentru mouse-ul la `x` (pixeli de la marginea din stânga a vederii) într-o vedere lată de `w`:
 * pixeli de ecran pe secundă, cu minus spre stânga; 0 în afara zonelor (sau dacă vederea e prea îngustă).
 */
export function edgeSpeed(x, w, zone = EDGE_ZONE) {
  if (!(w > zone * 3) || !Number.isFinite(x)) return 0;
  let depth;
  let dir;
  if (x < zone) {
    depth = (zone - x) / zone;
    dir = -1;
  } else if (x > w - zone) {
    depth = (x - (w - zone)) / zone;
    dir = 1;
  } else return 0;
  // 0 la intrarea în zonă, 1 la margine, 2 (cel mult) la o zonă dincolo de ea
  const k = Math.min(1, depth / 2);
  return dir * (EDGE_MIN_SPEED + (EDGE_MAX_SPEED - EDGE_MIN_SPEED) * k * k);
}

/**
 * Derulează cât timp mouse-ul stă într-o zonă de margine.
 * o = {
 *   width() -> lățimea vederii (pixeli);
 *   scroll(px) -> derulează vederea cu atâția pixeli de ecran (minus = spre stânga); true dacă s-a mișcat
 *                 (la începutul sau la capătul fișierului nu se mai mișcă);
 *   step() -> refă tragerea cu ultima poziție a mouse-ului (selecția / clipul / markerul ține pasul cu vederea);
 *   now() -> ceasul, în milisecunde (pentru teste; implicit performance.now);
 *   frame(fn) / cancel(id) -> requestAnimationFrame / cancelAnimationFrame (pentru teste);
 * }
 */
export class EdgeScroller {
  constructor(o) {
    this.o = o;
    this.x = null;
    this.id = 0;
    this.last = 0;
    this.frame = o.frame || ((fn) => requestAnimationFrame(fn));
    this.cancel = o.cancel || ((id) => cancelAnimationFrame(id));
    this.now = o.now || (() => performance.now());
  }

  /** La fiecare mișcare a mouse-ului în timpul tragerii (x = față de marginea din stânga a vederii). */
  update(x) {
    this.x = x;
    if (!this.id && edgeSpeed(x, this.o.width())) {
      this.last = this.now();
      this.id = this.frame(() => this.tick());
    }
  }

  get running() {
    return !!this.id;
  }

  tick() {
    this.id = 0;
    if (this.x == null) return;
    const v = edgeSpeed(this.x, this.o.width());
    if (!v) return; // mouse-ul a ieșit din zonă: gata
    const now = this.now();
    // un cadru întârziat (fereastra ascunsă, calculatorul ocupat) nu dă un salt mare
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (dt > 0 && this.o.scroll(v * dt)) this.o.step();
    this.id = this.frame(() => this.tick());
  }

  /** La sfârșitul tragerii. */
  stop() {
    this.x = null;
    if (this.id) this.cancel(this.id);
    this.id = 0;
  }
}
