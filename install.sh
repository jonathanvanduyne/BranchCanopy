#!/bin/sh
# Installs or updates BranchCanopy on macOS and Linux. On Windows, run: python install.py
# With --no-switch, an open Herdr window keeps the layout it shows.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
if [ "$(uname)" = Darwin ]; then
  python=/usr/bin/python3
  "$python" -c '' 2>/dev/null || { echo "BranchCanopy needs Apple's command line tools. Install them with: xcode-select --install" >&2; exit 1; }
else
  python=python3
  command -v "$python" >/dev/null || { echo "BranchCanopy needs Python 3.9 or later." >&2; exit 1; }
fi
exec "$python" "$here/install.py" "$@"
