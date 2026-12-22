// Calea unde se salvează un fișier ales în fereastra „Salvează” (1.51).
// În Flatpak, un fișier dintr-un folder la care programul n-are acces vine printr-un „portal”, cu o cale ascunsă
// (/run/user/1000/doc/…/nume.wav). Acolo se poate scrie DOAR fișierul ales, exact cu numele lui: orice alt nume din
// folderul acela e o copie de lucru care dispare la închidere (fișierul „nu se salvează deloc”).
'use strict';

function isPortalPath(p) {
  return /^\/run\/(user\/\d+|flatpak)\/doc\//.test(String(p || ''));
}

/** Calea finală: cu terminația potrivită (dacă lipsește), dar niciodată schimbată când vine printr-un portal. */
function finalSavePath(p, exts) {
  const s = String(p);
  if (isPortalPath(s)) return s;
  if (exts.some((e) => s.toLowerCase().endsWith(`.${e}`))) return s;
  return `${s}.${exts[0]}`;
}

module.exports = { isPortalPath, finalSavePath };
