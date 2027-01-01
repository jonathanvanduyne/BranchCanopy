"""Run: python3 -m unittest discover -s tests. Updating, with a repository in a temporary folder in place of the one on GitHub, and never your Herdr."""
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

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "mod"))
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import install
import update

NOTES = """# What is new

## 2 January
### New
- **Penguins.** They [wave](https://x.y).
### Fixed
- An emoji in `a name`
  opens
### Else
- hidden

## 1 January
### Better
- Faster
"""


class Notes(unittest.TestCase):
    def test_the_notes_as_the_window_gets_them(self):
        self.assertEqual(update.notes(NOTES), [
            {"date": "2 January", "items": [{"kind": "New", "title": "Penguins.", "text": "They wave.", "named": True, "line": 5}, {"kind": "Fixed", "title": "An emoji in a name opens", "text": "", "named": False, "line": 7}]},
            {"date": "1 January", "items": [{"kind": "Better", "title": "Faster", "text": "", "named": False, "line": 14}]}])
        self.assertEqual([i["title"] for i in update.news(NOTES, NOTES.replace("- Faster", ""))], ["Faster"])
        self.assertEqual((update.notes(""), update.notes(None), update.notes("- x\n### New\n- y"), update.news("", NOTES)), ([], [], [], []))

    def test_the_real_ones_can_all_be_read(self):
        text = (HERE / "CHANGELOG.md").read_text(encoding="utf-8")
        found = [i for d in update.notes(text) for i in d["items"]]
        self.assertEqual(len(found), sum(line.startswith("- ") for line in text.splitlines()), "a line is in no group, or in one with another name")
        self.assertEqual(len({i["title"] for i in found}), len(found), "two have the same name: then the second never shows as new")
        self.assertFalse([i for i in found if len(i["title"]) > 110], "a long one needs a short name in bold")


class Updating(unittest.TestCase):
    def setUp(self):
        self.dir = Path(os.path.realpath(tempfile.mkdtemp()))
        self.addCleanup(shutil.rmtree, self.dir, ignore_errors=True)  # git's own files can't be deleted on Windows
        self.app, self.src = self.dir / "herdr app", self.dir / "src"
        self.app.mkdir()
        shutil.copytree(HERE / "mod", self.src / "mod", ignore=shutil.ignore_patterns("__pycache__"))
        for name in install.KEPT:
            shutil.copyfile(HERE / name, self.src / name)
        self.git("init", "-q", "-b", "main")
        self.commit("First", {"CHANGELOG.md": "## 1 January\n### New\n- One\n"})
        for patch in (mock.patch.object(update, "HOME", str(self.app)), mock.patch.object(update, "PLACE", str(self.app / "canopy-data" / "update")), mock.patch.object(update, "SOURCE", str(self.src)),
                      mock.patch.object(update.system, "herdr", lambda: None)):
            patch.start()
            self.addCleanup(patch.stop)
        self.by_hand()

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", "-C", str(self.src), *args], check=True, capture_output=True, encoding="utf-8").stdout.strip()

    def commit(self, words, files):
        for name, text in files.items():
            if text is None:
                (self.src / name).unlink()
            else:
                (self.src / name).write_text(text, encoding="utf-8")
        self.git("add", "-A")
        self.git("commit", "-qm", words)

    def by_hand(self):
        r = subprocess.run([sys.executable, str(self.src / "install.py"), "--no-switch"], capture_output=True, encoding="utf-8", env={**os.environ, "HERDR_APP_HOME": str(self.app)})
        self.assertEqual(r.returncode, 0, r.stderr)

    def has(self, name):
        return (self.app / "mods" / "canopy" / name).read_text(encoding="utf-8")

    def test_from_what_is_new_to_having_it_and_back_along_the_timeline(self):
        got = update.state()
        self.assertEqual((got["now"]["branch"], got["now"]["changed"], got["newer"], got["fresh"], got["tries"]), ("main", False, False, [], []))
        self.assertEqual(self.stops(got), [("One", True, False)], "before GitHub was asked, only what is here is known")
        self.assertFalse(update.state("ask")["newer"])
        self.commit("Second", {"CHANGELOG.md": "## 2 January\n### New\n- Two\n## 1 January\n### New\n- One\n", "mod/new-part.js": "// two\n"})
        self.assertFalse(update.state("quiet")["newer"], "it asked just now")
        got = update.state("ask")
        self.assertEqual((got["newer"], [i["title"] for i in got["news"]], self.stops(got)), (True, ["Two"], [("Two", False, True), ("One", True, True)]))

        update.run("main")
        got = update.state()
        self.assertEqual((got["going"]["state"], got["newer"], got["now"]["sha"], [i["title"] for i in got["fresh"]]), ("done", False, self.git("rev-parse", "HEAD"), ["Two"]))
        self.assertEqual(self.has("new-part.js"), "// two\n")
        with mock.patch.object(sys, "argv", ["update.py", "seen"]), mock.patch("builtins.print"):
            update.main()
        self.assertEqual(update.state()["fresh"], [], "it shows once")

        update.run("main", got["stops"][1]["sha"])
        got = update.state()
        self.assertEqual((got["going"]["state"], got["newer"], got["fresh"], self.stops(got)), ("done", True, [], [("Two", False, True), ("One", True, True)]))
        self.assertFalse((self.app / "mods" / "canopy" / "new-part.js").exists())
        update.run("main")  # and forward again
        self.assertEqual(self.has("new-part.js"), "// two\n")

    def stops(self, got):
        return [(s["title"], s["had"], s["can"]) for s in got["stops"]]

    def test_the_timeline_knows_what_came_at_once_and_from_where(self):
        self.commit("Two (#12)", {"CHANGELOG.md": "## 2 January\n### New\n- **Moon.** It is grey. It is far.\n- **Sun.**\n### Fixed\n- A star. It blinked.\n## 1 January\n### Better\n- Late\n### New\n- One\n"})
        two = self.git("rev-parse", "HEAD")
        with mock.patch.dict(os.environ, {"GIT_COMMITTER_DATE": f"{int(time.time()) + 60} +0000"}):
            self.commit("Three", {"CHANGELOG.md": "## 2 January\n### New\n- **Moon.** It is grey. It is far.\n- **Sun.**\n### Fixed\n- A comet. It was late\n- A star. It blinked.\n## 1 January\n### Better\n- Late\n### New\n- One\n"})
        stops = update.state("ask")["stops"]
        self.assertEqual([(s["day"], s["pr"], s["title"], s["text"], [m["title"] for m in s["more"]]) for s in stops], [
            ("2 January", None, "A comet", "It was late", []),
            ("2 January", 12, "Moon", "It is grey. It is far.", ["A star. It blinked."]),
            ("2 January", None, "Sun", "", []),
            ("1 January", None, "Late", "", []),
            ("1 January", None, "One", "", [])])
        self.assertEqual([s["sha"] == two for s in stops], [False, True, False, False, False], "one commit is one version to go to")
        self.assertEqual([s["can"] for s in stops], [True, True, False, False, True])

    def test_no_way_back_to_one_that_cannot_update_itself(self):
        code = (self.src / "mod" / "update.py").read_text(encoding="utf-8")
        self.commit("Without", {"CHANGELOG.md": "## 1 January\n### New\n- Two\n- One\n", "mod/update.py": None})
        self.commit("With", {"mod/update.py": code})
        self.assertEqual(self.stops(update.state("ask")), [("Two", False, False), ("One", True, True)])

    def test_a_branch_to_try_out(self):
        self.git("checkout", "-q", "-b", "feat/moon")
        self.commit("As grey as the moon", {"mod/moon.js": "// moon\n", "CHANGELOG.md": "## 2 January\n### Fixed\n- A star\n### New\n- **Moon.** It is grey.\n## 1 January\n### New\n- One\n"})
        self.git("update-ref", "refs/pull/7/head", "HEAD")
        self.git("checkout", "-q", "-b", "quiet", "main")
        self.commit("Nothing to see", {"mod/quiet.js": "// shh\n"})
        self.git("checkout", "-q", "main")
        got = update.state("ask")["tries"]
        self.assertEqual([(b["branch"], b["pr"], b["title"], b["text"], [m["title"] for m in b["more"]], b["can"]) for b in got], [("feat/moon", 7, "Moon", "It is grey.", ["A star"], True)], "one that says nothing new isn't on the timeline")
        update.run("feat/moon")
        self.assertEqual((update.state()["now"]["branch"], self.has("moon.js")), ("feat/moon", "// moon\n"))
        self.git("checkout", "-q", "feat/moon")
        self.commit("Greyer", {"mod/moon.js": "// greyer\n"})
        self.assertTrue(update.state("ask")["newer"], "the branch that you try got newer")
        self.git("checkout", "-q", "main")
        self.git("merge", "-q", "--squash", "feat/moon")
        self.git("commit", "-qm", "Moon (#7)")
        got = update.state("ask")
        self.assertEqual((got["tries"], got["stops"][0]["pr"]), ([], 7), "once it is merged, it is on the line itself")
        update.run("main", got["stops"][-1]["sha"])
        self.assertEqual((update.state()["now"]["branch"], (self.app / "mods" / "canopy" / "moon.js").exists()), ("main", False))

    def test_what_goes_wrong_leaves_your_version(self):
        before = self.has("main.js")
        self.git("checkout", "-q", "-b", "old")
        self.commit("From before", {"mod/update.py": None})
        self.git("checkout", "-q", "main")
        self.git("checkout", "-q", "-b", "bad")
        self.commit("Bad", {"install.py": "raise SystemExit('no such luck')\n", "mod/main.js": "bad"})
        for to, words in {"old": "no way back", "bad": "no such luck", "gone": "gone"}.items():
            update.run(to)
            got = update.state()["going"]
            self.assertEqual((got["state"], words in got["error"]), ("failed", True), got)
            self.assertEqual(self.has("main.js"), before)
        with mock.patch.object(update, "SOURCE", str(self.dir / "nowhere")):
            self.assertIn("GitHub", update.state("ask")["error"])
            update.run("main")
            self.assertEqual(update.state()["going"]["state"], "failed")

    def test_one_that_fails_halfway_leaves_your_version_too(self):
        was = self.has("main.js")
        self.commit("Half", {"install.py": f"from pathlib import Path\nPath({str(self.app / 'mods' / 'canopy' / 'main.js')!r}).write_text('half')\nraise SystemExit('disk full')\n"})
        update.run("main")
        self.assertIn("disk full", update.state()["going"]["error"])
        self.assertEqual(self.has("main.js"), was)

    def test_what_you_saw_is_what_you_get(self):
        self.commit("Seen", {"mod/new-part.js": "// seen\n"})
        seen = update.state("ask")["tip"]
        self.commit("Later", {"mod/new-part.js": "// later\n"})
        update.run("main", seen)
        self.assertEqual((self.has("new-part.js"), update.state()["newer"]), ("// seen\n", True))
        self.git("commit", "-q", "--amend", "-m", "Written anew")
        update.run("main", "0" * 40)
        self.assertIn("anew", update.state()["going"]["error"])

    def test_offline_once_is_not_offline_for_a_day(self):
        update.state("ask")
        update.save(update.at("looked.json"), {"at": time.time() - 2 * update.DAILY})
        with mock.patch.object(update, "fetch", side_effect=RuntimeError("could not resolve host")) as asked:
            self.assertEqual([update.state("quiet")["error"] for _ in range(2)], ["Couldn't reach GitHub"] * 2)
            self.assertEqual(asked.call_count, 1, "not at every look")
            looked = update.load(update.at("looked.json"), {})
            update.save(update.at("looked.json"), {**looked, "tried": time.time() - update.AGAIN - 1})
            update.state("quiet")
            self.assertEqual(asked.call_count, 2)

    @unittest.skipIf(os.name == "nt", "Windows has no such rights")
    def test_only_you_can_read_what_it_keeps(self):
        self.assertEqual((self.app / "canopy-data").stat().st_mode & 0o777, 0o700)
        update.save(self.dir / "plans.json", {})
        self.assertEqual((self.dir / "plans.json").stat().st_mode & 0o777, 0o600)

    def test_herdr_looks_at_it_first(self):
        self.commit("Half", {"mod/main.js": "("})
        real = update.system.run
        with mock.patch.object(update.system, "herdr", lambda: "herdr-app"), mock.patch.object(update.system, "run", lambda args, **more: mock.Mock(returncode=1) if args[0] == "herdr-app" else real(args, **more)):
            update.run("main")
        self.assertIn("mistake", update.state()["going"]["error"])
        self.assertNotEqual(self.has("main.js"), "(")

    def test_only_a_branch_can_be_asked_for(self):
        with mock.patch.object(update.system, "launch") as started:
            for bad in ("--upload-pack=x", "../x", "a b", "", "a;b", "$(x)", "a\nb"):
                with self.assertRaises(RuntimeError, msg=bad):
                    update.start(bad)
            started.assert_not_called()
            update.start("feat/moon-2.0")
            started.assert_called_once()

    def test_one_at_a_time_and_one_that_was_cut_off_says_so(self):
        lock = update.system.hold(update.at("lock"))
        update.save(update.at("going.json"), {"to": "main", "state": "running", "at": time.time() - 60})
        update.run("main")
        self.assertEqual(update.going()["state"], "running")
        os.close(lock)
        self.assertEqual(update.going()["state"], "failed")

    def test_changes_of_your_own_are_kept(self):
        (self.src / "mod" / "mine.js").write_text("// mine\n")
        self.by_hand()
        self.assertTrue(update.state()["now"]["changed"])
        self.git("stash", "-qu")
        self.commit("Next", {"mod/next.js": "// next\n"})
        update.run("main")
        self.assertFalse((self.app / "mods" / "canopy" / "mine.js").exists())
        subprocess.run([sys.executable, update.at("before", "install.py"), "--no-switch"], check=True, capture_output=True, env={**os.environ, "HERDR_APP_HOME": str(self.app)})
        self.assertEqual(self.has("mine.js"), "// mine\n")

    def test_in_the_background_while_its_own_files_change(self):
        self.commit("Second", {"mod/new-part.js": "// two\n"})
        own = self.app / "mods" / "canopy" / "update.py"
        own.write_text(own.read_text(encoding="utf-8").replace('SOURCE = "https://github.com/jonathanvanduyne/BranchCanopy.git"', f"SOURCE = {str(self.src)!r}"), encoding="utf-8")
        subprocess.run([sys.executable, str(own), "to", "main"], check=True, capture_output=True)
        end = time.time() + 60
        while update.going()["state"] == "running" and time.time() < end:
            time.sleep(0.2)
        self.assertEqual((update.going()["state"], self.has("new-part.js")), ("done", "// two\n"), update.going())


if __name__ == "__main__":
    unittest.main()
