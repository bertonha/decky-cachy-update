#!/usr/bin/env bash
# Serve the packaged plugin zip on the LAN so a handheld can download it, e.g.
# via Decky's "Install plugin from URL" in developer settings.
# Only the zip is exposed: it is copied into a throwaway directory first.
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${PORT:-8000}"
ZIP_NAME="decky-cachy-update.zip"

[[ -f "$ZIP_NAME" ]] || { echo "Run 'pnpm package' first." >&2; exit 1; }

SERVE_DIR="$(mktemp -d)"
trap 'rm -rf "$SERVE_DIR"' EXIT
cp "$ZIP_NAME" "$SERVE_DIR/"

for ip in $(hostname -I 2>/dev/null || ip -4 -o addr show scope global | awk '{split($4,a,"/"); print a[1]}'); do
  [[ "$ip" == *:* ]] && continue
  echo "http://$ip:$PORT/$ZIP_NAME"
done

python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$SERVE_DIR"
