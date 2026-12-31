"""Run: python3 -m unittest discover -s tests"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import checklog

AT = "2026-01-02T03:04:05.1234567Z "
LOG = "\n".join(AT + line for line in ["##[group]Run npm ci", "npm ci", "##[endgroup]", "added 12 packages", "##[group]Run npm test", "npm test", "##[endgroup]", "\x1b[31m✗ adds\x1b[0m", "##[error]src/a.js: expected 3", "expected 3, got 4",
                                       "##[error]Process completed with exit code 1.", "##[group]Post", "cleaning up"])
JOB = "https://github.com/Me/App/actions/runs/1/job/22"


class CheckLog(unittest.TestCase):
    def test_only_the_step_that_failed(self):
        self.assertEqual(checklog.tail(LOG), "✗ adds\nsrc/a.js: expected 3\nexpected 3, got 4\nProcess completed with exit code 1.")

    def test_a_long_or_unmarked_log(self):
        text = checklog.tail("\n".join(f"line {i}" for i in range(500)))
        self.assertEqual((text.split("\n")[-1], len(text.split("\n"))), ("line 499", checklog.LINES))

    def test_github_in_the_worktrees_own_repository(self):
        with mock.patch.object(checklog, "place_of", return_value={"host": "github", "slug": "me/app"}), mock.patch.object(checklog, "sh", return_value=LOG) as sh:
            self.assertIn("got 4", checklog.show("/x", JOB)["text"])
            self.assertEqual(sh.call_args[0][0], ["gh", "api", "repos/me/app/actions/jobs/22/logs"])

    def test_nothing_is_asked_for_elsewhere(self):
        with mock.patch.object(checklog, "place_of", return_value={"host": "github", "slug": "other/app"}), mock.patch.object(checklog, "sh") as sh:
            for url in (JOB, "https://ci.example.com/1", "https://github.com.example.com/other/app/actions/runs/1/job/2"):
                self.assertIsNone(checklog.show("/x", url)["text"])
            sh.assert_not_called()

    def test_azure_reads_the_failed_steps(self):
        import web
        steps = {"records": [{"type": "Job", "result": "failed", "log": {"id": 9}}, {"type": "Task", "name": "Build", "result": "succeeded", "log": {"id": 1}}, {"type": "Task", "name": "Test", "result": "failed", "log": {"id": 2}}]}
        with mock.patch.object(checklog, "place_of", return_value={"host": "azure", "slug": "org/My Project/app"}), mock.patch.object(checklog.azure, "token", return_value="t"), \
                mock.patch.object(checklog.azure, "call", return_value=steps), mock.patch.object(web, "ask", return_value=LOG) as ask:
            self.assertTrue(checklog.show("/x", "https://dev.azure.com/org/My%20Project/_build/results?buildId=5")["text"].startswith("Test\n✗ adds"))
            self.assertEqual(ask.call_args[0][0], "https://dev.azure.com/org/My%20Project/_apis/build/builds/5/logs/2?api-version=7.1")


if __name__ == "__main__":
    unittest.main()
