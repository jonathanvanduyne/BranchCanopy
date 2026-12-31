"""The part of a failed check's log that says why. Usage: checklog.py show <worktree> <the check's url>

Prints {text} from GitHub Actions and Azure Pipelines, or {text: null, why} for a check that runs elsewhere: only its own page has its log.
A log is only asked for in the worktree's own repository, whatever the url says, with the sign-in that its pull requests come with."""
import json
import re
import sys

import azure
from base import sh
from status import place_of

LINES, WIDTH = 60, 400
JOB = re.compile(r"^https://github\.com/([^/]+/[^/]+)/actions/runs/\d+(?:/attempts/\d+)?/job/(\d+)")
BUILD = re.compile(r"^https://dev\.azure\.com/([^/]+/[^/]+)/_build/results\?(?:.*&)?buildId=(\d+)")
STAMP = re.compile(r"^\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?")
CODES = re.compile(r"\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))|[\x00-\x08\x0b-\x1f\x7f]")


def tail(log):
    """The last lines before a step gave up. Both services mark errors with ##[error], and where a step's own output begins with ##[endgroup]."""
    rows = [CODES.sub("", STAMP.sub("", line)).rstrip() for line in log.split("\n")]
    ends = [i for i, row in enumerate(rows) if row.startswith("##[error]")]
    end = next((i for i in ends if re.search(r"exit(ed)? (with )?code", rows[i])), ends[0] if ends else len(rows) - 1)
    start = max(0, end + 1 - LINES)
    start = next((i + 1 for i in range(end - 1, start - 1, -1) if rows[i].startswith("##[endgroup]")), start)
    kept = [re.sub(r"^##\[\w+\]", "", row)[:WIDTH] for row in rows[start:end + 1]]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip()


def from_github(slug, job):
    return tail(sh(["gh", "api", f"repos/{slug}/actions/jobs/{job}/logs"]))


def from_azure(slug, build):
    """A build has a log per step: the ones of the steps that failed, the first three."""
    import web
    from urllib.parse import quote
    org, project, _ = azure.split(slug)
    auth, base = azure.token(org), f"{quote(org)}/{quote(project)}/_apis/build/builds/{build}"
    steps = [r for r in azure.call(auth, f"{base}/timeline?api-version=7.1").get("records") or [] if r.get("type") == "Task" and r.get("result") == "failed" and (r.get("log") or {}).get("id")]
    out = []
    for step in sorted(steps, key=lambda r: r.get("order") or 0)[:3]:
        text = web.ask(f"https://dev.azure.com/{base}/logs/{int(step['log']['id'])}?api-version=7.1", {"Accept": "text/plain", "Authorization": auth}, None, 25)
        out.append(f"{step.get('name') or 'Step'}\n{tail(text)}")
    return "\n\n".join(out)


def show(path, url):
    place = place_of(path) or {}
    slug, github, pipeline = place.get("slug") or "", JOB.match(url), BUILD.match(url)
    if github and place.get("host") == "github" and github[1].lower() == slug.lower():
        text = from_github(slug, github[2])
    elif pipeline and place.get("host") == "azure":
        text = from_azure(slug, pipeline[2])
    else:
        return {"text": None, "why": "This check keeps its log on its own page."}
    return {"text": text} if text else {"text": None, "why": "Its log is empty."}


if __name__ == "__main__":
    print(json.dumps(show(*sys.argv[2:])))
