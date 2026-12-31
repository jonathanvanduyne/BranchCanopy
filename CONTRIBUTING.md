# Contributing

Bugs and ideas: open an issue. For a bug, add your system, the AI tool and the code host, and leave out tokens and anything private. A security problem goes through [SECURITY.md](SECURITY.md) instead.

## Before you start

- The [brand guide](brand/README.md): what BranchCanopy is and isn't, how it speaks, what colors mean, and where new code goes.
- The [design system](design/README.md): the components to build with, and when to use which.

## A change

1. Branch from `main`, or from your fork. `main` only changes through a pull request.
2. Install your version to try it: `./install.sh`, on Windows `python install.py`.
3. Run the tests: `python3 tests/run.py` and, with Node 22 or later, `node --test tests/*.mjs`. Some are skipped without Herdr: the README says how to get it for them.
4. Format the JavaScript: `npx prettier@3.10.3 --write "mods/canopy/*.js" "tests/*.mjs" "design/*.mjs"`. Lines have at most 160 characters; `.prettierrc.json` has the rest. Look for mistakes with `npx eslint@10.17.0 .`. To have `git blame` skip the commit that formatted everything: `git config blame.ignoreRevsFile .git-blame-ignore-revs`.
5. Changed something you can see or click? On Linux, `python3 tests/ui.py pictures` opens the real Herdr with it and tries the main paths. Its first lines say what it needs. GitHub runs it too, and keeps the pictures with the run.
6. Open a pull request that says what changes for the person using it. GitHub runs the tests on macOS, Linux and Windows.

For something large, open an issue first.

## What the tests insist on

- Every color has a name, in `mods/canopy/theme.json` or `mods/canopy/colors.js`, and so has every text size and corner, in `mods/canopy/sizes.js`.
- Text fields and dialogs come from the shared components, and `design/components.html` is up to date: `node design/components.mjs`.
- What differs between macOS, Linux and Windows is in `mods/canopy/system.py`.
- Python programs are started through `mods/canopy/system.py`, and text files are read and written as UTF-8.

## Herdr's community page

[herdr.dev/layouts](https://herdr.dev/layouts) reads this repository. There, only `layouts/` and `mods/` are copied, so everything the window needs has to be in them. When something changes that people see, bring [`RECIPE.md`](RECIPE.md) up to date, and `preview.png` too if it shows. Use a made-up project for that picture.
