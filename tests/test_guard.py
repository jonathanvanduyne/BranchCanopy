"""Run: python3 tests/run.py. Keeps BranchCanopy the same program everywhere, and quick: by what the code does, not by a clock, which would fail at random."""
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

MOD = Path(__file__).resolve().parent.parent / "mods" / "canopy"
sys.path.insert(0, str(MOD))
sys.dont_write_bytecode = True
import status
import system

ONE_SYSTEM = re.compile(r"""/usr/bin/(?!env )|/bin/(?:z|ba)?sh\b|osascript|\bsecurity\b.*password|secret-tool|xdg-open|powershell|winreg|ctypes|msvcrt|fcntl|homebrew|sys\.platform|os\.name|os\.uname|startfile|creationflags|system\.(?:WINDOWS|MAC)\b|getattr\(signal|\.(?:exe|cmd|bat)\b""", re.I)
JS_ASKS = {"bell.js", "data.js", "close.js", "explorer.js", "strip.js", "viewer.js"}  # these may ask onWindows() or onMac(), for what Herdr does or draws differently


class Guard(unittest.TestCase):
    def test_only_system_py_knows_which_system_this_is(self):
        found = [f"{f.name}:{i}: {line.strip()[:90]}" for f in sorted([*MOD.glob("*.py"), *MOD.glob("*.js")]) if f.name not in ("system.py", "pulls.js")
                 for i, line in enumerate(f.read_text(encoding="utf-8").split("\n"), 1) if ONE_SYSTEM.search(line) and not line.lstrip().startswith(("#", "//"))]
        self.assertEqual(found, [], "put it in system.py")
        self.assertEqual({f.name for f in MOD.glob("*.js") if re.search(r"\bon(?:Windows|Mac)\b", f.read_text(encoding="utf-8"))} - JS_ASKS, set(), "can system.py, or a value it returns, decide that?")

    def test_programs_are_started_through_system_py(self):
        found = [f"{f.name}:{i}: {line.strip()[:90]}" for f in sorted(MOD.glob("*.py")) if f.name != "system.py"
                 for i, line in enumerate(f.read_text(encoding="utf-8").split("\n"), 1) if re.search(r"subprocess\.(?:run|call|Popen|check_\w+)\((?!system\.shell\()", line)]
        self.assertEqual(found, [], "Windows can't start a tool from npm by its name alone: use system.run or system.call")

    def test_text_files_are_read_and_written_as_utf8(self):
        found = [f"{f.name}:{i}" for f in MOD.glob("*.py") for i, line in enumerate(f.read_text(encoding="utf-8").split("\n"), 1) if re.search(r"\.(?:read|write)_text\((?!.*encoding=)", line)]
        self.assertEqual(found, [], "Windows would use a code page of its own")

    def test_looking_at_worktrees_loads_nothing_for_the_web(self):
        slow = "{'urllib.request', 'http.client', 'ssl', 'email.parser', 'tempfile', 'html', 'ctypes', 'logging'}"
        for name in ("status", "stack"):
            out = subprocess.run([sys.executable, "-B", "-c", f"import sys; sys.path.insert(0, sys.argv[1]); import {name}; print(sorted({slow} & set(sys.modules)))", str(MOD)], capture_output=True, text=True)
            self.assertEqual(out.stdout.strip(), "[]", f"{name}: {out.stderr}")

    def test_looking_at_worktrees_asks_git_no_more_than_it_has_to(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=d + "/r", check=True, capture_output=True)
            os.mkdir(d + "/r")
            git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "b", "../w")
            real, calls = system.run, []
            with mock.patch.object(system, "run", lambda args, **more: calls.append(args) or real(args, **more)):
                got = status.local({"repos": [d + "/r"], "ticket": "x"})
        self.assertEqual(len(got["repos"][0]["worktrees"]), 2, json.dumps(got))
        self.assertLessEqual(len(calls), 3 + 2, "three for a repository, and one for each of its worktrees")

    def test_the_dev_stacks_ask_git_only_which_worktrees_there_are(self):
        calls = []
        with mock.patch.object(system, "run", side_effect=lambda args, **_: calls.append(args) or subprocess.CompletedProcess(args, 0, "worktree /r\nbranch refs/heads/main\n", "")):
            status.local({"repos": ["/r"], "ticket": "x"}, count=False, about=False)
        self.assertEqual(calls, [["git", "worktree", "list", "--porcelain"]])


if __name__ == "__main__":
    unittest.main()
