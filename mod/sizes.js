// Every size that BranchCanopy's window uses again and again, by name. Text and corners have no other sizes anywhere; the shared components (button.js,
// chip.js, field.js, toggle.js, row.js, notice.js, steps.js,
// dialog.js) take their heights, icons and spaces from here too. tests/design.test.mjs holds them to it. design/README.md says when to use which. Without
// imports, so that Node can test it.

/** Text. `body` is the one for sentences, `control` for what can be pressed or typed in. Code has a size of its own, from the settings. */
export const TEXT = { mini: 10, badge: 10.5, note: 11, small: 11.5, body: 12, control: 12.5, lead: 13, title: 14, heading: 16 };
/** Corners. The larger the thing, the rounder. Something round takes `circle` instead. */
export const ROUND = { hair: 3, mark: 4, chip: 5, item: 6, control: 8, card: 10, dialog: 12 };
/** The corners that make something of this size, or of this height, round. */
export const circle = size => Math.ceil(size / 2);
/** How tall things are that stand next to each other. */
export const HEIGHT = { chip: 18, small: 24, compact: 28, control: 30, field: 32, header: 48, second: 44 };
export const ICON = { mini: 11, small: 13, normal: 15, large: 17 };
/** Between things, and around what is in them. */
export const SPACE = { hair: 2, tight: 4, close: 6, normal: 8, roomy: 10, wide: 12, button: 14, page: 16 };
