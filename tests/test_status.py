"""Run: python3 -m unittest discover -s tests"""
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "mod"))
sys.dont_write_bytecode = True
import status

CFG = {"tickets": "jira", "ticket": r"\b[A-Z][A-Z0-9]+-\d+"}


def said(id, who, at, text="hello", kind="User", **extra):
    return dict(id=id, url="https://x/" + id, createdAt=at, submittedAt=at, bodyText=text, author={"login": who, "__typename": kind}, **extra)


def pull(comments=(), reviews=(), threads=()):
    return {"number": 1, "title": "t", "url": "u", "headRefName": "b", "isDraft": False, "reviewDecision": None, "mergeable": "MERGEABLE",
            "commits": {"nodes": []}, "comments": {"nodes": list(comments)}, "reviews": {"nodes": list(reviews)},
            "reviewThreads": {"nodes": [dict(id="t", isResolved=r, path="a.py", line=1, comments={"nodes": c}) for r, c in threads]}}


class Status(unittest.TestCase):
    def needs(self, **kw):
        pr, events = status.summarize(pull(**kw), "me")
        return [n["id"] for n in pr["needs"]], [e["id"] for e in events], pr["waiting"]

    def test_tickets(self):
        self.assertEqual(status.tickets_of("AB-8347-AB-7631/menu", CFG), ["AB-8347", "AB-7631"])
        self.assertEqual(status.tickets_of(None, CFG), [])
        here = {"host": "github", "slug": "a/b"}
        self.assertEqual(status.tickets_of("feature/12-menu", {"tickets": "github"}, here), ["a/b#12"])
        self.assertEqual(status.tickets_of("AB-1", {**CFG, "tickets": "none"}), [])

    def test_where_tickets_live(self):
        self.assertEqual([status.tracker(c) for c in ({}, {"jira": {"site": ""}}, {"jira": {"site": "https://x"}}, {"tickets": "github", "jira": {"site": "https://x"}})], ["none", "none", "jira", "github"])

    def test_a_teammates_pull_request_asks_nothing_of_you_but_your_own_threads(self):
        theirs, mine, answer = said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-02"), said("3", "ann", "2026-01-03")
        pr = dict(pull(comments=[said("9", "bob", "2026-01-05")], threads=[(False, [theirs]), (False, [mine, answer])]), author={"login": "ann", "__typename": "User"})
        out, events = status.summarize(pr, "me")
        self.assertEqual((out["mine"], out["author"], [n["id"] for n in out["needs"]], [e["id"] for e in events]), (False, "ann", ["3"], ["3"]))
        self.assertEqual({u["id"]: u["theirs"] for u in out["unresolved"]}, {"1": True, "3": False})
        own, _ = status.summarize(dict(pr, author={"login": "me", "__typename": "User"}), "me")
        self.assertEqual((own["mine"], len(own["needs"])), (True, 3))

    def test_review_row(self):
        pr = {"number": 7, "title": "t", "url": "u", "headRefName": "b", "isDraft": False, "isCrossRepository": True, "additions": 1, "deletions": 2, "changedFiles": 3,
              "updatedAt": "x", "author": {"login": "dependabot", "__typename": "Bot"}, "commits": {"nodes": []},
              "assignees": {"nodes": []}, "reviewRequests": {"nodes": [{"requestedReviewer": {}}, {"requestedReviewer": None}, {"requestedReviewer": {"login": "ann"}}]}}
        row = status.asked(pr, "/r", "me")
        self.assertEqual((row["bot"], row["fork"], row["ci"], row["repo"], row["yours"]), (True, True, None, "/r", False))
        self.assertTrue(status.asked(pr, "/r", "ann")["yours"])
        self.assertTrue(status.asked(dict(pr, assignees={"nodes": [{"login": "me"}]}), "/r", "me")["yours"])

    def test_slug(self):
        for url in ("git@github.com:a/b.git", "https://github.com/a/b", "https://github.com/a/b.git\n"):
            self.assertEqual(status.slug_of(url), "a/b")
        self.assertIsNone(status.slug_of("https://gitlab.com/a/b"))

    def test_threads_wait_on_whoever_did_not_speak_last(self):
        theirs, mine = said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-02")
        self.assertEqual(self.needs(threads=[(False, [theirs])]), (["1"], ["1"], 0))
        self.assertEqual(self.needs(threads=[(False, [theirs, mine])]), ([], ["1"], 1))
        self.assertEqual(self.needs(threads=[(True, [theirs])]), ([], ["1"], 0))

    def test_comments_need_a_reply_until_i_answer(self):
        a, me, b = said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-02"), said("3", "bob", "2026-01-03")
        self.assertEqual(self.needs(comments=[a, me, b])[0], ["3"])
        self.assertEqual(self.needs(comments=[said("9", "ci", "2026-01-09", kind="Bot")]), ([], ["9"], 0))

    def test_reviews(self):
        empty = said("1", "ann", "2026-01-01", "", state="COMMENTED")
        self.assertEqual(self.needs(reviews=[empty]), ([], [], 0))
        self.assertEqual(self.needs(reviews=[said("2", "ann", "2026-01-01", "", state="APPROVED")]), ([], ["2"], 0))
        self.assertEqual(self.needs(reviews=[said("3", "ann", "2026-01-01", "", state="CHANGES_REQUESTED")])[0], ["3"])

    def test_reviewers_and_checks(self):
        raw = dict(pull(), reviewRequests={"nodes": [{"requestedReviewer": {"login": "ann"}}, {"requestedReviewer": {"name": "QA"}}, {"requestedReviewer": None}]},
                   latestOpinionatedReviews={"nodes": [{"state": "CHANGES_REQUESTED", "url": "u", "author": {"login": n}} for n in ("ann", "bob")]})
        self.assertEqual([(r["name"], r["state"]) for r in status.reviewers(raw)], [("ann", "AGAIN"), ("bob", "CHANGES_REQUESTED"), ("QA", "ASKED")])
        counts = status.tally({"checkRunCountsByState": [{"state": s, "count": n} for s, n in (("SUCCESS", 5), ("SKIPPED", 9), ("FAILURE", 2), ("QUEUED", 1))]})
        self.assertEqual((counts["ok"], counts["bad"], counts["running"]), (5, 2, 1))
        self.assertEqual(status.summarize(pull(), "me")[0]["checks"]["ok"], 0)

    def test_unresolved_has_open_threads_and_what_needs_a_reply(self):
        pr, _ = status.summarize(pull(comments=[said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-03"), said("3", "ann", "2026-01-05")],
                                      reviews=[said("8", "bob", "2026-01-06", state="APPROVED")],
                                      threads=[(True, [said("4", "bob", "2026-01-02")]), (False, [said("5", "bob", "2026-01-02"), said("6", "me", "2026-01-04")]), (False, [said("7", "bob", "2026-01-02")])]), "me")
        self.assertEqual([(c["id"], c["mine"], c["by"]) for c in pr["unresolved"]], [("3", False, "ann"), ("6", True, "bob"), ("7", False, "bob")])
        self.assertEqual((pr["threads"], pr["waiting"]), ({"open": 2, "resolved": 1}, 1))

    def ticket(self, comments, assignee="Me", category="In Progress"):
        f = {"summary": "s", "status": {"name": "On Hold", "statusCategory": {"name": category}}, "assignee": {"displayName": assignee}, "updated": "2026-12-22T12:53-0600"}
        made = [{"id": str(i), "author": {"displayName": who}, "created": f"2026-01-0{i + 1}T00:00:00.000+0000", "text": "x", "mentions": m} for i, (who, m) in enumerate(comments)]
        return status.ticket("https://j/", "AB-1", f, made, lambda a: (a or {}).get("displayName") == "Me", "id-me")

    def test_ticket(self):
        k = self.ticket([("Ann", []), ("Me", []), ("Bob", [])])
        self.assertEqual((k["status"], k["category"], k["mine"], k["updated"], k["parent"]), ("On Hold", "indeterminate", True, "2026-12-22T18:53:00Z", None))
        self.assertEqual([n["id"] for n in k["needs"]], ["2"])
        self.assertEqual(k["needs"][0]["url"], "https://j/browse/AB-1?focusedCommentId=2")
        self.assertEqual(self.ticket([("Bob", [])], assignee="Ann")["needs"], [])
        self.assertEqual(len(self.ticket([("Bob", ["id-me"])], assignee="Ann")["needs"]), 1)
        self.assertEqual(self.ticket([("Bob", ["id-ann"])])["needs"], [])
        self.assertEqual(self.ticket([("Bob", [])], category="Done")["needs"], [])

    def test_blockers_that_are_open(self):
        link = lambda key, how, state: {"type": {"inward": how}, "inwardIssue": {"key": key, "fields": {"summary": "s", "status": {"name": state}}}}
        links = [link("A-1", "is blocked by", "Draft"), link("A-2", "is blocked by", "Done"), link("A-3", "relates to", "Draft"), {"type": {"inward": "is blocked by"}, "outwardIssue": {"key": "A-4"}}]
        self.assertEqual(status.blockers(links), [{"key": "A-1", "summary": "s", "status": "Draft"}])

    def test_only_jiras_own_answers_are_read(self):
        use = lambda id, tool, key: {"type": "tool_use", "id": id, "name": status.CLAUDE_JIRA[0] + tool, "input": {"issueIdOrKey": key}}
        res = lambda id, data, **kw: dict(type="tool_result", tool_use_id=id, content=[{"type": "text", "text": data if isinstance(data, str) else status.json.dumps({"data": data})}], **kw)
        events = [use("a", "getJiraIssue", "AB-1"), use("b", "listJiraIssueComments", "AB-1"), use("c", "atlassianUserInfo", None), use("d", "getJiraIssue", "AB-2"),
                  res("a", {"key": "AB-1", "fields": {"summary": "s"}}), res("b", {"comments": [{"id": "9"}]}), res("c", {"accountId": "me"}), res("d", "no such issue", is_error=True),
                  res("stray", {"key": "AB-3", "fields": {}}), {"type": "text", "text": '{"data":{"key":"AB-4","fields":{}}}'}]
        stream = "not json\n" + "\n".join(status.json.dumps({"type": "x", "message": {"content": [e]}}) for e in events)
        self.assertEqual(status.results_of(stream), ("me", {"AB-1": {"summary": "s"}}, {"AB-1": [{"id": "9"}]}))
        self.assertEqual(status.plain('<p><span data-type="mention">@Ann</span> it&#039;s<br>so</p>').split(), ["@Ann", "it's", "so"])

    def test_each_comment_is_told_once(self):
        ev = [dict(id=i, at=at, bot=bot) for i, at, bot in (("old", "2026-01-01", False), ("new", "2026-01-03", False), ("told", "2026-01-03", False), ("bot", "2026-01-03", True))]
        seen = {"since": "2026-01-02", "ids": ["told"]}
        self.assertEqual([e["id"] for e in status.fresh(ev, seen, False)], ["new"])
        self.assertEqual([e["id"] for e in status.fresh(ev, seen, True)], ["new", "bot"])

    def test_worktrees_of_a_real_repo(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=d + "/r", check=True, capture_output=True)
            Path(d, "r").mkdir()
            git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "AB-1-x", "../w")
            Path(d, "w", "f").write_text("x")
            repo = status.local({"repos": [d + "/r", d + "/missing"], **CFG})["repos"]
            self.assertEqual([(w["branch"], w["tickets"], w["dirty"], w["main"]) for w in repo[0]["worktrees"]],
                             [("main", [], 0, True), ("AB-1-x", ["AB-1"], 1, False)])
            self.assertTrue(repo[1]["error"])


if __name__ == "__main__":
    unittest.main()
