"""Which worktrees change the same lines: what git couldn't merge by itself. Usage: clash.py look <worktree> <default branch, or ""> <other worktree>…

Prints [{path, files: [{path, line}], more}], without the worktrees that don't clash. `line`: where that is in the first worktree now, `more`: how many files
weren't looked at. What isn't committed yet counts too. Two that change one file in different places are fine, and so are two that did the same.

Only reads: git's index stays as it is."""
import hashlib
import json
import os
import re
import sys
from functools import partial

import system
from base import sh

FILES, LARGE = 25, 1024 * 1024  # files of two worktrees that are compared, and the size of a new one that is read
HUNK = re.compile(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,\d+)? @@")
# The same way to compare as git's merge has
DIFF = ["diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "--ignore-submodules", "--diff-algorithm=histogram", "--no-indent-heuristic"]


def git(path, *args):
    return sh(["git", "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", *args], path, errors="surrogateescape")


def names(text):
    return {f for f in text.split("\0") if f and not f.endswith("/")}


def fresh(path):
    """The files that git doesn't know yet."""
    return names(git(path, "ls-files", "--others", "--exclude-standard", "-z"))


def own(path, default, new):
    """What a worktree's branch changes itself, or None if that can't be told. What it merged in from the default branch isn't from here."""
    try:
        fork = git(path, "merge-base", "HEAD", f"refs/remotes/origin/{default}").strip()
        return names(git(path, *DIFF, "--name-only", "-z", fork)) | new
    except RuntimeError:
        return None


def whole(path, f):
    """What tells one version of a file from another, where there are no lines to compare. None: it isn't there."""
    full = os.path.join(path, f)
    try:
        if os.path.islink(full) or not os.path.isfile(full):
            return os.readlink(full) if os.path.islink(full) else None
        h, size = hashlib.sha1(), os.path.getsize(full)
        with open(full, "rb") as file:
            h.update(file.read(LARGE))
        return f"{size} {h.hexdigest()}"
    except OSError:
        return None


def changes(path, base, f, new):
    """[(first line, the line after the last, its lines now, where that is now)] in terms of the lines of `base`, or None if it has no lines to compare."""
    if f in new:
        try:
            with open(os.path.join(path, f), "rb") as file:
                text = file.read(LARGE + 1)
        except OSError:
            return None
        return None if len(text) > LARGE or b"\0" in text else [(1, 1, text.split(b"\n"), 1)]
    out = []
    for line in git(path, *DIFF, "--unified=0", base, "--", f).split("\n"):
        m = HUNK.match(line)
        if m:
            at, count = int(m[1]), 1 if m[2] is None else int(m[2])
            at += count == 0  # lines that are only added come after that one
            out.append((at, at + count, [], int(m[3])))
        elif out and line.startswith("+"):
            out[-1][2].append(line[1:].encode("utf-8", "surrogateescape"))
    return out or None


def clash(mine, theirs):
    """The line of the first place that both change, in another way: as git's merge has it, two that only touch do too."""
    for a, b, text, now in mine:
        for c, d, other, _ in theirs:
            if a <= d and c <= b and (a, b, tidy(text)) != (c, d, tidy(other)):
                return now
    return None


def tidy(lines):
    """A new file has an empty last line where git's own lists have none."""
    return lines[:-1] if lines and not lines[-1] else lines


def pair(mine, default, here, new, theirs):
    """What clashes between the worktree and another one, or None."""
    other = fresh(theirs)
    base = git(mine, "merge-base", "HEAD", git(theirs, "rev-parse", "HEAD").strip()).strip()
    both = (names(git(mine, *DIFF, "--name-only", "-z", base)) | new) & (names(git(theirs, *DIFF, "--name-only", "-z", base)) | other)
    for some in (here, own(theirs, default, other) if both else None):
        both = both if some is None else both & some
    files = []
    for f in sorted(both)[:FILES]:
        a, b = changes(mine, base, f, new), changes(theirs, base, f, other)
        if a and b:
            line = clash(a, b)
        else:
            line = None if whole(mine, f) == whole(theirs, f) else 1
        if line is not None:
            files.append({"path": f.encode("utf-8", "replace").decode(), "line": max(1, line)})
    return {"path": theirs, "files": files, "more": max(0, len(both) - FILES)} if files else None


def look(mine, default, others):
    new = fresh(mine)
    here = own(mine, default, new)
    found = system.together([partial(pair, mine, default, here, new, other) for other in others])
    return [r for r in found if r and not isinstance(r, Exception)]  # one that can't be read, or has nothing in common, says nothing


def main():
    _mode, mine, default, *others = sys.argv[1:]
    print(json.dumps(look(mine, default, others)))


if __name__ == "__main__":
    main()
