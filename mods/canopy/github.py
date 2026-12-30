"""GitHub's pull requests, through `gh`. The same functions as azure.py has: `slug_of`, `prs_of`, `failing` and `open_pr`. Python 3.9 stdlib only."""
import hashlib
import json
import re
import time
from pathlib import Path

from base import load, save, sh
from pulls import BAD

AUTHOR = "author{login __typename}"
PR_FIELDS = """number title url headRefName isDraft updatedAt labels(first:20){nodes{name}} %(a)s reviewDecision mergeable baseRefName additions deletions changedFiles
 commits(last:1){nodes{commit{statusCheckRollup{state contexts{checkRunCountsByState{state count} statusContextCountsByState{state count}}}}}}
 reviewRequests(first:10){nodes{requestedReviewer{... on User{login} ... on Team{name}}}}
 latestOpinionatedReviews(first:10){nodes{state url %(a)s}}
 comments(last:30){nodes{id url createdAt bodyText %(a)s}}
 reviews(last:30){nodes{id url submittedAt state bodyText %(a)s}}
 reviewThreads(last:100){nodes{id isResolved path line comments(last:5){nodes{id url createdAt bodyText %(a)s}}}}""" % {"a": AUTHOR}

# What tells that a pull request is another one than at the last look. GitHub counts what a question could return, not what it does: PR_FIELDS for every pull
# request at every look came to half of what it allows in an hour, for each repository. So those are only asked for when something here changed.
# Threads and checks are in it because they don't change `updatedAt`.
GLANCE = """id number updatedAt headRefName baseRefName title isDraft mergeable reviewDecision reviewThreads(last:100){nodes{id isResolved}} comments{totalCount} reviews{totalCount}
 commits(last:1){nodes{commit{oid statusCheckRollup{state contexts{checkRunCountsByState{state count} statusContextCountsByState{state count}}}}}}"""
KNOWN_SECONDS, AT_ONCE = 15 * 60, 10  # how long an answer counts at most (an edited comment shows nowhere else), and how many are asked for in one question

REVIEW_FIELDS = "number title url headRefName isDraft isCrossRepository additions deletions changedFiles updatedAt %s assignees(first:10){nodes{login}} reviewRequests(first:20){nodes{requestedReviewer{... on User{login}}}} commits(last:1){nodes{commit{statusCheckRollup{state}}}}" % AUTHOR


def slug_of(url):
    m = re.search(r"github\.com[:/]([^/]+/[^/]+?)(?:\.git)?/?$", url.strip())
    return m.group(1) if m else None


def prs_of(slug, branches, state_dir=None):
    """(your login, open PRs that are yours or on `branches`, PRs that wait for your review). `state_dir`: where what is known of them is kept."""
    owner, name = slug.split("/")
    query = ["query($q:String!,$r:String!,$owner:String!,$name:String!%s){viewer{login} search(query:$q,type:ISSUE,first:30){nodes{... on PullRequest{%s}}} reviews:search(query:$r,type:ISSUE,first:50){nodes{... on PullRequest{%s}}}"
             % ("".join(f",$b{i}:String!" for i in range(len(branches))), GLANCE, REVIEW_FIELDS)]
    query.append(" repository(owner:$owner,name:$name){id ")
    for i in range(len(branches)):
        query.append("b%d:pullRequests(headRefName:$b%d,states:OPEN,first:1){nodes{%s}} " % (i, i, GLANCE))
    query.append("}}")
    args = ["gh", "api", "graphql", "-f", "query=" + "".join(query), "-f", f"q=is:pr is:open author:@me repo:{slug}", "-f", f"r=is:pr is:open review-requested:@me repo:{slug}", "-f", f"owner={owner}", "-f", f"name={name}"]
    for i, b in enumerate(branches):
        args += ["-f", f"b{i}={b}"]
    data = json.loads(sh(args))["data"]
    found = {}
    nodes = list(data["search"]["nodes"])
    for i in range(len(branches)):
        nodes += data["repository"][f"b{i}"]["nodes"]
    for pr in nodes:
        if pr:
            found.setdefault(pr["number"], pr)
    return data["viewer"]["login"], in_full(slug, list(found.values()), state_dir), [pr for pr in data["reviews"]["nodes"] if pr]


def in_full(slug, glances, state_dir=None):
    """These pull requests with all of PR_FIELDS. Only the ones that changed since the last look are asked for."""
    file = Path(state_dir) / f"prs-{slug.lower().replace('/', '-')}.json" if state_dir else None
    known, now, out, ask = load(file, {}) if file else {}, time.time(), {}, []
    for pr in glances:
        mark, had = hashlib.sha1(json.dumps(pr, sort_keys=True).encode()).hexdigest(), known.get(pr["id"])
        if had and had["mark"] == mark and 0 <= now - had["at"] < KNOWN_SECONDS:
            out[pr["id"]] = had
        else:
            ask.append((pr["id"], mark))
    for i in range(0, len(ask), AT_ONCE):
        some = ask[i:i + AT_ONCE]
        query = "query(%s){%s}" % (",".join(f"$p{n}:ID!" for n in range(len(some))), " ".join("p%d:node(id:$p%d){... on PullRequest{%s}}" % (n, n, PR_FIELDS) for n in range(len(some))))
        answer = json.loads(sh(["gh", "api", "graphql", "-f", "query=" + query] + [a for n, (id, _) in enumerate(some) for a in ("-f", f"p{n}={id}")]))["data"]
        for n, (id, mark) in enumerate(some):
            if answer[f"p{n}"]:
                out[id] = {"mark": mark, "at": now, "pr": answer[f"p{n}"]}
    if file and (ask or known.keys() != out.keys()):
        save(file, out)
    return [out[pr["id"]]["pr"] for pr in glances if pr["id"] in out]


def failing(slug, pr, count):
    """[{name, url}] of the failing checks of `pr`, one that `prs_of` returned. They can be anywhere in a long list, so it is read from the end, page by page."""
    owner, name = slug.split("/")
    query = """query($owner:String!,$name:String!,$n:Int!,$before:String){repository(owner:$owner,name:$name){pullRequest(number:$n){commits(last:1){nodes{commit{
 statusCheckRollup{contexts(last:100,before:$before){pageInfo{hasPreviousPage startCursor}
 nodes{... on CheckRun{name conclusion detailsUrl} ... on StatusContext{context state targetUrl}}}}}}}}}}"""
    found, before, seen = {}, None, 0
    for _ in range(5):
        args = ["gh", "api", "graphql", "-f", "query=" + query, "-f", f"owner={owner}", "-f", f"name={name}", "-F", f"n={pr['number']}"]
        data = json.loads(sh(args + (["-f", f"before={before}"] if before else [])))["data"]
        page = data["repository"]["pullRequest"]["commits"]["nodes"][0]["commit"]["statusCheckRollup"]["contexts"]
        for c in page["nodes"]:
            if (c.get("conclusion") or c.get("state")) in BAD:
                seen += 1
                found[c.get("name") or c["context"]] = c.get("detailsUrl") or c.get("targetUrl")
        if seen >= count or not page["pageInfo"]["hasPreviousPage"]:
            break
        before = page["pageInfo"]["startCursor"]
    return [{"name": n, "url": u} for n, u in found.items()]


def open_pr(slug, source, base, title, body, draft, items=(), path=None):
    """Its address. `path`: the checkout, where `gh` looks which repository it is. `items` are Azure DevOps's: GitHub finds the issues in the text."""
    out = sh(["gh", "pr", "create", "--base", base, "--head", source, "--title", title, "--body", body, *(["--draft"] if draft else [])], path, 120)
    return next((l.strip() for l in reversed(out.split("\n")) if l.startswith("https://")), None)
