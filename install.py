#!/usr/bin/env python3
"""Copies BranchCanopy into the Herdr app's folder and shows it. Run it again to update; your settings there are never touched. Python 3.9 stdlib only."""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
if sys.version_info < (3, 9):
    raise SystemExit("BranchCanopy needs Python 3.9 or later")
sys.path.insert(0, str(HERE / "mod"))
sys.dont_write_bytecode = True
import system
from base import load

LAYOUT = "BranchCanopy"  # its file's name is the name Herdr shows
KEPT = ("install.py", "install.sh", "CHANGELOG.md", "layout.json", "layout.svg", "theme.json", "theme.light.json", "theme.dark.json")  # what an install needs, besides mod/
LIST = "installed.json"  # in the mod's folder: what an install put there, {file: its checksum}


def app_home():
    """Where the Herdr app keeps its things: by the app's own rule, the same on every system."""
    own, config = os.environ.get("HERDR_APP_HOME"), os.environ.get("XDG_CONFIG_HOME")
    return Path(own) if own else Path(config or Path.home() / ".config") / "herdr-app"


def checksum(content):
    return hashlib.sha256(content).hexdigest()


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


def nodes(node):
    yield node
    for child in node.get("children") or []:
        yield from nodes(child)


def as_arranged(new, file):
    """The new layout with the islands where you put them, and as large: in the window they are moved in Herdr's file of the layout (mod/islands.js), and an update would undo it."""
    try:
        old = json.loads(file.read_text(encoding="utf-8"))
        tree = json.loads(new)
        here, before = ({n["id"]: n for n in nodes(t)} for t in (tree, old))
        if "shelf" in before:
            keep_places(here, before)
        elif "left-side" in before:
            try:
                clicks = json.loads((file.parent / ".state" / file.name).read_text(encoding="utf-8"))["nodes"]
            except (OSError, ValueError, KeyError, TypeError):
                clicks = {}
            from_two_columns(here, before, clicks)
    except (OSError, ValueError, AttributeError, KeyError, TypeError, IndexError, RecursionError):  # there is none, or not one as this knows it
        return new
    return new if tree == json.loads(new) else (json.dumps(tree, indent=2, ensure_ascii=False) + "\n").encode()


def keep_places(here, before):
    """The places of the old one, with the islands of the new one in them. An island that the old one didn't know waits to be added."""
    wraps = ("col-", "place-", "stack-", "seam-", "tabs-")
    islands = {n["id"]: n for row in ("islands", "shelf") for n in nodes(here[row]) if not n["id"].startswith(wraps) and n["id"] != row}
    top = [i for i in islands if not any(i != o and i in (n["id"] for n in nodes(islands[o])) for o in islands) and i not in ("m1", "m2")]
    seen = set()

    def taken(node):
        if node["id"] in top:
            seen.add(node["id"])
            return islands[node["id"]]
        if not node["id"].startswith((*wraps, "m1", "m2")):
            raise KeyError(node["id"])
        return {**node, **({"children": [taken(c) for c in node["children"]]} if "children" in node else {})}

    places = [taken(n) for n in before["islands"]["children"]]
    away = [taken(n) for n in before["shelf"]["children"]]
    here["islands"]["children"] = places
    here["shelf"]["children"] = away + [islands[i] for i in top if i not in seen]
    for name in ("rail-left", "rail-right"):
        here[name]["hidden"] = bool(before[name].get("hidden"))
    if "explorer" in here and "size" in before.get("explorer", {}):
        here["explorer"]["size"] = before["explorer"]["size"]


def from_two_columns(here, before, clicks):
    """Before the islands could go anywhere there were two columns, which could be swapped, and so could the summary and the chat in one of them."""
    first = lambda node, *ids: [c["id"] for c in before[node]["children"] if c["id"] in ids][0]
    row = here["islands"]["children"]
    at = [i for i, n in enumerate(row) if n["id"].startswith("col-")]
    for column, was in zip(at, ("left-side", "right-side")):
        row[column]["size"] = clicks.get(was, {}).get("size") or before[was].get("size") or row[column]["size"]
    places = row[at[0]]["children"]
    places[0]["size"] = clicks.get("updates-island", {}).get("size") or before["updates-island"].get("size") or places[0]["size"]
    if "size" in before.get("explorer", {}):
        here["explorer"]["size"] = before["explorer"]["size"]
    if first("left", "updates-island", "chat-column") == "chat-column":
        places[0], places[-1] = places[-1], places[0]
    if first("islands", "left-side", "right-side") == "right-side":
        row[at[0]], row[at[1]] = row[at[1]], row[at[0]]


def put_all(mod, files):
    """Writes these files, {name: content}, and deletes what the last install put there that isn't among them. A file you changed since is kept as a copy.
    A file that isn't on the last install's list stays: it is yours, or of a version that wrote no list yet."""
    before = load(mod / LIST, {})
    if not isinstance(before, dict):
        before = {}
    there = {name: (mod / name).read_bytes() for name in before if Path(name).name == name and (mod / name).is_file()}
    for name, content in there.items():
        now = checksum(content)
        if now != before[name] and content != files.get(name):
            copy = mod / f"{name}.changed-{now[:8]}"
            put(copy, content)
            print(f"You had changed {name}. Your version is now {copy}")
    for name in there.keys() - files.keys():  # before the new ones are written: on macOS and Windows, Seam.js and seam.js are one file
        (mod / name).unlink()
    for name, content in files.items():
        put(mod / name, content)
    put(mod / LIST, (json.dumps({name: checksum(content) for name, content in files.items()}, indent=2) + "\n").encode())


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
    files = {f.name: f.read_bytes() for f in sorted((HERE / "mod").iterdir()) if f.suffix in (".py", ".js", ".json", ".svg")}
    files["runtime.js"] = f"// Written by install.py: the Python and the shell that run BranchCanopy's helpers.\nexport const PYTHON = {json.dumps(python)}, SH = {json.dumps(sh)};\n".encode()
    for file in ("theme.json", "theme.light.json", "theme.dark.json"):  # the ones to choose from in the settings
        files[file] = (HERE / file).read_bytes()
    put_all(mod, files)
    put(app / "themes" / "branchcanopy.json", (HERE / "theme.json").read_bytes())  # the one that is on: mod/data.js keeps your choice in it
    rename_layout(app / "layouts")
    shown = app / "layouts" / f"{LAYOUT}.json"
    put(shown.with_suffix(".svg"), (HERE / "layout.svg").read_bytes())  # the picture first: the layout names it
    put(shown, as_arranged((HERE / "layout.json").read_bytes(), shown))
    subprocess.run([python, "-m", "compileall", "-q", str(mod)], stdout=subprocess.DEVNULL)  # else Python would do that anew at every look at your worktrees
    return mod


def version(branch=None):
    """What this folder has: {sha, at, branch, changed}. A copy that `remember` made knows it, else git does, else nobody."""
    known = load(HERE / "version.json", None)
    if isinstance(known, dict):
        return known

    def git(*args):
        r = system.run(["git", "-C", str(HERE), *args], timeout=20)
        return r.stdout.strip() if r.returncode == 0 else ""

    try:
        if Path(git("rev-parse", "--show-toplevel") or "/").resolve() != HERE:  # a download inside another repository
            return {}
        sha, _, at = git("log", "-1", "--format=%H %ct").partition(" ")
        return {"sha": sha, "at": int(at), "branch": branch or git("rev-parse", "--abbrev-ref", "HEAD").replace("HEAD", ""), "changed": bool(git("status", "--porcelain", "--", "mod", *KEPT))}
    except (OSError, ValueError, subprocess.TimeoutExpired):
        return {}


def remember(app, branch=None):
    """Keeps a copy of what was installed, and of what was before: then the settings can say what is new, and go back (mod/update.py)."""
    place = app / "canopy-data" / "update"
    now, before, new = place / "now", place / "before", place / "new"
    about = version(branch)
    (app / "canopy-data").mkdir(exist_ok=True, mode=0o700)
    (app / "canopy-data").chmod(0o700)  # your plans and answers are in there
    place.mkdir(exist_ok=True, mode=0o700)
    shutil.rmtree(new, ignore_errors=True)
    shutil.copytree(HERE / "mod", new / "mod", ignore=shutil.ignore_patterns("__pycache__", "*.d.ts", "jsconfig.json"))
    for name in KEPT:
        if (HERE / name).is_file():
            shutil.copyfile(HERE / name, new / name)

    def inside(folder):
        return {f.relative_to(folder).as_posix(): checksum(f.read_bytes()) for f in folder.rglob("*") if f.is_file() and f.name != "version.json"}

    same = now.is_dir() and inside(now) == inside(new)
    (new / "version.json").write_text(json.dumps({**about, "installed": load(now / "version.json", {}).get("installed") if same else int(time.time())}), encoding="utf-8")
    if not same and now.is_dir():
        shutil.rmtree(before, ignore_errors=True)
        now.rename(before)
    shutil.rmtree(now, ignore_errors=True)
    new.rename(now)


def show():
    """Switches a running Herdr to the layout. False if that isn't possible."""
    herdr = system.herdr()
    try:
        return bool(herdr) and system.run([herdr, "do", "layout.switch", "--name", LAYOUT], timeout=30).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def main(args=None):
    asked = argparse.ArgumentParser(description="Installs or updates BranchCanopy in the Herdr app, and shows it there.")
    asked.add_argument("--no-switch", action="store_true", help="leave an open Herdr window on the layout it shows")
    asked.add_argument("--branch", help=argparse.SUPPRESS)  # which one this is, when BranchCanopy updates itself
    given = asked.parse_args(args)
    switch = not given.no_switch
    install(app_home())
    try:
        remember(app_home(), given.branch)
    except OSError as e:  # it is installed all the same
        print(f"BranchCanopy can't say what is new in this version: {e}")
    print("Installed. BranchCanopy: many branches under one roof. It is open in Herdr, and asks for your repositories and sign-ins there." if switch and show()
          else f'Installed. In the Herdr app, choose the layout "{LAYOUT}".')
    lacks = system.lacking()
    if lacks:
        print(f"\n{lacks}")


if __name__ == "__main__":
    main()
