// Butonul de actualizare (1.45, varianta A aleasă de proprietar): în bara de sus, lângă Setări. Un punct colorat apare
// când e o versiune nouă. O dată pe săptămână (dacă nu e oprit din Setări) programul întreabă singur GitHub și, dacă e
// o versiune nouă, te întreabă dacă vrei s-o instalezi. Descărcarea, verificarea și instalarea le face procesul
// principal (update.js). În browser (doar la teste) totul trece prin `window.__updateStub`.

import { h, modal, toast } from './dom.js';
import { _t } from '../i18n.js';
import { getSettings, setSettings } from '../settings.js';

const WEEK = 7 * 24 * 3600 * 1000;
const studio = typeof window !== 'undefined' ? window.studio : undefined;
const stub = () => (typeof window !== 'undefined' ? window.__updateStub : null);
const api = () => stub() || (studio && studio.updateCheck ? studio : null);
const listeners = new Set();
if (studio && studio.onUpdateProgress) studio.onUpdateProgress((m) => listeners.forEach((f) => f(m)));

export const updateAvailable = () => !!api();
const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0);

/** Setările actualizării: {auto (implicit da), last (ultima verificare, ms), skip (versiune sărită)}. */
export const updateSettings = () => ({ auto: true, last: 0, skip: null, ...(getSettings().update || {}) });
const saveUpd = (patch) => setSettings({ update: { ...updateSettings(), ...patch } });

/** E timpul pentru verificarea săptămânală? (funcție pură, testată) */
export function dueWeekly(s, now = Date.now()) {
  return !!s.auto && (!s.last || now - s.last >= WEEK || now < s.last);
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

  /** La pornire: verificarea săptămânală, fără să deranjeze dacă nu e nimic nou sau nu e internet. */
  startup(delay = 6000) {
    if (!updateAvailable()) return;
    setTimeout(() => {
      if (!dueWeekly(updateSettings())) return;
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
    this.info = info;
    const fresh = info && info.ok && info.newer;
    this.setDot(fresh);
    if (!fresh) {
      if (!auto) toast(info && info.ok ? _t('Ai ultima versiune ({0}).', info.current) : _t('Pe GitHub nu e încă nicio versiune publicată.'));
      return info;
    }
    if (auto && updateSettings().skip === info.version) return info;
    await this.dialog(info, { auto });
    return info;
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
    const noAsset = !info.asset;
    const msg = h('p', { class: 'small muted', 'data-role': 'upd-msg' }, noAsset ? _t('Pentru felul în care e instalat programul nu e un fișier potrivit; deschid pagina versiunii.') : _t('De pe GitHub, pagina programului. Fișierul e verificat (amprenta SHA-256) înainte de instalare.'));
    const body = h(
      'div',
      { class: 'upd-body', 'data-role': 'upd-dialog' },
      h('p', { class: 'upd-title' }, h('b', {}, _t('Versiunea {0} e gata de instalat.', info.version)), ' ', _t('Tu ai {0}.', info.current)),
      msg,
      notes,
      prog,
    );
    const fill = bar.firstChild;
    const onProg = (m) => {
      if (!m.total) return;
      const f = Math.max(0, Math.min(1, m.done / m.total));
      fill.style.width = `${(f * 100).toFixed(1)}%`;
      this.progText.textContent = m.finished ? _t('Descărcat. Verific și instalez…') : _t('Se descarcă: {0} MB din {1} MB', mb(m.done), mb(m.total));
    };
    let downloading = false;
    const res = await modal({
      title: _t('Actualizare'),
      body,
      className: 'upd-modal',
      buttons: [
        auto ? { label: _t('Sari peste versiunea asta'), value: 'skip', role: 'upd-skip', left: true } : null,
        { label: _t('Mai târziu'), value: null, role: 'upd-later' },
        {
          label: noAsset ? _t('Deschide pagina') : _t('Actualizează acum'),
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
    listeners.add(onProg);
    try {
      const got = await a.updateDownload({ ...info.asset, version: info.version }, onProg);
      if (!got) return false;
      const r = await a.updateInstall();
      if (r && r.done === 'flatpak') {
        prog.hidden = true;
        msg.replaceChildren(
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
