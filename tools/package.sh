#!/usr/bin/env bash
# Package the committed files from HEAD, excluding development and test files.
set -euo pipefail
cd "$(dirname "$0")/.."
version=${1:-}
if [[ ! $version =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; then
  echo "Usage: tools/package.sh vMAJOR.MINOR.PATCH" >&2
  exit 1
fi

name="pdf-redactor-$version"
mkdir -p dist
git archive --format=zip --prefix="$name/" -o "dist/$name.zip" HEAD -- \
  LICENSE index.html app.js theme.js styles.css assets utils

cd dist
unzip -tq "$name.zip"
sha256sum "$name.zip" > SHA256SUMS.txt
sha256sum --check SHA256SUMS.txt
