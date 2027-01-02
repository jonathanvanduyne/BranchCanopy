"""Which worktrees change the same lines, with real git: what it says has to be what a merge then does."""
import os
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import clash


class Clash(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(ignore_cleanup_errors=True) if sys.version_info >= (3, 10) else tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(os.path.realpath(folder.name))
        self.home = self.root / "zoo"
        self.home.mkdir()
        for args in (["init", "-q", "-b", "main"], ["config", "user.email", "a@example.com"], ["config", "user.name", "A"], ["config", "core.autocrlf", "false"], ["config", "commit.gpgsign", "false"]):
            self.git(self.home, *args)
        self.write(self.home, "map.txt", self.text())
        self.write(self.home, "other.txt", self.text())
        self.commit(self.home)
        self.git(self.home, "update-ref", "refs/remotes/origin/main", "HEAD")
        self.a, self.b = self.tree("a"), self.tree("b")

    def git(self, path, *args, check=True):
        return subprocess.run(["git", *args], cwd=path, check=check, stdout=subprocess.PIPE, stderr=subprocess.PIPE)

    def tree(self, name, at="main"):
        self.git(self.home, "worktree", "add", "-q", "-b", name, str(self.root / name), at)
        return self.root / name

    def text(self, **changed):
        return "".join(f"{changed.get(f'n{i}', f'line {i}')}\n" for i in range(1, 21))

    def write(self, path, name, text):
        (path / name).parent.mkdir(parents=True, exist_ok=True)
        (path / name).write_bytes(text if isinstance(text, bytes) else text.encode())

    def commit(self, path):
        self.git(path, "add", "-A")
        self.git(path, "commit", "-qm", "x")

    def look(self, default="main"):
        found = clash.look(str(self.a), default, [str(self.b)])
        return [(f["path"], f["line"]) for r in found for f in r["files"]]

    def test_the_same_lines_and_others(self):
        self.write(self.a, "map.txt", "new\n" + self.text(n5="mine"))
        self.write(self.b, "map.txt", self.text(n15="theirs"))
        self.assertEqual(self.look(), [], "git merges these by itself")
        self.write(self.b, "map.txt", self.text(n5="theirs"))
        self.assertEqual(self.look(), [("map.txt", 6)], "not committed, and the line is where it is now")
        self.commit(self.a)
        self.commit(self.b)
        self.assertEqual(self.look(), [("map.txt", 6)])
        self.assertEqual(clash.look(str(self.b), "main", [str(self.a)])[0]["files"][0]["line"], 5)

    def test_the_same_change_is_no_clash(self):
        for path in (self.a, self.b):
            self.write(path, "map.txt", self.text(n5="both"))
            self.write(path, "new.txt", "both\n")
        self.assertEqual(self.look(), [])
        self.commit(self.b)
        self.assertEqual(self.look(), [], "also when only one of them has committed it")

    def test_new_deleted_and_binary_files(self):
        self.write(self.a, "new.txt", "mine\n")
        self.write(self.b, "new.txt", "theirs\n")
        self.write(self.a, "map.txt", self.text(n5="mine"))
        os.remove(self.b / "map.txt")
        self.write(self.a, "a.png", b"\0mine")
        self.write(self.b, "a.png", b"\0theirs")
        self.assertEqual(self.look(), [("a.png", 1), ("map.txt", 5), ("new.txt", 1)])
        for path in (self.a, self.b):
            self.write(path, "a.png", b"\0both")
            self.write(path, "new.txt", "x\n")
            (path / "map.txt").unlink(missing_ok=True)
        self.assertEqual(self.look(), [])

    def test_what_came_from_main_isnt_theirs(self):
        self.write(self.home, "map.txt", self.text(n5="from main"))
        self.commit(self.home)
        self.git(self.home, "update-ref", "refs/remotes/origin/main", "HEAD")
        self.git(self.b, "merge", "-q", "main")
        self.write(self.a, "map.txt", self.text(n5="mine"))
        self.assertEqual(self.look(), [])
        self.assertEqual(self.look("nowhere"), [("map.txt", 5)], "without a default branch that can't be told")

    def test_a_branch_on_top_of_another(self):
        self.write(self.a, "map.txt", self.text(n5="mine"))
        self.commit(self.a)
        self.git(self.b, "reset", "-q", "--hard", "a")
        self.write(self.b, "map.txt", self.text(n5="mine, and more"))
        self.assertEqual(self.look(), [], "it builds on the change, and doesn't fight it")
        self.write(self.a, "map.txt", self.text(n5="mine again"))
        self.assertEqual(self.look(), [("map.txt", 5)])

    def test_odd_names_links_and_what_cant_be_read(self):
        odd = "a b'ü$(x).txt"
        for path, text in ((self.a, "mine\n"), (self.b, "theirs\n")):
            self.write(path, odd, text)
        self.assertEqual(self.look(), [(odd, 1)])
        self.assertEqual(clash.look(str(self.a), "main", [str(self.root / "gone"), str(self.b)])[0]["path"], str(self.b))
        before = (self.home / ".git/worktrees/a/index").read_bytes()
        self.look()
        self.assertEqual((self.home / ".git/worktrees/a/index").read_bytes(), before)

    def test_no_more_files_than_it_says(self):
        for path, text in ((self.a, "mine\n"), (self.b, "theirs\n")):
            for i in range(clash.FILES + 3):
                self.write(path, f"new/{i:03}.txt", text)
        found = clash.look(str(self.a), "main", [str(self.b)])[0]
        self.assertEqual((len(found["files"]), found["more"]), (clash.FILES, 3))

    def test_it_says_what_a_merge_does(self):
        rng, agreed = random.Random(7), {True: 0, False: 0}
        for _ in range(16):
            for path in (self.a, self.b):
                self.git(path, "reset", "-q", "--hard", "main")
                lines = [f"line {i}" for i in range(1, 21)]
                for _ in range(rng.randint(1, 3)):
                    i = rng.randrange(len(lines))
                    what = rng.choice(["change", "add", "drop"])
                    new = f"{rng.choice('xyz')}{rng.randint(1, 2)}"
                    lines[i:i + (what != "add")] = [] if what == "drop" else [new]
                self.write(path, "map.txt", "".join(f"{l}\n" for l in lines))
            said = bool(self.look())
            for path in (self.a, self.b):
                self.git(path, "commit", "-qam", "x", "--allow-empty")
            self.assertEqual(said, self.git(self.a, "merge", "-q", "--no-edit", "b", check=False).returncode != 0,
                             (self.a / "map.txt").read_text() + "\n---\n" + self.git(self.b, "show", "HEAD:map.txt").stdout.decode())
            self.git(self.a, "merge", "--abort", check=False)
            agreed[said] += 1
        self.assertTrue(min(agreed.values()) > 2, agreed)


if __name__ == "__main__":
    unittest.main()
