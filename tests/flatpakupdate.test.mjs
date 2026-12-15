// Actualizarea Flatpak prin portal (1.47): clientul mic de D-Bus (semnături, mesaje, adresa magistralei), procentul,
// pașii cerși portalului (cu o magistrală prefăcută) și, dacă există dbus-daemon, o magistrală adevărată.
import { createRequire } from 'node:module';
import { EventEmitter } from 'node:events';
import { spawn, spawnSync } from 'node:child_process';
import { group, test, eq, ok, rejects } from './h.mjs';

const require = createRequire(import.meta.url);
const fu = require('../flatpakupdate.js');

group('actualizarea Flatpak: D-Bus');
test('semnăturile: tipuri simple, liste, dicționare, structuri; cele greșite sunt refuzate', () => {
  eq(fu.parseSig('a{sv}'), [{ t: 'a', of: { t: '{', k: { t: 's' }, v: { t: 'v' } } }]);
  eq(fu.parseSig('sa{sv}').length, 2);
  eq(fu.parseSig('(yv)'), [{ t: '(', items: [{ t: 'y' }, { t: 'v' }] }]);
  eq(fu.parseSig('aay'), [{ t: 'a', of: { t: 'a', of: { t: 'y' } } }]);
  for (const bad of ['a{s', 'a', '(s', 'z']) {
    let threw = false;
    try {
      fu.parseSig(bad);
    } catch {
      threw = true;
    }
    ok(threw, bad);
  }
});

test('un mesaj scris și citit înapoi: antetul și conținutul (cu variante de mai multe tipuri) rămân la fel', () => {
  const buf = fu.encodeMessage({
    type: 1,
    serial: 7,
    dest: 'org.freedesktop.portal.Flatpak',
    path: '/org/freedesktop/portal/Flatpak/update_monitor/1_5/2',
    iface: 'org.freedesktop.portal.Flatpak.UpdateMonitor',
    member: 'Update',
    sig: 'sa{sv}uas',
    body: ['', { status: ['u', 2], error_message: ['s', 'ăîșț'], ok: ['b', true], n: ['x', -5] }, 42, ['a', 'bc']],
  });
  eq(buf[0], 0x6c, 'little-endian');
  eq(fu.messageLength(buf), buf.length);
  eq(fu.messageLength(buf.subarray(0, buf.length - 1)), 0, 'incomplet');
  eq(fu.messageLength(buf.subarray(0, 10)), 0, 'prea scurt');
  const m = fu.decodeMessage(buf);
  eq([m.type, m.serial, m.member, m.iface, m.dest, m.sig], [1, 7, 'Update', 'org.freedesktop.portal.Flatpak.UpdateMonitor', 'org.freedesktop.portal.Flatpak', 'sa{sv}uas']);
  eq(m.path, '/org/freedesktop/portal/Flatpak/update_monitor/1_5/2');
  eq(m.body, ['', { status: 2, error_message: 'ăîșț', ok: true, n: -5 }, 42, ['a', 'bc']]);
});

test('un dicționar gol (CreateUpdateMonitor) are lungimea 0 și se aliniază la 8', () => {
  const buf = fu.encodeMessage({ serial: 1, dest: 'd', path: '/p', iface: 'i.x', member: 'M', sig: 'a{sv}', body: [[]] });
  const m = fu.decodeMessage(buf);
  eq(m.body, [{}]);
  eq(buf.readUInt32LE(4), 8, 'lungimea conținutului: 4 (lungimea listei) + 4 (alinierea la 8)');
});

test('adresa magistralei: în Flatpak, cu „abstract”, și prima adresă unix din mai multe', () => {
  eq(fu.busPath('unix:path=/run/flatpak/bus'), '/run/flatpak/bus');
  eq(fu.busPath('unix:abstract=/tmp/dbus-AbC,guid=123'), '\0/tmp/dbus-AbC');
  eq(fu.busPath('tcp:host=x,port=1;unix:path=/run/user/1000/bus'), '/run/user/1000/bus');
  eq(fu.busPath('unix:path=/tmp/a%20b'), '/tmp/a b');
  eq(fu.busPath(''), null);
});

group('actualizarea Flatpak: portalul');
test('procentul din „Progress”: un pas sau mai mulți, gata = 100', () => {
  eq(fu.progressPercent({ n_ops: 1, op: 0, progress: 40, status: 0 }), 40);
  eq(fu.progressPercent({ n_ops: 2, op: 1, progress: 50, status: 0 }), 75);
  eq(fu.progressPercent({ n_ops: 2, op: 0, progress: 0, status: 0 }), 0);
  eq(fu.progressPercent({ status: 2 }), 100);
  eq(fu.progressPercent({ n_ops: 0, op: 9, progress: 500, status: 0 }), 100);
});

/** O magistrală prefăcută: răspunde la apeluri și trimite semnalele date după „Update”. */
function fakeBus(signals, { updateError } = {}) {
  const calls = [];
  const listeners = new Set();
  const MON = '/org/freedesktop/portal/Flatpak/update_monitor/1_9/1';
  const bus = {
    calls,
    closed: false,
    onSignal: (fn) => listeners.add(fn),
    close: () => (bus.closed = true),
    async call(o) {
      calls.push(o.member);
      if (o.member === 'CreateUpdateMonitor') return [MON];
      if (o.member === 'Update') {
        if (updateError) throw new Error(updateError);
        setTimeout(() => {
          for (const p of signals) for (const fn of listeners) fn({ type: 4, path: p.path || MON, member: 'Progress', body: [p] });
        }, 5);
      }
      return [];
    },
  };
  return bus;
}

test('portalul: pașii (AddMatch, monitor, Update, Close), progresul și rezultatul gata / nimic nou / eroare', async () => {
  let bus = fakeBus([{ n_ops: 1, op: 0, progress: 30, status: 0 }, { path: '/alt/monitor', status: 3, error_message: 'nu e al meu' }, { n_ops: 1, op: 0, progress: 100, status: 2 }]);
  const seen = [];
  eq(await fu.portalUpdate({ connect: async () => bus, onProgress: (p) => seen.push(p) }), 'done');
  eq(seen, [30, 100], 'semnalele altui monitor nu contează');
  eq(bus.calls, ['AddMatch', 'CreateUpdateMonitor', 'Update', 'Close']);
  bus = fakeBus([{ status: 1 }]);
  eq(await fu.portalUpdate({ connect: async () => bus }), 'empty');
  bus = fakeBus([{ status: 3, error: 'org.freedesktop.DBus.Error.AccessDenied', error_message: 'Application update not allowed' }]);
  let msg = '';
  try {
    await fu.portalUpdate({ connect: async () => bus });
  } catch (e) {
    msg = e.message;
  }
  eq(msg, 'Application update not allowed');
  await rejects(() => fu.portalUpdate({ connect: async () => fakeBus([], { updateError: 'Already installing' }) }), 'apelul Update refuzat');
  await rejects(() => fu.portalUpdate({ connect: async () => fakeBus([]), idleMs: 50 }), 'fără nicio veste');
});

/** Un proces prefăcut pentru flatpak-spawn. */
function fakeRun(out, { code = 0, fail = false, silent = false } = {}) {
  const runs = [];
  const run = (cmd, args) => {
    runs.push([cmd, ...args]);
    const ch = new EventEmitter();
    ch.stdout = new EventEmitter();
    ch.kill = () => ch.emit('close', null);
    ch.unref = () => {};
    setTimeout(() => {
      if (fail) return ch.emit('error', new Error('ENOENT'));
      if (out) ch.stdout.emit('data', Buffer.from(out));
      if (!silent) ch.emit('close', code);
    }, 5);
    return ch;
  };
  run.runs = runs;
  return run;
}

test('versiunea cea mai nouă instalată: citită din metainfo prin flatpak-spawn --latest-version; altfel null', async () => {
  const run = fakeRun('release version="1.47.0"\n');
  eq(await fu.latestVersion({ run }), '1.47.0');
  eq(run.runs[0].slice(0, 4), ['flatpak-spawn', '--latest-version', 'sh', '-c']);
  ok(run.runs[0][4].includes('/app/share/metainfo/ro.oni.StudioMaster.metainfo.xml'));
  eq(await fu.latestVersion({ run: fakeRun('') }), null);
  eq(await fu.latestVersion({ run: fakeRun('', { fail: true }) }), null);
  eq(await fu.latestVersion({ run: fakeRun('', { silent: true }), timeoutMs: 30 }), null);
});

test('repornirea în versiunea nouă: gata când noul program a plecat; eroare dacă flatpak-spawn iese înainte', async () => {
  const run = fakeRun('pornit\n', { silent: true });
  eq(await fu.relaunchLatest({ run }), true);
  eq(run.runs[0].slice(0, 3), ['flatpak-spawn', '--latest-version', 'sh']);
  ok(/exec >\/dev\/null 2>&1 <\/dev\/null; sleep 2; exec studio-master-run$/.test(run.runs[0][4]), 'ieșirile închise, așteaptă, pornește');
  await rejects(() => fu.relaunchLatest({ run: fakeRun('', { code: 1 }) }));
  await rejects(() => fu.relaunchLatest({ run: fakeRun('', { fail: true }) }));
});

group('actualizarea Flatpak: o magistrală adevărată');
const hasDaemon = process.platform === 'linux' && spawnSync('sh', ['-c', 'command -v dbus-daemon']).status === 0;
test('legătura, apelurile, erorile și semnalele pe o magistrală D-Bus pornită acum (dacă există dbus-daemon)', async () => {
  if (!hasDaemon) return;
  const d = spawn('dbus-daemon', ['--session', '--nofork', '--nopidfile', '--print-address=1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const address = await new Promise((res, rej) => {
      let s = '';
      d.stdout.on('data', (x) => {
        s += x;
        if (s.includes('\n')) res(s.trim());
      });
      d.on('error', rej);
      setTimeout(() => rej(new Error('dbus-daemon nu a pornit')), 5000);
    });
    const a = await fu.connectBus(address);
    const b = await fu.connectBus(address);
    ok(/^:1\.\d+$/.test(a.name), a.name);
    const [names] = await a.call({ dest: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', member: 'ListNames' });
    ok(names.includes(a.name) && names.includes(b.name));
    let err = '';
    try {
      await a.call({ dest: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', member: 'NuExista' });
    } catch (e) {
      err = e.dbusName;
    }
    eq(err, 'org.freedesktop.DBus.Error.UnknownMethod');
    // b trimite un semnal „Progress” direct lui a (cum face portalul)
    const got = new Promise((r) => a.onSignal((m) => r(m)));
    b.signal({ path: '/m/1', iface: 'org.freedesktop.portal.Flatpak.UpdateMonitor', member: 'Progress', dest: a.name, sig: 'a{sv}', body: [{ status: ['u', 2], progress: ['u', 100], error_message: ['s', 'ț'] }] });
    const m = await got;
    eq([m.path, m.member, m.body[0].status, m.body[0].error_message], ['/m/1', 'Progress', 2, 'ț']);
    a.close();
    b.close();
  } finally {
    d.kill();
  }
});
