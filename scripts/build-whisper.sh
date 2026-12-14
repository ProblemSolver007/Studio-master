#!/bin/bash
# Compilează whisper-cli (whisper.cpp) pentru Studio Master (1.34): o variantă pe procesor (portabilă: AVX2, fără
# OpenMP, libstdc++ legat static) și una pe placa video (Vulkan). Rezultatul: build/whisper/whisper-cli și
# build/whisper/whisper-cli-vulkan. Pentru Vulkan trebuie Vulkan-Headers, Vulkan-Loader, SPIRV-Headers și glslc
# (din shaderc); aici se iau din GitHub și se compilează în ./vk/prefix.
#   bash scripts/build-whisper.sh [folder-de-lucru]
set -e
W="$(realpath "${1:-/tmp/whisper-build}")"
OUT="$(cd "$(dirname "$0")/.." && pwd)/build/whisper/linux"
mkdir -p "$W" "$OUT"
cd "$W"
[ -d src ] || git clone --depth 1 https://github.com/ggml-org/whisper.cpp src
COMMON=(-DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_FMA=ON -DGGML_F16C=ON -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF -DCMAKE_SKIP_RPATH=ON "-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc")
cmake -S src -B src/build-cpu "${COMMON[@]}" -G Ninja
cmake --build src/build-cpu -j"$(nproc)" --target whisper-cli
mkdir -p vk && cd vk
[ -d Vulkan-Headers ] || git clone --depth 1 https://github.com/KhronosGroup/Vulkan-Headers
[ -d Vulkan-Loader ] || git clone --depth 1 https://github.com/KhronosGroup/Vulkan-Loader
[ -d shaderc ] || git clone --depth 1 https://github.com/google/shaderc
P="$W/vk/prefix"
cmake -S Vulkan-Headers -B Vulkan-Headers/build -DCMAKE_INSTALL_PREFIX="$P" -G Ninja && cmake --install Vulkan-Headers/build
cmake -S Vulkan-Loader -B Vulkan-Loader/build -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$P" -DCMAKE_PREFIX_PATH="$P" -DBUILD_WSI_XCB_SUPPORT=OFF -DBUILD_WSI_XLIB_SUPPORT=OFF -DBUILD_WSI_WAYLAND_SUPPORT=OFF -G Ninja
cmake --build Vulkan-Loader/build -j"$(nproc)" && cmake --install Vulkan-Loader/build
(cd shaderc && ./utils/git-sync-deps)
cmake -S shaderc/third_party/spirv-headers -B spirvh-build -DCMAKE_INSTALL_PREFIX="$P" -G Ninja && cmake --install spirvh-build
cmake -S shaderc -B shaderc/build -DCMAKE_BUILD_TYPE=Release -DSHADERC_SKIP_TESTS=ON -DSHADERC_SKIP_EXAMPLES=ON -DSPIRV_SKIP_TESTS=ON -DSHADERC_SKIP_COPYRIGHT_CHECK=ON -G Ninja
cmake --build shaderc/build -j"$(nproc)" --target glslc_exe
mkdir -p "$P/bin" && cp shaderc/build/glslc/glslc "$P/bin/"
cd "$W"
PATH="$P/bin:$PATH" cmake -S src -B src/build-vk "${COMMON[@]}" -DGGML_VULKAN=ON -DCMAKE_PREFIX_PATH="$P" -DVulkan_INCLUDE_DIR="$P/include" -DVulkan_LIBRARY="$P/lib/libvulkan.so" -DVulkan_GLSLC_EXECUTABLE="$P/bin/glslc" -G Ninja
PATH="$P/bin:$PATH" cmake --build src/build-vk -j"$(nproc)" --target whisper-cli
cp src/build-cpu/bin/whisper-cli "$OUT/whisper-cli" && strip "$OUT/whisper-cli"
cp src/build-vk/bin/whisper-cli "$OUT/whisper-cli-vulkan" && strip "$OUT/whisper-cli-vulkan"
echo "gata: $OUT"
