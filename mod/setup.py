#!/usr/bin/env python3
"""BranchCanopy's setup: `setup.py <mode> <config.json> <state dir> [...]`. Python 3.9 stdlib only.

state              prints what is set up and signed in; asks nobody but the tools themselves
pick               asks for repository folders with the Mac's own picker, and adds them
drop <path>        takes a repository off the list; nothing on disk changes
set <key> <json>   changes "agent", "tickets", "jira.site" or "azure.project"
open <what>        opens Terminal with `connect`, for one of: claude, codex, gemini, github, azure, jira
connect <what>     for a terminal: installs the tool if you agree, then runs its own sign-in

Passwords and tokens are typed into that terminal, never into BranchCanopy. Jira and Azure DevOps tokens go to the login keychain, the rest is
kept by each tool itself.
"""
import base64
import getpass
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import azure
import boards
import status

TOOLS = {  # command: (name, ways to install it, its page)
    "claude": ("Claude Code", (("brew", "install", "--cask", "claude-code"), ("npm", "install", "-g", "@anthropic-ai/claude-code")), "https://code.claude.com/docs/en/setup"),
    "codex": ("Codex", (("brew", "install", "--cask", "codex"), ("npm", "install", "-g", "@openai/codex")), "https://developers.openai.com/codex/cli"),
    "gemini": ("Gemini CLI", (("brew", "install", "gemini-cli"), ("npm", "install", "-g", "@google/gemini-cli")), "https://geminicli.com/docs/get-started/installation/"),
    "gh": ("GitHub CLI", (("brew", "install", "gh"),), "https://cli.github.com"),
}
AGENTS = ("claude", "codex", "gemini")


def write(path, cfg):
    """Your canopy.json keeps everything BranchCanopy doesn't know."""
    tmp = f"{path}.{os.getpid()}"
    Path(tmp).write_text(json.dumps(cfg, indent=2, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def quiet(args, timeout=20):
    """Whether a command says yes, by its exit code."""
    try:
        return subprocess.run(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=timeout).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


def saved(service, account=None):
    return quiet(["/usr/bin/security", "find-generic-password", "-s", service] + (["-a", account] if account else []))


def signed(tool):
    """True, False, or None when the tool can't tell before it starts."""
    if tool == "claude":
        return quiet(["claude", "auth", "status"])
    if tool == "codex":
        return quiet(["codex", "login", "status"])
    if tool == "gh":
        return quiet(["gh", "auth", "token", "--hostname", "github.com"])
    return None


def widen(state_dir):
    """Adds your login shell's PATH: tools from nvm and the like are only there. Starting that shell is slow, so the answer is kept a while."""
    file = Path(state_dir) / "path.json"
    known = status.load(file, {})
    if time.time() - known.get("at", 0) < 120:
        os.environ["PATH"] += ":" + known["path"]
        return
    try:
        out = subprocess.run([os.environ.get("SHELL") or "/bin/zsh", "-lic", 'echo "PATH<$PATH>"'], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=10).stdout
        found = re.search(r"PATH<(.*)>", out).group(1)
        status.save(file, {"at": time.time(), "path": found})
        os.environ["PATH"] += ":" + found
    except (OSError, subprocess.TimeoutExpired, AttributeError):
        pass


def tool(name):
    there = bool(shutil.which(name))
    return {"installed": there, "signed": signed(name) if there else False}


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
    if not all(shutil.which(n) for n in AGENTS + ("gh",)):
        widen(state_dir)
    with ThreadPoolExecutor(8) as pool:
        tools = {n: pool.submit(tool, n) for n in AGENTS + ("gh",)}
        ado = {o: pool.submit(azure_ok, o) for o in needs}
        items = {o: pool.submit(board_ok, o) for o in board_orgs(cfg, repos)}
        jira = pool.submit(saved, "canopy-jira")
        done = {n: f.result() for n, f in tools.items()}
        return {"repos": repos, "agents": {n: done[n] for n in AGENTS}, "github": done["gh"], "azure": {o: f.result() for o, f in ado.items()},
                "boards": {o: f.result() for o, f in items.items()}, "unplaced": [r["name"] for r in repos if not boards.board_of(cfg, r)],
                "tickets": status.tracker(cfg), "site": (cfg.get("jira") or {}).get("site") or "", "jira_token": jira.result(), "by_agent": status.by_agent(cfg)}


# --- changing the settings ------------------------------------------------------------

def main_checkout(folder):
    """The main checkout of the repository a folder is in: BranchCanopy lists the worktrees from there."""
    try:
        out = status.sh(["git", "worktree", "list", "--porcelain"], folder)
    except (RuntimeError, OSError):
        raise SystemExit(f"{os.path.basename(folder.rstrip('/'))} isn't a git repository")
    return out.split("\n", 1)[0][len("worktree "):]


def add(cfg, folders):
    have = [os.path.realpath(os.path.expanduser(p)) for p in cfg.get("repos") or []]
    for folder in folders:
        path = main_checkout(folder)
        if os.path.realpath(path) not in have:
            have.append(os.path.realpath(path))
            home = os.path.expanduser("~") + "/"
            cfg.setdefault("repos", []).append("~/" + path[len(home):] if path.startswith(home) else path)
    return cfg


def pick():
    script = ['on run', 'activate', 'set picked to choose folder with prompt "Choose the repositories you work in" with multiple selections allowed', 'set out to ""',
              'repeat with f in picked', 'set out to out & POSIX path of f & linefeed', 'end repeat', 'return out', 'end run']
    r = subprocess.run(["/usr/bin/osascript"] + [a for line in script for a in ("-e", line)], capture_output=True, text=True)
    if r.returncode and "-128" not in r.stderr:  # -128: you pressed Cancel
        raise SystemExit(r.stderr.strip() or "The folder picker didn't open")
    return [p for p in r.stdout.split("\n") if p]


def site_of(text):
    """https://company.atlassian.net out of what was typed: with or without https, or a whole link to a ticket."""
    m = re.fullmatch(r"\s*(?:https?://)?([a-z0-9][a-z0-9.-]*\.[a-z]{2,})(?:[/?#]\S*)?\s*", text, re.I)
    if not m:
        raise SystemExit("That isn't a web address. It looks like yourcompany.atlassian.net")
    return "https://" + m.group(1).lower()


def change(cfg, key, value):
    if key == "agent":
        args = shlex.split(value) if isinstance(value, str) else value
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
    if shutil.which(name):
        return
    way = next((w for w in ways if shutil.which(w[0])), None)
    if not way:
        raise SystemExit(f"{title} isn't installed. Install it from {page}, then press the button in BranchCanopy again.")
    head(f"{title} isn't installed. This installs it:")
    say("  " + " ".join(way))
    input("\nPress Enter to run it, or Ctrl+C to stop. ")
    if subprocess.call(way) or not shutil.which(name):
        raise SystemExit(f"\nThat didn't install it. See {page}")


def keep(service, account, secret, label):
    """Into the login keychain, by way of its standard input: arguments can be seen by other programs."""
    if not re.fullmatch(r"[\x21\x23-\x5b\x5d-\x7e]+", secret) or not re.fullmatch(r"[^\s\"\\]+", account):  # no spaces, quotes or backslashes
        raise SystemExit("That doesn't look right: it has a space or a quote in it. Nothing was saved.")
    r = subprocess.run(["/usr/bin/security", "-i"], input=f'add-generic-password -U -s {service} -a "{account}" -l "{label}" -w "{secret}"\n', capture_output=True, text=True)
    if r.returncode or not saved(service, account):
        raise SystemExit("The keychain didn't take it. Nothing was saved.")


def forget(service, account):
    subprocess.run(["/usr/bin/security", "delete-generic-password", "-s", service, "-a", account], capture_output=True)


def ask_secret(text):
    secret = getpass.getpass(f"{text} (stays hidden while you paste it): ").strip()
    if not secret:
        raise SystemExit("Nothing was pasted.")
    return secret


def jira_name(site, email, token):
    """Who the token signs in as. Asked before it is saved."""
    req = urllib.request.Request(site + "/rest/api/3/myself", headers={"Accept": "application/json", "Authorization": "Basic " + base64.b64encode(f"{email}:{token}".encode()).decode()})
    try:
        with urllib.request.build_opener(azure.NoRedirect).open(req, timeout=20) as r:
            return json.loads(r.read().decode())["displayName"]
    except urllib.error.HTTPError as e:
        raise SystemExit("Jira refused that email and token. Nothing was saved." if e.code in (401, 403) else f"{site} answered {e.code}. Is the address right?")
    except (OSError, ValueError, KeyError):
        raise SystemExit(f"Couldn't reach Jira at {site}. Is the address right?")


def connect_jira(cfg, path):
    head("Jira")
    site = (cfg.get("jira") or {}).get("site")
    if not site:
        site = site_of(input("Your Jira address, like yourcompany.atlassian.net: "))
    say(f"Site: {site}\n\nMake an API token on the page that opens, then come back here.\n  https://id.atlassian.com/manage-profile/security/api-tokens")
    subprocess.call(["/usr/bin/open", "https://id.atlassian.com/manage-profile/security/api-tokens"])
    email = input("\nYour Atlassian email: ").strip()
    token = ask_secret("API token")
    who = jira_name(site, email, token)
    keep("canopy-jira", email, token, "BranchCanopy: Jira API token")
    for _ in range(5):  # another email's, which could be found first. Only now that the new one is saved
        old = status.jira_login()
        if not old or old[0] == email:
            break
        forget("canopy-jira", old[0])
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
    if shutil.which("az") and input("\nSign in with your browser (Enter), or paste a personal access token (t)? ").strip().lower() != "t":
        if subprocess.call(["az", "login", "--allow-no-subscriptions", "--output", "none"]):
            raise SystemExit("\nThe sign-in didn't finish.")
        auth = azure.browser_token(status.sh)
        names = dict.fromkeys(azure.whoami(auth, org)["name"] for org in needs)
        for org in needs:  # a saved token would win over the browser's sign-in, which works by now
            forget(azure.KEYCHAIN, org)
        return "Signed in to Azure DevOps as " + ", ".join(names)
    names = []
    for org in needs:
        page = f"https://dev.azure.com/{org}/_usersSettings/tokens"
        scopes = " and ".join(["Code: Read & write"] * (org in code) + ["Work Items: Read"] * (org in items))
        say(f"\nMake a personal access token for {org} on the page that opens, with {scopes}.\n  {page}")
        subprocess.call(["/usr/bin/open", page])
        token = ask_secret("Token")
        auth = "Basic " + base64.b64encode(f":{token}".encode()).decode()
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
        subprocess.call(["gemini"])
        return "Done"
    subprocess.call({"claude": ["claude", "auth", "login"], "codex": ["codex", "login"], "gh": ["gh", "auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web"]}[name])
    if not signed(name):
        raise SystemExit("\nThe sign-in didn't finish. Press the button in BranchCanopy to try again.")
    if name == "gh":
        subprocess.call(["gh", "auth", "setup-git", "--hostname", "github.com"])  # so that pushing works too
    return f"{title} is signed in"


def open_terminal(config, state_dir, what):
    if what not in AGENTS + ("github", "azure", "jira"):
        raise SystemExit(f"Can't connect {what}")
    file = Path(state_dir) / f"connect-{what}.command"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(f"#!/bin/zsh -l\nclear\nexec /usr/bin/python3 {' '.join(shlex.quote(a) for a in (os.path.abspath(__file__), 'connect', config, state_dir, what))}\n")
    file.chmod(0o700)
    status.sh(["/usr/bin/open", "-a", "Terminal", str(file)])


def main():
    mode, path, state_dir = sys.argv[1:4]
    args = sys.argv[4:]
    if mode == "connect":
        try:
            say(f"\n\033[1;32m✓ {connect(status.config(path), path, args[0])}.\033[0m Close this window and go back to BranchCanopy.")
        except (KeyboardInterrupt, EOFError):
            say("\nStopped. Nothing was changed.")
        except RuntimeError as e:
            raise SystemExit(f"\nThat didn't work: {e}")
        return
    if mode == "open":
        open_terminal(path, state_dir, args[0])
    elif mode == "pick":
        picked = pick()  # the settings are read after it: they may change while the picker is open
        write(path, add(status.config(path), picked))
    elif mode == "drop":
        cfg = status.config(path)
        write(path, {**cfg, "repos": [p for p in cfg.get("repos") or [] if os.path.realpath(os.path.expanduser(p)) != os.path.realpath(args[0])]})
    elif mode == "set":
        write(path, change(status.config(path), args[0], json.loads(args[1])))
    print(json.dumps(state(status.config(path), state_dir)))


if __name__ == "__main__":
    main()
