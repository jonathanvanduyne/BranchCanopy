#!/usr/bin/env python3
"""The plan of the worktree you are in, for the board beside its chat. The AI tool writes it, the window draws it (board.js). Nothing in it is ever run.

set               reads the plan from stdin, as JSON: see TEXT. It takes the place of the one before
step <n> <state>  the n-th step is "todo", "doing" or "done"
show              prints it, to change it and `set` it again
clear             takes it off the board

For BranchCanopy itself:
teach <on|off>    writes the skill that tells your AI tool about this command, or takes it away
read <worktree>   takes the plan that Claude Code showed last in this worktree's chat, when it wrote none for the board. What it can't tell is left out

They are all in plans.json in BranchCanopy's data folder, by the path of their worktree: never in the repository."""
import hashlib
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import system
from base import load, save, sh
from sessions import claude_files
from settings import config
from skills import command_of, forget, teach as write_skill

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
CONFIG, DATA = os.path.join(HOME, "canopy.json"), os.path.join(HOME, "canopy-data")
MOST = {"files": 200, "steps": 60, "tables": 30, "links": 60, "columns": 40, "questions": 20, "decisions": 20, "risks": 20}
LONG, KEEP = 400, 60  # characters of a text, plans that are kept
CHANGES, STATES = ("add", "edit", "rename", "remove"), ("todo", "doing", "done")

SKILL = "feature-plan"
TEXT = """---
name: {name}
description: Shows the plan of a feature on a board beside the chat, with the files, steps and tables it touches, and what is done. Use it whenever you propose a plan for a change of more than one file, when the plan changes, and when you begin or finish one of its steps.
---
{mark}

# The plan on the board

The user has a board beside this chat. It draws your plan and compares it with what git says has changed. Give it the plan in the same turn in which you propose it, with this command, in the worktree's folder:

```
{command} set <<'PLAN'
{{
  "title": "Sleepy penguins dance too",
  "files": [
    {{"path": "src/worm.ts", "change": "add", "why": "The worm, and how fast it goes"}},
    {{"path": "src/disco.ts", "change": "edit", "why": "Adds it to the playlist", "uses": ["src/worm.ts", "src/moves.ts"]}},
    {{"path": "src/moves.ts", "change": "rename", "from": "src/dance.ts"}},
    {{"path": "src/old.ts", "change": "remove", "why": "Not used anymore"}}
  ],
  "steps": ["Add the worm", "Put it in the playlist", "Test it"],
  "tables": [
    {{"name": "Penguin", "columns": [{{"name": "id", "type": "int", "key": "primary"}}, {{"name": "sleepy", "type": "bool", "change": "add"}}]}},
    {{"name": "Move", "change": "add", "columns": [{{"name": "penguin_id", "type": "int", "key": "foreign"}}]}}
  ],
  "links": [{{"from": "Penguin", "to": "Move", "kind": "1-n"}}],
  "questions": ["Can it dance alone?"],
  "decisions": ["The worm is a fifth move, not a song"],
  "risks": ["The floor has room for four"]
}}
PLAN
```
{hint}
- Only `title` is needed. Leave out what the plan doesn't have, above all `tables` when no data changes.
- `path` is from the top of the worktree. `why` is a few plain words.
- `uses` are the other files of the plan that this one is going to import. The board draws a tree of them, from the page down to the smallest piece. Files that are there already are read by the board itself.
- `kind` of a link is `1-1`, `1-n` or `n-n`. `change` of a table or column is `add`, `edit` or `remove`.
- When you begin a step, run `{command} step 2 doing`, and `step 2 done` when it is finished. Count from 1.
- When the plan changes, `set` the whole plan again. `show` prints the one that is there.

Still tell the user the plan in the chat. The board shows it, it doesn't ask for a yes. Don't write the plan to a file in the repository for this.
"""


def words(value, most=LONG):
    """One line of plain text, or None."""
    text = re.sub(r"[\x00-\x1f\x7f]+", " ", value).strip() if isinstance(value, str) else ""
    return (text if len(text) <= most else text[:most - 1].rstrip() + "…") or None


def place(value):
    """A path in the worktree, or None: nothing outside of it is ever shown or opened."""
    path = (words(value, 300) or "").replace("\\", "/")
    path = re.sub(r"^(\./)+", "", path)
    parts = path.split("/")
    return None if not path or path.startswith("/") or ":" in parts[0] or ".." in parts else path


def some(plan, key, make):
    """What `make` understands of a list, and no more of it than fits on a board."""
    found = plan.get(key)
    return [x for x in map(make, found if isinstance(found, list) else []) if x][:MOST[key]]


def kept(**all):
    return {k: v for k, v in all.items() if v is not None}


def file_of(x):
    x = {"path": x} if isinstance(x, str) else x if isinstance(x, dict) else {}
    path, before = place(x.get("path")), place(x.get("from"))
    change = x.get("change") if x.get("change") in CHANGES else "rename" if before else "edit"
    uses = x.get("uses") if isinstance(x.get("uses"), list) else []
    return path and kept(path=path, change=change, why=words(x.get("why")), uses=[u for u in map(place, uses[:30]) if u and u != path] or None, **({"from": before} if change == "rename" else {}))


def step_of(x):
    x = {"text": x} if isinstance(x, str) else x if isinstance(x, dict) else {}
    text = words(x.get("text"))
    return text and {"text": text, "state": x.get("state") if x.get("state") in STATES else "todo"}


def change_of(x):
    return x.get("change") if x.get("change") in ("add", "edit", "remove") else None


def table_of(x):
    def column(c):
        c = {"name": c} if isinstance(c, str) else c if isinstance(c, dict) else {}
        name = words(c.get("name"), 80)
        return name and kept(name=name, type=words(c.get("type"), 40), key=c.get("key") if c.get("key") in ("primary", "foreign") else None, change=change_of(c))
    name = words(x.get("name"), 80) if isinstance(x, dict) else None
    return name and kept(name=name, change=change_of(x), columns=some(x, "columns", column))


def link_of(x, tables):
    x = x if isinstance(x, dict) else {}
    ends = [words(x.get(k), 80) for k in ("from", "to")]
    return all(e in tables for e in ends) and {"from": ends[0], "to": ends[1], "kind": x.get("kind") if x.get("kind") in ("1-1", "1-n", "n-n") else "1-n"}


def understood(plan):
    """The plan with only what the board knows, each in the form it expects. Raises SystemExit with what is wrong with it."""
    if not isinstance(plan, dict):
        raise SystemExit('The plan has to be a JSON object, like {"title": "…", "steps": ["…"]}')
    title = words(plan.get("title"), 120)
    if not title:
        raise SystemExit("The plan needs a `title`")
    tables = some(plan, "tables", table_of)
    names = {t["name"] for t in tables}
    return {"title": title, "files": some(plan, "files", file_of), "steps": some(plan, "steps", step_of), "tables": tables,
            "links": some(plan, "links", lambda x: link_of(x, names)), **{k: some(plan, k, words) for k in ("questions", "decisions", "risks")}}


def change(state_dir, path, do):
    """Changes this worktree's plan: `do` gets the one that is there, or None, and returns the new one, or None for no plan. Chats of several worktrees may do that at once."""
    holding = system.hold(os.path.join(state_dir, "running", "plans"), 10)
    if holding is None:
        raise SystemExit("Another chat is writing its plan right now. Try again.")
    try:
        file = os.path.join(state_dir, "plans.json")
        all = load(file, {})
        all = all if isinstance(all, dict) else {}
        plan = do(all.pop(path, None))
        if plan:
            all[path] = {**plan, "at": int(time.time() * 1000)}
        save(file, dict(sorted(all.items(), key=lambda p: -p[1].get("at", 0))[:KEEP]))
        return plan
    finally:
        os.close(holding)


def here():
    try:
        return sh(["git", "rev-parse", "--show-toplevel"]).strip()
    except (RuntimeError, OSError):
        raise SystemExit("Run this in the folder of a git worktree")


def about(plan):
    done = sum(s["state"] == "done" for s in plan["steps"])
    return f"“{plan['title']}” is on the board: {len(plan['files'])} files, {done} of {len(plan['steps'])} steps done, {len(plan['tables'])} tables"


def step(plan, n, state):
    if not plan:
        raise SystemExit("There is no plan on the board. Write it with `set` first.")
    if state not in STATES or not n.isdigit() or not 0 < int(n) <= len(plan["steps"]):
        raise SystemExit(f"Use it as: step <1 to {len(plan['steps'])}> todo | doing | done")
    return {**plan, "steps": [{**s, "state": state} if i + 1 == int(n) else s for i, s in enumerate(plan["steps"])]}


NAMED = re.compile(r"`([^`\s]+\.\w{1,8})`")
ITEM = re.compile(r"\s{0,3}(?:\d+[.)]|[-*+])\s+(?:\[( |x|X)\]\s+)?(.+)")


def guessed(text, root):
    """What can be told from a plan in plain Markdown: its heading, the files in it and its steps."""
    title, files, steps = None, {}, []
    for line in text.splitlines():
        head, entry = re.match(r"#{1,3}\s+(.+)", line), ITEM.match(line)
        if head:
            title = title or re.sub(r"^Plan:\s*", "", head[1])
            continue
        paths = [p for p in map(place, NAMED.findall(line)) if p]
        rest = NAMED.sub("", (entry[2] if entry else line)).replace("**", "").strip(" :–—-")
        if len(paths) == 2 and re.search(r"\b(rename|move)", line, re.I):
            files[paths[1]] = {"path": paths[1], "from": paths[0], "change": "rename"}
        else:
            for p in paths:
                there = os.path.exists(os.path.join(root, p))
                how = "remove" if there and re.search(r"\b(delete|remove)\b", line, re.I) else "edit" if there else "add"
                files.setdefault(p, {"path": p, "change": how, "why": rest if len(paths) == 1 else None})
        # A line that is about one file is no step.
        if entry and not (paths and re.match(r"(\*\*)?`", entry[2])):
            steps.append({"text": entry[2].replace("**", "").replace("`", ""), "state": "done" if (entry[1] or "").lower() == "x" else "todo"})
    return {**understood({"title": title or "Claude's plan", "files": list(files.values()), "steps": steps}), "guessed": True}


def shown(path):
    """The text of the last plan that Claude Code asked a yes for in this worktree, or None. Only the newest chat counts."""
    _, _, rows = next(claude_files(path), (None, None, []))
    for row in reversed(rows):
        content = row["message"].get("content") if isinstance(row.get("message"), dict) else None
        for part in content if isinstance(content, list) else []:
            if isinstance(part, dict) and part.get("type") == "tool_use" and part.get("name") == "ExitPlanMode" and isinstance(part.get("input"), dict) and isinstance(part["input"].get("plan"), str):
                return part["input"]["plan"]
    return None


def read(state_dir, path):
    """Never over a plan that was written for the board, and each one once: what you did with it since, stays."""
    text, file = shown(path), os.path.join(state_dir, "plans-read.json")
    was, mark = load(file, {}), text and hashlib.sha256(text.encode()).hexdigest()
    was = was if isinstance(was, dict) else {}
    if not text or was.pop(path, None) == mark:
        return None
    save(file, dict([*was.items(), (path, mark)][-KEEP:]))
    return change(state_dir, path, lambda now: now if now and not now.get("guessed") else guessed(text, path))


def main():
    what, *rest = sys.argv[1:] or [""]
    if what == "teach":
        cfg = config(CONFIG)
        return print(json.dumps(write_skill(cfg, SKILL, TEXT, command_of(__file__)) if rest == ["on"] else forget(cfg, SKILL)))
    if what == "read" and len(rest) == 1:
        return print(json.dumps(read(DATA, rest[0])))
    if what == "set" and not rest:
        try:
            plan = understood(json.loads(sys.stdin.read()))
        except ValueError as e:
            raise SystemExit(f"That is no valid JSON: {e}")
        print(about(change(DATA, here(), lambda _: plan)))
    elif what == "step" and len(rest) == 2:
        print(about(change(DATA, here(), lambda now: step(now, *rest))))
    elif what == "show" and not rest:
        plan = load(os.path.join(DATA, "plans.json"), {}).get(here())
        print(json.dumps({k: v for k, v in plan.items() if k != "at"}, indent=2, ensure_ascii=False) if plan else "There is no plan on the board")
    elif what == "clear" and not rest:
        change(DATA, here(), lambda _: None)
        print("The board is empty")
    else:
        raise SystemExit("Use it as: plan.py set | step <n> <todo|doing|done> | show | clear")


if __name__ == "__main__":
    main()
