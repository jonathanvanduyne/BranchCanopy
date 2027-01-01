#!/usr/bin/env python3
"""How the files that a branch changes fit together: which one uses which. It reads their `import` lines. Nothing of the project is ever run.

read <worktree> [commit]   prints {files, between, limited} for everything that changed since that commit, or else since the last one. See `read`

It knows JavaScript, TypeScript, Vue, Svelte, Python and style sheets, the short paths of tsconfig.json, and what Nuxt and Vue find by its name without an
`import`. What was read is kept in map/ in BranchCanopy's data folder, so that only files that changed are read again. Python 3.9 stdlib only."""
import hashlib
import json
import os
import posixpath
import re
import sys
import time
from collections import deque
from pathlib import Path

sys.dont_write_bytecode = True
import system
from base import load, save, sh

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
KEEP = os.path.join(HOME, "canopy-data", "map")
WRITTEN = 1  # a new number when `understood` finds other things, so that what was kept before isn't used
CHANGED, FILES, BYTES, SECONDS, WORKTREES, SOME, HOPS = 1000, 30000, 400_000, 25, 12, 6, 3
SCRIPT, TEMPLATE, STYLE, PYTHON = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"}, {".vue", ".svelte", ".astro"}, {".css", ".scss", ".sass", ".less"}, {".py"}
KNOWN = SCRIPT | TEMPLATE | STYLE | PYTHON
ENDS = [".ts", ".tsx", ".vue", ".js", ".jsx", ".svelte", ".mjs", ".astro", ".json", ".d.ts", ".mts", ".cjs", ".scss", ".css", ".sass", ".less"]
TEST = re.compile(r"(^|/)(__tests__|tests?|specs?|e2e|cypress)/|(^|/)(test_[^/]*|conftest)\.py$|[._-](test|spec|cy|e2e|stories)\.\w+$|_test\.py$")


# --- what a file says --------------------------------------------------------------------


CODE = re.compile(r"""("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|/\*.*?(?:\*/|\Z)|//[^\n]*""", re.S)
IMPORT = re.compile(r"""(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)["'`]([^"'`\n$]+)["'`]""")
EXPORT = re.compile(r"\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)")
LISTED = re.compile(r"\bexport\s*\{([^{}]*)\}")
PART = re.compile(r"<(script|style)\b[^>]{0,2000}>|<!--", re.I)
TAG = re.compile(r"<([A-Z][\w.]*|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)")
STYLES = re.compile(r"""@(?:import|use|forward)\s+(?:url\(\s*)?["']([^"']+)["']""")
LINE = re.compile(r"^[ \t]*(?:import[ \t]+([\w., \t]+)|from[ \t]{1,50}(\.*[\w.]*)[ \t]{1,50}import[ \t]{1,50}(\([^)]{0,9000}\)|[^\n]+))", re.M)


def pascal(name):
    return "".join(p[:1].upper() + p[1:] for p in re.split(r"[-_.\s]+", name) if p)


def halves(text):
    """(the scripts, the markup) of a Vue or Svelte file. Without a pattern for all of it: on a file that is broken on purpose, that one would take minutes."""
    scripts, markup, at = [], [], 0
    while True:
        part = PART.search(text, at)
        markup.append(text[at:part.start() if part else len(text)])
        if not part:
            return "\n".join(scripts), " ".join(markup)
        close = f"</{part[1].lower()}>" if part[1] else "-->"
        end = text.find(close, part.end())
        if end < 0:
            return "\n".join(scripts), " ".join(markup)
        if (part[1] or "").lower() == "script":
            scripts.append(text[part.end():end])
        at = end + len(close)


def understood(path, text):
    """{uses: what it names in its imports, tags: components that it draws, gives: names that it exports}"""
    end = posixpath.splitext(path)[1]
    if end in PYTHON:
        text = re.sub(r'""".*?"""|\'\'\'.*?\'\'\'', "", text, flags=re.S)
        uses = []
        for plain, where, names in LINE.findall(text):
            named = [n.split()[0] for n in re.sub(r"#[^\n]*", "", plain or names).replace("\\", " ").strip("() \t").split(",") if n.strip()]
            uses += named if plain else [f"{where}:{n}" for n in named]
        return {"uses": once(uses)}
    if end in STYLE:
        return {"uses": once(STYLES.findall(re.sub(r"/\*.*?(?:\*/|\Z)", "", text, flags=re.S)))}
    out = {}
    if end in TEMPLATE:
        front = re.match(r"---\n(.*?)\n---", text, re.S)  # Astro
        text, markup = halves(text)
        text += f"\n{front[1]}" if front else ""
        out["tags"] = once(pascal(t) for t in TAG.findall(markup))
    code = CODE.sub(lambda m: m[1] or " ", text)
    gives = EXPORT.findall(code) + [n.split(" as ")[-1].strip() for names in LISTED.findall(code) for n in names.split(",")]
    return {**out, "uses": once(IMPORT.findall(code)), "gives": once(g for g in gives if re.fullmatch(r"[A-Za-z_$][\w$]*", g) and g != "default")}


def once(some):
    return list(dict.fromkeys(some))


class Project:
    """The files of a worktree, as git lists them."""

    def __init__(self, root, also=()):
        self.root, self.until, self.limited = root, time.monotonic() + SECONDS, False
        listed = [f for f in sh(["git", "-C", root, "ls-files", "-co", "--exclude-standard", "-z"]).split("\0") if f]
        self.limited = len(listed) > FILES
        self.all = {*listed[:FILES], *also}
        self.code = sorted(f for f in self.all if posixpath.splitext(f)[1] in KNOWN and not f.endswith((".min.js", ".min.css")))
        self.read()
        self.find_names()

    def text(self, path):
        """A file's text, or None for one that is too large, no text, or a link that could lead anywhere."""
        file = os.path.join(self.root, path)
        try:
            about = os.lstat(file)
            if os.path.islink(file) or about.st_size > BYTES:
                return None
            with open(file, encoding="utf-8", errors="strict") as f:
                return f.read()
        except (OSError, ValueError):
            return None

    def read(self):
        kept = os.path.join(KEEP, hashlib.sha256(self.root.encode()).hexdigest()[:24] + ".json")
        before, self.said = load(kept, {}), {}
        before = before.get("files", {}) if isinstance(before, dict) and before.get("written") == WRITTEN else {}
        news = len(before) != len(self.code)
        for path in self.code:
            try:
                about = os.lstat(os.path.join(self.root, path))
            except OSError:
                continue  # deleted
            mark = f"{about.st_mtime_ns}-{about.st_size}"
            known = before.get(path)
            if not known or known.get("mark") != mark:
                if time.monotonic() > self.until:
                    self.limited = True
                    continue
                text, news = self.text(path), True
                known = {**(understood(path, text) if text else {}), "mark": mark}
            self.said[path] = known
        if news:
            save(kept, {"written": WRITTEN, "files": self.said})
            for old in sorted(Path(KEEP).glob("*.json"), key=lambda f: -f.stat().st_mtime)[WORKTREES:]:
                old.unlink(missing_ok=True)

    # --- which file a name means ---

    def find_names(self):
        self.homes = sorted({posixpath.dirname(f) for f in self.all if posixpath.basename(f) == "package.json"}, key=len, reverse=True)
        self.packages, self.auto = {}, False
        for home in self.homes:
            about = self.settings(posixpath.join(home, "package.json"))
            if isinstance(about.get("name"), str):
                self.packages[about["name"]] = home
            needs = {k for part in ("dependencies", "devDependencies") if isinstance(about.get(part), dict) for k in about[part]}
            self.auto = self.auto or bool(needs & {"nuxt", "nuxt3", "nuxt-nightly", "unplugin-auto-import"})
        self.short = [s for f in sorted(self.all) if re.fullmatch(r"(?:.*/)?[tj]sconfig(?:\.\w+)?\.json", f) for s in self.shorts(f)]
        self.short.sort(key=lambda s: (-len(s[0]), -len(s[1])))
        self.parts, self.given, self.modules = {}, {}, {}
        for f in self.code:
            stem, end = posixpath.splitext(posixpath.basename(f))
            if end in TEMPLATE or end in (".tsx", ".jsx"):
                for name in self.called(f, stem):
                    self.parts.setdefault(name, []).append(f)
            if end in SCRIPT and self.auto and re.search(r"(^|/)(composables|stores|utils)/", f) and not TEST.search(f):
                for name in self.said.get(f, {}).get("gives", []):
                    self.given.setdefault(name, []).append(f)
            if end in PYTHON:
                self.modules.setdefault(stem, []).append(f)

    @staticmethod
    def called(path, stem):
        """The names that Vue and Nuxt know a component by: its own, and with the folders under components/ before it."""
        words = lambda name: re.findall(r"[A-Z][^A-Z]*", pascal(name))
        stem = re.sub(r"\.(client|server|global)$", "", stem)
        own = words(stem) if stem != "index" else []
        before = [w for p in path.split("components/", 1)[1].split("/")[:-1] for w in words(p)] if "/components/" in f"/{path}" else []
        twice = next((n for n in range(min(len(own), len(before)), 0, -1) if before[-n:] == own[:n]), 0)  # common/dropdown/DropdownItem.vue is CommonDropdownItem
        return {"".join(n) for n in (own, before[:len(before) - twice] + own) if n}

    def settings(self, path):
        text = self.text(path) if path in self.all else None
        try:
            found = json.loads(re.sub(r",(\s*[}\]])", r"\1", CODE.sub(lambda m: m[1] or " ", text))) if text else {}
        except (ValueError, RecursionError):
            found = {}
        return found if isinstance(found, dict) else {}

    def shorts(self, path, deep=0):
        """[(folder that it counts in, what a path begins with, what it ends with, [folders it stands for])]"""
        about, here, out = self.settings(path), posixpath.dirname(path), []
        options = about.get("compilerOptions") if isinstance(about.get("compilerOptions"), dict) else {}
        base = posixpath.normpath(posixpath.join(here, options["baseUrl"])) if isinstance(options.get("baseUrl"), str) else here
        for name, targets in (options.get("paths") if isinstance(options.get("paths"), dict) else {}).items():
            before, star, after = name.partition("*")
            out.append((here, before, after if star else None, [posixpath.normpath(posixpath.join(base, t)) for t in targets if isinstance(t, str)] if isinstance(targets, list) else []))
        if "baseUrl" in options:
            out.append((here, "", "", [posixpath.join(base, "*")]))
        more = about.get("extends")
        for other in [more] if isinstance(more, str) else more if isinstance(more, list) else []:
            if isinstance(other, str) and other.startswith(".") and deep < 4:
                file = posixpath.normpath(posixpath.join(here, other))
                out += [(here, *s[1:]) for s in self.shorts(file if file.endswith(".json") else f"{file}.json", deep + 1)]
        return out

    def file(self, path):
        """The file that is meant by a path that may lack its end."""
        path = posixpath.normpath(path)
        if path.startswith(".."):
            return None
        stem, end = posixpath.splitext(path)
        tries = [path, *(path + e for e in ENDS)]
        if end in (".js", ".jsx", ".mjs"):  # TypeScript names what will be there once it is built
            tries += [stem + e for e in (".ts", ".tsx", ".mts")]
        folder, name = posixpath.split(path)
        tries += [posixpath.join(folder, f"_{name}{e}") for e in ("", ".scss", ".sass")] + [posixpath.join(path, f"index{e}") for e in ENDS]
        return next((t for t in tries if t in self.all), None)

    def home(self, path):
        return next((h for h in self.homes if not h or path.startswith(h + "/")), "")

    def meant(self, path, name):
        """The file of the project that an import in `path` means, or None: then it is a package from elsewhere."""
        if posixpath.splitext(path)[1] in PYTHON:
            return self.module(path, name)
        name = re.sub(r"[?#].*$", "", name) if not name.startswith("#") else name
        here, home = posixpath.dirname(path), self.home(path)
        if name.startswith("."):
            return self.file(posixpath.join(here, name))
        if posixpath.splitext(path)[1] in STYLE and self.file(posixpath.join(here, name)):
            return self.file(posixpath.join(here, name))
        for folder, before, after, targets in self.short:
            if folder and not path.startswith(folder + "/"):
                continue
            if after is None and name != before or after is not None and not (name.startswith(before) and name.endswith(after) and len(name) >= len(before) + len(after)):
                continue
            star = name[len(before):len(name) - len(after or "")] if after is not None else ""
            found = next((f for t in targets for f in [self.file(t.replace("*", star, 1))] if f), None)
            if found:
                return found
        if re.match(r"(~~|@@)/", name):
            return self.file(posixpath.join(home, name[3:]))
        if re.match(r"[~@]/", name):
            return next((f for to in ("src", "app", "") for f in [self.file(posixpath.join(home, to, name[2:]))] if f), None)
        if name.startswith("#shared/"):
            return self.file(posixpath.join(home, name[1:]))
        if name.startswith("/"):
            return self.file(posixpath.join(home, name[1:]))
        for package, folder in self.packages.items():
            if name == package or name.startswith(package + "/"):
                rest = name[len(package) + 1:]
                return next((f for to in ("", "src") for f in [self.file(posixpath.join(folder, to, rest))] if f), None)
        if re.match(r"(src|components|layouts|pages|boot|stores|assets)/", name):  # Quasar's own
            return self.file(posixpath.join(home, name)) if name.startswith("src/") else self.file(posixpath.join(home, "src", name))
        return None

    def module(self, path, name):
        where, _, what = name.partition(":")
        dots = len(where) - len(where.lstrip("."))
        parts = [p for p in where.strip(".").split(".") if p]
        if dots:
            here = posixpath.dirname(path)
            for _ in range(dots - 1):
                here = posixpath.dirname(here)
            bases = [here]
        else:
            bases, here = [], posixpath.dirname(path)
            while True:
                bases.append(here)
                if not here:
                    break
                here = posixpath.dirname(here)
            bases.append("src")
        for base in bases:
            at = posixpath.join(base, *parts)
            for t in ([posixpath.join(at, f"{what}.py")] if what else []) + [f"{at}.py", posixpath.join(at, "__init__.py")]:
                if t in self.all and t != path:
                    return t
        alone = self.modules.get(parts[0], []) if len(parts) == 1 and not dots and parts[0] not in getattr(sys, "stdlib_module_names", ()) else []
        return alone[0] if len(alone) == 1 and alone[0] != path else None

    def nearest(self, path, some):
        """Of files with the same name the one that shares most folders with `path`, or None if that is two."""
        def shared(other):
            n = 0
            for a, b in zip(path.split("/")[:-1], other.split("/")[:-1]):
                if a != b:
                    break
                n += 1
            return n
        some = sorted((f for f in some if f != path), key=shared, reverse=True)
        return None if not some or len(some) > 1 and shared(some[0]) == shared(some[1]) else some[0]

    def uses(self, path):
        """The files that this one uses, in the order in which it names them."""
        said = self.said.get(path, {})
        found = [self.meant(path, name) for name in said.get("uses", [])]
        there = {n for f in found if f for n in self.called(f, posixpath.splitext(posixpath.basename(f))[0])}
        found += [self.nearest(path, self.parts[tag]) for tag in said.get("tags", []) if tag in self.parts and tag not in there]  # without an import, by its name
        if self.given and posixpath.splitext(path)[1] in SCRIPT | TEMPLATE:
            text = self.text(path) or ""
            own = set(said.get("gives", []))
            code = "\n".join(halves(text)) if posixpath.splitext(path)[1] in TEMPLATE else text
            words = once(re.findall(r"[A-Za-z_$][\w$]*", CODE.sub(" ", code)))
            found += [self.nearest(path, self.given[w]) for w in words if w in self.given and w not in own]
        return [f for f in once(found) if f and f != path]


# --- the map -----------------------------------------------------------------------------


def changes(root, since):
    """{path: "A", "M" or "D"}, with what isn't committed yet."""
    if since and not re.fullmatch(r"[0-9a-f]{40,64}", since):
        raise SystemExit("That isn't a commit")
    git = lambda *args: [f for f in sh(["git", "-C", root, "--no-optional-locks", *args]).split("\0") if f]
    try:
        names = git("diff", "--name-status", "-z", "--no-renames", "--no-ext-diff", since or "HEAD", "--")
    except RuntimeError:  # nothing is committed yet
        names = []
    out = {path: status[0] if status[0] in "AMD" else "M" for status, path in zip(names[::2], names[1::2])}
    return {**out, **{f: "A" for f in git("ls-files", "-o", "--exclude-standard", "-z") if f not in out}}


def read(root, since=None):
    """{files: [{path, status, test, uses, others, some, tests}], between: [{path, uses}], limited}
    `uses`: the files of the map that it uses, `also`: some that it uses and that didn't change. `others`: how many files that didn't change use it too, and `some` of them. `tests`: what tests it.
    `between`: files that didn't change, but lie on the way from one that did to another."""
    changed = changes(root, since)
    limited = len(changed) > CHANGED
    changed = dict(list(changed.items())[:CHANGED])
    project = Project(root, changed)  # with those that are gone: whoever still uses one of them should show
    uses = {f: project.uses(f) for f in project.code}
    users = {}
    for f, some in uses.items():
        for u in some:
            users.setdefault(u, []).append(f)
    is_test = {f: bool(TEST.search(f)) for f in {*uses, *changed}}
    above = lambda f: [u for u in users.get(f, []) if not is_test.get(u)]
    between = {}
    for f in changed:  # one that no changed file uses: does one lead to it over others?
        if is_test[f] or any(u in changed for u in above(f)):
            continue
        came, todo = {f: None}, deque([(f, 0)])
        while todo:
            at, far = todo.popleft()
            hit = next((u for u in above(at) if u in changed and u not in came), None) if at != f else None
            if hit:
                down, step = hit, at
                while step != f:
                    between.setdefault(step, [])
                    down, step = step, came[step]
                break
            if far < HOPS:
                for u in above(at):
                    if u not in came and u not in changed:
                        came[u] = at
                        todo.append((u, far + 1))
    shown = {*changed, *between}
    files = []
    for path, status in changed.items():
        others = [u for u in above(path) if u not in shown]
        files.append({"path": path, "status": status, "test": is_test[path], "uses": [u for u in uses.get(path, []) if u in shown and not is_test.get(u)],
                      "others": len(others), "some": others[:SOME], "also": [u for u in uses.get(path, []) if u not in shown][:SOME], "tests": [u for u in users.get(path, []) if is_test.get(u)][:SOME]})
    return {"files": files, "between": [{"path": f, "uses": [u for u in uses.get(f, []) if u in shown and not is_test.get(u)]} for f in between], "limited": limited or project.limited}


def main():
    if len(sys.argv) not in (3, 4) or sys.argv[1] != "read":
        raise SystemExit("Use it as: map.py read <worktree> [commit]")
    print(json.dumps(read(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)))


if __name__ == "__main__":
    main()
