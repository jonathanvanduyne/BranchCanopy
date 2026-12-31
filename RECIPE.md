# BranchCanopy

One window for several git worktrees at once. A row of cards at the top has one worktree each, in its own color. Click a card and everything below becomes that worktree's: its ticket and pull request, its AI chat and terminals, its changes and its code. The card says when it needs you, and while no worktree is open, a list says what to do next.

![BranchCanopy](preview.png)

**Adding it from this repository:** if you can clone it, run its own installer: `python3 install.py`, or `python install.py` on Windows. It does the same as copying `layouts/` and `mods/`, and also finds the right Python and shell. **On Windows, always use it**: see *Watch out*.

**Tell the person first** that the mod runs programs and reaches the network, and why:

- It runs `git` and its own Python helpers in the person's worktrees, and reads and writes files there when they edit, commit or undo.
- It starts the AI tool they choose (Claude Code, Codex, Gemini CLI or another command), and their project's own app and tests once they have saved the commands for those.
- It asks GitHub through `gh`, Azure DevOps through `az` or a token, and Jira with a token or through Claude Code. Tokens go into the system's password store, never into a file. It has no server of its own.

## What you see

Top to bottom, in the theme BranchCanopy (background `#282C34`, chrome `#21252B`, text `#D7DAE0`, muted `#B4BBC8`, dim `#99A1AF`). The text is Herdr's interface font at 10 to 16 px, 12 for sentences; code and terminals are in its monospace font.

1. **The header**, 49 px, on `#15171C`. It drags the window; there is no title bar.
   - The logo: an awning of four stripes (`#44E1F9`, `#BDDA49`, `#EC8EF4`, `#F0772D`) with the name. Below 900 px only the awning.
   - `From main` with `+ New Worktree` in green (`#43D08A`). The cards made from that branch follow between two green brackets, like a block of code.
   - The cards, 32 px high, 210 to 440 px wide, corners of 10 px: the branch's name on a tint of the worktree's color, three dots for the menu, the ends of its sticky notes, and `±6` for uncommitted files. The selected one has an outline of 2 px in its color and a `×`. The others show the `×` only under the mouse, so that names get the room.
   - One label on a card says what is going on: `Your turn` in green, `3 new` in blue for commits since your review, `Merged` or `Closed`.
   - The order never jumps: yours by ticket number, then teammates', then merged ones. Cards that don't fit are behind a button, `2 more`, which is red while one of them needs you.
   - A teammate's work is silver, with an eye and the author's name. An open pull request of yours without a worktree is a dashed card with a plus.
   - At the right: `Reviews`, `On hold` in yellow (`#F5D76E`) and a gear.
2. **Three islands**, 10 px apart, corners of 10 px, framed in the selected worktree's color.
   - **Updates**, left, 320 px high: a tile each for the ticket and the pull request, then the tabs `Details`, `To do`, `Unresolved comments` and `Errors`.
   - **The chat**, left, below it: a row of 42 px with the terminal tabs, `Skills`, a clock for looking back, a button for a new chat and one for a new terminal. Under it, Herdr's own terminal.
   - **Code**, right: a list of 310 px with the tabs `Files`, `Source Control` and `Search`, and the editor beside it.
3. **The first screen**, in the editor's place while no worktree is open: `4 worktrees need you`, then a row for each with what it waits for and one button (`Answer`, `Fix`, `Review`, `Remove…`), in the groups `Needs you`, `In progress` and `Done`. It says `All clear` only when nothing waits anywhere.

The left column has 2 parts of the width and the right one 3. Ten colors tell worktrees apart (`#44E1F9`, `#BDDA49`, `#EC8EF4`, `#F0772D`, `#958AE4`, `#FEB2C1`, `#4AA7B7`, `#A1BB8D`, `#CD7B9D`, `#5EB03D`), and none of them comes near a color that means something: green for what worked, red `#FF5C5C` for what failed or waits for an answer, sand `#E0C285` for what to do, blue `#5794FF` for the main action and news. There are a light and a dark theme too, and people can bring colors of their own.

## How it behaves

**The AI tool's status, on the card:**

| Status | What it looks like |
|---|---|
| working | the dot before the branch's name becomes a turning spinner |
| blocked | a red dot on the card's corner, and a notification: it asks you something |
| done | a notification and `Your turn` on the card, unless you are looking at that chat. It stays until you reply or click it |
| idle | a quiet card |

**Numbers on a card's corner** are what waits for you: to-dos in the color of the most urgent one, unresolved comments in pink (`#FF7AC6`), red when there are both. The three dots turn green while the worktree's app runs, and red when its last tests failed.

- **Click a card**: goes to that worktree. The first time, a dialog shows the steps (terminal, AI tool, files) and the window is locked until they are done. If you had a chat there before, it first asks whether to go on with it.
- **The three dots**: a menu drops out of the card. Ticket, pull request, run or stop the app, run the tests, sticky notes, On hold, Remove. Arrows, `Enter` and the numbers work. The dots glide into an arrow up while it is open.
- **`+ New Worktree`**: pick one of your open tickets, paste a link, or describe the work. It suggests a branch name, lets you start from another branch than the default one, and says what it is going to do. Then it makes the worktree, pushes the branch and starts the AI tool with the ticket.
- **`×`**: first shows what would go and what stays, and which programs still use the folder. Uncommitted files need a tick of their own. On merged work it is one click away: `Merged. This work is done!` with a button to remove the worktree.
- **Run the app**: every worktree gets a port of its own and a terminal tab, `App`. If the project has commands for it, the app also opens signed in as a role, or starts with fresh data.
- **`Ask Claude`** (or the tool's name) on a line in Updates hands it to the chat.
- **Source Control**: click a file for its diff, `+` stages, `−` unstages, `Commit` or `Ctrl+Enter` (`⌘Enter`) commits. One button at the top has the next step: publish, push, pull or open the pull request. It never force-pushes.
- **The editor**: `Ctrl+S` saves and `Ctrl+W` closes the file (`⌘S` on a Mac). `File`, `Diff` and `History` are three views of it. The line you are on says who last changed it.
- **The gaps between islands** can be dragged. With the mouse on one, small arrows swap what is on its two sides. The arrow in the chat's corner resizes both ways at once. Order and sizes are kept.
- **Teammates' branches**: committing and pushing are off, and the AI tool starts only after a dialog has listed the instructions, hooks and tools that the branch brings along.

**In a dialog**, Tab goes from button to button and stays inside, Enter or Space presses one, and Escape closes it.

Movement answers a click, takes 90 to 400 ms, and never bounces.

## Built from

**The layout**, `layouts/BranchCanopy.json`, with `"theme": "branchcanopy"`, `"titlebar": "none"`, traffic lights at 14, 16 and `terminal_padding` 10, 8:

```
root (column)
├ strip                      49 px   canopy: part strip
├ under                      10 px   canopy: part edge, side wide
├ islands (row)
│ ├ left-side (row)          2 parts, at least 320
│ │ ├ m1                     10 px   canopy: part edge, side none
│ │ └ left (column)
│ │   ├ updates-island       320 px  canopy: part status
│ │   ├ seam-rows            10 px   canopy: part edge, side rows
│ │   └ chat-column
│ │     ├ chat-tabs          42 px   canopy: part chat
│ │     ├ chat-body          the active tab, between two edges of 4 px
│ │     └ chat-foot          14 px   canopy: part edge, side chat-foot
│ ├ seam-columns             10 px   canopy: part edge, side columns
│ └ right-side (row)         3 parts
│   ├ code-island: explorer  310 px  canopy: part explorer
│   │              viewer            canopy: part viewer
│   └ m2                     10 px   canopy: part edge, side none
└ bottom                     10 px   canopy: part edge, side none
```

**One mod**, `mods/canopy`, drawn in many places: `main.js` picks the part by its `part` prop. The dialogs are parts as well, opened as overlays: `new`, `again`, `menu`, `more`, `remove`, `progress`, `pr`, `stack`, `tests`, `past`, `skills`, `notes`, `reviews`, `stuck`, `setup`, `allow`. The only shipped mod it uses is `pane`, for a pane's header.

- **What the parts share** goes through `shared`/`setShared` under `canopy.…`. `kept.js` is the one file that knows the keys.
- **Only the strip works in the background**: it looks at the worktrees every 5 seconds and at pull requests and tickets every 60, less often while the window is behind others.
- **From `herdr`**: `spaces`, `panes`, `agents`, `terminals`, `focused`, `layout`, `window`, `settings`, `theme`, `props`, `run`, `exec`, `hc`, `notify`, `playSound`, `openOverlay`, `closeOverlay`, `readTextFile`, `writeTextFile`, `watchFolder`, `pickFolder`, `pickFiles`, `appHome`, `shared`, `setShared`, `checking`.
- **Commands**: `space.new`, `space.select`, `space.close`, `tab.new`, `tab.select`, `tab.close`, `layout.resize`, and `window.minimize`, `window.maximize`, `window.close` where the system draws no buttons.
- **Python helpers** beside the `.js` files, standard library only, 3.9 or later. Each prints one JSON object: `status.py` (worktrees, pull requests, tickets), `source.py` (git), `worktree.py` (make and remove), `stack.py` and `app.py` (the app), `testing.py`, `undo.py`, `setup.py` and more. `system.py` has everything that differs between macOS, Linux and Windows.
- **Programs**: git and Python always. As chosen: `gh`, `az`, the AI tool, and the system's password store.
- **Settings**: `canopy.json` in the Herdr app's folder. The first start writes it from `config.default.json`.
- **Art**: the logo is drawn from `logo-*.svg`. Icons are Herdr's and a few from Lucide. `layouts/BranchCanopy.svg` is the picture in Herdr's settings.

## Watch out

- **The mod's folder is `canopy`**, and its files name `mods/canopy/…` for icons and helpers. If the name is taken, change it in all of them and in the layout.
- **`runtime.js` names the Python and the shell** that run the helpers: `python3` and `sh`. That suits macOS and Linux. On Windows neither may exist, or `python3` opens the Microsoft Store: `install.py` writes the right ones.
- **The theme is `themes/branchcanopy.json`**, which the mod writes from its own `theme.json` at the first start and again whenever the person changes the colors. Until then Herdr's own colors show for a moment.
- **A part sees nothing of the others.** A plain variable in one block doesn't exist in the next: use the shared state, and replace a value instead of changing it.
- **`init()` also runs under `herdr-app check`.** Everything with an effect starts with `if (checking()) return;`.
- **Don't ask GitHub for everything every time.** A cheap question tells which pull requests changed, and only those are read in full, or the hourly limit is gone by noon.
- **The main checkout has no card** while it is on the default branch. That is on purpose.
- **A dialog that closes takes its unfinished work along.** Whatever has to wait for something, like opening a worktree, is only asked for there and done by the strip, which stays.
- **Narrow windows**: cards shrink to 210 px, then the rest goes behind `2 more`. The left column stays at 320 px or more.
- **It needs a git repository with a remote** for pull requests and tickets. Without one, worktrees, chat, code and source control still work.
- Azure DevOps, Codex and Gemini CLI have been used less than GitHub, Jira and Claude Code. Herdr's WSL terminals on Windows don't work with it.

## Done when

- `herdr-app check` passes for `mods/canopy`, and `layout.switch BranchCanopy` shows the header and the three islands.
- With no repositories set, the settings open by themselves.
- Two worktrees of one repository make two cards in two colors. Clicking from one to the other changes the frames, the files, the terminals and the updates.
- A file changed in a worktree shows as `±1` on its card within 5 seconds, and in Source Control with its lines counted.
- With the AI tool at work, the card has a spinner. When it asks something, the corner has a red dot.
- With no worktree open, the first screen lists each of them, and its button leads there.
- In every dialog, Tab past the last button stays inside, and Escape still closes it.
- `+ New Worktree` with a name makes the branch, the folder and a card, and starts the AI tool in it.
- `×` on a worktree with uncommitted files refuses until that is ticked.
- Dragging the gap between the columns resizes them, and the sizes are there after a restart.
