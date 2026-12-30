#!/usr/bin/env python3
"""Ends what runs in terminals, before their tab closes: `close.py <pid of its shell>...`. Python 3.9 stdlib only.

For macOS and Linux. On Windows a terminal takes everything with it that was started in it: Herdr sees to that.

Herdr hangs a terminal up when it closes, but a program that ignores that, or that its shell let go of, runs on and keeps its port. So everything in the
terminal is hung up here first, and killed if it doesn't end. A dev stack was ended before that (close.js). What made itself independent of the terminal,
like Docker's containers, isn't touched. Prints {ended, killed}, the numbers of programs.
"""
import json
import os
import signal
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import system

GRACE = 4  # seconds to end by itself


def processes():
    """{pid: (parent, tty, start time)}. The start time tells a process from a later one with the same number."""
    out = system.run(["ps", "-ax", "-o", "pid=,ppid=,tty=,lstart=,stat="], env={**os.environ, "LC_ALL": "C"}).stdout
    rows = (line.split() for line in out.splitlines())
    return {int(r[0]): (int(r[1]), r[2], " ".join(r[3:8])) for r in rows if len(r) == 9 and not r[8].startswith("Z")}


def inside(shells, all_):
    """What runs in these terminals, without the shells: their descendants, and what else is on their tty."""
    ttys = {all_[pid][1] for pid in shells if pid in all_} - {"??", "?", "-"}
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


def end(shells, grace=GRACE):
    programs = inside(shells, processes())
    send(programs, signal.SIGHUP, signal.SIGCONT)  # a stopped program has to go on to notice
    began, killed = time.monotonic(), set()
    while True:
        now = processes()
        left = {pid for pid, was in programs.items() if pid in now and now[pid][2] == was[2]}
        waited = time.monotonic() - began
        if not left or waited > grace + 3:  # after that not even killing helps
            return {"ended": len(programs) - len(left), "killed": len(killed)}
        if waited > grace:
            send(left, signal.SIGKILL)
            killed |= left
        time.sleep(0.1)


if __name__ == "__main__":
    print(json.dumps(end([int(pid) for pid in sys.argv[1:]])))
