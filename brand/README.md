# The brand

What BranchCanopy is, what it is called, how it looks and how it speaks. For anyone who adds to it, so that the new part feels like the rest. Sizes, colors and components are in the [design system](../design/README.md).

## What it is

**Many branches under one roof.** One person keeps several tickets moving at once, each in a worktree of its own, and hears about it the moment one of them needs them.

**For** developers who work on more than one branch at a time, with an AI tool beside them, on GitHub or Azure DevOps.

**It won't become**
- an autopilot. The AI tool works on what you hand it, and you decide what leaves your computer
- a second GitHub or Jira. It shows what keeps a ticket from moving on, and links to the rest
- a service. There is no server, no account and no tracking
- a general editor. It is there to read, to fix and to commit; `Open in …` goes to yours

## The name

| Write | Where |
|---|---|
| **BranchCanopy** | everywhere people read it. One word, capital B, capital C, also at the start of a sentence |
| `canopy` | only in names that programs use: the mod's folder, `canopy.json`, `CANOPY_PORT`, shared state like `canopy.config` |

Not "Branch Canopy", "Branchcanopy" or "BC". It is a layout *for* Herdr, not part of it: say "a layout for the Herdr desktop app".

## The logo

<picture><source media="(prefers-color-scheme: dark)" srcset="logo/BranchCanopy-on-dark.svg"><img src="logo/BranchCanopy.svg" height="72" alt="BranchCanopy"></picture>

An awning over a terminal's prompt. Every stripe is a worktree, and all of them hang from one roof. The letters are shapes, so no font is needed.

| File in [`logo/`](logo) | For |
|---|---|
| `BranchCanopy.svg`, `BranchCanopy-on-dark.svg` | the full logo, on a light and on a dark background. **Take this one first** |
| `mark.svg`, `mark-on-dark.svg` | the awning alone, where the name is close by |
| `icon.svg`, `icon.png` | the awning on its own dark tile: avatars, app lists, previews |
| `…-black.svg`, `…-white.svg` | one color only: print, engraving, a colored background |

- **Room:** keep a stripe's width free on every side.
- **Size:** the full logo at least 20 px high, the mark 20 px, the icon 16 px. Smaller than that, the prompt can't be read.
- **Colors:** the stripes are `#44E1F9` `#BDDA49` `#EC8EF4` `#F0772D` on dark, and `#22B8D1` `#8DB520` `#C95BD3` `#F0772D` on light. The rest is `#F4F6FA` on dark and `#15171C` on light.
- **Leave it as it is:** no other colors or order of stripes, no shadow, no turning or stretching, no outline, and not on a busy picture.

In the window the full logo stands in the top left corner, drawn by `mod/logo.js`, and only the awning when the window is narrower than 900 px. It keeps these colors in every theme and palette, and can be turned off in the settings, under Look. The timeline in the settings borrows its four colors: an awning along the top, and one color for every stop. The picture in Herdr's list of layouts is [`layout.svg`](../layout.svg).

## The voice

A calm colleague who knows the code. Plain words, short sentences, and always what happens next.

1. **Say what it does, not what it is called.** Someone who never read the README has to understand the button.
2. **Say what happens next**, and what stays. Especially before something goes away.
3. **Blame nobody.** Say what didn't work, then what to try.
4. **Promise nothing you can't see.** "Couldn't ask GitHub whether it has all the commits", not "Everything is safe".
5. **Capitals** only at the start and in names: "Remove worktree". No exclamation marks, no emoji, no "please", no "successfully".

| | Yes | No |
|---|---|---|
| Button | `Create and push branch` | `Submit` |
| Button that takes something away | `Remove worktree`, next to `Keep it` | `OK`, next to `Cancel` |
| Way back | `Return to header` | `Restore` |
| Tooltip | `Opens once the app is up` | `Disabled` |
| Error | `Its terminals didn't close, so nothing was removed` | `Error: operation failed` |
| Empty list | `Nothing is on hold. The dots on a card put it here.` | `No data` |
| Waiting | `Reading the ticket…` | `Loading, please wait` |
| Done | `Removed AB-12-menu`, `The local branch is still there.` | `Success!` |

The words for things: *worktree* (not workspace or checkout), *ticket* (whatever tracks it), *AI tool* (or its own name, never "the AI"), *on hold*, *card*, *header*.

## What colors mean

| | Means | For example |
|---|---|---|
| Green, *positive* | it worked, it stays, start something new | checks pass, `+ New Worktree` |
| Red, *negative* | it failed, it goes away, somebody waits for you | checks fail, `Remove worktree` |
| Amber, *warning* | yours to do, or wait a moment | conflicts, the window is locked |
| Blue, *info* | where you are, and the main button | the field you type in |
| Grey, *neutral* | nothing to say | not run yet |
| Yellow, *on hold* | set aside by you, and only that | the On hold button and its list |
| Silver | a teammate's work | Reviews |
| **All others** | which worktree it is, and nothing else | a card, a frame, a dialog's outline |

So no worktree gets a color that could be taken for one that means something, and no button gets a worktree's color for its meaning. Color never says it alone: a word or an icon says it too.

## What every feature keeps to

- **Suggest, don't decide.** What was found is filled in, and nothing runs, is posted or is pushed before you say so.
- **Nothing is lost without a second yes.** What exists nowhere else needs a tick of its own. Whatever can come back says how.
- **Never force-push**, and never delete a branch whose commits are nowhere else.
- **It works by keyboard too.** `Escape` closes, `Enter` does the main thing, arrows go through lists.
- **Nothing hides.** What went wrong is in the Errors tab until you clear it, also when its message is gone.
- **It keeps out of the way.** Something that takes a while says how far it is. What moves, moves because you did something.
- **No secrets in files.** Tokens go into the system's password store or are not saved.
- **The same on macOS, Linux and Windows.**

## Where new code goes

| You add | It goes in |
|---|---|
| A dialog | a file of its own with a class that has `init`, `close` and `render`; its name in `PARTS` in `main.js`; a function that opens it in `data.js`. Draw it with `backdrop` and `sheet` from `dialog.js` |
| A setting | what it is until someone sets it in `defaults.js`; a row in `preferences.js`; which values are allowed in `setup.py`; a line in the README |
| A component | a file of its own if nothing in the [design system](../design/README.md) does it, a place in `design/components.mjs`, and a line in the design system |
| A color, a size | `colors.js` or the theme files, `sizes.js` |
| A code host or a tracker | a Python file with the same functions as `github.py` or `jira.py`, and a line in `CODE` or `TICKETS` of `status.py` |
| Something that runs a program | a Python file, started with `tool` in `data.js`. Programs are started through `system.py` |
| What differs between systems | `system.py`, and nowhere else |
| Rules without a window | a `.js` file without Herdr's modules, like `stuck.js` or `timeline.js`, so that Node can test it |

What the parts of the window share is in `kept.js`, each thing with what it holds and which file may change it. What has to go on after a dialog closes runs in `background.js`, and what BranchCanopy tells you by itself is in `bell.js`.
