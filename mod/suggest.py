"""How a project is probably started, read from its own files. Nothing is run, and nothing is written. Python 3.9 stdlib only.

Each suggestion is {label, setup, start, stop, url}, as `stacks` in canopy.json holds it. The order is the order to offer them in.
"""
import json
import os
import re
import shlex
from pathlib import Path

import system

NAMES = ("dev", "develop", "start", "serve")  # scripts and targets that start an app, the likeliest first
TARGETS = NAMES + ("up", "run")
LOCKS = (("pnpm-lock.yaml", "pnpm"), ("yarn.lock", "yarn"), ("bun.lock", "bun"), ("bun.lockb", "bun"), ("package-lock.json", "npm"))
TAKES_PORT = re.compile(r"^(?:[A-Z_]+=\S+\s+|cross-env\s+)*(?:vite(?! build)|astro (?:dev|preview)|nuxi? dev|nuxt dev|next (?:dev|start)|ng serve)\b[^&|;]*$")
SAID_PORT = re.compile(r"(?:--port[ =]|(?<!mkdir )(?<!\S)-p[ =]?|\bPORT=)(\d{2,5})\b")
SKIPPED = {"node_modules", "vendor", "dist", "build", "target", "venv"}
STORES = {"5432", "3306", "6379", "27017", "9200", "5672", "1433", "11211", "9092", "2181"}  # databases and queues: not where an app answers
OWN = "http://localhost:$CANOPY_PORT"
MOST = 6


def text(*path):
    """What a file says, as far as anybody needs it. A branch may bring a link to something endless, so only a real file is read."""
    try:
        if not Path(*path).is_file():
            return ""
        with open(Path(*path), encoding="utf-8", errors="replace") as file:
            return file.read(400000)
    except OSError:
        return ""


def there(folder, *names):
    return next((n for n in names if os.path.isfile(os.path.join(folder, n))), None)


def option(label, start, url=OWN, setup="", stop=""):
    return {"label": label, "start": start, "setup": setup, "stop": stop, "url": url}


def inside(folder, command):
    return f"cd {shlex.quote(folder)} && {command}" if folder and command else command


def package(root, folder):
    """The script of a package.json that starts it, on this worktree's own port where that can be told."""
    at = os.path.join(root, folder)
    try:
        data = json.loads(text(at, "package.json"))
        scripts = data.get("scripts") or {}
        name = next(n for n in NAMES if isinstance(scripts.get(n), str))
    except (ValueError, AttributeError, StopIteration):
        return []
    lock = next(((where, tool) for where in dict.fromkeys((folder, "")) for file, tool in LOCKS if there(os.path.join(root, where), file)), None)
    where, tool = lock or (folder, next((t for _, t in LOCKS if str(data.get("packageManager", "")).startswith(t + "@")), "npm"))
    script, start = scripts[name].strip(), f"{tool} run {name}"
    said = SAID_PORT.search(script)
    if said:
        url = f"http://localhost:{said[1]}"
    else:
        url = OWN
        start = f"{start} {'-- ' if tool == 'npm' else ''}--port $CANOPY_PORT" if TAKES_PORT.match(script) else f"PORT=$CANOPY_PORT {start}"
    return [option(f"{folder + ': ' if folder else ''}{tool} run {name}", inside(folder, start), url, inside(where, f"{tool} install"))]


def runners(root):
    """A target of the project's own Taskfile, Makefile or justfile. They get PORT, and may or may not use it."""
    out = []
    for files, tool, pattern in (
        (("Taskfile.yml", "Taskfile.yaml", "taskfile.yml"), "task", r"^(?:  |    |\t)(%s):\s*(?:$|#|\{)"),
        (("Makefile", "makefile", "GNUmakefile"), "make", r"^(%s)\s*:(?!=)"),
        (("justfile", "Justfile", ".justfile"), "just", r"^@?(%s)\b(?!\s*:=)[^:\n]*:(?!=)"),
    ):
        file = there(root, *files)
        found = set(re.findall(pattern % "|".join(TARGETS), text(root, file), re.M)) if file else ()
        out += [option(f"{tool} {n}", f"PORT=$CANOPY_PORT {tool} {n}") for n in TARGETS if n in found][:1]
    return out


def django(root):
    if not there(root, "manage.py"):
        return []
    serve = "python manage.py runserver $CANOPY_PORT"
    if there(root, "uv.lock"):
        return [option("Django", f"uv run {serve}", setup="uv sync")]
    if there(root, "poetry.lock"):
        return [option("Django", f"poetry run {serve}", setup="poetry install")]
    if there(root, "requirements.txt"):
        return [option("Django", f"{system.VENV}/{serve}", setup=f"{system.PROJECT_PYTHON} -m venv .venv && {system.VENV}/pip install -r requirements.txt")]
    return [option("Django", serve.replace("python", system.PROJECT_PYTHON, 1))]


def compose(root):
    """Containers under this worktree's own name. A port they publish through a variable becomes this worktree's own."""
    file = there(root, "compose.yaml", "compose.yml", "docker-compose.yaml", "docker-compose.yml")
    if not file:
        return []
    given, url = "", ""
    for var, usual, fixed, inner in re.findall(r"""^\s*-\s*["']?(?:[\d.]+:)?(?:\$\{(\w+)(?::?-(\d+))?\}|(\d+)):(\d+)(?:/tcp)?["']?\s*(?:#.*)?$""", text(root, file), re.M):
        if inner in STORES:
            continue
        given, url = (f"{var}=$CANOPY_PORT ", OWN) if var else ("", f"http://localhost:{fixed}")
        break
    base = "docker compose -p $CANOPY_NAME"
    return [option("Docker Compose", f"{given}{base} up", url or OWN, stop=f"{base} down")]


def options(root):
    try:
        folders = sorted(e.name for e in os.scandir(root) if e.is_dir(follow_symlinks=False) and e.name[0] != "." and e.name not in SKIPPED)[:60]
    except OSError:
        return []
    out = package(root, "")
    if os.access(os.path.join(root, "bin/dev"), os.X_OK):
        out.append(option("bin/dev", "PORT=$CANOPY_PORT bin/dev", setup="bundle install" if there(root, "Gemfile") else ""))
    out += runners(root) + django(root) + compose(root)
    for folder in folders:
        out += package(root, folder)
    if there(root, "Cargo.toml") and there(root, "src/main.rs"):
        out.append(option("cargo run", "PORT=$CANOPY_PORT cargo run"))
    if there(root, "go.mod") and there(root, "main.go"):
        out.append(option("go run", "PORT=$CANOPY_PORT go run ."))
    return out[:MOST]
