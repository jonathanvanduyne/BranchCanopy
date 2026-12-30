"""Azure DevOps pull requests, in the shape GitHub gives them. The same functions as github.py has: `slug_of`, `prs_of`, `beyond`, `failing` and `open_pr`. Python 3.9 stdlib only.

Signs in with a personal access token from the system's password store (saved by setup.py), else with the Azure CLI's own sign-in (`az login`).
A repository is named "organization/project/repository".
"""
import json
import re
from functools import partial
from urllib.parse import quote, unquote

import system
from base import sh

KEYCHAIN = "canopy-azure"
RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798"  # Azure DevOps itself, as `az` names it
VOTE = {10: "APPROVED", 5: "APPROVED", -5: "CHANGES_REQUESTED", -10: "CHANGES_REQUESTED"}
CHECK = {"approved": "SUCCESS", "succeeded": "SUCCESS", "rejected": "FAILURE", "broken": "FAILURE", "failed": "FAILURE", "error": "FAILURE",
         "queued": "PENDING", "running": "PENDING", "pending": "PENDING"}


def slug_of(url):
    """organization/project/repository of a remote's URL, or None."""
    url = url.strip().rstrip("/")
    for pattern in (r"dev\.azure\.com/([^/]+)/([^/]+)/_git/([^/]+)$", r"ssh\.dev\.azure\.com:v3/([^/]+)/([^/]+)/([^/]+)$",
                    r"([\w-]+)\.visualstudio\.com/(?:DefaultCollection/)?([^/]+)/_git/([^/]+)$", r"vs-ssh\.visualstudio\.com:v3/([^/]+)/([^/]+)/([^/]+)$"):
        m = re.search(pattern, url)
        if m:
            return "/".join(unquote(p) for p in m.groups())
    m = re.search(r"(?:dev\.azure\.com/([^/]+)|//(?:[^@/]+@)?([\w-]+)\.visualstudio\.com(?:/DefaultCollection)?)/_git/([^/]+)$", url)  # a project's main repository
    return "/".join(unquote(p) for p in (m.group(1) or m.group(2), m.group(3), m.group(3))) if m else None


def split(slug):
    org, project, repo = slug.split("/")
    return org, project, repo


def token(org):
    """The Authorization header for an organization."""
    saved = system.secret(KEYCHAIN, org)
    if not saved:
        return browser_token()
    import web
    return web.basic("", saved[1])


def browser_token():
    """The same from the Azure CLI's sign-in alone."""
    try:
        return "Bearer " + sh(["az", "account", "get-access-token", "--resource", RESOURCE, "--query", "accessToken", "-o", "tsv"]).strip()
    except Exception:
        raise RuntimeError("not signed in. Open BranchCanopy's setup to connect it")


def call(auth, path, body=None):
    import web
    try:
        text = web.ask("https://dev.azure.com/" + path, {"Content-Type": "application/json", "Authorization": auth}, None if body is None else json.dumps(body).encode(), 25)
    except web.Refused as e:
        if e.code in (301, 302, 401, 403):
            raise RuntimeError("the sign-in was refused, or may not read this")
        try:
            said = json.loads(e.read().decode()).get("message")
        except ValueError:
            said = None
        raise RuntimeError(said or f"answered {e.code}")
    try:
        return json.loads(text)
    except ValueError:  # its sign-in page, with a success code
        raise RuntimeError("the sign-in was refused")


def whoami(auth, org):
    """{id, name} of who is signed in."""
    who = call(auth, f"{quote(org)}/_apis/connectionData")["authenticatedUser"]
    return {"id": who["id"], "name": who.get("providerDisplayName") or who.get("customDisplayName") or "you"}


# --- turning its answers into GitHub's shape ----------------------------------------

def at(text):
    return re.sub(r"\.\d+", "", text or "").replace("+00:00", "Z")


def branch(ref):
    return re.sub(r"^refs/heads/", "", ref or "")


def naming(me):
    """A function from an identity to its name. Only you ever get your name, also when somebody else is called the same."""
    def name(who):
        shown = (who or {}).get("displayName") or "Someone"
        if (who or {}).get("id") == me["id"]:
            return me["name"]
        return f"{shown} ({who.get('uniqueName') or 'other'})" if shown == me["name"] else shown
    return name


def author(who, name):
    robot = re.search(r"build service|\bbot\b", (who or {}).get("displayName") or "", re.I) or str((who or {}).get("descriptor") or "").startswith("svc.")
    return {"login": name(who), "__typename": "Bot" if robot else "User"}


def decision(people):
    votes = [p.get("vote", 0) for p in people]
    if any(v < 0 for v in votes):
        return "CHANGES_REQUESTED"
    if any(v > 0 for v in votes) and all(p.get("vote", 0) > 0 for p in people if p.get("isRequired")):
        return "APPROVED"
    return "REVIEW_REQUIRED" if people else None


def prop(thread, key):
    value = (thread.get("properties") or {}).get(key)
    return value.get("$value") if isinstance(value, dict) else value


def talk(pr, threads, url, name):
    """(review threads, comments that can't be resolved, votes) of a pull request."""
    open_, loose, votes = [], [], []
    for t in threads:
        if t.get("isDeleted"):
            continue
        said = [c for c in t.get("comments") or [] if not c.get("isDeleted")]
        link = f"{url}?discussionId={t['id']}"
        if prop(t, "CodeReviewThreadType") == "VoteUpdate" and said:
            vote = VOTE.get(int(prop(t, "CodeReviewVoteResult") or 0))
            if vote:
                votes.append({"id": f"az-{pr}-{t['id']}", "url": link, "submittedAt": at(said[0].get("publishedDate")), "state": vote, "bodyText": "", "author": author(said[0].get("author"), name)})
            continue
        nodes = [{"id": f"az-{pr}-{t['id']}-{c['id']}", "url": link, "createdAt": at(c.get("publishedDate")), "author": author(c.get("author"), name),
                  "bodyText": re.sub(r"@<[0-9A-Fa-f-]{36}>", "@someone", c.get("content") or "")} for c in said if c.get("commentType", "text") in ("text", 1)]
        if not nodes:
            continue
        if t.get("status") in (None, "unknown"):
            loose += nodes
            continue
        where = t.get("threadContext") or {}
        line = (where.get("rightFileStart") or where.get("leftFileStart") or {}).get("line")
        open_.append({"id": str(t["id"]), "isResolved": t["status"] not in ("active", "pending"), "path": (where.get("filePath") or "").lstrip("/") or None, "line": line, "comments": {"nodes": nodes[-5:]}})
    return open_, loose, votes


def checks(evaluations, statuses, base):
    """[{name, state, url}]: builds a branch policy asks for, and what other tools report. The other policies aren't checks."""
    out = {}
    for e in evaluations:
        config, context = e.get("configuration") or {}, e.get("context") or {}
        if (config.get("type") or {}).get("displayName") != "Build" or e.get("status") not in CHECK:
            continue
        name = (config.get("settings") or {}).get("displayName") or context.get("buildDefinitionName") or "Build"
        out[name] = {"name": name, "state": CHECK[e["status"]], "url": f"{base}/_build/results?buildId={context['buildId']}" if context.get("buildId") else None}
    for s in sorted(statuses, key=lambda s: s.get("id", 0)):  # the last word of each
        name = "/".join(filter(None, [(s.get("context") or {}).get("genre"), (s.get("context") or {}).get("name")])) or "Status"
        if s.get("state") in CHECK:
            out[name] = {"name": name, "state": CHECK[s["state"]], "url": s.get("targetUrl")}
        else:
            out.pop(name, None)
    return list(out.values())


def node(pr, slug, name, threads=(), evaluations=(), statuses=(), labels=()):
    org, project, repo = split(slug)
    base = f"https://dev.azure.com/{quote(org)}/{quote(project)}"
    url, people = f"{base}/_git/{quote(repo)}/pullrequest/{pr['pullRequestId']}", pr.get("reviewers") or []
    open_, loose, votes = talk(pr["pullRequestId"], threads, url, name)
    ran = checks(evaluations, statuses, base)
    states = [c["state"] for c in ran]
    rollup = {"state": next((s for s in ("FAILURE", "PENDING") if s in states), "SUCCESS"),
              "contexts": {"checkRunCountsByState": [{"state": s, "count": states.count(s)} for s in sorted(set(states))]}} if ran else None
    return {
        "number": pr["pullRequestId"], "title": pr.get("title") or "", "url": url, "headRefName": branch(pr["sourceRefName"]), "baseRefName": branch(pr["targetRefName"]), "isDraft": bool(pr.get("isDraft")),
        "author": author(pr.get("createdBy"), name), "reviewDecision": decision(people), "mergeable": "CONFLICTING" if pr.get("mergeStatus") == "conflicts" else "MERGEABLE",
        "additions": 0, "deletions": 0, "changedFiles": 0, "isCrossRepository": bool(pr.get("forkSource")), "updatedAt": at(pr.get("creationDate")), "labels": {"nodes": [{"name": l["name"]} for l in labels if l.get("name") and l.get("active", True)]}, "assignees": {"nodes": []},
        "commits": {"nodes": [{"commit": {"statusCheckRollup": rollup}}]},
        "reviewRequests": {"nodes": [{"requestedReviewer": {"name" if p.get("isContainer") else "login": name(p)}} for p in people if not p.get("vote") and not p.get("hasDeclined")]},
        "latestOpinionatedReviews": {"nodes": [{"state": VOTE[p["vote"]], "url": url, "author": author(p, name)} for p in people if p.get("vote") in VOTE]},
        "comments": {"nodes": loose}, "reviews": {"nodes": votes}, "reviewThreads": {"nodes": open_},
        "failing": [{"name": c["name"], "url": c["url"] or url} for c in ran if c["state"] == "FAILURE"],
    }


# --- asking it ------------------------------------------------------------------------

def prs_of(slug, branches, state_dir=None):
    """(your name, open pull requests that are yours or on `branches`, those that wait for your review)."""
    org, project, repo = split(slug)
    auth, home = token(org), f"{quote(org)}/{quote(project)}/_apis"
    here = f"{home}/git/repositories/{quote(repo)}"
    me = whoami(auth, org)
    name, active = naming(me), []
    for skip in range(0, 1000, 200):
        page = call(auth, f"{here}/pullrequests?searchCriteria.status=active&$top=200&$skip={skip}&api-version=7.1")["value"]
        active += page
        if len(page) < 200:
            break
    mine = lambda pr: (pr.get("createdBy") or {}).get("id") == me["id"]
    wanted = [pr for pr in active if mine(pr) or (branch(pr["sourceRefName"]) in branches and not pr.get("forkSource"))]
    waiting = [pr for pr in active if not mine(pr) and any(p.get("id") == me["id"] and not p.get("vote") and not p.get("hasDeclined") for p in pr.get("reviewers") or [])]

    def optional(path):  # labels, and checks, which need rights of their own: without them the pull request still shows
        try:
            return call(auth, path).get("value", [])
        except RuntimeError:
            return []

    def full(pr):
        n, project_id = pr["pullRequestId"], ((pr.get("repository") or {}).get("project") or {}).get("id")
        threads = call(auth, f"{here}/pullRequests/{n}/threads?api-version=7.1")["value"]
        policies = optional(f"{home}/policy/evaluations?artifactId={quote(f'vstfs:///CodeReview/CodeReviewId/{project_id}/{n}', safe='')}&api-version=7.1-preview.1") if project_id else []
        return node(pr, slug, name, threads, policies, optional(f"{here}/pullRequests/{n}/statuses?api-version=7.1"),
                    optional(f"{here}/pullRequests/{n}/labels?api-version=7.1-preview.1"))

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(6) as pool:
        return me["name"], list(pool.map(full, wanted)), [node(pr, slug, name) for pr in waiting]


def beyond(slug, branches, heads):
    """What `prs_of` doesn't tell, as github.py's: the last completed or abandoned pull request of these branches, and the one that each of these commits is of."""
    org, project, repo = split(slug)
    auth, here = token(org), f"{quote(org)}/{quote(project)}/_apis/git/repositories/{quote(repo)}"
    me = whoami(auth, org)
    name = naming(me)

    def brief(pr):
        by = pr.get("createdBy") or {}
        return {"number": pr["pullRequestId"], "title": pr.get("title") or "", "branch": branch(pr["sourceRefName"]), "author": name(by), "mine": by.get("id") == me["id"],
                "url": f"https://dev.azure.com/{quote(org)}/{quote(project)}/_git/{quote(repo)}/pullrequest/{pr['pullRequestId']}",
                "state": {"completed": "merged", "abandoned": "closed"}.get(pr.get("status"), "open"), "at": at(pr.get("closedDate")), "head": (pr.get("lastMergeSourceCommit") or {}).get("commitId")}

    def last(b):
        ref = quote(f"refs/heads/{b}", safe="")
        found = [brief(pr) for pr in call(auth, f"{here}/pullrequests?searchCriteria.sourceRefName={ref}&searchCriteria.status=all&$top=20&api-version=7.1")["value"] if not pr.get("forkSource")]
        return max((pr for pr in found if pr["state"] != "open"), key=lambda pr: pr["at"], default=None)
    ended = {b: pr for b, pr in zip(branches, system.together([partial(last, b) for b in branches])) if isinstance(pr, dict)}
    there = {}
    if heads:
        answer = call(auth, f"{here}/pullrequestquery?api-version=7.1", {"queries": [{"type": "commit", "items": heads}]})
        for found in answer.get("results") or []:
            for oid, prs in found.items():
                fits = [pr for pr in map(brief, prs) if pr["state"] == "open" or pr["head"] == oid]
                if fits:
                    there[oid] = max(fits, key=lambda pr: (pr["head"] == oid, pr["state"] == "open"))
    return ended, there


def failing(_slug, pr, _count):
    """[{name, url}] of its failing checks: they came with it."""
    return pr["failing"]


def open_pr(slug, source, base, title, body, draft, items=(), path=None):
    """`items`: the numbers of the work items it is for."""
    org, project, repo = split(slug)
    made = call(token(org), f"{quote(org)}/{quote(project)}/_apis/git/repositories/{quote(repo)}/pullrequests?api-version=7.1", {
        "sourceRefName": f"refs/heads/{source}", "targetRefName": f"refs/heads/{base}", "title": title, "description": body[:4000], "isDraft": draft,
        **({"workItemRefs": [{"id": n} for n in items]} if items else {})})
    return f"https://dev.azure.com/{quote(org)}/{quote(project)}/_git/{quote(repo)}/pullrequest/{made['pullRequestId']}"
