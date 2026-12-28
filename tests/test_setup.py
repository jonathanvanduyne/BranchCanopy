"""Run: python3 -m unittest discover -s tests. Nothing here signs in, opens a window or touches the keychain."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import setup


class Setup(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)

    def test_a_folder_inside_a_worktree_adds_the_main_checkout_once(self):
        git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=self.dir + "/r", check=True, capture_output=True)
        os.mkdir(self.dir + "/r")
        git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "b", "../w")
        self.assertEqual(setup.add({"repos": []}, [self.dir + "/w/", self.dir + "/r"])["repos"], [self.dir + "/r"])
        os.mkdir(self.dir + "/plain")
        with self.assertRaisesRegex(SystemExit, "plain isn't a git repository"):
            setup.add({}, [self.dir + "/plain"])

    def test_changes(self):
        self.assertEqual(setup.change({}, "agent", "aider --yes")["agent"], ["aider", "--yes"])
        for typed in ("acme.atlassian.net", " https://Acme.atlassian.net/ ", "https://acme.atlassian.net/browse/AB-1?x=1"):
            self.assertEqual(setup.change({"jira": {"x": 1}}, "jira.site", typed)["jira"], {"x": 1, "site": "https://acme.atlassian.net"})
        for key, value in (("jira.site", "not a site"), ("tickets", "linear"), ("repos", "x"), ("agent", " ")):
            with self.assertRaises(SystemExit):
                setup.change({}, key, value)

    def test_writing_keeps_what_canopy_does_not_know(self):
        path = self.dir + "/canopy.json"
        Path(path).write_text('{"repos": ["é"], "mine": 1}')
        setup.write(path, setup.change(setup.status.load(path, {}), "tickets", "none"))
        self.assertEqual(json.loads(Path(path).read_text()), {"repos": ["é"], "mine": 1, "tickets": "none"})

    def test_a_secret_reaches_the_keychain_by_standard_input_only(self):
        with mock.patch.object(setup.subprocess, "run", return_value=mock.Mock(returncode=0)) as run:
            setup.keep("canopy-jira", "a@b.c", "s3cret=", "Label")
        self.assertNotIn("s3cret", str(run.call_args_list[0][0]))
        self.assertIn('-w "s3cret="', run.call_args_list[0][1]["input"])
        for bad in ('a"b', "a\nb", "a b", "a\\b"):
            with self.assertRaises(SystemExit):
                setup.keep("canopy-jira", "a@b.c", bad, "Label")

    def test_the_sign_in_opens_in_a_terminal(self):
        with mock.patch.object(setup.status, "sh") as sh:
            setup.open_terminal("/x y/canopy.json", self.dir, "github")
            with self.assertRaises(SystemExit):
                setup.open_terminal("/c", self.dir, "github; rm -rf /")
        file = Path(sh.call_args[0][0][-1])
        self.assertTrue(os.access(file, os.X_OK))
        self.assertIn("connect '/x y/canopy.json'", file.read_text())


if __name__ == "__main__":
    unittest.main()
