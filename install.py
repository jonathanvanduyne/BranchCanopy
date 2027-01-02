#!/usr/bin/env python3
"""Copies BranchCanopy into the Herdr app's folder and shows it. Run it again to update; your settings there are never touched. Python 3.9 stdlib only."""
import argparse
import hashlib
import json
import os
import re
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


# Every island, and the smallest size in which it can be used. mod/arrange.js has the same, and builds the same tree when you move them: tests/arrange.test.mjs compares the two.
ISLANDS = {"code-island": (420, 160), "updates-island": (320, 120), "chat-column": (320, 160), "board": (300, 160), "checks": (320, 200)}
EXTRA = ("board", "checks")  # those with a button over the chat: they need no bar at the edge
GAP, TABS, RAIL = 10, 30, 44


def as_arranged(new, file):
    """The new layout with the islands where you put them, and as large: in the window they are moved in Herdr's file of the layout (mod/islands.js), and an update
    would undo it. Nothing but the places and sizes comes from the old file. If it says none, you get the new one as it is, and a copy of the old one."""
    if not file.is_file():
        return new
    try:
        tree, old = json.loads(new), json.loads(file.read_text(encoding="utf-8"))
        before = {n["id"]: n for n in nodes(old)}
        columns, away, n = two_columns(before, clicks(file)) if "left-side" in before else places_of(before)
        here = {n["id"]: n for n in nodes(tree)}
        arranged(here, columns, away, n)
        here["explorer"]["size"] = size_of(before.get("explorer", {}), here["explorer"]["size"])
    except (OSError, ValueError, AttributeError, KeyError, TypeError, IndexError, RecursionError):
        copy = file.with_name(f"{file.name}.old-{checksum(file.read_bytes())[:8]}")
        put(copy, file.read_bytes())
        print(f"The islands are back in their first places: the old layout wasn't one that this version knows. It is now {copy}")
        return new
    return new if tree == json.loads(new) else (json.dumps(tree, indent=2, ensure_ascii=False) + "\n").encode()


def clicks(file):
    """What Herdr keeps by the name of a node: how far you dragged it."""
    found = load(file.parent / ".state" / file.name, {})
    found = found.get("nodes") if isinstance(found, dict) else None
    return found if isinstance(found, dict) else {}


def size_of(node, otherwise):
    size = node.get("size") if isinstance(node, dict) else None
    if isinstance(size, dict) and len(size) == 1:
        [(name, value)] = size.items()
        if name in ("px", "weight") and type(value) in (int, float) and 0 < value < 100000:
            return {name: value}
    return otherwise


def places_of(before):
    """How the islands lie: ([(size, [(size, hidden, islands, the one in front)])], what is put away, the number in the names)."""
    seen, columns, even = set(), [], {"weight": 1}

    def known(node):
        new = [c["id"] for c in node["children"] if c["id"] in ISLANDS and c["id"] not in seen]
        seen.update(new)
        return new

    for column in before["islands"]["children"]:
        name = re.fullmatch(r"col-(\d{1,15})-\d+", column["id"])
        if not name:
            continue
        n, places = int(name[1]), []
        for place in column["children"]:
            if place["id"].startswith("place-"):
                stack = next((c for c in place["children"] if c["id"].startswith("stack-")), place)
                islands = known(stack)
                if islands:
                    places.append((size_of(place, even), place.get("hidden") is True, islands, stack.get("active") if stack.get("active") in islands else islands[0]))
        if places:
            columns.append((size_of(column, even), places))
    if not columns:
        raise ValueError("no islands")
    if all(hidden for _, places in columns for _, hidden, _, _ in places):  # something always shows
        columns = [(wide, [(high, False, islands, front) for high, _, islands, front in places]) for wide, places in columns]
    return columns, known(before["shelf"]) + [i for i in ISLANDS if i not in seen], n


def two_columns(before, clicked):
    """Before the islands could go anywhere there were two columns, which could be swapped, and so could the summary and the chat in one of them."""
    first = lambda node, *ids: [c["id"] for c in before[node]["children"] if c["id"] in ids][0]
    size = lambda node, otherwise: size_of(clicked.get(node), size_of(before[node], otherwise))
    left = [(size("updates-island", {"px": 320}), False, ["updates-island"], "updates-island"), ({"weight": 1}, False, ["chat-column"], "chat-column")]
    if first("left", "updates-island", "chat-column") == "chat-column":
        left.reverse()
    columns = [(size("left-side", {"weight": 2}), left), (size("right-side", {"weight": 3}), [({"weight": 1}, False, ["code-island"], "code-island")])]
    if first("islands", "left-side", "right-side") == "right-side":
        columns.reverse()
    return columns, [*EXTRA], 1


def arranged(here, columns, away, n):
    """Puts the islands of the new layout into these places."""
    edge = lambda name, size=GAP, **props: {"id": name, "type": "block", "size": {"px": size}, "content": {"mod": "canopy", "props": {"part": "edge", **props}}}
    wrap = lambda name, children, **more: {"id": name, "type": "column", "resizable": False, **more, "children": children}
    hide = lambda node, hidden: {**node, "hidden": True} if hidden else node
    island = lambda name: {k: v for k, v in here[name].items() if k not in ("size", "hidden", "min")}

    def lined(items, line):
        """One after the other, [(node, hidden)], with a line before each that has another one in sight before it."""
        out, any_ = [], False
        for i, (node, hidden) in enumerate(items):
            out += ([hide(line(i), hidden or not any_)] if i else []) + [hide(node, hidden)]
            any_ = any_ or not hidden
        return out

    row = []
    for i, (wide, places) in enumerate(columns):
        inside = []
        for j, (high, hidden, islands, front) in enumerate(places):
            name, least, children = f"{n}-{i}-{j}", max(ISLANDS[x][1] for x in islands), [island(x) for x in islands]
            if len(islands) > 1:
                least += TABS
                children = [edge(f"tabs-{name}", TABS, part="tabs", stack=f"stack-{name}"), {"id": f"stack-{name}", "type": "stack", "active": front, "resizable": False, "children": children}]
            inside.append((wrap(f"place-{name}", children, size=high, min=least), hidden))
        column = lined(inside, lambda j: edge(f"seam-{n}-{i}-{j}", side="rows", col=i, row=j))
        row.append((wrap(f"col-{n}-{i}", column, size=wide, min=max(ISLANDS[x][0] for p in places for x in p[2])), all(p[1] for p in places)))
    rail = [edge(f"rail-{n}", RAIL, part="rail")] if any(x not in EXTRA for x in away) or any(p[1] for _, places in columns for p in places) else []
    chat = next((i for i, (_, places) in enumerate(columns) if any("chat-column" in p[2] for p in places)), 0)
    on_left = 0 < chat == len(columns) - 1
    shelf = [island(x) for x in away]
    here["islands"]["children"] = [*(rail if on_left else []), edge("m1", side="room"), *lined(row, lambda i: edge(f"seam-{n}-{i}", side="columns", col=i)), edge("m2", side="none"), *([] if on_left else rail)]
    here["shelf"]["children"] = shelf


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
    layout = as_arranged((HERE / "layout.json").read_bytes(), shown)
    if not shown.is_file() or shown.read_bytes() != layout:
        system.write_whole(shown, layout.decode())  # in one go: how you arranged the islands is in there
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
    """Keeps a copy of what was installed, and of what was before: then the settings can say what is new (mod/update.py), and nothing that you changed is lost."""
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
