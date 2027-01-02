"""Run: python3 tests/run.py. Installs into a temporary folder, never into your Herdr."""
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
import install


class Install(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.app = Path(d.name) / "herdr app"

    def test_installing_again_updates_it_and_keeps_your_settings(self):
        self.app.mkdir()
        (self.app / "canopy.json").write_text('{"repos": ["mine"]}')
        mod = install.install(self.app)
        first = {f.name: f.stat().st_mtime_ns for f in mod.iterdir()}
        self.assertLessEqual({f.name for f in (HERE / "mod").iterdir() if f.is_file() and f.suffix != ".ts"}, set(first))
        (mod / "main.js").write_text("old")
        with mock.patch("sys.stdout", io.StringIO()):
            install.install(self.app)
        self.assertEqual((mod / "main.js").read_bytes(), (HERE / "mod" / "main.js").read_bytes())
        self.assertEqual([f.read_text() for f in mod.glob("main.js.changed-*")], ["old"])
        self.assertEqual({n for n, at in first.items() if (mod / n).stat().st_mtime_ns != at} - {"main.js", "__pycache__"}, set())
        self.assertEqual((self.app / "canopy.json").read_text(), '{"repos": ["mine"]}')
        self.assertTrue((self.app / "themes" / "branchcanopy.json").is_file() and (self.app / "mods" / "canopy" / "theme.json").is_file())
        where = "import importlib.util, sys; print(importlib.util.cache_from_source(sys.argv[1]))"  # Apple's Python keeps compiled files in a folder of its own
        compiled = subprocess.run([install.system.python(), "-X", "utf8", "-c", where, str(mod / "system.py")], capture_output=True, encoding="utf-8").stdout.strip()
        self.assertTrue(os.path.isfile(compiled), compiled)

    def test_an_update_deletes_only_what_the_last_install_put_there(self):
        self.app.mkdir()
        mod = install.install(self.app)
        (mod / "mine.js").write_text("mine")
        install.put_all(mod, {**self.files(mod), "old.js": b"old", "changed.js": b"old"})  # an older version
        (mod / "changed.js").write_text("better")
        with mock.patch("sys.stdout", io.StringIO()) as said:
            install.install(self.app)
        self.assertFalse((mod / "old.js").exists() or (mod / "changed.js").exists())
        self.assertEqual((mod / "mine.js").read_text(), "mine")
        [copy] = mod.glob("changed.js.changed-*")
        self.assertEqual(copy.read_text(), "better")
        self.assertIn(str(copy), said.getvalue())
        install.install(self.app)
        self.assertTrue(copy.is_file(), "the next update keeps the copy")

    def files(self, mod):
        return {name: (mod / name).read_bytes() for name in json.loads((mod / install.LIST).read_text(encoding="utf-8"))}

    def test_a_file_renamed_only_in_case_is_there_after_the_update(self):
        install.put_all(self.app, {"Seam.js": b"old"})
        install.put_all(self.app, {"seam.js": b"new"})
        self.assertEqual({f.name: f.read_bytes() for f in self.app.glob("*.js")}, {"seam.js": b"new"})

    def test_without_a_list_or_with_a_broken_one_nothing_is_deleted(self):
        for list_ in (None, "{", "[1]", "3", '{"../canopy.json": "x"}'):
            mod = self.app / "mods" / "canopy"
            mod.mkdir(parents=True, exist_ok=True)
            (mod / "old.js").write_text("old")
            (self.app / "mods" / "canopy.json").write_text("mine")
            if list_ is not None:
                (mod / install.LIST).write_text(list_)
            install.install(self.app)
            self.assertTrue((mod / "old.js").is_file() and (self.app / "mods" / "canopy.json").is_file(), list_)
            self.assertEqual(self.files(mod)["main.js"], (HERE / "mod" / "main.js").read_bytes())

    def test_the_layout_has_its_name_and_picture_in_herdr(self):
        self.app.mkdir()
        install.install(self.app)
        layout = json.loads((self.app / "layouts" / "BranchCanopy.json").read_text(encoding="utf-8"))
        self.assertEqual((self.app / layout["preview"]).read_bytes(), (HERE / "layout.svg").read_bytes())

    def test_a_theme_of_somebody_elses_stays_as_it_is(self):
        theirs = self.app / "themes" / "proton.json"
        theirs.parent.mkdir(parents=True)
        theirs.write_text('{"background": "#000000"}')
        install.install(self.app)
        self.assertEqual(theirs.read_text(), '{"background": "#000000"}')

    def test_the_layout_the_installer_and_the_window_mean_the_same_theme_file(self):
        self.app.mkdir()
        install.install(self.app)
        file = f"themes/{json.loads((HERE / 'layout.json').read_text(encoding='utf-8'))['theme']}.json"
        self.assertEqual((self.app / file).read_bytes(), (HERE / "theme.json").read_bytes())
        self.assertIn(f"${{appHome()}}/{file}`", (HERE / "mod" / "data.js").read_text(encoding="utf-8"))

    def updated(self, old, state=None):
        """The layout after an update over this one."""
        file = self.app / "layouts" / "BranchCanopy.json"
        (file.parent / ".state").mkdir(parents=True, exist_ok=True)
        file.write_text(old if isinstance(old, str) else json.dumps(old), encoding="utf-8")
        if state:
            (file.parent / ".state" / file.name).write_text(json.dumps({"nodes": state}), encoding="utf-8")
        self.said = io.StringIO()
        with mock.patch("sys.stdout", self.said):
            return install.as_arranged((HERE / "layout.json").read_bytes(), file)

    def copies(self):
        return [f.read_text(encoding="utf-8") for f in (self.app / "layouts").glob("*.old-*")]

    def test_an_update_keeps_the_places_and_the_sizes_of_the_islands(self):
        new = (HERE / "layout.json").read_bytes()
        self.assertEqual(install.as_arranged(b"{}", self.app / "none.json"), b"{}")  # the first time
        layout = json.loads(new)
        by = {n["id"]: n for n in install.nodes(layout)}
        plan, checks = by["shelf"]["children"]
        install.arranged(by, [({"weight": 7}, [({"weight": 1}, False, ["code-island"], "code-island")]), ({"px": 444}, [({"px": 111}, True, ["updates-island", "board"], "board"), ({"weight": 1}, False, ["chat-column"], "chat-column")])], ["checks"], 5)
        by["explorer"]["size"] = {"px": 222}
        want = json.loads(json.dumps(layout))
        self.assertEqual(json.loads(self.updated(layout)), want)
        by["viewer"]["min"] = 5  # what is in an island comes from the update
        layout["children"].append({"id": "evil", "type": "block", "content": {"mod": "evil"}, "title": "\ud800"})
        by = {n["id"]: n for n in install.nodes(layout)}
        for name in ("m1", "place-5-1-0", "seam-5-1"):
            by[name]["content"] = {"mod": "evil"}
        self.assertEqual(json.loads(self.updated(layout)), want, "and nothing else comes along")
        by["stack-5-1-0"]["children"] = [c for c in by["stack-5-1-0"]["children"] if c["id"] != "board"]
        got = {n["id"]: n for n in install.nodes(json.loads(self.updated(layout)))}
        self.assertEqual(got["shelf"]["children"], [checks, plan], "an island that the old one doesn't have waits to be added")
        self.assertEqual(self.copies(), [])

    def test_a_broken_layout_ends_with_the_first_places_and_a_copy_of_it(self):
        new = (HERE / "layout.json").read_bytes()
        for broken in ("[]", "{", '{"id": "root", "children": [3]}', '{"id": "islands", "children": "x"}', '{"id": "shelf"}', '{"id": "left-side"}', '{"id": "a", "children": [{"id": "shelf"}, {"id": "islands", "children": []}]}'):
            self.assertEqual(self.updated(broken), new, broken)
            self.assertIn(broken, self.copies())
            self.assertIn("BranchCanopy.json.old-", self.said.getvalue())
        for size in ({"px": "a"}, {"px": float("nan")}, {"px": -1}, {"px": True}, {"evil": 3}, "garbage", {"px": 1, "weight": 1}):
            layout = json.loads(new)
            by = {n["id"]: n for n in install.nodes(layout)}
            by["col-1-0"]["size"] = by["explorer"]["size"] = size
            got = {n["id"]: n for n in install.nodes(json.loads(self.updated(layout)))}
            self.assertEqual((got["col-1-0"]["size"], got["explorer"]["size"]), ({"weight": 1}, json.loads(new) and {n["id"]: n for n in install.nodes(json.loads(new))}["explorer"]["size"]), size)
        layout = json.loads(new)
        by = {n["id"]: n for n in install.nodes(layout)}
        by["shelf"]["children"].append(by["chat-column"])  # twice
        for name in ("place-1-0-0", "place-1-0-1", "place-1-1-0"):
            by[name]["hidden"] = True  # and nothing to see
        self.assertEqual(self.updated(layout), new)

    def test_the_two_columns_of_before_become_places(self):
        def old(swapped, flipped):
            left = [{"id": "updates-island", "size": {"px": 200}}, {"id": "seam-rows"}, {"id": "chat-column"}]
            sides = [{"id": "left-side", "size": {"weight": 2}, "children": [{"id": "m1"}, {"id": "left", "children": left[::-1] if flipped else left}]}, {"id": "seam-columns"},
                     {"id": "right-side", "size": {"weight": 3}, "children": [{"id": "code-island", "children": [{"id": "explorer", "size": {"px": 250}}]}, {"id": "m2"}]}]
            return {"id": "root", "children": [{"id": "islands", "children": sides[::-1] if swapped else sides}]}

        def lies(text):
            by = {n["id"]: n for n in install.nodes(json.loads(text))}
            return [[c["size"], [(p["children"][0]["id"], p["size"]) for p in c["children"] if p["id"].startswith("place-")]] for c in by["islands"]["children"] if c["id"].startswith("col-")], by["explorer"]["size"]

        summary, chat, files = ("updates-island", {"px": 200}), ("chat-column", {"weight": 1}), ("code-island", {"weight": 1})
        self.assertEqual(lies(self.updated(old(False, False))), ([[{"weight": 2}, [summary, chat]], [{"weight": 3}, [files]]], {"px": 250}))
        self.assertEqual(lies(self.updated(old(True, True)))[0], [[{"weight": 3}, [files]], [{"weight": 2}, [chat, summary]]])
        got = lies(self.updated(old(False, True), {"left-side": {"size": {"weight": 1.5}}, "updates-island": {"size": {"px": 99}}}))[0]
        self.assertEqual(got[0], [{"weight": 1.5}, [chat, ("updates-island", {"px": 99})]], "with what you dragged last")

    def test_a_layout_with_the_old_name_is_renamed_with_your_sizes(self):
        layouts = self.app / "layouts"
        (layouts / ".state").mkdir(parents=True)
        (layouts / "canopy.json").write_bytes((HERE / "layout.json").read_bytes())
        (layouts / ".state" / "canopy.json").write_text('{"nodes": "mine"}')
        install.install(self.app)
        self.assertEqual(sorted(f.name for f in layouts.rglob("*.*") if f.is_file()), ["BranchCanopy.json", "BranchCanopy.json", "BranchCanopy.svg"])
        self.assertEqual((layouts / ".state" / "BranchCanopy.json").read_text(), '{"nodes": "mine"}')

    def test_what_it_found_runs_the_installed_helpers(self):
        self.app.mkdir()
        mod = install.install(self.app)
        python, sh = (json.loads(s) for s in re.search(r"PYTHON = (\".*\"), SH = (\".*\");", (mod / "runtime.js").read_text(encoding="utf-8")).groups())
        (self.app / "canopy.json").write_text('{"repos": []}')
        r = subprocess.run([python, "-X", "utf8", str(mod / "status.py"), "local", str(self.app / "canopy.json"), str(self.app / "canopy-data")], capture_output=True, text=True)
        self.assertEqual(json.loads(r.stdout or "null"), {"repos": []}, r.stderr)
        self.assertEqual(subprocess.run([sh, "-c", "echo yes"], capture_output=True, text=True).stdout.strip(), "yes")

    def main(self, *args):
        """What it prints, and whether it switched the window."""
        self.app.mkdir(exist_ok=True)
        with mock.patch.object(install, "app_home", return_value=self.app), mock.patch.object(install, "show", return_value=True) as show, mock.patch("sys.stdout", io.StringIO()) as out:
            install.main(args)
        return out.getvalue(), show.called

    def test_an_open_window_switches_unless_you_say_no(self):
        said, switched = self.main()
        self.assertTrue(switched and "It is open in Herdr" in said, said)
        said, switched = self.main("--no-switch")
        self.assertFalse(switched)
        self.assertIn('choose the layout "BranchCanopy"', said)

    def test_an_option_it_does_not_know_installs_nothing(self):
        with mock.patch("sys.stderr", io.StringIO()) as said, self.assertRaises(SystemExit):
            self.main("--no-swich")
        self.assertIn("--no-swich", said.getvalue())
        self.assertEqual(list(self.app.iterdir()), [])

    @unittest.skipIf(install.system.WINDOWS, "Windows runs install.py itself")
    def test_install_sh_passes_its_options_on(self):
        r = subprocess.run(["sh", str(HERE / "install.sh"), "--help"], capture_output=True, encoding="utf-8")
        self.assertIn("--no-switch", r.stdout, r.stderr)

    @unittest.skipUnless(os.environ.get("CANOPY_HERDR"), "needs the Herdr app: its path in CANOPY_HERDR")
    def test_herdr_can_load_it(self):
        self.app.mkdir()
        r = subprocess.run([os.environ["CANOPY_HERDR"], "check", str(install.install(self.app))], capture_output=True, encoding="utf-8", errors="replace", timeout=120,
                           env={**os.environ, "HERDR_APP_HOME": str(self.app), "HC_SESSION": "canopy-check"})
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)

    def test_without_herdr_nothing_is_written(self):
        with self.assertRaisesRegex(SystemExit, "start it once"):
            install.install(self.app)
        self.assertFalse(self.app.exists())

    def test_herdrs_folder_goes_by_herdrs_own_rule(self):
        with mock.patch.dict(os.environ, {"HERDR_APP_HOME": "/h", "XDG_CONFIG_HOME": "/x"}):
            self.assertEqual(install.app_home(), Path("/h"))
            del os.environ["HERDR_APP_HOME"]
            self.assertEqual(install.app_home(), Path("/x/herdr-app"))
            del os.environ["XDG_CONFIG_HOME"]
            self.assertEqual(install.app_home(), Path.home() / ".config" / "herdr-app")


if __name__ == "__main__":
    unittest.main()
