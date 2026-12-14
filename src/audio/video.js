// Filmul din Multitrack (1.30, ca pista video din Cool Edit Pro; varianta C aleasă de proprietar: imaginea în fila
// „Video” din bara din stânga). Aici: ce fișiere sunt filme, citirea datelor lor și „Exportă filmul cu mixul” — imaginea
// se copiază pachet cu pachet, fără să fie decodată și codată din nou (fără pierdere de calitate), iar sunetul se
// înlocuiește cu mixul. Citirea și scrierea containerelor (MP4 / MOV / WebM / MKV) le face biblioteca Mediabunny
// (MPL-2.0); sunetul AAC îl codează extensia ei bazată pe codorul AAC din FFmpeg (WASM), fiindcă Chromium pe Linux nu
// are codor AAC.

import {
  Input,
  ALL_FORMATS,
  BlobSource,
  BufferSource,
  Output,
  Mp4OutputFormat,
  WebMOutputFormat,
  StreamTarget,
  BufferTarget,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  AudioSampleSource,
  AudioSample,
  canEncodeAudio,
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';

export const VIDEO_EXT = ['mp4', 'm4v', 'mov', 'webm', 'mkv'];
const extOf = (name) => String(name || '').split('.').pop().toLowerCase();
export const isVideoName = (name) => VIDEO_EXT.includes(extOf(name));
export const VIDEO_MIME = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska' };
export const videoMime = (name) => VIDEO_MIME[extOf(name)] || 'video/mp4';

/** Sunetul filmului exportat: debitele din fereastră (kb/s). */
export const VIDEO_KBPS = [128, 192, 256];

const inputOf = (src) => new Input({ source: typeof Blob !== 'undefined' && src instanceof Blob ? new BlobSource(src) : new BufferSource(src), formats: ALL_FORMATS });

/** Codecurile de imagine pe care le poate primi fiecare container (fără conversie). */
const MP4_VIDEO = ['avc', 'hevc', 'vp9', 'av1'];
const WEBM_VIDEO = ['vp8', 'vp9', 'av1'];

/**
 * Ce fel de fișier iese la „Exportă filmul cu mixul”: 'webm' (imagine VP8 / VP9 / AV1 din WebM / MKV, sunet Opus) sau
 * 'mp4' (H.264, H.265, VP9, AV1, sunet AAC); null dacă imaginea n-are cum să fie copiată.
 */
export function videoOutputKind({ container, codec }) {
  const c = String(container || '').toLowerCase();
  if ((c.includes('webm') || c.includes('matroska') || c === 'mkv') && WEBM_VIDEO.includes(codec)) return 'webm';
  if (MP4_VIDEO.includes(codec)) return 'mp4';
  if (WEBM_VIDEO.includes(codec)) return 'webm';
  return null;
}

/** Numele codecurilor, pentru oameni. */
export const CODEC_NAMES = { avc: 'H.264', hevc: 'H.265', vp8: 'VP8', vp9: 'VP9', av1: 'AV1', aac: 'AAC', opus: 'Opus', mp3: 'MP3', vorbis: 'Vorbis', flac: 'FLAC', ac3: 'AC-3' };
export const codecName = (c) => CODEC_NAMES[c] || (c ? String(c).toUpperCase() : '?');

/**
 * Datele filmului: {duration (s, a imaginii), width, height, fps (sau null), codec, hasAudio, audioCodec, container}.
 * `src` = Blob sau ArrayBuffer. Întoarce null dacă fișierul nu are imagine.
 */
export async function probeVideo(src) {
  const input = inputOf(src);
  try {
    const v = await input.getPrimaryVideoTrack();
    if (!v) return null;
    const a = await input.getPrimaryAudioTrack();
    const format = await input.getFormat();
    let duration = await v.computeDuration();
    if (!(duration > 0)) duration = await input.computeDuration();
    let fps = null;
    try {
      const m = await v.computeFrameRateMetrics();
      fps = m.underlyingFrameRate || m.bestGuessFrameRate || null;
    } catch {
      /* fără cadre/s */
    }
    return {
      duration,
      width: v.displayWidth,
      height: v.displayHeight,
      fps: fps ? Math.round(fps * 1000) / 1000 : null,
      codec: v.codec,
      hasAudio: !!a,
      audioCodec: a ? a.codec : null,
      container: format && format.name ? format.name : '',
    };
  } finally {
    input.dispose();
  }
}

/**
 * Un `WritableStream` pentru Mediabunny care scrie într-un „sink” al programului ({write, patch}): bucățile vin cu
 * poziția lor; ce e după capăt se adaugă, ce cade peste octeți deja scriși (de ex. lungimea blocului „mdat” din MP4,
 * scrisă la sfârșit) se rescrie cu `patch`.
 */
export function sinkWritable(sink) {
  let written = 0;
  const own = (u8) => (u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8 : u8.slice());
  return new WritableStream({
    async write({ data, position }) {
      const p = position == null ? written : position;
      if (p > written) {
        await sink.write(new Uint8Array(p - written));
        written = p;
      }
      if (p < written) {
        const k = Math.min(data.length, written - p);
        await sink.patch(p, own(data.subarray(0, k)));
        if (k < data.length) {
          await sink.write(own(data.subarray(k)));
          written += data.length - k;
        }
        return;
      }
      await sink.write(own(data));
      written += data.length;
    },
  });
}

let aacReady = null;
async function ensureAac() {
  if (!aacReady)
    aacReady = (async () => {
      if (!(await canEncodeAudio('aac'))) registerAacEncoder();
    })();
  return aacReady;
}

/**
 * „Exportă filmul cu mixul”: imaginea din `src` (Blob / ArrayBuffer) copiată fără schimbări, cu sunetul `audio`
 * ({sampleRate, channels: Float32Array[]}, de la începutul filmului) în locul celui vechi. Scrie în `sink` (dacă e
 * dat) sau întoarce octeții. Întoarce {kind ('mp4' | 'webm'), audioCodec, mime, bytes?, packets}.
 */
export async function exportVideoWithAudio({ src, audio, sink = null, kbps = 192, onProgress = null, signal = null }) {
  const input = inputOf(src);
  try {
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('no-video');
    const format = await input.getFormat();
    const kind = videoOutputKind({ container: format && format.name, codec: vt.codec });
    if (!kind) throw new Error(`codec:${vt.codec}`);
    const audioCodec = kind === 'webm' ? 'opus' : 'aac';
    if (audioCodec === 'aac') await ensureAac();
    else if (!(await canEncodeAudio('opus'))) throw new Error('opus');
    const target = sink ? new StreamTarget(sinkWritable(sink), { chunked: true, chunkSize: 4 * 1024 * 1024 }) : new BufferTarget();
    const output = new Output({ format: kind === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: false }), target });
    const vsrc = new EncodedVideoPacketSource(vt.codec);
    let fps = null;
    try {
      const m = await vt.computeFrameRateMetrics();
      fps = m.underlyingFrameRate || null;
    } catch {
      /* fără */
    }
    output.addVideoTrack(vsrc, { rotation: vt.rotation, ...(fps ? { frameRate: fps } : {}) });
    const asrc = new AudioSampleSource({ codec: audioCodec, bitrate: Math.round(kbps * 1000) });
    output.addAudioTrack(asrc);
    await output.start();
    const decoderConfig = await vt.getDecoderConfig();
    const duration = Math.max(1e-6, await vt.computeDuration());
    const sr = audio.sampleRate;
    const chs = audio.channels.slice(0, 2);
    const nch = chs.length;
    const total = chs[0].length;
    const BLOCK = Math.max(1024, Math.round(sr / 2));
    let at = 0;
    const pushAudio = async (untilSec) => {
      while (at < total && at / sr < untilSec) {
        const n = Math.min(BLOCK, total - at);
        const data = new Float32Array(n * nch);
        for (let c = 0; c < nch; c++) data.set(chs[c].subarray(at, at + n), c * n);
        const sample = new AudioSample({ data, format: 'f32-planar', numberOfChannels: nch, sampleRate: sr, timestamp: at / sr });
        await asrc.add(sample);
        sample.close();
        at += n;
      }
    };
    const abort = async () => {
      await output.cancel();
      const e = new Error('Abort');
      e.name = 'AbortError';
      throw e;
    };
    let first = true;
    let packets = 0;
    const psink = new EncodedPacketSink(vt);
    for await (const pkt of psink.packets()) {
      if (signal && signal.aborted) await abort();
      await pushAudio(pkt.timestamp + 1);
      await vsrc.add(pkt, first && decoderConfig ? { decoderConfig } : undefined);
      first = false;
      packets++;
      if (onProgress && packets % 10 === 0) await onProgress(Math.min(0.99, Math.max(0, pkt.timestamp / duration)));
    }
    if (signal && signal.aborted) await abort();
    await pushAudio(Infinity);
    vsrc.close();
    asrc.close();
    await output.finalize();
    if (onProgress) await onProgress(1);
    return { kind, audioCodec, mime: kind === 'webm' ? 'video/webm' : 'video/mp4', packets, bytes: sink ? null : new Uint8Array(target.buffer) };
  } finally {
    input.dispose();
  }
}

/** Sunetul filmului, cât ține imaginea (`duration` s), la rata `sr`: mixul tăiat sau completat cu liniște. */
export function fitAudio(channels, sr, duration) {
  const n = Math.max(1, Math.round(duration * sr));
  return channels.map((ch) => {
    if (ch.length === n) return ch;
    const out = new Float32Array(n);
    out.set(ch.subarray(0, Math.min(n, ch.length)));
    return out;
  });
}
