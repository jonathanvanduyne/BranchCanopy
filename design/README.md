# The design system

The names, sizes and components that BranchCanopy's window is made of, and when to use which. What the colors mean and how it speaks is in the [brand guide](../brand/README.md).

**To see them all**, in every theme: open [`components.html`](components.html) from your clone in a browser. It is drawn from the code itself. After a change to a component, a color or a size:

    node design/components.mjs

Hovering, dragging and typing are Herdr's, so try those in the app: `./install.sh`.

## Names, not numbers

| | In | For example |
|---|---|---|
| Colors by role | the theme, through `theme()` in `theme.js` | `t.positive`, `t.foreground` |
| BranchCanopy's own colors | `colors.js` | `INK.hold`, `PALETTE`, `LOGO` |
| How much of a color shows | `TINT` in `colors.js` | `t.negative + TINT.soft` |
| Sizes | `sizes.js` | `TEXT.body`, `ROUND.control` |

### Roles

| Role | In the theme files | Use it for |
|---|---|---|
| `positive` | `done` | what worked, what stays, starting something |
| `negative` | `blocked` | what failed, what goes away |
| `warning` | `working` | what you have to do, or wait for |
| `info` | `accent` | a state that is worth knowing |
| `neutral` | `dim` | a state without news |
| `INK.hold` | its own, with `holdFill`, `holdOver` and `holdLine` | On hold, nothing else |

The theme files keep Herdr's names, since Herdr's own chats use them too. In the code, `t.accent` is right for what is selected or has the keyboard, and `t.dim` for quiet text.

**Text on a dialog:** `foreground` for what matters, `muted` for the rest, `dim` for what you can do without. **Grounds**, from back to front: `canvas`, `chrome`, `background`, `popover`, `raised`; `hover` and `selected` are for rows.

### Contrast

BranchCanopy keeps to WCAG 2.2, level AA: **4.5 to 1** for every text, whatever its size, and **3 to 1** for icons, for the edge of what you type in or switch, and for what shows where the keyboard is. That holds in Proton, Light, Dark and with a palette of your own. What can't be used right now is the exception, as it is in WCAG.

- **On a plain ground**, `foreground`, `muted` and `dim` can be read on all of them.
- **On a color or a tint**, take `legible(color, t, fill)` from `palette.js`: the same color, in the nearest shade that can be read there. `chip`, `button` and `wrong` do that by themselves. Never write a color on a tint of itself without it.
- **On a tinted row**, quiet text is `muted`, not `dim`.
- **Under the pointer**, nothing fades. The outline or the ground changes.
- `t.outline` is for an edge that has to be seen, `t.input` for one that only divides.

The page has the numbers for every look, and the tests measure every text in the components and the header.

### Sizes

| `TEXT` | | | `ROUND` | |
|---|---|---|---|---|
| `mini` 10 | a number on a corner | | `hair` 3 | a scroll bar, a sheet of paper |
| `badge` 10.5 | a chip | | `mark` 4 | a tick |
| `note` 11 | a time, a count | | `chip` 5 | a chip, a small × |
| `small` 11.5 | the line under a title | | `item` 6 | a row in a menu |
| `body` 12 | sentences | | `control` 8 | a button, a field, a row |
| `control` 12.5 | what you press or type | | `card` 10 | a card, an island |
| `lead` 13 | a dialog's text | | `dialog` 12 | a dialog, the menu |
| `title` 14 | a dialog's name | | `circle(size)` | anything round |
| `heading` 16 | a section in the settings | | | |

`HEIGHT`: `chip` 18, `small` 24, `compact` 28, `control` 30, `field` 32, `header` 48, `second` 44 (the header's second row). `ICON`: `mini` 11, `small` 13, `normal` 15, `large` 17. `SPACE`: `hair` 2, `tight` 4, `close` 6, `normal` 8, `roomy` 10, `wide` 12, `button` 14, `page` 16. Code has the size from the settings.

## Components

Take one of these before you draw something. Clicks go through `press`, which every one of them does: it keeps the window from being dragged, and stops while a worktree is being opened.

| | Use it for | Good to know |
|---|---|---|
| **`button`**, `button.js` | something that happens | see below |
| **`iconButton`** | the same thing at the end of every row | always has a tooltip. The row under it doesn't get the click |
| **`closeX`** | closing, or taking off a list | red under the pointer. The tooltip says what stays, if it matters |
| **`otherOptions`** | a dialog's lesser actions | one is a button, more go into a menu. At the left of the last row |
| **`option`** | one of a few, all in view | the chosen one has the color |
| **`tab`** | another part of the same dialog | in the worktree's color, or grey in the settings |
| **`chip`**, `chip.js` | a word about a row | can't be pressed. Three on a row at most |
| **`strongChip`** | the one that has to be seen first | one kind in a list |
| **`badge`** | how much waits, on a corner | in the color of what waits |
| **`number`** | how much there is, beside the words | in the same row. On a corner it is `badge` |
| **`dot`** | a worktree, or a state | next to its words |
| **`field`**, **`area`**, `field.js` | one line, several lines | the outline shows where you type. An empty one says what goes in |
| **`labeled`** | a field with its name and a note | in every form |
| **`toggle`**, `toggle.js` | on or off, at once | the whole row can be pressed |
| **`tick`**, **`check`** | on or off, with the dialog's button | red when something would be lost |
| **`item`**, **`tile`**, **`heading`**, `row.js` | a thing with a line about it | the icon's color says which group it is in |
| **`decision`** | a row that waits for an answer | under *Decide*, in amber. It keeps its buttons when a pick moves it |
| **`looking`**, `notice.js` | it takes a moment | says what it looks for |
| **`nothing`** | an empty list | says how something gets into it |
| **`wrong`** | what failed | above the buttons, with what to do |
| **`locked`** | the whole window waits | only while a worktree is made, opened or removed |
| **`steps`**, `steps.js` | something with stages | the stages are in `timeline.js` |
| **`backdrop`**, **`sheet`**, `dialog.js` | every dialog | see below |
| **`holdKeys`**, `reach`, `keys.js` | the keyboard | `holdKeys` in the `init` of a dialog keeps it there. `reach` puts something you can press on the way of Tab, and tells a screen reader that it is a button: `button.js` and `toggle.js` do that already |
| **`logo`**, `logo.js` | the header | see the brand guide |
| Origin, `origin.js` | the start of the header | the default branch, `+ New Worktree` and the brackets around the cards. A dashed green outline is around both. The branch can't be pressed, only the dots beside it, which are there while something goes on in its folder: they open the menu that a card has behind its dots, `dots.js`. The brackets, `brace-open.svg` and `brace-close.svg`, are as high as the cards and scroll with them. They hold the worktrees of the repository that the origin names, which is why a repository's cards stay together, and are left out when it has none |
| Several repositories, `fold.js` | the header, in place of the origin | names, dots, `+` and the brackets, in the three ways of `repo_header`. A repository never changes its place, and whatever needs you has a number |
| Handle, `grip.js` | the top of every island | `grip(this, id, t)` is the last child of an island, which has to be `relative`. An island also needs a line in `ISLANDS` (`arrange.js`: its node and its smallest size) and in `ABOUT` (`islands.js`: its name, icon and what it is for), and what draws it in `PARTS` (`copies.js`), for its card. Under a resting mouse the handle opens: arrange, undo, put away |
| Bar, `focus.js` | the edge of the window, while islands are put away | an icon for each of them, with the number that waits there. Only there when something is put away |
| Card, `strip.js` · Menu, `menu.js` | a worktree in the header, and what can be done with it | each is there once |

### Buttons

| Kind | For | How many |
|---|---|---|
| `main` | what the dialog is for | one |
| `quiet` | everything else, and the way out | |
| `danger` | something that stops, or leads to a loss | |
| `destroy` | the last yes before something is gone | one, in place of `main` |
| `hold` | putting something on hold, or going there: yellow, with the hand | |
| `soft` | handing something to the AI tool, in its color | |

- The main one is last, at the right. The way out is left of it.
- **Off** (`on: false`) is grey and has a `tip` that says why. **Busy** (`busy: true`) turns, and its words say what it does.
- `size: "compact"` is for one inside a list or a form, `"header"` for the row at the top, `"inset"` for one inside something in that row.

### Dialogs

- About a worktree: its color around it, and its name next to the title. A list has a count there instead.
- Its height is that of what it says. More than fits scrolls; the title and the buttons stay.
- `Escape` closes a menu first, then the dialog. `Enter` does the main thing where nothing can be lost by it.
- The keyboard starts in the first field, if there is one.

### Tooltips

Every icon without words has one. It says what happens, not what the icon is. On a button that is off, it says what is missing. Nothing that someone needs is only in a tooltip.

### Movement

Something moves because you did something, for 90 to 400 ms, and ends where it belongs: the menu drops, its rows follow, and the dots on the card become an arrow up for as long as it is open. Nothing bounces. Nothing moves under the pointer alone. Islands never move bit by bit, or the chat would wrap its lines anew at every step: cards in their places do (`arranger.js`), with the same on them (`copies.js`), and the real ones are there when the cards are. Putting an island away is a −, as it comes back. A × ends something.

### Icons

[Lucide](https://lucide.dev), 24 × 24, lines of 2, in one color. Herdr has many already: `icon("plus", …)`. Others are in `mod/` as `.svg`, with `currentColor` and a line that says where they are from; [THIRD-PARTY.md](../THIRD-PARTY.md) has the license. Draw one by hand only where Lucide's would be blurred at its size or has no such shape, like the brackets and the arrows between the islands, and say so in its first line. Use no emoji.

## Before you open a pull request

`node --test tests/*.mjs` fails when

- a color, a text size or a corner is written as a number outside `colors.js` and `sizes.js`
- a text field or a dialog's frame is drawn by hand
- a component file uses a number that has a name
- a text in a component or in the header can't be read well enough, in any look
- `components.html` isn't up to date

**Not moved over yet:** the small buttons in Updates, Source Control, the chat bar and above a file, and the search field, still have their own drawing. When you change one, take the component.
