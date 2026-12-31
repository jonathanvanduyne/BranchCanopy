"""Run: python3 -m unittest discover -s tests"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import issues
import status
import worktree


def issue(**kw):
    return {"number": 1, "title": "Slow menu", "url": "u", "state": "OPEN", "stateReason": None, "updatedAt": "x", "author": {"login": "ann"}, "assignees": {"nodes": [{"login": "me"}]},
            "labels": {"nodes": []}, "milestone": None, "comments": {"nodes": []}, **kw}


class Issues(unittest.TestCase):
    def test_numbers(self):
        for branch, found in (("123-slow-menu", ["123"]), ("feature/12-x", ["12"]), ("issue-7", ["7"]), ("main", []), ("v2-api", []), ("release/2024.1", []), (None, [])):
            self.assertEqual(issues.numbers(branch), found, branch)

    def test_pasted(self):
        self.assertEqual(issues.pasted("https://github.com/a/b/issues/12#x"), ("a/b", "12"))
        self.assertEqual(issues.pasted("fix #7 now"), (None, "7"))
        self.assertEqual(issues.pasted("make 3 menus"), (None, None))

    def test_your_open_issues(self):
        said = {"data": {"search": {"nodes": [{"number": 5, "title": "Slow menu", "labels": {"nodes": []}}, {"number": 3, "title": "Sort", "labels": {"nodes": [{"name": "blocked"}]}}, None]}}}
        with mock.patch.object(issues, "sh", return_value=issues.json.dumps(said)) as sh:
            found, ask = issues.mine({}, {"host": "github", "slug": "a/b"}, None)
        self.assertEqual([(k["key"], k["status"]) for k in found], [("a/b#5", "Open"), ("a/b#3", "Blocked")])
        self.assertFalse(ask)
        self.assertIn("assignee:@me", sh.call_args[0][0][-1])
        self.assertEqual(issues.mine({}, {"host": "azure", "slug": "a/b/c"}, None), ([], False))

    def test_ticket(self):
        said = {"id": "1", "url": "u", "createdAt": "2026-01-02", "bodyText": "@me why?", "author": {"login": "ann", "__typename": "User"}}
        got = issues.ticket(issue(labels={"nodes": [{"name": "blocked"}]}, comments={"nodes": [said]}), "me")
        self.assertEqual((got["status"], got["mine"], [n["id"] for n in got["needs"]]), ("Blocked", True, ["1"]))
        self.assertEqual(issues.ticket(issue(state="CLOSED"), "me")["category"], "done")

    def test_many_issues_are_asked_in_parts(self):
        asked = []
        def ask(_slug, wanted):
            asked.append(len(wanted))
            return "me", {n: issue(number=int(n)) for n in wanted}
        with mock.patch.object(issues, "ask", ask):
            got = issues.tickets([f"a/b#{n}" for n in range(1, 96)])
        self.assertEqual((asked, len(got)), ([40, 40, 15], 95))

    def test_a_new_worktree_from_an_issue(self):
        cfg = {"tickets": "github", "ticket": "x"}
        with mock.patch.object(status, "place_of", return_value={"host": "github", "slug": "a/b"}), mock.patch.object(worktree, "title_of", return_value="Slow menu"):
            self.assertEqual({k: worktree.ticket(cfg, "#12", "/r")[k] for k in ("key", "branch")}, {"key": "a/b#12", "branch": "12-slow-menu"})
            self.assertIsNone(worktree.ticket(cfg, "Make the menu fast", "/r")["key"])
            with self.assertRaisesRegex(RuntimeError, "That issue is in"):
                worktree.ticket(cfg, "https://github.com/c/d/issues/1", "/r")


if __name__ == "__main__":
    unittest.main()
