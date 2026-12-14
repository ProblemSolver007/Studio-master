// Fereastra „Play List” (1.27, varianta A aleasă pentru proprietar: ca în Cool Edit Pro, o fereastră separată): în stânga
// zonele cu nume din fișier (cu „+”), în dreapta ordinea de redare — trasă de ⠿, de câte ori se repetă fiecare (−/+),
// ascultarea unei zone (▶) și scoaterea ei (✕) —, totalul, „Redă lista” și „Salvează ca fișier nou…”.
// Schimbările se păstrează când se închide fereastra (un singur pas de Ctrl+Z).

import { h, modal, icon } from './dom.js';
import { formatTime } from '../audio/util.js';
import { isRegion, sortMarkers } from '../audio/markers.js';
import { cleanPlaylist, playlistId, MAX_LOOPS, XFADES, playlistFramesX } from '../audio/playlist.js';
import { getSettings, setSettings } from '../settings.js';
import { _t } from '../i18n.js';

/** Deschide fereastra pentru Editorul `ed`. Întoarce 'play', 'save' sau null. */
export async function playlistDialog(ed) {
  if (!ed.buf) return null;
  const sr = ed.buf.sampleRate;
  const fmt = (f) => formatTime(f / sr);
  const zones = sortMarkers(ed.markers.filter(isRegion));
  const byId = new Map(zones.map((m) => [m.id, m]));
  const rows = cleanPlaylist(ed.playlist, ed.markers).map((e) => ({ ...e }));
  const before = JSON.stringify(rows);
  let listening = null; // id-ul rândului (sau 'z' + id-ul zonei) care se ascultă acum
  let totalEl = null;
  let playBtn = null;
  let saveBtn = null;

  const stopListen = () => {
    if (listening) ed.stopPreview();
    listening = null;
  };
  const listen = async (key, m) => {
    const same = listening === key;
    stopListen();
    if (same) return render();
    listening = key;
    render();
    ed.previewPlayer.onEnded = () => {
      if (listening === key) {
        listening = null;
        render();
      }
    };
    await ed.previewPlayer.play(ed.buf, Math.round(m.pos), Math.round(m.end));
  };

  let xfade = XFADES.includes(getSettings().playlistXfade) ? getSettings().playlistXfade : 10;
  const totalFrames = () => playlistFramesX(rows, ed.markers, (xfade / 1000) * sr);
  const zonesCol = h('div', { class: 'pl-zones' });
  const orderCol = h('div', { class: 'pl-order' });
  const body = h('div', { class: 'pl-wrap' }, zonesCol, orderCol);

  const render = () => {
    // zonele din fișier
    zonesCol.replaceChildren(h('h4', { class: 'pl-title' }, _t('Zonele din fișier')));
    if (!zones.length) zonesCol.append(h('p', { class: 'muted small' }, _t('Nu ai nicio zonă cu nume. Selectează o bucată pe undă și apasă M: devine o zonă, pe care o poți pune apoi aici.')));
    for (const m of zones) {
      const add = h('button', { class: 'pl-zone', 'data-role': 'pl-zone', title: _t('Adaugă la sfârșitul listei') }, h('span', { class: 'pl-zone-name' }, m.name || 'Marker'), h('span', { class: 'mono muted' }, fmt(m.end - m.pos)), h('span', { class: 'pl-plus' }, '+'));
      add.addEventListener('click', () => {
        rows.push({ id: playlistId(), marker: m.id, loops: 1 });
        render();
      });
      zonesCol.append(add);
    }
    // ordinea de redare
    orderCol.replaceChildren(h('h4', { class: 'pl-title' }, _t('Ordinea de redare (trage ⠿ ca s-o schimbi)')));
    if (!rows.length) orderCol.append(h('p', { class: 'muted small pl-empty' }, zones.length ? _t('Lista e goală: apasă pe o zonă din stânga ca s-o adaugi.') : _t('Lista e goală.')));
    else {
      orderCol.append(h('div', { class: 'pl-row pl-head' }, h('span', {}), h('span', {}, '#'), h('span', {}, _t('Zona')), h('span', {}, _t('Unde e în fișier')), h('span', {}, _t('Durată')), h('span', {}, _t('De câte ori')), h('span', {}), h('span', {})));
      rows.forEach((e, i) => {
        const m = byId.get(e.marker);
        const grip = h('span', { class: 'pl-grip', 'data-role': 'pl-grip', title: _t('Trage ca să schimbi ordinea') }, '⠿');
        grip.addEventListener('pointerdown', (ev) => startDrag(ev, i));
        const minus = h('button', { class: 'pl-step', 'data-role': 'pl-minus', title: _t('Mai puțin'), disabled: e.loops <= 1 }, '−');
        const plus = h('button', { class: 'pl-step', 'data-role': 'pl-plus', title: _t('Încă o dată'), disabled: e.loops >= MAX_LOOPS }, '+');
        minus.addEventListener('click', () => ((e.loops = Math.max(1, e.loops - 1)), render()));
        plus.addEventListener('click', () => ((e.loops = Math.min(MAX_LOOPS, e.loops + 1)), render()));
        const on = listening === e.id;
        const play = h('button', { class: `btn small icon-only${on ? ' is-on' : ''}`, 'data-role': 'pl-listen', title: on ? _t('Oprește') : _t('Ascultă zona') }, icon(on ? 'stop' : 'play', 14));
        play.addEventListener('click', () => listen(e.id, m));
        const del = h('button', { class: 'btn small icon-only', 'data-role': 'pl-remove', title: _t('Scoate din listă (zona rămâne în fișier)') }, '✕');
        del.addEventListener('click', () => {
          if (listening === e.id) stopListen();
          rows.splice(i, 1);
          render();
        });
        orderCol.append(
          h(
            'div',
            { class: 'pl-row', 'data-role': 'pl-row', 'data-index': String(i) },
            grip,
            h('span', { class: 'muted' }, String(i + 1)),
            h('b', { class: 'pl-name' }, m.name || 'Marker'),
            h('span', { class: 'mono muted' }, `${fmt(m.pos)} – ${fmt(m.end)}`),
            h('span', { class: 'mono muted' }, fmt(m.end - m.pos)),
            h('span', { class: 'pl-loops' }, minus, h('b', { 'data-role': 'pl-count' }, `×${e.loops}`), plus),
            play,
            del,
          ),
        );
      });
    }
    // trecerea dintre bucăți (1.27): lipite exact sau suprapuse puțin, ca să nu se audă clicuri
    const sel = h('select', { class: 'input pl-xfade', 'data-role': 'pl-xfade' }, ...XFADES.map((ms) => h('option', { value: String(ms), selected: ms === xfade }, ms ? _t('{0} ms', ms) + (ms === 10 ? _t(' (fără clic)') : ms >= 100 ? _t(' (lungă)') : '') : _t('Fără (lipite exact)'))));
    sel.addEventListener('change', () => {
      xfade = Number(sel.value);
      setSettings({ playlistXfade: xfade });
      render();
    });
    if (rows.length > 1) orderCol.append(h('label', { class: 'pl-xfade-row' }, h('span', { class: 'muted small' }, _t('Trecerea dintre bucăți')), sel));
    if (totalEl) totalEl.replaceChildren(_t('Total: '), h('b', { class: 'mono', 'data-role': 'pl-total' }, fmt(totalFrames())));
    if (playBtn) playBtn.disabled = !rows.length;
    if (saveBtn) saveBtn.disabled = !rows.length;
  };

  // tragerea rândurilor (pe document, ca să meargă și după ce lista se redesenează)
  const startDrag = (ev, index) => {
    ev.preventDefault();
    let at = index;
    const move = (e) => {
      const els = [...orderCol.querySelectorAll('[data-role="pl-row"]')];
      let to = at;
      for (let k = 0; k < els.length; k++) {
        const r = els[k].getBoundingClientRect();
        if (e.clientY < r.top + r.height / 2) {
          to = k > at ? k - 1 : k;
          break;
        }
        to = k;
      }
      if (to !== at) {
        const [row] = rows.splice(at, 1);
        rows.splice(to, 0, row);
        at = to;
        render();
        const el = orderCol.querySelector(`[data-index="${at}"]`);
        if (el) el.classList.add('is-dragging');
      }
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      render();
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    const el = orderCol.querySelector(`[data-index="${index}"]`);
    if (el) el.classList.add('is-dragging');
  };

  render();
  const v = await modal({
    title: 'Play List',
    wide: true,
    className: 'playlist-modal',
    body,
    buttons: [
      { label: _t('▶ Redă lista'), left: true, role: 'pl-play', action: (el, close) => rows.length && close('play') },
      { label: _t('Salvează ca fișier nou…'), left: true, role: 'pl-save', action: (el, close) => rows.length && close('save') },
      { label: _t('Închide'), value: 'close', primary: true },
    ],
    onOpen: () => {
      const foot = document.querySelector('.playlist-modal .modal-foot');
      if (!foot) return;
      playBtn = foot.querySelector('[data-role="pl-play"]');
      totalEl = h('span', { class: 'pl-total muted' });
      foot.insertBefore(totalEl, foot.querySelector('.primary'));
      saveBtn = foot.querySelector('[data-role="pl-save"]');
      render();
    },
  });
  stopListen();
  const now = cleanPlaylist(rows, ed.markers);
  if (JSON.stringify(now) !== before) ed.setPlaylist(now);
  if (v === 'play') ed.playPlaylist();
  else if (v === 'save') ed.savePlaylistAsNew();
  return v;
}
