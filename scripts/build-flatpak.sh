#!/usr/bin/env bash
# Construiește pachetul Flatpak local: dist/Studio-Master-<versiune>-x86_64.flatpak (1.41).
# Cere: flatpak, flatpak-builder și Flathub adăugat (runtime-ul, SDK-ul și Electron2.BaseApp, ramura 26.08, se descarcă
# singure la prima rulare, vreo 3 GB). Variabile: STUDIO_MASTER_SKIP_DIR=1 (nu reface dist/linux-unpacked),
# FLATPAK_BUILDER_ARGS="..." (argumente în plus, de ex. --disable-rofiles-fuse într-un container).
# 1.47, depozitul public (actualizări singure): cu STUDIO_MASTER_GPG=<folderul cheii> și STUDIO_MASTER_PAGES=<clona
# ramurii gh-pages>, versiunea intră semnată în <pages>/repo, iar pachetul .flatpak ține minte adresa depozitului și
# cheia publică, așa că după instalare `flatpak update` (și Bazzite, singur) aduce versiunile noi. Fără ele: pachet simplu.
# STUDIO_MASTER_REPO_URL schimbă adresa (la probe, un server local).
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
RUNTIME_REPO=https://dl.flathub.org/repo/flathub.flatpakrepo
if [ -n "${STUDIO_MASTER_GPG:-}" ] && [ -n "${STUDIO_MASTER_PAGES:-}" ]; then
  URL="${STUDIO_MASTER_REPO_URL:-https://problemsolver007.github.io/Studio-master/repo/}"
  KEY="$(gpg --homedir "$STUDIO_MASTER_GPG" --list-secret-keys --with-colons | awk -F: '/^fpr/ {print $10; exit}')"
  [ -n "$KEY" ] || { echo "Nu găsesc cheia de semnare în $STUDIO_MASTER_GPG." >&2; exit 1; }
  PUB="$STUDIO_MASTER_PAGES"
  mkdir -p "$PUB"
  [ -d "$PUB/repo/objects" ] || ostree init --repo="$PUB/repo" --mode=archive-z2
  SIGN=(--gpg-sign="$KEY" --gpg-homedir="$STUDIO_MASTER_GPG")
  flatpak build-commit-from "${SIGN[@]}" --src-repo=.flatpak-repo --subject="Studio Master $V" "$PUB/repo" "app/$ID/x86_64/stable"
  # păstrează ultimele 4 versiuni (întoarcerea la cea de dinainte, 1.47) și scrie lista lor: versions.json
  flatpak build-update-repo "${SIGN[@]}" --title="Studio Master" --default-branch=stable --prune --prune-depth=3 "$PUB/repo"
  ostree log --repo="$PUB/repo" "app/$ID/x86_64/stable" | node -e '
    const out = {}; let c = null;
    for (const l of require("fs").readFileSync(0, "utf8").split("\n")) {
      let m = /^commit ([0-9a-f]{64})/.exec(l); if (m) c = m[1];
      m = /^\s+Studio Master (\d+\.\d+\.\d+)\s*$/.exec(l); if (m && c && !out[m[1]]) out[m[1]] = c;
    }
    process.stdout.write(JSON.stringify(out, null, 1) + "\n");' > "$PUB/versions.json"
  gpg --homedir "$STUDIO_MASTER_GPG" --export "$KEY" > "$PUB/studio-master.gpg"
  B64="$(base64 -w0 "$PUB/studio-master.gpg")"
  BASE="${URL%repo/}"
  printf '[Flatpak Repo]\nTitle=Studio Master\nUrl=%s\nHomepage=https://github.com/ProblemSolver007/Studio-master\nGPGKey=%s\n' "$URL" "$B64" > "$PUB/studio-master.flatpakrepo"
  printf '[Flatpak Ref]\nName=%s\nBranch=stable\nTitle=Studio Master\nUrl=%s\nRuntimeRepo=%s\nIsRuntime=false\nSuggestRemoteName=studiomaster\nHomepage=https://github.com/ProblemSolver007/Studio-master\nGPGKey=%s\n' "$ID" "$URL" "$RUNTIME_REPO" "$B64" > "$PUB/studio-master.flatpakref"
  touch "$PUB/.nojekyll" # altfel GitHub Pages ascunde fișierele care încep cu „_”
  sed "s#@BASE@#$BASE#g; s#@VERSION@#$V#g" flatpak/pages-index.html > "$PUB/index.html"
  flatpak build-bundle --repo-url="$URL" --gpg-keys="$PUB/studio-master.gpg" --runtime-repo="$RUNTIME_REPO" "$PUB/repo" "$OUT" "$ID" stable
  echo "Depozitul public: $PUB (adresa $URL, cheia $KEY)"
else
  echo "Fără STUDIO_MASTER_GPG și STUDIO_MASTER_PAGES: pachet simplu, fără actualizări singure." >&2
  flatpak build-bundle --runtime-repo="$RUNTIME_REPO" .flatpak-repo "$OUT" "$ID" stable
fi
echo "Gata: $OUT ($(du -h "$OUT" | cut -f1))"
