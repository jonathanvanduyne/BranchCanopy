"""Azure DevOps work items as tickets, with azure.py's sign-in. The same functions as jira.py has: `keys_in`, `look`, `title` and `mine`. A ticket's key is "organization/project#123". Python 3.9 stdlib only."""
import re
from urllib.parse import quote, unquote

import azure
import issues
from base import plain, waiting

CATEGORY = {"Proposed": "new", "InProgress": "indeterminate", "Resolved": "indeterminate", "Completed": "done", "Removed": "done"}
PARENT, BLOCKER = "System.LinkTypes.Hierarchy-Reverse", "System.LinkTypes.Dependency-Reverse"
API = "api-version=7.1"


def board_of(cfg, repo):
    """organization/project whose work items a repository's branches name: the one in the settings, else the repository's own."""
    chosen = (cfg.get("azure") or {}).get("project")
    return chosen or ("/".join(azure.split(repo["slug"])[:2]) if repo and repo.get("host") == "azure" else None)


def project_in(text):
    """organization/project out of a link to anything in a project, or as typed. None if it is neither."""
    text = text.strip()
    m = re.match(r"(?:https?://)?(?:[^@/\s]+@)?dev\.azure\.com/([^/\s?#]+)/([^/_?#][^/?#]*)", text) or re.match(r"(?:https?://)?([\w-]+)\.visualstudio\.com/(?:DefaultCollection/)?([^/_?#][^/?#]*)", text)
    if not m and "://" not in text and ".com" not in text:
        m = re.fullmatch(r"([\w-]+)/([^/#?]+)", text)
    return "/".join(unquote(p).strip() for p in m.groups()) if m else None


def numbers(branch):
    return issues.numbers(re.sub(r"(^|/)AB#", r"\1", branch or "", flags=re.I))


def pasted(text):
    """(organization or None, number) of the work item in a pasted link, AB#123, #123 or number."""
    m = re.search(r"(?:dev\.azure\.com/([^/\s]+)|//([\w-]+)\.visualstudio\.com)/\S*?(?:_workitems/edit/|[?&]workitem=)(\d+)", text, re.I)
    if m:
        return m.group(1) or m.group(2), m.group(3)
    return None, issues.pasted(re.sub(r"\bAB#", "#", text, flags=re.I))[1]


def readable(auth, org):
    """Fails if the sign-in may not read work items: a token made for the code alone can't."""
    azure.call(auth, f"{quote(org)}/_apis/wit/workitemrelationtypes?{API}")


def get(auth, org, ids, more):
    """{number: work item}, without those that don't exist or aren't yours to see."""
    out = {}
    for i in range(0, len(ids), 200):
        found = azure.call(auth, f"{quote(org)}/_apis/wit/workitems?ids={','.join(ids[i:i + 200])}&errorPolicy=omit&{more}&{API}")["value"]
        out.update({str(w["id"]): w for w in found if w and w.get("fields")})
    return out


def title(_cfg, key):
    slug, _, n = key.rpartition("#")
    org = slug.split("/")[0]
    item = get(azure.token(org), org, [n], "fields=System.Title").get(n)
    if not item:
        raise RuntimeError(f"There is no work item {n} in {org}, or it isn't yours to see")
    return item["fields"]["System.Title"]


def linked(item, kind):
    """The numbers of the work items it has a link of this kind to."""
    return [r["url"].rstrip("/").rpartition("/")[2] for r in item.get("relations") or [] if r.get("rel") == kind]


def said(text):
    """(who it mentions, the text without markup). Mentions are links in HTML comments and @<id> in Markdown ones."""
    ids = re.findall(r'data-vss-mention="[^"]*?([0-9a-f-]{36})"|@<([0-9a-f-]{36})>', text or "", re.I)
    return [(a or b).lower() for a, b in ids], " ".join(plain(re.sub(r"@<[0-9a-f-]{36}>", "@someone", text or "", flags=re.I)).split())


def ticket(item, me, category, comments, others, org):
    """A work item as the panel shows a ticket. `category`: (project, type, state) -> new, indeterminate or done. `others`: the linked ones."""
    f, n, name = item["fields"], str(item["id"]), azure.naming(me)
    who = lambda key: f.get(key) if isinstance(f.get(key), dict) else {"displayName": re.sub(r"\s*<.*", "", f[key])} if f.get(key) else None
    stage = lambda x: category(x.get("System.TeamProject"), x.get("System.WorkItemType"), x.get("System.State"))
    page = f"https://dev.azure.com/{quote(org)}/{quote(f['System.TeamProject'])}/_workitems/edit/{n}"
    talk = []
    for c in comments:
        by, (to, text) = c.get("createdBy") or {}, said(c.get("text"))
        cid = c.get("id") or c.get("commentId")
        if not c.get("isDeleted"):
            talk.append({"id": f"wi-{n}-{cid}", "kind": "ticket", "author": name(by), "mine": by.get("id") == me["id"], "app": azure.author(by, name)["__typename"] == "Bot",
                         "at": azure.at(c.get("createdDate")), "text": text[:240], "to": to, "url": f"{page}#{cid}"})
    talk.sort(key=lambda c: c["at"], reverse=True)
    owner, state = who("System.AssignedTo"), stage(f)
    mine = bool(owner) and owner.get("id") == me["id"]
    brief = lambda o: {"key": f"{org}/{o['fields'].get('System.TeamProject')}#{o['id']}", "summary": o["fields"].get("System.Title") or "", "status": o["fields"].get("System.State") or "Unknown"}
    near = lambda kind: [others[i] for i in linked(item, kind) if i in others]
    priority, due = f.get("Microsoft.VSTS.Common.Priority"), f.get("Microsoft.VSTS.Scheduling.DueDate") or f.get("Microsoft.VSTS.Scheduling.TargetDate")
    return {"summary": f.get("System.Title") or f"#{n}", "status": f.get("System.State") or "Unknown", "category": state, "assignee": name(owner) if owner else None, "mine": mine,
            "priority": f"P{priority}" if priority else None, "reporter": name(who("System.CreatedBy")), "type": f.get("System.WorkItemType"), "due": (due or "")[:10] or None,
            "updated": azure.at(f.get("System.ChangedDate")), "parent": next((brief(o) for o in near(PARENT)), None), "blockers": [brief(o) for o in near(BLOCKER) if stage(o["fields"]) != "done"],
            "talk": [c for c in talk if not c["app"]], "needs": waiting(talk, mine, state, me["id"].lower())}


def keys_in(branch, cfg, repo=None):
    board = board_of(cfg, repo)
    return [f"{board}#{n}" for n in numbers(branch)] if board else []


def look(_cfg, keys, _state_dir):
    """(state, {key: ticket}, []): state is "ok", or what went wrong."""
    try:
        return "ok", tickets(keys), []
    except Exception as e:
        return f"Azure DevOps: {e}", {}, []


def tickets(keys):
    """{key: ticket} for keys of any projects."""
    by, out = {}, {}
    for key in keys:
        by.setdefault(key.split("/")[0], []).append(key)
    for org, wanted in by.items():
        auth, number, stages = azure.token(org), lambda key: key.rpartition("#")[2], {}
        me, found = azure.whoami(auth, org), get(auth, org, sorted({number(k) for k in wanted}), "$expand=relations")
        near = sorted({n for w in found.values() for kind in (PARENT, BLOCKER) for n in linked(w, kind)})
        others = get(auth, org, near, "fields=System.Title,System.State,System.WorkItemType,System.TeamProject")

        def category(project, kind, state):
            if (project, kind) not in stages:
                try:
                    answer = azure.call(auth, f"{quote(org)}/{quote(project)}/_apis/wit/workitemtypes/{quote(kind)}/states?{API}")["value"]
                    stages[project, kind] = {s["name"]: s.get("category") for s in answer}
                except Exception:  # the ticket still shows, as one that is being worked on
                    stages[project, kind] = {}
            return CATEGORY.get(stages[project, kind].get(state), "indeterminate")

        def talk(w):
            project = quote(w["fields"]["System.TeamProject"])
            return azure.call(auth, f"{quote(org)}/{project}/_apis/wit/workItems/{w['id']}/comments?$top=20&order=desc&api-version=7.1-preview.4").get("comments") or []

        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(6) as pool:
            talks = dict(zip(found, pool.map(talk, found.values())))
        for key in wanted:
            w = found.get(number(key))
            out[key] = ticket(w, me, category, talks[number(key)], others, org) if w else {"error": "There is no work item with this number"}
    return out


def mine(cfg, repo, _how):
    """(your open work items for a repository, the last changed first: [{key, title, status}], False)."""
    board = board_of(cfg, repo)
    if not board:
        return [], False
    org, project = board.split("/", 1)
    query = ("SELECT [System.Id] FROM WorkItems WHERE [System.TeamProject] = @project AND [System.AssignedTo] = @me "
             "AND [System.State] NOT IN ('Done', 'Closed', 'Completed', 'Removed') ORDER BY [System.ChangedDate] DESC")
    found = azure.call(azure.token(org), f"{quote(org)}/{quote(project)}/_apis/wit/wiql?$top=30&{API}", {"query": query})["workItems"]
    keys = [f"{board}#{w['id']}" for w in found]
    known = tickets(keys) if keys else {}  # with the category of their states: a project can name those as it likes
    return [{"key": k, "title": known[k]["summary"], "status": known[k]["status"]} for k in keys if known.get(k, {}).get("status") and known[k]["category"] != "done"], False
