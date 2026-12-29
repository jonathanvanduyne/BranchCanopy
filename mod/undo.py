"""What each request to the AI tool changed, and the way back. Usage: undo.py begin|end|keep|list|changes|back <data folder> <worktree> [id]

begin, end    a request starts, or is finished: the files are remembered before and after it
keep          the files as they are now, for tools whose requests can't be seen
list          prints [{id, at, label, files, open, back}], the newest first
changes ID    prints {files: [{path, change}], now: [...]}: what the request changed, and what going back would change now
back ID       the files as they were before it. The state until then is kept first, so that this can be undone too

The copies are git objects in a store of their own, in the data folder: the repository gets no refs, no objects and no changes to its index, and commits
stay as they are. Files that git ignores are not remembered, nor are new files over 10 MB; neither is ever overwritten or deleted. Kept for 14 days."""
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timedelta

import system
from stack import name_of
from status import load, save

DAYS, MOST, LARGE = 14, 60, 10 * 1024 * 1024


class Store:
    def __init__(self, data, path):
        self.path = path
        self.root = os.path.join(data, "undo", name_of(path))
        self.file = os.path.join(self.root, "requests.json")
        self.objects, self.index = (os.path.join(path, p) for p in self.git("rev-parse", "--git-path", "objects", "--git-path", "index").splitlines())
        self.entries = load(self.file, [])

    def git(self, *args, index=None, text=None):
        """git in the worktree. With an index of its own it works beside the real one, and new objects go into today's store."""
        env = dict(os.environ)
        if index:
            today = os.path.join(self.root, "objects", f"{datetime.now():%Y-%m-%d}")
            os.makedirs(today, exist_ok=True, mode=0o700)
            days = [os.path.join(self.root, "objects", d) for d in os.listdir(os.path.join(self.root, "objects"))]
            others = [self.objects, *(d for d in days if d != today)] if args[0] in ("diff-tree", "read-tree", "checkout-index") else [self.objects]
            env.update(GIT_INDEX_FILE=index, GIT_OBJECT_DIRECTORY=today, GIT_ALTERNATE_OBJECT_DIRECTORIES=os.pathsep.join(json.dumps(system.tidy(p), ensure_ascii=False) for p in others))
        more = {} if text is None else {"input": text}
        r = system.run(["git", "--no-optional-locks", "--literal-pathspecs", "-c", "core.quotePath=false", "-c", "core.fsmonitor=false", "-c", "core.splitIndex=false", "-c", f"core.hooksPath={system.tidy(self.root)}/none", *args],
                       cwd=self.path, env=env, timeout=300, errors="surrogateescape", **more)
        if r.returncode:
            raise RuntimeError((r.stderr.strip().split("\n") or [""])[-1][:300] or f"git {args[0]} failed")
        return r.stdout

    def scratch(self):
        """A folder for an index that is thrown away."""
        os.makedirs(self.root, exist_ok=True, mode=0o700)
        return tempfile.TemporaryDirectory(dir=self.root)

    def tree(self):
        """The worktree's files as they are now, as a git tree. Starts from a copy of the real index, so only changed files are read."""
        import shutil
        with self.scratch() as folder:
            index = os.path.join(folder, "index")
            if os.path.exists(self.index):
                shutil.copy2(self.index, index)  # with its time: git goes by it to tell which files it has to read
            changed = self.git("diff-files", "--name-only", "--ignore-submodules=all", "-z", index=index).split("\0")
            new = [f for f in self.git("ls-files", "--others", "--exclude-standard", "-z", index=index).split("\0") if f and not f.endswith("/") and self.small(f)]
            self.git("update-index", "--add", "--remove", "-z", "--stdin", index=index, text="".join(f"{f}\0" for f in dict.fromkeys([*changed, *new]) if f))
            return self.git("write-tree", index=index).strip()

    def small(self, f):
        try:
            return os.lstat(os.path.join(self.path, f)).st_size <= LARGE
        except OSError:
            return False

    def between(self, a, b):
        """[(A, M, D or T, path)] from one tree to another. Submodules are left alone."""
        if a == b:
            return []
        with self.scratch() as folder:
            parts = self.git("diff-tree", "-r", "-z", "--raw", "--no-renames", a, b, index=os.path.join(folder, "index")).split("\0")
        return [(how.split(" ")[4][0], f) for how, f in zip(parts[::2], parts[1::2]) if "160000" not in how]

    def keep(self):
        """Saves the list, without what is too old, and deletes the copies that only that needed."""
        first = datetime.now() - timedelta(days=DAYS)
        self.entries = [e for e in self.entries if e["at"] / 1000 >= first.timestamp()][-MOST:]
        save(self.file, self.entries)
        folder = os.path.join(self.root, "objects")
        for day in os.listdir(folder) if os.path.isdir(folder) else []:
            if day < f"{first:%Y-%m-%d}":
                system.delete_rest(os.path.join(folder, day))

    def add(self, before, **more):
        at = max(int(time.time() * 1000), (self.entries[-1]["id"] + 1) if self.entries else 0)
        self.entries.append({"id": at, "at": at, "before": before, **more})

    def open(self):
        return self.entries[-1] if self.entries and "after" not in self.entries[-1] else None

    def close(self, tree):
        """The last request ends here. One that changed nothing is forgotten."""
        entry = self.open()
        if not entry:
            return
        files = len(self.between(entry["before"], tree))
        if not files:
            self.entries.pop()
            return
        from sessions import last
        entry.update(after=tree, files=files, label=last(self.path, entry["at"] / 1000) or "")

    def find(self, id):
        entry = next((e for e in self.entries if e["id"] == id), None)
        if not entry:
            raise RuntimeError("That one is no longer kept.")
        return entry


def back(store, id):
    """Only files that differ are touched. One that git doesn't show (ignored, or too large to be remembered) stays, even if an older file had its name."""
    entry = store.find(id)
    if store.open():
        raise RuntimeError("The chat is still working. Stop it, or wait until it is done.")
    now, target = store.tree(), entry["before"]
    changes = store.between(now, target)
    kept = [f for how, f in changes if how == "A" and os.path.lexists(os.path.join(store.path, f))]
    if not changes:
        return {"files": 0, "kept": []}
    store.add(now, after=target, files=len(changes), label=entry.get("label") or "", back=True)
    store.keep()  # before the first file changes
    for how, f in changes:
        if how == "D":
            remove(store.path, f)
    with store.scratch() as folder:
        index = os.path.join(folder, "index")
        store.git("read-tree", target, index=index)
        store.git("checkout-index", "-f", "-z", "--stdin", index=index, text="".join(f"{f}\0" for how, f in changes if how != "D" and f not in kept))
    return {"files": len(changes) - len(kept), "kept": kept}


def remove(root, f):
    """Deletes a file, and the folders that it leaves empty."""
    try:
        os.remove(os.path.join(root, f))
        folder = os.path.dirname(f)
        while folder:
            os.rmdir(os.path.join(root, folder))
            folder = os.path.dirname(folder)
    except FileNotFoundError:
        pass
    except OSError:
        if os.path.lexists(os.path.join(root, f)):
            raise


def shown(files):
    return [{"path": f.encode("utf-8", "replace").decode(), "change": how} for how, f in files]


def main():
    mode, data, path, *rest = sys.argv[1:]
    lock = system.hold(os.path.join(data, "undo", f"{name_of(path)}.lock"), 60)
    if lock is None:
        raise RuntimeError("Still busy with this worktree's files. Try again in a moment.")
    store = Store(data, path)
    if mode == "list":
        out = [{k: e.get(k) for k in ("id", "at", "label", "files", "back", "kept")} | {"open": "after" not in e} for e in reversed(store.entries)]
    elif mode == "changes":
        entry = store.find(int(rest[0]))
        out = {"files": shown(store.between(entry["before"], entry.get("after") or entry["before"])), "now": shown(store.between(store.tree(), entry["before"]))}
    elif mode == "back":
        out = back(store, int(rest[0]))
    else:
        tree = store.tree()
        if mode == "keep":
            if not store.open():
                store.add(tree, after=tree, files=0, label="", kept=True)
        elif mode == "begin":
            store.close(tree)  # one that nobody saw the end of
            store.add(tree)
        else:
            store.close(tree)
        store.keep()
        out = {"open": bool(store.open())}
    print(json.dumps(out))


if __name__ == "__main__":
    main()
