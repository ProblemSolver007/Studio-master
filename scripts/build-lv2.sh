#!/bin/bash
# Gazda pluginurilor LV2 (studio-lv2) pentru Linux: lilv și ce-i trebuie (serd, sord, sratom, zix, antetele LV2),
# toate de pe GitHub, compilate ca biblioteci statice; programul cere doar libc și libm ale sistemului.
# Plus pluginurile de probă din teste (tests/lv2/sm-test.lv2).
# Folosire: scripts/build-lv2.sh [folder de lucru]   (cere: git, gcc, meson, ninja, pkg-config)
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
W=${1:-/tmp/studio-lv2-build}
P=$W/pfx
mkdir -p "$W/src" "$ROOT/build/lv2/linux"
cd "$W/src"
for r in drobilla/zix drobilla/serd lv2/lv2 drobilla/sord lv2/sratom lv2/lilv; do
  n=$(basename "$r")
  [ -d "$n" ] || git clone -q --depth 1 "https://github.com/$r.git" "$n"
done
export PKG_CONFIG_PATH=$P/lib/pkgconfig:$P/share/pkgconfig
common=(--prefix="$P" --libdir=lib --buildtype=release -Dtests=disabled -Ddocs=disabled)
for n in zix serd lv2 sord sratom lilv; do
  opts=("${common[@]}" --default-library=static)
  case $n in
    zix) opts+=(-Dbenchmarks=disabled) ;;
    serd | sord) opts+=(-Dtools=disabled) ;;
    lv2) opts=("${common[@]}" -Dtools=disabled -Dlv2dir="$P/lv2") ;;
    lilv) opts+=(-Dtools=disabled -Dbindings_py=disabled -Ddynmanifest=disabled) ;;
  esac
  rm -rf "build-$n"
  meson setup "build-$n" "$n" "${opts[@]}" > "$W/$n.log"
  ninja -C "build-$n" install >> "$W/$n.log"
done
I=(-I"$P/include" -I"$P/include/lilv-0" -I"$P/include/serd-0" -I"$P/include/sord-0" -I"$P/include/sratom-0" -I"$P/include/zix-0")
gcc -O2 -Wall -std=c11 "${I[@]}" "$ROOT/native/lv2host/studio-lv2.c" -o "$ROOT/build/lv2/linux/studio-lv2" \
  "$P/lib/liblilv-0.a" "$P/lib/libsratom-0.a" "$P/lib/libsord-0.a" "$P/lib/libserd-0.a" "$P/lib/libzix-0.a" -ldl -lm
strip "$ROOT/build/lv2/linux/studio-lv2"
# dicționarul LV2 (licența ISC), lângă program
rm -rf "$ROOT/build/lv2/linux/spec" && mkdir -p "$ROOT/build/lv2/linux/spec"
for b in "$P"/lv2/*.lv2; do [ "$(basename "$b")" = schemas.lv2 ] || cp -r "$b" "$ROOT/build/lv2/linux/spec/"; done
gcc -O2 -Wall -shared -fPIC -I"$P/include" "$ROOT/native/lv2host/test-plugin/sm-test.c" -o "$ROOT/tests/lv2/sm-test.lv2/sm-test.so" -lm
echo "gata: $ROOT/build/lv2/linux/studio-lv2"
