#!/usr/bin/env bash
set -euo pipefail

MODEL_NAME='kata1-b28c512nbt-adam-s11165M-d5387M.uint8.onnx'
MODEL_URL="https://huggingface.co/kaya-go/kaya/resolve/main/kata1-b28c512nbt-adam-s11165M-d5387M/${MODEL_NAME}?download=true"
EXPECTED_SHA256='d9ea9db19c59f3934ef566abb8d296b3e94a22916a88352810499d02c88c5828'
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="$ROOT/modules/expo-go-onnx/android/src/main/assets/models/$MODEL_NAME"

mkdir -p "$(dirname "$TARGET")"
curl -L --fail --retry 3 --retry-delay 2 -o "$TARGET" "$MODEL_URL"
printf '%s  %s\n' "$EXPECTED_SHA256" "$TARGET" | sha256sum --check --status
printf '模型已准备：%s\n' "$TARGET"
