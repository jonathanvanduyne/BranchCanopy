"""What canopy.json says about where things are: the code host, where tickets live, and which Jira site is whose. Python 3.9 stdlib only."""
import os
import re
from pathlib import Path

import system
from base import load

HOSTS = {"github": "GitHub", "azure": "Azure DevOps"}


def config(path):
    cfg = load(path, None)
    if cfg is None:
        raise SystemExit(f"{path} is missing or not valid JSON")
    cfg.setdefault("ticket", r"\b[A-Z][A-Z0-9]+-\d+")
    # Tools that only your login shell knows, as the setup found them (setup.py's `widen`).
    system.add_path(load(Path(path).parent / "canopy-data" / "path.json", {}).get("path", "").split(os.pathsep))
    return cfg


def agent(cfg):
    return (cfg.get("agent") or ["claude"])[0]


def host_of(cfg, repos):
    """The one code host in use: the one you chose, if a repository is on it, else that of the first repository on any."""
    hosts = [r["host"] for r in repos if r.get("host")]
    return cfg["host"] if cfg.get("host") in hosts else hosts[0] if hosts else None


def tracker(cfg):
    """Where tickets live: "jira", "github", "azure" or "none"."""
    kind = cfg.get("tickets")
    return kind if kind in ("jira", "github", "azure", "none") else "jira" if common_site(cfg) or own_sites(cfg) else "none"


def host_name(site):
    return re.sub(r"^https?://|/.*$", "", site or "").lower()


def common_site(cfg):
    """The Jira site of every repository without one of its own, or ""."""
    return ((cfg.get("jira") or {}).get("site") or "").rstrip("/")


def own_sites(cfg):
    """{repository, as its real path: the Jira site that only it uses}."""
    own = (cfg.get("jira") or {}).get("sites") or {}
    return {os.path.realpath(os.path.expanduser(p)): s.rstrip("/") for p, s in own.items() if s and host_name(s) != host_name(common_site(cfg))}


def own_site(cfg, path):
    own = own_sites(cfg)
    return own.get(os.path.realpath(os.path.expanduser(path)), "") if own and path else ""


def short(key):
    """A ticket's key without its place: `12` of owner/repo#12, `ABC-1` of other.atlassian.net/ABC-1."""
    return re.split(r"[#/]", key or "")[-1]


def site_and_key(cfg, key):
    """(site, key there) of a Jira ticket. One of a repository with a site of its own has the site's name in front: two sites may both have an ABC-1."""
    host, _, there = key.rpartition("/")
    return next((s for s in own_sites(cfg).values() if host_name(s) == host), "") if host else common_site(cfg), there
