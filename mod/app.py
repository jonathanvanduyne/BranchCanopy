#!/usr/bin/env python3
"""The app of the worktree you are in, for the AI tool in its chat: `app.py [state|start|stop|log|login]`, from any folder of the worktree. It prints plain
sentences, so any tool can use it.

state   its address, whether it runs, and the CANOPY_* values its commands get
start   starts it as the card does, in a tab “Dev stack”, and waits until it answers
stop    stops it as the card does
log     the last lines that its tab shows
login   an address that opens the app signed in, as `login <role>` if the project has roles
teach   for BranchCanopy itself: writes the skill that tells your AI tool about this command (see `teach`)

Starting, stopping and reading a tab is the window's work (asks.js), so an app started here is the same as one started on its card. What this file asks
goes through app-ask.json in BranchCanopy's data folder, and the answer comes back in app-answer.json, one at a time."""
import errno
import json
import os
import socket
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stack
import system
from base import load, save
from sessions import inside
from settings import agent, config
from skills import own_folders

HOME = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # Herdr's folder: this file is in its mods/canopy
CONFIG, DATA = os.path.join(HOME, "canopy.json"), os.path.join(HOME, "canopy-data")

HEARD, DONE = 15, 200  # seconds until the window has to react, and until it has to be done: a stop command may take 180
UP = 90  # seconds that `start` waits for the app. AI tools give a command about two minutes

SKILL = "worktree-app"
MARK = "<!-- Written by BranchCanopy, and written again when it opens. -->"
TEXT = """---
name: {name}
description: The running app of the git worktree you are in, with its address and how to start, stop and debug it. Use it before you start a dev server, open the app in a browser or test against localhost, because every worktree runs a copy of its own on a port of its own.
---
{mark}

# The app of this worktree

Several worktrees of a project may run its app at the same time. Use the one that belongs to this worktree, at the address that this command prints. Run it in the worktree's folder:

```
{command} state
```
{hint}
- `state` prints the address, and whether the app runs.
- `start` starts the app and waits until it answers.
- `stop` stops it. Only do that when you need to, since the user may be looking at it.
- `log` prints the last lines of the app's output, to find out why it fails.
- `login` prints an address that opens the app signed in, if this project has set that up. `state` names the roles to choose from, for `login <role>`. The address may work only once, so ask for a new one each time, and don't write it down anywhere.

Don't start a second copy with the project's own command, and don't use the project's usual port: another worktree's app may answer there. If the command says that this folder isn't one of BranchCanopy's, run the app the project's own way.
"""


def here(cfg, state_dir, folder):
    """(this worktree's path, what stack.py knows about its app). Worktrees may lie inside the main checkout: the innermost one counts."""
    stacks = stack.state(cfg, state_dir)["stacks"]
    path = max((p for p in stacks if inside(p, folder)), key=len, default=None)
    if path is None:
        raise SystemExit("This folder isn't a worktree of a repository in BranchCanopy. Run the app the project's own way.")
    if not stacks[path].get("set", True):
        raise SystemExit("BranchCanopy doesn't know yet how this project's app starts. Ask the user to choose “Run the app here” in the menu on this worktree's card.")
    return path, stacks[path]


def check_reach():
    """Some tools run commands in a sandbox, in which every app looks stopped: it refuses connections, or has a network of its own with nothing in it."""
    try:
        if [name for _, name in socket.if_nameindex()] != ["lo"]:  # Linux: a real computer has more than its loopback
            with socket.socket() as s:
                s.settimeout(0.3)
                s.connect(("127.0.0.1", 9))
            return
    except PermissionError:
        pass
    except OSError:
        return  # nothing answers there, as it should be
    raise SystemExit(f"A sandbox keeps this command from looking at the app. Run it outside the sandbox: it needs local network connections, and to write in {DATA}.")


def ask(state_dir, path, what, **more):
    """Has the window do something, and returns its answer."""
    question, reply = os.path.join(state_dir, "app-ask.json"), os.path.join(state_dir, "app-answer.json")
    holding = system.hold(os.path.join(state_dir, "running", "app-ask"), DONE)
    if holding is None:
        raise SystemExit("BranchCanopy is still busy with another worktree's app. Try again in a moment.")
    try:
        mine, begun = f"{time.time_ns()}-{os.getpid()}", time.monotonic()
        save(question, {"id": mine, "path": path, "what": what, "at": int(time.time() * 1000), **more})
        while True:
            answer = load(reply, None) or {}
            heard = answer.get("id") == mine
            if heard and not answer.get("busy"):
                break
            if time.monotonic() - begun > (DONE if heard else HEARD):
                raise SystemExit("BranchCanopy didn't finish that. Its window may show why." if heard else "BranchCanopy didn't react. Herdr has to be open, with the BranchCanopy layout.")
            time.sleep(0.1)
    finally:
        try:
            os.unlink(question)  # nobody waits for it anymore
        except OSError:
            pass
        os.close(holding)
    if answer.get("url"):
        save(reply, {"id": mine})  # it may hold a token: it doesn't stay on the disk
    if answer.get("error"):
        raise SystemExit(answer["error"])
    return answer


def about(s):
    url = s["url"]
    if s["running"]:
        return f"This worktree's app runs at {url}"
    if s.get("taken"):
        return f"This worktree's app doesn't run, and another program answers at its address, {url}. Don't use that one."
    if s["alive"]:
        return f"This worktree's app was started, but doesn't answer at {url} yet. `log` shows what it does."
    return f"This worktree's app doesn't run. `start` starts it, at {url}"


def state(cfg, state_dir, folder):
    _, s = here(cfg, state_dir, folder)
    given = " ".join(f"{k}={v}" for k, v in s.get("env", {}).items())
    signed = f"\n`login{' <role>' if s.get('roles') else ''}` opens it signed in{': ' + ', '.join(s['roles']) if s.get('roles') else ''}" if s.get("login") else ""
    return about(s) + signed + (f"\nIts commands get {given}" if given else "")


def log(cfg, state_dir, folder):
    path, _ = here(cfg, state_dir, folder)
    return ask(state_dir, path, "log")["text"]


def login(cfg, state_dir, folder, role=""):
    path, s = here(cfg, state_dir, folder)
    if not s["running"]:
        raise SystemExit(about(s))
    return ask(state_dir, path, "login", role=role)["url"]


def start(cfg, state_dir, folder):
    path, s = here(cfg, state_dir, folder)
    if s.get("taken"):
        raise SystemExit(f"Another program answers at {s['url']} already, and this project's app always uses that address. Stop that one first.")
    if not s["running"] and not s["alive"]:
        ask(state_dir, path, "start")
    begun, seen = time.monotonic(), s["alive"]
    while not s["running"] and time.monotonic() - begun < UP:
        _, s = here(cfg, state_dir, path)
        seen = seen or s["alive"]
        if not s["running"] and not s["alive"] and (seen or time.monotonic() - begun > 10):  # its tab needs a moment to begin
            raise SystemExit(f"The start command is over, and nothing answers at {s['url']} yet. If it starts the app in the background, `state` tells when it is up. "
                             f"Otherwise the app ended. Its last lines:\n{ask(state_dir, path, 'log')['text']}")
        time.sleep(0.5)
    return about(s)


def stop(cfg, state_dir, folder):
    path, s = here(cfg, state_dir, folder)
    if not s["running"] and not s["alive"]:
        return "This worktree's app doesn't run."
    ask(state_dir, path, "stop")
    return "This worktree's app is stopped."


def command():
    """How to run this file, in any shell: Git Bash would drop the backslashes of Windows."""
    words = [system.python(), "-X", "utf8", os.path.abspath(__file__)]
    return " ".join(f'"{w}"' if " " in w else w for w in map(system.tidy, words))


def teach(cfg):
    """Puts the skill in your own folder of skills, where your AI tool looks in every project: no file of a project changes. Only when the text changed, and
    never over a skill of yours with the same name."""
    folder = own_folders(system.program_name(agent(cfg)))[0][0]
    run = command()
    file, text = os.path.join(folder, SKILL, "SKILL.md"), TEXT.format(name=SKILL, mark=MARK, command=run, hint=system.shell_hint(run))
    try:
        with open(file, encoding="utf-8", errors="replace") as f:
            now = f.read()
    except FileNotFoundError:
        now = None
    if now == text or now is not None and MARK not in now:
        return {"wrote": None}
    os.makedirs(os.path.dirname(file), exist_ok=True)
    system.write_whole(file, text)
    return {"wrote": file}


DO = {"state": state, "start": start, "stop": stop, "log": log, "login": login}


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else "state"
    if what == "teach":
        return print(json.dumps(teach(config(CONFIG))))
    if what not in DO:
        raise SystemExit("Use it as: app.py state | start | stop | log | login [role]")
    check_reach()
    try:
        print(DO[what](config(CONFIG), DATA, os.getcwd(), *(sys.argv[2:3] if what == "login" else [])))
    except OSError as e:
        if e.errno not in (errno.EACCES, errno.EPERM, errno.EROFS):
            raise
        raise SystemExit(f"This command has to write in {DATA}. If you run it in a sandbox, run it outside. ({e})")


if __name__ == "__main__":
    main()
