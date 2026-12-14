// Modelul de limbă pentru recunoașterea vorbirii (1.41.2): o singură fereastră „Descarcă”, folosită și de „Analizează
// vorbirea” (fila „Curățare”), și de „Învață…”. Înainte de 1.41.2, „Învață…” dădea doar o eroare când modelul lipsea.

import { h, modal } from './dom.js';
import { _t } from '../i18n.js';
import { asrStatus, asrDownload } from './asrclient.js';

export const mb = (n) => `${Math.round(n / 1e6)} MB`;

/**
 * Se asigură că modelul de limbă e pe calculator. Dacă lipsește, întreabă omul (fereastra cu „Descarcă”) și îl
 * descarcă, cu `onProgress(done, total)`. Întoarce starea (`asrStatus()`) cu modelul gata, sau `null` dacă omul a
 * renunțat ori descărcarea a fost oprită. Aruncă o eroare dacă programul de recunoaștere lipsește din pachet.
 */
export async function ensureAsrModel({ onProgress = () => {}, status = null } = {}) {
  let st = status || (await asrStatus());
  if (!st || !st.cpu) throw new Error(_t('Programul de recunoaștere a vorbirii lipsește din pachet.'));
  if (st.model && st.model.ready) return st;
  const ok = await modal({
    title: _t('Recunoașterea vorbirii'),
    className: 'sc-modal',
    body: h(
      'div',
      { class: 'form' },
      h('p', {}, _t('Ca să înțeleagă ce se spune, programul are nevoie o singură dată de modelul de limbă „{0}” ({1}).', st.model.name, mb(st.model.size))),
      h('p', {}, _t('Se descarcă de pe huggingface.co (proiectul whisper.cpp, licența MIT) și rămâne pe calculatorul tău. După aceea recunoașterea merge fără internet și niciun fișier nu pleacă de pe calculator.')),
    ),
    buttons: [
      { label: _t('Renunță'), value: false },
      { label: _t('Descarcă ({0})', mb(st.model.size)), value: true, primary: true, role: 'sc-download' },
    ],
  });
  if (!ok) return null;
  const size = st.model.size;
  onProgress(0, size);
  const got = await asrDownload((m) => onProgress(m.done, m.total || size));
  if (!got) return null;
  st = await asrStatus();
  return st && st.model && st.model.ready ? st : null;
}
