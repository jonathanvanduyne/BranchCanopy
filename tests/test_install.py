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
        self.assertLessEqual({f.name for f in (HERE / "mod").iterdir() if f.is_file() and f.suffix != ".ts"}, set(first))
        (mod / "main.js").write_text("old")
        install.install(self.app)
        self.assertEqual((mod / "main.js").read_bytes(), (HERE / "mod" / "main.js").read_bytes())
        self.assertEqual({n for n, at in first.items() if (mod / n).stat().st_mtime_ns != at} - {"main.js", "__pycache__"}, set())
        self.assertEqual((self.app / "canopy.json").read_text(), '{"repos": ["mine"]}')
        self.assertTrue((self.app / "layouts" / "canopy.json").is_file() and (self.app / "themes" / "proton.json").is_file() and (self.app / "mods" / "canopy" / "theme.json").is_file())
        where = "import importlib.util, sys; print(importlib.util.cache_from_source(sys.argv[1]))"  # Apple's Python keeps compiled files in a folder of its own
        compiled = subprocess.run([install.system.python(), "-X", "utf8", "-c", where, str(mod / "system.py")], capture_output=True, encoding="utf-8").stdout.strip()
        self.assertTrue(os.path.isfile(compiled), compiled)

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
