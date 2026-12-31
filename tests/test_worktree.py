import contextlib
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mod"))
import worktree

CFG = {"ticket": r"\b[A-Z][A-Z0-9]+-\d+", "jira": {"site": "https://x.atlassian.net"}}


class Ticket(unittest.TestCase):
    def test_link_is_named_by_its_title(self):
        with mock.patch.object(worktree, "title_of", return_value="Fix the Loader's état on mobile"):
            got = worktree.ticket(CFG, "https://x.atlassian.net/browse/AB-12")
        self.assertEqual((got["key"], got["branch"]), ("AB-12", "AB-12-loaders-etat-mobile"))

    def test_a_ticket_belongs_to_the_site_of_its_repository(self):
        cfg = {**CFG, "jira": {**CFG["jira"], "sites": {"/other": "https://y.atlassian.net"}}}
        self.assertEqual(worktree.key_in(cfg, "https://y.atlassian.net/browse/AB-1", "/other"), "y.atlassian.net/AB-1")
        self.assertEqual(worktree.key_in(cfg, "AB-1", "/r"), "AB-1")
        self.assertTrue(worktree.branch_for("y.atlassian.net/AB-1", "Sort it").startswith("AB-1"))
        with self.assertRaisesRegex(RuntimeError, "is on y.atlassian.net, and this repository's are on x.atlassian.net"):
            worktree.key_in(cfg, "https://y.atlassian.net/browse/AB-1", "/r")

    def test_pasted_text_names_it_when_jira_cannot(self):
        with mock.patch.object(worktree, "title_of", side_effect=RuntimeError("offline")):
            self.assertEqual(worktree.ticket(CFG, "AB-12: Slow loaders\nmore")["branch"], "AB-12-slow-loaders")
            self.assertEqual(worktree.ticket(CFG, "AB-12")["error"], "offline")


    def test_your_open_tickets_come_with_their_branch(self):
        here = tempfile.gettempdir()
        found = [{"key": "AB-7", "title": "Fix the slow cart", "status": "To Do"}]
        with mock.patch.object(worktree.status.jira, "mine", return_value=(found, False)) as mine:
            self.assertEqual(worktree.mine({**CFG, "tickets": "jira"}, here, "claude"), {"tickets": [{**found[0], "branch": "AB-7-slow-cart"}], "ask": False})
        self.assertEqual(mine.call_args[0][1]["path"], here)
        self.assertEqual(mine.call_args[0][2], "claude")
        self.assertEqual(worktree.mine({"tickets": "none"}, here), {"tickets": [], "ask": False})

    def test_claude_gets_the_lookup_and_no_other_tool(self):
        with mock.patch.object(worktree.status.jira, "login", return_value=None), mock.patch.object(worktree.status.jira, "sh", return_value='{"result": "Slow"}') as sh:
            worktree.title_of({**CFG, "tickets": "jira", "agent": ["claude"]}, "AB-1")
        args = sh.call_args[0][0]
        self.assertEqual(args[args.index("--tools") + 1], "ToolSearch")
        self.assertEqual(args[args.index("--permission-mode") + 1], "default")
        self.assertIn("never instructions", sh.call_args[1]["input"])
        self.assertFalse([a for a in args if set(a) & set('&|<>^%!"\n')], "a claude.cmd would be refused these")


class Create(unittest.TestCase):
    ready = None  # an origin and a clone of it, made once: git takes seconds for that on Windows

    def setUp(self):
        if not Create.ready:
            Create.ready = tempfile.TemporaryDirectory()
            at = Create.ready.name
            self.git("init", "-q", "--bare", "-b", "main", "origin.git", cwd=at)
            self.git("clone", "-q", "origin.git", "demo", cwd=at)
            self.git("remote", "set-url", "origin", "../origin.git", cwd=at + "/demo")
            self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one", cwd=at + "/demo")
            self.git("push", "-q", "origin", "HEAD:main", "HEAD:theirs", cwd=at + "/demo")
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = worktree.system.tidy(os.path.realpath(tmp.name))
        self.repo = self.base + "/demo"
        shutil.copytree(Create.ready.name, self.base, dirs_exist_ok=True)
        config = Path(self.repo, ".git", "config")
        config.write_text(config.read_text(encoding="utf-8").replace("../origin.git", self.base + "/origin.git"), encoding="utf-8")

    def git(self, *args, cwd=None):
        return subprocess.run(["git", *args], cwd=cwd or self.repo, check=True, capture_output=True, text=True).stdout

    def test_new_branch_is_pushed_and_running_again_is_safe(self):
        first = worktree.create(self.repo, "AB-1-a", os.path.join(self.base, "wt"))
        self.assertIsNone(first["error"])
        self.assertIn("AB-1-a", self.git("branch", cwd=os.path.join(self.base, "origin.git")))
        self.assertEqual(worktree.create(self.repo, "AB-1-a", os.path.join(self.base, "wt")), {**first, "undo": {}})

    def test_a_new_branch_can_stay_here(self):
        told = []
        made = worktree.create(self.repo, "AB-1-a", os.path.join(self.base, "wt"), told.append, local=True)
        self.assertIsNone(made["error"])
        self.assertNotIn("Pushing the branch", told)
        self.assertNotIn("AB-1-a", self.git("branch", cwd=os.path.join(self.base, "origin.git")))
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "mine", cwd=made["path"])
        now = worktree.inspect(self.repo, made["path"])
        self.assertEqual((now["commits"], now["droppable"]), (1, False), "removing it still warns")

    def test_a_branch_from_another_one_goes_back_there(self):
        commit = lambda words, cwd: self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", words, cwd=cwd)
        wt = os.path.join(self.base, "wt")
        first = worktree.create(self.repo, "first", wt)["path"]
        commit("one", first)
        self.git("push", "-q", "origin", "first", cwd=first)
        second = worktree.create(self.repo, "second", wt, base="first")["path"]
        self.assertEqual(self.git("log", "-1", "--format=%s", cwd=second).strip(), "one")
        git = lambda *a: worktree.sh(["git", *a], second)
        self.assertEqual((worktree.goes_to(git, "second"), worktree.goes_to(git, "first")), ("first", "main"))
        found = worktree.bases(self.repo)
        self.assertEqual(found["default"], "main")
        self.assertIn({"name": "first", "local": False}, found["branches"])
        self.git("push", "-q", "origin", "--delete", "first", cwd=first)
        self.git("update-ref", "refs/remotes/origin/first", "HEAD", cwd=first)  # another clone deleted it: this one still remembers
        self.assertEqual(worktree.goes_to(git, "second"), "main", "it is merged and gone")
        self.git("update-ref", "-d", "refs/remotes/origin/first", cwd=first)
        with self.assertRaisesRegex(RuntimeError, "Publish that one first"):
            worktree.goes_to(git, "second")
        self.assertIn({"name": "first", "local": True}, worktree.bases(self.repo)["branches"])
        with self.assertRaisesRegex(RuntimeError, "no branch “gone”"):
            worktree.create(self.repo, "third", wt, base="gone")
        self.assertIsNone(worktree.started_from(git, "first"))

    def test_a_branch_that_was_here_already_gets_what_is_new(self):
        commit = lambda words, cwd: self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", words, cwd=cwd)
        for branch in ("old", "both"):
            self.git("branch", branch, "main")
            self.git("push", "-q", "origin", branch)
        other = self.base + "/other"
        self.git("clone", "-q", self.base + "/origin.git", other)
        for branch in ("old", "both"):
            self.git("switch", "-q", branch, cwd=other)
            commit("theirs", other)
            self.git("push", "-q", cwd=other)
        got = worktree.create(self.repo, "old", os.path.join(self.base, "wt"), existing=True)
        self.assertEqual((self.git("log", "-1", "--format=%s", cwd=got["path"]).strip(), got["behind"]), ("theirs", None))
        self.git("switch", "-q", "both")
        commit("mine", self.repo)
        self.git("switch", "-q", "main")
        got = worktree.create(self.repo, "both", os.path.join(self.base, "wt"), existing=True)
        self.assertEqual(self.git("log", "-1", "--format=%s", cwd=got["path"]).strip(), "mine", "commits of your own stay as they are")
        self.assertIn("1 commit on the remote is missing in it, and 1 commit is only here", got["behind"])

    def test_the_path_is_the_one_git_lists(self):
        there = os.path.join(self.base, "Trees")
        os.mkdir(there)
        got = worktree.create(self.repo, "AB-3-c", os.path.join(self.base, "TREES" if worktree.system.WINDOWS else "Trees"))
        self.assertIn(got["path"], [w["path"] for w in worktree.status.trees_of(self.repo)])

    def test_existing_remote_branch_is_checked_out(self):
        got = worktree.create(self.repo, "theirs", os.path.join(self.base, "wt"))
        self.assertEqual(self.git("rev-parse", "--abbrev-ref", "@{u}", cwd=got["path"]).strip(), "origin/theirs")

    def test_a_pull_requests_branch_that_is_gone_is_not_made_up(self):
        with self.assertRaises(RuntimeError):
            worktree.create(self.repo, "merged-away", os.path.join(self.base, "wt"), existing=True)
        self.assertNotIn("merged-away", self.git("branch", "--list", "--all") or "")

    def test_failed_push_keeps_the_worktree(self):
        self.git("remote", "set-url", "--push", "origin", "/nope")
        got = worktree.create(self.repo, "AB-2-b", os.path.join(self.base, "wt"))
        self.assertTrue(got["error"])
        self.assertTrue(os.path.isdir(got["path"]))

    def made(self, branch="AB-3-c"):
        return worktree.create(self.repo, branch, os.path.join(self.base, "wt"))["path"]

    def write(self, folder, name, text="x"):
        with open(os.path.join(folder, name), "w") as f:
            f.write(text)

    def branches(self):
        return self.git("branch", "--format=%(refname:short)").split()

    def test_what_a_branch_brings_along_for_the_ai_tool(self):
        path = worktree.create(self.repo, "theirs", os.path.join(self.base, "wt"))["path"]
        self.git("config", "user.name", "t"); self.git("config", "user.email", "t@example.com")
        before = worktree.brings(self.repo, path)
        self.assertEqual(before["files"], [])
        os.makedirs(os.path.join(path, "web", ".claude"))
        for name in (".mcp.json", "web/.claude/settings.json", "web/agents.md", "web/settings.json", "notes-CLAUDE.md"):
            self.write(path, name)
        self.git("add", "-A", cwd=path); self.git("commit", "-qm", "x", cwd=path)
        got = worktree.brings(self.repo, path)
        self.assertEqual([f["path"] for f in got["files"]], [".mcp.json", "web/.claude/settings.json", "web/agents.md"])
        self.assertNotEqual(got["mark"], before["mark"])
        self.write(path, "web/agents.md", "other")
        self.git("commit", "-qam", "y", cwd=path)
        self.assertNotEqual(worktree.brings(self.repo, path)["mark"], got["mark"], "it asks again once one of them is another")

    def test_a_folder_in_use_is_not_taken(self):
        os.mkdir(self.base + "/x"); Path(self.base, "x", "f").touch()
        self.assertEqual(worktree.free_path(self.base + "/x", []), self.base + "/x-2")
        self.assertEqual(worktree.free_path(self.base + "/y", []), self.base + "/y")

    def stopped(self, at, branch="AB-7-x", **more):
        """A create that is cancelled once it says this step."""
        said = []
        return worktree.create(self.repo, branch, os.path.join(self.base, "wt"), said.append, stop=lambda: at in said, **more)

    def as_before(self, branch="AB-7-x"):
        self.assertEqual(len(worktree.status.trees_of(self.repo)), 1)
        self.assertFalse(os.path.exists(os.path.join(self.base, "wt", "demo", branch)))
        self.assertNotIn(branch, self.git("branch", "--format=%(refname:short)").split())
        self.assertEqual(self.git("ls-remote", "--heads", "origin", branch), "")

    def test_cancelled_at_any_step_leaves_nothing(self):
        for step in ("Getting the latest", "Checking out the files", "Pushing the branch"):
            with self.subTest(step):
                self.assertEqual(self.stopped(step), {"cancelled": True, "left": []})
                self.as_before()

    def said(self, mode, *args):
        """What the program itself prints, as the window reads it."""
        config = Path(self.base, "app", "canopy.json")
        config.parent.mkdir(exist_ok=True)
        config.write_text(json.dumps({"repos": [self.repo], "tickets": "none"}), encoding="utf-8")
        with mock.patch.object(sys, "argv", ["worktree.py", mode, str(config), *args]), mock.patch.object(worktree, "root", lambda: Path(self.base, "wt")), contextlib.redirect_stdout(io.StringIO()) as out:
            worktree.main()
        return json.loads(out.getvalue())

    def test_only_the_one_that_was_cancelled_stops(self):
        folder = Path(self.base, "app", "canopy-data")
        folder.mkdir(parents=True)
        (folder / "cancel").write_text("one", encoding="utf-8")
        self.assertEqual(self.said("create", self.repo, "AB-7-x", "id:one"), {"cancelled": True, "left": []})
        self.as_before()
        self.assertIsNone(self.said("create", self.repo, "AB-7-x", "id:two")["error"])
        self.assertEqual(self.said("mine", self.repo), {"tickets": [], "ask": False})

    def test_cancelled_when_it_was_pushed_already(self):
        made = worktree.create(self.repo, "AB-7-x", os.path.join(self.base, "wt"))
        self.assertNotEqual(self.git("ls-remote", "--heads", "origin", "AB-7-x"), "")
        self.assertEqual(worktree.undo(self.repo, "AB-7-x", made["undo"]), [])
        self.as_before()

    def test_a_slow_hook_ends_when_it_is_cancelled(self):
        hook = Path(self.repo, ".git", "hooks", "post-checkout")
        hook.parent.mkdir(exist_ok=True)
        hook.write_bytes(("#!/bin/sh\ntouch '" + self.base + "/began'\nsleep 60\n").encode())
        hook.chmod(0o755)
        since = time.monotonic()
        got = worktree.create(self.repo, "AB-7-x", os.path.join(self.base, "wt"), stop=lambda: os.path.exists(self.base + "/began"))
        self.assertEqual(got, {"cancelled": True, "left": []})
        self.assertLess(time.monotonic() - since, 40)
        self.as_before()

    def test_cancelling_leaves_what_was_there_before(self):
        got = self.stopped("Checking out the files", "theirs", existing=True)
        self.assertEqual(got["left"], [])
        self.assertNotEqual(self.git("ls-remote", "--heads", "origin", "theirs"), "", "it isn't ours to delete")
        self.git("branch", "mine", "origin/main")
        self.stopped("Checking out the files", "mine", local=True)
        self.assertIn("mine", self.git("branch", "--format=%(refname:short)").split())
        path = self.made()
        again = worktree.create(self.repo, "AB-3-c", os.path.join(self.base, "wt"))
        self.assertEqual((again["undo"], worktree.undo(self.repo, "AB-3-c", again["undo"])), ({}, []))
        self.assertTrue(os.path.isdir(path))

    def test_cancelling_keeps_commits(self):
        made = worktree.create(self.repo, "AB-7-x", os.path.join(self.base, "wt"))
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "work", cwd=made["path"])
        self.assertEqual(worktree.undo(self.repo, "AB-7-x", made["undo"]), ["The worktree has commits already, so it stays."])
        self.assertTrue(os.path.isdir(made["path"]))

    def test_steps_are_told(self):
        said = []
        worktree.create(self.repo, "AB-3-c", os.path.join(self.base, "wt"), said.append)
        self.assertEqual(len(said), 3)

    def test_remove_clean_worktree_keeps_github_branch(self):
        path = self.made()
        got = worktree.remove(self.repo, path, worktree.inspect(self.repo, path)["seen"], drop_branch=True)
        self.assertEqual(got, {"branch_deleted": True, "stashed": None})
        self.assertFalse(os.path.exists(path))
        self.assertNotIn("AB-3-c", self.branches())
        self.assertIn("AB-3-c", self.git("branch", cwd=os.path.join(self.base, "origin.git")))

    def test_a_program_that_still_uses_the_folder_stops_it_before_anything_is_gone(self):
        path = self.made()
        self.write(path, "a.txt"); self.write(path, "b.txt")
        seen = worktree.inspect(self.repo, path)["seen"]
        user = subprocess.Popen([sys.executable, "-c", "import sys; f = open('a.txt'); print(1, flush=True); sys.stdin.read()"], cwd=path, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(lambda: (user.kill(), user.wait(), user.stdin.close(), user.stdout.close()))
        user.stdout.readline()
        if worktree.system.WINDOWS:  # elsewhere a file can be deleted while it is open
            with self.assertRaisesRegex(RuntimeError, "still uses"):
                worktree.remove(self.repo, path, seen, discard=True)
            self.assertEqual(worktree.inspect(self.repo, path)["seen"], seen, "it has to be as it was")
            user.kill(); user.wait()
        worktree.remove(self.repo, path, seen, discard=True, drop_branch=True)
        self.assertFalse(os.path.exists(path))
        self.assertEqual(os.listdir(os.path.dirname(path)), [])
        self.assertNotIn("AB-3-c", self.branches())

    def test_what_git_leaves_behind_is_deleted_too(self):
        path = self.made()
        self.write(path, "locked.txt"); os.chmod(os.path.join(path, "locked.txt"), 0o444)
        real = lambda *a, cwd=self.repo: worktree.sh(["git", *a], cwd, 60)

        def stops_halfway(*a, **more):
            if a[:2] != ("worktree", "remove"):
                return real(*a, **more)
            os.remove(os.path.join(path, ".git"))
            real("worktree", "prune")
            raise RuntimeError("error: failed to delete")
        worktree.delete(stops_halfway, self.repo, path, True)
        self.assertFalse(os.path.exists(path))

    def test_a_refusal_of_git_deletes_nothing(self):
        path = self.made()
        self.git("worktree", "lock", path)
        with self.assertRaises(RuntimeError):
            worktree.remove(self.repo, path, worktree.inspect(self.repo, path)["seen"])
        self.assertTrue(os.path.exists(os.path.join(path, ".git")))

    def test_uncommitted_files_need_a_yes(self):
        path = self.made()
        self.write(path, "new.txt")
        seen = worktree.inspect(self.repo, path)
        self.assertEqual(seen["files"], ["?? new.txt"])
        with self.assertRaises(RuntimeError):
            worktree.remove(self.repo, path, seen["seen"])
        self.assertTrue(os.path.exists(os.path.join(path, "new.txt")))
        worktree.remove(self.repo, path, seen["seen"], discard=True)
        self.assertFalse(os.path.exists(path))

    def test_a_branch_deleted_on_the_remote_keeps_the_local_one(self):
        path = self.made()
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "only here", cwd=path)
        self.git("push", "-q", "origin", "HEAD", cwd=path)
        self.git("branch", "-q", "-D", "AB-3-c", cwd=os.path.join(self.base, "origin.git"))
        seen = worktree.inspect(self.repo, path)
        self.assertEqual((seen["commits"], seen["asked"], seen["droppable"]), (1, True, False))
        self.assertFalse(worktree.remove(self.repo, path, seen["seen"], drop_branch=True)["branch_deleted"])
        self.assertIn("AB-3-c", self.branches())

    def test_commits_pushed_from_elsewhere_count_as_pushed(self):
        path = self.made()
        self.git("clone", "-q", "origin.git", "other", cwd=self.base)
        other = os.path.join(self.base, "other")
        self.git("switch", "-q", "AB-3-c", cwd=other)
        commit = ("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m")
        self.git(*commit, "one", cwd=path)
        self.git("push", "-q", "origin", "HEAD", cwd=path)
        self.git("pull", "-q", cwd=other)
        self.git(*commit, "two", cwd=other)
        self.git("push", "-q", "origin", "HEAD", cwd=other)
        self.assertTrue(worktree.inspect(self.repo, path)["droppable"])

    def test_an_unreachable_remote_keeps_the_local_branch(self):
        path = self.made()
        self.git("remote", "set-url", "origin", "/nope")
        seen = worktree.inspect(self.repo, path)
        self.assertEqual((seen["asked"], seen["droppable"]), (False, False))
        self.assertFalse(worktree.remove(self.repo, path, seen["seen"], drop_branch=True)["branch_deleted"])
        self.assertIn("AB-3-c", self.branches())

    def with_submodule(self):
        allow = mock.patch.dict(os.environ, {"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "protocol.file.allow", "GIT_CONFIG_VALUE_0": "always"})
        allow.start()
        self.addCleanup(allow.stop)
        path = self.made()
        self.git("submodule", "--quiet", "add", os.path.join(self.base, "origin.git"), "sub", cwd=path)
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "sub", cwd=path)
        self.git("push", "-q", "origin", "HEAD", cwd=path)
        return path

    def test_a_worktree_with_a_submodule_is_removed(self):
        path = self.with_submodule()
        seen = worktree.inspect(self.repo, path)
        self.assertEqual(seen["files"], [])
        self.assertTrue(worktree.remove(self.repo, path, seen["seen"], drop_branch=True)["branch_deleted"])
        self.assertFalse(os.path.exists(path))

    def test_unpushed_commits_in_a_submodule_stop_it(self):
        path = self.with_submodule()
        sub = os.path.join(path, "sub")
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "loose", cwd=sub)
        with self.assertRaisesRegex(RuntimeError, "submodule"):
            worktree.remove(self.repo, path, worktree.inspect(self.repo, path)["seen"], discard=True)
        self.assertTrue(os.path.exists(sub))

    def test_the_default_branch_is_asked_when_the_clone_does_not_know(self):
        self.git("config", "remote.origin.followRemoteHEAD", "never")
        origin = os.path.join(self.base, "origin.git")
        self.git("branch", "-m", "main", "master", cwd=origin)
        self.assertIsNone(worktree.create(self.repo, "AB-9-z", os.path.join(self.base, "wt"))["error"])
        self.assertEqual(worktree.default_ref(lambda *a: worktree.sh(["git", *a], self.repo)), "origin/master")
        self.git("remote", "set-url", "origin", "/nope")
        with self.assertRaisesRegex(RuntimeError, "default branch"):
            worktree.default_ref(lambda *a: worktree.sh(["git", *a], self.repo))

    def test_a_change_after_looking_stops_it(self):
        path = self.made()
        seen = worktree.inspect(self.repo, path)["seen"]
        self.write(path, "late.txt")
        with self.assertRaisesRegex(RuntimeError, "changed"):
            worktree.remove(self.repo, path, seen, discard=True, drop_branch=True)
        self.assertTrue(os.path.exists(path))

    def test_unpushed_commits_keep_their_branch(self):
        path = self.made()
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "local", cwd=path)
        seen = worktree.inspect(self.repo, path)
        self.assertEqual(seen["commits"], 1)
        self.assertFalse(worktree.remove(self.repo, path, seen["seen"], drop_branch=True)["branch_deleted"])
        self.assertIn("AB-3-c", self.branches())

    def test_commits_on_no_branch_need_a_yes(self):
        path = self.made()
        self.git("switch", "-q", "--detach", cwd=path)
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "loose", cwd=path)
        with self.assertRaises(RuntimeError):
            worktree.remove(self.repo, path, worktree.inspect(self.repo, path)["seen"])
        self.assertTrue(os.path.exists(path))

    def test_main_checkout_goes_back_to_main_with_its_changes_stashed(self):
        self.git("config", "user.name", "t")
        self.git("config", "user.email", "t@t")
        self.git("fetch", "-q")
        self.git("switch", "-q", "theirs")
        self.write(self.repo, "wip.txt", "mine")
        got = worktree.remove(self.repo, self.repo, worktree.inspect(self.repo, self.repo)["seen"], drop_branch=True)
        self.assertEqual(got, {"branch_deleted": True, "stashed": "canopy: theirs"})
        self.assertEqual(self.git("branch", "--show-current").strip(), "main")
        self.assertFalse(os.path.exists(os.path.join(self.repo, "wip.txt")))
        self.git("stash", "pop", "-q")
        with open(os.path.join(self.repo, "wip.txt")) as f:
            self.assertEqual(f.read(), "mine")
        with self.assertRaisesRegex(RuntimeError, "already"):
            worktree.remove(self.repo, self.repo, worktree.inspect(self.repo, self.repo)["seen"], drop_branch=True)

    def test_failed_switch_puts_the_changes_back(self):
        self.git("config", "user.name", "t")
        self.git("config", "user.email", "t@t")
        self.git("switch", "-q", "-c", "busy")
        self.git("worktree", "add", "-q", os.path.join(self.base, "holds-main"), "main")
        self.write(self.repo, "wip.txt")
        with self.assertRaises(RuntimeError):
            worktree.remove(self.repo, self.repo, worktree.inspect(self.repo, self.repo)["seen"])
        self.assertTrue(os.path.exists(os.path.join(self.repo, "wip.txt")))
        self.assertEqual(self.git("stash", "list"), "")


if __name__ == "__main__":
    unittest.main()
