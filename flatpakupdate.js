// Actualizarea pachetului Flatpak din interiorul programului (1.47), fără comenzi:
//  - întreabă portalul Flatpak (org.freedesktop.portal.Flatpak, „UpdateMonitor”) să aducă versiunea nouă din depozitul
//    de unde a fost instalat programul (depozitul semnat de pe GitHub Pages); prima dată sistemul întreabă o singură
//    dată dacă programul are voie să se actualizeze singur;
//  - află ce versiune e instalată acum (pornind pe scurt cea mai nouă versiune instalată, cu flatpak-spawn) și
//    repornește programul în ea.
// Portalul ține „monitorul” doar cât trăiește legătura care l-a cerut, așa că vorbim cu magistrala D-Bus direct, pe
// o singură legătură (un client mic, doar cât trebuie aici: apeluri, răspunsuri, erori și semnale).

const net = require('node:net');
const { spawn } = require('node:child_process');

const ID = 'ro.oni.StudioMaster';
const PORTAL = 'org.freedesktop.portal.Flatpak';
const PORTAL_PATH = '/org/freedesktop/portal/Flatpak';
const MONITOR_IFACE = 'org.freedesktop.portal.Flatpak.UpdateMonitor';

// ---------- semnăturile D-Bus ----------

/** „a{sv}” → [{t:'a', of:{t:'{', k:{t:'s'}, v:{t:'v'}}}] */
function parseSig(sig) {
  let i = 0;
  const one = () => {
    const c = sig[i++];
    if (c === undefined) throw new Error('semnătură D-Bus incompletă');
    if (c === 'a') return { t: 'a', of: one() };
    if (c === '(') {
      const items = [];
      while (sig[i] !== ')') {
        if (i >= sig.length) throw new Error('semnătură D-Bus incompletă');
        items.push(one());
      }
      i++;
      return { t: '(', items };
    }
    if (c === '{') {
      const k = one();
      const v = one();
      if (sig[i++] !== '}') throw new Error('semnătură D-Bus greșită');
      return { t: '{', k, v };
    }
    if ('ybnqiuxtdsogvh'.includes(c)) return { t: c };
    throw new Error(`tip D-Bus necunoscut: ${c}`);
  };
  const out = [];
  while (i < sig.length) out.push(one());
  return out;
}

function alignOf(node) {
  switch (node.t) {
    case 'y':
    case 'g':
    case 'v':
      return 1;
    case 'n':
    case 'q':
      return 2;
    case 'x':
    case 't':
    case 'd':
    case '(':
    case '{':
      return 8;
    default:
      return 4; // b i u h s o a
  }
}

class Writer {
  constructor() {
    this.b = Buffer.alloc(256);
    this.n = 0;
  }
  ensure(k) {
    if (this.n + k <= this.b.length) return;
    const nb = Buffer.alloc(Math.max(this.b.length * 2, this.n + k));
    this.b.copy(nb, 0, 0, this.n);
    this.b = nb;
  }
  align(a) {
    while (this.n % a) this.u8(0);
  }
  u8(v) {
    this.ensure(1);
    this.b[this.n++] = v & 255;
  }
  num(size, fn, v) {
    this.align(size);
    this.ensure(size);
    this.b[fn](v, this.n);
    this.n += size;
  }
  raw(buf) {
    this.ensure(buf.length);
    buf.copy(this.b, this.n);
    this.n += buf.length;
  }
  str(s) {
    const d = Buffer.from(String(s), 'utf8');
    this.num(4, 'writeUInt32LE', d.length);
    this.raw(d);
    this.u8(0);
  }
  sig(s) {
    const d = Buffer.from(String(s), 'ascii');
    this.u8(d.length);
    this.raw(d);
    this.u8(0);
  }
  done() {
    return this.b.subarray(0, this.n);
  }
}

function writeVal(w, node, v) {
  switch (node.t) {
    case 'y':
      return w.u8(v);
    case 'b':
      return w.num(4, 'writeUInt32LE', v ? 1 : 0);
    case 'n':
      return w.num(2, 'writeInt16LE', v);
    case 'q':
      return w.num(2, 'writeUInt16LE', v);
    case 'i':
      return w.num(4, 'writeInt32LE', v);
    case 'u':
    case 'h':
      return w.num(4, 'writeUInt32LE', v >>> 0);
    case 'x':
      return w.num(8, 'writeBigInt64LE', BigInt(v));
    case 't':
      return w.num(8, 'writeBigUInt64LE', BigInt(v));
    case 'd':
      return w.num(8, 'writeDoubleLE', v);
    case 's':
    case 'o':
      return w.str(v);
    case 'g':
      return w.sig(v);
    case 'v': {
      const [sig, val] = v;
      const nodes = parseSig(sig);
      if (nodes.length !== 1) throw new Error('o variantă D-Bus are un singur tip');
      w.sig(sig);
      return writeVal(w, nodes[0], val);
    }
    case 'a': {
      w.align(4);
      const at = w.n;
      w.num(4, 'writeUInt32LE', 0);
      w.align(alignOf(node.of));
      const start = w.n;
      let items = v || [];
      if (node.of.t === '{' && !Array.isArray(items)) items = Object.entries(items);
      if (node.of.t === 'y' && Buffer.isBuffer(items)) items = [...items];
      for (const it of items) writeVal(w, node.of, it);
      w.b.writeUInt32LE(w.n - start, at);
      return undefined;
    }
    case '(':
      w.align(8);
      node.items.forEach((n, i) => writeVal(w, n, v[i]));
      return undefined;
    case '{':
      w.align(8);
      writeVal(w, node.k, v[0]);
      return writeVal(w, node.v, v[1]);
    default:
      throw new Error(`tip D-Bus necunoscut: ${node.t}`);
  }
}

class Reader {
  constructor(buf, le = true) {
    this.b = buf;
    this.n = 0;
    this.le = le;
  }
  align(a) {
    this.n = Math.ceil(this.n / a) * a;
  }
  need(k) {
    if (this.n + k > this.b.length) throw new Error('mesaj D-Bus prea scurt');
  }
  u8() {
    this.need(1);
    return this.b[this.n++];
  }
  num(size, le, be) {
    this.align(size);
    this.need(size);
    const v = this.b[this.le ? le : be](this.n);
    this.n += size;
    return v;
  }
  u32() {
    return this.num(4, 'readUInt32LE', 'readUInt32BE');
  }
  str() {
    const len = this.u32();
    this.need(len + 1);
    const s = this.b.toString('utf8', this.n, this.n + len);
    this.n += len + 1;
    return s;
  }
  sig() {
    const len = this.u8();
    this.need(len + 1);
    const s = this.b.toString('ascii', this.n, this.n + len);
    this.n += len + 1;
    return s;
  }
}

/** Citește o valoare; variantele dau direct valoarea, dicționarele dau un obiect. */
function readVal(r, node) {
  switch (node.t) {
    case 'y':
      return r.u8();
    case 'b':
      return r.u32() !== 0;
    case 'n':
      return r.num(2, 'readInt16LE', 'readInt16BE');
    case 'q':
      return r.num(2, 'readUInt16LE', 'readUInt16BE');
    case 'i':
      return r.num(4, 'readInt32LE', 'readInt32BE');
    case 'u':
    case 'h':
      return r.u32();
    case 'x':
      return Number(r.num(8, 'readBigInt64LE', 'readBigInt64BE'));
    case 't':
      return Number(r.num(8, 'readBigUInt64LE', 'readBigUInt64BE'));
    case 'd':
      return r.num(8, 'readDoubleLE', 'readDoubleBE');
    case 's':
    case 'o':
      return r.str();
    case 'g':
      return r.sig();
    case 'v': {
      const nodes = parseSig(r.sig());
      return readVal(r, nodes[0]);
    }
    case 'a': {
      const len = r.u32();
      r.align(alignOf(node.of));
      const end = r.n + len;
      if (end > r.b.length) throw new Error('mesaj D-Bus prea scurt');
      const out = [];
      while (r.n < end) out.push(readVal(r, node.of));
      return node.of.t === '{' ? Object.fromEntries(out) : out;
    }
    case '(':
      r.align(8);
      return node.items.map((n) => readVal(r, n));
    case '{':
      r.align(8);
      return [readVal(r, node.k), readVal(r, node.v)];
    default:
      throw new Error(`tip D-Bus necunoscut: ${node.t}`);
  }
}

const FIELDS = { path: [1, 'o'], iface: [2, 's'], member: [3, 's'], error: [4, 's'], replySerial: [5, 'u'], dest: [6, 's'], sender: [7, 's'], sig: [8, 'g'] };
const FIELD_NAMES = Object.fromEntries(Object.entries(FIELDS).map(([k, [code]]) => [code, k]));
const HEADER_FIELDS = parseSig('a(yv)')[0];

/** Un mesaj D-Bus întreg (antet + conținut), little-endian. type: 1 apel, 2 răspuns, 3 eroare, 4 semnal. */
function encodeMessage({ type = 1, flags = 0, serial, body = [], ...f }) {
  const bw = new Writer();
  if (f.sig) parseSig(f.sig).forEach((n, i) => writeVal(bw, n, body[i]));
  const bodyBuf = bw.done();
  const fields = [];
  for (const [k, [code, t]] of Object.entries(FIELDS)) if (f[k] !== undefined && f[k] !== '') fields.push([code, [t, f[k]]]);
  const w = new Writer();
  w.u8(0x6c); // 'l'
  w.u8(type);
  w.u8(flags);
  w.u8(1);
  w.num(4, 'writeUInt32LE', bodyBuf.length);
  w.num(4, 'writeUInt32LE', serial);
  writeVal(w, HEADER_FIELDS, fields);
  w.align(8);
  w.raw(bodyBuf);
  return Buffer.from(w.done());
}

/** Cât are mesajul întreg (sau 0 dacă nu a venit încă destul). */
function messageLength(buf) {
  if (buf.length < 16) return 0;
  const le = buf[0] === 0x6c;
  const bodyLen = le ? buf.readUInt32LE(4) : buf.readUInt32BE(4);
  const fieldsLen = le ? buf.readUInt32LE(12) : buf.readUInt32BE(12);
  const total = Math.ceil((16 + fieldsLen) / 8) * 8 + bodyLen;
  return buf.length >= total ? total : 0;
}

function decodeMessage(buf) {
  const le = buf[0] === 0x6c;
  if (!le && buf[0] !== 0x42) throw new Error('mesaj D-Bus necunoscut');
  const r = new Reader(buf, le);
  r.n = 1;
  const type = r.u8();
  const flags = r.u8();
  r.u8();
  const bodyLen = r.u32();
  const serial = r.u32();
  const m = { type, flags, serial };
  for (const [code, value] of readVal(r, HEADER_FIELDS)) if (FIELD_NAMES[code]) m[FIELD_NAMES[code]] = value;
  r.align(8);
  const body = new Reader(buf.subarray(r.n, r.n + bodyLen), le);
  m.body = m.sig ? parseSig(m.sig).map((n) => readVal(body, n)) : [];
  return m;
}

// ---------- legătura cu magistrala ----------

/** „unix:path=/run/flatpak/bus” sau „unix:abstract=…” → calea pentru net.connect. */
function busPath(address) {
  for (const part of String(address || '').split(';')) {
    const m = /^unix:(.*)$/.exec(part.trim());
    if (!m) continue;
    const kv = Object.fromEntries(m[1].split(',').map((p) => p.split('=')).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
    if (kv.path) return kv.path;
    if (kv.abstract) return `\0${kv.abstract}`;
  }
  return null;
}

/** O legătură cu magistrala sesiunii. Întoarce {name, call(o), onSignal(fn), close()}. */
function connectBus(address = process.env.DBUS_SESSION_BUS_ADDRESS, { timeoutMs = 60000 } = {}) {
  const where = busPath(address) || (process.getuid ? `/run/user/${process.getuid()}/bus` : null);
  if (!where) return Promise.reject(new Error('nu găsesc magistrala D-Bus'));
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(where);
    let serial = 0;
    let buf = Buffer.alloc(0);
    let authed = false;
    const pending = new Map();
    const listeners = new Set();
    let closed = false;
    const fail = (e) => {
      if (closed) return;
      closed = true;
      for (const p of pending.values()) p.reject(e);
      pending.clear();
      reject(e);
      sock.destroy();
    };
    const call = (o) =>
      new Promise((res, rej) => {
        if (closed) return rej(new Error('legătura D-Bus e închisă'));
        const s = ++serial;
        const t = setTimeout(() => {
          pending.delete(s);
          rej(new Error(`D-Bus nu a răspuns: ${o.member}`));
        }, o.timeoutMs || timeoutMs);
        pending.set(s, {
          resolve: (v) => (clearTimeout(t), res(v)),
          reject: (e) => (clearTimeout(t), rej(e)),
        });
        sock.write(encodeMessage({ type: 1, serial: s, ...o }));
        return undefined;
      });
    const api = {
      name: null,
      call,
      onSignal: (fn) => listeners.add(fn),
      /** Trimite un semnal (fără răspuns). */
      signal: (o) => {
        if (!closed) sock.write(encodeMessage({ ...o, type: 4, serial: ++serial }));
      },
      close: () => {
        closed = true;
        sock.end();
      },
    };
    const onMessage = (m) => {
      if (m.type === 2 || m.type === 3) {
        const p = pending.get(m.replySerial);
        if (!p) return;
        pending.delete(m.replySerial);
        if (m.type === 2) p.resolve(m.body);
        else p.reject(Object.assign(new Error(`${m.error}: ${m.body[0] || ''}`), { dbusName: m.error }));
      } else if (m.type === 4) {
        for (const fn of listeners) fn(m);
      }
    };
    sock.on('error', fail);
    sock.on('close', () => fail(new Error('legătura D-Bus s-a închis')));
    sock.on('connect', () => {
      const uid = process.getuid ? process.getuid() : 0;
      sock.write(Buffer.concat([Buffer.from([0]), Buffer.from(`AUTH EXTERNAL ${Buffer.from(String(uid)).toString('hex')}\r\n`)]));
    });
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      if (!authed) {
        const nl = buf.indexOf('\r\n');
        if (nl < 0) return;
        const line = buf.toString('ascii', 0, nl);
        buf = buf.subarray(nl + 2);
        if (!line.startsWith('OK')) return fail(new Error(`D-Bus a refuzat legătura: ${line}`));
        authed = true;
        sock.write('BEGIN\r\n');
        call({ dest: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', member: 'Hello' })
          .then(([name]) => {
            api.name = name;
            resolve(api);
          })
          .catch(fail);
      }
      for (;;) {
        const len = messageLength(buf);
        if (!len) break;
        const one = buf.subarray(0, len);
        buf = buf.subarray(len);
        try {
          onMessage(decodeMessage(one));
        } catch (e) {
          return fail(e);
        }
      }
      return undefined;
    });
  });
}

// ---------- actualizarea ----------

/** Procentul din semnalul „Progress” al portalului (n_ops pași; op = pasul de acum, de la 0; progress 0–100). */
function progressPercent(p) {
  if (p.status === 2) return 100;
  const n = Math.max(1, Number(p.n_ops) || 1);
  const op = Math.min(n - 1, Math.max(0, Number(p.op) || 0));
  const pr = Math.min(100, Math.max(0, Number(p.progress) || 0));
  return Math.round(((op + pr / 100) / n) * 100);
}

/**
 * Cere portalului actualizarea. Întoarce 'done' (instalată), 'empty' (nimic nou în depozit) sau aruncă o eroare
 * (de ex. refuzat, fără internet, versiunea nouă cere permisiuni noi). idleMs: cât așteaptă fără nicio veste
 * (prima dată sistemul întreabă utilizatorul, deci e lung).
 */
async function portalUpdate({ onProgress, idleMs = 5 * 60000, connect = connectBus } = {}) {
  const c = await connect();
  try {
    await c.call({ dest: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus', member: 'AddMatch', sig: 's', body: [`type='signal',interface='${MONITOR_IFACE}'`] });
    const [mon] = await c.call({ dest: PORTAL, path: PORTAL_PATH, iface: PORTAL, member: 'CreateUpdateMonitor', sig: 'a{sv}', body: [[]] });
    let timer;
    const result = new Promise((resolve, reject) => {
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => reject(new Error('portalul Flatpak nu mai răspunde')), idleMs);
      };
      arm();
      c.onSignal((m) => {
        if (m.path !== mon || m.member !== 'Progress') return;
        const p = m.body[0] || {};
        arm();
        if (onProgress) onProgress(progressPercent(p), p);
        if (p.status === 1) resolve('empty');
        else if (p.status === 2) resolve('done');
        else if (p.status === 3) reject(new Error(p.error_message || p.error || 'actualizarea Flatpak nu a mers'));
      });
    });
    result.catch(() => {});
    try {
      await c.call({ dest: PORTAL, path: mon, iface: MONITOR_IFACE, member: 'Update', sig: 'sa{sv}', body: ['', []] });
      return await result;
    } finally {
      clearTimeout(timer);
      c.call({ dest: PORTAL, path: mon, iface: MONITOR_IFACE, member: 'Close', timeoutMs: 3000 }).catch(() => {});
    }
  } finally {
    setTimeout(() => c.close(), 200);
  }
}

const VERSION_CMD = `grep -o 'release version="[^"]*"' /app/share/metainfo/${ID}.metainfo.xml | head -n 1`;

/** Versiunea cea mai nouă instalată acum (poate fi mai nouă decât cea care rulează), sau null dacă nu se poate afla. */
function latestVersion({ timeoutMs = 30000, run = spawn } = {}) {
  return new Promise((resolve) => {
    let out = '';
    let ch;
    try {
      ch = run('flatpak-spawn', ['--latest-version', 'sh', '-c', VERSION_CMD], { stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return resolve(null);
    }
    const t = setTimeout(() => {
      ch.kill();
      resolve(null);
    }, timeoutMs);
    ch.stdout.on('data', (d) => (out += d));
    ch.on('error', () => (clearTimeout(t), resolve(null)));
    ch.on('close', () => {
      clearTimeout(t);
      const m = /release version="([^"]+)"/.exec(out);
      resolve(m ? m[1] : null);
    });
    return undefined;
  });
}

// pornește versiunea cea mai nouă într-un sandbox nou; „pornit” spune că a plecat, apoi așteaptă ca programul vechi să
// se închidă (o singură fereastră a programului) și să-și elibereze ieșirile
const RELAUNCH_CMD = 'echo pornit; exec >/dev/null 2>&1 </dev/null; sleep 2; exec studio-master-run';

/** Repornește programul în versiunea cea mai nouă instalată. Se termină când noul program a plecat. */
function relaunchLatest({ timeoutMs = 20000, run = spawn } = {}) {
  return new Promise((resolve, reject) => {
    let ok = false;
    const ch = run('flatpak-spawn', ['--latest-version', 'sh', '-c', RELAUNCH_CMD], { stdio: ['ignore', 'pipe', 'ignore'], detached: true });
    const t = setTimeout(() => reject(new Error('flatpak-spawn nu a pornit programul')), timeoutMs);
    ch.stdout.on('data', (d) => {
      if (!ok && /pornit/.test(String(d))) {
        ok = true;
        clearTimeout(t);
        ch.unref();
        resolve(true);
      }
    });
    ch.on('error', (e) => (clearTimeout(t), reject(e)));
    ch.on('close', (code) => {
      if (!ok) {
        clearTimeout(t);
        reject(new Error(`flatpak-spawn a ieșit (${code})`));
      }
    });
  });
}

module.exports = { parseSig, encodeMessage, decodeMessage, messageLength, busPath, connectBus, progressPercent, portalUpdate, latestVersion, relaunchLatest, VERSION_CMD, RELAUNCH_CMD };
