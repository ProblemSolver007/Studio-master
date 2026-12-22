<p align="center"><img src="docs/img/banner-ro.jpg" alt="Studio Master — editor audio" width="100%"></p>

<p align="center">
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Ultima versiune" src="https://img.shields.io/github/v/release/ProblemSolver007/Studio-master?label=versiunea&color=2f81f7"></a>
  <img alt="Linux · Windows" src="https://img.shields.io/badge/platform-Linux%20%C2%B7%20Windows-3fb950">
  <a href="LICENSE"><img alt="LGPL-3.0" src="https://img.shields.io/badge/licen%C8%9Ba-LGPL--3.0-8957e5"></a>
  <img alt="Merge fără internet" src="https://img.shields.io/badge/merge-f%C4%83r%C4%83%20internet-555">
</p>

<p align="center">
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Descarcă pentru Linux (AppImage)" src="https://img.shields.io/badge/%E2%AC%87%20Linux-AppImage-238636?style=for-the-badge"></a>
  <a href="#linux"><img alt="Flatpak" src="https://img.shields.io/badge/Linux-Flatpak-30363d?style=for-the-badge"></a>
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Descarcă pentru Windows" src="https://img.shields.io/badge/%E2%AC%87%20Windows-zip-30363d?style=for-the-badge"></a>
</p>

<p align="center"><b><a href="README.md">Read in English</a></b></p>

Editor audio pentru Linux (și Windows), făcut pentru emisiuni de radio și înregistrări vorbite. Editezi un singur fișier sau combini mai multe pe piste, în spiritul lui Cool Edit Pro. Are și unelte noi care curăță vorbirea pentru tine. Totul rulează pe calculatorul tău și merge fără internet (iese pe internet doar dacă vrei, pentru actualizări și modelul de vorbire). Interfața e în română și în engleză.

> [!NOTE]
> **Nou în 1.52:** înregistrarea nouă ocupă toată zona undei, ca un fișier deschis (și rămâne în aceeași imagine după Stop) · 24 de ceasuri noi cu fonturi libere (45 în total) · lista „Fontul cifrelor” în Setări, ca să pui oricare font pe ceasurile cu litere.<br>
> **Nou în 1.51:** două teme **Studio clasic** (gri deschis și gri închis), în stilul Cool Edit Pro — scala în eșantioane lângă undă, rigla de timp dedesubt, butoanele pe două rânduri, un ceas mare care umple panoul, cu totalul lângă, rândul „Vedere” și zone pe care le mărești cu mouse-ul (ceasul se poate schimba oricând) · rotița pe undă o face mai mare sau mai mică, pe dunga verde face zoom · înregistrarea curge lin · ce modifici în Editor la un clip deschis din Multitrack ajunge înapoi în Multitrack · Flatpak-ul salvează iar pe Desktop și nu mai pierde fișierele salvate prin portal · 1.51.1: selecția trasă cu mouse-ul merge iar lin · 1.51.2: temele se pot importa și dintr-un .zip.<br>
> **Nou în 1.50:** mai rapid — salvarea de cam două ori mai repede, Anulează și Refă pe loc, fișierele WAV se deschid mai repede · efectele lucrează în fundal, deci poți derula și asculta (și anula) între timp · butonul **Pauză** (sau P) la redare și la înregistrare · Play verde, Stop și Pauză roșii, microfonul care se aprinde verde-galben-roșu după voce, o luminiță pe butoanele din dreapta sus.

<table>
<tr>
<td width="50%"><img src="docs/img/ro/editor.jpg" alt="Editorul"><br><b>Editor</b> — un fișier: tăieturi, efecte, markere, vedere spectrală, „Caută probleme”</td>
<td width="50%"><img src="docs/img/ro/multitrack.jpg" alt="Multitrack"><br><b>Multitrack</b> — mai multe piste, automatizare, ducking automat, mixdown</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/ro/cleanup.jpg" alt="Curățarea vorbirii"><br><b>Curățarea vorbirii</b> — găsește pauzele, „ăăă”-urile și repetările și învață cum editezi</td>
<td width="50%"><img src="docs/img/ro/guide.jpg" alt="Ghidul"><br><b>Un ghid care îți arată</b> — capitole, „Ce face?”, tururi pe program</td>
</tr>
</table>

## Fă-l al tău

<p align="center"><img src="docs/img/ro/looks.jpg" alt="Patru înfățișări ale lui Studio Master: o temă pe negru cu tuburi Nixie și bare rotunjite, aspectul clasic gri, o temă chihlimbar cu ceas din puncte și o temă făcută în Atelierul de teme"></p>
<p align="center"><sub>Liliac de noapte (în stilul Dracula) cu tuburi cu cifre · Clasic gri · Monitor de chihlimbar cu matrice de puncte · „My studio”, făcută în Atelierul de teme</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/img/ro/workshop.jpg" alt="Atelierul de teme"><br><b>Atelierul de teme</b> — culori simple, apoi fiecare parte în parte: butoanele, câmpurile, selecția, ceasul, nivelul, colțurile, mărimea și strălucirea</td>
<td width="50%"><img src="docs/img/ro/welcome.jpg" alt="Prima pornire"><br><b>Prima pornire</b> — îți alegi tema, apoi ceasul și unda</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/ro/clocks.jpg" alt="Câteva dintre cele 20 de ceasuri"><br><b>20 de feluri de ceas</b> — tuburi Nixie, plăcuțe rabatabile, ceas deșteptător, ceas de studio radio, afișaj fluorescent, contor de casetofon, calculator de buzunar, matrice de puncte…</td>
<td width="50%"><img src="docs/img/ro/waves.jpg" alt="Câteva dintre cele 20 de feluri de undă"><br><b>20 de feluri de undă</b> — plină, bare, bare rotunjite, cu miez (RMS), colorată după nivel, cu reflexie, contur, blocuri LED…</td>
</tr>
</table>

## Ce face

### Editor (un fișier)
- Tai, copiezi, lipești, ștergi, pui liniște, Mix Paste, fade-uri cu curbe, Amplifică și Normalizează.
- Mai multe fișiere deschise deodată.
- Markere și zone cu nume.
- Vedere spectrală.
- Statistici, cu loudness în LUFS (EBU R128).
- **„Caută probleme”** găsește zonele tăiate (clipping), clicurile, găurile, zgomotul de fond și bâzâitul de rețea, și îți spune cum le repari.
- **Procesare în serie:** aceleași efecte pe mai multe fișiere deodată.

### Multitrack (mai multe piste)
- Clipuri pe piste, cu fade-uri, crossfade, buclă, grupuri, punch-in și Bounce.
- Automatizarea volumului și a panoramării.
- Egalizator și efecte în timp real pe fiecare pistă, plus bus-uri și trimiteri.
- Tempo, bare și bătăi, metronom.
- **Ducking automat:** muzica coboară singură cât vorbește cineva.
- **Mixdown:** mixul ajunge în Editor sau într-un fișier.
- Pistă video, cu exportul filmului împreună cu mixul.
- Pistă MIDI, controler USB/MIDI cu modul „Învață” și sincronizare MTC/MMC.

### Curățarea vorbirii (fila „Curățare”)
- **Recunoașterea vorbirii pe calculatorul tău** (whisper.cpp). Programul te întreabă înainte să descarce modelul de limbă, o singură dată.
- **Găsește locurile de tăiat:** pauze lungi și scurte, ezitări („ăăă”), repetări și bâlbe, tuse și bufnituri. Le verifici una câte una pe undă, cu „ascultă” și „cum sună după tăiere”.
- **Învață cum editezi tu:** îi dai înregistrarea brută și varianta ta finală. Învață și din alegerile tale.
- **Capetele înregistrării**:
  - primele și ultimele fraze, cu textul lor: clic pe o frază = o tai sau o lași;
  - liniștea de la margini se taie singură;
  - un sfârșit în care vocea stă pe o notă (de exemplu o binecuvântare spusă pe ton) e propus pentru tăiere, cu semnul ⚠.
- **Asamblează:** pune cap la cap cortina, vorbirea, o cântare aleasă de tine în locul unei părți cântate găsite în brut, restul vorbirii și cântarea de final. Totul ajunge pe piste, în Multitrack.

![Capetele înregistrării](docs/img/ro/ends.jpg)

### Efecte
- Peste 70 de efecte, în spiritul lui Cool Edit, fiecare cu presetări și buton „Ascultă”:
  - egalizatoare cu 3, 10, 20 și 30 de benzi, egalizator parametric și filtru FFT desenat;
  - compresor, limitator și poartă de zgomot;
  - reducere de zgomot, eliminarea clicurilor și a bâzâitului de rețea;
  - pitch, tempo și Pitch Bender;
  - ecou, reverb, chorus, flanger și altele.
- **Favorite:** salvezi setările unui efect cu un nume.
- **Pluginuri LV2** instalate în sistem, într-o filă a lor.

### Înregistrare
- De la microfon, direct pe disc (WAV pe 24 de biți).
- În Multitrack, pe pista pregătită, în timp ce celelalte piste se aud.
- Înregistrare programată.

### Un ghid care îți arată
- Ghid pe capitole, cu poze din program.
- **„Ce face butonul?”** (Shift+F1), pentru orice buton sau fereastră.
- Tururi „Arată-mi pe program”.
- **Puncte animate**: pentru fiecare punct din ghid, poza se apropie de locul lui și un cursor „apasă” acolo. Tastele apar pe rând, cu ce fac.

### Aspect și fișiere
- Teme Modern și Clasic, închise sau deschise, teme de club de jazz făcute de noi, culori la alegere și poza ta de fundal.
- **Stiluri:** 56 de teme care amintesc de aspectul altor sisteme și programe: Windows de la 98 la 11, macOS, iOS, Android și Linux; programe audio (Audition, Audacity, Pro Tools, Logic, Reaper, Cubase, FL Studio, Ableton…); editoare video (Filmora, Premiere, DaVinci Resolve, Final Cut, Kdenlive, OBS…); aplicații ca Winamp, VLC, Spotify sau VS Code; plus stiluri retro, lemn, casetofon, pastel și contrast mare. Fiecare are un nume al nostru, iar dedesubt scrie stilul de care amintește. Culorile și formele sunt desenate de noi; nimic nu e luat din acele programe, iar numele lor aparțin proprietarilor.
- **Pe negru:** 66 de teme pe fundal negru simplu, fără strălucire, în culorile unor teme cunoscute din editoarele de cod (Dracula, Nord, Gruvbox, Catppuccin…), ale unor aplicații (Blender, Slack, YouTube, Telegram…) și câteva stiluri ale noastre (chihlimbar, osciloscop, cabină de DJ…). Tot cu nume ale noastre și stilul scris dedesubt.
- **Temele în grupe** care se deschid pe rând (Setări → Aspect) și **Atelierul de teme**, pe file: 16 culori simple care fac fiecare o temă întreagă, apoi fiecare parte în parte — 28 de culori (butoanele, butonul apăsat și cel de sub mouse, câmpurile, selecția, grila, markerele, ceasul, nivelul, bara de sus…), colțuri, grosimea marginilor, litere, mărime și strălucire; iei părți din alte teme, o salvezi în „Temele mele”, o exporți ca fișier `.smtheme` sau imporți una.
- **20 de feluri de ceas** (LCD, ceas deșteptător, calculator de buzunar, tuburi Nixie, plăcuțe rabatabile, contor de casetofon, matrice de puncte, ceas de studio radio, cadran…), fiecare în culoarea lui sau a temei, și **20 de feluri de a desena unda** (plină, bare, bare rotunjite, contur, puncte, cu miez RMS, colorată după nivel, cu reflexie, netedă, blocuri LED…).
- **Prima pornire:** îți alegi tema, apoi ceasul și unda, apoi cum începi.
- **Linia de redare luminoasă**, cu halou, în culoarea temei, ușor de urmărit la redare și la înregistrare (fără halou la temele pe negru).
- Deschide WAV, MP3, FLAC, OGG, Opus, M4A/AAC și AIFF.
- Salvează WAV și MP3.
- Proiectele (`.smproj`) își găsesc fișierele și dacă muți folderul.
- Salvare automată și copie de siguranță după o blocare.

## Descărcare și instalare

Toate fișierele sunt în pagina [ultimei versiuni](https://github.com/ProblemSolver007/Studio-master/releases/latest), fiecare cu amprenta lui SHA-256 (fișierul `.sha256` de lângă el). Alege secțiunea pentru sistemul tău.

### Linux

Studio Master e făcut pentru Linux (încercat pe Bazzite, cu KDE). Alege **una** dintre variante:

| Ce | Cum instalezi |
|---|---|
| **AppImage** (recomandat): `Studio-Master-<versiune>-x86_64.AppImage` | Îl deschizi cu **Gear Lever**, apeși **Unlock**, apoi **Move to the app menu**. |
| **Flatpak**, cu o singură comandă | `flatpak install --user -y https://problemsolver007.github.io/Studio-master/studio-master.flatpakref` |
| **Flatpak** ca fișier: `Studio-Master-<versiune>-x86_64.flatpak` | În terminal: `flatpak install --user Studio-Master-<versiune>-x86_64.flatpak` |

Flatpak-ul e izolat ca aplicațiile de pe Flathub (Studio Master nu e pe Flathub) și se actualizează singur din depozitul semnat al programului.

### Windows

Pentru **Windows 10 și 11, pe 64 de biți**. Varianta de Windows e mai puțin încercată decât cea de Linux.

| Fișierul | Cum se instalează |
|---|---|
| `Studio-Master-<versiune>-Windows-x64.zip` | Îl dezarhivezi într-un folder al tău (de exemplu Documente) și pornești `Studio Master.exe`. Dacă apare „Windows a protejat computerul”, apeși **Mai multe informații**, apoi **Rulează oricum** (programul nu are semnătură digitală). Nu se instalează nimic în sistem. |

### Actualizări
**Butonul de actualizare** din bara de sus (lângă Setări) caută o versiune nouă pe această pagină. Dacă este, îți arată ce e nou, descarcă fișierul, îi verifică amprenta SHA-256 și îl instalează: AppImage-ul și varianta de Windows se înlocuiesc singure și repornesc; Flatpak-ul îi cere lui Flatpak să aducă versiunea nouă din depozitul semnat și repornește în ea (prima dată sistemul întreabă o singură dată dacă programul are voie să se actualizeze singur). La fiecare pornire programul verifică singur și te anunță când e o versiune nouă; poți opri asta din **Setări → Actualizări**. Pe Bazzite, programele Flatpak sunt actualizate și de sistem, în fundal.

**Înapoi:** dacă o versiune nouă are o problemă, **Setări → Actualizări → Întoarce-te la <versiunea de dinainte>** pune la loc versiunea publicată înaintea ta (setările și fișierele rămân). La Flatpak îți dă o comandă de lipit în Konsole, pentru că Flatpak nu lasă un program să coboare singur.

Ai instalat Flatpak-ul dintr-un fișier, înainte de versiunea 1.47? Actualizarea la 1.47 cu butonul îl mută deja pe depozit; ca să fie verificată și semnătura fiecărei actualizări, rulează o singură dată (setările și fișierele rămân): `flatpak remote-add --user --if-not-exists --from studiomaster https://problemsolver007.github.io/Studio-master/studio-master.flatpakrepo && flatpak install --user -y --reinstall studiomaster ro.oni.StudioMaster`

## Construire din sursă

Ai nevoie de Node.js și npm.

```bash
npm ci
npm start                 # construiește și pornește programul din sursă
npm run dist              # AppImage în dist/
npm run dist:flatpak      # Flatpak local (cere flatpak-builder)
```

Teste (toate sunetele se fac pe loc):

```bash
npm test                                   # testele unitare
bash tests/run-ui.sh                       # testele interfeței, în Chromium (Playwright)
bash tests/run-electron.sh <executabil>    # programul împachetat
node scripts/test-flatpak.mjs              # verificările pachetului Flatpak
```

## Confidențialitate

Totul rulează pe calculatorul tău. Recunoașterea vorbirii se face local, iar înregistrările nu pleacă nicăieri. Programul folosește internetul doar pentru două lucruri:
- **modelul de limbă**, doar când spui da: Whisper large-v3-turbo, de aproximativ 574 MB, de pe huggingface.co, cu amprenta SHA-256 verificată;
- **actualizări:** întreabă această pagină de GitHub care e ultima versiune (la fiecare pornire sau când apeși butonul; verificarea de la pornire se poate opri); Flatpak-ul ia versiunea nouă din depozitul programului de pe GitHub Pages. Nu trimite nimic despre tine sau despre fișierele tale.

## Făcut cu ajutorul AI

Studio Master a fost scris cu ajutorul AI (Claude, de la Anthropic), condus, verificat și încercat de autorul lui.

## Licență

**LGPL 3.0 sau ulterioară** (vezi [LICENSE](LICENSE)). Componentele incluse și licențele lor sunt în [LICENSES.txt](LICENSES.txt), printre ele:
- Electron (MIT) și whisper.cpp (MIT);
- lamejs (LGPL) și Mediabunny (MPL 2.0);
- lilv, serd și sord (ISC), fontul Inter și fonturile ceasurilor (Orbitron, VT323, Bebas Neue, Share Tech Mono, Monoton, Black Ops One, Caveat, Courier Prime, Audiowide, Patrick Hand, Michroma, Cinzel, Bungee Shade, Bangers, Rye, UnifrakturMaguntia, Press Start 2P, Great Vibes, Oswald, Tilt Neon, Rubik Glitch, Fredoka, Rubik Spray Paint, Libre Barcode 39 Text), toate sub SIL OFL 1.1; licențele lor sunt în `renderer/fonts/`.

Cele două exemple audio sunt din *„it's a jazz thing”* de smiling cynic (CC BY 3.0).
