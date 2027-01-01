"""Run: python3 -m unittest discover -s tests. Nothing here signs in, opens a window or touches the password store."""
import json
import re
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
        self.dir = setup.system.tidy(os.path.realpath(d.name))

    def test_a_folder_inside_a_worktree_adds_the_main_checkout_once(self):
        git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=self.dir + "/r", check=True, capture_output=True)
        os.mkdir(self.dir + "/r")
        git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "b", "../w")
        with mock.patch.object(setup.os.path, "expanduser", lambda p: p.replace("~", "/nobody", 1)):  # Windows has its temporary folder in your home
            self.assertEqual(setup.add({"repos": []}, [self.dir + "/w/", self.dir + "/r"])["repos"], [self.dir + "/r"])
        with mock.patch.object(setup.os.path, "expanduser", lambda p: p.replace("~", self.dir, 1)):
            self.assertEqual(setup.add({"repos": []}, [self.dir + "/w"])["repos"], ["~/r"])
        os.mkdir(self.dir + "/plain")
        with self.assertRaisesRegex(SystemExit, "plain isn't a git repository"):
            setup.add({}, [self.dir + "/plain"])

    def workspace(self):
        """ws, a repository, with others inside as they come: clones, a clone in a clone, a worktree, a submodule, and what a package manager left."""
        git = lambda at, *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "protocol.file.allow=always", *a], cwd=f"{self.dir}/{at}", check=True, capture_output=True)
        for at in ("lib", "ws", "ws/repos/api", "ws/repos/web", "ws/repos/web/tools", "ws/node_modules/x", "ws/.cache/y", "ws/a/b/c/d/deep"):
            os.makedirs(f"{self.dir}/{at}")
            git(at, "init", "-b", "main"); git(at, "commit", "--allow-empty", "-m", "a")
        git("ws/repos/api", "remote", "add", "origin", "https://dev.azure.com/acme/shop/_git/api")
        git("ws/repos/web", "remote", "add", "origin", "git@github.com:acme/web.git")
        git("ws/repos/api", "worktree", "add", "-b", "b", "../api-b")
        git("ws", "submodule", "add", self.dir + "/lib", "sub")
        return self.dir + "/ws"

    def test_a_workspace_shows_the_repositories_in_it(self):
        ws = self.workspace()
        got = setup.find({"repos": []}, ws)
        self.assertEqual([(r["name"], r["host"], r["slug"]) for r in got["repos"]],
                         [("ws", None, None), ("repos/api", "azure", "acme/shop/api"), ("repos/web", "github", "acme/web"), ("repos/web/tools", None, None)])
        self.assertEqual((got["folder"], got["all"]), ("ws", True))
        cfg = setup.add({"repos": []}, [r["path"] for r in got["repos"]])
        self.assertEqual(len(cfg["repos"]), 4)
        self.assertEqual(setup.find(cfg, ws)["repos"], [], "what is on the list isn't offered again")
        self.assertEqual([r["name"] for r in setup.find({"repos": cfg["repos"][:3]}, ws)["repos"]], ["repos/web/tools"])
        self.assertEqual([r["name"] for r in setup.find({}, ws + "/repos")["repos"]], ["ws", "api", "web", "web/tools"], "a folder in a repository stands for it")

    def test_a_folder_that_only_holds_repositories(self):
        for at in ("all/one", "all/two", "empty"):
            os.makedirs(f"{self.dir}/{at}")
        for at in ("one", "two"):
            subprocess.run(["git", "init", "-b", "main"], cwd=f"{self.dir}/all/{at}", check=True, capture_output=True)
        self.assertEqual([r["name"] for r in setup.find({}, self.dir + "/all/")["repos"]], ["one", "two"])
        with self.assertRaisesRegex(SystemExit, "empty isn't a git repository"):
            setup.find({}, self.dir + "/empty")

    def test_a_submodule_is_refused_with_the_reason(self):
        with self.assertRaisesRegex(SystemExit, "sub is a submodule"):
            setup.add({}, [self.workspace() + "/sub"])

    def test_a_search_that_takes_too_long_says_so(self):
        os.makedirs(self.dir + "/big/one/.git")
        Path(self.dir + "/big/one/.git/HEAD").write_text("ref: refs/heads/main")
        with mock.patch.object(setup, "SECONDS", -1):
            self.assertEqual(setup.under(self.dir + "/big"), ([], False))
        self.assertEqual(setup.under(self.dir + "/big"), ([self.dir + "/big/one"], True))
        os.mkdir(self.dir + "/big/two")
        clock = iter([0, 1, 1, 99])  # it runs out of time in the second folder of the second level
        with mock.patch.object(setup.time, "monotonic", lambda: next(clock)):
            self.assertEqual(setup.under(self.dir + "/big"), ([self.dir + "/big/one"], False), "what it found until then counts")

    def test_a_whole_disk_can_be_chosen(self):
        disk = setup.system.tidy(os.path.abspath(os.sep))
        with mock.patch.object(setup, "under", return_value=([disk + "r"], True)) as looked, mock.patch.object(setup, "main_checkout", side_effect=SystemExit("no")):
            self.assertEqual([r["name"] for r in setup.find({}, disk)["repos"]], ["r"])
        looked.assert_called_once_with(disk)

    def test_changes(self):
        self.assertEqual(setup.change({}, "agent", "aider --yes")["agent"], ["aider", "--yes"])
        for typed in ("acme.atlassian.net", " https://Acme.atlassian.net/ ", "https://acme.atlassian.net/browse/AB-1?x=1"):
            self.assertEqual(setup.change({"jira": {"x": 1}}, "jira.site", typed)["jira"], {"x": 1, "site": "https://acme.atlassian.net"})
        for key, value in (("jira.site", "not a site"), ("tickets", "linear"), ("repos", "x"), ("agent", " ")):
            with self.assertRaises(SystemExit):
                setup.change({}, key, value)

    def test_a_palette_comes_and_goes(self):
        mine = {"name": "colors.css", "accent": "#0B5FFF", "ground": None, "colors": ["#0B5FFF"]}
        cfg = setup.change({"repos": []}, "palette", mine)
        self.assertEqual(cfg["palette"], mine)
        self.assertEqual(setup.change(cfg, "palette", None), {"repos": []})
        for bad in ({}, {**mine, "accent": "red"}, {**mine, "ground": "#12"}, {**mine, "colors": []}, "#0B5FFF"):
            with self.assertRaises(SystemExit):
                setup.change({}, "palette", bad)

    def test_preferences_take_only_what_they_can_be(self):
        for key, value in (("notes", False), ("code_size", 14), ("note_font", "georgia"), ("editor", "zed"), ("editor_command", "vi $FILE"), ("editor_command", ""), ("card_icons", []), ("card_icons", ["stack", "tests"]),
                           ("repo_header", "rows"), ("theme", "system"), ("font", "Noto Sans"), ("font", ""), ("chat_size", 0), ("chat_size", 16), ("card_shows", ["turn"]), ("density", "compact"), ("stale_days", 0), ("stuck_labels", ["wait"]), ("skills_hidden", ["/release"]), ("skill_groups_hidden", ["more"])):
            self.assertEqual(setup.change({"a": 1}, key, value), {"a": 1, key: value})
        for key, value in (("notes", "no"), ("notify_bots", 1), ("code_size", True), ("code_size", 40), ("note_font", "Papyrus"), ("editor", "notepad"), ("editor_command", ["vi"]), ("editor_command", "vi \"$FILE"), ("card_icons", ["boat"]), ("card_icons", "stack"),
                           ("repo_header", "tower"), ("theme", "pink"), ("font", 3), ("font", "a\nb"), ("chat_size", 3), ("chat_size", True), ("card_shows", ["boat"]), ("density", "none"), ("sound", "/etc/passwd"), ("stale_days", True), ("stale_days", -1), ("stuck_labels", "wait"), ("skills_hidden", "/release"), ("skills_hidden", [1]), ("skill_groups_hidden", ["boat"])):
            with self.assertRaises(SystemExit):
                setup.change({}, key, value)

    def test_writing_keeps_what_canopy_does_not_know(self):
        path = self.dir + "/canopy.json"
        Path(path).write_text('{"repos": ["é"], "mine": 1}', encoding="utf-8")
        setup.write(path, setup.change(setup.load(path, {}), "tickets", "none"))
        self.assertEqual(json.loads(Path(path).read_text(encoding="utf-8")), {"repos": ["é"], "mine": 1, "tickets": "none"})

    def test_settings_saved_at_the_same_time_are_all_kept(self):
        path = self.dir + "/canopy.json"
        Path(path).write_text('{"repos": []}', encoding="utf-8")
        wanted = {"notes": False, "code_size": 14, "indent_rainbow": False, "stale_days": 3, "review_bots": True}
        real = setup.settings.config
        with mock.patch.object(setup.settings, "config", lambda p: (real(p), setup.time.sleep(0.05))[0]):  # long enough for the others to read it too
            setup.system.together([lambda k=k, v=v: setup.edit(path, lambda cfg: setup.change(cfg, k, v)) for k, v in wanted.items()])
        saved = json.loads(Path(path).read_text(encoding="utf-8"))
        self.assertEqual({k: saved.get(k) for k in wanted}, wanted)

    def test_only_edit_writes_the_settings(self):
        mod = Path(setup.__file__).parent
        found = [f"{f.name}:{i}" for f in mod.glob("*.py") for i, line in enumerate(f.read_text(encoding="utf-8").split("\n"), 1) if re.search(r"(?<![\w.])write\((?:path|file),", line)]
        self.assertEqual(len(found), 2, f"its definition and the one in edit: {found}")

    def test_a_secret_that_cannot_be_one_is_not_saved(self):
        with mock.patch.object(setup.system, "keep_secret", return_value=True) as kept:
            setup.keep("canopy-jira", "a@b.c", "s3cret=", "Label")
            for bad in ('a"b', "a\nb", "a b", "a\\b"):
                with self.assertRaises(SystemExit):
                    setup.keep("canopy-jira", "a@b.c", bad, "Label")
        kept.assert_called_once_with("canopy-jira", "a@b.c", "s3cret=", "Label")
        with mock.patch.object(setup.system, "keep_secret", return_value=False), self.assertRaisesRegex(SystemExit, "Nothing was saved"):
            setup.keep("canopy-jira", "a@b.c", "x", "Label")

    def patched(self, **more):
        """Stands in for everything that asks, signs in or touches the password store. Returns the calls, in order."""
        calls = []
        def note(name, result=None):
            return lambda *a, **_: calls.append((name, *a)) or (result() if callable(result) else result)
        for target, name, by in [(setup.system, "call", lambda *_, **__: 0), (setup, "keep", note("keep")), (setup.system, "forget_secret", note("forget")), (setup, "say", lambda *_: None),
                                 (setup, "head", lambda *_: None), (setup, "ask_secret", lambda *_: "t"), (setup, "jira_name", lambda *_: "Sam"), (setup.system, "find", lambda *_: "/az"), (setup, "browse", lambda *_: None),
                                 (setup, "orgs", lambda *_: ["acme"]), (setup, "board_orgs", lambda *_: []), (setup.status, "local", lambda *_, **__: {"repos": []}),
                                 (setup.azure, "browser_token", lambda *_: "Bearer x"), (setup.azure, "whoami", lambda *_: {"id": 1, "name": "Sam"}), (setup.system, "secret", lambda *_: None)]:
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
        stored = {"canopy-jira-a.atlassian.net": [("old@b.c", "o"), ("new@b.c", "t")], "canopy-jira": [("older@b.c", "o")]}
        calls = self.patched(typed="new@b.c", secret=lambda service, *_: (stored[service] or [None])[0], forget_secret=lambda service, _: calls.append(("forget", service, stored[service].pop(0)[0])))
        setup.connect_jira({"jira": {"site": "https://a.atlassian.net"}}, path)
        self.assertEqual([c[:3] for c in calls], [("keep", "canopy-jira-a.atlassian.net", "new@b.c"), ("forget", "canopy-jira-a.atlassian.net", "old@b.c"), ("forget", "canopy-jira", "older@b.c")])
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

    def test_a_repository_gets_a_site_and_a_token_of_its_own(self):
        path, repo = self.dir + "/canopy.json", os.path.realpath(self.dir)
        cfg = {"repos": [repo, "/r"], "ticket": "x", "jira": {"site": "https://a.atlassian.net"}}
        cfg = setup.change(cfg, f"jira.site:{repo}", "b.atlassian.net/browse/X-1")
        self.assertEqual(cfg["jira"], {"site": "https://a.atlassian.net", "sites": {repo: "https://b.atlassian.net"}})
        Path(path).write_text(json.dumps(cfg))
        calls = self.patched(typed="me@b.c")
        setup.connect_jira(cfg, path, "jira:b.atlassian.net")
        self.assertEqual([c[:3] for c in calls], [("keep", "canopy-jira-b.atlassian.net", "me@b.c")], "the common site's token stays")
        self.assertEqual(json.loads(Path(path).read_text())["jira"], cfg["jira"])
        with self.assertRaises(SystemExit):
            setup.connect_jira(cfg, path, "jira:evil.example.com")
        self.assertEqual(setup.change(cfg, f"jira.site:{repo}", "")["jira"], {"site": "https://a.atlassian.net"})
        for wrong in ("jira.site:/elsewhere", f"jira.site:{repo}"):
            with self.assertRaises(SystemExit):
                setup.change(cfg, wrong, "a.atlassian.net")

    def test_an_old_token_does_not_follow_to_a_new_site(self):
        stored = {"canopy-jira": [("a@b.c", "t")]}
        calls = self.patched(secret=lambda service, *_: (stored.get(service) or [None])[0], forget_secret=lambda service, who: calls.append(("forget", service, stored[service].pop()[0])))
        old = {"jira": {"site": "https://a.atlassian.net"}}
        setup.name_the_old_login(old, old)
        self.assertEqual(calls, [])
        setup.name_the_old_login(old, {"jira": {"site": "https://b.atlassian.net"}})
        self.assertEqual([c[:3] for c in calls], [("keep", "canopy-jira-a.atlassian.net", "a@b.c"), ("forget", "canopy-jira", "a@b.c")])

    def leaving(self, what, *, tokens=(), fails=(), names=(None, None), still=False):
        """What signing out of `what` runs and forgets. `names`: who gh or claude says is signed in, before and after."""
        kept, calls, names = dict(tokens), [], iter(names)
        def sh(args, **_):
            calls.append(args)
            if " ".join(args) in fails:
                raise RuntimeError("unknown flag")
        def forget(service, account):
            calls.append(["forget", service, account])
            kept.pop(service)
        with mock.patch.object(setup, "sh", sh), mock.patch.object(setup.system, "forget_secret", forget), mock.patch.object(setup.system, "secret", lambda service, account=None: kept.get(service)), \
                mock.patch.object(setup, "who", lambda _: next(names)), mock.patch.object(setup, "signed", lambda _: still):
            setup.leave({"jira": {"site": "https://a.atlassian.net", "sites": {"/r": "https://b.atlassian.net"}}}, what)
        return calls

    def test_signing_out_uses_each_tools_own_way(self):
        self.assertEqual(self.leaving("claude"), [["claude", "auth", "logout"]])
        self.assertEqual(self.leaving("codex"), [["codex", "logout"]])
        self.assertEqual(self.leaving("azure:acme"), [["az", "logout"]])
        out = ["gh", "auth", "logout", "--hostname", "github.com"]
        self.assertEqual(self.leaving("github", names=("sam", None)), [[*out, "--user", "sam"]])
        self.assertEqual(self.leaving("github", names=("sam", "work"), still=True), [[*out, "--user", "sam"]], "gh moved on to your other account")
        self.assertEqual(self.leaving("github", names=("sam", None), fails=[" ".join([*out, "--user", "sam"])]), [[*out, "--user", "sam"], out], "an old gh")

    def test_signing_out_deletes_a_saved_token_and_nothing_else(self):
        saved = {"canopy-jira": ("a@b.c", "t"), "canopy-jira-b.atlassian.net": ("b@b.c", "t"), setup.azure.KEYCHAIN: ("acme", "t")}
        self.assertEqual(self.leaving("jira", tokens=saved), [["forget", "canopy-jira", "a@b.c"]])
        self.assertEqual(self.leaving("jira:b.atlassian.net", tokens=saved), [["forget", "canopy-jira-b.atlassian.net", "b@b.c"]])
        self.assertEqual(self.leaving("azure:acme", tokens=saved), [["forget", setup.azure.KEYCHAIN, "acme"]])
        self.assertEqual(self.leaving("jira"), [])

    def test_a_sign_out_that_did_not_work_says_so(self):
        with self.assertRaisesRegex(SystemExit, "didn't work: unknown flag"):
            self.leaving("codex", fails=["codex logout"])
        with self.assertRaisesRegex(SystemExit, "GH_TOKEN"):
            self.leaving("github", still=True)
        for what in ("gemini", "azure", "github:x", "rm -rf /", ""):
            with self.assertRaisesRegex(SystemExit, "Can't sign out"):
                self.leaving(what)

    def test_no_network_is_not_a_missing_sign_in(self):
        for problem, ok in ((OSError("no route"), None), (RuntimeError("refused"), False)):
            with mock.patch.object(setup.azure, "token", return_value="x"), mock.patch.object(setup.azure, "whoami", side_effect=problem), mock.patch.object(setup.boards, "readable", side_effect=problem):
                self.assertEqual((setup.azure_at("acme")["ok"], setup.board_ok("acme")), (ok, ok))

    def test_who_is_signed_in(self):
        for tool, said, name in (("claude", '{"loggedIn": true, "email": "a@b.c"}', "a@b.c"), ("claude", "Logged in", None), ("gh", "sam\n", "sam"), ("gh", "\n", None), ("codex", "x", None)):
            with mock.patch.object(setup, "sh", return_value=said):
                self.assertEqual(setup.who(tool), name)

    def test_the_sign_in_opens_in_a_terminal(self):
        with mock.patch.object(setup.system, "open_terminal") as opened:
            setup.open_terminal("/x y/canopy.json", self.dir, "github")
            with self.assertRaises(SystemExit):
                setup.open_terminal("/c", self.dir, "github; rm -rf /")
        opened.assert_called_once()
        self.assertEqual(opened.call_args[0][0][-4:], ["connect", "/x y/canopy.json", self.dir, "github"])

    def test_a_window_that_would_close_by_itself_waits_and_says_what_went_wrong(self):
        told = []
        with mock.patch.multiple(setup.system, KEEPS_WINDOW=False, colors=lambda: None), mock.patch.object(setup, "connect", side_effect=RuntimeError("no luck")), \
                mock.patch.object(setup, "say", told.append), mock.patch.object(setup.settings, "config", return_value={}), \
                mock.patch("builtins.input", lambda *_: told.append("waited")), mock.patch.object(sys, "argv", ["setup.py", "connect", "c", self.dir, "jira"]), self.assertRaises(SystemExit) as ended:
            setup.main()
        self.assertEqual((told, ended.exception.code), (["\nThat didn't work: no luck", "waited"], 1))

    def test_the_settings_say_why_a_sign_in_failed_until_one_works(self):
        kept = lambda: setup.load(Path(self.dir) / setup.REFUSED, {})
        for error, words in ((SystemExit("Jira refused that"), "Jira refused that"), (RuntimeError("no luck"), "That didn't work: no luck")):
            with mock.patch.object(setup.settings, "config", return_value={}), mock.patch.object(setup, "connect", side_effect=error), self.assertRaises(type(error)):
                setup.connect_and_note("c", self.dir, "jira")
            self.assertEqual(kept(), {"jira": words})
        with mock.patch.object(setup.settings, "config", return_value={}), mock.patch.object(setup, "connect", return_value="Signed in"):
            setup.connect_and_note("c", self.dir, "azure")
            self.assertIn("jira", kept(), "another sign-in says nothing about this one")
            setup.connect_and_note("c", self.dir, "jira")
        self.assertEqual(kept(), {})

    def test_a_refused_jira_token_names_the_kind_that_works(self):
        import web
        with mock.patch.object(setup.jira, "get", side_effect=web.Refused("u", 401, "no", {}, None)), self.assertRaisesRegex(SystemExit, "with scopes.*Create API token"):
            setup.jira_name("https://a.atlassian.net", "a@b.c", "t")


if __name__ == "__main__":
    unittest.main()
