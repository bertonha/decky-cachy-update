#!/usr/bin/env bash
# Serve the packaged plugin zip on the LAN so a handheld can download it, e.g.
# via Decky's "Install plugin from URL" in developer settings.
# Only the zip is exposed: it is copied into a throwaway directory first.
#
#   --short  serve it as a.zip, for a URL that's quicker to type on a handheld
set -euo pipefail

cd "$(dirname "$0")/.."

PORT="${PORT:-8000}"
ZIP_NAME="decky-cachy-update.zip"
SERVE_NAME="$ZIP_NAME"

for arg in "$@"; do
  case "$arg" in
    --short) SERVE_NAME="a.zip" ;;
    *) echo "Usage: serve.sh [--short]" >&2; exit 2 ;;
  esac
done

[[ -f "$ZIP_NAME" ]] || { echo "Run 'pnpm package' first." >&2; exit 1; }

SERVE_DIR="$(mktemp -d)"
trap 'rm -rf "$SERVE_DIR"' EXIT
cp "$ZIP_NAME" "$SERVE_DIR/$SERVE_NAME"

# `hostname -I` is missing on macOS and some Linux distros, and `ip` on macOS.
lan_ips() {
  hostname -I 2>/dev/null && return
  if command -v ip >/dev/null; then
    ip -4 -o addr show scope global | awk '{split($4,a,"/"); print a[1]}'
  else
    ifconfig | awk '$1 == "inet" && $2 !~ /^127\./ {print $2}'
  fi
}

for ip in $(lan_ips); do
  [[ "$ip" == *:* ]] && continue
  echo "http://$ip:$PORT/$SERVE_NAME"
done

python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$SERVE_DIR"
