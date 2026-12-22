#!/bin/bash
# Assemble an offline reader from the same illustrations as the desktop.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?Output directory required}
mkdir -p "$out"
cp "$here"/web/{app.css,app.js,book.js,index.html} "$out/"
cp "$here"/../../packages/magua/ui/src/client/assets/{launcher-atlas,magua}.png "$out/"
