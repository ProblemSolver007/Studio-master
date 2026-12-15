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

// depozitul Flatpak (1.47) și lista lui de versiuni stau pe GitHub Pages
const PAGES_HOST = 'problemsolver007.github.io';
const VERSIONS_URL = `https://${PAGES_HOST}/Studio-master/versions.json`;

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
  return u.hostname === 'github.com' || u.hostname === 'api.github.com' || u.hostname.endsWith('.githubusercontent.com') || u.hostname === PAGES_HOST;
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

// ---------- întoarcerea la versiunea de dinainte (1.47) ----------

// de la 1.45 încolo versiunile au butonul de actualizare: din ele te poți întoarce oricând la cea nouă
const MIN_BACK = '1.45.0';
const FLATPAK_ID = 'ro.oni.StudioMaster';

/**
 * Din lista versiunilor de pe GitHub, cea publicată imediat înaintea versiunii tale (cel puțin MIN_BACK), cu fișierul
 * potrivit (la Flatpak ajunge și fără fișier, dacă e în depozit). {ok, version, current, date, page, asset, kind}.
 */
function readPrevious(list, current, kind) {
  if (!Array.isArray(list)) return { ok: false, error: 'no-list', current };
  const all = list
    .filter((r) => r && !r.draft && !r.prerelease)
    .map((r) => ({ r, v: parseVersion(r.tag_name || r.name) }))
    .filter((x) => x.v)
    .map((x) => ({ ...x, s: x.v.join('.'), asset: pickAsset(x.r.assets, kind) }))
    .filter((x) => isNewer(current, x.s) && !isNewer(MIN_BACK, x.s))
    .filter((x) => x.asset || kind === 'flatpak')
    .sort((a, b) => (isNewer(a.s, b.s) ? -1 : isNewer(b.s, a.s) ? 1 : 0));
  if (!all.length) return { ok: false, error: 'none', current };
  const x = all[0];
  return { ok: true, version: x.s, current, date: x.r.published_at || null, page: x.r.html_url || null, asset: x.asset, kind };
}

/** versions.json din depozitul Flatpak ({"1.47.0": "<commit>"}) → doar intrările curate. */
function readVersions(json) {
  const out = {};
  if (!json || typeof json !== 'object') return out;
  for (const [v, c] of Object.entries(json)) if (parseVersion(v) && /^[0-9a-f]{64}$/.test(String(c))) out[parseVersion(v).join('.')] = String(c);
  return out;
}

/** Comenzile Flatpak (un program din Flatpak nu poate coborî singur): înapoi la un commit din depozit, înapoi la un
 * pachet vechi (din afara depozitului) și pornirea din nou a actualizărilor. */
const flatpakCommands = {
  back: (commit) => {
    if (!/^[0-9a-f]{64}$/.test(String(commit))) throw new Error('commit greșit');
    return `flatpak update --user -y --commit=${commit} ${FLATPAK_ID} && flatpak mask --user ${FLATPAK_ID}`;
  },
  backBundle: (file) => {
    if (/["$`\\\n]/.test(String(file))) throw new Error('nume de fișier ciudat');
    return `flatpak uninstall --user -y ${FLATPAK_ID} && flatpak install --user -y "${file}"`;
  },
  resume: () => `flatpak mask --user --remove ${FLATPAK_ID} && flatpak update --user -y ${FLATPAK_ID}`,
};

module.exports = { parseVersion, isNewer, pickAsset, parseSha, allowedUrl, notesOf, readRelease, readPrevious, readVersions, flatpakCommands, PATTERNS, MIN_BACK, VERSIONS_URL, PAGES_HOST };
