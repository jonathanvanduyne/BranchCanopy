#!/usr/bin/env python3
"""The dev stack of a worktree: `stack.py <mode> <config.json> <state dir> [path]`. Python 3.9 stdlib only.

state          prints {stacks: {path: {main, set, running, taken, alive, url, setup, stop}}} for every worktree. `set`: its repo has commands under
               "stacks" in canopy.json. `taken`: something answers at its address, but it isn't this worktree's. `alive`: its `run` is at work in some terminal
suggest        prints {now, options}: this repo's commands, and the ones its files suggest (see suggest.py)
set ... <json> writes this repo's commands, {setup, start, stop, url}, to canopy.json
stop           runs the repo's stop command in this worktree
run            for a terminal: the setup command if this worktree never had it, then the start command until Ctrl+C, then the stop command

The commands are the project's own. They get CANOPY_PORT (a port that is this worktree's alone, with the nine after it), CANOPY_NAME (a name for it, for
Docker Compose projects and databases) and CANOPY_MAIN (the main checkout's folder), so worktrees can run side by side.
"""
import hashlib
import json
import os
import re
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path
from string import Template
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from status import config, load, local, save

FIRST_PORT = 4100
URL = "http://localhost:$CANOPY_PORT"
PARTS = ("setup", "start", "stop", "url")


def key_of(cfg, repo):
    """The name canopy.json has a repo under in "stacks": it may be written with ~ or through a link."""
    return next((k for k in cfg.get("stacks") or {} if os.path.realpath(os.path.expanduser(k)) == os.path.realpath(repo)), None)


def commands(cfg, repo):
    """What canopy.json says about a repo: {setup, start, stop, url}, or None without a start command."""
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


def ports(state_dir, paths):
    """{path: port}: every worktree keeps the port it once got, for as long as it exists. One made again at the same path starts over, with its setup too."""
    known = load(memory(state_dir), {})
    before = json.dumps(known)
    ports_, ids = known.setdefault("ports", {}), known.setdefault("ids", {})
    for path in {*ports_, *ids, *known.get("ready", [])}:
        now = identity(path)
        if now and ids.setdefault(path, now) == now:
            continue
        ports_.pop(path, None), ids.pop(path, None)
        known["ready"] = [p for p in known.get("ready", []) if p != path]
    for path in paths:
        if path not in ports_:
            ports_[path] = next(p for p in range(FIRST_PORT, 60000, 10) if p not in ports_.values())
            ids[path] = identity(path)
    if json.dumps(known) != before:
        save(memory(state_dir), known)
    return ports_


def name_of(path):
    """Safe as a Compose project or database name, and different for two folders with the same name."""
    return f"{re.sub(r'[^a-z0-9]+', '-', os.path.basename(path).lower()).strip('-')[:30] or 'app'}-{hashlib.sha1(path.encode()).hexdigest()[:6]}"


def values(path, main, port):
    return {"CANOPY_PORT": str(port), "CANOPY_NAME": name_of(path), "CANOPY_MAIN": main}


def listening(url):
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


def started():
    """The worktrees whose `run` is at work right now, in whatever terminal."""
    lines = subprocess.run(["ps", "-axww", "-o", "command="], capture_output=True, text=True, errors="replace").stdout.split("\n")
    return {m[1] for m in (re.search(r"stack\.py run .*?\.json .*? (/.*)$", l.rstrip()) for l in lines) if m}


def state(cfg, state_dir):
    all_ = [(w, r["path"], commands(cfg, r["path"])) for r in local(cfg, count=False)["repos"] for w in r["worktrees"] if os.path.isdir(w["path"])]
    given = ports(state_dir, [w["path"] for w, _, spec in all_ if spec])
    ready, out, runs, answers = load(memory(state_dir), {}).get("ready", []), {}, started() if given else set(), {}
    for w, main, spec in all_:
        path = w["path"]
        if not spec:
            out[path] = {"main": w["main"], "set": False, "running": False, "taken": False, "alive": False, "url": "", "setup": False, "stop": False}
            continue
        at = spec.get("url") or URL
        url = Template(at).safe_substitute(values(path, main, given[path]))
        if url not in answers:
            answers[url] = listening(url)
        up = answers[url]
        mine = up
        if up and not re.search(r"\$\{?CANOPY_PORT\b", at):  # every worktree has this address: whose app is it?
            mine = path in runs
        out[path] = {"main": w["main"], "set": True, "running": mine, "taken": up and not mine, "alive": path in runs, "url": url, "setup": bool(spec.get("setup")) and path not in ready, "stop": bool(spec.get("stop"))}
    return {"stacks": out}


def repo_of(cfg, path):
    """The main checkout of a worktree. Only worktrees of configured repos count."""
    for r in local(cfg, count=False)["repos"]:
        if any(w["path"] == path for w in r["worktrees"]):
            return r
    raise SystemExit("This folder isn't a worktree of a repository in BranchCanopy")


def find(cfg, path):
    """(the repo's main checkout, its commands)."""
    main = repo_of(cfg, path)["path"]
    spec = commands(cfg, main)
    if not spec:
        raise SystemExit("This worktree has no dev stack in canopy.json")
    return main, spec


def suggest(cfg, path):
    from suggest import options
    return {"now": commands(cfg, repo_of(cfg, path)["path"]), "options": options(path)}


def change(file, state_dir, path, given):
    """Writes a repo's commands. Anything else in canopy.json stays as it is."""
    from setup import write
    cfg, spec = config(file), json.loads(given)
    repo = repo_of(cfg, path)
    spec = {k: str(spec.get(k) or "").strip() for k in PARTS}
    if not spec["start"]:
        raise SystemExit("Say how it starts")
    if spec["url"] and not re.match(r"https?://[^/\s]", spec["url"]):
        raise SystemExit("The address has to start with http:// or https://")
    before = commands(cfg, repo["path"]) or {}
    raw = load(file, {})
    raw["stacks"] = {**(raw.get("stacks") or {}), key_of(raw, repo["path"]) or repo["path"]: {k: v for k, v in spec.items() if v}}
    write(file, raw)
    known = load(memory(state_dir), {})
    if spec["setup"] != (before.get("setup") or "") and known.get("ready"):  # another setup: every worktree needs it once
        trees = {w["path"] for w in repo["worktrees"]}
        save(memory(state_dir), {**known, "ready": [p for p in known["ready"] if p not in trees]})
    return {"saved": True}


def shell(command):
    return [os.environ.get("SHELL") or "/bin/zsh", "-lc", command]


def halt(spec, path, env):
    """The stop command. In a session of its own, so that a closing terminal or a second Ctrl+C doesn't cut it short."""
    r = subprocess.run(shell(spec["stop"]), cwd=path, env=env, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL, start_new_session=True)
    if r.returncode:
        raise SystemExit((r.stderr or r.stdout).strip().split("\n")[-1] or "The stop command failed")


def stop(cfg, state_dir, path):
    main, spec = find(cfg, path)
    if spec.get("stop"):
        for _ in range(40):  # its terminal was just closed, and may be stopping it already
            if path not in started():
                break
            time.sleep(0.25)
        halt(spec, path, {**os.environ, **values(path, main, ports(state_dir, [path])[path])})
    return {"stopped": True}


def serve(spec, path, env, say):
    """The start command until it ends or is ended: by Ctrl+C, or by closing its terminal. Then the stop command."""
    ended = []
    def end(sig, _frame):
        ended.append(sig)
        if sig != signal.SIGINT and child.poll() is None:  # Ctrl+C reaches the command by itself
            child.send_signal(sig)
    before = {}
    child = subprocess.Popen(shell(spec["start"]), cwd=path, env=env)
    try:
        for sig in (signal.SIGINT, signal.SIGHUP, signal.SIGTERM):
            before[sig] = signal.signal(sig, end)
        code = child.wait()
        if code == 0 and not ended and spec.get("stop"):
            say("It runs in the background. Ctrl+C here stops it.")
            while not ended:
                time.sleep(0.2)
        if ended and spec.get("stop"):
            if signal.SIGHUP not in ended:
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
    env = {**os.environ, **values(path, main, ports(state_dir, [path])[path])}
    say = lambda text: print(f"\n\033[1;35m▸ {text}\033[0m", flush=True)
    known = load(memory(state_dir), {})
    if spec.get("setup") and path not in known.get("ready", []):
        say(f"Setting up: {spec['setup']}")
        if subprocess.call(shell(spec["setup"]), cwd=path, env=env):
            raise SystemExit("\nThat failed, see above. Start it again from the card once it's fixed.")
        known = load(memory(state_dir), {})
        save(memory(state_dir), {**known, "ready": known.get("ready", []) + [path]})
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
    print(json.dumps(state(cfg, state_dir) if mode == "state" else suggest(cfg, *rest) if mode == "suggest" else change(file, state_dir, *rest) if mode == "set" else stop(cfg, state_dir, *rest)))


if __name__ == "__main__":
    main()
