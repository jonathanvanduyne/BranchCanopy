"""Run: python3 tests/run.py. Installs into a temporary folder, never into your Herdr."""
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
        self.assertLessEqual({f.name for f in (HERE / "mods" / "canopy").iterdir() if f.is_file() and f.suffix != ".ts"}, set(first))
        (mod / "main.js").write_text("old")
        install.install(self.app)
        self.assertEqual((mod / "main.js").read_bytes(), (HERE / "mods" / "canopy" / "main.js").read_bytes())
        self.assertEqual({n for n, at in first.items() if (mod / n).stat().st_mtime_ns != at} - {"main.js", "__pycache__"}, set())
        self.assertEqual((self.app / "canopy.json").read_text(), '{"repos": ["mine"]}')
        self.assertTrue((self.app / "themes" / "proton.json").is_file() and (self.app / "mods" / "canopy" / "theme.json").is_file())
        where = "import importlib.util, sys; print(importlib.util.cache_from_source(sys.argv[1]))"  # Apple's Python keeps compiled files in a folder of its own
        compiled = subprocess.run([install.system.python(), "-X", "utf8", "-c", where, str(mod / "system.py")], capture_output=True, encoding="utf-8").stdout.strip()
        self.assertTrue(os.path.isfile(compiled), compiled)

    def test_the_layout_has_its_name_and_picture_in_herdr(self):
        self.app.mkdir()
        install.install(self.app)
        layout = json.loads((self.app / "layouts" / "BranchCanopy.json").read_text(encoding="utf-8"))
        self.assertEqual((self.app / layout["preview"]).read_bytes(), (HERE / "layouts" / "BranchCanopy.svg").read_bytes())

    def test_the_repository_is_laid_out_as_herdrs_community_page_wants_it(self):
        """There only layouts/ and mods/ are copied, by hand: herdr.dev/layouts. So whatever the mod needs is in them."""
        for file in ("RECIPE.md", "preview.png", "layouts/BranchCanopy.json", "layouts/BranchCanopy.svg", "mods/canopy/mod.json", "mods/canopy/runtime.js", "mods/canopy/config.default.json"):
            self.assertTrue((HERE / file).is_file(), file)
        self.assertEqual((HERE / "preview.png").read_bytes()[:8], b"\x89PNG\r\n\x1a\n")
        self.assertIn("](preview.png)", (HERE / "RECIPE.md").read_text(encoding="utf-8"))
        for file in re.findall(r'file: "(.+?)"', (HERE / "mods" / "canopy" / "colors.js").read_text(encoding="utf-8")):
            self.assertTrue((HERE / "mods" / "canopy" / file).is_file(), file)

    def test_an_update_keeps_the_order_and_the_sizes_of_the_islands(self):
        file, ids = self.app / "layouts" / "BranchCanopy.json", lambda node: [c["id"] for c in node["children"]]
        self.assertEqual(install.as_arranged(b"{}", file), b"{}")  # the first time
        file.parent.mkdir(parents=True, exist_ok=True)
        layout = json.loads((HERE / "layouts" / "BranchCanopy.json").read_text(encoding="utf-8"))
        islands = next(c for c in layout["children"] if c["id"] == "islands")
        islands["children"].reverse()
        for side in islands["children"]:
            if side["id"] != "seam-columns":
                side["children"].reverse()
        islands["children"][-1]["size"] = {"weight": 1.5}
        file.write_text(json.dumps(layout), encoding="utf-8")
        got = json.loads(install.as_arranged((HERE / "layouts" / "BranchCanopy.json").read_bytes(), file))
        self.assertEqual(got, layout)
        islands["children"] = [c for c in islands["children"] if c["id"] != "seam-columns"]  # as it was before there were these lines
        file.write_text(json.dumps(layout), encoding="utf-8")
        got = next(c for c in json.loads(install.as_arranged((HERE / "layouts" / "BranchCanopy.json").read_bytes(), file))["children"] if c["id"] == "islands")
        self.assertEqual(ids(got), ["right-side", "seam-columns", "left-side"])
        for broken in ("[]", "{", '{"id": "root", "children": [3]}', '{"id": "islands", "children": "x"}'):
            file.write_text(broken)
            self.assertEqual(install.as_arranged((HERE / "layouts" / "BranchCanopy.json").read_bytes(), file), (HERE / "layouts" / "BranchCanopy.json").read_bytes(), broken)

    def test_a_layout_with_the_old_name_is_renamed_with_your_sizes(self):
        layouts = self.app / "layouts"
        (layouts / ".state").mkdir(parents=True)
        (layouts / "canopy.json").write_text("{}")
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
