# Contributing

Bugs and ideas: open an issue. For a bug, add your system, the AI tool and the code host, and leave out tokens and anything private. A security problem goes through [SECURITY.md](SECURITY.md) instead.

## Before you start

- The [brand guide](brand/README.md): what BranchCanopy is and isn't, how it speaks, what colors mean, and where new code goes.
- The [design system](design/README.md): the components to build with, and when to use which.

## A change

1. Branch from `main`, or from your fork. `main` only changes through a pull request.
2. Install your version to try it: `./install.sh`, on Windows `python install.py`.
3. Run the tests: `python3 tests/run.py` and, with Node 22 or later, `node --test tests/*.mjs`. Some are skipped without Herdr: the README says how to get it for them.
4. Format the JavaScript: `npx prettier@3.10.3 --write "mod/*.js" "tests/*.mjs" "design/*.mjs"`. Lines have at most 160 characters; `.prettierrc.json` has the rest. Look for mistakes with `npx eslint@10.17.0 .`. To have `git blame` skip the commit that formatted everything: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
5. Changed something you can see or click? On Linux, `python3 tests/ui.py pictures` opens the real Herdr with it and tries the main paths. Its first lines say what it needs. GitHub runs it too, and keeps the pictures with the run.
6. Can somebody who uses BranchCanopy see the change? Add a line to [CHANGELOG.md](CHANGELOG.md): see below.
7. Open a pull request that says what changes for the person using it. The template asks for it: what, why, pictures from before and after, and how to test. GitHub runs the tests on macOS, Linux and Windows.

For something large, open an issue first.

Do you use Claude Code? In this repository it opens a pull request only after the newest commit was reviewed: `.claude/hooks/pr-ready.sh` reminds it, and says what to do.

## The release notes

`CHANGELOG.md` is what people read before they press `Update`. So a line says what they can do now, not which file changed: *Tab goes on to the branch's name*, not *Fix `tabbed()` in new.js*.

- Under today's date, at the top. Add the date if it isn't there
- In one of three groups: `New`, `Better`, `Fixed`
- Something large has a short name in bold, and then a sentence or two. It gets a stop of its own on the timeline in the settings, with the first sentence below its name, so say the most important thing there: `- **Focus.** The arrows give the chat the whole window.` Anything else is one sentence
- No line for what nobody can see, like a test or tidier code

## What the tests insist on

- Every color has a name, in `theme.json` or `mod/colors.js`, and so has every text size and corner, in `mod/sizes.js`.
- Text fields and dialogs come from the shared components, and `design/components.html` is up to date: `node design/components.mjs`.
- What differs between macOS, Linux and Windows is in `mod/system.py`.
- Python programs are started through `mod/system.py`, and text files are read and written as UTF-8.
