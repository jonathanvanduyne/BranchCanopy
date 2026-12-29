#!/usr/bin/env python3
"""BranchCanopy's setup: `setup.py <mode> <config.json> <state dir> [...]`. Python 3.9 stdlib only.

state              prints what is set up and signed in; asks nobody but the tools themselves
find <path>        prints the repositories in and under a folder that aren't on the list yet; changes nothing
add <path>…        adds the repository each folder is in
drop <path>        takes a repository off the list; nothing on disk changes
set <key> <json>   changes "agent", "tickets", "jira.site" or "azure.project"
open <what>        opens a terminal window with `connect`, for one of: claude, codex, gemini, github, azure, jira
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
import status
import system

TOOLS = {  # command: (name, ways to install it, its page)
    "claude": ("Claude Code", (("brew", "install", "--cask", "claude-code"), ("winget", "install", "--id", "Anthropic.ClaudeCode", "-e"), ("npm", "install", "-g", "@anthropic-ai/claude-code")), "https://code.claude.com/docs/en/setup"),
    "codex": ("Codex", (("brew", "install", "--cask", "codex"), ("winget", "install", "--id", "OpenAI.Codex", "-e"), ("npm", "install", "-g", "@openai/codex")), "https://developers.openai.com/codex/cli"),
    "gemini": ("Gemini CLI", (("brew", "install", "gemini-cli"), ("npm", "install", "-g", "@google/gemini-cli")), "https://geminicli.com/docs/get-started/installation/"),
    "gh": ("GitHub CLI", (("brew", "install", "gh"), ("winget", "install", "--id", "GitHub.cli", "-e")), "https://cli.github.com"),
}
AGENTS = ("claude", "codex", "gemini")
DEEP = 4  # how many folders down `find` looks: workspace/group/team/repository
SECONDS = 8  # and for how long, should somebody choose a whole disk
SKIP = {"node_modules", "vendor", "venv", "__pycache__", "AppData", "Library"}  # besides folders with a dot in front


def write(path, cfg):
    """Your canopy.json keeps everything BranchCanopy doesn't know."""
    system.write_whole(path, json.dumps(cfg, indent=2, ensure_ascii=False) + "\n")


def signed(tool):
    """True, False, or None when the tool can't tell before it starts."""
    if tool == "claude":
        return system.works(["claude", "auth", "status"])
    if tool == "codex":
        return system.works(["codex", "login", "status"])
    if tool == "gh":
        return system.works(["gh", "auth", "token", "--hostname", "github.com"])
    return None


def widen(state_dir):
    """Adds your login shell's PATH: tools from nvm and the like are only there. Starting that shell is slow, so the answer is kept a while."""
    file = Path(state_dir) / "path.json"
    known = status.load(file, {})
    if time.time() - known.get("at", 0) < 120:
        return system.add_path(known["path"].split(os.pathsep))
    found = system.login_path()
    if found:
        status.save(file, {"at": time.time(), "path": os.pathsep.join(found)})
        system.add_path(found)


def tool(name):
    there = bool(system.find(name))
    return {"installed": there, "signed": signed(name) if there else False}


def jira_saved():
    try:
        return bool(status.jira_login())
    except system.Locked:
        return True


def orgs(repos):
    return sorted({r["slug"].split("/")[0] for r in repos if r["host"] == "azure"})


def board_orgs(cfg, repos):
    """The organizations your tickets are in, when they are Azure DevOps work items."""
    return sorted({b.split("/")[0] for b in [(cfg.get("azure") or {}).get("project")] + [boards.board_of(cfg, r) for r in repos] if b}) if status.tracker(cfg) == "azure" else []


def azure_ok(org):
    try:
        azure.whoami(azure.token(status.sh, org), org)
        return True
    except Exception:
        return False


def board_ok(org):
    """True, False, or "scope" when you are signed in with a token that can't read work items."""
    try:
        boards.readable(azure.token(status.sh, org), org)
        return True
    except Exception:
        return "scope" if azure_ok(org) else False


def state(cfg, state_dir):
    repos = [{k: r.get(k) for k in ("path", "name", "host", "slug", "error")} for r in status.local(cfg, count=False)["repos"]]
    needs = orgs(repos)
    if not all(system.find(n) for n in AGENTS + ("gh",)):
        widen(state_dir)
    with ThreadPoolExecutor(8) as pool:
        tools = {n: pool.submit(tool, n) for n in AGENTS + ("gh",)}
        ado = {o: pool.submit(azure_ok, o) for o in needs}
        items = {o: pool.submit(board_ok, o) for o in board_orgs(cfg, repos)}
        jira = pool.submit(jira_saved)
        done = {n: f.result() for n, f in tools.items()}
        return {"repos": repos, "agents": {n: done[n] for n in AGENTS}, "github": done["gh"], "azure": {o: f.result() for o, f in ado.items()},
                "boards": {o: f.result() for o, f in items.items()}, "unplaced": [r["name"] for r in repos if not boards.board_of(cfg, r)],
                "tickets": status.tracker(cfg), "site": (cfg.get("jira") or {}).get("site") or "", "jira_token": jira.result(), "store": system.STORE, "by_agent": status.by_agent(cfg)}


# --- changing the settings ------------------------------------------------------------

def main_checkout(folder):
    """The main checkout of the repository a folder is in: BranchCanopy lists the worktrees from there."""
    try:
        out = status.sh(["git", "worktree", "list", "--porcelain"], folder)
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
    folder = system.tidy(folder)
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


def change(cfg, key, value):
    if key == "agent":
        args = words(value) if isinstance(value, str) else value
        if not args:
            raise SystemExit("Type the command that starts your AI tool")
        cfg["agent"] = args
    elif key == "tickets" and value in ("jira", "github", "azure", "none"):
        cfg["tickets"] = value
    elif key == "jira.site":
        cfg["jira"] = {**(cfg.get("jira") or {}), "site": site_of(value) if value.strip() else ""}
    elif key == "azure.project":
        project = boards.project_in(value) if value.strip() else ""
        if project is None:
            raise SystemExit("That isn't a project. Paste its address, like dev.azure.com/organization/project")
        cfg["azure"] = {**(cfg.get("azure") or {}), "project": project}
    else:
        raise SystemExit(f"Can't set {key}")
    return cfg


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
        return status.jira_get(site, (email, token), "/rest/api/3/myself")["displayName"]
    except web.Refused as e:
        raise SystemExit("Jira refused that email and token. Nothing was saved." if e.code in (401, 403) else f"{site} answered {e.code}. Is the address right?")
    except (OSError, ValueError, KeyError):
        raise SystemExit(f"Couldn't reach Jira at {site}. Is the address right?")


def connect_jira(cfg, path):
    head("Jira")
    site = (cfg.get("jira") or {}).get("site")
    if not site:
        site = site_of(input("Your Jira address, like yourcompany.atlassian.net: "))
    say(f"Site: {site}\n\nMake an API token on the page that opens, then come back here.\n  https://id.atlassian.com/manage-profile/security/api-tokens")
    browse("https://id.atlassian.com/manage-profile/security/api-tokens")
    email = input("\nYour Atlassian email: ").strip()
    token = ask_secret("API token")
    who = jira_name(site, email, token)
    keep("canopy-jira", email, token, "BranchCanopy: Jira API token")
    for _ in range(5):  # another email's, which could be found first. Only now that the new one is saved
        old = status.jira_login()
        if not old or old[0] == email:
            break
        system.forget_secret("canopy-jira", old[0])
    write(path, change(change(status.config(path), "tickets", "jira"), "jira.site", site))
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
        auth = azure.browser_token(status.sh)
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
    if what == "jira":
        return connect_jira(cfg, path)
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
    if what not in AGENTS + ("github", "azure", "jira"):
        raise SystemExit(f"Can't connect {what}")
    try:
        system.open_terminal([*system.PYTHON, os.path.abspath(__file__), "connect", config, state_dir, what], Path(state_dir) / f"connect-{what}")
    except RuntimeError as e:
        raise SystemExit(str(e))


def main():
    mode, path, state_dir = sys.argv[1:4]
    args = sys.argv[4:]
    if mode == "connect":
        system.colors()
        try:
            say(f"\n\033[1;32m✓ {connect(status.config(path), path, args[0])}.\033[0m Close this window and go back to BranchCanopy.")
        except (KeyboardInterrupt, EOFError):
            say("\nStopped. Nothing was changed.")
        except (RuntimeError, OSError, subprocess.TimeoutExpired) as e:  # OSError: also when there is no network
            raise SystemExit(f"\nThat didn't work: {e}")
        finally:
            if not system.KEEPS_WINDOW:
                linger()
        return
    if mode == "find":
        return print(json.dumps(find(status.config(path), args[0])))
    if mode == "open":
        open_terminal(path, state_dir, args[0])
    elif mode == "add":
        write(path, add(status.config(path), args))
    elif mode == "drop":
        cfg = status.config(path)
        write(path, {**cfg, "repos": [p for p in cfg.get("repos") or [] if os.path.realpath(os.path.expanduser(p)) != os.path.realpath(args[0])]})
    elif mode == "set":
        write(path, change(status.config(path), args[0], json.loads(args[1])))
    print(json.dumps(state(status.config(path), state_dir)))


if __name__ == "__main__":
    main()
