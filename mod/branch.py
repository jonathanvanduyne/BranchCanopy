#!/usr/bin/env python3
"""What BranchCanopy does with a worktree's branch. Each call prints one JSON object.

branch.py push <config.json> <path>                      {branch}: the branch on the remote gets the commits that are only here. Never forced.
branch.py update <config.json> <path> <base> <keep 0|1>  {state: "current"|"merged"|"conflicts", files}: merges the remote's <base> in. A merge with
                                                         conflicts is undone, unless `keep`: then it stays open for somebody to finish.
branch.py draft <config.json> <path> <titles.json text>  {title, body, base, branch, commits, dirty}: a pull request to look over before it is opened
branch.py pr <config.json> <path> <base> <title> <body> <draft 0|1>   {url}: pushes the branch and opens the pull request
The default branch is never pushed. Python 3.9 stdlib only.
"""
import json
import os
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
import azure
import status
import system
import worktree

NOISE = re.compile(r"^(To |hint:|Everything up-to-date|remote:\s*$|\s*$)")


def said(text):
    """The lines of a failed command that say why, without git's hints."""
    lines = [l.strip() for l in text.strip().split("\n") if not NOISE.match(l)]
    telling = [l for l in lines if re.search(r"error|fatal|reject|denied|fail|remote:", l, re.I)]
    return "\n".join((telling or lines)[:4])[:400]


def git(path, *args, **more):
    r = system.run(["git", *args], cwd=path, timeout=570, **more)
    if r.returncode:
        raise RuntimeError(said(r.stderr or r.stdout) or f"git {args[0]} failed")
    return r.stdout


def branch_of(path):
    try:
        return git(path, "symbolic-ref", "--short", "HEAD").strip()
    except RuntimeError:
        raise RuntimeError("This worktree is on no branch")


def base_of(path):
    return worktree.default_ref(lambda *a: git(path, *a)).split("/", 1)[-1]


def merging(path):
    return system.run(["git", "rev-parse", "-q", "--verify", "MERGE_HEAD"], cwd=path).returncode == 0


def conflicts(path):
    return [f for f in git(path, "diff", "--name-only", "--diff-filter=U", "-z").split("\0") if f]


def push(path):
    branch = branch_of(path)
    if branch == base_of(path):
        raise RuntimeError(f"BranchCanopy doesn't push to {branch}")
    try:
        git(path, "push", "--quiet", "-u", "origin", f"refs/heads/{branch}:refs/heads/{branch}")
    except RuntimeError as e:
        if re.search(r"fetch first|non-fast-forward", str(e)):
            raise RuntimeError("The remote has commits on this branch that aren't here. Pull them first.")
        raise
    return {"branch": branch}


def update(path, base, keep=False):
    branch = branch_of(path)
    if merging(path):
        files = conflicts(path)
        if keep and files:
            return {"state": "conflicts", "files": files}
        raise RuntimeError("A merge is already open here. Commit it first.")
    dirty = [l for l in git(path, "status", "--porcelain", "--untracked-files=no").split("\n") if l]
    if dirty:
        raise RuntimeError(f"Commit or stash your changes first ({len(dirty)} file{'s' if len(dirty) > 1 else ''})")
    git(path, "fetch", "--quiet", "origin", f"+refs/heads/{base}:refs/remotes/origin/{base}")
    before = git(path, "rev-parse", "HEAD")
    try:
        git(path, "merge", "--no-edit", "-m", f"Merge branch '{base}' into {branch}", f"refs/remotes/origin/{base}")
    except RuntimeError:
        files = conflicts(path)
        if files and keep:
            return {"state": "conflicts", "files": files}
        if merging(path):
            git(path, "merge", "--abort")
        if files:
            return {"state": "conflicts", "files": files}
        raise
    return {"state": "current" if git(path, "rev-parse", "HEAD") == before else "merged", "files": []}


def template(path):
    for folder in (".github", "", "docs", ".azuredevops"):
        there = Path(path) / folder
        for f in sorted(there.iterdir()) if there.is_dir() else []:
            if f.name.lower() == "pull_request_template.md":
                return f.read_text(encoding="utf-8", errors="replace")
    return "## Description\n"


def fill(text, heading, lines):
    """`lines` under the template's heading, or at the end if it has none."""
    m = re.search(rf"^#+ .*{heading}.*$", text, re.I | re.M)
    if not lines:
        return text
    body = "\n".join(lines)
    return f"{text[:m.end()]}\n{body}\n{text[m.end():]}" if m else f"{text.rstrip()}\n\n{body}\n"


def jira_link(cfg, key):
    site, key = status.site_and_key(cfg, key)
    return f"[{key}]({site}/browse/{key})" if site else key


def draft(cfg, path, titles):
    """`titles`: {ticket key: its title}, as far as the window knows them."""
    branch, base = branch_of(path), base_of(path)
    commits = [s for s in git(path, "log", "--no-merges", "--reverse", "--format=%s", f"refs/remotes/origin/{base}..HEAD").split("\n") if s]
    place = {**status.place_of(path), "path": status.trees_of(path)[0]["path"]}
    keys = status.tickets_of(branch, cfg, place)
    kind, host = status.tracker(cfg), place["host"]
    issue = kind in ("github", "azure")
    word = "Closes #" if kind == "github" else "#" if host == "azure" else "AB#"  # AB# is how a GitHub pull request names a work item
    what = next((titles[k] for k in keys if titles.get(k)), None) or (re.sub(rf"^({cfg['ticket']})[:\s-]*", "", commits[0]) if commits else "")
    body = fill(template(path), "description", [f"- {c}" for c in commits])
    body = fill(body, "ticket", [f"{word}{status.short(k)}" if issue else jira_link(cfg, k) for k in keys])
    return {"title": ": ".join(filter(None, [status.short(keys[0]) if keys and not issue else "", what])) or branch, "body": body, "base": base, "branch": branch, "commits": len(commits),
            "dirty": len([l for l in git(path, "status", "--porcelain", "--untracked-files=all").split("\n") if l])}


def open_pr(cfg, path, base, title, body, is_draft):
    branch = push(path)["branch"]
    place = status.place_of(path)
    if place["host"] == "azure":
        keys = status.tickets_of(branch, cfg, place) if status.tracker(cfg) == "azure" else []
        items = [n for slug, _, n in (k.rpartition("#") for k in keys) if slug.split("/")[0] == place["slug"].split("/")[0] and re.search(rf"#{n}\b", body)]  # not one you took out of the text
        return {"url": azure.open_pr(status.sh, place["slug"], branch, base, title, body, is_draft, items)}
    if place["host"] != "github":
        raise RuntimeError("The branch is pushed. BranchCanopy can only open pull requests on GitHub and Azure DevOps.")
    out = status.sh(["gh", "pr", "create", "--base", base, "--head", branch, "--title", title, "--body", body, *(["--draft"] if is_draft else [])], path, 120)
    return {"url": next((l.strip() for l in reversed(out.split("\n")) if l.startswith("https://")), None)}


def main():
    mode, config, path, *args = sys.argv[1:]
    cfg = status.config(config)
    try:
        if mode == "push":
            out = push(path)
        elif mode == "update":
            out = update(path, args[0] or base_of(path), args[1] == "1")
        elif mode == "draft":
            out = draft(cfg, path, json.loads(args[0]) if args else {})
        elif mode == "pr":
            out = open_pr(cfg, path, args[0], args[1], args[2], args[3] == "1")
        else:
            raise SystemExit(f"There is no {mode}")
        print(json.dumps(out))
    except RuntimeError as e:
        raise SystemExit(str(e))


if __name__ == "__main__":
    main()
