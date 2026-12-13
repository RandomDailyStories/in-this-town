#!/usr/bin/env bash
# Downloads the open-licence (SIL OFL) fonts the cloud factory uses instead of the
# Windows fonts: Archivo Black (for Arial Black), Lato Black (for Segoe UI Black)
# and Patrick Hand (for Ink Free). Source: the official Google Fonts repository.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p fonts
base=https://raw.githubusercontent.com/google/fonts/main/ofl
get() { [ -s "fonts/$2" ] || curl -fsSL --retry 3 -o "fonts/$2" "$base/$1/$2"; }
get archivoblack ArchivoBlack-Regular.ttf
get lato Lato-Black.ttf
get patrickhand PatrickHand-Regular.ttf
ls -l fonts
