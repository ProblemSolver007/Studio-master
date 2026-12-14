// Pozele din ghid (renderer/help/<limbă>/*.png|jpg): capturi din program, cu numere pe părțile explicate,
// o dată în engleză și o dată în română. Se refac după ce se schimbă interfața:
//   npm run build:renderer && node scripts/help-shots.cjs        (sau doar o limbă: … help-shots.cjs ro)
// (Playwright + Chromium; programul rulează în browser, pe un server local, cu sunete de probă generate.)
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', 'renderer');
const LANGS = process.argv.slice(2).length ? process.argv.slice(2) : ['en', 'ro'];
// numele din pozele de probă, în limba pozelor
const NAMES = {
  en: { voice: 'voice.wav', music: 'music.wav', intro: 'intro.wav', sfx: 'effect.wav', mk1: 'Marker 1', zone: 'Region', tVoice: 'Voice', tMusic: 'Music', tIntro: 'Intro', project: 'My project' },
  ro: { voice: 'voce.wav', music: 'muzica.wav', intro: 'intro.wav', sfx: 'efect.wav', mk1: 'Marker 1', zone: 'Zonă', tVoice: 'Voce', tMusic: 'Muzică', tIntro: 'Intro', project: 'Proiectul meu' },
};
const MEDIA = path.join(__dirname, '..', 'tests', 'media');
// 1.44: locurile numerelor din fiecare poză (pentru animația ghidului) → src/ui/helpspots.js. Punctele fără număr
// (chenarele „i<poziție>”, găsite o dată în poze) rămân cum erau.
const SPOTS_FILE = path.join(__dirname, '..', 'src', 'ui', 'helpspots.js');
const SPOTS = (() => {
  try {
    return JSON.parse(fs.readFileSync(SPOTS_FILE, 'utf8').match(/HELP_SPOTS = (.*);\n/)[1]);
  } catch {
    return {};
  }
})();
function writeSpots() {
  const head = fs.readFileSync(SPOTS_FILE, 'utf8').split('export const HELP_SPOTS')[0];
  fs.writeFileSync(SPOTS_FILE, `${head}export const HELP_SPOTS = ${JSON.stringify(SPOTS)};\n`);
}
// pluginurile arătate în poze: x42-comp și x42-dpl cu porturile lor adevărate (din `studio-lv2 list`), plus câteva nume
const X42_COMP = [
  { i: 0, sym: 'enable', name: 'Enable', min: 0, max: 1, def: 1, toggled: true },
  { i: 1, sym: 'hold', name: 'Hold', min: 0, max: 1, def: 0, toggled: true },
  { i: 2, sym: 'inputgain', name: 'Input Gain', min: -10, max: 30, def: 0, unit: 'dB' },
  { i: 3, sym: 'threshold', name: 'Threshold', min: -50, max: -10, def: -30, unit: 'dB' },
  { i: 4, sym: 'Ratio', name: 'Ratio', min: 0, max: 1, def: 0.75, log: true, points: [{ v: 0.5, l: '1:2' }, { v: 0.75, l: '1:4' }, { v: 0.9, l: '1:10' }, { v: 1, l: 'Lim' }] },
  { i: 5, sym: 'attack', name: 'Attack Time', min: 0.001, max: 0.1, def: 0.01, log: true, unit: 's' },
  { i: 6, sym: 'release', name: 'Release Time', min: 0.03, max: 3, def: 0.3, log: true, unit: 's' },
  { i: 7, sym: 'gain_min', name: 'Gain Min', min: -20, max: 40, out: true, unit: 'dB' },
];
const X42_DPL = [
  { i: 0, sym: 'enable', name: 'Enable', min: 0, max: 1, def: 1, toggled: true },
  { i: 1, sym: 'gain', name: 'Input Gain', min: -10, max: 30, def: 0, unit: 'dB' },
  { i: 2, sym: 'threshold', name: 'Threshold', min: -10, max: 0, def: -1, unit: 'dB' },
  { i: 3, sym: 'release', name: 'Release Time', min: 0.001, max: 1, def: 0.01, log: true },
  { i: 4, sym: 'truepeak', name: 'True Peak', min: 0, max: 1, def: 0, toggled: true },
];
const plug = (uri, name, author, kind, ctrls = [{ i: 0, sym: 'mix', name: 'Dry/Wet', min: 0, max: 1, def: 0.5 }], ains = 2) => ({ uri, name, author, kind, ains, aouts: 2, missing: [], presets: 0, ctrls });
const HELP_PLUGINS = [
  plug('http://gareus.org/oss/lv2/darc#stereo', 'x42-comp - Dynamic Compressor Stereo', 'Robin Gareus', 'CompressorPlugin', X42_COMP),
  plug('http://gareus.org/oss/lv2/dpl#stereo', 'x42-dpl - Digital Peak Limiter Stereo', 'Robin Gareus', 'LimiterPlugin', X42_DPL),
  plug('urn:help#eq', 'x42-eq - Parametric Equalizer Stereo', 'Robin Gareus', 'EQPlugin'),
  plug('urn:help#deess', 'Calf Deesser', 'Calf Studio Gear', 'CompressorPlugin'),
  plug('urn:help#hall', 'Dragonfly Hall Reverb', 'Michael Willis', 'ReverbPlugin'),
  plug('urn:help#room', 'Dragonfly Room Reverb', 'Michael Willis', 'ReverbPlugin'),
  plug('urn:help#gate', 'ZamGate', 'Damien Zammit', 'GatePlugin'),
  plug('urn:help#synth', 'ZynAddSubFX', 'Zyn', 'InstrumentPlugin', [], 0),
];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
  if (!p.startsWith(ROOT) || !fs.existsSync(p)) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

async function shots(browser, lang) {
  const N = NAMES[lang];
  const OUT = path.join(ROOT, 'help', lang);
  fs.mkdirSync(OUT, { recursive: true });
  console.log(`[${lang}]`);
  const ctx = await browser.newContext({ viewport: { width: 1707, height: 960 }, deviceScaleFactor: 2 });
  // aspectul implicit și bara din stânga deschisă, pe fila Fișiere
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem('studio-master.settings.v1', JSON.stringify({ organizer: { open: true, width: 250, tab: 'files', sort: 'added', fullPaths: false } }));
    } catch {
      /* fără stocare */
    }
  });
  // 1.36: recunoașterea vorbirii (cuvintele emisiunii de probă din tests/media) și pluginurile LV2, simulate
  const words = JSON.parse(fs.readFileSync(path.join(MEDIA, 'emisiune-proba.json'), 'utf8')).words;
  await ctx.addInitScript(
    ([words, plugins]) => {
      window.__asrStub = {
        status: async () => ({ model: { name: 'Whisper large-v3-turbo (q5_0)', size: 574041195, ready: true }, cpu: true, gpuBin: true, threads: 8, busy: null }),
        download: async () => ({}),
        transcribe: async (x, { lang, onProgress }) => (onProgress(1, { stage: 'run', gpu: null }), { words, segments: [], gpu: null, seconds: 0.5, model: 'large-v3-turbo-q5_0', lang }),
      };
      window.__lv2Stub = {
        lv2List: async () => ({ available: true, path: '/home/me/.lv2', plugins }),
        lv2Presets: async () => [],
        lv2Preset: async () => ({}),
        lv2Open: async () => 1,
        lv2Push: async (id, buf) => buf,
        lv2Finish: async () => ({ data: new ArrayBuffer(0), latency: 0, messages: [] }),
        lv2Cancel: async () => true,
      };
    },
    [words, HELP_PLUGINS],
  );
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/?lang=${lang}`);
  await page.waitForSelector('.view-ed');
  await page.evaluate(() => document.fonts && document.fonts.ready);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  let marks = []; // numerele puse acum pe ecran (vezi mark)

  // numerele: cerculețe galbene, puse pe elemente (selector sau dreptunghi), cu un chenar opțional
  const mark = (items) =>
    ev((items) => {
      for (const el of document.querySelectorAll('.help-mark')) el.remove();
      const out = [];
      for (const it of items) {
        let r = it.rect;
        if (!r) {
          const el = document.querySelectorAll(it.sel)[it.i || 0];
          if (!el) throw new Error(`lipsește ${it.sel}`);
          const b = el.getBoundingClientRect();
          r = { x: b.left, y: b.top, w: b.width, h: b.height };
        }
        if (it.box) {
          const box = document.createElement('div');
          box.className = 'help-mark';
          Object.assign(box.style, { position: 'fixed', left: `${r.x - 3}px`, top: `${r.y - 3}px`, width: `${r.w + 6}px`, height: `${r.h + 6}px`, border: '2px solid #ffc22e', borderRadius: '8px', zIndex: 9998, pointerEvents: 'none', boxShadow: '0 0 0 2px rgba(0,0,0,.45)' });
          document.body.appendChild(box);
        }
        const d = document.createElement('div');
        d.className = 'help-mark';
        d.textContent = String(it.n);
        const where = it.at || 'tl';
        const sz = it.size || 22; // în pozele cu toată fereastra, numerele sunt mai mari (poza se vede micșorată)
        const cx = where.includes('r') ? r.x + r.w : where.includes('c') ? r.x + r.w / 2 : r.x;
        const cy = where.includes('b') ? r.y + r.h : where.includes('m') ? r.y + r.h / 2 : r.y;
        Object.assign(d.style, {
          position: 'fixed',
          left: `${cx - sz / 2 + (it.dx || 0)}px`,
          top: `${cy - sz / 2 + (it.dy || 0)}px`,
          width: `${sz}px`,
          height: `${sz}px`,
          borderRadius: '50%',
          background: '#ffc22e',
          color: '#111',
          font: `800 ${Math.round(sz * 0.6)}px/${sz}px Inter, system-ui, sans-serif`,
          textAlign: 'center',
          zIndex: 9999,
          boxShadow: `0 0 0 ${sz > 26 ? 3 : 2}px #111, 0 2px 8px rgba(0,0,0,.6)`,
          pointerEvents: 'none',
        });
        document.body.appendChild(d);
        // pentru animația ghidului: cerculețul și locul de apăsat (mijlocul unui element mic, altfel lângă colțul lui)
        const ix = where.includes('l') ? 1 : where.includes('r') ? -1 : 0;
        const iy = where.includes('t') ? 1 : where.includes('b') ? -1 : 0;
        const small = r.w <= 120 && r.h <= 120;
        out.push({ n: it.n, mx: cx + (it.dx || 0), my: cy + (it.dy || 0), x: small ? r.x + r.w / 2 : cx + ix * 16, y: small ? r.y + r.h / 2 : cy + iy * 16, d: sz });
      }
      return out;
    }, items).then((o) => (marks = o));
  const unmark = () => ((marks = []), ev(() => document.querySelectorAll('.help-mark').forEach((e) => e.remove())));
  const rectOf = (sel, i = 0) =>
    ev(
      ([sel, i]) => {
        const b = document.querySelectorAll(sel)[i].getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      },
      [sel, i],
    );
  // decupajele: PNG la rezoluție dublă (clare și mărite); fereastra întreagă: JPEG la mărimea ecranului (mai mic)
  // decupajele mari (cu unde sau ferestre întregi) ies în JPEG la rezoluție dublă: de câteva ori mai mici
  const JPG = new Set(['ed-selectie', 'ed-efecte', 'ed-organizer', 'ed-personalizare', 'mt-organizer', 'mt-ducking', 'mt-export']);
  const snap = async (name, clip) => {
    const whole = !clip;
    const jpg = whole || JPG.has(name);
    const file = path.join(OUT, `${name}.${jpg ? 'jpg' : 'png'}`);
    await page.screenshot({
      path: file,
      clip: clip ? { x: Math.max(0, clip.x), y: Math.max(0, clip.y), width: clip.w, height: clip.h } : undefined,
      animations: 'disabled',
      ...(whole ? { type: 'jpeg', quality: 86, scale: 'css' } : jpg ? { type: 'jpeg', quality: 90 } : {}),
    });
    console.log('  ', path.basename(file), `${Math.round(fs.statSync(file).size / 1024)} kB`);
    // locurile numerelor, în pixelii pozei (fereastra întreagă: 1:1; decupajele: de două ori mai mari)
    if (marks.length) {
      const k = whole ? 1 : 2;
      const ox = whole ? 0 : Math.max(0, clip.x);
      const oy = whole ? 0 : Math.max(0, clip.y);
      const P = (v, o) => Math.round((v - o) * k);
      const size = whole ? [1707, 960] : [Math.round(clip.w * k), Math.round(clip.h * k)];
      const prev = ((SPOTS[lang] || {})[path.basename(file)] || {}).s || {};
      const s = Object.fromEntries(Object.entries(prev).filter(([key]) => key.startsWith('i')));
      for (const m of marks) if (!(m.n in s)) s[m.n] = [P(m.x, ox), P(m.y, oy), P(m.mx, ox), P(m.my, oy)];
      (SPOTS[lang] = SPOTS[lang] || {})[path.basename(file)] = { size, m: Math.round(marks[0].d * k), s };
    }
  };
  const union = (...rs) => {
    const x = Math.min(...rs.map((r) => r.x));
    const y = Math.min(...rs.map((r) => r.y));
    return { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y };
  };
  const pad = (r, p, q = p) => ({ x: r.x - p, y: r.y - q, w: r.w + 2 * p, h: r.h + 2 * q });

  // ---------------------------------------------------------------- sunete de probă
  await ev(() => {
    let s = 9;
    const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
    const SR = 44100;
    const voice = (sec) => {
      const n = Math.round(SR * sec);
      const x = new Float32Array(n);
      for (let t = 0.2; t < sec - 0.5; t += 0.45 + 0.4 * Math.abs(rnd())) {
        const a = Math.round(t * SR);
        const len = Math.round((0.15 + 0.25 * Math.abs(rnd())) * SR);
        const f = 110 + 60 * Math.abs(rnd());
        const amp = 0.25 + 0.35 * Math.abs(rnd());
        for (let i = 0; i < len && a + i < n; i++) x[a + i] += amp * Math.sin((2 * Math.PI * f * i) / SR) * Math.sin((Math.PI * i) / len) * (0.7 + 0.3 * Math.sin(i / 37));
      }
      return x;
    };
    const music = (sec, amp = 0.35) => {
      const n = Math.round(SR * sec);
      const L = new Float32Array(n);
      const R = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / SR;
        const beat = Math.exp(-((t * 2) % 1) * 6);
        const v = amp * (0.55 + 0.45 * beat) * (Math.sin(2 * Math.PI * 220 * t) * 0.5 + Math.sin(2 * Math.PI * 277 * t) * 0.3 + Math.sin(2 * Math.PI * 330 * t) * 0.2);
        L[i] = v;
        R[i] = v * 0.9;
      }
      return [L, R];
    };
    window.__help = { SR, voice, music };
  });

  // ================================================================= EDITOR
  console.log('Editor');
  await ev((N) => {
    const { SR, voice, music } = window.__help;
    const e = window.app.editor;
    const m = music(40);
    e.newDoc({ sampleRate: SR, length: m[0].length, channels: m }, N.music, null);
    const j = music(6, 0.6);
    e.newDoc({ sampleRate: SR, length: j[0].length, channels: j }, N.intro, null);
    e.doc.dirty = true; // un fișier cu modificări nesalvate (punctul galben din listă)
    const v = voice(150);
    e.newDoc({ sampleRate: SR, length: v.length, channels: [v, v.map((x) => x * 0.92)] }, N.voice, null);
    e.setMarkers([
      { id: 'h1', pos: SR * 18, end: null, name: N.mk1 },
      { id: 'h2', pos: SR * 70, end: SR * 85, name: N.zone },
    ]);
    e.setSelection(SR * 31.5, SR * 44.2);
  }, N);
  await page.waitForTimeout(600);
  // 1. vedere de ansamblu
  await mark([
    { sel: '.view-ed .toolbar', n: 1, at: 'tl', size: 34, dx: 6, dy: 6 },
    { sel: '.view-ed .overview', n: 2, at: 'tl', size: 34, dx: 4, dy: 8 },
    { sel: '.view-ed .wave-canvas', n: 3, at: 'tl', size: 34, dx: 40, dy: 30 },
    { sel: '.view-ed .tp-transport', n: 4, at: 'tl', size: 34, dx: 0, dy: -4 },
    { sel: '.view-ed .timer-box', n: 5, at: 'tl', size: 34, dx: 0, dy: -4 },
    { sel: '.view-ed .range-grid', n: 6, at: 'tl', size: 34, dx: 0, dy: 0 },
    { sel: '.meters', n: 7, at: 'tl', size: 34, dx: 4, dy: 2 },
    { sel: '.organizer', n: 8, at: 'tl', size: 34, dx: 14, dy: 60 },
    { sel: '[data-action="organizer"]', n: 9, at: 'tl', size: 34, dx: -10, dy: 6 },
  ]);
  await snap('ed-ansamblu');
  // 1b. bara din stânga, în Editor
  const org = await rectOf('.organizer');
  await mark([
    { sel: '.org-tabs', n: 1, at: 'tl', dx: 2, dy: 2 },
    { sel: '.org-tools', n: 2, at: 'tr', dx: -14, dy: 18 },
    { sel: '.org-list', n: 3, at: 'tr', dx: -16, dy: 22 },
    { sel: '.org-foot', n: 4, at: 'tr', dx: -14, dy: 4 },
  ]);
  await snap('ed-organizer', pad(org, 8, 8));
  // 1c. butoanele din dreapta sus și fereastra de personalizare
  const top = union(await rectOf('[data-action="organizer"]'), await rectOf('[data-action="settings"]'));
  await mark([
    { sel: '[data-action="organizer"]', n: 1, at: 'tl' },
    { sel: '[data-action="customize"]', n: 2, at: 'tl' },
    { sel: '[data-action="help"]', n: 3, at: 'tl' },
    { sel: '[data-action="settings"]', n: 4, at: 'tl' },
  ]);
  await snap('ed-sus', pad(top, 22, 14));
  await unmark();
  await page.click('[data-action="customize"]');
  await page.waitForSelector('.modal');
  await page.waitForTimeout(300);
  await snap('ed-personalizare', pad(await rectOf('.modal'), 0, 0));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // 2. deschide și salvează
  const tbL = union(await rectOf('[data-action="ed-open"]'), await rectOf('[data-action="ed-redo"]'));
  await mark([
    { sel: '[data-action="ed-open"]', n: 1, at: 'tl' },
    { sel: '[data-action="ed-recent"]', n: 2, at: 'tl' },
    { sel: '[data-action="ed-docs"]', n: 3, at: 'tl' },
    { sel: '[data-action="ed-quicksave"]', n: 4, at: 'tl' },
    { sel: '[data-action="ed-save"]', n: 5, at: 'tl' },
    { sel: '[data-action="ed-send"]', n: 6, at: 'tl' },
    { sel: '[data-action="ed-undo"]', n: 7, at: 'tl' },
  ]);
  await snap('ed-fisier', pad(tbL, 18, 16));
  // 3. tăiere, copiere, lipire (bara + selecția pe undă)
  const tbM = union(await rectOf('[data-action="ed-cut"]'), await rectOf('[data-action="ed-gen-silence"]'));
  await mark([
    { sel: '[data-action="ed-cut"]', n: 1, at: 'tl' },
    { sel: '[data-action="ed-copy"]', n: 2, at: 'tl' },
    { sel: '[data-action="ed-paste"]', n: 3, at: 'tl' },
    { sel: '[data-action="ed-mixpaste"]', n: 4, at: 'tl' },
    { sel: '[data-action="ed-clip"]', n: 5, at: 'tl' },
    { sel: '[data-action="ed-delete"]', n: 6, at: 'tl' },
    { sel: '[data-action="ed-silence"]', n: 7, at: 'tl' },
    { sel: '[data-action="ed-trim"]', n: 8, at: 'tl' },
    { sel: '[data-action="ed-gen-silence"]', n: 9, at: 'tl' },
  ]);
  await snap('ed-editare', pad(tbM, 18, 16));
  // 3b. selecția pe undă
  const wave = await rectOf('.view-ed .wave-canvas');
  const sel = await ev(() => {
    const e = window.app.editor;
    const x0 = (e.selA - e.scrollF) / e.fpp;
    const x1 = (e.selB - e.scrollF) / e.fpp;
    const c = e.canvas.getBoundingClientRect();
    return { x: c.left + x0, y: c.top, w: x1 - x0, h: c.height, mk: c.left + (e.markers[0].pos - e.scrollF) / e.fpp };
  });
  await mark([
    { rect: sel, n: 1, at: 'tc', dy: 14 },
    { rect: { x: sel.x, y: sel.y + 26, w: 1, h: 1 }, n: 2, at: 'tl', dx: -16 },
    { rect: { x: sel.x + sel.w, y: sel.y + 26, w: 1, h: 1 }, n: 2, at: 'tl', dx: 16 },
    { rect: { x: sel.mk, y: wave.y - 9, w: 1, h: 1 }, n: 3, at: 'tl', dx: 84 },
  ]);
  await snap('ed-selectie', { x: sel.x - 360, y: wave.y - 90, w: sel.w + 720, h: Math.round(wave.h * 0.5) + 90 });
  // 4. meniul Efecte
  await unmark();
  await page.click('[data-action="ed-fx"]');
  await page.waitForSelector('.ctx-menu');
  await page.locator('.ctx-menu .ctx-item', { hasText: lang === 'ro' ? 'Amplitudine' : 'Amplitude' }).first().hover();
  await page.waitForTimeout(300);
  const menus = await ev(() =>
    [...document.querySelectorAll('.ctx-menu')].map((m) => {
      const b = m.getBoundingClientRect();
      return { x: b.left, y: b.top, w: b.width, h: b.height };
    }),
  );
  const fxBtn = await rectOf('[data-action="ed-fx"]');
  await mark([
    { sel: '[data-action="ed-fx"]', n: 1, at: 'tl' },
    { rect: menus[0], n: 2, at: 'tl', dx: -10, dy: 12 },
    { rect: menus[1] || menus[0], n: 3, at: 'tr', dx: 0, dy: 10 },
  ]);
  await snap('ed-efecte', pad(union(fxBtn, ...menus), 30, 18));
  await page.keyboard.press('Escape');
  await unmark();
  // 5. markere și analiză
  const tbR = union(await rectOf('[data-action="ed-amp"]'), await rectOf('[data-action="ed-problems"]'));
  await mark([
    { sel: '[data-action="ed-amp"]', n: 1, at: 'tl' },
    { sel: '[data-action="ed-normalize"]', n: 2, at: 'tl' },
    { sel: '[data-action="ed-fadein"]', n: 3, at: 'tl' },
    { sel: '[data-action="ed-markers"]', n: 4, at: 'tl' },
    { sel: '[data-action="ed-stats"]', n: 5, at: 'tl' },
    { sel: '[data-action="ed-spectral"]', n: 6, at: 'tl' },
    { sel: '[data-action="ed-freq"]', n: 7, at: 'tl' },
    { sel: '[data-action="ed-problems"]', n: 8, at: 'tl' },
  ]);
  await snap('ed-unelte', pad(tbR, 18, 16));
  // 6. panoul de jos
  const tpL = union(await rectOf('[data-action="ed-stop"]'), await rectOf('.view-ed .timer-box'));
  await mark([
    { sel: '[data-action="ed-stop"]', n: 1, at: 'tl' },
    { sel: '[data-action="ed-play"]', n: 2, at: 'tl' },
    { sel: '[data-action="ed-rec"]', n: 3, at: 'tl' },
    { sel: '[data-action="ed-loop"]', n: 4, at: 'tl' },
    { sel: '[data-action="ed-monitor"]', n: 5, at: 'tl' },
    { sel: '[data-action="ed-home"]', n: 6, at: 'tl' },
    { sel: '[data-action="ed-speed"]', n: 7, at: 'tl' },
    { sel: '.view-ed .timer-box', n: 8, at: 'tl' },
    { sel: '.view-ed .timer-box', n: 9, at: 'tr', dx: -60 },
  ]);
  await snap('ed-redare', pad(tpL, 18, 18));
  const tpR = union(await rectOf('[data-action="ed-zoomin"]'), await rectOf('.view-ed .range-grid'));
  await mark([
    { sel: '[data-action="ed-zoomin"]', n: 10, at: 'tl' },
    { sel: '[data-action="ed-zoomsel"]', n: 11, at: 'tl' },
    { sel: '[data-action="ed-fit"]', n: 12, at: 'tl' },
    { sel: '[data-action="ed-vzoomin"]', n: 13, at: 'tl' },
    { sel: '.view-ed .range-grid', n: 14, at: 'tl', dx: 10, dy: 8 },
  ]);
  await snap('ed-zoom', pad(tpR, 18, 18));
  await unmark();

  // ================================================================= MULTITRACK
  console.log('Multitrack');
  // 1.36: fila „Curățare” (locurile găsite pe undă) și fila „Pluginuri” (cu fereastra unui plugin)
  {
    const chE = page.waitForEvent('filechooser');
    await page.click('[data-action="ed-open"]');
    await (await chE).setFiles([path.join(MEDIA, 'emisiune-proba.wav')]);
    await page.waitForFunction(() => window.app.editor.buf && /emisiune-proba/.test(window.app.editor.doc.name));
    await ev(() => document.querySelectorAll('.toast').forEach((t) => t.remove()));
    await page.click('.org-tab[data-tab="show"]');
    await page.click('[data-role="sc-analyze"]');
    await page.waitForFunction(() => window.app.editor.doc.clean && window.app.editor.doc.clean.items && !window.app.clean.busy, null, { timeout: 30000 });
    await ev(() => {
      document.querySelectorAll('.toast').forEach((t) => t.remove());
      const it = window.app.editor.doc.clean.items.find((x) => x.cat === 'tuse') || window.app.editor.doc.clean.items[0];
      window.app.clean.select(it.id);
    });
    await page.waitForTimeout(500);
    await mark([
      { sel: '.org-tab[data-tab="show"]', n: 1, at: 'tc', size: 34, dy: -4 },
      { sel: '[data-role="sc-profile"]', n: 2, at: 'tr', size: 34, dx: -6 },
      { sel: '[data-role="sc-analyze"]', n: 3, at: 'tr', size: 34, dx: -6 },
      { sel: '[data-role="sc-chips"]', n: 4, at: 'tr', size: 34, dx: -6 },
      { sel: '[data-role="sc-list"]', n: 5, at: 'tr', size: 34, dx: -10, dy: 20 },
      { sel: '[data-role="sc-mini"]', n: 6, at: 'tl', size: 34, dx: -6, dy: -6 },
      { sel: '[data-role="sc-apply"]', n: 7, at: 'tr', size: 34, dx: -6 },
    ]);
    await snap('ed-curatare');
    await unmark();
    await page.keyboard.press('Escape');
    await page.click('.org-tab[data-tab="plugins"]');
    await page.waitForSelector('.lv-row');
    await page.locator('.lv-row[data-uri="http://gareus.org/oss/lv2/darc#stereo"] [data-role="lv-star"]').click();
    await page.locator('.lv-row[data-uri="urn:help#hall"] [data-role="lv-star"]').click();
    await page.locator('.lv-row[data-uri="http://gareus.org/oss/lv2/darc#stereo"]').dblclick();
    await page.waitForSelector('.fx-modal');
    // fundalul fără ceață, ca bara din stânga să se vadă lângă fereastră
    await ev(() => {
      const st = document.createElement('style');
      st.className = 'help-style';
      st.textContent = '.modal-back{backdrop-filter:none!important;background:rgba(0,0,0,.28)!important}';
      document.head.append(st);
    });
    await page.waitForTimeout(400);
    await mark([
      { sel: '.org-tab[data-tab="plugins"]', n: 1, at: 'tc', size: 34, dy: -4 },
      { sel: '[data-role="pl-search"]', n: 2, at: 'tr', size: 34, dx: -6 },
      { sel: '.lv-chips', n: 3, at: 'tr', size: 34, dx: -6 },
      { sel: '.lv-row [data-role="lv-star"]', n: 4, at: 'tl', size: 34, dx: -8, dy: -4 },
      { sel: '.lv-row', i: 3, n: 5, at: 'tr', size: 34, dx: -10 },
      { sel: '[data-role="pl-rescan"]', n: 6, at: 'tl', size: 34, dx: -4, dy: -10 },
      { sel: '.fx-modal', n: 7, at: 'tl', size: 34, dx: -6, dy: -6 },
    ]);
    await snap('ed-pluginuri');
    await unmark();
    await ev(() => document.querySelectorAll('.help-style').forEach((e) => e.remove()));
    await page.click('.fx-modal .modal-foot button:not(.primary):not(.left)');
    await page.waitForFunction(() => !document.querySelector('.fx-modal'));
    await page.click('.org-tab[data-tab="files"]');
  }
  await ev(() => window.app.showView('multitrack'));
  await page.waitForTimeout(300);
  await ev((N) => {
    const { SR, voice, music } = window.__help;
    const mt = window.app.multitrack;
    const mk = (name, chs) => ({ id: `s-${name}`, name: `${name}.wav`, path: null, buffer: { sampleRate: SR, length: chs[0].length, channels: chs }, peaks: null });
    const v = voice(60);
    mt.addSourceAsNewTrack(mk(N.voice.replace('.wav', ''), [v]), N.tVoice);
    mt.cursor = 0;
    const m = music(75);
    mt.addSourceAsNewTrack(mk(N.music.replace('.wav', ''), m), N.tMusic);
    const j = music(6, 0.6);
    mt.cursor = 66;
    mt.addSourceAsNewTrack(mk(N.intro.replace('.wav', ''), j), N.tIntro);
    // un fișier adăugat doar în bara din stânga (încă nefolosit pe piste)
    const fx = music(5, 0.5);
    mt.project.sources.set('s-sfx', { id: 's-sfx', name: N.sfx, path: `/home/eu/Muzică/${N.sfx}`, buffer: { sampleRate: SR, length: fx[0].length, channels: fx }, peaks: null });
    const p = mt.project;
    p.name = N.project;
    p.tracks[1].clips[0].fadeIn = 3;
    p.tracks[1].clips[0].fadeOut = 6;
    // 1.16: volumul desenat pe clip (linia verde, ca în Cool Edit Pro); clipul muzicii începe la 0, deci timpul
    // sursei = timpul de pe pistă
    p.tracks[1].clips[0].volEnv = [
      { t: 4, v: 1 },
      { t: 7, v: 0.3 },
      { t: 22, v: 0.3 },
      { t: 25, v: 1 },
    ];
    p.tracks[0].arm = true;
    mt.selectedClip = p.tracks[2].clips[0].id;
    mt.cursor = 12;
    mt.sel = null;
    mt.renderHeaders();
    mt.fit && mt.fit();
    mt.draw();
  }, N);
  await page.waitForTimeout(600);
  // 1. ansamblu
  await mark([
    { sel: '[data-action="mt-new"]', n: 1, at: 'tl', size: 34 },
    { sel: '[data-action="mt-import"]', n: 2, at: 'tl', size: 34 },
    { sel: '.view-mt .overview', n: 3, at: 'tl', size: 34, dx: 4, dy: 8 },
    { sel: '.mt-headers > *', n: 4, at: 'tl', size: 34, dx: 2, dy: 2 },
    { sel: '.lanes-canvas', n: 5, at: 'tl', size: 34, dx: 60, dy: 30 },
    { sel: '[data-item="mt-master"]', n: 6, at: 'tl', size: 34 },
    { sel: '[data-action="mt-mixdown"]', n: 7, at: 'tl', size: 34 },
    { sel: '[data-action="mt-export"]', n: 8, at: 'tl', size: 34 },
    { sel: '.view-mt .transport-panel', n: 9, at: 'tl', size: 34, dx: 0, dy: -4 },
    { sel: '.organizer', n: 10, at: 'tl', size: 34, dx: 14, dy: 60 },
  ]);
  await snap('mt-ansamblu');
  // 1b. bara din stânga în Multitrack: un fișier tras pe o pistă (conturul punctat)
  const ghost = await ev(() => {
    const mt = window.app.multitrack;
    mt.dropGhost = { trackIndex: 2, time: 20, dur: 5 };
    mt.draw();
    const c = mt.canvas.getBoundingClientRect();
    return { x: c.left + (20 - mt.scrollX) * mt.pps, y: c.top + 2 * 112 + 4, w: 5 * mt.pps, h: 104 };
  });
  const org2 = await rectOf('.organizer');
  await mark([
    { sel: '.org-row', i: 3, n: 1, at: 'mr', dx: -44 },
    { sel: '.org-tools', n: 2, at: 'tr', dx: -14, dy: 18 },
    { rect: ghost, n: 3, at: 'tr', dx: 6, dy: -4 },
  ]);
  await snap('mt-organizer', { x: org2.x - 8, y: org2.y - 8, w: ghost.x + ghost.w + 40 - org2.x, h: ghost.y + ghost.h + 24 - org2.y });
  await ev(() => {
    const mt = window.app.multitrack;
    mt.dropGhost = null;
    mt.draw();
  });
  await unmark();
  // 2. butoanele pistei (mărit)
  const head = await rectOf('.mt-headers > *', 1);
  await unmark();
  await snap('mt-pista', { x: head.x, y: head.y - 6, w: head.w, h: head.h + 12 });
  // 3. volumul desenat: linia verde sus pe clip, cu puncte și eticheta cu procentul
  await unmark();
  const lanes = await rectOf('.lanes-canvas');
  const env = await ev(() => {
    const mt = window.app.multitrack;
    const tr = mt.project.tracks[1];
    const clip = tr.clips[0];
    const r = mt.clipRect(clip, mt.lay.tops[1]);
    const g = mt.clipEnvGeom(r);
    const p = clip.volEnv[1];
    const x = mt.xAtSrc(clip, p.t);
    const y = mt.envValToY('vol', p.v, g);
    mt.envLabel = { clipId: clip.id, kind: 'vol', x, y, text: '30%' };
    mt.draw();
    const c = mt.canvas.getBoundingClientRect();
    const pts = clip.volEnv.map((q) => ({ x: c.left + mt.xAtSrc(clip, q.t), y: c.top + mt.envValToY('vol', q.v, g) }));
    return { pts, laneTop: c.top + mt.lay.tops[1], topX: c.left + mt.xAtSrc(clip, 2), topY: c.top + g.y0, lineX: c.left + mt.xAtSrc(clip, 15), lineY: c.top + mt.envValToY('vol', 0.3, g), right: c.left + mt.xAtSrc(clip, 29) };
  });
  await mark([
    { rect: { x: env.topX, y: env.topY, w: 1, h: 1 }, n: 1, at: 'tl', dy: -6 },
    { rect: { x: env.lineX, y: env.lineY, w: 1, h: 1 }, n: 2, at: 'tl', dy: -22 },
    { rect: { x: env.pts[1].x, y: env.pts[1].y, w: 1, h: 1 }, n: 3, at: 'tl', dx: -20, dy: 14 },
    { rect: { x: env.pts[3].x, y: env.pts[3].y, w: 1, h: 1 }, n: 4, at: 'tl', dx: 18, dy: -16 },
  ]);
  await snap('mt-automatizare', { x: head.x - 10, y: env.laneTop - 12, w: Math.min(lanes.x + lanes.w, env.right) - head.x + 10, h: 136 });
  await ev(() => {
    window.app.multitrack.envLabel = null;
    window.app.multitrack.draw();
  });
  await unmark();
  // 4. clipurile: mutare, margini, fade-uri (pe pista muzicii, mărit)
  await page.click('[data-action="mt-env-vol"]'); // fără linia verde, ca să se vadă clipul curat
  await ev(() => {
    const mt = window.app.multitrack;
    const c = mt.project.tracks[1].clips[0];
    mt.selectedClip = c.id;
    mt.setView ? mt.setView(0, 16) : null;
    mt.draw();
  });
  await page.waitForTimeout(300);
  const clip = await ev(() => {
    const mt = window.app.multitrack;
    const c = mt.project.tracks[1].clips[0];
    const r = mt.clipRect(c, 112);
    const b = mt.canvas.getBoundingClientRect();
    return { x: b.left + r.x, y: b.top + r.y, w: r.w, h: r.h, fi: b.left + r.x + c.fadeIn * mt.pps, titleY: b.top + r.y + 9, right: b.left + mt.canvas.clientWidth };
  });
  await mark([
    { rect: { x: clip.x + 280, y: clip.y + clip.h / 2, w: 1, h: 1 }, n: 1, at: 'tl' },
    { rect: { x: clip.x, y: clip.y + clip.h - 26, w: 1, h: 1 }, n: 2, at: 'tl', dx: 12 },
    { rect: { x: clip.fi, y: clip.titleY, w: 1, h: 1 }, n: 3, at: 'tl', dx: 10, dy: -14 },
    { rect: { x: clip.x + 140, y: clip.y + 6, w: 1, h: 1 }, n: 4, at: 'tl' },
  ]);
  await snap('mt-clip', { x: clip.x - 6, y: clip.y - 16, w: Math.min(800, clip.right - clip.x + 6), h: clip.h + 32 });
  await unmark();
  // 5. ducking (D)
  await page.click('[data-action="mt-env-vol"]');
  await ev(() => {
    const mt = window.app.multitrack;
    mt.renderHeaders();
    mt.fit ? mt.fit() : null;
    mt.draw();
  });
  await page.locator('.mt-headers > * .tog-duck').nth(1).click();
  await page.waitForSelector('.modal');
  await page.waitForTimeout(800);
  const modal = await rectOf('.modal');
  await snap('mt-ducking', pad(modal, 0, 0));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  // 6. panoul de jos în Multitrack (înregistrare, redare)
  const tp2 = union(await rectOf('[data-action="mt-stop"]'), await rectOf('.view-mt .timer-box'));
  await mark([
    { sel: '[data-action="mt-play"]', n: 1, at: 'tl' },
    { sel: '[data-action="mt-rec"]', n: 2, at: 'tl' },
    { sel: '[data-action="mt-loop"]', n: 3, at: 'tl' },
    { sel: '[data-action="mt-monitor"]', n: 4, at: 'tl' },
    { sel: '[data-action="mt-speed"]', n: 5, at: 'tl' },
    { sel: '.view-mt .timer-box', n: 6, at: 'tr', dx: -60 },
    { sel: '[data-action="mt-metronome"]', n: 7, at: 'tl' },
    { sel: '[data-action="mt-tempo"]', n: 8, at: 'tl' },
  ]);
  // 1.22: panoul de jos poate trece pe două rânduri; poza ia doar rândul cu butoanele (fără etichetele de dedesubt)
  const tpr = pad(tp2, 18, 18);
  tpr.h = Math.min(tpr.h, tp2.h + 24);
  await snap('mt-redare', tpr);
  await unmark();
  // 7. exportul
  await page.click('[data-action="mt-export"]');
  await page.waitForSelector('.export-modal');
  await page.waitForTimeout(300);
  await snap('mt-export', pad(await rectOf('.modal'), 0, 0));
  await page.keyboard.press('Escape');
  // 1.36: pluginul pe pistă (fila Pluginuri + panoul FX cu x42-comp)
  await page.waitForFunction(() => !document.querySelector('.modal-back'));
  await page.click('.view-mt .org-tab[data-tab="plugins"]');
  await page.waitForSelector('.view-mt .lv-row');
  await ev(async () => {
    const mt = window.app.multitrack;
    const t = mt.project.tracks[0];
    mt.selectedTrack = t.id;
    if (mt.fxPanelTrack !== t.id) mt.toggleFxPanel(t.id);
    await mt.editTrackFx(t, (x) => x.fx.push({ id: 'help-fx', type: 'lv2:http://gareus.org/oss/lv2/darc#stereo', params: {}, on: true }));
  });
  await page.waitForTimeout(500);
  await mark([
    { sel: '.view-mt .org-tab[data-tab="plugins"]', n: 1, at: 'tc', size: 34, dy: -4 },
    { sel: '.view-mt .lv-row', i: 0, n: 2, at: 'tr', size: 34, dx: -10 },
    { sel: '[data-role="fx-list"]', n: 3, at: 'tl', size: 34, dx: -8, dy: -6 },
    { sel: '[data-role="fx-add"]', n: 4, at: 'tr', size: 34, dx: -8 },
  ]);
  await snap('mt-pluginuri');
  await unmark();
  await ev(() => window.app.multitrack.toggleFxPanel(window.app.multitrack.fxPanelTrack));
  // filmul, pista MIDI și SYNC: doar vocea rămâne, ca pista MIDI să încapă; filmul și MIDI-ul de la început
  await ev(() => {
    const m = window.app.multitrack;
    m.project.tracks.splice(1);
    m.cursor = 0;
    m.selectedTrack = null;
    m.renderHeaders();
    m.draw();
  });
  const filmB64 = fs.readFileSync(path.join(MEDIA, 'film.webm')).toString('base64');
  await ev(async (b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    await window.app.multitrack.importFiles([{ name: 'film.webm', path: null, data: bin.buffer }]);
  }, filmB64);
  const chM = page.waitForEvent('filechooser');
  await page.click('[data-action="mt-import"]');
  await (await chM).setFiles([path.join(MEDIA, 'demo.mid')]);
  await page.waitForFunction(() => window.app.multitrack.project.tracks.some((t) => t.midi || (t.clips[0] && window.app.multitrack.project.sources.get(t.clips[0].sourceId) && window.app.multitrack.project.sources.get(t.clips[0].sourceId).kind === 'midi')), null, { timeout: 60000 });
  await page.click('.view-mt .org-tab[data-tab="video"]');
  await ev(() => {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const m = window.app.multitrack;
    m.cursor = 2.5;
    m.draw();
    if (m.video && m.video.update) m.video.update();
  });
  await page.waitForTimeout(1200);
  await mark([
    { sel: '.view-mt .org-page[data-page="video"]', n: 1, at: 'tr', size: 34, dx: -14, dy: 14 },
    { sel: '[data-role="video-lane"]', n: 2, at: 'tl', size: 34, dx: 150, dy: 6 },
    { sel: '.th-miditag', n: 3, at: 'tl', size: 34, dx: -10, dy: -8 },
    { sel: '[data-role="midi-channels"]', n: 4, at: 'tc', size: 34, dy: -16 },
    { sel: '[data-role="mt-sync"]', n: 5, at: 'tl', size: 34, dx: -8, dy: -6 },
  ]);
  await snap('mt-film-midi');
  await unmark();
  await ctx.close();
}

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  for (const l of LANGS) await shots(browser, l);
  writeSpots();
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
