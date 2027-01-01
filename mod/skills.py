"""The skills and commands that a worktree's chat can run, from the folders where each AI tool keeps them. They are only ever read.

list <config> <worktree>   prints [{name, about, hint, say, origin, file}], in the order to show them
more <config>              prints the same for what Claude Code brings itself and gets from plugins. No other tool can be asked

`say` is what to write in the chat to run one. `origin` is "repo", "own", "other" (in the repository, but not where this AI tool looks) or "more".
A file that can't be understood is left out, and so is one that its author keeps for the AI alone."""
import json
import os
import re
import subprocess
import sys
import tempfile
from itertools import islice
from pathlib import Path

import settings
import system
from sessions import home

PART, MOST, ABOUT = 16 * 1024, 300, 600  # characters read of a file, files looked at in a folder, characters kept of a description
NAME = re.compile(r"[\w.-]+(:[\w.-]+)*")  # what is sent to the chat comes from a file somebody else may have written: a plain name, or none
ASK = "Use the {} skill."
SHARED = ".agents/skills"  # the folder that several tools agreed on
# Where a tool looks in a repository, and how you run what is there. The first folder with a name wins.
REPO = {
    "claude": [(".claude/skills", "/{}"), (".claude/commands", "/{}")],
    "codex": [(SHARED, "${}")],
    "gemini": [(SHARED, ASK), (".gemini/skills", ASK), (".gemini/commands", "/{}")],
}
KNOWN = [".claude/skills", SHARED, ".gemini/skills", ".claude/commands", ".gemini/commands"]
CLAUDES_OWN = {"init", "security-review"}  # of the commands built into Claude Code, those that do work. The others are about the chat itself


def own_folders(tool):
    """The same for your own folder."""
    you = os.path.expanduser("~")
    shared = os.path.join(you, SHARED)
    if tool == "claude":
        base = home("CLAUDE_CONFIG_DIR", ".claude")
        return [(os.path.join(base, "skills"), "/{}"), (os.path.join(base, "commands"), "/{}")]
    if tool == "codex":
        base = home("CODEX_HOME", ".codex")
        return [(shared, "${}"), (os.path.join(base, "skills"), "${}"), (os.path.join(base, "prompts"), "/prompts:{}")]
    if tool == "gemini":
        base = os.path.join(os.environ.get("GEMINI_CLI_HOME") or you, ".gemini")
        return [(shared, ASK), (os.path.join(base, "skills"), ASK), (os.path.join(base, "commands"), "/{}")]
    return [(shared, ASK)]


MARK = "<!-- Written by BranchCanopy, and written again when it opens. -->"


def command_of(file):
    """How to run one of these files, in any shell: Git Bash would drop the backslashes of Windows."""
    words = [system.python(), "-X", "utf8", os.path.abspath(file)]
    return " ".join(f'"{w}"' if " " in w else w for w in map(system.tidy, words))


def taught(cfg, name):
    """(where a skill of BranchCanopy's own is for your AI tool, what is there now or None)."""
    file = os.path.join(own_folders(system.program_name(settings.agent(cfg)))[0][0], name, "SKILL.md")
    try:
        return file, Path(file).read_text(encoding="utf-8", errors="replace")
    except FileNotFoundError:
        return file, None


def teach(cfg, name, text, run):
    """Puts a skill in your own folder of skills, where your AI tool looks in every project: no file of a project changes. Only when the text changed, and
    never over a skill of yours with the same name."""
    text = text.format(name=name, mark=MARK, command=run, hint=system.shell_hint(run))
    file, now = taught(cfg, name)
    if now == text or now is not None and MARK not in now:
        return {"wrote": None}
    os.makedirs(os.path.dirname(file), exist_ok=True)
    system.write_whole(file, text)
    return {"wrote": file}


def forget(cfg, name):
    """Takes it away again, unless it is yours by now."""
    file, now = taught(cfg, name)
    if now is None or MARK not in now:
        return {"gone": None}
    os.unlink(file)
    try:
        os.rmdir(os.path.dirname(file))
    except OSError:
        pass  # you put something beside it
    return {"gone": file}


def front(text):
    """(the settings on top of a Markdown file, the rest of it). Only what these files use of YAML: words, quoted words, and text over several lines."""
    found = re.match(r"\ufeff?---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)(.*)", text, re.S)
    if not found:
        return {}, text
    settings, key = {}, None
    for line in found[1].splitlines():
        start = re.match(r"([\w-]+):(?:\s+(.*))?$", line)
        if start:
            key, value = start[1], (start[2] or "").strip()
            settings[key] = [] if re.fullmatch(r"[|>][+-]?\d?", value) else [value]
        elif key and line.strip():
            settings[key].append(line.strip())
    return {k: unquoted(" ".join(v).strip()) for k, v in settings.items()}, found[2]


def unquoted(value):
    return value[1:-1].replace('\\"', '"').replace("''", "'") if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'" else value


def short(text):
    text = " ".join(str(text or "").split())
    return text if len(text) <= ABOUT else text[:ABOUT - 1].rstrip() + "…"


def read(file):
    """What a file says about itself, or None if it isn't meant to be run by you."""
    with open(file, encoding="utf-8", errors="replace") as f:
        text = f.read(PART)
    if file.endswith(".toml"):
        about = re.search(r'^description\s*=\s*("""|\'\'\'|"|\')(.*?)\1', text, re.S | re.M)
        return {"name": None, "about": short(about and about[2]), "hint": ""}
    settings, rest = front(text)
    if settings.get("user-invocable", "").lower() in ("false", "no"):
        return None
    first = next((p for p in re.split(r"\r?\n\s*\r?\n", rest) if p.strip() and not p.lstrip().startswith("#")), "")
    return {"name": settings.get("name"), "about": short(settings.get("description") or first), "hint": short(settings.get("argument-hint"))}


def files_in(folder):
    """(name, file) of what a folder holds: skills are folders with a SKILL.md, commands are files, and a folder of those is part of their name."""
    if os.path.basename(folder) == "skills":
        try:
            names = sorted(os.listdir(folder))[:MOST]
        except OSError:
            return
        yield from ((n, os.path.join(folder, n, "SKILL.md")) for n in names)
        return
    end = ".toml" if ".gemini" in Path(folder).parts else ".md"
    deep = os.path.basename(folder) != "prompts"  # Codex doesn't look any deeper

    def walk():
        for at, inner, names in os.walk(folder):
            inner[:] = sorted(inner) if deep else []
            for n in sorted(names):
                if n.endswith(end):
                    file = os.path.join(at, n)
                    yield ":".join(Path(os.path.relpath(file, folder)).with_suffix("").parts), file
    yield from islice(walk(), MOST)


def entry(name, file, say, origin, shown, named=False):
    """One line of the list, or None. `named`: the tool goes by the name in the file, not by its folder's."""
    try:
        about = read(file) if os.path.isfile(file) else None
    except OSError:
        about = None
    if not about:
        return None
    if named and about["name"] and NAME.fullmatch(about["name"]):
        name = about["name"]
    if not NAME.fullmatch(name) or not shown.isprintable():
        return None
    return {"name": name, "about": about["about"], "hint": about["hint"], "say": say(name), "origin": origin, "file": shown}


def nested(path):
    """The skills that belong to a part of a repository, such as apps/web/.claude/skills."""
    r = system.run(["git", "--no-optional-locks", "ls-files", "-z", "--", *(f":(glob)*/**/{f}/*/SKILL.md" for f in KNOWN if f.endswith("skills"))], cwd=path, timeout=15)
    for file in islice((f for f in r.stdout.split("\0") if f), MOST):
        yield Path(file).parent.name, file


def skills(path, tool):
    found = {}

    def add(row):
        if row:
            found.setdefault(row["name"], row)

    repo, own = REPO.get(tool, [(SHARED, ASK)]), own_folders(tool)
    named = tool != "claude"
    in_repo = [(os.path.join(path, *f.split("/")), say, "repo", f) for f, say in repo]
    yours = [(f, say, "own", None) for f, say in own]
    # Claude Code takes yours when the repository has one of the same name, the others the repository's.
    for folder, say, origin, inside in (yours + in_repo if tool == "claude" else in_repo + yours):
        for name, file in files_in(folder):
            add(entry(name, file, say.format, origin, f"{inside}/{Path(file).relative_to(folder).as_posix()}" if inside else file, named))
    # Whatever tool it was written for, any other can read it and do what it says.
    for inside in (f for f in KNOWN if f not in dict(repo)):
        folder = os.path.join(path, *inside.split("/"))
        for name, file in files_in(folder):
            shown = f"{inside}/{Path(file).relative_to(folder).as_posix()}"
            add(entry(name, file, follow(shown), "other", shown))
    for name, file in nested(path):
        row = entry(name, os.path.join(path, *file.split("/")), follow(file), "repo", file)
        if row and file not in (r["file"] for r in found.values()):
            found[file] = row  # the same name in two parts of a repository is two skills
    order = ["repo", "own", "other"]
    return sorted(found.values(), key=lambda s: (order.index(s["origin"]), s["name"].lower()))


def follow(file):
    return lambda _name: f"Read {file} and do what it says."


def commands(stream):
    """The commands in what Claude Code answers when a program asks what it can do. It answers several times, and the last one that lists any knows the most."""
    rows = []
    for line in stream.splitlines():
        try:
            said = json.loads(line)["response"]["response"]["commands"]
        except (ValueError, KeyError, TypeError):
            continue
        rows = said if said and isinstance(said, list) else rows
    for c in (c for c in rows if isinstance(c, dict)):
        name = str(c.get("name"))
        if NAME.fullmatch(name) and not (c.get("builtin") and name not in CLAUDES_OWN):
            yield {"name": name, "about": short(c.get("description")), "hint": short(c.get("argumentHint")), "say": f"/{name}", "origin": "more", "file": None}


# What Claude Code is asked, in this order. It fetches the skills and plugins of your account only while it answers, so the first answer lacks those you just
# added. An older version refuses what it doesn't know, and its first answer counts.
ASKED = ["initialize", "reload_skills", "reload_plugins"]


def more(claude):
    """Asks Claude Code itself, which neither starts a chat nor uses any tokens. It is started outside the worktree and with your own settings only, so
    nothing of a branch runs, and without your hooks. When fetching takes too long, what it knows without counts."""
    try:
        found = answers(claude, ASKED, 15)
    except subprocess.TimeoutExpired:
        found = answers(claude, ASKED[:1], 10)
    return sorted(commands(found), key=lambda s: s["name"].lower())


def answers(claude, questions, seconds):
    """What it prints when it is asked these. Both tries together have to end before skills.js gives up."""
    asked = "".join(json.dumps({"type": "control_request", "request_id": what, "request": {"subtype": what}}) + "\n" for what in questions)
    with tempfile.TemporaryDirectory() as folder:
        settings = os.path.join(folder, "settings.json")
        Path(settings).write_text('{"disableAllHooks": true}', encoding="utf-8")
        r = system.run([claude, "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources", "user", "--strict-mcp-config",
                        "--no-session-persistence", "--settings", settings], cwd=folder, timeout=seconds, input=asked)
    return r.stdout


def main():
    mode, config, *rest = sys.argv[1:]
    agent = settings.agent(settings.config(config))
    tool = system.program_name(agent)
    print(json.dumps(skills(rest[0], tool) if mode == "list" else more(agent) if tool == "claude" else []))


if __name__ == "__main__":
    main()
