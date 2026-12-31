"""What a pull request needs, from GitHub's answer or from Azure DevOps's in the same shape (azure.py). Python 3.9 stdlib only."""

BAD = ("FAILURE", "ERROR", "TIMED_OUT", "STARTUP_FAILURE", "ACTION_REQUIRED", "CANCELLED")


def is_bot(c):
    a = c.get("author") or {}
    return a.get("__typename") == "Bot"


def login(c):
    return (c.get("author") or {}).get("login") or "ghost"


def item(kind, c, at, **extra):
    text = " ".join((c.get("bodyText") or "").split())
    return dict(id=c["id"], kind=kind, author=login(c), bot=is_bot(c), at=at, url=c["url"], text=text[:240], **extra)


def since_review(pr):
    """What came to a teammate's pull request after your last review: {count, more, rewritten, url}, or None. `count`: how many commits, `more`: at least that
    many. `rewritten`: the commit you reviewed isn't in it anymore, so they can't be counted."""
    seen = ((pr.get("viewerLatestReview") or {}).get("commit") or {}).get("oid")
    commits = [n["commit"]["oid"] for n in (pr.get("latest") or {}).get("nodes", [])]
    if not seen or not commits or commits[-1] == seen:
        return None
    if seen in commits:
        return {"count": len(commits) - 1 - commits.index(seen), "more": False, "rewritten": False, "url": f"{pr['url']}/files/{seen}..{commits[-1]}"}
    many = len(commits) >= 40  # github.py's MOST_COMMITS
    return {"count": len(commits) if many else 0, "more": many, "rewritten": not many, "url": f"{pr['url']}/files"}


def summarize(pr, me):
    """A PR as the panel shows it. `needs`: what waits on you; `events`: everything others said, for notifications.
    `unresolved`: one row per open thread, its latest comment and `by`, the last other person in it; then what else needs a reply,
    since GitHub can't resolve comments outside a thread.
    On a teammate's PR (`mine` false) only threads you took part in are yours to answer or to be told about."""
    own = "author" not in pr or login(pr) == me
    needs, events, unresolved = [], [], []
    comments = pr["comments"]["nodes"]
    reviews = pr["reviews"]["nodes"]
    threads = pr["reviewThreads"]["nodes"]
    mine = [c["createdAt"] for c in comments if login(c) == me] + [r["submittedAt"] for r in reviews if login(r) == me and r["submittedAt"]]
    last_mine = max(mine, default="")
    for t in threads:
        cs = t["comments"]["nodes"]
        involved = own or any(login(c) == me for c in cs)
        for c in cs:
            it = item("thread", c, c["createdAt"], path=t["path"], line=t["line"])
            if login(c) != me and involved:
                events.append(it)
        if t["isResolved"] or not cs:
            continue
        others = [login(c) for c in cs if login(c) != me]
        unresolved.append(dict(it, theirs=not involved, mine=login(cs[-1]) == me, by=others[-1] if others else None))
        if login(cs[-1]) != me and involved:
            needs.append(it)
    for c in comments if own else []:
        it = item("comment", c, c["createdAt"])
        if login(c) == me:
            continue
        events.append(it)
        if not it["bot"] and it["at"] > last_mine:
            needs.append(it)
    for r in reviews if own else []:
        if not r["submittedAt"] or not r["bodyText"].strip() and r["state"] not in ("APPROVED", "CHANGES_REQUESTED"):
            continue  # an empty review only carries its threads, which are listed themselves
        it = item("review", r, r["submittedAt"], state=r["state"])
        if login(r) == me:
            continue
        events.append(it)
        if not it["bot"] and it["at"] > last_mine and r["state"] != "APPROVED":
            needs.append(it)
    needs.sort(key=lambda i: i["at"], reverse=True)
    waiting = len([i for i in unresolved if i["mine"]])
    unresolved = sorted(unresolved + [dict(i, mine=False, by=i["author"]) for i in needs if i["kind"] != "thread"], key=lambda i: i["at"], reverse=True)
    rollup = (pr["commits"]["nodes"] or [{"commit": {}}])[0]["commit"].get("statusCheckRollup") or {}
    return {
        "number": pr["number"], "title": pr["title"], "url": pr["url"], "branch": pr["headRefName"], "draft": pr["isDraft"],
        "author": login(pr), "mine": own, "since": None if own else since_review(pr),
        "at": max([pr.get("updatedAt") or "", *(c["createdAt"] for c in comments), *(r["submittedAt"] or "" for r in reviews)]), "labels": [l["name"] for l in (pr.get("labels") or {}).get("nodes", [])],
        "review": pr["reviewDecision"], "conflict": pr["mergeable"] == "CONFLICTING",
        "ci": rollup.get("state"), "checks": tally(rollup.get("contexts") or {}), "needs": needs, "waiting": waiting, "unresolved": unresolved,
        "threads": {"open": len([t for t in threads if not t["isResolved"]]), "resolved": len([t for t in threads if t["isResolved"]])},
        "reviewers": reviewers(pr), "base": pr.get("baseRefName"), "add": pr.get("additions", 0), "del": pr.get("deletions", 0), "files": pr.get("changedFiles", 0),
    }, events


def tally(contexts):
    """How many checks passed, failed and still run. Skipped ones don't count."""
    out = {"ok": 0, "bad": 0, "running": 0, "failed": []}
    for c in contexts.get("checkRunCountsByState", []) + contexts.get("statusContextCountsByState", []):
        if c["state"] == "SUCCESS":
            out["ok"] += c["count"]
        elif c["state"] in BAD:
            out["bad"] += c["count"]
        elif c["state"] in ("IN_PROGRESS", "PENDING", "QUEUED", "WAITING", "EXPECTED"):
            out["running"] += c["count"]
    return out


def reviewers(pr):
    """[{name, state, url}]: who was asked and what they last said. AGAIN: asked for changes, and since asked to look again."""
    asked = [r.get("login") or r.get("name") for r in (n["requestedReviewer"] or {} for n in (pr.get("reviewRequests") or {}).get("nodes", []))]
    out = []
    for r in (pr.get("latestOpinionatedReviews") or {}).get("nodes", []):
        out.append({"name": login(r), "state": "AGAIN" if login(r) in asked else r["state"], "url": r["url"]})
    return out + [{"name": n, "state": "ASKED", "url": pr["url"]} for n in asked if n and n not in [r["name"] for r in out]]


def asked(pr, repo, me):
    """A teammate's pull request that waits for your review, as the list shows it. `yours`: you by name, not only a team you are in."""
    named = [n["requestedReviewer"] or {} for n in pr["reviewRequests"]["nodes"]] + pr["assignees"]["nodes"]
    rollup = (pr["commits"]["nodes"] or [{"commit": {}}])[0]["commit"].get("statusCheckRollup") or {}
    return {"repo": repo, "number": pr["number"], "title": pr["title"], "url": pr["url"], "branch": pr["headRefName"], "draft": pr["isDraft"], "fork": pr["isCrossRepository"],
            "author": login(pr), "bot": is_bot(pr), "add": pr["additions"], "del": pr["deletions"], "files": pr["changedFiles"], "at": pr["updatedAt"], "since": since_review(pr), "ci": rollup.get("state"),
            "yours": any(n.get("login") == me for n in named)}


def fresh(events, seen, bots):
    """Events not told before. `seen` = {since, ids}; since is the moment BranchCanopy first ran, so old comments stay quiet."""
    ids = set(seen["ids"])
    return [e for e in events if e["at"] > seen["since"] and e["id"] not in ids and (bots or not e["bot"])]
