#!/bin/sh
# Builds js/walk-engine.wasm.js (the engine as text, so that it also loads by double-click). Needs clang with wasm32 and lld.
cd "$(dirname "$0")" && clang --target=wasm32 -O3 -ffast-math -fno-math-errno -msimd128 -mbulk-memory -nostdlib -fno-builtin-memset -fno-builtin-memcpy -Wl,--no-entry -Wl,--export-memory -Wl,-z,stack-size=262144 -Wl,--strip-all -o engine.wasm engine.c &&
printf '// Built from tools/walk/engine.c by tools/walk/build.sh\nexport default "%s";\n' "$(base64 -w0 engine.wasm)" > ../../js/walk-engine.js && ls -la engine.wasm
