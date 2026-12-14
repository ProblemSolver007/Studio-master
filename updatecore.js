// Actualizarea programului (1.45): partea fără Electron (testată în tests/update.test.mjs). Versiunile, alegerea
// fișierului potrivit dintr-o versiune de pe GitHub (Releases), amprenta SHA-256 și adresele de unde e voie să descarce.

/** „v1.45.0” / „1.45.0” → [1, 45, 0], sau null. */
function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

/** true dacă `latest` e mai nouă decât `current`. */
function isNewer(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

// felul programului instalat → numele fișierului din versiune
const PATTERNS = {
  appimage: /^Studio-Master-\d+\.\d+\.\d+-x86_64\.AppImage$/,
  flatpak: /^Studio-Master-\d+\.\d+\.\d+-x86_64\.flatpak$/,
  windows: /^Studio-Master-\d+\.\d+\.\d+-Windows-x64\.zip$/,
};

/** Fișierul pentru felul `kind` și amprenta lui (`<nume>.sha256`), sau null. */
function pickAsset(assets, kind) {
  const re = PATTERNS[kind];
  if (!re || !Array.isArray(assets)) return null;
  const file = assets.find((a) => a && re.test(a.name));
  if (!file) return null;
  const sha = assets.find((a) => a && a.name === `${file.name}.sha256`);
  return sha ? { file, sha } : null;
}

/** Amprenta dintr-un fișier `.sha256` („<64 de cifre hex>  <nume>”), sau null. */
function parseSha(text) {
  const m = /^\s*([0-9a-fA-F]{64})\b/.exec(String(text || ''));
  return m ? m[1].toLowerCase() : null;
}

/** Descarcă doar prin HTTPS, de pe GitHub (sau, la teste, de pe calculatorul local). */
function allowedUrl(url, { local = false } = {}) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (local && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
  if (u.protocol !== 'https:') return false;
  return u.hostname === 'github.com' || u.hostname === 'api.github.com' || u.hostname.endsWith('.githubusercontent.com');
}

/** Ce spune versiunea nouă (textul de pe GitHub), scurtat și fără marcaje Markdown grele. */
function notesOf(body, max = 1200) {
  let t = String(body || '').replace(/\r/g, '');
  t = t.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/`/g, '');
  t = t.replace(/\n{3,}/g, '\n\n').trim();
  return t.length > max ? `${t.slice(0, max).trim()}…` : t;
}

/** Răspunsul GitHub pentru ultima versiune → ce ne trebuie. */
function readRelease(json, current, kind) {
  const latest = json && (json.tag_name || json.name);
  const v = parseVersion(latest);
  if (!v) return { ok: false, error: 'no-version' };
  const version = v.join('.');
  return {
    ok: true,
    version,
    current,
    newer: isNewer(version, current),
    notes: notesOf(json.body),
    page: json.html_url || null,
    asset: pickAsset(json.assets, kind),
    kind,
  };
}

module.exports = { parseVersion, isNewer, pickAsset, parseSha, allowedUrl, notesOf, readRelease, PATTERNS };
