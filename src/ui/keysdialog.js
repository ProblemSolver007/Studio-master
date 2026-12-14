// Fereastra „Scurtături”: fiecare comandă cu tastele ei; le poți schimba, adăuga sau scoate.

import { h, modal, toast, icon } from './dom.js';
import { ACTIONS, SCOPE_LABELS, keysFor, prettyCombo, comboOf, conflictsOf, RESERVED, saveKeys } from '../keymap.js';
import { _t } from '../i18n.js';

/** onSaved: după salvare (de ex. ca bara de jos să arate tastele noi). */
export async function shortcutsDialog(onSaved) {
  const draft = {};
  for (const a of ACTIONS) draft[a.id] = keysFor(a.id).slice();
  const search = h('input', { class: 'input', placeholder: _t('Caută o comandă sau o tastă…'), 'data-role': 'keys-search', spellcheck: 'false' });
  const list = h('div', { class: 'keys-list', 'data-role': 'keys-list' });
  const note = h('p', { class: 'keys-note', 'data-role': 'keys-note' });
  let listening = null; // {id, chip}

  const stopListening = () => {
    if (!listening) return;
    window.removeEventListener('keydown', onCapture, true);
    listening.btn.classList.remove('listening');
    listening.btn.textContent = '+';
    listening = null;
  };

  function onCapture(e) {
    // tastele ajung aici înaintea ferestrei (Escape nu o mai închide cât aștept o tastă)
    e.preventDefault();
    e.stopPropagation();
    const combo = comboOf(e);
    if (!combo) return; // doar Ctrl / Shift / Alt apăsate: aștept tasta
    const id = listening.id;
    stopListening();
    if (combo === 'Escape') return render();
    if (RESERVED.includes(combo)) {
      note.textContent = _t("{0} e folosită de ferestre (închide / confirmă), nu se poate alege.", prettyCombo(combo));
      note.className = 'keys-note warn';
      return render();
    }
    if (draft[id].includes(combo)) return render();
    const clash = conflictsOf(combo, id, draft);
    for (const a of clash) draft[a.id] = draft[a.id].filter((c) => c !== combo);
    draft[id].push(combo);
    const me = ACTIONS.find((a) => a.id === id);
    if (clash.length) {
      note.textContent = _t("{0} era la „{1}”; acum e la „{2}”. (Poți anula cu „Renunță”.)", prettyCombo(combo), clash.map((a) => a.label).join('”, „'), me.label);
      note.className = 'keys-note warn';
    } else {
      note.textContent = `${prettyCombo(combo)} → „${me.label}”.`;
      note.className = 'keys-note ok';
    }
    render();
  }

  const render = () => {
    list.textContent = '';
    const q = search.value.trim().toLowerCase();
    for (const scope of ['both', 'editor', 'multitrack', 'global']) {
      const rows = ACTIONS.filter((a) => a.scope === scope).filter((a) => !q || a.label.toLowerCase().includes(q) || draft[a.id].some((c) => prettyCombo(c).toLowerCase().includes(q)));
      if (!rows.length) continue;
      list.appendChild(h('h4', { class: 'keys-scope' }, SCOPE_LABELS[scope]));
      for (const a of rows) {
        const chips = draft[a.id].map((c) => {
          const x = h('button', { class: 'key-x', 'aria-label': _t("Scoate {0}", prettyCombo(c)), 'data-tip': _t('Scoate tasta') }, icon('x', 12));
          x.addEventListener('click', () => {
            draft[a.id] = draft[a.id].filter((y) => y !== c);
            render();
          });
          return h('span', { class: 'key-chip' }, h('kbd', {}, prettyCombo(c)), x);
        });
        const add = h('button', { class: 'btn small key-add', 'data-role': 'key-add', 'data-tip': _t('Apasă apoi tasta (sau combinația, de ex. Ctrl+Shift+E). Escape = renunță.') }, '+');
        add.addEventListener('click', () => {
          stopListening();
          listening = { id: a.id, btn: add };
          add.classList.add('listening');
          add.textContent = _t('Apasă tasta…');
          window.addEventListener('keydown', onCapture, true);
        });
        const changed = JSON.stringify(draft[a.id]) !== JSON.stringify(a.keys);
        const reset = h('button', { class: 'btn small', 'data-tip': _t("Înapoi la: {0}", a.keys.map(prettyCombo).join(', ') || _t('fără tastă')), disabled: !changed || null, 'data-role': 'key-reset' }, _t('Implicit'));
        reset.addEventListener('click', () => {
          draft[a.id] = a.keys.slice();
          render();
        });
        list.appendChild(
          h(
            'div',
            { class: `key-line ${changed ? 'changed' : ''}`, 'data-action-id': a.id },
            h('span', { class: 'key-label' }, a.label),
            h('span', { class: 'key-chips' }, ...chips, chips.length ? null : h('span', { class: 'muted small' }, _t('fără tastă')), add),
            reset,
          ),
        );
      }
    }
  };
  search.addEventListener('input', render);
  render();

  const v = await modal({
    title: _t('Scurtături de la tastatură'),
    wide: true,
    className: 'keys-modal',
    body: h(
      'div',
      { class: 'form' },
      h('p', { class: 'muted' }, _t('Apasă „+” lângă o comandă și apoi tasta dorită (merg și combinații cu Ctrl, Shift, Alt). O tastă poate face un singur lucru în același loc: dacă o alegi din nou, se mută aici.')),
      search,
      note,
      list,
    ),
    buttons: [
      { label: _t('Toate la implicit'), value: 'reset', left: true, danger: true, role: 'keys-reset-all' },
      { label: _t('Renunță'), value: null },
      { label: _t('Salvează'), value: 'save', primary: true, role: 'keys-save' },
    ],
    onClose: stopListening,
  });
  stopListening();
  if (v === 'save') {
    saveKeys(draft);
    toast(_t('Scurtăturile au fost salvate.'), 'ok', 2500);
  } else if (v === 'reset') {
    saveKeys({});
    toast(_t('Toate scurtăturile sunt din nou cele implicite.'), 'ok', 3000);
  }
  if (v && onSaved) onSaved();
}
