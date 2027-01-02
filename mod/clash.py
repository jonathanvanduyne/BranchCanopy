"""Which worktrees change the same lines: what git couldn't merge by itself. Usage: clash.py look <worktree> <default branch, or ""> <other worktree>…

Prints [{path, files: [{path, line}]}], without the worktrees that don't clash. `line`: where that is in the first worktree now. What isn't committed yet counts too. Two
that change one file in different places are fine, and so are two that did the same. Where it can't be told, such as for a file that moved and isn't committed, it says nothing.

Only reads: git's index stays as it is."""
import json
import os
import re
import stat
import sys
from functools import lru_cache, partial

import system
from base import sh

MOST, FILES, LARGE = 200, 25, 1024 * 1024  # files of two worktrees that are compared, clashes that are told, and the size of a file that is looked into
HUNK = re.compile(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,\d+)? @@")
# The same way to compare as git's merge has
DIFF = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules", "--diff-algorithm=histogram", "--no-indent-heuristic"]


def git(path, *args):
    return sh(["git", "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", *args], path, errors="surrogateescape")


def names(text):
    return {f for f in text.split("\0") if f and not f.endswith("/")}


@lru_cache(None)
def fresh(path):
    """The files that git doesn't know yet."""
    return names(git(path, "ls-files", "--others", "--exclude-standard", "-z"))


@lru_cache(None)
def changed(path, base):
    """{file: A, M, D or T} of what differs from `base` in a worktree, of the files that git knows. Kept for one `look`."""
    parts = git(path, *DIFF, "--no-renames", "--name-status", "-z", base).split("\0")
    return dict(zip(parts[1::2], parts[::2]))


@lru_cache(None)
def moved(path, base):
    """{old name: new name} of the files that moved since `base`."""
    parts = git(path, *DIFF, "--find-renames", "--diff-filter=R", "--name-status", "-z", base).split("\0")
    return dict(zip(parts[1::3], parts[2::3]))


@lru_cache(None)
def lost(path):
    """The files that were deleted without telling git. Any new one could be one of these, at another place: that can't be told before it is added."""
    return names(git(path, "ls-files", "--deleted", "-z"))


def own(path, default, new):
    """What a worktree's branch changes itself, or None if that can't be told. What it merged in from the default branch isn't from here."""
    try:
        fork = git(path, "merge-base", "HEAD", f"refs/remotes/origin/{default}").strip()
        return set(changed(path, fork)) | new
    except RuntimeError:
        return None


def large(path, f):
    try:
        return os.lstat(os.path.join(path, f)).st_size > LARGE
    except OSError:
        return False


def read(path, f):
    """A file's bytes, or None: it isn't there, isn't a plain file, or is too large."""
    full = os.path.join(path, f)
    try:
        if not stat.S_ISREG(os.lstat(full).st_mode):
            return None
        with open(full, "rb") as file:
            text = file.read(LARGE + 1)
        return text if len(text) <= LARGE else None
    except OSError:
        return None


@lru_cache(None)
def changes(path, base, f, new):
    """([(first line, the line after the last, its lines now, where that is now)], its name now), in terms of the lines of `base`. None instead of the list: it has no lines
    to compare. `new`: git doesn't know it yet."""
    if new:
        text = read(path, f)
        if text == b"" or lost(path):
            return [], f
        return (None if text is None or b"\0" in text else [(1, 1, [line.split(b"\r")[0] for line in text.split(b"\n")], 1)]), f  # without line ends, as git's answer comes
    now = f
    if large(path, f):
        return None, f
    if changed(path, base).get(f) == "D":
        now = moved(path, base).get(f, f)
        if now == f and f in lost(path) and fresh(path):
            return [], f
    out, lines = [], git(path, *DIFF, "--find-renames", "--unified=0", base, "--", *dict.fromkeys([f, now])).split("\n")
    for line in lines:
        m = HUNK.match(line)
        if m:
            at, count = int(m[1]), 1 if m[2] is None else int(m[2])
            at += count == 0  # lines that are only added come after that one
            out.append((at, at + count, [], int(m[3])))
        elif out and line.startswith("+"):
            out[-1][2].append(line[1:].encode("utf-8", "surrogateescape"))
    return (None if not out and any(line.startswith("Binary files ") for line in lines) else out), now


def clash(mine, theirs):
    """The line of the first place that both change, in another way: as git's merge has it, two that only touch do too."""
    at = 0  # both lists go from the top down
    for a, b, text, now in mine:
        while at < len(theirs) and theirs[at][1] < a:
            at += 1
        for i in range(at, len(theirs)):
            c, d, other, _ = theirs[i]
            if c > b:
                break
            if (a, b, tidy(text)) != (c, d, tidy(other)):
                return now
    return None


def tidy(lines):
    """A new file has an empty last line where git's own lists have none."""
    return lines[:-1] if lines and not lines[-1] else lines


def pair(mine, default, here, theirs):
    """What clashes between the worktree and another one, or None."""
    new, other = fresh(mine), fresh(theirs)
    base = git(mine, "merge-base", "HEAD", git(theirs, "rev-parse", "HEAD").strip()).strip()
    both = (set(changed(mine, base)) | new) & (set(changed(theirs, base)) | other)
    for some in (here, own(theirs, default, other) if both else None):
        both = both if some is None else both & some
    both -= {*moved(mine, base).values(), *moved(theirs, base).values()} if both else set()  # these are looked at under their old name
    files = []
    for f in sorted(both)[:MOST]:
        (a, name), (b, other_name) = changes(mine, base, f, f in new), changes(theirs, base, f, f in other)
        if a is None or b is None:  # a picture, say: then it is the same or it isn't
            line = 1 if (a is None) == (b is None) and read(mine, name) != read(theirs, other_name) else None
        else:
            line = clash(a, b)
        if line is not None:
            files.append({"path": name.encode("utf-8", "replace").decode(), "line": max(1, line)})
    return {"path": theirs, "files": files[:FILES]} if files else None


def look(mine, default, others):
    for kept in (fresh, lost, changed, moved, changes):
        kept.cache_clear()
    here = own(mine, default, fresh(mine))
    found = system.together([partial(pair, mine, default, here, other) for other in others])
    return [r for r in found if r and not isinstance(r, Exception)]  # one that can't be read, or has nothing in common, says nothing


def main():
    _mode, mine, default, *others = sys.argv[1:]
    print(json.dumps(look(mine, default, others)))


if __name__ == "__main__":
    main()
