// Dinamică: compresor, limitator (hard limiter) și poartă de zgomot (noise gate).
// Detecția e comună pentru toate canalele, ca imaginea stereo să rămână pe loc.

import { dbToGain } from './common.js';

const coef = (ms, sr) => (ms <= 0 ? 0 : Math.exp(-1 / ((ms / 1000) * sr)));

export async function compressor(chs, sr, { threshold = -18, ratio = 4, attack = 10, release = 150, makeup = 0, knee = 6 }, tick) {
  const n = chs[0].length;
  const out = chs.map(() => new Float32Array(n));
  const aC = coef(attack, sr);
  const rC = coef(release, sr);
  const mk = dbToGain(makeup);
  const slope = 1 / Math.max(1, ratio) - 1;
  const halfKnee = knee / 2;
  let env = 0;
  let g = 1;
  const STEP = 1 << 16;
  for (let s = 0; s < n; s += STEP) {
    const e = Math.min(n, s + STEP);
    for (let i = s; i < e; i++) {
      let pk = 0;
      for (let c = 0; c < chs.length; c++) {
        const v = Math.abs(chs[c][i]);
        if (v > pk) pk = v;
      }
      env = pk > env ? aC * env + (1 - aC) * pk : rC * env + (1 - rC) * pk;
      // câștigul se recalculează la fiecare 4 eșantioane (suficient, și mult mai rapid)
      if ((i & 3) === 0) {
        const lv = 20 * Math.log10(env + 1e-12);
        const over = lv - threshold;
        let gr = 0;
        if (knee > 0 && Math.abs(over) <= halfKnee) gr = (slope * (over + halfKnee) * (over + halfKnee)) / (2 * knee);
        else if (over > halfKnee || (knee === 0 && over > 0)) gr = slope * over;
        g = Math.pow(10, gr / 20);
      }
      const k = g * mk;
      for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * k;
    }
    await tick(e / n);
  }
  return out;
}

export async function noiseGate(chs, sr, { threshold = -45, reduction = 30, attack = 2, hold = 120, release = 200 }, tick) {
  const n = chs[0].length;
  const out = chs.map(() => new Float32Array(n));
  const thr = dbToGain(threshold);
  const floor = dbToGain(-Math.abs(reduction));
  const detA = coef(0.5, sr);
  const detR = coef(30, sr);
  const aC = coef(attack, sr);
  const rC = coef(release, sr);
  const holdN = Math.round((hold / 1000) * sr);
  let env = 0;
  let g = floor;
  let held = 0;
  const STEP = 1 << 16;
  for (let s = 0; s < n; s += STEP) {
    const e = Math.min(n, s + STEP);
    for (let i = s; i < e; i++) {
      let pk = 0;
      for (let c = 0; c < chs.length; c++) {
        const v = Math.abs(chs[c][i]);
        if (v > pk) pk = v;
      }
      env = pk > env ? detA * env + (1 - detA) * pk : detR * env + (1 - detR) * pk;
      let target;
      if (env >= thr) {
        held = holdN;
        target = 1;
      } else if (held > 0) {
        held--;
        target = 1;
      } else target = floor;
      g = target > g ? aC * g + (1 - aC) * target : rC * g + (1 - rC) * target;
      for (let c = 0; c < chs.length; c++) out[c][i] = chs[c][i] * g;
    }
    await tick(e / n);
  }
  return out;
}

/**
 * Limitator „de zid” (hard limiter), ca în Cool Edit: niciun eșantion nu trece de plafon.
 * Se uită înainte (lookahead): câștigul coboară lin cu câteva milisecunde ÎNAINTE de vârf, apoi revine încet.
 *  1) câștigul necesar pentru fiecare eșantion (plafon / vârf, comun pentru toate canalele);
 *  2) minimul pe fereastra [i, i + L];
 *  3) media pe [i − L, i] (pantă lină care ajunge la timp: media e mereu ≤ câștigul cerut la vârf);
 *  4) revenirea lentă după vârf.
 */
export async function limiter(chs, sr, { ceiling = -1, gain = 0, release = 100, lookahead = 5 }, tick) {
  const n = chs[0].length;
  const ceil = dbToGain(Math.min(0, ceiling));
  const inG = dbToGain(gain);
  const L = Math.max(1, Math.round((lookahead / 1000) * sr));
  const req = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let pk = 0;
    for (let c = 0; c < chs.length; c++) {
      const v = Math.abs(chs[c][i]) * inG;
      if (v > pk) pk = v;
    }
    req[i] = pk > ceil ? ceil / pk : 1;
  }
  await tick(0.25);
  // minimul înainte, cu o coadă monotonă (deque)
  const m = new Float32Array(n);
  const dq = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = n - 1; i >= 0; i--) {
    while (tail > head && req[dq[tail - 1]] >= req[i]) tail--;
    dq[tail++] = i;
    while (dq[head] > i + L) head++;
    m[i] = req[dq[head]];
  }
  await tick(0.5);
  // media pe ultimele L + 1 valori (înainte de început se repetă prima valoare)
  const out = chs.map(() => new Float32Array(n));
  const rc = coef(release, sr);
  let sum = m[0] * (L + 1);
  let g = 1;
  for (let i = 0; i < n; i++) {
    sum += m[i] - (i - L - 1 >= 0 ? m[i - L - 1] : m[0]);
    const target = Math.min(1, sum / (L + 1));
    g = target < g ? target : target + (g - target) * rc;
    for (let c = 0; c < chs.length; c++) {
      let v = chs[c][i] * inG * g;
      if (v > ceil) v = ceil; // doar rotunjiri de virgulă mobilă
      else if (v < -ceil) v = -ceil;
      out[c][i] = v;
    }
    if ((i & 0xffff) === 0) await tick(0.5 + (0.5 * i) / n);
  }
  return out;
}

