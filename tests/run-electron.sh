#!/usr/bin/env bash
# Testul Electron pe programul împachetat. Argument: executabilul (de ex. squashfs-root/studio-master, după
# „Studio-Master-X.AppImage --appimage-extract”); fără argument: dist/linux-unpacked/studio-master.
# Fără ecran (DISPLAY) pornește un ecran virtual (xvfb-run). Ca root, programul pornește cu --no-sandbox (în test).
cd "$(dirname "$0")/.."
[ -d /opt/npm-tools/node_modules ] && export NODE_PATH="${NODE_PATH:-/opt/npm-tools/node_modules}"
if [ -z "$DISPLAY" ]; then exec xvfb-run -a -s "-screen 0 1400x900x24" node tests/electron.test.cjs "$@"; fi
exec node tests/electron.test.cjs "$@"
