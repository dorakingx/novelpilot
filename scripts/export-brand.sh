#!/usr/bin/env bash
# Rasterise the brand mark from its SVG source of truth (brand/novelpilot-mark.svg) with headless Chrome.
# Outputs: public/brand/*.png, app/icon.svg, app/apple-icon.png, app/favicon.ico, anna/assets/logo-512.png
set -euo pipefail
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
OUT=public/brand
TMP=$(mktemp -d)
mkdir -p "$OUT" anna/assets
SVG_FULL=$(base64 < brand/novelpilot-mark.svg | tr -d '\n')
SVG_SMALL=$(base64 < brand/novelpilot-mark-small.svg | tr -d '\n')
render() { # size outfile — 16/32 px use the simplified small mark
  local s=$1 f=$2
  local SVG64=$SVG_FULL
  if [ "$s" -le 32 ]; then SVG64=$SVG_SMALL; fi
  printf '<!doctype html><html><body style="margin:0;background:transparent"><img src="data:image/svg+xml;base64,%s" width="%s" height="%s" style="display:block"></body></html>' "$SVG64" "$s" "$s" > "$TMP/r.html"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 \
    --force-device-scale-factor=1 --window-size="$s,$s" --screenshot="$f" "file://$TMP/r.html" >/dev/null 2>&1
}
for s in 16 32 48 180 192 256 512; do render "$s" "$OUT/novelpilot-$s.png"; done
cp brand/novelpilot-mark.svg "$OUT/novelpilot-mark.svg"
cp brand/novelpilot-mark-mono.svg "$OUT/novelpilot-mark-mono.svg"
cp brand/novelpilot-mark-small.svg "$OUT/novelpilot-mark-small.svg"
cp brand/novelpilot-lockup.svg "$OUT/novelpilot-lockup.svg"
cp brand/novelpilot-mark.svg app/icon.svg
cp "$OUT/novelpilot-180.png" app/apple-icon.png
magick "$OUT/novelpilot-16.png" "$OUT/novelpilot-32.png" "$OUT/novelpilot-48.png" app/favicon.ico
cp "$OUT/novelpilot-512.png" anna/assets/logo-512.png
cp brand/novelpilot-mark.svg anna/assets/icon.svg
cp brand/novelpilot-mark.svg anna/public/icon.svg
rm -rf "$TMP"
echo "brand assets exported"
