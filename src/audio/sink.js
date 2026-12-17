// Scrierile într-un fișier, strânse în bucăți mari (1.50). Separat de export.js, ca să se poată testa în Node.

/**
 * Strânge scrierile mici într-una mare (1.50): în program, fiecare scriere trece din fereastră în procesul principal,
 * iar o mie de scrieri de 256 KB merg mult mai încet decât câteva de 4 MB. Ordinea rămâne aceeași; înainte de
 * `patch` și de `close` se scrie tot ce s-a strâns.
 */
export function bufferedSink(sink, size = 4 * 1048576) {
  if (!sink || sink.buffered) return sink;
  let parts = [];
  let have = 0;
  // o scriere poate fi „în drum” cât se pregătește următoarea bucată (procesul principal scrie pe disc în paralel)
  let pending = null;
  const send = async (data) => {
    if (pending) await pending;
    pending = sink.write(data);
    pending.catch(() => {}); // eroarea se vede la următorul await
  };
  const flush = async () => {
    if (!have) return;
    let data = parts[0];
    if (parts.length > 1) {
      data = new Uint8Array(have);
      let o = 0;
      for (const p of parts) {
        data.set(p, o);
        o += p.length;
      }
    }
    parts = [];
    have = 0;
    await send(data);
  };
  const drain = async () => {
    await flush();
    if (pending) {
      const p = pending;
      pending = null;
      await p;
    }
  };
  return {
    buffered: true,
    path: sink.path,
    async write(u8) {
      if (!u8 || !u8.length) return;
      parts.push(u8);
      have += u8.length;
      if (have >= size) await flush();
    },
    patch: sink.patch
      ? async (offset, bytes) => {
          await drain();
          return sink.patch(offset, bytes);
        }
      : undefined,
    async close() {
      await drain();
      return sink.close();
    },
    abort: () => {
      parts = [];
      have = 0;
      return sink.abort && sink.abort();
    },
  };
}
