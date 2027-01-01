"""What the Python files of BranchCanopy share: running a program, keeping JSON in a file, and what tells that a comment waits for you. Python 3.9 stdlib only."""
import json
import re
from pathlib import Path

import system


def sh(args, cwd=None, timeout=45, stop=None, **more):
    """What a command prints, or its error. `stop`: ends it, and raises Stopped, as soon as that says True."""
    r = system.run_until(args, stop, cwd, timeout) if stop else system.run(args, cwd=cwd, timeout=timeout, **more)
    if r.returncode:
        said = (r.stderr or r.stdout).strip().split("\n")
        raise RuntimeError(next((l for l in said if l.startswith(("fatal:", "error:"))), said[0]) or f"{args[0]} failed")  # git may first say what it is doing
    return r.stdout


def load(path, default):
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError, RecursionError):
        return default


def save(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    system.write_whole(path, json.dumps(data))


def waiting(talk, mine, state, me):
    """Others' comments (newest first) since your last one, if they mention you, or nobody on a ticket of yours, and it isn't done."""
    needs = []
    for c in talk:
        if c["mine"] or state == "done":
            break
        if not c["app"] and (me in c["to"] if c["to"] else mine):
            needs.append(c)
    return needs


def plain(body):
    import html
    return html.unescape(re.sub(r"<[^>]*>", " ", re.sub(r"</?span[^>]*>", "", body or "")))
