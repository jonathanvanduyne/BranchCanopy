#!/usr/bin/env python3
"""How the files that a branch changes fit together: which one uses which. It reads their `import` lines. Nothing of the project is ever run.

read <worktree> [commit]   prints {files, between, limited} for everything that changed since that commit, or else since the last one. See `read`

It knows JavaScript, TypeScript, Vue, Svelte, Astro, Python and style sheets, the short paths of tsconfig.json, and what Nuxt and Vue find by its name without an
`import`. What was read is kept in map/ in BranchCanopy's data folder, so that only files that changed are read again. Python 3.9 stdlib only."""
import hashlib
import json
import os
import posixpath
import re
import stat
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
NAMES, LETTERS, SHORTS, EACH, LINES = 500, 20_000_000, 200, 100, 4000  # names kept of a file, letters of all names, short paths, and what the map draws: of a file, and of all
SCRIPT, TEMPLATE, STYLE, PYTHON = {".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"}, {".vue", ".svelte", ".astro"}, {".css", ".scss", ".sass", ".less"}, {".py"}
KNOWN = SCRIPT | TEMPLATE | STYLE | PYTHON
ENDS = [".ts", ".tsx", ".vue", ".js", ".jsx", ".svelte", ".mjs", ".astro", ".json", ".d.ts", ".mts", ".cjs", ".scss", ".css", ".sass", ".less"]
TEST = re.compile(r"(^|/)(__tests__|tests?|specs?|e2e|cypress)/|(^|/)(test_[^/]*|conftest)\.py$|[._-](test|spec|cy|e2e|stories)\.\w+$|_test\.py$")


# --- what a file says --------------------------------------------------------------------


# No pattern here may try the same text again and again: a file that is broken on purpose would take minutes, and nothing can interrupt it.
SPECIAL = re.compile(r"""["'`]|//|/\*|/""")
STRING = {q: re.compile(rf"{q}(?:\\.|[^{q}\\{line}])*(?:{q}|\\?\Z|)", re.S) for q, line in (('"', r"\n"), ("'", r"\n"), ("`", ""))}  # also one that never ends
PIECE = re.compile(r"\\.|\[(?:\\.|[^\]\\\n]){0,200}\]|[^/\\\[\n]{1,200}")
EXPORT = re.compile(r"\bexport\s+(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|enum)\s+([A-Za-z_$][\w$]*)")
LISTED = re.compile(r"\bexport\s*(?:(?:const|let|var)\s*)?\{([^{}]*)\}")
LOCAL = re.compile(r"\b(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)")
TAKEN = re.compile(r"\b(?:const|let|var)\s{1,9}([{\[][^;()]{0,500}?[}\]])\s{0,9}(?::[^=;]{0,100})?=")
WORD = re.compile(r"(?<![\w$])[\w$]+(?![\w$])(?!\s+as\b|\s*:)")
# What may come from a file without an import: what is called, a name such as currentUser or MAX_ITEMS, and a plain one where a value is
CALL = re.compile(r"(?<![\w$])(?:(?<=\.\.\.)|(?<!\.))([A-Za-z_$][\w$]*)(?:<[^<>()]{0,200}>)?\(")
NAME = re.compile(r"(?<![\w$])(?:(?<=\.\.\.)|(?<!\.))([A-Z][\w$]*|[a-z_$][a-z0-9_$]*[A-Z][\w$]*)")
VALUE = re.compile(r"""(?:\b(?:in|of)\s|[(,=]\s?)([a-z_$][a-z0-9_$]*)(?=\s?[),;"'\n])""")
PART = re.compile(r"<(script|style)\b([^>]{0,2000})>|<!--", re.I)
TAG = re.compile(r"<([A-Z]\w*|[a-z][a-z0-9]*(?:-[a-z0-9]+)+)")
STYLES = re.compile(r"@(?:import|use|forward)\s{1,50}([^;{}]{1,1000})")
LINE = re.compile(r"^[ \t]*(?:import[ \t]+([\w., \t]+)|from[ \t]{1,50}([\w.]*)[ \t]{1,50}import[ \t]{1,50}(\([^)]{0,9000}\)|(?:\\\n|[^\n])+))", re.M)
# Python's own modules, for Python 3.9, which can't name them itself: those that a project may have a file called like.
OWN = frozenset(getattr(sys, "stdlib_module_names", ())) - {"test"} or frozenset("""abc argparse array ast asyncio base64 bisect builtins calendar cmd code codecs collections concurrent configparser contextlib contextvars copy csv
dataclasses datetime decimal difflib dis email enum errno fractions functools gc getpass gettext glob gzip hashlib heapq hmac html http imaplib importlib inspect io ipaddress itertools json keyword locale logging
mailbox math mimetypes multiprocessing numbers operator os parser pathlib pickle pkgutil platform plistlib pprint profile queue random re resource sched secrets select selectors shelve shlex shutil signal site smtplib socket
socketserver sqlite3 ssl stat statistics string struct subprocess symtable sys sysconfig tarfile tempfile textwrap threading time timeit token tokenize trace traceback types typing unicodedata unittest urllib
uuid venv warnings wave weakref webbrowser xml zipfile zlib zoneinfo""".split())


def pascal(name):
    return "".join(p[:1].upper() + p[1:] for p in re.split(r"[-_.\s]+", name) if p)


def halves(text):
    """(the scripts, the markup, the styles, the files that stand for one of them) of a Vue, Svelte or Astro file. Without one pattern for all of it: on a broken file that takes minutes."""
    scripts, styles, markup, src, at = [], [], [], [], 0
    front = re.match(r"---\n(.*?)\n---", text, re.S)  # Astro
    if front:
        scripts.append(front[1])
        at = front.end()
    while True:
        part = PART.search(text, at)
        markup.append(text[at:part.start() if part else len(text)])
        if not part:
            break
        at = part.end()
        if part[1]:
            src += re.findall(r"""\bsrc=["']([^"']+)["']""", part[2])
            if part[2].endswith("/"):
                continue
        end = text.find(f"</{part[1].lower()}>" if part[1] else "-->", at)
        if end < 0:
            break
        if part[1]:
            (scripts if part[1].lower() == "script" else styles).append(text[at:end])
        at = end + 3
    return "\n".join(scripts), " ".join(markup), "\n".join(styles), src


def begins_pattern(text, at):
    """Can the slash at this place begin a pattern, such as /[`'"]/? Else it divides, or ends a tag."""
    before = text[max(0, at - 80):at].rstrip()
    return not before or before[-1] in "(,=:[!&|?{;+" or before.endswith(("=>", "return"))


def pieces(text):
    """(where it begins, where it ends, what it is: a quote, "/" for a pattern, or "//" for a comment) for all that isn't code."""
    at, closed = 0, True
    while True:
        m = SPECIAL.search(text, at)
        if not m:
            return
        start, what = m.start(), m[0]
        if what == "//":
            end = text.find("\n", start)
            end = len(text) if end < 0 else end
        elif what == "/*":
            end = text.find("*/", start + 2) + 2 if closed else 1
            closed = end > 1
            what = "//"
            if not closed:  # no comment: part of something else
                at = start + 2
                continue
        elif what == "/":
            end = start + 1
            while begins_pattern(text, start) if end == start + 1 else end < start + 300:
                part = PIECE.match(text, end)
                if not part:
                    break
                end = part.end()
            if end == start + 1 or text[end:end + 1] != "/":
                at = start + 1
                continue
            end += 1
        else:
            end = STRING[what].match(text, start).end()
        yield start, end, what
        at = end


def script(text):
    """(what it imports, the code without its strings and comments). An `import` that only stands in a string isn't one."""
    uses, out, tail, at = [], [], "", 0
    for start, end, what in pieces(text):
        piece, said, at = text[at:start], text[start:end], end
        left = " "
        if what in "\"'`":
            before = (tail + piece[-60:]).rstrip()
            named = before[:-1].rstrip().endswith(("import", "require")) if before.endswith("(") else before.endswith(("import", "from"))
            inner = said[1:-1] if said.endswith(what) and len(said) > 1 else said[1:]
            if named and "$" not in inner and "\n" not in inner:
                uses.append(inner)
            left = f'"{inner}"' if named and inner.startswith("#") else '""'
            if what == "`":
                left = f" {' '.join(re.findall(r'[$][{]([^{}]*)[}]', said))} "
                if "\n" in said:  # perhaps it is only a ` in the text of a page, and what follows is code
                    uses += re.findall(r"""(?:\bimport\s?\(|\brequire\s?\(|\bfrom)\s?["']([^"'\n$]{1,300})["']""", said)
        out += [piece, left]
        tail = (tail + piece[-60:] + left[-60:])[-60:]
    return uses, "".join([*out, text[at:]])


def bound(code):
    """The names that the code has from an import, or makes itself. Those from #imports and #components are Nuxt's way to name what it finds: they count as found."""
    names, at = set(LOCAL.findall(code)), 0
    for some in TAKEN.findall(code):
        names.update(WORD.findall(re.sub(r"=[^,}\]]*", "", some)))  # without what stands for a missing one
    while True:
        m = re.compile(r"\bimport\b").search(code, at)
        if not m:
            return names
        at, end = m.end(), code.find("from", m.end(), m.end() + 3000)
        if end > 0 and re.fullmatch(r"[\w$\s{},*]*", code[at:end]):
            if not code[end + 4:end + 20].lstrip().startswith(('"#imports', '"#components')):
                names.update(WORD.findall(code[at:end]))
            at = end + 4


def styled(text, lines=False):
    """`lines`: an import ends with its line, as in .sass."""
    text = text.replace("\n", ";\n") if lines else text
    text = re.sub(r"^[ \t]*//[^\n]*", "", re.sub(r"/\*.*?(?:\*/|\Z)", "", text, flags=re.S), flags=re.M)
    return [a or b for said in STYLES.findall(text) for a, b in re.findall(r"""url\(\s*([^"')\s]+)|["']([^"']+)["']""", said.split(" with ")[0])]


def understood(path, text, auto=False):
    """{uses: what it names in its imports, tags: components that it draws, gives: names that it exports, calls: what it uses without having it from anywhere, only
    asked for when the project finds such names by itself}"""
    end = posixpath.splitext(path)[1]
    if end in PYTHON:
        text = re.sub(r'""".*?"""|\'\'\'.*?\'\'\'', "", text, flags=re.S)
        uses = []
        for plain, where, names in LINE.findall(text):
            named = [n.split()[0] for n in re.sub(r"#[^\n]*", "", plain or names).replace("\\", " ").strip("() \t").split(",") if n.strip()]
            uses += named if plain else [f"{where}:{n}" for n in named]
        return {"uses": few(uses)}
    if end in STYLE:
        return {"uses": few(styled(text, end == ".sass"))}
    markup, styles, src = "", "", []
    if end in TEMPLATE:
        text, markup, styles, src = halves(text)
    uses, code = script(text)
    has = bound(code)
    gives = EXPORT.findall(code) + [re.split(r"\bas\b|:", n)[-1].split("=")[0].strip() for names in LISTED.findall(code) for n in names.split(",")]
    return {"uses": few(uses + src + styled(styles)), "gives": few(g for g in gives if re.fullmatch(r"[A-Za-z_$][\w$]*", g) and g != "default"),
            "tags": few(t for t in map(pascal, TAG.findall(markup)) if t not in has), "calls": few(n for found in (CALL, NAME, VALUE) for n in found.findall(f"{code}\n{markup}") if n not in has) if auto else []}


def once(some):
    return list(dict.fromkeys(some))


def few(names):
    """No more than a file that somebody wrote has: what is kept goes on the disk."""
    return [n for n in once(names) if len(n) <= 300 and n.isprintable()][:NAMES]


def sound(known, mark):
    """Is this what `understood` gave for the file as it is now?"""
    return isinstance(known, dict) and known.get("mark") == mark and all(k == "mark" or isinstance(v, list) and all(isinstance(n, str) for n in v) for k, v in known.items())


def git(root, *args):
    """Reading only: git runs nothing that the repository's own settings name, and writes nothing that would look like a change."""
    return [f for f in sh(["git", "--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false", "-C", root, *args]).split("\0") if f]


def tidy():
    """Keeps what belongs to the worktrees that were looked at last, and nothing that was left half written."""
    def age(file):
        try:
            return time.time() - file.stat().st_mtime
        except OSError:
            return 0  # another one just took it away
    kept = sorted(Path(KEEP).glob("*.json"), key=age)
    for old in [*kept[WORKTREES:], *(f for f in Path(KEEP).glob("*.json.*") if age(f) > 3600)]:
        old.unlink(missing_ok=True)


class Project:
    """The files of a worktree, as git lists them."""

    def __init__(self, root, gone=()):
        """`gone`: files that the branch deleted. Whoever still uses one of them should show."""
        self.root, self.real, self.until, self.late = root, os.path.realpath(root), time.monotonic() + SECONDS, False
        listed = git(root, "ls-files", "-co", "--exclude-standard", "-z")
        self.gone = set(gone)
        self.there = {*listed[:FILES]} - self.gone
        self.code = sorted(f for f in self.there | self.gone if posixpath.splitext(f)[1] in KNOWN and not f.endswith((".min.js", ".min.css")))
        self.find_packages()
        self.read()
        self.find_names()
        self.limited = self.late or len(listed) > FILES

    def over(self):
        """Is the time up? Then the map has what is known so far."""
        self.late = self.late or time.monotonic() > self.until
        return self.late

    def text(self, path):
        """A file's text, or None for one that is too large, no text, or behind a link, which could lead anywhere."""
        file = os.path.join(self.root, path)
        try:
            about = os.lstat(file)
            folder = os.path.dirname(path)
            if not stat.S_ISREG(about.st_mode) or about.st_size > BYTES or os.path.normcase(os.path.realpath(os.path.dirname(file))) != os.path.normcase(os.path.normpath(os.path.join(self.real, folder))):
                return None
            with open(file, encoding="utf-8-sig", errors="strict") as f:
                return f.read()
        except (OSError, ValueError):
            return None

    def read(self):
        kept = os.path.join(KEEP, hashlib.sha256(self.root.encode()).hexdigest()[:24] + ".json")
        before, self.said = load(kept, {}), {}
        written = [WRITTEN, self.auto]
        before = before.get("files") if isinstance(before, dict) and before.get("written") == written else {}
        before, news, letters = before if isinstance(before, dict) else {}, False, 0
        for path in self.code:
            if path in self.gone:
                continue
            try:
                about = os.lstat(os.path.join(self.root, path))
            except OSError:
                self.there.discard(path)
                continue
            mark = f"{about.st_mtime_ns}-{about.st_size}"
            known = before.get(path)
            if not sound(known, mark):
                if self.over():
                    continue
                text, news = self.text(path), True
                known = {**(understood(path, text, self.auto) if text else {}), "mark": mark}
            letters += sum(len(n) for v in known.values() for n in v)
            if letters > LETTERS:
                self.late = True
                break
            self.said[path] = known
        if news or before.keys() != self.said.keys():
            save(kept, {"written": written, "files": self.said})
            tidy()

    # --- which file a name means ---

    def find_packages(self):
        self.homes = sorted({posixpath.dirname(f) for f in self.there if posixpath.basename(f) == "package.json"}, key=len, reverse=True)
        self.packages, self.auto = {}, False
        for home in self.homes:
            if self.over():
                break
            about = self.settings(posixpath.join(home, "package.json"))
            if isinstance(about.get("name"), str):
                self.packages[about["name"]] = home
            needs = {k for part in ("dependencies", "devDependencies") if isinstance(about.get(part), dict) for k in about[part]}
            self.auto = self.auto or bool(needs & {"nuxt", "nuxt3", "nuxt-nightly", "unplugin-auto-import"})

    def find_names(self):
        self.short = []
        for f in sorted(self.there):
            if re.fullmatch(r"(?:.*/)?[tj]sconfig(?:\.\w+)?\.json", f) and len(self.short) < SHORTS and not self.over():
                self.short += self.shorts(f, set())
        del self.short[SHORTS:]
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
        text = self.text(path) if path in self.there else None
        try:
            at, plain = 0, []
            for start, end, what in pieces(text or ""):
                plain += [text[at:start], " " if what == "//" else text[start:end]]
                at = end
            found = json.loads(re.sub(r",(\s{0,999}[}\]])", r"\1", "".join([*plain, text[at:]]))) if text else {}
        except (ValueError, RecursionError):
            found = {}
        return found if isinstance(found, dict) else {}

    def shorts(self, path, seen):
        """[(folder that it counts in, what a path begins with, what it ends with, [folders it stands for])]"""
        if path in seen or len(seen) > 9:  # one may name itself, or the same one many times
            return []
        seen.add(path)
        about, here, out = self.settings(path), posixpath.dirname(path), []
        options = about.get("compilerOptions") if isinstance(about.get("compilerOptions"), dict) else {}
        base = posixpath.normpath(posixpath.join(here, options["baseUrl"])) if isinstance(options.get("baseUrl"), str) else here
        for name, targets in (options.get("paths") if isinstance(options.get("paths"), dict) else {}).items():
            if len(out) >= SHORTS:
                break
            before, star, after = name.partition("*")
            out.append((here, before, after if star else None, [posixpath.normpath(posixpath.join(base, t)) for t in targets[:20] if isinstance(t, str)] if isinstance(targets, list) else []))
        if "baseUrl" in options:
            out.append((here, "", "", [posixpath.join(base, "*")]))
        more = about.get("extends")
        for other in [more] if isinstance(more, str) else more if isinstance(more, list) else []:
            if isinstance(other, str) and other.startswith("."):
                file = posixpath.normpath(posixpath.join(here, other))
                out += [(here, *s[1:]) for s in self.shorts(file if file.endswith(".json") else f"{file}.json", seen)]
        return out

    def find(self, tries):
        """The first one that is there. One that is gone counts only when nothing took its place: b.ts for b.js, or a folder for a file. Button.css doesn't for Button.tsx."""
        kind = lambda path: next((i for i, ends in enumerate((SCRIPT | TEMPLATE, STYLE, PYTHON)) if posixpath.splitext(path)[1] in ends), None)
        there, gone = (next((i for i, t in enumerate(tries) if t in some), None) for some in (self.there, self.gone))
        if gone is None or there is not None and (there < gone or kind(tries[there]) == kind(tries[gone])):
            return None if there is None else tries[there]
        return tries[gone]

    def file(self, *paths):
        """The first file that is meant by one of these paths, which may lack their end."""
        tries = []
        for path in paths:
            path = posixpath.normpath(path)
            if path.startswith(".."):
                continue
            path = "" if path == "." else path
            stem, end = posixpath.splitext(path)
            folder, name = posixpath.split(path)
            tries += [path, *(path + e for e in ENDS)]
            if end in (".js", ".jsx", ".mjs"):  # TypeScript names what will be there once it is built
                tries += [stem + e for e in (".ts", ".tsx", ".mts")]
            tries += [posixpath.join(folder, f"_{name}{e}") for e in ("", ".scss", ".sass")] + [posixpath.join(path, f"index{e}") for e in ENDS]
        return self.find(tries)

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
        beside = posixpath.splitext(path)[1] in STYLE and self.file(posixpath.join(here, name))
        if beside:
            return beside
        short = []
        for folder, before, after, targets in self.short:
            if folder and not path.startswith(folder + "/"):
                continue
            if after is None and name != before or after is not None and not (name.startswith(before) and name.endswith(after) and len(name) >= len(before) + len(after)):
                continue
            star = name[len(before):len(name) - len(after or "")] if after is not None else ""
            short += [t.replace("*", star, 1) for t in targets]
        found = self.file(*short[:40])
        if found:
            return found
        if re.match(r"(~~|@@)/", name):
            return self.file(posixpath.join(home, name[3:]))
        if re.match(r"[~@]/", name):
            return self.file(*(posixpath.join(home, to, name[2:]) for to in ("src", "app", "")))
        if name.startswith(("#shared/", "/")):
            return self.file(posixpath.join(home, name[1:]))
        for package, folder in self.packages.items():
            if name == package or name.startswith(package + "/"):
                rest = name[len(package) + 1:]
                return self.file(*(posixpath.join(folder, to, rest) for to in ("", "src")))
        if re.match(r"(src|components|layouts|pages|boot|stores|assets)/", name):  # Quasar's own
            return self.file(posixpath.join(home, name)) if name.startswith("src/") else self.file(posixpath.join(home, "src", name))
        return None

    def module(self, path, name):
        where, _, what = name.partition(":")
        dots = len(where) - len(where.lstrip("."))
        parts, here = [p for p in where.strip(".").split(".") if p], posixpath.dirname(path)
        own = not dots and parts and parts[0] in OWN
        bases = [here]
        if dots:
            for _ in range(min(dots, 50) - 1):
                bases = [posixpath.dirname(bases[0])]
        else:
            while bases[-1]:
                bases.append(posixpath.dirname(bases[-1]))
            bases.append("src")
        tries = []
        for base in bases:
            at = posixpath.join(base, *parts)
            if what:
                tries += [posixpath.join(at, f"{what}.py"), posixpath.join(at, what, "__init__.py")]
            # A name of Python's own means Python's, unless a script has a file of that name beside it, or it names a part that only the project has
            if not own or len(parts) > 1 or base == here and posixpath.join(here, "__init__.py") not in self.there:
                tries += [f"{at}.py", posixpath.join(at, "__init__.py")]
        found = self.find([t for t in tries if t != path])
        alone = self.modules.get(parts[0], []) if not found and len(parts) == 1 and not dots and not own else []
        return found or (alone[0] if len(alone) == 1 and alone[0] != path else None)

    def nearest(self, path, some):
        """Of files with the same name the one that shares most folders with `path`, or None if that is two."""
        if len(some) > 500:
            return None  # a name that says nothing, and too many to compare
        folders = path.split("/")[:-1]
        shared = lambda other: len(posixpath.commonprefix([folders, other.split("/")[:-1]]))
        some = [f for f in some if f != path]
        some = sorted([f for f in some if f in self.there] or some, key=shared, reverse=True)
        return None if not some or len(some) > 1 and shared(some[0]) == shared(some[1]) else some[0]

    def uses(self, path):
        """The files that this one uses, in the order in which it names them."""
        said = self.said.get(path, {})
        stem = posixpath.splitext(posixpath.basename(path))[0]
        found = [self.meant(path, name) for name in said.get("uses", []) if not self.over()]
        # Without an import, by its name. A component may draw itself
        found += [self.nearest(path, self.parts[tag]) for tag in said.get("tags", []) if tag in self.parts and tag not in self.called(path, stem)]
        found += [self.nearest(path, self.given[call]) for call in said.get("calls", []) if call in self.given]
        return [f for f in once(found) if f and f != path]


# --- the map -----------------------------------------------------------------------------


def changes(root, since):
    """{path: "A", "M" or "D"}, with what isn't committed yet."""
    if since and not re.fullmatch(r"[0-9a-f]{40,64}", since):
        raise SystemExit("That isn't a commit")
    begun = since or system.run(["git", "-C", root, "rev-parse", "-q", "--verify", "HEAD"], timeout=45).returncode == 0  # before the first commit everything is new
    diff = lambda how: git(root, "diff", how, "-z", "--no-renames", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", since or "HEAD", "--") if begun else []
    names, counts = diff("--name-status"), diff("--numstat")
    real = {line.split("\t", 2)[2] for line in counts}  # a file that was only written again, with the same text, is in the first list alone
    out = {path: status[0] if status[0] in "AMD" else "M" for status, path in zip(names[::2], names[1::2]) if path in real}
    return {**out, **{f: "A" for f in git(root, "ls-files", "-o" if begun else "-co", "--exclude-standard", "-z") if f not in out}}


def read(root, since=None):
    """{files: [{path, status, test, uses, others, some, also, alsos, tests, tested}], between: [{path, uses}], limited, late}
    `uses`: the files of the map that it uses, `also`: some that it uses and that didn't change, and `alsos` how many. `others`: how many files that didn't change
    use it too, and `some` of them. `tests`: some that test it, and `tested` how many. `between`: files that didn't change, but lie on the way from one that did
    to another. `limited`: it isn't all there. `late`: because the time was up, so the next time there is more."""
    changed = changes(root, since)
    limited = len(changed) > CHANGED
    changed = dict(list(changed.items())[:CHANGED])
    project = Project(root, [f for f, status in changed.items() if status == "D"])
    uses, users = {}, {}
    for f in sorted(project.code, key=lambda f: f not in changed):  # what changed first, in case the time is up
        if project.over():
            break
        uses[f] = project.uses(f)
        for u in uses[f]:
            users.setdefault(u, []).append(f)
    is_test = {f: bool(TEST.search(f)) for f in {*uses, *changed}}
    above = lambda f: [u for u in users.get(f, []) if not is_test[u]]
    between = {}
    for f in changed:  # one that no changed file uses: does one lead to it over others?
        if is_test[f] or any(u in changed for u in above(f)):
            continue
        if project.over():
            break
        came, todo = {f: None}, deque([(f, 0)])
        while todo:
            at, far = todo.popleft()
            if at != f and any(u in changed and u != f for u in above(at)):
                while at != f:
                    between[at] = True
                    at = came[at]
                break
            if far < HOPS:
                for u in above(at):
                    if u not in came and u not in changed:
                        came[u] = at
                        todo.append((u, far + 1))
    shown, left = {*changed, *between}, LINES

    def within(path):
        nonlocal left, limited
        found = [u for u in uses.get(path, []) if u in shown and not is_test.get(u)]
        drawn = found[:max(0, min(EACH, left))]
        left -= len(drawn)
        limited = limited or len(drawn) < len(found)
        return drawn

    files = []
    for path, status in changed.items():
        others, also, tests = [u for u in above(path) if u not in shown], [u for u in uses.get(path, []) if u not in shown], [u for u in users.get(path, []) if is_test[u]]
        files.append({"path": path, "status": status, "test": is_test[path], "uses": within(path), "others": len(others), "some": others[:SOME], "also": also[:SOME], "alsos": len(also),
                      "tests": tests[:SOME], "tested": len(tests)})
    between = [{"path": f, "uses": within(f)} for f in between]
    return {"files": files, "between": between, "limited": limited or project.limited or project.late, "late": project.late}


def main():
    if len(sys.argv) not in (3, 4) or sys.argv[1] != "read":
        raise SystemExit("Use it as: map.py read <worktree> [commit]")
    print(json.dumps(read(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)))


if __name__ == "__main__":
    main()
