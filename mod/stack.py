#!/usr/bin/env python3
"""The dev stack of a worktree: `stack.py <mode> <config.json> <state dir> [path]`. Python 3.9 stdlib only.

state          prints {stacks: {path: {main, set, running, taken, alive, url, setup, stop, login, roles, cleanup}}} for every worktree. `set`: its repo has commands under
               "stacks" in canopy.json. `taken`: something answers at its address, but it isn't this worktree's. `alive`: its `run` is at work in some terminal
suggest        prints {now, options}: this repo's commands, and the ones its files suggest (see suggest.py)
set ... <json> writes this repo's commands, {setup, start, stop, url, login, roles, cleanup}, to canopy.json
stop           runs the repo's stop command in this worktree
ended          waits until no `run` is at work in this worktree: after Ctrl+C it still has the stop command to do
login [role]   runs the repo's login command, and prints {url}: the address that opens the app signed in. It is stored and logged nowhere
cleanup        runs the repo's cleanup command: this worktree's data goes. Never for the main checkout. The next start sets it up again
run            for a terminal: the setup command if this worktree never had it, then the start command until Ctrl+C, then the stop command

The commands are the project's own. They get CANOPY_PORT (a port that is this worktree's alone, with the nine after it), CANOPY_NAME (a name for it, for
Docker Compose projects and databases) and CANOPY_MAIN (the main checkout's folder), so worktrees can run side by side.
"""
import hashlib
import json
import os
import re
import signal
import subprocess
import sys
import time
from contextlib import contextmanager
from functools import partial
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import system
from base import load, save
from settings import config
from status import local

ROOMS = dict(count=False, about=False)  # which worktrees there are is all it takes from `local`

FIRST_PORT = 4100
URL = "http://localhost:$CANOPY_PORT"
PARTS = ("setup", "start", "stop", "url", "login", "roles", "cleanup")


def key_of(cfg, repo, part="stacks"):
    """The name canopy.json has a repo under in "stacks" or another part: it may be written with ~ or through a link."""
    return next((k for k in cfg.get(part) or {} if os.path.realpath(os.path.expanduser(k)) == os.path.realpath(repo)), None)


def commands(cfg, repo):
    """What canopy.json says about a repo, see PARTS, or None without a start command."""
    spec = (cfg.get("stacks") or {}).get(key_of(cfg, repo)) or {}
    return spec if spec.get("start") else None


def memory(state_dir):
    return os.path.join(state_dir, "stacks.json")


def identity(path):
    """Tells a folder from another one made later at the same path. None without a folder."""
    try:
        at = os.stat(path)
        return f"{at.st_ino}-{getattr(at, 'st_birthtime', 0)}"
    except OSError:
        return None


@contextmanager
def changing(state_dir):
    """What is in the memory, to change it in place: it is written when that is done. One program at a time, or two apps that start together would each write
    what they had read before, and the last one would win."""
    holding = system.hold(os.path.join(state_dir, "running", "memory"), 10)
    if holding is None:
        raise SystemExit("BranchCanopy is busy with another worktree's app. Try again in a moment.")
    try:
        known = load(memory(state_dir), {})
        before = json.dumps(known)
        yield known
        if json.dumps(known) != before:
            save(memory(state_dir), known)
    finally:
        os.close(holding)


def note(state_dir, part, path):
    """Adds a worktree to a list in the memory: "ready" or "used"."""
    with changing(state_dir) as known:
        if path not in known.setdefault(part, []):
            known[part].append(path)


def settle(known, paths):
    """Gives these worktrees a port, and forgets the ones that are gone. Says whether anything changed."""
    before = json.dumps(known)
    ports_, ids = known.setdefault("ports", {}), known.setdefault("ids", {})
    for path in {*ports_, *ids, *known.get("ready", []), *known.get("used", [])}:
        now = identity(path)
        if now and ids.setdefault(path, now) == now:
            continue
        ports_.pop(path, None), ids.pop(path, None)
        for part in {"ready", "used"} & set(known):
            known[part] = [p for p in known[part] if p != path]
    for path in paths:
        if path not in ports_:
            ports_[path] = next(p for p in range(FIRST_PORT, 60000, 10) if p not in ports_.values())
            ids[path] = identity(path)
    return json.dumps(known) != before


def ports(state_dir, paths):
    """{path: port}: every worktree keeps the port it once got, for as long as it exists. One made again at the same path starts over, with its setup too."""
    known = load(memory(state_dir), {})
    if settle(known, paths):  # looking is most of what happens, and needs no lock
        with changing(state_dir) as known:
            settle(known, paths)
    return known["ports"]


def name_of(path):
    """Safe as a Compose project or database name, and different for two folders with the same name."""
    return f"{re.sub(r'[^a-z0-9]+', '-', os.path.basename(path).lower()).strip('-')[:30] or 'app'}-{hashlib.sha1(path.encode()).hexdigest()[:6]}"


def values(path, main, port):
    return {"CANOPY_PORT": str(port), "CANOPY_NAME": name_of(path), "CANOPY_MAIN": main}


def listening(url):
    import socket
    from urllib.parse import urlsplit
    try:
        at = urlsplit(url)
        port = at.port or (443 if at.scheme == "https" else 80)
    except ValueError:
        return False
    for host in ("127.0.0.1", "::1"):
        try:
            with socket.create_connection((host, port), timeout=0.3):
                return True
        except OSError:
            pass
    return False


def mark(state_dir, path):
    """The file that a worktree's `run` holds for as long as it is at work."""
    return os.path.join(state_dir, "running", name_of(path))


def started(state_dir, paths):
    """The ones of these worktrees whose `run` is at work right now, in whatever terminal."""
    return {p for p in paths if system.held(mark(state_dir, p))}


def ended(state_dir, path, seconds):
    """Whether its `run` is over, waiting for it if need be."""
    until = time.monotonic() + seconds
    while started(state_dir, [path]):
        if time.monotonic() > until:
            return False
        time.sleep(0.1)
    return True


def state(cfg, state_dir):
    from string import Template
    all_ = [(w, r["path"], commands(cfg, r["path"])) for r in local(cfg, **ROOMS)["repos"] for w in r["worktrees"] if os.path.isdir(w["path"])]
    given = ports(state_dir, [w["path"] for w, _, spec in all_ if spec])
    known = load(memory(state_dir), {})
    ready, out, runs = known.get("ready", []), {}, started(state_dir, given)
    used = {*ready, *known.get("used", [])}
    envs = {w["path"]: values(w["path"], main, given[w["path"]]) for w, main, spec in all_ if spec}
    urls = {w["path"]: Template(spec.get("url") or URL).safe_substitute(envs[w["path"]]) for w, _, spec in all_ if spec}
    asked = list(dict.fromkeys(urls.values()))
    answers = dict(zip(asked, system.together([partial(listening, url) for url in asked])))  # side by side: Windows takes its time to say that nothing answers
    for w, main, spec in all_:
        path = w["path"]
        if not spec:
            out[path] = {"main": w["main"], "set": False, "running": False, "taken": False, "alive": False, "url": "", "setup": False, "stop": False, "login": False, "roles": [], "cleanup": None}
            continue
        at = spec.get("url") or URL
        url = urls[path]
        up = answers[url] is True
        mine = up
        if up and not re.search(r"\$\{?CANOPY_PORT\b", at):  # every worktree has this address: whose app is it?
            mine = path in runs
        out[path] = {"main": w["main"], "set": True, "running": mine, "taken": up and not mine, "alive": path in runs, "url": url, "setup": bool(spec.get("setup")) and path not in ready, "stop": bool(spec.get("stop")),
                     "login": bool(spec.get("login")), "roles": roles(spec), "cleanup": spec.get("cleanup") if path in used and not w["main"] else None, "env": envs[path]}
    return {"stacks": out}


def roles(spec):
    return [r for r in re.split(r"[,\s]+", spec.get("roles") or "") if r]


def repo_of(cfg, path):
    """The main checkout of a worktree. Only worktrees of configured repos count."""
    for r in local(cfg, **ROOMS)["repos"]:
        if any(w["path"] == path for w in r["worktrees"]):
            return r
    raise SystemExit("This folder isn't a worktree of a repository in BranchCanopy")


def find(cfg, path):
    """(the repo's main checkout, its commands)."""
    main = repo_of(cfg, path)["path"]
    spec = commands(cfg, main)
    if not spec:
        raise SystemExit("This project has no app set up in canopy.json")
    return main, spec


def suggest(cfg, path):
    from suggest import options
    return {"now": commands(cfg, repo_of(cfg, path)["path"]), "options": options(path)}


def change(file, state_dir, path, given):
    """Writes a repo's commands. Anything else in canopy.json stays as it is."""
    from setup import edit
    cfg, spec = config(file), json.loads(given)
    repo = repo_of(cfg, path)
    spec = {k: str(spec.get(k) or "").strip() for k in PARTS}
    if not spec["start"]:
        raise SystemExit("Say how it starts")
    if spec["url"] and not re.match(r"https?://[^/\s]", spec["url"]):
        raise SystemExit("The address has to start with http:// or https://")
    before = commands(cfg, repo["path"]) or {}
    edit(file, lambda raw: {**raw, "stacks": {**(raw.get("stacks") or {}), key_of(raw, repo["path"]) or repo["path"]: {k: v for k, v in spec.items() if v}}}, lambda f: load(f, {}))
    if spec["setup"] != (before.get("setup") or ""):  # another setup: every worktree needs it once
        trees = {w["path"] for w in repo["worktrees"]}
        with changing(state_dir) as known:
            known["ready"] = [p for p in known.get("ready", []) if p not in trees]
    return {"saved": True}


def halt(spec, path, env):
    """The stop command. In a session of its own, so that a closing terminal or a second Ctrl+C doesn't cut it short."""
    r = system.run(system.shell(spec["stop"]), cwd=path, env=env, timeout=180, **system.apart())
    if r.returncode:
        raise SystemExit((r.stderr or r.stdout).strip().split("\n")[-1] or "The stop command failed")


def over(cfg, state_dir, path):
    """After Ctrl+C: its stop command may take 180 seconds. Without one, an app that ignores Ctrl+C isn't worth much of a wait."""
    spec = commands(cfg, repo_of(cfg, path)["path"]) or {}
    return {"ended": ended(state_dir, path, 190 if spec.get("stop") else 5)}


def stop(cfg, state_dir, path):
    main, spec = find(cfg, path)
    if spec.get("stop"):
        ended(state_dir, path, 10)  # its terminal was just closed, and may be stopping it already
        halt(spec, path, {**os.environ, **values(path, main, ports(state_dir, [path])[path])})
    return {"stopped": True}


def said_by(command, path, env, seconds, quiet=False):
    """What a command of the project prints. Fails with its own last words, but without an address in them: that may hold a token. `quiet`: without any of
    them, for a command that signs in: whatever it says may be a secret."""
    try:
        r = system.run(system.shell(command), cwd=path, env=env, timeout=seconds, **system.apart())
    except subprocess.TimeoutExpired:
        raise SystemExit(f"It took longer than {seconds} seconds")
    if r.returncode and quiet:
        raise SystemExit(f"The login command ended with code {r.returncode}. Run it in a terminal to see why: what it says isn't shown here, since it may hold a password or token.")
    if r.returncode:
        last = ((r.stderr or r.stdout).strip().split("\n") or [""])[-1]
        raise SystemExit(re.sub(r"https?://\S+", "(an address)", last) or f"It ended with code {r.returncode}")
    return r.stdout


def own_address(text):
    """The last address that was printed, if it is one of this computer. Any other is refused: signing in is for the app that runs here."""
    from urllib.parse import urlsplit
    found = [w for w in text.split() if re.match(r"https?://", w)]
    if not found:
        raise SystemExit("The login command has to print the address that opens the app signed in")
    try:
        host = (urlsplit(found[-1]).hostname or "").lower()
    except ValueError:
        host = ""
    if host not in ("localhost", "127.0.0.1", "::1") and not host.endswith(".localhost"):
        raise SystemExit("The login command printed an address that isn't on this computer, so it wasn't opened")
    return found[-1]


def login(cfg, state_dir, path, role=""):
    main, spec = find(cfg, path)
    if not spec.get("login"):
        raise SystemExit("This project has no login command. It can get one under “Change commands” in its app's dialog.")
    if role and role not in roles(spec) or not role and roles(spec):
        raise SystemExit(f"Sign in as one of: {', '.join(roles(spec)) or 'nobody in particular, without a role'}")
    env = {**os.environ, **values(path, main, ports(state_dir, [path])[path]), "CANOPY_ROLE": role}
    return {"url": own_address(said_by(spec["login"], path, env, 60, quiet=True))}


def cleanup(cfg, state_dir, path):
    main, spec = find(cfg, path)
    if os.path.realpath(path) == os.path.realpath(main):
        raise SystemExit("The main checkout's data is never cleaned up")
    if not spec.get("cleanup"):
        return {"cleaned": False}
    if not ended(state_dir, path, 190 if spec.get("stop") else 10):
        raise SystemExit("The app still runs. Stop it first.")
    said_by(spec["cleanup"], path, {**os.environ, **values(path, main, ports(state_dir, [path])[path])}, 180)
    with changing(state_dir) as known:
        known.update({part: [p for p in known.get(part, []) if p != path] for part in ("ready", "used")})
    return {"cleaned": True}


def serve(spec, path, env, say):
    """The start command until it ends or is ended: by Ctrl+C, or by closing its terminal. Then the stop command."""
    ended = []
    def end(sig, _frame):
        ended.append(sig)
        if sig != signal.SIGINT and child.poll() is None:  # Ctrl+C reaches the command by itself
            child.send_signal(sig)
    before = {}
    child = subprocess.Popen(system.shell(spec["start"]), cwd=path, env=env)
    try:
        for sig in filter(None, (signal.SIGINT, system.HANGUP, signal.SIGTERM)):
            before[sig] = signal.signal(sig, end)
        code = system.wait(child)
        if code == 0 and not ended and spec.get("stop"):
            say("It runs in the background. Ctrl+C here stops it.")
            while not ended:
                time.sleep(0.2)
        if ended and spec.get("stop"):
            if system.HANGUP not in ended:
                say(f"Stopping: {spec['stop']}")
            halt(spec, path, env)
    finally:
        for sig, handler in before.items():
            signal.signal(sig, handler)
    if ended:
        raise KeyboardInterrupt
    if code:
        raise SystemExit(f"\nIt ended with code {code}, see above.")


def run(cfg, state_dir, path):
    main, spec = find(cfg, path)
    system.colors()
    holding = system.hold(mark(state_dir, path))
    if holding is None:
        raise SystemExit("The app of this worktree runs in another terminal already.")
    try:
        start(spec, state_dir, path, main)
    finally:
        os.close(holding)


def start(spec, state_dir, path, main):
    env = {**os.environ, **values(path, main, ports(state_dir, [path])[path])}
    say = lambda text: print(f"\n\033[1;35m▸ {text}\033[0m", flush=True)
    note(state_dir, "used", path)  # from now on there may be something to clean up
    if spec.get("setup") and path not in load(memory(state_dir), {}).get("ready", []):
        say(f"Setting up: {spec['setup']}")
        if subprocess.call(system.shell(spec["setup"]), cwd=path, env=env):
            raise SystemExit("\nThat failed, see above. Start it again from the card once it's fixed.")
        note(state_dir, "ready", path)
    say(f"{spec['start']}  (Ctrl+C ends this)")
    serve(spec, path, env, say)


def main():
    mode, file, state_dir, *rest = sys.argv[1:]
    cfg = config(file)
    if mode == "run":
        try:
            return run(cfg, state_dir, *rest)
        except KeyboardInterrupt:
            raise SystemExit("\nStopped.")
    print(json.dumps(state(cfg, state_dir) if mode == "state" else suggest(cfg, *rest) if mode == "suggest" else change(file, state_dir, *rest) if mode == "set" else over(cfg, state_dir, *rest) if mode == "ended" else login(cfg, state_dir, *rest) if mode == "login" else cleanup(cfg, state_dir, *rest) if mode == "cleanup" else stop(cfg, state_dir, *rest)))


if __name__ == "__main__":
    main()
