# What is new

For whoever uses BranchCanopy: what you can do now, in a sentence or two. The newest is at the top. BranchCanopy shows this file in the settings under `Releases`. How to add to it is in [CONTRIBUTING.md](CONTRIBUTING.md).

## 2 January 2027

### New

- **Read a branch file by file.** Under what a branch changed in a file, `Read, next file` ticks it off and opens the next one. Source Control says how many you have read, and a tick goes away when the file changes again.
- **What did the last request do?** One line in Source Control says how many files Claude changed, also while it works. Click it to see only those, with exactly what that request changed.
- **Markdown as a page.** A `.md` file opens formatted, with its tables and lists, so that you can read a spec beside the chat. `File` is one click away to edit it.
- **Conflicts before they happen.** The Summary says when another worktree changes the same lines as this one. A click goes there.

## 1 January 2027

### New

- **A timeline of everything new.** `Releases`, in the settings, shows where your window is, what came after it, and what isn't merged yet. Try one before it is in, or go back to an earlier one. It asks before it changes your window.
- **Put the islands where you want them.** Drag one by the handle at its top: it hangs on your mouse, a dotted place shows where it will land, and the others flow around that. Drag the gap between two to resize them: the line stays where both are the same size. Put some away, let two share a place with `Shift`, and keep your layouts under a name. Every step can be undone. Click a handle twice to arrange all of them.
- **Checks: does it work?** The flask above the chat opens one list of all that is broken: types, lint, tests, and GitHub's checks. Click one to go to its line, or hand them to Claude and see what got fixed. Your app is there too.

### Better

- The plan board is an island like the others: move it, resize it, or give it a place next to the chat.

## 31 December 2026

### New

- **Update from the settings.** The page `Releases` says which version you have and what is new, updates with one click, and goes back if you don't like it.
- **Try out a branch.** Look at a pull request in your own window before you merge it, and go back with one click.
- **Focus.** The arrows at the end of the chat's tabs give the chat the whole window. The rest waits in a thin bar at the edge.
- **See how a branch fits together.** Source Control shows the changed files as a tree of what uses what, or in the best order to read them. It says which changes reach beyond the branch, and the plan board has the same tree.
- **A plan board.** Claude shows its plan beside the chat: the steps, which files are added, changed or removed, and the tables. You see what became of each.
- **Whole looks to start from.** You can also choose the fonts, how close the rows are, what the cards show, the sounds and what moves. A field at the top finds a setting.
- **Three headers for several repositories.** One with a tab for each, one that puts them side by side, and one with a row of its own for the worktrees.
- **Cancel a new worktree at any step.** What was made so far is taken away again.
- **Take several repositories off at once.**

### Better

- The names of repositories show wherever two could be mixed up, and each has a color of its own.
- After you pick a ticket, Tab goes on to the branch's name.
- Cards that need you stay in sight, in an order that doesn't jump.
- An error says what helps against it.
- Reviews show what changed since you looked last.

### Fixed

- What you wrote is still there after you close a dialog or restart.
- A slow start of the AI tool no longer opens two chats.
- The chat's tab stays in sight when there are many.

## 30 December 2026

### New

- **An app for each worktree.** It has its own address, data and sign-in. The AI tool can start and stop it, and read what it prints.
- **Stop a running app** from the menu on its card.
- **Refresh in Skills.** It finds skills that were just added.
- New branches stay on your computer until you publish them, if you like that better.

### Better

- The main checkout has no card anymore. The header starts with the branch that worktrees are made from.
- Every dialog works with the keyboard alone.
- Signing in to Jira recommends a token, and says what reading through Claude costs.

### Fixed

- An update deletes the files that it no longer needs.

## 29 December 2026

### New

- **BranchCanopy runs on Windows and Linux too.**
- **Source control beside the chat.** Stage, commit and push, with stashes and earlier versions of a file.
- **Tests of what you changed.** Those that fail are a list to click.
- **Worktrees on hold.** Those that are stuck or can wait leave the header, and come back when something happens.
- Sticky notes on a card, the skills of your AI tool, and a way back to before a request.
- Add every repository of a workspace at once.
