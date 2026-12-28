#!/usr/bin/env python3
"""Ends what runs in terminals, before their tab closes: `close.py <terminal>...`. Python 3.9 stdlib only.

Herdr hangs a terminal up when it closes, but a program that ignores that, or that its shell let go of, runs on and keeps its port. So everything in the
terminal is hung up here first, and killed if it doesn't end. A dev stack gets the time its stop command needs. What made itself independent of the
terminal, like Docker's containers, isn't touched. Prints {ended, killed}, the numbers of programs.
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time

GRACE = 4      # seconds to end by itself
STACK = 190    # the same for a dev stack: its stop command may take 180
RUNNER = "stack.py run "


def shell_of(terminal):
    """The process a terminal was started with, or None when it is gone."""
    hc = shutil.which("hc") or os.path.expanduser("~/.local/bin/hc")
    r = subprocess.run([hc, "get", terminal, "--json"], capture_output=True, text=True, timeout=10)
    at = json.loads(r.stdout) if r.returncode == 0 else {}
    return at.get("pid") if at.get("state") == "live" else None


def processes():
    """{pid: (parent, tty, start time, command)}. The start time tells a process from a later one with the same number."""
    out = subprocess.run(["ps", "-axww", "-o", "pid=,ppid=,tty=,lstart=,stat=,command="], capture_output=True, text=True, errors="replace", env={**os.environ, "LC_ALL": "C"}).stdout
    rows = (line.split(None, 9) for line in out.splitlines())
    return {int(r[0]): (int(r[1]), r[2], " ".join(r[3:8]), r[9]) for r in rows if len(r) == 10 and not r[8].startswith("Z")}


def inside(shells, all_):
    """What runs in these terminals, without the shells: their descendants, and what else is on their tty."""
    ttys = {all_[pid][1] for pid in shells if pid in all_} - {"??", "-"}
    found = set(shells)
    while True:
        more = {pid for pid, (parent, tty, *_) in all_.items() if pid not in found and (parent in found or tty in ttys)}
        if not more:
            return {pid: all_[pid] for pid in found - set(shells) - {os.getpid()}}
        found |= more


def send(pids, *signals):
    for pid in pids:
        for sig in signals:
            try:
                os.kill(pid, sig)
            except (ProcessLookupError, PermissionError):
                pass


def end(shells, grace=GRACE, stack=STACK):
    programs = inside(shells, processes())
    send(programs, signal.SIGHUP, signal.SIGCONT)  # a stopped program has to go on to notice
    began, killed = time.monotonic(), set()
    while True:
        now = processes()
        left = {pid for pid, was in programs.items() if pid in now and now[pid][2] == was[2]}
        waited = time.monotonic() - began
        late = {pid for pid in left if waited > (stack if RUNNER in programs[pid][3] else grace)}
        if not left or waited > stack + 5:
            return {"ended": len(programs) - len(left), "killed": len(killed)}
        send(late, signal.SIGKILL)
        killed |= late
        if killed >= left and waited > grace + 3:  # not even that: nothing more can be done
            return {"ended": len(programs) - len(left), "killed": len(killed)}
        time.sleep(0.1)


if __name__ == "__main__":
    print(json.dumps(end([pid for pid in map(shell_of, sys.argv[1:]) if pid])))
