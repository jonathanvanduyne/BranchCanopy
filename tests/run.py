"""Runs the Python tests side by side: `python3 tests/run.py [part of a test's name]...`. Most of them wait for git, and starting that is slow on Windows.

Some tests need Herdr: `python3 tests/get_herdr.py <folder>` downloads it, and prints the variables to set. With CANOPY_TEST_ALL=1 they fail without it.
`python3 -m unittest discover -s tests` runs the same tests one after another.
"""
import io
import multiprocessing
import os
import sys
import time
import unittest
from pathlib import Path

HERE = str(Path(__file__).resolve().parent)
PATIENCE = 180  # seconds without any test ending: then one hangs


def names(suite):
    for t in suite:
        if isinstance(t, unittest.TestSuite):
            yield from names(t)
        else:
            yield t.id()


def one(name):
    out, began = io.StringIO(), time.monotonic()
    result = unittest.TextTestRunner(stream=out, verbosity=0).run(unittest.defaultTestLoader.loadTestsFromName(name))
    return name, result.wasSuccessful(), [why for _, why in result.skipped], out.getvalue(), time.monotonic() - began


def main():
    if not sys.flags.utf8_mode:  # as BranchCanopy itself runs, see data.js
        import subprocess
        raise SystemExit(subprocess.call([sys.executable, "-X", "utf8", __file__, *sys.argv[1:]]))
    sys.path.insert(0, HERE)
    wanted = sorted({n for n in names(unittest.defaultTestLoader.discover(HERE)) if not sys.argv[1:] or any(part in n for part in sys.argv[1:])})
    if not wanted:
        raise SystemExit("There is no such test")
    began, waiting, failed, skipped, times = time.monotonic(), set(wanted), [], [], []
    with multiprocessing.get_context("spawn").Pool(min(8, os.cpu_count() or 2, len(wanted))) as pool:
        done = pool.imap_unordered(one, wanted)
        try:
            while waiting:
                name, good, why, said, took = done.next(PATIENCE)
                waiting.discard(name)
                times.append((took, name))
                skipped += [f"{name}: {w}" for w in why]
                if os.environ.get("CANOPY_TEST_ALL") and any(w.startswith("needs ") for w in why):
                    good, said = False, f"{name} was skipped: {why[0]}"
                if not good:
                    failed.append(name)
                    print(said, flush=True)
        except multiprocessing.TimeoutError:
            failed += sorted(waiting)
            print("These never ended:\n  " + "\n  ".join(sorted(waiting)))
    for line in skipped:
        print("skipped", line)
    print(f"{len(wanted)} tests in {time.monotonic() - began:.0f} s, {len(failed)} failed, {len(skipped)} skipped. Slowest: " + ", ".join(f"{n.split('.')[-1]} {t:.0f} s" for t, n in sorted(times, reverse=True)[:3]))
    for name in failed:
        print("FAILED", name)
    raise SystemExit(bool(failed))


if __name__ == "__main__":
    main()
