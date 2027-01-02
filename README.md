<h1><picture><source media="(prefers-color-scheme: dark)" srcset="brand/logo/BranchCanopy-on-dark.svg"><img src="brand/logo/BranchCanopy.svg" height="72" alt="BranchCanopy"></picture></h1>

**Many branches under one roof.**

Software never stops needing things, but one person can only wait on one thing at a time. A review comes back while you are deep in something else, a check fails while you are at lunch, and a finished ticket sits for a day because nobody noticed.

BranchCanopy is for **continuous development**: keep several tickets moving at once, each in a space of its own, and hear about it the moment one of them needs you. No ticket or pull request waits because its author was busy elsewhere.

- **One worktree per ticket**, with its own color, files, app, tests, notes and AI chat. Nothing leaks from one into another.
- **One look at the top** says which of them needs you, and how much.
- **You stay in charge.** The AI works beside you, on what you hand it. What stops a ticket is on a short list, and going back is one click.

It is a layout for the [Herdr](https://herdr.dev) desktop app, and works with any git repository, in any language.

| | Works with |
|---|---|
| Code host | GitHub, Azure DevOps |
| Tickets | Jira, GitHub Issues, Azure DevOps, or none |
| AI tool | Claude Code, Codex, Gemini CLI, or any other command |

**Jump to:** [Install](#install) · [Your first ten minutes](#your-first-ten-minutes) · [A day under the canopy](#a-day-under-the-canopy) · [What is where](#what-is-where) · [Settings](#settings) · [When something is off](#when-something-is-off)

## Install

It runs on macOS, Linux and Windows. You need the Herdr app (start it once), git, and:

| | |
|---|---|
| macOS | Apple's command line tools: `xcode-select --install` |
| Linux | Python 3.9 or later. To save a Jira or Azure DevOps token: `secret-tool` (Debian and Ubuntu: `libsecret-tools`, Fedora and Arch: `libsecret`) and a keyring, which GNOME and KDE have. For notifications: `notify-send`. The folder picker needs a desktop portal (`xdg-desktop-portal`) |
| Windows | [Python](https://www.python.org/downloads/) 3.9 or later, and [Git for Windows](https://git-scm.com/download/win) with its Git Bash |

    git clone https://github.com/jonathanvanduyne/BranchCanopy
    cd BranchCanopy
    ./install.sh          # on Windows: python install.py

This also opens it, if Herdr is running. With `--no-switch` your window stays as it is, and you choose the layout `BranchCanopy` in Herdr when you want it.

**To update:** open the settings, `Releases`, and press `Update`. It takes a few seconds, and your chats and terminals go on. A dot on the gear says when there is something new. The same page has a timeline: go back to an earlier version there, or have a pull request run in your window before you merge it. See [updating](#updating).

The first time, or when you have removed or moved the Python it was installed with, update by hand: `git pull`, then install again the same way. Your settings are kept, and files that are no longer needed are deleted. If you changed one of BranchCanopy's own files, the installer keeps a copy of yours and tells you where.

### Uninstall

1. Stop apps that still run.
2. In the settings (the gear), under `Connections`, click `Sign out` next to each Jira, Confluence or Azure DevOps token you saved: that deletes it from your password store. Leave GitHub, your AI tool and the Azure CLI if you use them elsewhere: there, `Sign out` counts for the whole computer.
3. In the Herdr app, choose another layout.
4. In the Herdr app's folder, `~/.config/herdr-app` on every system (on Windows `%USERPROFILE%\.config\herdr-app`), delete:

| | |
|---|---|
| `mods/canopy/` | BranchCanopy itself |
| `layouts/BranchCanopy.json`, `layouts/BranchCanopy.svg` | its layout |
| `layouts/.state/BranchCanopy.json` | the sizes you dragged its islands to. Where they are is in `layouts/BranchCanopy.json` |
| `themes/branchcanopy.json` | its colors. Older versions called it `themes/proton.json`: leave that one if it is a theme of your own |
| `canopy.json` | **your settings**. Keep it if you may come back |
| `canopy-data/` | what it remembers: which pull requests you have seen, the apps it started, **what *Looking back* can restore** |

Also delete the skills `worktree-app` and `feature-plan`, in `~/.claude/skills` or `~/.agents/skills`: they tell your AI tool about commands that are gone by then.

Your **sticky notes** are in Herdr's own `shared.json` there, under `canopy.notes`. Copy what you still need. Other mods keep their things in that file too, so don't delete it: quit Herdr first if you want to take out the entries that begin with `canopy.`.

Your repositories, worktrees and branches stay as they are, and so does Herdr. The cloned `BranchCanopy` folder can go too.

## Your first ten minutes

BranchCanopy opens and asks for four things:

1. **Repositories.** Choose the folder you cloned one into. If it holds several, tick the ones you want. `Type a path` takes it by hand. The `×` beside one marks it to be taken off the list, so that several go at once. Each keeps its own card and its own remote. Submodules are left out.
2. **AI tool.** Pick one. If it isn't installed or signed in, a button does that.
3. **Code host.** Found from your repositories. `Sign in` opens your browser. `Not now` in the guide lets you begin without pull requests.
4. **Tickets.** Pick where yours are, or go without. GitHub Issues uses the sign-in from step 3. Azure DevOps reads the work items of the repository's own project; if yours are in another one, paste that project's address.

You work with **one code host at a time**, so you never see GitHub's settings while you are on Azure DevOps, or the other way around. If your repositories are on both, a switch appears.

Now plant your first branch:

1. Click `+ New Worktree` at the top left and pick one of the tickets assigned to you, or paste a ticket's link. (Working without tickets? Describe it in your own words.)
2. Check the branch name it suggests, and create it. **This also pushes the new branch**, unless you turn off *Push the new branch right away* in the settings, under `Look`.
3. The AI tool reads the ticket and proposes a plan. It changes nothing before you say so.

Then do it again with a second ticket. That is where it gets good.

## A day under the canopy

**09:00** Three cards along the top. One has an amber `2`: two things to do. You click it. A check failed. `Show the log` gives you the lines that matter, and `Ask` hands them to the AI tool.

**09:05** While it works, you click the next card. Other color, other files, other chat, right where you left it.

**09:40** A teammate comments on a pull request. You get a notification, and its card gets a badge. The comment is under `Unresolved comments`.

**10:30** Before you push, you open Checks with the flask above the chat. Types, lint and the tests that belong to what changed: `2 things to fix`. Click one to go to its line, or hand both to the AI tool. When it is done, they are checked again by themselves.

**11:00** The last request took a wrong turn. The clock above the chat puts the files back as they were before it.

**14:00** “Why is this line here?” Put the cursor on it. The editor says who changed it and when, and takes you to that change and its pull request.

**16:55** You stick a note on the card: *try it with 0 accounts*. Tomorrow it is still hanging there.

## What is where

```
┌──────────────────────────────────────────────────────────┐
│  From main + New Worktree ─ your worktrees Reviews  Hold │
├───────────────────────────┬──────────────────────────────┤
│  Updates                  │                              │
│  ticket, pull request,    │  Code                        │
│  what to do, errors       │  files, source control,      │
├───────────────────────────┤  search and an editor        │
│  AI chat and terminals    │                              │
└───────────────────────────┴──────────────────────────────┘
```

Every frame has the color of the worktree you are in. The green, red, amber, yellow and blue of the buttons mean something, so no worktree has those: at most a clearly different shade. How they lie is up to you: see below.

**When two worktrees change the same lines**, a line in the Summary says which file would conflict with which worktree, also when nothing is committed yet. A click goes to that place. Two that change different places in one file are fine: git puts those together by itself.

**To plan, or for a long chat**, press the arrows at the end of the chat's tabs: the chat gets the whole window. The summary and the files become a thin bar at the edge that still shows what waits for you. A click there brings one back, and the arrows bring back everything as it was. In Herdr's command palette it is `Focus on the chat`, and with `canopy.focus` you can give it a key.

### Arrange the islands

- **Move** one by the handle at its top. It hangs on your mouse, the dotted place shows where it will land, and the others flow around that while you drag. Let go, and that's how it stays. Hold `Shift` to share a place, as tabs. Escape takes it back.
- **Resize** two of them by dragging the gap between them, or all around the chat with the handle in its corner. The line stays for a moment where both are the same size, and where it is in line with the one beside it. The small button in a gap swaps the two. An island that gets too small says that it will be put away: that only happens when you let go.
- **Put one away** with the − beside the handle. The others take its room. It waits in the bar at the edge, with a number when something there needs you. A click brings it back to where it was, or drag it out to where you want it.
- **Undo** any of this with the arrow beside the handle, step by step.
- **See all of them**: click a handle twice, or choose `Arrange the islands` in the command palette or the settings. There you drag the cards and the gaps between them, add islands or put them away, and choose, save and share whole layouts. A click on a card and the arrow keys move it, `Delete` puts it away, `1` to `9` choose a layout, and `Ctrl+Z` takes the last step back.

It is the same in every worktree. The chat and the terminals go on while their island moves or is away. In a window that is too narrow for all columns, the ones furthest from the chat wait in the bar until there is room again. One that you ask for there takes the room of another. `Standard` is how it was at first.

### The cards

The header starts with the branch that every worktree is made from, usually `main`, together with `+ New Worktree`. The worktrees made from it follow in brackets, like a block of code: `main { … }`. `main` is only there to read, because nobody works in it. If something goes on in its folder anyway, like uncommitted files or a running app, three dots show up beside its name. A click on them opens a menu that says what it is: go to that folder, open the app, or stop it. The menu also leads to your other repositories where something goes on.

With **several repositories** each has its name in the header, always in the same order. Settings › Look has three ways to show them:

- **Folded**: every repository has its own brackets. The one you are in is open, the others are folded to a dot for each worktree, in its color. A dot that needs you is larger and has a number. In a narrow window a folded one is its name, and how many of its worktrees need you.
- **Two rows**: the repositories are on top with their dots, and the worktrees of one of them are below, across the whole window.
- **Next up**: only the repository you are in, and at the end of the row a button that takes you to the next worktree that needs you, wherever it is.

A click on a name shows that repository's worktrees, a click on a dot goes to that worktree.

Each worktree has a card. Click one to go there.

On a card are the ends of its sticky notes, if it has any, and three dots for everything else:

- **Open its ticket** or **its pull request** in the browser
- **Run the app** or stop it, and **check it**: types, lint and tests
- **Write a sticky note**, or see those that are there
- **Move to On hold**: clears its card away until you need it again

The arrows and `Enter` work in that menu, and so do the numbers: the same one always does the same. What is in it is your choice, in the settings under **Look**.

| On a card | It means |
|---|---|
| A number in the color of `To do` | things only you can move forward |
| A number in the color of `Unresolved comments` | comments that wait for an answer |
| A red number | both, added up. A comment that waits for your reply counts once |
| A red dot | the AI tool asks you something |
| `Your turn` | the AI tool is finished. It stays until you reply in that chat, or click the mark |
| `4 more` | four cards that don't fit. Those that need you are the last to go in there. A click lists them. It is red while one of them waits for you |
| Green dots | this worktree's app is running |
| Red dots | its last check failed |
| A dashed card | your open pull request without a worktree here. A click checks it out |

**Reviews**, at the right, lists teammates' pull requests that wait for a review, those that ask you by name first. A click checks one out, and the GitHub button beside it opens it in the browser. Work that isn't yours is silver, with an eye and its author's name, and committing and pushing are off there, also when it is checked out at a commit instead of a branch. The files that it changes are listed in Source Control at once, with the first one open. When commits come after your review, the card and the list say how many, and a click shows only those. Your AI tool doesn't start there by itself: a branch can bring settings and instructions of its own for it. The first time you start it, a dialog lists the ones the branch changes, so that you can read them before.

**On hold**, the hand beside it, is there once you put a worktree on hold. The number is how many there are, and it is red while one of them needs you. Their cards are out of the header, and nothing else about them changes. The list tells what holds each one up, if anything does: a label like `do not merge`, conflicts, a blocked ticket, or two weeks without any change. Click one to go there, or `Return to header` to have its card back.

### Updates

- **Details**: where the ticket and the pull request stand.
- **To do**: only what stops the ticket and is yours to act on. A failed check can show its log right there (GitHub Actions and Azure Pipelines).
- **Unresolved comments**: what still needs an answer.
- **Errors**: what went wrong in BranchCanopy itself, from every worktree. Copy one, hand it to the AI tool, or clear it.

A button on a line hands it to the AI chat, which drafts and posts nothing by itself.

### Source Control

Everything between a change and its pull request, in the order you need it:

- **At the top**: the branch, where it stands, and one button with the next step: publish, push, pull, or open the pull request. Click the branch's name to switch, create, rename or delete one.
- **In the middle**: your message and `Commit`. `⌘Enter` or `Ctrl+Enter` commits too. The arrow beside it commits and pushes, lets the AI tool commit, adds to the last commit or takes it back.
- **Below**: conflicts, what is staged, what isn't. Click a file for its diff, `+` to stage it, `−` to take it out again. Nothing staged? Then `Commit` takes everything.
- **Folded away**: all files that the branch changed so far, your stashes and the recent commits.
- **`…`**: everything for all files at once, and the same files as folders.

**Reading a branch**, yours or a teammate's: click one of the files that it changed. Under the changes, `Read, next file` ticks that one off and opens the next, in the order of the list that you see. Rows can be ticked too, with the box at their end. A tick goes away when a commit changes the file again, so after a second round of a review you only see what is new.

**Your last request** has a line above the list, with how many files it changed, counting along while the AI tool works. Click it to see only those, and click a file for exactly what that request did: also when you had changed the file before, and when it was committed since.

Above all of it is a switch, as soon as the branch changed more than one file:

- **Files**: what is described here.
- **Fits together**: the same files as a tree of what uses what, from the page down to the smallest piece. A file in gray didn't change. It is there because it leads from one that did to another.
- **Reading order**: the smallest pieces first, then what is built with them, each test after what it tests. Good for a branch that somebody else wrote, or an AI.

`also in 3` says that three files outside of the branch use a file too, so a change in it can show there. Click the line at the top to see only those. The card below says who uses the open file, what it uses, what tests it, and why the plan has it. It reads the `import` lines of JavaScript, TypeScript, Vue, Svelte, Astro, Python and styles, and knows the components that Nuxt finds by their name. What a program only puts together while it runs, it can't see.

Whatever you discard can come back: see *Looking back*. BranchCanopy never force-pushes. A branch whose commits are nowhere else is deleted only after you confirm it.

### Code

Click into a file and type. `⌘S` or `Ctrl+S` saves, and the `×` beside its name, or `Ctrl+W`, closes it. Edits you didn't save are still there when you open it again. If the AI changed the same file meanwhile, `Compare` shows the difference, and you choose which version to keep. Source Control tells you which files aren't saved: git doesn't see those edits.

What you write isn't lost either: the text of a pull request, a commit message and what you typed for a new worktree are there again when you come back.

`Diff` shows what you changed since the last commit, `Branch` everything that the branch changed in the file, and `History` every commit that touched the file. Put the cursor on a line to see who last changed it, and why.

A Markdown file opens as a page to read: `Preview`. Links to other files open them here. Pictures aren't loaded, only their description shows. `File` is the text itself, to edit it.

`Open in VS Code` opens the file in your own editor, at the line you are on. Cursor, Zed, Sublime Text, IntelliJ IDEA, PyCharm, WebStorm and Xcode work too, or any other editor by its command: choose yours in the settings, under **Look**. The list there has the editors found on your computer, and **Other** for a command of your own.

### Checks

Does it work? **Checks** is an island for that, and it is put away at first: the flask above the chat opens it. Its title is the answer, like `3 things to fix` or `Everything passes`. Below it is one list, whatever found it: types and lint, the tests, and the checks of GitHub and the others.

- **It starts with what this project has.** It finds the type check, the linter and the tests in the project's own files, for JavaScript and TypeScript, Python, Go, Rust, Ruby, PHP, Java, .NET, Elixir, Swift or Dart, and shows you the commands. **Nothing runs before you say so**, and it suggests none that it can't tell to be a plain check. For a teammate's branch the commands come from your own checkout, not from their files. Only what belongs to your changes is checked; the dots have the rest: check everything, the full output, other commands.
- **Each row is in the tool's own words**, with its file and line. A click opens it there. Under it can be a hint, when git explains it: `You have lights.ts here, but it isn't committed yet`.
- **`Ask Claude to fix them`** hands over all of them, or one of them. When it is done, everything is checked once more by itself, and you see what is fixed.
- **A type check looks at all files.** What was already wrong in those that you didn't change is counted apart: `What you changed passes`. What comes up there later is from your branch, like a place that calls what you changed, and it is in the list.
- **After you change a file** it says so, because the result is an old one then.
- **Your app** is at the bottom: open it, read its log, start or stop it.

While Checks is open, it has all of this to itself: Summary doesn't list the failed checks anymore, the menu on a card leads there, and no notice comes for what you see anyway. Put it away, and they do it again.

The commands are saved for every worktree of the repository. Any command counts that ends with an error when something is wrong. They can be written by hand:

```json
"tests": {
  "/path/to/webapp": [
    { "folder": "web", "command": "npx tsc --noEmit" },
    { "folder": "web", "command": "npx vitest run $FILES" },
    { "folder": "api", "command": "python3 -m pytest $FILES" }
  ]
}
```

`$FILES` becomes the test files that belong to your changes, `$MODULES` the same as Python modules, `$CHANGED` the changed files, and `$FOLDERS` their folders. A command without any of them always runs everything.

### Skills

*Skills* above the chat lists what your AI tool can run in this worktree: the repository's own skills and commands, yours, and with Claude Code also its plugins. Search by name or by what one does, open it to read it, add details if you like, and press *Run in the chat*. *Refresh* looks again, for a skill or plugin that you just added, with Claude Code also one of your claude.ai account. A chat that was already open may need `/reload-plugins` before it knows a new plugin.

| AI tool | In the repository | Yours, in your home folder |
| --- | --- | --- |
| Claude Code | `.claude/skills`, `.claude/commands` | the same |
| Codex | `.agents/skills` | the same, and `.codex/skills` and `.codex/prompts` |
| Gemini CLI | `.agents/skills`, `.gemini/skills`, `.gemini/commands` | the same |
| Any other | `.agents/skills` | the same |

A skill that the repository has for another AI tool is listed too: yours is asked to read the file and do what it says.

Too many? The closed eye hides one, or a whole group at its heading, in every repository. `Hidden` at the end of the list brings them back, and a search finds them too.

### Looking back

The clock above the chat has two lists:

- **Undo a request**: every request to the AI tool with the files it changed. *Go back to before this* restores them, and you can undo that too. Commits stay as they are, and files that git ignores are never touched. Kept for 14 days.
- **Past chats**: earlier chats of this worktree with Claude Code, Codex or Gemini CLI. Click one to carry on.

When you open a worktree that has an earlier chat, also after a restart, you are asked whether to go on with it. `Just look` opens it with a plain terminal, and no chat starts. Tick *Don't ask again*, or choose under `Look` in the settings.

### Sticky notes

Choose `Write a sticky note` in the menu on a card, and the drawer comes down. Peel one off the pad, write, and throw it away when it's done, or hand it to the AI tool as a task. What you write hangs on the card, beside the branch's name: click it to open the drawer again. Notes stay on your computer.

### Worktrees from tickets

`+ New Worktree` takes a link, a key or number, or the ticket's text. Without a ticket, what you write shows where the ticket would be, and becomes the title of the pull request. A ticket that has a worktree already leads there. The branch starts from the latest default branch and is named like `ABC-123-three-telling-words`, or `123-three-telling-words` for an issue. Under *Starts from* you can choose another branch, for a release or for work that builds on work: its pull request goes there too, and *Update* merges that one in. Once that branch is merged and deleted, the default branch takes its place.

Does it take too long? The `×` cancels it at any step. The folder, the branch and what was pushed of it are taken back, and what you typed is still there. A branch or a worktree that was there before stays.

A ticket belongs to a worktree by its branch name: the key for Jira, the number at the start for GitHub Issues and Azure DevOps.

**Confluence**: pages linked to a Jira ticket, or in its description, are in **Details** by title. Click one to open it. Read through Claude instead of a token, only the links in the description show.

### Removing a worktree

The `×` on a card, or `Remove this worktree` in its menu, first shows what would go and what stays. Uncommitted files need a tick of their own, a branch with commits the remote doesn't have is kept, and nothing on the remote changes. When the local branch could go too, you pick that first, under *Decide*. On a repository's main checkout, it switches back to the default branch and stashes uncommitted files as `canopy: <branch>`.

### Running the app

Every worktree can run the app on a port of its own, so you can compare two branches side by side. Choose `Run the app here` in the menu on a card: it suggests commands from the project's own files (package.json, Taskfile, Makefile, justfile, `bin/dev`, manage.py, Docker Compose, Cargo, Go). Check them, change what isn't right, and start. They are saved for every worktree of that repository, and can also be written in the settings file:

```json
"stacks": {
  "/path/to/webapp": {
    "setup": "npm install",
    "start": "npm run dev -- --port $CANOPY_PORT",
    "stop": "docker compose -p $CANOPY_NAME down",
    "url": "http://localhost:$CANOPY_PORT",
    "cleanup": "docker compose -p $CANOPY_NAME down -v",
    "login": "npm run --silent dev:login",
    "roles": "admin, viewer"
  }
}
```

Only `start` is needed. `setup` runs once per worktree. The commands run in the worktree with `CANOPY_PORT` (from 4100, ten apart, always the same for a worktree), `CANOPY_NAME` (a name for containers) and `CANOPY_MAIN` (the main checkout, to copy an `.env` from). The dots on the card are green while the app answers.

**To stop it**, press `Stop` beside `Your app is running` in the menu on its card (for one in `main`, in the menu beside its name), or *Stop* under *Other options* in its dialog. That ends the app with everything it started, and then runs `stop`. Apps in other worktrees keep running. One that was started outside BranchCanopy can only be stopped here if there is a `stop` command.

**A database per worktree.** Let `setup` make one that is named after `CANOPY_NAME`, and `cleanup` delete it. `cleanup` runs once when you remove the worktree, after its app has stopped. The dialog shows the command first, and if it fails, nothing is removed. It never runs for the main checkout, nor for a worktree whose app was never started here. *Start with fresh data*, under *Other options*, runs `cleanup`, `setup` and `start` again.

| | With Docker Compose: a volume per worktree | With one database server: a database per worktree |
|---|---|---|
| `setup` | `npm install` | `createdb "$CANOPY_NAME" && DATABASE_URL="postgres://localhost/$CANOPY_NAME" npm run migrate` |
| `start` | `WEB_PORT=$CANOPY_PORT docker compose -p $CANOPY_NAME up` | `DATABASE_URL="postgres://localhost/$CANOPY_NAME" npm run dev -- --port $CANOPY_PORT` |
| `cleanup` | `docker compose -p $CANOPY_NAME down -v` | `dropdb --if-exists "$CANOPY_NAME"` |

A system that exists only once, such as an ERP, can't be copied like that. Point your worktrees at its test company, or at a stand-in, in `setup`.

**Open the app signed in.** `login` is a command of your project that prints an address which opens the app signed in, for development only. It gets the same values as the others, and `CANOPY_ROLE`: one of the `roles`, if you name some. The dialog then has *Open signed in as…*, and the AI tool can ask for such an address too. Only an address on this computer is opened. BranchCanopy keeps no password, and writes the address in no log.

**The AI tool in a worktree knows its own app.** Once a project's app is set up, Claude Code, Codex, Gemini CLI or another tool can find out the address, start the app, stop it and read its output, so it tests its own copy and never another worktree's. Just ask it to try its change in the app. What it starts is the same app as the one on the card: the dots turn green, and `Stop` in its menu stops it. In a teammate's worktree, only you can start or stop it.

For that, BranchCanopy writes one small skill, `worktree-app`, in your own folder of skills: `~/.claude/skills` for Claude Code, `~/.agents/skills` for the others. No file of a project changes. It is written again when BranchCanopy opens; to keep your own version, take out the line “Written by BranchCanopy”. If you remove BranchCanopy, delete that folder too. A tool that runs commands in a sandbox may ask you first, since the command looks at a local port and writes in BranchCanopy's data folder.

It runs in a tab named “App”. Closing that tab, or Ctrl+C in it, stops it too. The `×` on any tab of the chat island ends what runs in it before the tab closes. Closing the dialog leaves it running.

If an app can only use one port, give that as the `url`. Then one worktree at a time can run it, and the others show that the address is taken.

When you close the tab, BranchCanopy presses Ctrl+C in it and waits for `stop`. On Windows the commands run in Git Bash, so the same ones work for everybody on a project. If Herdr itself is ended by force there, `stop` doesn't run: choose *Stop* in its dialog afterwards.

### Keys

Everything the header does is in Herdr's command palette too: `Ctrl+Shift+P`, on a Mac `⌘⇧P`, then a few letters, like `new w` or `review`.

| | |
|---|---|
| `Alt+1` to `Alt+9` | the worktrees that are open, in the order of their cards (Herdr's own keys: its settings show them for your system) |
| `Ctrl+P`, `Ctrl+Shift+F`, `Ctrl+Shift+G` | with the cursor in the code: go to a file, search, Source Control (`⌘` on a Mac) |
| `Ctrl+S`, `Ctrl+W` | save and close a file |
| `Escape` | closes any dialog, menu or list |

To give one of BranchCanopy's commands a key of its own, add it to `keys.json` in the Herdr app's folder:

```json
"layout:BranchCanopy": {
  "ctrl-shift-n": "canopy.new",
  "ctrl-shift-j": "canopy.next"
}
```

The commands are `canopy.new`, `next` (the next worktree that needs you), `reviews`, `hold`, `files`, `search`, `changes`, `app`, `checks` (open them), `tests` (run them), `focus`, `plan`, `islands` (arrange them), `layout` (the next one of your layouts) and `settings`.

## Updating

`Releases`, in the settings, shows everything that was new, in the words of [CHANGELOG.md](CHANGELOG.md). The logo on the line is your window. A click on a stop shows all of it.

- **Update** installs what `main` has now, and your window moves up the line. If that doesn't work, your version stays
- **Try it** puts a pull request in your window before it is merged. Those are at the top, where the line is dashed: the branches that say something new in `CHANGELOG.md`. The dot on the gear is yellow until you are back on `main`. Only branches of this repository are there, never a fork's
- **Go back here** shows once you click an earlier version, and installs it, from the first one on that can update itself

The last two ask before they change anything, because the code then runs on your computer.

BranchCanopy asks GitHub once a day whether there is something new. It never installs anything by itself. With `look_for_updates` off in `canopy.json` it asks only when you open the page or press `Check for new releases`. For all this it keeps a clone of this repository and a copy of your last two versions in `canopy-data/update`, in Herdr's folder, also with changes that you made yourself. To get the one before without the timeline, run `install.py` in `before` there. A version that Herdr finds a mistake in isn't installed.

## The plan board

`Plan` beside the chat's tabs opens a board with what is going to be built: the files that are added, changed, renamed or removed, the steps, and the tables with how they belong together. Your AI tool writes it while you plan. Once it builds, the board compares the plan with git: a file that is done gets a tick, and one that changed without being planned stands apart. As soon as it is known which file uses which, from the plan or from the code, the files show as a tree. `Show folders` goes back.

When Claude Code shows a plan without writing it on the board, the files and steps are read from its text. The plans are in `canopy-data/plans.json`, never in your repository. The switch is in Settings › Look. When it is off, the skill `feature-plan` that tells your AI tool about the board is taken away.

## Settings

The gear at the top right. Changes show right away.

- **Connections**: repositories, AI tool, code host and tickets.
- **Look**: Proton, Light or Dark, or colors of your own. Give it a file that has your colors in it (CSS, design tokens, a Tailwind file, a VS Code theme, a GIMP palette), or copy some and paste them. A color that would be hard to read is adjusted, in its own hue, so every text meets the WCAG AA contrast. Also here: the logo in the corner, the icons on cards, the colored frames, the notes, the code's size and indentation, and the editor your files open in.
- **Notifications**: what you want to hear about. People's comments always reach you.

Everything is in `canopy.json` in the Herdr app's folder, `~/.config/herdr-app` on every system:

| Key | |
|---|---|
| `repos` | the repositories whose worktrees are shown |
| `agent` | the command the chat starts, like `["claude"]` |
| `host` | `"github"` or `"azure"`, only needed when your repositories are on both |
| `tickets` | `"jira"`, `"github"`, `"azure"` or `"none"` |
| `azure.project` | `"organization/project"` of your work items, if it isn't the repository's own |
| `jira.site`, `ticket` | your Jira address, and the pattern that finds its keys in a branch name |
| `jira.sites` | a Jira site for one repository, when it isn't `jira.site`: `{"/path/to/repo": "https://othercompany.atlassian.net"}` |
| `jira.name` | your name in Jira if it differs from `git config user.name` (only without a token) |
| `stacks`, `tests` | how to start and how to test each repository |
| `theme` | `"proton"`, `"light"`, `"dark"`, or `"system"`: Light while your system is light, and Proton while it is dark |
| `palette` | your own colors on top of it, as the Look tab saves them |
| `card_icons` | which of `"ticket"`, `"pull"`, `"stack"` and `"tests"` the menu on a card has |
| `logo` | the logo in the top left corner (true) |
| `colored_frames` | frames in the worktree's color (true) |
| `notes`, `note_font` | sticky notes (true), and their font: `handwritten` (default), `app`, `comic`, `arial`, `verdana`, `georgia`, `times` or `courier` |
| `plan_board` | your AI tool keeps its plan on the board (true) |
| `code_size`, `indent_rainbow` | text size (11) and colored indentation (true) in the editor |
| `editor` | where `Open in …` opens a file: `"vscode"`, `"cursor"`, `"zed"`, `"sublime"`, `"idea"`, `"pycharm"`, `"webstorm"`, `"xcode"` or `"other"` |
| `editor_command` | for `"other"`: your editor's command, like `myeditor --line $LINE $FILE`. `$FOLDER` is the worktree |
| `notify_bots`, `notify_claude`, `notify_checks` | alerts for comments by bots (false), for the AI tool (true), for failing checks (true) |
| `review_bots` | also list pull requests by bots under Reviews (false) |
| `push_new` | push a new worktree's branch right away (true). When off, no checks run on an empty branch: `Publish` in Source Control pushes it, and so does opening a pull request |
| `open_chat` | a worktree with an earlier chat: `"ask"`, `"last"` (go on with it) or `"new"` |
| `repo_header` | how the header shows several repositories: `"fold"`, `"rows"` or `"next"` |
| `card_shows` | what a card says besides its name: `"dirty"`, `"turn"`, `"notes"`, `"state"` (merged, closed or new commits), `"owner"` |
| `density` | the rows in lists: `"roomy"`, `"normal"` or `"compact"` |
| `motion` | what moves: `"system"` (as your system is set), `"all"` or `"less"` |
| `sound` | with a notification: `"done"`, `"blocked"` or `"none"` |
| `look_for_updates` | `false`: BranchCanopy doesn't ask GitHub once a day whether there is something new |
| `open_with` | the islands when BranchCanopy opens: `"last"` (as you left them), `"all"` or `"focus"` |
| `font`, `code_font`, `chat_size` | the font of the window, the one for code, the chat and the terminals, and the chat's text size. Empty and 0: as Herdr has them |
| `stuck_labels` | labels that hold a pull request up (`"do not merge"`, `"dnm"`, `"blocked"`, `"on hold"`). Capitals and dashes don't matter |
| `stale_days` | days without any change that the On hold list tells you about (14; 0 turns it off) |
| `skills_hidden`, `skill_groups_hidden` | what the Skills list leaves out: skills by what runs them, like `"/release"`, and groups (`"repo"`, `"own"`, `"other"`, `"more"`) |
| `poll_seconds` | how often the code host is asked (60) |
| `jira_minutes` | how often tickets are read through Claude without a token (15; at least 5) |

### What each sign-in uses

| | Sign-in | Kept in |
|---|---|---|
| GitHub | GitHub CLI (`gh auth login`) | by `gh` |
| Azure DevOps | Azure CLI (`az login`), or a personal access token with *Code: Read & write* for pull requests and *Work Items: Read* for tickets | by `az`, or your system's password store |
| Jira and Confluence | An API token from your Atlassian account, one per site | your system's password store |
| Claude Code, Codex, Gemini CLI | Their own | by the tool |

The password store is the login keychain on macOS, your desktop's keyring on Linux, and the Credential Manager on Windows. Without one, a token isn't saved: BranchCanopy never writes it to a file.

**An Atlassian API token is the best way to connect Jira, whichever AI tool you use.** It also covers the Confluence pages linked to your tickets. BranchCanopy then asks Jira directly: updates come sooner, and no AI usage is spent. Codex, Gemini CLI and other tools need one.

Only Claude Code can also do without, if you have added Claude's Atlassian connector: a short `claude -p` run reads your tickets every 15 minutes while Herdr is open. It may only read, and it counts towards your Claude usage, even when you don't chat. Your open tickets under `+ New Worktree` are then only looked up when you click for them.

For the Atlassian token, choose **Create API token**, not the one *with scopes*, which works at another address. It lasts a year at most; then sign in again. Only Atlassian's cloud works (`something.atlassian.net`), not a Jira on your company's own server.

**Two companies side by side?** In Settings, under Tickets, choose `Another site for one repository`. That repository then has its own site and its own sign-in, and a token is only ever sent to the site it was saved for.

BranchCanopy has no server and sends nothing anywhere else.

**To switch accounts**, click `Sign out` next to one, then sign in again. GitHub, Claude Code, Codex and the Azure CLI are signed out for the whole computer. A saved Jira or Azure DevOps token is deleted. Your browser may offer the old account again: switch there first.

## When something is off

| | Try this |
|---|---|
| Something failed and the message is gone | It is in the `Errors` tab. |
| A card shows no ticket | The branch name needs its key (`ABC-123-…`) or, for an issue, its number at the start (`123-…`). |
| Pull requests or tickets don't load | The gear, `Connections`: it says which sign-in is missing. |
| The app says its address is taken | Another worktree runs on it. Stop that one first, or use `$CANOPY_PORT` in the command. |
| The AI tool doesn't know its worktree's app | Set the app up on the card first, then start a new chat: a tool looks for skills when it starts. |
| Tests fail because a database isn't there | Start the worktree's app, then run them again. |
| No tests are run | None belong to what changed. `Check everything` runs the rest. |
| No notifications | They only come while Herdr is open with this layout. Check the `Notifications` tab too. |
| A worktree can't be removed on Windows | A program still uses it, such as an editor. Close it and try again. |

Still stuck? Open an issue, with what `Copy` gives you in the `Errors` tab. Read it first, and take out what others shouldn't see.

## Good to know

- Used so far with GitHub, Jira and Claude Code. **Azure DevOps, Codex and Gemini CLI are new**, and written from their documentation: please open an issue if something is off.
- It began on macOS. Linux and Windows are new too: the automatic tests run on all three. The window itself has been tried out on Windows, and not yet on Linux.
- On Windows, an AI tool installed through npm can't be given every text: the installer from its own page has no such limit. Notifications show inside Herdr; to get the system's own, choose that in Herdr under Settings, Alerts. Herdr can also run terminals in WSL there: BranchCanopy doesn't work with those.
- With a free Google account, Google has replaced Gemini CLI by Antigravity CLI. Choose *Other* in the setup and type its command.
- Herdr lists the layout as `BranchCanopy`. Its folder and its settings file go by the short name `canopy`.

## Working on BranchCanopy

Tests: `python3 tests/run.py` and, with Node 22 or later, `node --test tests/*.mjs`. Some need Herdr, and are skipped without it: `python3 tests/get_herdr.py <folder>` downloads it without installing it, and prints the variables to set. GitHub runs all of them on the three systems for every change, and once a week with the newest Herdr.

How it speaks, what its colors mean and where new code goes is in the [brand guide](brand/README.md). Sizes and components are in the [design system](design/README.md).

Two rules that the tests check:

- **Colors and sizes have names.** The themes' colors are in `theme.json`, `theme.light.json` and `theme.dark.json`, every other one in `mod/colors.js`, and the sizes in `mod/sizes.js`.
- **What differs between systems is in one place**, `mod/system.py`. Only a few `.js` files may ask which system it is: see `tests/test_guard.py`.

## License

MIT, see [LICENSE](LICENSE). Some icons are from Lucide: see [THIRD-PARTY.md](THIRD-PARTY.md).
