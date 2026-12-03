#!/bin/sh
# Runs v9's checks headless and muted: the UI steps (new-song, engine, screens, highlight) and layout/pictures.
# Output goes to a temp dir; nothing in the repo changes. Usage: prototype/editor-v9/checks/run.sh
set -e
cd "$(dirname "$0")/../../.."
eval "$(/opt/homebrew/bin/brew shellenv)" 2>/dev/null || true
OUT=$(mktemp -d)
node prototype/editor-v9/build.mjs
for c in new-song engine screens highlight; do
  node prototype/editor-v9/drive.cjs "$OUT/$c" prototype/editor-v9/checks/$c.cjs > "$OUT/$c.log" 2>&1 && echo "ok   $c" || { echo "FAIL $c"; tail -15 "$OUT/$c.log"; exit 1; }
  grep -q 'PAGE ERRORS' "$OUT/$c.log" && { echo "page errors in $c"; grep -A5 'PAGE ERRORS' "$OUT/$c.log"; exit 1; }
done
node prototype/editor-v9/checks/layout.cjs "$OUT/layout" 2>&1 | grep -v MISSING_NAME
node prototype/editor-v9/checks/fidelity.cjs "$OUT/fidelity" 2>&1 | grep -v MISSING_NAME
echo "screenshots: $OUT"
