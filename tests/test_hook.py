"""Run: python3 -m unittest discover -s tests. The reminder that Claude Code gets in this repository, in a repository of its own."""
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


@unittest.skipIf(os.name == "nt", "Claude Code brings the shell for it there")
class Hook(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)
        self.git("init", "-q")
        self.commit()

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.com", *args], cwd=self.dir, check=True, capture_output=True, encoding="utf-8").stdout.strip()

    def commit(self):
        self.git("commit", "-q", "--allow-empty", "-m", "x")

    def stops(self, command, cwd=None):
        settings = json.loads((HERE / ".claude" / "settings.json").read_text(encoding="utf-8"))
        run = settings["hooks"]["PreToolUse"][0]["hooks"][0]["command"]
        r = subprocess.run(["sh", "-c", run], input=json.dumps({"tool_name": "Bash", "tool_input": {"command": command}}), cwd=cwd or self.dir, capture_output=True, encoding="utf-8", env={**os.environ, "CLAUDE_PROJECT_DIR": str(HERE)})
        self.assertIn(r.returncode, (0, 2), r.stderr)
        self.assertEqual("pr-ready" in r.stderr, r.returncode == 2)
        return r.returncode == 2

    def test_only_opening_a_pull_request_has_to_wait(self):
        for command in ("gh pr create", "gh pr create -t x", "git push && gh pr create", "cd a; gh  pr  create", "GH_TOKEN=x gh pr create", "git push\ngh pr create", "(gh pr create)"):
            self.assertTrue(self.stops(command), command)
        for command in ("ls", "gh pr view", "gh pr checks 1", "git commit -m 'About gh pr create'", ""):
            self.assertFalse(self.stops(command), command)

    def test_it_waits_for_exactly_the_newest_commit(self):
        mark = Path(self.git("rev-parse", "--absolute-git-dir"), "pr-ready")
        mark.write_text(self.git("rev-parse", "HEAD") + "\n")
        self.assertFalse(self.stops("gh pr create"))
        self.commit()
        self.assertTrue(self.stops("gh pr create"), "a commit after that wasn't looked at")

    def test_outside_a_repository_it_says_nothing(self):
        with tempfile.TemporaryDirectory() as empty:
            self.assertFalse(self.stops("gh pr create", empty))


if __name__ == "__main__":
    unittest.main()
