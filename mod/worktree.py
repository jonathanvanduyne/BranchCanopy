#!/usr/bin/env python3
"""BranchCanopy's new worktrees. Each call prints one JSON object.

worktree.py ticket <config.json> <text> <repo>   {key, title, branch}: the ticket in a pasted link, key or text, and a branch name for it
worktree.py bases <config.json> <repo>           {default, branches: [{name, local}]}: what a new branch can start from, the last changed first
worktree.py mine <config.json> <repo> [claude]   {tickets: [{key, title, status, branch}], ask}: your open tickets. `ask`: only Claude can read them, which
                                                 costs usage, so nothing was looked up without `claude`
worktree.py create <config.json> <repo> <branch> {path, error, behind}: the branch in its own worktree. A new branch starts at the
                                                 latest default branch, or at another one with `from:<branch>`, and is
                                                 pushed, unless `local` follows; one that exists gets
                                                 what is new on the remote. `behind` says so when that isn't possible,
                                                 and `error` why a push failed. With `id:<id>` it stops when that id is in
                                                 canopy-data/cancel: then it takes back what it did, and says {cancelled, left}.
worktree.py undo <config.json> <repo> <branch> <undo>
                                                 {left}: takes back what a create did, from its answer's `undo`. `left`: what couldn't be
worktree.py inspect <config.json> <repo> <path>  what removing that worktree would take with it, and `seen`, which stands for that state
worktree.py remove <config.json> <repo> <path> <seen> <discard 0|1> <drop branch 0|1>
                                                 {branch_deleted, stashed}. Does nothing if the state is no longer the one in `seen`.
                                                 The main checkout can't go: it is switched to the default branch, its changes stashed.
The branch on the code host is never touched by a removal. Running create again after a failed push picks up where it stopped. Python 3.9 stdlib only.
"""
import hashlib
import itertools
import json
import os
import re
import subprocess
import sys
import unicodedata
from functools import partial
from pathlib import Path

sys.dont_write_bytecode = True
import boards
import issues
import settings
import status
import system
from base import load, sh

os.environ["GIT_TERMINAL_PROMPT"] = "0"  # nobody sees a prompt here: fail and say why
SMALL = set("a an and are as at be by can for from has in into is it not of on or so that the their then this to we when with should add update fix make".split())


def words_of(title):
    """The first three telling words of a title, for a branch name."""
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower().replace("'", "")
    words = re.findall(r"[a-z0-9]+", text)
    return "-".join(([w for w in words if w not in SMALL] or words)[:3])[:40].strip("-")


def branch_for(key, title):
    return "-".join(filter(None, [settings.short(key), words_of(title)]))  # an issue is only its number in a branch


def title_of(cfg, key):
    """The ticket's title, from where the tickets live."""
    return status.TICKETS[settings.tracker(cfg)].title(cfg, key)


def key_in(cfg, text, repo):
    kind = settings.tracker(cfg)
    if kind not in ("github", "azure"):
        key = next(iter(status.tickets_of(text, cfg, {"path": repo})), None)
        pasted, home = re.search(r"https?://([\w.-]+)/(?:browse|jira)/", text), settings.host_name(settings.site_and_key(cfg, key)[0]) if key else ""
        if pasted and home != pasted.group(1).lower() and pasted.group(1).lower() in map(settings.host_name, [settings.common_site(cfg), *settings.own_sites(cfg).values()]):
            raise RuntimeError(f"That ticket is on {pasted.group(1)}, and this repository's are on {home or 'no site yet'}")
        return key
    if kind == "azure":
        org, n = boards.pasted(text)
        board = boards.board_of(cfg, status.place_of(repo)) if n else None
        if n and not board:
            raise RuntimeError("Which Azure DevOps project are your work items in? Set it in BranchCanopy's setup")
        if org and org.lower() != board.split("/")[0].lower():
            raise RuntimeError(f"That work item is in {org}, and this repository's are in {board}")
        return f"{board}#{n}" if n else None
    slug, n = issues.pasted(text)
    home = status.place_of(repo)
    if not n or home["host"] != "github":
        return None
    if slug and slug.lower() != home["slug"].lower():
        raise RuntimeError(f"That issue is in {slug}, and this repository is {home['slug']}")
    return f"{home['slug']}#{n}"


def ticket(cfg, text, repo=None):
    key = key_in(cfg, text, repo)
    rest = re.sub(r"https?://\S+", " ", text)
    line = next((l.strip(" :-–\t") for l in re.sub(rf"(?:\bAB)?#?{re.escape(settings.short(key))}\b" if key else "\0", " ", rest).split("\n") if re.search(r"\w", l)), "")
    title, error = "", None
    if key:
        try:
            title = title_of(cfg, key)
        except Exception as e:
            error = str(e)
    title = title or line[:200]
    return {"key": key, "title": title, "branch": branch_for(key, title), "error": error if not title else None}


def mine(cfg, repo, how=None):
    """Your open tickets, each with the branch that a worktree for it would get."""
    service = status.TICKETS.get(settings.tracker(cfg))
    found, ask = service.mine(cfg, {"path": repo, **status.place_of(repo)}, how) if service else ([], False)
    return {"tickets": [{**t, "branch": branch_for(t["key"], t["title"])} for t in found], "ask": ask}


def root():
    home = Path(__file__).resolve().parents[2]
    where = (load(home / "settings.json", {}).get("worktrees") or {}).get("directory") or "~/.herdr/worktrees"
    return Path(os.path.expanduser(where))


def folder_of(branch):
    return re.sub(r"[^\w.-]+", "-", unicodedata.normalize("NFC", branch)).strip("-") or "branch"


def free_path(path, trees):
    """`path`, or the first of path-2, path-3… when that folder is taken: two branch names can give the same one."""
    known = {os.path.realpath(w["path"]) for w in trees}
    free = lambda p: os.path.realpath(p) not in known and (not os.path.lexists(p) or os.path.isdir(p) and not os.listdir(p))
    return next(p for p in itertools.chain([path], (f"{path}-{n}" for n in itertools.count(2))) if free(p))


def has(repo, ref):
    return system.run(["git", "show-ref", "--verify", "--quiet", ref], cwd=repo).returncode == 0


def default_ref(git):
    """origin/<the default branch>. A clone may not have noted which one that is: then the remote is asked. Never a guess, since nothing is pushed to it."""
    try:
        return git("symbolic-ref", "--short", "refs/remotes/origin/HEAD").strip()
    except RuntimeError:
        pass
    try:
        named = re.search(r"^ref: refs/heads/(\S+)\tHEAD$", git("ls-remote", "--symref", "origin", "HEAD"), re.M)
    except (RuntimeError, subprocess.TimeoutExpired) as e:
        raise RuntimeError(f"Couldn't ask the remote for its default branch: {e}")
    if not named:
        raise RuntimeError("The remote doesn't say which branch is its default")
    return f"origin/{named.group(1)}"


BASE = "canopybase"  # branch.<name>.canopybase in the repository's settings: what it was started from, if that wasn't the default branch. Git deletes it with the branch


def started_from(git, branch):
    """The branch that this one was started from, or None when that is the default one."""
    try:
        return git("config", f"branch.{branch}.{BASE}").strip() or None
    except RuntimeError:
        return None


def goes_to(git, branch):
    """The branch that this one's pull request goes to. Asks the remote about one that isn't the default: it may be merged and gone by now."""
    home, base = default_ref(git).split("/", 1)[-1], started_from(git, branch)
    if not base:
        return home
    if git("ls-remote", "--heads", "origin", f"refs/heads/{base}").strip():
        return base
    try:
        git("show-ref", "--verify", "--quiet", f"refs/remotes/origin/{base}")
    except RuntimeError:  # it was never there
        raise RuntimeError(f"This branch builds on {base}, which isn't on the remote yet. Publish that one first.")
    return home


def bases(repo):
    git = lambda *a: sh(["git", "--no-optional-locks", *a], repo, 60)
    names = lambda where: [l for l in git("for-each-ref", "--sort=-committerdate", "--format=%(refname:lstrip=" + ("3" if "remotes" in where else "2") + ")", where).split("\n") if l and l != "HEAD"]
    there, here = names("refs/remotes/origin"), {w["branch"] for w in status.trees_of(repo)}
    return {"default": default_ref(git).split("/", 1)[-1], "branches": [{"name": n, "local": False} for n in there[:500]] + [{"name": n, "local": True} for n in names("refs/heads") if n in here and n not in there]}


def catch_up(git, path, branch):
    """Brings a branch that was here already to where the remote is. When it has commits of its own nothing is changed: returns what to know then, else None."""
    mine, theirs = map(int, git("rev-list", "--left-right", "--count", f"HEAD...refs/remotes/origin/{branch}", cwd=path).split())
    if not theirs:
        return None
    if not mine:
        try:
            git("merge", "--ff-only", "--quiet", f"refs/remotes/origin/{branch}", cwd=path)
            return None
        except RuntimeError as e:
            return f"The newest commits couldn't be brought in: {e}"
    count = lambda n: f"{n} {'commit' if n == 1 else 'commits'}"
    return f"This is your own copy of the branch: {count(theirs)} on the remote {'is' if theirs == 1 else 'are'} missing in it, and {count(mine)} {'is' if mine == 1 else 'are'} only here. Pull under Source Control to bring them together."


def create(repo, branch, base_dir, say=lambda step: None, existing=False, local=False, base=None, stop=None):
    """`stop`: says True once you cancelled it."""
    did = {}
    try:
        made = make(repo, branch, base_dir, say, existing, local, base, stop, did)
        if stop and stop():
            raise system.Stopped
        return {**made, "undo": did}
    except system.Stopped:
        return {"cancelled": True, "left": undo(repo, branch, did)}


def undo(repo, branch, did):
    """Takes back what `make` did, and nothing else: a worktree or a branch that was there before stays. Returns what is still there, in words."""
    git, left = lambda *a, cwd=repo: sh(["git", *a], cwd, 120), []
    at = lambda ref: git("rev-parse", "-q", "--verify", ref).strip()
    path, start = did.get("path"), did.get("start")
    same = lambda a, b: os.path.realpath(a) == os.path.realpath(b)
    known = lambda: next((w["path"] for w in status.trees_of(repo) if same(w["path"], path)), None)
    if path and known():
        try:
            moved = bool(start) and sh(["git", "rev-parse", "HEAD"], path, 60).strip() != start
        except (RuntimeError, OSError):
            moved = False  # it was stopped before it had one
        if moved:
            return ["The worktree has commits already, so it stays."]
    if did.get("push"):
        # Only the branch that was made here, and only while it is as it was made. No hooks: they may be what took so long.
        try:
            there = git("ls-remote", "--heads", "origin", f"refs/heads/{branch}").split("\t")[0].strip()
            if there == did["push"]:
                git("push", "--quiet", "--no-verify", f"--force-with-lease=refs/heads/{branch}:{there}", "origin", f":refs/heads/{branch}")
            elif there:
                left.append(f"{branch} on the remote has other commits by now, so it stays there.")
        except (RuntimeError, subprocess.TimeoutExpired):
            left.append(f"The remote couldn't be asked. {branch} may be there.")
    if path:
        try:
            if known():
                git("worktree", "remove", "--force", "--force", known())  # twice: one that was stopped halfway is locked
        except RuntimeError:
            pass  # what is left goes here
        if os.path.lexists(path):
            try:
                system.delete_rest(path)
            except OSError:
                pass
        if os.path.lexists(path):
            left.append(f"A program still uses the folder {path}. Delete it once that is closed.")
        git("worktree", "prune")
    if did.get("branch") and has(repo, f"refs/heads/{branch}"):
        try:
            if at(f"refs/heads/{branch}") != start:
                raise RuntimeError
            git("branch", "--quiet", "-D", branch)
        except RuntimeError:
            left.append(f"The local branch {branch} is still there.")
    return left


def make(repo, branch, base_dir, say, existing, local, base, stop, did):
    """`did` gets what this changes, before it does: see `undo`."""
    git = lambda *a, cwd=repo: sh(["git", *a], cwd, 600, stop)
    commit = lambda ref: sh(["git", "rev-parse", f"{ref}^{{commit}}"], repo, 60).strip()
    if system.run(["git", "check-ref-format", "--branch", branch]).returncode or branch.startswith("-"):
        raise RuntimeError(f"“{branch}” can't be a branch name")
    trees = status.trees_of(repo)
    say("Getting the latest")
    git("fetch", "origin", "--quiet")
    say("Checking out the files")
    remote = f"refs/remotes/origin/{branch}"
    there = next((w["path"] for w in trees if w["branch"] == branch), None)
    path = there or system.tidy(free_path(str(Path(base_dir) / os.path.basename(trees[0]["path"]) / folder_of(branch)), trees))
    behind = None
    if there:
        pass
    elif has(repo, f"refs/heads/{branch}"):
        did["path"] = path
        git("worktree", "add", path, branch)
        if has(repo, remote):
            behind = catch_up(git, path, branch)
    elif has(repo, remote):
        did.update(path=path, branch=True, start=commit(remote))
        git("worktree", "add", "--track", "-b", branch, path, f"origin/{branch}")
    elif existing:  # a pull request's branch: never make up an empty one with its name
        raise RuntimeError(f"The remote has no branch “{branch}” in this repository. It may be merged, or in a fork.")
    else:
        home = default_ref(git)
        start = next((ref for ref in (f"refs/remotes/origin/{base}", f"refs/heads/{base}") if has(repo, ref)), None) if base else home
        if not start:
            raise RuntimeError(f"There is no branch “{base}” to start from anymore")
        did.update(path=path, branch=True, start=commit(start))
        git("worktree", "add", "--no-track", "-b", branch, path, start)
        if base and f"origin/{base}" != home:
            git("config", f"branch.{branch}.{BASE}", base)
    path = next((w["path"] for w in status.trees_of(repo) if w["branch"] == branch), path)  # as git writes it, which is how everything here finds it again
    if has(repo, remote) or local:
        return {"path": path, "error": None, "behind": behind}
    say("Pushing the branch")
    error, did["push"] = None, commit(f"refs/heads/{branch}")
    try:
        git("push", "--quiet", "-u", "origin", f"refs/heads/{branch}:refs/heads/{branch}", cwd=path)
    except system.Stopped:
        raise
    except Exception as e:
        error = str(e)
    return {"path": path, "error": error, "behind": None}


def on_remote(git):
    """The commits that the remote's branches are at right now, or None when it can't be reached."""
    try:
        return [l.split("\t")[0] for l in git("ls-remote", "--heads", "origin").split("\n") if l]
    except (RuntimeError, subprocess.TimeoutExpired):
        return None


def count_only_here(git, branch):
    """(how many commits of HEAD nothing else holds, whether the remote was asked). On a branch: commits the remote doesn't have. Without one: commits
    that no other branch has either. What this clone remembers of the remote is not enough: a branch may have been deleted there."""
    count = lambda *held: int(git("rev-list", "--count", "--ignore-missing", "HEAD", "--not", *held, *([] if branch else ["--branches"])))
    heads = on_remote(git)
    if heads is None:
        return count("--remotes"), False
    elsewhere = [] if branch else ["--exclude=origin/*", "--remotes"]
    found = count(*heads, *elsewhere)
    if found:  # the remote may have them in commits that are not here yet
        try:
            git("fetch", "origin", "--quiet")
            found = count(*heads, *elsewhere)
        except (RuntimeError, subprocess.TimeoutExpired):
            pass
    return found, True


def inspect(repo, path):
    git = lambda *a, cwd=path: sh(["git", "--no-optional-locks", *a], cwd, 120)
    tree = next((w for w in status.parse_worktrees(git("worktree", "list", "--porcelain", cwd=repo)) if w["path"] == path), None)
    if not tree:
        raise RuntimeError("That worktree is already gone")
    head, branch = git("rev-parse", "HEAD").strip(), tree["branch"]
    changes = git("status", "--porcelain", "--no-renames", "--untracked-files=all")
    only_here, asked = count_only_here(git, branch)
    try:
        default = default_ref(git).split("/", 1)[-1]
    except RuntimeError:
        if tree["main"]:  # it is where this checkout would go
            raise
        default = None
    return {"main": tree["main"], "branch": branch, "default": default, "files": [l for l in changes.split("\n") if l], "commits": only_here,
            "asked": asked, "droppable": bool(branch and default and branch != default and asked and not only_here),
            "seen": hashlib.sha1("\0".join([head, branch or "", changes]).encode()).hexdigest()}


# What an AI tool takes its settings, its hooks, its other programs and its instructions from, at any depth of a repository.
STEERS = re.compile(r"(^|/)(\.(claude|codex|gemini|agents)/.+|\.mcp\.json|\.env|(CLAUDE|CLAUDE\.local|AGENTS|AGENTS\.override|GEMINI)\.md)$", re.I)


def brings(repo, path):
    """What a branch changes of the files that steer an AI tool, against where it left the default branch: {files: [{path, gone}], mark}. The mark is another
    one as soon as any of them is."""
    git = lambda *a, cwd=path: sh(["git", "--no-optional-locks", *a], cwd, 60)
    base = git("merge-base", default_ref(partial(git, cwd=repo)), "HEAD").strip()
    raw = git("diff", "--raw", "--no-abbrev", "--no-renames", "-z", base, "HEAD").split("\0")
    found = [(name, about) for about, name in zip(raw[::2], raw[1::2]) if STEERS.search(name)]
    return {"files": [{"path": name, "gone": about.endswith(" D")} for name, about in found], "mark": hashlib.sha1(json.dumps(found).encode()).hexdigest()}


def has_submodules(git, path):
    """Whether submodules are checked out in this worktree. Git only removes such a worktree by force."""
    return os.path.isdir(os.path.join(git("rev-parse", "--absolute-git-dir", cwd=path).strip(), "modules"))


def check_submodules(git, path):
    """Their commits live in the worktree's own folder: they go with it, and the worktree's status doesn't show whether they were pushed."""
    counts = git("submodule", "--quiet", "foreach", "--recursive", "git rev-list --count HEAD --branches --not --remotes", cwd=path)
    if any(n.strip() not in ("", "0") for n in counts.split("\n")):
        raise RuntimeError("A submodule in it has commits that were never pushed. Push them first.")


def delete(git, repo, path, force):
    """Deletes a worktree, all of it or nothing. When git stops halfway all the same, it may no longer know the folder as a worktree: then the rest goes here."""
    system.check_free(path)
    try:
        git("worktree", "remove", *(["--force"] if force else []), path)
    except RuntimeError:
        if any(w["path"] == path for w in status.trees_of(repo)):
            raise  # it refused, and deleted nothing
        system.delete_rest(path)


def remove(repo, path, seen, discard=False, drop_branch=False):
    git = lambda *a, cwd=repo: sh(["git", *a], cwd, 600)
    now = inspect(repo, path)
    branch, stashed = now["branch"], None
    if now["seen"] != seen:
        raise RuntimeError("Something changed in this worktree since you looked. Check it again.")
    if now["main"]:
        if branch == now["default"]:
            raise RuntimeError(f"It is on {branch} already")
        if not branch and now["commits"]:
            raise RuntimeError("It has commits that are on no branch. Give them a branch first.")
        if now["files"]:
            stashed = f"canopy: {branch or 'detached HEAD'}"
            git("stash", "push", "--quiet", "--include-untracked", "-m", stashed)
        try:
            git("switch", "--quiet", now["default"])
        except Exception:
            if stashed:
                git("stash", "pop", "--quiet", "--index")
            raise
    else:
        lost = bool(now["files"]) or (not branch and now["commits"] > 0)
        if lost and not discard:
            raise RuntimeError("It has work that exists nowhere else")
        nested = has_submodules(git, path)
        if nested:
            check_submodules(git, path)
        delete(git, repo, path, bool(now["files"]) or nested)
    gone = False
    if drop_branch and now["droppable"]:
        try:
            git("branch", "--quiet", "-D", branch)
            gone = True
        except RuntimeError:
            pass  # checked out somewhere else: it stays
    return {"branch_deleted": gone, "stashed": stashed}


def main():
    mode, config, *args = sys.argv[1:]
    cfg = settings.config(config)
    try:
        if mode == "ticket":
            out = ticket(cfg, *args[:2])
        elif mode == "mine":
            out = mine(cfg, *args[:2])
        elif mode == "create":
            steps = Path(config).parent / "canopy-data" / "step"  # what the window shows meanwhile
            steps.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            wanted, asked = next((a.partition(":")[2] for a in args[2:] if a.startswith("id:")), None), steps.parent / "cancel"

            def stop():
                try:
                    return asked.read_text(encoding="utf-8").strip() == wanted
                except (OSError, ValueError):
                    return False
            out = create(args[0], args[1], root(), lambda step: steps.write_text(step, encoding="utf-8"), "existing" in args[2:], "local" in args[2:],
                         next((a.partition(":")[2] for a in args[2:] if a.startswith("from:")), None), stop if wanted else None)
        elif mode == "undo":
            out = {"left": undo(args[0], args[1], json.loads(args[2]))}
        elif mode == "bases":
            out = bases(args[0])
        elif mode == "inspect":
            out = {**inspect(args[0], args[1]), "using": system.using(args[1])}
        elif mode == "brings":
            out = brings(args[0], args[1])
        else:
            out = remove(args[0], args[1], args[2], args[3] == "1", args[4] == "1")
        print(json.dumps(out))
    except RuntimeError as e:
        raise SystemExit(str(e))


if __name__ == "__main__":
    main()
