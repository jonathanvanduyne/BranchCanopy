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

    def patched(self, **more):
        """Stands in for everything that asks, signs in or touches the keychain. Returns the calls, in order."""
        calls = []
        def note(name, result=None):
            return lambda *a, **_: calls.append((name, *a)) or (result() if callable(result) else result)
        for target, name, by in [(setup.subprocess, "call", lambda *_, **__: 0), (setup, "keep", note("keep")), (setup, "forget", note("forget")), (setup, "say", lambda *_: None),
                                 (setup, "head", lambda *_: None), (setup, "ask_secret", lambda *_: "t"), (setup, "jira_name", lambda *_: "Sam"), (setup.shutil, "which", lambda *_: "/az"),
                                 (setup, "orgs", lambda *_: ["acme"]), (setup, "board_orgs", lambda *_: []), (setup.status, "local", lambda *_, **__: {"repos": []}),
                                 (setup.azure, "browser_token", lambda *_: "Bearer x"), (setup.azure, "whoami", lambda *_: {"id": 1, "name": "Sam"}), (setup.status, "jira_login", lambda: None)]:
            p = mock.patch.object(target, name, more.get(name, by))
            p.start(); self.addCleanup(p.stop)
        p = mock.patch("builtins.input", lambda *_: more.get("typed", ""))
        p.start(); self.addCleanup(p.stop)
        return calls

    def test_a_cancelled_azure_sign_in_keeps_the_saved_token(self):
        def cancelled(*_, **__):
            raise KeyboardInterrupt
        calls = self.patched(call=cancelled)
        with self.assertRaises(KeyboardInterrupt):
            setup.connect_azure({})
        self.assertEqual(calls, [])

    def test_an_azure_sign_in_that_cannot_read_keeps_the_saved_token(self):
        def refused(*_):
            raise RuntimeError("no access")
        calls = self.patched(whoami=refused)
        with self.assertRaises(RuntimeError):
            setup.connect_azure({})
        self.assertEqual(calls, [])

    def test_a_working_azure_sign_in_replaces_the_saved_token(self):
        calls = self.patched()
        self.assertEqual(setup.connect_azure({}), "Signed in to Azure DevOps as Sam")
        self.assertEqual(calls, [("forget", setup.azure.KEYCHAIN, "acme")])

    def test_jira_forgets_the_old_account_only_after_saving_the_new_one(self):
        path = self.dir + "/canopy.json"
        Path(path).write_text('{"repos": ["/r"], "ticket": "x"}')
        logins = iter([("old@b.c", "o"), ("new@b.c", "t")])
        calls = self.patched(typed="new@b.c", jira_login=lambda: next(logins))
        setup.connect_jira({"jira": {"site": "https://a.atlassian.net"}}, path)
        self.assertEqual([c[:3] for c in calls], [("keep", "canopy-jira", "new@b.c"), ("forget", "canopy-jira", "old@b.c")])
        self.assertEqual(json.loads(Path(path).read_text())["repos"], ["/r"])

    def test_a_refused_jira_token_changes_nothing(self):
        def refused(*_):
            raise RuntimeError("no")
        calls = self.patched(jira_name=refused)
        with self.assertRaises(RuntimeError):
            setup.connect_jira({"jira": {"site": "https://a.atlassian.net"}}, self.dir + "/none")
        self.assertEqual(calls, [])

    def test_jira_never_overwrites_settings_it_cannot_read(self):
        path = self.dir + "/canopy.json"
        Path(path).write_text('{"repos": ["/r"],}')
        self.patched()
        with self.assertRaises(SystemExit):
            setup.connect_jira({"jira": {"site": "https://a.atlassian.net"}}, path)
        self.assertEqual(Path(path).read_text(), '{"repos": ["/r"],}')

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
