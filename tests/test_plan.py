"""Run: python3 -m unittest discover -s tests"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import plan
import skills

FULL = {"title": "Sleepy penguins", "files": [{"path": "src/worm.ts", "change": "add", "why": "The worm"}, "README.md"], "steps": ["One", {"text": "Two", "state": "doing"}],
        "tables": [{"name": "Penguin", "columns": ["id", {"name": "sleepy", "type": "bool", "change": "add"}]}, {"name": "Move"}], "links": [{"from": "Penguin", "to": "Move", "kind": "1-n"}]}


class Plan(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.dir = os.path.realpath(d.name)

    def test_what_the_board_gets_has_one_form(self):
        got = plan.understood(FULL)
        self.assertEqual(got["files"], [{"path": "src/worm.ts", "change": "add", "why": "The worm"}, {"path": "README.md", "change": "edit"}])
        self.assertEqual(got["steps"], [{"text": "One", "state": "todo"}, {"text": "Two", "state": "doing"}])
        self.assertEqual(got["tables"][0]["columns"], [{"name": "id"}, {"name": "sleepy", "type": "bool", "change": "add"}])
        self.assertEqual((got["links"], got["risks"]), ([{"from": "Penguin", "to": "Move", "kind": "1-n"}], []))
        self.assertEqual(plan.understood({**FULL, "files": [{"path": "b.ts", "from": "a.ts"}]})["files"], [{"path": "b.ts", "change": "rename", "from": "a.ts"}])
        self.assertEqual(plan.understood(got), got, "what `show` prints can be `set` again")

    def test_nonsense_is_left_out_and_never_reaches_the_window(self):
        for bad in ([], "x", {}, {"title": " "}, {"title": 3}):
            with self.assertRaises(SystemExit):
                plan.understood(bad)
        got = plan.understood({"title": "a\x1b[31m\nb" + "c" * 500, "files": [None, 3, {}, {"path": "x", "change": "eat"}], "steps": "no", "tables": [{"columns": 1}, {"name": "T", "columns": [5, {}]}],
                               "links": [{"from": "T", "to": "gone"}, 7], "risks": [None, "one"] + ["more"] * 99})
        self.assertEqual((len(got["title"]), "\x1b" in got["title"], "\n" in got["title"]), (120, False, False))
        self.assertEqual((got["files"], got["steps"], got["tables"], got["links"], len(got["risks"])), ([{"path": "x", "change": "edit"}], [], [{"name": "T", "columns": []}], [], 20))

    def test_what_a_file_is_going_to_use(self):
        got = plan.understood({"title": "x", "files": [{"path": "a.ts", "uses": ["./b.ts", "a.ts", "../c.ts", 3]}, {"path": "b.ts", "uses": "a.ts"}]})["files"]
        self.assertEqual(got, [{"path": "a.ts", "change": "edit", "uses": ["b.ts"]}, {"path": "b.ts", "change": "edit"}])
        self.assertEqual(plan.understood({"title": "x", "files": got})["files"], got)

    def test_no_path_leads_out_of_the_worktree(self):
        for bad in ("/etc/passwd", "../x", "a/../../x", "C:\\x", "c:/x", "\\\\server\\x", "", None, "..\\x"):
            self.assertIsNone(plan.place(bad), bad)
        self.assertEqual([plan.place(p) for p in ("./a/b.ts", "a\\b.ts", ".github/x.yml", "a..b/c")], ["a/b.ts", "a/b.ts", ".github/x.yml", "a..b/c"])

    def test_every_worktree_has_its_own_and_chats_dont_overwrite_each_other(self):
        threads = [threading.Thread(target=plan.change, args=(self.dir, f"/w/{i}", lambda _, i=i: plan.understood({"title": str(i)}))) for i in range(8)]
        [t.start() for t in threads], [t.join() for t in threads]
        self.assertEqual({p: x["title"] for p, x in plan.load(self.dir + "/plans.json", {}).items()}, {f"/w/{i}": str(i) for i in range(8)})
        plan.change(self.dir, "/w/3", lambda _: None)
        self.assertNotIn("/w/3", plan.load(self.dir + "/plans.json", {}))

    def test_steps_are_counted_from_one(self):
        now = plan.understood(FULL)
        self.assertEqual([s["state"] for s in plan.step(now, "1", "done")["steps"]], ["done", "doing"])
        for n, state in (("0", "done"), ("3", "done"), ("x", "done"), ("1", "eaten")):
            with self.assertRaises(SystemExit):
                plan.step(now, n, state)
        with self.assertRaises(SystemExit):
            plan.step(None, "1", "done")

    def test_a_plan_in_the_chat_is_read_when_there_is_none_on_the_board(self):
        Path(self.dir, "src").mkdir()
        Path(self.dir, "src/disco.ts").write_text("")
        Path(self.dir, "src/old.ts").write_text("")
        text = ("# Plan: Sleepy penguins\n\nSome words.\n\n## Files\n- `src/worm.ts` — the worm\n- `src/disco.ts`: adds it to the playlist\n- Remove `src/old.ts`\n- Rename `src/a.ts` to `src/b.ts`\n"
                "\n## Steps\n1. Add the **worm**\n2. [x] Test it with `npm test`\n")
        got = plan.guessed(text, self.dir)
        self.assertEqual((got["title"], got["guessed"]), ("Sleepy penguins", True))
        self.assertEqual({f["path"]: f["change"] for f in got["files"]}, {"src/worm.ts": "add", "src/disco.ts": "edit", "src/old.ts": "remove", "src/b.ts": "rename"})
        self.assertEqual([(s["text"], s["state"]) for s in got["steps"]][-2:], [("Add the worm", "todo"), ("Test it with npm test", "done")])
        rows = [{"message": {"content": [{"type": "tool_use", "name": "ExitPlanMode", "input": {"plan": text}}]}}, {"message": {"content": "later"}}]
        with mock.patch.object(plan, "claude_files", return_value=iter([(1, "f", rows)])):
            self.assertEqual(plan.read(self.dir, self.dir)["title"], "Sleepy penguins")
        plan.change(self.dir, self.dir, lambda now: plan.step(now, "1", "done"))
        with mock.patch.object(plan, "claude_files", return_value=iter([(1, "f", rows)])):
            self.assertIsNone(plan.read(self.dir, self.dir), "the same plan again: the step that is done stays done")
        plan.change(self.dir, self.dir, lambda _: None)
        with mock.patch.object(plan, "claude_files", return_value=iter([(1, "f", rows)])):
            self.assertIsNone(plan.read(self.dir, self.dir), "you cleared it: it stays away")
        plan.change(self.dir, self.dir, lambda _: plan.understood({"title": "Mine"}))
        with mock.patch.object(plan, "claude_files", return_value=iter([(1, "f", rows)])):
            os.unlink(os.path.join(self.dir, "plans-read.json"))
            self.assertEqual(plan.read(self.dir, self.dir)["title"], "Mine", "one that was written for the board stays")
        with mock.patch.object(plan, "claude_files", return_value=iter([(2, "g", []), (1, "f", rows)])):
            self.assertIsNone(plan.read(self.dir, self.dir), "an older chat's plan is not this one's")

    def test_the_command_as_the_ai_tool_runs_it(self):
        home, repo = Path(self.dir, "home/mods/canopy"), Path(self.dir, "repo/src")
        home.mkdir(parents=True), repo.mkdir(parents=True)
        for f in Path(plan.__file__).parent.glob("*.py"):
            (home / f.name).write_bytes(f.read_bytes())
        subprocess.run(["git", "init", "-q", str(repo.parent)], check=True)

        def run(*args, text=None):
            return subprocess.run([sys.executable, "-X", "utf8", str(home / "plan.py"), *args], cwd=repo, input=text, capture_output=True, text=True, encoding="utf-8")
        self.assertIn("no plan", run("show").stdout)
        self.assertIn("“Sleepy penguins” is on the board: 2 files, 0 of 2 steps", run("set", text=json.dumps(FULL)).stdout)
        self.assertIn("1 of 2 steps", run("step", "1", "done").stdout)
        self.assertEqual(json.loads(run("show").stdout)["steps"][0]["state"], "done")
        self.assertIn("no valid JSON", run("set", text="{").stderr)
        self.assertEqual(len(plan.load(str(Path(self.dir, "home/canopy-data/plans.json")), {})), 1)
        self.assertEqual(subprocess.run(["git", "status", "--porcelain"], cwd=repo, capture_output=True, text=True).stdout, "", "nothing in the repository")
        run("clear")
        self.assertIn("no plan", run("show").stdout)


class Teach(unittest.TestCase):
    def test_the_skill_comes_and_goes_with_the_setting_and_is_never_taken_from_you(self):
        with tempfile.TemporaryDirectory() as home, mock.patch.dict(os.environ, {"HOME": home, "USERPROFILE": home, "CLAUDE_CONFIG_DIR": home + "/c"}):
            file = Path(home, "c/skills/feature-plan/SKILL.md")
            self.assertTrue(skills.teach({}, plan.SKILL, plan.TEXT, "python plan.py")["wrote"])
            text = file.read_text(encoding="utf-8")
            self.assertEqual(skills.read(str(file))["name"], "feature-plan")
            example = json.loads(text.split("<<'PLAN'\n")[1].split("\nPLAN")[0])
            self.assertEqual({k: len(v) for k, v in plan.understood(example).items() if isinstance(v, list)}, {k: len(v) for k, v in example.items() if isinstance(v, list)}, "all of the example is understood")
            self.assertTrue(skills.forget({}, plan.SKILL)["gone"])
            self.assertFalse(file.parent.exists())
            self.assertIsNone(skills.forget({}, plan.SKILL)["gone"])
            file.parent.mkdir()
            file.write_text("mine")
            self.assertIsNone(skills.forget({}, plan.SKILL)["gone"])
            self.assertTrue(file.exists())


if __name__ == "__main__":
    unittest.main()
