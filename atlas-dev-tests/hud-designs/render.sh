#!/bin/bash
# render.sh <version>: SVG -> PNG at exactly 600x600 with headless Chrome
V=$1; CH="/c/Program Files/Google/Chrome/Application/chrome.exe"; D=$(cygpath -w "$PWD")
node proto.js out "$V" >/dev/null || exit 1
for f in out/$V-*.svg; do
  b=$(basename "$f" .svg)
  "$CH" --headless=new --disable-gpu --hide-scrollbars --window-size=600,600 --screenshot="$D\\out\\$b.png" "file:///$(cygpath -m "$PWD/$f")" >/dev/null 2>&1
done
ls out/$V-*.png | wc -l
