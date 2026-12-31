import os
import subprocess
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "mods" / "canopy"))
import source
import test_branch
import undo


class Source(unittest.TestCase):
    """The worktree of test_branch, with a commit that only it has, a changed file and a new one."""
    git, write, made, commit, head = (getattr(test_branch.Branch, name) for name in ("git", "write", "made", "commit", "head"))

    def setUp(self):
        test_branch.Branch.setUp(self)
        self.data = os.path.join(self.base, "data")
        self.commit(self.path, "a", "one")
        self.write(self.path, "a", "two")
        os.mkdir(os.path.join(self.path, "sub"))
        self.write(self.path, "sub/new file", "new")

    def read(self, name):
        file = Path(self.path, name)
        return file.read_text(encoding="utf-8") if file.exists() else None

    def files(self):
        return self.git("status", "--porcelain", "-uall", cwd=self.path).splitlines()

    def test_state(self):
        got = source.state(self.path)
        self.assertEqual([(c["text"], c["here"]) for c in got["commits"]], [("write a", True), ("one", False)])
        self.assertEqual(got["stashes"], [])
        by = {b["name"]: b for b in got["branches"]}
        self.assertEqual((by["AB-7-a"]["here"], by["main"]["here"], by["theirs"]["remote"]), (True, False, True))
        self.assertEqual(os.path.realpath(by["main"]["folder"]), os.path.realpath(self.repo))
        self.assertNotIn("HEAD", by)

    def test_state_of_a_repository_without_commits(self):
        self.git("init", "-q", "fresh", cwd=self.base)
        self.assertEqual(source.state(os.path.join(self.base, "fresh")), {"commits": [], "stashes": [], "branches": []})

    def test_discard_keeps_what_is_staged_and_can_be_taken_back(self):
        self.git("add", "a", cwd=self.path)
        self.write(self.path, "a", "three")
        self.assertEqual(source.discard(self.data, self.path, []), {"files": 2})
        self.assertEqual((self.read("a"), self.read("sub/new file"), self.files()), ("two", None, ["M  a"]))
        store = undo.Store(self.data, self.path)
        self.assertEqual((store.entries[-1]["label"], store.entries[-1]["files"]), ("Discarded 2 files", 2))
        undo.back(store, store.entries[-1]["id"])
        self.assertEqual((self.read("a"), self.read("sub/new file")), ("three", "new"))

    def test_discard_one_file(self):
        source.discard(self.data, self.path, ["a"])
        self.assertEqual((self.read("a"), self.read("sub/new file")), ("one", "new"))
        source.discard(self.data, self.path, ["sub/new file"])
        self.assertFalse(Path(self.path, "sub").exists())

    def test_discard_touches_only_what_git_lists(self):
        self.write(self.path, ".gitignore", "secret\n")
        self.write(self.path, "secret", "keep me")
        outside = os.path.join(self.base, "outside")
        Path(outside).write_text("x", encoding="utf-8")
        for name in ("secret", "../outside", outside, ".", "*", ":/"):
            with self.assertRaisesRegex(RuntimeError, "Nothing to discard"):
                source.discard(self.data, self.path, [name])
        self.assertEqual((self.read("secret"), self.read("a"), Path(outside).exists()), ("keep me", "two", True))

    def test_discard_refuses_what_it_cannot_keep(self):
        with mock.patch.object(undo, "LARGE", 1), self.assertRaisesRegex(RuntimeError, "too large"):
            source.discard(self.data, self.path, [])
        self.assertEqual((self.read("a"), self.read("sub/new file")), ("two", "new"))

    def test_discard_waits_for_the_chat(self):
        store = undo.Store(self.data, self.path)
        store.add(store.tree())
        store.keep()
        with self.assertRaisesRegex(RuntimeError, "still working"):
            source.discard(self.data, self.path, ["a"])
        self.assertEqual(self.read("a"), "two")

    def test_stash_and_back(self):
        source.stash(self.path, "for later")
        self.assertEqual(self.files(), [])
        s, = source.state(self.path)["stashes"]
        self.assertEqual((s["text"], s["branch"]), ("for later", "AB-7-a"))
        self.assertEqual(source.unstash(self.path, s["hash"], True), {"conflicts": [], "kept": True})
        self.assertEqual((self.read("a"), self.read("sub/new file")), ("two", "new"))
        self.git("checkout", "-q", "--", "a", cwd=self.path)
        self.git("clean", "-fdq", cwd=self.path)
        source.unstash(self.path, s["hash"], False)
        self.assertEqual((self.read("a"), source.state(self.path)["stashes"]), ("two", []))
        with self.assertRaisesRegex(RuntimeError, "gone"):
            source.unstash(self.path, s["hash"], False)

    def test_a_stash_without_a_name_and_nothing_to_stash(self):
        source.stash(self.path, "")
        self.assertEqual([(s["text"], s["branch"]) for s in source.state(self.path)["stashes"]], [("Without a name", "AB-7-a")])
        with self.assertRaisesRegex(RuntimeError, "nothing to put away"):
            source.stash(self.path, "")

    def test_a_stash_that_conflicts_stays(self):
        source.stash(self.path, "mine")
        self.commit(self.path, "a", "other")
        hash = source.state(self.path)["stashes"][0]["hash"]
        self.assertEqual(source.unstash(self.path, hash, False), {"conflicts": ["a"], "kept": True})
        self.assertEqual(len(source.state(self.path)["stashes"]), 1)
        with self.assertRaisesRegex(RuntimeError, "conflicts"):
            source.discard(self.data, self.path, [])

    def test_drop_finds_a_stash_that_moved(self):
        source.stash(self.path, "first")
        first = source.state(self.path)["stashes"][0]["hash"]
        self.write(self.path, "a", "four")
        source.stash(self.path, "second")
        self.git("stash", "drop", "-q", source.stash_at(self.path, first), cwd=self.path)
        self.assertEqual([s["text"] for s in source.state(self.path)["stashes"]], ["second"])

    def test_undo_the_last_commit(self):
        self.assertEqual(source.undo_commit(self.path, self.head()), {"message": "write a"})
        self.assertEqual(self.read("a"), "two")
        self.assertIn("AM a", self.files())

    def test_amend(self):
        self.git("add", "a", cwd=self.path)
        source.amend(self.path, self.head(), "better words")
        self.assertEqual(self.git("log", "-1", "--format=%s", cwd=self.path).strip(), "better words")
        self.assertEqual(self.files(), ['?? "sub/new file"'])
        source.amend(self.path, self.head(), "")
        self.assertEqual((self.git("log", "-1", "--format=%s", cwd=self.path).strip(), self.files()), ("better words", []))

    def test_a_commit_others_can_have_stays(self):
        old = self.head()
        self.git("push", "-q", "origin", "HEAD", cwd=self.path)
        for change in (lambda: source.undo_commit(self.path, old), lambda: source.amend(self.path, old, "x")):
            with self.assertRaisesRegex(RuntimeError, "already on the remote"):
                change()
        self.commit(self.path, "a", "newer")
        with self.assertRaisesRegex(RuntimeError, "newer commit"):
            source.undo_commit(self.path, old)
        self.assertNotEqual(self.head(), old)

    def test_branches(self):
        source.stash(self.path, "")
        self.git("switch", "-q", "--no-track", "-c", source.named(self.path, "try"), cwd=self.path)
        source.rename(self.path, "tried")
        self.assertEqual(source.branch_of(self.path), "tried")
        source.switch(self.path, "theirs")
        self.assertEqual(self.git("rev-parse", "--abbrev-ref", "@{u}", cwd=self.path).strip(), "origin/theirs")
        with self.assertRaisesRegex(RuntimeError, "on the remote"):
            source.rename(self.path, "x")
        with self.assertRaisesRegex(RuntimeError, "worktree of its own"):
            source.switch(self.path, "main")
        self.git("branch", "-q", "--no-track", "same", "theirs", cwd=self.path)
        self.assertEqual(source.delete(self.path, "same", False), {"lost": 0})
        self.git("branch", "-q", "-D", "AB-7-a", cwd=self.path)
        self.assertEqual(source.delete(self.path, "tried", False), {"lost": 1})
        self.assertEqual(source.delete(self.path, "tried", True), {"lost": 0})
        self.assertNotIn("tried", [b["name"] for b in source.state(self.path)["branches"]])
        with self.assertRaisesRegex(RuntimeError, "doesn't delete main"):
            source.delete(self.path, "main", True)
        for bad in ("a b", "-f", "@{-1}", "", "a..b"):
            with self.assertRaises(RuntimeError):
                source.named(self.path, bad)

    def test_give_up_on_a_merge(self):
        source.stash(self.path, "")
        self.commit(self.other, "a", "theirs", push="main")
        self.git("fetch", "-q", cwd=self.path)
        subprocess.run(["git", "merge", "-q", "origin/main"], cwd=self.path, capture_output=True)
        with self.assertRaisesRegex(RuntimeError, "merge is open"):
            source.stash(self.path, "")
        source.abort(self.data, self.path)
        self.assertEqual((self.read("a"), self.files()), ("one", []))
        with self.assertRaisesRegex(RuntimeError, "No merge"):
            source.abort(self.data, self.path)
