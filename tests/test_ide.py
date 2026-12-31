import fnmatch
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import ide  # noqa: E402


class Editors(unittest.TestCase):
    """No test here starts an editor."""

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = os.path.realpath(temp.name)
        self.file = os.path.join(self.dir, "a b.py")
        Path(self.file).write_text("x\n", encoding="utf-8")

    def command(self, **cfg):
        with mock.patch.object(ide, "starter", return_value=["it"]):
            return ide.command(cfg, "/w", "/w/a b.py", 7)

    def test_each_editor_gets_the_line_its_own_way(self):
        self.assertEqual(self.command(), ["it", "/w", "--goto", "/w/a b.py:7"])
        self.assertEqual(self.command(editor="zed"), ["it", "/w", "/w/a b.py:7"])
        self.assertEqual(self.command(editor="sublime"), ["it", "/w/a b.py:7"])
        for editor in ("idea", "pycharm", "webstorm", "xcode"):
            self.assertEqual(self.command(editor=editor), ["it", "--line", "7", "/w/a b.py"])

    def test_a_command_of_your_own(self):
        self.assertEqual(self.command(editor="other", editor_command='"my editor" +$LINE $FILE'), ["my editor", "+7", "/w/a b.py"])
        self.assertEqual(self.command(editor="other", editor_command="mine -x"), ["mine", "-x", "/w/a b.py"])
        for bad in ("", 'mine "$FILE'):
            with self.assertRaises(SystemExit):
                self.command(editor="other", editor_command=bad)

    def test_names_with_our_words_in_them_stay_as_they_are(self):
        with mock.patch.object(ide, "starter", return_value=["it"]):
            self.assertEqual(ide.command({}, "/w", "/w/$LINE", 7)[-1], "/w/$LINE:7")

    def test_an_editor_that_is_not_there(self):
        with mock.patch.object(ide, "starter", return_value=None), self.assertRaisesRegex(SystemExit, "Zed wasn't found"):
            ide.command({"editor": "zed"}, "/w", "/w/a", 1)
        with self.assertRaisesRegex(SystemExit, "doesn't know"):
            ide.command({"editor": "ed"}, "/w", "/w/a", 1)

    def test_a_mac_app_without_its_command(self):
        def there(*found):
            return mock.patch("glob.glob", side_effect=lambda p: [f for f in found if fnmatch.fnmatch(f, p)])
        code, idea = "/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code", "/Applications/IntelliJ IDEA CE.app"
        with mock.patch.multiple(ide.system, MAC=True, WINDOWS=False), mock.patch.object(ide.system, "find", return_value=None):
            with there(code, idea):
                self.assertEqual(ide.starter(ide.EDITORS["vscode"]), [code])
                self.assertEqual(ide.starter(ide.EDITORS["idea"]), ["open", "-na", idea, "--args"])
                self.assertEqual([name for name, found in ide.here().items() if found], ["vscode", "idea"])

    def test_the_path_is_the_last_place_to_look(self):
        with mock.patch.multiple(ide.system, MAC=False, WINDOWS=False), mock.patch.object(ide.system, "find", side_effect=lambda n: f"/usr/bin/{n}"):
            self.assertEqual([ide.starter(e) for e in ide.EDITORS.values()], [[f"/usr/bin/{e['command']}"] for e in ide.EDITORS.values()])

    def open(self, path, line="3", **ended):
        with mock.patch.object(ide, "starter", return_value=["it"]), mock.patch.object(ide.system, "launch") as launch:
            launch.return_value.wait.configure_mock(**(ended or {"return_value": 0}))
            return ide.open_file({}, self.dir, path, line), launch

    def test_opens(self):
        done, launch = self.open("a b.py")
        self.assertEqual((done, launch.call_args[0][0]), ({}, ["it", self.dir, "--goto", self.file + ":3"]))
        self.assertEqual(self.open("a b.py", "0")[1].call_args[0][0][-1], self.file + ":1")
        self.assertEqual(self.open("a b.py", side_effect=subprocess.TimeoutExpired("it", 3))[0], {})

    def test_says_what_went_wrong(self):
        with self.assertRaisesRegex(SystemExit, "ended with an error"):
            self.open("a b.py", return_value=2)
        with self.assertRaisesRegex(SystemExit, "isn't there"):
            self.open("gone.py")
        for outside in ("../x", os.path.dirname(self.dir), "."):
            with self.assertRaisesRegex(SystemExit, "outside"):
                self.open(outside)


if __name__ == "__main__":
    unittest.main()
