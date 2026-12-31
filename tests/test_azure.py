"""Run: python3 -m unittest discover -s tests. The answers here are written after Microsoft's documentation, not recorded."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent.parent / "mods" / "canopy"))
sys.dont_write_bytecode = True
import azure
import pulls

ME, ANN = {"id": "1", "displayName": "Me"}, {"id": "2", "displayName": "Ann"}


def pull(n, who, branch, reviewers=(), **more):
    return {"pullRequestId": n, "title": f"T{n}", "createdBy": who, "sourceRefName": "refs/heads/" + branch, "targetRefName": "refs/heads/main", "creationDate": "2026-01-01T00:00:00.123Z",
            "reviewers": list(reviewers), "repository": {"project": {"id": "p"}}, **more}


def said(i, who, at, kind="text"):
    return {"id": i, "author": who, "publishedDate": at, "content": f"c{i}", "commentType": kind}


class Azure(unittest.TestCase):
    def test_slug(self):
        for url in ("https://dev.azure.com/org/My%20Project/_git/repo", "https://org@dev.azure.com/org/My%20Project/_git/repo\n", "git@ssh.dev.azure.com:v3/org/My%20Project/repo",
                    "https://org.visualstudio.com/DefaultCollection/My%20Project/_git/repo", "org@vs-ssh.visualstudio.com:v3/org/My%20Project/repo"):
            self.assertEqual(azure.slug_of(url), "org/My Project/repo", url)
        self.assertEqual(azure.slug_of("https://dev.azure.com/org/_git/repo"), "org/repo/repo")
        self.assertEqual(azure.slug_of("https://org.visualstudio.com/_git/repo"), "org/repo/repo")
        self.assertIsNone(azure.slug_of("https://github.com/a/b"))

    def test_pull_requests_read_like_githubs(self):
        prs = [pull(1, ME, "AB-1-x", [dict(ANN, vote=-5)], mergeStatus="conflicts"), pull(2, ANN, "theirs", [dict(ME, vote=0)]), pull(3, ANN, "other")]
        threads = [{"id": 7, "status": "active", "threadContext": {"filePath": "/a/b.py", "rightFileStart": {"line": 4}}, "comments": [said(1, ANN, "2026-01-02T00:00:00Z")]},
                   {"id": 8, "status": "fixed", "comments": [said(1, ANN, "2026-01-02T00:00:00Z")]},
                   {"id": 9, "comments": [said(1, ANN, "2026-01-03T00:00:00Z", "system")]},
                   {"id": 10, "properties": {"CodeReviewThreadType": {"$value": "VoteUpdate"}, "CodeReviewVoteResult": {"$value": "-5"}}, "comments": [said(1, ANN, "2026-01-03T00:00:00Z", "system")]}]
        builds = [{"status": "rejected", "configuration": {"type": {"displayName": "Build"}, "settings": {"displayName": "CI"}}, "context": {"buildId": 5}},
                  {"status": "rejected", "configuration": {"type": {"displayName": "Minimum number of reviewers"}}}]

        def call(_auth, path, body=None):
            if "connectionData" in path:
                return {"authenticatedUser": {"id": "1", "providerDisplayName": "Me"}}
            return {"value": threads if "/threads" in path else builds if "evaluations" in path else [] if "/statuses" in path else [{"name": "do not merge", "active": True}, {"name": "old", "active": False}] if "/labels" in path else prs}
        with mock.patch.object(azure, "call", call), mock.patch.object(azure, "token", return_value="x"):
            me, mine, waiting = azure.prs_of("org/proj/repo", ["AB-1-x"])
        self.assertEqual((me, [p["number"] for p in mine], [p["number"] for p in waiting]), ("Me", [1], [2]))
        pr, events = pulls.summarize(mine[0], me)
        self.assertEqual((pr["mine"], pr["conflict"], pr["checks"]["bad"], pr["url"]), (True, True, 1, "https://dev.azure.com/org/proj/_git/repo/pullrequest/1"))
        self.assertEqual([(u["path"], u["line"]) for u in pr["unresolved"] if u.get("path")], [("a/b.py", 4)])
        self.assertEqual((pr["labels"], pr["at"]), (["do not merge"], "2026-01-03T00:00:00Z"))
        self.assertIn("az-1-7-1", [e["id"] for e in events])
        self.assertEqual(mine[0]["failing"], [{"name": "CI", "url": "https://dev.azure.com/org/proj/_build/results?buildId=5"}])
        self.assertTrue(pulls.asked(waiting[0], "/r", me)["yours"])

    def test_what_is_over_and_the_commit_of_a_worktree_without_a_branch(self):
        ended = [pull(5, ME, "x", status="completed", closedDate="2026-01-02T00:00:00Z", lastMergeSourceCommit={"commitId": "c5"}), pull(4, ME, "x", status="abandoned", closedDate="2026-01-01T00:00:00Z")]

        def call(_auth, path, body=None):
            if "connectionData" in path:
                return {"authenticatedUser": {"id": "1", "providerDisplayName": "Me"}}
            if "pullrequestquery" in path:
                return {"results": [{"o1": [pull(7, ANN, "theirs", status="active")], "o2": [pull(8, ANN, "old", status="completed", lastMergeSourceCommit={"commitId": "c8"})]}]}
            return {"value": ended if "heads%2Fx&" in path else []}
        with mock.patch.object(azure, "call", call), mock.patch.object(azure, "token", return_value="x"):
            over, there = azure.beyond("org/proj/repo", ["x", "y"], ["o1", "o2"])
        self.assertEqual({b: (pr["number"], pr["state"], pr["head"]) for b, pr in over.items()}, {"x": (5, "merged", "c5")})
        self.assertEqual({c: (pr["number"], pr["author"], pr["mine"]) for c, pr in there.items()}, {"o1": (7, "Ann", False)})

    def test_the_token_is_a_saved_one_or_the_clis(self):
        with mock.patch.object(azure.system, "secret", return_value=("org", "pat")):
            self.assertEqual(azure.token("org"), "Basic OnBhdA==")

        def only_az(args):
            if args[0] == "az":
                return "jwt\n"
            raise RuntimeError
        with mock.patch.object(azure.system, "secret", return_value=None):
            with mock.patch.object(azure, "sh", only_az):
                self.assertEqual(azure.token("org"), "Bearer jwt")
            with mock.patch.object(azure, "sh", side_effect=OSError), self.assertRaisesRegex(RuntimeError, "not signed in"):
                azure.token("org")


if __name__ == "__main__":
    unittest.main()
