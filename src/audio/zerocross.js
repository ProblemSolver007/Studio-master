// Trecerile prin zero: locurile unde unda trece prin linia din mijloc. O tăietură acolo nu face clic
// (la tăierea în mijlocul unei unde, sunetul sare brusc de la o valoare la alta).

/**
 * Cea mai apropiată trecere prin zero de poziția `pos` (o graniță între eșantioane): poziția i la care suma
 * canalelor își schimbă semnul între i − 1 și i (sau e exact 0). `dir`: 0 = în ambele părți, +1 = doar spre
 * dreapta, −1 = doar spre stânga. Caută cel mult `maxDist` eșantioane; dacă nu găsește, întoarce `pos`.
 */
export function nearestZero(chs, pos, maxDist, dir = 0) {
  const n = chs[0] ? chs[0].length : 0;
  if (!n) return pos;
  const mix = (i) => {
    let s = 0;
    for (const c of chs) s += c[i];
    return s;
  };
  const crossing = (i) => {
    if (i <= 0 || i >= n) return false;
    const x = mix(i - 1);
    const y = mix(i);
    return x === 0 || y === 0 || x < 0 !== y < 0;
  };
  const sides = dir > 0 ? [1] : dir < 0 ? [-1] : [1, -1];
  for (let d = 0; d <= maxDist; d++) {
    for (const s of sides) {
      const i = pos + s * d;
      if (crossing(i)) return i;
    }
  }
  return pos;
}

/**
 * Selecția [a, b) mutată la trecerile prin zero: capetele se mută spre interior (începutul spre dreapta,
 * sfârșitul spre stânga), cel mult `maxDist` eșantioane. Dacă selecția ar dispărea, capetele merg la cea mai
 * apropiată trecere, în orice parte.
 */
export function zeroSelection(chs, a, b, maxDist) {
  let na = nearestZero(chs, a, maxDist, +1);
  let nb = nearestZero(chs, b, maxDist, -1);
  if (nb <= na) {
    na = nearestZero(chs, a, maxDist, 0);
    nb = nearestZero(chs, b, maxDist, 0);
  }
  return nb > na ? [na, nb] : [a, b];
}
