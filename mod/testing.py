"""Runs the tests that belong to what a branch changed, and remembers how they went. Python 3.9 stdlib only.

  testing.py state   canopy.json data [path]  how the last run of each worktree went, and whether files changed since
  testing.py suggest canopy.json data path    the commands in use, and the ones the project's files suggest
  testing.py set     canopy.json data path [{folder, command}, …]
  testing.py run     canopy.json data path [all]
  testing.py stop    canopy.json data path
  testing.py output  canopy.json data path    where the whole output of the last run is

canopy.json has under "tests", per repository, a list of suites (see suites.py). A command only comes from there, and only runs when you ask for it.
"""
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import system
from base import load, save, sh
from settings import config
from stack import key_of, name_of, ports, repo_of, values
from status import count_changes, default_of

LONGEST = 45 * 60  # seconds
KEEP = 20 << 20  # bytes of output that are read


def inner(folder):
    """A folder of the project as the suites know it: empty for the project's own, also when somebody wrote `.` or `./`."""
    folder = re.sub(r"^(\./+)+", "", system.tidy(str(folder or "")).strip())
    return "" if folder == "." else folder.rstrip("/")


def commands(cfg, repo):
    found = (cfg.get("tests") or {}).get(key_of(cfg, repo, "tests")) or []
    return [{**s, "folder": inner(s.get("folder"))} for s in found if isinstance(s, dict) and str(s.get("command") or "").strip()]


def files_of(state_dir, path):
    """(what the last run came to, its output, held while it runs, there when it should stop)."""
    base = os.path.join(state_dir, "tests", name_of(path))
    return base + ".json", base + ".log", base + ".run", base + ".stop"


def git(path, *args):
    return sh(["git", "--no-optional-locks", "-c", "core.quotePath=false", *args], path)


def base_of(path):
    """Where the branch left the one it was started from; its own last commit when that can't be told. Nothing is asked over the network."""
    try:
        own = [f"origin/{git(path, 'config', 'branch.' + git(path, 'symbolic-ref', '--short', 'HEAD').strip() + '.canopybase').strip()}"]
    except RuntimeError:
        own = []
    for name in own + [f"origin/{default_of(path)}", "origin/main", "origin/master", "main", "master"]:
        try:
            return git(path, "merge-base", "HEAD", name).strip()
        except RuntimeError:
            pass
    return git(path, "rev-parse", "HEAD").strip()


def changed(path, base):
    """[(file, is it still there)]: everything that differs from the base, committed or not."""
    out = git(path, "diff", "--name-only", "--no-renames", "-z", base).split("\0") + git(path, "ls-files", "--others", "--exclude-standard", "-z").split("\0")
    return [(f, os.path.isfile(os.path.join(path, f))) for f in sorted({f for f in out if f})]


def fingerprint(path, base, files):
    """The same as long as no changed file that tests may be about has other content. Committing changes nothing."""
    from suites import PROSE
    h = hashlib.sha1(base.encode())
    for f, there in files:
        if PROSE.search(f):
            continue
        h.update(b"\0" + f.encode("utf-8", "surrogateescape") + b"\0")
        try:
            with open(os.path.join(path, f), "rb") as r:
                for part in iter(lambda: r.read(1 << 20), b""):
                    h.update(part)
        except OSError:
            h.update(b"gone")
    return h.hexdigest()


def stamp_of(path):
    """The same stamp that status.py gives the worktree, so that the two can be compared."""
    w = {"path": path, "head": git(path, "rev-parse", "HEAD").strip()}
    count_changes(w)
    return w.get("stamp")


def state(state_dir, only=None):
    """{path: result}. `old` is set once a file changed since: that takes reading them, so only when git's answer isn't the one from then."""
    out = {}
    try:
        names = [n for n in os.listdir(os.path.join(state_dir, "tests")) if n.endswith(".json")]
    except OSError:
        return out
    for name in names:
        file = os.path.join(state_dir, "tests", name)
        r = load(file, None)
        if not r or (only and r["path"] != only) or not os.path.isdir(r["path"]):
            continue
        if not r.get("old"):
            now = stamp_of(r["path"])
            if now != r.get("stamp"):
                base = base_of(r["path"])
                r["old"] = fingerprint(r["path"], base, changed(r["path"], base)) != r.get("print")
                r["stamp"] = now
                save(file, r)
        out[r["path"]] = {**r, "running": system.held(file[:-5] + ".run")}
    return out


def place(path, folder, at):
    """{file, line} in the worktree for what a test program calls a place, or {} when there is no such file."""
    if not at:
        return {}
    m = re.match(r"(.+?)(?::(\d+))?$", system.tidy(at.replace("file://", "")))
    file, line = m[1], int(m[2]) if m[2] else None
    root = system.tidy(os.path.realpath(path))
    for full in (os.path.join(root, folder, file), os.path.join(root, file)):
        full = system.tidy(os.path.realpath(full))
        if os.path.isfile(full) and full.startswith(root + "/"):
            return {"file": full[len(root) + 1:], "line": line}
    if "/" not in file:  # Go, Java and others only say the name
        found = [f for f in git(path, "ls-files", "-co", "--exclude-standard", "-z").split("\0") if f.rsplit("/", 1)[-1] == file and (not folder or f.startswith(folder + "/"))]
        if len(found) == 1:
            return {"file": found[0], "line": line}
    return {}


def end(child):
    """Ends the command and what it started."""
    if system.end_group(child):
        return
    system.end_tree(child)


def launch(command, cwd, env, log, stop):
    """Runs one command. Returns its exit code, "stopped" or "late"."""
    child = subprocess.Popen(system.shell(command), cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, **system.apart())
    until = time.monotonic() + LONGEST
    try:
        while child.poll() is None:
            if os.path.exists(stop) or time.monotonic() > until:
                end(child)
                child.wait()
                return "stopped" if os.path.exists(stop) else "late"
            time.sleep(0.1)
        return child.returncode
    except BaseException:
        end(child)
        raise


def run(cfg, state_dir, path, all_=None):
    from reports import hint, plain, read
    from suites import endings, fill, plan
    repo = repo_of(cfg, path)
    suites = commands(cfg, repo["path"])
    if not suites:
        raise SystemExit("Say first how this project's tests run")
    result, log, mark, stop = files_of(state_dir, path)
    held = system.hold(mark, 0.5)
    if held is None:
        raise SystemExit("Its tests are running already")
    if os.path.exists(stop):
        os.remove(stop)
    began, base = time.time(), base_of(path)
    before = changed(path, base)
    out = {"path": path, "at": int(began * 1000), "all": bool(all_), "stamp": stamp_of(path), "print": fingerprint(path, base, before), "failures": [], "passed": None, "failed": None, "alone": [], "ran": [], "state": "none"}
    everything = [f for f in git(path, "ls-files", "-co", "--exclude-standard", "-z").split("\0") if f]
    env = {**os.environ, "CI": "true", "NO_COLOR": "1", "FORCE_COLOR": "0", **values(path, repo["path"], ports(state_dir, [w["path"] for w in repo["worktrees"]])[path])}
    codes = []
    with open(log, "wb") as to:
        for suite in suites:
            what = {"files": [], "changed": [], "alone": []} if all_ else plan(suite, before, everything)
            cwd = os.path.join(path, suite["folder"])
            if what is None or not os.path.isdir(cwd):
                continue
            command = fill(suite["command"], what["files"], what["changed"])
            to.write(f"$ {suite['folder'] + ': ' if suite['folder'] else ''}{command}\n".encode())
            to.flush()
            start = to.tell()
            code = launch(command, cwd, env, to, stop)
            to.seek(0, 2)
            with open(log, "rb") as said:
                said.seek(max(start, os.path.getsize(log) - KEEP))
                text = said.read().decode("utf-8", "replace")
            to.write(b"\n")
            to.flush()
            codes.append(code)
            got = read(text, endings(suite["command"]))
            # Only what is named after the files leaves some without a test: the others find out for themselves, or run everything.
            if re.search(r"\$\{?(?:FILES|MODULES)", suite["command"]) and what["files"]:
                out["alone"] += [os.path.join(suite["folder"], f) for f in what["alone"]]
            for key in ("passed", "failed"):
                if got[key] is not None:
                    out[key] = (out[key] or 0) + got[key]
            out["failures"] += [{"name": f["name"], "message": f["message"], **place(path, suite["folder"], f["at"])} for f in got["failures"]]
            ran = {"folder": suite["folder"], "command": command[:400], "ok": code == 0}
            if code not in (0, "stopped"):
                ran["hint"] = hint(text)
                if not got["failures"]:
                    ran["last"] = "\n".join(plain(text).strip().split("\n")[-25:])[-3000:]
            out["ran"].append(ran)
            if code == "stopped":
                break
    out["state"] = "stopped" if "stopped" in codes else "late" if "late" in codes else "none" if not codes else "passed" if all(c == 0 for c in codes) else "failed"
    out["seconds"] = round(time.time() - began, 1)
    out["alone"], out["failures"] = out["alone"][:20], out["failures"][:50]
    out["old"] = False
    save(result, out)
    if os.path.exists(stop):
        os.remove(stop)
    os.close(held)
    return state(state_dir, path)[path]


def ask_stop(state_dir, path):
    _, _, mark, stop = files_of(state_dir, path)
    if system.held(mark):
        Path(stop).write_text("", encoding="utf-8")
    return {}


def suggest(cfg, path):
    from suites import detect
    repo = repo_of(cfg, path)
    return {"now": commands(cfg, repo["path"]), "options": detect(path)}


def change(file, path, given):
    """Writes a repo's suites. Anything else in canopy.json stays as it is."""
    from setup import edit
    cfg = config(file)
    repo, suites = repo_of(cfg, path)["path"], []
    for s in json.loads(given):
        folder, command = inner(s.get("folder")), str(s.get("command") or "").strip()
        if not command:
            continue
        if ".." in folder.split("/") or os.path.isabs(folder) or not os.path.isdir(os.path.join(path, folder)):
            raise SystemExit(f"There is no folder {folder} in this project")
        suites.append({"folder": folder, "command": command})
    def changed(raw):
        others = {k: v for k, v in (raw.get("tests") or {}).items() if k != key_of(raw, repo, "tests")}
        return {**raw, "tests": {**others, **({repo: suites} if suites else {})}}
    edit(file, changed, lambda f: load(f, {}))
    return {}


def main():
    mode, file, state_dir, *rest = sys.argv[1:]
    cfg = config(file)
    print(json.dumps(
        state(state_dir, *rest) if mode == "state" else suggest(cfg, *rest) if mode == "suggest" else change(file, *rest) if mode == "set"
        else run(cfg, state_dir, *rest) if mode == "run" else ask_stop(state_dir, *rest) if mode == "stop" else {"file": files_of(state_dir, *rest)[1]}))


if __name__ == "__main__":
    main()
