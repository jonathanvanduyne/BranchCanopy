"""Run: python3 -m unittest discover -s tests. Updating, with a repository in a temporary folder in place of the one on GitHub, and never your Herdr."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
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
            {"date": "2 January", "items": [{"kind": "New", "title": "Penguins.", "text": "They wave.", "named": True}, {"kind": "Fixed", "title": "An emoji in a name opens", "text": "", "named": False}]},
            {"date": "1 January", "items": [{"kind": "Better", "title": "Faster", "text": "", "named": False}]}])
        self.assertEqual([i["title"] for i in update.news(NOTES, NOTES.replace("- Faster", ""))], ["Faster"])
        self.assertEqual((update.notes(""), update.notes(None), update.notes("- x\n### New\n- y"), update.news("", NOTES)), ([], [], [], []))

    def test_whatever_is_in_them_they_are_read_at_once(self):
        began = time.time()
        odd = update.notes("## 1 January\n### New\n- a" + "[" * 100_000 + "\n- \u200b\n- **A\u2028b.** C\x1bd\n" + "  more\n" * 1000)
        self.assertLess(time.time() - began, 1)
        self.assertEqual([(i["title"][:3], len(i["title"]) <= update.LONGEST, len(i["text"]) <= update.LONGEST) for i in odd[0]["items"]], [("a[[", True, True), ("Ab.", True, True)])
        self.assertEqual(update.plain("[a]" * 800), update.plain(("[a]" * 800)[:update.LONGEST]))

    def test_a_name_that_shows_as_nothing_or_reaches_over_others_is_none(self):
        odd = update.notes("## 1 January\n### New\n- \u3164\u2800\n- **.** x\n- Mo" + "\u0301\u200d" * 50 + "on, caf\u0065\u0301\n")
        self.assertEqual([i["title"] for i in odd[0]["items"]], ["Mo" + "\u0301\u200d" * 2 + "on, cafe\u0301"])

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
        self.assertEqual((got["newer"], self.stops(got)), (True, [("Two", False, True), ("One", True, True)]))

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

    def test_an_old_line_that_was_corrected_stays_where_it_was(self):
        for n, text in enumerate(["## 2 May\n### New\n- **Two.** Helo\n## 1 May\n### New\n- One\n", "## 3 May\n### New\n- Three\n## 2 May\n### New\n- **Two.** Hello\n## 1 May\n### New\n- One\n",
                                  "## 3 May\n### New\n- Three\n## 2 May\n### New\n- **Two.** Hello\n## 1 May\n### New\n- One!\n"]):
            with mock.patch.dict(os.environ, {"GIT_COMMITTER_DATE": f"{int(time.time()) + 60 * n} +0000"}):
                self.commit(f"Change (#{n + 2})", {"CHANGELOG.md": text})
        self.assertEqual([(s["title"], s["pr"], s["can"]) for s in update.state("ask")["stops"]], [("Three", 3, True), ("Two", 2, True), ("One!", None, False)], "the last one would lead to the newest version")

    def test_two_with_the_same_name_are_two(self):
        self.commit("Again", {"CHANGELOG.md": "## 2 January\n### New\n- One\n## 1 January\n### New\n- One\n"})
        self.assertEqual(self.stops(update.state("ask")), [("One", False, True), ("One", True, True)])

    def test_branches_that_are_odd_dont_keep_anybody_from_updating(self):
        new = "## 2 January\n### New\n- %s\n## 1 January\n### New\n- One\n"
        for name, text in {"fine": "Fine\u202e\x1b[1m", "odd\u2028name": "Odd", "long": "Long " + "[" * 50000, "huge": "x\n- y" * 60000}.items():
            self.git("checkout", "-q", "-b", name, "main")
            self.commit(name, {"CHANGELOG.md": new % text})
        self.git("checkout", "-q", "main")
        self.commit("Two", {"mod/new-part.js": "// two\n"})
        began = time.time()
        with mock.patch.dict(os.environ, {"GIT_CONFIG_COUNT": "1", "GIT_CONFIG_KEY_0": "log.showSignature", "GIT_CONFIG_VALUE_0": "true"}):
            got = update.state("ask")
        self.assertEqual(({t["title"][:6] for t in got["tries"]}, got["newer"], got["error"]), ({"Fine[1", "Long ["}, True, None))
        self.assertLess(max(len(t["title"]) for t in got["tries"]), update.LONGEST + 1)
        self.assertLess(time.time() - began, 20)
        with mock.patch.object(update, "tries", side_effect=ValueError("no")), mock.patch("sys.stderr"):
            os.remove(update.at("timeline.json"))
            self.assertEqual((update.state()["newer"], self.stops(update.state())), (True, [("One", True, False)]), "the update matters more than the timeline")
        update.state()
        update.save(update.at("timeline.json"), {**update.load(update.at("timeline.json"), {}), "tries": []})
        self.assertEqual(update.state()["tries"], [], "what was worked out is kept")
        with mock.patch.object(update, "__file__", str(HERE / "install.py")):
            self.assertEqual(len(update.state()["tries"]), 2, "but not by another version, which may draw it differently")
        update.save(update.at("timeline.json"), [])
        self.assertEqual(len(update.state()["tries"]), 2)

    def test_the_number_of_a_pull_request(self):
        self.git("checkout", "-q", "-b", "moon")
        self.commit("Moon", {"CHANGELOG.md": "## 2 January\n### New\n- **Moon.** Grey.\n## 1 January\n### New\n- One\n"})
        self.git("checkout", "-q", "main")
        self.assertEqual([t["pr"] for t in update.state("ask")["tries"]], [None])
        self.git("update-ref", "refs/pull/7/head", "moon")  # opened after it was pushed
        self.assertEqual([t["pr"] for t in update.state("ask")["tries"]], [7])
        self.git("update-ref", "refs/pull/8/head", "moon")  # from a fork, with the same commit
        self.assertEqual([t["pr"] for t in update.state("ask")["tries"]], [None])
        self.git("update-ref", "-d", "refs/pull/8/head")
        self.commit("The moon (#7)", {"CHANGELOG.md": "## 2 January\n### New\n- **The moon.** In other words.\n## 1 January\n### New\n- One\n"})
        self.assertEqual(update.state("ask")["tries"], [], "merged, in other words")
        self.git("checkout", "-q", "-b", "behind")
        with mock.patch.dict(os.environ, {"GIT_COMMITTER_DATE": f"{int(time.time()) + 90000} +0000"}):
            self.commit("Code", {"mod/code.js": "// code\n"})
        self.git("checkout", "-q", "main")
        self.commit("Other words", {"CHANGELOG.md": "## 2 January\n### New\n- **A moon.** In other words.\n## 1 January\n### New\n- One!\n"})
        self.assertEqual(update.state("ask")["tries"], [], "what main had before is nothing new")
        self.git("checkout", "-q", "behind")
        with mock.patch.dict(os.environ, {"GIT_COMMITTER_DATE": f"{int(time.time()) + 90000} +0000"}):
            self.commit("New", {"CHANGELOG.md": "## 2 January\n### New\n- **Soon.** It is.\n"})
        self.git("checkout", "-q", "main")
        self.assertLessEqual(update.state("ask")["tries"][0]["at"], time.time())
        real = update.git
        with mock.patch.object(update, "git", lambda *args, **more: (_ for _ in ()).throw(subprocess.TimeoutExpired("git", 20)) if args[0] == "ls-remote" else real(*args, **more)):
            self.assertIsNone(update.state("ask")["error"], "without the numbers it goes on")

    def test_the_way_back_works_without_the_internet(self):
        update.state("ask")
        first = self.git("rev-parse", "HEAD")
        self.commit("Second", {"mod/new-part.js": "// two\n"})
        update.run("main")
        with mock.patch.object(update, "SOURCE", str(self.dir / "nowhere")):
            update.run("main", first)
            self.assertEqual((update.going()["state"], update.going()["sha"]), ("done", first))
        self.assertFalse((self.app / "mods" / "canopy" / "new-part.js").exists())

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

    def test_two_that_ask_at_once_ask_one_after_the_other(self):
        update.state("ask")
        busy, most, calls, real = [0], [0], [0], update.fetch

        def slow():
            busy[0] += 1
            calls[0] += 1
            most[0] = max(most[0], busy[0])
            time.sleep(0.4)
            real()
            busy[0] -= 1
        with mock.patch.object(update, "fetch", slow):
            both = [threading.Thread(target=update.state, args=("ask",)) for _ in range(3)]
            for one in both:
                one.start()
            for one in both:
                one.join()
        self.assertEqual(most[0], 1)
        self.assertLess(calls[0], 3, "who waited has the answer that came meanwhile")
        self.assertIsNone(update.load(update.at("looked.json"), {})["error"])

    def test_what_takes_long_and_a_clock_that_was_set_back(self):
        update.state("ask")
        was = update.load(update.at("looked.json"), {})
        with mock.patch.object(update.system, "hold", return_value=None), mock.patch.object(update, "fetch") as asked:
            self.assertEqual(update.state("ask")["error"], "Still asking GitHub")
            self.assertEqual((asked.call_count, update.load(update.at("looked.json"), {})), (0, was), "the other one writes what it finds")
        update.save(update.at("looked.json"), {**was, "at": time.time() + 9000})
        with mock.patch.object(update, "fetch") as asked:
            update.state("ask")
            self.assertEqual(asked.call_count, 1)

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
