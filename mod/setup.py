#!/usr/bin/env python3
"""BranchCanopy's setup: `setup.py <mode> <config.json> <state dir> [...]`. Python 3.9 stdlib only.

state              prints what is set up and signed in; asks nobody but the tools themselves
find <path>        prints the repositories in and under a folder that aren't on the list yet; changes nothing
add <path>…        adds the repository each folder is in
drop <path>        takes a repository off the list; nothing on disk changes
set <key> <json>   changes "agent", "host", "tickets", "jira.site", "jira.site:<repository>" or "azure.project"
leave <what>       signs out of claude, codex, github, jira, jira:<host> or azure:<organization>. Accounts themselves aren't touched
open <what>        opens a terminal window with `connect`, for one of: claude, codex, gemini, github, azure, jira, jira:<host>
connect <what>     for a terminal: installs the tool if you agree, then runs its own sign-in

Passwords and tokens are typed into that terminal, never into BranchCanopy. Jira and Azure DevOps tokens go to the system's own password store (see
system.py), the rest is kept by each tool itself.
"""
import getpass
import json
import os
import re
import subprocess
import sys
import time
import traceback
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import azure
import boards
import ide
import jira
import settings
import status
import system
from base import load, save, sh

TOOLS = {  # command: (name, ways to install it, its page)
    "claude": ("Claude Code", (("brew", "install", "--cask", "claude-code"), ("winget", "install", "--id", "Anthropic.ClaudeCode", "-e"), ("npm", "install", "-g", "@anthropic-ai/claude-code")), "https://code.claude.com/docs/en/setup"),
    "codex": ("Codex", (("brew", "install", "--cask", "codex"), ("winget", "install", "--id", "OpenAI.Codex", "-e"), ("npm", "install", "-g", "@openai/codex")), "https://developers.openai.com/codex/cli"),
    "gemini": ("Gemini CLI", (("brew", "install", "gemini-cli"), ("npm", "install", "-g", "@google/gemini-cli")), "https://geminicli.com/docs/get-started/installation/"),
    "gh": ("GitHub CLI", (("brew", "install", "gh"), ("winget", "install", "--id", "GitHub.cli", "-e")), "https://cli.github.com"),
}
AGENTS = ("claude", "codex", "gemini")
SWITCHES = {key for key, value in load(Path(__file__).with_name("config.default.json"), {}).items() if isinstance(value, bool)}
DEEP = 4  # how many folders down `find` looks: workspace/group/team/repository
REFUSED = "refused.json"  # {what you tried to sign in to: why that failed}
SECONDS = 8  # and for how long, should somebody choose a whole disk
SKIP = {"node_modules", "vendor", "venv", "__pycache__", "AppData", "Library"}  # besides folders with a dot in front


def write(path, cfg):
    """Your canopy.json keeps everything BranchCanopy doesn't know."""
    system.write_whole(path, json.dumps(cfg, indent=2, ensure_ascii=False) + "\n")


def edit(path, how, read=None):
    """Changes canopy.json: `how` gets the settings as they are and returns the new ones. One at a time, or two that were read together would each undo the
    other's change. Everything that writes that file goes through here."""
    lock = system.hold(os.path.join(os.path.dirname(os.path.abspath(path)), "canopy-data", "settings.lock"), 15)
    if lock is None:
        raise SystemExit("The settings are being saved by something else. Try again in a moment.")
    try:
        write(path, how((read or settings.config)(path)))
    finally:
        os.close(lock)


ASKS = {"claude": ["claude", "auth", "status"], "codex": ["codex", "login", "status"], "gh": ["gh", "auth", "token", "--hostname", "github.com"]}


def signed(tool):
    """True, False, or None when the tool can't tell before it starts."""
    return system.works(ASKS[tool]) if tool in ASKS else None


def who(tool):
    """The account a tool is signed in with, or None if it doesn't say."""
    try:
        if tool == "claude":
            return json.loads(sh(ASKS[tool], timeout=20)).get("email")
        if tool == "gh":
            return sh(["gh", "config", "get", "user", "--host", "github.com"], timeout=20).strip() or None
    except (RuntimeError, OSError, ValueError, AttributeError, subprocess.TimeoutExpired):
        pass
    return None


def widen(state_dir):
    """Adds your login shell's PATH: tools from nvm and the like are only there. Starting that shell is slow, so the answer is kept a while."""
    file = Path(state_dir) / "path.json"
    known = load(file, {})
    if time.time() - known.get("at", 0) < 120:
        return system.add_path(known["path"].split(os.pathsep))
    found = system.login_path()
    if found:
        save(file, {"at": time.time(), "path": os.pathsep.join(found)})
        system.add_path(found)


def tool(name):
    there = bool(system.find(name))
    good = signed(name) if there else False
    return {"installed": there, "signed": good, "who": who(name) if good else None}


def jira_saved(cfg, site):
    """The email of the saved token, True if the password store is locked, or None."""
    try:
        return (jira.login(cfg, site) or [None])[0]
    except system.Locked:
        return True


def orgs(repos):
    return sorted({r["slug"].split("/")[0] for r in repos if r["host"] == "azure"})


def board_orgs(cfg, repos):
    """The organizations your tickets are in, when they are Azure DevOps work items."""
    return sorted({b.split("/")[0] for b in [(cfg.get("azure") or {}).get("project")] + [boards.board_of(cfg, r) for r in repos] if b}) if settings.tracker(cfg) == "azure" else []


def azure_at(org):
    """{ok, who}. `ok` is None when there is no answer, as without a network: that says nothing about the sign-in."""
    try:
        return {"ok": True, "who": azure.whoami(azure.token(org), org)["name"]}
    except OSError:
        return {"ok": None, "who": None}
    except Exception:
        return {"ok": False, "who": None}


def has_token(org):
    """Is a token of this organization saved here? Else the Azure CLI's sign-in is used."""
    try:
        return bool(system.secret(azure.KEYCHAIN, org))
    except system.Locked:
        return True


def board_ok(org):
    """True, False, or "scope" when you are signed in with a token that can't read work items."""
    try:
        boards.readable(azure.token(org), org)
        return True
    except Exception:
        ok = azure_at(org)["ok"]
        return "scope" if ok else ok


def state(cfg, state_dir):
    repos = [{k: r.get(k) for k in ("path", "name", "host", "slug", "error")} for r in status.local(cfg, count=False)["repos"]]
    host = settings.host_of(cfg, repos)
    needs = orgs(repos) if host == "azure" else []
    own = {r["path"]: settings.own_site(cfg, r["path"]) for r in repos if settings.own_site(cfg, r["path"])}
    if not all(system.find(n) for n in AGENTS + ("gh",)):
        widen(state_dir)
    with ThreadPoolExecutor(8) as pool:
        tools = {n: pool.submit(tool, n) for n in AGENTS + ("gh",)}
        ado = {o: pool.submit(azure_at, o) for o in needs}
        items = {o: pool.submit(board_ok, o) for o in board_orgs(cfg, repos)}
        saved = {o: pool.submit(has_token, o) for o in sorted({*needs, *items})}
        tokens = {s: pool.submit(jira_saved, cfg, s) for s in {settings.common_site(cfg), *own.values()}}
        done = {n: f.result() for n, f in tools.items()}
        return {"repos": repos, "host": host, "agents": {n: done[n] for n in AGENTS}, "github": done["gh"], "azure": {o: f.result() for o, f in ado.items()},
                "boards": {o: f.result() for o, f in items.items()}, "tokens": [o for o, f in saved.items() if f.result()], "unplaced": [r["name"] for r in repos if not boards.board_of(cfg, r)],
                "tickets": settings.tracker(cfg), "site": settings.common_site(cfg), "jira_token": tokens[settings.common_site(cfg)].result(),
                "own_sites": [{"path": p, "site": s, "host": settings.host_name(s), "token": tokens[s].result()} for p, s in own.items()], "editors": ide.here(), "store": system.STORE, "by_agent": jira.by_agent(cfg), "refused": load(Path(state_dir) / REFUSED, {})}


# --- changing the settings ------------------------------------------------------------

def main_checkout(folder):
    """The main checkout of the repository a folder is in: BranchCanopy lists the worktrees from there."""
    try:
        out = sh(["git", "worktree", "list", "--porcelain"], folder)
    except (RuntimeError, OSError):
        raise SystemExit(f"{os.path.basename(system.tidy(folder).rstrip('/'))} isn't a git repository")
    main = out.split("\n", 1)[0][len("worktree "):]
    if "/.git/modules/" in main:  # git names its own folder there, not the one with the files
        raise SystemExit(f"{os.path.basename(system.tidy(folder).rstrip('/'))} is a submodule, and BranchCanopy can't work in those. Clone that repository on its own and add the clone.")
    return main


def under(folder):
    """(clones under a folder, whether it got to look everywhere). The nearest come first. Worktrees and submodules have a file named .git, clones a folder."""
    found, level, end, late = [], [folder], time.monotonic() + SECONDS, False
    for _ in range(DEEP):
        below = []
        for at in level:
            late = time.monotonic() > end
            if late:
                break
            try:
                with os.scandir(at) as entries:
                    below += sorted(system.tidy(e.path) for e in entries if not e.name.startswith(".") and e.name not in SKIP and e.is_dir(follow_symlinks=False))
            except OSError:
                pass  # not yours to read
        found += [p for p in below if os.path.isfile(p + "/.git/HEAD")]
        level = below
        if late:
            break
    return found, not late


def find(cfg, folder):
    """{folder, repos: [{path, name, host, slug}], all}: what `add` could add here. `name`: where it is in the folder. `all`: whether it looked everywhere."""
    folder = system.tidy(os.path.expanduser(folder.strip().strip("\"'")))  # it may be typed by hand
    if not os.path.isdir(folder):
        raise SystemExit(f"There is no folder {folder}")
    folder = folder if os.path.dirname(folder) == folder else folder.rstrip("/")  # a whole disk keeps its /
    paths, everywhere = under(folder)
    try:
        paths.insert(0, main_checkout(folder))
    except SystemExit:
        if not paths:
            raise
    have = known(cfg)
    paths = [p for p in dict.fromkeys(paths) if os.path.realpath(p) not in have]
    places = system.together([partial(status.place_of, p) for p in paths])
    return {"folder": os.path.basename(folder) or folder, "all": everywhere, "repos": [
        {"path": p, "name": p[len(folder) + 1:] if p.startswith(folder + "/") else os.path.basename(p), **(at if isinstance(at, dict) else {"host": None, "slug": None})} for p, at in zip(paths, places)]}


def known(cfg):
    return [os.path.realpath(os.path.expanduser(p)) for p in cfg.get("repos") or []]


def add(cfg, folders):
    have = known(cfg)
    for folder in folders:
        path = main_checkout(folder)
        if os.path.realpath(path) not in have:
            have.append(os.path.realpath(path))
            home = system.tidy(os.path.expanduser("~")) + "/"
            cfg.setdefault("repos", []).append("~/" + path[len(home):] if path.startswith(home) else path)
    return cfg


def site_of(text):
    """https://company.atlassian.net out of what was typed: with or without https, or a whole link to a ticket."""
    m = re.fullmatch(r"\s*(?:https?://)?([a-z0-9][a-z0-9.-]*\.[a-z]{2,})(?:[/?#]\S*)?\s*", text, re.I)
    if not m:
        raise SystemExit("That isn't a web address. It looks like yourcompany.atlassian.net")
    return "https://" + m.group(1).lower()


def words(command):
    try:
        return system.words(command)
    except ValueError:
        raise SystemExit("A quote in that command is never closed")


def is_palette(value):
    """A palette, as palette.js finds one: {name, accent, ground, colors}."""
    def color(text):
        return isinstance(text, str) and re.fullmatch("#[0-9A-Fa-f]{6}", text)
    return bool(isinstance(value, dict) and color(value.get("accent")) and (value.get("ground") is None or color(value["ground"]))
                and isinstance(value.get("colors"), list) and value["colors"] and all(map(color, value["colors"])))


def fits(key, value):
    """Whether a preference (mod/defaults.js) can have this value."""
    if key in SWITCHES:
        return isinstance(value, bool)
    if key == "theme":
        return value in ("proton", "light", "dark", "system")
    if key == "note_font":
        return value in ("handwritten", "app", "comic", "arial", "verdana", "georgia", "times", "courier")
    if key == "open_chat":
        return value in ("ask", "last", "new")
    if key == "repo_header":
        return value in ("fold", "rows", "next")
    if key == "density":
        return value in ("roomy", "normal", "compact")
    if key == "motion":
        return value in ("system", "all", "less")
    if key == "sound":
        return value in ("done", "blocked", "none")
    if key == "open_with":
        return value in ("last", "all", "focus")
    if key in ("font", "code_font"):
        return isinstance(value, str) and len(value) < 100 and value.isprintable()
    if key == "chat_size":
        return type(value) is int and (value == 0 or 9 <= value <= 24)
    if key == "card_shows":
        return isinstance(value, list) and all(v in ("dirty", "turn", "notes", "state", "owner") for v in value)
    if key == "editor":
        return value in ("vscode", "cursor", "zed", "sublime", "idea", "pycharm", "webstorm", "xcode", "other")
    if key == "editor_command":
        return isinstance(value, str) and bool(words(value) or not value)
    if key == "skill_groups_hidden":
        return isinstance(value, list) and all(v in ("repo", "own", "other", "more") for v in value)
    if key == "stale_days":
        return type(value) is int and 0 <= value <= 365
    if key in ("skills_hidden", "stuck_labels"):
        return isinstance(value, list) and all(isinstance(v, str) and v for v in value)
    if key == "code_size":
        return type(value) is int and 9 <= value <= 18
    return key == "card_icons" and isinstance(value, list) and all(v in ("ticket", "pull", "stack", "tests") for v in value)


def without_site(cfg, path):
    """The settings after a repository's own Jira site is taken out. It uses the common one again."""
    now = cfg.get("jira") or {}
    left = {p: s for p, s in (now.get("sites") or {}).items() if os.path.realpath(os.path.expanduser(p)) != os.path.realpath(path)}
    return {**cfg, "jira": {**{k: v for k, v in now.items() if k != "sites"}, **({"sites": left} if left else {})}} if "sites" in now else cfg


def jira_site(cfg, what):
    """The site in `jira` (the common one) or `jira:<host>`. None if it isn't in the settings: nothing else is asked for a token."""
    host = what.partition(":")[2]
    return next((s for s in settings.own_sites(cfg).values() if settings.host_name(s) == host), None) if host else settings.common_site(cfg)


def change(cfg, key, value):
    if key == "agent":
        args = words(value) if isinstance(value, str) else value
        if not args:
            raise SystemExit("Type the command that starts your AI tool")
        cfg["agent"] = args
    elif key == "tickets" and value in ("jira", "github", "azure", "none"):
        cfg["tickets"] = value
    elif key == "host" and value in settings.HOSTS:
        cfg["host"] = value
    elif key == "jira.site":
        cfg["jira"] = {**(cfg.get("jira") or {}), "site": site_of(value) if value.strip() else ""}
    elif key.startswith("jira.site:") and os.path.realpath(key[len("jira.site:"):]) in known(cfg):
        cfg = without_site(cfg, key[len("jira.site:"):])
        if value.strip() and site_of(value) == settings.common_site(cfg):
            raise SystemExit("Your repositories use that site already")
        if value.strip():
            cfg["jira"] = {**(cfg.get("jira") or {}), "sites": {**((cfg.get("jira") or {}).get("sites") or {}), key[len("jira.site:"):]: site_of(value)}}
    elif key == "azure.project":
        project = boards.project_in(value) if value.strip() else ""
        if project is None:
            raise SystemExit("That isn't a project. Paste its address, like dev.azure.com/organization/project")
        cfg["azure"] = {**(cfg.get("azure") or {}), "project": project}
    elif key == "palette" and (value is None or is_palette(value)):
        cfg.pop("palette", None)
        if value:
            cfg["palette"] = value
    elif fits(key, value):
        cfg[key] = value
    else:
        raise SystemExit(f"Can't set {key}")
    return cfg


def forget(service, but=None):
    """Deletes the logins of a service, except the one of the account `but`."""
    for _ in range(5):  # there may be some of earlier accounts
        login = system.secret(service)
        if not login or login[0] == but:
            return
        system.forget_secret(service, login[0])


def name_the_old_login(cfg, new):
    """Before the common site changes: a token saved without a site's name is the old site's, and must not go to the new one."""
    old = settings.common_site(cfg)
    try:
        login = system.secret(jira.KEYCHAIN) if old and old != settings.common_site(new) else None
        if login:
            keep(jira.services(cfg, old)[0], *login, f"BranchCanopy: Jira API token for {settings.host_name(old)}")
            forget(jira.KEYCHAIN)
    except system.Locked as e:
        raise SystemExit(str(e))


def leave(cfg, what):
    """Signs out. A token of BranchCanopy's own is deleted; a tool is signed out by itself, which counts for every program that uses it."""
    kind, _, org = what.partition(":")
    if kind not in ("claude", "codex", "github", "jira", "azure") or (kind == "azure") != bool(org) and not (kind == "jira" and jira_site(cfg, what)):
        raise SystemExit(f"Can't sign out of {what}")
    if kind == "jira":
        for service in jira.services(cfg, jira_site(cfg, what)):
            forget(service)
        if jira.login(cfg, jira_site(cfg, what)):
            raise SystemExit(f"Couldn't delete the token from {system.STORE}")
        return
    if org and system.secret(azure.KEYCHAIN, org):
        system.forget_secret(azure.KEYCHAIN, org)
        if system.secret(azure.KEYCHAIN, org):
            raise SystemExit(f"Couldn't delete the token from {system.STORE}")
        return
    ways = {"claude": [["claude", "auth", "logout"]], "codex": [["codex", "logout"]], "azure": [["az", "logout"]]}.get(kind)
    program = "gh" if kind == "github" else kind
    was = who(program)
    if kind == "github":  # with several accounts gh wants to hear which one, and an old gh doesn't know --user
        out = ["gh", "auth", "logout", "--hostname", "github.com"]
        ways = [[*out, "--user", was], out] if was else [out]
    for n, way in enumerate(ways, 1):
        try:
            sh(way, timeout=30)
            break
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:
            if n == len(ways):
                raise SystemExit(f"The sign-out didn't work: {e}")
    if signed(program) and who(program) == was:  # gh may have moved on to another account of yours
        raise SystemExit(f"{program} still has a sign-in, probably a key that is set for the whole computer, like {'GH_TOKEN' if kind == 'github' else 'ANTHROPIC_API_KEY' if kind == 'claude' else 'OPENAI_API_KEY'}. Remove that to sign out.")


# --- in the terminal ------------------------------------------------------------------

def say(text=""):
    print(text, flush=True)


def head(text):
    say(f"\n\033[1;35m▸ {text}\033[0m")


def install(name):
    title, ways, page = TOOLS[name]
    if system.find(name):
        return
    way = next((w for w in ways if system.find(w[0])), None)
    if not way:
        raise SystemExit(f"{title} isn't installed. Install it from {page}, then press the button in BranchCanopy again.")
    head(f"{title} isn't installed. This installs it:")
    say("  " + " ".join(way))
    input("\nPress Enter to run it, or Ctrl+C to stop. ")
    code = system.call(way)
    system.add_path(system.usual_path())  # it may have put itself in a folder that is new on the PATH
    if code or not system.find(name):
        raise SystemExit(f"\nThat didn't install it. See {page}")


def keep(service, account, secret, label):
    """Into the system's password store."""
    if not re.fullmatch(r"[\x21\x23-\x5b\x5d-\x7e]+", secret) or not re.fullmatch(r"[^\s\"\\]+", account):  # no spaces, quotes or backslashes
        raise SystemExit("That doesn't look right: it has a space or a quote in it. Nothing was saved.")
    if not system.keep_secret(service, account, secret, label):
        raise SystemExit(f"Couldn't save it in {system.STORE}. Nothing was saved.")


def browse(page):
    import webbrowser
    webbrowser.open(page)


def ask_secret(text):
    secret = getpass.getpass(f"{text} (stays hidden while you paste it): ").strip()
    if not secret:
        raise SystemExit("Nothing was pasted.")
    return secret


def jira_name(site, email, token):
    """Who the token signs in as. Asked before it is saved."""
    import web
    try:
        return jira.get(site, (email, token), "/rest/api/3/myself")["displayName"]
    except web.Refused as e:
        raise SystemExit("Jira refused that email and token. Nothing was saved. A token “with scopes” doesn't work here: make one with “Create API token”." if e.code in (401, 403) else f"{site} answered {e.code}. Is the address right?")
    except (OSError, ValueError, KeyError):
        raise SystemExit(f"Couldn't reach Jira at {site}. Is the address right?")


def connect_jira(cfg, path, what="jira"):
    head("Jira")
    site = jira_site(cfg, what)
    if site is None:
        raise SystemExit(f"Can't connect {what}")
    if not site:
        site = site_of(input("Your Jira address, like yourcompany.atlassian.net: "))
    say(f"Site: {site}\n\nMake an API token on the page that opens, with “Create API token”. One “with scopes” doesn't work here. Then come back.\n  https://id.atlassian.com/manage-profile/security/api-tokens")
    browse("https://id.atlassian.com/manage-profile/security/api-tokens")
    email = input("\nYour Atlassian email: ").strip()
    token = ask_secret("API token")
    who = jira_name(site, email, token)
    new = change(settings.config(path), "tickets", "jira")
    if what == "jira":
        new = change(new, "jira.site", site)
    service, *before = jira.services(new, site)
    keep(service, email, token, f"BranchCanopy: Jira API token for {settings.host_name(site)}")
    forget(service, email)  # another email's could be found first. Only now that the new one is saved
    for old in before:
        forget(old)
    def signed_in(now):  # what else changed while you typed stays
        now = change(now, "tickets", "jira")
        return change(now, "jira.site", site) if what == "jira" else now
    edit(path, signed_in)
    return f"Signed in to Jira as {who}"


def connect_azure(cfg):
    head("Azure DevOps")
    repos = status.local(cfg, count=False)["repos"]
    code, items = orgs(repos), board_orgs(cfg, repos)
    needs = sorted({*code, *items})
    if not needs:
        raise SystemExit("BranchCanopy doesn't know your organization yet. Add a repository from Azure DevOps, or the project of your tickets, in its setup first.")
    say("Organization: " + ", ".join(needs))
    if system.find("az") and input("\nSign in with your browser (Enter), or paste a personal access token (t)? ").strip().lower() != "t":
        if system.call(["az", "login", "--allow-no-subscriptions", "--output", "none"]):
            raise SystemExit("\nThe sign-in didn't finish.")
        auth = azure.browser_token()
        names = dict.fromkeys(azure.whoami(auth, org)["name"] for org in needs)
        for org in needs:  # a saved token would win over the browser's sign-in, which works by now
            system.forget_secret(azure.KEYCHAIN, org)
        return "Signed in to Azure DevOps as " + ", ".join(names)
    import web
    names = []
    for org in needs:
        page = f"https://dev.azure.com/{org}/_usersSettings/tokens"
        scopes = " and ".join(["Code: Read & write"] * (org in code) + ["Work Items: Read"] * (org in items))
        say(f"\nMake a personal access token for {org} on the page that opens, with {scopes}.\n  {page}")
        browse(page)
        token = ask_secret("Token")
        auth = web.basic("", token)
        names.append(azure.whoami(auth, org)["name"])
        if org in items:
            try:
                boards.readable(auth, org)
            except RuntimeError as e:
                raise RuntimeError(f"the token can't read work items ({e}). Give it Work Items: Read. It wasn't saved")
        keep(azure.KEYCHAIN, org, token, "BranchCanopy: Azure DevOps token")
    return "Signed in to Azure DevOps as " + ", ".join(dict.fromkeys(names))


def connect(cfg, path, what):
    if what.partition(":")[0] == "jira":
        return connect_jira(cfg, path, what)
    if what == "azure":
        return connect_azure(cfg)
    name = "gh" if what == "github" else what
    install(name)
    title = TOOLS[name][0]
    if signed(name):
        return f"{title} is signed in already"
    head(f"{title}: signing in")
    if name == "gemini":
        say("Gemini CLI asks how you want to sign in when it starts. Once it answers you, type /quit.")
        system.call(["gemini"])
        return "Done"
    system.call({"claude": ["claude", "auth", "login"], "codex": ["codex", "login"], "gh": ["gh", "auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"]}[name])
    if not signed(name):
        raise SystemExit("\nThe sign-in didn't finish. Press the button in BranchCanopy to try again.")
    if name == "gh":
        system.call(["gh", "auth", "setup-git", "--hostname", "github.com"])  # so that pushing works too
    return f"{title} is signed in"


def connect_and_note(config, state_dir, what):
    """Signs in. Why that didn't work is kept for the settings: the terminal's window may be closed by then."""
    file = Path(state_dir) / REFUSED
    note = lambda why: save(file, {**{k: v for k, v in load(file, {}).items() if k != what}, **({what: why} if why else {})})
    try:
        done = connect(settings.config(config), config, what)
    except SystemExit as e:
        if isinstance(e.code, str):
            note(e.code.strip())
        raise
    except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:
        note(f"That didn't work: {e}")
        raise
    note(None)
    return done


def linger():
    """Keeps the window open until you have read it. What went wrong is printed first: it would come after this, and be gone at once."""
    why = sys.exc_info()[1]
    if isinstance(why, SystemExit) and isinstance(why.code, str):
        say(why.code)
        why.code = 1
    elif why:
        traceback.print_exc()
    try:
        input("\nPress Enter to close this window. ")
    except (KeyboardInterrupt, EOFError):
        pass


def open_terminal(config, state_dir, what):
    if what not in AGENTS + ("github", "azure", "jira") and not (what.startswith("jira:") and jira_site(settings.config(config), what)):
        raise SystemExit(f"Can't connect {what}")
    try:
        system.open_terminal([*system.PYTHON, os.path.abspath(__file__), "connect", config, state_dir, what], Path(state_dir) / re.sub(r"[^\w-]", "-", f"connect-{what}"))
    except RuntimeError as e:
        raise SystemExit(str(e))


def main():
    mode, path, state_dir = sys.argv[1:4]
    args = sys.argv[4:]
    if mode == "connect":
        system.colors()
        try:
            say(f"\n\033[1;32m✓ {connect_and_note(path, state_dir, args[0])}.\033[0m Close this window and go back to BranchCanopy.")
        except (KeyboardInterrupt, EOFError):
            say("\nStopped. Nothing was changed.")
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:  # OSError: also when there is no network
            raise SystemExit(f"\nThat didn't work: {e}")
        finally:
            if not system.KEEPS_WINDOW:
                linger()
        return
    if mode == "prefer":  # nothing about the sign-ins changes, so it doesn't wait for them
        edit(path, lambda cfg: change(cfg, args[0], json.loads(args[1])))
        return print("null")
    if mode == "drop":  # one or more of them. The window takes them off its list itself, so this doesn't look at the sign-ins either
        gone = {os.path.realpath(p) for p in args}

        def without(cfg):
            for p in args:
                cfg = without_site(cfg, p)
            return {**cfg, "repos": [p for p in cfg.get("repos") or [] if os.path.realpath(os.path.expanduser(p)) not in gone]}
        edit(path, without)
        return print("null")
    if mode == "find":
        return print(json.dumps(find(settings.config(path), args[0])))
    if mode == "open":
        open_terminal(path, state_dir, args[0])
    elif mode == "add":
        edit(path, lambda cfg: add(cfg, args))
    elif mode == "set":
        def changed(cfg):
            new = change(json.loads(json.dumps(cfg)), args[0], json.loads(args[1]))  # a copy: the old site is still needed
            if args[0] == "jira.site":
                name_the_old_login(cfg, new)
            return new
        edit(path, changed)
    elif mode == "leave":
        cfg = settings.config(path)  # also finds the tools that only your login shell knows
        try:
            leave(cfg, args[0])
        except system.Locked as e:
            raise SystemExit(str(e))
    print(json.dumps(state(settings.config(path), state_dir)))


if __name__ == "__main__":
    main()
