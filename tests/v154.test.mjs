// 1.54: meniul de sus (Fișier · Editare · … · Ajutor): aceleași comenzi ca tastele și butoanele, cu tastele lor.
import { group, test, eq, ok } from './h.mjs';
import { readFileSync } from 'node:fs';
import { ED_MENUS, MT_MENUS, menuItems, guardItems, mnemonicOf } from '../src/ui/menubar.js';
import { ACTIONS, keysFor, prettyCombo } from '../src/keymap.js';
import { setSettings, getSettings } from '../src/settings.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
/** Cheile hărții `run` din runCommand (Editor sau Multitrack), citite din sursă. */
function runKeys(file) {
  const s = src(file);
  const i = s.indexOf('  runCommand(id) {');
  ok(i > 0, `runCommand în ${file}`);
  const body = s.slice(i, s.indexOf('}[id];', i));
  return new Set([...body.matchAll(/^\s+'?([a-zA-Z.]+\d?)'?: \(\) =>/gm)].map((m) => m[1]));
}

/** Un program „de probă”, cu ce citesc meniurile; comenzile cerute se notează în `calls`. */
function fakeApp({ active = 'editor', buf = true, sel = true, rec = false, busy = false } = {}) {
  const calls = [];
  const items = (n) => [{ label: n, action: () => calls.push(n) }];
  const editor = {
    app: null,
    buf: buf ? { channels: [new Float32Array(10), new Float32Array(10)], length: 10, sampleRate: 44100 } : null,
    hasSel: sel,
    rec,
    busy,
    loop: false,
    path: '/x.wav',
    dirty: true,
    undoStack: [1],
    redoStack: [],
    canRun: (id) => !!buf || ['play', 'pause', 'record', 'open', 'ed.batch', 'ed.scriptRec', 'ed.clip1', 'ed.clip2', 'ed.clip3', 'ed.clip4', 'ed.clip5'].includes(id),
    runCommand: (id) => (calls.push(id), true),
    recentItems: () => items('recent'),
    docItems: () => items('doc'),
    clipItems: () => items('clip'),
    viewItems: () => items('view'),
    fxMenuItems: () => [{ label: 'Amplitudine', submenu: [{ label: 'Amplifică', action: () => calls.push('amplify') }] }],
    favoriteItems: () => items('fav'),
    markerLayer: { listDialog: () => calls.push('markers') },
    toolbarMgr: {},
  };
  const multitrack = {
    rec,
    loop: false,
    undoStack: [],
    redoStack: [],
    envView: { vol: true, pan: false, edit: true },
    runCommand: (id) => (calls.push(id), true),
    recentItems: () => items('mtrecent'),
    markerLayer: { listDialog: () => calls.push('markers') },
    video: { addDialog: () => calls.push('video') },
    toolbarMgr: {},
  };
  const app = { active, editor, multitrack, calls, lastFx: null, scriptRec: null, runGlobal: (id) => calls.push(`global:${id}`), showView: (v) => calls.push(`show:${v}`) };
  editor.app = app;
  return app;
}
const flat = (list, out = []) => {
  for (const it of list) {
    if (!it || it.sep || it.heading) continue;
    out.push(it);
    if (it.submenu) flat(it.submenu, out);
  }
  return out;
};

group('meniul de sus (1.54)');
test('Editorul are 10 meniuri, Multitrack-ul 7; litera subliniată e în nume și nu se repetă', () => {
  eq(ED_MENUS.map(([k]) => k), ['file', 'edit', 'view', 'fx', 'gen', 'an', 'fav', 'opt', 'win', 'help']);
  eq(MT_MENUS.map(([k]) => k), ['file', 'edit', 'view', 'ins', 'opt', 'win', 'help']);
  for (const bar of [ED_MENUS, MT_MENUS]) {
    const letters = bar.map(([k]) => mnemonicOf(k));
    eq(new Set(letters).size, letters.length, 'litere diferite');
    for (const [k, label] of bar) ok(label.toLowerCase().includes(mnemonicOf(k)), `„${label}” are litera ${mnemonicOf(k)}`);
  }
});
test('fiecare comandă din meniuri există în Scurtături și în runCommand (Editor / Multitrack)', () => {
  const byId = new Map(ACTIONS.map((a) => [a.id, a]));
  const edRun = runKeys('../src/ui/editor.js');
  const mtRun = runKeys('../src/ui/multitrack.js');
  let n = 0;
  for (const [active, bar, run, scope] of [['editor', ED_MENUS, edRun, 'editor'], ['multitrack', MT_MENUS, mtRun, 'multitrack']]) {
    const app = fakeApp({ active });
    for (const [key] of bar) {
      for (const it of flat(menuItems(app, key))) {
        if (!it.cmd) continue;
        const a = byId.get(it.cmd);
        ok(a, `${it.cmd} e în keymap.js`);
        if (a.scope === 'global') continue;
        ok(a.scope === 'both' || a.scope === scope, `${it.cmd} e pentru ${scope}`);
        ok(run.has(it.cmd), `${it.cmd} e în runCommand (${scope})`);
        n++;
      }
    }
  }
  ok(n > 50, `destule comenzi (${n})`);
});
test('tastele scrise în meniu sunt cele din Scurtături (și cele schimbate de tine)', () => {
  const app = fakeApp();
  const open = flat(menuItems(app, 'file')).find((it) => it.cmd === 'open');
  eq(open.key, prettyCombo(keysFor('open')[0]));
  eq(open.key, 'Ctrl+O');
  const before = getSettings().keys;
  setSettings({ keys: { ...(before || {}), open: ['Ctrl+Alt+K'] } });
  try {
    eq(flat(menuItems(app, 'file')).find((it) => it.cmd === 'open').key, 'Ctrl+Alt+K');
  } finally {
    setSettings({ keys: before });
  }
  const left = flat(menuItems(app, 'edit')).find((it) => it.cmd === 'markerPrev');
  eq(left.key, 'Ctrl+←');
});
test('un click pe un element cheamă comanda (Editor, Multitrack, tot programul)', () => {
  const app = fakeApp();
  flat(menuItems(app, 'edit')).find((it) => it.cmd === 'ed.selectAll').action();
  flat(menuItems(app, 'win')).find((it) => it.cmd === 'view.multitrack').action();
  flat(menuItems(app, 'fx')).find((it) => it.label === 'Amplifică').action();
  eq(app.calls, ['ed.selectAll', 'global:view.multitrack', 'amplify']);
  const mt = fakeApp({ active: 'multitrack' });
  flat(menuItems(mt, 'ins')).find((it) => it.cmd === 'mt.addTrack').action();
  eq(mt.calls, ['mt.addTrack']);
  // un fișier deschis, ales din Multitrack → Fereastră: trece în Editor, apoi îl deschide
  flat(menuItems(mt, 'win')).find((it) => it.label === 'doc').action();
  eq(mt.calls, ['mt.addTrack', 'show:editor', 'doc']);
});
test('fără fișier, fără selecție, în timpul înregistrării: elementele potrivite sunt inactive', () => {
  const none = fakeApp({ buf: false, sel: false });
  const ed = flat(menuItems(none, 'edit'));
  ok(ed.find((it) => it.cmd === 'ed.cut').disabled, 'Taie fără fișier');
  ok(ed.find((it) => it.cmd === 'ed.selectAll').disabled, 'Selectează tot fără fișier');
  ok(!flat(menuItems(none, 'file')).find((it) => it.cmd === 'open').disabled, 'Deschide merge mereu');
  ok(flat(menuItems(none, 'fx')).every((it) => it.disabled), 'Efecte fără fișier: totul inactiv');
  const nosel = fakeApp({ sel: false });
  ok(flat(menuItems(nosel, 'edit')).find((it) => it.cmd === 'ed.copy').disabled, 'Copiază fără selecție');
  ok(!flat(menuItems(nosel, 'edit')).find((it) => it.cmd === 'ed.paste').disabled, 'Lipește fără selecție');
  const rec = fakeApp({ rec: true });
  const all = ['file', 'edit', 'view', 'fx', 'opt'].flatMap((k) => flat(menuItems(rec, k)));
  ok(all.filter((it) => !it.disabled).every((it) => ['record', 'pause', 'play'].includes(it.cmd)), 'în înregistrare merg doar Stop / Pauză');
  const busy = guardItems([{ label: 'x', cmd: 'open' }, { label: 'y', submenu: [{ label: 'z' }] }], { busy: true });
  ok(busy[0].disabled && busy[1].disabled && busy[1].submenu[0].disabled, 'cât se procesează un efect');
});
test('meniul apare singur în temele „Studio clasic” și se poate pune / scoate din Setări', () => {
  const css = src('../renderer/styles.css');
  ok(/\.menubar \{\s*display: none;/.test(css), 'ascuns de obicei');
  ok(css.includes(":root[data-layout='ce']:not([data-menubar='off']) .menubar,\n:root[data-menubar='on'] .menubar {\n  display: flex;"), 'în Studio clasic sau pornit din Setări');
  const theme = src('../src/ui/theme.js');
  ok(/s\.menuBar === 'on' \|\| s\.menuBar === 'off'\) document\.documentElement\.dataset\.menubar = s\.menuBar/.test(theme), 'tema pune data-menubar');
  const app = src('../src/app.js');
  ok(app.includes("sel('menu-bar'"), 'lista din Setări → Aspect');
  ok(app.includes('document.body.append(header, this.menubar.root, this.viewHost'), 'rândul de sub antet (varianta A)');
});
test('fiecare meniu are explicație în „Ce face?”', async () => {
  const { helpFor } = await import('../src/ui/helpcatalog.js');
  for (const [k] of [...ED_MENUS, ...MT_MENUS]) ok(helpFor(`menubar-${k}`), `menubar-${k}`);
});
