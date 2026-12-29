#!/usr/bin/env python3
"""Copies BranchCanopy into the Herdr app's folder and shows it. Run it again to update; your settings there are never touched. Python 3.9 stdlib only."""
import json
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
if sys.version_info < (3, 9):
    raise SystemExit("BranchCanopy needs Python 3.9 or later")
sys.path.insert(0, str(HERE / "mod"))
sys.dont_write_bytecode = True
import system

LAYOUT = "BranchCanopy"  # its file's name is the name Herdr shows


def app_home():
    """Where the Herdr app keeps its things: by the app's own rule, the same on every system."""
    own, config = os.environ.get("HERDR_APP_HOME"), os.environ.get("XDG_CONFIG_HOME")
    return Path(own) if own else Path(config or Path.home() / ".config") / "herdr-app"


def put(file, content):
    """Only what is new gets written: Herdr reloads a mod whose files change."""
    if not file.is_file() or file.read_bytes() != content:
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(content)


def rename_layout(layouts):
    """The layout was called "canopy" before. Its new name keeps the sizes you dragged, which Herdr stores by name in .state."""
    for folder in (layouts, layouts / ".state"):
        old, new = folder / "canopy.json", folder / f"{LAYOUT}.json"
        if old.is_file() and not new.exists():
            old.rename(new)


def install(app):
    """Everything but showing it. Returns the folder of the mod."""
    if not app.is_dir():
        raise SystemExit(f"No Herdr app folder at {app}. Install the Herdr app and start it once: https://herdr.dev")
    if not system.find("git"):
        raise SystemExit("BranchCanopy needs git: https://git-scm.com/downloads")
    try:
        python, sh = system.python(), system.script_shell()
        system.shell("")
    except RuntimeError as e:
        raise SystemExit(str(e))
    mod = app / "mods" / "canopy"
    for file in sorted((HERE / "mod").iterdir()):
        if file.suffix in (".py", ".js", ".json", ".svg") and file.name != "runtime.js":
            put(mod / file.name, file.read_bytes())
    put(mod / "runtime.js", f"// Written by install.py: the Python and the shell that run BranchCanopy's helpers.\nexport const PYTHON = {json.dumps(python)}, SH = {json.dumps(sh)};\n".encode())
    for file in ("theme.json", "theme.light.json", "theme.dark.json"):  # the ones to choose from in the settings
        put(mod / file, (HERE / file).read_bytes())
    put(app / "themes" / "proton.json", (HERE / "theme.json").read_bytes())
    rename_layout(app / "layouts")
    for kind in ("svg", "json"):  # the picture first: the layout names it
        put(app / "layouts" / f"{LAYOUT}.{kind}", (HERE / f"layout.{kind}").read_bytes())
    subprocess.run([python, "-m", "compileall", "-q", str(mod)], stdout=subprocess.DEVNULL)  # else Python would do that anew at every look at your worktrees
    return mod


def show():
    """Switches a running Herdr to the layout. False if that isn't possible."""
    herdr = system.herdr()
    try:
        return bool(herdr) and system.run([herdr, "do", "layout.switch", "--name", LAYOUT], timeout=30).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def main():
    install(app_home())
    print("Installed. BranchCanopy: many branches under one roof. It is open in Herdr, and asks for your repositories and sign-ins there." if show()
          else f'Installed. In the Herdr app, choose the layout "{LAYOUT}".')
    lacks = system.lacking()
    if lacks:
        print(f"\n{lacks}")


if __name__ == "__main__":
    main()
