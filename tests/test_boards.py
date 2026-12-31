"""Run: python3 -m unittest discover -s tests. Azure DevOps is played by a table of answers, in the shape of Microsoft's documentation."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import boards
import branch
import setup
import status
import worktree

ME, ANN = {"id": "11111111-1111-1111-1111-111111111111", "displayName": "Me"}, {"id": "22222222-2222-2222-2222-222222222222", "displayName": "Ann"}
CFG = {"tickets": "azure", "azure": {"project": "acme/My Shop"}}
ON_AZURE, ON_GITHUB = {"host": "azure", "slug": "acme/Shop/api", "name": "api"}, {"host": "github", "slug": "x/y", "name": "y"}


def item(n, title, state, relations=(), **more):
    return {"id": n, "fields": {"System.Title": title, "System.State": state, "System.WorkItemType": "Bug", "System.TeamProject": "My Shop", **more},
            "relations": [{"rel": rel, "url": f"https://dev.azure.com/acme/_apis/wit/workItems/{to}"} for rel, to in relations]}


ITEMS = {
    7: item(7, "Fix the cart", "Active", [(boards.PARENT, 1), (boards.BLOCKER, 2), (boards.BLOCKER, 3), ("AttachedFile", 9)],
            **{"System.AssignedTo": ME, "System.CreatedBy": ANN, "Microsoft.VSTS.Common.Priority": 1, "Microsoft.VSTS.Scheduling.DueDate": "2026-12-30T00:00:00Z", "System.ChangedDate": "2026-12-28T10:00:00.12Z"}),
    1: item(1, "Checkout", "New"), 2: item(2, "The price service", "Active"), 3: item(3, "Done already", "Closed"),
    8: item(8, "By an old rule", "Odd", **{"System.AssignedTo": "Ann <ann@example.com>"}),
}
COMMENTS = [
    {"id": 5, "text": "<div>What <b>size</b>?</div>", "createdBy": ANN, "createdDate": "2026-12-28T09:00:00.5Z"},
    {"id": 4, "text": "On it", "createdBy": ME, "createdDate": "2026-12-28T08:00:00Z"},
    {"id": 3, "text": "Old", "createdBy": ANN, "createdDate": "2026-12-27T08:00:00Z"},
    {"id": 6, "text": "Gone", "createdBy": ANN, "createdDate": "2026-12-28T09:30:00Z", "isDeleted": True},
]


def answer(_auth, path, body=None):
    if "connectionData" in path:
        return {"authenticatedUser": {"id": ME["id"], "providerDisplayName": "Me"}}
    if "/wiql" in path:
        assert body["query"].count("@me") == 1, body
        return {"workItems": [{"id": 7}, {"id": 3}, {"id": 99}]}
    if "/states" in path:
        return {"value": [{"name": "New", "category": "Proposed"}, {"name": "Active", "category": "InProgress"}, {"name": "Closed", "category": "Completed"}]}
    if "/comments" in path:
        assert "/My%20Shop/" in path, path
        return {"comments": COMMENTS if "/7/" in path else []}
    assert not ("$expand" in path and "fields=" in path), "Azure DevOps doesn't take both"
    ids = path.split("ids=")[1].split("&")[0].split(",")
    return {"value": [ITEMS.get(int(n)) for n in ids]}


class Boards(unittest.TestCase):
    def setUp(self):
        for what in (mock.patch.object(boards.azure, "call", side_effect=answer), mock.patch.object(boards.azure, "token", return_value="Basic x")):
            what.start()
            self.addCleanup(what.stop)

    def test_your_open_work_items(self):
        found, ask = boards.mine(CFG, ON_AZURE, None)
        self.assertEqual((found, ask), ([{"key": "acme/My Shop#7", "title": "Fix the cart", "status": "Active"}], False), "one that is done isn't open, whatever its state is called")
        self.assertEqual(boards.mine({"tickets": "azure"}, ON_GITHUB, None), ([], False))

    def test_a_work_item_as_a_ticket(self):
        got = boards.tickets(["acme/My Shop#7", "acme/My Shop#8", "acme/My Shop#99"])
        t = got["acme/My Shop#7"]
        self.assertEqual([t[k] for k in ("summary", "status", "category", "assignee", "mine", "priority", "reporter", "type", "due", "updated")],
                         ["Fix the cart", "Active", "indeterminate", "Me", True, "P1", "Ann", "Bug", "2026-12-30", "2026-12-28T10:00:00Z"])
        self.assertEqual((t["parent"]["key"], t["parent"]["summary"]), ("acme/My Shop#1", "Checkout"))
        self.assertEqual([b["key"] for b in t["blockers"]], ["acme/My Shop#2"])  # not the closed one
        self.assertEqual([c["text"] for c in t["talk"]], ["What size ?", "On it", "Old"])
        self.assertEqual([c["text"] for c in t["needs"]], ["What size ?"])
        self.assertTrue(t["talk"][0]["url"].startswith("https://dev.azure.com/acme/My%20Shop/_workitems/edit/7"))
        self.assertEqual([got["acme/My Shop#8"][k] for k in ("assignee", "mine", "category")], ["Ann", False, "indeterminate"])
        self.assertIn("no work item", got["acme/My Shop#99"]["error"])

    def test_mentions(self):
        to, text = boards.said(f'<a href="#" data-vss-mention="version:2.0,{ANN["id"]}">@Ann</a> look')
        self.assertEqual((to, text), ([ANN["id"]], "@Ann look"))
        self.assertEqual(boards.said(f'@<{ANN["id"].upper()}> look'), ([ANN["id"]], "@someone look"))

    def test_reading_a_link(self):
        for text, want in (("https://dev.azure.com/acme/My%20Shop/_workitems/edit/12/", ("acme", "12")), ("https://acme.visualstudio.com/Shop/_boards/board/t/Team/Stories?workitem=12", ("acme", "12")),
                           ("AB#12", (None, "12")), ("#12", (None, "12")), ("12", (None, "12")), ("Sort 12 lists", (None, None))):
            self.assertEqual(boards.pasted(text), want, text)
        for text, want in (("https://dev.azure.com/acme/My%20Shop/_boards/board/t/x", "acme/My Shop"), ("https://me@dev.azure.com/acme/Shop", "acme/Shop"), ("https://acme.visualstudio.com/Shop/_workitems", "acme/Shop"),
                           ("acme/My Shop", "acme/My Shop"), ("https://dev.azure.com/acme", None), ("https://dev.azure.com/acme/_settings", None), ("https://github.com/x/y", None), ("shop", None)):
            self.assertEqual(boards.project_in(text), want, text)

    def test_which_tickets_a_branch_names(self):
        self.assertEqual(status.tickets_of("feature/12-x", CFG, ON_GITHUB), ["acme/My Shop#12"])
        self.assertEqual(status.tickets_of("AB#12-x", {"tickets": "azure"}, ON_AZURE), ["acme/Shop#12"])
        self.assertEqual(status.tickets_of("12-x", {"tickets": "azure"}, ON_GITHUB), [])  # it can't know the project

    def test_a_pasted_ticket(self):
        with mock.patch.object(worktree.status, "place_of", return_value=ON_GITHUB):
            self.assertEqual(worktree.key_in(CFG, "https://dev.azure.com/acme/My%20Shop/_workitems/edit/7", "/r"), "acme/My Shop#7")
            self.assertIsNone(worktree.key_in(CFG, "Sort the list", "/r"))
            with self.assertRaisesRegex(RuntimeError, "is in other"):
                worktree.key_in(CFG, "https://dev.azure.com/other/P/_workitems/edit/7", "/r")
            with self.assertRaisesRegex(RuntimeError, "Which Azure DevOps project"):
                worktree.key_in({"tickets": "azure"}, "#7", "/r")
        self.assertEqual(worktree.title_of(CFG, "acme/My Shop#7"), "Fix the cart")
        with self.assertRaisesRegex(RuntimeError, "no work item 99"):
            worktree.title_of(CFG, "acme/My Shop#99")

    def test_a_pull_request_names_its_work_item(self):
        with mock.patch.object(branch.status, "place_of", return_value=ON_AZURE), mock.patch.object(branch, "push", return_value={"branch": "7-fix"}), \
             mock.patch.object(branch.status.azure, "open_pr", return_value="u") as opened:
            branch.open_pr(CFG, "/r", "main", "T", "For #7", False)
            branch.open_pr(CFG, "/r", "main", "T", "For #77", False)
        self.assertEqual([c[0][-2] for c in opened.call_args_list], [["7"], []])

    def test_setup(self):
        self.assertEqual(setup.change({"azure": {"x": 1}}, "azure.project", "https://dev.azure.com/acme/My%20Shop/")["azure"], {"x": 1, "project": "acme/My Shop"})
        self.assertEqual(setup.change({"azure": {"project": "a/b"}}, "azure.project", " ")["azure"], {"project": ""})
        self.assertEqual(setup.change({}, "tickets", "azure")["tickets"], "azure")
        with self.assertRaises(SystemExit):
            setup.change({}, "azure.project", "https://github.com/x/y")
        self.assertEqual(setup.board_orgs({"tickets": "azure"}, [ON_AZURE, ON_GITHUB]), ["acme"])
        self.assertEqual(setup.board_orgs({"tickets": "jira"}, [ON_AZURE]), [])
