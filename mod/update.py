"""Which version of BranchCanopy this is, what is new, and how to get it: from its own repository on GitHub, over https, and only when you click.

state [quiet]    prints {now, main, tip, newer, news, fresh, stops, tries, going, looked, error}, see `state`. With "quiet" it first asks GitHub for what is new
                 if that is a day ago. With "ask" it always does
to <branch> [commit]  installs that branch, "main" for the usual one, as it was with that commit. It starts by itself in the background, since Herdr reloads
                 BranchCanopy while the files change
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
    try:
        ends = (line.split("\t") for line in git("ls-remote", SOURCE, "refs/pull/*/head").splitlines())
        save(at("pulls.json"), {sha: int(ref.split("/")[2]) for sha, ref in ends})
    except (RuntimeError, ValueError):
        pass  # then a branch shows without its number


def commit(branch):
    """The newest commit of a branch, or None if there is no such branch."""
    try:
        return git("rev-parse", "--verify", "-q", f"refs/remotes/origin/{branch}^{{commit}}") or None
    except (RuntimeError, OSError):
        return None


# --- the release notes ---------------------------------------------------------------


def notes(text):
    """[{date, items: [{kind, title, text, named, line}]}] from CHANGELOG.md, the newest first. A line that isn't written as it should be doesn't stop the others."""
    days, kind = [], None
    for n, line in enumerate((text or "").splitlines(), 1):
        if line.startswith("## "):
            days.append({"date": line[3:].strip()[:60], "items": []})
            kind = None
        elif line.startswith("### "):
            kind = line[4:].strip()
        elif line.startswith("- ") and days and kind in KINDS:
            bold = re.match(r"\*\*(.+?)\*\*,?\s*(.*)", line[2:].strip())
            title, more = (bold[1].strip(), bold[2].strip()) if bold else (line[2:].strip(), "")
            days[-1]["items"].append({"kind": kind, "title": plain(title), "text": plain(more[:1].upper() + more[1:]), "named": bool(bold), "line": n})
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


def told(ref):
    """The release notes as they are in this commit or branch."""
    try:
        return git("show", f"{ref}:CHANGELOG.md")
    except RuntimeError:
        return ""


# --- the timeline --------------------------------------------------------------------


def stop(items, **about):
    """What came at once, as one stop: the first with its title and its first sentence, and the rest below it."""
    first, rest = items[0], items[1:]
    title, text = (first["title"], first["text"]) if first["named"] else ([*re.split(r"(?<=[.!?])\s+", first["title"], maxsplit=1), ""][:2])
    return {"kind": first["kind"], "key": first["title"], "title": title.rstrip("."), "text": text, "more": rest, **about}


UNKNOWN = {"sha": None, "at": None, "pr": None, "can": False}


def grouped(items, **about):
    """One stop for each that has a name of its own. The small ones are below the first."""
    named, small = [i for i in items if i["named"]], [i for i in items if not i["named"]]
    if not named:
        return [stop(small, **about)] if small else []
    return [stop([named[0], *small], **about), *(stop([i], **{**about, **UNKNOWN}) for i in named[1:])]


def origins():
    """{line of CHANGELOG.md on main: {sha, at, pr}}: the commit that brought it."""
    found, commits, sha, line = {}, {}, "", 0
    for text in git("blame", "--line-porcelain", f"refs/remotes/origin/{MAIN}", "--", "CHANGELOG.md").splitlines():
        head = re.match(r"([0-9a-f]{40,64}) \d+ (\d+)", text)
        if head:
            sha, line = head[1], int(head[2])
            found[line] = commits.setdefault(sha, {"sha": sha, "at": 0, "pr": None})
        elif text.startswith("committer-time "):
            commits[sha]["at"] = int(text.split()[1])
        elif text.startswith("summary "):
            number = re.search(r"\(#(\d+)\)\s*$", text)
            commits[sha]["pr"] = int(number[1]) if number else None
    return found


def timeline(text, where):
    """Everything that main has, the newest first: [stop]. `where`: see `origins`, or {} when only the notes are known."""
    out, seen = [], set()
    for day in notes(text):
        by = {}
        for item in day["items"]:
            by.setdefault((where.get(item["line"]) or {}).get("sha"), []).append(item)
        for sha, items in sorted(by.items(), key=lambda e: -(where.get(e[1][0]["line"]) or {}).get("at", 0)):
            about = UNKNOWN
            if sha and sha not in seen:  # one commit is one version, also when it wrote about several days
                seen.add(sha)
                about = {**where[items[0]["line"]], "can": has(sha, "mod/update.py")}  # only one that can update itself has a way back
            out += grouped(items, day=day["date"], **about)
    return out


def tries(text):
    """What isn't in main yet: the branches that say something new in the release notes. One that was merged says nothing that main doesn't."""
    numbers, out = load(at("pulls.json"), {}), []
    for line in git("for-each-ref", "--sort=-committerdate", "--count=60", "--format=%(refname:lstrip=3)%09%(objectname)%09%(committerdate:unix)", "refs/remotes/origin").splitlines():
        name, sha, when = line.split("\t")
        new = news(told(sha), text) if name not in (MAIN, "HEAD") else []
        if new:
            named = sorted(new, key=lambda i: not i["named"])
            out.append(stop(named, branch=name, sha=sha, at=int(when), pr=numbers.get(sha), can=has(sha, "mod/update.py")))
    return out


def drawn():
    """{stops, tries} as GitHub had them last. Worked out once for what was fetched, since it asks git about every branch."""
    mark = git("for-each-ref", "--format=%(objectname)%(refname)", "refs/remotes/origin")
    kept = load(at("timeline.json"), {})
    if kept.get("mark") != mark or kept.get("as") != 1:
        text = told(f"refs/remotes/origin/{MAIN}")
        kept = {"mark": mark, "as": 1, "stops": timeline(text, origins() if text else {}), "tries": tries(text)}
        save(at("timeline.json"), kept)
    return kept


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
    now, there = load(at("now", "version.json"), {}), read("now", "CHANGELOG.md")
    out = {"now": now, "going": going(), "looked": looked.get("at"), "error": looked.get("error"), "newer": False, "news": [], "main": None, "tip": None, "stops": timeline(there, {}), "tries": [],
           "fresh": news(there, read("before", "CHANGELOG.md")) if os.path.isdir(at("before")) and load(at("seen.json"), {}).get("installed") != now.get("installed") else []}
    follows = now.get("branch") or MAIN  # while you try out a branch, that one may get newer too
    main, tip = (commit(MAIN), commit(follows)) if os.path.isdir(at("code", ".git")) else (None, None)
    if main:
        out["main"], out["tip"] = main, tip
        out.update({k: v for k, v in drawn().items() if k in ("stops", "tries")})
        if tip and tip != now.get("sha") and not inside(tip, now.get("sha")):
            out["newer"] = True
            out["news"] = news(told(tip), there)
    had = {i["title"] for d in notes(there) for i in d["items"]}
    out["stops"] = [{**s, "had": s["key"] in had} for s in out["stops"]]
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
    """Installs a branch as it was when you saw it: with the commit `sha`. If that fails, your version stays."""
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
        install(at("code"), "--branch", to)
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
    if to.startswith("-") or not re.fullmatch(r"[\w./+@#-]{1,200}", to) or ".." in to:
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
        raise SystemExit("Use it as: update.py state [quiet | ask] | to <branch | main> [commit] | seen")


if __name__ == "__main__":
    main()
