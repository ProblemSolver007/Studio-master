#!/bin/bash
# whisper-cli pentru Windows (1.34.1), compilat de pe Linux cu zig (care aduce compilatorul și bibliotecile mingw-w64):
# build/whisper/win/whisper-cli.exe (procesor: AVX2) și whisper-cli-vulkan.exe (placa video; fără ea merge tot pe
# procesor; cere vulkan-1.dll, care vine cu driverul plăcii video). Pentru Vulkan trebuie întâi
# scripts/build-whisper.sh (care face Vulkan-Headers, glslc și Vulkan-Loader în <folder-de-lucru>/vk).
#   pip download ziglang --no-deps  (apoi se despachetează roata .whl, e o arhivă zip)
#   bash scripts/build-whisper-win.sh <folder-de-lucru> <calea-spre-zig>
set -e
W="$(realpath "${1:-/tmp/whisper-build}")"
ZIG="$(realpath "${2:-zig}")"
OUT="$(cd "$(dirname "$0")/.." && pwd)/build/whisper/win"
mkdir -p "$OUT" "$W/zigbin"
for t in "zcc:cc -target x86_64-windows-gnu" "zcxx:c++ -target x86_64-windows-gnu" "zar:ar" "zranlib:ranlib" "zrc:rc"; do
  printf '#!/bin/sh\nexec "%s" %s "$@"\n' "$ZIG" "${t#*:}" > "$W/zigbin/${t%%:*}"
  chmod +x "$W/zigbin/${t%%:*}"
done
Z="$W/zigbin"
P="$W/vk/prefix"
COMMON=(-DCMAKE_SYSTEM_NAME=Windows -DCMAKE_SYSTEM_PROCESSOR=x86_64 -DCMAKE_C_COMPILER="$Z/zcc" -DCMAKE_CXX_COMPILER="$Z/zcxx" -DCMAKE_AR="$Z/zar" -DCMAKE_RANLIB="$Z/zranlib" -DCMAKE_RC_COMPILER="$Z/zrc" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DGGML_CCACHE=OFF)
cmake -S "$W/src" -B "$W/src/build-win" "${COMMON[@]}" -G Ninja
cmake --build "$W/src/build-win" -j"$(nproc)" --target whisper-cli
cp "$W/src/build-win/bin/whisper-cli.exe" "$OUT/"
# Vulkan: biblioteca de legătură pentru vulkan-1.dll se face din lista ei de funcții (vulkan-1.def din Vulkan-Loader)
"$ZIG" dlltool -d "$W/vk/Vulkan-Loader/loader/vulkan-1.def" -l "$W/vk/libvulkan-1.a" -m i386:x86-64
PATH="$P/bin:$PATH" cmake -S "$W/src" -B "$W/src/build-win-vk" "${COMMON[@]}" -DGGML_VULKAN=ON -DVulkan_INCLUDE_DIR="$P/include" -DVulkan_LIBRARY="$W/vk/libvulkan-1.a" -DVulkan_GLSLC_EXECUTABLE="$P/bin/glslc" -G Ninja
PATH="$P/bin:$PATH" cmake --build "$W/src/build-win-vk" -j"$(nproc)" --target whisper-cli
cp "$W/src/build-win-vk/bin/whisper-cli.exe" "$OUT/whisper-cli-vulkan.exe"
echo "gata: $OUT"
