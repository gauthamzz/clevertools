#!/bin/sh
# Build every CleverLang core for the browser, and refuse to build if a law is broken.
#   cores/<name>.clvr → app/cores/<name>.mjs
#   Laws with `proof by bv` are proven for all inputs (clever prove); every law is also tested on random inputs (clever test).
# Usage: cores/build.sh            (all cores)
#        cores/build.sh text data  (only these)
set -eu
cd "$(dirname "$0")/.."
CLEVER=${CLEVER:-clever}
command -v "$CLEVER" >/dev/null 2>&1 || CLEVER="$HOME/.local/bin/clever"
mkdir -p app/cores .proofs
# clang with the wasm32 target, for the LLVM wasm route (Homebrew llvm + lld, else whatever is on PATH)
LLVM_PATH="/opt/homebrew/opt/llvm/bin:/opt/homebrew/opt/lld/bin:/usr/local/opt/llvm/bin:/usr/local/opt/lld/bin:$PATH"
WASM_CC=${CLEVER_CC:-$(PATH="$LLVM_PATH" command -v clang || echo clang)}
LLVM_OK=no
if [ "${CLEVER_WASM_ROUTE:-}" != direct ] && PATH="$LLVM_PATH" command -v wasm-ld >/dev/null 2>&1 \
   && "$WASM_CC" --print-targets 2>/dev/null | grep -q wasm32; then LLVM_OK=yes; fi
if [ $# -gt 0 ]; then set -- $(for n in "$@"; do echo "cores/$n.clvr"; done); else set -- cores/*.clvr; fi
for src in "$@"; do
  name=$(basename "$src" .clvr)
  "$CLEVER" check "$src"
  out=$("$CLEVER" prove "$src" -o ".proofs/$name.proofs.json" 2>&1) || { echo "$out"; exit 1; }
  if echo "$out" | grep -qiE '^(failed|refuted|disproven|error)'; then echo "$out"; echo "✗ $name: a proof failed"; exit 1; fi
  proven=$(echo "$out" | grep -c '^proven' || true)
  # a failing law must stop the build (a pipe into tail would hide clever's exit code)
  tout=$("$CLEVER" test "$src" --n 1000 2>&1) || { echo "$tout"; echo "✗ $name: a law failed its tests"; exit 1; }
  echo "$tout" | tail -1
  "$CLEVER" js "$src" -o "app/cores/$name.mjs"
  echo "✓ $name: $proven laws proven for all inputs → app/cores/$name.mjs"
  # WebAssembly build. Never fails the build. Two routes, each through the same differential gate
  # (cores/wasmcheck.mjs: the wasm build must agree with the JS build, else the app uses the .mjs):
  #   1. llvm:   Clever's C through clang --target=wasm32 -O3 -msimd128 (vector code, about 1.2-2x faster)
  #   2. direct: Clever's own verified wasm emitter, when there is no clang with wasm32 or route 1 fails the gate
  # CLEVER_WASM_ROUTE=direct skips route 1.
  wasm_ok=no
  if [ "${CLEVER_NO_WASM:-}" = "" ] && command -v node >/dev/null 2>&1; then
    # wasm is built from a copy with one extra export that takes and gives Bytes, so the bytes runtime
    # (clv_bytes_new/data/len, clv_drop) is always in the module, even when no real export returns Bytes.
    wsrc="$(mktemp -d)/$name.clvr"
    cat "$src" > "$wsrc"
    printf '\n// added by cores/build.sh for the wasm build only: keeps the bytes runtime in the module\nexport fun clvKeepBytesRuntime(b: &Bytes): Bytes { var o = Bytes(); o.append(b); o }\n' >> "$wsrc"
    for route in llvm direct; do
      [ "$route" = llvm ] && [ "$LLVM_OK" = no ] && continue
      if [ "$route" = llvm ]; then
        CLEVER_CC="$WASM_CC" CLEVER_WASM_CFLAGS="${CLEVER_WASM_CFLAGS:--O3 -msimd128}" PATH="$LLVM_PATH" \
          "$CLEVER" wasm "$wsrc" --via-c -o "app/cores/$name.wasm.tmp" >/dev/null 2>&1 || continue
      else
        "$CLEVER" wasm "$wsrc" --direct -o "app/cores/$name.wasm.tmp" >/dev/null 2>&1 || continue
      fi
      mv "app/cores/$name.wasm.tmp" "app/cores/$name.wasm"
      node cores/wasmcheck.mjs "$name" || continue
      if grep -q '"wasm":true' "app/cores/$name.wasm.json"; then
        sed -i.bak "s/^{\"wasm\":true/{\"wasm\":true,\"route\":\"$route\"/" "app/cores/$name.wasm.json" && rm -f "app/cores/$name.wasm.json.bak"
        echo "  wasm $name: $route route"; wasm_ok=yes; break
      fi
      grep -q 'wasm-off' "app/cores/$name.wasm.json" && { wasm_ok=yes; break; } # turned off by hand: keep that
    done
  fi
  if [ "$wasm_ok" = no ]; then
    rm -f "app/cores/$name.wasm.tmp"
    echo '{"wasm":false,"why":"wasm build or check failed"}' > "app/cores/$name.wasm.json"
    echo "  (wasm off for $name; the app uses app/cores/$name.mjs)"
  fi
  # GPU kernels (`par(gpu) for`) → WebGPU shaders, for app/gpu.js. Optional: never fails the build.
  if grep -q 'par(gpu)' "$src"; then
    if "$CLEVER" wgsl "$src" -o "app/cores/$name.wgsl.tmp" >/dev/null 2>&1; then
      # clever wgsl ends each loop body with `continue;` then a `break;` that can never run; browsers warn
      # "code is unreachable" for every pipeline. Drop exactly that line (it does nothing, so the shader is the same).
      perl -0pi -e 's/(\n[ \t]*continue;)\n[ \t]*break;\n/$1\n/g' "app/cores/$name.wgsl.tmp"
      mv "app/cores/$name.wgsl.tmp" "app/cores/$name.wgsl"; echo "✓ gpu $name: kernels → app/cores/$name.wgsl"
    else rm -f "app/cores/$name.wgsl.tmp" "app/cores/$name.wgsl"; echo "  (no GPU shaders for $name)"; fi
  fi
done
# Build id for cache-busting (app/lib.js buildId): every URL of a core, worker or shader gets ?v=<this>.
printf '{"v":"%s"}\n' "$(date -u +%Y%m%d%H%M%S)-$(cat app/cores/*.wasm app/cores/*.wgsl app/*.js 2>/dev/null | cksum | cut -d' ' -f1)" > app/cores/version.json
