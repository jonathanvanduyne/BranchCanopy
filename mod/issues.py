"""GitHub Issues as tickets, through `gh`. A ticket's key is "owner/repo#123". Python 3.9 stdlib only."""
import json
import re
import subprocess

ISSUE = """number title url state stateReason updatedAt author{login} assignees(first:10){nodes{login}} labels(first:20){nodes{name}}
 milestone{title dueOn} comments(last:20){nodes{id url createdAt bodyText author{login __typename}}}"""
PER_ASK = 40  # issues in one question, so that GitHub answers it in time


def numbers(branch):
    """The issue a branch is for: 123-title, feature/123-title or issue-123, as GitHub names them itself."""
    return re.findall(r"(?:^|/)(?:issues?-|gh-)?#?(\d{1,7})(?=$|[-_])", branch or "", re.I)


def pasted(text):
    """(owner/repo or None, number) of the issue in a pasted link, #123, or number."""
    m = re.search(r"github\.com/([^/\s]+/[^/\s]+)/issues/(\d+)", text)
    if m:
        return m.group(1), m.group(2)
    m = re.search(r"(?:^|\s)#(\d{1,7})\b", text) or re.fullmatch(r"\s*(\d{1,7})\s*", text)
    return (None, m.group(1)) if m else (None, None)


def ask(slug, wanted):
    """(your login, {number: issue or None}). A number that is no issue is only a gap in the answer."""
    owner, name = slug.split("/")
    query = "query($owner:String!,$name:String!){viewer{login} repository(owner:$owner,name:$name){id %s}}" % " ".join(f"i{int(n)}:issue(number:{int(n)}){{{ISSUE}}}" for n in wanted)
    r = subprocess.run(["gh", "api", "graphql", "-f", "query=" + query, "-f", f"owner={owner}", "-f", f"name={name}"], capture_output=True, text=True, timeout=45, stdin=subprocess.DEVNULL)
    try:
        data = json.loads(r.stdout)["data"]
        return data["viewer"]["login"], {n: data["repository"].get(f"i{int(n)}") for n in wanted}
    except (ValueError, KeyError, TypeError, AttributeError):
        raise RuntimeError((r.stderr or r.stdout).strip().split("\n")[0] or "gh gave no answer")


def ticket(issue, me, waiting):
    """An issue as the panel shows a ticket. `waiting` picks the comments that need your reply, as for Jira."""
    login = lambda a: (a or {}).get("login") or "ghost"
    people = [login(a) for a in issue["assignees"]["nodes"]]
    labels = [l["name"] for l in issue["labels"]["nodes"]]
    held = next((l for l in labels if re.search(r"block|on.?hold", l, re.I)), None)
    done = issue["state"] == "CLOSED"
    talk = [{"id": c["id"], "kind": "ticket", "author": login(c["author"]), "mine": login(c["author"]) == me, "app": (c["author"] or {}).get("__typename") == "Bot", "at": c["createdAt"],
             "text": " ".join(c["bodyText"].split())[:240], "to": re.findall(r"@([A-Za-z0-9-]+)", c["bodyText"]), "url": c["url"]} for c in issue["comments"]["nodes"]]
    talk.sort(key=lambda c: c["at"], reverse=True)
    mine, state = me in people, "done" if done else "indeterminate" if people else "new"
    mile = issue.get("milestone") or {}
    return {"summary": issue["title"], "status": ("Not planned" if issue.get("stateReason") == "NOT_PLANNED" else "Closed") if done else (held or "Open").capitalize(), "category": state,
            "assignee": ", ".join(people) or None, "mine": mine, "priority": next((l for l in labels if re.search(r"priority|^p\d$", l, re.I)), None), "reporter": login(issue["author"]),
            "type": None, "due": (mile.get("dueOn") or "")[:10] or None, "updated": issue["updatedAt"], "parent": None, "blockers": [],
            "talk": [c for c in talk if not c["app"]], "needs": waiting(talk, mine, state, me)}


def tickets(keys, waiting):
    """{key: ticket} for keys of any repositories."""
    by, out = {}, {}
    for key in keys:
        slug, _, n = key.rpartition("#")
        by.setdefault(slug, []).append(n)
    for slug, wanted in by.items():
        for at in range(0, len(wanted), PER_ASK):
            me, found = ask(slug, wanted[at:at + PER_ASK])
            for n, issue in found.items():
                out[f"{slug}#{n}"] = ticket(issue, me, waiting) if issue else {"error": "There is no issue with this number"}
    return out
