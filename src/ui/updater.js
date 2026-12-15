// Butonul de actualizare (1.45, varianta A aleasă de proprietar): în bara de sus, lângă Setări. Un punct colorat apare
// când e o versiune nouă. De la 1.47, la fiecare pornire (dacă nu e oprit din Setări) programul întreabă singur GitHub
// și, dacă e o versiune nouă, anunță și te întreabă dacă vrei s-o instalezi. Descărcarea, verificarea și instalarea le face procesul
// principal (update.js). În browser (doar la teste) totul trece prin `window.__updateStub`.

import { h, modal, toast } from './dom.js';
import { _t } from '../i18n.js';
import { getSettings, setSettings } from '../settings.js';

const studio = typeof window !== 'undefined' ? window.studio : undefined;
const stub = () => (typeof window !== 'undefined' ? window.__updateStub : null);
const api = () => stub() || (studio && studio.updateCheck ? studio : null);
const listeners = new Set();
if (studio && studio.onUpdateProgress) studio.onUpdateProgress((m) => listeners.forEach((f) => f(m)));

export const updateAvailable = () => !!api();
const FLATPAK_RESUME = 'flatpak mask --user --remove ro.oni.StudioMaster && flatpak update --user -y ro.oni.StudioMaster';
const vnum = (v) => (/^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '')) || []).slice(1).map(Number);
/** a > b (versiuni x.y.z) */
export function newerThan(a, b) {
  const x = vnum(a);
  const y = vnum(b);
  if (x.length !== 3 || y.length !== 3) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

/** Setările actualizării: {auto (implicit da), last (ultima verificare, ms), skip (versiune sărită), masked (Flatpak:
 * versiunea la care te-ai întors, cu actualizările Flatpak oprite)}. */
export const updateSettings = () => ({ auto: true, last: 0, skip: null, masked: null, ...(getSettings().update || {}) });
const saveUpd = (patch) => setSettings({ update: { ...updateSettings(), ...patch } });

/** Verifică la pornire? (1.47: la fiecare pornire, cât timp nu e oprită din Setări; funcție pură, testată) */
export function dueAtStart(s) {
  return !!(s && s.auto);
}

export class Updater {
  constructor(app) {
    this.app = app;
    this.info = null; // ultimul răspuns de la GitHub
    this.btn = null;
    this.busy = false;
  }

  /** Butonul din bara de sus (ascuns când programul nu se poate actualiza, de ex. în browser). */
  button(makeBtn) {
    this.btn = makeBtn();
    this.btn.style.position = 'relative';
    this.dot = h('span', { class: 'upd-dot', hidden: true, 'aria-hidden': 'true' });
    this.btn.append(this.dot);
    this.btn.hidden = !updateAvailable();
    return this.btn;
  }

  setDot(on) {
    if (this.dot) this.dot.hidden = !on;
    if (this.btn) this.btn.classList.toggle('has-update', !!on);
  }

  /** La pornire: verificarea, fără să deranjeze dacă nu e nimic nou sau nu e internet. */
  startup(delay = 3000) {
    if (!updateAvailable()) return;
    setTimeout(() => {
      if (!dueAtStart(updateSettings())) return;
      this.check({ auto: true }).catch(() => {});
    }, delay);
  }

  async check({ auto = false } = {}) {
    if (this.busy) return null;
    const a = api();
    if (!a) return null;
    this.busy = true;
    let info;
    try {
      info = await a.updateCheck();
    } catch (e) {
      if (!auto) toast(_t('Nu pot afla dacă e o versiune nouă: {0}', (e && e.message) || e), 'error', 6000);
      return null;
    } finally {
      this.busy = false;
    }
    saveUpd({ last: Date.now() });
    if (info && info.current && updateSettings().masked && newerThan(info.current, updateSettings().masked)) saveUpd({ masked: null });
    this.info = info;
    const fresh = info && info.ok && info.newer;
    this.setDot(fresh);
    if (!fresh) {
      if (!auto) toast(info && info.ok ? _t('Ai ultima versiune ({0}).', info.current) : _t('Pe GitHub nu e încă nicio versiune publicată.'));
      return info;
    }
    if (auto && updateSettings().skip === info.version) return info;
    if (auto && this.showing) return info; // fereastra e deja deschisă (de ex. apăsat butonul înainte de verificarea de la pornire)
    await this.dialog(info, { auto });
    return info;
  }

  /** Versiunea de dinainte (1.47), de pe GitHub; ținută minte cât merge programul. null = nu pot întreba acum. */
  async previous() {
    const a = api();
    if (!a || !a.updatePrevious) return null;
    if (this.prev) return this.prev;
    try {
      const p = await a.updatePrevious();
      if (p) this.prev = p;
      return p;
    } catch {
      return null;
    }
  }

  /** „Întoarce-te la …”: aceeași fereastră, cu alte texte. */
  rollback(prev) {
    if (!prev || !prev.ok) return null;
    return this.dialog({ ...prev, rollback: true });
  }

  /** Butonul: dacă știm deja de o versiune nouă, fereastra; altfel întreabă acum. */
  async open() {
    if (this.info && this.info.ok && this.info.newer) return this.dialog(this.info);
    return this.check();
  }

  /** Fereastra „Actualizare”: ce e nou, apoi descărcarea, verificarea și instalarea. */
  async dialog(info, { auto = false } = {}) {
    const a = api();
    const bar = h('div', { class: 'upd-bar' }, h('div', { class: 'upd-fill', 'data-role': 'upd-fill' }));
    const prog = h('div', { class: 'upd-prog', hidden: true }, (this.progText = h('div', { class: 'small muted', 'data-role': 'upd-progress' }, '')), bar);
    const notes = info.notes
      ? h('div', { class: 'upd-notes', 'data-role': 'upd-notes' }, h('b', { class: 'small' }, _t('Ce e nou')), h('pre', { class: 'small' }, info.notes))
      : null;
    const back = !!info.rollback;
    const viaFlatpak = info.kind === 'flatpak' && !!(a && a.updateFlatpak) && !back;
    const noAsset = !info.asset && !viaFlatpak && !(back && info.command);
    const keep = _t('Setările și fișierele tale rămân. Nu te mai anunță de {0}; o poți lua înapoi oricând cu „Caută o versiune nouă”.', info.current);
    const msg = h(
      'p',
      { class: 'small muted', 'data-role': 'upd-msg' },
      back
        ? info.kind === 'flatpak'
          ? `${_t('Flatpak nu lasă un program să coboare singur: îți dau o comandă de lipit în Konsole.')} ${keep}`
          : `${_t('Programul descarcă {0} de pe GitHub și se repornește.', info.version)} ${keep}`
        : noAsset
          ? _t('Pentru felul în care e instalat programul nu e un fișier potrivit; deschid pagina versiunii.')
          : viaFlatpak
            ? _t('Din depozitul Flatpak al programului (semnat). Prima dată sistemul te poate întreba dacă programul are voie să se actualizeze singur.')
            : _t('De pe GitHub, pagina programului. Fișierul e verificat (amprenta SHA-256) înainte de instalare.'),
    );
    const body = h(
      'div',
      { class: 'upd-body', 'data-role': 'upd-dialog' },
      back
        ? h('p', { class: 'upd-title' }, h('b', {}, _t('Te întorci la {0}?', info.version)), ' ', _t('Tu ai {0}.', info.current))
        : h('p', { class: 'upd-title' }, h('b', {}, _t('Versiunea {0} e gata de instalat.', info.version)), ' ', _t('Tu ai {0}.', info.current)),
      msg,
      back ? null : notes,
      prog,
    );
    const fill = bar.firstChild;
    const onProg = (m) => {
      if (m.flatpak) {
        const p = Math.max(0, Math.min(100, Math.round(m.percent || 0)));
        fill.style.width = `${p}%`;
        this.progText.textContent = m.finished ? _t('Instalat. Repornesc programul…') : _t('Flatpak aduce versiunea nouă: {0}%', p);
        return;
      }
      if (!m.total) return;
      const f = Math.max(0, Math.min(1, m.done / m.total));
      fill.style.width = `${(f * 100).toFixed(1)}%`;
      this.progText.textContent = m.finished ? _t('Descărcat. Verific și instalez…') : _t('Se descarcă: {0} MB din {1} MB', mb(m.done), mb(m.total));
    };
    let downloading = false;
    this.showing = true;
    const res = await modal({
      title: back ? _t('Întoarcerea la versiunea de dinainte') : _t('Actualizare'),
      body,
      className: 'upd-modal',
      buttons: [
        auto && !back ? { label: _t('Sari peste versiunea asta'), value: 'skip', role: 'upd-skip', left: true } : null,
        { label: back ? _t('Renunță') : _t('Mai târziu'), value: null, role: 'upd-later' },
        {
          label: noAsset ? _t('Deschide pagina') : back ? _t('Întoarce-te') : _t('Actualizează acum'),
          primary: true,
          role: 'upd-go',
          action: async (el, close) => {
            if (noAsset) {
              a.updateOpenPage(info.page);
              return close('go');
            }
            el.disabled = true;
            downloading = true;
            try {
              if (await this.install(info, { prog, msg, onProg })) close('go');
            } finally {
              downloading = false;
              el.disabled = false;
            }
          },
        },
      ].filter(Boolean),
      onClose: () => {
        if (downloading && a.updateCancel) a.updateCancel(); // „Mai târziu” / Esc în timpul descărcării o oprește
      },
    });
    this.showing = false;
    if (res === 'skip') saveUpd({ skip: info.version });
    return res;
  }

  /** Descarcă, verifică și instalează. Întoarce true când fereastra se poate închide. */
  async install(info, { prog, msg, onProg }) {
    const a = api();
    // modificările nesalvate: întâi salvarea (programul se repornește)
    if (this.app && this.app.isDirty && this.app.isDirty()) {
      msg.textContent = _t('Ai modificări nesalvate. Salvează-le întâi, apoi apasă din nou „Actualizează acum”.');
      msg.classList.add('upd-warn');
      return false;
    }
    prog.hidden = false;
    msg.classList.remove('upd-warn');
    const st = stub(); // la teste, progresul vine din înlocuitor
    if (st && st.onUpdateProgress && !st.wired) {
      st.wired = true;
      st.onUpdateProgress((m) => listeners.forEach((f) => f(m)));
    }
    listeners.add(onProg);
    let why = null;
    const cmdBox = (text, command) => {
      prog.hidden = true;
      msg.classList.remove('upd-warn');
      msg.replaceChildren(text, h('code', { class: 'upd-cmd', 'data-role': 'upd-cmd' }, command));
      return false;
    };
    try {
      if (info.rollback) {
        // nu mai anunța versiunea pe care o lași (butonul „Caută o versiune nouă” o găsește oricând)
        saveUpd({ skip: info.current });
        if (info.kind === 'flatpak' && info.command) {
          saveUpd({ masked: info.version }); // comanda oprește actualizările Flatpak, ca să nu revină singur
          return cmdBox(_t('Scrie în Konsole (programul poate rămâne deschis), apoi pornește-l din nou:'), info.command);
        }
      } else if (info.kind === 'flatpak' && updateSettings().masked) {
        // te-ai întors cândva la o versiune veche: actualizările Flatpak sunt oprite până le pornești tu
        return cmdBox(_t('Când te-ai întors la versiunea veche, actualizările Flatpak au fost oprite. Ca să le pornești din nou și să iei versiunea {0}, scrie în Konsole:', info.version), FLATPAK_RESUME);
      } else if (info.kind === 'flatpak' && a.updateFlatpak) {
        // Flatpak (1.47): întâi fără comenzi, prin portal; dacă nu merge, pachetul în Descărcări și comanda
        const f = await a.updateFlatpak(info.version);
        if (f && f.done === 'restart') {
          this.progText.textContent = _t('Gata. Programul se repornește cu versiunea {0}…', f.version || info.version);
          return false;
        }
        if (f && f.done === 'installed') {
          prog.hidden = true;
          msg.textContent = _t('Versiunea {0} e instalată. Închide programul și pornește-l din nou.', f.version || info.version);
          return false;
        }
        why = (f && f.fallback) || '?';
        if (!info.asset) {
          prog.hidden = true;
          msg.textContent = _t('Actualizarea prin Flatpak nu a mers ({0}). Deschid pagina versiunii.', why);
          msg.classList.add('upd-warn');
          a.updateOpenPage(info.page);
          return false;
        }
        prog.querySelector('[data-role="upd-fill"]').style.width = '0%';
      }
      const got = await a.updateDownload({ ...info.asset, version: info.version }, onProg);
      if (!got) return false;
      const r = await a.updateInstall();
      if (r && r.done === 'flatpak' && r.rollback) {
        if (a.updateShowFile) a.updateShowFile(r.path);
        return cmdBox(_t('Pachetul {0} e în Descărcări. Închide programul, apoi scrie în Konsole:', info.version), r.command);
      }
      if (r && r.done === 'flatpak') {
        prog.hidden = true;
        msg.replaceChildren(
          why ? h('span', { 'data-role': 'upd-why' }, _t('Actualizarea singură prin Flatpak nu a mers ({0}).', why), ' ') : '',
          _t('Pachetul nou e în Descărcări. Ca să-l instalezi, scrie în Konsole:'),
          h('code', { class: 'upd-cmd', 'data-role': 'upd-cmd' }, r.command),
        );
        if (a.updateShowFile) a.updateShowFile(r.path);
        return false;
      }
      if (r && r.done === 'page') {
        a.updateOpenPage(info.page);
        return true;
      }
      this.progText.textContent = _t('Gata. Programul se repornește cu versiunea {0}…', info.version);
      return false;
    } catch (e) {
      prog.hidden = true;
      msg.textContent = _t('Actualizarea nu a mers: {0}', (e && e.message) || e);
      msg.classList.add('upd-warn');
      return false;
    } finally {
      listeners.delete(onProg);
    }
  }
}
