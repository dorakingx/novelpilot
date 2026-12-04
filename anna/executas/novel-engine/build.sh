#!/usr/bin/env bash
# Package the binary-profile archives for Anna Agents (desktop and Cloud).
# Pure JS: one dist/main.js + platform-Node shims; Node itself is provided by Anna (ANNA_NODE_EXECUTABLE).
# Usage (from the repo root): npm run build:anna && anna/executas/novel-engine/build.sh
set -euo pipefail
cd "$(dirname "$0")"
VERSION="$(node -p "require('./package.json').version")"
NAME="novel-engine"
OUT="dist-anna"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
test -f dist/main.js || { echo "dist/main.js missing: run npm run build:anna first" >&2; exit 1; }
mkdir -p "$STAGE/pkg/bin" "$STAGE/pkg/dist" "$OUT"
cp dist/main.js "$STAGE/pkg/dist/main.js"
cp bin/novel-engine bin/novel-engine.cmd "$STAGE/pkg/bin/"
chmod +x "$STAGE/pkg/bin/novel-engine"
cp package.json "$STAGE/pkg/package.json"
cp archive/manifest.json "$STAGE/pkg/manifest.json"
FIRST=""
for platform in linux-x86_64 linux-aarch64 darwin-arm64 darwin-x86_64 windows-x86_64; do
  T="$OUT/${NAME}-${VERSION}-${platform}.tar.gz"
  if [ -z "$FIRST" ]; then (cd "$STAGE/pkg" && COPYFILE_DISABLE=1 tar czf "$OLDPWD/$T" .); FIRST="$T"; else cp "$FIRST" "$T"; fi
done
ls -l "$OUT"
