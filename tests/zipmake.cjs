// Face o arhivă .zip în memorie, pentru teste (1.51.2): [{name, data, method = 8, flags = 0, usize, csize}]
// (usize / csize: valori mincinoase, ca să încercăm arhive „rele”). Fără bibliotecă: zlib din Node.
'use strict';
const zlib = require('node:zlib');

function makeZip(entries) {
  const locals = [];
  const central = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data == null ? '' : e.data, 'utf8');
    const method = e.method == null ? 8 : e.method;
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const crc = zlib.crc32(raw);
    const flags = (e.flags || 0) | 0x800; // nume în UTF-8
    const usize = e.usize == null ? raw.length : e.usize;
    const csize = e.csize == null ? comp.length : e.csize;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(csize, 18);
    lh.writeUInt32LE(usize, 22);
    lh.writeUInt16LE(name.length, 26);
    locals.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(flags, 8);
    ch.writeUInt16LE(method, 10);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(csize, 20);
    ch.writeUInt32LE(usize, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Textul unui fișier .smtheme. */
function themeText(name, wave, extra = {}) {
  return JSON.stringify({ app: 'Studio Master', kind: 'theme', version: 1, name, parts: { bg: '#101418', panel: '#1b2027', text: '#eeeeee', accent: '#3399ff', wave, playhead: '#ffd84a', head: '#14181e', ...extra } });
}

module.exports = { makeZip, themeText };
