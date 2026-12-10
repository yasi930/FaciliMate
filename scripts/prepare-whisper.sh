#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/vendor
base=https://cdn.jsdelivr.net/npm/@xenova/transformers@2.17.2/dist
fetch_asset() {
  local file=$1 expected=$2
  if [[ -f "public/vendor/$file" ]] && printf '%s  %s\n' "$expected" "public/vendor/$file" | sha256sum --check --status; then
    return
  fi
  local temp
  temp=$(mktemp "public/vendor/$file.XXXXXX")
  if curl --fail --silent --show-error --location --retry 2 "$base/$file" -o "$temp" &&
      printf '%s  %s\n' "$expected" "$temp" | sha256sum --check --status; then
    chmod 644 "$temp"
    mv "$temp" "public/vendor/$file"
  else
    rm -f "$temp"
    echo "Failed to fetch or verify $file" >&2
    return 1
  fi
}
fetch_asset transformers.min.js bcf7cf304e51f470ed59409622b9d6ffbad80dfcf5baf6a40c919e4b9c4ff812
fetch_asset ort-wasm-simd.wasm 9bd07bababc65f53d061f457233eeae501be7ceb8a2adb9eef52d87fe776d865
fetch_asset ort-wasm.wasm bbdcb6b3c7d294577d806077630460be4e13ca35a345acb5e81188e9649fa74a
