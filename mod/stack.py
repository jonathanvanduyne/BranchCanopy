#!/usr/bin/env python3
"""The dev stack of a worktree: `stack.py <mode> <config.json> <state dir> [path]`. Python 3.9 stdlib only.

state  prints {stacks: {path: {main, running, url, setup, stop}}} for the worktrees of repos that have commands under "stacks" in canopy.json
stop   runs the repo's stop command in this worktree
run    for a terminal: the setup command if this worktree never had it, then the start command until Ctrl+C

The commands are yours. They get CANOPY_PORT (a port that is this worktree's alone, with the nine after it), CANOPY_NAME (a name for it, for
Docker Compose projects and databases) and CANOPY_MAIN (the main checkout's folder), so worktrees can run side by side.
"""
import hashlib
import json
import os
import re
import socket
import subprocess
import sys
from pathlib import Path
from string import Template
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parent))
from status import config, load, local, save

FIRST_PORT = 4100


def commands(cfg, repo):
    """What canopy.json says about a repo: {setup, start, stop, url}, or None without a start command."""
    for path, spec in (cfg.get("stacks") or {}).items():
        if os.path.realpath(os.path.expanduser(path)) == os.path.realpath(repo) and spec.get("start"):
            return spec
    return None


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


def state(cfg, state_dir):
    found = [(w, r["path"], spec) for r in local(cfg, count=False)["repos"] for spec in [commands(cfg, r["path"])] if spec for w in r["worktrees"] if os.path.isdir(w["path"])]
    if not found:
        return {"stacks": {}}
    given, ready, out = ports(state_dir, [w["path"] for w, _, _ in found]), load(memory(state_dir), {}).get("ready", []), {}
    for w, main, spec in found:
        path = w["path"]
        url = Template(spec.get("url") or "http://localhost:$CANOPY_PORT").safe_substitute(values(path, main, given[path]))
        out[path] = {"main": w["main"], "running": listening(url), "url": url, "setup": bool(spec.get("setup")) and path not in ready, "stop": bool(spec.get("stop"))}
    return {"stacks": out}


def find(cfg, path):
    """(the repo's main checkout, its commands). Only worktrees of configured repos count."""
    for r in local(cfg, count=False)["repos"]:
        if any(w["path"] == path for w in r["worktrees"]):
            spec = commands(cfg, r["path"])
            if spec:
                return r["path"], spec
    raise SystemExit("This worktree has no dev stack in canopy.json")


def shell(command):
    return [os.environ.get("SHELL") or "/bin/zsh", "-lc", command]


def stop(cfg, state_dir, path):
    main, spec = find(cfg, path)
    if spec.get("stop"):
        env = {**os.environ, **values(path, main, ports(state_dir, [path])[path])}
        r = subprocess.run(shell(spec["stop"]), cwd=path, env=env, capture_output=True, text=True, timeout=180, stdin=subprocess.DEVNULL)
        if r.returncode:
            raise SystemExit((r.stderr or r.stdout).strip().split("\n")[-1] or "The stop command failed")
    return {"stopped": True}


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
    os.chdir(path)
    args = shell(spec["start"])
    os.execvpe(args[0], args, env)


def main():
    mode, path, state_dir = sys.argv[1:4]
    cfg = config(path)
    if mode == "run":
        try:
            run(cfg, state_dir, sys.argv[4])
        except KeyboardInterrupt:
            raise SystemExit("\nStopped.")
    print(json.dumps(stop(cfg, state_dir, sys.argv[4]) if mode == "stop" else state(cfg, state_dir)))


if __name__ == "__main__":
    main()
