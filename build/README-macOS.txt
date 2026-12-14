STUDIO MASTER FOR macOS  (English below the line is the same text in Romanian)
=======================

Which file?  Apple menu  > About This Mac:
  "Chip: Apple M1 / M2 / M3 / M4..."  ->  Studio-Master-...-macOS-arm64.zip
  "Processor: Intel..."               ->  Studio-Master-...-macOS-x64.zip

1. Double-click the .zip, then drag "Studio Master" into Applications.
2. The program is not signed by Apple, so macOS blocks it the first time.
   Open Terminal (Applications > Utilities) and paste these two lines:

     xattr -cr "/Applications/Studio Master.app"
     codesign --force --deep --sign - "/Applications/Studio Master.app"

3. Open Studio Master from Applications. If macOS still says it cannot be opened:
   System Settings > Privacy & Security > scroll down > "Open Anyway".
4. Microphone (for recordings): allow it when macOS asks, or later in
   System Settings > Privacy & Security > Microphone.

The program starts in English; Romanian: Settings (gear, top right) > "Language / Limba".
On the Mac, the shortcuts written with Ctrl also work with Cmd (Cmd+Z, Cmd+S...).
This macOS version was built on Linux and could not be tried on a Mac yet.
If something does not work, write down the exact message you see.

---------------------------------------------------------------------------

STUDIO MASTER PENTRU macOS

Ce fișier?  Meniul Apple  > Despre acest Mac:
  „Cip: Apple M1 / M2 / M3 / M4…”   ->  Studio-Master-…-macOS-arm64.zip
  „Procesor: Intel…”                ->  Studio-Master-…-macOS-x64.zip

1. Dublu clic pe .zip, apoi trage „Studio Master” în Aplicații.
2. Programul nu e semnat de Apple, așa că macOS îl blochează prima dată.
   Deschide Terminal (Aplicații > Utilitare) și lipește cele două rânduri:

     xattr -cr "/Applications/Studio Master.app"
     codesign --force --deep --sign - "/Applications/Studio Master.app"

3. Deschide Studio Master din Aplicații. Dacă macOS tot spune că nu se poate deschide:
   Configurări sistem > Confidențialitate și securitate > jos > „Deschide oricum”.
4. Microfonul (pentru înregistrări): permite-l când întreabă macOS, sau mai târziu din
   Configurări sistem > Confidențialitate și securitate > Microfon.

Programul pornește în engleză; româna: Settings (rotița din dreapta sus) > „Language / Limba”.
Pe Mac, scurtăturile scrise cu Ctrl merg și cu Cmd (Cmd+Z, Cmd+S…).
Versiunea pentru macOS a fost făcută pe Linux și n-a putut fi încercată încă pe un Mac.
Dacă ceva nu merge, notează exact mesajul care apare.
