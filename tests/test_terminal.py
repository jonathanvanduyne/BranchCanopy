"""Run: python3 tests/run.py. A dev stack in a real terminal of Herdr's: the riskiest part, and different on every system. It needs Herdr's `hc` on the PATH, or
its path in CANOPY_HC. Everything happens in a session and folders of its own, away from your terminals."""
import json
import os
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import stack
import system

HC = os.environ.get("CANOPY_HC") or system.find("hc")
SERVER = """import http.server, os
http.server.HTTPServer(("127.0.0.1", int(os.environ["CANOPY_PORT"])), http.server.SimpleHTTPRequestHandler).serve_forever()
"""


@unittest.skipUnless(HC, "needs Herdr's hc: put it on the PATH, or its path in CANOPY_HC")
class Terminal(unittest.TestCase):
    def setUp(self):
        made = tempfile.mkdtemp(dir=None if system.WINDOWS else "/tmp")  # short: hc has a socket in there
        self.addCleanup(system.delete_rest, made)
        self.dir = system.tidy(os.path.realpath(made))
        self.env = {**os.environ, "HC_SESSION": f"canopy-{uuid.uuid4().hex[:6]}", **{f"XDG_{k}_HOME": f"{self.dir}/{k}" for k in ("CONFIG", "STATE", "DATA")}}
        self.addCleanup(lambda: self.hc("server", "stop", check=False))
        self.repo, self.cfg, self.state = f"{self.dir}/r", f"{self.dir}/canopy.json", f"{self.dir}/state"
        os.mkdir(self.repo)
        for args in (["init", "-q", "-b", "main"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "a"]):
            subprocess.run(["git", *args], cwd=self.repo, check=True, capture_output=True)
        with socket.socket() as s:  # a port that nothing uses, given to the worktree as if it had it before
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        stack.save(stack.memory(self.state), {"ports": {self.repo: self.port}})
        Path(self.repo, "serve.py").write_text(SERVER, encoding="utf-8")
        spec = {"start": f"'{system.tidy(sys.executable)}' serve.py", "stop": 'sleep 1; echo "$CANOPY_NAME" > stopped'}
        Path(self.cfg).write_text(json.dumps({"repos": [self.repo], "ticket": "x", "stacks": {self.repo: spec}}), encoding="utf-8")

    def hc(self, *args, check=True):
        r = system.run([HC, *args], env=self.env, cwd=self.dir, timeout=60)
        if check:
            self.assertEqual(r.returncode, 0, f"hc {args}: {r.stderr or r.stdout}")
        return r.stdout

    def until(self, what, true, seconds=60):
        end = time.monotonic() + seconds
        while not true():
            if time.monotonic() > end:
                self.fail(f"{what}. The terminal says:\n{self.hc('read', self.terminal, check=False)[-1500:]}")
            time.sleep(0.1)

    def answers(self):
        return stack.listening(f"http://127.0.0.1:{self.port}")

    def start(self):
        """As stack.js does it. Returns once the app answers."""
        said = self.hc("run", "--bg", "--json", "--cwd", self.repo, *system.PYTHON, str(Path(stack.__file__).resolve()), "run", self.cfg, self.state, self.repo)
        self.terminal = json.loads(said)["address"]
        self.until("The app didn't start", self.answers)
        self.assertEqual(stack.started(self.state, [self.repo]), {self.repo})

    def over(self):
        self.until("The app still runs", lambda: not self.answers())
        self.until("It still counts as running", lambda: not stack.started(self.state, [self.repo]))

    def stopped(self):
        return Path(self.repo, "stopped").is_file()

    def test_ctrl_c_ends_it_and_the_stop_command_runs_to_its_end(self):
        self.start()
        self.hc("keys", self.terminal, "ctrl+c")
        r = system.run([*system.PYTHON, stack.__file__, "ended", self.cfg, self.state, self.repo], timeout=200)  # as close.js asks
        self.assertEqual(r.stdout.strip(), '{"ended": true}', r.stderr)
        self.assertEqual(Path(self.repo, "stopped").read_text().strip(), stack.name_of(self.repo))
        self.over()

    @unittest.skipIf(system.WINDOWS, "there a closing terminal ends everything in it at once: BranchCanopy presses Ctrl+C before it closes one")
    def test_a_terminal_that_herdr_closes_by_itself_still_runs_the_stop_command(self):
        self.start()
        os.kill(json.loads(self.hc("get", self.terminal, "--json"))["pid"], signal.SIGHUP)
        self.over()
        self.assertTrue(self.stopped())

    def test_a_terminal_that_is_killed_leaves_nothing_running(self):
        self.start()
        self.hc("kill", self.terminal)
        self.over()


if __name__ == "__main__":
    unittest.main()
