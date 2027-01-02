"""Runs the checks that belong to what a branch changed (types, lint, tests and commands of your own), and remembers how they went. Python 3.9 stdlib only.

  testing.py state   canopy.json data [path]  how the last run of each worktree went, and whether files changed since
  testing.py suggest canopy.json data path    the commands in use, and the ones the project's files suggest
  testing.py set     canopy.json data path [{folder, command}, …]
  testing.py run     canopy.json data path [all]
  testing.py stop    canopy.json data path
  testing.py output  canopy.json data path    the end of what the last run printed

canopy.json has under "tests", per repository, a list of suites (see suites.py). A command only comes from there, and only runs when you ask for it.

What a run came to: {state, at, seconds, stamp, print, all, old, passed, failed, failures, fixed, elsewhere, alone, untested, ran}. `failures`: [{kind, name, message, rule, file, line, by}], `by`: the suite that found it.
`fixed`: those of the run before that are gone, as long as not everything passed in between. `elsewhere`: problems in files that the branch didn't change, and that were there when it was first checked, `others`: some of
them. `known`: {suite: {files, had}}: what it was about at its first look, and what makes each problem of then the same one, so that one that comes later counts as a problem of this branch.
`seen`: {suite: the files it was about last, or "*" for all}. `more`: how many problems there are beyond those in `failures`.
While it runs there are also `running`, `now` ({kind, at, about}: what runs since when, and how many seconds it took last time) and `before` (what was broken until then; `was`: "fixed" for what is fixed by now).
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
KEEP = 5 << 20  # bytes of output that are read
MOST = 50  # problems that are kept
OLD = 5000  # problems that were there before: with more, nobody can tell which ones are new


def inner(folder):
    """A folder of the project as the suites know it: empty for the project's own, also when somebody wrote `.` or `./`."""
    folder = re.sub(r"^(\./+)+", "", system.tidy(str(folder or "")).strip())
    return "" if folder == "." else folder.rstrip("/")


def commands(cfg, repo):
    found = (cfg.get("tests") or {}).get(key_of(cfg, repo, "tests")) or []
    return [{**s, "folder": inner(s.get("folder"))} for s in found if isinstance(s, dict) and str(s.get("command") or "").strip()]


def files_of(state_dir, path):
    """(what the last run came to, its output, held while it runs, there when it should stop, how far it is)."""
    base = os.path.join(state_dir, "tests", name_of(path))
    return tuple(base + end for end in (".json", ".log", ".run", ".stop", ".part"))


def same(f):
    """What makes two problems the same one. Not its line: that moves while you fix others."""
    return f.get("kind") or "tests", f["name"], f.get("file")


def short(*words):
    return hashlib.sha1("\0".join(map(str, words)).encode("utf-8", "surrogateescape")).hexdigest()[:10]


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


def differing(path, base, *only):
    """The names of what differs from the base, committed or not."""
    out = git(path, "diff", "--name-only", "--no-renames", *only, "-z", base) + "\0" + git(path, "ls-files", "--others", "--exclude-standard", "-z")
    return {f for f in out.split("\0") if f}


def changed(path, base):
    """[(file, is it still there)] of them."""
    return [(f, os.path.isfile(os.path.join(path, f))) for f in sorted(differing(path, base))]


# New files that nobody writes a test for.
DULL = re.compile(r"(?:^|/)(?:index|__init__|main|types?)\.\w+$|\.d\.\w+$|\.config\.\w+$|(?:^|/)(?:migrations|scripts?|bin)/")


def fingerprint(path, base, files, prose=False):
    """The same as long as no changed file that the checks may be about has other content. Committing changes nothing. `prose`: one of them is about texts too."""
    from suites import PROSE
    h = hashlib.sha1(base.encode())
    for f, there in files:
        if PROSE.search(f) and not prose:
            continue
        h.update(b"\0" + f.encode("utf-8", "surrogateescape") + b"\0")
        full = os.path.join(path, f)
        try:
            if os.path.islink(full) or not os.path.isfile(full):  # where a link leads can be endless
                h.update(os.readlink(full).encode("utf-8", "surrogateescape"))
                continue
            with open(full, "rb") as r:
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
        names = os.listdir(os.path.join(state_dir, "tests"))
    except OSError:
        return out
    for name in (n for n in names if n.endswith(".part")):
        file = os.path.join(state_dir, "tests", name)
        r = load(file, None) if system.held(file[:-5] + ".run") else None
        if r and (not only or r["path"] == only) and os.path.isdir(r["path"]):
            out[r["path"]] = {**r, "running": True}
    for name in (n for n in names if n.endswith(".json")):
        file = os.path.join(state_dir, "tests", name)
        r = load(file, None)
        if not r or r["path"] in out or (only and r["path"] != only) or not os.path.isdir(r["path"]):
            continue
        if not r.get("old"):
            now = stamp_of(r["path"])
            if now != r.get("stamp"):
                base = base_of(r["path"])
                r["old"] = fingerprint(r["path"], base, changed(r["path"], base), r.get("prose")) != r.get("print")
                r["stamp"] = now
                save(file, r)
        out[r["path"]] = {**r, "running": system.held(file[:-5] + ".run")}
    return out


def place(path, folder, at, files=None):
    """{file, line} in the worktree for what a test program calls a place, or {} when there is no such file in it. `files`: all of its files."""
    m = re.match(r"(.+?)(?::(\d{1,9}))?$", system.tidy((at or "").replace("file://", "")))
    if not m or "\0" in m[1]:
        return {}
    file, line = m[1], int(m[2]) if m[2] else None
    root = system.tidy(os.path.realpath(path))

    def inside(full):
        full = system.tidy(os.path.realpath(full))
        return {"file": full[len(root) + 1:], "line": line} if os.path.isfile(full) and full.startswith(root + "/") else {}
    found = inside(os.path.join(root, folder, file)) or inside(os.path.join(root, file))
    if found or "/" in file:
        return found
    # Go, Java and others only say the name
    all_ = git(path, "ls-files", "-co", "--exclude-standard", "-z").split("\0") if files is None else files
    like = [f for f in all_ if f.rsplit("/", 1)[-1] == file and (not folder or f.startswith(folder + "/"))]
    return inside(os.path.join(root, like[0])) if len(like) == 1 else {}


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
    from reports import counts, hint, plain, read
    from suites import KINDS, SLOT, endings, fill, kind_of, plan
    repo = repo_of(cfg, path)
    suites = [{**s, "kind": kind_of(s["command"]), "by": short(s["folder"], s["command"])} for s in commands(cfg, repo["path"])]
    suites.sort(key=lambda s: KINDS.index(s["kind"]))
    if not suites:
        raise SystemExit("Say first how this project is checked")
    result, log, mark, stop, part = files_of(state_dir, path)
    held = system.hold(mark, 0.5)
    if held is None:
        raise SystemExit("It is being checked already")
    if os.path.exists(stop):
        os.remove(stop)
    began, base, prose = time.time(), base_of(path), any(s["kind"] == "own" for s in suites)
    before = changed(path, base)
    out = {"path": path, "at": int(began * 1000), "all": bool(all_), "stamp": stamp_of(path), "base": base, "prose": prose, "print": fingerprint(path, base, before, prose),
           "failures": [], "passed": None, "failed": None, "alone": [], "ran": [], "elsewhere": 0, "others": [], "seen": {}, "untested": [], "more": 0, "state": "none"}
    last = load(result, None) or {}
    known = last.get("known") or {} if last.get("base") == base else {}
    took = {(r["folder"], r["kind"]): r["seconds"] for r in last.get("ran") or [] if r.get("seconds") and r.get("kind")}
    # As long as not everything passed, what got fixed on the way stays in sight.
    was = [{"kind": "tests", **f} for f in (last.get("failures") or []) + ([{**f, "was": "fixed"} for f in last.get("fixed") or []] if last.get("state") != "passed" else [])]
    mine, new = {f for f, _ in before}, differing(path, base, "--diff-filter=A")
    everything = [f for f in git(path, "ls-files", "-co", "--exclude-standard", "-z").split("\0") if f]
    env = {**os.environ, "CI": "true", "NO_COLOR": "1", "FORCE_COLOR": "0", **values(path, repo["path"], ports(state_dir, [w["path"] for w in repo["worktrees"]])[path])}
    codes, through = [], set()  # the suites that ran to their end, and whose output could be read

    still, spots = set(), {}
    # What counted as this branch's stays so, also when main was merged and the first look is another one.
    ours = {same(f) for f in last.get("failures") or [] if f.get("by") and not f.get("all")}

    def spot(folder, at):
        if (folder, at) not in spots:
            spots[folder, at] = place(path, folder, at, everything)
        return spots[folder, at]

    def looked(f):
        """Did what had found it look there again? It did when it was about all files, about this one, or about all those of the last time and maybe more."""
        if not f.get("by"):  # from a version that didn't say
            return f["kind"] in {s["kind"] for s in suites if s["by"] in through}
        now, then = out["seen"].get(f["by"]), (last.get("seen") or {}).get(f["by"])
        return f["by"] in through and (now == "*" or f.get("file") in now or (isinstance(then, list) and set(then) <= set(now)))

    def so_far():
        """What was broken before. What isn't anymore is fixed, if somebody looked."""
        return [{**f, "was": "fixed"} if f.get("was") == "fixed" or looked(f) else f for f in was if same(f) not in still]

    def told():
        return {**out, "failures": out["failures"][:MOST], "more": out["more"] + max(0, len(out["failures"]) - MOST)}
    with open(os.open(log, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as to:
        for suite in suites:
            what = {"files": [], "changed": [], "alone": []} if all_ else plan(suite, before, everything)
            cwd = os.path.join(path, suite["folder"])
            if what is None or not os.path.isdir(cwd):
                continue
            command = fill(suite["command"], what["files"], what["changed"])
            kind, since = suite["kind"], time.time()
            save(part, {**told(), "before": so_far(), "now": {"kind": kind, "at": int(since * 1000), "about": took.get((suite["folder"], kind))}})
            to.write(f"$ {suite['folder'] + ': ' if suite['folder'] else ''}{command}\n".encode())
            to.flush()
            start = to.tell()
            code = launch(command, cwd, env, to, stop)
            to.seek(0, 2)
            with open(log, "rb") as said:
                said.seek(max(start, os.path.getsize(log) - KEEP))
                text = plain(said.read().decode("utf-8", "replace"))
            to.write(b"\n")
            to.flush()
            codes.append(code)
            got = read(text, endings(suite["command"]), kind)
            if code == 0 and kind != "tests":
                got["failures"] = []  # it says itself that nothing is wrong: these are only warnings
            # Only what is named after the files leaves some without a test: the others find out for themselves, or run everything.
            if re.search(r"\$\{?(?:FILES|MODULES)", suite["command"]) and what["files"]:
                out["alone"] += [os.path.join(suite["folder"], f) for f in what["alone"]]
            if kind == "tests":
                out["untested"] += [f for f in (system.tidy(os.path.join(suite["folder"], f)) for f in what["alone"]) if f in new and not DULL.search(f)]
                for key in ("passed", "failed"):
                    if got[key] is not None:
                        out[key] = (out[key] or 0) + got[key]
                if len(got["failures"]) == MOST:  # it reads no more than these
                    out["more"] += max(0, (got["failed"] or 0) - MOST)
            found = [{"kind": kind, "by": suite["by"], "name": f["name"], "message": f["message"], "rule": f.get("rule"), **spot(suite["folder"], f["at"]), **({"all": True} if all_ else {})} for f in got["failures"]]
            # Without any file for them, its places for files say something for all of them, like `.`
            about = [system.tidy(os.path.join(suite["folder"], f)) for f in what["files"] + what["changed"]] if SLOT.search(suite["command"]) else []
            about = sorted(about) or "*"
            # A type check looks at all files. What is wrong in those that the branch didn't touch was often there before: it counts apart. But what comes up there after the
            # first look is new, like the callers of something that you changed.
            first, apart = known.get(suite["by"]), not all_ and kind in ("types", "lint")
            had = set(first["had"]) if first and first["files"] == about and first["had"] is not None else None

            def elsewhere(f):
                if not apart or not f.get("file") or f["file"] in mine:
                    return False
                return short(*same(f)) in had if had is not None else same(f) not in ours
            if isinstance(code, int) and (code == 0 or found):
                through.add(suite["by"])
                out["seen"][suite["by"]] = about
                if apart and had is None:
                    all_had = {short(*same(f)) for f in found if not (f.get("file") not in mine and same(f) in ours)} | set((first or {}).get("had") or [])
                    known[suite["by"]] = {"files": about, "had": sorted(all_had) if len(all_had) <= OLD else None}
            still |= {same(f) for f in found}
            there_ = {(*same(f), f.get("line")) for f in out["failures"] + out["others"]}  # two suites may look at the same files
            other, here = [], []
            for f in found:
                if (*same(f), f.get("line")) not in there_:
                    (other if elsewhere(f) else here).append(f)
            found = here
            out["elsewhere"] += len(other)
            out["others"] += other[:MOST - len(out["others"])]
            out["failures"] += found
            fine = code == 0 or bool(got["failures"] and not found and isinstance(code, int) and not (kind in ("types", "lint") and counts(text)[1]))
            ran = {"folder": suite["folder"], "kind": kind, "by": suite["by"], "command": command[:400], "found": len(found), "others": len(other), "ok": fine, "seconds": round(time.time() - since, 1)}
            if code == "stopped":
                ran["stopped"] = True
            elif not fine:
                ran["hint"] = hint(text)
                if code == "late" or not found:
                    ran["late"] = code == "late"
                    ran["last"] = "\n".join(text.strip().split("\n")[-25:])[-3000:] or "It ended with an error, and said nothing."
            out["ran"].append(ran)
            if code == "stopped":
                break
    out["state"] = "stopped" if "stopped" in codes else "late" if "late" in codes else "none" if not codes else "passed" if all(r["ok"] for r in out["ran"]) else "failed"
    out["seconds"] = round(time.time() - began, 1)
    past = so_far()
    out["fixed"] = [f for f in past if f.get("was") == "fixed"][:MOST]
    if out["state"] in ("stopped", "late"):  # what it didn't get to is as it was
        out["failures"] += [f for f in past if f.get("was") != "fixed"]
        out["seen"] = {**(last.get("seen") or {}), **out["seen"]}
    out["untested"] = list(dict.fromkeys(out["untested"]))[:20]
    out["alone"] = list(dict.fromkeys(out["alone"]))[:20]
    save(result, {**told(), "known": known, "old": False})
    for file in (part, stop):
        if os.path.exists(file):
            os.remove(file)
    os.close(held)
    return state(state_dir, path)[path]


def output(state_dir, path):
    """{text}: the end of what the last run printed."""
    from reports import plain
    try:
        with open(files_of(state_dir, path)[1], "rb") as said:
            said.seek(max(0, os.fstat(said.fileno()).st_size - 60000))
            return {"text": plain(said.read().decode("utf-8", "replace"))[-20000:]}
    except OSError:
        return {"text": ""}


def ask_stop(state_dir, path):
    _, _, mark, stop, _ = files_of(state_dir, path)
    if system.held(mark):
        Path(stop).write_text("", encoding="utf-8")
    return {}


def suggest(cfg, path):
    from suites import kind_of, suggest as found
    repo = repo_of(cfg, path)
    return {"now": [{**s, "kind": kind_of(s["command"])} for s in commands(cfg, repo["path"])], "options": found(path)}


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
        else run(cfg, state_dir, *rest) if mode == "run" else ask_stop(state_dir, *rest) if mode == "stop" else output(state_dir, *rest)))


if __name__ == "__main__":
    main()
