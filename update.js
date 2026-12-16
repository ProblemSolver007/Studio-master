// Actualizarea programului (1.45), în procesul principal: întreabă GitHub care e ultima versiune, descarcă fișierul
// potrivit (AppImage, Flatpak sau arhiva de Windows) cu amprenta lui, o verifică (SHA-256) și îl instalează:
//  - AppImage: înlocuiește fișierul programului (același loc, deci și scurtătura din meniu rămâne) și repornește;
//  - Windows (arhiva zip): un mic script PowerShell așteaptă să se închidă programul, pune fișierele noi peste cele vechi
//    și îl pornește din nou;
//  - Flatpak (1.47): cere portalului Flatpak să aducă versiunea nouă din depozitul semnat (flatpakupdate.js) și repornește
//    în ea; dacă nu se poate (instalat altfel, refuzat, fără depozit), pune pachetul în Descărcări și spune comanda;
//  - altfel (pornit din sursă): deschide pagina versiunii.
// Programul iese pe internet doar când e întrebat (butonul de actualizare, sau la pornire, dacă e lăsat așa).
// Pentru teste: STUDIO_MASTER_UPDATE_API (adresa răspunsului „ultima versiune”, poate fi http://127.0.0.1),
// STUDIO_MASTER_UPDATE_NO_RELAUNCH=1 (nu repornește după instalare).

const { app, ipcMain, net, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const core = require('./updatecore.js');

const REPO = 'ProblemSolver007/Studio-master';
const API = `https://api.github.com/repos/${REPO}/releases/latest`;
const API_LIST = `https://api.github.com/repos/${REPO}/releases?per_page=30`;

function setupUpdate({ getWindow, tm, onBeforeExit }) {
  const testApi = process.env.STUDIO_MASTER_UPDATE_API || '';
  const local = !!testApi;
  let job = null;
  let ready = null; // {kind, path, version}
  const send = (m) => {
    const w = getWindow();
    if (w && !w.isDestroyed()) w.webContents.send('update:progress', m);
  };

  /** Cum e instalat programul: 'appimage' | 'flatpak' | 'windows' | 'none'. */
  function kindOf() {
    if (process.env.FLATPAK_ID || fs.existsSync('/.flatpak-info')) return 'flatpak';
    if (process.env.APPIMAGE && fs.existsSync(process.env.APPIMAGE)) return 'appimage';
    if (process.platform === 'win32' && app.isPackaged) return 'windows';
    return 'none';
  }

  ipcMain.handle('update:info', () => ({ version: app.getVersion(), kind: kindOf(), repo: REPO }));

  ipcMain.handle('update:check', async () => {
    const url = testApi || API;
    if (!core.allowedUrl(url, { local })) throw new Error(tm('Adresa actualizării nu e permisă.'));
    const res = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Studio-Master/${app.getVersion()}` } });
    if (res.status === 404) return { ok: false, error: 'none', current: app.getVersion() };
    if (!res.ok) throw new Error(tm('GitHub nu a răspuns (răspunsul serverului: {0}).').replace('{0}', String(res.status)));
    const info = core.readRelease(await res.json(), app.getVersion(), kindOf());
    if (info.ok && info.asset) {
      info.asset = { name: info.asset.file.name, size: info.asset.file.size, url: info.asset.file.browser_download_url, sha: info.asset.sha.browser_download_url };
    }
    return info;
  });

  async function fetchText(url) {
    if (!core.allowedUrl(url, { local })) throw new Error(tm('Adresa actualizării nu e permisă.'));
    const res = await net.fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(tm('Descărcarea nu a mers (răspunsul serverului: {0}).').replace('{0}', String(res.status)));
    return res.text();
  }

  /**
   * Versiunea de dinainte (1.47): cea publicată imediat înaintea ta pe GitHub. La Flatpak caută și commit-ul ei în
   * depozitul semnat (versions.json); dacă e acolo, întoarcerea e o comandă `flatpak update --commit`.
   */
  ipcMain.handle('update:previous', async () => {
    const url = testApi ? testApi.replace(/\/latest$/, '/releases') : API_LIST;
    if (!core.allowedUrl(url, { local })) throw new Error(tm('Adresa actualizării nu e permisă.'));
    const res = await net.fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Studio-Master/${app.getVersion()}` } });
    if (!res.ok) throw new Error(tm('GitHub nu a răspuns (răspunsul serverului: {0}).').replace('{0}', String(res.status)));
    const kind = kindOf();
    const info = core.readPrevious(await res.json(), app.getVersion(), kind);
    if (!info.ok) return info;
    if (info.asset) info.asset = { name: info.asset.file.name, size: info.asset.file.size, url: info.asset.file.browser_download_url, sha: info.asset.sha.browser_download_url, rollback: true };
    if (kind === 'flatpak') {
      try {
        const vurl = testApi ? testApi.replace(/\/latest$/, '/versions.json') : core.VERSIONS_URL;
        const commit = core.readVersions(JSON.parse(await fetchText(vurl)))[info.version];
        if (commit) info.command = core.flatpakCommands.back(commit);
      } catch {
        /* fără depozit: rămâne pachetul vechi */
      }
      if (!info.command && !info.asset) return { ok: false, error: 'none', current: info.current };
    }
    return info;
  });

  /** Descarcă fișierul versiunii noi și îi verifică amprenta. */
  ipcMain.handle('update:download', async (_e, asset) => {
    if (job) throw new Error(tm('Se descarcă deja o actualizare.'));
    if (!asset || !core.allowedUrl(asset.url, { local }) || !core.allowedUrl(asset.sha, { local })) throw new Error(tm('Adresa actualizării nu e permisă.'));
    const name = path.basename(String(asset.name || ''));
    if (!Object.values(core.PATTERNS).some((re) => re.test(name))) throw new Error(tm('Fișierul actualizării nu e cel așteptat.'));
    const want = core.parseSha(await fetchText(asset.sha));
    if (!want) throw new Error(tm('Amprenta actualizării lipsește.'));
    const dir = path.join(app.getPath('userData'), 'actualizari');
    await fsp.mkdir(dir, { recursive: true });
    const final = path.join(dir, name);
    const part = `${final}.part`;
    const ctrl = new AbortController();
    job = { abort: () => ctrl.abort() };
    let fh = null;
    try {
      const res = await net.fetch(asset.url, { signal: ctrl.signal, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(tm('Descărcarea nu a mers (răspunsul serverului: {0}).').replace('{0}', String(res.status)));
      const total = Number(res.headers.get('content-length')) || Number(asset.size) || 0;
      fh = await fsp.open(part, 'w');
      const hash = crypto.createHash('sha256');
      const reader = res.body.getReader();
      let done = 0;
      let last = 0;
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        const b = Buffer.from(value.buffer, value.byteOffset, value.byteLength);
        hash.update(b);
        await fh.write(b);
        done += b.length;
        const now = Date.now();
        if (now - last > 200) {
          last = now;
          send({ done, total });
        }
      }
      await fh.close();
      fh = null;
      if (hash.digest('hex') !== want) throw new Error(tm('Fișierul descărcat nu e cel bun (amprenta nu se potrivește). Încearcă din nou.'));
      await fsp.rename(part, final);
      send({ done, total, finished: true });
      ready = { path: final, name, version: asset.version || null, rollback: !!asset.rollback };
      return { path: final, size: done };
    } catch (e) {
      if (fh) await fh.close().catch(() => {});
      await fsp.rm(part, { force: true }).catch(() => {});
      if (ctrl.signal.aborted) return null;
      throw e;
    } finally {
      job = null;
    }
  });

  /**
   * Flatpak (1.47): actualizarea prin portal, fără comenzi. Întoarce {done:'restart'|'installed', version} sau
   * {fallback: motivul} (atunci interfața merge pe drumul vechi: pachetul în Descărcări și comanda).
   */
  ipcMain.handle('update:flatpak', async (_e, version) => {
    if (kindOf() !== 'flatpak') return { fallback: 'nu e Flatpak' };
    const fu = require('./flatpakupdate.js');
    const want = String(version || '');
    const enough = (v) => !!v && !core.isNewer(want, v); // instalată ≥ cea cerută
    const noRelaunch = process.env.STUDIO_MASTER_UPDATE_NO_RELAUNCH === '1';
    try {
      let latest = await fu.latestVersion();
      if (!enough(latest)) {
        send({ flatpak: true, percent: 0 });
        const st = await fu.portalUpdate({ onProgress: (percent) => send({ flatpak: true, percent }) });
        latest = await fu.latestVersion();
        if (st === 'empty' && !enough(latest)) return { fallback: tm('depozitul Flatpak nu are încă versiunea nouă') };
        if (latest && !enough(latest)) return { fallback: tm('depozitul Flatpak a dat versiunea {0}').replace('{0}', latest) };
      }
      send({ flatpak: true, percent: 100, finished: true });
      if (noRelaunch) return { done: 'restart', version: latest || want };
      try {
        await fu.relaunchLatest();
      } catch {
        // n-a pornit versiunea nouă: programul rămâne deschis ca înainte (și întreabă de modificările nesalvate)
        return { done: 'installed', version: latest || want };
      }
      // 1.48: abia după ce noua versiune a pornit se închide fără întrebări (înainte, o repornire eșuată lăsa
      // programul fără întrebarea despre modificările nesalvate)
      if (onBeforeExit) onBeforeExit();
      setTimeout(() => app.exit(0), 300);
      return { done: 'restart', version: latest || want };
    } catch (e) {
      return { fallback: (e && e.message) || String(e) };
    }
  });

  ipcMain.handle('update:cancel', () => {
    if (job) job.abort();
  });

  /** Instalează ce s-a descărcat. Întoarce ce s-a făcut: {done: 'restart' | 'flatpak' | 'page', …}. */
  ipcMain.handle('update:install', async () => {
    if (!ready || !fs.existsSync(ready.path)) throw new Error(tm('Actualizarea nu e descărcată.'));
    const kind = kindOf();
    const noRelaunch = process.env.STUDIO_MASTER_UPDATE_NO_RELAUNCH === '1';
    if (kind === 'appimage' && /\.AppImage$/.test(ready.name)) {
      const target = process.env.APPIMAGE;
      const tmp = path.join(path.dirname(target), `.${path.basename(target)}.nou`);
      try {
        await fsp.copyFile(ready.path, tmp);
        await fsp.chmod(tmp, 0o755);
        await fsp.rename(tmp, target); // același loc: Gear Lever și meniul găsesc programul nou
      } catch (e) {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        throw new Error(tm('Nu pot scrie în folderul programului ({0}). Mută programul într-un folder al tău și încearcă din nou.').replace('{0}', path.dirname(target)));
      }
      await fsp.rm(ready.path, { force: true }).catch(() => {});
      ready = null;
      if (!noRelaunch) {
        if (onBeforeExit) onBeforeExit();
        app.relaunch({ execPath: target, args: process.argv.slice(1) });
        setTimeout(() => app.exit(0), 300);
      }
      return { done: 'restart', path: target };
    }
    if (kind === 'windows' && /\.zip$/.test(ready.name)) {
      const dest = path.dirname(process.execPath);
      try {
        await fsp.access(dest, fs.constants.W_OK);
      } catch {
        throw new Error(tm('Nu pot scrie în folderul programului ({0}). Mută programul într-un folder al tău și încearcă din nou.').replace('{0}', dest));
      }
      const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
      const exe = process.execPath;
      const ps1 = path.join(os.tmpdir(), `studio-master-actualizare-${Date.now()}.ps1`);
      const script = [
        "$ErrorActionPreference = 'Stop'",
        `try { Wait-Process -Id ${process.pid} -Timeout 90 } catch {}`,
        'Start-Sleep -Milliseconds 700',
        `$tmp = Join-Path $env:TEMP ('studio-master-nou-' + [guid]::NewGuid())`,
        `Expand-Archive -LiteralPath ${q(ready.path)} -DestinationPath $tmp -Force`,
        "$src = Join-Path $tmp 'Studio Master'",
        "if (-not (Test-Path $src)) { $src = $tmp }",
        `Copy-Item -Path (Join-Path $src '*') -Destination ${q(dest)} -Recurse -Force`,
        'Remove-Item -LiteralPath $tmp -Recurse -Force',
        `Remove-Item -LiteralPath ${q(ready.path)} -Force`,
        noRelaunch ? '' : `Start-Process -FilePath ${q(exe)}`,
        `Remove-Item -LiteralPath ${q(ps1)} -Force`,
      ].join('\r\n');
      await fsp.writeFile(ps1, script, 'utf8');
      const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', ps1], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      ready = null;
      if (onBeforeExit) onBeforeExit();
      setTimeout(() => app.exit(0), 300);
      return { done: 'restart', path: exe };
    }
    if (kind === 'flatpak' && /\.flatpak$/.test(ready.name)) {
      const dir = app.getPath('downloads');
      const out = path.join(dir, ready.name);
      await fsp.copyFile(ready.path, out);
      await fsp.rm(ready.path, { force: true }).catch(() => {});
      const back = ready.rollback;
      ready = null;
      // înapoi la un pachet din afara depozitului semnat: întâi dezinstalarea (setările și fișierele rămân)
      return { done: 'flatpak', path: out, rollback: back, command: back ? core.flatpakCommands.backBundle(out) : `flatpak install --user -y "${out}"` };
    }
    return { done: 'page' };
  });

  ipcMain.handle('update:openPage', (_e, url) => {
    const u = String(url || `https://github.com/${REPO}/releases/latest`);
    if (!core.allowedUrl(u)) return false;
    shell.openExternal(u);
    return true;
  });

  ipcMain.handle('update:showFile', (_e, p) => {
    const dir = app.getPath('downloads');
    const f = path.resolve(String(p || ''));
    if (path.dirname(f) !== path.resolve(dir)) return false;
    shell.showItemInFolder(f);
    return true;
  });
}

module.exports = { setupUpdate };
