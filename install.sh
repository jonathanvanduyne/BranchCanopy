#!/bin/sh
# Copies BranchCanopy into the Herdr app's folder and shows it. Run it again to update; your settings there are never touched.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
app=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
[ "$(uname)" = Darwin ] || { echo "BranchCanopy needs macOS." >&2; exit 1; }
/usr/bin/python3 -c '' 2>/dev/null || { echo "BranchCanopy needs Apple's command line tools. Install them with: xcode-select --install" >&2; exit 1; }
[ -d "$app" ] || { echo "No Herdr app folder at $app. Install the Herdr app and start it once: https://herdr.dev" >&2; exit 1; }
mkdir -p "$app/mods/canopy" "$app/layouts" "$app/themes"
cp "$here"/mod/*.py "$here"/mod/*.js "$here"/mod/*.json "$here"/mod/*.svg "$app/mods/canopy/"
cp "$here/theme.json" "$app/themes/proton.json"
cp "$here/layout.json" "$app/layouts/canopy.json"
herdr=$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")
if [ -x "$herdr" ] && "$herdr" do layout.switch --name canopy >/dev/null 2>&1; then
  echo "Installed. BranchCanopy: many branches under one roof. It is open in Herdr, and asks for your repositories and sign-ins there."
else
  echo "Installed. In the Herdr app, choose the layout \"canopy\"."
fi
