"""Which version of BranchCanopy this is, what is new, and how to get it: from its own repository on GitHub, over https, and only when you click.

state [quiet]    prints {now, main, tip, newer, fresh, stops, tries, going, looked, error}, see `state`. With "quiet" it first asks GitHub for what is new
                 if that is a day ago. With "ask" it always does
to <branch> [commit]  installs that branch, "main" for the usual one, as it was with that commit. It starts by itself in the background, since Herdr reloads
                 BranchCanopy while the files change
seen             the news were shown

canopy-data/update/ has code/ (a clone), now/ and before/ (what the installer copied, with a version.json: see install.py)."""
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

import system
from base import load, save, sh

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
PLACE = os.path.join(HOME, "canopy-data", "update")
SOURCE = "https://github.com/jonathanvanduyne/BranchCanopy.git"
MAIN, DAILY, AGAIN = "main", 20 * 3600, 3000  # seconds until it asks again, and after it couldn't reach GitHub
KINDS = ("New", "Better", "Fixed")
ORIGIN, NAME = "refs/remotes/origin/", r"[\w./+@#-]{1,200}"
LARGEST, LONGEST, MOST = 200_000, 600, 40  # a branch may have anything in its notes: letters of all of them, letters of one, and things at one stop
OWN = 50_000_000  # main's own may grow
BLANK = "\u115f\u1160\u2800\u3164\uffa0"  # letters that show as nothing


def at(*parts):
    return os.path.join(PLACE, *parts)


def git(*args, timeout=120, **more):
    quiet = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1"}
    return sh(["git", "-C", at("code"), "-c", f"core.hooksPath={os.devnull}", "-c", "log.showSignature=false", *args], timeout=timeout, env=quiet, **more).strip()


def fetch():
    """Everything that the repository has. Forks aren't part of it, so nobody else's code gets here."""
    os.makedirs(at("code"), exist_ok=True, mode=0o700)
    if not os.path.isdir(at("code", ".git")):
        git("init", "-q")
    git("fetch", "-q", "--prune", "--no-tags", SOURCE, f"+refs/heads/*:{ORIGIN}*", timeout=240)
    try:
        found = {}
        for line in git("ls-remote", SOURCE, "refs/pull/*/head", timeout=20).split("\n"):
            sha, _, ref = line.partition("\t")
            found.setdefault(sha, []).append(int(ref.split("/")[2]))
        save(at("pulls.json"), {sha: numbers[0] for sha, numbers in found.items() if len(numbers) == 1})  # a fork's can have the same commit
    except (RuntimeError, ValueError, IndexError, OSError, subprocess.TimeoutExpired):
        pass  # then a branch shows without its number


def commit(branch):
    """The newest commit of a branch, or None if there is no such branch."""
    try:
        return git("rev-parse", "--verify", "-q", f"{ORIGIN}{branch}^{{commit}}") or None
    except (RuntimeError, OSError):
        return None


# --- the release notes ---------------------------------------------------------------


def notes(text):
    """[{date, items: [{kind, title, text, named}]}] from CHANGELOG.md, the newest first. A line that isn't written as it should be doesn't stop the others."""
    days, kind = [], None
    for line in re.split(r"\r?\n", text or ""):
        line = line[:4 * LONGEST]
        if line.startswith("## "):
            days.append({"date": line[3:].strip()[:60], "items": []})
            kind = None
        elif line.startswith("### "):
            kind = line[4:].strip()
        elif line.startswith("- ") and days and kind in KINDS:
            bold = re.match(r"\*\*(.+?)\*\*,?\s*(.*)", line[2:].strip())
            title, more = (bold[1].strip(), bold[2].strip()) if bold else (line[2:].strip(), "")
            if not re.search(r"\w", plain(title)):
                continue
            days[-1]["items"].append({"kind": kind, "title": plain(title), "text": plain(more[:1].upper() + more[1:]), "named": bool(bold)})
        elif line.startswith("  ") and line.strip() and days and days[-1]["items"]:
            last = days[-1]["items"][-1]
            to = "text" if last["text"] else "title"
            last[to] = f"{last[to]} {plain(line.strip())}"[:LONGEST]
    return [d for d in days if d["items"]]


def plain(text):
    """Only words: without the marks, and without letters that nobody sees, which can turn a line around."""
    seen = "".join(c for c in text if c == "\u200d" or (unicodedata.category(c) not in ("Cc", "Cf", "Zl", "Zp") and c not in BLANK))
    marks, out = 0, []
    for c in seen:  # piles of accents reach over the lines above
        marks = marks + 1 if unicodedata.category(c) in ("Mn", "Me") and c != "\ufe0f" else marks if c == "\u200d" else 0
        out += [c] if marks < 3 else []
    seen = "".join(out)
    return re.sub(r"\[([^\[\]]*)\]\([^()]*\)", r"\1", seen).replace("`", "").replace("**", "")[:LONGEST]


def news(new, old):
    """What is in the new notes and not in the old ones."""
    had = {i["title"] for d in notes(old) for i in d["items"]}
    return [i for d in notes(new) for i in d["items"] if i["title"] not in had]


# --- the timeline --------------------------------------------------------------------


def stop(items, **about):
    """What came at once, as one stop: the first with its title and its text, and the rest below it. One without a name has its first sentence as the title."""
    first, rest = items[0], items[1:]
    title, text = (first["title"], first["text"]) if first["named"] else ([*re.split(r"(?<=[.!?])\s+", first["title"], maxsplit=1), ""][:2])
    return {"kind": first["kind"], "key": first["title"], "title": title.rstrip("."), "text": text, "more": rest[:MOST], **about}


UNKNOWN = {"sha": None, "at": None, "pr": None, "can": False}


def grouped(items, **about):
    """One stop for each that has a name of its own. The small ones are below the first."""
    named, small = [i for i in items if i["named"]], [i for i in items if not i["named"]]
    return [stop([*named[:1], *small], **about), *(stop([i], **{**about, **UNKNOWN}) for i in named[1:])]


def files(names, largest=LARGEST):
    """{name: text} of many files like "<commit>:CHANGELOG.md", with one git for all of them. What isn't there, or is larger than that, is left out."""
    asked = "".join(f"{name} {name}\n" for name in names)
    sizes = dict(line.split(" ", 1)[::-1] for line in git("cat-file", "--batch-check=%(objectsize) %(rest)", input=asked).split("\n") if re.match(r"\d+ ", line))
    fits = [name for name in names if int(sizes.get(name, largest)) < largest]
    between = secrets.token_hex(16)  # nobody can write that into a file
    parts = git("cat-file", f"--batch={between} %(rest)", input="".join(f"{name} {name}\n" for name in fits)).split(f"{between} ")[1:]
    return {name: text for name, _, text in (part.partition("\n") for part in parts)}


def origins():
    """{(day, title): {sha, at, pr, can}}: the commit that brought it to main. A later one that only corrects the words doesn't count."""
    rows = [line.split("\t", 2) for line in git("log", "--first-parent", "-n", "300", "--format=%H%x09%ct%x09%s", ORIGIN + MAIN, "--", "CHANGELOG.md").split("\n") if line]
    texts = files([f"{sha}:CHANGELOG.md" for sha, *_ in rows], OWN)
    # Only one that can update itself has a way back.
    able = git("cat-file", "--batch-check=ok %(rest)", input="".join(f"{sha}:mod/update.py {sha}\n" for sha, *_ in rows)).split("\n")
    found = {}
    for sha, when, words in reversed(rows):
        number = re.search(r"\(#(\d+)\)\s*$", words)
        about = {"sha": sha, "at": int(when), "pr": int(number[1]) if number else None, "can": f"ok {sha}" in able}
        for day in notes(texts.get(f"{sha}:CHANGELOG.md")):
            for item in day["items"]:
                found.setdefault((day["date"], item["title"]), about)
    return found


def timeline(text, where):
    """Everything that main has, the newest first: [stop]. `where`: see `origins`, or {} when only the notes are known."""
    out, seen, oldest = [], set(), float("inf")
    for day in notes(text):
        by = {}
        for item in day["items"]:
            about = where.get((day["date"], item["title"]), UNKNOWN)
            by.setdefault(about["sha"], (about, []))[1].append(item)
        for about, items in sorted(by.values(), key=lambda e: -(e[0]["at"] or 0)):
            # One commit is one version, also when it wrote about several days. And one that is newer than what stands above it only changed an old line.
            if about["sha"] in seen or (about["at"] or 0) > oldest:
                about = UNKNOWN
            else:
                seen.add(about["sha"])
                oldest = about["at"] or oldest
            out += grouped(items, day=day["date"], **about)
    return out


def tries(known):
    """What isn't in main yet: the branches that say something new in the release notes. `known`: the titles that main has, or ever had in other words."""
    numbers, rows = load(at("pulls.json"), {}), []
    merged = {int(n) for n in re.findall(r"\(#(\d+)\)$", git("log", "--first-parent", "-n", "1000", "--format=%s", ORIGIN + MAIN), re.M)}
    for line in git("for-each-ref", "--sort=-committerdate", "--count=60", f"--no-merged={ORIGIN}{MAIN}", "--format=%(refname:lstrip=3)%09%(objectname)%09%(committerdate:unix)%09", ORIGIN).split("\n"):
        name, sha, when, *_ = [*line.split("\t"), "", "", ""]
        if name not in (MAIN, "HEAD") and re.fullmatch(NAME, name, re.A) and numbers.get(sha) not in merged:
            rows.append((name, sha, min(int(when), int(time.time())) if when.isdigit() else None))
    texts, out = files([f"{sha}:{file}" for _, sha, _ in rows for file in ("CHANGELOG.md", "mod/update.py")]), []
    for name, sha, when in rows:
        new = [i for d in notes(texts.get(f"{sha}:CHANGELOG.md")) for i in d["items"] if i["title"] not in known]
        if new:
            out.append(stop(sorted(new, key=lambda i: not i["named"]), branch=name, sha=sha, at=when, pr=numbers.get(sha), can=f"{sha}:mod/update.py" in texts))
    return out


def drawn():
    """{stops, tries} as GitHub had them last. Worked out once for what was fetched, and by this very version: another one may draw it differently."""
    mark = hashlib.sha256((git("for-each-ref", "--format=%(objectname)%(refname)", ORIGIN) + read("pulls.json")).encode() + Path(__file__).read_bytes()).hexdigest()
    kept = load(at("timeline.json"), None)
    if isinstance(kept, dict) and kept.get("mark") == mark:
        return kept
    name = f"{ORIGIN}{MAIN}:CHANGELOG.md"
    text, where = files([name], OWN).get(name, ""), origins()
    kept = {"mark": mark, "stops": timeline(text, where), "tries": tries({title for _, title in where})}
    save(at("timeline.json"), kept)
    return kept


def read(*parts):
    try:
        return Path(at(*parts)).read_text(encoding="utf-8")
    except (OSError, ValueError):
        return ""


# --- what there is --------------------------------------------------------------------


def going():
    """The update that runs, or how the last one ended: {to, sha, state: "running", "done" or "failed", at, error}."""
    now = load(at("going.json"), None)
    if now and now.get("state") == "running" and time.time() - now.get("at", 0) > 5 and not system.held(at("lock")):
        return {**now, "state": "failed", "error": "it was cut off. Try it again"}
    return now


def state(ask=None):
    looked, error = load(at("looked.json"), {}), None
    if ask == "ask" or (ask == "quiet" and time.time() - looked.get("at", 0) > DAILY and time.time() - looked.get("tried", 0) > AGAIN):
        began = time.time()
        held = system.hold(at("asking"), 60)  # two at once would be in each other's way
        looked = load(at("looked.json"), {})
        if held is None:
            looked = {**looked, "error": "Still asking GitHub"}
        elif not began <= looked.get("at", 0) <= time.time():  # or somebody else found out while this one waited
            try:
                fetch()
            except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:
                error = "Couldn't reach GitHub" if "resolve" in str(e) or isinstance(e, subprocess.TimeoutExpired) else f"Couldn't ask GitHub: {e}"
            looked = {"at": looked.get("at", 0) if error else time.time(), "tried": time.time(), "error": error}
            save(at("looked.json"), looked)
        if held is not None:
            os.close(held)
    now, there = load(at("now", "version.json"), {}), read("now", "CHANGELOG.md")
    main = commit(MAIN) if os.path.isdir(at("code", ".git")) else None
    ours = now.get("branch") or MAIN
    tip = commit(ours) if main and re.fullmatch(NAME, ours, re.A) else None  # while you try out a branch, that one may get newer too
    try:
        line = drawn() if main else None
    except (RuntimeError, ValueError, OSError, subprocess.TimeoutExpired) as e:
        line = None  # an update matters more than what is drawn about it
        print(f"The timeline: {e}", file=sys.stderr)
    line = line or {"stops": timeline(there, {}), "tries": []}
    had = {(day["date"], i["title"]) for day in notes(there) for i in day["items"]}
    return {"now": now, "going": going(), "looked": looked.get("at"), "error": looked.get("error"), "main": main, "tip": tip,
            "newer": bool(tip) and tip != now.get("sha") and not inside(tip, now.get("sha")),
            "stops": [{**s, "had": (s["day"], s["key"]) in had} for s in line["stops"]], "tries": line["tries"],
            "fresh": news(there, read("before", "CHANGELOG.md")) if os.path.isdir(at("before")) and load(at("seen.json"), {}).get("installed") != now.get("installed") else []}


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
    try:
        fetch()
    except (RuntimeError, OSError, subprocess.TimeoutExpired):
        if not sha or not inside(sha, commit(to)):
            raise  # else it is here already: then the way back works without the internet, too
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
        save(at("going.json"), {"to": to, "sha": sha, "state": "running", "at": time.time()})
        try:
            bring(to, sha)
            save(at("going.json"), {"to": to, "sha": sha, "state": "done", "at": time.time()})
        except Exception as e:
            save(at("going.json"), {"to": to, "sha": sha, "state": "failed", "at": time.time(), "error": str(e)[:400]})
    finally:
        os.close(lock)


def start(to, sha=None):
    if to.startswith("-") or not re.fullmatch(NAME, to, re.A) or ".." in to:
        raise RuntimeError("That isn't a branch")
    if sha and not re.fullmatch(r"[0-9a-f]{40,64}", sha):
        raise RuntimeError("That isn't a commit")
    save(at("going.json"), {"to": to, "sha": sha, "state": "running", "at": time.time()})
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
