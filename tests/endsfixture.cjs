// O „înregistrare” de probă pentru capetele înregistrării (1.44), făcută pe loc: silabe cu ton, cuvinte inventate, nimic
// din fișierele proprietarului. Vorbirea obișnuită urcă și coboară pe fiecare silabă; la sfârșit (dacă `recited`) două
// fraze spuse pe aceeași notă, cu silabe ținute, ca o binecuvântare spusă pe ton. Cu `music`, înainte de prima frază
// se aude 2 s un acord (ca o muzică fără cuvinte). Folosit de tests/ends.test.mjs și tests/ui.test.cjs.
const R = 16000;

function endsSample({ recited = true, music = false, lead = 1.2 } = {}) {
  const parts = [];
  const words = [];
  let t = 0;
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const push = (p) => {
    parts.push(p);
    t += p.length / R;
  };
  const quiet = (s) => Float32Array.from({ length: Math.round(s * R) }, (_, i) => 0.0008 * Math.sin(i * 0.37) + 0.0006 * (rnd() - 0.5));
  // o silabă: tonul alunecă de la fa la fb (Hz), cu 5 armonice
  const syl = (fa, fb, amp, dur) => {
    const n = Math.round(dur * R);
    const x = new Float32Array(n);
    let ph = 0;
    for (let k = 0; k < n; k++) {
      const f = fa + (fb - fa) * (k / n);
      ph += (2 * Math.PI * f) / R;
      let v = 0;
      for (let hh = 1; hh <= 5; hh++) v += Math.sin(hh * ph) / hh;
      x[k] = amp * Math.sin((Math.PI * k) / n) * v;
    }
    return x;
  };
  const phrase = (text, { onNote = false } = {}) => {
    let f = 120 + 80 * rnd();
    for (const w of text.split(' ')) {
      const t0 = t;
      const ns = Math.max(1, Math.min(4, Math.round(w.length / 3)));
      for (let k = 0; k < ns; k++) {
        if (k) push(quiet(0.04));
        if (onNote) push(syl(165, 165.5, 0.1, 0.42));
        else {
          const g = f * Math.pow(2, (rnd() * 6 - 3) / 12); // intonația: până la 3 semitonuri pe o silabă
          push(syl(f, g, 0.08 + 0.08 * rnd(), 0.14 + 0.1 * rnd()));
          f = Math.min(240, Math.max(100, g * Math.pow(2, (rnd() * 4 - 2) / 12)));
        }
      }
      words.push({ w, t0, t1: t });
      push(quiet(0.08 + 0.06 * rnd()));
    }
  };
  if (music) {
    push(quiet(0.6));
    const n = 2 * R;
    const m = new Float32Array(n);
    for (let k = 0; k < n; k++) m[k] = 0.05 * (Math.sin((2 * Math.PI * 220 * k) / R) + Math.sin((2 * Math.PI * 277.2 * k) / R) + Math.sin((2 * Math.PI * 329.6 * k) / R)) * Math.min(1, k / 800, (n - k) / 800);
    push(m);
    push(quiet(0.8));
  } else push(quiet(lead));
  phrase('Iubiți frați și surori,');
  push(quiet(0.9));
  phrase('mai așteptăm puțin să se așeze toată lumea');
  push(quiet(2.2));
  phrase('cei din spate vă rog să vă apropiați');
  push(quiet(1.8));
  phrase('așa, mulțumesc');
  push(quiet(1.6));
  phrase('Astăzi ne oprim la cuvintele din Evanghelia citită mai devreme');
  push(quiet(0.8));
  phrase('care ne vorbesc despre răbdare și despre bucuria așteptării');
  push(quiet(1.1));
  phrase('Postul acesta este un drum pe care îl facem împreună');
  push(quiet(0.7));
  phrase('fiecare cu pasul lui dar toți spre aceeași lumină');
  push(quiet(1.3));
  phrase('Să ne amintim în fiecare zi de cei de lângă noi');
  push(quiet(0.9));
  phrase('și să nu uităm că bucuria împărțită se face mai mare');
  push(quiet(1.0));
  phrase('Vă doresc un post binecuvântat');
  push(quiet(1.4));
  phrase('Binecuvântarea Domnului peste voi toți', { onNote: recited });
  push(quiet(0.6));
  phrase('acum și pururea și în vecii vecilor', { onNote: recited });
  push(quiet(1.5));
  const x = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    x.set(p, o);
    o += p.length;
  }
  return { x, words, dur: x.length / R, sr: R };
}

module.exports = { endsSample };
