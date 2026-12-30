"""Finds the pull request that brought a commit in: history.py pull <worktree> <commit> prints {"url": …} or {"url": null}."""
import json
import re
import sys

import azure
from base import sh
from status import place_of


def on_github(slug, sha):
    found = json.loads(sh(["gh", "api", f"repos/{slug}/commits/{sha}/pulls"]) or "[]")
    merged = [pr for pr in found if pr.get("merged_at")] or found  # a commit can be on several branches: the one that brought it in was merged
    return merged[0].get("html_url") if merged else None


def on_azure(slug, sha):
    """Asks for the pull requests that have this commit, or that made it when they were completed."""
    from urllib.parse import quote
    org, project, repo = azure.split(slug)
    base, kinds = f"{quote(org)}/{quote(project)}/_apis/git/repositories/{quote(repo)}/pullrequestquery?api-version=7.1", ("lastMergeCommit", "commit")
    answer = azure.call(azure.token(sh, org), base, {"queries": [{"type": kind, "items": [sha]} for kind in kinds]})
    numbers = [pr["pullRequestId"] for result in answer.get("results") or [] for pr in result.get(sha) or []]
    return f"https://dev.azure.com/{quote(org)}/{quote(project)}/_git/{quote(repo)}/pullrequest/{numbers[0]}" if numbers else None


def pull(path, sha):
    place = place_of(path) or {}
    if not re.fullmatch(r"[0-9a-f]{40,64}", sha) or place.get("host") not in ("github", "azure"):
        return {"url": None}
    return {"url": (on_github if place["host"] == "github" else on_azure)(place["slug"], sha)}


if __name__ == "__main__":
    print(json.dumps(pull(*sys.argv[2:])))
