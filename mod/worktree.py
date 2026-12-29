#!/usr/bin/env python3
"""BranchCanopy's new worktrees. Each call prints one JSON object.

worktree.py ticket <config.json> <text> <repo>   {key, title, branch}: the ticket in a pasted link, key or text, and a branch name for it
worktree.py create <config.json> <repo> <branch> {path, pushed, error, behind}: the branch in its own worktree. A new branch starts at the
                                                 latest default branch and is pushed; one that exists gets what is new on the remote.
                                                 `behind` says so when that isn't possible.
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
import status
import system
from status import sh

os.environ["GIT_TERMINAL_PROMPT"] = "0"  # nobody sees a prompt here: fail and say why
SMALL = set("a an and are as at be by can for from has in into is it not of on or so that the their then this to we when with should add update fix make".split())


def words_of(title):
    """The first three telling words of a title, for a branch name."""
    text = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower().replace("'", "")
    words = re.findall(r"[a-z0-9]+", text)
    return "-".join(([w for w in words if w not in SMALL] or words)[:3])[:40].strip("-")


def branch_for(key, title):
    return "-".join(filter(None, [status.short(key), words_of(title)]))  # an issue is only its number in a branch


def title_of(cfg, key):
    """The ticket's title: from GitHub Issues, Azure DevOps, or from Jira with the saved token, else by asking Claude, whose Jira connector is already signed in."""
    if status.tracker(cfg) == "github":
        slug, _, n = key.rpartition("#")
        issue = issues.ask(slug, [n])[1][n]
        if not issue:
            raise RuntimeError(f"There is no issue #{n} in {slug}")
        return issue["title"]
    if status.tracker(cfg) == "azure":
        return boards.title(sh, key)
    site, key = status.site_and_key(cfg, key)
    if not site:
        return ""
    auth = status.jira_login(cfg, site)
    if auth:
        try:
            return status.jira_get(site, auth, f"/rest/api/3/issue/{key}?fields=summary")["fields"]["summary"]
        except Exception:
            pass
    if not status.by_agent(cfg):
        raise RuntimeError("Jira isn't connected. Open BranchCanopy's setup to sign in")
    prompt = (f"Read the Jira issue {key} on the site {status.host_name(site)} with the Atlassian tools. Reply with only its summary field, exactly as written, "
              "and nothing else. If you can't read it, reply NONE.")
    out = json.loads(status.ask_claude(prompt, ["getJiraIssue", "getAccessibleAtlassianResources"], ["--output-format", "json"], 60))
    title = " ".join(str(out.get("result") or "").split())
    return "" if out.get("is_error") or title.strip(".").upper() == "NONE" or len(title) > 300 else title


def key_in(cfg, text, repo):
    kind = status.tracker(cfg)
    if kind not in ("github", "azure"):
        key = next(iter(status.tickets_of(text, cfg, {"path": repo})), None)
        pasted, home = re.search(r"https?://([\w.-]+)/(?:browse|jira)/", text), status.host_name(status.site_and_key(cfg, key)[0]) if key else ""
        if pasted and home != pasted.group(1).lower() and pasted.group(1).lower() in map(status.host_name, [status.common_site(cfg), *status.own_sites(cfg).values()]):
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
    line = next((l.strip(" :-–\t") for l in re.sub(rf"(?:\bAB)?#?{re.escape(status.short(key))}\b" if key else "\0", " ", rest).split("\n") if re.search(r"\w", l)), "")
    title, error = "", None
    if key:
        try:
            title = title_of(cfg, key)
        except Exception as e:
            error = str(e)
    title = title or line[:200]
    return {"key": key, "title": title, "branch": branch_for(key, title), "error": error if not title else None}


def root():
    home = Path(__file__).resolve().parents[2]
    where = (status.load(home / "settings.json", {}).get("worktrees") or {}).get("directory") or "~/.herdr/worktrees"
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


def create(repo, branch, base_dir, say=lambda step: None, existing=False):
    git = lambda *a, cwd=repo: sh(["git", *a], cwd, 600)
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
        git("worktree", "add", path, branch)
        if has(repo, remote):
            behind = catch_up(git, path, branch)
    elif has(repo, remote):
        git("worktree", "add", "--track", "-b", branch, path, f"origin/{branch}")
    elif existing:  # a pull request's branch: never make up an empty one with its name
        raise RuntimeError(f"The remote has no branch “{branch}” in this repository. It may be merged, or in a fork.")
    else:
        git("worktree", "add", "--no-track", "-b", branch, path, default_ref(git))
    path = next((w["path"] for w in status.trees_of(repo) if w["branch"] == branch), path)  # as git writes it, which is how everything here finds it again
    if has(repo, remote):
        return {"path": path, "pushed": True, "error": None, "behind": behind}
    say("Pushing the branch")
    try:
        git("push", "--quiet", "-u", "origin", f"refs/heads/{branch}:refs/heads/{branch}", cwd=path)
    except Exception as e:
        return {"path": path, "pushed": False, "error": str(e), "behind": None}
    return {"path": path, "pushed": True, "error": None, "behind": None}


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
    cfg = status.config(config)
    try:
        if mode == "ticket":
            out = ticket(cfg, *args[:2])
        elif mode == "create":
            steps = Path(config).parent / "canopy-data" / "step"  # what the window shows meanwhile
            steps.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            out = create(args[0], args[1], root(), lambda step: steps.write_text(step, encoding="utf-8"), "existing" in args[2:])
        elif mode == "inspect":
            out = inspect(args[0], args[1])
        elif mode == "brings":
            out = brings(args[0], args[1])
        else:
            out = remove(args[0], args[1], args[2], args[3] == "1", args[4] == "1")
        print(json.dumps(out))
    except RuntimeError as e:
        raise SystemExit(str(e))


if __name__ == "__main__":
    main()
