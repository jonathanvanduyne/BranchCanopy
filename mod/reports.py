"""Reads what test programs, type checks and linters print: what is wrong, where, and with what message. Python 3.9 stdlib only.

Each reader returns [{name, message, at}], `at` being "file:line", "file" or None, as the program wrote it. They only have to know the plain output that
every one of these programs has by default, so that no project needs to change its settings.
"""
import re
import time

ANSI = re.compile(r"\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\r(?!\n)")
LINE = r"(?<![^\s()'\":])[^\s()'\":]+\.\w+:\d+"  # from the beginning of a word, and not tried at each of its letters
CODES = re.compile(r"[\x00-\x08\x0b-\x1f\x7f-\x9f\u200e\u200f\u2028-\u202e\u2066-\u2069]")
MOST, LONG = 50, 1200
WIDE, MANY, LONGEST = 1000, MOST + 1, 20  # characters of a line, failures (one more than is shown, to know that there are more), and seconds that are looked at


def plain(text):
    """Without colors and any other code: some of this is handed to a terminal later. And without long gaps, in which a pattern would look for very long."""
    return re.sub(r"\n{4,}", "\n\n\n", "\n".join(line[:WIDE].rstrip() for line in CODES.sub("", ANSI.sub("", text.replace("\r\n", "\n"))).split("\n")))


def fail(name, message="", at=None):
    return {"name": name.strip()[:300], "message": message.strip("\n").rstrip()[:LONG], "at": at}


def dedent(lines):
    lines = [l for l in lines if l.strip()]
    left = min((len(l) - len(l.lstrip()) for l in lines), default=0)
    return "\n".join(l[left:] for l in lines)


class TooMuch(Exception):
    """There is so much of it that reading it takes too long."""


def lines_of(text):
    """Its lines, as long as there is time. What looks at one line at a time comes to an end, whatever is in it."""
    until = time.monotonic() + LONGEST
    for i, line in enumerate(text.split("\n")):
        if not i % 200 and time.monotonic() > until:
            raise TooMuch
        yield line


def blocks(text, start, stop=None):
    """[(the match that starts it, its lines)]: from each line that matches `start` to the next one, or one that matches `stop`."""
    out, n = [], 0
    for line in lines_of(text):
        m = re.match(start, line)
        if m:
            if n == MANY:
                break
            n += 1
            out.append((m, []))
        elif stop and re.match(stop, line):
            out.append((None, []))
        elif out:
            out[-1][1].append(line)
    return [b for b in out if b[0]]


def find(pattern, text):
    m = re.search(pattern, text, re.M)
    return m[1] if m else None


def pytest(text):
    out, parts = [], {}
    for m, lines in blocks(text, r"^_+ (?:ERROR at \w+ of )?(.+?) _+$", r"^(?:_{3,} |={3,} )"):  # the traceback of each test, under its own title
        parts.setdefault(m[1], []).append("\n".join(lines))
    for kind, where, said in re.findall(r"^(FAILED|ERROR) ([^\s\[]+(?:\[.*?\])?)(?: - (.*))?$", text, re.M)[:MANY]:
        file, _, name = where.partition("::")
        if "." not in file:
            continue
        here = rf"^((?:\S*/)?{re.escape(file)}:\d+):(?: (?!in )|$)"
        mine = parts.get(name.replace("::", ".")) or []
        # Another file may have a test with this name: then only the traceback that leads through this one is its own.
        at = next(filter(None, (find(here, part) for part in mine)), None) or (find(rf"^({LINE}):(?: |$)", mine[0]) if len(mine) == 1 else None)
        if not at and text.count(file + ":") < 2:
            at = find(here, text)
        out.append(fail((name or file).replace("::", " › "), said or ("It couldn't be loaded" if kind == "ERROR" else ""), at or file))
    return out


def unittest(text):
    out = []
    for m, lines in blocks(text, r"^(?:FAIL|ERROR): (\S+) \(([^)]+)\)", r"^Ran \d+ tests? in"):
        places = [(f, n) for f, n in re.findall(r'^  File "([^"]+)", line (\d+)', "\n".join(lines), re.M) if not re.search(r"[/\\](?:unittest|importlib|site-packages)[/\\]", f)]
        said = [i for i, l in enumerate(lines) if re.match(r"[A-Za-z_][\w.]*(?:Error|Exception|Exit|Interrupt|Warning)?(?::|$)", l) and not l.startswith("Traceback")]
        out.append(fail(m[1], "\n".join(lines[said[-1]:]).split("\n-----")[0] if said else "", ":".join(places[0]) if places else None))
    return out


def jest(text):
    out = []
    for m, lines in blocks(text.split("\nSummary of all failing tests")[0], r"^  ● (.+)$", r"^(?: ?(?:PASS|FAIL) |Test Suites:)"):
        body = "\n".join(lines)
        said = dedent(re.split(r"^\s+(?:at .*|\d+ \||> \d+ \|).*$", body, maxsplit=1, flags=re.M)[0].split("\n"))
        out.append(fail(m[1], said, next((p for p in re.findall(rf"\(?({LINE}):\d+\)?$", body, re.M) if "node_modules" not in p), None)))
    return [f for f in out if not f["name"].startswith("Console")]


def vitest(text):
    out = []
    for m, lines in blocks(text, r"^ *FAIL +(?:\|[^|]+\| )?(\S+)(?: \[[^\]]*\])?(?: > (.+))?$", r"^⎯+(?:\[|$)|^ *Test Files "):
        body = "\n".join(lines)
        said = re.split(r"^\s*❯ ", body, maxsplit=1, flags=re.M)[0]
        out.append(fail((m[2] or m[1]).replace(" > ", " › "), said, next((p for p in re.findall(rf"^\s*❯ (?:.* )?({LINE}):\d+", body, re.M) if "node_modules" not in p), m[1])))
    # Tests that fail alike share one message, under the last of their names.
    for before, after in zip(out[-2::-1], out[:0:-1]):
        before["message"] = before["message"] or after["message"]
    return out


def node(text):
    late = text.rsplit("failing tests:", 1)
    if len(late) > 1:
        return [fail(m[2], re.split(r"^ +at ", dedent(lines) + "\n", maxsplit=1, flags=re.M)[0], m[1])
                for m, lines in blocks(re.sub(r"^test at (\S+?:\d+):\d+\n✖ (.+?)(?: \([\d.]+m?s\))?$", r"\1 ✖ \2", late[1], flags=re.M), r"^(\S+:\d+) ✖ (.+)$")]
    out = []
    for m, lines in blocks(text, r"^\s*not ok \d+ - (.+?)(?: # .*)?$", r"^\s*(?:ok \d+|# )"):
        body = "\n".join(lines)
        if "subtestsFailed" not in body:
            out.append(fail(m[1], find(r"^\s*error: '?(.+?)'?$", body) or "", find(r"^\s*location: '?(.+?:\d+):\d+'?$", body)))
    return out


def go(text):
    names = re.findall(r"^\s*--- FAIL: (\S+)", text, re.M)
    parts = [after.startswith(name + "/") for name, after in zip(names, names[1:] + [""])]  # then the ones below it say why
    done, out = 0, []
    for done, (m, lines) in enumerate(blocks(text, r"^\s*--- FAIL: (\S+)", r"^(?:\s*--- (?:PASS|SKIP)|FAIL\b|ok\s|=== )"), 1):
        if parts[done - 1]:
            continue
        at = re.match(r"\s*(\S+_test\.go:\d+): ?(.*)", lines[0]) if lines else None
        out.append(fail(m[1].replace("/", " › "), "\n".join([at[2], *lines[1:]]) if at else dedent(lines), at and at[1]))
    out += [fail(name.replace("/", " › ")) for name, more in zip(names[done:], parts[done:]) if not more]  # beyond the ones that are read
    return out + [fail("It doesn't compile", said, at) for at, said in re.findall(r"^(?:\./)?(\S+\.go:\d+):\d+: (.+)$", text, re.M)[:MANY]]


def cargo(text):
    out, said = [], {}
    for m, lines in blocks(text, r"^thread '(.+?)'(?: \(\d+\))? panicked at (.+)$", r"^(?:note: |$|---- )"):
        now = re.match(r"(\S+?:\d+):\d+:$", m[2])  # since Rust 1.73 the place comes first, before that it was at the end of what it says
        was = None if now else re.match(r"(?s)'(.*?)', (\S+?:\d+):\d+(?:\n|$)", "\n".join([m[2], *lines[:60]]))
        if now or was:
            said.setdefault(m[1], ("\n".join(lines), now[1]) if now else (was[1], was[2]))
    for name in list(dict.fromkeys(re.findall(r"^test (\S+)(?: - .*)? \.\.\. FAILED$", text, re.M)))[:MANY]:
        words, at = said.get(name, ("", None))
        out.append(fail(name.replace("::", " › "), words, at))
    return out + [fail("It doesn't compile", said, at) for said, at in re.findall(r"^error(?:\[\w+\])?: (.+)\n\s*--> (\S+:\d+):\d+", text, re.M)[:MANY]]


def rspec(text):
    said = {m[1]: lines for m, lines in blocks(text, r"^  \d+\) (.+)$", r"^(?:Finished in|Failed examples)")}
    out = []
    for at, name in re.findall(r"^rspec (?:\./)?(\S+?)(?:\[.*?\])? # (.+)$", text, re.M):
        body = [l for l in said.get(name, []) if not re.match(r"\s*# ", l)]
        out.append(fail(name, dedent(body), at.strip("'")))
    return out


def minitest(text):
    out = []
    for m, lines in blocks(text, r"^\s*(?:\d+\) )?(?:Failure|Error):$", r"^\d+ runs, "):
        head = re.match(r"(\S+?)(?: \[(\S+?:\d+)\])?:?$", lines[0].strip()) if lines else None
        if head:
            out.append(fail(head[1], dedent(lines[1:8]), head[2] or find(r"(?<!\S)(\S+_test\.rb:\d+)", "\n".join(lines))))
    return out


def phpunit(text):
    out = []
    for m, lines in blocks(text, r"^\d+\) (\S+::\S.*)$", r"^(?:FAILURES!|ERRORS!|--$|Tests: )"):
        body = "\n".join(lines)
        out.append(fail(m[1].split("\\")[-1].replace("::", " › "), re.split(r"^\S+\.php:\d+$", body, maxsplit=1, flags=re.M)[0], find(r"^(\S+\.php:\d+)$", body)))
    return out


def mix(text):
    return [fail(m[1], dedent(lines[1:]).split("\nstacktrace:")[0], lines[0].strip() if lines else None) for m, lines in blocks(text, r"^  \d+\) (?:test|property) (.+?) \([\w.]+\)$", r"^(?:Finished in|\d+ tests?, )")]


def jvm(text):
    out = [fail(name, said, f"{name.split('.')[0]}.java:{line}") for name, line, said in re.findall(r"^\[ERROR\]\s+(\w+\.\w+)(?:\(.*?\))?:(\d+)(?:->\S+)? (.*)$", text, re.M)]
    for m, lines in blocks(text, r"^(\S+ > .+) FAILED$", r"^\d+ tests completed"):
        body = "\n".join(lines)
        out.append(fail(m[1].replace(" > ", " › "), lines[0].strip() if lines else "", find(r"at (?:.*\()?(\w+\.(?:java|kt|groovy|scala):\d+)\)?", body)))
    return out


def dotnet(text):
    out = []
    for m, lines in blocks(text, r"^\s+Failed (\S.*?) \[[^\]]+\]$", r"^(?:\s+Passed |Failed!|Total tests)"):
        body = "\n".join(lines)
        at = re.search(r" in (.+?):line (\d+)$", body, re.M)
        out.append(fail(m[1], (find(r"Error Message:\n((?:(?!  Stack Trace:).*\n?)+)", body) or "").strip(), f"{at[1]}:{at[2]}" if at else None))
    return out


READERS = {"js": (jest, vitest, node), "py": (pytest, unittest), "go": (go,), "rs": (cargo,), "rb": (rspec, minitest), "php": (phpunit,), "exs": (mix,), "java": (jvm,), "cs": (dotnet,)}


def counts(text):
    """(passed, failed) as the summaries say, added up; None for what no summary tells."""
    passed = failed = None

    def add(p, f):
        nonlocal passed, failed
        passed, failed = (passed or 0) + int(p or 0), (failed or 0) + int(f or 0)
    for line in lines_of(text):
        if re.match(r"=+ .*\b(?:passed|failed|errors?)\b.* in [\d.]+", line) or re.match(r"(?:\d+ \w+, )*\d+ (?:passed|failed)\b.* in [\d.]+s", line) or re.match(r"\s*Tests:?\s+\d+ (?:failed|passed|skipped|todo)\b", line):
            n = lambda word: sum(int(x) for x in re.findall(rf"(\d+) {word}", line))
            add(n("passed"), n("failed") + n("errors?"))
        elif re.match(r"test result: ", line):
            add(find(r"(\d+) passed", line), find(r"(\d+) failed", line))
        elif re.match(r"\d+ (?:examples?|tests?), \d+ failures?", line):  # rspec, mix
            a, f = map(int, re.findall(r"\d+", line)[:2])
            add(a - f, f)
        elif re.match(r"\d+ runs, .* \d+ failures, \d+ errors", line):
            a, _, f, e = map(int, re.findall(r"\d+", line)[:4])
            add(a - f - e, f + e)
        elif re.match(r"OK \((\d+) tests?", line):
            add(find(r"(\d+)", line), 0)
        elif re.match(r"Tests: \d+, Assertions", line) or re.match(r"\[(?:ERROR|INFO|WARNING)\] Tests run: \d+.*\d$", line):
            n = lambda word: int(find(rf"{word}: (\d+)", line) or 0)
            bad = n("Failures") + n("Errors")
            add((n("Tests") or n("Tests run")) - bad - n("Skipped"), bad)
        elif re.match(r"(?:Passed|Failed)!\s+- Failed:", line):
            add(find(r"Passed:\s+(\d+)", line), find(r"Failed:\s+(\d+)", line))
    ran = find(r"^Ran (\d+) tests? in", text)
    if ran:
        said = find(r"^FAILED \((.*)\)$", text) or ""
        bad = sum(int(n) for n in re.findall(r"(?:failures|errors)=(\d+)", said))
        add(int(ran) - bad - sum(int(n) for n in re.findall(r"skipped=(\d+)", text)), bad)
    tap = re.findall(r"^(?:ℹ|#) (pass|fail) (\d+)$", text, re.M)
    if tap:
        add(dict(tap).get("pass"), dict(tap).get("fail"))
    return passed, failed


def read(text, ends=None, kind="tests"):
    """{failures, passed, failed, cut} from a program's output. `ends`: what its files end in, when that is known. `cut`: it didn't look at everything, or not all that it
    found was read, so nothing can be said about what isn't in there."""
    text = plain(text)
    try:
        got, found = looked_at(text, ends, kind)
    except TooMuch:
        return {"failures": [], "passed": None, "failed": None, "cut": True}
    return {**got, "cut": bool(re.search(EARLY, text, re.M)) or (got["failed"] or 0) > found}


# A tool that stops at the first thing of a kind, like a syntax error, and then says nothing about the rest.
EARLY = r"error TS(?:10(?:0[235]|10|11)|11(?:09|10|2[4-9]|3[0-9]|4[1456]|6[01]|7[789]|8[01]|9[89])|1351|1357|138[12]|143[456]|1440|1700[28]|1701[45]): |^error TS\d+: |\[syntax\]$|errors prevented further checking|Parsing error: |^ERROR \S+|Interrupted: |stopping after \d+ fail|couldn't be loaded|Test suite failed to run|Failed Suites \d|_FailedTest|Failed to import test module|^error(?:\[\w+\])?: .+\n\s*--> |\[(?:build|setup) failed\]|[Bb]ailing out|[Bb]ailed out"


def looked_at(text, ends, kind):
    """(the result, how many of its failures the output was read for: one that is there twice counts twice, as it does in the summary)."""
    if kind in ("types", "lint"):  # all of them: who asks leaves out those in other files first
        found = list({(f["name"], f["at"]): f for f in problems(text)}.values())
        return {"failures": found, "passed": None, "failed": len(found)}, len(found)
    readers = [r for end, all_ in READERS.items() if ends is None or end in ends for r in all_]
    failures = next((found for found in (r(text) for r in readers) if found), [])
    seen, out = set(), []
    for f in failures:
        if (f["name"], f["at"]) not in seen:
            seen.add((f["name"], f["at"]))
            out.append(f)
    if kind == "own" and not out:  # one of your own may print anything: a line for each problem is enough
        out = problems(text)
    passed, failed = counts(text)
    return {"failures": out[:MOST], "passed": passed, "failed": max(failed or 0, len(out)) if out or failed is not None else None}, min(MOST, len(out)) if len(out) > MOST else max(len(failures), len(out))


# A folder may be called (auth), or Ann's. A bracket that doesn't close belongs to the text around the path.
INSIDE = r"\([^:()\n'\"]*\)"
FILE = rf"(?:[A-Za-z]:[\\/])?(?:{INSIDE}|[^\s:()'\"])(?:[^:()\n'\"]|{INSIDE}|(?<=\w)'(?=\w))*\.\w+"
SAYS = (  # one line for each problem. What only warns is no problem
    re.compile(rf"^(?P<file>{FILE})\((?P<line>\d+),\d+\): (?P<level>error|warning) (?P<rule>\w+): (?P<said>.+)$"),  # tsc
    re.compile(rf"^\s*(?P<file>{FILE}):(?P<line>\d+)(?::\d+)?:?(?: -)? (?:(?P<level>error|warning|note|information|info|hint)\b:? ?)?(?P<rule>TS\d+(?=: )|[A-Z]+\d+(?= ))?:? ?(?:\[\*\] )?(?P<said>\S.*)$"),
)


def problems(text):
    """[{name, message, at, rule}]: what type checks and linters found, in their own words."""
    out, file, head = [], None, None
    for line in lines_of(text):
        line = re.sub(r"^vet: ", "", line).rstrip()  # go vet, about what doesn't compile
        row = re.match(r"^\s+(\d+):\d+\s+(error|warning)\s+(\S.*)$", line) if file else None
        if row:  # eslint: the file has a line of its own, above its problems, and the rule is at the end, apart
            said, _, rule = row[3].rpartition("  ")
            said, rule = (said, rule) if said and " " not in rule else (row[3], None)
            if row[2] == "error":
                out.append({**fail(said, "", f"{file}:{row[1]}"), "rule": rule})
            continue
        if re.match(rf"^{FILE}$", line):
            file = line.strip()
            continue
        if line and line[0] not in " \t":
            file = None  # what follows isn't about that file anymore
        biome = re.match(rf"^({FILE}):(\d+):\d+ ((?:lint|parse|suppressions)\S*)", line)
        if biome:
            head = biome
            continue
        if head:
            said = re.match(r"^\s*[×✖✘] (.+)$", line)
            if said:
                out.append({**fail(said[1], "", f"{head[1]}:{head[2]}"), "rule": head[3]})
                head = None
            continue
        nowhere = re.match(r"^error (TS\d+): (.+)$", line)
        if nowhere:  # about the project as a whole
            out.append({**fail(nowhere[2]), "rule": nowhere[1]})
            continue
        m = next((m for m in (r.match(line) for r in SAYS) if m), None)
        if not m:
            continue
        said, level, rule = m["said"], m["level"], m["rule"]
        end = re.search(r"\[(Error|Warning)/([^\[\]]+)\]$", said) or re.search(r"[\[(]()([\w/-]+)[\])]$", said)
        if end and said[:end.start()].endswith(" "):
            said, level, rule = said[:end.start()].rstrip(), end[1].lower() or level, rule or end[2]
        if level in (None, "error"):
            out.append({**fail(said, "", f"{m['file']}:{m['line']}"), "rule": rule})
    # rustc, and so clippy
    return out + [{**fail(said, "", at), "rule": rule or None} for rule, said, at in re.findall(r"^error(?:\[(\w+)\])?: (.+)\n\s*--> (\S+:\d+):\d+", text, re.M)]


HINTS = (
    ("stack", r"ECONNREFUSED|[Cc]onnection refused|[Cc]ould not (?:connect|translate host)|Cannot connect to the Docker daemon|docker daemon|getaddrinfo (?:ENOTFOUND|EAI_AGAIN)|Name or service not known|service \"\S+\" is not running|dial tcp .*connect:"),
    ("missing", r"command not found|not recognized as an internal|No such file or directory: |No module named (?:pytest|django|'(?:pytest|django)')|Cannot find (?:module|package) '[^./]|ERR_PNPM_RECURSIVE_EXEC|Could not find gem|canceled due to missing packages|bundler: command|cannot find package|: No such file or directory$"),
)


def hint(text):
    """Why tests may fail without being wrong: "stack" (something that has to run doesn't), "missing" (something isn't installed), or None."""
    return next((name for name, words in HINTS if re.search(words, plain(text), re.M)), None)
