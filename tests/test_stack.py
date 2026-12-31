"""Run: python3 -m unittest discover -s tests"""
import io
import os
import json
import signal
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import stack
import suggest


class Stack(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = stack.system.tidy(os.path.realpath(d.name))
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

    def test_repos_without_commands_can_be_given_some(self):
        got = stack.state({"repos": [self.repo], "ticket": "x"}, self.dir)["stacks"]
        self.assertEqual([(p, s["set"], s["running"]) for p, s in got.items()], [(self.repo, False, False), (self.tree, False, False)])

    def test_commands_are_saved_and_nothing_else_changes(self):
        file = self.dir + "/canopy.json"
        Path(file).write_text(json.dumps({"repos": [self.repo], "ticket": "x", "mine": 1, "stacks": {"/other": {"start": "o"}}}))
        put = lambda path, **spec: stack.change(file, self.dir, path, json.dumps(spec))
        put(self.tree, start=" npm start ", setup="a", stop="", url="")
        self.assertEqual(json.loads(Path(file).read_text()), {"repos": [self.repo], "ticket": "x", "mine": 1, "stacks": {"/other": {"start": "o"}, self.repo: {"setup": "a", "start": "npm start"}}})
        ready = lambda: stack.load(stack.memory(self.dir), {}).get("ready")
        stack.save(stack.memory(self.dir), {"ready": [self.tree, "/other"]})
        put(self.tree, start="x", setup="a")
        self.assertEqual(ready(), [self.tree, "/other"])
        put(self.tree, start="x", setup="b")
        self.assertEqual(ready(), ["/other"])
        for path, spec in ((self.tree, {"start": ""}), (self.tree, {"start": "x", "url": "javascript:1"}), (self.dir, {"start": "x"})):
            with self.assertRaises(SystemExit):
                put(path, **spec)

    def test_one_address_for_all_belongs_to_the_worktree_that_runs(self):
        with mock.patch.object(stack, "listening", return_value=True), mock.patch.object(stack, "started", return_value={self.tree}):
            got = stack.state(self.cfg(url="http://localhost:3000"), self.dir)["stacks"]
            self.assertEqual([(got[p]["running"], got[p]["taken"]) for p in (self.repo, self.tree)], [(False, True), (True, False)])

    def launch(self, **spec):
        """The real thing: `stack.py run` in a process of its own."""
        file = self.dir + "/canopy.json"
        Path(file).write_text(json.dumps(self.cfg(**spec)))
        self.addCleanup(signal.signal, signal.SIGINT, signal.signal(signal.SIGINT, signal.default_int_handler))  # tests run with & would pass on "ignore Ctrl+C"
        p = subprocess.Popen([sys.executable, stack.__file__, "run", file, self.dir, self.tree], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)
        self.addCleanup(lambda: (p.poll() is None and os.killpg(p.pid, signal.SIGKILL), p.stdout.close(), p.wait()))
        return p

    def until(self, ok):
        end = time.time() + 15
        while not ok():
            self.assertLess(time.time(), end, "it took too long")
            time.sleep(0.05)

    @unittest.skipIf(stack.system.WINDOWS, "Windows has no such signals: see test_terminal.py")
    def test_ctrl_c_and_a_closed_terminal_end_it_and_run_the_stop_command(self):
        for sig, everyone in ((signal.SIGINT, True), (signal.SIGHUP, False)):
            for f in ("up", "down"):
                Path(self.tree, f).unlink(missing_ok=True)
            p = self.launch(start="echo > up; exec sleep 60", stop="sleep 0.3; echo > down")
            self.until(Path(self.tree, "up").exists)
            self.assertEqual(stack.started(self.dir, [self.repo, self.tree]), {self.tree})
            self.assertFalse(stack.ended(self.dir, self.tree, 0))
            alive = lambda: stack.state(self.cfg(), self.dir)["stacks"][self.tree]["alive"]
            self.assertTrue(alive())
            (os.killpg if everyone else os.kill)(p.pid, sig)
            p.wait(15)
            self.assertTrue(Path(self.tree, "down").exists(), sig)
            self.assertTrue(stack.ended(self.dir, self.tree, 0))
            self.assertFalse(alive())

    @unittest.skipIf(stack.system.WINDOWS, "Windows has no such signals: see test_terminal.py")
    def test_what_goes_to_the_background_is_stopped_from_its_terminal(self):
        p = self.launch(start="echo > up", stop="echo > down")
        self.until(Path(self.tree, "up").exists)
        time.sleep(1)
        self.assertIsNone(p.poll())
        os.killpg(p.pid, signal.SIGINT)
        p.wait(15)
        self.assertTrue(Path(self.tree, "down").exists())

    def test_waiting_for_the_end_from_the_command_line(self):
        cfg = Path(self.dir, "canopy.json")
        cfg.write_text(json.dumps(self.cfg(start="x")), encoding="utf-8")
        r = subprocess.run([sys.executable, stack.__file__, "ended", str(cfg), self.dir, self.repo], capture_output=True, text=True)
        self.assertEqual(json.loads(r.stdout or "0"), {"ended": True}, r.stderr)
        with mock.patch.object(stack, "ended", side_effect=lambda _d, _p, seconds: seconds):
            self.assertEqual([stack.over(self.cfg(start="x", **more), self.dir, self.repo)["ended"] for more in ({}, {"stop": "y"})], [5, 190])

    def test_running_is_whether_its_address_answers(self):
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0)); s.listen()
            self.assertTrue(stack.listening(f"http://localhost:{s.getsockname()[1]}"))
        self.assertFalse(stack.listening("http://localhost:1"))

    def test_setup_runs_once_and_then_start_takes_over(self):
        cfg = self.cfg(setup='echo "$CANOPY_PORT" >> setup.txt')
        for _ in range(2):
            with mock.patch.object(stack, "serve") as serve, redirect_stdout(io.StringIO()):
                stack.run(cfg, self.dir, self.tree)
            self.assertEqual(serve.call_args[0][0]["start"], "true")
        self.assertEqual(Path(self.tree, "setup.txt").read_text(), serve.call_args[0][2]["CANOPY_PORT"] + "\n")
        self.assertFalse(stack.state(cfg, self.dir)["stacks"][self.tree]["setup"])

    def test_a_second_start_in_the_same_worktree_is_refused(self):
        holding = stack.system.hold(stack.mark(self.dir, self.tree))
        self.addCleanup(os.close, holding)
        with mock.patch.object(stack, "serve") as serve, self.assertRaisesRegex(SystemExit, "another terminal"):
            stack.run(self.cfg(), self.dir, self.tree)
        serve.assert_not_called()

    def test_a_failed_setup_is_tried_again(self):
        with redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
            stack.run(self.cfg(setup="exit 3"), self.dir, self.tree)
        self.assertTrue(stack.state(self.cfg(setup="exit 3"), self.dir)["stacks"][self.tree]["setup"])

    def test_cleanup_runs_only_where_the_app_was_and_never_in_the_main_checkout(self):
        cfg = self.cfg(setup="echo x >> data", cleanup='rm data; echo "$CANOPY_NAME" > "$CANOPY_MAIN/cleaned"')
        of = lambda path: stack.state(cfg, self.dir)["stacks"][path]
        self.assertIsNone(of(self.tree)["cleanup"], "its app never ran, so there is nothing to clean up")
        for path in (self.tree, self.repo):
            with redirect_stdout(io.StringIO()):
                stack.run(cfg, self.dir, path)
        self.assertIn("rm data", of(self.tree)["cleanup"])
        self.assertIsNone(of(self.repo)["cleanup"])
        with self.assertRaisesRegex(SystemExit, "main checkout"):
            stack.cleanup(cfg, self.dir, self.repo)
        self.assertEqual(stack.cleanup(cfg, self.dir, self.tree), {"cleaned": True})
        self.assertFalse(os.path.exists(self.tree + "/data"))
        self.assertEqual(Path(self.repo, "cleaned").read_text().strip(), stack.name_of(self.tree))
        self.assertTrue(of(self.tree)["setup"], "the next start sets it up again")
        self.assertIsNone(of(self.tree)["cleanup"])

    def test_a_cleanup_that_fails_is_told_and_tried_again(self):
        cfg = self.cfg(cleanup="echo no such database >&2; false")
        with redirect_stdout(io.StringIO()):
            stack.run(cfg, self.dir, self.tree)
        with self.assertRaisesRegex(SystemExit, "no such database"):
            stack.cleanup(cfg, self.dir, self.tree)
        self.assertTrue(stack.state(cfg, self.dir)["stacks"][self.tree]["cleanup"])
        with mock.patch.object(stack, "ended", return_value=False), self.assertRaisesRegex(SystemExit, "still runs"):
            stack.cleanup(cfg, self.dir, self.tree)

    def test_sign_in_as_a_role_and_only_on_this_computer(self):
        cfg = self.cfg(login='echo Done; echo "http://localhost:$CANOPY_PORT/in?as=$CANOPY_ROLE"', roles="admin, viewer")
        self.assertEqual(stack.state(cfg, self.dir)["stacks"][self.tree]["roles"], ["admin", "viewer"])
        port = stack.ports(self.dir, [self.tree])[self.tree]
        for role in ("admin", "viewer"):
            self.assertEqual(stack.login(cfg, self.dir, self.tree, role), {"url": f"http://localhost:{port}/in?as={role}"})
        for role in ("", "root"):
            with self.assertRaisesRegex(SystemExit, "one of: admin, viewer"):
                stack.login(cfg, self.dir, self.tree, role)
        for said, words in (("https://shop.example.com/?t=1", "isn't on this computer"), ("http://localhost.example.com/", "isn't on this computer"), ("http://localhost@example.com/", "isn't on this computer"), ("nothing", "has to print")):
            with self.assertRaisesRegex(SystemExit, words):
                stack.login(self.cfg(login=f"echo '{said}'"), self.dir, self.tree)
        with self.assertRaises(SystemExit) as failed:
            stack.login(self.cfg(login="echo 'no http://localhost/?token=s3cret' >&2; false"), self.dir, self.tree)
        self.assertNotIn("s3cret", str(failed.exception))
        with self.assertRaises(SystemExit) as failed:  # not only an address may be a secret
            stack.login(self.cfg(login="echo 'refused: password hunter2' >&2; exit 3"), self.dir, self.tree)
        self.assertRegex(str(failed.exception), "ended with code 3")
        self.assertNotIn("hunter2", str(failed.exception))
        with self.assertRaisesRegex(SystemExit, "no login command"):
            stack.login(self.cfg(), self.dir, self.tree)

    def test_apps_that_start_together_are_all_remembered(self):
        code = f"import sys; sys.path.insert(0, {str(Path(stack.__file__).parent)!r}); import stack; stack.note(sys.argv[1], 'used', sys.argv[2])"
        paths = [f"/w/{n}" for n in range(8)]
        for p in [subprocess.Popen([sys.executable, "-c", code, str(self.dir), path]) for path in paths]:
            self.assertEqual(p.wait(60), 0)
        self.assertEqual(sorted(stack.load(stack.memory(self.dir), {})["used"]), paths)

    def test_stop_only_works_in_a_worktree_of_yours(self):
        stack.stop(self.cfg(stop="echo > stopped"), self.dir, self.tree)
        self.assertTrue(os.path.exists(self.tree + "/stopped"))
        with self.assertRaises(SystemExit):
            stack.stop(self.cfg(stop="true"), self.dir, self.dir)


class Suggest(unittest.TestCase):
    def options(self, **files):
        with tempfile.TemporaryDirectory() as d:
            for name, text in files.items():
                p = Path(d, name)
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_text(json.dumps(text) if isinstance(text, dict) else text)
            return [(o["start"], o["setup"], o["stop"], o["url"]) for o in suggest.options(d)]

    def script(self, line, **files):
        return self.options(**{"package.json": {"scripts": {"dev": line}}, **files})[0]

    def test_package_scripts(self):
        own = "http://localhost:$CANOPY_PORT"
        self.assertEqual(self.script("vite"), ("npm run dev -- --port $CANOPY_PORT", "npm install", "", own))
        self.assertEqual(self.script("next dev", **{"pnpm-lock.yaml": ""}), ("pnpm run dev --port $CANOPY_PORT", "pnpm install", "", own))
        self.assertEqual(self.script("node server.js", **{"yarn.lock": ""}), ("PORT=$CANOPY_PORT yarn run dev", "yarn install", "", own))
        self.assertEqual(self.script("vite & node api.js")[0], "PORT=$CANOPY_PORT npm run dev")
        self.assertEqual(self.script("vite --port 5174")[0::3], ("npm run dev", "http://localhost:5174"))
        self.assertEqual(self.script("mkdir -p 2024 && node x")[0::3], ("PORT=$CANOPY_PORT npm run dev", own))
        self.assertEqual(self.options(**{"package.json": {"scripts": {"build": "x"}}}), [])
        self.assertEqual(self.options(**{"package.json": "{"}), [])

    def test_an_app_in_a_folder(self):
        got = self.options(**{"my app/package.json": {"scripts": {"start": "vite"}}, "node_modules/package.json": {"scripts": {"dev": "x"}}})
        self.assertEqual([o[:2] for o in got], [("cd 'my app' && npm run start -- --port $CANOPY_PORT", "cd 'my app' && npm install")])
        got = self.options(**{"web/package.json": {"scripts": {"dev": "vite"}}, "pnpm-lock.yaml": ""})
        self.assertEqual(got[0][:2], ("cd web && pnpm run dev --port $CANOPY_PORT", "pnpm install"))

    def test_other_ways_to_start(self):
        for files, start in (
            ({"Makefile": "dev := 1\nbuild:\n\tx\nrun: build\n\ty\n"}, "PORT=$CANOPY_PORT make run"),
            ({"Taskfile.yml": "version: 3\ntasks:\n  build:\n    x\n  dev:\n    cmd: y\n"}, "PORT=$CANOPY_PORT task dev"),
            ({"justfile": "dev port='1':\n  x\n"}, "PORT=$CANOPY_PORT just dev"),
            ({"manage.py": "", "uv.lock": ""}, "uv run python manage.py runserver $CANOPY_PORT"),
            ({"go.mod": "", "main.go": ""}, "PORT=$CANOPY_PORT go run ."),
        ):
            self.assertEqual([o[0] for o in self.options(**files)], [start])

    def test_containers(self):
        file = lambda *ports: {"compose.yml": "services:\n  a:\n    ports:\n" + "".join(f'      - "{p}"\n' for p in ports)}
        down = "docker compose -p $CANOPY_NAME down"
        self.assertEqual(self.options(**file("5432:5432", "${WEB_PORT:-8080}:80")), [("WEB_PORT=$CANOPY_PORT docker compose -p $CANOPY_NAME up", "", down, "http://localhost:$CANOPY_PORT")])
        self.assertEqual(self.options(**file("127.0.0.1:8080:80")), [("docker compose -p $CANOPY_NAME up", "", down, "http://localhost:8080")])


if __name__ == "__main__":
    unittest.main()
