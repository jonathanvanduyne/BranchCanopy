"""Run: python3 -m unittest discover -s tests"""
import io
import os
import socket
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import stack


class Stack(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)
        self.repo, self.tree = self.dir + "/r", self.dir + "/w"
        os.mkdir(self.repo)
        git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=self.repo, check=True, capture_output=True)
        git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "b", "../w")

    def cfg(self, **spec):
        return {"repos": [self.repo], "ticket": "x", "stacks": {self.repo: {"start": "true", **spec}}}

    def test_every_worktree_keeps_a_port_of_its_own(self):
        first = stack.state(self.cfg(), self.dir)["stacks"]
        self.assertEqual({s["url"] for s in first.values()}, {"http://localhost:4100", "http://localhost:4110"})
        self.assertEqual(stack.state(self.cfg(), self.dir)["stacks"], first)

    def test_a_worktree_made_again_starts_over(self):
        git = lambda *a: subprocess.run(["git", *a], cwd=self.repo, check=True, capture_output=True)
        ready = lambda: stack.save(stack.memory(self.dir), {**stack.load(stack.memory(self.dir), {}), "ready": [self.tree]})
        cfg, port = self.cfg(setup="true"), lambda p: stack.state(cfg, self.dir)["stacks"][p]["url"][-4:]
        self.assertEqual(port(self.tree), "4110")
        ready()
        self.assertFalse(stack.state(cfg, self.dir)["stacks"][self.tree]["setup"])
        # made again between two looks
        git("worktree", "remove", "--force", self.tree); os.mkdir(self.dir + "/filler"); git("worktree", "add", self.tree, "b")
        self.assertTrue(stack.state(cfg, self.dir)["stacks"][self.tree]["setup"])
        # another one took its port while it was gone
        ready()
        git("worktree", "remove", "--force", self.tree); git("worktree", "add", "-b", "c", self.dir + "/c")
        self.assertEqual(port(self.dir + "/c"), "4110")
        git("worktree", "add", self.tree, "b")
        self.assertEqual(port(self.tree), "4120")
        self.assertTrue(stack.state(cfg, self.dir)["stacks"][self.tree]["setup"])

    def test_repos_without_commands_have_none(self):
        self.assertEqual(stack.state({"repos": [self.repo], "ticket": "x"}, self.dir), {"stacks": {}})

    def test_running_is_whether_its_address_answers(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0)); s.listen()
            self.assertTrue(stack.listening(f"http://localhost:{s.getsockname()[1]}"))
        self.assertFalse(stack.listening("http://localhost:1"))

    def test_setup_runs_once_and_then_start_takes_over(self):
        cfg = self.cfg(setup='echo "$CANOPY_PORT" >> setup.txt')
        for _ in range(2):
            with mock.patch.object(stack.os, "execvpe") as start, mock.patch.object(stack.os, "chdir"), redirect_stdout(io.StringIO()):
                stack.run(cfg, self.dir, self.tree)
            self.assertEqual(start.call_args[0][1][-1], "true")
        self.assertEqual(Path(self.tree, "setup.txt").read_text(), start.call_args[0][2]["CANOPY_PORT"] + "\n")
        self.assertFalse(stack.state(cfg, self.dir)["stacks"][self.tree]["setup"])

    def test_a_failed_setup_is_tried_again(self):
        with redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
            stack.run(self.cfg(setup="exit 3"), self.dir, self.tree)
        self.assertTrue(stack.state(self.cfg(setup="exit 3"), self.dir)["stacks"][self.tree]["setup"])

    def test_stop_only_works_in_a_worktree_of_yours(self):
        stack.stop(self.cfg(stop="echo > stopped"), self.dir, self.tree)
        self.assertTrue(os.path.exists(self.tree + "/stopped"))
        with self.assertRaises(SystemExit):
            stack.stop(self.cfg(stop="true"), self.dir, self.dir)


if __name__ == "__main__":
    unittest.main()
