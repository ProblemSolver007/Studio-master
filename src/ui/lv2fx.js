// Pluginurile LV2 găsite pe calculator, puse printre efectele programului (1.36): la pornire (în spate) gazda
// spune ce pluginuri sunt; cele care merg devin efecte (src/audio/fx/lv2.js) și intră în EFFECTS / EFFECT_BY_ID
// (meniul și fila „Efecte”, favoritele, procesarea în serie) și în TRACK_FX (efectele pe pistă din Multitrack).
// „Caută din nou” le scoate pe cele vechi și le pune pe cele găsite acum.

import { EFFECTS, EFFECT_BY_ID } from '../audio/fx/index.js';
import { TRACK_FX } from '../audio/trackfx.js';
import { lv2Effect, lv2Usable, lv2Kind, isLv2 } from '../audio/fx/lv2.js';
import { lv2List, lv2Run, lv2Available, lv2Presets } from './lv2client.js';
import { getSettings, setSettings } from '../settings.js';

export class Lv2Plugins {
  /** `groupOf(plugin, kind)` → grupul efectului (după varianta aleasă pentru meniu); `onChange()` după o căutare. */
  constructor({ groupOf = null, onChange = () => {} } = {}) {
    this.groupOf = groupOf;
    this.onChange = onChange;
    this.plugins = []; // tot ce a găsit gazda
    this.effects = []; // cele care merg, ca efecte
    this.unusable = []; // [{plugin, why}]
    this.path = '';
    this.error = null;
    this.available = lv2Available();
    this.ready = this.available ? this.scan(false) : Promise.resolve(this);
  }

  /** Caută pluginurile (din nou, cu `rescan`) și le pune printre efecte. */
  async scan(rescan = true) {
    try {
      const r = await lv2List({ rescan });
      this.plugins = r.plugins || [];
      this.path = r.path || '';
      this.error = null;
    } catch (e) {
      this.plugins = [];
      this.error = String((e && e.message) || e);
    }
    this.install();
    this.onChange(this);
    return this;
  }

  install() {
    // scoate efectele LV2 de dinainte
    for (const arr of [EFFECTS, TRACK_FX])
      for (let i = arr.length - 1; i >= 0; i--) if (isLv2(arr[i].id)) arr.splice(i, 1);
    for (const k of Object.keys(EFFECT_BY_ID)) if (isLv2(k)) delete EFFECT_BY_ID[k];
    this.effects = [];
    this.unusable = [];
    const seen = new Set();
    for (const p of [...this.plugins].sort((a, b) => a.name.localeCompare(b.name))) {
      if (seen.has(p.uri)) continue;
      seen.add(p.uri);
      const u = lv2Usable(p);
      if (!u.ok) {
        this.unusable.push({ plugin: p, why: u.why });
        continue;
      }
      const kind = lv2Kind(p);
      const fx = lv2Effect(p, lv2Run, { group: this.groupOf ? this.groupOf(p, kind) : undefined, loadPresets: lv2Presets });
      this.effects.push(fx);
      EFFECTS.push(fx);
      EFFECT_BY_ID[fx.id] = fx;
      TRACK_FX.push(fx); // nu schimbă durata, nu cere profil: merg și pe pistă
    }
  }

  byId(id) {
    return this.effects.find((f) => f.id === id) || null;
  }

  // ---- stelele (pluginurile folosite des; în setări, după URI)
  stars() {
    return new Set(((getSettings().lv2 || {}).stars || []).filter((u) => typeof u === 'string'));
  }

  isStarred(uri) {
    return this.stars().has(uri);
  }

  toggleStar(uri) {
    const s = this.stars();
    if (s.has(uri)) s.delete(uri);
    else s.add(uri);
    setSettings({ lv2: { ...(getSettings().lv2 || {}), stars: [...s] } });
    this.onChange(this);
    return s.has(uri);
  }

  /** Efectele cu stea (în ordinea numelui). */
  starred() {
    const s = this.stars();
    return this.effects.filter((f) => s.has(f.lv2.uri));
  }
}
