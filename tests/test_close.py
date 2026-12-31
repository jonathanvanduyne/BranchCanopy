"""Run: python3 -m unittest discover -s tests"""
import os
import signal
import sys
import tempfile
import time
import unittest
from pathlib import Path

try:
    import pty
except ImportError:
    pty = None

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import close


@unittest.skipUnless(pty, "Herdr ends what runs in a terminal itself on Windows: see test_terminal.py")
class Close(unittest.TestCase):
    def terminal(self, script):
        """A shell in a terminal of its own that runs a script and then stays. The script says when it is ready."""
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        pid, fd = pty.fork()
        if not pid:
            os.chdir(d.name)
            os.execv("/bin/sh", ["sh", "-c", script + "\nwhile :; do sleep 0.2; done"])
        def gone():
            close.send([p for p in close.inside([pid], close.processes())] + [pid], signal.SIGKILL)
            os.close(fd)
            os.waitpid(pid, 0)
        self.addCleanup(gone)
        until = time.time() + 15
        while not Path(d.name, "ready").exists():
            self.assertLess(time.time(), until, "it took too long")
            time.sleep(0.05)
        return pid, Path(d.name)

    def alive(self, folder, *names):
        return [n for n in names if int((folder / n).read_text()) in close.processes()]

    def test_programs_end_and_the_shell_stays(self):
        pid, at = self.terminal("sleep 61 & echo $! > a; (sleep 62 & echo $! > orphan); touch ready")
        self.assertEqual(self.alive(at, "a", "orphan"), ["a", "orphan"])
        self.assertEqual(close.end([pid])["killed"], 0)
        self.assertEqual(self.alive(at, "a", "orphan"), [])
        self.assertIn(pid, close.processes())

    def test_what_ignores_a_hangup_is_killed(self):
        pid, at = self.terminal("(trap '' HUP; exec sleep 63) & echo $! > deaf; sleep 0.3; touch ready")
        self.assertEqual(close.end([pid], grace=0.5)["killed"], 1)
        self.assertEqual(self.alive(at, "deaf"), [])

    def test_nothing_to_end(self):
        self.assertEqual(close.end([]), {"ended": 0, "killed": 0})
