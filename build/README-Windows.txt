STUDIO MASTER FOR WINDOWS
=========================

Audio editor: one file (Editor) or several tracks (Multitrack), saving to WAV, FLAC,
AIFF, MP3 and Opus. The program starts in English; Romanian can be chosen in
Settings (the gear at the top right) → "Language / Limba".
Runs on 64-bit Windows 10 and 11. Nothing is installed.

First start
-----------
1. Put the "Studio Master" folder somewhere it can stay, for example in Documents
   (do not start the program directly from the .zip archive).
2. Double-click "Studio Master.exe".
3. If "Windows protected your PC" appears: click "More info", then "Run anyway".
   The message appears because the program has no digital signature; it shows
   only the first time.

Desktop shortcut
----------------
Right-click "Studio Master.exe" → "Show more options" → "Send to"
→ "Desktop (create shortcut)".

The microphone (for recordings)
-------------------------------
Windows Settings → Privacy & security → Microphone → turn on
"Let desktop apps access your microphone".

Speech cleanup (the "Cleanup" tab in the Editor)
------------------------------------------------
The program finds long pauses, "umm"s, repeats, coughs and thumps, with the help
of speech recognition (whisper.cpp). The first time, it asks before downloading
the language model (574 MB, from huggingface.co); after that it works without the
internet. Recognition runs on the graphics card if its driver has Vulkan (the usual
NVIDIA, AMD and Intel drivers do): a few minutes for an hour of speech. Otherwise it
runs on the processor: an hour can take 15–40 minutes, only once.
If Windows Defender asks about "whisper-cli.exe" or "whisper-cli-vulkan.exe" (in the
resources\whisper folder), it is the recognition program: let it run.

Where things are
----------------
• Recordings: in the project folder (the "Recordings" subfolder) or, if the
  project is not saved, in Music\Studio Master\Recordings.
• Settings and backup copies: %APPDATA%\Studio Master
  (type it like that in the Explorer address bar).

New version
-----------
The update button in the top bar (the down arrow in a circle, next to the gear)
looks for a new version on the program's GitHub page. If there is one, it shows
what is new, downloads it, checks its checksum and puts it over the old one; the
program closes and starts again by itself. Every time it starts, it checks by
itself and tells you when there is a new version (you can turn this off in
Settings → "Updates").
If a new version has a problem: Settings → "Updates" → "Go back to <version>"
puts back the version published before yours (your settings stay).
If the folder is somewhere it cannot be written to (for example Program Files),
move it to Documents. Otherwise: delete the old "Studio Master" folder and put
the new one in its place. Your settings stay.

Projects (.smproj) can be moved between Linux and Windows together with their
audio files: paths are written relative to the project folder.

Press F1 (or the ? button at the top right) for the picture guide.
