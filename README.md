# BranchCanopy

**Many branches under one roof.** A [Herdr](https://herdr.dev) layout for working on several git worktrees at once: tickets, pull requests and an AI chat for each.

Every worktree gets its own color, and all of them are in one window of the Herdr desktop app.

| | Works with |
|---|---|
| Code host | GitHub, Azure DevOps |
| Tickets | Jira, GitHub Issues, Azure DevOps, or none |
| AI tool | Claude Code, Codex, Gemini CLI, or any other command |

## Install

You need a Mac, the Herdr app (start it once), and Apple's command line tools (`xcode-select --install`).

    git clone https://github.com/jonathanvanduyne/BranchCanopy
    cd BranchCanopy
    ./install.sh

BranchCanopy opens and asks for what it needs, in four steps:

1. **Repositories**: choose the folders you cloned them into.
2. **AI tool**: pick one. If it isn't installed or signed in, a button does that.
3. **Code host**: found from your repositories. `Sign in` opens your browser.
4. **Tickets**: pick Jira, GitHub Issues or Azure DevOps. GitHub Issues uses the sign-in from step 3. Azure DevOps reads the work items of the repository's own project. If yours are in another one, or your code is on GitHub, paste that project's address.

Sign-ins run in a Terminal window, through each tool's own sign-in. The dialog notices by itself when you are done. The gear at the top right opens it again.

To update: `git pull`, then `./install.sh`. Your settings are kept.

Inside Herdr it goes by the short name `canopy`: in the list of layouts, for its folder and for its settings (`canopy.json`).

### What each sign-in uses

| | Sign-in | Kept in |
|---|---|---|
| GitHub | GitHub CLI (`gh auth login`) | by `gh` |
| Azure DevOps | Azure CLI (`az login`), or a personal access token with *Code: Read & write* for pull requests and *Work Items: Read* for tickets | by `az`, or your macOS keychain |
| Jira | An API token from your Atlassian account | your macOS keychain |
| Claude Code, Codex, Gemini CLI | Their own | by the tool |

With Claude Code, Jira also works without a token if you have added Claude's Atlassian connector: a short `claude -p` run reads your tickets every 15 minutes. It may only read, and it counts towards your Claude usage. A token is faster and costs nothing.

BranchCanopy has no server and sends nothing anywhere else.

## What is where

- **Worktrees**, along the top. One color each, with the branch name, small buttons for its ticket, pull request and dev stack, and a numbered badge when something is open on it: in the color and with the number of `To do` or `Unresolved comments` under Updates, or in red with the two added up when there is something to do besides answering comments. A comment that waits for your reply is in both lists and counts once. A red dot without a number means the AI tool asks you something. Click a card to open it. Dashed cards are your open pull requests without a worktree; a click checks one out.
- **Reviews**, beside `+ Ticket`: teammates' pull requests that wait for your review, those that ask you by name first. A click checks one out. Work that isn't yours is silver with an eye and its author's name, and committing and pushing are off there.
- **Updates**, top left: where the ticket and the pull request stand. `Details` has the facts, `To do` only what is yours to act on, `Unresolved comments` what still needs an answer. A button on a line hands it to the AI chat, which drafts and posts nothing by itself.
- **AI chat and terminals**, below it, in the selected worktree.
- **Code**, on the right: files, source control and search beside an editor. Click and type, save with `⌘S`. If the AI changed the same file meanwhile, you choose which version to keep.

Drag the gap between two islands to resize them.

### A worktree from a ticket

`+ Ticket` takes a link, a key or number, or the ticket's text. It suggests a branch name (`ABC-123-three-telling-words`, or `123-three-telling-words` for an issue), branches from the latest default branch, **pushes the branch**, and opens the worktree with the AI tool reading the ticket and proposing a plan before it changes anything.

A ticket belongs to a worktree by its branch name: the key for Jira, the number at the start for GitHub Issues and Azure DevOps, like `123-fix-login`.

### Removing a worktree

The `×` on a card first shows what would go. Uncommitted files need a tick of their own, a branch with commits the remote doesn't have is kept, and nothing on the remote changes. On a repository's main checkout, it switches back to the default branch and stashes uncommitted files as `canopy: <branch>`.

### Dev stacks

BranchCanopy can start each worktree's app on a port of its own. Click the server icon on a card: it suggests commands from the project's own files (package.json, Taskfile, Makefile, justfile, `bin/dev`, manage.py, Docker Compose, Cargo, Go). Check them, change what isn't right, and start. They are saved for every worktree of that repository, and can also be written in the settings file:

```json
"stacks": {
  "/path/to/webapp": {
    "setup": "npm install",
    "start": "npm run dev -- --port $CANOPY_PORT",
    "stop": "docker compose -p $CANOPY_NAME down",
    "url": "http://localhost:$CANOPY_PORT"
  }
}
```

Only `start` is needed. `setup` runs once per worktree. The commands run in the worktree with `CANOPY_PORT` (from 4100, ten apart, always the same for a worktree), `CANOPY_NAME` (a name for containers) and `CANOPY_MAIN` (the main checkout, to copy an `.env` from). The server icon is green while the app answers.

It runs in a tab named “Dev stack”. Ctrl+C there, or closing the tab, ends it and then runs `stop`. The `×` on any tab of the chat island ends what runs in it before the tab closes. Closing the dialog leaves it running.

If an app can only use one port, give that as the `url`. Then one worktree at a time can run it, and the others show that the address is taken.

## Settings

The setup dialog covers the usual ones. All are in `~/.config/herdr-app/canopy.json`:

| Key | |
|---|---|
| `repos` | the repositories whose worktrees are shown |
| `agent` | the command the chat starts, like `["claude"]` |
| `tickets` | `"jira"`, `"github"`, `"azure"` or `"none"` |
| `azure.project` | `"organization/project"` of your work items, if it isn't the repository's own |
| `jira.site`, `ticket` | your Jira address, and the pattern that finds its keys in a branch name |
| `jira.name` | your name in Jira if it differs from `git config user.name` (only without a token) |
| `stacks` | how to start each repository's app |
| `notify_bots`, `notify_claude`, `notify_checks` | alerts for comments by bots (false), for the AI tool (true), for failing checks (true) |
| `review_bots` | also list pull requests by bots under Reviews (false) |
| `poll_seconds` | how often the code host is asked (60) |
| `jira_minutes` | how often tickets are read through Claude without a token (15; at least 5) |
| `code_size`, `indent_rainbow` | text size (11) and colored indentation (true) in the editor |

## Good to know

- Comments are only watched while Herdr is open with this layout.
- Used so far with GitHub, Jira and Claude Code. Azure DevOps, Codex and Gemini CLI are written from their documentation and new: please open an issue if something is off.
- With a free Google account, Google has replaced Gemini CLI by Antigravity CLI. Choose *Other* in the setup and type its command.

Colors: the theme's are in `theme.json`, and every other one has a name in `mod/colors.js`. The tests fail on a color written anywhere else.

Tests: `python3 -m unittest discover -s tests` and, with Node 22 or later, `node --test tests/*.mjs`

## License

MIT. BranchCanopy began as a layout in [herdr-corgi](https://github.com/saefty/herdr-corgi) by saefty and still uses parts of it.
