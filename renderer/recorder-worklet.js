// Procesorul care culege sunetul de la microfon, eșantion cu eșantion, în firul audio.
// Pornește exact la cadrul cerut (ca înregistrarea să fie aliniată cu redarea celorlalte piste)
// și trimite bucăți de câte 4096 de cadre către program.

// 1.51: 1024 de cadre (~23 ms) în loc de 4096 (~93 ms): unda din timpul înregistrării crește lin, nu în trepte
const CHUNK = 1024;

class StudioMasterRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.state = 'idle'; // idle | armed | rec | paused | resuming
    this.startFrame = 0;
    this.nch = 0;
    this.buf = null;
    this.n = 0;
    this.port.onmessage = (e) => {
      const m = e.data || {};
      if (m.cmd === 'start') {
        this.startFrame = m.atFrame || 0;
        this.state = 'armed';
        this.nch = 0;
        this.buf = null;
        this.n = 0;
      } else if (m.cmd === 'pause') {
        // 1.50: pauză — ce s-a strâns pleacă acum, apoi nu se mai culege nimic până la „resume”
        if (this.state === 'rec') this.flush();
        if (this.state === 'rec' || this.state === 'resuming') this.state = 'paused';
        this.port.postMessage({ paused: true });
      } else if (m.cmd === 'resume') {
        // continuă exact la cadrul cerut (în Multitrack, odată cu redarea celorlalte piste)
        if (this.state === 'paused') {
          this.resumeFrame = m.atFrame || 0;
          this.state = 'resuming';
        }
      } else if (m.cmd === 'stop') {
        this.flush();
        this.state = 'idle';
        this.port.postMessage({ done: true });
      }
    };
  }

  flush() {
    if (!this.buf || !this.n) return;
    const out = this.buf.map((c) => c.slice(0, this.n));
    this.port.postMessage({ chunk: out }, out.map((c) => c.buffer));
    this.buf = this.buf.map(() => new Float32Array(CHUNK));
    this.n = 0;
  }

  process(inputs) {
    const inp = inputs[0];
    if (this.state === 'idle' || this.state === 'paused' || !inp || !inp.length) return true;
    const len = inp[0].length;
    let from = 0;
    if (this.state === 'resuming') {
      if (currentFrame + len <= this.resumeFrame) return true;
      from = Math.max(0, this.resumeFrame - currentFrame);
      this.state = 'rec';
    }
    if (this.state === 'armed') {
      // începe exact la cadrul cerut
      if (currentFrame + len <= this.startFrame) return true;
      from = Math.max(0, this.startFrame - currentFrame);
      this.state = 'rec';
      this.nch = inp.length;
      this.buf = Array.from({ length: this.nch }, () => new Float32Array(CHUNK));
      this.port.postMessage({ started: currentFrame + from, channels: this.nch });
    }
    for (let i = from; i < len; i++) {
      for (let c = 0; c < this.nch; c++) this.buf[c][this.n] = (inp[c] || inp[0])[i];
      if (++this.n === CHUNK) this.flush();
    }
    return true;
  }
}

registerProcessor('studio-master-recorder', StudioMasterRecorder);
