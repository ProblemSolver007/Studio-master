// Filmul din Multitrack (1.30, ca pista video din Cool Edit Pro; proprietarul a ales varianta C: imaginea în fila
// „Video” din bara din stânga):
//  - un rând „Video” sub riglă, cu imagini mici din film (se trage ca să-l potrivești în timp; sunetul lui vine după el);
//  - fila „Video” din bara din stânga: imaginea (sincronizată cu redarea și înregistrarea; oprit = cadrul de la cursor),
//    datele filmului, „Începe la”, sunetul pe o pistă, schimbarea / scoaterea filmului și „Exportă filmul cu mixul”.
// Un singur film pe proiect. Locul lui intră în istoric (Ctrl+Z) și în fișierul proiectului (vezi state/project.js).

import { h, icon, toast, modal, confirmBox, progressBox, fitCanvas, css, showMenu } from './dom.js';
import { formatTime, clamp } from '../audio/util.js';
import { parseTimeFmt } from '../audio/timefmt.js';
import { createTrack, createClip, snapshotTracks, uid, findClip, projectDuration } from '../state/project.js';
import { decodeAudio } from '../audio/engine.js';
import { PeakCache } from '../audio/peaks.js';
import { mixdownProject } from '../audio/export.js';
import { probeVideo, videoMime, videoOutputKind, exportVideoWithAudio, fitAudio, codecName, VIDEO_KBPS } from '../audio/video.js';
import { getSettings, setSettings, addRecent } from '../settings.js';
import * as platform from '../platform.js';
import { _t, dec } from '../i18n.js';

export const VIDEO_ROW_H = 66;
const THUMB_STEP = 0.04; // cheia imaginilor mici: momentul rotunjit la 40 ms
const MAX_THUMBS = 600;
const fmtFps = (f) => (f ? String(Math.round(f * 100) / 100).replace('.', dec()) : '?');

export class VideoTrack {
  constructor(mt) {
    this.mt = mt;
    this.media = new Map(); // mediaId -> {blob, url, aspect, thumbs: Map}
    this.missing = false;
    this.lastSeek = 0;
    this.pendingSeek = null;
    this.thumbQueue = [];
    this.pumping = false;
    this.big = false;

    // ---- rândul de sub riglă
    this.canvas = h('canvas', { class: 'video-canvas', 'data-role': 'video-lane', 'aria-label': _t('Filmul pe linia timpului') });
    this.cornerInfo = h('div', { class: 'vc-info', 'data-role': 'video-info' });
    this.cornerName = h('span', { class: 'vc-name' });
    const soundBtn = h('button', { type: 'button', class: 'vc-btn', 'data-role': 'video-sound', title: _t('Pune sunetul filmului pe o pistă nouă') }, _t('♪ Sunetul pe pistă'));
    soundBtn.addEventListener('click', () => this.soundToTrack());
    const removeBtn = h('button', { type: 'button', class: 'vc-btn', 'data-role': 'video-remove', title: _t('Scoate filmul din proiect (pistele rămân)') }, _t('✕ Scoate'));
    removeBtn.addEventListener('click', () => this.remove());
    this.corner = h(
      'div',
      { class: 'mt-corner video-corner', 'data-role': 'video-corner' },
      h('div', { class: 'vc-title' }, h('i', { class: 'vc-dot' }), h('span', {}, _t('Video')), this.cornerName),
      this.cornerInfo,
      h('div', { class: 'vc-btns' }, soundBtn, removeBtn),
    );
    // filmul ascuns din care se fac imaginile mici (în pagină, ca să se decodeze cadrele)
    this.thumbEl = h('video', { class: 'video-thumb-src', 'aria-hidden': 'true', preload: 'auto' });
    this.thumbEl.muted = true;
    this.laneWrap = h('div', { class: 'video-wrap' }, this.canvas, this.thumbEl);
    this.row = h('div', { class: 'mt-video-row', 'data-role': 'video-row', hidden: true }, this.corner, this.laneWrap);
    this.canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    this.canvas.addEventListener('pointermove', (e) => this.onHover(e));
    this.canvas.addEventListener('dblclick', (e) => {
      if (this.hitFilm(e)) this.showTab();
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.menu(e.clientX, e.clientY);
    });

    // ---- fila „Video” din bara din stânga
    this.el = h('video', { class: 'vp-video', 'data-role': 'video-player', preload: 'auto', playsinline: '' });
    this.el.muted = true; // sunetul filmului e pe pista lui
    this.el.addEventListener('seeked', () => {
      if (this.pendingSeek == null) return;
      const t = this.pendingSeek;
      this.pendingSeek = null;
      if (Math.abs(this.el.currentTime - t) > 0.01) this.el.currentTime = t;
    });
    this.outside = h('div', { class: 'vp-outside', 'data-role': 'video-outside' });
    this.screen = h('div', { class: 'vp-screen', 'data-role': 'video-screen', title: _t('Clic: imaginea mare, peste piste (încă un clic o readuce aici)') }, this.el, this.outside);
    this.screen.addEventListener('click', () => this.toggleBig());
    this.tc = h('div', { class: 'vp-tc', 'data-role': 'video-tc' }, '00:00.000');
    this.dock = h('div', { class: 'vp-dock' }, this.screen);
    this.panel = h('div', { class: 'video-panel', 'data-role': 'video-panel' });
    this.renderPanel();
  }

  get v() {
    return this.mt.project.video || null;
  }

  get cur() {
    const v = this.v;
    return v ? this.media.get(v.mediaId) || null : null;
  }

  // ---------------------------------------------------------------- adăugare / scoatere
  /** „Film” / „Adaugă un film…”: alegi fișierul. */
  async addDialog() {
    let f;
    try {
      f = await platform.pickVideoFile();
    } catch (e) {
      return toast(_t('Nu pot citi filmul: {0}', (e && e.message) || e), 'error', 8000);
    }
    if (f) await this.addFilm(f);
  }

  /** Încarcă un film ({name, path, data}) ca filmul proiectului (cu sunetul lui pe o pistă nouă). */
  async addFilm(f, { at = null } = {}) {
    const mt = this.mt;
    if (this.v && !(await confirmBox(_t('Filmul proiectului'), _t('Proiectul are deja filmul „{0}”. Îl înlocuiesc cu „{1}”? (Pistele rămân cum sunt.)', this.v.name, f.name), _t('Înlocuiește')))) return false;
    if (mt.player.playing) mt.stop(false);
    const pb = progressBox(_t('Adaug filmul'));
    let loaded;
    try {
      pb.set(0.15, _t('Citesc „{0}”…', f.name));
      loaded = await this.loadMedia(f);
    } catch (e) {
      pb.close();
      toast(_t('Nu pot deschide filmul „{0}”: {1}', f.name, (e && e.message) || e), 'error', 9000);
      return false;
    }
    const { id, info } = loaded;
    const before = snapshotTracks(mt.project);
    const start = at != null ? Math.max(0, at) : mt.project.tracks.some((t) => t.clips.length) ? Math.max(0, mt.cursor) : 0;
    mt.project.video = {
      name: f.name,
      path: f.path || null,
      start,
      duration: info.duration,
      width: info.width,
      height: info.height,
      fps: info.fps,
      codec: info.codec,
      container: info.container,
      hasAudio: info.hasAudio,
      mediaId: id,
    };
    this.missing = false;
    let soundTrack = null;
    if (info.hasAudio) {
      pb.set(0.6, _t('Citesc sunetul filmului…'));
      try {
        soundTrack = await this.addSoundTrack(f.data);
      } catch {
        toast(_t('Nu am putut citi sunetul filmului ({0}); imaginea e pusă, fără sunet pe pistă.', codecName(info.audioCodec)), 'error', 8000);
      }
    }
    pb.close();
    mt.commit(before);
    if (f.path) addRecent('recentVideo', f.path, f.name);
    mt.renderHeaders();
    mt.player.refreshMix();
    this.renderPanel();
    this.showTab();
    mt.draw();
    toast(
      soundTrack ? _t('Film adăugat: „{0}” ({1}). Sunetul lui e pe pista „{2}”; imaginea o vezi în fila Video.', f.name, formatTime(info.duration), soundTrack.name) : _t('Film adăugat: „{0}” ({1}). Imaginea o vezi în fila Video.', f.name, formatTime(info.duration)),
      'ok',
      7000,
    );
    return true;
  }

  /** Citește filmul în memorie (Blob), îi află datele și verifică dacă se poate arăta. Întoarce {id, info}. */
  async loadMedia(f) {
    const blob = new Blob([f.data], { type: videoMime(f.name) });
    const info = await probeVideo(blob);
    if (!info) throw new Error(_t('fișierul nu are imagine'));
    const url = URL.createObjectURL(blob);
    try {
      await waitMeta(this.el, url);
    } catch {
      URL.revokeObjectURL(url);
      throw new Error(_t('imaginea ({0}) nu se poate arăta aici', codecName(info.codec)));
    }
    const id = uid('v');
    this.media.set(id, { blob, url, info, aspect: info.width && info.height ? info.width / info.height : 16 / 9, thumbs: new Map() });
    return { id, info };
  }

  /** Sunetul filmului ca sursă nouă, pe o pistă nouă, la începutul filmului. */
  async addSoundTrack(data) {
    const mt = this.mt;
    const v = this.v;
    const buf = await decodeAudio(data.slice ? data.slice(0) : data);
    const base = platform.stripExt(v.name);
    const source = { id: uid('s'), name: _t('{0} (sunet)', base), path: v.path, fromVideo: true, buffer: buf, peaks: new PeakCache(buf) };
    mt.project.sources.set(source.id, source);
    const track = createTrack(mt.project, _t('{0} – sunet', base));
    const clip = createClip(source, v.start);
    clip.name = source.name;
    track.clips.push(clip);
    mt.project.tracks.push(track);
    v.audioSourceId = source.id;
    v.audioClipId = clip.id;
    return track;
  }

  /** „♪ Sunetul pe pistă”: încă o dată sunetul filmului, pe o pistă nouă (de ex. după ce l-ai șters). */
  async soundToTrack() {
    const v = this.v;
    const m = this.cur;
    if (!v || !m) return;
    if (!v.hasAudio) return toast(_t('Filmul nu are sunet.'));
    const before = snapshotTracks(this.mt.project);
    try {
      const track = await this.addSoundTrack(await m.blob.arrayBuffer());
      this.mt.commit(before);
      this.mt.renderHeaders();
      this.mt.player.refreshMix();
      this.mt.draw();
      toast(_t('Sunetul filmului e pe pista „{0}”.', track.name), 'ok');
    } catch (e) {
      toast(_t('Nu am putut citi sunetul filmului: {0}', (e && e.message) || e), 'error', 7000);
    }
  }

  /** Scoate filmul din proiect (pistele și sunetul lui rămân; Ctrl+Z îl readuce). */
  remove() {
    const mt = this.mt;
    if (!this.v) return;
    const name = this.v.name;
    const before = snapshotTracks(mt.project);
    delete mt.project.video;
    this.unBig();
    mt.commit(before);
    this.renderPanel();
    mt.draw();
    toast(_t('Filmul „{0}” a ieșit din proiect (Ctrl+Z îl readuce). Pistele au rămas.', name), 'ok', 5000);
  }

  /** Mută filmul la `start` (s), cu sunetul lui dacă e încă lipit de el. */
  moveTo(start, before = snapshotTracks(this.mt.project)) {
    const v = this.v;
    if (!v) return;
    start = Math.max(0, start);
    const link = this.linkedClip();
    if (link) link.clip.start = Math.max(0, link.clip.start + (start - v.start));
    v.start = start;
    this.mt.commit(before);
    this.mt.player.refreshMix();
    this.mt.restartIfPlaying && this.mt.restartIfPlaying();
    this.renderPanel();
    this.mt.draw();
  }

  /** Clipul cu sunetul filmului, dacă stă încă exact sub film (atunci se mută împreună). */
  linkedClip() {
    const v = this.v;
    if (!v || !v.audioClipId) return null;
    const f = findClip(this.mt.project, v.audioClipId);
    if (!f || Math.abs(f.clip.start - f.clip.offset - v.start) > 1e-6) return null;
    return f;
  }

  /** Proiect nou / alt proiect: filmul vechi nu se mai vede. */
  reset() {
    this.unBig();
    this.missing = false;
    this.renderPanel();
  }

  /** La deschiderea unui proiect: încarcă filmul din `data.video` (căutat lângă proiect, apoi la calea lui). */
  async restore(dv, projectPath) {
    const mt = this.mt;
    const v = { ...dv };
    delete v.relPath;
    mt.project.video = v;
    const candidates = [];
    if (projectPath && dv.relPath) candidates.push(platform.resolvePath(platform.dirname(projectPath), dv.relPath));
    if (dv.path) candidates.push(dv.path);
    for (const c of candidates) {
      if (!(await platform.fileExists(c))) continue;
      try {
        const { id } = await this.loadMedia({ name: v.name, path: c, data: await platform.readFile(c) });
        v.path = c;
        v.mediaId = id;
        this.missing = false;
        this.renderPanel();
        return true;
      } catch {
        /* încearcă următoarea */
      }
    }
    this.missing = true;
    this.renderPanel();
    return false;
  }

  /** Filmul lipsește: îl cauți tu. */
  async relink() {
    const v = this.v;
    if (!v) return;
    let f;
    try {
      f = await platform.pickVideoFile();
    } catch (e) {
      return toast(_t('Nu pot citi filmul: {0}', (e && e.message) || e), 'error', 8000);
    }
    if (!f) return;
    try {
      const { id, info } = await this.loadMedia(f);
      v.mediaId = id;
      v.path = f.path || null;
      v.name = f.name;
      v.duration = info.duration;
      v.width = info.width;
      v.height = info.height;
      v.fps = info.fps;
      v.codec = info.codec;
      v.container = info.container;
      v.hasAudio = info.hasAudio;
      this.missing = false;
      this.mt.setDirty(true);
      this.renderPanel();
      this.mt.draw();
    } catch (e) {
      toast(_t('Nu pot deschide filmul „{0}”: {1}', f.name, (e && e.message) || e), 'error', 8000);
    }
  }

  // ---------------------------------------------------------------- fila „Video”
  showTab() {
    const org = this.mt.app.organizer;
    if (!org) return;
    if (!org.state.open) org.setOpen(true);
    org.setTab('video');
  }

  /** Ce se vede în filă: dacă se schimbă (Ctrl+Z, alt proiect, tragere), fila se refață. */
  panelKey() {
    const v = this.v;
    return v ? `${v.mediaId}|${this.missing}|${v.start}|${v.name}` : '';
  }

  renderPanel() {
    const v = this.v;
    const p = this.panel;
    this.shownKey = this.panelKey();
    p.replaceChildren();
    if (!v) {
      this.unBig();
      const add = h('button', { type: 'button', class: 'btn accent vp-add', 'data-role': 'video-add' }, icon('film', 16), h('span', { class: 'btn-label' }, _t('Adaugă un film…')));
      add.addEventListener('click', () => this.addDialog());
      p.append(
        h(
          'div',
          { class: 'vp-empty' },
          h('div', { class: 'vp-empty-ico' }, icon('film', 34)),
          h('p', {}, _t('Pune un film în proiect: îl vezi aici, sincronizat cu pistele, iar sunetul lui ajunge pe o pistă. La sfârșit îl poți salva cu mixul tău.')),
          add,
          h('p', { class: 'muted small' }, _t('MP4, MOV, MKV sau WebM. Poți să-l și tragi din Dolphin peste piste.')),
        ),
      );
      this.el.removeAttribute('src');
      return;
    }
    if (this.missing) {
      const find = h('button', { type: 'button', class: 'btn accent', 'data-role': 'video-relink' }, _t('Caută filmul…'));
      find.addEventListener('click', () => this.relink());
      const rm = h('button', { type: 'button', class: 'btn', 'data-role': 'video-remove-missing' }, _t('Scoate filmul'));
      rm.addEventListener('click', () => this.remove());
      p.append(h('div', { class: 'vp-empty vp-missing' }, h('p', {}, _t('Nu găsesc filmul „{0}” ({1}).', v.name, v.path || _t('fără cale'))), find, rm));
      return;
    }
    const m = this.cur;
    if (m && this.el.getAttribute('src') !== m.url) this.el.src = m.url;
    if (m) this.screen.style.aspectRatio = String(m.aspect);
    const start = h('input', { class: 'input mini mono', 'data-role': 'video-start', value: formatTime(v.start), spellcheck: 'false', 'aria-label': _t('Începe la') });
    start.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') start.blur();
      if (e.key === 'Escape') {
        start.value = formatTime(v.start);
        start.blur();
      }
    });
    start.addEventListener('change', () => {
      const t = parseTimeFmt(start.value, 'dec');
      if (!isFinite(t) || t < 0) {
        start.value = formatTime(v.start);
        return toast(_t('Scrie un timp, de exemplu 00:01.500.'), 'error');
      }
      if (Math.abs(t - v.start) > 1e-6) this.moveTo(t);
    });
    const row = (label, val, role) => h('div', { class: 'vp-row' }, h('span', {}, label), h('b', { 'data-role': role || null }, val));
    const b = (label, role, fn, cls = 'btn') => {
      const el = h('button', { type: 'button', class: `${cls} vp-btn`, 'data-role': role }, label);
      el.addEventListener('click', fn);
      return el;
    };
    if (!this.big) this.dock.replaceChildren(this.screen);
    p.append(
      this.dock,
      this.tc,
      h(
        'div',
        { class: 'vp-rows' },
        row(_t('Fișier'), v.name, 'video-name'),
        row(_t('Mărime'), v.width && v.height ? `${v.width}×${v.height}` : '?'),
        row(_t('Cadre'), v.fps ? _t('{0} / s', fmtFps(v.fps)) : '?', 'video-fps'),
        row(_t('Imagine'), codecName(v.codec)),
        row(_t('Durată'), formatTime(v.duration), 'video-duration'),
        h('label', { class: 'vp-row' }, h('span', {}, _t('Începe la')), start),
      ),
      b(_t('⤓ Exportă filmul cu mixul…'), 'video-export', () => this.exportDialog(), 'btn primary'),
      h('div', { class: 'vp-more' }, b(_t('♪ Pune sunetul pe o pistă'), 'video-sound2', () => this.soundToTrack()), b(_t('Schimbă filmul…'), 'video-change', () => this.addDialog()), b(_t('✕ Scoate filmul'), 'video-remove2', () => this.remove())),
    );
    this.update();
  }

  /** Clic pe imagine: mare, peste piste; încă un clic (sau Esc) o readuce în fila Video. */
  toggleBig() {
    if (this.big) return this.unBig();
    if (!this.v || !this.cur) return;
    this.big = true;
    const close = h('button', { type: 'button', class: 'vb-close', 'data-role': 'video-big-close', title: _t('Înapoi în fila Video (Esc)') }, '✕');
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      this.unBig();
    });
    this.bigEl = h('div', { class: 'video-big', 'data-role': 'video-big' }, this.screen, close);
    this.mt.body.append(this.bigEl);
    this.escKey = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-back')) {
        e.stopPropagation();
        this.unBig();
      }
    };
    document.addEventListener('keydown', this.escKey, true);
    this.update();
  }

  unBig() {
    if (!this.big) return;
    this.big = false;
    document.removeEventListener('keydown', this.escKey, true);
    if (this.bigEl) this.bigEl.remove();
    this.bigEl = null;
    this.dock.replaceChildren(this.screen);
  }

  // ---------------------------------------------------------------- desenare și sincronizare (la fiecare `draw`)
  update() {
    const v = this.v;
    const show = !!v;
    if (this.row.hidden === show) this.row.hidden = !show;
    if (this.panelKey() !== this.shownKey) return this.renderPanel(); // renderPanel cheamă din nou update
    if (!v) {
      if (!this.el.paused) this.el.pause();
      return;
    }
    this.drawLane();
    this.syncPlayer();
  }

  syncPlayer() {
    const v = this.v;
    const mt = this.mt;
    const el = this.el;
    const t = mt.playhead - v.start;
    const inside = t >= 0 && t < v.duration;
    this.tc.textContent = formatTime(clamp(t, 0, v.duration));
    this.tc.classList.toggle('dim', !inside);
    this.screen.classList.toggle('is-outside', !inside && !this.missing);
    this.outside.textContent = t < 0 ? _t('Filmul începe la {0}', formatTime(v.start)) : _t('Filmul s-a terminat');
    if (!this.cur || !el.getAttribute('src')) return;
    const playing = mt.player.playing;
    const now = performance.now();
    if (playing && inside) {
      const rate = mt.player.sp ? mt.player.speed : 1;
      if (el.playbackRate !== rate) el.playbackRate = rate;
      if (el.paused) {
        el.currentTime = t;
        this.lastSeek = now;
        el.play().catch(() => {});
      } else if (Math.abs(el.currentTime - t) > 0.15 && now - this.lastSeek > 500) {
        el.currentTime = t;
        this.lastSeek = now;
      }
      return;
    }
    if (!el.paused) el.pause();
    const target = clamp(t, 0, Math.max(0, v.duration - 0.02));
    if (Math.abs(el.currentTime - target) > 0.01) {
      if (el.seeking) this.pendingSeek = target;
      else el.currentTime = target;
    }
  }

  /** Locul filmului pe rând (px): [x0, x1]. */
  filmX() {
    const v = this.v;
    const mt = this.mt;
    return [(v.start - mt.scrollX) * mt.pps, (v.start + v.duration - mt.scrollX) * mt.pps];
  }

  hitFilm(e) {
    if (!this.v) return false;
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const [x0, x1] = this.filmX();
    return x >= x0 && x <= x1;
  }

  drawLane() {
    const mt = this.mt;
    const v = this.v;
    const w = mt.viewW;
    const H = VIDEO_ROW_H;
    const ctx = fitCanvas(this.canvas, w, H);
    ctx.clearRect(0, 0, w, H);
    ctx.fillStyle = css('--mt-empty') || 'rgba(0,0,0,.2)';
    ctx.fillRect(0, 0, w, H);
    const [x0, x1] = this.filmX();
    const top = 6;
    const ih = H - 12;
    const accent = css('--video') || '#f0b44f';
    if (x1 > 0 && x0 < w) {
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, x0, top, x1 - x0, ih, 7);
      ctx.clip();
      ctx.fillStyle = '#0d0e12';
      ctx.fillRect(x0, top, x1 - x0, ih);
      const m = this.cur;
      if (m) {
        const tw = Math.max(24, ih * m.aspect);
        const step = tw / mt.pps; // secunde pe o imagine mică
        const first = Math.max(0, Math.floor((mt.scrollX - v.start) / step));
        const want = [];
        for (let i = first; ; i++) {
          const t = i * step;
          const x = (v.start + t - mt.scrollX) * mt.pps;
          if (x > w || t >= v.duration) break;
          const key = Math.round(Math.min(t + step / 2, v.duration - 0.05) / THUMB_STEP);
          const img = m.thumbs.get(key);
          if (img) ctx.drawImage(img, x, top, tw, ih);
          else {
            want.push(key);
            ctx.fillStyle = 'rgba(255,255,255,.04)';
            ctx.fillRect(x + 1, top + 1, tw - 2, ih - 2);
          }
        }
        if (want.length) this.requestThumbs(m, want);
      } else {
        ctx.fillStyle = 'rgba(255,80,80,.18)';
        ctx.fillRect(x0, top, x1 - x0, ih);
      }
      ctx.restore();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = this.missing ? css('--danger') : accent;
      ctx.beginPath();
      roundRect(ctx, x0 + 0.75, top + 0.75, x1 - x0 - 1.5, ih - 1.5, 7);
      ctx.stroke();
      // eticheta
      ctx.font = '700 10.5px Inter, system-ui, sans-serif';
      const label = this.missing ? _t('{0} (lipsește)', v.name) : v.name;
      const lw = ctx.measureText(label).width + 12;
      const lx = Math.max(x0, Math.min(0, x1 - lw)) < 0 ? Math.max(x0, 0) : x0;
      ctx.fillStyle = this.missing ? css('--danger') : accent;
      ctx.fillRect(lx + 1, top + 1, Math.min(lw, Math.max(0, x1 - lx - 2)), 15);
      ctx.fillStyle = '#1a1408';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, lx + 7, top + 9, Math.max(0, x1 - lx - 12));
    }
    // selecția și cursorul, ca pe piste
    if (mt.sel) {
      ctx.fillStyle = css('--sel') || 'rgba(255,255,255,.08)';
      const a = (mt.sel[0] - mt.scrollX) * mt.pps;
      const b = (mt.sel[1] - mt.scrollX) * mt.pps;
      ctx.fillRect(a, 0, b - a, H);
    }
    const phx = Math.round((mt.playhead - mt.scrollX) * mt.pps) + 0.5;
    if (phx >= 0 && phx <= w) {
      ctx.strokeStyle = css('--playhead');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(phx, 0);
      ctx.lineTo(phx, H);
      ctx.stroke();
    }
    // colțul din stânga
    this.cornerName.textContent = '';
    this.cornerInfo.textContent = [v.name, v.width && v.height ? `${v.width}×${v.height}` : null, v.fps ? _t('{0} cadre/s', fmtFps(v.fps)) : null, formatTime(v.duration, false)].filter(Boolean).join(' · ');
    this.corner.classList.toggle('missing', this.missing);
  }

  // ---------------------------------------------------------------- imaginile mici
  requestThumbs(m, keys) {
    this.thumbQueue = keys.map((key) => ({ m, key }));
    if (!this.pumping) this.pump();
  }

  async pump() {
    this.pumping = true;
    try {
      while (this.thumbQueue.length) {
        const { m, key } = this.thumbQueue.shift();
        if (m.thumbs.has(key)) continue;
        const img = await this.grab(m, key * THUMB_STEP);
        if (!img) break;
        if (m.thumbs.size >= MAX_THUMBS) m.thumbs.delete(m.thumbs.keys().next().value);
        m.thumbs.set(key, img);
        if (this.v && this.cur === m) this.drawLane();
      }
    } finally {
      this.pumping = false;
    }
  }

  /** Un cadru din film, ca imagine mică (canvas). */
  async grab(m, t) {
    const el = this.thumbEl;
    try {
      if (el.getAttribute('src') !== m.url) await waitMeta(el, m.url);
      await seekTo(el, t);
      const dpr = window.devicePixelRatio || 1;
      const hh = Math.round((VIDEO_ROW_H - 12) * dpr);
      const ww = Math.max(8, Math.round(hh * m.aspect));
      const c = document.createElement('canvas');
      c.width = ww;
      c.height = hh;
      c.getContext('2d').drawImage(el, 0, 0, ww, hh);
      return c;
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------------- mouse pe rând
  onHover(e) {
    this.canvas.style.cursor = this.hitFilm(e) ? 'grab' : 'text';
  }

  onDown(e) {
    const mt = this.mt;
    if (e.button !== 0) return;
    const r = this.canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    if (!this.hitFilm(e)) {
      mt.sel = null;
      mt.seek(mt.timeAt(x), true);
      return;
    }
    e.preventDefault();
    const v = this.v;
    const before = snapshotTracks(mt.project);
    const start0 = v.start;
    const link = this.linkedClip();
    const clip0 = link ? link.clip.start : 0;
    const x0 = e.clientX;
    const sx0 = mt.scrollX;
    const r0 = this.canvas.getBoundingClientRect();
    let moved = false;
    let last = null;
    // derularea lină la margini (1.45.1): clipul merge cu vederea
    const edge = mt.edgeScroller ? mt.edgeScroller(() => last && move(last)) : null;
    this.canvas.setPointerCapture(e.pointerId);
    this.canvas.style.cursor = 'grabbing';
    const snapPts = [0, mt.cursor, ...(mt.project.markers || []).map((m) => m.pos)];
    const move = (ev) => {
      let s = Math.max(0, start0 + (ev.clientX - x0) / mt.pps + (mt.scrollX - sx0));
      // lipire de cursor, de început și de markere (la 8 px)
      for (const p of snapPts) if (Math.abs((s - p) * mt.pps) < 8) s = p;
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      last = ev;
      if (edge) edge.update(ev.clientX - r0.left);
      v.start = s;
      if (link) link.clip.start = Math.max(0, clip0 + (s - start0));
      mt.draw();
    };
    const up = () => {
      if (edge) edge.stop();
      this.canvas.removeEventListener('pointermove', move);
      this.canvas.removeEventListener('pointerup', up);
      this.canvas.removeEventListener('pointercancel', up);
      this.canvas.style.cursor = 'grab';
      if (!moved) {
        mt.seek(mt.timeAt(x), true);
        return;
      }
      mt.commit(before);
      mt.player.refreshMix();
      if (mt.restartIfPlaying) mt.restartIfPlaying();
      this.renderPanel();
      mt.draw();
    };
    this.canvas.addEventListener('pointermove', move);
    this.canvas.addEventListener('pointerup', up);
    this.canvas.addEventListener('pointercancel', up);
  }

  menu(x, y) {
    const v = this.v;
    if (!v) return;
    showMenu(x, y, [
      { heading: v.name },
      { id: 'vm-tab', label: _t('Arată imaginea (fila Video)'), action: () => this.showTab() },
      { id: 'vm-cursor', label: _t('Mută filmul la cursor ({0})', formatTime(this.mt.cursor)), action: () => this.moveTo(this.mt.cursor) },
      { id: 'vm-zero', label: _t('Mută filmul la început (00:00)'), disabled: v.start === 0, action: () => this.moveTo(0) },
      { sep: true },
      { id: 'vm-sound', label: _t('Sunetul filmului pe o pistă nouă'), disabled: !v.hasAudio || !this.cur, action: () => this.soundToTrack() },
      { id: 'vm-export', label: _t('Exportă filmul cu mixul…'), disabled: !this.cur, action: () => this.exportDialog() },
      { sep: true },
      { id: 'vm-remove', label: _t('Scoate filmul'), action: () => this.remove() },
    ]);
  }

  // ---------------------------------------------------------------- „Exportă filmul cu mixul”
  async exportDialog() {
    const mt = this.mt;
    const v = this.v;
    const m = this.cur;
    if (!v || !m) return;
    const kind = videoOutputKind({ container: v.container, codec: v.codec });
    if (!kind) return toast(_t('Imaginea acestui film ({0}) nu poate fi copiată într-un MP4 sau WebM.', codecName(v.codec)), 'error', 8000);
    if (mt.player.playing) mt.stop(false);
    const aName = kind === 'webm' ? 'Opus' : 'AAC';
    const s = getSettings();
    const kbps = h('select', { class: 'input', 'data-role': 'vx-kbps' }, ...VIDEO_KBPS.map((k) => h('option', { value: String(k), selected: k === (s.videoKbps || 192) || null }, _t('{0} kb/s', k) + (k === 192 ? _t(' (recomandat)') : ''))));
    const a = v.start;
    const b = v.start + v.duration;
    const ok = await modal({
      title: _t('Exportă filmul cu mixul'),
      className: 'vx-modal',
      body: h(
        'div',
        { class: 'form' },
        h('p', { class: 'muted' }, _t('Imaginea filmului „{0}” se copiază așa cum e, fără pierdere de calitate. Sunetul ei se înlocuiește cu mixul pistelor (cu volumul general de acum), între {1} și {2}.', v.name, formatTime(a), formatTime(b))),
        h('div', { class: 'vx-box' }, h('div', {}, h('span', { class: 'muted' }, _t('Fișierul nou')), h('b', { 'data-role': 'vx-format' }, `${kind.toUpperCase()} · ${_t('imagine {0} (copiată)', codecName(v.codec))} · ${_t('sunet {0}', aName)}`)), h('div', {}, h('span', { class: 'muted' }, _t('Durată')), h('b', {}, formatTime(v.duration)))),
        h('label', { class: 'field' }, h('span', {}, _t('Calitatea sunetului ({0})', aName)), kbps),
      ),
      buttons: [
        { label: _t('Renunță'), value: null },
        { label: _t('⤓ Exportă'), value: 'ok', primary: true, role: 'vx-ok' },
      ],
    });
    if (ok !== 'ok') return;
    const rate = Number(kbps.value) || 192;
    setSettings({ videoKbps: rate });
    if (!(await mt.ensureFx())) return;
    if (mt.warnMidiOut) mt.warnMidiOut();
    const base = platform.stripExt(v.name);
    const sink = await platform.createSink(`${base}-mix.${kind}`, kind);
    if (!sink) return;
    const pb = progressBox(_t('Exportă filmul cu mixul'));
    try {
      pb.set(0, _t('Mixez pistele…'));
      const p = mt.project;
      const sr = p.sampleRate;
      let res = { channels: [new Float32Array(Math.max(1, Math.round(v.duration * sr))), new Float32Array(Math.max(1, Math.round(v.duration * sr)))], peak: 0 };
      if (p.tracks.some((t) => t.clips.length)) res = await mixdownProject(p, { masterDb: mt.player.masterDb, range: [a, Math.min(b, Math.max(a, projectDuration(p)))], signal: pb.signal, onProgress: (f) => pb.set(f * 0.35, _t('Mixez pistele…')) });
      let chs = fitAudio(res.channels.slice(0, 2), sr, v.duration);
      if (chs.length === 1) chs = [chs[0], chs[0]];
      let note = '';
      if (res.peak > 1) {
        // fără distorsiuni în AAC / Opus: mixul prea tare se coboară sub 100%
        const g = 0.98 / res.peak;
        chs = chs.map((c) => c.map((x) => x * g));
        note = _t(' Mixul trecea de 100%, așa că l-am coborât cu {0} dB.', String((20 * Math.log10(1 / g)).toFixed(1)).replace('.', dec()));
      }
      const out = await exportVideoWithAudio({ src: m.blob, audio: { sampleRate: sr, channels: chs }, sink, kbps: rate, signal: pb.signal, onProgress: (f) => pb.set(0.35 + f * 0.65, _t('Scriu filmul…')) });
      await sink.close();
      pb.close();
      toast(_t('Film exportat cu mixul: {0} ({1} cadre, sunet {2}).', sink.path || `${base}-mix.${kind}`, out.packets, aName) + note, 'ok', 9000);
      return out;
    } catch (e) {
      pb.close();
      try {
        await sink.abort();
      } catch {
        /* deja închis */
      }
      if (e && e.name === 'AbortError') return toast(_t('Export anulat.'));
      toast(_t('Exportul filmului a eșuat: {0}', (e && e.message) || e), 'error', 9000);
    }
  }
}

// ---------------------------------------------------------------- ajutoare pentru elementul <video>
function waitMeta(el, url) {
  return new Promise((resolve, reject) => {
    const done = (ok) => {
      el.removeEventListener('loadeddata', onOk);
      el.removeEventListener('error', onErr);
      clearTimeout(timer);
      if (ok) resolve();
      else reject(new Error('media'));
    };
    const onOk = () => done(true);
    const onErr = () => done(false);
    const timer = setTimeout(() => done(el.readyState >= 1), 15000);
    el.addEventListener('loadeddata', onOk);
    el.addEventListener('error', onErr);
    el.src = url;
    el.load();
  });
}

function seekTo(el, t) {
  return new Promise((resolve) => {
    if (Math.abs(el.currentTime - t) < 0.001 && !el.seeking && el.readyState >= 2) return resolve();
    const done = () => {
      el.removeEventListener('seeked', done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 4000);
    el.addEventListener('seeked', done);
    el.currentTime = t;
  });
}

function roundRect(ctx, x, y, w, hh, r) {
  const rr = Math.max(0, Math.min(r, w / 2, hh / 2));
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + hh, rr);
  ctx.arcTo(x + w, y + hh, x, y + hh, rr);
  ctx.arcTo(x, y + hh, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
