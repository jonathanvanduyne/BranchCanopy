"""Remembering what a request changed and going back, in a made-up repo whose own git must notice nothing."""
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import system
import undo


class Undo(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True) if sys.version_info >= (3, 10) else tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = os.path.realpath(folder.name)
        self.repo, self.data = Path(root, "app ü" if system.WINDOWS else "app: ü"), os.path.join(root, "data")
        self.repo.mkdir()
        for args in (["init", "-q"], ["config", "user.email", "a@example.com"], ["config", "user.name", "A"], ["config", "core.autocrlf", "false"], ["config", "commit.gpgsign", "false"]):
            self.git(*args)
        self.write("a.txt", "one\n")
        self.write("src/b.txt", "two\n")
        self.write(".gitignore", "secret\n")
        self.git("add", ".")
        self.git("commit", "-qm", "first")
        said = mock.patch("sessions.last", return_value="Do it")
        said.start()
        self.addCleanup(said.stop)

    def git(self, *args):
        return subprocess.run(["git", *args], cwd=self.repo, check=True, stdout=subprocess.PIPE).stdout.decode()

    def write(self, name, text):
        (self.repo / name).parent.mkdir(parents=True, exist_ok=True)
        (self.repo / name).write_bytes(text.encode())

    def read(self, name):
        return (self.repo / name).read_bytes().decode()

    def store(self):
        return undo.Store(self.data, str(self.repo))

    def request(self, change):
        s = self.store()
        s.add(s.tree())
        s.keep()
        change()
        s = self.store()
        s.close(s.tree())
        s.keep()
        return s.entries[-1]["id"] if s.entries else None

    def test_there_and_back_again(self):
        self.write("mine.txt", "not committed\n")
        self.git("add", "mine.txt")

        def change():
            self.write("a.txt", "changed\n")
            self.write("new/deep/c.txt", "new\n")
            (self.repo / "src/b.txt").unlink()
            (self.repo / "mine.txt").unlink()
        before = (self.git("write-tree"), self.git("for-each-ref"), self.git("count-objects"))
        first = self.request(change)
        self.assertEqual((self.store().entries[-1]["files"], self.store().entries[-1]["label"]), (4, "Do it"))
        self.assertEqual(undo.back(self.store(), first), {"files": 4, "kept": []})
        self.assertEqual((self.read("a.txt"), self.read("src/b.txt"), self.read("mine.txt")), ("one\n", "two\n", "not committed\n"))
        self.assertFalse((self.repo / "new").exists())
        self.assertEqual((self.git("write-tree"), self.git("for-each-ref"), self.git("count-objects")), before)
        undo.back(self.store(), self.store().entries[-1]["id"])
        self.assertEqual((self.read("a.txt"), self.read("new/deep/c.txt")), ("changed\n", "new\n"))
        self.assertFalse((self.repo / "src").exists())

    def test_a_commit_by_the_ai_stays(self):
        def change():
            self.write("a.txt", "changed\n")
            self.git("commit", "-qam", "second")
        asked = self.request(change)
        undo.back(self.store(), asked)
        self.assertEqual((self.read("a.txt"), self.git("log", "--format=%s").split()), ("one\n", ["second", "first"]))

    def test_a_request_that_changed_nothing_is_not_listed(self):
        self.assertIsNone(self.request(lambda: None))

    def test_ignored_and_large_files_are_never_touched(self):
        self.write("tool", "small\n")

        def change():
            (self.repo / "tool").unlink()
            with open(self.repo / "tool", "wb") as f:
                f.truncate(undo.LARGE + 1)
            self.write("secret", "key\n")
            self.write("a.txt", "changed\n")
        asked = self.request(change)
        got = undo.back(self.store(), asked)
        self.assertEqual((got, self.read("a.txt"), self.read("secret")), ({"files": 1, "kept": ["tool"]}, "one\n", "key\n"))
        self.assertEqual((self.repo / "tool").stat().st_size, undo.LARGE + 1)

    def test_not_while_the_chat_works(self):
        first = self.request(lambda: self.write("a.txt", "x\n"))
        s = self.store()
        s.add(s.tree())
        with self.assertRaisesRegex(RuntimeError, "still working"):
            undo.back(s, first)

    def test_a_conflict_can_be_remembered(self):
        self.git("checkout", "-qb", "other")
        self.write("a.txt", "theirs\n")
        self.git("commit", "-qam", "theirs")
        self.git("checkout", "-q", "-")
        self.write("a.txt", "ours\n")
        self.git("commit", "-qam", "ours")
        subprocess.run(["git", "merge", "-q", "other"], cwd=self.repo, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        first = self.request(lambda: self.write("a.txt", "both\n"))
        undo.back(self.store(), first)
        self.assertIn("<<<<<<<", self.read("a.txt"))

    def test_old_copies_go(self):
        self.request(lambda: self.write("a.txt", "x\n"))
        s = self.store()
        s.entries[0]["at"] = int((time.time() - 20 * 86400) * 1000)
        old = Path(s.root, "objects", "2020-01-01")
        old.mkdir()
        s.keep()
        self.assertEqual((s.entries, old.exists()), ([], False))


if __name__ == "__main__":
    unittest.main()
