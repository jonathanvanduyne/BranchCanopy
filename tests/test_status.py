"""Run: python3 -m unittest discover -s tests"""
import inspect
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import base
import github
import jira
import pulls
import settings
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
        pr, events = pulls.summarize(pull(**kw), "me")
        return [n["id"] for n in pr["needs"]], [e["id"] for e in events], pr["waiting"]

    def test_every_service_has_the_same_functions(self):
        takes = lambda f: [(p.name.lstrip("_"), p.default) for p in inspect.signature(f).parameters.values()]
        for services, names in ((status.CODE, ("slug_of", "prs_of", "beyond", "failing", "open_pr")), (status.TICKETS, ("keys_in", "look", "title"))):
            first, *others = services.values()
            for service in others:
                for name in names:
                    self.assertEqual(takes(getattr(service, name)), takes(getattr(first, name)), f"{service.__name__}.{name}")

    def test_tickets(self):
        self.assertEqual(status.tickets_of("AB-8347-AB-7631/menu", CFG), ["AB-8347", "AB-7631"])
        self.assertEqual(status.tickets_of(None, CFG), [])
        here = {"host": "github", "slug": "a/b"}
        self.assertEqual(status.tickets_of("feature/12-menu", {"tickets": "github"}, here), ["a/b#12"])
        self.assertEqual(status.tickets_of("AB-1", {**CFG, "tickets": "none"}), [])

    def test_where_tickets_live(self):
        self.assertEqual([settings.tracker(c) for c in ({}, {"jira": {"site": ""}}, {"jira": {"site": "https://x"}}, {"tickets": "github", "jira": {"site": "https://x"}})], ["none", "none", "jira", "github"])

    def test_a_teammates_pull_request_asks_nothing_of_you_but_your_own_threads(self):
        theirs, mine, answer = said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-02"), said("3", "ann", "2026-01-03")
        pr = dict(pull(comments=[said("9", "bob", "2026-01-05")], threads=[(False, [theirs]), (False, [mine, answer])]), author={"login": "ann", "__typename": "User"})
        out, events = pulls.summarize(pr, "me")
        self.assertEqual((out["mine"], out["author"], [n["id"] for n in out["needs"]], [e["id"] for e in events]), (False, "ann", ["3"], ["3"]))
        self.assertEqual({u["id"]: u["theirs"] for u in out["unresolved"]}, {"1": True, "3": False})
        own, _ = pulls.summarize(dict(pr, author={"login": "me", "__typename": "User"}), "me")
        self.assertEqual((own["mine"], len(own["needs"])), (True, 3))

    def test_review_row(self):
        pr = {"number": 7, "title": "t", "url": "u", "headRefName": "b", "isDraft": False, "isCrossRepository": True, "additions": 1, "deletions": 2, "changedFiles": 3,
              "updatedAt": "x", "author": {"login": "dependabot", "__typename": "Bot"}, "commits": {"nodes": []},
              "assignees": {"nodes": []}, "reviewRequests": {"nodes": [{"requestedReviewer": {}}, {"requestedReviewer": None}, {"requestedReviewer": {"login": "ann"}}]}}
        row = pulls.asked(pr, "/r", "me")
        self.assertEqual((row["bot"], row["fork"], row["ci"], row["repo"], row["yours"]), (True, True, None, "/r", False))
        self.assertTrue(pulls.asked(pr, "/r", "ann")["yours"])
        self.assertTrue(pulls.asked(dict(pr, assignees={"nodes": [{"login": "me"}]}), "/r", "me")["yours"])

    def test_slug(self):
        for url in ("git@github.com:a/b.git", "https://github.com/a/b", "https://github.com/a/b.git\n"):
            self.assertEqual(github.slug_of(url), "a/b")
        self.assertIsNone(github.slug_of("https://gitlab.com/a/b"))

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
        self.assertEqual([(r["name"], r["state"]) for r in pulls.reviewers(raw)], [("ann", "AGAIN"), ("bob", "CHANGES_REQUESTED"), ("QA", "ASKED")])
        counts = pulls.tally({"checkRunCountsByState": [{"state": s, "count": n} for s, n in (("SUCCESS", 5), ("SKIPPED", 9), ("FAILURE", 2), ("QUEUED", 1))]})
        self.assertEqual((counts["ok"], counts["bad"], counts["running"]), (5, 2, 1))
        self.assertEqual(pulls.summarize(pull(), "me")[0]["checks"]["ok"], 0)

    def test_labels_and_the_last_thing_that_happened(self):
        pr, _ = pulls.summarize(dict(pull(comments=[said("1", "ann", "2026-01-05")]), updatedAt="2026-01-02", labels={"nodes": [{"name": "do not merge"}]}), "me")
        self.assertEqual((pr["labels"], pr["at"]), (["do not merge"], "2026-01-05"))
        self.assertEqual(pulls.summarize(pull(), "me")[0]["labels"], [])

    def test_when_something_last_happened_in_a_worktree(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a, at="r": subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *a], cwd=f"{d}/{at}", check=True, capture_output=True)
            Path(d, "r").mkdir()
            git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a"); git("worktree", "add", "-b", "b", "../w")
            for path in (Path(d, "r", ".git", "logs", "HEAD"), Path(d, "r", ".git", "worktrees", "w", "logs", "HEAD")):
                os.utime(path, (1000, 1000))
            active = lambda: [w["active"] for w in status.local({"repos": [d + "/r"], "ticket": "x"})["repos"][0]["worktrees"]]
            self.assertEqual(active(), [1000, 1000])
            Path(d, "w", "new.txt").write_text("x", encoding="utf-8")
            os.utime(Path(d, "w", "new.txt"), (2000, 2000))
            self.assertEqual(active(), [1000, 2000])
            self.assertEqual(status.last_move(d), 0)

    def test_unresolved_has_open_threads_and_what_needs_a_reply(self):
        pr, _ = pulls.summarize(pull(comments=[said("1", "ann", "2026-01-01"), said("2", "me", "2026-01-03"), said("3", "ann", "2026-01-05")],
                                      reviews=[said("8", "bob", "2026-01-06", state="APPROVED")],
                                      threads=[(True, [said("4", "bob", "2026-01-02")]), (False, [said("5", "bob", "2026-01-02"), said("6", "me", "2026-01-04")]), (False, [said("7", "bob", "2026-01-02")])]), "me")
        self.assertEqual([(c["id"], c["mine"], c["by"]) for c in pr["unresolved"]], [("3", False, "ann"), ("6", True, "bob"), ("7", False, "bob")])
        self.assertEqual((pr["threads"], pr["waiting"]), ({"open": 2, "resolved": 1}, 1))

    def ticket(self, comments, assignee="Me", category="In Progress"):
        f = {"summary": "s", "status": {"name": "On Hold", "statusCategory": {"name": category}}, "assignee": {"displayName": assignee}, "updated": "2026-12-22T12:53-0600"}
        made = [{"id": str(i), "author": {"displayName": who}, "created": f"2026-01-0{i + 1}T00:00:00.000+0000", "text": "x", "mentions": m} for i, (who, m) in enumerate(comments)]
        return jira.ticket("https://j/", "AB-1", f, made, lambda a: (a or {}).get("displayName") == "Me", "id-me")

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
        self.assertEqual(jira.blockers(links), [{"key": "A-1", "summary": "s", "status": "Draft"}])

    def test_only_jiras_own_answers_are_read(self):
        use = lambda id, tool, key: {"type": "tool_use", "id": id, "name": jira.CLAUDE_JIRA[0] + tool, "input": {"issueIdOrKey": key}}
        res = lambda id, data, **kw: dict(type="tool_result", tool_use_id=id, content=[{"type": "text", "text": data if isinstance(data, str) else status.json.dumps({"data": data})}], **kw)
        events = [use("a", "getJiraIssue", "AB-1"), use("b", "listJiraIssueComments", "AB-1"), use("c", "atlassianUserInfo", None), use("d", "getJiraIssue", "AB-2"),
                  res("a", {"key": "AB-1", "fields": {"summary": "s"}}), res("b", {"comments": [{"id": "9"}]}), res("c", {"accountId": "me"}), res("d", "no such issue", is_error=True),
                  res("stray", {"key": "AB-3", "fields": {}}), {"type": "text", "text": '{"data":{"key":"AB-4","fields":{}}}'}]
        stream = "not json\n" + "\n".join(status.json.dumps({"type": "x", "message": {"content": [e]}}) for e in events)
        self.assertEqual(jira.results_of(jira.lookups(stream)), ("me", {"AB-1": {"summary": "s"}}, {"AB-1": [{"id": "9"}]}))
        self.assertEqual(base.plain('<p><span data-type="mention">@Ann</span> it&#039;s<br>so</p>').split(), ["@Ann", "it's", "so"])

    @staticmethod
    def said(*calls):
        """What `claude -p` prints for these lookups: (tool, key, what Jira answered)."""
        rows = []
        for n, (tool, key, answer) in enumerate(calls):
            rows += [{"type": "tool_use", "id": str(n), "name": jira.CLAUDE_JIRA[1] + tool, "input": {"issueIdOrKey": key}},
                     {"type": "tool_result", "tool_use_id": str(n), "content": status.json.dumps(answer), "is_error": answer is None}]
        return "\n".join(status.json.dumps({"message": {"content": [r]}}) for r in rows)

    def test_the_connectors_other_answers_are_read_too(self):
        issue, note = {"key": "AB-1", "fields": {"summary": "s", "comment": {"comments": [{"id": "1"}]}}}, [{"id": "9"}]
        read = lambda *calls: jira.results_of(jira.lookups(self.said(*calls)))
        self.assertEqual(read(("getJiraIssue", "AB-1", {"issues": {"nodes": [issue]}})), (None, {"AB-1": issue["fields"]}, {"AB-1": [{"id": "1"}]}))
        self.assertEqual(read(("getJiraIssue", "AB-1", issue), ("listJiraIssueComments", "AB-1", {"comments": {"nodes": note}}), ("atlassianUserInfo", None, {"account_id": "me"})),
                         ("me", {"AB-1": issue["fields"]}, {"AB-1": note}))
        for odd in ({"issues": "none"}, {"issues": {"nodes": [3]}}, [], "text", {"tickets": []}):
            self.assertEqual(read(("getJiraIssue", "AB-1", odd))[1], {}, odd)
        self.assertEqual(jira.said_in({"type": "doc", "content": [{"type": "mention", "attrs": {"id": "7"}}, {"type": "text", "text": "hi"}]})["mentions"], ["7"])

    def by_claude(self, *streams):
        """(what is shown, how often Claude was asked) when it prints these."""
        said = iter(streams)
        with mock.patch.object(jira, "ask_claude", side_effect=lambda *_: next(said)) as asked:
            try:
                return jira.by_claude({"jira": {"name": "Me"}}, "https://x.atlassian.net", ["AB-1"]), asked.call_count
            except RuntimeError as e:
                return str(e), asked.call_count

    def test_each_way_that_claude_fails_has_words_of_its_own(self):
        good = self.said(("getJiraIssue", "AB-1", {"issues": {"nodes": [{"key": "AB-1", "fields": {"summary": "s"}}]}}))
        found, times = self.by_claude("<invoke name=getJiraIssue>", good)  # it only wrote the call down: asked once more
        self.assertEqual((found["AB-1"]["summary"], times), ("s", 2))
        for streams, words, often in ((["", "", good], "didn't look anything up", 2), ([self.said(("getJiraIssue", "AB-1", None))], "Atlassian connector", 1),
                                      ([self.said(("getJiraIssue", "AB-1", {"new": "shape"}), ("atlassianUserInfo", None, {}))], "can't read that answer", 1),
                                      ([self.said(("getJiraIssue", "AB-1", None), ("atlassianUserInfo", None, {"accountId": "me"}))], "Atlassian connector", 1)):
            why, times = self.by_claude(*streams)
            self.assertIn(words, why)
            self.assertEqual(times, often, words)

    def test_your_open_tickets_from_jira(self):
        cfg, repo = {**CFG, "jira": {"site": "https://x.atlassian.net", "sites": {"/other": "https://y.atlassian.net"}}}, {"path": "/r"}
        answer = {"issues": [{"key": "AB-1", "fields": {"summary": "s", "status": {"name": "To Do"}}}]}
        with mock.patch.object(jira, "login", return_value=("a", "b")), mock.patch.object(jira, "get", return_value=answer) as get:
            self.assertEqual(jira.mine(cfg, repo, None), ([{"key": "AB-1", "title": "s", "status": "To Do"}], False))
            self.assertIn("statusCategory%20%21%3D%20Done", get.call_args[0][2])
            self.assertEqual(jira.mine(cfg, {"path": "/other"}, None)[0][0]["key"], "y.atlassian.net/AB-1")
        search = lambda answer: self.said(("searchJiraIssuesUsingJql", None, answer))
        with mock.patch.object(jira, "login", return_value=None), mock.patch.object(jira, "ask_claude") as claude:
            self.assertEqual(jira.mine(cfg, repo, None), ([], True))
            claude.assert_not_called()  # it costs usage: only when you say so
            claude.return_value = search({"issues": {"nodes": answer["issues"]}})
            self.assertEqual([k["key"] for k in jira.mine(cfg, repo, "claude")[0]], ["AB-1"])
            claude.return_value = search({"issues": {"nodes": []}})
            self.assertEqual(jira.mine(cfg, repo, "claude"), ([], False))
            claude.return_value = search(None)
            with self.assertRaisesRegex(RuntimeError, "connector"):
                jira.mine(cfg, repo, "claude")
            with self.assertRaisesRegex(RuntimeError, "isn't connected"):
                jira.mine({**cfg, "agent": ["codex"]}, repo, None)

    def test_each_comment_is_told_once(self):
        ev = [dict(id=i, at=at, bot=bot) for i, at, bot in (("old", "2026-01-01", False), ("new", "2026-01-03", False), ("told", "2026-01-03", False), ("bot", "2026-01-03", True))]
        seen = {"since": "2026-01-02", "ids": ["told"]}
        self.assertEqual([e["id"] for e in pulls.fresh(ev, seen, False)], ["new"])
        self.assertEqual([e["id"] for e in pulls.fresh(ev, seen, True)], ["new", "bot"])

    def test_a_pattern_with_groups_finds_whole_keys(self):
        self.assertEqual(status.tickets_of("ABC-12-fix", {**CFG, "ticket": r"(ABC|XYZ)-(\d+)"}, {"path": "/r"}), ["ABC-12"])

    def test_a_worktree_that_cannot_be_read_leaves_the_others_alone(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", *a], cwd=d + "/r", check=True, capture_output=True)
            Path(d, "r").mkdir()
            git("init", "-b", "main"); git("commit", "--allow-empty", "-m", "a")
            for name in ("AB-1-a", "AB-2-b"):
                git("worktree", "add", "-b", name, "../" + name)
            git("worktree", "lock", "../AB-1-a")
            shutil.rmtree(d + "/AB-1-a")
            Path(d, "AB-2-b", "new").write_text("x")
            trees = status.local({**CFG, "repos": [d + "/r"]})["repos"][0]["worktrees"]
            self.assertEqual([(w["tickets"], w["dirty"], "error" in w) for w in trees], [([], 0, False), (["AB-1"], None, True), (["AB-2"], 1, False)])
            with mock.patch.object(status, "count_changes") as count:
                status.local({**CFG, "repos": [d + "/r"]}, count=False)
            count.assert_not_called()

    def test_the_jira_token_does_not_follow_a_redirect(self):
        got = []

        class Other(BaseHTTPRequestHandler):
            def do_GET(self):
                got.append(self.headers.get("Authorization"))
                self.send_response(200); self.end_headers(); self.wfile.write(b"{}")
            def log_message(self, *_): pass

        other = HTTPServer(("127.0.0.1", 0), Other)

        class Jira(Other):
            def do_GET(self):
                self.send_response(302); self.send_header("Location", f"http://localhost:{other.server_port}/"); self.end_headers()

        site = HTTPServer(("127.0.0.1", 0), Jira)
        for s in (other, site):
            threading.Thread(target=s.serve_forever, args=(0.02,), daemon=True).start()
            self.addCleanup(s.server_close); self.addCleanup(s.shutdown)
        with self.assertRaises(Exception):
            jira.get(f"http://127.0.0.1:{site.server_port}", ("x", "y"), "/")
        self.assertEqual(got, [])

    def test_slow_tickets_are_given_up_and_the_others_kept(self):
        stop = threading.Event()
        self.addCleanup(stop.set)
        cfg = {**CFG, "tickets": "jira", "jira": {"site": "https://x.atlassian.net"}}
        with mock.patch.object(jira, "login", return_value=("a", "b")), mock.patch.object(jira, "get", return_value={"accountId": "1"}), mock.patch.object(jira, "JIRA_SECONDS", 0.3), \
                mock.patch.object(jira, "by_token", lambda _s, _a, key, _m: stop.wait(20) if key == "A-1" else {"k": key}):
            state, got, _ = jira.look(cfg, ["A-1", "A-2"], self.none)
        self.assertEqual(got, {"A-2": {"k": "A-2"}})
        self.assertIn("1 of 2 tickets", state)

    none = "/nowhere"  # a folder for kept pages that can't be written: they are read all the same
    TWO = {**CFG, "jira": {"site": "https://x.atlassian.net", "sites": {"/other": "https://y.atlassian.net"}}}

    def test_each_repository_has_the_tickets_of_its_own_site(self):
        self.assertEqual(status.tickets_of("AB-1-x", self.TWO, {"path": "/r"}), ["AB-1"])
        self.assertEqual(status.tickets_of("AB-1-x", self.TWO, {"path": "/other"}), ["y.atlassian.net/AB-1"])
        self.assertEqual(settings.site_and_key(self.TWO, "y.atlassian.net/AB-1"), ("https://y.atlassian.net", "AB-1"))
        self.assertEqual(settings.site_and_key(self.TWO, "evil.example.com/AB-1")[0], "")
        self.assertEqual(settings.tracker({"jira": {"sites": {"/other": "https://y.atlassian.net"}}}), "jira")

    def two_sites(self, secrets, broken=(), agent="codex"):
        """What both sites answer to AB-1, and which token each was shown."""
        shown = set()
        def get(site, auth, path):
            shown.add((site, auth[1]))
            if site in broken:
                raise OSError("down")
            return {"accountId": "me"} if path.endswith("myself") else []
        def read(site, _auth, key, _me):
            return {"status": "Open", "summary": f"{key} of {site}", "updated": "u", "pages": [], "blockers": [{"key": "AB-2"}]}
        with mock.patch.object(status.system, "secret", secrets.get), mock.patch.object(jira, "get", get), mock.patch.object(jira, "by_token", read):
            return jira.look({**self.TWO, "agent": [agent]}, ["AB-1", "y.atlassian.net/AB-1"], self.none), shown

    def test_two_sites_side_by_side_each_with_its_own_token(self):
        (state, got, ask), shown = self.two_sites({"canopy-jira": ("a", "old"), "canopy-jira-y.atlassian.net": ("b", "y")})
        self.assertEqual((state, ask), ("ok", []))
        self.assertEqual({k: t["summary"] for k, t in got.items()}, {"AB-1": "AB-1 of https://x.atlassian.net", "y.atlassian.net/AB-1": "AB-1 of https://y.atlassian.net"})
        self.assertEqual([t["blockers"][0]["key"] for t in got.values()], ["AB-2", "y.atlassian.net/AB-2"])
        self.assertEqual(shown, {("https://x.atlassian.net", "old"), ("https://y.atlassian.net", "y")})

    def test_one_site_without_a_token_or_an_answer_leaves_the_other(self):
        (state, got, ask), shown = self.two_sites({"canopy-jira": ("a", "old")})
        self.assertEqual((state, got["AB-1"]["status"], ask), ("ok", "Open", []))
        self.assertIn("y.atlassian.net: sign in", got["y.atlassian.net/AB-1"]["error"])
        self.assertEqual(shown, {("https://x.atlassian.net", "old")}, "a token is only for its own site")
        (state, got, ask), _ = self.two_sites({"canopy-jira": ("a", "old")}, agent="claude")
        self.assertEqual((state, list(got), ask), ("ok", ["AB-1"], ["y.atlassian.net/AB-1"]), "Claude reads the other")
        (state, got, _), _ = self.two_sites({"canopy-jira": ("a", "x"), "canopy-jira-y.atlassian.net": ("b", "y")}, broken=["https://y.atlassian.net"])
        self.assertEqual((state, got["AB-1"]["status"]), ("ok", "Open"))
        self.assertIn("down", got["y.atlassian.net/AB-1"]["error"])

    def test_the_pages_a_text_links_to(self):
        text = json.dumps({"a": "see https://X.atlassian.net/wiki/spaces/ENG/pages/12/How+it+works?x=1 and", "b": "https://x.atlassian.net/wiki/pages/viewpage.action?spaceKey=E&pageId=34",
                           "c": "[p](https://x.atlassian.net/wiki/spaces/~me/pages/edit-v2/56) https://x.atlassian.net/wiki/spaces/ENG/pages/12 https://x.atlassian.net/browse/AB-1"})
        got = jira.pages_in(text)
        self.assertEqual([(p["id"], p["title"]) for p in got], [("12", "How it works"), ("34", ""), ("56", "")])
        self.assertEqual(got[0]["url"], "https://x.atlassian.net/wiki/pages/viewpage.action?pageId=12")

    def test_linked_pages_get_their_titles_and_are_kept(self):
        import web
        asked = []
        def get(site, _auth, path):
            asked.append(path)
            if path.endswith("remotelink"):
                return [{"object": {"url": "https://x.atlassian.net/wiki/pages/viewpage.action?pageId=7"}}, {"object": {"url": "https://github.com/a/b"}}, {}]
            if path.endswith("/8"):
                raise web.Refused("u", 404, "no", {}, None)
            return {"title": "Plan"}
        def ticket(updated="u"):
            return {"AB-1": {"status": "Open", "updated": updated, "pages": jira.pages_in("https://x.atlassian.net/wiki/spaces/E/pages/8/Old+plan https://y.atlassian.net/wiki/spaces/E/pages/9/Theirs")}, "AB-2": {"error": "gone"}}
        with tempfile.TemporaryDirectory() as d, mock.patch.object(jira, "get", get):
            one, two, three = ticket(), ticket(), ticket("later")
            jira.add_pages("https://x.atlassian.net", ("a", "b"), one, d)
            self.assertEqual([p["title"] for p in one["AB-1"]["pages"]], ["Plan", "Old plan", "Theirs"])
            self.assertEqual(len(asked), 3, "another company's page is never asked for with this token")
            jira.add_pages("https://x.atlassian.net", ("a", "b"), two, d)
            self.assertEqual((len(asked), two), (3, one))
            jira.add_pages("https://x.atlassian.net", ("a", "b"), three, d)
            self.assertEqual(len(asked), 6, "the ticket changed")
            with mock.patch.object(jira, "get", side_effect=OSError("down")):
                four = ticket("latest")
                jira.add_pages("https://x.atlassian.net", ("a", "b"), four, d)
            self.assertEqual(four["AB-1"]["pages"], one["AB-1"]["pages"], "what was known stays")

    def test_a_locked_keyring_is_said_and_not_taken_for_a_missing_token(self):
        with mock.patch.object(jira, "login", side_effect=status.system.Locked):
            self.assertIn("locked", jira.look({**CFG, "tickets": "jira", "jira": {"site": "https://x.atlassian.net"}}, [], self.none)[0])

    def test_a_repo_keeps_its_worktrees_when_something_else_about_it_fails(self):
        tree = {"path": "/r", "branch": "main", "main": True}
        with mock.patch.object(status, "trees_of", side_effect=lambda _: [dict(tree)]), mock.patch.object(status, "place_of", side_effect=OSError("too slow")), mock.patch.object(status, "default_of", return_value="main"):
            repo = status.local({"repos": ["/r"], "ticket": "x"}, count=False)["repos"][0]
        self.assertEqual(([w["path"] for w in repo["worktrees"]], repo["default"], repo["error"]), (["/r"], "main", "too slow"))

    def test_a_repo_that_fails_is_named_and_the_others_answer(self):
        repo = lambda name: {"path": "/" + name, "host": "github", "slug": "o/" + name, "worktrees": [], "error": None}
        def prs(slug, _branches, _state_dir):
            if slug == "o/bad":
                raise RuntimeError("no")
            return "me", [dict(pull(comments=[said("c1", "sam", "2026-01-02")]), author={"login": "me"})], []
        def look(d, tracked):
            with mock.patch.object(status, "local", return_value={"repos": [repo("bad"), repo("good")]}), mock.patch.object(github, "prs_of", prs), \
                    mock.patch.object(status, "tracked", side_effect=tracked):
                return status.remote(CFG, d, "2026-01-03")
        with tempfile.TemporaryDirectory() as d:
            Path(d, "seen.json").write_text('{"since": "2026-01-01", "ids": []}')
            with self.assertRaises(KeyboardInterrupt):
                look(d, KeyboardInterrupt)
            out = look(d, lambda *_: ("ok", {}, []))
            self.assertEqual((out["failed"], [p["repo"] for p in out["prs"]]), (["/bad"], ["/good"]))
            self.assertEqual([e["id"] for e in out["new"]], ["c1"], "a look that was cut off must not swallow it")
            self.assertEqual(look(d, lambda *_: ("ok", {}, []))["new"], [])

    def test_a_pull_request_is_only_read_in_full_when_it_changed(self):
        glance = lambda n, **more: {"id": f"P{n}", "number": n, "updatedAt": "1", "reviewThreads": {"nodes": []}, **more}
        lists, asked = [glance(1), glance(2)], []

        def sh(args):
            query, given = args[4], dict(a.split("=", 1) for a in args[6::2])
            if "search(" in query:
                self.assertNotIn("bodyText", query)
                return json.dumps({"data": {"viewer": {"login": "me"}, "search": {"nodes": lists}, "reviews": {"nodes": []}, "repository": {"b0": {"nodes": lists[:1]}}}})
            asked.append(sorted(given.values()))
            return json.dumps({"data": {p: {"number": int(id[1:]), "full": True} for p, id in given.items()}})
        with tempfile.TemporaryDirectory() as d, mock.patch.object(github, "sh", sh):
            look = lambda: [pr["number"] for pr in github.prs_of("a/b", ["x"], d)[1] if pr["full"]]
            self.assertEqual((look(), look(), asked), ([1, 2], [1, 2], [["P1", "P2"]]))
            lists[1] = glance(2, reviewThreads={"nodes": [{"id": "t", "isResolved": True}]})
            self.assertEqual((look(), asked[1:]), ([1, 2], [["P2"]]))
            del lists[1]
            self.assertEqual((look(), len(asked), len(base.load(Path(d) / "prs-a-b.json", {}))), ([1], 2, 1), "one that was closed is forgotten")
            with mock.patch.object(github.time, "time", return_value=time.time() + github.KNOWN_SECONDS):
                self.assertEqual((look(), asked[2:]), ([1], [["P1"]]))
            lists[:] = [glance(n) for n in range(1, 24)]
            self.assertEqual((len(look()), [len(a) for a in asked[3:]]), (23, [10, 10, 3]))

    def test_a_look_at_github_costs_little(self):
        """By GitHub's rule: every list counts as if it were full. A hundred of them is one point, and there are 5,000 points in an hour."""
        lists = lambda fields: 1 + fields.count("(last:") + fields.count("(first:") + fields.count("contexts{") + fields.count("{totalCount}")
        with mock.patch.object(github, "sh", return_value=json.dumps({"data": {"viewer": {"login": "me"}, "search": {"nodes": []}, "reviews": {"nodes": []}, "repository": {f"b{i}": {"nodes": []} for i in range(8)}}})) as sh:
            github.prs_of("a/b", [f"x{i}" for i in range(8)])
        self.assertEqual(sh.call_count, 1)
        self.assertNotIn("comments(", github.GLANCE + github.REVIEW_FIELDS)
        self.assertLessEqual((30 + 8) * lists(github.GLANCE) + (50 + 15) * lists(github.REVIEW_FIELDS), 700)

    def test_what_came_after_your_review(self):
        pr = lambda seen, *commits: {"url": "u", "viewerLatestReview": seen and {"commit": {"oid": seen}}, "latest": {"nodes": [{"commit": {"oid": c}} for c in commits]}}
        self.assertEqual(pulls.since_review(pr("b", "a", "b", "c", "d")), {"count": 2, "more": False, "rewritten": False, "url": "u/files/b..d"})
        for same in (pr("b", "a", "b"), pr(None, "a"), pr("b"), {"url": "u"}):
            self.assertIsNone(pulls.since_review(same))
        self.assertTrue(pulls.since_review(pr("gone", "a", "b"))["rewritten"])
        many = pulls.since_review(pr("old", *map(str, range(github.MOST_COMMITS))))
        self.assertEqual((many["count"], many["more"], many["rewritten"]), (github.MOST_COMMITS, True, False))
        own = dict(pull(), **pr("a", "a", "b"), author={"login": "me", "__typename": "User"})
        self.assertIsNone(pulls.summarize(own, "me")[0]["since"], "your own pull request")
        self.assertEqual(pulls.summarize(own, "ann")[0]["since"]["count"], 1)

    @staticmethod
    def over(n, state, at, **more):
        return {"number": n, "title": "t", "url": f"u/{n}", "state": state, "headRefName": "x", "headRefOid": f"c{n}", "mergedAt": at if state == "MERGED" else None, "closedAt": at, "isCrossRepository": False,
                "viewerDidAuthor": True, "author": {"login": "me"}, **more}

    def test_the_pull_request_that_is_over_and_the_one_a_commit_is_of(self):
        over = self.over
        said = {"id": "r", "b0": {"nodes": [over(1, "CLOSED", "2026-01-01"), over(2, "MERGED", "2026-01-02"), over(3, "MERGED", "2026-01-03", isCrossRepository=True)]}, "b1": {"nodes": []},
                "h0": {"associatedPullRequests": {"nodes": [over(4, "OPEN", None, viewerDidAuthor=False, author={"login": "ann"})]}}, "h1": None,
                "h2": {"associatedPullRequests": {"nodes": [over(5, "MERGED", "2026-01-01")]}}}
        with mock.patch.object(github, "sh", return_value=json.dumps({"data": {"repository": said}})):
            ended, there = github.beyond("a/b", ["x", "y"], ["o1", "o2", "o3"])
        self.assertEqual({b: (pr["number"], pr["state"]) for b, pr in ended.items()}, {"x": (2, "merged")})
        self.assertEqual({c: (pr["number"], pr["author"], pr["mine"]) for c, pr in there.items()}, {"o1": (4, "ann", False)}, "a commit of main is nobody's review")

    def test_commits_after_a_merge_and_a_new_branch_with_an_old_name(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", "-c", "user.name=a", "-c", "user.email=a@b.c", *a], cwd=d, check=True, capture_output=True, text=True).stdout.strip()
            commit = lambda text: git("commit", "-q", "--allow-empty", "-m", text) or git("rev-parse", "HEAD")
            git("init", "-q", "-b", "main")
            commit("one")
            git("update-ref", "refs/remotes/origin/main", "HEAD")
            git("checkout", "-q", "-b", "x")
            head = commit("work")
            later = lambda head: status.after(d, "x", {"head": head}, "main")
            self.assertEqual(later(head), 0)
            commit("more")
            self.assertEqual(later(head), 1)
            git("checkout", "-q", "-B", "x", "main")
            git("merge", "-q", "--no-ff", "-m", "merge", head)
            git("update-ref", "refs/remotes/origin/main", "HEAD")
            self.assertIsNone(later(head), "it starts at main, where the old one is in already")
            self.assertIsNone(later("0" * 40), "a commit that isn't here")

    def test_only_worktrees_without_an_open_pull_request_are_looked_up_further(self):
        trees = [{"path": "/m", "branch": "main", "head": "m"}, {"path": "/a", "branch": "a", "head": "1"}, {"path": "/b", "branch": "b", "head": "2"}, {"path": "/c", "branch": None, "head": "3"}]
        repo = {"path": "/r", "name": "r", "host": "github", "slug": "o/r", "default": "main", "worktrees": trees, "error": None}
        with mock.patch.object(github, "beyond", return_value=({"b": {"number": 2, "head": "2"}}, {"3": {"number": 9}})) as beyond, mock.patch.object(status, "after", return_value=0):
            ended, heads = status.look_beyond(repo, [{"branch": "a"}])
            self.assertEqual(beyond.call_args[0], ("o/r", ["b"], ["3"]))
            self.assertEqual(([(e["branch"] if "branch" in e else e["number"], e["later"]) for e in ended], heads), ([(2, 0)], [{"number": 9, "repo": "/r", "commit": "3"}]))
            beyond.reset_mock()
            self.assertEqual(status.look_beyond({**repo, "worktrees": trees[:2]}, [{"branch": "a"}]), ([], []))
            beyond.assert_not_called()

    def test_one_code_host_at_a_time(self):
        repos = [{"host": None}, {"host": "github"}, {"host": "azure"}]
        self.assertEqual([settings.host_of(cfg, repos) for cfg in ({}, {"host": "azure"}, {"host": "gone"})], ["github", "azure", "github"])
        self.assertEqual(settings.host_of({"host": "azure"}, repos[:2]), "github", "a choice no repository is on is left aside")
        self.assertIsNone(settings.host_of({}, repos[:1]))

    def test_only_the_host_in_use_is_asked(self):
        repos = [{"path": "/" + host, "host": host, "slug": "a/b/c", "name": host, "worktrees": [], "error": None} for host in ("github", "azure")]
        with tempfile.TemporaryDirectory() as d, mock.patch.object(status, "local", return_value={"repos": repos}), mock.patch.object(github, "prs_of", return_value=("me", [], [])), \
                mock.patch.object(status, "tracked", return_value=("ok", {}, [])), mock.patch.object(status.azure, "prs_of", side_effect=AssertionError) as other:
            self.assertEqual(status.remote(CFG, d, "2026-01-03")["failed"], [])
            other.assert_not_called()

    def test_what_went_wrong_is_told_not_the_hint_after_it(self):
        with self.assertRaisesRegex(RuntimeError, "fatal: no such branch"):
            base.sh([status.system.script_shell(), "-c", "echo 'fatal: no such branch\nhint: try again' >&2; exit 1"])

    def test_the_default_branch_is_what_the_clone_noted(self):
        with tempfile.TemporaryDirectory() as d:
            git = lambda *a: subprocess.run(["git", *a], cwd=d, check=True, capture_output=True)
            git("init", "-b", "main")
            self.assertIsNone(status.default_of(d))
            git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/release/next")
            self.assertEqual(status.default_of(d), "release/next")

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
