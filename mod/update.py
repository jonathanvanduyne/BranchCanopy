"""Which version of BranchCanopy this is, what is new, and how to get it: from its own repository on GitHub, over https, and only when you click.

state [quiet]    prints {now, before, main, newer, news, fresh, notes, branches, going, looked, error}, see `state`. With "quiet" it first asks GitHub for
                 what is new if that is a day ago. With "ask" it always does
to <branch> [commit]  installs that branch, "main" for the usual one, as it was with that commit, or "before" for the version you had before the last update. It starts by itself
                 in the background, since Herdr reloads BranchCanopy while the files change
seen             the news were shown

canopy-data/update/ has code/ (a clone), now/ and before/ (what the installer copied, with a version.json: see install.py)."""
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import system
from base import load, save, sh

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
PLACE = os.path.join(HOME, "canopy-data", "update")
SOURCE = "https://github.com/jonathanvanduyne/BranchCanopy.git"
MAIN, DAILY, AGAIN = "main", 20 * 3600, 3000  # seconds until it asks again, and after it couldn't reach GitHub
KINDS = ("New", "Better", "Fixed")


def at(*parts):
    return os.path.join(PLACE, *parts)


def git(*args, timeout=120):
    quiet = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1"}
    return sh(["git", "-C", at("code"), "-c", f"core.hooksPath={os.devnull}", *args], timeout=timeout, env=quiet).strip()


def fetch():
    """Everything that the repository has. Forks aren't part of it, so nobody else's code gets here."""
    os.makedirs(at("code"), exist_ok=True, mode=0o700)
    if not os.path.isdir(at("code", ".git")):
        git("init", "-q")
    git("fetch", "-q", "--prune", "--no-tags", SOURCE, "+refs/heads/*:refs/remotes/origin/*", timeout=300)


def commit(branch):
    """The newest commit of a branch, or None if there is no such branch."""
    try:
        return git("rev-parse", "--verify", "-q", f"refs/remotes/origin/{branch}^{{commit}}") or None
    except (RuntimeError, OSError):
        return None


# --- the release notes ---------------------------------------------------------------


def notes(text):
    """[{date, items: [{kind, title, text}]}] from CHANGELOG.md, the newest first. A line that isn't written as it should be doesn't stop the others."""
    days, kind = [], None
    for line in (text or "").splitlines():
        if line.startswith("## "):
            days.append({"date": line[3:].strip()[:60], "items": []})
            kind = None
        elif line.startswith("### "):
            kind = line[4:].strip()
        elif line.startswith("- ") and days and kind in KINDS:
            bold = re.match(r"\*\*(.+?)\*\*,?\s*(.*)", line[2:].strip())
            title, more = (bold[1].strip(), bold[2].strip()) if bold else (line[2:].strip(), "")
            days[-1]["items"].append({"kind": kind, "title": plain(title), "text": plain(more[:1].upper() + more[1:])})
        elif line.startswith("  ") and line.strip() and days and days[-1]["items"]:
            last = days[-1]["items"][-1]
            last["text" if last["text"] else "title"] += " " + plain(line.strip())
    return [d for d in days if d["items"]]


def plain(text):
    return re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text).replace("`", "").replace("**", "")[:600]


def news(new, old):
    """What is in the new notes and not in the old ones."""
    had = {i["title"] for d in notes(old) for i in d["items"]}
    return [i for d in notes(new) for i in d["items"] if i["title"] not in had]


def read(*parts):
    try:
        return Path(at(*parts)).read_text(encoding="utf-8")
    except (OSError, ValueError):
        return ""


# --- what there is --------------------------------------------------------------------


def going():
    """The update that runs, or how the last one ended: {to, state: "running", "done" or "failed", at, error}."""
    now = load(at("going.json"), None)
    if now and now.get("state") == "running" and time.time() - now.get("at", 0) > 5 and not system.held(at("lock")):
        return {**now, "state": "failed", "error": "it was cut off. Try it again"}
    return now


def state(ask=None):
    looked, error = load(at("looked.json"), {}), None
    if ask == "ask" or (ask == "quiet" and time.time() - looked.get("at", 0) > DAILY and time.time() - looked.get("tried", 0) > AGAIN):
        try:
            fetch()
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:
            error = "Couldn't reach GitHub" if "resolve" in str(e) or isinstance(e, subprocess.TimeoutExpired) else f"Couldn't ask GitHub: {e}"
        looked = {"at": looked.get("at", 0) if error else time.time(), "tried": time.time(), "error": error}
        save(at("looked.json"), looked)
    now, before, there = load(at("now", "version.json"), {}), load(at("before", "version.json"), None), read("now", "CHANGELOG.md")
    out = {"now": now, "before": before, "going": going(), "looked": looked.get("at"), "error": looked.get("error"), "notes": notes(there), "newer": False, "news": [], "branches": [], "main": None, "tip": None,
           "fresh": news(there, read("before", "CHANGELOG.md")) if before and load(at("seen.json"), {}).get("installed") != now.get("installed") else []}
    follows = now.get("branch") or MAIN  # while you try out a branch, that one may get newer too
    if not os.path.isdir(at("code", ".git")):
        return out
    main, tip = commit(MAIN), commit(follows)
    out["main"], out["tip"] = main, tip
    if tip and tip != now.get("sha") and not inside(tip, now.get("sha")):
        out["newer"] = True
        out["news"] = news(git("show", f"{tip}:CHANGELOG.md") if has(tip, "CHANGELOG.md") else "", there)
    if main:
        lines = git("for-each-ref", "--sort=-committerdate", "--count=40", "--format=%(refname:lstrip=3)%09%(objectname)%09%(committerdate:unix)%09%(contents:subject)", "refs/remotes/origin").splitlines()
        rows = [l.split("\t", 3) for l in lines]
        out["branches"] = [{"name": n, "sha": sha, "at": int(t), "about": s[:200]} for n, sha, t, s in (r for r in rows if len(r) == 4) if n not in (MAIN, "HEAD")]
    return out


def has(commit, file):
    try:
        git("cat-file", "-e", f"{commit}:{file}")
        return True
    except RuntimeError:
        return False


def inside(old, new):
    """Is this commit already in the version you have? False if git here doesn't know that one: it is of your own making."""
    if not new:
        return False
    try:
        git("merge-base", "--is-ancestor", old, new)
        return True
    except RuntimeError:
        return False


# --- getting it -----------------------------------------------------------------------


def install(folder, *more):
    r = system.run([system.python(), os.path.join(folder, "install.py"), "--no-switch", *more], cwd=PLACE, timeout=300, env={**os.environ, "HERDR_APP_HOME": HOME, "PYTHONDONTWRITEBYTECODE": "1"})
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout).strip().split("\n")[-1] or "The installer failed")


def bring(to, sha=None):
    """Installs "before", or a branch as it was when you saw it: with the commit `sha`. If that fails, the version from before stays."""
    if to == "before":
        folder, more = at("before"), []
        if not os.path.isfile(os.path.join(folder, "install.py")):
            raise RuntimeError("there is no version before this one")
    else:
        folder, more = at("code"), ["--branch", to]
        fetch()
        tip = commit(to)
        if not tip:
            raise RuntimeError("that branch is gone")
        new = sha or tip
        if not inside(new, tip):
            raise RuntimeError("that branch was written anew since. Look at it again first")
        if not has(new, "mod/update.py"):
            raise RuntimeError("it is from before BranchCanopy could update itself, so there would be no way back. Merge main into it first")
        git("checkout", "-q", "--force", "--detach", new)
        git("clean", "-ffdxq")
        herdr = system.herdr()
        if herdr and system.run([herdr, "check", at("code", "mod")], timeout=120).returncode:
            raise RuntimeError("it has a mistake in it")
    try:
        install(folder, *more)
    except Exception:
        if os.path.isfile(at("now", "install.py")):
            install(at("now"))
        raise


def run(to, sha=None):
    lock = system.hold(at("lock"))
    if lock is None:
        return  # another one is at it
    try:
        save(at("going.json"), {"to": to, "state": "running", "at": time.time()})
        try:
            bring(to, sha)
            save(at("going.json"), {"to": to, "state": "done", "at": time.time()})
        except Exception as e:
            save(at("going.json"), {"to": to, "state": "failed", "at": time.time(), "error": str(e)[:400]})
    finally:
        os.close(lock)


def start(to, sha=None):
    if to != "before" and (to.startswith("-") or not re.fullmatch(r"[\w./+@#-]{1,200}", to) or ".." in to):
        raise RuntimeError("That isn't a branch")
    if sha and not re.fullmatch(r"[0-9a-f]{40,64}", sha):
        raise RuntimeError("That isn't a commit")
    save(at("going.json"), {"to": to, "state": "running", "at": time.time()})
    own = at("run.py")  # the installer replaces this file, and what it needs, while it runs
    os.makedirs(PLACE, exist_ok=True, mode=0o700)
    Path(own).write_text(f"import sys\nsys.dont_write_bytecode = True\nsys.path.insert(0, {os.path.dirname(os.path.abspath(__file__))!r})\nimport update\nupdate.run(*sys.argv[1:])\n", encoding="utf-8")
    system.launch([system.python(), own, to, *([sha] if sha else [])], PLACE)


def main():
    what, *rest = sys.argv[1:] or [""]
    if what == "state":
        print(json.dumps(state(rest[0] if rest else None)))
    elif what == "to" and rest:
        start(*rest[:2])
        print("null")
    elif what == "seen":
        save(at("seen.json"), {"installed": load(at("now", "version.json"), {}).get("installed")})
        print("null")
    else:
        raise SystemExit("Use it as: update.py state [quiet | ask] | to <branch | main | before> [commit] | seen")


if __name__ == "__main__":
    main()
