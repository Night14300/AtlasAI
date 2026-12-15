#!/bin/bash
# shoot.sh <dir>: every SVG in <dir> -> a 600x600 PNG beside it, with headless Chrome
CH="/c/Program Files/Google/Chrome/Application/chrome.exe"
for f in "$1"/*.svg; do
  b=$(basename "$f" .svg)
  "$CH" --headless=new --disable-gpu --hide-scrollbars --window-size=600,600 --screenshot="$(cygpath -w "$PWD/$1/$b.png")" "file:///$(cygpath -m "$PWD/$f")" >/dev/null 2>&1
done
ls "$1"/*.png | wc -l
