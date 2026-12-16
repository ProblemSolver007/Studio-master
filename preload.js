// Puntea sigură dintre fereastră și sistem: doar funcțiile de mai jos sunt disponibile paginii.

const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  // 1.48: mărimea interfeței aleasă în Atelierul de teme (90–120 %)
  setZoom: (f) => webFrame.setZoomFactor(Math.max(0.9, Math.min(1.2, Number(f) || 1))),
  openAudioDialog: (multiple) => ipcRenderer.invoke('dialog:openAudio', !!multiple),
  openVideoDialog: () => ipcRenderer.invoke('dialog:openVideo'),
  openProjectDialog: () => ipcRenderer.invoke('dialog:openProject'),
  chooseSavePath: (opts) => ipcRenderer.invoke('dialog:savePath', opts),
  readFile: (p) => ipcRenderer.invoke('fs:read', String(p)),
  readExample: (name) => ipcRenderer.invoke('examples:read', String(name)),
  exists: (p) => ipcRenderer.invoke('fs:exists', String(p)),
  writeText: (p, text) => ipcRenderer.invoke('fs:writeText', String(p), String(text)),
  sinkOpen: (opts) => ipcRenderer.invoke('sink:open', opts),
  pickFolder: (title) => ipcRenderer.invoke('dialog:folder', String(title || '')),
  sinkOpenIn: (opts) => ipcRenderer.invoke('sink:openIn', opts),
  sinkOpenReplace: (p) => ipcRenderer.invoke('sink:openReplace', p),
  sinkWrite: (id, data) => ipcRenderer.invoke('sink:write', id, data),
  sinkPatch: (id, offset, data) => ipcRenderer.invoke('sink:patch', id, offset, data),
  sinkClose: (id) => ipcRenderer.invoke('sink:close', id),
  sinkAbort: (id) => ipcRenderer.invoke('sink:abort', id),
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || null;
    } catch {
      return null;
    }
  },
  recDefaultDir: () => ipcRenderer.invoke('rec:defaultDir'),
  recOpen: (opts) => ipcRenderer.invoke('rec:open', opts),
  recoverySinkOpen: (slot) => ipcRenderer.invoke('recovery:sinkOpen', slot),
  recoveryWriteMeta: (slot, meta) => ipcRenderer.invoke('recovery:writeMeta', slot, meta),
  recoveryCheck: () => ipcRenderer.invoke('recovery:check'),
  recoveryRead: (slot) => ipcRenderer.invoke('recovery:read', slot),
  recoveryClear: (slot) => ipcRenderer.invoke('recovery:clear', slot),
  setTitle: (t) => ipcRenderer.send('app:setTitle', String(t)),
  setLanguage: (l) => ipcRenderer.send('app:lang', l === 'ro' ? 'ro' : 'en'),
  // iconița din bara de activități (1.14.2, de probă): un cadru PNG (sau null = iconița obișnuită) și progresul redării (0…1, -1 = ascuns)
  taskbarIcon: (u) => ipcRenderer.send('taskbar:icon', typeof u === 'string' && u.startsWith('data:image/png;base64,') && u.length < 200000 ? u : null),
  taskbarProgress: (f) => ipcRenderer.send('taskbar:progress', Number.isFinite(Number(f)) ? Number(f) : -1),
  onCloseRequest: (cb) => ipcRenderer.on('app:closeRequested', () => cb()),
  closeNow: () => ipcRenderer.invoke('app:closeNow'),
  // recunoașterea vorbirii (1.34)
  asrStatus: () => ipcRenderer.invoke('asr:status'),
  asrDownload: () => ipcRenderer.invoke('asr:download'),
  asrWavOpen: (o) => ipcRenderer.invoke('asr:wavOpen', o || {}),
  asrWavWrite: (id, data) => ipcRenderer.invoke('asr:wavWrite', id, data),
  asrWavClose: (id) => ipcRenderer.invoke('asr:wavClose', id),
  asrRun: (o) => ipcRenderer.invoke('asr:run', o || {}),
  asrCancel: () => ipcRenderer.invoke('asr:cancel'),
  asrCacheGet: (k) => ipcRenderer.invoke('asr:cacheGet', String(k)),
  asrCachePut: (k, d) => ipcRenderer.invoke('asr:cachePut', String(k), d),
  onAsrProgress: (cb) => ipcRenderer.on('asr:progress', (_e, m) => cb(m)),
  // profilele de curățare (1.35)
  cleanProfilesGet: () => ipcRenderer.invoke('clean:profilesGet'),
  cleanProfilesPut: (d) => ipcRenderer.invoke('clean:profilesPut', d),
  // pluginurile LV2 (1.36)
  lv2Status: () => ipcRenderer.invoke('lv2:status'),
  lv2List: (o) => ipcRenderer.invoke('lv2:list', o || {}),
  lv2Presets: (uri) => ipcRenderer.invoke('lv2:presets', String(uri)),
  lv2Preset: (uri, preset) => ipcRenderer.invoke('lv2:preset', String(uri), String(preset)),
  lv2Open: (o) => ipcRenderer.invoke('lv2:open', o || {}),
  lv2Push: (id, data) => ipcRenderer.invoke('lv2:push', id, data),
  lv2Finish: (id) => ipcRenderer.invoke('lv2:finish', id),
  lv2Cancel: (id) => ipcRenderer.invoke('lv2:cancel', id),
  // actualizarea programului (1.45)
  updateInfo: () => ipcRenderer.invoke('update:info'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: (asset) => ipcRenderer.invoke('update:download', asset),
  updateCancel: () => ipcRenderer.invoke('update:cancel'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  updateFlatpak: (version) => ipcRenderer.invoke('update:flatpak', String(version || '')),
  updatePrevious: () => ipcRenderer.invoke('update:previous'),
  updateOpenPage: (url) => ipcRenderer.invoke('update:openPage', url ? String(url) : null),
  updateShowFile: (p) => ipcRenderer.invoke('update:showFile', String(p)),
  onUpdateProgress: (cb) => ipcRenderer.on('update:progress', (_e, m) => cb(m)),
});
