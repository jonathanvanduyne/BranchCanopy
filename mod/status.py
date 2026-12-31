#!/usr/bin/env python3
"""BranchCanopy's data: `status.py local|remote|tickets <config.json> <state dir> [KEY…]` prints one JSON object.

local   the worktrees of every configured repo (git only, fast)
remote  open PRs with what waits on you, tickets, and comments that are new since the last run
tickets Jira tickets without a saved token, through Claude's Jira connector: slower, so it is asked rarely

Here are the worktrees, and all of it put together. Each code host (github.py, azure.py) and each place for tickets (jira.py, issues.py, boards.py) has a file of
its own with the same functions: see CODE and TICKETS. Read-only towards all of them. Python 3.9 stdlib only.
"""
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from functools import partial
from pathlib import Path

sys.dont_write_bytecode = True
import azure
import boards
import github
import issues
import jira
import system
from base import load, save, sh
from pulls import asked, fresh, summarize
from settings import HOSTS, agent, config, host_of, tracker

system.add_path(system.usual_path())
os.environ["MCP_CONNECTION_NONBLOCKING"] = "false"  # `claude -p` waits for its connectors; else it may start without Jira
# slug_of(url): the repository in a remote's address, or None. prs_of(slug, branches, state_dir): (you, your open pull requests and those on these branches, those that
# wait for your review), all in GitHub's shape. beyond(slug, branches, commits): ({branch: its merged or closed one}, {commit: the one it is of}). failing(slug, pr, count): the names and pages of its failing checks. open_pr(…): opens one, and returns its page.
CODE = {"github": github, "azure": azure}
# keys_in(branch, cfg, repo): the tickets that a branch name has. look(cfg, keys, state_dir): (state, {key: ticket}, [keys Claude has to read]). title(cfg, key).
# mine(cfg, repo, how): ([your open tickets: {key, title, status}], whether you have to ask for them, since that costs AI usage).
TICKETS = {"jira": jira, "github": issues, "azure": boards}


def tickets_of(branch, cfg, repo=None):
    """The keys of the tickets a branch name has. `repo`: {host, slug, path} of where the branch is; `path` is the main checkout's."""
    service = TICKETS.get(tracker(cfg))
    return list(dict.fromkeys(service.keys_in(branch, cfg, repo))) if service else []


# --- local ----------------------------------------------------------------------

def parse_worktrees(text):
    out = []
    for block in text.strip().split("\n\n"):
        lines = block.split("\n")
        if not lines[0].startswith("worktree ") or any(l == "bare" or l.startswith("prunable") for l in lines):
            continue
        branch = next((l[len("branch refs/heads/"):] for l in lines if l.startswith("branch refs/heads/")), None)
        head = next((l[5:] for l in lines if l.startswith("HEAD ")), None)
        out.append({"path": lines[0][9:], "branch": branch, "head": head, "main": not out})
    return out


def trees_of(path):
    return parse_worktrees(sh(["git", "worktree", "list", "--porcelain"], path))


def place_of(path):
    """{host, slug} of a checkout's `origin`; both None when it is neither on GitHub nor on Azure DevOps."""
    try:
        url = sh(["git", "remote", "get-url", "origin"], path)
    except RuntimeError:
        return {"host": None, "slug": None}
    for host, code in CODE.items():
        slug = code.slug_of(url)
        if slug:
            return {"host": host, "slug": slug}
    return {"host": None, "slug": None}


def default_of(path):
    """The name of the default branch, as far as this clone noted it: nothing is asked over the network."""
    try:
        return sh(["git", "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], path).strip().partition("/")[2]
    except RuntimeError:
        return None


def last_move(path):
    """When a worktree last got a commit, a checkout or a reset, in seconds: git notes each in a file. 0 if that can't be told."""
    try:
        git = Path(path, ".git")
        if git.is_file():  # every worktree but the main one has its folder elsewhere
            git = Path(path, git.read_text(encoding="utf-8").partition("gitdir:")[2].strip())
        return int((git / "logs" / "HEAD").stat().st_mtime)
    except (OSError, ValueError):
        return 0


def stamp(w, rows):
    """(a stamp of the changed files, when the last of them was saved). Without reading the files: their size and time are enough to know that it is worth a look."""
    last = 0
    h = hashlib.sha1((w.get("head") or "").encode())
    for row in rows[:2000]:
        h.update(row.encode("utf-8", "replace"))
        try:
            st = os.stat(os.path.join(w["path"], row[3:]))
            h.update(f"{st.st_mtime_ns} {st.st_size}".encode())
            last = max(last, int(st.st_mtime))
        except OSError:  # deleted, or a name that git writes in quotes
            pass
    return h.hexdigest()[:16], last


def count_changes(w):
    """Sets how many files a worktree has changed, when something last happened in it, and a stamp that is another one once any of them, or its commit, is. One that can't be read, such as one on a disk that isn't there, says so and leaves the others alone."""
    try:
        st = sh(["git", "--no-optional-locks", "status", "--porcelain", "--no-renames", "--untracked-files=all"], w["path"])
        rows = [l for l in st.split("\n") if l]
        w["stamp"], saved = stamp(w, rows)
        w["dirty"], w["active"] = len(rows), max(saved, last_move(w["path"]))
    except Exception as e:
        w["dirty"], w["error"] = None, str(e)


def local(cfg, count=True, about=True):
    """The repos and their worktrees. `count`: with how many files each has changed, which takes the most time by far. `about`: with where each repo is hosted."""
    # Starting git is what takes the time, most of all on Windows: so all of it goes side by side, and only what is asked for.
    paths = [system.tidy(os.path.expanduser(raw)) for raw in cfg.get("repos", [])]
    asks = (trees_of, place_of, default_of) if about else (trees_of,)
    answers = iter(system.together([partial(ask, path) for path in paths for ask in asks]))
    repos = []
    for path in paths:
        repo = {"path": path, "name": os.path.basename(path), "host": None, "slug": None, "default": None, "worktrees": [], "error": None}
        repos.append(repo)
        said = dict(zip(asks, answers))
        for ask, answer in said.items():  # one that fails leaves what the others found
            if isinstance(answer, Exception):
                repo["error"] = repo["error"] or str(answer)
            else:
                repo.update({"worktrees": answer} if ask is trees_of else answer if ask is place_of else {"default": answer})
        for w in repo["worktrees"]:
            w["tickets"] = tickets_of(w["branch"], cfg, repo) if about else []
    if count:
        trees = [w for repo in repos for w in repo["worktrees"]]
        for w in trees:
            w["impostor"] = system.impostor(w["path"], agent(cfg))
        system.together([partial(count_changes, w) for w in trees])
    return {"repos": repos}


# --- remote -------------------------------------------------------------------------

def tracked(cfg, keys, state_dir):
    """What the place for tickets answers to `look`. state: "ok", "off", or what went wrong."""
    service = TICKETS.get(tracker(cfg))
    return service.look(cfg, keys, state_dir) if service else ("off", {}, [])


def after(path, branch, pr, default):
    """How many commits a worktree got after its pull request ended. None when the branch isn't that one anymore: a new one can have an old one's name."""
    git = lambda *a: sh(["git", "--no-optional-locks", *a], path)
    try:
        if git("rev-parse", "HEAD").strip() == pr["head"]:
            return 0
        left, right = map(int, git("rev-list", "--left-right", "--count", f"{pr['head']}...HEAD").split())
        if not right:
            return 0  # some of its commits aren't here yet
        own = int(git("rev-list", "--count", "HEAD", "--not", pr["head"], *([f"refs/remotes/origin/{default}"] if default else [])))
        return own if own and not left else None
    except (RuntimeError, ValueError):  # the commit was never fetched
        return None


def look_beyond(repo, prs):
    """({ended}, {heads}) of a repository's worktrees: see `beyond`. Only those are asked for that have no open pull request here."""
    known = {pr["branch"] for pr in prs}
    trees = [w for w in repo["worktrees"] if w["branch"] and w["branch"] not in known and w["branch"] != repo["default"]]
    loose = [w["head"] for w in repo["worktrees"] if not w["branch"] and w.get("head")]
    if not trees and not loose:
        return [], []
    ended, there = CODE[repo["host"]].beyond(repo["slug"], [w["branch"] for w in trees], loose)
    out = []
    for w in trees:
        pr = ended.get(w["branch"])
        later = after(w["path"], w["branch"], pr, repo["default"]) if pr else None
        if later is not None:
            out.append({**pr, "repo": repo["path"], "later": later})
    return out, [{**pr, "repo": repo["path"], "commit": oid} for oid, pr in there.items()]


def remote(cfg, state_dir, now):
    """Pull requests, reviews and tickets. `repos`: the ones it looked at, `failed`: those that couldn't be read, `error`: why the last of them couldn't."""
    seen_path = Path(state_dir) / "seen.json"
    seen = load(seen_path, None) or {"since": now, "ids": []}
    out = {"at": now, "me": None, "prs": [], "reviews": [], "ended": [], "heads": [], "error": None, "failed": [], "new": []}
    keys, repos = [], local(cfg, count=False)["repos"]
    out["repos"] = [r["path"] for r in repos]
    host = host_of(cfg, repos)
    for repo in repos:
        branches = [w["branch"] for w in repo["worktrees"] if w["branch"]]
        for b in branches:
            keys += tickets_of(b, cfg, repo)
        if repo["error"]:  # its pull requests on screen stay
            out["error"] = f"{repo['name']}: {repo['error']}"
            out["failed"].append(repo["path"])
            continue
        if not repo["slug"] or repo["host"] != host:
            continue
        try:
            me, prs, asks = CODE[repo["host"]].prs_of(repo["slug"], branches, state_dir)
        except Exception as e:
            out["error"] = f"{HOSTS[repo['host']]}: {e}"
            out["failed"].append(repo["path"])
            continue
        out["me"] = me
        out["reviews"] += [r for r in (asked(pr, repo["path"], me) for pr in asks) if cfg.get("review_bots") or r["yours"] or not r["bot"]]
        here = len(out["prs"])
        for raw in prs:
            pr, events = summarize(raw, me)
            pr["repo"] = repo["path"]
            pr["asked"] = any(r["number"] == pr["number"] for r in asks)
            pr["host"] = repo["host"]
            if pr["checks"]["bad"]:
                try:
                    pr["checks"]["failed"] = CODE[repo["host"]].failing(repo["slug"], raw, pr["checks"]["bad"])
                except Exception:
                    pass  # the count is shown without the names
            pr["tickets"] = tickets_of(pr["branch"], cfg, repo)
            keys += pr["tickets"]
            out["prs"].append(pr)
            for e in fresh(events, seen, cfg.get("notify_bots")):
                out["new"].append(dict(e, pr=pr["number"], branch=pr["branch"], repo=repo["path"]))
        try:
            ended, heads = look_beyond(repo, out["prs"][here:])
            out["ended"] += ended
            out["heads"] += heads
        except Exception as e:  # what is open still shows
            out["error"] = f"{HOSTS[repo['host']]}: {e}"
    out["tracker"], out["tickets"], out["ask"] = tracked(cfg, list(dict.fromkeys(keys)), state_dir)
    seen["ids"] = (seen["ids"] + [e["id"] for e in out["new"]])[-2000:]
    save(seen_path, seen)  # last: a look that is cut off before tells its comments the next time
    return out


def main():
    mode, path, state_dir = sys.argv[1:4]
    cfg = config(path)
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    print(json.dumps(local(cfg) if mode == "local" else jira.tickets(cfg, sys.argv[4:], now) if mode == "tickets" else remote(cfg, state_dir, now)))


if __name__ == "__main__":
    main()
