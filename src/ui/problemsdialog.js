// Fereastra „Caută probleme” din Editor: verifică fișierul și pune markere unde sunt probleme.

import { h, modal, toast, delayedProgress } from './dom.js';
import { findProblems } from '../audio/problems.js';
import { makeTicker } from '../audio/fx/common.js';
import { markerId, sortMarkers } from '../audio/markers.js';
import { formatTime } from '../audio/util.js';
import { _t } from '../i18n.js';

export const PROBLEM_PREFIX = '⚠ ';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export async function problemsDialog(ed) {
  if (!ed.buf) return;
  const buf = ed.buf;
  const sr = buf.sampleRate;
  const pb = delayedProgress(_t('Caut probleme'), 250);
  ed.busy = true;
  let res;
  try {
    res = await findProblems(buf, makeTicker((f) => pb.set(f, _t('Verific fișierul…')), pb.signal));
  } catch (e) {
    if (e && e.name === 'AbortError') return toast(_t('Verificare oprită.'));
    return toast(_t("Verificarea a eșuat: {0}", (e && e.message) || e), 'error', 8000);
  } finally {
    pb.close();
    ed.busy = false;
  }
  const t = (f) => formatTime(f / sr);
  const kinds = [
    {
      id: 'clips',
      list: res.clips,
      title: (n) => plural(n, _t('zonă tăiată (clipping)'), _t('zone tăiate (clipping)')),
      name: _t('Tăiat'),
      fix: _t('Sunetul a lovit limita de 100% și se aude distorsionat. Reparare: Efecte → Zgomot și restaurare → „Repară vârfurile tăiate”. Dacă l-ai ridicat tu prea mult (Amplifică / Normalizează peste 100%), Anulează sau coboară volumul.'),
    },
    {
      id: 'clicks',
      list: res.clicks,
      title: (n) => plural(n, _t('clic sau pocnitură'), _t('clicuri sau pocnituri')),
      name: _t('Clic'),
      fix: _t('Efecte → Zgomot și restaurare → „Elimină clicurile și pocniturile” (pe tot fișierul sau doar pe zona din jurul markerului).'),
    },
    {
      id: 'gaps',
      list: res.gaps,
      title: (n) => plural(n, _t('gaură (întrerupere)'), _t('găuri (întreruperi)')),
      name: _t('Gaură'),
      fix: _t('Liniște completă în mijlocul sunetului, de obicei o tăietură sau o pierdere la înregistrare. Ascultă locul: șterge gaura (D) sau acoperă-o cu Mix Paste.'),
    },
    {
      id: 'noise',
      list: res.noise && res.noise.at ? [res.noise.at] : [],
      title: () => _t("Zgomot de fond mare: {0} dB în pauze", res.noise.db.toFixed(0).replace('-', '−')),
      name: _t('Zgomot de fond (cel mai liniștit loc)'),
      region: true,
      fix: _t('Selectează zona marcată (dublu-click pe marker în listă), deschide Efecte → Zgomot și restaurare → „Reducere de zgomot”, apasă „Ia profilul zgomotului din selecție”, apoi selectează tot (Ctrl+A) și aplică.'),
    },
    {
      id: 'hum',
      list: res.hum && res.quiet && res.quiet.at ? [res.quiet.at] : [],
      title: () => _t("Bâzâit de rețea la {0} Hz", res.hum.hz),
      name: _t("Bâzâit {0} Hz (se aude în pauză)", res.hum ? res.hum.hz : 50),
      region: true,
      fix: _t("Efecte → Filtre și egalizare → „Elimină bâzâitul de rețea”, cu frecvența {0} Hz.", res.hum ? res.hum.hz : 50),
    },
  ].filter((k) => k.list.length);

  const quiet = !res.quiet ? _t('fișierul e prea scurt ca să măsor zgomotul de fond') : res.quiet.noPauses ? _t('zgomotul de fond nu se poate măsura, fiindcă fișierul nu are pauze') : _t("zgomotul de fond e {0} dB", res.quiet.db.toFixed(0).replace('-', '−'));
  if (!kinds.length) {
    await modal({
      title: _t('Caută probleme'),
      body: h(
        'div',
        { class: 'form' },
        h('p', { class: 'problems-ok', 'data-role': 'problems-ok' }, _t("N-am găsit probleme în „{0}”.", ed.name)),
        h('p', { class: 'muted' }, _t("Am verificat: zone tăiate, clicuri, găuri, zgomot de fond ({0}) și bâzâit de rețea.", quiet)),
      ),
      buttons: [{ label: _t('Închide'), value: null, primary: true }],
    });
    return res;
  }

  const checks = {};
  const rows = kinds.map((k) => {
    const cb = h('input', { type: 'checkbox', checked: true, 'data-role': `pb-${k.id}` });
    checks[k.id] = cb;
    const where = k.region ? `${t(k.list[0][0])} – ${t(k.list[0][1])}` : k.list.slice(0, 4).map(([a]) => t(a)).join(', ') + (k.list.length > 4 ? ' …' : '');
    return h(
      'div',
      { class: `problem-row problem-${k.id}` },
      h('label', { class: 'check' }, cb, h('b', {}, k.title(k.list.length))),
      h('div', { class: 'muted small' }, _t("La: {0}", where)),
      h('div', { class: 'problem-fix' }, k.fix),
    );
  });
  const v = await modal({
    title: _t("Caută probleme — {0}", ed.name),
    wide: true,
    className: 'problems-modal',
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t("Am găsit {0}. Pun câte un marker „{1}…” la fiecare (markerele de la o căutare anterioară se înlocuiesc), ca să sari de la una la alta cu Ctrl+→.", plural(kinds.length, _t('fel de problemă'), _t('feluri de probleme')), PROBLEM_PREFIX)),
      ...rows,
    ),
    buttons: [
      { label: _t('Închide'), value: null },
      { label: _t('Pune markere'), value: 'mark', primary: true, role: 'problems-mark' },
    ],
  });
  if (v !== 'mark') return res;
  const MAX = 300; // nu mai multe markere decât se pot citi
  const add = [];
  for (const k of kinds) {
    if (!checks[k.id].checked) continue;
    for (const [a, b] of k.list.slice(0, MAX)) {
      const region = k.region || (k.id !== 'clicks' && b - a > sr * 0.02);
      add.push({ id: markerId(), pos: a, end: region ? b : null, name: `${PROBLEM_PREFIX}${k.name}` });
    }
  }
  const entry = ed.undoEntry();
  ed.markers = sortMarkers([...ed.markers.filter((m) => !(m.name || '').startsWith(PROBLEM_PREFIX)), ...add]);
  ed.pushUndo(entry);
  toast(_t("Am pus {0}. Ctrl+→ sare la următorul; Ctrl+Z le scoate.", plural(add.length, 'marker', _t('markere'))), 'ok', 5000);
  return res;
}
