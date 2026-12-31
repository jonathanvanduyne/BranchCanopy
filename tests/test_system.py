"""Run: python3 tests/run.py. What differs between systems: each one's branch with stand-ins, and this system's own for real."""
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import uuid
from functools import partial
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import system

HOLD = "import sys,time; sys.path.insert(0, sys.argv[1]); import system; print(bool(system.hold(sys.argv[2], 0)), flush=True); time.sleep(60)"


def on(name):
    """As if this were another system."""
    return mock.patch.multiple(system, WINDOWS=name == "windows", MAC=name == "mac")


def said(out="", err="", code=0):
    return subprocess.CompletedProcess([], code, out, err)


class Folder(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)


class Real(Folder):
    """On this system, for real."""

    def test_a_mark_is_gone_with_its_program_however_that_ends(self):
        file = os.path.join(self.dir, "running", "x")
        self.assertFalse(system.held(file))
        p = subprocess.Popen([sys.executable, "-c", HOLD, str(Path(system.__file__).parent), file], stdout=subprocess.PIPE, text=True)
        self.addCleanup(lambda: (p.kill(), p.wait(), p.stdout.close()))
        self.assertEqual(p.stdout.readline().strip(), "True")
        self.assertTrue(system.held(file) and system.held(file))
        self.assertIsNone(system.hold(file, 0))
        p.kill(); p.wait()
        until = time.monotonic() + 10
        while system.held(file):
            self.assertLess(time.monotonic(), until, "the system never let go of it")
            time.sleep(0.02)
        mine = system.hold(file)
        self.assertIsNotNone(mine)
        os.close(mine)

    def test_a_command_line_runs_in_the_right_folder_with_its_variables(self):
        r = system.run(system.shell('echo "$CANOPY_PORT" > port && echo "a b"'), cwd=self.dir, env={**os.environ, "CANOPY_PORT": "4100"})
        self.assertEqual((r.returncode, r.stdout.strip().split("\n")[-1]), (0, "a b"), r.stderr)
        self.assertEqual(Path(self.dir, "port").read_text().strip(), "4100")

    def test_a_command_line_reaches_the_shell_as_it_was_typed(self):
        Path(self.dir, "a.md").touch()
        for typed in ("printf%s\\n'*.md'", "echo\t'{a,b}'", "echo\t'x\"y'"):
            r = system.run(system.shell(typed), cwd=self.dir)
            self.assertNotIn("a.md", r.stdout + r.stderr, typed)
        self.assertIn('x"y', r.stdout)

    def test_backslashes_reach_the_shell(self):
        for typed in ("a\\b", "a\\\\b", "a\\\\\\b", "C:\\x\\", 'say \\"x\\"', 'a\\\\"b', "\\\\d+\\.x"):
            self.assertEqual(system.run(system.shell(f"printf %s '{typed}'"), cwd=self.dir).stdout.split("\n")[-1], typed)

    def test_a_timeout_ends_what_the_program_started_too(self):
        nap = [sys.executable, "-c", "import time; time.sleep(20)"]
        args = nap if not system.WINDOWS else [os.path.join(self.dir, "tool.cmd")]
        Path(self.dir, "tool.cmd").write_text(f'@"{nap[0]}" -c "{nap[2]}"\n')
        began = time.monotonic()
        with self.assertRaises(subprocess.TimeoutExpired):
            system.run(args, timeout=1)
        self.assertLess(time.monotonic() - began, 10)

    def test_what_is_given_and_what_comes_back(self):
        for more in ({}, {"timeout": 30}):
            r = system.run([sys.executable, "-X", "utf8", "-c", "import sys; print(sys.stdin.read().upper()); print('w', file=sys.stderr); sys.exit(3)"], input="é", **more)
            self.assertEqual((r.returncode, r.stdout.strip(), r.stderr.strip()), (3, "É", "w"))

    def test_calls_side_by_side(self):
        stop = threading.Event()
        self.addCleanup(stop.set)
        began = time.monotonic()
        slow, bad, good = system.together([lambda: stop.wait(20), lambda: 1 / 0, lambda: 7], 0.3)
        self.assertLess(time.monotonic() - began, 5)
        self.assertEqual((type(slow), type(bad), good), (system.Late, ZeroDivisionError, 7))
        self.assertEqual(system.together([partial(str, n) for n in range(30)]), [str(n) for n in range(30)])

    def test_a_folder_goes_with_its_read_only_files_and_long_paths(self):
        deep = Path(self.dir, "w", *["x" * 60] * 5)
        os.makedirs("\\\\?\\" + str(deep) if system.WINDOWS else deep)
        file = ("\\\\?\\" if system.WINDOWS else "") + str(deep / "f")
        with open(file, "w"):
            pass
        os.chmod(file, 0o400)
        system.delete_rest(self.dir + "/w")
        self.assertFalse(os.path.lexists(self.dir + "/w"))
        system.delete_rest(self.dir + "/w")  # gone already


    def test_a_folder_a_program_still_writes_to_is_deleted_once_it_stops(self):
        done = threading.Event()
        def write():
            for n in range(400):
                try:
                    os.makedirs(self.dir + "/w/sub", exist_ok=True)
                    Path(self.dir, "w/sub", str(n)).write_text("x", encoding="utf-8")
                except OSError:
                    pass  # it is being deleted right now
            done.set()
        os.makedirs(self.dir + "/w/sub")
        writer = threading.Thread(target=write)
        writer.start()
        try:
            system.delete_rest(self.dir + "/w")
        except (OSError, RuntimeError):
            pass  # still being written to: said so, and nothing worse
        writer.join()
        system.delete_rest(self.dir + "/w")
        self.assertFalse(os.path.exists(self.dir + "/w"))

    @unittest.skipIf(os.name == "nt", "folders have no such permissions there")
    def test_a_folder_that_cannot_be_read_is_deleted_too(self):
        os.makedirs(self.dir + "/w/sub/deep")
        os.chmod(self.dir + "/w/sub", 0)
        system.delete_rest(self.dir + "/w")
        self.assertFalse(os.path.exists(self.dir + "/w"))

    def test_a_folder_that_only_went_half_is_no_success(self):
        os.makedirs(self.dir + "/w/a"); Path(self.dir, "w", "f").touch()
        with mock.patch("shutil.rmtree"), mock.patch.object(system.time, "sleep"), self.assertRaisesRegex(RuntimeError, "yourself"):
            system.delete_rest(self.dir + "/w")

    def test_a_folder_that_cannot_get_its_name_back_says_what_it_is_called(self):
        os.mkdir(self.dir + "/w")
        real, tries = os.rename, []
        def rename(a, b):
            tries.append(b)
            if len(tries) > 1:
                raise PermissionError("held")
            real(a, b)
        with on("windows"), mock.patch.object(system.os, "rename", rename), mock.patch.object(system.time, "sleep"), self.assertRaisesRegex(RuntimeError, r"w\.canopy-\d+ now"):
            system.check_free(self.dir + "/w")

    @unittest.skipIf(system.WINDOWS, "Windows doesn't tell")
    def test_what_still_works_in_a_folder(self):
        folder = Path(self.dir, "tree")
        (folder / "deep").mkdir(parents=True)
        with subprocess.Popen(["sleep", "30"], cwd=folder / "deep") as child:
            try:
                with mock.patch.object(system, "programs", return_value={child.pid: (5, "-zsh"), 5: (1, "/Applications/iTerm.app/Contents/MacOS/iTerm2")}):
                    self.assertEqual(system.using(str(folder)), ["iTerm (zsh)"])
                with mock.patch.object(system, "programs", return_value={child.pid: (5, "zsh"), 5: (1, "/x/herdr-core")}):
                    self.assertEqual(system.using(str(folder)), [], "Herdr closes its own")
                self.assertIn(child.pid, system.programs())
            finally:
                child.kill()
        self.assertEqual(system.using(str(folder)), [])

    def test_the_shell_of_the_js_files(self):
        r = system.run([system.script_shell(), "-c", 'printf "%s\\0" "$1" | head -c 5', "x", "ab"])
        self.assertEqual(r.stdout, "ab\0")

    def test_output_that_is_not_ascii(self):
        self.assertEqual(system.run([sys.executable, "-X", "utf8", "-c", "print('é→')"]).stdout.strip(), "é→")

    def test_a_file_that_is_being_read_is_replaced(self):
        old = Path(self.dir, "old")
        old.write_text("1")
        reader = subprocess.Popen([sys.executable, "-c", "import sys,time; f=open(sys.argv[1]); print(1,flush=True); time.sleep(0.25)", str(old)], stdout=subprocess.PIPE)
        self.addCleanup(lambda: (reader.wait(), reader.stdout.close()))
        reader.stdout.readline()
        system.write_whole(old, "2")
        self.assertEqual((old.read_text(), os.listdir(self.dir)), ("2", ["old"]))

    @unittest.skipUnless(os.environ.get("CANOPY_TEST_ALL") or system.WINDOWS, "needs your password store for a moment: set CANOPY_TEST_ALL=1")
    def test_a_secret_is_kept_found_and_forgotten(self):
        service = f"canopy-test-{uuid.uuid4().hex[:8]}"
        self.addCleanup(lambda: [system.forget_secret(service, a) for a in ("a@b.c", "other")])
        self.assertEqual(system.secret(service), None)
        self.assertTrue(system.keep_secret(service, "a@b.c", "s3cr:et=/+", "BranchCanopy's tests"))
        self.assertEqual((system.secret(service), system.secret(service, "other")), (("a@b.c", "s3cr:et=/+"), None))
        self.assertTrue(system.keep_secret(service, "a@b.c", "newer", "BranchCanopy's tests"))
        self.assertEqual(system.secret(service, "a@b.c"), ("a@b.c", "newer"))
        if system.WINDOWS:  # which takes both for the same name
            self.assertTrue(system.keep_secret(service, "A@b.c", "third", "BranchCanopy's tests"))
            self.assertEqual(system.secret(service, "a@b.c"), ("A@b.c", "third"))
        system.forget_secret(service, "a@b.c")
        self.assertIsNone(system.secret(service))


class Programs(Folder):
    def test_windows_finds_tools_from_npm_but_nothing_in_the_current_folder(self):
        here, tools = Path(self.dir, "here"), Path(self.dir, "tools")
        for f in (here / "git.exe", tools / "az.cmd"):
            f.parent.mkdir(); f.write_text("")
        before = os.getcwd()
        self.addCleanup(os.chdir, before)
        os.chdir(here)
        with on("windows"), mock.patch.dict(os.environ, {"PATH": os.pathsep.join([".", "", str(tools)])}):
            self.assertIsNone(system.find("git"))
            self.assertEqual(system.program(["az", "login"]), [str(tools / "az.cmd"), "login"])
            for bad in ("a&b", 'a"b', "%PATH%", "a\nb"):
                with self.assertRaisesRegex(RuntimeError, "npm"):
                    system.program(["az", bad])
            with self.assertRaises(FileNotFoundError):
                system.program(["gh"])
        os.chdir(before)

    def test_a_branch_that_brings_its_own_node_is_noticed(self):
        tools, tree = Path(self.dir, "tools"), Path(self.dir, "tree")
        tools.mkdir(); tree.mkdir()
        for f in ("gemini.cmd", "claude.exe"):
            (tools / f).touch()
        with on("windows"), mock.patch.dict(os.environ, {"PATH": str(tools), "PATHEXT": ".COM;.EXE;.BAT;.CMD;.JS"}):
            (tree / "node.md").touch()
            self.assertIsNone(system.impostor(tree, "gemini"))
            (tree / "Node.CMD").touch()
            self.assertEqual(system.impostor(tree, "gemini"), "Node.CMD")
            self.assertIsNone(system.impostor(tree, "claude"), "it needs no Node")
            self.assertIsNone(system.impostor(tree, "none"))
            self.assertIsNone(system.impostor(tree / "gone", "gemini"))
            (tools / "node.exe").touch()
            self.assertIsNone(system.impostor(tree, "gemini"), "the one beside the tool wins")
        with on("linux"):
            self.assertIsNone(system.impostor(tree, "gemini"))

    def test_a_typed_command(self):
        with on("windows"):
            self.assertEqual(system.words(r"""C:\Tools\claude.exe --x "a \d b" 'c#d'"""), [r"C:\Tools\claude.exe", "--x", r"a \d b", "c#d"])
        with on("linux"):
            self.assertEqual(system.words(r"""my\ tool "a\"b" #x"""), ["my tool", 'a"b', "#x"])
        self.assertEqual([system.program_name(p) for p in (r"C:\a b\Claude.CMD", "/usr/bin/codex", "x.py")], ["Claude", "codex", "x.py"])

    def test_git_bash_is_the_one_beside_git(self):
        for f in ("bin/bash.exe", "mingw64/bin/git.exe", "cmd/git.exe"):
            Path(self.dir, "Git", f).parent.mkdir(parents=True, exist_ok=True); Path(self.dir, "Git", f).touch()
        for git in ("mingw64/bin", "cmd"):
            with on("windows"), mock.patch.dict(os.environ, {"PATH": os.path.join(self.dir, "Git", *git.split("/"))}):
                self.assertEqual(system.shell("x"), [os.path.join(self.dir, "Git", "bin", "bash.exe"), "-lc", " x"])

    def test_your_own_shell_elsewhere(self):
        with mock.patch.dict(os.environ, {"SHELL": "/bin/fish"}), on("mac"):
            self.assertEqual(system.shell("x"), ["/bin/fish", "-lc", "x"])
        with mock.patch.dict(os.environ, clear=False):
            os.environ.pop("SHELL", None)
            for name, sh in (("mac", "/bin/zsh"), ("linux", "/bin/sh")):
                with on(name):
                    self.assertEqual(system.shell("x")[0], sh)

    def test_the_login_shells_path(self):
        with on("linux"), mock.patch.object(system, "run", return_value=said(f"hello\nPATH</a{os.pathsep}/b c>\n")):
            self.assertEqual(system.login_path(), ["/a", "/b c"])
        with on("linux"), mock.patch.object(system, "run", side_effect=OSError):
            self.assertEqual(system.login_path(), [])

    def test_paths_are_kept_as_git_prints_them(self):
        with on("windows"):
            self.assertEqual(system.tidy("C:\\a b\\c"), "C:/a b/c")
        with on("linux"):
            self.assertEqual(system.tidy("/a\\b"), "/a\\b")


class Secrets(unittest.TestCase):
    def test_mac_gets_a_secret_by_standard_input_only(self):
        with on("mac"), mock.patch.object(system, "secret", return_value=("a@b.c", "s3cret=")), mock.patch.object(system, "run", return_value=said()) as run:
            self.assertTrue(system.keep_secret("canopy-jira", "a@b.c", "s3cret=", "Label"))
            self.assertFalse(system.keep_secret("canopy-jira", "a@b.c", 'x" -w "y', "Label"))
        self.assertEqual(run.call_count, 1)
        self.assertNotIn("s3cret", str(run.call_args[0]))
        self.assertIn('-w "s3cret="', run.call_args[1]["input"])

    def test_mac_reads_the_account_and_the_secret(self):
        with on("mac"), mock.patch.object(system, "run", side_effect=[said('    "acct"<blob>="a@b.c"\n'), said("tok\n")]):
            self.assertEqual(system.secret("canopy-jira"), ("a@b.c", "tok"))
        with on("mac"), mock.patch.object(system, "run", return_value=said(code=44)):
            self.assertIsNone(system.secret("canopy-jira"))

    def test_linux(self):
        with on("linux"), mock.patch.object(system, "find", return_value="/usr/bin/secret-tool"), mock.patch.object(system, "secret", return_value=("a", "s3cret")), \
                mock.patch.object(system, "run", return_value=said()) as run:
            self.assertTrue(system.keep_secret("s", "a", "s3cret", "L"))
        self.assertNotIn("s3cret", str(run.call_args[0]))
        self.assertEqual(run.call_args[1]["input"], "s3cret")
        with on("linux"), mock.patch.object(system, "run", return_value=said("[/1]\nlabel = L\nsecret = tok\n", "attribute.account = a@b.c\nattribute.service = s\n")):
            self.assertEqual(system.secret("s"), ("a@b.c", "tok"))
        with on("linux"), mock.patch.object(system, "run", return_value=said("[/1]\nlabel = L\n", "attribute.account = a\n")), self.assertRaises(system.Locked):
            system.secret("s")
        with on("linux"), mock.patch.object(system, "run", return_value=said()):
            self.assertIsNone(system.secret("s"))

    def test_linux_without_a_keyring_says_what_to_install_and_writes_nothing(self):
        with on("linux"), mock.patch.object(system, "find", return_value=None), mock.patch.object(system, "run") as run, self.assertRaisesRegex(RuntimeError, "libsecret-tools"):
            system.keep_secret("s", "a", "x", "L")
        run.assert_not_called()


class Banner(unittest.TestCase):
    def test_what_others_wrote_is_only_text(self):
        with on("mac"), mock.patch.object(system, "run", return_value=said()) as run:
            self.assertTrue(system.banner('x" & quit', "a <b>"))
        self.assertEqual(run.call_args[0][0][-3:], ["--", 'x" & quit', "a <b>"])
        with on("linux"), mock.patch.object(system, "find", return_value="/x"), mock.patch.object(system, "run", return_value=said()) as run:
            self.assertTrue(system.banner("-t", "a <b>"))
        self.assertEqual(run.call_args[0][0][-3:], ["--", "-t", "a &lt;b&gt;"])

    def test_without_a_way_to_show_it_herdr_does(self):
        with on("windows"):
            self.assertFalse(system.banner("a", "b"))
        with on("linux"), mock.patch.object(system, "find", return_value=None):
            self.assertFalse(system.banner("a", "b"))


class Terminal(Folder):
    ARGS = ["/usr/bin/python3", "/x y/setup.py", "connect"]

    def test_mac(self):
        with on("mac"), mock.patch.object(system, "run", return_value=said()) as run:
            system.open_terminal(self.ARGS, Path(self.dir, "connect-gh"))
        file = Path(run.call_args[0][0][-1])
        self.assertIn("exec /usr/bin/python3 '/x y/setup.py' connect", file.read_text())
        if not system.WINDOWS:
            self.assertTrue(os.access(file, os.X_OK))

    def test_linux_takes_the_first_terminal_that_opens(self):
        tried = []

        class Started:
            def __init__(self, args, **_):
                tried.append(args)

            def wait(self, _):
                if tried[-1][0] == "konsole":
                    raise subprocess.TimeoutExpired("x", 1)  # it stays open
                return 1
        with on("linux"), mock.patch.dict(os.environ, {"TERMINAL": "mine", "SHELL": "/bin/sh"}), mock.patch.object(system, "find", lambda n: n in ("mine", "konsole", "xterm")), \
                mock.patch.object(system.subprocess, "Popen", Started):
            system.open_terminal(self.ARGS, None)
        self.assertEqual([t[0] for t in tried], ["mine", "konsole"])
        self.assertEqual(tried[1], ["konsole", "-e", "/bin/sh", "-lc", "/usr/bin/python3 '/x y/setup.py' connect"])

    def test_linux_without_a_terminal_says_what_to_run(self):
        with on("linux"), mock.patch.object(system, "find", return_value=None), self.assertRaisesRegex(RuntimeError, "Run this in one: /usr/bin/python3 '/x y/setup.py' connect"):
            system.open_terminal(self.ARGS, None)


if __name__ == "__main__":
    unittest.main()
