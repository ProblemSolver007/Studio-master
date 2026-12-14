// Legătura cu gazda pluginurilor LV2 (1.36): prin `window.studio` (programul instalat, lv2.js) sau, în teste,
// prin `window.__lv2Stub` (aceleași funcții, cu pluginuri simulate). Sunetul trece în bucăți de 64 k cadre, cu
// progres și oprire.

const api = () => (typeof window !== 'undefined' && (window.__lv2Stub || (window.studio && window.studio.lv2List ? window.studio : null))) || null;

export const lv2Available = () => !!api();

/** Pluginurile găsite: {available, path, plugins: [...]} (vezi `studio-lv2 list`). */
export async function lv2List({ rescan = false } = {}) {
  const a = api();
  if (!a) return { available: false, plugins: [], path: '' };
  return a.lv2List({ rescan });
}

export const lv2Presets = async (uri) => (api() ? api().lv2Presets(uri) : []);
export const lv2PresetValues = async (uri, preset) => (api() ? api().lv2Preset(uri, preset) : {});

const CHUNK = 65536;

/**
 * Trece canalele `chs` (Float32Array[]) prin plugin. `values` = {simbol: număr}; `opts.preset` = URI-ul unei
 * presetări a pluginului (se aplică înaintea valorilor); `opts.tick(f)` = progres (poate arunca la anulare).
 * Întoarce canale noi, de aceeași lungime (întârzierea pluginului e deja scoasă de gazdă).
 */
export async function lv2Run(uri, chs, sr, values = {}, { preset = null, tick = null } = {}) {
  const a = api();
  if (!a) throw new Error('LV2');
  const ch = chs.length;
  const n = chs[0].length;
  const out = chs.map(() => new Float32Array(n));
  let got = 0;
  const put = (ab) => {
    const f = new Float32Array(ab);
    const frames = Math.floor(f.length / ch);
    const m = Math.min(frames, n - got);
    for (let c = 0; c < ch; c++) {
      const o = out[c];
      for (let i = 0; i < m; i++) o[got + i] = f[i * ch + c];
    }
    got += m;
  };
  const id = await a.lv2Open({ uri, rate: sr, channels: ch, params: values, preset });
  try {
    for (let s = 0; s < n; s += CHUNK) {
      const len = Math.min(CHUNK, n - s);
      const buf = new Float32Array(len * ch);
      for (let c = 0; c < ch; c++) {
        const x = chs[c];
        for (let i = 0; i < len; i++) buf[i * ch + c] = x[s + i];
      }
      put(await a.lv2Push(id, buf.buffer));
      if (tick) await tick((s + len) / n);
    }
  } catch (e) {
    await a.lv2Cancel(id);
    throw e;
  }
  const fin = await a.lv2Finish(id);
  put(fin.data);
  return out;
}
