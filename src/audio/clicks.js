// Găsirea clicurilor (1.13.1), refăcută ca să nu mai dea alarme false pe vorbire și muzică.
//
// Sunetul obișnuit se poate „ghici” bine din eșantioanele de dinainte (predicție liniară, ca la codecuri);
// un clic nu. Pe bucăți de ~90 ms se calculează predictorul (Levinson–Durbin) și eroarea lui (reziduul).
// Un vârf al reziduului e clic doar dacă, toate deodată:
//   - e de cel puțin 10 ori peste abaterea obișnuită a reziduului din bucată (mediana, nu media);
//   - e izolat: în ±20 ms (fără ±1,5 ms din jurul lui) nu există alt vârf nici de 1/3,5 din el
//     (așa scapă impulsurile vocii, care se repetă la fiecare perioadă, și tobele);
//   - e îngust: cea mai mare parte din energie e în ±0,4 ms;
//   - sunetul de dinainte și cel de după seamănă (cel mult de 2,2 ori diferență): consoanele (p, t, c)
//     și începuturile de sunet după liniște au după ele alt sunet decât înainte, un clic nu;
//   - se aude: vârful e de cel puțin 0,01 (−40 dBFS); mai mic nu se distinge nici în liniște.
// Măsurat pe vorbire și muzică reale, cu clicuri puse la locuri știute: v113.test.mjs.

/** Mediana lui |a| (din fiecare al 4-lea eșantion: destul de precisă și de patru ori mai rapidă). */
const median = (a) => {
  const m = a.length >> 2;
  if (!m) return 0;
  const s = new Float32Array(m);
  for (let i = 0; i < m; i++) s[i] = Math.abs(a[i * 4]);
  s.sort();
  return s[m >> 1];
};

/** Coeficienții predictorului de ordinul p pentru x (fereastră Hann), sau null pe liniște. */
function lpc(x, p, win) {
  const n = x.length;
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = x[i] * win[i];
  const r = new Float64Array(p + 1);
  for (let k = 0; k <= p; k++) {
    let s = 0;
    for (let i = k; i < n; i++) s += w[i] * w[i - k];
    r[k] = s;
  }
  if (r[0] < 1e-12) return null;
  r[0] *= 1.0001; // un pic de „zgomot alb”: predictorul rămâne stabil și pe sunete foarte curate
  const a = new Float64Array(p + 1);
  const tmp = new Float64Array(p + 1);
  a[0] = 1;
  let err = r[0];
  for (let i = 1; i <= p; i++) {
    let acc = r[i];
    for (let j = 1; j < i; j++) acc += a[j] * r[i - j];
    const kk = -acc / err;
    tmp.set(a);
    for (let j = 1; j < i; j++) a[j] = tmp[j] + kk * tmp[i - j];
    a[i] = kk;
    err *= 1 - kk * kk;
    if (err <= 0) break;
  }
  return a;
}

/**
 * Clicurile → [[a, b], …] (cadre). avoid: zone de sărit (de ex. cele tăiate).
 * Opțiunile (z, iso, core, sym, floor) sunt pragurile de mai sus; implicit cele măsurate în teste.
 */
export async function findClicks(chs, sr, avoid = [], tick = async () => {}, { order = 16, z = 10, iso = 3.5, core = 0.6, sym = 2.2, floor = 0.01 } = {}) {
  const n = chs[0].length;
  const B = 4096;
  const ctx = Math.round(0.02 * sr); // ±20 ms de vecini
  const half = Math.max(2, Math.round(0.0015 * sr)); // ±1,5 ms: lățimea unui clic
  const tight = Math.max(1, Math.round(0.0004 * sr)); // ±0,4 ms: miezul lui
  const gap = Math.round(0.002 * sr);
  const win = new Float32Array(B);
  for (let i = 0; i < B; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / B);
  const kc = 1 / chs.length;
  // o bucată: sunetul mono și reziduul lui (se țin doar trei bucăți odată, și la emisiuni de ore)
  const piece = (s) => {
    const a = Math.max(0, s - order);
    const b = Math.min(n, s + B);
    const x = new Float32Array(b - a);
    for (const ch of chs) for (let i = a; i < b; i++) x[i - a] += ch[i] * kc;
    const off = s - a;
    const len = b - s;
    const e = new Float32Array(Math.max(0, len));
    const c = len === B ? lpc(x.subarray(off), order, win) : null;
    for (let i = 0; i < len; i++) {
      const t = off + i;
      let v = x[t];
      if (c) for (let j = 1; j <= order && t - j >= 0; j++) v += c[j] * x[t - j];
      e[i] = v;
    }
    return { x: x.subarray(off), e, sigma: 1.4826 * median(e) };
  };
  const empty = { x: new Float32Array(0), e: new Float32Array(0), sigma: 0 };
  const hits = [];
  let prev = empty;
  let cur = n ? piece(0) : empty;
  for (let s = 0; s < n; s += B) {
    const next = s + B < n ? piece(s + B) : empty;
    const L = prev.e.length + cur.e.length + next.e.length;
    const E = new Float32Array(L);
    const X = new Float32Array(L);
    E.set(prev.e, 0);
    E.set(cur.e, prev.e.length);
    E.set(next.e, prev.e.length + cur.e.length);
    X.set(prev.x, 0);
    X.set(cur.x, prev.x.length);
    X.set(next.x, prev.x.length + cur.x.length);
    const base = prev.e.length;
    const thr = Math.max(floor, z * cur.sigma);
    for (let i = 0; i < cur.e.length; i++) {
      const p = Math.abs(cur.e[i]);
      if (p < thr) continue;
      const g = base + i;
      if (g - ctx < 0 || g + ctx >= L) continue; // la capetele fișierului nu am vecini cu care să compar
      let ok = true;
      for (let j = g - half; j <= g + half && ok; j++) if (Math.abs(E[j]) > p) ok = false; // vârful local
      if (!ok) continue;
      let q = 0;
      let eIn = 0;
      let eCore = 0;
      for (let j = g - ctx; j <= g + ctx; j++) {
        const v = E[j];
        if (j >= g - half && j <= g + half) {
          eCore += v * v;
          if (j >= g - tight && j <= g + tight) eIn += v * v;
        } else if (Math.abs(v) > q) q = Math.abs(v);
      }
      if (p < iso * q || eIn < core * eCore) continue;
      let rb = 0;
      let ra = 0;
      let sb = 0;
      let sa = 0;
      for (let j = g - ctx; j < g - gap; j++) {
        rb += E[j] * E[j];
        sb += X[j] * X[j];
      }
      for (let j = g + gap + 1; j <= g + ctx; j++) {
        ra += E[j] * E[j];
        sa += X[j] * X[j];
      }
      const asym = (u, v) => Math.sqrt(Math.max(u, v) / (Math.min(u, v) + 1e-15));
      if (asym(rb, ra) >= sym || asym(sb, sa) >= sym) continue;
      const at = s + i;
      hits.push([Math.max(0, at - 2), Math.min(n, at + 3)]); // markerul cade chiar pe clic
    }
    prev = cur;
    cur = next;
    if (((s / B) & 63) === 0) await tick(s / n);
    if (hits.length > 100000) break;
  }
  const near = Math.round(sr * 0.02);
  const merged = [];
  for (const h of hits) {
    const last = merged[merged.length - 1];
    if (last && h[0] - last[1] <= Math.round(sr * 0.005)) last[1] = Math.max(last[1], h[1]);
    else merged.push([h[0], h[1]]);
  }
  return merged.filter(([a, b]) => !avoid.some(([p, q]) => a < q + near && b > p - near));
}
