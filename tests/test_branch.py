import os
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mod"))
import branch
import test_worktree

CFG = {"ticket": r"\b[A-Z][A-Z0-9]+-\d+", "jira": {"site": "https://x.atlassian.net"}}
WHO = {"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}


class Branch(unittest.TestCase):
    """A clone with a worktree on AB-7-a, and `other`, a second clone that plays a teammate."""
    git, write, made = test_worktree.Create.git, test_worktree.Create.write, test_worktree.Create.made

    def setUp(self):
        who = mock.patch.dict(os.environ, WHO)
        who.start()
        self.addCleanup(who.stop)
        test_worktree.Create.setUp(self)
        self.git("remote", "set-head", "origin", "main")
        self.path = self.made("AB-7-a")
        self.git("clone", "-q", "-b", "main", "origin.git", "other", cwd=self.base)
        self.other = os.path.join(self.base, "other")

    def commit(self, folder, name, text, push=None):
        self.write(folder, name, text)
        self.git("add", "-A", cwd=folder)
        self.git("commit", "-q", "-m", f"write {name}", cwd=folder)
        if push:
            self.git("push", "-q", "origin", f"HEAD:{push}", cwd=folder)

    def on_github(self, name):
        return self.git("rev-parse", name, cwd=os.path.join(self.base, "origin.git")).strip()

    def head(self):
        return self.git("rev-parse", "HEAD", cwd=self.path).strip()

    def test_push(self):
        self.commit(self.path, "a", "mine")
        self.assertEqual(branch.push(self.path), {"branch": "AB-7-a"})
        self.assertEqual(self.on_github("AB-7-a"), self.head())

    def test_push_never_forces_and_never_goes_to_main(self):
        self.commit(self.other, "b", "theirs", push="AB-7-a")
        self.commit(self.path, "a", "mine")
        with self.assertRaisesRegex(RuntimeError, "aren't here"):
            branch.push(self.path)
        with self.assertRaisesRegex(RuntimeError, "doesn't push to main"):
            branch.push(self.other)

    def test_push_refuses_a_default_branch_of_any_name_and_an_unknown_one(self):
        self.git("config", "remote.origin.followRemoteHEAD", "never")
        self.git("symbolic-ref", "HEAD", "refs/heads/theirs", cwd=os.path.join(self.base, "origin.git"))
        self.git("remote", "set-head", "origin", "--delete")
        self.git("switch", "-q", "theirs")
        self.commit(self.repo, "a", "mine")
        before = self.on_github("theirs")
        with self.assertRaisesRegex(RuntimeError, "theirs"):
            branch.push(self.repo)
        self.git("symbolic-ref", "HEAD", "refs/heads/nowhere", cwd=os.path.join(self.base, "origin.git"))
        with self.assertRaisesRegex(RuntimeError, "default"):
            branch.push(self.repo)
        self.assertEqual(self.on_github("theirs"), before)

    def test_update_merges_and_says_when_there_is_nothing(self):
        self.assertEqual(branch.update(self.path, "main")["state"], "current")
        self.commit(self.other, "b", "theirs", push="main")
        self.assertEqual(branch.update(self.path, "main")["state"], "merged")
        self.assertTrue(os.path.exists(os.path.join(self.path, "b")))

    def test_update_wants_your_changes_committed(self):
        self.commit(self.path, "a", "mine")
        self.write(self.path, "a", "more")
        with self.assertRaisesRegex(RuntimeError, r"\(1 file\)"):
            branch.update(self.path, "main")

    def test_conflicts_are_undone_unless_kept(self):
        self.commit(self.other, "a", "theirs", push="main")
        self.commit(self.path, "a", "mine")
        before = self.head()
        self.assertEqual(branch.update(self.path, "main"), {"state": "conflicts", "files": ["a"]})
        self.assertFalse(branch.merging(self.path))
        self.assertEqual((self.head(), self.git("status", "--porcelain", cwd=self.path)), (before, ""))
        self.assertEqual(branch.update(self.path, "main", keep=True)["files"], ["a"])
        self.assertTrue(branch.merging(self.path))
        self.assertEqual(branch.update(self.path, "main", keep=True)["files"], ["a"])  # asked again: still the same merge
        with self.assertRaisesRegex(RuntimeError, "already open"):
            branch.update(self.path, "main")

    def test_draft_fills_the_template(self):
        os.mkdir(os.path.join(self.path, ".github"))
        self.commit(self.path, ".github/pull_request_template.md", "## Description\n\n## Related Ticket\n\n## Added Tests\n")
        got = branch.draft(CFG, self.path, {"AB-7": "Sort the list"})
        self.assertEqual((got["title"], got["commits"], got["dirty"]), ("AB-7: Sort the list", 1, 0))
        self.assertEqual(got["body"], "## Description\n- write .github/pull_request_template.md\n\n\n## Related Ticket\n[AB-7](https://x.atlassian.net/browse/AB-7)\n\n\n## Added Tests\n")
        self.assertEqual(branch.draft(CFG, self.path, {})["title"], "AB-7: write .github/pull_request_template.md")
        self.assertEqual(branch.draft(CFG, self.path, {"": "In my own words"})["title"], "AB-7: In my own words")
        self.assertEqual(branch.draft(CFG, self.path, {"AB-7": "Sort the list", "": "In my own words"})["title"], "AB-7: Sort the list")
        own = branch.draft({**CFG, "jira": {**CFG["jira"], "sites": {branch.status.trees_of(self.path)[0]["path"]: "https://y.atlassian.net"}}}, self.path, {"y.atlassian.net/AB-7": "Sort the list"})
        self.assertIn("https://y.atlassian.net/browse/AB-7", own["body"])
        self.assertTrue(own["title"].startswith("AB-7: "), own["title"])

    def test_opening_a_pull_request_pushes_first(self):
        self.commit(self.path, "a", "mine")
        with mock.patch.object(branch.status, "place_of", return_value={"host": "github", "slug": "x/y"}), mock.patch.object(branch.status.github, "sh", return_value="note\nhttps://github.com/x/y/pull/4\n") as sh:
            self.assertEqual(branch.open_pr(CFG, self.path, "main", "T", "B", True), {"url": "https://github.com/x/y/pull/4"})
        self.assertEqual(self.on_github("AB-7-a"), self.head())
        self.assertIn("--draft", sh.call_args[0][0])


if __name__ == "__main__":
    unittest.main()
