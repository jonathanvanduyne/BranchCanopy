"""Run: python3 -m unittest discover -s tests"""
import errno
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import app
import skills


def known(**more):
    return {"main": False, "set": True, "running": False, "taken": False, "alive": False, "url": "http://localhost:4110", "setup": False, "stop": False, "env": {"CANOPY_PORT": "4110", "CANOPY_NAME": "w"}, **more}


class App(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = app.system.tidy(os.path.realpath(d.name))
        self.repo, self.tree, self.data = self.dir + "/r", self.dir + "/r/trees/w", self.dir + "/data"
        os.makedirs(self.tree + "/src")
        os.mkdir(self.data)
        self.stacks = {self.repo: known(main=True, url="http://localhost:4100"), self.tree: known()}
        self.asked, self.over = [], threading.Event()
        self.addCleanup(self.over.set)
        patch = mock.patch.object(app.stack, "state", lambda *_: {"stacks": self.stacks})
        patch.start()
        self.addCleanup(patch.stop)

    def window(self, react):
        """Answers as asks.js does: `react(question)` returns the answer."""
        def work():
            while not self.over.is_set():
                q = app.load(self.data + "/app-ask.json", None)
                if q and q["id"] not in [a["id"] for a in self.asked]:
                    self.asked.append(q)
                    app.save(self.data + "/app-answer.json", {"id": q["id"], "busy": True})
                    app.save(self.data + "/app-answer.json", {"id": q["id"], **react(q)})
                time.sleep(0.01)
        thread = threading.Thread(target=work)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.over.set)

    def now(self, **more):
        self.stacks = {**self.stacks, self.tree: known(**more)}

    def test_the_innermost_worktree_counts_from_any_folder_in_it(self):
        find = lambda folder: app.here({}, self.data, folder)[0]
        self.assertEqual([find(self.tree + "/src"), find(self.tree), find(self.repo), find(self.repo + "/trees")], [self.tree, self.tree, self.repo, self.repo])

    def test_state_says_what_its_commands_get(self):
        self.assertRegex(app.state({}, self.data, self.tree), r"doesn't run(.|\n)*CANOPY_PORT=4110 CANOPY_NAME=w$")

    def test_other_folders_and_projects_without_commands_are_told_so(self):
        with self.assertRaisesRegex(SystemExit, "the project's own way"):
            app.here({}, self.data, self.dir)
        self.now(set=False)
        with self.assertRaisesRegex(SystemExit, "Run the app here"):
            app.here({}, self.data, self.tree)

    def test_it_never_sends_you_to_another_worktrees_app(self):
        self.now(taken=True)
        self.assertIn("Don't use that one", app.about(self.stacks[self.tree]))
        with self.assertRaisesRegex(SystemExit, "Stop that one first"):
            app.start({}, self.data, self.tree)
        self.assertEqual(self.asked, [])

    def test_start_has_the_window_start_it_and_waits_until_it_answers(self):
        def react(q):
            self.now(alive=True)
            threading.Timer(0.3, lambda: self.now(alive=True, running=True)).start()
            return {}
        self.window(react)
        self.assertEqual(app.start({}, self.data, self.tree + "/src"), "This worktree's app runs at http://localhost:4110")
        self.assertEqual([(q["path"], q["what"]) for q in self.asked], [(self.tree, "start")])
        self.assertFalse(os.path.exists(self.data + "/app-ask.json"))
        app.start({}, self.data, self.tree)  # it runs: nothing to ask for
        self.assertEqual(len(self.asked), 1)

    def test_a_start_that_fails_says_what_the_app_said(self):
        def react(q):
            if q["what"] == "log":
                return {"text": "Error: no such module"}
            self.now(alive=True)
            threading.Timer(0.3, self.now).start()
            return {}
        self.window(react)
        with self.assertRaisesRegex(SystemExit, "start command is over(.|\n)*`state`(.|\n)*no such module"):
            app.start({}, self.data, self.tree)

    def test_a_sign_in_address_is_passed_on_and_not_kept(self):
        with self.assertRaisesRegex(SystemExit, "doesn't run"):
            app.login({}, self.data, self.tree, "admin")
        self.now(running=True, login=True, roles=["admin", "viewer"])
        self.assertIn("`login <role>` opens it signed in: admin, viewer", app.state({}, self.data, self.tree))
        self.window(lambda q: {"url": "http://localhost:4110/?token=" + q["role"]})
        self.assertEqual(app.login({}, self.data, self.tree, "admin"), "http://localhost:4110/?token=admin")
        self.assertNotIn("token", Path(self.data, "app-answer.json").read_text())

    def test_stop_asks_only_when_something_runs(self):
        self.window(lambda q: {})
        self.assertIn("doesn't run", app.stop({}, self.data, self.tree))
        self.now(running=True, alive=True)
        self.assertIn("is stopped", app.stop({}, self.data, self.tree))
        self.assertEqual([q["what"] for q in self.asked], ["stop"])

    def test_what_the_window_objects_to_is_passed_on(self):
        self.window(lambda q: {"error": "This is a teammate's branch."})
        with self.assertRaisesRegex(SystemExit, "teammate"):
            app.ask(self.data, self.tree, "start")

    def test_without_a_window_nothing_stays_behind_to_be_done_later(self):
        with mock.patch.object(app, "HEARD", 0.2), self.assertRaisesRegex(SystemExit, "Herdr has to be open"):
            app.ask(self.data, self.tree, "start")
        self.assertFalse(os.path.exists(self.data + "/app-ask.json"))

    def test_two_worktrees_at_once_wait_for_each_other(self):
        self.window(lambda q: {"text": q["path"]})
        got, paths = {}, [f"/w/{i}" for i in range(4)]
        threads = [threading.Thread(target=lambda p=p: got.update({p: app.ask(self.data, p, "log")["text"]})) for p in paths]
        [t.start() for t in threads], [t.join() for t in threads]
        self.assertEqual(got, {p: p for p in paths})

    def test_a_sandbox_without_a_network_is_not_a_stopped_app(self):
        with mock.patch.object(app.socket.socket, "connect", side_effect=PermissionError), self.assertRaisesRegex(SystemExit, "outside the sandbox"):
            app.check_reach()
        with mock.patch.object(app.socket, "if_nameindex", return_value=[(1, "lo")]), self.assertRaisesRegex(SystemExit, "outside the sandbox"):
            app.check_reach()  # its own network: nothing refuses, and nothing is there
        app.check_reach()

    def test_a_folder_that_it_may_not_write_in_is_said_and_other_failures_are_not_hidden(self):
        for code, raised, said in ((errno.EROFS, SystemExit, "run it outside"), (errno.EACCES, SystemExit, "run it outside"), (errno.ENOSPC, OSError, "full")):
            with self.subTest(code), mock.patch.object(app, "DATA", self.data), mock.patch.object(sys, "argv", ["app.py", "log"]), \
                    mock.patch.object(app, "config", return_value={}), mock.patch.object(app, "check_reach"), \
                    mock.patch.dict(app.DO, log=mock.Mock(side_effect=OSError(code, "full"))), self.assertRaisesRegex(raised, said):
                app.main()


class Teach(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.home = d.name
        env = {k: v for k, v in os.environ.items() if k not in ("CLAUDE_CONFIG_DIR", "CODEX_HOME", "GEMINI_CLI_HOME")}
        patch = mock.patch.dict(os.environ, {**env, "HOME": self.home, "USERPROFILE": self.home}, clear=True)
        patch.start()
        self.addCleanup(patch.stop)

    def file(self, folder):
        return Path(self.home, folder, "worktree-app", "SKILL.md")

    def test_every_tool_finds_it_where_it_looks(self):
        for tool, folder in (("claude", ".claude/skills"), ("codex", ".agents/skills"), ("gemini", ".agents/skills"), ("another", ".agents/skills")):
            app.teach({"agent": [tool]})
            self.assertTrue(self.file(folder).is_file(), tool)
        about = skills.read(str(self.file(".claude/skills")))
        self.assertEqual(about["name"], "worktree-app")
        self.assertIn("port of its own", about["about"])
        text = self.file(".claude/skills").read_text(encoding="utf-8")
        self.assertIn(app.command() + " state", text)
        self.assertNotRegex(text, r"[{}]")

    def test_it_is_written_once_and_never_over_yours(self):
        self.assertTrue(app.teach({})["wrote"])
        self.assertIsNone(app.teach({})["wrote"])
        file = self.file(".claude/skills")
        file.write_text(file.read_text(encoding="utf-8") + "from an older version", encoding="utf-8")
        self.assertTrue(app.teach({})["wrote"])
        file.write_text("mine", encoding="utf-8")
        self.assertIsNone(app.teach({})["wrote"])
        self.assertEqual(file.read_text(encoding="utf-8"), "mine")

    def test_the_command_runs_in_every_shell(self):
        with mock.patch.object(app.system, "python", return_value=os.sep.join(["", "My Programs", "python"])):
            self.assertTrue(app.command().startswith('"/My Programs/python" -X utf8 '))
            app.teach({})
            self.assertIn("In PowerShell", self.file(".claude/skills").read_text(encoding="utf-8"))
        with mock.patch.object(app.system, "python", return_value="python"), mock.patch.object(app, "__file__", "/canopy/app.py"):
            app.teach({})
            self.assertNotIn("PowerShell", self.file(".claude/skills").read_text(encoding="utf-8"))
        r = subprocess.run(app.system.shell(app.command() + " nonsense"), capture_output=True, text=True)
        self.assertIn("state | start | stop | log", r.stderr)


if __name__ == "__main__":
    unittest.main()
