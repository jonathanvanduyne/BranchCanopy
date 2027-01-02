"""Which checks a project has (types, lint and tests), and which of them belong to the files that changed: read from the project itself, for any language.

A suite is {folder, command}, as `tests` in canopy.json holds it. In its command BranchCanopy fills in, from the suite's folder:
  $FILES    the test files that belong to the changes      $MODULES  the same as Python modules (a.b.test_c)
  $CHANGED  the changed files themselves                   $FOLDERS  the folders with changes, as ./a/b
  ${FILES:-text} is `text` when there are none, ${FILES:+text} is `text` when there are some.
A command without any of these runs everything. Nothing is run here. Python 3.9 stdlib only.
"""
import json
import os
import re
import shlex

import system
from suggest import LOCKS, SKIPPED, text, there

DEEP, MOST = 3, 8  # folders down, suites
LANGUAGES = {  # words in a command -> what the files it is about end in
    r"vitest|jest|mocha|ava|node|npm|npx|pnpm|yarn|bunx?|deno|playwright|react-scripts|tsx|tsc|vue-tsc|eslint|biome|oxlint": "js jsx ts tsx mjs cjs mts cts vue svelte",
    r"pytest|python3?|unittest|django|manage\.py|tox|nox|ruff|mypy|pyright|flake8": "py",
    r"go": "go", r"cargo|nextest": "rs", r"rspec|rails|rake|ruby": "rb", r"phpunit|pest|php|artisan": "php",
    r"mvnw?|gradlew?": "java kt kts groovy scala", r"dotnet": "cs fs vb razor", r"mix": "ex exs", r"swift|xcodebuild": "swift", r"dart|flutter": "dart",
}
# Changes to these can't break a test. Everything else might, whatever language it is in.
PROSE = re.compile(r"(?:^|/)(?:docs?|\.github|\.vscode|\.idea)/|\.(?:md|mdx|rst|adoc|txt|png|jpe?g|gif|svg|webp|avif|ico|pdf|mp4|woff2?)$|(?:^|/)(?:LICENSE|CODEOWNERS|\.gitignore|\.editorconfig)$", re.I)
TEST = re.compile(r"(?:^|/)(?:test_[^/]+|[^/]+[._-](?:test|spec)s?|[^/]*[a-z0-9](?:Tests?|Spec|TestCase)|tests)\.[a-z]+$|(?:^|/)__tests__/[^/]+$")
COMMON = {"index", "utils", "util", "helpers", "models", "views", "main", "mod", "lib", "types", "__init__", "constants", "config", "app", "urls", "admin", "serializers", "tasks", "forms", "page", "route", "layout"}
SLOT = re.compile(r"\$\{(FILES|MODULES|CHANGED|FOLDERS)(?::([-+])((?:[^{}]|\$\{\w+\})*))?\}|\$(FILES|MODULES|CHANGED|FOLDERS)\b")


KINDS = ("types", "lint", "tests", "own")  # in the order they run: what is quick and explains the others comes first
KNOWN = (  # words in a command -> what it checks
    ("types", r"(?:vue-)?tsc|type-?check|check[:-]types|run types|svelte-check|mypy|pyright"),
    ("lint", r"eslint|biome|oxlint|stylelint|ruff|flake8|pylint|rubocop|golangci-lint|clippy|go vet|lint"),
    ("tests", r"vitest|jest|mocha|ava|playwright|cypress|karma|pytest|unittest|tox|nox|rspec|phpunit|pest|nextest|tests?|--test"),
)


def kind_of(command):
    """What a command checks: "types", "lint", "tests", or "own" for one that is known only to you."""
    said = re.sub(r"\$\{?\w+", " ", command)
    return next((kind for kind, words in KNOWN if re.search(rf"(?<![\w./-])(?:{words})(?![\w-])", said)), "own")


# --- what a project has ---------------------------------------------------------------

def manager(root, folder):
    """What runs a package's scripts, and how it runs one of its programs."""
    name = next((tool for at in dict.fromkeys((folder, "")) for file, tool in LOCKS if there(os.path.join(root, at), file)), "npm")
    # Without this, a tool that isn't installed here would be fetched under its name: and the packages called `tsc` and `biome` are something else.
    return name, {"npm": "npx --no-install", "bun": "bunx --no-install"}.get(name, f"{name} exec")


def manifest(at):
    """(the scripts, the packages it needs) of a package.json. A script of several lines isn't taken: it would be more commands than one sees."""
    try:
        data = json.loads(text(at, "package.json"))
        scripts = {k: v.strip() for k, v in (data.get("scripts") or {}).items() if isinstance(v, str)}
        return {k: v for k, v in scripts.items() if not re.search(r"[\x00-\x1f\x7f]", v)}, {**(data.get("devDependencies") or {}), **(data.get("dependencies") or {})}
    except (ValueError, AttributeError, TypeError, RecursionError):
        return {}, {}


def harmless(script):
    """Whether it may be written out as a command of yours. What loads other code or sets a variable for it doesn't, and stays what the package.json says."""
    return not re.search(r"NODE_OPTIONS|--(?:import|require|loader|experimental-loader|eval|env-file)\b|(?:^|\s)-[re]\b|\bdata:", script)


def package(root, folder):
    """(its suite, whether its script only starts those of other packages)."""
    scripts, tools = manifest(os.path.join(root, folder))
    script = scripts.get("test") or ""
    npm, execute = manager(root, folder)
    if not script or "no test specified" in script:
        script = next((t for t in ("vitest", "jest") if t in tools), "")
        if not script:
            return None, False
    if re.search(r"\b(?:turbo|nx|lerna|wireit)\b|--workspaces|(?:^|\s)-r\b|--recursive|\bworkspaces foreach\b", script):
        return f"{npm} test", True
    simple = harmless(script) and not re.search(r"[&|;<>$`]", script)
    words = re.match(r"((?:cross-env\s+)?(?:[A-Z_]+=\S+\s+)*)(vitest|jest)\b(?: run\b)?(.*)$", script)
    if simple and words:
        before, tool, rest = words[1], words[2], re.sub(r"\s--(?:watch(?:All)?|run)\b(?:=\S+)?", "", words[3]).rstrip()
        related = "${CHANGED:+related $CHANGED} --run" if tool == "vitest" else "${CHANGED:+--findRelatedTests $CHANGED}"
        # Vitest takes its command first; Jest wants the files last, away from an option that takes a list.
        line = f"{tool} {related}{rest}" if tool == "vitest" else f"{tool}{rest} {related}"
        return f"{execute} {before}{line} --passWithNoTests", False
    node = re.match(r"node\s+(?:--\S+\s+)*--test((?:\s+(?!-)\S+)*)$", script)
    if simple and node:
        return f"{script[:len(script) - len(node[1])]} ${{FILES:-{node[1].strip()}}}", False
    return f"{npm} test", False


LOOKS = re.compile(r"""(?P<tool>(?:vue-)?tsc|svelte-check|astro\ check|nuxi\ typecheck|nuxt\ typecheck)
    (?:\s+(?:--noEmit(?!\s+false)|--skipLibCheck|--strict|--pretty|--build|-b|--fail-on-warnings|--incremental\s+false|(?:-p|--project|--tsconfig)\s+[\w./@-]+|(?!-)[\w./@-]*\.json))*""", re.X)


def only_looks(at, script):
    """Whether a script that checks types does only that: one program that is known, with nothing but what is known about it. The compiler writes what it made, unless the script or the
    project's settings say not to."""
    m = LOOKS.fullmatch(script)
    if not m or not m["tool"].endswith("tsc") or "--noEmit" in script:
        return bool(m)
    silent = lambda name: re.search(r'"noEmit"\s*:\s*true', re.sub(r"(?m)^\s*//.*$|/\*.*?\*/", "", text(at, name)))
    if re.search(r"--build|-b\b", script):  # it goes through several of them
        return any(silent(n) for n in sorted(os.listdir(at)) if re.match(r"tsconfig.*\.json$", n))
    which = (re.search(r"(?:-p|--project)\s+(\S+)", script) or [0, "tsconfig.json"])[1]
    return bool(silent(which if which.endswith(".json") else f"{which}/tsconfig.json"))


def beside(root, folder):
    """The type check and the linter of a folder, as commands. Only those that the project has set up, and none that fixes or writes files."""
    at, out = os.path.join(root, folder), []
    scripts, tools = manifest(at)
    npm, execute = manager(root, folder)
    script = next((n for n in ("typecheck", "type-check", "check-types", "check:types", "types") if n in scripts and only_looks(at, scripts[n])), None)
    if script:  # written out, so that you see what runs
        out.append(f"{execute} {scripts[script]}")
    elif "typescript" in tools and there(at, "tsconfig.json") and '"references"' not in text(at, "tsconfig.json"):  # with those, this would look at nothing, and find nothing wrong
        out.append(f"{execute} {'nuxi typecheck' if 'nuxt' in tools else ('vue-tsc' if 'vue-tsc' in tools else 'tsc') + ' --noEmit'}")
    if "eslint" in tools and (there(at, *(f"eslint.config.{e}" for e in ("js", "mjs", "cjs", "ts", "mts")), *(f".eslintrc{e}" for e in ("", ".js", ".cjs", ".json", ".yml", ".yaml")))
                              or there(root, *(f"eslint.config.{e}" for e in ("js", "mjs", "cjs", "ts", "mts")))):
        out.append(f"{execute} eslint ${{CHANGED:-.}}")
    elif "@biomejs/biome" in tools and there(at, "biome.json", "biome.jsonc"):
        out.append(f"{execute} biome lint --no-errors-on-unmatched ${{CHANGED:-.}}")
    elif "oxlint" in tools:
        out.append(f"{execute} oxlint --format=unix ${{CHANGED:-.}}")
    said, start = text(at, "pyproject.toml") + text(at, "setup.cfg"), python_start(root, at)
    if there(at, "mypy.ini") or "[tool.mypy" in said or "[mypy]" in said:
        out.append(f"{start}mypy ${{CHANGED:-.}}")
    elif there(at, "pyrightconfig.json") or "[tool.pyright" in said:
        out.append(f"{start}pyright ${{CHANGED:-.}}")
    if there(at, "ruff.toml", ".ruff.toml") or "[tool.ruff" in said:
        out.append(f"{start}ruff check --output-format=concise ${{CHANGED:-.}}")
    return out


def python_start(root, at):
    """What a Python program is started with where the project manages its packages with one of these."""
    return next((f"{tool} run " for tool, lock in (("uv", "uv.lock"), ("poetry", "poetry.lock"), ("pipenv", "Pipfile.lock")) if there(at, lock) or there(root, lock)), "")


def has_unittests(at):
    """Whether there are tests for Python's own runner, which needs no setting up and so leaves no trace in the project's files."""
    tests = os.path.join(at, "tests")
    return os.path.isdir(tests) and (there(at, "pyproject.toml", "setup.py") or any(n.startswith("test_") and n.endswith(".py") for n in os.listdir(tests)))


def python(root, folder):
    at = os.path.join(root, folder)
    said = text(at, "pyproject.toml") + text(at, "setup.cfg") + text(at, "tox.ini")
    pytest = there(at, "pytest.ini", "conftest.py") or "pytest" in said + text(at, "requirements.txt") + text(at, "requirements-dev.txt") + text(at, "Pipfile")
    django = there(at, "manage.py")
    if not pytest and not django and not has_unittests(at):
        return None
    start = python_start(root, at)
    runs = f"{start}python" if start else f"{system.VENV}/python" if there(at, "requirements.txt") or os.path.isdir(os.path.join(at, ".venv")) else system.PROJECT_PYTHON
    return f"{runs} -m pytest $FILES" if pytest else f"{runs} manage.py test $MODULES" if django else f"{runs} -m unittest {'$MODULES' if there(at, 'tests/__init__.py') else '${MODULES:-discover -s tests}'}"


def others(root, folder):
    at = os.path.join(root, folder)
    has = lambda *names: there(at, *names)
    if has("go.mod"):
        return "go test ${FOLDERS:-./...}"
    if has("Cargo.toml"):
        return "cargo test"
    if has("Gemfile"):
        return "bundle exec rspec $FILES" if has(".rspec") or os.path.isdir(os.path.join(at, "spec")) else "bin/rails test $FILES" if has("bin/rails") else "bundle exec rake test"
    if has("artisan"):
        return "php artisan test"
    if has("phpunit.xml", "phpunit.xml.dist"):
        return "vendor/bin/phpunit"
    if has("mix.exs"):
        return "mix test $FILES"
    if has("pom.xml"):
        return "./mvnw test" if has("mvnw") else "mvn test"
    if has("build.gradle", "build.gradle.kts"):
        return "./gradlew test" if has("gradlew") else "gradle test"
    if has("Package.swift"):
        return "swift test"
    if has("pubspec.yaml"):
        return "flutter test $FILES" if "flutter:" in text(at, "pubspec.yaml") else "dart test $FILES"
    try:
        if any(n.endswith((".sln", ".slnx", ".csproj", ".fsproj")) for n in os.listdir(at)):
            return "dotnet test"
    except OSError:
        pass
    return None


def runner(root, folder):
    """The project's own `test` target, when nothing better is known."""
    at = os.path.join(root, folder)
    for files, tool, target in (
        (("Taskfile.yml", "Taskfile.yaml", "taskfile.yml"), "task", r"^(?:  |    |\t)test:\s*(?:$|#|\{)"),
        (("Makefile", "makefile", "GNUmakefile"), "make", r"^test\s*:(?!=)"),
        (("justfile", "Justfile", ".justfile"), "just", r"^@?test\b(?!\s*:=)[^:\n]*:(?!=)"),
    ):
        file = there(at, *files)
        if file and re.search(target, text(at, file), re.M):
            return f"{tool} test"
    return None


def folders(root):
    """The project's folder and the ones below it, the nearest first."""
    now, out = [""], [""]
    for _ in range(DEEP):
        now = [os.path.join(f, e).replace("\\", "/") for f in now for e in names(os.path.join(root, f))][:200]
        out += now
    return out


def names(folder):
    try:
        with os.scandir(folder) as entries:
            return sorted(e.name for e in entries if e.is_dir(follow_symlinks=False) and e.name[0] != "." and e.name not in SKIPPED)
    except OSError:
        return []


def detect(root):
    """The likely suites of a project. A folder inside one of the same language isn't one of its own, unless the outer one only passes the work on."""
    found, passing = [], set()
    for folder in folders(root):
        for kind, look in (("js", package), ("py", python), ("", others)):
            command, passes = look(root, folder) if look is package else (look(root, folder), False)
            if not command:
                continue
            kind_ = kind or command.split()[0]
            if kind != "js" and any(k == kind_ and (not f or folder.startswith(f + "/")) for f, k, _ in found):
                continue
            if passes:
                passing.add(folder)
            found.append((folder, kind_, command))
    if any(k == "js" and f not in passing for f, k, _ in found):
        found = [x for x in found if not (x[1] == "js" and x[0] in passing)]
    if not found:
        found = [(f, "", c) for f, c in ((f, runner(root, f)) for f in folders(root)[:60]) if c][:1]
    return [{"folder": f, "command": c} for f, _, c in found[:MOST]]


def suggest(root):
    """All that a project is checked with, as far as its files tell: [{folder, command, kind}], in the order to run it."""
    seen = [{"folder": f, "command": c} for f in folders(root)[:60] for c in beside(root, f)][:MOST] + detect(root)
    return sorted(({**s, "kind": kind_of(s["command"])} for s in seen), key=lambda s: KINDS.index(s["kind"]))


# --- which of them the changes are about ------------------------------------------------

def endings(command):
    """What the files a command tests end in, or None when it doesn't tell."""
    said = re.sub(r"\$\{?\w+", " ", command)
    return next((set(ends.split()) for words, ends in LANGUAGES.items() if re.search(rf"(?<![\w.-])(?:{words})(?![\w-])", said)), None)


def below(folder, file):
    """The file as seen from the folder, or None when it is elsewhere."""
    return file if not folder else file[len(folder) + 1:] if file.startswith(folder + "/") else None


def stem(file):
    """What a test file and the file it tests have in common."""
    name = file.rsplit("/", 1)[-1].split(".")[0]
    if TEST.search(file):
        name = re.sub(r"^test_|[._-](?:test|spec)s?$|(?<=[a-z0-9])(?:Tests?|Spec|TestCase)$", "", name)
    return name


def near(a, b):
    """How many folders two files share at their start."""
    n = 0
    for x, y in zip(a.split("/")[:-1], b.split("/")[:-1]):
        if x != y:
            break
        n += 1
    return n


def tests_for(file, tests):
    """The test files named after a file: the nearest, when several are. `tests`: {what they are named after: the files}."""
    own = stem(file)
    like = [t for t in tests.get(own, ()) if t != file]
    if own in COMMON:  # there are many files with this name
        home = os.path.dirname(file)
        like = [t for t in like if os.path.dirname(t) in (home, f"{home}/tests".lstrip("/"), f"{home}/test".lstrip("/"), f"{home}/__tests__".lstrip("/"))]
    best = max((near(file, t) for t in like), default=0)
    return [t for t in like if near(file, t) == best]


def plan(suite, changed, files):
    """What a suite has to run for these changes: {files, changed, alone: [changed files no test is named after]}, or None when they aren't its business.
    `changed`: [(path, is it still there)], `files`: all of the project's."""
    own = kind_of(suite["command"]) == "own"  # it may be about anything, like one that looks for typos, whatever it is written in
    folder, ends = suite["folder"], None if own else endings(suite["command"])
    mine = [(p, there_) for p, there_ in ((below(folder, f), t) for f, t in changed) if p and (own or not PROSE.search(p)) and (ends is None or p.rsplit(".", 1)[-1] in ends)]
    if not mine:
        return None
    all_ = [p for p in (below(folder, f) for f in files) if p and (ends is None or p.rsplit(".", 1)[-1] in ends)]
    tests, picked, alone = {}, [], []
    for p in all_:
        if TEST.search(p):
            tests.setdefault(stem(p), []).append(p)
    for p, still in mine:
        if TEST.search(p):
            picked += [p] if still else []
            continue
        found = tests_for(p, tests)
        picked += found
        if not found:
            alone.append(p)
    return {"files": list(dict.fromkeys(picked)), "changed": [p for p, still in mine if still], "alone": alone}


def quoted(name):
    """A file's name as one word of a command. A name can't become an option or a list of them, or more than a name."""
    return shlex.quote(name if re.match(r"[\w.]", name) else f"./{name}")


def in_quotes(command):
    """Refuses a command that has one of its places for files inside quotes or after a backslash: the names are quoted already, so those would end the quotes, and a name could be a
    command. Returns whether the text itself ends in the middle of a quote."""
    quote, i = None, 0
    while i < len(command):
        c, escapes = command[i], command[i] == "\\" and quote != "'"
        slot = SLOT.match(command, i + escapes)
        if slot:
            if quote or escapes:
                raise SystemExit(f"Write {slot[0]} without quotes around it, or a backslash before it: each name gets its own quotes")
            if in_quotes(slot[3] or ""):
                raise SystemExit(f"A quote begins in {slot[0]}, and doesn't end there")
            i = slot.end()
            continue
        if c in "'\"":
            quote = None if quote == c else quote or c
        i += 1 + escapes
    return bool(quote) or i > len(command)


def fill(command, files, changed):
    """The command to run. Names with control characters or a backslash are left out: not every shell reads those the same way."""
    clean = lambda names_: [n for n in names_ if not re.search(r"[\x00-\x1f\x7f\\]", n)]
    files, changed = clean(files), clean(changed)
    values = {
        "FILES": files, "CHANGED": changed,
        "MODULES": [re.sub(r"\.py$", "", f).replace("/", ".") for f in files if f.endswith(".py")],
        "FOLDERS": list(dict.fromkeys("./" + os.path.dirname(f) for f in changed)),
    }

    def put(m):
        have = values[m[1] or m[4]]
        if m[2] == "+":
            return SLOT.sub(put, m[3]) if have else ""
        return " ".join(map(quoted, have)) if have else m[3] or ""
    return re.sub(r"  +", " ", SLOT.sub(put, command)).strip()
