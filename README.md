<p align="center"><img src="docs/img/banner-en.jpg" alt="Studio Master — audio editor" width="100%"></p>

<p align="center">
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/ProblemSolver007/Studio-master?label=release&color=2f81f7"></a>
  <img alt="Linux · Windows" src="https://img.shields.io/badge/platform-Linux%20%C2%B7%20Windows-3fb950">
  <a href="LICENSE"><img alt="LGPL-3.0" src="https://img.shields.io/badge/license-LGPL--3.0-8957e5"></a>
  <img alt="Works offline" src="https://img.shields.io/badge/works-offline-555">
</p>

<p align="center">
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Download for Linux (AppImage)" src="https://img.shields.io/badge/%E2%AC%87%20Linux-AppImage-238636?style=for-the-badge"></a>
  <a href="#linux"><img alt="Flatpak" src="https://img.shields.io/badge/Linux-Flatpak-30363d?style=for-the-badge"></a>
  <a href="https://github.com/ProblemSolver007/Studio-master/releases/latest"><img alt="Download for Windows" src="https://img.shields.io/badge/%E2%AC%87%20Windows-zip-30363d?style=for-the-badge"></a>
</p>

<p align="center"><b><a href="README.ro.md">Citește în română</a></b></p>

An audio editor for Linux (and Windows), made for radio shows and spoken-word recordings. Edit a single file, or mix many files on tracks, in the spirit of Cool Edit Pro. It also has modern tools that clean up speech for you. Everything runs on your computer and works offline (it goes online only if you want, for updates and the speech model). The interface is in English and Romanian.

> [!NOTE]
> **New in 1.52:** a new recording fills the whole waveform area, like an open file (and stays in the same view after Stop) · 24 new clocks with free fonts (45 in all) · a “Digit font” list in Settings to put any of the fonts on the lettered clocks.<br>
> **New in 1.51:** two **Classic studio** themes (light and dark grey) in the style of Cool Edit Pro — a sample scale next to the waveform, the time ruler below it, buttons in two rows, a big clock that fills the panel with the total next to it, a View row, and panels you can resize with the mouse (you can still pick any clock) · the mouse wheel on the waveform makes it taller or shorter, on the green strip it zooms · recording scrolls smoothly · changes made in the Editor to a clip opened from Multitrack go back to Multitrack · the Flatpak saves to the Desktop again, and never loses a file saved through the file portal · 1.51.1: dragging a selection is smooth again · 1.51.2: themes can be imported from a .zip.<br>
> **New in 1.50:** faster — saving about twice as fast, undo and redo right away, WAV files open quicker · effects run in the background, so you can keep scrolling and listening (and cancel) · a **Pause** button (or P) for playback and recording · green Play, red Stop and Pause, a microphone that lights up green-yellow-red with your voice, a soft glow on the top-right buttons.

<table>
<tr>
<td width="50%"><img src="docs/img/en/editor.jpg" alt="The Editor"><br><b>Editor</b> — one file: cut, effects, markers, spectral view, “Find problems”</td>
<td width="50%"><img src="docs/img/en/multitrack.jpg" alt="The Multitrack"><br><b>Multitrack</b> — many tracks, automation, automatic ducking, mixdown</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/en/cleanup.jpg" alt="Speech cleanup"><br><b>Speech cleanup</b> — finds pauses, “umm”s and repeats, and learns how you edit</td>
<td width="50%"><img src="docs/img/en/guide.jpg" alt="The guide"><br><b>A guide that shows you</b> — chapters, “What does a button do?”, guided tours</td>
</tr>
</table>

## Make it yours

<p align="center"><img src="docs/img/en/looks.jpg" alt="Four looks of Studio Master: a black theme with Nixie tubes and rounded bars, the classic grey look, an amber theme with a dot-matrix clock, and a theme made in the Theme workshop"></p>
<p align="center"><sub>Night Bat (in the style of Dracula) with Nixie tubes · Classic grey · Amber Monitor with a dot matrix · “My studio”, made in the Theme workshop</sub></p>

<table>
<tr>
<td width="50%"><img src="docs/img/en/workshop.jpg" alt="The Theme workshop"><br><b>Theme workshop</b> — simple colours, then every part on its own: buttons, fields, selection, clock, meters, corners, size and glow</td>
<td width="50%"><img src="docs/img/en/welcome.jpg" alt="First start"><br><b>First start</b> — pick your theme, then your clock and your waveform</td>
</tr>
<tr>
<td width="50%"><img src="docs/img/en/clocks.jpg" alt="Some of the 20 clock styles"><br><b>20 clock styles</b> — Nixie tubes, flip cards, alarm clock, radio studio clock, fluorescent display, tape counter, pocket calculator, dot matrix…</td>
<td width="50%"><img src="docs/img/en/waves.jpg" alt="Some of the 20 waveform styles"><br><b>20 waveform styles</b> — filled, bars, rounded bars, with an RMS core, coloured by level, mirrored, outline, LED blocks…</td>
</tr>
</table>

## What it does

### Editor (one file)
- Cut, copy, paste, delete, silence, Mix Paste, fades with curves, Amplify and Normalize.
- Several files open at once.
- Markers and named regions.
- A spectral view.
- Statistics, with loudness in LUFS (EBU R128).
- **“Find problems”** finds clipping, clicks, gaps, background noise and mains hum, and tells you how to fix them.
- **Batch processing:** the same effects on many files at once.

### Multitrack (many tracks)
- Clips on tracks, with fades, crossfades, loops, groups, punch-in and Bounce.
- Volume and pan automation.
- An EQ and real-time effects on every track, plus buses and sends.
- Tempo, bars and beats, a metronome.
- **Automatic ducking:** the music goes down by itself while someone talks.
- **Mixdown:** the mix goes into the Editor or out as a file.
- A video track, with export of the film together with the mix.
- A MIDI track, a USB/MIDI controller with “learn” mode, and MTC/MMC sync.

### Speech cleanup (the “Cleanup” tab)
- **Speech recognition on your computer** (whisper.cpp). The program asks before it downloads the language model, once.
- **Finds the spots to cut:** long and short pauses, hesitations (“umm”), repeats and stutters, coughs and thumps. You check them one by one on the waveform, with “listen” and “how it sounds after the cut”.
- **Learns how you edit:** give it a raw recording and your finished version. It also learns from your choices.
- **Start and end of the recording**:
  - the first and last phrases, with their text: click a phrase to cut it or keep it;
  - the silence at the edges is cut automatically;
  - an ending where the voice stays on one note (a chanted blessing, for example) is suggested for cutting, marked with ⚠.
- **Assemble:** puts together the intro, the speech, a song of your choice in place of a sung part found in the raw recording, the rest of the speech and the closing song. Everything lands on tracks in the Multitrack.

![Start and end of the recording](docs/img/en/ends.jpg)

### Effects
- More than 70 effects, in the spirit of Cool Edit, each with presets and a “Listen” button:
  - EQs with 3, 10, 20 and 30 bands, a parametric EQ and a drawn FFT filter;
  - compressor, limiter and noise gate;
  - noise reduction, click removal and mains-hum removal;
  - pitch, tempo and the Pitch Bender;
  - echo, reverb, chorus, flanger and more.
- **Favourites:** save an effect's settings under a name.
- **LV2 plugins** installed on your system, in their own tab.

### Recording
- From the microphone, straight to disk (24-bit WAV).
- In the Multitrack, on an armed track, while the other tracks play.
- Scheduled recording.

### A guide that shows you
- A guide by chapters, with screenshots of the program.
- **“What does a button do?”** (Shift+F1), for any button or window.
- Guided tours on the real program.
- **Animated points**: for each point of the guide, the picture zooms to the right place and a cursor “clicks” it. The keys appear one by one, with what they do.

### Look and files
- Modern and Classic themes, dark or light, our own jazz-club themes, colour choices and your own background picture.
- **Styles:** 56 themes that recall the look of other systems and programs: Windows 98 to 11, macOS, iOS, Android and Linux desktops; audio programs (Audition, Audacity, Pro Tools, Logic, Reaper, Cubase, FL Studio, Ableton…); video editors (Filmora, Premiere, DaVinci Resolve, Final Cut, Kdenlive, OBS…); apps like Winamp, VLC, Spotify or VS Code; plus retro, wood, tape deck, pastel and high-contrast looks. Each has our own name, with the style it recalls written underneath. Colours and shapes are drawn by us; nothing is taken from those programs, and their names belong to their owners.
- **On black:** 66 themes on a plain black background with no glow, in the colours of well-known code editor themes (Dracula, Nord, Gruvbox, Catppuccin…), of apps (Blender, Slack, YouTube, Telegram…) and a few styles of our own (amber, oscilloscope, DJ booth…). Again our own names, with the style written underneath.
- **Themes in groups** that fold open one at a time (Settings → Look), and the **Theme workshop**, in tabs: 16 simple colours that each make a whole theme, then every part on its own — 28 colours (buttons, pressed and hovered buttons, fields, selection, grid, markers, clock, level meter, top bar…), corners, border thickness, lettering, size and glow; take parts from other themes, save it under “My themes”, export it as a `.smtheme` file or import one.
- **20 clock styles** (LCD, alarm clock, pocket calculator, Nixie tubes, flip cards, tape counter, dot matrix, radio studio clock, dial…), each in its own colour or in the theme’s, and **20 ways to draw the waveform** (filled, bars, rounded bars, outline, dots, with an RMS core, coloured by level, mirrored, smooth, LED blocks…).
- **First start:** you pick your theme, then your clock and waveform, then how to begin.
- **A bright playback line** with a glow, in the theme’s colour, easy to follow while playing or recording (no glow on the black themes).
- Opens WAV, MP3, FLAC, OGG, Opus, M4A/AAC and AIFF.
- Exports WAV and MP3.
- Projects (`.smproj`) find their files again even if you move the folder.
- Autosave and a safety copy after a crash.

## Download and install

All files are on the [latest release](https://github.com/ProblemSolver007/Studio-master/releases/latest) page, each with its SHA-256 checksum (the `.sha256` file next to it). Pick the section for your system.

### Linux

Studio Master is made for Linux (tested on Bazzite, with KDE). Choose **one** of these:

| What | How to install |
|---|---|
| **AppImage** (recommended): `Studio-Master-<version>-x86_64.AppImage` | Open it with **Gear Lever**, press **Unlock**, then **Move to the app menu**. |
| **Flatpak**, in one command | `flatpak install --user -y https://problemsolver007.github.io/Studio-master/studio-master.flatpakref` |
| **Flatpak** as a file: `Studio-Master-<version>-x86_64.flatpak` | In a terminal: `flatpak install --user Studio-Master-<version>-x86_64.flatpak` |

The Flatpak is isolated like the apps from Flathub (Studio Master itself is not on Flathub) and updates itself from the signed Studio Master repository.

### Windows

For **Windows 10 and 11, 64-bit**. The Windows version is less tested than the Linux one.

| File | How to install |
|---|---|
| `Studio-Master-<version>-Windows-x64.zip` | Unzip it into a folder of yours (for example Documents) and start `Studio Master.exe`. If “Windows protected your PC” appears, click **More info**, then **Run anyway** (the program has no digital signature). Nothing is installed in the system. |

### Updates
The **update button** in the top bar (next to Settings) looks for a new version on this page. If there is one, it shows what is new, downloads the file, checks its SHA-256 checksum and installs it: the AppImage and the Windows version replace themselves and restart; the Flatpak asks Flatpak to bring the new version from the signed repository and restarts in it (the first time, the system asks once whether the program may update itself). Every time it starts, the program checks by itself and tells you when there is a new version; you can turn this off in **Settings → Updates**. On Bazzite, Flatpak programs are also updated in the background by the system.

**Going back:** if a new version has a problem, **Settings → Updates → Go back to <previous version>** puts back the version published before yours (your settings and files stay). For the Flatpak it gives you a command to paste into a terminal, because Flatpak does not let a program go back by itself.

Installed the Flatpak from a file before version 1.47? Updating to 1.47 with the update button already moves it to the repository; to also have the signature of every update checked, run this once (your settings and files stay): `flatpak remote-add --user --if-not-exists --from studiomaster https://problemsolver007.github.io/Studio-master/studio-master.flatpakrepo && flatpak install --user -y --reinstall studiomaster ro.oni.StudioMaster`

## Build from source

You need Node.js and npm.

```bash
npm ci
npm start                 # build and run from source
npm run dist              # AppImage in dist/
npm run dist:flatpak      # local Flatpak (needs flatpak-builder)
```

Tests (all sounds are generated on the fly):

```bash
npm test                                   # unit tests
bash tests/run-ui.sh                       # interface tests in Chromium (Playwright)
bash tests/run-electron.sh <executable>    # the packaged program
node scripts/test-flatpak.mjs              # checks for the Flatpak package
```

## Privacy

Everything runs on your computer. Speech recognition runs locally, and recordings are never sent anywhere. The program uses the internet only for two things:
- **the language model**, only when you say yes: Whisper large-v3-turbo, about 574 MB, from huggingface.co, with its SHA-256 fingerprint checked;
- **updates:** it asks this GitHub page which version is the latest (at every start, or when you press the button; you can turn the check at start off); the Flatpak takes the new version from the Studio Master repository on GitHub Pages. Nothing about you or your files is sent.

## Made with AI

Studio Master was written with the help of AI (Claude, by Anthropic), guided, checked and tested by its author.

## License

**LGPL 3.0 or later** (see [LICENSE](LICENSE)). The included components and their licenses are listed in [LICENSES.txt](LICENSES.txt), among them:
- Electron (MIT) and whisper.cpp (MIT);
- lamejs (LGPL) and Mediabunny (MPL 2.0);
- lilv, serd and sord (ISC), the Inter font and the clock fonts (Orbitron, VT323, Bebas Neue, Share Tech Mono, Monoton, Black Ops One, Caveat, Courier Prime, Audiowide, Patrick Hand, Michroma, Cinzel, Bungee Shade, Bangers, Rye, UnifrakturMaguntia, Press Start 2P, Great Vibes, Oswald, Tilt Neon, Rubik Glitch, Fredoka, Rubik Spray Paint, Libre Barcode 39 Text), all under the SIL OFL 1.1; their licences are in `renderer/fonts/`.

The two example clips come from *“it's a jazz thing”* by smiling cynic (CC BY 3.0).
