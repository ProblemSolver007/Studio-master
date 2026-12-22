// Ghidul cu poze (1.13.2; 1.14 și 1.36: Curățare, Pluginuri, Film / MIDI / SYNC; 1.37: pe capitole, cu exemple audio, tur pe program
// și „Ce face?”): unul pentru Editor (o singură pistă) și unul pentru Multitrack. Fereastra se deschide pe un ecran cu carduri
// (capitolele, cu bifa de progres), iar un capitol are paginile lui. Se deschide singur prima dată când ajungi în acea parte
// a programului (fiecare ghid separat; până în 1.36.1, în primele 3 porniri; la prima pornire de tot, întâi „Bun venit” cu
// alegerea temei) și oricând cu butonul „?” din dreapta sus sau cu F1. Pozele sunt în renderer/help/<limbă>/
// (en, ro) și se refac cu `node scripts/help-shots.cjs` (numerele galbene din poze = cele din text).
//
// În text: [[Ctrl+S]] = tastă (desenată ca o tastă).

import { h, icon, modal } from './dom.js';
import { getSettings, setSettings } from '../settings.js';
import { _t, lang } from '../i18n.js';
import { TOURS, startTour } from './tour.js';
import { HELP_SPOTS } from './helpspots.js';
import { EXAMPLES, fmtSecs } from './examples.js';
import { openWelcome } from './welcome.js';

// 1.36.1 (cerut pe 17 nov: „să apară doar prima dată, apoi doar când apeși pe ?”): o singură dată în fiecare parte
export const TUTORIAL_AUTO_RUNS = 1;

const n = (num, t) => ({ n: num, t });
const k = (key, t, tone = '') => ({ k: key, t, tone });
const b = (label, t) => ({ b: label, t });

export const GUIDES = {
  editor: {
    title: _t('Ghid: Editorul (o singură pistă)'),
    chapters: [
      { id: 'start', title: _t('Primii pași'), desc: _t('Ce vezi pe ecran, cum deschizi un fișier și cum salvezi. Cu o piesă de jazz ca să te joci.') },
      { id: 'ascult', title: _t('Deschid și ascult'), desc: _t('Butoanele de redare, ceasul, zoom-ul și cursorul.') },
      { id: 'tai', title: _t('Selectez și tai'), desc: _t('Cum alegi o bucată și cum o tai, o copiezi sau o lipești.') },
      { id: 'efecte', title: _t('Efecte'), desc: _t('Amplifică, normalizează, reverb, egalizor… cu „Ascultă” înainte, plus pluginurile LV2.') },
      { id: 'curatare', title: _t('Curățarea vorbirii'), desc: _t('Pauze, „ăăă”, bâlbe, tuse: programul le găsește, tu verifici.') },
      { id: 'unelte', title: _t('Unelte și analiză'), desc: _t('Fade, normalizare, statistici, frecvențe și căutarea problemelor.') },
      { id: 'personal', title: _t('Cum arată și taste'), desc: _t('Teme, butoane după gustul tău și tastele de reținut.') },
    ],
    pages: [
      {
        id: 'ed-scurt',
        ch: 'start',
        tab: _t('Pe scurt'),
        title: _t('Editorul, pe scurt'),
        lead: _t('Aici lucrezi pe un singur fișier audio: îl asculți, tai, lipești, îi aplici efecte și îl salvezi. Numerele galbene din poză sunt explicate în dreapta.'),
        layout: 'side',
        shots: [{ src: 'ed-ansamblu.jpg', alt: _t('Fereastra Editorului'), zoom: true }],
        items: [
          n(1, _t('Bara de unelte: fișiere, tăiere și lipire, efecte, analiză. Ține mouse-ul pe un buton ca să vezi ce face.')),
          n(2, _t('Tot fișierul, în mic. Dreptunghiul galben e bucata pe care o vezi mare dedesubt; click oriunde ca să sari acolo.')),
          n(3, _t('Unda. Click = muți cursorul · tragi cu mouse-ul = selectezi · rotița = amplitudinea (pe dunga verde de sus: zoom pe timp) · [[Shift]] + rotița = derulezi.')),
          n(4, _t('Redare, înregistrare, repetare și viteză (pagina „Redare”).')),
          n(5, _t('Ceasul: unde e cursorul. În dreapta lui, TOTAL = cât durează tot fișierul; se schimbă imediat după fiecare tăiere.')),
          n(6, _t('Selecția în cifre: început, sfârșit, durată. Poți scrie timpii de mână, apoi [[Enter]].')),
          n(7, _t('Nivelul sunetului (S = stânga, D = dreapta), în dB. Dacă ajunge în roșu, e prea tare.')),
          n(8, _t('Bara din stânga: fișierele deschise, efectele și favoritele (pagina următoare).')),
          n(9, _t('Sus în dreapta: bara din stânga, personalizarea butoanelor, ghidul acesta și Setările.')),
        ],
        tip: _t('Click pe poză o mărește. Ghidul îl redeschizi oricând cu butonul ? din dreapta sus sau cu [[F1]].'),
      },
      {
        id: 'ed-bara',
        ch: 'start',
        tab: _t('Bara din stânga'),
        title: _t('Bara din stânga: fișiere, efecte, favorite, pluginuri'),
        lead: _t('Aici vezi tot timpul ce fișiere ai deschise și ai la îndemână efectele.'),
        layout: 'side',
        col: '0.75fr',
        shots: [{ src: 'ed-organizer.jpg', alt: _t('Bara din stânga, în Editor'), h: 600 }],
        items: [
          n(1, _t('Filele: Fișiere, Efecte, Favorite, Pluginuri și Curățare (paginile „Pluginuri” și „Curățare”). Când bara e îngustă, unele nume sunt scurtate: „Fav.”, „Curăț.”.')),
          n(2, _t('Deschide fișiere · pune fișierul ales pe o pistă nouă în Multitrack · închide-l.')),
          n(3, _t('Fișierele deschise. Click = treci la el; punctul galben = are modificări nesalvate.')),
          n(4, _t('Ordinea listei (cum au fost adăugate, nume, durată) și căile complete ale fișierelor.')),
          b(_t('Trage fișiere aici'), _t('din Dolphin: se deschid în Editor. Merge în continuare și oriunde altundeva în fereastră.')),
          b(_t('Efecte'), _t('tot meniul Efecte, ca listă: dublu-click pe un efect îl aplică pe selecție; caseta de sus caută după nume.')),
          b(_t('Favorite'), _t('efectele salvate cu setările lor, aplicate dintr-un dublu-click.')),
          b('[[Alt+9]]', _t('ascunde sau arată bara (sau săgeata ‹ de sus). Marginea ei din dreapta se trage ca s-o lărgești.')),
        ],
      },
      {
        id: 'ed-fisiere',
        ch: 'start',
        tab: _t('Fișiere'),
        title: _t('Deschide și salvează'),
        lead: _t('Butoanele din stânga barei de unelte:'),
        layout: 'stack',
        shots: [{ src: 'ed-fisier.png', alt: _t('Butoanele pentru fișiere'), w: 1060 }],
        items: [
          n(1, _t('Deschide ([[Ctrl+O]]): WAV, MP3, FLAC, AIFF, OGG, Opus, M4A. Poți și să tragi fișierele din Dolphin direct peste program.')),
          n(2, _t('Recente: ultimele fișiere deschise.')),
          n(3, _t('Fișiere: lista fișierelor deschise (lucrezi la mai multe deodată; cifra arată câte sunt), plus „Revino la salvat” și „Închide”.')),
          n(4, _t('Salvează ([[Ctrl+S]]): rescrie rapid fișierul, în același format în care era.')),
          n(5, _t('Salvează ca… ([[Ctrl+Shift+S]]): alt nume sau alt format — WAV, FLAC, AIFF, MP3, Opus — cu rata și biții pe care îi alegi.')),
          n(6, _t('În Multitrack: fișierul devine o pistă, ca să pui alte sunete peste el (muzică, efecte sonore).')),
          n(7, _t('Anulează / Refă ([[Ctrl+Z]] / [[Ctrl+Y]]), pas cu pas.')),
        ],
        tip: _t('Programul face singur copii de siguranță: dacă se închide brusc, la pornirea următoare îți oferă fișierul înapoi.'),
      },
      {
        id: 'ed-exemple',
        ch: 'start',
        tab: _t('Exemple'),
        title: _t('Exemple ca să te joci pe ele'),
        lead: _t('Două fragmente dintr-o piesă reală de jazz, ca să încerci tăierea, fade-urile și efectele fără grija că strici ceva. Se deschid în Editor fără cale pe disc: „Salvează” te întreabă unde, deci nu pot fi rescrise din greșeală.'),
        layout: 'stack',
        examples: true,
        items: [],
        tip: _t('Încearcă: selectează o bucată din mijloc, apasă Taie ([[Ctrl+X]]), apoi Anulează ([[Ctrl+Z]]). Apoi pune un Fade out pe final și Normalizează.'),
      },
      {
        id: 'ed-redare',
        ch: 'ascult',
        tab: _t('Redare'),
        title: _t('Redare, ceas și zoom'),
        lead: _t('Panoul de jos:'),
        layout: 'stack',
        shots: [
          { src: 'ed-redare.png', alt: _t('Redarea și ceasul'), w: 1100 },
          { src: 'ed-zoom.png', alt: _t('Zoom și selecția'), w: 830 },
        ],
        items: [
          n(1, 'Stop.'),
          n(2, _t('Play / pauză ([[Space]]).')),
          n(3, _t('Înregistrează de la microfon, la cursor ([[R]]).')),
          n(4, _t('Repetă selecția la nesfârșit ([[L]]).')),
          n(5, _t('Microfonul pe indicatoare, fără să înregistreze: verifici nivelul înainte.')),
          n(6, _t('La început · înapoi 5 s · înainte 5 s · la sfârșit ([[Home]] [[←]] [[→]] [[End]]).')),
          n(7, _t('Viteza de redare, 0,5× … 3× ([[[]] și [[]]]). Vocea își păstrează tonul; fișierul nu se schimbă.')),
          n(8, _t('Poziția cursorului (minute:secunde.milisecunde).')),
          n(9, _t('TOTAL: durata întregului fișier.')),
          n(10, _t('Zoom mai aproape / mai departe ([[+]] [[−]] sau rotița pe dunga verde de sus).')),
          n(11, _t('Zoom pe selecție ([[Z]]).')),
          n(12, _t('Tot fișierul pe ecran.')),
          n(13, _t('Zoom vertical: undele mai mari sau mai mici (rotița pe undă).')),
          n(14, _t('Selecția în cifre: scrii timpii de mână, apoi [[Enter]].')),
        ],
      },
      {
        id: 'ed-selectie',
        ch: 'tai',
        tab: _t('Selecția'),
        title: _t('Cum selectezi o bucată'),
        lead: _t('Aproape tot ce faci în Editor (tăiere, efecte, fade) se aplică pe selecție. Fără selecție, efectele se aplică pe tot fișierul.'),
        layout: 'stack',
        shots: [{ src: 'ed-selectie.jpg', alt: _t('O selecție pe undă'), w: 1000 }],
        items: [
          n(1, _t('Trage cu mouse-ul pe undă: bucata selectată se luminează. Play redă doar selecția.')),
          n(2, _t('[[Shift]] + click = muți marginea cea mai apropiată (lărgești sau strângi selecția).')),
          n(3, _t('Markerele: semne cu nume pe linia timpului, de exemplu „Marker 1”. [[M]] pune unul la cursor (pe o selecție face o zonă); [[Ctrl+←]] / [[Ctrl+→]] sare între ele.')),
          b(_t('Selectează tot'), _t('[[Ctrl+A]]. Un click simplu pe undă renunță la selecție.')),
          b(_t('Doar un canal'), _t('pe un fișier stereo, trage sus pe unda stângă sau jos pe cea dreaptă (lângă cursor apare „S” / „D”): efectele și fade-urile se fac doar pe canalul acela, ca în Cool Edit Pro. Click dreapta pe undă → „Selecția e pe”.')),
          b(_t('Zoom pe selecție'), _t('[[Z]] — selecția umple ecranul, ca s-o vezi de aproape.')),
        ],
      },
      {
        id: 'ed-taiere',
        ch: 'tai',
        tab: _t('Tăiere'),
        title: _t('Taie, copiază, lipește'),
        lead: _t('Butoanele din mijlocul barei (după ce ai selectat o bucată):'),
        layout: 'stack',
        shots: [{ src: 'ed-editare.png', alt: _t('Butoanele de editare'), w: 700 }],
        items: [
          n(1, _t('Taie ([[Ctrl+X]]): scoate selecția și o ține minte (în clipboard).')),
          n(2, _t('Copiază ([[Ctrl+C]]).')),
          n(3, _t('Lipește ([[Ctrl+V]]): la cursor sau în locul selecției.')),
          n(4, _t('Mix Paste ([[Ctrl+Shift+V]]): lipește peste sunetul care e deja acolo (de ex. un efect sonor peste voce), cu volum și trecere lină.')),
          n(5, _t('Clipboard-ul: sunt 5 ([[Alt+1]] … [[Alt+5]]) — poți ține 5 bucăți diferite deodată.')),
          n(6, _t('Șterge selecția ([[D]] sau [[Delete]]).')),
          n(7, _t('Liniște peste selecție (durata rămâne aceeași).')),
          n(8, _t('Păstrează doar selecția; restul fișierului se șterge.')),
          n(9, _t('Generează liniște ([[G]]): o pauză de câte secunde vrei, la cursor.')),
        ],
        tip: _t('Dacă ai greșit, [[Ctrl+Z]] anulează. Totalul din ceasul mare se actualizează imediat.'),
      },
      {
        id: 'ed-efecte',
        ch: 'efecte',
        tab: _t('Efecte'),
        title: _t('Efectele'),
        lead: _t('Efectele se aplică pe selecție; dacă nu ai selectat nimic, pe tot fișierul.'),
        layout: 'side',
        col: '0.9fr',
        shots: [{ src: 'ed-efecte.jpg', alt: _t('Meniul Efecte'), h: 600 }],
        items: [
          n(1, _t('Butonul Efecte deschide meniul.')),
          n(2, _t('Efectele, pe categorii: Amplitudine, Pauze și fraze, Dinamică (compresor), Filtre și egalizare, Timp și pitch, Ecou și reverb, Zgomot și restaurare, Voce, Speciale…')),
          n(3, _t('Alegi efectul. În fereastra lui, „Ascultă” îți dă o probă înainte să apeși „Aplică”.')),
          b(_t('★ Favorite'), _t('setările folosite des le salvezi cu un nume și le aplici apoi dintr-un click.')),
          b(_t('Voce'), _t('uneltele pentru vorbire și cântat: o voce mai bună dintr-un singur reglaj, nivelatorul de vorbire, pocniturile de „p”, respirațiile, clicurile din gură, vocoderul, armonizatorul, corectarea tonului. Pentru radio și podcast: „Loudness la țintă (LUFS)” și „Mastering dintr-un pas”, în Amplitudine.')),
          b(_t('Caută probleme'), _t('găsești același lucru și la butonul cu triunghi (pagina următoare).')),
        ],
        tip: _t('Nu-ți place rezultatul? [[Ctrl+Z]] și încerci alte setări.'),
      },
      {
        id: 'ed-pluginuri',
        ch: 'efecte',
        tab: _t('Pluginuri'),
        title: _t('Pluginurile LV2: efectele altor programe'),
        lead: _t('Pe Linux, multe efecte gratuite (compresoare, egalizatoare, reverb-uri…) vin ca pluginuri LV2. Studio Master le găsește singur și le pune în fila „Pluginuri”.'),
        layout: 'side',
        col: '1.25fr',
        shots: [{ src: 'ed-pluginuri.jpg', alt: _t('Fila Pluginuri și fereastra unui plugin'), zoom: true }],
        items: [
          n(1, _t('Fila „Pluginuri” din bara din stânga.')),
          n(2, _t('Caută după nume sau după fel („comp”, „reverb”).')),
          n(3, _t('Felurile, cu câte sunt din fiecare: click pe unul = doar acelea; ★ = cele cu stea.')),
          n(4, _t('Steaua: pluginurile folosite des stau sus în listă și apar și în meniul Efecte → „Pluginuri LV2”.')),
          n(5, _t('Dublu-click (sau [[Enter]]) pe un plugin = fereastra lui. Cele care nu merg aici (de ex. instrumentele) apar cu ⚠ și motivul.')),
          n(6, _t('„Caută din nou” după ce ai instalat altele · „Unde caută…” = folderele și cum adaugi pluginuri.')),
          n(7, _t('Fereastra e făcută de Studio Master din parametrii pluginului. Presetările pluginului sunt în listă; „Ascultă” = o probă, „Aplică” = pe selecție sau pe tot fișierul.')),
        ],
        tip: _t('Pe Bazzite, pluginurile se instalează din Flathub, ca extensii, de ex. în Konsole: „flatpak install flathub org.freedesktop.LinuxAudio.Plugins.x42Plugins”. [[Ctrl+Z]] anulează și efectele pluginurilor.'),
      },
      {
        id: 'ed-curatare',
        ch: 'curatare',
        tab: _t('Curățare'),
        title: _t('Curățarea vorbirii: pauze, „ăăă”, bâlbe, tuse'),
        lead: _t('Programul ascultă vorbirea (o recunoaște, pe calculatorul tău) și găsește locurile de tăiat. Tu le verifici pe rând, pe undă.'),
        layout: 'side',
        col: '1.25fr',
        shots: [{ src: 'ed-curatare.jpg', alt: _t('Fila Curățare și locurile găsite pe undă'), zoom: true }],
        items: [
          n(1, _t('Fila „Curățare” din bara din stânga (doar în Editor).')),
          n(2, _t('Profilul: „Fără profil” sau unul care a învățat cum tai tu (de ex. „Duminica la radio”). „Învață…” = îi dai perechi: înregistrarea brută și varianta ta editată.')),
          n(3, _t('„Analizează vorbirea”. Prima dată programul îți cere voie să descarce modelul de limbă (o singură dată); apoi totul merge fără internet.')),
          n(4, _t('Felurile găsite, cu culorile lor: pauze lungi, ezitări („ăăă”), repetări și bâlbe, tuse, bufnituri, alte sunete. Click = le bifezi sau debifezi pe toate.')),
          n(5, _t('Lista locurilor, cu ce s-a spus în jur. Bifat = se taie.')),
          n(6, _t('Locul ales, colorat pe undă, cu bara lui: [[Space]] = ascultă, [[Shift+Space]] = cum sună după tăiere, [[Enter]] = taie, [[Backspace]] = lasă, [[←]] [[→]] = alt loc.')),
          n(7, _t('„Taie bifatele”: toate odată; un singur [[Ctrl+Z]] le pune la loc. Ce alegi aici intră și în profil.')),
          b(_t('Capetele'), _t('rândul de deasupra listei: liniștea de la început și de la sfârșit, plus frazele pe care le alegi tu (anunțuri, o binecuvântare spusă pe ton). „Alege…” arată unda și textul lor: clic pe o frază = o tai sau o las.')),
        ],
        tip: _t('Pentru învățare, păstrează înregistrarea așa cum ai primit-o, înainte să tai ceva: din ea și din varianta ta finală, programul află ce tai tu.'),
      },
      {
        id: 'ed-unelte',
        ch: 'unelte',
        tab: _t('Unelte'),
        title: _t('Unelte rapide și analiză'),
        lead: _t('Butoanele din dreapta barei:'),
        layout: 'stack',
        shots: [{ src: 'ed-unelte.png', alt: _t('Unelte rapide'), w: 1000 }],
        items: [
          n(1, _t('Amplifică: mai tare sau mai încet, în procente.')),
          n(2, _t('Normalizează ([[N]]): aduce vârful la procentul ales (de ex. 95%).')),
          n(3, _t('Fade in / Fade out pe selecție: sunetul pornește din liniște sau se stinge lin.')),
          n(4, _t('Markere: lista lor, cu nume și timpi. De acolo (sau cu [[Alt+P]]) se deschide și Play List-ul: zonele redate într-o ordine aleasă, fiecare de câte ori vrei, și salvate ca fișier nou.')),
          n(5, _t('Statistici: vârf, RMS, loudness (LUFS), distorsiuni.')),
          n(6, _t('Vederea (meniul ▾; [[F]] = frecvențe): unda, frecvențele în culori (bâzâitul, fâșâitul, clicurile), panorama stereo (unde se aude fiecare sunet) sau faza stereo. Cât ții mouse-ul pe undă, bara de jos arată timpul și nivelul sau frecvența de acolo.')),
          n(7, _t('Analiză de frecvență: spectrul mediu al selecției.')),
          n(8, _t('Caută probleme ([[Shift+P]]): zone distorsionate, clicuri, găuri, zgomot de fond, bâzâit; pune markere la ele.')),
        ],
      },
      {
        id: 'ed-personalizare',
        ch: 'personal',
        tab: _t('Personalizare'),
        title: _t('Butoanele, tema și limba, cum vrei tu'),
        lead: _t('Butoanele din dreapta sus:'),
        layout: 'side',
        col: '1.1fr',
        shots: [
          { src: 'ed-sus.png', alt: _t('Butoanele din dreapta sus'), w: 380 },
          { src: 'ed-personalizare.jpg', alt: _t('Fereastra Personalizează bara'), h: 470 },
        ],
        items: [
          n(1, _t('Arată / ascunde bara din stânga ([[Alt+9]]).')),
          n(2, _t('Personalizează butoanele: bifezi ce butoane se văd, le muți mai sus sau mai jos (în bară: mai la stânga sau mai la dreapta) și alegi cum arată: iconiță și text, etichete sub iconițe sau doar iconițe. Merge și cu click dreapta pe bara de butoane.')),
          n(3, _t('Ghidul acesta ([[F1]]).')),
          n(4, _t('Setări: tema (Închisă, Deschisă sau Clasică, în trei variante), culoarea undelor, fundalul, limba (English / Română), scurtăturile de la tastatură, microfonul.')),
        ],
        tip: _t('Fiecare parte a programului (Editor și Multitrack) are bara ei de butoane, personalizată separat.'),
      },
      {
        id: 'ed-taste',
        ch: 'personal',
        tab: _t('Taste'),
        title: _t('Taste de reținut'),
        lead: _t('Cele mai folosite scurtături. Le poți schimba din Setări (rotița din dreapta sus) → Scurtături.'),
        layout: 'keys',
        items: [
          b('[[Space]]', _t('redă / pauză')),
          b('[[R]]', _t('înregistrează')),
          b('[[L]]', _t('repetă selecția')),
          b('[[[]] [[]]]', _t('mai încet / mai repede')),
          b('[[D]]', _t('șterge selecția')),
          b('[[Ctrl+X]] [[Ctrl+C]] [[Ctrl+V]]', _t('taie, copiază, lipește')),
          b('[[Ctrl+Z]]', _t('anulează')),
          b('[[Ctrl+S]]', _t('salvează')),
          b('[[N]]', _t('normalizează')),
          b('[[G]]', _t('generează liniște')),
          b('[[M]]', _t('marker nou')),
          b('[[Z]]', _t('zoom pe selecție')),
          b('[[F]]', _t('vedere spectrală')),
          b('[[Shift+P]]', _t('caută probleme')),
          b('[[Ctrl+1]] / [[Ctrl+2]]', 'Multitrack / Editor'),
          b('[[Alt+9]]', _t('bara din stânga')),
          b('[[F1]]', _t('ghidul acesta')),
        ],
      },
    ],
  },

  multitrack: {
    title: _t('Ghid: Multitrack (mai multe piste)'),
    chapters: [
      { id: 'start', title: _t('Primii pași'), desc: _t('Ce vezi în Multitrack și cum aduci fișierele în proiect.') },
      { id: 'piste', title: _t('Piste și clipuri'), desc: _t('Butoanele pistei, clipurile: mutat, tăiat și lipit.') },
      { id: 'volum', title: _t('Volum și ducking'), desc: _t('Volum și panoramare desenate pe clipuri, și ducking: muzica se dă singură mai încet când vorbești.') },
      { id: 'redare', title: _t('Înregistrare și redare'), desc: _t('Înregistrezi pe pistă, metronom, tempo și redare.') },
      { id: 'plug', title: _t('Pluginuri'), desc: _t('Pluginurile LV2 pe piste.') },
      { id: 'film', title: _t('Film, MIDI, SYNC'), desc: _t('Muzică pe film, pista MIDI și sincronizarea cu alte aparate.') },
      { id: 'export', title: _t('Export'), desc: _t('Mixdown, export în WAV, MP3, FLAC… și salvarea proiectului.') },
    ],
    pages: [
      {
        id: 'mt-scurt',
        ch: 'start',
        tab: _t('Pe scurt'),
        title: _t('Multitrack, pe scurt'),
        lead: _t('Aici pui mai multe sunete unul peste altul: vocea, muzica de fond, efectele sonore. Fișierele tale nu se modifică — proiectul ține minte doar ce ai așezat și cum.'),
        layout: 'side',
        shots: [{ src: 'mt-ansamblu.jpg', alt: _t('Fereastra Multitrack'), zoom: true }],
        items: [
          n(1, _t('Proiectul: Nou, Deschide, Recente, Salvează ([[Ctrl+S]]).')),
          n(2, _t('Importă audio ([[Ctrl+I]]): pune fișiere la cursor. Sau trage-le din Dolphin direct pe o pistă.')),
          n(3, _t('Tot proiectul, în mic: click ca să sari acolo.')),
          n(4, _t('Capul fiecărei piste: nume, butoanele M S R D EQ FX, volum și pan (pagina următoare). Marginea de jos se trage ca pista să fie mai înaltă.')),
          n(5, _t('Clipurile: bucățile de sunet de pe piste. Le muți, le scurtezi, le faci fade (pagina „Clipuri”).')),
          n(6, _t('Volumul general al mixului (dublu-click = 100%).')),
          n(7, _t('Mixdown: mixul tuturor pistelor devine un fișier nou în Editor.')),
          n(8, _t('Exportă ([[Ctrl+E]]): mixul final într-un singur fișier.')),
          n(9, _t('Redare, înregistrare și ceasul, cu TOTAL = durata proiectului.')),
          n(10, _t('Bara din stânga: fișierele proiectului, de unde le tragi pe piste (pagina următoare).')),
        ],
        tip: _t('Click pe poză o mărește. Ghidul îl redeschizi oricând cu butonul ? din dreapta sus sau cu [[F1]].'),
      },
      {
        id: 'mt-bara',
        ch: 'start',
        tab: _t('Bara din stânga'),
        title: _t('Fișierele proiectului, în stânga'),
        lead: _t('Vezi tot timpul ce fișiere sunt în proiect și le pui pe piste trăgându-le cu mouse-ul.'),
        layout: 'side',
        col: '1.3fr',
        shots: [{ src: 'mt-organizer.jpg', alt: _t('Bara din stânga, în Multitrack'), h: 560 }],
        items: [
          n(1, _t('Fișierele proiectului, și cele încă nefolosite. Cifra din dreapta: în câte clipuri apare fișierul („–” = nefolosit). Alături, filele Efecte, Favorite, Pluginuri și Video.')),
          n(2, _t('Importă: fișierele intră doar în listă, fără să apară pe piste · pune fișierul ales pe pista selectată, la cursor · deschide-l în Editor · scoate-l din proiect.')),
          n(3, _t('Trage un fișier din listă pe o pistă: devine clip exact unde îl lași. Conturul punctat arată locul; lăsat sub piste = pistă nouă.')),
          b(_t('Dublu-click'), _t('deschide fișierul în Editor.')),
          b(_t('Din Dolphin'), _t('fișierele lăsate peste bară intră în listă; lăsate peste piste apar direct ca clipuri, ca până acum.')),
          b(_t('Scoate'), _t('îl scoate din proiect (și clipurile lui, după ce te întreabă); fișierul de pe disc rămâne. Ctrl+Z aduce clipurile înapoi.')),
        ],
        tip: _t('Fișierele nefolosite rămân în proiect și după salvare, ca să le ai la îndemână data viitoare.'),
      },
      {
        id: 'mt-pista',
        ch: 'piste',
        tab: _t('Butoanele pistei'),
        title: _t('Butoanele fiecărei piste'),
        lead: _t('Fiecare pistă are în stânga butoanele ei. Ce face fiecare:'),
        layout: 'side',
        col: '0.8fr',
        shots: [{ src: 'mt-pista.png', alt: _t('Capul unei piste'), w: 560 }],
        items: [
          k('M', _t('Mut: pista nu se mai aude.')),
          k('S', _t('Solo: se aude doar pista asta (poți pune Solo pe mai multe).')),
          k('R', _t('Pregătită pentru înregistrare: când apeși Record, sunetul de la microfon intră pe această pistă. Doar o pistă poate fi pregătită.')),
          k('D', _t('Ducking: pista (de obicei muzica) coboară singură cât timp se aude vocea de pe altă pistă.')),
          k('EQ', _t('Egalizator cu 3 benzi pe toată pista: joase, medii, înalte.')),
          k('FX', _t('Efectele pistei, în timp real: se deschide un panou în dreapta cu lanțul de efecte (reverb, compresor, ecou…), pornite / oprite, în ordinea trasă, și amestecul. Fișierele nu se schimbă.')),
          k('BUS', _t('Bus: o pistă fără clipuri prin care trec alte piste, cu efectele ei (de exemplu un reverb comun pentru toate vocile). Click dreapta pe un loc gol → „Bus nou”; apoi, în panoul FX al unei piste, alegi „Ieșirea pistei” sau „+ Trimite la un bus” (cât trimite, pre / post).')),
          b('Vol', _t('volumul pistei, în procente (100% = neschimbat). Dublu-click = 100%.')),
          b('Pan', _t('stânga – dreapta. Dublu-click = centru (C).')),
          k('●', _t('Culoarea pistei: click = altă culoare.'), 'dot'),
          b(_t('Numele'), _t('click pe el și scrie altul, apoi [[Enter]].')),
          k('×', _t('Șterge pista (cu tot ce e pe ea; [[Ctrl+Z]] o aduce înapoi).')),
        ],
        tip: _t('Butonul aprins e colorat. Volumul care urcă și coboară în anumite locuri se desenează pe clipuri (pagina următoare).'),
      },
      {
        id: 'mt-clipuri',
        ch: 'piste',
        tab: _t('Clipuri'),
        title: _t('Clipurile'),
        lead: _t('Un clip e o bucată de sunet pe o pistă. Cu mouse-ul:'),
        layout: 'stack',
        shots: [{ src: 'mt-clip.png', alt: _t('Un clip pe pistă'), w: 1100 }],
        items: [
          n(1, _t('Trage pe undă = selectezi o bucată, ca în Cool Edit Pro (doar pe pistele peste care treci). [[D]] o taie; [[Shift+D]] o taie și închide golul.')),
          n(2, _t('Trage de margine = scurtezi clipul. Sunetul nu se pierde: îl poți lungi la loc.')),
          n(3, _t('Pătrățelul din colțul de sus = fade: trage-l spre interior ca sunetul să pornească (sau să se stingă) lin.')),
          n(4, _t('Bara de sus, cu numele: trage de ea = muți clipul (și pe altă pistă). Se lipește singur de capetele altor clipuri și de cursor. Clipul selectat are chenar alb.')),
          b(_t('Click dreapta tras pe clip'), _t('îl muți, ca în Cool Edit Pro.')),
          b(_t('Fără sunet / Blochează pe loc'), _t('din click dreapta pe clip: clipul nu se aude (nici la export) sau nu se mai mută din greșeală. Click dreapta pe un loc gol: „Inserează timp”.')),
          b(_t('Repetă în buclă'), _t('din click dreapta pe clip: apoi trage-i marginea din dreapta și bucata se repetă cât vrei (bun pentru un fond muzical). Liniile punctate arată unde începe fiecare repetare.')),
          b(_t('Grupuri'), _t('[[Ctrl]] + click pe mai multe clipuri, apoi [[Ctrl+G]]: se mută și se șterg împreună (⛓ în bara lor). [[Ctrl+Shift+G]] desparte grupul.')),
          b(_t('Click dreapta pe clip'), _t('taie aici, volumul clipului, normalizează, curba fade-ului, deschide în Editor, șterge.')),
          b('Dublu-click', _t('deschide clipul în Editor.')),
          b('[[S]]', _t('taie clipul în două, la cursor.')),
          b(_t('[[D]] sau [[Delete]]'), _t('taie bucata selectată pe undă; fără selecție, șterge clipul selectat.')),
        ],
        tip: _t('Două clipuri puse unul peste altul pe aceeași pistă fac singure o trecere lină (crossfade).'),
      },
      {
        id: 'mt-volum',
        ch: 'volum',
        tab: _t('Volum și panoramare'),
        title: _t('Volumul și panoramarea desenate pe clipuri (ca în Cool Edit Pro)'),
        lead: _t('Exemplu: muzica de fond coboară când începe vocea și urcă la loc la final. Fiecare clip are liniile lui, care merg cu el când îl muți, îl tai sau îl scurtezi.'),
        layout: 'stack',
        shots: [{ src: 'mt-automatizare.png', alt: _t('Linia verde de volum pe un clip'), w: 1150 }],
        items: [
          n(1, _t('Butoanele din bară: linia verde de volum, linia albastră de panoramare și „Editează liniile”. Linia verde stă sus pe clip: sus = 100%, mai jos = mai încet; are câte un punct la fiecare capăt.')),
          n(2, _t('Click pe linie = pui un punct. Pune unul unde vrei să înceapă coborârea și încă unul puțin mai încolo.')),
          n(3, _t('Trage al doilea punct în jos. Eticheta arată procentul (aici 30%); între cele două puncte volumul scade lin.')),
          n(4, _t('Unde se termină vorbirea, fă invers: un punct jos, apoi unul sus, înapoi la 100%.')),
          b(_t('Trage punctul afară din clip'), _t('îl ștergi (ca în Cool Edit). Și dublu-click pe punct îl șterge.')),
          b(_t('Capetele clipului'), _t('punctele de la margini urcă și coboară; trase jos, clipul pornește sau se stinge încet.')),
          b(_t('Linia albastră'), _t('panoramarea: la mijloc = centru, sus = stânga, jos = dreapta.')),
          b(_t('Click dreapta pe clip'), _t('„Linii rotunjite (spline)”, sau toate punctele înapoi la 100% / la centru.')),
        ],
        tip: _t('Când tragi un punct pe lângă 100% (sau pe lângă centru), se lipește singur acolo. Fade-urile se trag din pătrățelele din colțurile de sus ale clipului.'),
      },
      {
        id: 'mt-ducking',
        ch: 'volum',
        tab: 'Ducking (D)',
        title: _t('Ducking automat (D)'),
        lead: _t('Muzica se dă singură mai încet cât timp vorbești și revine în pauze — fără puncte puse de mână. Apasă D pe pista cu muzica:'),
        layout: 'side',
        col: '0.9fr',
        shots: [{ src: 'mt-ducking.jpg', alt: _t('Fereastra Ducking'), h: 600 }],
        items: [
          b(_t('Coboară când vorbește'), _t('alegi pista cu vocea.')),
          b(_t('Presetări'), _t('reglaje gata făcute: voce peste muzică, coborâre discretă, coborâre puternică, rapidă.')),
          b(_t('Cât coboară'), _t('cât de încet devine muzica (−12 dB înseamnă cam un sfert din volum).')),
          b(_t('Prag'), _t('de la ce nivel se consideră că vorbești. Dacă muzica nu coboară când vorbești încet, coboară pragul.')),
          b(_t('Coborâre în / Revenire în'), _t('cât de repede coboară muzica și cât de lin revine.')),
          b(_t('Rămâne jos în pauze de'), _t('pauzele scurte (între cuvinte) nu ridică muzica.')),
          b(_t('Transformă în puncte pe clipuri'), _t('face din ducking puncte pe liniile verzi ale clipurilor, pe care apoi le potrivești de mână.')),
        ],
        tip: _t('Când ducking-ul e pornit, butonul D e colorat. Fișierele nu se modifică.'),
      },
      {
        id: 'mt-redare',
        ch: 'redare',
        tab: _t('Redare'),
        title: _t('Înregistrare și redare'),
        lead: _t('Panoul de jos:'),
        layout: 'stack',
        shots: [{ src: 'mt-redare.png', alt: _t('Redarea în Multitrack'), w: 1100 }],
        items: [
          n(1, _t('Play / pauză ([[Space]]). Dacă tragi cu mouse-ul pe pistă (pe undă sau pe un loc gol), faci o selecție de timp și se redă doar ea.')),
          n(2, _t('Înregistrează ([[R]]) pe pista care are R aprins, de la cursor. Cu o selecție de timp pe pistă: punch-in — înregistrez doar acolo, pornesc cu 2 s înainte și mă opresc singur, iar bucata veche se înlocuiește.')),
          n(3, _t('Repetă selecția ([[L]]).')),
          n(4, _t('Microfonul pe indicatoare: verifici nivelul înainte să înregistrezi.')),
          b(_t('Înregistrare programată'), _t('click dreapta pe butonul roșu: pornește singură la o oră (sau peste câteva minute) și se oprește după cât alegi. În bara de jos vezi când pornește; click pe ea = anulezi.')),
          n(5, _t('Viteza de redare, 0,5× … 3× ([[[]] și [[]]]); proiectul nu se schimbă.')),
          n(6, _t('TOTAL: cât durează tot proiectul (până la capătul ultimului clip).')),
          n(7, _t('Metronomul ([[C]]): clicuri pe bătăi la redare și la înregistrare; nu intră în export. Click dreapta pe el = setările.')),
          n(8, _t('Tempo-ul („♩ 120 4/4”): click = fereastra cu BPM-ul (scris sau bătut cu [[T]]), măsura, unde începe prima bară, sunetul și volumul metronomului și numărătoarea dinaintea înregistrării.')),
          b(_t('Bare și bătăi'), _t('în fereastra tempo-ului: „Rigla și ceasul în bare și bătăi” (rigla arată barele 1, 2, 3…, ceasul „bara:bătaia”) și „Clipurile se prind de bătăi când le muți”. Merge și din click dreapta pe ceas → „Bare și bătăi”.')),
        ],
        tip: _t('Cursorul îl muți cu un click pe riglă sau pe un loc gol de pe pistă.'),
      },
      {
        id: 'mt-pluginuri',
        ch: 'plug',
        tab: _t('Pluginuri'),
        title: _t('Pluginurile LV2 pe piste'),
        lead: _t('Un plugin pus pe o pistă se aude în timp real, la redare și la export, ca efectele programului; fișierele nu se schimbă.'),
        layout: 'side',
        col: '1.3fr',
        shots: [{ src: 'mt-pluginuri.jpg', alt: _t('Un plugin tras pe o pistă'), zoom: true }],
        items: [
          n(1, _t('Fila „Pluginuri” din stânga: caută, alege felul, pune stele.')),
          n(2, _t('Trage pluginul cu mouse-ul pe pistă (sau alege pista și dă dublu-click pe plugin): se deschide fereastra lui, cu „Ascultă” și „Pune pe pistă”.')),
          n(3, _t('Panoul FX al pistei: lanțul de efecte, de sus în jos. ⏻ = oprit / pornit, ⚙ sau click pe nume = setări, ✕ = scos, ⠿ = tras ca să schimbi ordinea.')),
          n(4, _t('„+ Adaugă un efect” are și el „Pluginuri LV2”: cele cu stea și toate, pe feluri.')),
        ],
        tip: _t('Un proiect adus de pe alt calculator, cu un plugin care aici lipsește, arată „⚠ plugin lipsă”: pista se aude fără el până îl instalezi.'),
      },
      {
        id: 'mt-film',
        ch: 'film',
        tab: _t('Film, MIDI, SYNC'),
        title: _t('Filmul, pista MIDI și sincronizarea'),
        lead: _t('Multitrack-ul lucrează și cu un film, cu fișiere MIDI și cu alte aparate sau programe care merg după același ceas.'),
        layout: 'side',
        col: '1.3fr',
        shots: [{ src: 'mt-film-midi.jpg', alt: _t('Filmul, pista MIDI și butonul SYNC'), zoom: true }],
        items: [
          n(1, _t('Fila „Video”: imaginea filmului, la cursor. Butonul „Film” din bară pune un film în proiect; sunetul lui devine o pistă.')),
          n(2, _t('Pista filmului: cadrele, ca să vezi unde ești. Exportul poate scoate filmul cu mixul tău („Exportă filmul cu mixul”).')),
          n(3, _t('Pista MIDI: un fișier .mid tras ca orice fișier audio. Notele se văd pe clip; le cântă sintetizatorul programului (sau un aparat MIDI).')),
          n(4, _t('„Canale…”: fiecare instrument pornit / oprit, alt instrument, volumul lui și transpunerea.')),
          n(5, _t('„SYNC”, sub ceasul mare: Studio Master trimite timpul (verde) sau urmează timpul altui aparat (albastru), prin MIDI (MTC / MMC).')),
        ],
        tip: _t('Un controler USB / MIDI (Play, Stop, faderi) merge de la sine. Pentru alte butoane: „MIDI” de sus (sau lumina din bara de jos) pornește modul „Învață” — clic pe ce vrei în program, apoi miști butonul de pe controler.'),
      },
      {
        id: 'mt-export',
        ch: 'export',
        tab: 'Export',
        title: _t('Exportul și mixdown-ul'),
        lead: _t('Când ai terminat, Exportă ([[Ctrl+E]]) salvează mixul tuturor pistelor într-un singur fișier.'),
        layout: 'side',
        col: '1fr',
        shots: [{ src: 'mt-export.jpg', alt: _t('Fereastra Exportă mixul'), w: 620 }],
        items: [
          b(_t('Formatul'), _t('WAV (fără pierderi, merge oriunde), FLAC (fără pierderi, cam jumătate din mărime), AIFF (pentru Mac), MP3 (fișier mic, merge peste tot), Opus (cel mai mic la aceeași calitate).')),
          b(_t('Biți și rată'), _t('16 biți la 44 100 Hz înseamnă calitate de CD.')),
          b('Dither', _t('lasă-l bifat: ascunde distorsiunea din stingeri.')),
          b(_t('Normalizează la 95%'), _t('mixul ajunge la un volum bun, fără să distorsioneze.')),
          b('Mixdown', _t('(butonul de lângă Exportă) mixul devine un fișier nou în Editor, unde îl mai poți prelucra — de exemplu „Caută probleme”.')),
          b('Bounce', _t('click dreapta pe un loc gol: mixul pistelor alese devine un clip pe o pistă nouă (pistele folosite primesc M).')),
          b('[[Ctrl+S]]', _t('salvează proiectul, ca să poți reveni la piste mai târziu.')),
        ],
      },
    ],
  },
};

/** „Ctrl+S” din [[Ctrl+S]] devine tastă; restul rămâne text. */
function rich(text) {
  const out = [];
  const re = /\[\[(.+?)\]\](?!\])/g;
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    let before = text.slice(last, m.index);
    let end = m.index + m[0].length;
    // „(” dinainte și „)” / „.” de după rămân pe același rând cu tasta
    const open = /\($/.test(before) ? '(' : '';
    if (open) before = before.slice(0, -1);
    const close = (/^[).,;:]+/.exec(text.slice(end)) || [''])[0];
    end += close.length;
    if (before) out.push(before);
    const kbd = h('kbd', { class: 'tut-kbd' }, m[1]);
    out.push(open || close ? h('span', { class: 'tut-nw' }, open, kbd, close) : kbd);
    last = end;
    re.lastIndex = end;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function itemEl(it) {
  let mark;
  if (it.n != null) mark = h('span', { class: 'tut-n', 'aria-hidden': 'true' }, String(it.n));
  else if (it.k != null) mark = h('span', { class: `tut-k ${it.tone || ''}`, 'aria-hidden': it.tone === 'dot' ? 'true' : null }, it.tone === 'dot' ? '' : it.k);
  else mark = h('span', { class: 'tut-b' }, ...rich(it.b));
  return h('li', { class: `tut-item ${it.n != null ? 'num' : it.k != null ? 'key' : 'bold'}` }, mark, h('span', { class: 'tut-t' }, ...rich(it.t)));
}

function shotEl(s, onZoom) {
  const img = h('img', { src: `help/${lang()}/${s.src}`, alt: s.alt || '', draggable: 'false', loading: 'eager', decoding: 'async' });
  if (s.w) img.style.width = `${s.w}px`;
  if (s.h) img.style.maxHeight = `${s.h}px`;
  // 1.44: „camera” (poza care se apropie de fiecare punct) și stratul cu cursorul, clicul și tastele
  const spots = (HELP_SPOTS[lang()] || {})[s.src] || HELP_SPOTS.ro[s.src] || null;
  const cam = h('div', { class: 'tut-cam' }, img);
  const fx = spots ? h('div', { class: 'tut-fx', 'aria-hidden': 'true' }, h('div', { class: 'tut-ring' }), h('div', { class: 'tut-mk' }), cursorEl(), h('div', { class: 'tut-keys' })) : null;
  const fig = h('figure', { class: `tut-shot ${s.zoom ? 'zoomable' : ''} ${spots ? 'has-spots' : ''}`, title: s.zoom ? _t('Click = mărește poza') : null }, cam, fx);
  if (spots) fig._spots = spots;
  if (s.zoom) fig.addEventListener('click', () => onZoom(img.src, s.alt));
  return fig;
}

// cursorul desenat de noi (o săgeată simplă), alb cu contur închis
function cursorEl() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'tut-cur');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M4 2 L4 19 L8.5 14.8 L11.6 21.5 L14.4 20.3 L11.3 13.7 L17.5 13.7 Z');
  path.setAttribute('fill', '#fff');
  path.setAttribute('stroke', '#111');
  path.setAttribute('stroke-width', '1.4');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  return svg;
}

// ---- animația unui punct din ghid (1.44): camera se apropie de locul lui din poză, cursorul merge acolo și „apasă”,
// apoi apar tastele din text, câte un grup, cu ce fac. Locurile sunt în helpspots.js (pixelii pozei): pentru un punct
// numerotat [x, y, mx, my] (locul de apăsat și cerculețul galben), pentru unul fără număr [x, y, bx, by, bw, bh] (locul și
// chenarul din jurul lui). Un punct fără loc în poză: poza întreagă, tastele peste ea; fără poză: tastele din listă apăsate.
const CAM_ZOOM = 2.1;
const CAM_MS = 850;

function camLayout(fig) {
  const img = fig.querySelector('.tut-cam img');
  const W = img.clientWidth;
  const H = img.clientHeight;
  const [iw, ih] = fig._spots.size || [img.naturalWidth || W, img.naturalHeight || H];
  return { W, H, s: W / iw, iw, ih };
}

/** Mută camera la punctul (px, py) din poză (null = poza întreagă); întoarce unde ajunge un punct al pozei pe ecran. */
function camTo(fig, px, py, zoom = CAM_ZOOM) {
  const cam = fig.querySelector('.tut-cam');
  const { W, H, s } = camLayout(fig);
  if (px == null || zoom <= 1.001) {
    cam.style.transform = 'translate(0px, 0px) scale(1)';
    fig.classList.remove('cam-in');
    return { at: (qx, qy) => ({ x: qx * s, y: qy * s }) };
  }
  const x = px * s;
  const y = py * s;
  const tx = clamp(W / 2 - zoom * x, W - zoom * W, 0);
  const ty = clamp(H / 2 - zoom * y, H - zoom * H, 0);
  cam.style.transform = `translate(${tx}px, ${ty}px) scale(${zoom})`;
  fig.classList.add('cam-in');
  return { at: (qx, qy) => ({ x: tx + zoom * qx * s, y: ty + zoom * qy * s }) };
}

/** Tastele unui grup, una după alta, cu ce fac; `box` = unde apar (stratul cu tastele). */
function showKeys(box, g, place) {
  const caps = g.keys.map((k) => h('kbd', { class: 'tut-cap' }, k));
  box.replaceChildren(...caps, ...(g.what ? [h('span', { class: 'tut-cap-what' }, g.what)] : []));
  if (place) place(box);
  caps.forEach((cap, j) =>
    setTimeout(() => {
      cap.classList.add('down');
      setTimeout(() => cap.classList.remove('down'), 200);
    }, 120 + j * 260),
  );
}
const keysTime = (g) => (g.what ? 1250 : 800) + Math.max(0, g.keys.length - 2) * 260;

/**
 * Animația punctului `key` (numărul lui sau „i<poziție>”) în poza `fig` (sau fără poză: `li` = punctul din listă).
 * `keys` = grupurile de taste din text. `done` se cheamă la sfârșit. Întoarce o funcție care oprește animația.
 */
function playSpot(fig, key, keys, done, li = null) {
  const timers = [];
  const later = (ms, fn) => timers.push(setTimeout(fn, ms));
  const stop = () => timers.forEach(clearTimeout);
  const sp = fig && fig._spots && fig._spots.s ? fig._spots.s[key] : null;
  // fără poză: tastele din listă se apasă pe rând
  if (!fig) {
    const kb = li ? [...li.querySelectorAll('kbd')] : [];
    kb.forEach((k, j) =>
      later(300 + j * 420, () => {
        k.classList.add('press');
        setTimeout(() => k.classList.remove('press'), 260);
      }),
    );
    later(Math.max(1100, 300 + kb.length * 420 + 600), done);
    return stop;
  }
  const fx = fig.querySelector('.tut-fx');
  const cur = fx.querySelector('.tut-cur');
  const ring = fx.querySelector('.tut-ring');
  const mk = fx.querySelector('.tut-mk');
  const kb = fx.querySelector('.tut-keys');
  const { W, H, s, iw, ih } = camLayout(fig);
  kb.replaceChildren();
  mk.classList.remove('go');
  // fără loc în poză: poza întreagă, fără cursor; tastele (dacă sunt) jos, la mijloc
  if (!sp) {
    camTo(fig, null);
    fx.classList.add('on');
    fx.classList.add('nocur');
    let t = 350;
    for (const g of keys) {
      later(t, () =>
        showKeys(kb, g, (box) => {
          box.classList.add('mid');
          box.style.left = `${W / 2}px`;
          box.style.top = `${H - 44}px`;
        }),
      );
      t += keysTime(g);
    }
    later(Math.max(1100, t + 500), done);
    return stop;
  }
  fx.classList.remove('nocur');
  const boxSpot = sp.length === 6;
  // camera: pe chenar (cât să încapă) sau pe locul de apăsat
  let zoom = CAM_ZOOM;
  let cx = sp[0];
  let cy = sp[1];
  if (boxSpot) {
    zoom = clamp(Math.min((0.8 * iw) / Math.max(1, sp[4]), (0.8 * ih) / Math.max(1, sp[5])), 1, CAM_ZOOM);
    cx = sp[2] + sp[4] / 2;
    cy = sp[3] + sp[5] / 2;
  }
  if (!fx.classList.contains('on')) {
    // primul pas: cursorul pornește din mijlocul pozei, fără să alunece din colț
    cur.style.transition = 'none';
    cur.style.left = `${W / 2}px`;
    cur.style.top = `${H / 2}px`;
    void cur.offsetWidth;
    cur.style.transition = '';
  }
  const cam = camTo(fig, cx, cy, zoom);
  const p = cam.at(sp[0], sp[1]);
  fx.classList.add('on');
  cur.style.left = `${p.x}px`;
  cur.style.top = `${p.y}px`;
  later(CAM_MS - 120, () => {
    // inelul galben din jurul numărului, sau chenarul din jurul locului
    const z = fig.classList.contains('cam-in') ? zoom : 1;
    if (boxSpot) {
      const o = cam.at(sp[2], sp[3]);
      Object.assign(mk.style, { left: `${o.x - 5 + (sp[4] * s * z + 10) / 2}px`, top: `${o.y - 5 + (sp[5] * s * z + 10) / 2}px`, width: `${sp[4] * s * z + 10}px`, height: `${sp[5] * s * z + 10}px` });
      mk.classList.add('box');
    } else {
      const m = cam.at(sp[2], sp[3]);
      const d = (fig._spots.m || 34) * s * z + 14;
      Object.assign(mk.style, { left: `${m.x}px`, top: `${m.y}px`, width: `${d}px`, height: `${d}px` });
      mk.classList.remove('box');
    }
    void mk.offsetWidth;
    mk.classList.add('go');
  });
  later(CAM_MS + 80, () => {
    ring.style.left = `${p.x}px`;
    ring.style.top = `${p.y}px`;
    ring.classList.remove('go');
    void ring.offsetWidth;
    ring.classList.add('go');
    cur.classList.add('press');
    later(180, () => cur.classList.remove('press'));
  });
  let t = CAM_MS + 420;
  for (const g of keys) {
    later(t, () =>
      showKeys(kb, g, (box) => {
        // lângă cursor, în poză; dacă nu încape la dreapta lui, sub el (sau deasupra, jos în poză)
        box.classList.remove('left', 'mid');
        const w = box.offsetWidth;
        const left = clamp(p.x + 20, 6, Math.max(6, W - w - 6));
        let top = clamp(p.y + 24, 8, H - 44);
        if (left < p.x + 14) top = p.y + 40 > H - 40 ? Math.max(8, p.y - 52) : p.y + 34;
        box.style.left = `${left}px`;
        box.style.top = `${top}px`;
      }),
    );
    t += keysTime(g);
  }
  later(t + 900, done);
  return stop;
}

function camReset(fig) {
  camTo(fig, null);
  const fx = fig.querySelector('.tut-fx');
  if (fx) {
    fx.classList.remove('on');
    fx.querySelector('.tut-keys').replaceChildren();
  }
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- capitole, progres, legături cu restul programului (1.37) ----------

/** Numele de pagină din catalogul „Ce face?” (g: [ghid, nume]) → id-ul paginii din ghid. */
export const PAGE_BY_NAME = {
  editor: { Redare: 'ed-redare', 'Tăiere': 'ed-taiere', Unelte: 'ed-unelte', 'Bara din stânga': 'ed-bara', 'Fișiere': 'ed-fisiere', Personalizare: 'ed-personalizare', 'Selecția': 'ed-selectie', Efecte: 'ed-efecte', 'Editorul, pe scurt': 'ed-scurt', 'Curățare': 'ed-curatare', Pluginuri: 'ed-pluginuri', Exemple: 'ed-exemple', Taste: 'ed-taste' },
  multitrack: { 'Pe scurt': 'mt-scurt', 'Film, MIDI, SYNC': 'mt-film', 'Bara din stânga': 'mt-bara', 'Volum și panoramare': 'mt-volum', Export: 'mt-export', Clipuri: 'mt-clipuri', Redare: 'mt-redare', 'Butoanele pistei': 'mt-pista', 'Ducking (D)': 'mt-ducking', Pluginuri: 'mt-pluginuri' },
};

/** Capitolele unui ghid, fiecare cu paginile lui (în ordinea din ghid). */
export function chaptersOf(guide) {
  return guide.chapters.map((c) => ({ ...c, pages: guide.pages.filter((p) => p.ch === c.id) })).filter((c) => c.pages.length);
}

const progressAll = () => getSettings().guideProgress || {};
const seenOf = (which) => new Set(progressAll()[which] || []);
function markSeen(which, id) {
  const all = progressAll();
  const cur = all[which] || [];
  if (!id || cur.includes(id)) return;
  setSettings({ guideProgress: { ...all, [which]: [...cur, id] } });
}

const runsOf = () => ({ editor: 0, multitrack: 0, ...(getSettings().tutorialRuns || {}) });
function markRun(which) {
  const runs = runsOf();
  if ((runs[which] || 0) >= TUTORIAL_AUTO_RUNS) return;
  runs[which] = (runs[which] || 0) + 1;
  setSettings({ tutorialRuns: runs });
}

/**
 * Legăturile cu restul programului, puse de aplicație (src/app.js): openExample(id) deschide un exemplu în Editor,
 * helpMode() pornește „Ce face?”, prepareTour(spec) trece în partea potrivită și pregătește un fișier pentru tur.
 */
let hooks = {};
export function setGuideHooks(x) {
  hooks = { ...hooks, ...x };
}

/** Ce se întâmplă după fereastra de bun venit (la prima pornire și din „Bun venit și tema…”). */
export async function afterWelcome(which, r, { guideOpen = false } = {}) {
  if (!r) return;
  if (r.action === 'example' && hooks.openExample) await hooks.openExample(r.id);
  else if (r.action === 'guide' && !guideOpen) openTutorial(which, { auto: true });
}

async function runTour(which, spec, pageId) {
  let cleanup = null;
  try {
    if (hooks.prepareTour) cleanup = await hooks.prepareTour(spec);
  } catch {
    /* fără pregătire: turul sare singur peste pașii fără țintă */
  }
  startTour(spec, {
    onEnd: () => {
      // ce a schimbat turul (fila din bară, o pistă goală, panoul de efecte) se pune la loc
      try {
        if (typeof cleanup === 'function') cleanup();
      } catch {
        /* nu strică nimic dacă n-a fost nimic de pus la loc */
      }
      if (!document.querySelector('.modal-back')) openTutorial(which, { pageId });
    },
  });
}

function examplesEl(onOpen) {
  return h(
    'div',
    { class: 'tut-ex', 'data-role': 'tut-examples' },
    ...EXAMPLES.map((ex) => {
      const open = h('button', { type: 'button', class: 'btn tut-ex-open', 'data-role': 'tut-ex-open' }, icon('play', 14), h('span', { class: 'btn-label' }, _t('Deschide în Editor')));
      open.addEventListener('click', () => onOpen(ex.id));
      return h('div', { class: 'tut-ex-card', 'data-example': ex.id }, h('div', { class: 'tut-ex-h' }, h('b', {}, ex.name), h('span', { class: 'tut-ex-t' }, fmtSecs(ex.secs))), h('p', {}, ex.desc), h('small', { class: 'tut-ex-c' }, ex.credit), open);
    }),
  );
}

function pageEl(p, ctx) {
  const items = p.items.length
    ? h(
        'ul',
        { class: `tut-items ${p.layout === 'stack' && p.items.length > 4 ? 'cols' : ''} ${p.layout === 'keys' ? 'keys' : ''}` },
        ...p.items.map((it, i) => {
          const li = itemEl(it);
          li.style.setProperty('--i', String(i));
          li.dataset.key = it.n != null ? String(it.n) : `i${i}`;
          return li;
        }),
      )
    : null;
  const shots = p.shots && p.shots.length ? h('div', { class: 'tut-shots' }, ...p.shots.map((s) => shotEl(s, ctx.onZoom))) : null;
  const main = h('div', { class: `tut-main ${p.layout || 'stack'}` }, shots, p.examples ? examplesEl(ctx.onExample) : null, items);
  if (p.layout === 'side') main.style.setProperty('--side', p.col || '2.3fr');
  const tools = [];
  if (TOURS[p.id]) {
    const t = h('button', { type: 'button', class: 'btn tut-tool primary', 'data-role': 'tut-tour' }, icon('play', 14), h('span', { class: 'btn-label' }, _t('Arată-mi pe program')));
    t.addEventListener('click', ctx.onTour);
    tools.push(t);
  }
  if (p.items.length >= 2 && !reducedMotion()) {
    const r = h('button', { type: 'button', class: 'btn tut-tool', 'data-role': 'tut-replay', 'data-tip': _t('Arată pe rând fiecare punct, pe poză') }, h('span', { class: 'btn-label' }, _t('Redă pașii')));
    r.addEventListener('click', ctx.onReplay);
    tools.push(r);
  }
  return h(
    'section',
    { class: 'tut-page', 'data-page-id': p.id },
    h('div', { class: 'tut-titlebar' }, h('h2', { class: 'tut-title' }, p.title), tools.length ? h('div', { class: 'tut-tools' }, ...tools) : null),
    p.lead ? h('p', { class: 'tut-lead' }, ...rich(p.lead)) : null,
    main,
    p.tip ? h('p', { class: 'tut-tip' }, h('span', { class: 'tut-tip-l' }, _t('Sfat')), h('span', {}, ...rich(p.tip))) : null,
  );
}

/**
 * Deschide ghidul pentru 'editor' sau 'multitrack': ecran cu capitole (carduri), apoi paginile capitolului ales.
 * opțiuni: auto (deschis singur la pornire), pageId / pageTab (deschide direct o pagină; pageTab = numele din catalogul
 * „Ce face?”), chapter (id de capitol), page (număr de ordine, de la 0). Întoarce o promisiune care se rezolvă la închidere.
 */
export function openTutorial(whichIn, opts = {}) {
  const { auto = false } = opts;
  let which = GUIDES[whichIn] ? whichIn : 'editor';
  let guide = GUIDES[which];
  let chapters = chaptersOf(guide);
  let flat = chapters.flatMap((c) => c.pages);
  const setWhich = (w) => {
    which = GUIDES[w] ? w : 'editor';
    guide = GUIDES[which];
    chapters = chaptersOf(guide);
    flat = chapters.flatMap((c) => c.pages);
  };
  const resolveStart = () => {
    if (opts.pageId) return flat.findIndex((p) => p.id === opts.pageId);
    if (opts.pageTab) {
      const id = (PAGE_BY_NAME[which] || {})[opts.pageTab] || opts.pageTab;
      const i = flat.findIndex((p) => p.id === id || p.tab === opts.pageTab || p.title === opts.pageTab);
      return i;
    }
    if (opts.chapter) return flat.findIndex((p) => p.ch === opts.chapter);
    if (typeof opts.page === 'number' && opts.page > 0) return clamp(opts.page, 0, flat.length - 1);
    return -1;
  };
  if (!auto) markRun(which);

  let view = 'home';
  let cur = 0;
  const startAt = resolveStart();
  if (startAt >= 0) {
    view = 'page';
    cur = startAt;
  }
  let closeFn = () => {};
  let box = null;
  let animTimer = 0;

  const tabs = h('nav', { class: 'tut-tabs', role: 'tablist', 'aria-label': _t('Paginile capitolului') });
  const bar = h('div', { class: 'tut-bar', hidden: true });
  const stage = h('div', { class: 'tut-stage' });
  const zoom = h('div', { class: 'tut-zoom', hidden: true, title: _t('Click = înapoi'), 'data-role': 'tut-zoom' });
  const body = h('div', { class: 'tut', 'data-view': view }, bar, stage);
  const note = h('span', { class: 'tut-note' });
  const left = h('div', { class: 'tut-foot-left' }, note);
  let backBtn = null;
  let nextBtn = null;
  let ttl = null;
  let segBtns = {};

  // ---- poza mărită (Escape închide întâi poza, nu tot ghidul)
  const zoomKey = (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      unzoom();
    }
  };
  const unzoom = () => {
    zoom.hidden = true;
    zoom.replaceChildren();
    zoom.remove();
    window.removeEventListener('keydown', zoomKey, true);
  };
  zoom.addEventListener('click', unzoom);
  const onZoom = (src, alt) => {
    zoom.replaceChildren(h('img', { src, alt }), h('span', { class: 'tut-zoom-hint' }, _t('Click oriunde (sau Esc) ca să închizi poza mărită')));
    zoom.hidden = false;
    document.body.appendChild(zoom); // peste tot ecranul (în fereastră ar fi strâns de marginile ei)
    window.addEventListener('keydown', zoomKey, true);
  };

  // ---- animația numerelor: pe rând, fiecare punct din listă se luminează (click pe un punct îl alege)
  let stopSpot = null;
  const stopAnim = () => {
    clearTimeout(animTimer);
    animTimer = 0;
    if (stopSpot) stopSpot();
    stopSpot = null;
  };
  // tastele unui punct, în grupuri ([[←]] [[→]] stau împreună), cu ce fac: „= ascultă”, „+ click…”, „: se mută…”;
  // la un punct cu taste în etichetă („[[Ctrl+S]] — salvează”), toate tastele etichetei sunt un grup, cu începutul textului
  const clause = (t) => {
    let c = String(t || '').trim().replace(/^[—–:=+]\s*/, '').split(/[.;:(]|,\s(?=[^,]{25,})/)[0].trim();
    c = c.replace(/[,\s]+(apoi|then|și|and|sau|or)$/i, '').replace(/,$/, '').trim();
    return c.length > 46 ? `${c.slice(0, 44).trim()}…` : c;
  };
  const keysOf = (li) => {
    const groups = [];
    const lab = li.querySelector('.tut-b');
    const txt = li.querySelector('.tut-t');
    const labKeys = lab ? [...lab.querySelectorAll('kbd')].map((k) => k.textContent.trim()).filter(Boolean) : [];
    if (labKeys.length) groups.push({ keys: labKeys, what: clause(txt ? txt.textContent : '') });
    if (!txt) return groups;
    const plainLabel = lab && !labKeys.length ? clause(lab.textContent) : '';
    const toks = [];
    const walk = (node) => {
      for (const c of node.childNodes) {
        if (c.nodeType === 3) {
          // textele lipite (și cele goale, de la „(” + tastă) se unesc, ca „[[+]] [[−]]” să rămână un grup
          const last = toks[toks.length - 1];
          if (last && last.k == null) last.t += c.textContent;
          else toks.push({ t: c.textContent });
        } else if (c.tagName === 'KBD') toks.push({ k: c.textContent.trim() });
        else walk(c);
      }
    };
    walk(txt);
    for (let i = 0; i < toks.length; i++) {
      if (toks[i].k == null) continue;
      const g = { keys: [toks[i].k], what: '' };
      for (;;) {
        if (toks[i + 1] && toks[i + 1].k != null) i += 1;
        else if (toks[i + 1] && !toks[i + 1].t.trim() && toks[i + 2] && toks[i + 2].k != null) i += 2;
        else break;
        g.keys.push(toks[i].k);
      }
      const next = toks[i + 1] && toks[i + 1].k == null ? toks[i + 1].t : '';
      const m = next.match(/^\s*=\s*([^,.;·()]+)/);
      if (m) g.what = m[1].trim();
      else if (/^\s*[+:]/.test(next)) g.what = (next.trim().startsWith('+') ? '+ ' : '') + clause(next);
      else g.what = plainLabel;
      groups.push(g);
    }
    return groups;
  };
  // poza în care are loc punctul `key` (sau prima poză cu locuri, ca tastele să apară peste ea); fără poză: null
  const figFor = (key) => {
    const figs = [...stage.querySelectorAll('.tut-shot.has-spots')];
    return figs.find((f) => f._spots.s && f._spots.s[key]) || figs[0] || null;
  };
  const resetFigs = (except = null) => stage.querySelectorAll('.tut-shot.has-spots').forEach((f) => f !== except && camReset(f));
  const playOne = (li, done) => {
    const fig = figFor(li.dataset.key);
    resetFigs(fig);
    stopSpot = playSpot(fig, li.dataset.key, keysOf(li), done, li);
  };
  const playSteps = () => {
    stopAnim();
    const its = [...stage.querySelectorAll('.tut-item')];
    its.forEach((el) => el.classList.remove('now'));
    resetFigs();
    if (its.length < 2 || reducedMotion()) return;
    let i = 0;
    const end = () => {
      its.forEach((el) => el.classList.remove('now'));
      resetFigs();
    };
    const tick = () => {
      its.forEach((el, j) => el.classList.toggle('now', j === i));
      if (its[i].scrollIntoView) its[i].scrollIntoView({ block: 'nearest' });
      const li = its[i];
      i++;
      // 1.44: fiecare punct are animația lui (vezi playSpot)
      playOne(li, () => {
        animTimer = setTimeout(i < its.length ? tick : end, i < its.length ? 150 : 1200);
      });
    };
    animTimer = setTimeout(tick, 500);
  };
  stage.addEventListener('click', (e) => {
    const li = e.target instanceof Element ? e.target.closest('.tut-item') : null;
    if (!li || !stage.contains(li)) return;
    stopAnim();
    stage.querySelectorAll('.tut-item').forEach((el) => el.classList.toggle('now', el === li));
    // un punct ales: doar animația lui, iar camera rămâne la el
    if (!reducedMotion()) playOne(li, () => {});
  });

  const startHelp = () => {
    closeFn(null);
    if (hooks.helpMode) hooks.helpMode();
  };
  const openExample = (id) => {
    closeFn(null);
    if (hooks.openExample) hooks.openExample(id);
  };
  const toolBtn = (role, label, fn, tip) => {
    const b = h('button', { type: 'button', class: 'btn tut-link', 'data-role': role, 'data-tip': tip || null }, h('span', { class: 'btn-label' }, label));
    b.addEventListener('click', fn);
    return b;
  };

  // ---- ecranul cu capitole
  const continueIndex = () => {
    const seen = seenOf(which);
    const i = flat.findIndex((p) => !seen.has(p.id));
    return i;
  };
  const homeEl = () => {
    const seen = seenOf(which);
    const cards = chapters.map((c, i) => {
      const n = c.pages.filter((p) => seen.has(p.id)).length;
      const full = n === c.pages.length;
      const count = n === 0 ? (c.pages.length === 1 ? _t('1 pagină') : _t('{0} pagini', c.pages.length)) : _t('{0} din {1} pagini', n, c.pages.length);
      const el = h(
        'button',
        { type: 'button', class: `tut-card ${full ? 'done' : n ? 'part' : ''}`, 'data-role': 'tut-chapter', 'data-chapter': c.id },
        h('span', { class: 'tut-card-h' }, h('i', { class: 'tut-card-n', 'aria-hidden': 'true' }, full ? '✓' : String(i + 1)), h('b', {}, c.title)),
        h('span', { class: 'tut-card-d' }, c.desc),
        h('span', { class: 'tut-card-bar', 'aria-hidden': 'true' }, h('i', { style: `width: ${Math.round((100 * n) / c.pages.length)}%` })),
        h('span', { class: 'tut-card-c' }, count),
      );
      el.addEventListener('click', () => showPage(flat.indexOf(c.pages[0])));
      return el;
    });
    const welcome = toolBtn('tut-welcome', _t('Bun venit și tema…'), async () => {
      const r = await openWelcome();
      if (r && r.action === 'example') {
        closeFn(null);
        afterWelcome(which, r, { guideOpen: true });
      }
    });
    const help = toolBtn('tut-helpmode', _t('Ce face butonul?'), startHelp, _t('Apeși un buton din program și îți spune ce face (Shift+F1)'));
    return h(
      'section',
      { class: 'tut-home' },
      h('div', { class: 'tut-intro' }, h('p', {}, _t('Alege un capitol. Se deschid în orice ordine; bifa ✓ arată ce ai parcurs.')), h('div', { class: 'tut-intro-b' }, help, welcome)),
      h('div', { class: 'tut-cards', 'data-role': 'tut-cards' }, ...cards),
    );
  };

  const syncFoot = () => {
    if (!nextBtn || !backBtn) return;
    const label = (text, chev) => nextBtn.replaceChildren(...[h('span', { class: 'btn-label' }, text), chev ? icon('chevron', 16) : null].filter(Boolean));
    if (view === 'home') {
      backBtn.style.display = 'none';
      const i = continueIndex();
      const seen = seenOf(which);
      const some = flat.some((p) => seen.has(p.id));
      const chapterOf = (p) => chapters.find((c) => c.id === p.ch);
      if (i < 0) label(_t('Reia de la început'), true);
      else if (!some) label(_t('Începe: {0}', chapterOf(flat[0]).title), true);
      else label(_t('Continuă de unde ai rămas: {0}', chapterOf(flat[i]).title), true);
      nextBtn.dataset.last = 'false';
      const done = flat.filter((p) => seen.has(p.id)).length;
      note.textContent = _t('Ai parcurs {0} din {1} pagini · oricând: butonul ? sau F1.', done, flat.length);
      return;
    }
    backBtn.style.display = '';
    const p = flat[cur];
    const chapter = chapters.find((c) => c.id === p.ch);
    const lastOfChapter = chapter.pages[chapter.pages.length - 1] === p;
    const lastOverall = cur === flat.length - 1;
    label(lastOverall ? _t('Gata') : lastOfChapter ? _t('Capitolul următor') : _t('Înainte'), !lastOverall);
    nextBtn.dataset.last = String(lastOverall);
    note.textContent = _t('Îl găsești oricând la butonul ? (sus, în dreapta) sau cu F1.');
  };

  const showHome = () => {
    stopAnim();
    view = 'home';
    bar.hidden = true;
    stage.replaceChildren(homeEl());
    stage.scrollTop = 0;
    body.dataset.view = 'home';
    if (box) {
      box.dataset.view = 'home';
      delete box.dataset.pageId;
    }
    syncFoot();
  };

  function showPage(i) {
    cur = clamp(i, 0, flat.length - 1);
    view = 'page';
    const p = flat[cur];
    const chapter = chapters.find((c) => c.id === p.ch);
    markSeen(which, p.id);
    const seen = seenOf(which);
    // barele de sus: înapoi la capitole, unde sunt, „Ce face butonul?”
    const back = h('button', { type: 'button', class: 'btn tut-link', 'data-role': 'tut-home' }, icon('back', 14), h('span', { class: 'btn-label' }, _t('Capitole')));
    back.addEventListener('click', showHome);
    tabs.replaceChildren(
      ...chapter.pages.map((q, j) => {
        const gi = flat.indexOf(q);
        const t = h('button', { class: `tut-tab ${gi === cur ? 'on' : seen.has(q.id) ? 'seen' : ''}`, role: 'tab', 'data-page': String(gi), 'aria-selected': String(gi === cur), type: 'button' }, h('span', { class: 'tut-tab-n' }, String(j + 1)), h('span', {}, q.tab));
        t.addEventListener('click', () => showPage(gi));
        return t;
      }),
    );
    bar.replaceChildren(
      back,
      h('span', { class: 'tut-crumb', 'data-tip': chapter.title }, _t('Capitolul {0} din {1}', chapters.indexOf(chapter) + 1, chapters.length)),
      tabs,
      toolBtn('tut-helpmode', _t('Ce face butonul?'), startHelp, _t('Apeși un buton din program și îți spune ce face (Shift+F1)')),
    );
    bar.hidden = false;
    stage.replaceChildren(pageEl(p, { onZoom, onExample: openExample, onTour: () => {
      const spec = TOURS[p.id];
      if (!spec) return;
      const w = which;
      closeFn(null);
      runTour(w, spec, p.id);
    }, onReplay: playSteps }));
    stage.scrollTop = 0;
    body.dataset.view = 'page';
    if (box) {
      box.dataset.view = 'page';
      box.dataset.page = String(cur);
      box.dataset.pageId = p.id;
    }
    syncFoot();
    playSteps();
  }

  const next = () => {
    if (view === 'home') {
      const i = continueIndex();
      return showPage(i < 0 ? 0 : i);
    }
    if (cur === flat.length - 1) return closeFn(null);
    showPage(cur + 1);
  };
  const prev = () => {
    if (view === 'home') return;
    if (cur === 0) return showHome();
    showPage(cur - 1);
  };

  const switchTo = (w) => {
    if (w === which || !GUIDES[w]) return;
    stopAnim();
    setWhich(w);
    markRun(w);
    if (box) {
      box.classList.remove('tut-editor', 'tut-multitrack');
      box.classList.add(`tut-${which}`);
    }
    if (ttl) ttl.textContent = guide.title;
    for (const [k, b] of Object.entries(segBtns)) {
      b.classList.toggle('on', k === which);
      b.setAttribute('aria-selected', String(k === which));
    }
    showHome();
  };

  return modal({
    title: guide.title,
    className: `tutorial-modal tut-${which}`,
    body,
    buttons: [
      { label: _t('Închide'), value: null, role: 'tut-close' },
      { label: _t('Înapoi'), icon: 'back', role: 'tut-back', action: () => prev() },
      { label: _t('Înainte'), role: 'tut-next', primary: true, action: () => next() },
    ],
    onOpen: (close) => {
      closeFn = close;
      box = body.closest('.modal');
      box.dataset.auto = String(auto);
      // sus: titlul și comutatorul Editor / Multitrack
      const head = box.querySelector('.modal-head');
      head.classList.add('tut-head');
      ttl = h('span', { class: 'tut-head-t' }, guide.title);
      const seg = h('div', { class: 'tut-seg', role: 'tablist', 'aria-label': _t('Ghidul pentru…') });
      segBtns = {};
      for (const [id, label] of [['editor', _t('Editor')], ['multitrack', 'Multitrack']]) {
        const sb = h('button', { type: 'button', class: `tut-seg-b ${id === which ? 'on' : ''}`, role: 'tab', 'aria-selected': String(id === which), 'data-role': `tut-switch-${id}` }, label);
        sb.addEventListener('click', () => switchTo(id));
        segBtns[id] = sb;
        seg.append(sb);
      }
      head.replaceChildren(ttl, seg);
      const foot = box.querySelector('.modal-foot');
      foot.prepend(left);
      backBtn = foot.querySelector('[data-role="tut-back"]');
      nextBtn = foot.querySelector('[data-role="tut-next"]');
      if (view === 'page') showPage(cur);
      else showHome();
    },
    onClose: () => {
      stopAnim();
      unzoom();
    },
    onKey: (e, close) => {
      const t = e.target;
      if (t && t.tagName === 'INPUT' && t.type !== 'checkbox') return;
      if (e.key === 'F1') {
        e.preventDefault();
        e.stopPropagation(); // altfel scurtătura F1 a programului l-ar redeschide imediat
        if (e.shiftKey) startHelp();
        else close(null);
        return;
      }
      if (view !== 'page') return;
      const chapter = chapters.find((c) => c.id === flat[cur].ch);
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        if (cur < flat.length - 1) showPage(cur + 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        prev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        showPage(flat.indexOf(chapter.pages[0]));
      } else if (e.key === 'End') {
        e.preventDefault();
        showPage(flat.indexOf(chapter.pages[chapter.pages.length - 1]));
      }
    },
  });
}

/** La teste automate (Playwright) ghidul nu se deschide singur, ca să nu acopere programul. */
function autoAllowed() {
  const q = typeof location !== 'undefined' ? location.search : '';
  if (/[?&]tutorial=1\b/.test(q)) return true;
  if (/[?&]notutorial=1\b/.test(q)) return false;
  return !(typeof navigator !== 'undefined' && navigator.webdriver);
}

/**
 * Deschiderea automată: o dată pe pornire pentru fiecare parte a programului, cât timp ghidul ei
 * s-a deschis singur de mai puțin de TUTORIAL_AUTO_RUNS ori (1 din 1.36.1). La prima pornire de tot (nicio parte văzută
 * și fereastra de bun venit încă nefăcută), în Editor se deschide întâi „Bun venit” (tema, apoi cum începi), nu ghidul.
 * Așteaptă să nu mai fie altă fereastră deschisă (de ex. „Am găsit o copie de siguranță”).
 */
export class TutorialAuto {
  constructor(app) {
    this.app = app;
    this.done = { editor: false, multitrack: false };
    this.timer = 0;
  }

  onView(which) {
    clearTimeout(this.timer);
    if (this.done[which] || !autoAllowed()) return;
    if ((runsOf()[which] || 0) >= TUTORIAL_AUTO_RUNS) return;
    const attempt = (delay) => {
      this.timer = setTimeout(() => {
        if (this.app.active !== which || this.done[which]) return; // a trecut în cealaltă parte: se deschide când revine
        if (document.querySelector('.modal-back, .ctx-menu, .tr-bubble, .hm-banner') || document.hidden) return attempt(900);
        this.done[which] = true;
        const runs = runsOf();
        const firstEver = which === 'editor' && !getSettings().welcomeDone && !runs.editor && !runs.multitrack;
        markRun(which);
        if (firstEver) openWelcome().then((r) => afterWelcome(which, r));
        else openTutorial(which, { auto: true });
      }, delay);
    };
    attempt(700);
  }
}
