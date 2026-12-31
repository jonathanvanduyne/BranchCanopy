#!/usr/bin/env python3
"""What Source Control does besides staging and committing. Each call prints one JSON object.

source.py state   <data folder> <path>                {commits, stashes, branches}: see state()
source.py fetch   <data folder> <path>                what is new on the remote. No file changes
source.py discard <data folder> <path> [file…]        {files}: these files as they were staged, or every changed one. New files are deleted
source.py abort   <data folder> <path>                gives up on an open merge
source.py stash   <data folder> <path> <words>        puts every change away, new files too
source.py unstash <data folder> <path> <hash> <keep 0|1>   {conflicts, kept}: the changes of a stash are back
source.py drop    <data folder> <path> <hash>         forgets a stash
source.py undo    <data folder> <path> <hash>         {message}: the last commit is gone, its changes are staged
source.py amend   <data folder> <path> <hash> <message>    the staged changes, or else all, go into the last commit
source.py switch  <data folder> <path> <branch>
source.py create  <data folder> <path> <branch>       a new branch from here
source.py rename  <data folder> <path> <branch>
source.py delete  <data folder> <path> <branch> <force 0|1>    {lost}: a local branch. Without `force` it stays if `lost` commits are nowhere else

`discard` and `abort` first keep the files as they are, in the store of undo.py: "Looking back" can bring them back. A commit that is on the remote is
never undone or changed, and nothing is ever pushed from here. Python 3.9 stdlib only.
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import system
import undo
from branch import base_of, branch_of, conflicts, git, merging

COMMITS, BRANCHES = 20, 300


def parts(text):
    return [f for f in text.split("\0") if f]


def rows(text):
    return [line.split("\0") for line in text.splitlines()]


def state(path):
    """commits  [{hash, text, author, at, here}]: the latest ones; `here` are on no remote yet
    stashes  [{hash, text, branch, at}]: git keeps one list for all worktrees of a repository
    branches [{name, at, here, remote, folder}]: `here` is the current one, `remote` is only on the remote, `folder` has it checked out"""
    look = lambda *args: git(path, "--no-optional-locks", *args)
    born = system.run(["git", "rev-parse", "-q", "--verify", "HEAD"], cwd=path).returncode == 0
    mine = set(look("rev-list", f"-{COMMITS}", "HEAD", "--not", "--remotes").split()) if born else set()
    commits = rows(look("log", f"-{COMMITS}", "--format=%H%x00%s%x00%an%x00%ct", "HEAD")) if born else []
    stashes = []
    for hash, words, at in rows(look("stash", "list", "--format=%H%x00%gs%x00%ct")):
        where, _, text = words.partition(": ")  # "On my-branch: words", or "WIP on my-branch: abc123 the last commit"
        named = where.startswith("On ")
        stashes.append({"hash": hash, "text": text if named else "Without a name", "branch": where.split("n ", 1)[-1], "at": int(at) * 1000})
    branches, known = [], set()
    for ref, at, folder, head in rows(look("for-each-ref", "--sort=-committerdate", "--format=%(refname)%00%(committerdate:unix)%00%(worktreepath)%00%(HEAD)", "refs/heads", "refs/remotes/origin")):
        remote = ref.startswith("refs/remotes/")
        name = ref.split("/", 3 if remote else 2)[-1]
        if not (remote and name == "HEAD"):
            branches.append({"name": name, "at": int(at or 0) * 1000, "here": head == "*", "remote": remote, "folder": folder or None})
            if not remote:
                known.add(name)
    return {"commits": [{"hash": h, "text": s, "author": a, "at": int(at) * 1000, "here": h in mine} for h, s, a, at in commits], "stashes": stashes,
            "branches": sorted((b for b in branches if not (b["remote"] and b["name"] in known)), key=lambda b: b["remote"])[:BRANCHES]}  # your own first, each newest first


def remembered(data, path, label, change):
    """Runs change(store), which replaces files, and keeps them as they were before it: an entry of its own in what undo.py lists."""
    lock = system.hold(os.path.join(data, "undo", f"{undo.name_of(path)}.lock"), 60)
    if lock is None:
        raise RuntimeError("Still busy with this worktree's files. Try again in a moment.")
    try:
        store = undo.Store(data, path)
        if store.open():
            raise RuntimeError("The chat is still working. Stop it, or wait until it is done.")
        before = store.tree()
        store.add(before, after=before, files=0, label=label, kept=True)
        store.keep()  # before the first file changes
        files = change(store)
        entry = store.entries[-1]
        entry["after"] = store.tree()
        entry["files"] = len(store.between(before, entry["after"]))
        store.keep()
        return {"files": files}
    finally:
        os.close(lock)


def discard(data, path, files):
    """The files as they are staged, so what was staged stays. Only paths that git itself lists as changed or new are touched."""
    changed = set(parts(git(path, "diff", "--name-only", "--ignore-submodules=all", "-z")))
    new = {f for f in parts(git(path, "ls-files", "--others", "--exclude-standard", "-z", "--full-name", ":/")) if not f.endswith("/")}
    wanted = set(files) or changed | new
    if wanted & set(conflicts(path)):
        raise RuntimeError("Some of these files have conflicts. Resolve them, or give up on the merge.")
    changed, new = sorted(wanted & changed), sorted(wanted & new)
    if not changed and not new:
        raise RuntimeError("Nothing to discard: these changes are staged or already gone.")

    def change(store):
        large = [f for f in new if not store.small(f)]
        if large:
            raise RuntimeError(f"{large[0]} is new and too large to keep a copy of. Delete it yourself if you don't need it.")
        if changed:
            git(path, "--literal-pathspecs", "restore", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul", input="\0".join(changed))
        for f in new:
            undo.remove(path, f)
        return len(changed) + len(new)

    both = [*changed, *new]
    return remembered(data, path, f"Discarded {both[0].split('/')[-1] if len(both) == 1 else f'{len(both)} files'}", change)


def abort(data, path):
    if not merging(path):
        raise RuntimeError("No merge is open here.")
    remembered(data, path, "Gave up on a merge", lambda _store: git(path, "merge", "--abort"))


def no_merge(path):
    if merging(path):
        raise RuntimeError("A merge is open here. Commit it or give up on it first.")


def stash(path, words):
    no_merge(path)
    if not git(path, "status", "--porcelain"):
        raise RuntimeError("There is nothing to put away.")
    git(path, "stash", "push", "--quiet", "--include-untracked", *(["-m", words] if words else []))


def stash_at(path, hash):
    """A stash's place in the list, which moves when others come and go."""
    at = git(path, "stash", "list", "--format=%H").split()
    if hash not in at:
        raise RuntimeError("That stash is gone.")
    return f"stash@{{{at.index(hash)}}}"


def unstash(path, hash, keep):
    no_merge(path)
    stash_at(path, hash)
    if conflicts(path):
        raise RuntimeError("Some files have conflicts. Resolve them first.")
    try:
        git(path, "stash", "apply", "--quiet", hash)
    except RuntimeError:
        files = conflicts(path)
        if not files:
            raise
        return {"conflicts": files, "kept": True}  # git keeps it too, until somebody has sorted them out
    if not keep:
        git(path, "stash", "drop", "--quiet", stash_at(path, hash))
    return {"conflicts": [], "kept": keep}


def only_here(path, hash):
    """The last commit may change only while nobody else can have it, and only if it is the one that was on screen."""
    no_merge(path)
    branch_of(path)
    if git(path, "rev-parse", "HEAD").strip() != hash:
        raise RuntimeError("There is a newer commit by now. Look again.")
    if git(path, "branch", "-r", "--contains", "HEAD").strip():
        raise RuntimeError("The last commit is already on the remote, where others may have it.")


def undo_commit(path, hash):
    only_here(path, hash)
    parents = git(path, "rev-list", "--parents", "-1", "HEAD").split()[1:]
    if len(parents) != 1:
        raise RuntimeError("The last commit is a merge. Undo it in a terminal." if parents else "This is the first commit. There is nothing before it.")
    message = git(path, "log", "-1", "--format=%B").strip()
    git(path, "reset", "--quiet", "--soft", "HEAD~1")
    return {"message": message}


def amend(path, hash, message):
    only_here(path, hash)
    if conflicts(path):
        raise RuntimeError("Some files have conflicts. Resolve them first.")
    if system.run(["git", "diff", "--cached", "--quiet"], cwd=path).returncode == 0:
        git(path, "add", "-A")
    git(path, "commit", "--quiet", "--amend", *(["-m", message] if message else ["--no-edit"]))


def named(path, name):
    if system.run(["git", "check-ref-format", "--branch", name], cwd=path).returncode or name.startswith("-") or name.startswith("@{"):
        raise RuntimeError(f'"{name}" can\'t be a branch\'s name. Leave out spaces and signs such as ~ ^ : ? *')
    return name


def switch(path, name):
    no_merge(path)
    branch = next((b for b in state(path)["branches"] if b["name"] == name), None)
    if not branch:
        raise RuntimeError(f"There is no branch {name}.")
    if branch["folder"] and not branch["here"]:
        raise RuntimeError(f"{name} has a worktree of its own: {branch['folder']}")
    git(path, "switch", "--quiet", *(["--track", "-c", name, f"origin/{name}"] if branch["remote"] else [name]))


def rename(path, name):
    branch = branch_of(path)
    if branch == base_of(path) or system.run(["git", "rev-parse", "-q", "--verify", f"refs/remotes/origin/{branch}"], cwd=path).returncode == 0:
        raise RuntimeError(f"{branch} is on the remote, and its pull request goes by this name.")
    git(path, "branch", "-m", named(path, name))


def delete(path, name, force):
    if name == base_of(path):
        raise RuntimeError(f"BranchCanopy doesn't delete {name}.")
    lost = git(path, "rev-list", "--count", f"refs/heads/{name}", "--not", "HEAD", f"--exclude={name}", "--branches", "--remotes").strip()
    if lost != "0" and not force:
        return {"lost": int(lost)}
    git(path, "branch", "--quiet", "-D", "--", name)
    return {"lost": 0}


def main():
    mode, data, path, *args = sys.argv[1:]
    out = {}
    if mode == "state":
        out = state(path)
    elif mode == "fetch":
        git(path, "fetch", "--quiet", "origin")
    elif mode == "discard":
        out = discard(data, path, args)
    elif mode == "abort":
        abort(data, path)
    elif mode == "stash":
        stash(path, args[0].strip())
    elif mode == "unstash":
        out = unstash(path, args[0], args[1] == "1")
    elif mode == "drop":
        git(path, "stash", "drop", "--quiet", stash_at(path, args[0]))
    elif mode == "undo":
        out = undo_commit(path, args[0])
    elif mode == "amend":
        amend(path, args[0], args[1].strip())
    elif mode == "switch":
        switch(path, args[0])
    elif mode == "create":
        git(path, "switch", "--quiet", "--no-track", "-c", named(path, args[0]))
    elif mode == "rename":
        rename(path, args[0])
    elif mode == "delete":
        out = delete(path, args[0], args[1] == "1")
    else:
        raise SystemExit(__doc__)
    print(json.dumps(out))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as e:
        raise SystemExit(str(e))
