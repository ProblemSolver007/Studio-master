#!/usr/bin/env bash
# Construiește pachetul Flatpak local: dist/Studio-Master-<versiune>-x86_64.flatpak (1.41).
# Cere: flatpak, flatpak-builder și Flathub adăugat (runtime-ul, SDK-ul și Electron2.BaseApp, ramura 26.08, se descarcă
# singure la prima rulare, vreo 3 GB). Variabile: STUDIO_MASTER_SKIP_DIR=1 (nu reface dist/linux-unpacked),
# FLATPAK_BUILDER_ARGS="..." (argumente în plus, de ex. --disable-rofiles-fuse într-un container).
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
V="$(node -p "require('./package.json').version")"
ID=ro.oni.StudioMaster

if [ -z "${STUDIO_MASTER_SKIP_DIR:-}" ]; then
  npm run dist:dir
fi
[ -x dist/linux-unpacked/studio-master ] || { echo "Lipsește dist/linux-unpacked/studio-master (rulează npm run dist:dir)." >&2; exit 1; }

GEN=.flatpak-gen
rm -rf "$GEN"
mkdir -p "$GEN/extra/icons"
cp flatpak/studio-master-run flatpak/ro.oni.StudioMaster.desktop "$GEN/extra/"
cp build/icons/*.png "$GEN/extra/icons/"
sed "s/@VERSION@/$V/; s/@DATE@/$(date +%F)/" flatpak/ro.oni.StudioMaster.metainfo.xml.in > "$GEN/extra/ro.oni.StudioMaster.metainfo.xml"
sed "s#__PAYLOAD__#$ROOT/dist/linux-unpacked#; s#__EXTRA__#$ROOT/$GEN/extra#" flatpak/ro.oni.StudioMaster.yml > "$GEN/$ID.yml"

rm -rf .flatpak-build .flatpak-repo
# shellcheck disable=SC2086
flatpak-builder --user --force-clean --install-deps-from=flathub --default-branch=stable \
  --state-dir=.flatpak-state --repo=.flatpak-repo ${FLATPAK_BUILDER_ARGS:-} .flatpak-build "$GEN/$ID.yml"

OUT="dist/Studio-Master-$V-x86_64.flatpak"
mkdir -p dist
flatpak build-bundle --runtime-repo=https://dl.flathub.org/repo/flathub.flatpakrepo .flatpak-repo "$OUT" "$ID" stable
echo "Gata: $OUT ($(du -h "$OUT" | cut -f1))"
