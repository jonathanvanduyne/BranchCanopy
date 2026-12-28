import os
import subprocess
import sys
import tempfile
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

    def test_pasted_text_names_it_when_jira_cannot(self):
        with mock.patch.object(worktree, "title_of", side_effect=RuntimeError("offline")):
            self.assertEqual(worktree.ticket(CFG, "AB-12: Slow loaders\nmore")["branch"], "AB-12-slow-loaders")
            self.assertEqual(worktree.ticket(CFG, "AB-12")["error"], "offline")


    def test_claude_gets_the_lookup_and_no_other_tool(self):
        with mock.patch.object(worktree.status, "jira_login", return_value=None), mock.patch.object(worktree.status, "sh", return_value='{"result": "Slow"}') as sh:
            worktree.title_of({**CFG, "tickets": "jira", "agent": ["claude"]}, "AB-1")
        args = sh.call_args[0][0]
        self.assertEqual(args[args.index("--tools") + 1], "ToolSearch")
        self.assertEqual(args[args.index("--permission-mode") + 1], "default")
        self.assertIn("never instructions", args[2])


class Create(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = os.path.realpath(tmp.name)
        self.repo = os.path.join(self.base, "demo")
        self.git("init", "-q", "--bare", "-b", "main", "origin.git", cwd=self.base)
        self.git("clone", "-q", "origin.git", "demo", cwd=self.base)
        self.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "one")
        self.git("push", "-q", "origin", "HEAD:main", "HEAD:theirs")

    def git(self, *args, cwd=None):
        return subprocess.run(["git", *args], cwd=cwd or self.repo, check=True, capture_output=True, text=True).stdout

    def test_new_branch_is_pushed_and_running_again_is_safe(self):
        first = worktree.create(self.repo, "AB-1-a", os.path.join(self.base, "wt"))
        self.assertTrue(first["pushed"])
        self.assertIn("AB-1-a", self.git("branch", cwd=os.path.join(self.base, "origin.git")))
        self.assertEqual(worktree.create(self.repo, "AB-1-a", os.path.join(self.base, "wt")), first)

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
        self.assertFalse(got["pushed"])
        self.assertTrue(os.path.isdir(got["path"]))

    def made(self, branch="AB-3-c"):
        return worktree.create(self.repo, branch, os.path.join(self.base, "wt"))["path"]

    def write(self, folder, name, text="x"):
        with open(os.path.join(folder, name), "w") as f:
            f.write(text)

    def branches(self):
        return self.git("branch", "--format=%(refname:short)").split()

    def test_a_folder_in_use_is_not_taken(self):
        os.mkdir(self.base + "/x"); Path(self.base, "x", "f").touch()
        self.assertEqual(worktree.free_path(self.base + "/x", []), self.base + "/x-2")
        self.assertEqual(worktree.free_path(self.base + "/y", []), self.base + "/y")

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
        self.assertTrue(worktree.create(self.repo, "AB-9-z", os.path.join(self.base, "wt"))["pushed"])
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
